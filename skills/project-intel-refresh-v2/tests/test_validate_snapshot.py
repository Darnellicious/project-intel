import sys
import unittest
from copy import deepcopy
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from validate_snapshot import validate
from artifacts import merge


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


class SourceTypeTests(unittest.TestCase):
    def test_github_issue_and_discussion_sources_are_valid(self):
        for source_type, url in (
            ("issue", "https://github.com/octo/app/issues/1"),
            ("discussion", "https://github.com/octo/app/discussions/2"),
        ):
            candidate = snapshot({})
            candidate["sources"] = [{"id": "s", "title": "GitHub", "type": source_type, "url": url}]
            report = validate(candidate, "p")
            self.assertNotIn("Invalid source type", report["errors"], source_type)

    def test_unknown_source_type_is_still_rejected(self):
        candidate = snapshot({})
        candidate["sources"] = [{"id": "s", "title": "Pull request", "type": "pullrequest"}]
        self.assertIn("Invalid source type", validate(candidate, "p")["errors"])

    def test_artifact_merge_accepts_github_sources(self):
        candidate = snapshot({})
        candidate["sources"] = [{"id": "s", "title": "Issue", "type": "issue", "url": "https://github.com/octo/app/issues/1"}]
        candidate["artifacts"] = [{"title": "Spec", "url": "https://example.org/spec", "sourceIds": ["s"]}]
        merged = merge(candidate)
        self.assertEqual(merged["artifacts"][0]["discoveries"][0]["source"]["type"], "issue")


class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.previous = snapshot({"status": "open", "priority": "P1"})
        self.previous["sources"][0]["url"] = "https://example.com/threads/1"
        self.candidate = deepcopy(self.previous)
        self.candidate["sources"].append({
            "id": "update", "title": "Latest evidence", "type": "other",
            "url": "https://example.com/evidence/1",
        })

    def change(self, status, explanation):
        self.candidate["items"][0]["status"] = status
        self.candidate["items"][0]["sourceIds"].append("update")
        self.candidate["changes"] = [{
            "itemId": "i", "text": explanation, "date": "2026-12-03",
            "sourceIds": ["update"],
        }]

    def test_satisfied_reply_merged_pr_and_terminal_work_item_have_cited_changes(self):
        for explanation in (
            "The user's reply supplies the requested answer.",
            "The merged PR implements the entire requested change.",
            "The completed work item fulfills the request.",
        ):
            with self.subTest(explanation=explanation):
                self.candidate = deepcopy(self.previous)
                self.candidate["sources"].append({
                    "id": "update", "title": "Evidence", "type": "other",
                    "url": "https://example.com/evidence/1",
                })
                self.change("done", explanation)
                self.assertEqual(validate(self.candidate, "p", self.previous)["status"], "passed")

    def test_status_change_requires_an_identified_cited_change(self):
        self.candidate["items"][0]["status"] = "done"
        self.assertIn("Status transition requires a cited change for item: i",
                      validate(self.candidate, "p", self.previous)["errors"])
        self.change("done", "Answered")
        self.candidate["changes"][0]["sourceIds"] = ["missing"]
        self.assertIn("changes references an unknown source id",
                      validate(self.candidate, "p", self.previous)["errors"])
        self.candidate["changes"][0]["itemId"] = "missing"
        self.assertIn("Change references an unknown item id",
                      validate(self.candidate, "p", self.previous)["errors"])

    def test_status_transition_and_artifact_retention_are_both_enforced(self):
        self.previous["artifacts"] = [{
            "title": "Project plan", "url": "https://example.com/plan", "sourceIds": ["s"],
        }]
        previous = merge(self.previous)
        self.change("done", "The merged PR fulfills the request.")
        candidate = merge(self.candidate, previous)
        self.assertEqual(validate(candidate, "p", previous)["status"], "passed")
        missing_change = deepcopy(candidate)
        missing_change["changes"] = []
        self.assertIn("Status transition requires a cited change for item: i",
                      validate(missing_change, "p", previous)["errors"])
        candidate["artifacts"] = []
        self.assertIn("Artifact retention check failed: previous artifact or discovery missing",
                      validate(candidate, "p", previous)["errors"])

    def test_omitted_previous_status_is_open(self):
        del self.previous["items"][0]["status"]
        self.assertEqual(validate(self.candidate, "p", self.previous)["status"], "passed")
        self.candidate["items"][0]["status"] = "done"
        self.assertIn("Status transition requires a cited change for item: i",
                      validate(self.candidate, "p", self.previous)["errors"])
        self.change("done", "Answered")
        self.assertEqual(validate(self.candidate, "p", self.previous)["status"], "passed")
        self.candidate["items"] = []
        self.candidate["changes"] = []
        self.assertIn("Previously tracked item missing; preserve identity/status explicitly",
                      validate(self.candidate, "p", self.previous)["errors"])

    def test_partial_or_ambiguous_evidence_preserves_open_status(self):
        for evidence in ("Acknowledgement only", "Unrelated reply", "Closed without merge",
                         "Source unavailable; current status unverified"):
            with self.subTest(evidence=evidence):
                self.candidate["healthReason"] = evidence
                self.assertEqual(validate(self.candidate, "p", self.previous)["status"], "passed")
        self.change("in-progress", "Merged PR implements only part of the request.")
        self.assertEqual(validate(self.candidate, "p", self.previous)["status"], "passed")

    def test_reopening_and_repeated_refresh_retain_identity(self):
        self.change("done", "Work completed.")
        resolved = deepcopy(self.candidate)
        repeated = deepcopy(resolved)
        repeated["changes"] = []
        self.assertEqual(validate(repeated, "p", resolved)["status"], "passed")
        repeated["items"][0]["status"] = "open"
        repeated["changes"] = [{
            "itemId": "i", "text": "The linked work item reopened; work remains.",
            "date": "2026-12-04", "sourceIds": ["update"],
        }]
        self.assertEqual(validate(repeated, "p", resolved)["status"], "passed")
        repeated["items"] = []
        self.assertIn("Previously tracked item missing; preserve identity/status explicitly",
                      validate(repeated, "p", resolved)["errors"])

    def test_status_transition_cannot_reuse_a_previous_change(self):
        self.change("done", "Request fulfilled; marked done.")
        resolved = deepcopy(self.candidate)
        repeated = deepcopy(resolved)
        repeated["items"][0]["status"] = "open"
        self.assertIn("Status transition requires a cited change for item: i",
                      validate(repeated, "p", resolved)["errors"])
        repeated["changes"].append({
            "itemId": "i", "text": "The linked work item reopened; work remains.",
            "date": "2026-12-03", "sourceIds": ["update"],
        })
        self.assertEqual(validate(repeated, "p", resolved)["status"], "passed")
        completed_again = deepcopy(repeated)
        completed_again["items"][0]["status"] = "done"
        self.assertIn("Status transition requires a cited change for item: i",
                      validate(completed_again, "p", repeated)["errors"])


if __name__ == "__main__":
    unittest.main()
