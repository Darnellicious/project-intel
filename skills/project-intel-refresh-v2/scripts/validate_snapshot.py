"""Validate the audited Project Intel snapshot shape without writing any files."""

import argparse
from datetime import datetime
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit
from artifacts import check_source, safe_text, url_identity


ROOT_FIELDS = {
    "projectId", "generatedAt", "windowDays", "summary", "health", "healthReason",
    "changes", "items", "backlog", "stakeholders", "sources", "workItems",
}
OPTIONAL_ROOT_FIELDS = {"artifacts"}


def validate(data, project, previous=None):
    errors, warnings = [], []
    if not isinstance(data, dict):
        return {"status": "failed", "errors": ["Snapshot must be an object"], "warnings": []}
    missing, extra = ROOT_FIELDS - data.keys(), data.keys() - ROOT_FIELDS - OPTIONAL_ROOT_FIELDS
    if missing:
        errors.append("Missing root fields: " + ", ".join(sorted(missing)))
    if extra:
        errors.append("Unknown root fields; check current plugin schema: " + ", ".join(sorted(extra)))
    if data.get("projectId") != project:
        errors.append("projectId does not match selected project")
    for key in ["projectId", "summary", "healthReason"]:
        if not isinstance(data.get(key), str) or not data[key].strip():
            errors.append(key + " must be a nonempty string")
    if data.get("health") not in ("red", "yellow", "green"):
        errors.append("Invalid health")
    if type(data.get("windowDays")) is not int or data["windowDays"] <= 0:
        errors.append("windowDays must be a positive integer")
    try:
        generated = datetime.fromisoformat(data.get("generatedAt", "").replace("Z", "+00:00"))
        if generated.utcoffset() is None:
            raise ValueError("Missing timezone")
    except (AttributeError, TypeError, ValueError):
        errors.append("generatedAt must be an ISO datetime with timezone")
    lists = {}
    for key in ["changes", "items", "backlog", "stakeholders", "sources", "workItems"]:
        value = data.get(key)
        if not isinstance(value, list) or any(not isinstance(x, dict) for x in value):
            errors.append(key + " must be an array of objects")
            lists[key] = []
        else:
            lists[key] = value

    def nonempty(entry, field, label):
        if not isinstance(entry.get(field), str) or not entry[field].strip():
            errors.append(label + " requires nonempty " + field)

    def optional_text(entry, field, label):
        if field in entry and not isinstance(entry[field], str):
            errors.append(label + " " + field + " must be a string when present")

    def date_field(entry, field, label, required=False):
        if field not in entry:
            if required:
                errors.append(label + " requires " + field)
            return
        value = entry[field]
        if value is None and not required:
            return
        try:
            if not isinstance(value, str) or len(value) < 10:
                raise ValueError("Invalid date")
            datetime.fromisoformat(value.replace("Z", "+00:00"))
        except (TypeError, ValueError):
            errors.append(label + " has invalid " + field)

    def ids_for(key):
        ids = set()
        for entry in lists[key]:
            value = entry.get("id")
            if not isinstance(value, str) or not value.strip():
                errors.append(key + " entry requires nonempty string id")
            elif value in ids:
                errors.append(key + " contains duplicate id: " + value)
            else:
                ids.add(value)
        return ids

    source_ids = ids_for("sources")
    item_ids = ids_for("items")
    ids_for("backlog")
    for source in lists["sources"]:
        nonempty(source, "title", "Source")
        if source.get("type") not in ("email", "chat", "channel", "meeting", "document", "workitem", "issue", "discussion", "other"):
            errors.append("Invalid source type")
        date_field(source, "date", "Source")
        url = source.get("url")
        if url is None or url == "":
            warnings.append("Source URL unavailable; verify coverage explanation: " + str(source.get("id")))
            continue
        try:
            url_identity(url)
            parsed = urlsplit(url) if isinstance(url, str) else None
            valid = (
                parsed is not None and parsed.scheme in ("http", "https")
                and bool(parsed.hostname) and parsed.username is None
                and parsed.password is None and not any(x in url for x in ("<", ">", "..."))
                and not any(c.isspace() for c in url)
            )
        except ValueError:
            valid = False
        if not valid:
            errors.append("Invalid or placeholder source URL: " + str(source.get("id")))
    for key in ["changes", "items", "backlog"]:
        for entry in lists[key]:
            refs = entry.get("sourceIds")
            if not isinstance(refs, list) or not refs:
                errors.append(key + " entry requires nonempty sourceIds")
            elif any(not isinstance(ref, str) or ref not in source_ids for ref in refs):
                errors.append(key + " references an unknown source id")
    for entry in lists["changes"]:
        nonempty(entry, "text", "Change")
        date_field(entry, "date", "Change", required=True)
        if "itemId" in entry and (
            not isinstance(entry["itemId"], str) or entry["itemId"] not in item_ids
        ):
            errors.append("Change references an unknown item id")
    for entry in lists["items"]:
        if entry.get("kind") not in ("action", "decision", "risk", "question", "milestone", "update"):
            errors.append("Invalid item kind")
        if entry.get("status") not in ("open", "in-progress", "blocked", "done"):
            errors.append("Invalid item status")
        if entry.get("priority") not in ("P0", "P1", "P2"):
            errors.append("Invalid item priority")
        if not isinstance(entry.get("title"), str) or not entry["title"].strip():
            errors.append("Item requires title")
        if "severity" in entry and entry["severity"] not in ("high", "medium", "low"):
            errors.append("Invalid item severity")
        date_field(entry, "date", "Item")
        date_field(entry, "due", "Item")
        if "ownerIsMe" in entry and type(entry["ownerIsMe"]) is not bool:
            errors.append("ownerIsMe must be boolean")
        optional_text(entry, "detail", "Item")
        optional_text(entry, "owner", "Item")
    for entry in lists["backlog"]:
        nonempty(entry, "title", "Backlog entry")
        if entry.get("priority") not in ("P0", "P1", "P2"):
            errors.append("Invalid backlog priority")
        if entry.get("type") not in ("Epic", "Feature", "User Story", "Task", "Bug"):
            errors.append("Invalid backlog type")
        if "acceptanceCriteria" in entry and (
            not isinstance(entry["acceptanceCriteria"], list)
            or any(not isinstance(x, str) or not x.strip() for x in entry["acceptanceCriteria"])
        ):
            errors.append("acceptanceCriteria must be an array of nonempty strings")
    for entry in lists["stakeholders"]:
        nonempty(entry, "name", "Stakeholder")
        nonempty(entry, "role", "Stakeholder")
    for entry in lists["workItems"]:
        if type(entry.get("id")) is not int or entry["id"] <= 0:
            errors.append("Work item id must be a positive integer")
        nonempty(entry, "title", "Work item")
        nonempty(entry, "state", "Work item")
    artifacts = data.get("artifacts", [])
    if not isinstance(artifacts, list):
        errors.append("artifacts must be an array")
    else:
        urls = set()
        for artifact in artifacts:
            try:
                if not isinstance(artifact, dict) or not safe_text(artifact.get("title")):
                    raise ValueError("Invalid artifact title")
                key = url_identity(artifact.get("url"))
                if key in urls:
                    raise ValueError("Duplicate artifact URL")
                urls.add(key)
                if "type" in artifact and not safe_text(artifact["type"]):
                    raise ValueError("Invalid artifact type")
                discoveries = artifact.get("discoveries")
                if not isinstance(discoveries, list) or not discoveries:
                    raise ValueError("Artifact requires discoveries")
                for discovery in discoveries:
                    if not isinstance(discovery, dict):
                        raise ValueError("Invalid discovery")
                    check_source(discovery.get("source"))
                    timestamp = discovery.get("discoveredAt")
                    if not isinstance(timestamp, str) or datetime.fromisoformat(timestamp.replace("Z", "+00:00")).utcoffset() is None:
                        raise ValueError("Invalid discovery time")
            except (TypeError, ValueError) as error:
                errors.append("Invalid artifact: " + str(error))
    if previous is not None:
        if not isinstance(previous, dict) or previous.get("projectId") != project:
            errors.append("Previous snapshot must belong to selected project")
        elif not isinstance(previous.get("items"), list) or any(
            not isinstance(x, dict) for x in previous["items"]
        ):
            errors.append("Previous snapshot items must be an array of objects")
        else:
            current = {item.get("id"): item for item in lists["items"]
                       if isinstance(item.get("id"), str)}
            for old in previous["items"]:
                status = old.get("status", "open")
                if status in ("open", "in-progress", "blocked") or (
                    old.get("kind") == "action" and status == "done"
                ):
                    if not isinstance(old.get("id"), str) or old["id"] not in item_ids:
                        errors.append("Previously tracked item missing; preserve identity/status explicitly")
                item_id = old.get("id")
                if not isinstance(item_id, str) or item_id not in current:
                    continue
                if status in ("open", "in-progress", "blocked", "done") and (
                    current[item_id].get("status") != status
                ):
                    if not any(
                        change.get("itemId") == item_id
                        and change not in previous.get("changes", [])
                        for change in lists["changes"]
                    ):
                        errors.append("Status transition requires a cited change for item: " + item_id)
        if isinstance(previous, dict) and previous.get("projectId") == project:
            try:
                old_artifacts = previous.get("artifacts", [])
                if not isinstance(old_artifacts, list) or not isinstance(artifacts, list):
                    raise ValueError("artifacts must be arrays")
                current = {url_identity(a["url"]): a for a in artifacts}
                for old in old_artifacts:
                    old_key = url_identity(old["url"])
                    old_discoveries = old["discoveries"]
                    if not isinstance(old_discoveries, list) or not old_discoveries:
                        raise ValueError("previous artifact requires discoveries")
                    for discovery in old_discoveries:
                        check_source(discovery["source"])
                        timestamp = discovery["discoveredAt"]
                        if not isinstance(timestamp, str) or datetime.fromisoformat(timestamp.replace("Z", "+00:00")).utcoffset() is None:
                            raise ValueError("invalid previous discovery time")
                    if old_key not in current or any(d not in current[old_key]["discoveries"] for d in old_discoveries):
                        raise ValueError("previous artifact or discovery missing")
            except (TypeError, ValueError, KeyError) as error:
                errors.append("Artifact retention check failed: " + str(error))
    return {"status": "failed" if errors else "passed", "errors": errors, "warnings": warnings}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--project", required=True)
    parser.add_argument("--previous", type=Path)
    args = parser.parse_args()
    try:
        data = json.loads(args.snapshot.read_text(encoding="utf-8-sig"))
        previous = json.loads(args.previous.read_text(encoding="utf-8-sig")) if args.previous else None
    except (OSError, UnicodeError, json.JSONDecodeError) as error:
        print(json.dumps({"status": "blocked", "error": str(error)}), file=sys.stderr)
        return 2
    report = validate(data, args.project, previous)
    print(json.dumps(report, indent=2))
    return 1 if report["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
