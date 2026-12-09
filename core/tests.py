import json

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from .models import AdminGrant, PageView, UsageDaily
from .monitor import classify

User = get_user_model()
OWNER = "pravaha.ai@gmail.com"


def _post(client, url, body, method="post"):
    return getattr(client, method)(url, data=json.dumps(body), content_type="application/json")


@override_settings(OWNER_EMAIL=OWNER)
class AdminAccessTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create(username=OWNER, email=OWNER)
        self.other = User.objects.create(username="a@b.com", email="a@b.com")

    def test_non_admin_gets_404(self):
        self.client.force_login(self.other)
        for path in ("/api/admin/tech", "/api/admin/business", "/api/admin/admins"):
            self.assertEqual(self.client.get(path).status_code, 404)
        self.assertFalse(self.client.get("/api/vault").json()["is_admin"])

    def test_owner_sees_dashboards(self):
        self.client.force_login(self.owner)
        self.assertTrue(self.client.get("/api/vault").json()["is_admin"])
        self.client.get("/")  # creates a page view
        t = self.client.get("/api/admin/tech?days=7").json()
        self.assertIn("traffic", t)
        self.assertIn("db", t)
        b = self.client.get("/api/admin/business?days=30").json()
        self.assertEqual(b["kpis"]["users"], 1)  # the owner matches pravaha.ai, so is internal
        self.assertEqual(b["internal_users"], 1)

    def test_traffic_explorer(self):
        self.client.force_login(self.other)
        AdminGrant.objects.create(email="a@b.com")
        self.client.logout()
        self.client.get("/", HTTP_REFERER="https://www.google.com/", HTTP_USER_AGENT="Mozilla/5.0")
        self.client.get("/features/", HTTP_REFERER="http://testserver/", HTTP_USER_AGENT="Mozilla/5.0 (iPhone) Mobile")
        self.client.force_login(self.other)
        d = self.client.get("/api/admin/traffic?days=7&split=source").json()
        self.assertEqual(d["group"], "day")
        self.assertEqual(len(d["labels"]), 7)
        self.assertEqual(sum(d["series"]["views"]), 2)
        self.assertEqual(d["totals"]["visits"], d["totals"]["visitors"])
        self.assertIn("search", [s["name"] for s in d["split"]])
        d = self.client.get("/api/admin/traffic?days=1&source=search").json()
        self.assertEqual(d["group"], "hour")
        self.assertEqual((d["totals"]["visits"], d["totals"]["views"]), (1, 1))
        feat = self.client.get("/api/admin/traffic?path=/features").json()["totals"]
        self.assertEqual((feat["visits"], feat["visitors"], feat["views"]), (1, 1, 1))
        self.client.logout()
        self.client.get("/", HTTP_USER_AGENT="GPTBot/1.0")
        self.client.force_login(self.other)
        only_bots = self.client.get("/api/admin/traffic?days=7&sources=bot&split=bot").json()
        self.assertEqual((only_bots["totals"]["views"], only_bots["totals"]["bots"]), (0, 1))
        self.assertEqual(only_bots["split"][0]["name"], "GPTBot (OpenAI)")
        both = self.client.get("/api/admin/traffic?days=7&sources=search,bot").json()
        self.assertEqual((both["totals"]["visits"], both["totals"]["bots"]), (1, 1))
        self.client.logout()
        self.client.get("/app?demo=1", HTTP_REFERER="https://chatgpt.com/", HTTP_USER_AGENT="Mozilla/5.0")
        self.client.force_login(self.other)
        d = self.client.get("/api/admin/traffic?days=7&split=source").json()
        self.assertEqual((d["totals"]["visits"], d["totals"]["demo_visits"]), (2, 1))  # demo kept apart from people
        self.assertEqual(d["breakdown"]["demo_sources"][0]["label"], "ai")
        self.assertIn("demo", [s["name"] for s in d["split"]])
        no_demo = self.client.get("/api/admin/traffic?days=7&audience=people").json()
        self.assertEqual(no_demo["totals"]["demo_visits"], 0)
        demo_only = self.client.get("/api/admin/traffic?days=7&audience=demo").json()
        self.assertEqual((demo_only["totals"]["visits"], demo_only["totals"]["demo_visits"]), (0, 1))

    def test_internal_users_left_out_of_stats(self):
        self.client.force_login(self.owner)
        internal = self.client.get("/api/admin/internal").json()["users"]
        self.assertEqual([u["email"] for u in internal], [OWNER])
        _post(self.client, "/api/admin/internal", {"email": "a@b.com", "internal": True})
        UsageDaily.objects.create(day=__import__("datetime").date.today(), user_id=self.other.id, event="tab:month", count=3)
        b = self.client.get("/api/admin/business?days=30").json()
        self.assertEqual(b["kpis"]["users"], 0)
        self.assertEqual(b["tabs"][0]["count"], 0)
        # an admin can put a default-internal user back into the stats
        r = _post(self.client, "/api/admin/internal", {"email": OWNER, "internal": False}).json()
        self.assertEqual([u["email"] for u in r["users"]], ["a@b.com"])
        self.assertEqual(self.client.get("/api/admin/business").json()["kpis"]["users"], 1)
        self.assertEqual(_post(self.client, "/api/admin/internal", {"email": "x@y.com", "internal": True}).status_code, 404)

    def test_owner_adds_admin_and_cannot_be_removed(self):
        self.client.force_login(self.owner)
        r = _post(self.client, "/api/admin/admins", {"email": "A@B.com"})
        self.assertEqual([a["email"] for a in r.json()["admins"]], [OWNER, "a@b.com"])
        # the new admin can now see the dashboard and add others, but can't remove the owner
        self.client.force_login(self.other)
        self.assertEqual(self.client.get("/api/admin/tech").status_code, 200)
        self.assertEqual(_post(self.client, "/api/admin/admins", {"email": OWNER}, "delete").status_code, 400)
        _post(self.client, "/api/admin/admins", {"email": "a@b.com"}, "delete")
        self.assertFalse(AdminGrant.objects.exists())


