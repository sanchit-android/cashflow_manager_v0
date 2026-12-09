import hashlib
import hmac
import json
import secrets
import uuid
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model, login, logout
from django.core.cache import cache
from django.core.mail import EmailMessage, send_mail
from django.db import transaction
from django.http import Http404, HttpResponse, JsonResponse
from django.shortcuts import redirect, render
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.clickjacking import xframe_options_exempt
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST, require_http_methods

from . import config_store, indexnow, seo
from .monitor import is_admin, log_event
from .models import LoginCode, Record, Vault, VaultKey

User = get_user_model()


# ---------- helpers ----------

def _hash_code(email, code):
    return hmac.new(settings.SECRET_KEY.encode(), f"{email}:{code}".encode(), hashlib.sha256).hexdigest()


def _body(request):
    try:
        return json.loads(request.body or b"{}")
    except json.JSONDecodeError:
        return None


def _err(msg, status=400):
    return JsonResponse({"error": msg}, status=status)


def api_login_required(view):
    def wrapped(request, *a, **kw):
        if not request.user.is_authenticated:
            return _err("Sign in to continue.", 401)
        return view(request, *a, **kw)
    return wrapped


# ---------- pages ----------

@require_GET
def landing(request):
    return render(request, "landing.html", {
        "benefits": seo.BENEFITS, "faq": seo.HOME_FAQ, "guides": seo.GUIDES,
        "jsonld": seo.home_jsonld(settings.SITE_URL)})


@require_GET
def guide(request, slug):
    g = seo.GUIDES.get(slug)
    if not g:
        raise Http404
    others = {k: v for k, v in seo.GUIDES.items() if k != slug}
    sections = [(h, items, ill) for (h, items), ill in zip(g["sections"], seo.GUIDE_ILLUS.get(slug, []) + [None] * 9)]
    shots = seo.GUIDE_SHOTS.get(slug, [])
    in_india = slug in seo.INDIA_GUIDES
    return render(request, "guide.html", {
        "g": g, "slug": slug, "others": others, "sections": sections, "shots": shots,
        "tables": [t for t in [g.get("table"), *g.get("extra_tables", [])] if t], "inside": g.get("inside"),
        "calc_cta": seo.GUIDE_CALCS.get(slug),
        "page_lang": "en-IN" if in_india else "en",
        "og_locale": "en_IN" if in_india else "en_US",
        "jsonld": seo.guide_jsonld(settings.SITE_URL, slug, g),
    })


@require_GET
def calculators(request):
    return render(request, "calculators.html", {
        "calcs": seo.CALCULATORS, "hub": seo.CALC_HUB,
        "page_lang": "en", "og_locale": "en_US",
        "jsonld": seo.calc_hub_jsonld(settings.SITE_URL),
    })


@require_GET
@ensure_csrf_cookie
def calculator(request, slug):
    c = seo.CALCULATORS.get(slug)
    if not c:
        raise Http404
    others = {k: v for k, v in seo.CALCULATORS.items() if k != slug}
    related_guides = [(gs, seo.GUIDES[gs]) for gs in seo.CALC_GUIDES.get(slug, []) if gs in seo.GUIDES]
    return render(request, "calculator.html", {
        "c": c, "slug": slug, "others": others, "form": f"calc/{slug}.html",
        "related_guides": related_guides, "updated": seo.CALC_UPDATED,
        "example_rows": _example_rows(c.get("examples")),
        "embed_code": f'<iframe src="{settings.SITE_URL}/embed/{slug}/" title="{c["h1"]} by PlannedOut" '
                      f'width="100%" height="640" style="border:0;max-width:720px" loading="lazy"></iframe>'
                      f'<p><a href="{settings.SITE_URL}/calculators/{slug}/">{c["h1"]}</a> by PlannedOut</p>',
        "page_lang": "en", "og_locale": "en_US",
        "jsonld": seo.calc_jsonld(settings.SITE_URL, slug, c),
    })


def _example_rows(ex):
    """Pairs each example row with its prefill query string (or None) for the template."""
    if not ex:
        return []
    params = ex.get("params") or []
    return [(row, params[i] if i < len(params) else None) for i, row in enumerate(ex["rows"])]


