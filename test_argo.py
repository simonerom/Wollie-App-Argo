"""Offline contract checks against fictional school data and ephemeral keys."""
import json
from pathlib import Path
import unittest

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from wollie_sdk.mini import Invalid, digest, fixture_for, pack
from wollie_sdk.services import ServiceLab

SOURCE = Path(__file__).parent
DAY = {"class_id": "cl1C", "date": "2026-12-17"}


class Argo(unittest.TestCase):
    def setUp(self):
        self.fixture = fixture_for(SOURCE)
        self.owner = ("family", "teacher")
        self.key = Ed25519PrivateKey.generate()
        self.host = ServiceLab("argo", self.key.public_key(), self.owner, self.fixture)
        self.raw = pack(SOURCE, self.key)
        self.host.activate(self.raw, approved_digest=digest(self.raw))
        self.user = self.host.bind(self.owner)

    def test_exact_grants_and_package(self):
        self.assertLessEqual(len(self.raw), 32768)
        app = json.loads(self.raw)["payload"]
        self.assertEqual(app["manifest"]["service"], "argo")
        self.assertEqual(len(app["manifest"]["reads"]), 20)
        self.assertEqual(set(self.user.actions("nord")), {
            "create_event", "update_event", "delete_event", "lesson_topic", "lesson_homework",
            "create_entry", "record_grades", "create_reception", "set_school_schedule",
            "sign_lesson", "unsign_lesson", "add_signed_lesson", "switch_lesson"
        })
        self.assertEqual(self.user.actions("sud"), [])
        self.assertNotIn("innerHTML", app["frontend"])
        self.assertNotIn("fetch(", app["frontend"])
        self.assertNotIn("connection_id", app["frontend"])

    def test_two_schools_and_paged_calendar(self):
        one = self.user.query("nord", "events", DAY)
        two = self.user.query("sud", "events", DAY)
        self.assertNotEqual(one["data"][0]["title"], two["data"][0]["title"])
        extra = self.user.query("nord", "events", {**DAY, "offset": one["next_offset"]})
        self.assertEqual([r["visible_to_families"] for r in one["data"] + extra["data"]],
                         [True, False, None])
        with self.assertRaises(Invalid):
            self.user.query("other", "classes", {"date": DAY["date"]})

    def test_approval_scope(self):
        rows = self.user.query("nord", "journal", DAY)["data"]
        selected = [r for r in rows if r["numOra"] == 1 and r["flgPresente"] == "S"]
        self.assertEqual(len(selected), 1)
        private = {**DAY, "lesson_id": selected[0]["pk"], "scope": "teacher",
                   "description": "Personal note", "mode": "append"}
        receipt = self.user.propose_service("nord", "lesson_topic", private)
        self.assertEqual(receipt, {"status": "pending_confirmation", "saved": False,
                                   "operation": "lesson_topic"})
        self.assertEqual(rows, self.user.query("nord", "journal", DAY)["data"])
        for call in [("sud", "lesson_topic", private), ("nord", "sign", private),
                     ("nord", "lesson_topic", {**private, "confirmed": True}),
                     ("nord", "lesson_topic", {**private, "connection_id": "nord"})]:
            with self.assertRaises(Invalid):
                self.user.propose_service(*call)
        self.host.revoke()
        with self.assertRaises(Invalid):
            self.user.propose_service("nord", "lesson_topic", private)

    def test_fixture_coverage(self):
        for ref, school in self.fixture["connections"].items():
            self.assertEqual({row["route"] for row in school["replies"]},
                             set(self.fixture["allow"]["reads"]))
            for sample in school["replies"]:
                self.assertEqual(self.user.query(ref, sample["route"], sample["body"]), sample["response"])