class TrackingTests(TestCase):
    def test_telemetry_counts_events_and_rejects_bad_names(self):
        u = User.objects.create(username="x@y.com", email="x@y.com")
        self.client.force_login(u)
        _post(self.client, "/api/telemetry", {"events": {"tab:month": 2, "Bad Name ₹500": 1}})
        _post(self.client, "/api/telemetry", {"events": {"tab:month": 1}})
        self.assertEqual(UsageDaily.objects.get(event="tab:month").count, 3)
        self.assertEqual(UsageDaily.objects.count(), 1)

    def test_page_view_source(self):
        self.client.get("/", HTTP_REFERER="https://www.google.com/", HTTP_USER_AGENT="Mozilla/5.0 (iPhone; Mobile)")
        self.client.get("/", HTTP_USER_AGENT="Mozilla/5.0 (compatible; GPTBot/1.1)")
        pv = list(PageView.objects.order_by("id").values_list("source", "source_name", "device"))
        self.assertEqual(pv, [("search", "google", "mobile"), ("bot", "GPTBot (OpenAI)", "bot")])

    def test_demo_counted_apart(self):
        ua = "Mozilla/5.0"
        self.client.get("/", HTTP_REFERER="https://www.google.com/", HTTP_USER_AGENT=ua)
        self.client.get("/demo/", HTTP_USER_AGENT=ua)
        self.client.get("/app?demo=1", HTTP_REFERER="https://chatgpt.com/", HTTP_USER_AGENT=ua)
        self.client.get("/", HTTP_USER_AGENT="Mozilla/5.0 (compatible; GPTBot/1.1)")
        self.assertEqual(list(PageView.objects.order_by("id").values_list("source", "demo")),
                         [("search", False), ("ai", True), ("bot", False)])
        self.assertEqual(UsageDaily.objects.count(), 0)

    def test_vulnerability_scanners_are_bots(self):
        from django.core.cache import cache
        ua = "Mozilla/5.0 (X11; Linux x86_64) Scanner-test"
        self.client.get("/", HTTP_USER_AGENT=ua)  # loaded the home page first...
        self.client.get("/.env", HTTP_USER_AGENT=ua)  # ...then probed for secrets
        self.client.get("/about/", HTTP_USER_AGENT=ua)
        self.client.get("/wp-login.php", HTTP_USER_AGENT="Mozilla/5.0 other")
        self.client.get("/calculators/", HTTP_USER_AGENT="Mozilla/5.0 real person")
        rows = list(PageView.objects.order_by("id").values_list("path", "source", "source_name"))
        self.assertEqual([r[1] for r in rows], ["bot", "bot", "bot", "bot", "direct"])
        self.assertEqual(rows[0][2], "Vulnerability scanner")
        cache.clear()

    def test_using_the_app_without_an_account(self):
        page = self.client.get("/app?local=1", HTTP_USER_AGENT="Mozilla/5.0 local")
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "No account needed")
        pv = PageView.objects.get(path="/app")
        self.assertEqual((pv.local, pv.demo), (True, False))
        # event counts are accepted with no user, only from the no-account app; errors are not
        self.assertEqual(_post(self.client, "/api/telemetry", {"events": {"save:transaction": 2}}).status_code, 401)
        r = self.client.post("/api/telemetry", data=json.dumps({"events": {"save:transaction": 2, "x": 999},
                             "errors": [{"message": "boom"}]}), content_type="application/json", HTTP_X_PLANNEDOUT_LOCAL="1")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(UsageDaily.objects.get(event="save:transaction").user_id, None)
        self.assertEqual(UsageDaily.objects.get(event="x").count, 50)
        # signed-in users go to their own app, which offers to move the browser data in
        u = User.objects.create(username="l@y.com", email="l@y.com")
        self.client.force_login(u)
        self.assertEqual(self.client.get("/app?local=1")["Location"], "/app")

    def test_start_free_needs_no_sign_up(self):
        self.assertContains(self.client.get("/"), 'href="/app?local=1"')
        self.assertContains(self.client.get("/calculators/emergency-fund/"), "data-continue")

    def test_classify(self):
        self.assertEqual(classify("", "utm_source=chatgpt.com", "plannedout.in")[:2], ("ai", "chatgpt"))
        self.assertEqual(classify("https://www.perplexity.ai/search", "", "plannedout.in")[:2], ("ai", "perplexity"))
        self.assertEqual(classify("https://plannedout.in/about/", "", "plannedout.in")[0], "internal")
        self.assertEqual(classify("https://lnkd.in/x", "", "plannedout.in")[:2], ("social", "linkedin"))
        self.assertEqual(classify("https://someblog.com/post", "", "plannedout.in")[:2], ("referral", "someblog.com"))
        self.assertEqual(classify("", "", "plannedout.in")[0], "direct")


