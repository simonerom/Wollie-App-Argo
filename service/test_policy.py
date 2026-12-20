import json
from pathlib import Path
import unittest

import policy


class PolicyTest(unittest.TestCase):
    def test_contract(self):
        contract = json.loads(Path("contract.json").read_text())
        self.assertEqual(contract["resource"], policy.RESOURCE)
        self.assertEqual(set(contract["reads"]), policy.READS)
        self.assertEqual(set(contract["writes"]), policy.WRITES)

    def test_teacher_activity_cannot_mix_scopes(self):
        args = dict(class_id="A", lesson_id="one", date="2026-12-19",
                    description="Example", scope="teacher")
        self.assertEqual(policy.change("lesson_topic", args), args)
        with self.assertRaises(policy.Rejected):
            policy.change("lesson_topic", {**args, "private_description": "Mixed"})

    def test_unrequested_native_fields_stay_private(self):
        reply = dict(school=dict(schoolCode="A", schoolName="School", schoolYear=2026, token="hidden"),
                     source="live", data=[dict(pk="A", extra="hidden")])
        self.assertNotIn("hidden", json.dumps(policy.project("classes", 0, reply)))
