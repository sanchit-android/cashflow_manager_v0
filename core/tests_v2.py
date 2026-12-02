"""Tests for /appv2 version switching, the Sheets free tier and payment webhooks."""
import base64
import hashlib
import hmac
import json
import time
import uuid

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings

from . import config_store as cfg
from .models import Entitlement, PaymentEvent, PaymentOrder

User = get_user_model()
OWNER = "pravaha.ai@gmail.com"


def _post(client, url, body, **extra):
    return client.post(url, data=json.dumps(body), content_type="application/json", **extra)


@override_settings(OWNER_EMAIL=OWNER)
class VersionSwitchTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = User.objects.create(username=OWNER, email=OWNER)
        self.user = User.objects.create(username="u@x.com", email="u@x.com")

    def tearDown(self):
        cache.clear()

    def test_default_is_v1(self):
        self.client.force_login(self.user)
        self.assertEqual(self.client.get("/app").status_code, 200)
        self.assertEqual(self.client.get("/appv2").status_code, 404)
        self.assertEqual(self.client.get("/login/")["Location"], "/app")

    def test_switch_to_v2(self):
        cfg.set_many({"ui_version": "v2"})
        self.client.force_login(self.user)
        self.assertEqual(self.client.get("/app").status_code, 404)
        r = self.client.get("/appv2")
        self.assertEqual(r.status_code, 200)
        self.assertContains(r, 'data-ui="v2"')
        self.assertEqual(self.client.get("/login/")["Location"], "/appv2")
        self.assertEqual(self.client.get("/demo/")["Location"], "/appv2?demo=1")
        self.client.logout()
        self.assertContains(self.client.get("/"), 'href="/appv2?local=1"')
        self.assertEqual(self.client.get("/app?demo=1").status_code, 404)
        self.assertEqual(self.client.get("/appv2?demo=1").status_code, 200)

    def test_admin_opens_both_and_switches(self):
        self.client.force_login(self.owner)
        self.assertEqual(self.client.get("/app").status_code, 200)
        self.assertEqual(self.client.get("/appv2").status_code, 200)
        r = _post(self.client, "/api/admin/payments", {"ui_version": "v2"})
        self.assertEqual(r.json()["ui_version"], "v2")
        self.assertEqual(cfg.ui_version(), "v2")
        self.client.force_login(self.user)
        self.assertEqual(_post(self.client, "/api/admin/payments", {"ui_version": "v1"}).status_code, 404)

    def test_secrets_are_encrypted_and_masked(self):
        self.client.force_login(self.owner)
        _post(self.client, "/api/admin/payments", {"cashfree_app_id": "app123", "cashfree_secret": "topsecretvalue9876"})
        from .models import SiteConfig
        row = SiteConfig.objects.get(key="cashfree_secret")
        self.assertNotIn("topsecret", row.value)
        self.assertEqual(cfg.get("cashfree_secret"), "topsecretvalue9876")
        fields = {f["key"]: f for f in self.client.get("/api/admin/payments").json()["fields"]}
        self.assertTrue(fields["cashfree_secret"]["value"].endswith("9876"))
        self.assertNotIn("topsecret", fields["cashfree_secret"]["value"])
        # Saving the masked value back keeps the secret
        _post(self.client, "/api/admin/payments", {"cashfree_secret": fields["cashfree_secret"]["value"]})
        self.assertEqual(cfg.get("cashfree_secret"), "topsecretvalue9876")


class SheetsLimitTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create(username="s@x.com", email="s@x.com")
        self.client.force_login(self.user)

    def push(self, rtype):
        return _post(self.client, "/api/records/push", {"records": [{"id": str(uuid.uuid4()), "type": rtype, "ciphertext": "x", "iv": "y", "base_version": 0}]})

    def test_free_tier_one_book_one_tab(self):
        self.assertEqual(self.push("sheetbook").status_code, 200)
        self.assertEqual(self.push("sheettab").status_code, 200)
        r = self.push("sheettab")
        self.assertEqual(r.status_code, 402)
        self.assertEqual(r.json()["upgrade"], "sheets_pro")
        self.assertEqual(self.push("sheetbook").status_code, 402)
        self.assertEqual(self.push("transaction").status_code, 200)  # other records are unaffected

    def test_pro_unlimited(self):
        Entitlement.objects.create(user=self.user, sku="sheets_pro")
        for _ in range(3):
            self.assertEqual(self.push("sheettab").status_code, 200)
            self.assertEqual(self.push("sheetbook").status_code, 200)


class WebhookTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create(username="p@x.com", email="p@x.com")
        cfg.set_many({"cashfree_app_id": "app", "cashfree_secret": "cfsecret", "dodo_api_key": "k", "dodo_product_id": "pdt_1",
                      "dodo_webhook_secret": "whsec_" + base64.b64encode(b"dodo-secret-key").decode()})

    def tearDown(self):
        cache.clear()

    def test_cashfree_paid_and_refund(self):
        PaymentOrder.objects.create(order_id="po_1", user=self.user, provider="cashfree", sku="sheets_pro", amount_minor=49900, currency="INR")
        body = json.dumps({"type": "PAYMENT_SUCCESS_WEBHOOK", "data": {"order": {"order_id": "po_1", "order_amount": 499}, "payment": {"payment_status": "SUCCESS", "cf_payment_id": 77}}}).encode()
        ts = "1700000000000"
        sig = base64.b64encode(hmac.new(b"cfsecret", ts.encode() + body, hashlib.sha256).digest()).decode()
        bad = self.client.post("/api/pay/webhook/cashfree", data=body, content_type="application/json", HTTP_X_WEBHOOK_TIMESTAMP=ts, HTTP_X_WEBHOOK_SIGNATURE="nope")
        self.assertEqual(bad.status_code, 401)
        for _ in range(2):  # retried webhooks are no-ops
            r = self.client.post("/api/pay/webhook/cashfree", data=body, content_type="application/json", HTTP_X_WEBHOOK_TIMESTAMP=ts, HTTP_X_WEBHOOK_SIGNATURE=sig)
            self.assertEqual(r.status_code, 200)
        self.assertEqual(Entitlement.objects.filter(user=self.user, sku="sheets_pro").count(), 1)
        self.assertEqual(PaymentOrder.objects.get(pk="po_1").status, "paid")
        ref = json.dumps({"type": "REFUND_STATUS_WEBHOOK", "data": {"refund": {"order_id": "po_1", "refund_status": "SUCCESS", "cf_refund_id": "r1"}}}).encode()
        sig2 = base64.b64encode(hmac.new(b"cfsecret", ts.encode() + ref, hashlib.sha256).digest()).decode()
        self.client.post("/api/pay/webhook/cashfree", data=ref, content_type="application/json", HTTP_X_WEBHOOK_TIMESTAMP=ts, HTTP_X_WEBHOOK_SIGNATURE=sig2)
        from .payments import has_sku
        self.assertFalse(has_sku(self.user, "sheets_pro"))

    def test_dodo_standard_webhook(self):
        PaymentOrder.objects.create(order_id="po_2", user=self.user, provider="dodo", sku="sheets_pro", currency="USD")
        body = json.dumps({"type": "payment.succeeded", "data": {"payment_id": "pay_9", "total_amount": 999, "currency": "USD", "metadata": {"order_id": "po_2"}}}).encode()
        mid, ts = "msg_1", str(int(time.time()))
        sig = base64.b64encode(hmac.new(b"dodo-secret-key", f"{mid}.{ts}.".encode() + body, hashlib.sha256).digest()).decode()
        r = self.client.post("/api/pay/webhook/dodo", data=body, content_type="application/json", HTTP_WEBHOOK_ID=mid, HTTP_WEBHOOK_TIMESTAMP=ts, HTTP_WEBHOOK_SIGNATURE="v1," + sig)
        self.assertEqual(r.status_code, 200)
        self.assertTrue(Entitlement.objects.filter(user=self.user, sku="sheets_pro").exists())
        self.assertEqual(PaymentOrder.objects.get(pk="po_2").amount_minor, 999)
        self.assertEqual(PaymentEvent.objects.filter(provider="dodo").count(), 1)
        r = self.client.post("/api/pay/webhook/dodo", data=body, content_type="application/json", HTTP_WEBHOOK_ID=mid, HTTP_WEBHOOK_TIMESTAMP=ts, HTTP_WEBHOOK_SIGNATURE="v1,wrong")
        self.assertEqual(r.status_code, 401)

    def test_checkout_needs_phone_for_inr(self):
        self.client.force_login(self.user)
        r = _post(self.client, "/api/pay/checkout", {"sku": "sheets_pro", "rail": "inr", "phone": "12"})
        self.assertEqual(r.status_code, 400)
