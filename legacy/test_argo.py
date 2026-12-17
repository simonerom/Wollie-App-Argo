"""Run against the lab version of the SDK without the Wollie repository."""
import json
from pathlib import Path
import tempfile
import unittest

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from wollie_sdk.mini import Invalid, Lab, digest, fixture_for, pack

SOURCE = Path(__file__).parent


class TestArgo(unittest.TestCase):
    def setUp(self):
        self.fixture = fixture_for(SOURCE)
        self.principal = ("sample-family","teacher")
        self.key = Ed25519PrivateKey.generate()
        self.host = Lab("argo", self.key.public_key(), self.principal, self.fixture)
        self.original = pack(SOURCE, self.key)
        self.host.activate(self.original, approved_digest=digest(self.original))
        self.client = self.host.bind(self.principal)

    def test_class_collision_and_visibility(self):
        one = self.client.read("events", connection="nord", class_id="cl1C")
        two = self.client.read("events", connection="sud", class_id="cl1C")
        self.assertEqual(one["classroom"]["name"],two["classroom"]["name"])
        self.assertNotEqual(one["events"],two["events"])
        self.assertEqual([e["families"] for e in one["events"]],[True,False,None])
        self.assertEqual(self.client.read("events",connection="nord",class_id="cl3B")["events"],[])
        with self.assertRaises(Invalid):
            self.client.read("events", connection="nord", class_id="cl2D")

    def test_mismatched_school_or_year_fails_closed(self):
        profile = self.fixture["connections"]["nord"]["replies"][0]["response"]
        for field, wrong in [("codcli","LAB02"),("annoScolastico",2025)]:
            previous = profile[field]
            profile[field] = wrong
            with self.assertRaises(Invalid):
                self.client.read("classes",connection="nord")
            profile[field] = previous

    def test_projection_and_malformed_class_list(self):
        response = self.fixture["connections"]["nord"]["replies"][1]["response"]
        response["data"]["classi"][0].update({"unrelated":"omitted","alunni":["omitted"]})
        result = self.client.read("classes",connection="nord")
        self.assertNotIn("omitted",json.dumps(result))
        response["data"]["classi"] = None
        with self.assertRaises(Invalid):
            self.client.read("classes",connection="nord")

    def test_provider_keys_long_titles_and_utc_times(self):
        record = self.fixture["connections"]["nord"]["replies"][2]["response"]["data"][0]
        record.update(id="a"*800, title="x"*506, startDate="2026-12-15T08:30:00.000Z")
        result = self.client.read("events", connection="nord", class_id="cl1C")
        entry = next(row for row in result["events"] if row["title"] == "x"*506)
        self.assertEqual(entry["start"], "2026-12-15T09:30:00")
        self.assertNotIn("id", entry)

    def test_native_scope_avoids_duplicate_lookups(self):
        fixture = fixture_for(SOURCE)
        binding = fixture["connections"]["nord"]
        binding["context"]["hostValidatesScope"] = True
        binding["replies"] = [binding["replies"][2]]
        host = Lab("argo", self.key.public_key(), self.principal, fixture)
        host.activate(self.original, approved_digest=digest(self.original))
        result = host.bind(self.principal).read("events", connection="nord", class_id="cl1C")
        self.assertEqual(result["classroom"]["id"],"cl1C")
        self.assertEqual(len(result["events"]),3)

    def test_field_change_with_updated_fixture_projection(self):
        # A live host must also approve the revised response projection.
        # Simulate a provider renaming a field in one calendar response.
        record = self.fixture["connections"]["nord"]["replies"][2]["response"]["data"][0]
        record["titleV2"] = record.pop("title")
        with self.assertRaises(Invalid):
            self.client.read("events",connection="nord",class_id="cl1C")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ("manifest.json", "backend.js", "index.html"):
                text = (SOURCE / name).read_text()
                if name == "manifest.json":
                    doc = json.loads(text)
                    doc["version"] = "0.2.1"
                    text = json.dumps(doc)
                if name == "backend.js":
                    text = text.replace("label(row.title, 2048)", "label(row.titleV2 ?? row.title, 2048)")
                if name == "index.html":
                    text = text.replace("Agenda della ", "Calendario della ")
                (root / name).write_text(text)
            revised = pack(root, self.key)
        with self.assertRaises(Invalid):
            self.host.activate(revised, approved_digest=digest(self.original))
        self.host.activate(revised, approved_digest=digest(revised))
        with self.assertRaises(Invalid):
            self.client.read("classes",connection="nord")
        updated = self.host.bind(self.principal)
        self.assertIn("Calendario della ", updated.frontend)
        result = updated.read("events",connection="nord",class_id="cl1C")
        self.assertEqual(result["events"][0]["title"],record["titleV2"])
