from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0011_chatmiss_internal"),
    ]

    operations = [
        migrations.AddField(
            model_name="indexstatus",
            name="requested_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
