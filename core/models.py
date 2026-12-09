from django.conf import settings
from django.db import models


class LoginCode(models.Model):
    """One-time email login code. Only an HMAC of the code is stored."""
    email = models.EmailField(db_index=True)
    code_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    used = models.BooleanField(default=False)


class Vault(models.Model):
    """Key material for a user's encrypted data. The server never sees the data key.

    wrapped_key = data key encrypted with a key derived from the vault passphrase.
    """
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="vault")
    kdf = models.JSONField()  # e.g. {"alg": "argon2id", "m": 65536, "t": 3, "p": 1}
    salt = models.CharField(max_length=64)
    wrapped_key = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class VaultKey(models.Model):
    """Extra ways to unlock: recovery keys (and passkeys later). Each wraps its own copy of the data key."""
    KINDS = [("recovery", "Recovery key"), ("passkey", "Passkey")]
    vault = models.ForeignKey(Vault, on_delete=models.CASCADE, related_name="keys")
    kind = models.CharField(max_length=16, choices=KINDS, default="recovery")
    label = models.CharField(max_length=64)
    wrapped_key = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)


class Record(models.Model):
    """One encrypted logical record (transaction, account, settings, ...).

    Plaintext columns are limited to what sync needs: type, period, version, timestamps.
    """
    id = models.UUIDField(primary_key=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="records")
    type = models.CharField(max_length=32)
    period = models.CharField(max_length=10, blank=True, default="")
    ciphertext = models.TextField(blank=True, default="")
    iv = models.CharField(max_length=32, blank=True, default="")
    version = models.PositiveIntegerField(default=1)
    deleted = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True, db_index=True)

    class Meta:
        indexes = [models.Index(fields=["user", "updated_at"], name="core_record_user_id_upd_idx")]


class GoogleIdentity(models.Model):
    """A Google account (by its stable `sub` id) linked to one of our users."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="google_identities")
    sub = models.CharField(max_length=255, unique=True)
    email = models.EmailField()
    linked_at = models.DateTimeField(auto_now_add=True)


# ---------- admin and monitoring ----------
# None of these hold financial data. Visitors are counted with a daily-rotating hash; no IP is stored.

class AdminGrant(models.Model):
    """An email allowed to see the admin dashboard. The owner (settings.OWNER_EMAIL) is always admin."""
    email = models.EmailField(unique=True)
    added_by = models.EmailField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)


class UserFlag(models.Model):
    """Admin override for a user. internal=True leaves the user out of dashboard stats;
    internal=False keeps them in even if their email matches settings.INTERNAL_EMAIL_MATCH."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="flag")
    internal = models.BooleanField(default=False)
    updated_by = models.EmailField(blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)


class Entitlement(models.Model):
    """A paid feature a user has unlocked (e.g. sku="layout_cockpit"). One row per purchase or grant.
    expires_at=None means it never expires (one-time unlock)."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="entitlements")
    sku = models.CharField(max_length=40, db_index=True)
    source = models.CharField(max_length=20, default="grant")  # grant | razorpay | promo
    ref = models.CharField(max_length=100, blank=True, default="")  # payment / order id from the provider
    amount_paise = models.PositiveIntegerField(default=0)
    granted_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["user", "sku"])]


class PageView(models.Model):
    """One HTML page view: where the visitor came from and what they saw."""
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    path = models.CharField(max_length=200)
    status = models.PositiveSmallIntegerField(default=200)
    ms = models.PositiveIntegerField(default=0)
    visitor = models.CharField(max_length=16, db_index=True)  # hash(secret, day, ip, user agent)
    user_id = models.IntegerField(null=True, blank=True)
    source = models.CharField(max_length=16)  # direct, search, ai, social, referral, email, internal, bot
    source_name = models.CharField(max_length=64, blank=True, default="")  # google, chatgpt, linkedin, utm source…
    referrer_host = models.CharField(max_length=120, blank=True, default="")
    utm_campaign = models.CharField(max_length=80, blank=True, default="")
    device = models.CharField(max_length=8, default="desktop")  # desktop, mobile, tablet, bot
    demo = models.BooleanField(default=False)  # a view of the live demo (/app?demo=1), counted apart from real use
    local = models.BooleanField(default=False)  # the app used before signing up (/app?local=1): real use, no account yet


class EndpointStat(models.Model):
    """Per-hour counters for every non-static request, grouped by route."""
    hour = models.DateTimeField()
    route = models.CharField(max_length=80)
    count = models.PositiveIntegerField(default=0)
    err4 = models.PositiveIntegerField(default=0)
    err5 = models.PositiveIntegerField(default=0)
    total_ms = models.BigIntegerField(default=0)
    max_ms = models.PositiveIntegerField(default=0)
    slow = models.PositiveIntegerField(default=0)  # over 1 second

    class Meta:
        constraints = [models.UniqueConstraint(fields=["hour", "route"], name="uniq_endpoint_hour")]


class ErrorEvent(models.Model):
    """A server error, a failed API call, or a browser-side error reported by the app."""
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    kind = models.CharField(max_length=8)  # server, api, client
    path = models.CharField(max_length=200)
    status = models.PositiveSmallIntegerField(default=0)
    message = models.CharField(max_length=300)
    detail = models.TextField(blank=True, default="")
    user_id = models.IntegerField(null=True, blank=True)


class UsageDaily(models.Model):
    """How many times a signed-in user did a named thing on a day (screen opened, button used).
    Event names are fixed labels from the app code; they never contain what the user typed."""
    day = models.DateField()
    user_id = models.IntegerField(null=True, blank=True)
    event = models.CharField(max_length=48)
    count = models.PositiveIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["day", "user_id", "event"], name="uniq_usage_day")]
        indexes = [models.Index(fields=["day", "event"], name="core_usage_day_event_idx")]


class Boot(models.Model):
    """One row per app process start. On a free host that sleeps, these are cold starts."""
    created_at = models.DateTimeField(auto_now_add=True)


class IndexNowPage(models.Model):
    """Fingerprint of each public page as last sent to IndexNow, so only changed pages are pinged."""
    path = models.CharField(max_length=200, primary_key=True)
    digest = models.CharField(max_length=64)
    pinged_at = models.DateTimeField(auto_now=True)


class IndexStatus(models.Model):
    """Google's index status for each public page, from the Search Console URL Inspection API."""
    path = models.CharField(max_length=200, primary_key=True)
    verdict = models.CharField(max_length=40, blank=True)  # PASS = indexed
    coverage = models.CharField(max_length=200, blank=True)  # e.g. "Crawled - currently not indexed"
    last_crawl = models.DateTimeField(null=True, blank=True)
    google_canonical = models.CharField(max_length=500, blank=True)
    checked_at = models.DateTimeField(auto_now=True)
    requested_at = models.DateTimeField(null=True, blank=True)  # an admin opened "Request indexing" in Search Console
    inspect_link = models.CharField(max_length=1000, blank=True, default="")  # Google's inspectionResultLink


