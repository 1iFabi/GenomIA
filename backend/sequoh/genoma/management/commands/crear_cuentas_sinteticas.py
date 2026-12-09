"""Add SYNTHETIC accounts to the local dev database: internet-style usernames, no real names.

- Sign-ups: an account and nothing more (no Sample ID, no RUT), as after a real registration.
- Demo clients: a short Sample ID and a valid synthetic RUT, no purchase yet, so reception can find them,
  verify the RUT and confirm the payment (each one works once: confirming creates the purchase).

Safe to run again: accounts that already exist are left as they are.
"""
from datetime import timedelta

from allauth.account.models import EmailAddress
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from accounts.models import WelcomeStatus
from genoma.synthetic_import import _require_local_development
from participants.models import Participant
from profiles.models import Profile, normalize_rut

from .seed_dev import PASSWORD

# (username, days since sign-up, days since last login or None if never came back)
SIGNUPS = (
    ('pixelgato92', 41, 40), ('lunaroja_x', 33, None), ('trekker.del.sur', 27, 3),
    ('nachito_404', 19, 19), ('cafe.con.bits', 12, None), ('elotro_pablo', 8, 2),
    ('mora.en.linea', 5, None), ('zorrito_azul', 2, 1), ('kiwi_dev77', 1, None),
)
# (username, Sample ID, RUT, phone): RUT numbers outside any real range used here, check digit valid.
DEMO_CLIENTS = (
    ('tomate_rojo21', 'GX-DEMO01', '21000101-8', '+56900000101'),
    ('bici.urbana', 'GX-DEMO02', '21000102-6', '+56900000102'),
    ('nube_gris88', 'GX-DEMO03', '21000103-4', '+56900000103'),
)


class Command(BaseCommand):
    help = ('Add synthetic sign-ups (no service) and demo clients for reception (short Sample ID, '
            f'synthetic RUT, no purchase) to the local dev database. Password for all: "{PASSWORD}".')
    requires_system_checks = []

    def handle(self, *args, **options):
        _require_local_development()
        self.users, self.now, created = get_user_model().objects, timezone.now(), []
        with transaction.atomic():
            for username, joined, seen in SIGNUPS:
                if self.account(username, joined, seen):
                    created.append(username)
            for username, code, rut, phone in DEMO_CLIENTS:
                assert normalize_rut(rut) == rut, rut  # reception rejects an invalid check digit
                user = self.account(username, 3, 0)
                if user:
                    user.first_name, user.last_name = 'Cliente', f'Demo {code[-2:]}'  # reception shows a name
                    user.save(update_fields=['first_name', 'last_name'])
                    Profile.objects.create(user=user, rut=rut, phone=phone)
                    Participant.objects.create(user=user, participant_code=code)
                    created.append(f'{username} ({code}, RUT {rut})')
        self.stdout.write(self.style.SUCCESS(f'Created {len(created)}: {", ".join(created) or "none (already there)"}'))

    def account(self, username, joined, seen):
        """A verified CLIENTE account, or None when it already exists."""
        if self.users.filter(username=username).exists():
            return None
        email = f'{username}@genomia.dev'
        user = self.users.create_user(username=username, email=email, password=PASSWORD)  # signal gives CLIENTE
        user.date_joined = self.now - timedelta(days=joined)
        user.last_login = None if seen is None else self.now - timedelta(days=seen)
        user.save(update_fields=['date_joined', 'last_login'])
        EmailAddress.objects.create(user=user, email=email, verified=True, primary=True)
        WelcomeStatus.objects.create(user=user, welcome_sent=True, sent_at=user.date_joined)
        return user
