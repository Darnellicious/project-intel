"""Validate, archive, and publish the existing plugin package without dependencies."""

import argparse
import gzip
import hashlib
import io
import json
import re
import subprocess
import tarfile
import tempfile
from pathlib import Path, PurePosixPath


PLUGIN_ID = "b9edf0f4-9c33-4b98-b824-ad3cab953e50"
NUMBER = r"(?:0|[1-9][0-9]*)"
TAG = re.compile(rf"v({NUMBER}\.{NUMBER}\.{NUMBER}(?:-rc\.{NUMBER})?)")
ROOT_FILES = {
    ".claude-plugin/plugin.json", "agency.json", ".mcp.json", "README.md", "LICENSE",
}
SOURCE_FILES = {
    name: "plugin/" + name if name in {".claude-plugin/plugin.json", "agency.json"} else name
    for name in ROOT_FILES
}
RUNTIME = "extensions/project-intel/"
VITE_MANIFEST = RUNTIME + "dist/.vite/manifest.json"
PROVIDER = "providers/azure-artifacts/"
PLATFORMS = ("win32-x64", "linux-x64", "linux-arm64")
PROVIDER_FILES = {
    "artifacts-npm-credprovider.cmd", "artifacts-npm-credprovider", "artifacts-npm-credprovider.mjs",
    "npm/package.json", "npm/LICENSE.txt", "npm/README.md", "npm/bin/index.js",
    "npm/dist/artifacts-npm-credprovider.cjs", "npm/dist/resources/resources.json",
    "runtime/package.json", "runtime/LICENSE.txt", "runtime/README.md", "runtime/index.js",
    "runtime/bin/CredentialProvider.Microsoft.dll",
    "runtime/bin/CredentialProvider.Microsoft.deps.json",
    "runtime/bin/CredentialProvider.Microsoft.runtimeconfig.json",
    "runtime/bin/System.Private.CoreLib.dll",
    "runtime/bin/LICENSE", "runtime/bin/ThirdPartyNotices.txt",
}
WINDOWS_PROVIDER_FILES = {
    "runtime/bin/CredentialProvider.Microsoft.exe", "runtime/bin/hostfxr.dll",
    "runtime/bin/hostpolicy.dll", "runtime/bin/coreclr.dll", "runtime/bin/msalruntime.dll",
}
LINUX_PROVIDER_FILES = {
    "runtime/bin/CredentialProvider.Microsoft", "runtime/bin/libhostfxr.so",
    "runtime/bin/libhostpolicy.so", "runtime/bin/libcoreclr.so",
}
REQUIRED = ROOT_FILES | {
    RUNTIME + "extension.mjs", RUNTIME + "dist/index.html", RUNTIME + "REFRESH.md",
    "skills/ado-auth-readiness/SKILL.md",
    "skills/ado-auth-readiness/references/identity-boundaries.md",
    "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1",
    "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs",
    "skills/project-intel-refresh-v2/SKILL.md",
    "skills/project-intel-refresh-v2/references/refresh-checkpoints.md",
    "skills/project-intel-refresh-v2/scripts/artifacts.py",
    "skills/project-intel-refresh-v2/scripts/validate_snapshot.py",
} | {PROVIDER + name for name in PROVIDER_FILES | {"manifest.json"}}
LEGACY_REQUIRED = {name for name in REQUIRED if not name.startswith(PROVIDER)} - {
    "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1",
    "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs",
}
FORBIDDEN = {
    "node_modules", "tests", "__pycache__", "snapshots", "digests", "notes",
    "credentials", ".git", ".cache", ".npm", ".vite", ".tanstack",
}


def run(args, cwd=None, binary=False, data=None):
    return subprocess.run(
        args, cwd=cwd, input=data, capture_output=True, text=not binary, check=True,
    ).stdout


def version_for(tag):
    match = TAG.fullmatch(tag)
    if not match:
        raise ValueError("Expected vX.Y.Z or vX.Y.Z-rc.N without leading zeroes.")
    return match[1]