@require_GET
@xframe_options_exempt
@ensure_csrf_cookie
def calculator_embed(request, slug):
    """Bare calculator for other sites to embed in an iframe. Not indexed; canonical points at the full page."""
    c = seo.CALCULATORS.get(slug)
    if not c:
        raise Http404
    from .middleware import SecurityHeadersMiddleware
    r = render(request, "calc_embed.html", {"c": c, "slug": slug, "form": f"calc/{slug}.html",
                                            "CANONICAL_URL": f"{settings.SITE_URL}/calculators/{slug}/"})
    # Any site may frame this page (and only this page); everything else keeps frame-ancestors 'none'.
    r["Content-Security-Policy"] = SecurityHeadersMiddleware.CSP.replace("frame-ancestors 'none'", "frame-ancestors *")
    return r


@require_GET
def features(request):
    return render(request, "features.html", {"page": seo.FEATURES_PAGE,
                                             "features": [(*f, seo.FEATURE_SHOTS.get(f[0])) for f in seo.FEATURES],
                                             "jsonld": seo.features_jsonld(settings.SITE_URL)})


@require_GET
def themes(request):
    return render(request, "themes.html", {"page": seo.THEMES_PAGE, "themes": seo.THEMES, "shots": seo.THEME_SHOTS,
                                           "fonts": seo.THEME_FONTS,
                                           "tokens": seo.THEME_TOKENS, "jsonld": seo.themes_jsonld(settings.SITE_URL)})


@require_GET
def changelog(request):
    return render(request, "changelog.html", {"page": seo.CHANGELOG_PAGE, "entries": seo.CHANGELOG,
                                              "jsonld": seo.changelog_jsonld(settings.SITE_URL)})


@require_POST
def calc_use(request):
    """Counts that a public calculator was used (once per page view). Visitors are anonymous: no user, no values."""
    try:
        slug = json.loads(request.body or b"{}").get("calc")
    except (json.JSONDecodeError, AttributeError):
        slug = None
    if slug not in seo.CALCULATORS:
        return _err("Unknown calculator.")
    log_event(request.user.id if request.user.is_authenticated else None, f"calc:{slug}")
    return JsonResponse({"ok": True})


TEMPLATE_FILES = {"xlsx": "templates/indian-household-budget-template.xlsx", "csv": "templates/monthly-budget-template.csv"}


@require_GET
def template_download(request, kind):
    """Counts a template download (no user for visitors, no values), then hands over the static file."""
    from django.templatetags.static import static
    if kind not in TEMPLATE_FILES:
        raise Http404
    log_event(request.user.id if request.user.is_authenticated else None, f"template:{kind}")
    r = redirect(static(TEMPLATE_FILES[kind]))
    r["Cache-Control"] = "no-store"
    r["X-Robots-Tag"] = "noindex"
    return r


@require_GET
def healthz(request):
    """Cheap liveness check for the keep-warm ping (.github/workflows/keep-warm.yml). No database, no page-view row.
    Render's free plan sleeps after 15 idle minutes; with a visitor every few days almost everyone hit a cold start."""
    r = HttpResponse("ok", content_type="text/plain")
    r["Cache-Control"] = "no-store"
    return r


@require_GET
def robots_txt(request):
    site = settings.SITE_URL
    body = ("User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\nDisallow: /auth/\nDisallow: /logout/\n\n"
            f"Sitemap: {site}/sitemap.xml\n")
    return HttpResponse(body, content_type="text/plain; charset=utf-8")


