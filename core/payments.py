"""Payments for Sheets Pro: Cashfree (India, INR) and Dodo Payments (international, merchant of record).

Keys and secrets are entered by an admin (Admin → Payments & version) and stored encrypted (config_store.py).
Flow: POST /api/pay/checkout → provider's hosted checkout → /pay/return (verified with the provider)
and the provider's webhook (signature-checked, idempotent). Either one grants the Entitlement; refunds expire it.
"""
import base64
import hashlib
import hmac
import json
import secrets
import time
import urllib.error
import urllib.request

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import redirect
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from . import config_store as cfg
from .models import Entitlement, PaymentEvent, PaymentOrder
from .monitor import admin_required, log_event

User = get_user_model()
SKUS = {"sheets_pro": "PlannedOut Sheets Pro (lifetime)"}
CF_VERSION = "2023-08-01"


def _err(msg, status=400):
    return JsonResponse({"error": msg}, status=status)


def _body(request):
    try:
        return json.loads(request.body or b"{}")
    except json.JSONDecodeError:
        return {}


def has_sku(user, sku):
    if not user.is_authenticated:
        return False
    now = timezone.now()
    return Entitlement.objects.filter(user=user, sku=sku).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now)).exists()


def _http(method, url, headers, body=None, timeout=20):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json", "Accept": "application/json", **headers})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except Exception:
            return e.code, {}
    except Exception as e:  # network trouble
        return 0, {"message": str(e)}


# ---------- provider settings ----------

def _cf():
    mode = "live" if cfg.get("cashfree_mode") == "live" else "test"
    return {"mode": mode, "app_id": cfg.get("cashfree_app_id", ""), "secret": cfg.get("cashfree_secret", ""),
            "base": "https://api.cashfree.com/pg" if mode == "live" else "https://sandbox.cashfree.com/pg"}


def _dodo():
    mode = "live" if cfg.get("dodo_mode") == "live" else "test"
    return {"mode": mode, "key": cfg.get("dodo_api_key", ""), "whsec": cfg.get("dodo_webhook_secret", ""), "product": cfg.get("dodo_product_id", ""),
            "base": "https://live.dodopayments.com" if mode == "live" else "https://test.dodopayments.com"}


def _cf_headers(c):
    return {"x-client-id": c["app_id"], "x-client-secret": c["secret"], "x-api-version": CF_VERSION}


def rails():
    c, d = _cf(), _dodo()
    return {"inr": bool(c["app_id"] and c["secret"]), "intl": bool(d["key"] and d["product"])}


def _inr_paise():
    try:
        return max(100, int(round(float(cfg.get("pay_inr_price")) * 100)))
    except (TypeError, ValueError):
        return 49900


# ---------- granting ----------

def _grant(order, ref=""):
    """Mark the order paid and give the entitlement. Safe to call more than once."""
    with transaction.atomic():
        o = PaymentOrder.objects.select_for_update().get(pk=order.pk)
        if o.status == "refunded":
            return o
        if ref and not o.provider_ref:
            o.provider_ref = ref[:100]
        if o.status != "paid":
            o.status = "paid"
            o.save()
        if not Entitlement.objects.filter(user=o.user, sku=o.sku, ref=o.order_id).exists():
            Entitlement.objects.create(user=o.user, sku=o.sku, source=o.provider, ref=o.order_id, amount_paise=o.amount_minor)
            log_event(o.user_id, f"pay:paid:{o.provider}")
    return o


def _refund(order):
    with transaction.atomic():
        o = PaymentOrder.objects.select_for_update().get(pk=order.pk)
        o.status = "refunded"
        o.save()
        Entitlement.objects.filter(user=o.user, sku=o.sku, ref=o.order_id, expires_at__isnull=True).update(expires_at=timezone.now())
        log_event(o.user_id, f"pay:refunded:{o.provider}")
    return o


def _first_event(provider, event_id, kind, order_id):
    """True the first time we see this webhook event; False for retries."""
    try:
        with transaction.atomic():
            PaymentEvent.objects.create(provider=provider, event_id=event_id[:120], kind=kind[:60], order_id=order_id[:64])
        return True
    except IntegrityError:
        return False


# ---------- checkout ----------

@require_GET
def pay_config(request):
    return JsonResponse({"rails": rails(), "inr_price": _inr_paise() / 100, "usd_price": cfg.get("pay_usd_price"),
                         "cashfree_mode": _cf()["mode"], "pro": has_sku(request.user, "sheets_pro")})