def validate_metadata(files, tag, packaged=False):
    version = version_for(tag)
    package = json.loads(files[".claude-plugin/plugin.json"])
    agency = json.loads(files["agency.json"])
    if package.get("name") != "project-intel" or package.get("version") != version:
        raise ValueError("Plugin name/version does not match the release tag.")
    if agency.get("pluginId") != PLUGIN_ID:
        raise ValueError("The existing Agency plugin identity must be preserved.")
    if not packaged:
        npm = json.loads(files["package.json"])
        lock = json.loads(files["package-lock.json"])
        versions = [npm.get("version"), lock.get("version"), lock["packages"][""].get("version")]
        if npm.get("name") != "project-intel" or any(v != version for v in versions):
            raise ValueError("Release tag, package.json, lockfile, and plugin versions must agree.")
        if npm.get("private") is not True:
            raise ValueError("The npm package must remain private.")
    return version


def source_metadata(root, tag):
    names = ROOT_FILES | {"package.json", "package-lock.json"}
    files = {name: (root / SOURCE_FILES.get(name, name)).read_bytes() for name in names}
    validate_metadata(files, tag)
    return files


def validate_commit(root, tag, sha, branch, require_tag=True):
    version_for(tag)
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Expected a full commit SHA.")
    run(["git", "check-ref-format", "refs/heads/" + branch], cwd=root)
    run([
        "git", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
        "fetch", "--no-tags", "origin",
        "+refs/heads/" + branch + ":refs/remotes/origin/release-default",
        *(["+refs/tags/" + tag + ":refs/tags/" + tag] if require_tag else []),
    ], cwd=root)
    head = run(["git", "rev-parse", "HEAD"], cwd=root).strip()
    tagged = run(["git", "rev-parse", "refs/tags/" + tag + "^{commit}"], cwd=root).strip() if require_tag else sha
    if tagged != sha or head != sha:
        raise ValueError("The tag or checkout no longer matches the event commit.")
    run(["git", "merge-base", "--is-ancestor", sha, "refs/remotes/origin/release-default"], cwd=root)
    source_metadata(root, tag)


def remote_tag_commit(root, tag):
    version_for(tag)
    result = subprocess.run(
        ["git", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
         "ls-remote", "--exit-code", "--tags", "origin", "refs/tags/" + tag],
        cwd=root, capture_output=True, text=True,
    )
    if result.returncode == 2:
        return None
    result.check_returncode()
    run([
        "git", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
        "fetch", "--no-tags", "origin", "+refs/tags/" + tag + ":refs/tags/" + tag,
    ], cwd=root)
    return run(["git", "rev-parse", "refs/tags/" + tag + "^{commit}"], cwd=root).strip()


VERSION_FILES = {
    "package.json": [["version"]],
    "package-lock.json": [["version"], ["packages", "", "version"]],
    "plugin/.claude-plugin/plugin.json": [["version"]],
}


def version_parts(version):
    core, _, candidate = version.partition("-rc.")
    return tuple(int(part) for part in core.split(".")), candidate


def version_key(tag):
    numbers, candidate = version_parts(version_for(tag))
    # A stable release sorts after its own release candidates.
    return numbers, candidate == "", int(candidate or 0)


def package_version(root):
    return json.loads((root / "package.json").read_bytes())["version"]


def check_stampable(base, version):
    """Allow a release version that equals the source version or is a later patch of it."""
    if version == base:
        return
    (base_numbers, base_candidate), (numbers, candidate) = version_parts(base), version_parts(version)
    if base_candidate or candidate or numbers[:2] != base_numbers[:2] or numbers[2] <= base_numbers[2]:
        raise ValueError(
            "Release version must match package.json or be a later patch of the same stable minor version."
        )


def stamp_version(root, tag):
    """Write an automatic patch version into the checked-out source metadata (CI only, never committed)."""
    version = version_for(tag)
    base = package_version(root)
    version_for("v" + base)
    check_stampable(base, version)
    if version != base:
        for name, paths in VERSION_FILES.items():
            file = root / name
            data = json.loads(file.read_bytes())
            for path in paths:
                target = data
                for key in path[:-1]:
                    target = target[key]
                if target.get(path[-1]) != base:
                    raise ValueError(name + " does not carry the package.json version.")
                target[path[-1]] = version
            file.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf8")
    source_metadata(root, tag)
    return version