@require_GET
def sitemap_xml(request):
    site = settings.SITE_URL
    # lastmod = when the page content last changed, as recorded by the IndexNow job.
    from .models import IndexNowPage
    changed = dict(IndexNowPage.objects.values_list("path", "pinged_at"))

    def entry(p):
        mod = f"<lastmod>{changed[p].date().isoformat()}</lastmod>" if p in changed else ""
        return f"<url><loc>{site}{p}</loc>{mod}</url>"
    urls = "".join(entry(p) for p in seo.public_paths())
    body = ('<?xml version="1.0" encoding="UTF-8"?>'
            f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>')
    return HttpResponse(body, content_type="application/xml; charset=utf-8")


@require_GET
def indexnow_key(request):
    """IndexNow key file: proves to search engines that we own this site."""
    return HttpResponse(indexnow.key(), content_type="text/plain; charset=utf-8")


@require_GET
def llms_txt(request):
    """Plain-text summary for AI assistants and answer engines (llmstxt.org format)."""
    site = settings.SITE_URL
    lines = [f"# {seo.NAME}", "", f"> {seo.TAGLINE}. Free, works in the browser, built in India for Indian and global users.", "",
             "## Key benefits", ""]
    lines += [f"- **{t}**: {d}" for t, d in seo.BENEFITS]
    lines += ["", "## Guides", ""]
    lines += [f"- [{g['nav']}]({site}/{slug}/): {g['description']}" for slug, g in seo.GUIDES.items()]
    lines += ["", "## Free calculators (no sign-in, run in the browser)", ""]
    lines += [f"- [{c['h1']}]({site}/calculators/{slug}/): {c['description']}" for slug, c in seo.CALCULATORS.items()]
    lines += ["", "## Features", ""]
    lines += [f"- **{h}**: {summary} " + "; ".join(points) for _, h, summary, points in seo.FEATURES]
    lines += ["", "## Themes", "", "- " + ", ".join(t[1] for t in seo.THEMES) + ", plus a custom theme builder "
              "(12 colours, 4 fonts, corner roundness)"]
    lines += ["", "## FAQ", ""]
    lines += [f"### {q}\n{a}\n" for q, a in seo.HOME_FAQ]
    lines += ["## Links", "", f"- [Home]({site}/)", f"- [Live interactive demo (no sign-in)]({site}{config_store.app_path()}?demo=1)",
              f"- [Download Indian household budget Excel template (.xlsx)]({site}/static/templates/indian-household-budget-template.xlsx)",
              f"- [Download monthly budget CSV template (.csv)]({site}/static/templates/monthly-budget-template.csv)",
              f"- [All features]({site}/features/)", f"- [Themes]({site}/themes/)", f"- [What's new]({site}/changelog/)",
              f"- [Privacy: what we can and can't see]({site}/privacy/)",
              f"- [About]({site}/about/)", f"- [Contact]({site}/contact/)",
              f"- [Sign up free]({site}/login/)"]
    lines += [f"- [{seo.COMPANY} on {name}]({url})" for name, url in seo.SOCIALS]
    lines += [f"- [Launch announcement on {name}]({url})" for name, url in seo.LAUNCH_POSTS]
    lines += [f"- [Company details]({site}/about/#company)", f"- [Follow us]({site}/about/#follow)"]
    lines += ["",
              f"{seo.NAME} is a product of {seo.COMPANY}, a privately owned business based in India. Contact: {seo.CONTACT_EMAIL}", ""]
    return HttpResponse("\n".join(lines), content_type="text/plain; charset=utf-8")


@require_GET
def manifest_json(request):
    """Web App Manifest for mobile home-screen install and browser identity."""
    return JsonResponse({
        "name": f"{seo.NAME} — Private Cash-Flow & Budget Planner",
        "short_name": seo.NAME,
        "description": seo.TAGLINE,
        "start_url": "/",
        "display": "standalone",
        "background_color": "#f6f7f9",
        "theme_color": "#1c1e24",
        "icons": [
            {"src": "/static/img/icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "/static/img/icon-512.png", "sizes": "512x512", "type": "image/png"},
        ],
    }, content_type="application/manifest+json; charset=utf-8")


@require_GET
def privacy(request):
    return render(request, "privacy.html", {"jsonld": seo.privacy_jsonld(settings.SITE_URL)})


@require_GET
def about(request):
    return render(request, "about.html", {"jsonld": seo.about_jsonld(settings.SITE_URL)})


def _client_ip(request):
    fwd = request.META.get("HTTP_X_FORWARDED_FOR", "")
    return fwd.split(",")[0].strip() or request.META.get("REMOTE_ADDR", "")


@require_http_methods(["GET", "POST"])
@ensure_csrf_cookie
def contact(request):
    ctx = {"topics": seo.CONTACT_TOPICS, "contact_email": seo.CONTACT_EMAIL, "form": {},
           "jsonld": seo.contact_jsonld(settings.SITE_URL)}
    if request.method == "GET":
        ctx["sent"] = request.GET.get("sent") == "1"
        return render(request, "contact.html", ctx)
    f = {k: (request.POST.get(k) or "").strip() for k in ("name", "email", "topic", "subject", "message", "website")}
    ctx["form"] = f
    if f["website"]:  # honeypot: bots fill hidden fields
        return redirect("/contact/?sent=1")
    errors = []
    if not f["email"] or "@" not in f["email"] or len(f["email"]) > 254:
        errors.append("Enter a valid email address so we can reply.")
    if f["topic"] not in seo.CONTACT_TOPIC_VALUES:
        errors.append("Choose a topic.")
    if len(f["message"]) < 10 or len(f["message"]) > 5000:
        errors.append("Write a message between 10 and 5,000 characters.")
    if len(f["name"]) > 100 or len(f["subject"]) > 150:
        errors.append("Name or subject is too long.")
    key = "contact:" + _client_ip(request)
    if not errors and cache.get(key, 0) >= 5:
        errors.append(f"Too many messages from your network. Please email {seo.CONTACT_EMAIL} directly.")
    if errors:
        ctx["errors"] = errors
        return render(request, "contact.html", ctx, status=400)
    signed_in = request.user.email if request.user.is_authenticated else "(not signed in)"
    body = (f"From: {f['name'] or '(no name)'} <{f['email']}>\n"
            f"Topic: {f['topic']}\n"
            f"Signed in as: {signed_in}\n\n"
            f"{f['message']}\n")
    subject = f"[PlannedOut] {f['topic']}" + (f": {f['subject']}" if f["subject"] else "")
    try:
        EmailMessage(" ".join(subject.split())[:200], body, settings.DEFAULT_FROM_EMAIL,
                     [seo.CONTACT_EMAIL], reply_to=[f["email"]]).send()
    except Exception:
        ctx["errors"] = [f"We couldn't send your message right now. Please email {seo.CONTACT_EMAIL} directly."]
        return render(request, "contact.html", ctx, status=502)
    cache.set(key, cache.get(key, 0) + 1, 3600)
    return redirect("/contact/?sent=1")


@require_GET
@ensure_csrf_cookie
def login_page(request):
    if request.user.is_authenticated:
        return redirect(config_store.app_path())
    from .google_auth import enabled
    return render(request, "login.html", {"google": enabled(), "google_error": request.GET.get("error") == "google"})


@require_GET
@ensure_csrf_cookie
def app_page(request, ui="v1"):
    """/app (v1) and /appv2 (v2): the same app and data, different screens. Users only get the version
    an admin enabled (the other returns 404); admins can open both."""
    if ui != config_store.ui_version() and not is_admin(request.user):
        raise Http404()
    here = request.path.rstrip("/") or "/app"
    demo = request.GET.get("demo") == "1"
    local = not demo and request.GET.get("local") == "1"  # using the app before signing up; data stays in the browser
    if request.user.is_authenticated and local:
        return redirect(here)  # signed in: the app offers to move the browser-only data into the account
    if not request.user.is_authenticated and not (demo or local):
        return redirect(settings.LOGIN_URL)
    tpl = "appv2.html" if ui == "v2" else "app.html"
    # Signed in but no passphrase yet: the app runs on this device first (static/js/store.js pendingVault).
    pending_vault = not (demo or local) and not Vault.objects.filter(user=request.user).exists()
    return render(request, tpl, {"demo": demo, "local": local, "pending_vault": pending_vault, "ui": ui,
                                 "ent": _entitlements(request, demo or local)})


def _entitlements(request, preview_anyway):
    """What paid features this user has, for the client's entitled() check. Demo and browser-only users get a preview."""
    from django.db.models import Q
    from .models import Entitlement
    skus = []
    if request.user.is_authenticated:
        now = timezone.now()
        skus = sorted(set(Entitlement.objects.filter(user=request.user).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now))
                          .values_list("sku", flat=True)))
    # Sheets Pro is a real paid feature: the demo previews it, everyone else needs the sku (PRO_PREVIEW doesn't apply).
    return {"preview": bool(settings.PRO_PREVIEW or preview_anyway), "skus": skus,
            "sheets_pro": "sheets_pro" in skus or (preview_anyway and request.GET.get("demo") == "1"),
            "signed_in": request.user.is_authenticated}


