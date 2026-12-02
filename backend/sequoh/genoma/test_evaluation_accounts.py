from io import StringIO

from allauth.account.models import EmailAddress
from django.contrib.auth import authenticate, get_user_model
from django.core.management import CommandError, call_command
from rest_framework.test import APITestCase

from genoma.client_results import PATHOGENIC, read_client_results
from genoma.evaluation_accounts import EVALUATION_PROFILES, create_evaluation_accounts
from genoma import test_client_results


class EvaluationAccountsTests(APITestCase):
    setUp = test_client_results.ClientResultsTests.setUp  # the same synthetic ClinVar pool and population catalog

    def test_three_verified_clients_with_finished_results_and_clopidogrel(self):
        accounts = create_evaluation_accounts(variant_count=40)
        self.assertEqual([a['email'] for a in accounts],
                         ['cuenta1@prueba.genomia.cl', 'cuenta2@prueba.genomia.cl', 'cuenta3@prueba.genomia.cl'])
        phenotypes = set()
        for account, (_, diplotype, _, _) in zip(accounts, EVALUATION_PROFILES):
            user = authenticate(username=account['username'], password=account['password'])
            self.assertIsNotNone(user, account['email'])
            self.assertTrue(EmailAddress.objects.get(user=user).verified)
            results = read_client_results(user)
            self.assertIsNotNone(results)
            cyp = next(p for p in results['modules']['pharmacogenetics'] if p['gene'] == 'CYP2C19')
            self.assertIn('Clopidogrel', cyp['drugs'])
            self.assertEqual(cyp['diplotype'], diplotype)
            phenotypes.add(cyp['phenotype'])
        self.assertEqual(len(phenotypes), 3)  # each account answers the clopidogrel task differently

    def test_account_two_shows_no_pathogenic_variants_and_the_others_do(self):
        accounts = create_evaluation_accounts(variant_count=40)
        counts = []
        for account in accounts:
            user = authenticate(username=account['username'], password=account['password'])
            results = read_client_results(user)
            counts.append(len(results['modules']['monogenic_risk']))
            if account['number'] == 2:
                pathogenic = [v for v in results['variants'] if v['clinical_significance'] in PATHOGENIC]
                self.assertEqual(pathogenic, [])  # not even in the raw variant list
        self.assertEqual(counts[1], 0)
        self.assertGreater(counts[0], 0)
        self.assertGreater(counts[2], 0)

    def test_rerun_keeps_the_accounts_and_issues_new_passwords(self):
        first = create_evaluation_accounts(variant_count=40)
        second = create_evaluation_accounts(variant_count=40)
        self.assertEqual([a['username'] for a in first], [a['username'] for a in second])
        self.assertIsNone(authenticate(username=first[0]['username'], password=first[0]['password']))
        self.assertIsNotNone(authenticate(username=second[0]['username'], password=second[0]['password']))

    def test_command_refuses_a_server_database_unless_told_so(self):
        # The test database is not a verified local development one, like the cluster's.
        with self.assertRaises(CommandError):
            call_command('crear_cuentas_evaluacion', variantes=40, stdout=StringIO())
        self.assertFalse(get_user_model().objects.filter(email__endswith='@prueba.genomia.cl').exists())
        out = StringIO()
        call_command('crear_cuentas_evaluacion', variantes=40, servidor=True, stdout=out)
        self.assertEqual(get_user_model().objects.filter(email__endswith='@prueba.genomia.cl').count(), 3)
        self.assertIn('cuenta3@prueba.genomia.cl', out.getvalue())