class ChatMiss(models.Model):
    """A chat message the app couldn't handle well, or one the user undid. Used to improve the parser.
    The text is redacted in the browser before it's sent (amounts, dates and account names replaced) and no user is stored.
    Kept 30 days: indexed on created_at and purged by monitor._purge_old."""
    REASONS = [("failed", "No useful answer"), ("unknown", "Not understood"), ("no_match", "No matching row"), ("skipped", "Question skipped"),
               ("guessed", "Category guessed"), ("error", "Error"), ("undone", "Undone")]
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    reason = models.CharField(max_length=12, choices=REASONS)
    text = models.CharField(max_length=300)
    kind = models.CharField(max_length=24, blank=True, default="")  # what it was read as: entry, add_to, edit, query, chart…
    device = models.CharField(max_length=8, default="desktop")
    local = models.BooleanField(default=False)  # sent from the app before signing up
    internal = models.BooleanField(default=False)  # sent by an internal tester (see monitor.internal_user_ids); the user isn't stored


class SiteConfig(models.Model):
    """Small admin-editable settings (which app version users get, payment settings).

    Secret values (API keys, webhook secrets) are stored encrypted; see config_store.py.
    """
    key = models.CharField(max_length=64, primary_key=True)
    value = models.TextField(blank=True, default="")
    secret = models.BooleanField(default=False)
    updated_by = models.EmailField(blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)


class PaymentOrder(models.Model):
    """One checkout attempt. The amount is fixed by the server; the provider confirms payment by webhook."""
    order_id = models.CharField(max_length=64, primary_key=True)  # ours; also sent to the provider
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="payment_orders")
    provider = models.CharField(max_length=16)  # cashfree | dodo
    sku = models.CharField(max_length=40)
    amount_minor = models.PositiveIntegerField(default=0)  # paise or cents
    currency = models.CharField(max_length=3, default="INR")
    status = models.CharField(max_length=16, default="created")  # created | paid | failed | refunded
    provider_ref = models.CharField(max_length=100, blank=True, default="")  # provider's session / payment id
    session = models.CharField(max_length=300, blank=True, default="")  # Cashfree payment_session_id for the checkout page
    mode = models.CharField(max_length=8, default="test")  # test | live
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class PaymentEvent(models.Model):
    """Webhook log. A unique (provider, event_id) makes retried webhooks no-ops."""
    provider = models.CharField(max_length=16)
    event_id = models.CharField(max_length=120)
    kind = models.CharField(max_length=60, blank=True, default="")
    order_id = models.CharField(max_length=64, blank=True, default="")
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["provider", "event_id"], name="uniq_payment_event")]


class Nudge(models.Model):
    """A one-time reminder email already sent to a user (see core/nudge.py), so it never goes twice."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="nudges")
    kind = models.CharField(max_length=32)  # "inactive-24h"
    sent_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "kind"], name="uniq_nudge_user_kind")]
