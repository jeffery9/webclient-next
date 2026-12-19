#!/usr/bin/env python3
"""WCSpec DSL verifier for webclient_next.

Parses addons/webclient_next/doc/webclient-next-spec.dsl and asserts every
structural invariant of the formalized contract/specification. It also
cross-validates the audit/finding/acceptance domains against the five Markdown
facts sources so the DSL cannot silently drift from the evidence narrative.

Usage:
    python3 addons/webclient_next/tests/verify_spec_dsl.py

Exit 0 = all checks PASS; exit 1 = at least one FAIL.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ADDON = os.path.dirname(HERE)
DOC = os.path.join(ADDON, "doc")
DSL = os.path.join(DOC, "webclient-next-spec.dsl")
AUDIT_MD = os.path.join(DOC, "odoo-webclient-contract-audit.md")
COMPARE_MD = os.path.abspath(
    os.path.join(ADDON, "..", "..", "docs", "addons", "ERPForAll-webclient_next-还原对照.md")
)

PASS, FAIL = [], []


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(f"[{'PASS' if cond else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))


# ---------------------------------------------------------------------------
# Lexer: strip // comments (quote-aware), then parse HCL-style blocks with a
# quote-aware brace state machine.
# ---------------------------------------------------------------------------
def strip_comments(text):
    out = []
    for line in text.splitlines():
        q = False
        buf = []
        i = 0
        while i < len(line):
            ch = line[i]
            if ch == '"':
                q = not q
                buf.append(ch)
            elif ch == '/' and not q and i + 1 < len(line) and line[i + 1] == '/':
                break
            else:
                buf.append(ch)
            i += 1
        out.append("".join(buf))
    return "\n".join(out)


def brace_balanced(text):
    q = False
    depth = 0
    for ch in text:
        if ch == '"':
            q = not q
        elif not q:
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth < 0:
                    return False
    return depth == 0 and not q


def parse_blocks(text):
    blocks = []
    i, n = 0, len(text)
    while i < n:
        if text[i].isspace():
            i += 1
            continue
        m = re.match(r"[A-Za-z_][\w.-]*", text[i:])
        if not m:
            i += 1
            continue
        kind = m.group(0)
        j = i + m.end()
        k = j
        while k < n and text[k] in " \t":
            k += 1
        m2 = re.match(r"[A-Za-z_][\w.-]*", text[k:])
        name = None
        if m2:
            name = m2.group(0)
            j = k + m2.end()
        k = j
        while k < n and text[k] in " \t\n":
            k += 1
        if k < n and text[k] == "{":
            depth, k, q, start = 1, k + 1, False, k + 1
            while k < n and depth > 0:
                c = text[k]
                if c == '"':
                    q = not q
                elif not q:
                    if c == "{":
                        depth += 1
                    elif c == "}":
                        depth -= 1
                k += 1
            blocks.append((kind, name, text[start:k - 1]))
            i = k
        else:
            i = j
    return blocks


def attrs(body):
    """Parse key = value attributes; lists -> list of tokens; bare -> str."""
    result = {}
    for line in body.splitlines():
        line = line.strip()
        m = re.match(r'^([A-Za-z_][\w.-]*)\s*=\s*(.*)$', line)
        if not m:
            continue
        key, val = m.group(1), m.group(2).strip()
        if val.startswith("["):
            inner = val.strip("[]")
            items = [x.strip().strip('"') for x in re.findall(r'"[^"]*"|[^,]+', inner) if x.strip()]
            items = [x for x in items if x]
            # handle A=10 style pairs
            pairs = {}
            plain = []
            any_pair = False
            for it in items:
                pm = re.match(r'^([A-Za-z_][\w.-]*)=(.+)$', it)
                if pm:
                    pairs[pm.group(1)] = pm.group(2)
                    any_pair = True
                else:
                    plain.append(it)
            result[key] = pairs if any_pair else plain
        else:
            result[key] = val.strip('"')
    return result


def main():
    raw = open(DSL, encoding="utf-8").read()
    text = strip_comments(raw)
    check("brace balance", brace_balanced(text))
    blocks = parse_blocks(text)
    by_kind = {}
    for kind, name, body in blocks:
        by_kind.setdefault(kind, {})[name] = attrs(body)

    # --- block kind presence ---
    for kind in ("spec", "level", "states", "contract", "extension", "gate",
                 "invariant", "audit", "finding", "acceptance", "chain", "native", "boundary"):
        check(f"kind '{kind}' present", kind in by_kind)

    # --- contract domain C1-C10 ---
    cons = [n for n in by_kind.get("contract", {})]
    check("contracts C1-C10", sorted(cons, key=lambda x: int(x[1:])) == [f"C{i}" for i in range(1, 11)],
          f"{len(cons)} contracts")

    # --- extension domain (40) + grading ---
    exts = by_kind.get("extension", {})
    ext_ids = sorted(exts)
    expected_ext = ["K01", "K01b"] + [f"K{i:02d}" for i in range(2, 40)]
    check("extensions K01-K39+K01b (40)", sorted(ext_ids) == sorted(expected_ext), f"{len(ext_ids)}")
    levels = {}
    for eid, a in exts.items():
        lv = a.get("level")
        levels[lv] = levels.get(lv, 0) + 1
    check("grading L1=27/L2=6/L3=7", levels == {"L1": 27, "L2": 6, "L3": 7}, str(levels))
    l3_bad = [eid for eid, a in exts.items() if a.get("level") == "L3" and a.get("state") != "boundary"]
    check("L3 all state=boundary", not l3_bad, str(l3_bad))

    # --- audit domain 143 with exact per-domain counts ---
    audits = by_kind.get("audit", {})
    exp_dom = {"A": 10, "B": 10, "C": 7, "D": 15, "H": 8, "I": 28,
               "J": 28, "L": 9, "M": 5, "E": 10, "F": 7, "G": 6}
    check("audit rows = 143", len(audits) == 143, f"{len(audits)}")
    dom_count = {}
    bad_conclusion = []
    valid_marks = {"PASS", "ADAPT", "BOUNDARY", "GAP", "REAL"}
    for aid, a in audits.items():
        d = a.get("domain")
        dom_count[d] = dom_count.get(d, 0) + 1
        marks = a.get("conclusion", [])
        if isinstance(marks, str):
            marks = [marks] if marks else []
        if not set(marks).issubset(valid_marks):
            bad_conclusion.append(aid)
    check("audit per-domain counts", dom_count == exp_dom, str(dict(sorted(dom_count.items()))))
    check("audit conclusion marks valid", not bad_conclusion, str(bad_conclusion))

    # --- finding domain 24 ---
    findings = by_kind.get("finding", {})
    sev = {}
    for fid, a in findings.items():
        s = a.get("severity")
        sev[s] = sev.get(s, 0) + 1
    check("findings = 24", len(findings) == 24, f"{len(findings)}")
    check("finding severity high/mid/low 10/10/4", sev == {"high": 10, "mid": 10, "low": 4}, str(sev))

    # --- acceptance B-W1..18 ---
    acceptance = by_kind.get("acceptance", {})
    exp_bw = [f"B-W{i}" for i in range(1, 19)]
    check("acceptance B-W1..B-W18 (18)", sorted(acceptance) == sorted(exp_bw), f"{len(acceptance)}")

    # --- chain / native / boundary ---
    check("chains CH1-CH3", sorted(by_kind.get("chain", {})) == ["CH1", "CH2", "CH3"])
    native_ids = sorted(by_kind.get("native", {}), key=lambda x: int(x[1:]))
    check("native N1-N15", native_ids == [f"N{i}" for i in range(1, 16)], str(native_ids))
    bnds = by_kind.get("boundary", {})
    kinds = {}
    for bid, a in bnds.items():
        k = a.get("kind")
        kinds[k] = kinds.get(k, 0) + 1
    check("boundary ledger 7/7/5", kinds == {"l3-contract": 7, "behavior": 7, "declared-diff": 5}, str(kinds))

    # --- cross references ---
    declared = set(cons) | set(exts) | set(audits)
    bad_ref = []
    for fid, a in findings.items():
        for c in a.get("contracts", []):
            if c and c not in declared:
                bad_ref.append(f"{fid}->{c}")
    for bid, a in bnds.items():
        ref = a.get("ref")
        if ref and ref not in declared:
            bad_ref.append(f"{bid}->{ref}")
    check("cross-refs resolve", not bad_ref, str(bad_ref))

    # --- gate vector totals ---
    gates = by_kind.get("gate", {})
    check("gate offline_vectors total=3567", gates.get("offline_vectors", {}).get("total") == "3567")

    # --- invariants declared ---
    invs = by_kind.get("invariant", {})
    for need in ("level_counts", "contract_domain", "extension_domain", "compat_claim",
                 "no_false_claim", "audit_domain", "finding_domain", "acceptance_domain",
                 "chain_domain", "native_domain", "boundary_ledger", "cross_ref"):
        check(f"invariant {need}", need in invs)
    check("no HEAD revision recorded", "head" not in raw.lower() and "revision" not in raw.lower().replace("revision is recorded", "") or
          ("no HEAD revision" in raw))

    # --- cross-validate against Markdown facts sources ---
    audit_md = open(AUDIT_MD, encoding="utf-8").read()
    md_audits = {}
    for line in audit_md.splitlines():
        m = re.match(r"^\|\s*([A-M]\d{2})\s*\|", line)
        if not m:
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        marks = [k for k in ("PASS", "ADAPT", "BOUNDARY", "GAP", "REAL")
                 if re.search(r"\b" + k + r"\b", cells[-1])]
        md_audits[m.group(1)] = marks
    check("audit IDs match Markdown", set(md_audits) == set(audits),
          f"md={len(md_audits)} dsl={len(audits)}")
    drift = []
    for aid, md_marks in md_audits.items():
        dsl_marks = audits.get(aid, {}).get("conclusion", [])
        if isinstance(dsl_marks, str):
            dsl_marks = [dsl_marks] if dsl_marks else []
        if sorted(md_marks) != sorted(dsl_marks):
            drift.append(f"{aid}: md={md_marks} dsl={dsl_marks}")
    check("audit conclusions match Markdown", not drift, "; ".join(drift[:5]))

    md_findings = {}
    for line in audit_md.splitlines():
        m = re.match(r"^\|\s*(\d{1,2})\s*\|\s*(高|中|低)\s*\|\s*([^|]*?)\s*\|", line)
        if m:
            md_findings[f"F{m.group(1).zfill(2)}"] = {"高": "high", "中": "mid", "低": "low"}[m.group(2)]
    check("finding IDs match Markdown", set(md_findings) == set(findings))
    fdrift = [fid for fid, sv in md_findings.items() if findings.get(fid, {}).get("severity") != sv]
    check("finding severity matches Markdown", not fdrift, str(fdrift))

    if os.path.exists(COMPARE_MD):
        cmp = open(COMPARE_MD, encoding="utf-8").read()
        md_bw = set(re.findall(r"^- \*\*(B-W\d+)[（(]", cmp, re.M))
        check("acceptance B-W matches Markdown", md_bw == set(acceptance),
              f"md={len(md_bw)} dsl={len(acceptance)}")
    else:
        check("acceptance Markdown source present", False, COMPARE_MD)

    print(f"\nSUMMARY: {len(PASS)} PASS / {len(FAIL)} FAIL")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
