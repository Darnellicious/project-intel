import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
from artifacts import merge, url_identity
from validate_snapshot import validate


def candidate(url="https://Example.org/doc?id=1#section", source_id="s"):
    return {
        "projectId": "p", "generatedAt": "2026-12-03T00:00:00Z", "windowDays": 14,
        "summary": "Summary", "health": "green", "healthReason": "Healthy",
        "changes": [], "items": [], "backlog": [], "stakeholders": [],
        "sources": [{"id": source_id, "type": "chat", "title": "Project thread",
                     "url": "https://example.org/thread"}],
        "workItems": [],
        "artifacts": [{"title": "Project plan", "url": url, "type": "document", "sourceIds": [source_id]}],
    }


class ArtifactTests(unittest.TestCase):
    def test_merge_and_repeat_with_citations(self):
        first = merge(candidate())
        second = candidate("https://example.org:443/doc?id=1#section", "s2")
        second["generatedAt"] = "2026-12-04T00:00:00Z"
        second["sources"][0]["title"] = "Email with plan"
        second["sources"][0]["type"] = "email"
        result = merge(second, first)
        self.assertEqual(len(result["artifacts"]), 1)
        self.assertEqual(len(result["artifacts"][0]["discoveries"]), 2)
        self.assertEqual(result["artifacts"][0]["discoveries"][0]["source"]["title"], "Project thread")
        repeated = merge(second, result)
        self.assertEqual(len(repeated["artifacts"][0]["discoveries"]), 2)
        empty = candidate()
        empty["artifacts"] = []
        self.assertEqual(merge(empty, repeated)["artifacts"], repeated["artifacts"])
        self.assertEqual(validate(repeated, "p")["status"], "passed")

    def test_url_identity_preserves_meaningful_parts(self):
        self.assertEqual(url_identity("HTTPS://EXAMPLE.org:443"), "https://example.org/")
        base = "https://example.org/doc?a=1&b=2#one"
        for different in ("https://example.org/doc?b=2&a=1#one", "https://example.org/doc?a=1&b=2#two",
                          "https://example.org/Doc?a=1&b=2#one", "https://example.org/doc?a=1&b=2",
                          "https://example.org:444/doc?a=1&b=2#one"):
            self.assertNotEqual(url_identity(base), url_identity(different))
        self.assertNotEqual(url_identity("https://example.org/?"), url_identity("https://example.org/"))
        self.assertNotEqual(url_identity("https://example.org/#"), url_identity("https://example.org/"))

    def test_merge_preserves_explicit_port_zero(self):
        first = merge(candidate("https://example.org/doc"))
        result = merge(candidate("https://example.org:0/doc"), first)
        self.assertEqual(len(result["artifacts"]), 2)
        self.assertEqual(url_identity("https://example.org:0/doc"), "https://example.org:0/doc")
        self.assertEqual(validate(result, "p", first)["status"], "passed")

    def test_url_less_sources_preserve_snapshot_local_identity(self):
        first_run = candidate()
        first_run["sources"] = [
            {"id": source_id, "type": "email", "title": "Project plan",
             "date": "2026-12-03", "from": "Sender"}
            for source_id in ("s1", "s2")
        ]
        first_run["artifacts"][0]["sourceIds"] = ["s1", "s2"]
        first = merge(first_run)
        self.assertEqual(len(first["artifacts"][0]["discoveries"]), 2)
        self.assertEqual(merge(first_run, first)["artifacts"], first["artifacts"])
        first_run["generatedAt"] = "2026-12-04T00:00:00Z"
        result = merge(first_run, first)
        self.assertEqual(len(result["artifacts"][0]["discoveries"]), 4)
        self.assertEqual(merge(first_run, result)["artifacts"], result["artifacts"])
        self.assertEqual(validate(result, "p", first)["status"], "passed")

    def test_reject_credentials_in_resources_and_citations(self):
        urls = [
            "https://example.org/doc?" + parameter + "=test-value"
            for parameter in ("authkey", "authToken", "auth", "subscription-key", "session", "tempauth",
                              "clientSecret", "subscriptionKey", "client_secret", "subscription_key")
        ]
        urls.append("https://example.org/github_pat_" + "a" * 30)
        for url in urls:
            for location in ("resource", "citation"):
                with self.subTest(url=url, location=location):
                    raw = candidate()
                    stored = merge(raw)
                    if location == "resource":
                        raw["artifacts"][0]["url"] = url
                        stored["artifacts"][0]["url"] = url
                    else:
                        raw["sources"][0]["url"] = url
                        stored["artifacts"][0]["discoveries"][0]["source"]["url"] = url
                    with self.assertRaises(ValueError):
                        merge(raw)
                    with self.assertRaises(ValueError):
                        merge(candidate(), stored)
                    self.assertEqual(validate(stored, "p")["status"], "failed")
                    if location == "citation":
                        raw["artifacts"] = []
                        self.assertEqual(validate(raw, "p")["status"], "failed")

    def test_reject_unsafe_and_secret_links(self):
        for url in ("javascript:alert(1)", "https://" + "user" + ":" + "password" + "@example.org/doc",
                    "https://example.org/doc?access_token=secret", "https://example.org/?%73%69%67=abc",
                    "https://example.org/#access_token=abc", "https://example.org/?X-Amz-Signature=abc",
                    "https://example.org/?authkey=abc", "https://example.org/?key=abc",
                    "https://example.org/\\@evil.org", "https://example.org/a b"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                merge(candidate(url))

    def test_invalid_source_or_previous_fails_without_losing_data(self):
        first = merge(candidate())
        bad = candidate()
        bad["artifacts"][0]["sourceIds"] = ["missing"]
        with self.assertRaises(ValueError):
            merge(bad, first)
        self.assertEqual(len(first["artifacts"]), 1)
        with self.assertRaises(ValueError):
            merge(candidate(), {"projectId": "other", "artifacts": []})
        bad = candidate()
        bad["sources"][0]["url"] = "https://example.org/?token=abc"
        with self.assertRaises(ValueError):
            merge(bad, first)

    def test_legacy_and_validation(self):
        legacy = candidate()
        del legacy["artifacts"]
        self.assertEqual(validate(legacy, "p")["status"], "passed")
        self.assertEqual(len(merge(candidate(), legacy)["artifacts"]), 1)
        broken = merge(candidate())
        broken["artifacts"][0]["url"] = "javascript:alert(1)"
        self.assertEqual(validate(broken, "p")["status"], "failed")

    def test_validation_enforces_retention_and_source_safety(self):
        previous = merge(candidate())
        next_run = candidate()
        next_run["artifacts"] = []
        self.assertEqual(validate(next_run, "p", previous)["status"], "failed")
        previous["artifacts"][0]["discoveries"] = []
        self.assertEqual(validate(next_run, "p", previous)["status"], "failed")
        next_run["sources"][0]["url"] = "https://example.org/?authkey=abc"
        self.assertEqual(validate(next_run, "p")["status"], "failed")

    def test_file_round_trip_and_failed_merge_preserves_candidate(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "candidate.json"
            previous = Path(directory) / "previous.json"
            path.write_text(json.dumps(candidate()), encoding="utf-8")
            command = [sys.executable, str(SCRIPTS / "artifacts.py"), str(path)]
            self.assertEqual(subprocess.run(command, capture_output=True).returncode, 0)
            previous.write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
            next_run = candidate()
            next_run["artifacts"] = []
            path.write_text(json.dumps(next_run), encoding="utf-8")
            self.assertEqual(subprocess.run(command + ["--previous", str(previous)], capture_output=True).returncode, 0)
            self.assertEqual(len(json.loads(path.read_text(encoding="utf-8"))["artifacts"]), 1)
            previous.write_text("invalid", encoding="utf-8")
            before = path.read_text(encoding="utf-8")
            self.assertNotEqual(subprocess.run(command + ["--previous", str(previous)], capture_output=True).returncode, 0)
            self.assertEqual(path.read_text(encoding="utf-8"), before)


if __name__ == "__main__":
    unittest.main()
