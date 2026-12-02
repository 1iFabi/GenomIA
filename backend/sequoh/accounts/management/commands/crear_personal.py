import re
import secrets

from allauth.account.models import EmailAddress
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import transaction
from django.utils import timezone

from accounts.models import WelcomeStatus
from accounts.roles import grant_admin_role, grant_analyst_role, grant_reception_role

ROLES = {'admin': grant_admin_role, 'analista': grant_analyst_role, 'recepcion': grant_reception_role}


def _free_username(email):
    users = get_user_model().objects
    base = re.sub(r'[^\w.@+-]', '', email.split('@')[0])[:140] or 'personal'
    username, n = base, 1
    while users.filter(username__iexact=username).exists():
        n += 1
        username = f'{base}{n}'
    return username


class Command(BaseCommand):
    help = ('Crea una cuenta de personal (admin, analista o recepción) ya verificada, para un servidor que no '
            'envía correos. La contraseña nueva se muestra solo aquí. Si el correo ya tiene cuenta, solo le da '
            'el rol y no cambia su contraseña.')

    def add_arguments(self, parser):
        parser.add_argument('--email', required=True)
        parser.add_argument('--rol', required=True, choices=sorted(ROLES))
        parser.add_argument('--nombre', required=True)
        parser.add_argument('--apellido', default='')

    def handle(self, *args, email, rol, nombre, apellido, **options):
        email = email.strip().lower()
        try:
            validate_email(email)
        except ValidationError as error:
            raise CommandError(f'Correo no válido: {email}') from error
        password = None
        with transaction.atomic():
            user = get_user_model().objects.filter(email__iexact=email).first()
            if user is None:
                password = secrets.token_urlsafe(12)
                user = get_user_model().objects.create_user(
                    username=_free_username(email), email=email, password=password,
                    first_name=nombre, last_name=apellido)
            EmailAddress.objects.update_or_create(user=user, email=email, defaults={'verified': True, 'primary': True})
            # the welcome email is for clients; staff must not wait on a mail the server cannot send
            WelcomeStatus.objects.update_or_create(user=user, defaults={'welcome_sent': True, 'sent_at': timezone.now()})
            ROLES[rol](user)
        if password:
            self.stdout.write(f'{email} ({rol}): usuario {user.username}  contraseña {password}')
            self.stdout.write(self.style.WARNING('Anota la contraseña: no se guarda en ninguna parte.'))
        else:
            self.stdout.write(f'{email} ya tenía cuenta: ahora es {rol}. Su contraseña no cambió.')