def remote_tags(root):
    """Map each remote release tag to the commit it names (annotated tags are peeled)."""
    output = run([
        "git", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential",
        "ls-remote", "--tags", "origin", "refs/tags/v*",
    ], cwd=root)
    tags = {}
    for line in output.splitlines():
        sha, ref = line.split("\t", 1)
        name = ref.removeprefix("refs/tags/")
        peeled = name.endswith("^{}")
        name = name.removesuffix("^{}")
        if TAG.fullmatch(name) and (peeled or name not in tags):
            tags[name] = sha
    return tags


def existing_release(github, tag, tagged):
    releases = [r for r in github.pages("/releases?per_page=100") if r["tag_name"] == tag]
    if len(releases) > 1:
        raise ValueError("Multiple releases use this tag; maintainer recovery is required.")
    if not releases:
        return None
    current = releases[0]
    if current["target_commitish"] != tagged or current["prerelease"] != ("-rc." in tag):
        raise ValueError("Existing release target or prerelease status does not match.")
    return current


def verify_published(github, current, tag):
    assets = github.pages("/releases/" + str(current["id"]) + "/assets?per_page=100")
    published_files(assets, tag, github)


def plan_next_patch(root, base, sha, github):
    """Plan a release for a default-branch commit whose source version is already released."""
    if version_parts(base)[1]:
        # Release candidates are published only from an explicit source version or tag.
        return {"tag": "v" + base, "sha": remote_tag_commit(root, "v" + base), "needs_release": False}
    tags = remote_tags(root)
    at_head = sorted((name for name, commit in tags.items() if commit == sha), key=version_key)
    if at_head:
        tag = at_head[-1]
        check_stampable(base, version_for(tag))
        plan = {"tag": tag, "sha": sha, "needs_release": False}
        current = existing_release(github, tag, sha)
        if current is not None and not current["draft"]:
            verify_published(github, current, tag)
            return plan
        missing = newer_release_missing(root, github, tags, sha, tag)
        if missing:
            print("Commit does not contain the published release " + missing + "; not resuming " + tag + ".")
            return plan
        plan["needs_release"] = True
        return plan
    numbers = version_parts(base)[0]
    line = sorted(
        (name for name in tags
         if version_parts(name[1:])[0][:2] == numbers[:2] and not version_parts(name[1:])[1]),
        key=version_key,
    )
    missing = newer_release_missing(root, github, tags, sha)
    if missing:
        # A rerun of an older commit must not ship as a newer release than code already published.
        print("Commit does not contain the published release " + missing + "; skipping automatic patch.")
        return {"tag": missing, "sha": tags[missing], "needs_release": False}
    # Every existing tag on the line is reserved, published or not.
    released = [version_parts(name[1:])[0][2] for name in line]
    tag = "v{}.{}.{}".format(numbers[0], numbers[1], max([numbers[2], *released]) + 1)
    return {"tag": tag, "sha": sha, "needs_release": True}


def newer_release_missing(root, github, tags, sha, tag=None):
    """Return the highest published stable release, on any line, whose commit sha doesn't contain."""
    published = {
        r["tag_name"]: r["target_commitish"] for r in github.pages("/releases?per_page=100")
        if not r["draft"] and not r["prerelease"] and r["tag_name"] != tag
    }
    for name, target in published.items():
        # A deleted or moved tag would hide a release from the ancestry check, so both stop the release.
        if name not in tags:
            raise ValueError("Published release " + name + " has no tag; maintainer recovery is required.")
        if target != tags[name]:
            raise ValueError("Published release " + name + " no longer matches its tag; maintainer recovery is required.")
    # Explicit tags can publish a lower version on a newer commit, so every release is checked.
    for name in sorted(published, key=version_key, reverse=True):
        if not is_ancestor(root, tags[name], sha):
            return name
    return None


def is_ancestor(root, ancestor, commit):
    result = subprocess.run(
        ["git", "merge-base", "--is-ancestor", ancestor, commit], cwd=root, capture_output=True, text=True,
    )
    if result.returncode not in (0, 1):
        raise ValueError("Cannot compare " + commit + " with release commit " + ancestor + ".")
    return result.returncode == 0


