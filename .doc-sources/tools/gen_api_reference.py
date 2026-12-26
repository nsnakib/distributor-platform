"""Usage: python3 .doc-sources/tools/gen_api_reference.py

Generates .doc-sources/docs/architecture/api-reference.md (the internal API reference, BE-9.04) from
the OpenAPI contract, so the reference cannot drift from it. Needs PyYAML."""
import collections, os, yaml

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
SPEC = f"{ROOT}/backend/src/main/resources/openapi/api-v1.yaml"
OUT = f"{ROOT}/.doc-sources/docs/architecture/api-reference.md"

doc = yaml.safe_load(open(SPEC))
by_tag = collections.OrderedDict()
for path, item in doc["paths"].items():
    for method, op in item.items():
        if method not in ("get", "post", "put", "patch", "delete"):
            continue
        tag = (op.get("tags") or ["other"])[0]
        perm = op.get("x-permission", "")
        if isinstance(perm, list):
            perm = ", ".join(perm)
        by_tag.setdefault(tag, []).append(
            (path, method.upper(), op.get("operationId", ""), op.get("summary", ""), str(perm)))

count = sum(len(v) for v in by_tag.values())
out = [
    "| | |\n|---|---|\n| **Status** | Generated from the contract |\n| **Owner** | Backend lead |\n"
    f"| **Source** | `backend/src/main/resources/openapi/api-v1.yaml` ({count} operations) |\n\n",
    "# Internal API reference\n\nOne table per tag, generated from the OpenAPI contract so it cannot drift "
    "from it. The contract is the source of truth for request and response shapes; the design rules "
    "(errors, idempotency, pagination, ETags) are in the API design document. Regenerate after a contract "
    "change with `python3 .doc-sources/tools/gen_api_reference.py`.\n\n",
]
for tag, ops in by_tag.items():
    out.append(f"## {tag}\n\n| Method | Path | Permission | operationId | Summary |\n|---|---|---|---|---|\n")
    for path, method, op_id, summary, perm in sorted(ops):
        out.append(f"| {method} | `{path}` | {('`'+perm+'`') if perm else ''} | `{op_id}` | {summary.replace('|', '/')} |\n")
    out.append("\n")
open(OUT, "w").write("".join(out))
print(count, "operations,", len(by_tag), "tags")
