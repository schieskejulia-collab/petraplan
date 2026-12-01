#!/usr/bin/env python3
"""Read-only, bounded scan of a Git candidate against a private JSON receipt.

Output is private by default: it contains source fingerprints and source paths.
It is evidence for the stated scan, never proof that every possible encoding,
inference or unrelated secret has been excluded. No credentials are consumed.
"""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path
from urllib.parse import quote

PUBLIC_SCHEMA_VALUES = {
    "API_SALES_ORDER_SRV.A_SalesOrderType",
    "API_SALES_ORDER_SRV.A_SalesOrderItemType",
}
TARGET_FIELDS = {
    "SoldToParty", "CreatedByUser", "PurchaseOrderByCustomer",
    "PurchaseOrderByShipToParty", "Material", "MaterialByCustomer",
    "SalesOrderItemText", "IncotermsTransferLocation", "IncotermsLocation1",
    "IncotermsLocation2", "NetAmount", "TotalNetAmount", "TaxAmount", "CostAmount",
}
AMOUNT_FIELDS = {"NetAmount", "TotalNetAmount", "TaxAmount", "CostAmount"}


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])


def source_tokens(value, path=""):
    """Explicit, finite selection; intentionally excludes short generic IDs/units."""
    if isinstance(value, dict):
        for key, child in value.items():
            pointer = str(key).replace("~", "~0").replace("/", "~1")
            yield from source_tokens(child, f"{path}/{pointer}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from source_tokens(child, f"{path}/{index}")
    elif isinstance(value, str) and value and (
        len(value) >= 8 or path.rsplit("/", 1)[-1] in TARGET_FIELDS
    ):
        yield path, value


def fragment_scan(files, source):
    matches = []
    tokens = list(source_tokens(source))
    for path, token in tokens:
        variants = {
            "literal": token,
            "json-escaped": json.dumps(token, ensure_ascii=False)[1:-1],
            "json-ascii-escaped": json.dumps(token, ensure_ascii=True)[1:-1],
        }
        if token.startswith(("https://", "http://")):
            variants["uri-percent-encoded"] = quote(token, safe="")
        if path.rsplit("/", 1)[-1] in AMOUNT_FIELDS and "." in token:
            variants["decimal-comma"] = token.replace(".", ",")
        for filename, data in files.items():
            matched = sorted({kind for kind, variant in variants.items() if variant.encode() in data})
            if matched:
                matches.append({
                    "file": filename, "sourcePath": path,
                    "sourceValueSha256": sha256(token.encode()),
                    "forms": matched,
                    "classification": "public-schema-identifier" if token in PUBLIC_SCHEMA_VALUES else "review-required",
                })
    return {"selectedSourceStrings": len(tokens), "matches": matches,
            "unresolvedMatches": sum(m["classification"] == "review-required" for m in matches)}


def audit(repo, base, candidate, source_bytes):
    base = git(repo, "rev-parse", "--verify", f"{base}^{{commit}}").decode().strip()
    candidate = git(repo, "rev-parse", "--verify", f"{candidate}^{{commit}}").decode().strip()
    subprocess.run(["git", "-C", str(repo), "merge-base", "--is-ancestor", base, candidate], check=True)
    changed = set(filter(None, git(repo, "diff", "--name-only", "-z", base, candidate).decode().split("\0")))
    manifest = []
    fragments = {}
    identical = []
    for entry in filter(None, git(repo, "ls-tree", "-rz", candidate).split(b"\0")):
        metadata, raw_path = entry.split(b"\t", 1)
        mode, kind, oid = metadata.decode().split()
        path = raw_path.decode()
        if kind != "blob":
            raise ValueError(f"Unsupported non-blob entry requires review: {path}")
        data = git(repo, "cat-file", "blob", oid)
        manifest.append({"path": path, "mode": mode, "gitObject": oid, "sha256": sha256(data), "size": len(data)})
        if sha256(data) == sha256(source_bytes):
            identical.append(path)
        if path in changed:
            fragments[path] = data
    scan = fragment_scan(fragments, json.loads(source_bytes))
    # Also inspect every branch commit after base: removed blobs in a reachable
    # earlier commit would still be published when this branch is pushed.
    history_identical = []
    commits = git(repo, "rev-list", f"{base}..{candidate}").decode().splitlines()
    for commit in commits:
        for entry in filter(None, git(repo, "ls-tree", "-rz", commit).split(b"\0")):
            metadata, path = entry.split(b"\t", 1)
            _, kind, oid = metadata.decode().split()
            if kind == "blob" and sha256(git(repo, "cat-file", "blob", oid)) == sha256(source_bytes):
                history_identical.append({"commit": commit, "path": path.decode()})
    manifest_bytes = (json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n").encode()
    return {
        "baseCommit": base, "candidateCommit": candidate,
        "candidateTree": git(repo, "rev-parse", f"{candidate}^{{tree}}").decode().strip(),
        "sourceSha256": sha256(source_bytes), "manifestSha256": sha256(manifest_bytes),
        "trackedFileCount": len(manifest), "changedFilesScanned": sorted(fragments),
        "sourceIdenticalFiles": identical, "sourceIdenticalFilesInBranchHistory": history_identical,
        "branchCommitsChecked": commits, "fragmentScan": scan, "manifest": manifest,
        "scope": "Exact source-byte identity across current tree and branch history; selected source-string variants in changed current files only.",
        "limits": [
            "Not a blanket proof of removal of all source-derived information or other secrets.",
            "Short generic IDs/units and numbers outside named fields are not fragment-scanned.",
            "Fragments removed in earlier branch commits are not exhaustively inspected; only full-source identity is checked there.",
            "Arbitrary encodings, compression, semantic inference, and source authentication are outside this scan.",
            "Public schema identifiers are explicitly classified; classification does not authorize publication.",
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", required=True, type=Path)
    parser.add_argument("--base", required=True)
    parser.add_argument("--candidate", default="HEAD")
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    report = audit(args.repo, args.base, args.candidate, args.source.read_bytes())
    args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    blocked = bool(report["sourceIdenticalFiles"] or report["sourceIdenticalFilesInBranchHistory"] or report["fragmentScan"]["unresolvedMatches"])
    print(json.dumps({"candidateCommit": report["candidateCommit"], "trackedFileCount": report["trackedFileCount"], "unresolvedMatches": report["fragmentScan"]["unresolvedMatches"], "reviewRequired": blocked}))
    return int(blocked)


if __name__ == "__main__":
    raise SystemExit(main())
