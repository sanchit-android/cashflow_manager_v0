from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0012_indexstatus_requested_at"),
    ]

    operations = [
        migrations.AddField(
            model_name="indexstatus",
            name="inspect_link",
            field=models.CharField(blank=True, default="", max_length=1000),
        ),
    ]
