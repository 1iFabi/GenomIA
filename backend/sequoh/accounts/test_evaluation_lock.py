import json

from allauth.account.models import EmailAddress
from django.contrib.auth import authenticate, get_user_model
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.csrf import CSRF_COOKIE_NAME


class EvaluationAccountLockTests(TestCase):
    """The usability evaluation shares cuenta1..3@prueba.genomia.cl among many people: none of them may
    lock the others out (password, username), wipe the account (delete) or leave their own data in it
    (purchase profile)."""

    password = 'Compartida-123!'

    def setUp(self):
        cache.clear()  # the login throttle counts across tests otherwise
        self.client = APIClient()

    def _login_as(self, email):
        user = get_user_model().objects.create_user(username=email.split('@')[0], email=email, password=self.password)
        EmailAddress.objects.create(user=user, email=email, verified=True, primary=True)
        self.client.post('/api/auth/login/', data=json.dumps({'username': email, 'password': self.password}),
                         content_type='application/json')
        self.client.get('/api/auth/csrf/')
        return user

    def _send(self, method, url, body):
        return getattr(self.client, method)(url, data=json.dumps(body), content_type='application/json',
                                            HTTP_X_CSRFTOKEN=self.client.cookies[CSRF_COOKIE_NAME].value)

    def _try_everything(self):
        return [
            self._send('post', '/api/auth/me/change-password/', {
                'current_password': self.password, 'new_password': 'Otra-Clave-456!', 'confirm_password': 'Otra-Clave-456!'}),
            self._send('delete', '/api/auth/me/delete-account/', {'password': self.password, 'confirmation': 'eliminar'}),
            self._send('post', '/api/auth/me/purchase-profile/', {'rut': '11.111.111-1', 'phone': '+56911111111'}),
            self._send('patch', '/api/auth/me/', {'username': 'mio'}),
        ]

    def test_an_evaluator_cannot_change_delete_or_fill_a_shared_account(self):
        user = self._login_as('cuenta1@prueba.genomia.cl')
        for response in self._try_everything():
            self.assertEqual(response.status_code, 403, response.content)
            self.assertIn('cuenta de prueba', response.json()['error'].lower())
        user.refresh_from_db()
        self.assertTrue(user.is_active)
        self.assertEqual(authenticate(username=user.username, password=self.password), user)

    def test_a_normal_account_still_can(self):
        self._login_as('ana@uoh.cl')
        change = self._try_everything()[0]
        self.assertEqual(change.status_code, 200, change.content)
