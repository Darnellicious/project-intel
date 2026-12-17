import copy
import gzip
import hashlib
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SPEC = importlib.util.spec_from_file_location(
    "release", Path(__file__).resolve().parents[1] / "scripts" / "release-plugin.py",
)
release = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(release)
TAG = "v1.2.3-rc.1"
SHA = "a" * 40


class FakeGitHub:
    def __init__(self):
        self.release = None
        self.assets = {}
        self.writes = []
        self.fail_upload = False
        self.corrupt_download = False
        self.fail_list = False

    def pages(self, endpoint):
        if self.fail_list:
            raise RuntimeError("API denied")
        if endpoint.startswith("/releases?"):
            return [copy.deepcopy(self.release)] if self.release else []
        return [{"id": name, "name": name} for name in self.assets]

    def api(self, endpoint, method="GET", data=None):
        if method == "POST":
            self.writes.append(("create", data))
            self.release = {"id": 1, **data}
        elif method == "PATCH":
            self.writes.append(("publish", data))
            self.release.update(data)
        return copy.deepcopy(self.release)

    def upload(self, tag, file):
        if self.fail_upload:
            raise RuntimeError("Upload interrupted")
        if file.name in self.assets:
            raise AssertionError("Attempted to overwrite an asset")
        self.writes.append(("upload", file.name))
        self.assets[file.name] = file.read_bytes()

    def download(self, asset):
        return b"corrupt" if self.corrupt_download else self.assets[asset["name"]]


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.directory = self.root / ".output" / "releases"
        self.stage = self.root / ".output" / "project-intel"
        self.files = {name: b"content" for name in release.REQUIRED | {
            release.PROVIDER + name for name in release.WINDOWS_PROVIDER_FILES
        }}
        self.files.update({
            ".claude-plugin/plugin.json": json.dumps({"name": "project-intel", "version": TAG[1:]}).encode(),
            "agency.json": json.dumps({"pluginId": release.PLUGIN_ID}).encode(),
            ".mcp.json": b'{"mcpServers": {}}',
            release.RUNTIME + "dist/assets/app.js": b"built canvas",
            release.PROVIDER + "npm/package.json": json.dumps({
                "name": "@microsoft/artifacts-npm-credprovider", "version": "1.2.1", "license": "MIT",
            }).encode(),
            release.PROVIDER + "runtime/package.json": json.dumps({
                "name": "@microsoft/artifacts-credprovider-win-x64", "version": "2.0.5", "license": "MIT",
            }).encode(),
        })
        self.files[release.PROVIDER + "manifest.json"] = json.dumps({
            "schemaVersion": 1, "platform": "win32-x64", "npmVersion": "1.2.1", "nativeVersion": "2.0.5",
            "files": {
                name[len(release.PROVIDER):]: hashlib.sha256(content).hexdigest()
                for name, content in self.files.items()
                if name.startswith(release.PROVIDER) and name != release.PROVIDER + "manifest.json"
            },
        }).encode()
        for name, content in self.files.items():
            self.write(self.stage / name, content)
            if name in release.ROOT_FILES:
                self.write(self.root / release.SOURCE_FILES[name], content)
        self.write(self.root / "package.json", json.dumps({
            "name": "project-intel", "version": TAG[1:], "private": True,
        }).encode())
        self.write(self.root / "package-lock.json", json.dumps({
            "version": TAG[1:], "packages": {"": {"version": TAG[1:]}},
        }).encode())
        self.github = FakeGitHub()

    @staticmethod
    def write(path, content):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)

    def archive(self, files=None, special=None):
        buffer = io.BytesIO()
        with gzip.GzipFile(fileobj=buffer, mode="wb", mtime=0) as compressed, \
                tarfile.open(fileobj=compressed, mode="w") as tar:
            for name, content in (files if files is not None else self.files).items():
                entry = tarfile.TarInfo("project-intel/" + name)
                entry.size = len(content)
                entry.mode = 0o755 if release.executable_file(name) else 0o644
                tar.addfile(entry, io.BytesIO(content))
            if special is not None:
                tar.addfile(special)
        return buffer.getvalue()

    def platform_files(self, platform):
        files = {name: content for name, content in self.files.items()
                 if name not in {release.PROVIDER + name for name in release.WINDOWS_PROVIDER_FILES}}
        required = release.WINDOWS_PROVIDER_FILES if platform == "win32-x64" else release.LINUX_PROVIDER_FILES
        files.update({release.PROVIDER + name: b"content" for name in required})
        native = "win-x64" if platform == "win32-x64" else platform
        files[release.PROVIDER + "runtime/package.json"] = json.dumps({
            "name": "@microsoft/artifacts-credprovider-" + native, "version": "2.0.5", "license": "MIT",
        }).encode()
        manifest_path = release.PROVIDER + "manifest.json"
        manifest = json.loads(files[manifest_path])
        manifest["platform"] = platform
        manifest["files"] = {
            name[len(release.PROVIDER):]: hashlib.sha256(content).hexdigest()
            for name, content in files.items() if name.startswith(release.PROVIDER) and name != manifest_path
        }
        files[manifest_path] = json.dumps(manifest).encode()
        return files

    def bundle(self, tag=TAG):
        release.create_bundle(self.root, self.directory, tag)
        for platform in release.PLATFORMS[1:]:
            archive = self.archive(self.platform_files(platform))
            name, checksum = release.asset_names(tag, platform)
            self.write(self.directory / name, archive)
            self.write(self.directory / checksum, f"{hashlib.sha256(archive).hexdigest()}  {name}\n".encode())
        return release.verify_bundle(self.directory, tag)

    def publish(self):
        release.publish_release(self.directory, TAG, SHA, self.github)

    def draft(self):
        self.github.release = {
            "id": 1, "tag_name": TAG, "target_commitish": SHA, "draft": True, "prerelease": True,
        }

    def stable_marketplace(self):
        catalog = Path(__file__).resolve().parents[1] / "plugin/.github/plugin/marketplace.json"
        self.write(self.root / "plugin/.github/plugin/marketplace.json", catalog.read_bytes())
        manifest = json.loads(self.files[".claude-plugin/plugin.json"])
        manifest["version"] = "1.2.3"
        self.files[".claude-plugin/plugin.json"] = json.dumps(manifest).encode()
        self.github.assets = {}
        for platform in release.PLATFORMS:
            archive = self.archive(self.files if platform == "win32-x64" else self.platform_files(platform))
            name, checksum = release.asset_names("v1.2.3", platform)
            self.github.assets.update({
                name: archive, checksum: f"{hashlib.sha256(archive).hexdigest()}  {name}\n".encode(),
            })
        self.github.release = {
            "id": 1, "tag_name": "v1.2.3", "draft": False, "prerelease": False,
        }

    def test_marketplace_uses_verified_release_bytes_and_self_contained_catalog(self):
        self.stable_marketplace()
        tag, files = release.marketplace_files(self.root, self.github)
        self.assertEqual(tag, "v1.2.3")
        for name, content in self.files.items():
            self.assertEqual(files[name], content)
        catalog = json.loads(files[".github/plugin/marketplace.json"])
        self.assertEqual(catalog["plugins"][0]["source"], ".")
        self.assertEqual(files[".gitattributes"], b"* -text -filter -ident\n")

    def test_existing_legacy_release_can_be_planned_and_published_to_marketplace(self):
        self.stable_marketplace()
        tag = "v0.2.0"
        files = {name: content for name, content in self.files.items()
                 if name not in release.REQUIRED - release.LEGACY_REQUIRED
                 and not name.startswith(release.PROVIDER)}
        files[".claude-plugin/plugin.json"] = b'{"name":"project-intel","version":"0.2.0"}'
        archive = self.archive(files)
        name = "project-intel-v0.2.0.tar.gz"
        self.github.assets = {
            name: archive, name + ".sha256": f"{hashlib.sha256(archive).hexdigest()}  {name}\n".encode(),
        }
        self.github.release.update(tag_name=tag, target_commitish=SHA)
        self.assertEqual(release.marketplace_files(self.root, self.github)[1]["README.md"], files["README.md"])
        with patch.object(release, "source_metadata"), \
                patch.object(release, "run", return_value=SHA), \
                patch.object(release, "remote_tag_commit", return_value=SHA):
            self.write(self.root / "package.json", b'{"version":"0.2.0"}')
            self.assertFalse(release.plan_release(self.root, "schedule", self.github)["needs_release"])
        self.assertEqual(self.github.writes, [])
        self.github.corrupt_download = True
        with self.assertRaisesRegex(ValueError, "checksum"):
            release.marketplace_files(self.root, self.github)
        self.github.corrupt_download = False
        self.github.assets.pop(name + ".sha256")
        with self.assertRaisesRegex(ValueError, "incomplete"):
            release.marketplace_files(self.root, self.github)
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            release.inspect_archive(archive, tag)
        with self.assertRaisesRegex(ValueError, "only"):
            release.inspect_archive(archive, "v1.2.3", legacy=True)

    def test_marketplace_rejects_unpublished_prerelease_corrupt_or_incomplete_payload(self):
        self.stable_marketplace()
        for field in ["draft", "prerelease"]:
            self.github.release[field] = True
            with self.assertRaisesRegex(ValueError, "stable release"):
                release.marketplace_files(self.root, self.github)
            self.github.release[field] = False
        self.github.corrupt_download = True
        with self.assertRaises(ValueError):
            release.marketplace_files(self.root, self.github)
        self.github.corrupt_download = False
        self.github.assets.pop(release.asset_names("v1.2.3")[1])
        with self.assertRaisesRegex(ValueError, "incomplete"):
            release.marketplace_files(self.root, self.github)

    def test_marketplace_rejects_catalog_pointing_outside_the_payload(self):
        self.stable_marketplace()
        catalog = self.root / "plugin/.github/plugin/marketplace.json"
        metadata = json.loads(catalog.read_bytes())
        metadata["plugins"][0]["source"] = "../elsewhere"
        catalog.write_text(json.dumps(metadata))
        with self.assertRaisesRegex(ValueError, "self-contained"):
            release.marketplace_files(self.root, self.github)

    def test_marketplace_publishes_only_release_files_and_updates_without_rewriting_history(self):
        self.stable_marketplace()
        remote = self.root / "remote.git"
        release.run(["git", "init", "--bare", "--quiet", str(remote)])
        release.run(["git", "init", "--quiet"], cwd=self.root)
        release.run(["git", "remote", "add", "origin", str(remote)], cwd=self.root)
        release.publish_marketplace(self.root, self.github)
        first = release.run(["git", "--git-dir", str(remote), "rev-parse", "refs/heads/plugin"]).strip()
        names = release.run(["git", "--git-dir", str(remote), "ls-tree", "-r", "--name-only", first]).splitlines()
        self.assertEqual(set(names), set(self.files) | {".github/plugin/marketplace.json", ".gitattributes"})
        release.publish_marketplace(self.root, self.github)
        self.assertEqual(release.run(["git", "--git-dir", str(remote), "rev-parse", "refs/heads/plugin"]).strip(), first)
        self.files[release.RUNTIME + "dist/assets/new.js"] = b"new chunk"
        self.stable_marketplace()
        release.publish_marketplace(self.root, self.github)
        parent = release.run(["git", "--git-dir", str(remote), "rev-parse", "refs/heads/plugin^"]).strip()
        self.assertEqual(parent, first)
        del self.files[release.RUNTIME + "dist/assets/new.js"]
        self.stable_marketplace()
        release.publish_marketplace(self.root, self.github)
        names = release.run(["git", "--git-dir", str(remote), "ls-tree", "-r", "--name-only", "refs/heads/plugin"]).splitlines()
        self.assertNotIn(release.RUNTIME + "dist/assets/new.js", names)

    def test_strict_stable_and_rc_versions(self):
        for tag in ["v0.1.0", "v12.34.56", "v1.2.3-rc.0", TAG]:
            with self.subTest(tag=tag):
                self.assertEqual(release.version_for(tag), tag[1:])
        for tag in ["1.2.3", "v01.2.3", "v1.02.3", "v1.2.03", "v1.2.3-rc.01",
                    "v1.2.3-beta.1", "v1.2.3+build", "v1.2.3\n", "v1.2.3;exit"]:
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                release.version_for(tag)

    def test_new_source_versions_release_for_push_daily_manual_and_explicit_tags(self):
        for version in ["1.0.0", "1.2.0", "1.2.3", "1.2.3-rc.1"]:
            for name in ["package.json", "package-lock.json", "plugin/.claude-plugin/plugin.json"]:
                file = self.root / name
                data = json.loads(file.read_bytes())
                data["version"] = version
                if name == "package-lock.json":
                    data["packages"][""]["version"] = version
                file.write_text(json.dumps(data))
            for event in ["push", "schedule", "workflow_dispatch"]:
                with self.subTest(version=version, event=event), \
                        patch.object(release, "run", return_value=SHA), \
                        patch.object(release, "remote_tags", return_value={}), \
                        patch.object(release, "remote_tag_commit", return_value=None):
                    plan = release.plan_release(self.root, event, self.github)
                    self.assertEqual(plan["tag"], "v" + version)
                    self.assertEqual(plan["sha"], SHA)
                    self.assertTrue(plan["needs_release"])
                    with patch.object(release, "remote_tag_commit", return_value=SHA):
                        self.assertTrue(release.plan_release(self.root, event, self.github, "v" + version)["needs_release"])

    def set_source_version(self, version):
        for name in ["package.json", "package-lock.json", "plugin/.claude-plugin/plugin.json"]:
            file = self.root / name
            data = json.loads(file.read_bytes())
            data["version"] = version
            if name == "package-lock.json":
                data["packages"][""]["version"] = version
            file.write_text(json.dumps(data))

    def plan_with_releases(self, releases, tags, head=SHA, base_tagged="c" * 40, contains_latest=True):
        pages = lambda endpoint: copy.deepcopy(releases) if endpoint.startswith("/releases?") else []
        with patch.object(release, "run", return_value=head), \
                patch.object(release, "is_ancestor", **(
                    {"side_effect": contains_latest} if callable(contains_latest)
                    else {"return_value": contains_latest})), \
                patch.object(release, "remote_tag_commit", return_value=base_tagged), \
                patch.object(release, "remote_tags", return_value=tags), \
                patch.object(release, "published_files") as verified, \
                patch.object(self.github, "pages", side_effect=pages):
            return release.plan_release(self.root, "push", self.github), verified

    def test_merges_after_a_released_version_get_the_next_patch(self):
        self.set_source_version("1.2.0")
        published = {"id": 1, "tag_name": "v1.2.0", "target_commitish": "c" * 40,
                     "draft": False, "prerelease": False}
        tags = {"v1.2.0": "c" * 40, "v1.2.1": "d" * 40, "v1.1.9": "e" * 40,
                "v1.2.7-rc.1": "f" * 40, "v2.0.0": "9" * 40}
        plan, verified = self.plan_with_releases([published], tags)
        self.assertEqual(plan, {"tag": "v1.2.2", "sha": SHA, "needs_release": True})
        # Planning a later patch does not download the base release's assets again.
        verified.assert_not_called()
        # The commit that carries the source version itself is not released twice.
        plan, verified = self.plan_with_releases([published], tags, head="c" * 40)
        self.assertEqual(plan, {"tag": "v1.2.0", "sha": "c" * 40, "needs_release": False})
        verified.assert_called_once()
        self.assertEqual(self.github.writes, [])

    def test_automatic_patch_resumes_or_skips_a_commit_already_tagged(self):
        self.set_source_version("1.2.0")
        published = {"id": 1, "tag_name": "v1.2.0", "target_commitish": "c" * 40,
                     "draft": False, "prerelease": False}
        patch_release = {"id": 2, "tag_name": "v1.2.3", "target_commitish": SHA,
                         "draft": True, "prerelease": False}
        tags = {"v1.2.0": "c" * 40, "v1.2.3": SHA}
        plan, _ = self.plan_with_releases([published], tags)
        self.assertEqual(plan, {"tag": "v1.2.3", "sha": SHA, "needs_release": True})
        plan, _ = self.plan_with_releases([published, patch_release], tags)
        self.assertTrue(plan["needs_release"])
        patch_release["draft"] = False
        plan, verified = self.plan_with_releases([published, patch_release], tags)
        self.assertEqual(plan, {"tag": "v1.2.3", "sha": SHA, "needs_release": False})
        self.assertEqual(verified.call_count, 1)
        patch_release["target_commitish"] = "b" * 40
        with self.assertRaisesRegex(ValueError, "target"):
            self.plan_with_releases([published, patch_release], tags)

    def test_reruns_of_older_commits_never_ship_a_newer_patch(self):
        self.set_source_version("1.2.0")
        published = {"id": 1, "tag_name": "v1.2.0", "target_commitish": "c" * 40,
                     "draft": False, "prerelease": False}
        newer_line = {"id": 3, "tag_name": "v1.3.0", "target_commitish": "e" * 40,
                      "draft": False, "prerelease": False}
        tags = {"v1.2.0": "c" * 40, "v1.2.1": "d" * 40, "v1.3.0": "e" * 40}
        contains = lambda root, ancestor, commit: ancestor != "e" * 40
        # A later minor line already published from newer code wins over a rerun on 1.2.
        plan, _ = self.plan_with_releases([published, newer_line], tags, contains_latest=contains)
        self.assertEqual(plan, {"tag": "v1.3.0", "sha": "e" * 40, "needs_release": False})
        # The same guard stops an unfinished draft at an older commit from being resumed.
        draft = {"id": 4, "tag_name": "v1.2.4", "target_commitish": SHA, "draft": True, "prerelease": False}
        plan, _ = self.plan_with_releases([published, newer_line, draft], {**tags, "v1.2.4": SHA},
                                          contains_latest=contains)
        self.assertFalse(plan["needs_release"])
        self.assertEqual(self.github.writes, [])

    def test_source_version_drafts_and_releases_need_every_published_release(self):
        self.set_source_version("1.3.0")
        published = {"id": 1, "tag_name": "v1.2.5", "target_commitish": "c" * 40,
                     "draft": False, "prerelease": False}
        stale = lambda root, ancestor, commit: commit != "d" * 40
        # An unfinished v1.3.0 draft at a commit without v1.2.5 isn't resumed; the newer merge ships.
        draft = {"id": 2, "tag_name": "v1.3.0", "target_commitish": "d" * 40, "draft": True, "prerelease": False}
        tags = {"v1.2.5": "c" * 40, "v1.3.0": "d" * 40}
        plan, _ = self.plan_with_releases([published, draft], tags, base_tagged="d" * 40, contains_latest=stale)
        self.assertEqual(plan, {"tag": "v1.3.1", "sha": SHA, "needs_release": True})
        # The same draft at the commit being planned is simply skipped.
        plan, _ = self.plan_with_releases([published, draft], tags, head="d" * 40,
                                          base_tagged="d" * 40, contains_latest=stale)
        self.assertEqual(plan, {"tag": "v1.3.0", "sha": "d" * 40, "needs_release": False})
        # An untagged source version is released only from a commit containing v1.2.5.
        plan, _ = self.plan_with_releases([published], {"v1.2.5": "c" * 40}, base_tagged=None,
                                          contains_latest=False)
        self.assertFalse(plan["needs_release"])
        plan, _ = self.plan_with_releases([published], {"v1.2.5": "c" * 40}, base_tagged=None)
        self.assertEqual(plan, {"tag": "v1.3.0", "sha": SHA, "needs_release": True})

    def test_unpublished_tags_reserve_numbers_without_blocking_releases(self):
        self.set_source_version("1.2.0")
        published = {"id": 1, "tag_name": "v1.2.0", "target_commitish": "c" * 40,
                     "draft": False, "prerelease": False}
        # v1.2.1 points outside main and was never published.
        tags = {"v1.2.0": "c" * 40, "v1.2.1": "d" * 40}
        contains = lambda root, ancestor, commit: ancestor == "c" * 40
        plan, _ = self.plan_with_releases([published], tags, contains_latest=contains)
        self.assertEqual(plan, {"tag": "v1.2.2", "sha": SHA, "needs_release": True})

    def test_newer_release_missing_ignores_drafts_prereleases_and_the_tag_itself(self):
        tags = {"v1.2.0": "c" * 40, "v1.3.0": "e" * 40, "v1.4.0": "f" * 40, "v1.5.0-rc.1": "9" * 40}
        releases = [
            {"tag_name": name, "target_commitish": tags[name], "draft": name == "v1.4.0",
             "prerelease": "-rc." in name}
            for name in ["v1.2.0", "v1.4.0", "v1.5.0-rc.1", "v1.3.0"]
        ]
        with patch.object(self.github, "pages", return_value=releases), \
                patch.object(release, "is_ancestor", return_value=False) as contains:
            self.assertEqual(release.newer_release_missing(self.root, self.github, tags, SHA), "v1.3.0")
            contains.assert_called_once_with(self.root, "e" * 40, SHA)
            self.assertEqual(release.newer_release_missing(self.root, self.github, tags, SHA, "v1.3.0"), "v1.2.0")
        # A lower version published later on newer code is still required.
        with patch.object(self.github, "pages", return_value=releases), \
                patch.object(release, "is_ancestor", side_effect=lambda root, a, b: a == "e" * 40):
            self.assertEqual(release.newer_release_missing(self.root, self.github, tags, SHA), "v1.2.0")
        with patch.object(self.github, "pages", return_value=releases), \
                patch.object(release, "is_ancestor", return_value=True):
            self.assertIsNone(release.newer_release_missing(self.root, self.github, tags, SHA))
            # A published release whose tag was moved stops releases instead of trusting the tag.
            with self.assertRaisesRegex(ValueError, "no longer matches"):
                release.newer_release_missing(self.root, self.github, {**tags, "v1.3.0": "d" * 40}, SHA)
            # So does one whose tag was deleted, since it would otherwise drop out of the check.
            without_tag = {name: commit for name, commit in tags.items() if name != "v1.2.0"}
            with self.assertRaisesRegex(ValueError, "v1.2.0 has no tag"):
                release.newer_release_missing(self.root, self.github, without_tag, SHA)

    def test_explicit_stable_tags_without_every_published_release_fail(self):
        self.set_source_version("1.3.0")
        published = {"id": 1, "tag_name": "v1.2.5", "target_commitish": "c" * 40,
                     "draft": False, "prerelease": False}
        pages = lambda endpoint: [dict(published)] if endpoint.startswith("/releases?") else []
        with patch.object(release, "run", return_value=SHA), \
                patch.object(release, "remote_tag_commit", return_value=SHA), \
                patch.object(release, "remote_tags", return_value={"v1.2.5": "c" * 40, "v1.3.0": SHA}), \
                patch.object(release, "is_ancestor", return_value=False), \
                patch.object(self.github, "pages", side_effect=pages):
            with self.assertRaisesRegex(ValueError, "does not contain the published release v1.2.5"):
                release.plan_release(self.root, "push", self.github, "v1.3.0")

    def test_release_candidate_sources_are_not_bumped_automatically(self):
        self.set_source_version("1.3.0-rc.1")
        published = {"id": 1, "tag_name": "v1.3.0-rc.1", "target_commitish": "c" * 40,
                     "draft": False, "prerelease": True}
        plan, _ = self.plan_with_releases([published], {"v1.3.0-rc.1": "c" * 40})
        self.assertFalse(plan["needs_release"])
        self.assertEqual(plan["tag"], "v1.3.0-rc.1")

    def test_stamp_writes_only_later_patches_of_the_source_version(self):
        self.set_source_version("1.2.0")
        for tag in ["v1.3.0", "v2.2.1", "v1.1.9", "v1.2.4-rc.1", "v1.2.0-rc.1", "1.2.4"]:
            with self.subTest(tag=tag), self.assertRaises(ValueError):
                release.stamp_version(self.root, tag)
        self.assertEqual(json.loads((self.root / "package.json").read_bytes())["version"], "1.2.0")
        self.assertEqual(release.stamp_version(self.root, "v1.2.0"), "1.2.0")
        self.assertEqual(release.stamp_version(self.root, "v1.2.4"), "1.2.4")
        lock = json.loads((self.root / "package-lock.json").read_bytes())
        self.assertEqual([lock["version"], lock["packages"][""]["version"]], ["1.2.4", "1.2.4"])
        plugin = json.loads((self.root / "plugin/.claude-plugin/plugin.json").read_bytes())
        self.assertEqual(plugin["version"], "1.2.4")
        release.source_metadata(self.root, "v1.2.4")
        with self.assertRaises(ValueError):
            release.check_stampable("1.2.3-rc.1", "1.2.4")

    def test_explicit_tags_may_name_a_later_patch_but_not_another_minor(self):
        self.set_source_version("1.2.0")
        with patch.object(release, "run", return_value=SHA), \
                patch.object(release, "remote_tags", return_value={}), \
                patch.object(release, "remote_tag_commit", return_value=SHA):
            self.assertTrue(release.plan_release(self.root, "push", self.github, "v1.2.5")["needs_release"])
            with self.assertRaisesRegex(ValueError, "later patch"):
                release.plan_release(self.root, "push", self.github, "v1.3.0")

    def test_explicit_tag_planning_rejects_missing_or_moved_tag(self):
        for tagged in [None, "b" * 40]:
            with self.subTest(tagged=tagged), \
                    patch.object(release, "run", return_value=SHA), \
                    patch.object(release, "remote_tag_commit", return_value=tagged), \
                    patch.object(self.github, "pages") as pages:
                with self.assertRaisesRegex(ValueError, "event commit"):
                    release.plan_release(self.root, "push", self.github, TAG)
                pages.assert_not_called()
        self.assertEqual(self.github.writes, [])

    def test_planning_checks_published_assets_and_resumes_existing_tag(self):
        self.github.assets = self.bundle()
        self.draft()
        with patch.object(release, "run", return_value="b" * 40), \
                patch.object(release, "remote_tag_commit", return_value=SHA):
            plan = release.plan_release(self.root, "workflow_dispatch", self.github)
            self.assertEqual(plan, {"tag": TAG, "sha": SHA, "needs_release": True})
            self.github.release["draft"] = False
            self.assertFalse(release.plan_release(self.root, "schedule", self.github)["needs_release"])
            self.github.assets.pop(next(iter(self.github.assets)))
        # A damaged release is caught when the run plans the commit it was published from.
        with patch.object(release, "run", return_value=SHA), \
                patch.object(release, "remote_tag_commit", return_value=SHA), \
                self.assertRaisesRegex(ValueError, "incomplete"):
            release.plan_release(self.root, "schedule", self.github)
        self.assertEqual(self.github.writes, [])

    def test_release_checkout_requires_default_branch_ancestry(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github/workflows/release.yml").read_text()
        step = workflow.split("      - name: Verify and check out the release commit\n", 1)[1]
        script = step.split("        run: |\n", 1)[1].split("\n      - ", 1)[0]
        script = "\n".join(line[10:] for line in script.splitlines())
        release.run(["git", "init", "--quiet"], cwd=self.root)
        commit = ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com",
                  "commit", "--allow-empty", "--quiet", "-m"]
        release.run([*commit, "legacy"], cwd=self.root)
        legacy = release.run(["git", "rev-parse", "HEAD"], cwd=self.root).strip()
        self.write(self.root / "scripts/artifacts-npm-credprovider.mjs", b"platform bundle launcher")
        release.run(["git", "add", "scripts/artifacts-npm-credprovider.mjs"], cwd=self.root)
        release.run([*commit, "ancestor"], cwd=self.root)
        ancestor = release.run(["git", "rev-parse", "HEAD"], cwd=self.root).strip()
        release.run([*commit, "default"], cwd=self.root)
        default = release.run(["git", "rev-parse", "HEAD"], cwd=self.root).strip()
        release.run(["git", "update-ref", "refs/remotes/origin/main", default], cwd=self.root)
        release.run([*commit, "untrusted"], cwd=self.root)
        untrusted = release.run(["git", "rev-parse", "HEAD"], cwd=self.root).strip()

        bash = shutil.which("bash")
        self.assertIsNotNone(bash, "Release workflow tests require Bash on PATH (Git for Windows includes it).")
        for candidate, accepted in [(ancestor, True), (default, True), (legacy, False), (untrusted, False),
                                    (ancestor[:12], False), ("0" * 40, False)]:
            with self.subTest(candidate=candidate):
                release.run(["git", "checkout", "--quiet", "--detach", default], cwd=self.root)
                result = subprocess.run(
                    [bash, "-e", "-o", "pipefail", "-c", script], cwd=self.root,
                    env={**os.environ, "RELEASE_SHA": candidate, "DEFAULT_BRANCH": "main"},
                    capture_output=True, text=True,
                )
                self.assertEqual(result.returncode == 0, accepted, result.stderr)
                head = release.run(["git", "rev-parse", "HEAD"], cwd=self.root).strip()
                self.assertEqual(head, candidate if accepted else default)

    def test_planning_propagates_api_errors_and_corrupt_assets(self):
        self.github.assets = self.bundle()
        self.draft()
        self.github.release["draft"] = False
        with patch.object(release, "run", return_value=SHA), \
                patch.object(release, "remote_tag_commit", return_value=SHA):
            self.github.fail_list = True
            with self.assertRaisesRegex(RuntimeError, "API denied"):
                release.plan_release(self.root, "schedule", self.github)
            self.github.fail_list = False
            self.github.corrupt_download = True
            with self.assertRaisesRegex(ValueError, "checksum"):
                release.plan_release(self.root, "schedule", self.github)
        self.assertEqual(self.github.writes, [])

    def test_tag_lookup_distinguishes_absence_from_errors(self):
        with patch.object(release.subprocess, "run", return_value=subprocess.CompletedProcess([], 2)):
            self.assertIsNone(release.remote_tag_commit(self.root, TAG))
        with patch.object(release.subprocess, "run", return_value=subprocess.CompletedProcess([], 128)):
            with self.assertRaises(subprocess.CalledProcessError):
                release.remote_tag_commit(self.root, TAG)

    def test_tag_creation_never_moves_existing_tags(self):
        with patch.object(release, "remote_tag_commit", side_effect=[None, SHA]), \
                patch.object(self.github, "api", return_value={}) as api:
            release.ensure_tag(self.root, TAG, SHA, self.github)
            api.assert_called_once_with("/git/refs", "POST", {"ref": "refs/tags/" + TAG, "sha": SHA})
        with patch.object(release, "remote_tag_commit", return_value=SHA), \
                patch.object(self.github, "api") as api:
            release.ensure_tag(self.root, TAG, SHA, self.github)
            api.assert_not_called()
            with self.assertRaisesRegex(ValueError, "refusing to move"):
                release.ensure_tag(self.root, TAG, "b" * 40, self.github)
            api.assert_not_called()

    def test_all_version_fields_and_identity_must_agree(self):
        release.source_metadata(self.root, TAG)
        for name, value in [
            ("package.json", {"name": "project-intel", "version": "1.2.3", "private": True}),
            ("package.json", {"name": "project-intel", "version": TAG[1:], "private": False}),
            ("package-lock.json", {"version": "1.2.3", "packages": {"": {"version": TAG[1:]}}}),
            ("package-lock.json", {"version": TAG[1:], "packages": {"": {"version": "1.2.3"}}}),
            (".claude-plugin/plugin.json", {"name": "other", "version": TAG[1:]}),
            (".claude-plugin/plugin.json", {"name": "project-intel", "version": "1.2.3"}),
            ("agency.json", {"pluginId": "different-plugin"}),
        ]:
            path = self.root / release.SOURCE_FILES.get(name, name)
            original = path.read_bytes()
            with self.subTest(name=name, value=value):
                path.write_text(json.dumps(value))
                with self.assertRaises(ValueError):
                    release.source_metadata(self.root, TAG)
                path.write_bytes(original)

    def test_archive_roundtrip_checksum_and_reproducibility(self):
        expected = self.bundle()
        archive_name, checksum_name = release.asset_names(TAG)
        self.assertEqual(release.inspect_archive(expected[archive_name], TAG), self.files)
        (self.stage / "README.md").touch()
        self.assertEqual(self.bundle(), expected)
        (self.directory / checksum_name).write_bytes(b"wrong checksum")
        with self.assertRaisesRegex(ValueError, "checksum"):
            release.verify_bundle(self.directory, TAG)

    def test_missing_files_or_canvas_assets_fail(self):
        for name in [*release.REQUIRED, release.RUNTIME + "dist/assets/app.js"]:
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "Incomplete"):
                release.inspect_archive(self.archive({k: v for k, v in self.files.items() if k != name}), TAG)

    def test_provider_inventory_rejects_modified_binaries_and_wrong_platform(self):
        modified = {**self.files, release.PROVIDER + "runtime/bin/coreclr.dll": b"modified"}
        with self.assertRaisesRegex(ValueError, "provider"):
            release.inspect_archive(self.archive(modified), TAG)
        manifest_path = release.PROVIDER + "manifest.json"
        manifest = json.loads(self.files[manifest_path])
        manifest["platform"] = "linux-x64"
        with self.assertRaisesRegex(ValueError, "provider"):
            release.inspect_archive(self.archive({**self.files, manifest_path: json.dumps(manifest).encode()}), TAG)

    def test_linux_archives_preserve_native_executable_permissions_and_target_identity(self):
        for platform in release.PLATFORMS[1:]:
            with self.subTest(platform=platform):
                files = self.platform_files(platform)
                files[release.PROVIDER + "runtime/bin/createdump"] = b"native dump helper"
                manifest_path = release.PROVIDER + "manifest.json"
                manifest = json.loads(files[manifest_path])
                manifest["files"]["runtime/bin/createdump"] = hashlib.sha256(b"native dump helper").hexdigest()
                files[manifest_path] = json.dumps(manifest).encode()
                for name in release.WINDOWS_PROVIDER_FILES:
                    (self.stage / (release.PROVIDER + name)).unlink(missing_ok=True)
                for name, content in files.items():
                    self.write(self.stage / name, content)
                release.create_bundle(self.root, self.directory, TAG, platform)
                payload = release.verify_bundle(self.directory, TAG, platform)
                archive_name, _ = release.asset_names(TAG, platform)
                self.assertEqual(release.inspect_archive(payload[archive_name], TAG), files)
                with tarfile.open(fileobj=io.BytesIO(payload[archive_name]), mode="r:gz") as archive:
                    for entry in archive:
                        if release.executable_file(entry.name[len("project-intel/"):]):
                            self.assertEqual(entry.mode, 0o755)
                wrong = "linux-arm64" if platform == "linux-x64" else "linux-x64"
                with self.assertRaisesRegex(ValueError, "platform"):
                    release.create_bundle(self.root, self.directory, TAG, wrong)
                with self.assertRaisesRegex(ValueError, "provider"):
                    release.inspect_archive(self.archive({
                        name: content for name, content in files.items()
                        if name != release.PROVIDER + "runtime/bin/libhostpolicy.so"
                    }), TAG)
                name, checksum = release.asset_names(TAG, wrong)
                with self.assertRaisesRegex(ValueError, "platform"):
                    release.verify_payload({
                        name: payload[archive_name],
                        checksum: f"{hashlib.sha256(payload[archive_name]).hexdigest()}  {name}\n".encode(),
                    }, TAG, wrong)

    def test_archive_rejects_lost_provider_executable_permission(self):
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
            for name, content in self.platform_files("linux-x64").items():
                entry = tarfile.TarInfo("project-intel/" + name)
                entry.size = len(content)
                entry.mode = 0o644
                archive.addfile(entry, io.BytesIO(content))
        with self.assertRaisesRegex(ValueError, "permission"):
            release.inspect_archive(buffer.getvalue(), TAG)

    def test_extra_private_development_and_unsafe_files_fail(self):
        for name in [
            "package.json", "server/private.ts", "node_modules/private.js",
            ".env", "skills/refresh/.env.local", "skills/refresh/tests/test.py",
            "skills/refresh/scripts/__pycache__/cached.pyc",
            "skills/ado-auth-readiness/scripts/unexpected.ps1",
            "skills/ado-auth-readiness/scripts/vsts-npm-auth.exe",
            "skills/refresh/references/notes/private.md", "skills/refresh/references/credentials.json",
            release.RUNTIME + "dist/assets/source.js.map",
            release.RUNTIME + "dist/assets/snapshots/private.js",
            release.RUNTIME + "dist/.vite/other.json",
            release.RUNTIME + "dist/.vite/nested/manifest.json",
            release.RUNTIME + "dist/.VITE/manifest.json",
            "skills/refresh/.vite/manifest.json",
            "../escape", "/absolute", "C:/escape", "a\\escape", "skills//double.md",
        ]:
            with self.subTest(name=name), self.assertRaises(ValueError):
                release.inspect_archive(self.archive({**self.files, name: b"private"}), TAG)
        for name in [
            release.RUNTIME + "dist/.vite/other.json",
            release.RUNTIME + "dist/.vite/nested/manifest.json",
            release.RUNTIME + "dist/.VITE/manifest.json",
            "skills/refresh/.vite/manifest.json",
        ]:
            with self.subTest(name=name):
                path = self.stage / name
                if (
                    name == release.RUNTIME + "dist/.VITE/manifest.json"
                    and path.parent.exists()
                    and path.parent.samefile((self.stage / release.VITE_MANIFEST).parent)
                ):
                    # Archive-path checks above still reject this spelling on every filesystem.
                    continue
                self.write(path, b"private")
                with self.assertRaises(ValueError):
                    self.bundle()
                path.unlink()
        with self.assertRaises(ValueError):
            release.inspect_archive(self.archive(special=tarfile.TarInfo("other-root")), TAG)

    def test_archive_links_and_duplicate_members_fail(self):
        for kind in [tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.FIFOTYPE]:
            entry = tarfile.TarInfo("project-intel/skills/refresh/references/link.md")
            entry.type = kind
            entry.linkname = "../../outside"
            with self.subTest(kind=kind), self.assertRaisesRegex(ValueError, "forbidden"):
                release.inspect_archive(self.archive(special=entry), TAG)
        for name in ["project-intel/README.md", "project-intel/README.md/"]:
            entry = tarfile.TarInfo(name)
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "Duplicate"):
                release.inspect_archive(self.archive(special=entry), TAG)

    def test_create_rejects_unexpected_staged_files_and_stale_metadata(self):
        extra = self.stage / "skills" / "refresh" / ".env"
        self.write(extra, b"secret")
        with self.assertRaises(ValueError):
            self.bundle()
        extra.unlink()
        (self.stage / "README.md").write_bytes(b"stale readme")
        with self.assertRaisesRegex(ValueError, "differs"):
            self.bundle()

    def test_new_release_publishes_only_after_uploads_are_verified(self):
        expected = self.bundle()
        self.publish()
        self.assertEqual(self.github.assets, expected)
        self.assertTrue(self.github.writes[0][1]["draft"])
        self.assertTrue(self.github.writes[0][1]["generate_release_notes"])
        self.assertEqual(self.github.writes[-1][0], "publish")
        self.assertFalse(self.github.release["draft"])

    def test_stable_release_is_not_prerelease(self):
        stable = "v1.2.3"
        for file in [self.root / "plugin/.claude-plugin/plugin.json", self.stage / ".claude-plugin/plugin.json",
                     self.root / "package.json", self.root / "package-lock.json"]:
            file.write_bytes(file.read_bytes().replace(TAG[1:].encode(), stable[1:].encode()))
        self.files[".claude-plugin/plugin.json"] = (self.stage / ".claude-plugin/plugin.json").read_bytes()
        self.bundle(stable)
        release.publish_release(self.directory, stable, SHA, self.github)
        self.assertFalse(self.github.release["prerelease"])

    def test_matching_draft_resumes_missing_uploads_without_clobbering(self):
        expected = self.bundle()
        self.draft()
        first = next(iter(expected))
        self.github.assets[first] = expected[first]
        self.publish()
        self.assertEqual(self.github.assets, expected)
        self.assertEqual(len([w for w in self.github.writes if w[0] == "upload"]), len(expected) - 1)

    def test_published_rerun_is_verified_and_never_mutated(self):
        self.github.assets = self.bundle()
        self.draft()
        self.github.release["draft"] = False
        self.publish()
        self.assertEqual(self.github.writes, [])
        self.github.assets.pop(next(iter(self.github.assets)))
        with self.assertRaisesRegex(ValueError, "incomplete"):
            self.publish()
        self.assertEqual(self.github.writes, [])

    def test_mismatched_target_status_and_assets_never_publish(self):
        expected = self.bundle()
        for change in [{"target_commitish": "main"}, {"prerelease": False}]:
            self.draft()
            self.github.release.update(change)
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, "does not match"):
                self.publish()
        for assets in [{"unexpected": b"x"}, {next(iter(expected)): b"corrupt"}]:
            self.draft()
            self.github.assets = assets
            with self.subTest(assets=list(assets)), self.assertRaises(ValueError):
                self.publish()
        self.assertEqual(self.github.writes, [])

    def test_api_upload_and_download_failures_leave_no_public_release(self):
        self.bundle()
        self.github.fail_list = True
        with self.assertRaisesRegex(RuntimeError, "API denied"):
            self.publish()
        self.assertIsNone(self.github.release)
        self.github.fail_list = False
        self.github.fail_upload = True
        with self.assertRaisesRegex(RuntimeError, "interrupted"):
            self.publish()
        self.assertTrue(self.github.release["draft"])
        self.github.fail_upload = False
        self.github.corrupt_download = True
        with self.assertRaisesRegex(ValueError, "differs"):
            self.publish()
        self.assertTrue(self.github.release["draft"])
        self.assertFalse(any(w[0] == "publish" for w in self.github.writes))

    def test_lightweight_and_annotated_tags_require_default_branch_ancestry(self):
        origin = self.root / "origin.git"
        subprocess.run(["git", "init", "--bare", str(origin)], check=True, capture_output=True)

        def git(*args):
            return release.run(["git", *args], cwd=self.root).strip()

        git("init", "--initial-branch=main")
        git("config", "user.email", "test@example.invalid")
        git("config", "user.name", "Release test")
        git("add", "package.json", "package-lock.json", "plugin", ".mcp.json", "README.md", "LICENSE")
        git("commit", "-m", "Approved metadata")
        sha = git("rev-parse", "HEAD")
        git("remote", "add", "origin", str(origin))
        git("push", "origin", "main")
        self.assertIsNone(release.remote_tag_commit(self.root, TAG))
        release.validate_commit(self.root, TAG, sha, "main", require_tag=False)
        output = self.root / "github-output"
        subprocess.run([
            sys.executable, SPEC.origin, "plan", "--root", str(self.root),
            "--event", "workflow_dispatch", "--repository", "example/project-intel",
            "--output", str(output),
        ], check=True, capture_output=True)
        self.assertEqual(
            dict(line.split("=", 1) for line in output.read_text().splitlines()),
            {"tag": TAG, "sha": sha, "needs_release": "true"},
        )
        for annotated in [False, True]:
            git("tag", "-f", *(["-a", "-m", "Release candidate"] if annotated else []), TAG)
            git("push", "--force", "origin", "refs/tags/" + TAG)
            release.validate_commit(self.root, TAG, sha, "main")
            self.assertEqual(release.remote_tag_commit(self.root, TAG), sha)
            self.assertEqual(release.remote_tags(self.root), {TAG: sha})
        with self.assertRaisesRegex(ValueError, "no longer matches"):
            release.validate_commit(self.root, TAG, SHA, "main")
        git("checkout", "-b", "unapproved")
        self.write(self.root / "unapproved.txt", b"unapproved")
        git("add", "unapproved.txt")
        git("commit", "-m", "Not on default branch")
        git("tag", "-f", TAG)
        git("push", "--force", "origin", "refs/tags/" + TAG)
        with self.assertRaises(subprocess.CalledProcessError):
            release.validate_commit(self.root, TAG, git("rev-parse", "HEAD"), "main")
        with self.assertRaises(subprocess.CalledProcessError):
            release.validate_commit(self.root, TAG, git("rev-parse", "HEAD"), "main", require_tag=False)


if __name__ == "__main__":
    unittest.main()