@require_GET
def demo_page(request):
    return redirect(config_store.app_path() + "?demo=1")


@require_POST
def logout_view(request):
    logout(request)
    return redirect("/")


# ---------- email-code login ----------

@require_POST
def request_code(request):
    data = _body(request)
    email = (data or {}).get("email", "").strip().lower()
    if not email or "@" not in email or len(email) > 254:
        return _err("Enter a valid email address.")
    hour_ago = timezone.now() - timedelta(hours=1)
    if LoginCode.objects.filter(email=email, created_at__gte=hour_ago).count() >= settings.LOGIN_CODES_PER_HOUR:
        return _err("Too many codes requested. Try again in an hour.", 429)
    code = f"{secrets.randbelow(1_000_000):06d}"
    LoginCode.objects.filter(email=email, used=False).update(used=True)
    lc = LoginCode.objects.create(
        email=email, code_hash=_hash_code(email, code),
        expires_at=timezone.now() + timedelta(minutes=settings.LOGIN_CODE_TTL_MINUTES),
    )
    try:
        _send_code(email, code)
    except Exception:
        lc.delete()
        return _err("We couldn't send the email just now. Try again in a minute.", 503)
    return JsonResponse({"ok": True})


def _send_code(email, code):
    send_mail(
        "Your sign-in code",
        f"Your sign-in code is {code}. It expires in {settings.LOGIN_CODE_TTL_MINUTES} minutes.\n\n"
        "If you didn't ask for this, ignore this email.",
        settings.DEFAULT_FROM_EMAIL, [email],
    )