@require_POST
def checkout(request):
    if not request.user.is_authenticated:
        return _err("Sign in to buy Sheets Pro.", 401)
    data = _body(request)
    sku = data.get("sku", "sheets_pro")
    if sku not in SKUS:
        return _err("Unknown product.")
    if has_sku(request.user, sku):
        return _err("You already have Sheets Pro.")
    rail = data.get("rail", "inr")
    oid = "po_" + secrets.token_hex(10)
    ret = request.build_absolute_uri(f"/pay/return?order_id={oid}")
    email = request.user.email or request.user.username
    if rail == "inr":
        c = _cf()
        if not (c["app_id"] and c["secret"]):
            return _err("Payments in ₹ aren't set up yet.", 503)
        phone = "".join(ch for ch in str(data.get("phone", "")) if ch.isdigit())[-10:]
        if len(phone) != 10:
            return _err("Enter your 10-digit mobile number. The payment page needs it.")
        amount = _inr_paise()
        order = PaymentOrder.objects.create(order_id=oid, user=request.user, provider="cashfree", sku=sku, amount_minor=amount, currency="INR", mode=c["mode"])
        status, r = _http("POST", c["base"] + "/orders", _cf_headers(c), {
            "order_id": oid, "order_amount": round(amount / 100, 2), "order_currency": "INR",
            "customer_details": {"customer_id": f"u{request.user.id}", "customer_email": email, "customer_phone": phone},
            "order_meta": {"return_url": ret},
            "order_note": SKUS[sku],
        })
        if status not in (200, 201) or not r.get("payment_session_id"):
            order.status = "failed"; order.save()
            return _err("Couldn't start the payment: " + str(r.get("message") or status), 502)
        order.provider_ref = str(r.get("cf_order_id", ""))[:100]
        order.session = str(r["payment_session_id"])[:300]
        order.save()
        log_event(request.user.id, "pay:checkout:cashfree")
        # Cashfree's checkout script runs on its own small page, so the app itself keeps its strict CSP.
        return JsonResponse({"provider": "cashfree", "order_id": oid, "checkout_url": f"/pay/cashfree/{oid}"})
    d = _dodo()
    if not (d["key"] and d["product"]):
        return _err("International payments aren't set up yet.", 503)
    order = PaymentOrder.objects.create(order_id=oid, user=request.user, provider="dodo", sku=sku, amount_minor=0, currency="USD", mode=d["mode"])
    status, r = _http("POST", d["base"] + "/checkouts", {"Authorization": "Bearer " + d["key"]}, {
        "product_cart": [{"product_id": d["product"], "quantity": 1}],
        "customer": {"email": email, "name": email.split("@")[0]},
        "return_url": ret,
        "metadata": {"order_id": oid, "user_id": str(request.user.id), "sku": sku},
    })
    if status not in (200, 201) or not r.get("checkout_url"):
        order.status = "failed"; order.save()
        return _err("Couldn't start the payment: " + str(r.get("message") or r.get("code") or status), 502)
    order.provider_ref = str(r.get("session_id", ""))[:100]; order.save()
    log_event(request.user.id, "pay:checkout:dodo")
    return JsonResponse({"provider": "dodo", "checkout_url": r["checkout_url"], "order_id": oid})


def _verify_with_provider(order, request=None):
    """Ask the provider whether this order is paid (used on return, before the webhook may have arrived)."""
    if order.provider == "cashfree":
        c = _cf()
        status, r = _http("GET", f"{c['base']}/orders/{order.order_id}", _cf_headers(c))
        if status == 200 and r.get("order_status") == "PAID":
            return _grant(order)
        return order
    d = _dodo()
    pid = (request.GET.get("payment_id") if request else "") or ""
    if pid:
        status, r = _http("GET", f"{d['base']}/payments/{pid}", {"Authorization": "Bearer " + d["key"]})
        meta = (r.get("metadata") or {}) if isinstance(r, dict) else {}
        if status == 200 and r.get("status") == "succeeded" and meta.get("order_id") == order.order_id:
            return _grant(order, pid)
    return order


@require_GET
def pay_return(request):
    order = PaymentOrder.objects.filter(order_id=request.GET.get("order_id", "")).first()
    dest = cfg.app_path()
    if not order:
        return redirect(dest + "#sheets")
    if order.status == "created":
        order = _verify_with_provider(order, request)
    flag = "paid" if order.status == "paid" else "pending"
    return redirect(f"{dest}?pay={flag}&order={order.order_id}#sheets")