class CalculatorTests(TestCase):
    def test_pages_render_and_are_in_sitemap(self):
        from . import seo
        self.assertEqual(self.client.get("/calculators/").status_code, 200)
        for slug in seo.CALCULATORS:
            r = self.client.get(f"/calculators/{slug}/")
            self.assertContains(r, f'data-calc="{slug}"')
            self.assertContains(r, "FAQPage")
            self.assertContains(r, "Related guides")
            self.assertContains(r, '<html lang="en">')
        home = self.client.get("/")
        self.assertEqual(len(seo.GUIDES), 17)
        for slug, g in seo.GUIDES.items():
            self.assertContains(home, f'href="/{slug}/"')
            r = self.client.get(f"/{slug}/")
            self.assertContains(r, "<h1>")
            self.assertContains(r, "FAQPage")
            self.assertContains(r, '"@type": "Article"')
            self.assertContains(r, "/calculators/")
            self.assertContains(r, '<table class="compare">')
            self.assertContains(r, 'href="/app?demo=1"')
            expected_lang = "en-IN" if slug in seo.INDIA_GUIDES else "en"
            self.assertContains(r, f'<html lang="{expected_lang}">')
        for tpl_slug in ("indian-household-budget-template", "excel-budget-alternative"):
            tr = self.client.get(f"/{tpl_slug}/")
            self.assertContains(tr, 'href="/download/xlsx/"')
            self.assertContains(tr, 'href="/download/csv/"')
            self.assertContains(tr, "/app?local=1&amp;start=import")
        dl = self.client.get("/download/xlsx/")
        self.assertEqual(dl.status_code, 302)
        self.assertIn("indian-household-budget-template.xlsx", dl["Location"])
        self.assertTrue(UsageDaily.objects.filter(event="template:xlsx").exists())
        self.assertIn("monthly-budget-template.csv", self.client.get("/download/csv/")["Location"])
        self.assertEqual(self.client.get("/download/zip/").status_code, 404)
        hz = self.client.get("/healthz")
        self.assertEqual((hz.status_code, hz.content, hz["Cache-Control"]), (200, b"ok", "no-store"))
        games = self.client.get("/budget-games/")
        self.assertContains(games, "Pong")
        self.assertContains(self.client.get("/features/"), 'id="games"')
        self.assertContains(self.client.get("/changelog/"), "Games on the Month screen")
        self.assertContains(home, 'href="/budget-games/"')
        self.assertIn("/budget-games/", seo.public_paths())
        self.assertContains(self.client.get("/about/"), "AboutPage")
        self.assertContains(self.client.get("/contact/"), "ContactPage")
        self.assertContains(self.client.get("/privacy/"), "FAQPage")
        manifest = self.client.get("/manifest.webmanifest")
        self.assertEqual(manifest.status_code, 200)
        self.assertEqual(manifest.json()["short_name"], "PlannedOut")
        self.assertIn("max-age=300", home.headers.get("Cache-Control", ""))
        self.assertEqual(self.client.get("/login/").headers.get("Cache-Control"), "no-store")
        self.assertEqual(self.client.get("/calculators/nope/").status_code, 404)
        sitemap = self.client.get("/sitemap.xml")
        self.assertContains(sitemap, "/calculators/emergency-fund/")
        self.assertContains(sitemap, "/budget-app-without-sms-india/")
        self.assertContains(sitemap, "/first-salary-budget-planner-india/")
        self.assertContains(sitemap, "/festival-wedding-budget-planner-india/")
        self.assertContains(sitemap, "/child-education-savings-planner-india/")
        self.assertContains(sitemap, "/indian-household-budget-template/")
        self.assertContains(sitemap, "/freelance-irregular-income-budget/")
        self.assertContains(sitemap, "/sinking-funds-guide/")
        llms = self.client.get("/llms.txt")
        self.assertContains(llms, "Sinking fund calculator")
        self.assertContains(llms, "Private YNAB & Mint alternative")
        self.assertContains(llms, "First-salary planner (India)")
        self.assertContains(llms, "Sinking funds guide")
        self.assertContains(self.client.get("/"), "month-overview.webp")
        self.assertContains(self.client.get("/"), "transactions-sheet.webp")
        self.assertContains(self.client.get("/budget-planner-india/"), "month-overview.webp")
        self.assertContains(self.client.get("/budget-planner-india/"), "transactions-sheet.webp")
        self.assertContains(self.client.get("/excel-budget-alternative/"), "transactions-sheet.webp")
        self.assertContains(self.client.get("/budget-app-without-sms-india/"), "transactions-sheet.webp")

    def test_features_themes_changelog_and_embed(self):
        from . import seo
        for path, marker in (("/features/", "featureList"), ("/themes/", "Monsoon Sky"), ("/changelog/", "dateModified")):
            r = self.client.get(path)
            self.assertContains(r, marker)
            self.assertContains(self.client.get("/sitemap.xml"), path)
        self.assertContains(self.client.get("/themes/"), "FAQPage")
        # Screenshots exist only after scripts/make_theme_shots.py runs for the current themes; until then
        # each theme falls back to a colour preview.
        if seo.THEME_SHOTS:
            k = sorted(seo.THEME_SHOTS)[0]
            self.assertContains(self.client.get("/themes/"), f"screenshots/themes/{k}.webp")
            self.assertContains(self.client.get("/themes/"), "ImageObject")
            self.assertContains(self.client.get("/themes/"), "data-lightbox")
            self.assertContains(self.client.get("/themes/"), "lightbox.js")
        self.assertEqual(len(seo.THEMES), 5)
        self.assertNotIn("Five themes", self.client.get("/").content.decode())
        llms = self.client.get("/llms.txt")
        self.assertContains(llms, "/themes/")
        self.assertContains(llms, "custom theme builder")
        for slug in seo.CALCULATORS:
            page = self.client.get(f"/calculators/{slug}/")
            self.assertContains(page, "Common mistakes")
            self.assertContains(page, "data-share")
            self.assertContains(page, f"/embed/{slug}/")
            self.assertContains(page, '<table class="compare">')
            e = self.client.get(f"/embed/{slug}/")
            self.assertContains(e, f'data-calc="{slug}"')
            self.assertContains(e, "noindex")
            self.assertRegex(e.content.decode(), rf'rel="canonical" href="[^"]*/calculators/{slug}/"')
            self.assertIn("frame-ancestors *", e.headers["Content-Security-Policy"])
            self.assertNotIn("X-Frame-Options", e.headers)
        self.assertIn("frame-ancestors 'none'", self.client.get("/calculators/").headers["Content-Security-Policy"])
        self.assertEqual(self.client.get("/embed/nope/").status_code, 404)

    def test_sitemap_lastmod_from_indexnow(self):
        from .models import IndexNowPage
        IndexNowPage.objects.create(path="/about/", digest="x")
        body = self.client.get("/sitemap.xml").content.decode()
        self.assertIn("/about/</loc><lastmod>", body)
        self.assertIn("/contact/</loc></url>", body)

    def test_calc_use_counts_anonymously(self):
        _post(self.client, "/api/calc-use", {"calc": "emergency-fund"})
        _post(self.client, "/api/calc-use", {"calc": "emergency-fund"})
        self.assertEqual(_post(self.client, "/api/calc-use", {"calc": "x"}).status_code, 400)
        row = UsageDaily.objects.get(event="calc:emergency-fund")
        self.assertEqual((row.count, row.user_id), (2, None))

    def test_demo_mode_works_without_login(self):
        self.assertEqual(self.client.get("/app").status_code, 302)
        redir = self.client.get("/demo/")
        self.assertEqual(redir.status_code, 302)
        self.assertEqual(redir["Location"], "/app?demo=1")
        demo = self.client.get("/app?demo=1")
        self.assertEqual(demo.status_code, 200)
        self.assertContains(demo, 'id="demo-reset"')
        self.assertContains(demo, "Live demo")
        self.assertFalse(UsageDaily.objects.filter(event="demo:open").exists())


