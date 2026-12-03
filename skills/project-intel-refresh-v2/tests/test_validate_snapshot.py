import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from validate_snapshot import validate


def snapshot(item):
    return {
        "projectId": "p",
        "generatedAt": "2026-12-03T00:00:00Z",
        "windowDays": 14,
        "summary": "Summary",
        "health": "green",
        "healthReason": "Healthy",
        "changes": [],
        "items": [dict({"id": "i", "title": "Item", "kind": "action", "sourceIds": ["s"]}, **item)],
        "backlog": [],
        "stakeholders": [],
        "sources": [{"id": "s", "title": "Source", "type": "other"}],
        "workItems": [],
    }


class ValidateOptionalItemTextTests(unittest.TestCase):
    def test_owner_must_be_a_string_when_present(self):
        report = validate(snapshot({"owner": 42}), "p")
        self.assertEqual(report["status"], "failed")
        self.assertIn("Item owner must be a string when present", report["errors"])

    def test_detail_must_be_a_string_when_present(self):
        report = validate(snapshot({"detail": {"text": "invalid child"}}), "p")
        self.assertEqual(report["status"], "failed")
        self.assertIn("Item detail must be a string when present", report["errors"])


if __name__ == "__main__":
    unittest.main()
