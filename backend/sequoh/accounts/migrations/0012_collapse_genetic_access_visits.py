from datetime import timedelta

from django.db import migrations

VISIT_WINDOW = timedelta(minutes=30)  # Same window as accounts.audit.VISIT_WINDOW at the time of writing.


def collapse_visits(apps, schema_editor):
    """Keep one row per visit, as record_genetic_access now writes them; cohort reads live in the log stream only."""
    Log = apps.get_model('accounts', 'GeneticDataAccessLog')
    Log.objects.filter(resource='ancestry_cohort').delete()
    visit_start, repeats = {}, []
    for pk, actor, subject, resource, outcome, at in Log.objects.order_by('created_at', 'pk').values_list(
            'pk', 'actor_user_id', 'subject_user_id', 'resource', 'outcome', 'created_at').iterator():
        key = (actor, subject, resource, outcome)
        start = visit_start.get(key)
        if start is not None and at - start < VISIT_WINDOW:
            repeats.append(pk)
        else:
            visit_start[key] = at
    for i in range(0, len(repeats), 1000):
        Log.objects.filter(pk__in=repeats[i:i + 1000]).delete()


class Migration(migrations.Migration):
    dependencies = [('accounts', '0011_genetic_data_access_log')]

    operations = [migrations.RunPython(collapse_visits, migrations.RunPython.noop)]