def plan_release(root, event, github, tag=None):
    explicit_tag = tag is not None
    base = package_version(root)
    tag = tag or "v" + base
    version = version_for(tag)
    source_metadata(root, "v" + base)
    check_stampable(base, version)
    sha = run(["git", "rev-parse", "HEAD"], cwd=root).strip()
    plan = {"tag": tag, "sha": sha, "needs_release": False}
    tagged = remote_tag_commit(root, tag)
    if explicit_tag and tagged != sha:
        raise ValueError("Explicit release tag must exist and match the event commit.")
    stable = "-rc." not in tag

    def missing_release(commit):
        # Stable releases must contain every published stable release, so stale code never ships.
        return stable and newer_release_missing(root, github, remote_tags(root), commit, tag)

    if tagged is None:
        missing = missing_release(sha)
        if missing:
            print("Commit does not contain the published release " + missing + "; skipping " + tag + ".")
            return plan
        plan["needs_release"] = True
        return plan
    plan["sha"] = tagged
    current = existing_release(github, tag, tagged)
    if current is None or current["draft"] or explicit_tag:
        missing = missing_release(tagged)
        if not missing:
            plan["needs_release"] = True
            return plan
        if explicit_tag:
            raise ValueError("Tagged commit does not contain the published release " + missing + ".")
        print("Tagged commit does not contain the published release " + missing + "; not resuming " + tag + ".")
        if tagged == sha:
            return plan
        # A stale unfinished release doesn't block newer merges: release them as the next patch.
        return plan_next_patch(root, base, sha, github)
    if tagged == sha:
        verify_published(github, current, tag)
        return plan
    # Every merge to the default branch is released: take the next patch version.
    return plan_next_patch(root, base, sha, github)


def ensure_tag(root, tag, sha, github):
    tagged = remote_tag_commit(root, tag)
    if tagged is None:
        github.api("/git/refs", "POST", {"ref": "refs/tags/" + tag, "sha": sha})
        tagged = remote_tag_commit(root, tag)
    if tagged != sha:
        raise ValueError("Release tag does not match the verified commit; refusing to move it.")


def safe_path(name):
    parts = PurePosixPath(name).parts
    manifest = name == "project-intel/" + VITE_MANIFEST
    if (
        not parts or parts[0] != "project-intel" or "\\" in name
        or ":" in name or name.startswith("/") or "//" in name
        or any(p in {".", ".."} for p in name.split("/"))
        or any((p.lower() in FORBIDDEN and not (manifest and p == ".vite"))
               or p.startswith(".env") for p in parts)
        or any(p.startswith(".") for p in parts[1:]
               if p not in {".claude-plugin", ".mcp.json"} and not (manifest and p == ".vite"))
    ):
        raise ValueError("Unsafe or excluded archive path: " + name)
    return "/".join(parts[1:])


def allowed_file(name):
    if name.startswith(PROVIDER):
        relative = name[len(PROVIDER):]
        return relative in PROVIDER_FILES | WINDOWS_PROVIDER_FILES | LINUX_PROVIDER_FILES | {"manifest.json", "runtime/bin/createdump"} or re.fullmatch(
            r"runtime/bin/[A-Za-z0-9][A-Za-z0-9 ._-]*\.(?:dll|exe|pdb|xml|txt|docx|so(?:\.\d+)*)", relative,
        ) is not None
    if name in ROOT_FILES or name in {RUNTIME + "extension.mjs", RUNTIME + "REFRESH.md"}:
        return True
    if name in {
        "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.ps1",
        "skills/ado-auth-readiness/scripts/Setup-AzureArtifactsNpm.mjs",
    }:
        return True
    parts = PurePosixPath(name).parts
    if len(parts) == 3 and parts[0] == "skills" and parts[2] == "SKILL.md":
        return True
    if (
        len(parts) == 4 and parts[0] == "skills"
        and ((parts[2] == "references" and name.endswith(".md"))
             or (parts[2] == "scripts" and name.endswith(".py")))
    ):
        return True
    if name in {RUNTIME + "dist/index.html", VITE_MANIFEST}:
        return True
    return name.startswith(RUNTIME + "dist/assets/") and PurePosixPath(name).suffix in {
        ".js", ".css", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2",
    }