@require_POST
def verify_code(request):
    data = _body(request) or {}
    email = data.get("email", "").strip().lower()
    code = str(data.get("code", "")).strip()
    lc = LoginCode.objects.filter(email=email, used=False).order_by("-created_at").first()
    if not lc or lc.expires_at < timezone.now():
        return _err("That code has expired. Request a new one.")
    if lc.attempts >= settings.LOGIN_CODE_MAX_ATTEMPTS:
        return _err("Too many wrong attempts. Request a new code.", 429)
    if not hmac.compare_digest(lc.code_hash, _hash_code(email, code)):
        lc.attempts += 1
        lc.save(update_fields=["attempts"])
        return _err("That code isn't right. Check the email and try again.")
    lc.used = True
    lc.save(update_fields=["used"])
    user, created = User.objects.get_or_create(username=email, defaults={"email": email})
    login(request, user)
    log_event(user.id, "signup:email" if created else "login:email")
    return JsonResponse({"ok": True})


# ---------- vault ----------

def _vault_json(v):
    return {
        "kdf": v.kdf, "salt": v.salt, "wrapped_key": v.wrapped_key,
        "keys": [{"id": k.id, "kind": k.kind, "label": k.label, "wrapped_key": k.wrapped_key,
                  "created_at": k.created_at.isoformat()}
                 for k in v.keys.filter(revoked_at__isnull=True).order_by("id")],
    }


@require_http_methods(["GET", "POST", "PUT"])
@api_login_required
def vault(request):
    v = Vault.objects.filter(user=request.user).first()
    if request.method == "GET":
        return JsonResponse({"vault": _vault_json(v) if v else None, "email": request.user.email,
                             "is_admin": is_admin(request.user)})

    data = _body(request)
    if not data or not all(isinstance(data.get(k), (str, dict)) for k in ("kdf", "salt", "wrapped_key")):
        return _err("Missing vault fields.")

    if request.method == "POST":  # create
        if v:
            return _err("Vault already exists.", 409)
        keys = data.get("recovery_keys") or []
        if not 1 <= len(keys) <= 5:
            return _err("Create between 1 and 5 recovery keys.")
        with transaction.atomic():
            v = Vault.objects.create(user=request.user, kdf=data["kdf"], salt=data["salt"],
                                     wrapped_key=data["wrapped_key"])
            for k in keys:
                VaultKey.objects.create(vault=v, label=str(k.get("label", ""))[:64],
                                        wrapped_key=k["wrapped_key"])
        log_event(request.user.id, "vault:created")
        return JsonResponse({"vault": _vault_json(v)}, status=201)

    # PUT: change passphrase (re-wrap only; data untouched)
    if not v:
        return _err("No vault yet.", 404)
    v.kdf, v.salt, v.wrapped_key = data["kdf"], data["salt"], data["wrapped_key"]
    v.save()
    return JsonResponse({"vault": _vault_json(v)})