class SearchSnippetTests(TestCase):
    """Titles must fit in Google's ~60 characters, or the words people searched for get cut off."""

    def _title(self, html):
        import re
        return re.search(r"<title>(.*?)</title>", html, re.S).group(1)

    def test_titles_fit_and_lead_with_the_search(self):
        from html import unescape
        from . import seo
        pages = [f"/{slug}/" for slug in seo.GUIDES] + [f"/calculators/{slug}/" for slug in seo.CALCULATORS] + \
            ["/", "/calculators/", "/themes/", "/features/"]
        for path in pages:
            t = unescape(self._title(self.client.get(path).content.decode()))
            self.assertLessEqual(len(t), 60, f"{path}: {t!r}")
        t = self._title(self.client.get("/emi-budget-planner-india/").content.decode())
        self.assertEqual(t, "EMI Budget Planner India: How Much EMI Can I Afford?")
        self.assertIn("| PlannedOut", self._title(self.client.get("/freelance-irregular-income-budget/").content.decode()))

    def test_brand_alternate_names(self):
        home = self.client.get("/")
        self.assertContains(home, '"alternateName": ["Planned Out"')
        self.assertIn("Planned Out", self._title(home.content.decode()))

    def test_template_page_offers_the_download_and_income_table(self):
        r = self.client.get("/indian-household-budget-template/")
        self.assertContains(r, '"@type": "DigitalDocument"')
        self.assertContains(r, "What's inside the Excel template")
        self.assertContains(r, "Indian household budget by income")
        self.assertContains(r, "/app?local=1&amp;start=import&amp;from=indian-household-budget-template")
        self.assertContains(self.client.get("/emi-budget-planner-india/"), 'href="/indian-household-budget-template/"')
        self.assertNotContains(self.client.get("/sinking-funds-guide/"), "DigitalDocument")

    def test_upi_guide(self):
        r = self.client.get("/upi-expense-tracker-without-sms/")
        self.assertContains(r, '<html lang="en-IN">')
        self.assertContains(r, "without SMS")