def validate_provider(files):
    manifest = json.loads(files[PROVIDER + "manifest.json"])
    inventory = manifest.get("files")
    if (
        manifest.get("schemaVersion") != 1 or manifest.get("platform") not in PLATFORMS
        or manifest.get("npmVersion") != "1.2.1" or manifest.get("nativeVersion") != "2.0.5"
        or not isinstance(inventory, dict) or not PROVIDER_FILES <= inventory.keys()
    ):
        raise ValueError("Invalid bundled provider manifest.")
    native_files = WINDOWS_PROVIDER_FILES if manifest["platform"] == "win32-x64" else LINUX_PROVIDER_FILES
    if not native_files <= inventory.keys():
        raise ValueError("Incomplete bundled provider runtime.")
    actual = {
        name[len(PROVIDER):]: data for name, data in files.items()
        if name.startswith(PROVIDER) and name != PROVIDER + "manifest.json"
    }
    if actual.keys() != inventory.keys() or any(
        not allowed_file(PROVIDER + name) or hashlib.sha256(data).hexdigest() != inventory[name]
        for name, data in actual.items()
    ):
        raise ValueError("Bundled provider files do not match their inventory.")
    for folder, name, version in [
        ("npm", "@microsoft/artifacts-npm-credprovider", "1.2.1"),
        ("runtime", "@microsoft/artifacts-credprovider-" + (
            "win-x64" if manifest["platform"] == "win32-x64" else manifest["platform"]), "2.0.5"),
    ]:
        package = json.loads(files[PROVIDER + folder + "/package.json"])
        if package.get("name") != name or package.get("version") != version or package.get("license") != "MIT":
            raise ValueError("Invalid bundled provider package metadata.")


def executable_file(name):
    return name in {
        PROVIDER + "artifacts-npm-credprovider",
        PROVIDER + "runtime/bin/CredentialProvider.Microsoft",
        PROVIDER + "runtime/bin/createdump",
    }


def inspect_archive(archive, tag, legacy=False):
    if legacy and tag != "v0.2.0":
        raise ValueError("Legacy archives are supported only for the existing v0.2.0 release.")
    required = LEGACY_REQUIRED if legacy else REQUIRED
    files = {}
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        total = 0
        seen = set()
        for entry in tar:
            name = safe_path(entry.name)
            if name in seen:
                raise ValueError("Duplicate archive entry: " + entry.name)
            seen.add(name)
            if not (entry.isfile() or entry.isdir()):
                raise ValueError("Archive links and special files are forbidden: " + entry.name)
            if entry.isdir():
                if name and not any(p.startswith(name + "/") for p in required) and not (
                    name.startswith("skills/") or name.startswith(RUNTIME + "dist/assets")
                ):
                    raise ValueError("Unexpected archive directory: " + entry.name)
                continue
            if entry.name.endswith("/"):
                raise ValueError("Regular file has a directory path: " + entry.name)
            if executable_file(name) and entry.mode & 0o111 != 0o111:
                raise ValueError("Provider executable permission is missing: " + entry.name)
            total += entry.size
            if total > 128 * 1024 * 1024 or not allowed_file(name) or (
                legacy and (name.startswith(PROVIDER) or name in REQUIRED - LEGACY_REQUIRED)
            ):
                raise ValueError("Unexpected or oversized archive content: " + entry.name)
            files[name] = tar.extractfile(entry).read()
    missing = required - files.keys()
    if missing or not any(name.startswith(RUNTIME + "dist/assets/") for name in files):
        raise ValueError("Incomplete plugin archive; missing required files/assets: " + ", ".join(sorted(missing)))
    if not legacy:
        validate_provider(files)
    validate_metadata(files, tag, packaged=True)
    json.loads(files[".mcp.json"])
    return files


def asset_names(tag, platform="win32-x64"):
    version_for(tag)
    if platform not in PLATFORMS:
        raise ValueError("Unsupported provider platform.")
    archive = "project-intel-" + tag + "-" + platform + ".tar.gz"
    return archive, archive + ".sha256"