@require_http_methods(["POST", "DELETE"])
@api_login_required
def vault_keys(request, key_id=None):
    v = Vault.objects.filter(user=request.user).first()
    if not v:
        return _err("No vault yet.", 404)
    if request.method == "POST":
        data = _body(request) or {}
        if v.keys.filter(revoked_at__isnull=True).count() >= 5:
            return _err("You already have 5 recovery keys. Revoke one first.")
        if not isinstance(data.get("wrapped_key"), str):
            return _err("Missing key.")
        VaultKey.objects.create(vault=v, label=str(data.get("label", ""))[:64], wrapped_key=data["wrapped_key"])
        return JsonResponse({"vault": _vault_json(v)}, status=201)
    k = v.keys.filter(id=key_id, revoked_at__isnull=True).first()
    if not k:
        return _err("Key not found.", 404)
    if v.keys.filter(revoked_at__isnull=True).count() <= 1:
        return _err("Keep at least one recovery key.")
    k.revoked_at = timezone.now()
    k.save(update_fields=["revoked_at"])
    return JsonResponse({"vault": _vault_json(v)})


# ---------- encrypted records sync ----------

def _rec_json(r):
    return {"id": str(r.id), "type": r.type, "period": r.period, "ciphertext": r.ciphertext,
            "iv": r.iv, "version": r.version, "deleted": r.deleted, "updated_at": r.updated_at.isoformat()}


@require_GET
@api_login_required
def records_pull(request):
    qs = Record.objects.filter(user=request.user)
    since = request.GET.get("since")
    if since:
        dt = parse_datetime(since)
        if dt:
            qs = qs.filter(updated_at__gt=dt)
    return JsonResponse({"records": [_rec_json(r) for r in qs.order_by("updated_at")],
                         "server_time": timezone.now().isoformat()})


@require_POST
@api_login_required
def records_push(request):
    data = _body(request) or {}
    items = data.get("records")
    if not isinstance(items, list) or len(items) > settings.RECORD_BATCH_MAX:
        return _err("Send a list of up to %d records." % settings.RECORD_BATCH_MAX)
    saved, conflicts = [], []
    # Sheets free tier: one workbook with one tab. Counted from the plaintext record type, so nothing is decrypted.
    from .payments import has_sku
    sheets_pro = None
    with transaction.atomic():
        for it in items:
            try:
                rid = uuid.UUID(str(it["id"]))
            except (KeyError, ValueError):
                return _err("Each record needs a valid id.")
            ct = it.get("ciphertext", "")
            rtype = str(it.get("type", ""))[:32]
            limit = settings.SHEET_RECORD_MAX_BYTES if rtype == "sheettab" else settings.RECORD_MAX_BYTES
            if len(ct) > limit:
                return _err("This sheet is too large to save. Split it into another tab or workbook." if rtype == "sheettab" else "A record is too large.")
            base = int(it.get("base_version", 0))
            r = Record.objects.select_for_update().filter(id=rid).first()
            if r and r.user_id != request.user.id:
                return _err("Record not found.", 404)
            if r and r.version != base:
                conflicts.append(_rec_json(r))
                continue
            if not r and rtype in ("sheetbook", "sheettab") and not it.get("deleted"):
                if sheets_pro is None:
                    sheets_pro = has_sku(request.user, "sheets_pro")
                if not sheets_pro and Record.objects.filter(user=request.user, type=rtype, deleted=False).exists():
                    what = "workbook" if rtype == "sheetbook" else "tab"
                    return JsonResponse({"error": f"Another {what} needs Sheets Pro.", "upgrade": "sheets_pro"}, status=402)
            if not r:
                r = Record(id=rid, user=request.user, version=0)
            r.type = str(it.get("type", ""))[:32]
            r.period = str(it.get("period", ""))[:10]
            r.ciphertext, r.iv = ct, str(it.get("iv", ""))[:32]
            r.deleted = bool(it.get("deleted", False))
            if r.deleted:
                r.ciphertext, r.iv = "", ""
            r.version += 1
            r.save()
            saved.append({"id": str(r.id), "version": r.version, "updated_at": r.updated_at.isoformat()})
    return JsonResponse({"saved": saved, "conflicts": conflicts})


@require_POST
@api_login_required
def delete_account(request):
    user = request.user
    log_event(None, "account:deleted")
    logout(request)
    user.delete()  # cascades to vault, keys, records
    return JsonResponse({"ok": True})