@require_GET
def cashfree_page(request, order_id):
    """A bare page that loads Cashfree's checkout script and redirects to it. No app data is on this page."""
    from django.shortcuts import render
    order = PaymentOrder.objects.filter(order_id=order_id, provider="cashfree").first()
    if not order or not request.user.is_authenticated or order.user_id != request.user.id or order.status != "created" or not order.session:
        return redirect(cfg.app_path() + "#sheets")
    resp = render(request, "pay_cashfree.html", {"session": order.session, "mode": "production" if order.mode == "live" else "sandbox"})
    resp["Content-Security-Policy"] = ("default-src 'self'; script-src 'self' https://sdk.cashfree.com; connect-src 'self' https://*.cashfree.com; "
                                       "frame-src https://*.cashfree.com; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; "
                                       "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://*.cashfree.com")
    resp["Cache-Control"] = "no-store"
    return resp


@require_GET
def pay_status(request):
    if not request.user.is_authenticated:
        return _err("Sign in.", 401)
    order = PaymentOrder.objects.filter(order_id=request.GET.get("order_id", ""), user=request.user).first()
    if not order:
        return _err("Order not found.", 404)
    if order.status == "created" and order.provider == "cashfree":
        order = _verify_with_provider(order)
    return JsonResponse({"status": order.status, "pro": has_sku(request.user, order.sku)})


# ---------- webhooks ----------

@csrf_exempt
@require_POST
def webhook_cashfree(request):
    c = _cf()
    ts, sig, raw = request.headers.get("x-webhook-timestamp", ""), request.headers.get("x-webhook-signature", ""), request.body
    if not (c["secret"] and ts and sig):
        return HttpResponse(status=400)
    expected = base64.b64encode(hmac.new(c["secret"].encode(), ts.encode() + raw, hashlib.sha256).digest()).decode()
    if not hmac.compare_digest(expected, sig):
        return HttpResponse(status=401)
    try:
        ev = json.loads(raw)
    except json.JSONDecodeError:
        return HttpResponse(status=400)
    kind, data = str(ev.get("type", "")), ev.get("data") or {}
    oid = str((data.get("order") or {}).get("order_id") or (data.get("refund") or {}).get("order_id") or "")
    pay = data.get("payment") or {}
    ref = str(pay.get("cf_payment_id") or (data.get("refund") or {}).get("cf_refund_id") or "")
    if not _first_event("cashfree", f"{kind}:{oid}:{ref}:{ts}", kind, oid):
        return HttpResponse("ok")
    order = PaymentOrder.objects.filter(order_id=oid, provider="cashfree").first()
    if not order:
        return HttpResponse("ok")
    if kind == "PAYMENT_SUCCESS_WEBHOOK" and pay.get("payment_status") == "SUCCESS":
        amt = int(round(float((data.get("order") or {}).get("order_amount") or 0) * 100))
        if amt >= order.amount_minor:
            _grant(order, ref)
    elif kind == "PAYMENT_FAILED_WEBHOOK" and order.status == "created":
        order.status = "failed"; order.save()
    elif kind == "REFUND_STATUS_WEBHOOK" and (data.get("refund") or {}).get("refund_status") == "SUCCESS":
        _refund(order)
    elif kind.startswith("DISPUTE") and "CLOSED" not in kind:
        pass  # disputes: handled by an admin (revoke from Admin if lost)
    return HttpResponse("ok")


def _dodo_signature_ok(secret, msg_id, ts, body, header):
    """Standard Webhooks: base64(HMAC-SHA256(secret, f"{id}.{ts}.{body}")), header 'v1,<sig> v1,<sig2>'."""
    if not (secret and msg_id and ts and header):
        return False
    try:
        if abs(time.time() - int(ts)) > 600:
            return False
    except ValueError:
        return False
    key = secret[6:] if secret.startswith("whsec_") else secret
    try:
        key_bytes = base64.b64decode(key)
    except Exception:
        key_bytes = key.encode()
    signed = f"{msg_id}.{ts}.".encode() + body
    expected = base64.b64encode(hmac.new(key_bytes, signed, hashlib.sha256).digest()).decode()
    for part in header.split():
        v = part.split(",", 1)[-1]
        if hmac.compare_digest(expected, v):
            return True
    return False


