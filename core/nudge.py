"""One reminder email for people who signed up but haven't added anything yet.

Sent once, 24 hours to 7 days after sign-up, to users with no passphrase (vault) and no saved transaction
(server records or the anonymous "save:transaction" count, which covers entries kept on their device).
Runs on each deploy/start (render.yaml) and from the admin page; Render's free plan has no cron.
"""
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db import IntegrityError
from django.utils import timezone

from .models import Nudge, Record, UsageDaily, Vault
from .seo import CONTACT_EMAIL

KIND = "inactive-24h"
SUBJECT = "Your PlannedOut month is one line away"
BODY = """Hi,

You signed up for PlannedOut but haven't added anything yet. Starting takes one line:

  450 groceries, 1200 petrol hdfc

Type that on Home and it's saved and categorised, and Home starts showing what's free to spend this month.
Or import the Excel sheet you already use: {site}/app?start=import

Pick up where you left off: {site}/app

Everything you enter is encrypted on your device before it's saved. We can't read it.

If something got in the way, tell us at {contact}. We read every message.

This is the only reminder we'll send.
The PlannedOut team
"""


def due_users(now=None):
    from .monitor import internal_user_ids
    now = now or timezone.now()
    User = get_user_model()
    candidates = User.objects.filter(date_joined__lte=now - timedelta(hours=24), date_joined__gte=now - timedelta(days=7)) \
        .exclude(email="").exclude(id__in=internal_user_ids()).exclude(nudges__kind=KIND)
    ids = list(candidates.values_list("id", flat=True))
    if not ids:
        return []
    active = set(Vault.objects.filter(user_id__in=ids).values_list("user_id", flat=True)) | \
        set(Record.objects.filter(user_id__in=ids, type="transaction", deleted=False).values_list("user_id", flat=True)) | \
        set(UsageDaily.objects.filter(user_id__in=ids, event="save:transaction").values_list("user_id", flat=True))
    return [u for u in candidates if u.id not in active]


def send_due(dry_run=False):
    """Returns the emails that were (or, with dry_run, would be) sent."""
    sent = []
    for u in due_users():
        if dry_run:
            sent.append(u.email)
            continue
        try:
            Nudge.objects.create(user=u, kind=KIND)  # claim first so two workers can't both send
        except IntegrityError:
            continue
        try:
            send_mail(SUBJECT, BODY.format(site=settings.SITE_URL, contact=CONTACT_EMAIL), settings.DEFAULT_FROM_EMAIL, [u.email])
            sent.append(u.email)
        except Exception:
            Nudge.objects.filter(user=u, kind=KIND).delete()  # try again next time
    return sent
