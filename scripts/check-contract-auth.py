#!/usr/bin/env python3
"""Heuristic lint for #411: contract functions that write caller-keyed storage without require_auth.

For each `pub fn` in contracts/*/src/lib.rs that takes an `Address` parameter, the
script follows that parameter through local `let` bindings. It flags the function
when a storage `set`, `remove` or `update` call uses the tainted value and the body
never calls `<param>.require_auth()` or `<param>.require_auth_for_args(...)`.

Warning only: findings are printed as GitHub annotations and the script exits 0.
Expect false positives, for example a value stored as plain data, or an address
authorised through another parameter. Tighten the heuristic before making it fail.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FN_RE = re.compile(r"\bpub\s+fn\s+(\w+)\s*\(([^)]*)\)[^{;]*\{")
ADDRESS_PARAM_RE = re.compile(r"(\w+)\s*:\s*(?:&\s*)?Address\b")
LET_RE = re.compile(r"\blet\s+(?:mut\s+)?(\w+)\s*(?::[^=]*)?=")
STORAGE_WRITE_RE = re.compile(r"\bstorage\s*\(\s*\)[^;]*\.\s*(?:set|remove|update)\s*\(")


def function_body(source, open_brace):
    depth = 0
    for index in range(open_brace, len(source)):
        if source[index] == "{":
            depth += 1
        elif source[index] == "}":
            depth -= 1
            if depth == 0:
                return source[open_brace + 1:index]
    return source[open_brace + 1:]


def writes_caller_keyed_state(body, param):
    tainted = {param}
    for statement in body.split(";"):
        names = set(re.findall(r"\w+", statement))
        if not names & tainted:
            continue
        let = LET_RE.search(statement)
        if let:
            tainted.add(let.group(1))
        if STORAGE_WRITE_RE.search(statement):
            return True
    return False


def check_file(path, findings):
    source = path.read_text(encoding="utf-8")
    for match in FN_RE.finditer(source):
        name, params = match.group(1), match.group(2)
        body = function_body(source, match.end() - 1)
        for param in ADDRESS_PARAM_RE.findall(params):
            if re.search(rf"\b{param}\s*\.\s*require_auth(?:_for_args)?\s*\(", body):
                continue
            if writes_caller_keyed_state(body, param):
                line = source.count("\n", 0, match.start()) + 1
                findings.append((path, line, name, param))


def main():
    findings = []
    for path in sorted((ROOT / "contracts").glob("*/src/lib.rs")):
        check_file(path, findings)
    for path, line, name, param in findings:
        rel = path.relative_to(ROOT)
        print(f"::warning file={rel},line={line}::{name}() writes storage keyed by '{param}' without {param}.require_auth()")
    print(f"{len(findings)} possible missing require_auth call(s). Warning only; exit 0.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
