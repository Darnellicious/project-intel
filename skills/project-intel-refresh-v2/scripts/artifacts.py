"""Merge resource discoveries into a staged snapshot, without accessing resources."""

import argparse
from copy import deepcopy
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit, urlunsplit


SECRET = re.compile(
    r"(?:^|[^a-z0-9])(?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|"
    r"api[_-]?key|apikey|auth(?:[_-]?(?:key|token))?|client[_-]?secret|subscription[_-]?key|"
    r"key|password|passwd|secret|sig|signature|authorization|"
    r"credential|code|session(?:[_-]?(?:id|key|token))?|tempauth|s(?:e|p|r|v|ig|koid|ktid|kt|ke|ks|kv)|x-amz-[a-z-]+|x-goog-[a-z-]+)"
    r"\s*=", re.I
)
BEARER = re.compile(r"(?:\bbearer\s+|eyJ[a-zA-Z0-9_-]{10,}\.eyJ|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})", re.I)


def safe_text(value):
    return isinstance(value, str) and bool(value.strip()) and not SECRET.search(unquote(value)) and not BEARER.search(unquote(value))


def url_identity(value):
    if not safe_text(value) or any(c.isspace() or ord(c) < 32 for c in value) or "\\" in value:
        raise ValueError("Unsafe resource URL")
    try:
        parsed = urlsplit(value)
        if (parsed.scheme.lower() not in ("http", "https") or not parsed.hostname
                or parsed.username is not None or parsed.password is not None
                or any(x in value for x in ("<", ">", "..."))):
            raise ValueError("Unsafe resource URL")
        port = parsed.port
        host = parsed.hostname.lower()
        if ":" in host:
            host = "[" + host + "]"
        if port is not None and not ((parsed.scheme.lower() == "http" and port == 80)
                         or (parsed.scheme.lower() == "https" and port == 443)):
            host += ":" + str(port)
        base = urlunsplit((parsed.scheme.lower(), host, parsed.path or "/", "", ""))
        suffix = value.split("://", 1)[1]
        if "?" in suffix.split("#", 1)[0]:
            base += "?" + parsed.query
        if "#" in suffix:
            base += "#" + parsed.fragment
        return base
    except ValueError as error:
        raise ValueError("Unsafe resource URL") from error


def check_source(source):
    if not isinstance(source, dict) or not all(safe_text(source.get(k)) for k in ("id", "title", "type")):
        raise ValueError("Discovery requires a valid source")
    if source["type"] not in ("email", "chat", "channel", "meeting", "document", "workitem", "issue", "discussion", "other"):
        raise ValueError("Invalid discovery source type")
    for key in ("date", "from"):
        if key in source and source[key] is not None and not safe_text(source[key]):
            raise ValueError("Unsafe discovery metadata")
    if source.get("url"):
        url_identity(source["url"])
    return {k: source[k] for k in ("id", "title", "type", "url", "date", "from") if k in source and source[k] is not None}


def discovery_identity(discovery):
    source = discovery["source"]
    identity = tuple(source.get(k) for k in ("type", "url", "title", "date", "from"))
    if not source.get("url"):
        identity += (source["id"], discovery["discoveredAt"])
    return identity


def merge(candidate, previous=None):
    if not isinstance(candidate, dict) or not safe_text(candidate.get("projectId")) or not safe_text(candidate.get("generatedAt")):
        raise ValueError("Invalid candidate project or discovery time")
    if previous is not None and (not isinstance(previous, dict) or previous.get("projectId") != candidate["projectId"]):
        raise ValueError("Previous snapshot belongs to another project")
    sources = {s["id"]: s for s in candidate.get("sources", []) if isinstance(s, dict) and isinstance(s.get("id"), str)}
    resources = {}
    old_artifacts = previous.get("artifacts", []) if previous is not None else []
    new_artifacts = candidate.get("artifacts", [])
    if not isinstance(old_artifacts, list) or not isinstance(new_artifacts, list):
        raise ValueError("artifacts must be an array")

    def add(entry, old):
        if not isinstance(entry, dict) or not safe_text(entry.get("title")):
            raise ValueError("Artifact requires a safe title")
        key = url_identity(entry.get("url"))
        kind = entry.get("type")
        if kind is not None and not safe_text(kind):
            raise ValueError("Invalid artifact type")
        if old:
            discoveries = entry.get("discoveries")
            if not isinstance(discoveries, list) or not discoveries:
                raise ValueError("Artifact requires discoveries")
            discoveries = [{"source": check_source(d.get("source")), "discoveredAt": d.get("discoveredAt")}
                           for d in discoveries if isinstance(d, dict)]
            if len(discoveries) != len(entry["discoveries"]) or any(not safe_text(d["discoveredAt"]) for d in discoveries):
                raise ValueError("Invalid discovery")
        else:
            refs = entry.get("sourceIds")
            if not isinstance(refs, list) or not refs or any(not isinstance(ref, str) or ref not in sources for ref in refs):
                raise ValueError("Artifact requires known sourceIds")
            discoveries = [{"source": check_source(sources[ref]), "discoveredAt": candidate["generatedAt"]} for ref in refs]
        if key not in resources:
            resources[key] = {"title": entry["title"], "url": entry["url"], "discoveries": []}
            if kind:
                resources[key]["type"] = kind
        elif kind and not resources[key].get("type"):
            resources[key]["type"] = kind
        target = resources[key]["discoveries"]
        for discovery in discoveries:
            identity = discovery_identity(discovery)
            if not any(discovery_identity(d) == identity for d in target):
                target.append(discovery)

    for artifact in old_artifacts:
        add(artifact, True)
    for artifact in new_artifacts:
        add(artifact, False)
    result = deepcopy(candidate)
    result["artifacts"] = list(resources.values())
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--previous", type=Path)
    args = parser.parse_args()
    try:
        candidate = json.loads(args.candidate.read_text(encoding="utf-8-sig"))
        previous = json.loads(args.previous.read_text(encoding="utf-8-sig")) if args.previous else None
        result = merge(candidate, previous)
        args.candidate.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError, TypeError) as error:
        print("Artifact merge failed: " + str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
