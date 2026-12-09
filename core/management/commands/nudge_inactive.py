from django.core.management.base import BaseCommand

from core import nudge


class Command(BaseCommand):
    help = "Email a one-time reminder to people who signed up 1–7 days ago and haven't added anything yet."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="List who would get it; send nothing.")

    def handle(self, *args, dry_run=False, **opts):
        sent = nudge.send_due(dry_run=dry_run)
        self.stdout.write(f"Nudge: {'would send' if dry_run else 'sent'} {len(sent)} email(s).")
