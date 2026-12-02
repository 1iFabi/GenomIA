from django.core.management.base import BaseCommand, CommandError

from genoma.evaluation_accounts import create_evaluation_accounts
from genoma.synthetic_import import _require_local_development


class Command(BaseCommand):
    help = ('Crea o renueva las 3 cuentas de la evaluación de usabilidad (cuenta1..3@prueba.genomia.cl) '
            'con resultados SINTÉTICOS terminados. Cada corrida regenera sus resultados y les da '
            'contraseñas nuevas, que se muestran solo aquí. Solo desarrollo.')

    def add_arguments(self, parser):
        parser.add_argument('--variantes', type=int, default=500)

    def handle(self, *args, variantes, **options):
        _require_local_development()
        try:
            accounts = create_evaluation_accounts(variantes)
        except ValueError as error:
            raise CommandError(str(error)) from error
        for a in accounts:
            self.stdout.write(f"Cuenta {a['number']}: {a['email']}  contraseña {a['password']}  "
                              f"muestra {a['sample_code']}")
        self.stdout.write(self.style.WARNING('Anota las contraseñas: no se guardan en ninguna parte.'))