def verify_payload(payload, tag, platform="win32-x64", legacy=False):
    archive_name, checksum_name = (
        ("project-intel-v0.2.0.tar.gz", "project-intel-v0.2.0.tar.gz.sha256")
        if legacy else asset_names(tag, platform)
    )
    archive = payload[archive_name]
    checksum = payload[checksum_name]
    expected = f"{hashlib.sha256(archive).hexdigest()}  {archive_name}\n".encode()
    if checksum != expected:
        raise ValueError("Archive checksum does not match its sidecar.")
    files = inspect_archive(archive, tag, legacy=legacy)
    if not legacy and json.loads(files[PROVIDER + "manifest.json"])["platform"] != platform:
        raise ValueError("Archive provider platform does not match the asset name.")
    return {archive_name: archive, checksum_name: checksum}


def published_files(assets, tag, github):
    names = [asset["name"] for asset in assets]
    legacy_names = {"project-intel-v0.2.0.tar.gz", "project-intel-v0.2.0.tar.gz.sha256"}
    legacy = tag == "v0.2.0" and set(names) == legacy_names
    expected_names = legacy_names if legacy else {
        name for platform in PLATFORMS for name in asset_names(tag, platform)
    }
    if len(names) != len(expected_names) or set(names) != expected_names:
        raise ValueError("Published release is incomplete or has unexpected assets.")
    payload = {asset["name"]: github.download(asset) for asset in assets}
    for platform in ("win32-x64",) if legacy else PLATFORMS:
        verify_payload(payload, tag, platform, legacy=legacy)
    archive = "project-intel-v0.2.0.tar.gz" if legacy else asset_names(tag)[0]
    return inspect_archive(payload[archive], tag, legacy=legacy)


def verify_bundle(directory, tag, platform=None):
    payload = {}
    for target in (platform,) if platform else PLATFORMS:
        payload.update(verify_payload({
            name: (directory / name).read_bytes() for name in asset_names(tag, target)
        }, tag, target))
    return payload


def create_bundle(root, directory, tag, platform=None):
    metadata = source_metadata(root, tag)
    stage = root / ".output" / "project-intel"
    if stage.is_symlink() or not stage.is_dir():
        raise ValueError("Expected a regular staged plugin directory.")
    files = {}
    for file in sorted(stage.rglob("*")):
        if file.is_symlink() or not (file.is_file() or file.is_dir()):
            raise ValueError("Package contains a link or special file: " + str(file))
        if file.is_file():
            name = file.relative_to(stage).as_posix()
            safe_path("project-intel/" + name)
            if not allowed_file(name):
                raise ValueError("Unexpected packaged file: " + name)
            files[name] = file.read_bytes()
    for name in ROOT_FILES:
        if files.get(name) != metadata[name]:
            raise ValueError("Packaged metadata/documentation differs from the checkout: " + name)
    target = json.loads(files[PROVIDER + "manifest.json"])["platform"]
    if platform is not None and target != platform:
        raise ValueError("Staged provider platform does not match the requested archive target.")
    # Normalize tar/gzip timestamps, ownership, and permissions for safe reruns.
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for name, content in sorted(files.items()):
            entry = tarfile.TarInfo("project-intel/" + name)
            entry.size = len(content)
            entry.mode = 0o755 if executable_file(name) else 0o644
            tar.addfile(entry, io.BytesIO(content))
    archive = gzip.compress(buffer.getvalue(), mtime=0)
    if inspect_archive(archive, tag) != files:
        raise ValueError("Archive contents differ from the staged package.")
    directory.mkdir(parents=True, exist_ok=True)
    archive_name, checksum_name = asset_names(tag, target)
    (directory / archive_name).write_bytes(archive)
    (directory / checksum_name).write_text(
        f"{hashlib.sha256(archive).hexdigest()}  {archive_name}\n", encoding="ascii", newline="\n",
    )
    verify_bundle(directory, tag, target)


