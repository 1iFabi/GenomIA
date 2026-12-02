"""Three client accounts with finished SYNTHETIC results, for the usability evaluation (thesis).

Each account gets its own seed and a fixed CYP2C19 diplotype, so the form's clopidogrel task has a
different right answer per account. Re-running keeps the accounts, regenerates their results and
issues new passwords (shown once by the command, never stored)."""
import secrets

from allauth.account.models import EmailAddress
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from accounts.models import WelcomeStatus
from genoma.client_results import PATHOGENIC, PGX, populate_client_results
from genoma.models import AnalysisResult, Genotype

# account number, CYP2C19 diplotype (sets the clopidogrel answer), results seed, carries pathogenic variants
EVALUATION_PROFILES = ((1, '*1/*1', 107, True), (2, '*1/*2', 202, False), (3, '*2/*2', 303, True))
CYP2C19_PHENOTYPES = {diplotype: phenotype for diplotype, phenotype, _ in dict(
    (gene, options) for gene, options, _ in PGX)['CYP2C19']}


def _account(number):
    users = get_user_model().objects
    email = f'cuenta{number}@prueba.genomia.cl'
    user = users.filter(email__iexact=email).first() or users.create_user(
        username=f'cuenta{number}', email=email, first_name='Cuenta', last_name=str(number))
    password = secrets.token_urlsafe(9)
    user.set_password(password)
    user.save(update_fields=['password'])
    EmailAddress.objects.update_or_create(user=user, email=email, defaults={'verified': True, 'primary': True})
    # no welcome email for a test account
    WelcomeStatus.objects.get_or_create(user=user, defaults={'welcome_sent': True, 'sent_at': timezone.now()})
    return user, password


def _set_cyp2c19(user, diplotype):
    row = AnalysisResult.objects.get(participant__user=user, module='pharmacogenetics', payload__gene='CYP2C19')
    phenotype = CYP2C19_PHENOTYPES[diplotype]
    row.value_code, row.value_text = f'CYP2C19 {diplotype}', phenotype
    row.payload = row.payload | {'diplotype': diplotype, 'phenotype': phenotype}
    row.save(update_fields=['value_code', 'value_text', 'payload'])


def _drop_pathogenic(user):
    """The 'no pathogenic variants' case: the account keeps its other calls, none pathogenic."""
    AnalysisResult.objects.filter(participant__user=user, module='monogenic_risk').delete()
    Genotype.objects.filter(participant__user=user, variant__annotations__source_name='ClinVar',
                            variant__annotations__clinical_significance__in=PATHOGENIC).delete()


def create_evaluation_accounts(variant_count=500):
    """Create or refresh the three evaluation accounts; returns their credentials and sample codes."""
    accounts = []
    for number, diplotype, seed, pathogenic in EVALUATION_PROFILES:
        with transaction.atomic():
            user, password = _account(number)
            summary = populate_client_results(user, variant_count, seed=seed)
            _set_cyp2c19(user, diplotype)
            if not pathogenic:
                _drop_pathogenic(user)
        accounts.append({'number': number, 'username': user.username, 'email': user.email,
                         'password': password, 'sample_code': summary['sample_code']})
    return accounts