@override_settings(OWNER_EMAIL=OWNER, GSC_SERVICE_ACCOUNT_JSON="{}")
class IndexingTests(TestCase):
    def setUp(self):
        self.client.force_login(User.objects.create(username=OWNER, email=OWNER))

    def test_check_saves_status_and_lists_missing(self):
        from unittest import mock
        from . import gsc

        def fake(url, token):
            ok = not url.endswith("/sinking-funds-guide/")
            return {"verdict": "PASS" if ok else "NEUTRAL", "last_crawl": None, "google_canonical": "",
                    "coverage": "Submitted and indexed" if ok else "Discovered - currently not indexed"}
        with mock.patch.object(gsc, "access_token", return_value="t"), mock.patch.object(gsc, "inspect", fake):
            d = self.client.post("/api/admin/indexing").json()
        missing = [p["path"] for p in d["pages"] if not p["indexed"]]
        self.assertEqual(missing, ["/sinking-funds-guide/"])
        self.assertEqual(self.client.get("/api/admin/indexing").json()["pages"], d["pages"])
        self.assertFalse(gsc.is_stale())

    def test_check_one_page(self):
        from unittest import mock
        from . import gsc
        fake = {"verdict": "PASS", "coverage": "Submitted and indexed", "last_crawl": None, "google_canonical": ""}
        gsc._token["value"] = None
        with mock.patch.object(gsc, "access_token", return_value="t"), \
                mock.patch.object(gsc, "inspect", return_value=fake):
            d = self.client.post("/api/admin/indexing", {"path": "/about/"}, content_type="application/json").json()
            bad = self.client.post("/api/admin/indexing", {"path": "/nope/"}, content_type="application/json")
        self.assertTrue(d["page"]["indexed"])
        self.assertEqual(sum(p["checked"] for p in d["pages"]), 1)
        self.assertEqual(bad.status_code, 400)

    def test_changed_since_crawl_and_request(self):
        from datetime import timedelta

        from django.utils import timezone

        from .models import IndexNowPage, IndexStatus
        now = timezone.now()
        IndexStatus.objects.create(path="/about/", verdict="PASS", coverage="Submitted and indexed",
                                   last_crawl=now - timedelta(days=5))
        IndexStatus.objects.create(path="/privacy/", verdict="PASS", last_crawl=now)
        IndexNowPage.objects.create(path="/about/", digest="x")  # pinged_at = now: changed after the crawl
        IndexNowPage.objects.create(path="/privacy/", digest="y")
        IndexNowPage.objects.filter(path="/privacy/").update(pinged_at=now - timedelta(days=9))
        pages = {p["path"]: p for p in self.client.get("/api/admin/indexing").json()["pages"]}
        self.assertTrue(pages["/about/"]["stale"])
        self.assertFalse(pages["/privacy/"]["stale"])
        self.assertFalse(pages["/about/"]["inspect_exact"])  # no saved link yet: property home fallback
        self.assertIn("search-console?resource_id=", pages["/about/"]["inspect_url"])
        IndexStatus.objects.filter(path="/about/").update(inspect_link="https://search.google.com/x")
        about = next(p for p in self.client.get("/api/admin/indexing").json()["pages"] if p["path"] == "/about/")
        self.assertEqual(about["inspect_url"], "https://search.google.com/x")

        d = self.client.post("/api/admin/indexing", {"path": "/about/", "requested": True},
                             content_type="application/json").json()
        about = next(p for p in d["pages"] if p["path"] == "/about/")
        self.assertIsNotNone(about["requested_at"])
        unchecked = self.client.post("/api/admin/indexing", {"path": "/features/", "requested": True},
                                     content_type="application/json")
        self.assertEqual(unchecked.status_code, 400)
        # Once Google crawls again, the request is no longer pending.
        IndexStatus.objects.filter(path="/about/").update(last_crawl=timezone.now() + timedelta(minutes=1))
        about = next(p for p in self.client.get("/api/admin/indexing").json()["pages"] if p["path"] == "/about/")
        self.assertIsNone(about["requested_at"])
        self.assertFalse(about["stale"])

    @override_settings(GSC_SERVICE_ACCOUNT_JSON="")
    def test_not_configured(self):
        self.assertFalse(self.client.get("/api/admin/indexing").json()["enabled"])
        self.assertEqual(self.client.post("/api/admin/indexing").status_code, 400)

    def test_signed_token_request(self):
        """The JWT we build is signed with the key and verifies with its public half."""
        import base64
        from unittest import mock
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding, rsa
        from . import gsc
        k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        pem = k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                              serialization.NoEncryption()).decode()
        sent = {}
        def fake_post(url, data, headers):
            sent["assertion"] = dict(x.split("=", 1) for x in data.decode().split("&"))["assertion"]
            return {"access_token": "abc"}
        with override_settings(GSC_SERVICE_ACCOUNT_JSON=json.dumps({"client_email": "s@x.iam", "private_key": pem})), \
                mock.patch.object(gsc, "_post", fake_post):
            self.assertEqual(gsc.access_token(), "abc")
        h, c, s = sent["assertion"].split(".")
        k.public_key().verify(base64.urlsafe_b64decode(s + "=="), f"{h}.{c}".encode(), padding.PKCS1v15(), hashes.SHA256())

    def test_search_queries_and_rank(self):
        from unittest import mock
        from django.core.cache import cache
        from . import gsc
        cache.clear()
        gsc._token["value"] = None

        def fake_post(url, data, headers):
            body = json.loads(data.decode())
            dims = body["dimensions"]
            if dims == ["query"]:
                return {"rows": [{"keys": ["budget app india"], "clicks": 12, "impressions": 150, "ctr": 0.08, "position": 3.4}]}
            if dims == ["page"]:
                return {"rows": [{"keys": ["https://plannedout.in/budget-planner-india/"], "clicks": 12, "impressions": 150, "ctr": 0.08, "position": 3.4}]}
            return {"rows": [{"keys": ["budget app india", "https://plannedout.in/budget-planner-india/"], "clicks": 12, "impressions": 150, "ctr": 0.08, "position": 3.4}]}

        with mock.patch.object(gsc, "access_token", return_value="t"), mock.patch.object(gsc, "_post", fake_post):
            d = self.client.get("/api/admin/search-queries?days=28").json()
        self.assertTrue(d["enabled"])
        self.assertEqual(d["totals"]["clicks"], 12)
        self.assertEqual(d["totals"]["position"], 3.4)
        self.assertEqual(d["queries"][0]["query"], "budget app india")
        self.assertEqual(d["queries"][0]["position"], 3.4)
        self.assertEqual(d["pages"][0]["path"], "/budget-planner-india/")
        self.assertEqual(d["query_pages"][0]["path"], "/budget-planner-india/")



