import json

from allauth.account.models import EmailAddress
from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from accounts.csrf import CSRF_COOKIE_NAME
from genoma import test_client_results
from genoma.client_results import populate_client_results
from genoma.models import AnalysisResult, Genotype
from participants.models import Participant
from profiles.models import Profile
from services.models import Sample

PASSWORD = 'Borrar-Cuenta-123!'


class DeleteAccountKeepsGenomicDataTests(APITestCase):
    setUp_results = test_client_results.ClientResultsTests.setUp  # synthetic variant pool and populations

    def setUp(self):
        self.setUp_results()
        self.user.set_password(PASSWORD)
        self.user.first_name, self.user.last_name = 'Ana', 'Pérez'
        self.user.save()
        EmailAddress.objects.create(user=self.user, email=self.user.email, verified=True, primary=True)
        populate_client_results(self.user, 40, seed=7)  # purchase, RUT, Sample ID, samples and results

    def delete_account(self):
        login = self.client.post('/api/auth/login/', {'username': self.user.email, 'password': PASSWORD},
                                 format='json')
        self.assertEqual(login.status_code, 200)
        return self.client.delete('/api/auth/me/delete-account/',
                                  data=json.dumps({'confirmation': 'ELIMINAR', 'password': PASSWORD}),
                                  content_type='application/json',
                                  HTTP_X_CSRFTOKEN=self.client.cookies[CSRF_COOKIE_NAME].value)

    def test_client_with_results_deletes_account_and_the_genomic_data_stays_unlinked(self):
        participant = Participant.objects.get(user=self.user)
        old_codes = {participant.participant_code, *Sample.objects.filter(participant=participant)
                     .values_list('sample_code', flat=True)}
        results = AnalysisResult.objects.filter(participant=participant).count()
        genotypes = Genotype.objects.filter(participant=participant).count()
        self.assertGreater(results, 0)

        self.assertEqual(self.delete_account().status_code, 200)

        user = User.objects.get(pk=self.user.pk)
        self.assertFalse(user.is_active)
        self.assertFalse(user.has_usable_password())
        self.assertEqual((user.email, user.first_name, user.last_name), ('', '', ''))
        self.assertNotIn('results-client', user.username)
        self.assertFalse(Profile.objects.filter(user=user).exists())  # RUT and phone
        self.assertFalse(EmailAddress.objects.filter(user=user).exists())
        # The genomic data stays, under codes the person never received.
        participant.refresh_from_db()
        self.assertEqual(AnalysisResult.objects.filter(participant=participant).count(), results)
        self.assertEqual(Genotype.objects.filter(participant=participant).count(), genotypes)
        new_codes = {participant.participant_code, *Sample.objects.filter(participant=participant)
                     .values_list('sample_code', flat=True)}
        self.assertFalse(old_codes & new_codes)
        # The same email can register again.
        self.assertFalse(User.objects.filter(email__iexact='results@example.com').exists())
        self.assertEqual(self.client.post('/api/auth/login/', {'username': 'results@example.com',
                                                               'password': PASSWORD}, format='json').status_code, 400)