@csrf_exempt
@require_POST
def webhook_dodo(request):
    d = _dodo()
    msg_id, ts, sig = request.headers.get("webhook-id", ""), request.headers.get("webhook-timestamp", ""), request.headers.get("webhook-signature", "")
    if not _dodo_signature_ok(d["whsec"], msg_id, ts, request.body, sig):
        return HttpResponse(status=401)
    try:
        ev = json.loads(request.body)
    except json.JSONDecodeError:
        return HttpResponse(status=400)
    kind, data = str(ev.get("type", "")), ev.get("data") or {}
    meta = data.get("metadata") or {}
    oid = str(meta.get("order_id", ""))
    pid = str(data.get("payment_id", ""))
    if not _first_event("dodo", msg_id, kind, oid):
        return HttpResponse("ok")
    order = PaymentOrder.objects.filter(order_id=oid, provider="dodo").first() if oid else None
    if not order and pid:
        order = PaymentOrder.objects.filter(provider="dodo", provider_ref=pid).first()
    if not order:
        return HttpResponse("ok")
    if kind == "payment.succeeded":
        if data.get("total_amount"):
            PaymentOrder.objects.filter(pk=order.pk).update(amount_minor=int(data["total_amount"]), currency=str(data.get("currency", "USD"))[:3])
        _grant(order, pid)
    elif kind == "payment.failed" and order.status == "created":
        order.status = "failed"; order.save()
    elif kind == "refund.succeeded":
        _refund(order)
    return HttpResponse("ok")


# ---------- admin ----------

def _mask(v):
    return "" if not v else ("•" * 8 + v[-4:] if len(v) > 8 else "•" * len(v))


@require_http_methods(["GET", "POST"])
@admin_required
def admin_payments(request):
    if request.method == "POST":
        data = _body(request)
        vals = {}
        for k, (_, secret) in cfg.PAYMENT_FIELDS.items():
            if k not in data:
                continue
            v = str(data[k]).strip()
            if secret and (not v or v.startswith("•")):
                continue  # unchanged
            if k.endswith("_mode") and v not in ("test", "live"):
                return _err("Mode must be test or live.")
            vals[k] = v
        if "ui_version" in data:
            if data["ui_version"] not in ("v1", "v2"):
                return _err("Version must be v1 or v2.")
            vals["ui_version"] = data["ui_version"]
        cfg.set_many(vals, by=request.user.email)
    return JsonResponse(_admin_payload(request))


def _admin_payload(request):
    fields = [{"key": k, "label": label, "secret": secret, "value": _mask(cfg.get(k, "")) if secret else cfg.get(k, ""), "set": bool(cfg.get(k, ""))}
              for k, (label, secret) in cfg.PAYMENT_FIELDS.items()]
    orders = [{"order_id": o.order_id, "email": o.user.email, "provider": o.provider, "mode": o.mode, "status": o.status,
               "amount": o.amount_minor, "currency": o.currency, "at": o.created_at.isoformat()}
              for o in PaymentOrder.objects.select_related("user").order_by("-created_at")[:30]]
    pro = [{"email": e.user.email, "source": e.source, "ref": e.ref, "at": e.granted_at.isoformat(), "active": e.expires_at is None or e.expires_at > timezone.now()}
           for e in Entitlement.objects.filter(sku="sheets_pro").select_related("user").order_by("-granted_at")[:50]]
    site = request.build_absolute_uri("/").rstrip("/")
    return {"ui_version": cfg.ui_version(), "fields": fields, "rails": rails(), "orders": orders, "pro": pro,
                         "webhooks": {"cashfree": site + "/api/pay/webhook/cashfree", "dodo": site + "/api/pay/webhook/dodo"}}


@require_POST
@admin_required
def admin_entitlement(request):
    data = _body(request)
    email = str(data.get("email", "")).strip().lower()
    sku = data.get("sku", "sheets_pro")
    user = User.objects.filter(Q(email__iexact=email) | Q(username__iexact=email)).first()
    if not user:
        return _err("No account with that email.")
    if data.get("action") == "revoke":
        Entitlement.objects.filter(user=user, sku=sku, expires_at__isnull=True).update(expires_at=timezone.now())
    else:
        Entitlement.objects.create(user=user, sku=sku, source="grant", ref="admin:" + request.user.email)
    return JsonResponse(_admin_payload(request))
