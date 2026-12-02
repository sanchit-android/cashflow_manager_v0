import os
from pathlib import Path

import dj_database_url

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-only-insecure-key")
DEBUG = os.environ.get("DJANGO_DEBUG", "0") == "1"
ALLOWED_HOSTS = [h for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",") if h]
if os.environ.get("RENDER_EXTERNAL_HOSTNAME"):
    ALLOWED_HOSTS.append(os.environ["RENDER_EXTERNAL_HOSTNAME"])
CSRF_TRUSTED_ORIGINS = [f"https://{h}" for h in ALLOWED_HOSTS if h not in ("localhost", "127.0.0.1")]

# Public address used for canonical links, sitemap and social previews.
# Pro features (paid layouts) are unlocked for everyone while this is on. Set PRO_PREVIEW=0 once payments are live.
PRO_PREVIEW = os.environ.get("PRO_PREVIEW", "1") == "1"
SITE_URL = os.environ.get("SITE_URL", "https://plannedout.in").rstrip("/")
# IndexNow key. Optional: if unset, a stable key is derived from DJANGO_SECRET_KEY.
INDEXNOW_KEY = os.environ.get("INDEXNOW_KEY", "")
# Google Search Console index checks (see core/gsc.py). Optional.
GSC_SERVICE_ACCOUNT_JSON = os.environ.get("GSC_SERVICE_ACCOUNT_JSON", "")
GSC_PROPERTY = os.environ.get("GSC_PROPERTY", "")

if not DEBUG and SECRET_KEY == "dev-only-insecure-key":
    raise RuntimeError("Set DJANGO_SECRET_KEY in production")

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.staticfiles",
    "core",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "core.middleware.SecurityHeadersMiddleware",
    "core.monitor.MonitorMiddleware",
]

# Admin dashboard: the owner is always an admin and can add others from the dashboard.
OWNER_EMAIL = os.environ.get("OWNER_EMAIL", "pravaha.ai@gmail.com")
# Free-tier database storage limit, for the usage gauge (Neon free = 0.5 GB).
# Users whose email contains any of these are internal testers by default (stats leave them out).
INTERNAL_EMAIL_MATCH = [m.strip().lower() for m in os.environ.get("INTERNAL_EMAIL_MATCH", "pravaha.ai").split(",") if m.strip()]
DB_SIZE_LIMIT_MB = int(os.environ.get("DB_SIZE_LIMIT_MB", "512"))

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [BASE_DIR / "templates"],
    "APP_DIRS": True,
    "OPTIONS": {"context_processors": [
        "django.template.context_processors.request",
        "django.contrib.auth.context_processors.auth",
        "core.context_processors.js_dir",
        "core.context_processors.app_url",
        "core.context_processors.site",
    ]},
}]

DATABASES = {
    "default": dj_database_url.config(
        default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}",
        conn_max_age=60,
        ssl_require=bool(os.environ.get("DATABASE_URL")),
    )
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
LANGUAGE_CODE = "en-in"
TIME_ZONE = "Asia/Kolkata"
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STATICFILES_DIRS = [BASE_DIR / "static"]
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"
                    if not DEBUG else "django.contrib.staticfiles.storage.StaticFilesStorage"},
}

LOGIN_URL = "/login/"
SESSION_COOKIE_AGE = 60 * 60 * 24 * 60  # 60 days; data stays locked behind the vault passphrase
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = False  # JS reads it to send X-CSRFToken
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = 60 * 60 * 24 * 30
    SECURE_CONTENT_TYPE_NOSNIFF = True

if os.environ.get("EMAIL_API_KEY"):
    # HTTPS email API (works on Render free, which blocks SMTP)
    EMAIL_BACKEND = "core.email_backend.HttpApiEmailBackend"
    EMAIL_API_PROVIDER = os.environ.get("EMAIL_API_PROVIDER", "brevo")
    EMAIL_API_KEY = os.environ["EMAIL_API_KEY"]
elif os.environ.get("EMAIL_HOST"):
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    EMAIL_HOST = os.environ["EMAIL_HOST"]
    EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "587"))
    EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "")
    EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
    EMAIL_USE_TLS = True
    EMAIL_TIMEOUT = 10
else:
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "no-reply@example.com")

# Google sign-in (optional; button appears when both are set)
GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "")

# Login-code limits
LOGIN_CODE_TTL_MINUTES = 10
LOGIN_CODE_MAX_ATTEMPTS = 5
LOGIN_CODES_PER_HOUR = 5

# Encrypted record limits
RECORD_MAX_BYTES = 64 * 1024
SHEET_RECORD_MAX_BYTES = 2 * 1024 * 1024  # one Sheets tab (encrypted)
RECORD_BATCH_MAX = 500
