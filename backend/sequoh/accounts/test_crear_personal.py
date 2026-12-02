import re
from io import StringIO

from allauth.account.models import EmailAddress
from django.contrib.auth import authenticate, get_user_model
from django.core.management import CommandError, call_command
from django.test import TestCase

from accounts.models import WelcomeStatus
from accounts.roles import is_admin, is_analyst, is_reception


def run(**options):
    out = StringIO()
    call_command('crear_personal', stdout=out, **options)
    return out.getvalue()


class CrearPersonalTests(TestCase):
    def test_creates_a_verified_staff_account_and_shows_its_password_once(self):
        out = run(email='Ana.Lab@UOH.cl', rol='analista', nombre='Ana', apellido='Lab')
        user = get_user_model().objects.get(email='ana.lab@uoh.cl')
        self.assertTrue(is_analyst(user))
        self.assertEqual((user.first_name, user.last_name), ('Ana', 'Lab'))
        # the cluster cannot send mail: no verification link and no welcome email pending
        self.assertTrue(EmailAddress.objects.get(user=user).verified)
        self.assertTrue(WelcomeStatus.objects.get(user=user).welcome_sent)
        password = re.search(r'contraseña (\S+)', out).group(1)
        self.assertEqual(authenticate(username=user.username, password=password), user)

    def test_an_existing_account_gets_the_role_and_keeps_its_password(self):
        user = get_user_model().objects.create_user(username='rosa', email='rosa@uoh.cl', password='la-de-siempre-123')
        out = run(email='rosa@uoh.cl', rol='admin', nombre='Rosa')
        self.assertTrue(is_admin(get_user_model().objects.get(pk=user.pk)))
        self.assertIn('no cambió', out)
        self.assertIsNone(re.search(r'contraseña [\w-]{16}', out))  # no new password printed
        self.assertIsNotNone(authenticate(username='rosa', password='la-de-siempre-123'))

    def test_each_role_and_a_taken_username(self):
        get_user_model().objects.create_user(username='recepcion', email='otra@uoh.cl')
        run(email='recepcion@uoh.cl', rol='recepcion', nombre='Raúl')
        user = get_user_model().objects.get(email='recepcion@uoh.cl')
        self.assertTrue(is_reception(user))
        self.assertNotEqual(user.username, 'recepcion')

    def test_rejects_a_bad_email_or_role(self):
        with self.assertRaises(CommandError):
            run(email='no-es-un-correo', rol='admin', nombre='X')
        with self.assertRaises(CommandError):
            run(email='x@uoh.cl', rol='cliente', nombre='X')
        self.assertFalse(get_user_model().objects.filter(email='x@uoh.cl').exists())