@override_settings(OWNER_EMAIL=OWNER)
class ChatMissTests(TestCase):
    def setUp(self):
        from django.core.cache import cache
        cache.clear()
        self.owner = User.objects.create(username=OWNER, email=OWNER)
        self.user = User.objects.create(username="c@d.com", email="c@d.com")

    def test_logs_redacted_misses_without_user(self):
        from .models import ChatMiss
        self.client.force_login(self.user)
        self.assertEqual(_post(self.client, "/api/chat-miss", {"reason": "undone", "text": "<amt> swiggy <acct>", "kind": "entry"}).status_code, 200)
        self.assertEqual(_post(self.client, "/api/chat-miss", {"reason": "nope", "text": "x"}).status_code, 400)
        self.assertEqual(_post(self.client, "/api/chat-miss", {"reason": "failed", "text": ""}).status_code, 400)
        m = ChatMiss.objects.get()
        self.assertEqual((m.reason, m.text, m.kind, m.local), ("undone", "<amt> swiggy <acct>", "entry", False))
        self.assertFalse(any(f.name.startswith("user") for f in ChatMiss._meta.fields))

    def test_anonymous_only_from_no_account_app(self):
        self.assertEqual(_post(self.client, "/api/chat-miss", {"reason": "unknown", "text": "hi"}).status_code, 401)
        r = self.client.post("/api/chat-miss", data=json.dumps({"reason": "unknown", "text": "hi"}), content_type="application/json", HTTP_X_PLANNEDOUT_LOCAL="1")
        self.assertEqual(r.status_code, 200)

    def test_rows_expire_after_30_days_and_admin_sees_stats(self):
        from datetime import timedelta
        from django.core.cache import cache
        from django.utils import timezone
        from .models import ChatMiss
        old = ChatMiss.objects.create(reason="failed", text="old", kind="query")
        ChatMiss.objects.filter(id=old.id).update(created_at=timezone.now() - timedelta(days=31))
        cache.delete("monitor:purged")
        self.client.force_login(self.user)
        for _ in range(2):
            _post(self.client, "/api/chat-miss", {"reason": "unknown", "text": "how r my cards", "kind": "query"})
        self.assertFalse(ChatMiss.objects.filter(text="old").exists())
        self.assertEqual(self.client.get("/api/admin/chat").status_code, 404)  # not an admin
        self.client.force_login(self.owner)
        d = self.client.get("/api/admin/chat?days=30").json()
        self.assertEqual(d["total"], 2)
        self.assertEqual(d["top"][0], {**d["top"][0], "text": "how r my cards", "count": 2})
        self.assertEqual(d["retention_days"], 30)
        self.assertEqual(sum(d["reasons"][[r["key"] for r in d["reasons"]].index("unknown")]["series"]), 2)

    def test_internal_testers_left_out_unless_asked(self):
        from .models import ChatMiss, UserFlag
        UserFlag.objects.create(user=self.user, internal=True)
        self.client.force_login(self.user)
        _post(self.client, "/api/chat-miss", {"reason": "unknown", "text": "tester msg", "kind": "query"})
        self.assertTrue(ChatMiss.objects.get().internal)
        ChatMiss.objects.create(reason="failed", text="real msg", kind="edit")
        self.client.force_login(self.owner)
        d = self.client.get("/api/admin/chat").json()
        self.assertEqual((d["total"], d["internal_count"], d["with_internal"]), (1, 1, False))
        self.assertEqual([r["text"] for r in d["recent"]], ["real msg"])
        d = self.client.get("/api/admin/chat?internal=1").json()
        self.assertEqual((d["total"], d["with_internal"]), (2, True))
        self.assertTrue(next(r for r in d["recent"] if r["text"] == "tester msg")["internal"])