class GitHub:
    def __init__(self, repository):
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
            raise ValueError("Expected an owner/repository identifier.")
        self.repository = repository
        self.base = "repos/" + repository

    def api(self, endpoint, method="GET", data=None):
        args = ["gh", "api", "--method", method, self.base + endpoint]
        payload = None
        if data is not None:
            args += ["--input", "-"]
            payload = json.dumps(data)
        return json.loads(run(args, data=payload))

    def pages(self, endpoint):
        pages = json.loads(run(["gh", "api", "--paginate", "--slurp", self.base + endpoint]))
        return [item for page in pages for item in page]

    def download(self, asset):
        return run([
            "gh", "api", self.base + "/releases/assets/" + str(asset["id"]),
            "--header", "Accept: application/octet-stream",
        ], binary=True)

    def upload(self, tag, file):
        run(["gh", "release", "upload", tag, str(file), "--repo", self.repository])


def publish_release(directory, tag, sha, github):
    expected = verify_bundle(directory, tag)
    prerelease = "-rc." in tag
    releases = [r for r in github.pages("/releases?per_page=100") if r["tag_name"] == tag]
    if len(releases) > 1:
        raise ValueError("Multiple releases use this tag; maintainer recovery is required.")
    release = releases[0] if releases else github.api("/releases", "POST", {
        "tag_name": tag, "target_commitish": sha, "name": "Project Intel " + tag,
        "draft": True, "prerelease": prerelease, "generate_release_notes": True,
    })
    endpoint = "/releases/" + str(release["id"])

    def check_identity(current):
        if (
            current["tag_name"] != tag or current["target_commitish"] != sha
            or current["prerelease"] != prerelease
        ):
            raise ValueError("Existing release target or prerelease status does not match.")

    def checked_assets():
        assets = github.pages(endpoint + "/assets?per_page=100")
        names = [a["name"] for a in assets]
        if len(set(names)) != len(names) or set(names) - expected.keys():
            raise ValueError("Unexpected or duplicate release assets; refusing to replace binaries.")
        for asset in assets:
            if github.download(asset) != expected[asset["name"]]:
                raise ValueError("Existing release asset differs: " + asset["name"])
        return set(names)

    check_identity(release)
    present = checked_assets()
    if not release["draft"]:
        if present != expected.keys():
            raise ValueError("Published release is incomplete; refusing to modify it.")
        print("Published release already matches; no changes made.")
        return
    for name in sorted(expected.keys() - present):
        github.upload(tag, directory / name)
    if checked_assets() != expected.keys():
        raise ValueError("Draft upload is incomplete; release remains unpublished.")
    current = github.api(endpoint)
    check_identity(current)
    if not current["draft"]:
        raise ValueError("Release changed during publication; inspect it before retrying.")
    result = github.api(endpoint, "PATCH", {"draft": False})
    check_identity(result)
    if result["draft"]:
        raise ValueError("GitHub did not confirm publication.")
    print("Published " + tag + " with verified archive and checksum.")


def marketplace_files(root, github):
    current = github.api("/releases/latest")
    tag = current["tag_name"]
    version_for(tag)
    if current["draft"] or current["prerelease"] or "-rc." in tag:
        raise ValueError("A published stable release is required for the marketplace.")
    assets = github.pages("/releases/" + str(current["id"]) + "/assets?per_page=100")
    files = published_files(assets, tag, github)
    catalog = (root / "plugin/.github/plugin/marketplace.json").read_bytes()
    metadata = json.loads(catalog)
    plugins = metadata.get("plugins")
    if (
        metadata.get("name") != "project-intel" or not metadata.get("owner", {}).get("name")
        or not isinstance(plugins, list) or len(plugins) != 1
        or plugins[0].get("name") != "project-intel" or plugins[0].get("source") != "."
        or plugins[0].get("strict") is not True
    ):
        raise ValueError("Invalid self-contained marketplace catalog.")
    files[".github/plugin/marketplace.json"] = catalog
    # Keep release bytes unchanged on clone, including on Windows.
    files[".gitattributes"] = b"* -text -filter -ident\n"
    return tag, files


