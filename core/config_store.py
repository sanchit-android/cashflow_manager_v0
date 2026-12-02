"""Admin-editable site settings, kept in the SiteConfig table.

Secrets (payment API keys, webhook secrets) are encrypted at rest with a key derived from DJANGO_SECRET_KEY,
so they never live in code or in the repo. Changing DJANGO_SECRET_KEY makes stored secrets unreadable:
re-enter them in Admin → Payments & version if that happens.
"""
import base64
import hashlib

from django.conf import settings
from django.core.cache import cache

# key -> (label, secret?)
PAYMENT_FIELDS = {
    "pay_inr_price": ("India price in ₹ (whole rupees)", False),
    "pay_usd_price": ("International price in $ (display only; Dodo charges its product's price)", False),
    "cashfree_mode": ("Cashfree mode: test or live", False),
    "cashfree_app_id": ("Cashfree App ID (x-client-id)", False),
    "cashfree_secret": ("Cashfree Secret key (x-client-secret, also signs webhooks)", True),
    "dodo_mode": ("Dodo mode: test or live", False),
    "dodo_api_key": ("Dodo API key", True),
    "dodo_webhook_secret": ("Dodo webhook signing secret (whsec_…)", True),
    "dodo_product_id": ("Dodo product id for Sheets Pro (pdt_…)", False),
}
DEFAULTS = {"ui_version": "v1", "pay_inr_price": "499", "pay_usd_price": "9.99", "cashfree_mode": "test", "dodo_mode": "test"}
CACHE_KEY = "siteconfig:v1"


def _fernet():
    from cryptography.fernet import Fernet
    raw = hashlib.sha256(("siteconfig:" + settings.SECRET_KEY).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(raw))


def _all():
    data = cache.get(CACHE_KEY)
    if data is None:
        from .models import SiteConfig
        data = {}
        for row in SiteConfig.objects.all():
            v = row.value
            if row.secret and v:
                try:
                    v = _fernet().decrypt(v.encode()).decode()
                except Exception:
                    v = ""  # secret key changed: the value has to be entered again
            data[row.key] = v
        cache.set(CACHE_KEY, data, 60)
    return data


def get(key, default=None):
    v = _all().get(key)
    if v in (None, ""):
        return DEFAULTS.get(key, default) if default is None else default
    return v


def set_many(values, by=""):
    from .models import SiteConfig
    for key, v in values.items():
        secret = PAYMENT_FIELDS.get(key, ("", False))[1]
        v = "" if v is None else str(v).strip()
        stored = _fernet().encrypt(v.encode()).decode() if (secret and v) else v
        SiteConfig.objects.update_or_create(key=key, defaults={"value": stored, "secret": secret, "updated_by": by})
    cache.delete(CACHE_KEY)


def ui_version():
    v = get("ui_version")
    return v if v in ("v1", "v2") else "v1"


def app_path():
    """Where signed-in users and public links should go: the version admins enabled."""
    return "/appv2" if ui_version() == "v2" else "/app"