class ActivationTests(TestCase):
    """Sign-ups start without a passphrase, and people who added nothing get one reminder email."""

    def _user(self, email, days_ago):
        from datetime import timedelta
        from django.utils import timezone
        u = User.objects.create(username=email, email=email)
        User.objects.filter(id=u.id).update(date_joined=timezone.now() - timedelta(days=days_ago))
        return u

    def test_signed_in_without_vault_gets_the_pending_bar(self):
        from .models import Vault
        u = self._user("new@example.com", 0)
        self.client.force_login(u)
        r = self.client.get("/app")
        self.assertContains(r, 'id="protect-now"')
        self.assertNotContains(r, "Lock your data with a passphrase")
        Vault.objects.create(user=u, kdf={}, salt="s", wrapped_key="w")
        self.assertNotContains(self.client.get("/app"), 'id="protect-now"')

    def test_reminder_goes_once_to_people_who_added_nothing(self):
        from django.core import mail
        from django.core.management import call_command
        from .models import Vault
        idle = self._user("idle@example.com", 2)
        self._user("brand-new@example.com", 0)  # too soon
        self._user("old@example.com", 30)  # too old: never email the back catalogue
        busy = self._user("busy@example.com", 2)
        UsageDaily.objects.create(day=busy.date_joined.date(), user_id=busy.id, event="save:transaction", count=3)
        vaulted = self._user("vault@example.com", 3)
        Vault.objects.create(user=vaulted, kdf={}, salt="s", wrapped_key="w")
        call_command("nudge_inactive", stdout=open("/dev/null", "w"))
        self.assertEqual([m.to for m in mail.outbox], [[idle.email]])
        self.assertIn("450 groceries", mail.outbox[0].body)
        call_command("nudge_inactive", stdout=open("/dev/null", "w"))
        self.assertEqual(len(mail.outbox), 1)

    @override_settings(OWNER_EMAIL=OWNER)
    def test_admin_counts_device_entries_and_lists_due(self):
        owner = User.objects.create(username=OWNER, email=OWNER)
        u = self._user("pending@example.com", 2)
        UsageDaily.objects.create(day=u.date_joined.date(), user_id=u.id, event="save:transaction", count=4)
        self.client.force_login(owner)
        b = self.client.get("/api/admin/business?days=30").json()
        funnel = {r["label"]: r["value"] for r in b["funnel"]}
        self.assertEqual(funnel["Added a transaction"], 1)
        self.assertEqual(funnel["Set a passphrase (backed up)"], 0)
        row = next(r for r in b["top_users"] if r["email"] == u.email)
        self.assertEqual(row["transactions"], 4)
        self.assertIn("came_from", row)
        self.assertEqual(self.client.get("/api/admin/nudges").json()["due"], 0)