def publish_marketplace(root, github):
    tag, files = marketplace_files(root, github)
    remote = run(["git", "remote", "get-url", "origin"], cwd=root).strip()
    with tempfile.TemporaryDirectory(prefix="project-intel-marketplace-") as directory:
        stage = Path(directory)
        git = ["git", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"]
        run(["git", "init", "--quiet"], cwd=stage)
        run(["git", "remote", "add", "origin", remote], cwd=stage)
        existing = run([*git, "ls-remote", "--heads", "origin", "refs/heads/plugin"], cwd=stage).strip()
        parent = None
        if existing:
            run([*git, "fetch", "--quiet", "--no-tags", "origin", "refs/heads/plugin"], cwd=stage)
            parent = run(["git", "rev-parse", "FETCH_HEAD"], cwd=stage).strip()
            run(["git", "read-tree", parent], cwd=stage)
        for name, content in files.items():
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
        run(["git", "add", "--all"], cwd=stage)
        tree = run(["git", "write-tree"], cwd=stage).strip()
        if parent and tree == run(["git", "rev-parse", parent + "^{tree}"], cwd=stage).strip():
            print("Marketplace already matches " + tag + "; no changes made.")
            return
        commit = run([
            "git", "-c", "user.name=github-actions[bot]",
            "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
            "commit-tree", tree, *(["-p", parent] if parent else []),
            "-m", "Publish Project Intel " + tag,
        ], cwd=stage).strip()
        # A normal push rejects concurrent changes instead of overwriting them.
        run([*git, "push", "origin", commit + ":refs/heads/plugin"], cwd=stage)
        print("Published marketplace " + tag + " to the plugin branch.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["plan", "stamp", "validate", "archive", "verify", "publish", "marketplace"])
    parser.add_argument("--tag")
    parser.add_argument("--sha")
    parser.add_argument("--branch")
    parser.add_argument("--repository")
    parser.add_argument("--event", choices=["push", "schedule", "workflow_dispatch"])
    parser.add_argument("--output", type=Path)
    parser.add_argument("--allow-untagged", action="store_true")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument("--directory", type=Path, default=Path(".output/releases"))
    parser.add_argument("--platform", choices=PLATFORMS)
    args = parser.parse_args()
    if args.command == "marketplace":
        if not args.repository:
            parser.error("--repository is required for marketplace publication.")
        publish_marketplace(args.root, GitHub(args.repository))
        return
    if args.command == "plan":
        if not args.repository or not args.event or not args.output:
            parser.error("--repository, --event, and --output are required for planning.")
        plan = plan_release(args.root, args.event, GitHub(args.repository), args.tag)
        with args.output.open("a", encoding="utf8") as output:
            for key, value in plan.items():
                output.write(f"{key}={str(value).lower() if isinstance(value, bool) else value}\n")
        print(json.dumps(plan))
        return
    if not args.tag:
        parser.error("--tag is required.")
    if args.command == "stamp":
        print("Release version " + stamp_version(args.root, args.tag))
        return
    if args.command in {"validate", "publish"}:
        if not args.sha or not args.branch:
            parser.error("--sha and --branch are required for commit validation.")
        validate_commit(args.root, args.tag, args.sha, args.branch,
                        require_tag=not args.allow_untagged and args.command != "publish")
    if args.command == "archive":
        create_bundle(args.root, args.directory, args.tag, args.platform)
    elif args.command == "verify":
        verify_bundle(args.directory, args.tag, args.platform)
    elif args.command == "publish":
        if not args.repository:
            parser.error("--repository is required for publication.")
        github = GitHub(args.repository)
        verify_bundle(args.directory, args.tag)
        if "-rc." not in args.tag:
            # Checked again here so a retried publish job can't ship code older than the latest release.
            missing = newer_release_missing(args.root, github, remote_tags(args.root), args.sha, args.tag)
            if missing:
                raise ValueError("Commit does not contain the published release " + missing + "; refusing to publish.")
        ensure_tag(args.root, args.tag, args.sha, github)
        validate_commit(args.root, args.tag, args.sha, args.branch)
        publish_release(args.directory, args.tag, args.sha, github)


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        print(error.stderr.decode() if isinstance(error.stderr, bytes) else error.stderr)
        raise
