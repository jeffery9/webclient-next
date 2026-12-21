#!/usr/bin/env python3
"""OWSpec verifier for odoo-webclient-spec.bnf.

Parses the Odoo webclient DATA-CONTRACT DSL and asserts its structural
invariants: layer counts, the eight polymorphic subjects, the orthogonal
dimension vocabulary, per-subject dims/obligations, the view containment
dimension (standalone/embedded/dialog/inline), evidence coverage on every
clause, the absence of enumerated combination tables and HEAD revision, the
OPEN domains (view_type, search_item_type, search_menu_type, action_type,
qweb_directive, qweb_template_host) with arbitrary new members accepted, the
five search sub-functions (query, filter, groupBy, favorite, compare), and the
arch-embedded QWeb template contract (arch_card / directive set / t-call),
plus the distinct form arch-as-one-template contract.

Two checks are substantive, not declarative:
  * no_closed_view_type_enum scans every clause for a closed view_type list;
  * coverage behavior->datum verifies each behavior's given text maps to at
    least one real data block or datum field.

Usage:
    python3 addons/webclient_next/tests/verify_ows_spec_dsl.py

Exit 0 = all checks PASS; exit 1 = at least one FAIL.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ADDON = os.path.dirname(HERE)
DSL = os.path.join(ADDON, "doc", "odoo-webclient-spec.bnf")
GRAMMAR = os.path.join(ADDON, "doc", "odoo-webclient-grammar.bnf")

PASS, FAIL = [], []
VOCAB = {"containment", "select", "state", "value", "access"}
SUBJECTS = {"field", "view", "action", "button", "menu", "widget", "record", "search"}
SEXPECTED = {"data": 65, "semantic": 60, "behavior": 55, "polymorph": 9, "invariant": 3, "spec": 1, "requirement": 7}
OPEN_DOMAINS = {"view_type", "search_item_type", "search_menu_type", "action_type",
                "qweb_directive", "qweb_template_host"}
VIEW_TYPES = {"form", "list", "kanban", "graph", "pivot", "calendar", "search",
              "activity", "hierarchy", "card", "qweb", "grid", "gantt", "cohort", "map"}
SEARCH_FUNCS = {"query", "filter", "groupBy", "favorite", "compare"}


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(f"[{'PASS' if cond else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))


def strip_comments(text):
    out = []
    for line in text.splitlines():
        q, buf, i = False, [], 0
        while i < len(line):
            ch = line[i]
            if ch == '"':
                q = not q
                buf.append(ch)
            elif ch == "/" and not q and i + 1 < len(line) and line[i + 1] == "/":
                break
            else:
                buf.append(ch)
            i += 1
        out.append("".join(buf))
    return "\n".join(out)


def brace_balanced(text):
    q, depth = False, 0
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


def top_fields(body):
    fields, depth, q = {}, 0, False
    for line in body.splitlines():
        start_depth = depth
        if start_depth == 0:
            m = re.match(r'\s*([A-Za-z_][\w.-]*)\s*=\s*(.*)$', line)
            if m:
                fields[m.group(1)] = m.group(2).strip()
        for ch in line:
            if ch == '"':
                q = not q
            elif not q:
                if ch == "{":
                    depth += 1
                elif ch == "}":
                    depth -= 1
    return fields


def parse(text):
    blocks, i, n = [], 0, len(text)
    id_re = re.compile(r"[A-Za-z_][\w.-]*")
    while i < n:
        if text[i].isspace():
            i += 1
            continue
        m = id_re.match(text, i)
        if not m:
            i += 1
            continue
        kind = m.group(0)
        j = m.end()
        k = j
        while k < n and text[k] in " \t":
            k += 1
        m2 = id_re.match(text, k)
        if m2:
            name = m2.group(0)
            j = m2.end()
        else:
            name = None
        k2 = j
        while k2 < n and text[k2] in " \t\r\n":
            k2 += 1
        if k2 < n and text[k2] == "{":
            depth, p, q, start = 1, k2 + 1, False, k2 + 1
            while p < n and depth > 0:
                c = text[p]
                if c == '"':
                    q = not q
                elif not q:
                    if c == "{":
                        depth += 1
                    elif c == "}":
                        depth -= 1
                p += 1
            body = text[start:p - 1]
            blocks.append({"kind": kind, "name": name, "fields": top_fields(body),
                           "body": body, "children": parse(body)})
            i = p
        else:
            i = j
    return blocks


def child_by_kind(block, kind):
    for c in block["children"]:
        if c["kind"] == kind:
            return c
    return None


def main():
    raw = open(DSL, encoding="utf-8").read()
    text = strip_comments(raw)
    check("brace balance", brace_balanced(text))
    blocks = parse(text)

    by_kind = {}
    for b in blocks:
        by_kind.setdefault(b["kind"], []).append(b)

    # --- layer counts ---
    for kind, expected in SEXPECTED.items():
        actual = len(by_kind.get(kind, []))
        check(f"kind '{kind}' count = {expected}", actual == expected, f"actual={actual}")

    # --- declared counts match actual ---
    inv = {b["name"]: b for b in by_kind.get("invariant", [])}
    cov = inv.get("coverage", {}).get("fields", {})
    for key, kind in (("data_blocks", "data"), ("semantic_blocks", "semantic"),
                      ("behavior_blocks", "behavior"), ("polymorph_blocks", "polymorph")):
        check(f"invariant declares {key}", cov.get(key) == str(SEXPECTED[kind]),
              f"declared={cov.get(key)} actual={SEXPECTED[kind]}")
    check("invariant declares polymorphic_subjects = 8", cov.get("polymorphic_subjects") == "8")
    check("invariant declares open_domains = 6", cov.get("open_domains") == "6")

    # --- eight polymorphic subjects ---
    polys = {b["name"]: b for b in by_kind.get("polymorph", [])}
    for subj in sorted(SUBJECTS):
        check(f"polymorph subject '{subj}'", f"{subj}_component" in polys or subj in polys,
              f"candidates present={sorted(polys)}")
    spec_body = by_kind["spec"][0]["body"]
    subj_list = re.search(r"polymorphic_subjects\s*=\s*\[(.*?)\]", spec_body, re.S)
    declared_subjects = set(re.findall(r'"([^"]+)"', subj_list.group(1))) if subj_list else set()
    check("spec.subjects == 8 subjects", declared_subjects == SUBJECTS,
          f"declared={sorted(declared_subjects)}")

    # --- framework dimension vocabulary ---
    fw = polys.get("polymorph_framework")
    fw_dims = set()
    if fw:
        fw_dims = set(x.strip() for x in re.findall(r'[\w.-]+',
                                                     fw["fields"].get("dimensions", "").strip("[]")))
    check("framework defines 5 dimensions", fw_dims == VOCAB, f"got={sorted(fw_dims)}")

    # --- per-subject dims / obligations / vocabulary ---
    subject_blocks = {k: v for k, v in polys.items() if k != "polymorph_framework"}
    for name, b in sorted(subject_blocks.items()):
        dims_raw = b["fields"].get("dims", "").strip("[]")
        dims = set(x.strip() for x in re.findall(r'[\w.-]+', dims_raw))
        check(f"{name} dims subset of vocabulary", dims and dims <= VOCAB, f"dims={sorted(dims)}")
        obl = child_by_kind(b, "obligations")
        check(f"{name} has obligations", obl is not None)
        if obl:
            check(f"{name} obligations.must", bool(obl["fields"].get("must")))

    # --- view containment dimension is first-class ---
    view = polys.get("view_component")
    vc = child_by_kind(view, "containment") if view else None
    if vc:
        blob = vc["fields"].get("values", "")
        for kind in ("standalone", "embedded", "dialog", "inline"):
            check(f"view.containment has '{kind}'", kind in blob)
        diff_child = child_by_kind(vc, "differences")
        check("view containment differences declared",
              bool(vc["fields"].get("differences")) or diff_child is not None)
    else:
        check("view_component.containment present", False)

    # --- embedded-view contract has data/semantic/behavior coverage ---
    data_names = {b["name"] for b in by_kind.get("data", [])}
    sem_names = {b["name"] for b in by_kind.get("semantic", [])}
    beh_names = {b["name"] for b in by_kind.get("behavior", [])}
    for n in ("embedded_view_spec", "subview_flags", "get_views_options"):
        check(f"data.{n} present", n in data_names)
    for n in ("view_containment", "embedded_context_propagation", "embedded_view_mode_selection",
              "active_actions_in_embedded"):
        check(f"semantic.{n} present", n in sem_names)
    for n in ("render_embedded_view", "open_embedded_record", "dispatch_embedded_action",
              "resolve_active_actions_by_container"):
        check(f"behavior.{n} present", n in beh_names)

    # --- normativity: level + evidence on every clause in the four layers ---
    missing = []
    for kind in ("data", "semantic", "behavior", "polymorph"):
        for b in by_kind.get(kind, []):
            f = b["fields"]
            if not f.get("level"):
                missing.append(f"{kind}.{b['name']}:level")
            if not f.get("evidence"):
                missing.append(f"{kind}.{b['name']}:evidence")
    check("every clause has level + evidence", not missing, "; ".join(missing[:8]))

    # --- behavior clauses carry given + must ---
    bad_beh = [b["name"] for b in by_kind.get("behavior", [])
               if not b["fields"].get("given") or not b["fields"].get("must")]
    check("every behavior has given + must", not bad_beh, str(bad_beh))

    # --- no enumerated combination table ---
    combo_fields = []
    for b in by_kind.get("polymorph", []):
        for key in b["fields"]:
            if "combination" in key.lower() and "no_" not in key.lower():
                combo_fields.append(f"{b['name']}.{key}")
    check("no combination-table field", not combo_fields, str(combo_fields))

    # --- OPEN view_type domain: no closed enumeration, arbitrary new types ---
    vtd = next((b for b in by_kind.get("data", []) if b["name"] == "view_type_domain"), None)
    check("data.view_type_domain present", vtd is not None)
    if vtd:
        f = vtd["fields"]
        check("view_type_domain is open_set", "open_set" in f.get("nature", ""))
        check("view_type_domain authoritative set = session.view_info",
              "session.view_info" in f.get("authoritative_set", ""))
        check("view_type_domain has extensibility clause",
              "no edit" in f.get("extensibility", "") or "zero" in f.get("extensibility", ""))
        check("view_type_domain examples are should-level",
              "should" in f.get("examples_level", ""))
        # P2 fix: qweb/card must not be presented as valid client view types
        ex = set(re.findall(r'"([^"]+)"', f.get("examples", "")))
        check("view_type_domain examples exclude qweb/card",
              "qweb" not in ex and "card" not in ex, f"examples={sorted(ex)}")
        check("view_type_domain records excluded_from_client",
              "excluded_from_client" in f)
    check("data.view_type_family present", "view_type_family" in data_names)
    check("semantic.view_type_resolution present", "view_type_resolution" in sem_names)
    check("behavior.resolve_view_type present", "resolve_view_type" in beh_names)

    # SUBSTANTIVE no_closed_view_type_enum: scan all clause bodies for a
    # bracketed list that enumerates >=3 view types as a must-level set.
    offenders = []
    for kind in ("data", "semantic", "behavior", "polymorph"):
        for b in by_kind.get(kind, []):
            if b["name"] == "view_type_domain":
                continue  # its examples are explicitly should-level illustrative
            body = b["body"]
            # bracketed value of a field
            for key, val in b["fields"].items():
                if not val.startswith("[") or "]" not in val:
                    continue
                hits = VIEW_TYPES & set(re.findall(r'"([^"]+)"', val))
                if len(hits) >= 3:
                    offenders.append(f"{kind}.{b['name']}.{key}={sorted(hits)}")
    check("no closed view_type enumeration (substantive)", not offenders, str(offenders[:5]))
    check("no closed view_type enumeration with '...'",
          not re.findall(r'view\s*type\s*\([^)]*\.\.\.[^)]*\)', raw, re.I))
    check("viewMode no longer a closed list",
          "active subview type (list | kanban | form | default)" not in raw)

    # --- family obligation is self-contained (no must depending on should data) ---
    rvt = next((b for b in by_kind.get("behavior", []) if b["name"] == "resolve_view_type"), None)
    if rvt:
        musts = rvt["body"]  # multi-line list: fields[] only holds the '[' token
        check("resolve_view_type has family fallback",
              "family" in musts and ("absent" in musts or "fallback" in musts
                                     or "registry description" in musts))
    vtf = next((b for b in by_kind.get("data", []) if b["name"] == "view_type_family"), None)
    if vtf:
        check("view_type_family declares fallback_for_behavior", "fallback_for_behavior" in vtf["fields"])

    # --- search: open domains declared in spec ---
    dom_list = re.search(r"open_domains\s*=\s*\[(.*?)\]", spec_body, re.S)
    declared_domains = set(re.findall(r'"([^"]+)"', dom_list.group(1))) if dom_list else set()
    check("spec declares 6 open domains", declared_domains == OPEN_DOMAINS,
          f"declared={sorted(declared_domains)}")

    # action type union is also an open set (P3 fix)
    atu = next((b for b in by_kind.get("data", []) if b["name"] == "action_type_union"), None)
    if atu:
        check("action_type_union is open_set", "open_set" in atu["fields"].get("nature", ""))
        check("action_type_union members are should-level",
              "should" in atu["fields"].get("members_level", ""))
    check("no closed 'six union members' wording",
          "six union members" not in raw and "one of six" not in raw)

    # --- search: data/semantic/behavior coverage of the five sub-functions ---
    for n in ("arch_search", "search_view_result", "search_item", "search_item_type_domain",
              "search_query_state", "search_panel_section", "ir_filter_record", "search_menu_types"):
        check(f"data.{n} present", n in data_names)
    for n in ("search_item_type_resolution", "search_default_activation", "search_url_sharing",
              "search_domain_composition", "search_favorite_scope", "search_facet_contribution",
              "search_panel_scope"):
        check(f"semantic.{n} present", n in sem_names)
    for n in ("build_search_state", "toggle_search_filter", "compose_search_output",
              "manage_favorites", "render_search_panel", "dispatch_search_menu",
              "share_and_restore_search"):
        check(f"behavior.{n} present", n in beh_names)
    check("polymorph search_component present", "search_component" in polys)

    # invariant.coverage.search_functions maps all five functions
    sf = cov.get("search_functions", "") + " " + inv.get("coverage", {}).get("body", "")
    for fn in sorted(SEARCH_FUNCS):
        check(f"coverage maps search function '{fn}'", fn in sf)

    # search item/menu types are open, compare is boundary only
    sit = next((b for b in by_kind.get("data", []) if b["name"] == "search_item_type_domain"), None)
    if sit:
        check("search_item_type_domain is open_set", "open_set" in sit["fields"].get("nature", ""))
        check("search_item_type members are should-level",
              "should" in sit["fields"].get("members_level", ""))
    smt = next((b for b in by_kind.get("data", []) if b["name"] == "search_menu_types"), None)
    if smt:
        check("search_menu_types is open_set", "open_set" in smt["fields"].get("nature", ""))
        check("search_menu_types marks compare as boundary/extension",
              "boundary" in smt["fields"].get("compare_scope", "") or
              "extension" in smt["fields"].get("extension_point", ""))
    norm = inv.get("normativity", {}).get("fields", {})
    check("invariant forbids closed search enum", "no_closed_search_enum" in norm)
    check("invariant asserts search coverage", "search_coverage" in norm)

    # --- SUBSTANTIVE coverage.rule: each behavior maps to >=1 real datum ---
    # Every behavior declares `maps_to` naming data blocks. Verify the field
    # exists, is non-empty, and every referenced name is a real data block.
    unmapped, dangling = [], []
    for b in by_kind.get("behavior", []):
        mt = b["fields"].get("maps_to", "")
        refs = set(re.findall(r'"([^"]+)"', mt))
        if not refs:
            unmapped.append(b["name"])
        for ref in refs:
            if ref not in data_names:
                dangling.append(f"{b['name']}->{ref}")
    check("every behavior declares maps_to (substantive)", not unmapped, str(unmapped))
    check("every maps_to references a real data block (substantive)", not dangling, str(dangling[:6]))

    # --- normativity invariants present ---
    check("invariant forbids closed view_type enum", "no_closed_view_type_enum" in norm)
    check("invariant asserts extensibility", "extensibility" in norm)

    # spec references open-domain markers
    for marker in ("view_type_domain", "view_type_resolution", "search_item_type_domain",
                   "search_menu_types"):
        check(f"spec references {marker}", marker in raw)

    # --- arch-embedded QWeb template contract ---
    for n in ("arch_card", "qweb_directive_set", "compiled_template"):
        check(f"data.{n} present", n in data_names)
    for n in ("card_template_resolution", "qweb_directive_interpretation", "t_call_resolution"):
        check(f"semantic.{n} present", n in sem_names)
    for n in ("compile_arch_templates", "render_card_record", "degrade_card_field"):
        check(f"behavior.{n} present", n in beh_names)

    qds = next((b for b in by_kind.get("data", []) if b["name"] == "qweb_directive_set"), None)
    if qds:
        f = qds["fields"]
        check("qweb_directive_set is open_set", "open_set" in f.get("nature", ""))
        check("qweb_directive_set examples are should-level",
              "should" in f.get("examples_level", ""))
        check("qweb_directive_set has extensibility clause",
              "no edit" in f.get("extensibility", "") or "zero" in f.get("extensibility", ""))
        ex = set(re.findall(r'"([^"]+)"', f.get("examples", "")))
        check("qweb_directive_set lists core t- directives",
              {"t-name", "t-call", "t-foreach", "t-if"}.issubset(ex), f"examples={sorted(ex)}")

    ac = next((b for b in by_kind.get("data", []) if b["name"] == "arch_card"), None)
    if ac:
        f = ac["fields"]
        check("arch_card declares templateDocs from t-name", "t-name" in ac["body"])
        check("arch_card marks 'card' template mandatory", "mandatory" in ac["body"])
        check("arch_card distinguishes arch data from framework templates",
              "DATA" in f.get("note", "") or "data" in f.get("note", ""))

    # qweb view type must remain excluded, not silently dropped
    vtd2 = next((b for b in by_kind.get("data", []) if b["name"] == "view_type_domain"), None)
    if vtd2:
        check("qweb view_type still excluded_from_client",
              "qweb" in vtd2["body"] and "excluded_from_client" in vtd2["fields"])

    # normativity additions
    check("invariant forbids closed qweb directive enum", "no_closed_qweb_directive_enum" in norm)
    check("invariant asserts arch QWeb in scope", "qweb_arch_in_scope" in norm)
    check("invariant asserts qweb type excluded", "qweb_type_excluded" in norm)

    # invariant.coverage.arch_qweb maps all facets
    aq = inv.get("coverage", {}).get("body", "")
    for facet in ("templates", "directives", "t_call", "rendering", "host", "form_arch"):
        check(f"coverage maps arch_qweb '{facet}'", facet in aq)

    # --- QWeb template host is an OPEN domain (Compiler + t-name parser) ---
    for n in ("qweb_template_host", "arch_form_template"):
        check(f"data.{n} present", n in data_names)
    for n in ("qweb_template_host_resolution", "form_arch_as_template"):
        check(f"semantic.{n} present", n in sem_names)
    check("behavior.compile_form_arch_template present", "compile_form_arch_template" in beh_names)

    qth = next((b for b in by_kind.get("data", []) if b["name"] == "qweb_template_host"), None)
    if qth:
        f = qth["fields"]
        check("qweb_template_host is open_set", "open_set" in f.get("nature", ""))
        check("qweb_template_host examples are should-level",
              "should" in f.get("examples_level", ""))
        check("qweb_template_host has extensibility clause",
              "no edit" in f.get("extensibility", "") or "zero" in f.get("extensibility", ""))
        check("qweb_template_host declares runtime membership_rule",
              "Compiler" in qth["body"] and "t-name" in qth["body"])
        ex = set(re.findall(r'"([^"]+)"', f.get("examples", "")))
        check("qweb_template_host examples card/kanban", ex == {"card", "kanban"},
              f"examples={sorted(ex)}")
        check("qweb_template_host distinguishes form arch-as-template",
              "form" in f.get("distinct_from_arch_as_template", "").lower())

    aft = next((b for b in by_kind.get("data", []) if b["name"] == "arch_form_template"), None)
    if aft:
        check("arch_form_template compiles whole arch as one template",
              "ONE OWL template" in aft["body"] or "one OWL template" in aft["body"])
        check("arch_form_template has no t-name collection", "no t-name" in aft["body"])
        check("arch_form_template declares FormRenderer", "FormRenderer" in aft["body"])
        check("arch_form_template declares ButtonBox sub-template",
              "ButtonBox" in aft["body"] and "isSubView" in aft["body"])

    cfa = next((b for b in by_kind.get("behavior", []) if b["name"] == "compile_form_arch_template"), None)
    if cfa:
        check("compile_form_arch_template maps_to real data blocks",
              all(r in data_names for r in re.findall(r'"([^"]+)"', cfa["fields"].get("maps_to", ""))))
        check("compile_form_arch_template forbids t-name collection",
              "do not collect t-name" in cfa["body"])

    check("invariant forbids closed qweb host enum", "no_closed_qweb_host_enum" in norm)
    check("invariant asserts form arch distinct", "form_arch_distinct" in norm)

    # --- no HEAD revision recorded ---
    head = re.findall(r'(?i)head\s+revision\s*[:=]?\s*[0-9a-f]{7,40}', raw)
    head_field = re.search(r'(?m)^\s*head\s*=\s*"[0-9a-f]{7,40}"', text)
    check("no HEAD revision recorded", not head and not head_field, str(head[:3]))

    # --- backend payload coverage (6 gaps) ---
    for n in ("session_info", "onchange_result", "arch_graph", "arch_pivot",
              "arch_calendar", "orm_crud_payload", "relation_label"):
        check(f"data.{n} present", n in data_names)
    for n in ("session_capability_resolution", "onchange_result_interpretation",
              "aggregate_arch_interpretation", "calendar_arch_interpretation",
              "crud_result_interpretation", "relation_label_resolution"):
        check(f"semantic.{n} present", n in sem_names)
    for n in ("apply_session_capabilities", "apply_onchange_result",
              "render_aggregate_view", "render_calendar_view",
              "execute_orm_crud", "resolve_relation_label"):
        check(f"behavior.{n} present", n in beh_names)

    # session_info semantics: explicit flags + view_info authority
    si = next((b for b in by_kind.get("data", []) if b["name"] == "session_info"), None)
    if si:
        body = si["body"]
        for flag in ("is_system", "is_admin", "is_public", "is_internal_user",
                     "user_context", "view_info", "groups"):
            check(f"session_info has '{flag}'", flag in body)
    sc = next((b for b in by_kind.get("semantic", []) if b["name"] == "session_capability_resolution"), None)
    if sc:
        check("session capability never derives from uid alone",
              "never derived from uid" in sc["body"])

    # onchange: value/warning only, no domain key
    oc = next((b for b in by_kind.get("data", []) if b["name"] == "onchange_result"), None)
    if oc:
        check("onchange_result declares value + warning",
              "value" in oc["body"] and "warning" in oc["body"])
        check("onchange_result records no-domain-key fact",
              "domain" in oc["body"] and "not" in oc["body"])
    oi = next((b for b in by_kind.get("semantic", []) if b["name"] == "onchange_result_interpretation"), None)
    if oi:
        check("onchange interpretation rejects domain key",
              "no domain key" in oi["body"])

    # aggregate arch: graph/pivot measure + grouping + interval
    ag = next((b for b in by_kind.get("semantic", []) if b["name"] == "aggregate_arch_interpretation"), None)
    if ag:
        body = ag["body"]
        for term in ("measure", "groupBy", "interval", "__count"):
            check(f"aggregate interpretation covers '{term}'", term in body)
    for n in ("arch_graph", "arch_pivot"):
        blk = next((b for b in by_kind.get("data", []) if b["name"] == n), None)
        if blk:
            check(f"{n} references its parser", "arch_parser.js" in blk["body"])

    # calendar arch: date_start mandatory, date_stop fallback, scales
    cal = next((b for b in by_kind.get("data", []) if b["name"] == "arch_calendar"), None)
    if cal:
        body = cal["body"]
        check("arch_calendar marks date_start mandatory", "mandatory" in body)
        check("arch_calendar declares date_stop fallback", "defaults to date_start" in body)
        check("arch_calendar declares parse errors", "CalendarParseArchError" in body)

    # ORM CRUD: all methods + transport
    crud = next((b for b in by_kind.get("data", []) if b["name"] == "orm_crud_payload"), None)
    if crud:
        body = crud["body"]
        for m in ("create", "read", "write", "unlink", "web_save", "web_read",
                  "web_search_read", "web_read_group"):
            check(f"orm_crud_payload has method '{m}'", m in body)
        check("orm_crud_payload declares call_kw transport", "call_kw" in body)

    # relation label: display_name canonical, no name_get
    rel = next((b for b in by_kind.get("data", []) if b["name"] == "relation_label"), None)
    if rel:
        check("relation_label declares no name_get", "no name_get method exists" in rel["body"])
        for m in ("display_name", "name_create", "name_search"):
            check(f"relation_label has '{m}'", m in rel["body"])
    rl = next((b for b in by_kind.get("semantic", []) if b["name"] == "relation_label_resolution"), None)
    if rl:
        check("relation resolution forbids name_get", "not a client obligation" in rl["body"])

    # invariant maps all six backend payloads + three new normativity clauses
    bp = inv.get("coverage", {}).get("body", "")
    for facet in ("session_info", "onchange", "aggregate", "calendar", "crud", "relation"):
        check(f"coverage maps backend payload '{facet}'",
              bool(re.search(rf'(?m)^\s*{facet}\s*=', bp)))
    for clause in ("no_onchange_domain", "no_name_get", "backend_payloads_in_scope"):
        check(f"normativity has '{clause}'", clause in norm)

    # every new behavior maps_to real data blocks (already globally checked above,
    # but assert the six new behaviors specifically map to a real datum)
    new_beh = ("apply_session_capabilities", "apply_onchange_result",
               "render_aggregate_view", "render_calendar_view",
               "execute_orm_crud", "resolve_relation_label")
    for b in by_kind.get("behavior", []):
        if b["name"] in new_beh:
            refs = set(re.findall(r'"([^"]+)"', b["fields"].get("maps_to", "")))
            check(f"{b['name']} maps_to real data", bool(refs) and refs <= data_names,
                  f"refs={sorted(refs)}")

    # --- menu + translation payload coverage (2 newly modelled backends) ---
    for n in ("menu_payload", "translation_payload"):
        check(f"data.{n} present", n in data_names)
    for n in ("menu_payload_interpretation", "translation_payload_interpretation"):
        check(f"semantic.{n} present", n in sem_names)
    for n in ("build_menu_state", "apply_translations"):
        check(f"behavior.{n} present", n in beh_names)

    mp = next((b for b in by_kind.get("data", []) if b["name"] == "menu_payload"), None)
    if mp:
        check("menu_payload is must-level", mp["fields"].get("level") == "must")
        body = mp["body"]
        for field in ("children", "appID", "actionID", "actionModel", "xmlid", "webIcon"):
            check(f"menu_payload has '{field}'", field in body)
        check("menu_payload declares synthetic root", "'root'" in body)
        check("menu_payload declares IndexedDB cache", "IndexedDB" in body)

    mpi = next((b for b in by_kind.get("semantic", []) if b["name"] == "menu_payload_interpretation"), None)
    if mpi:
        body = mpi["body"]
        check("menu interpretation: appID switches app", "appID" in body and "currentAppId" in body)
        check("menu interpretation: actionID dispatch", "actionID" in body)

    bms = next((b for b in by_kind.get("behavior", []) if b["name"] == "build_menu_state"), None)
    if bms:
        refs = set(re.findall(r'"([^"]+)"', bms["fields"].get("maps_to", "")))
        check("build_menu_state maps_to real data", bool(refs) and refs <= data_names,
              f"refs={sorted(refs)}")

    tp = next((b for b in by_kind.get("data", []) if b["name"] == "translation_payload"), None)
    if tp:
        check("translation_payload is boundary-level", tp["fields"].get("level") == "boundary")
        body = tp["body"]
        for field in ("lang", "hash", "modules", "lang_parameters", "multi_lang"):
            check(f"translation_payload has '{field}'", field in body)

    tpi = next((b for b in by_kind.get("semantic", []) if b["name"] == "translation_payload_interpretation"), None)
    if tpi:
        body = tpi["body"]
        check("translation interpretation: hash invalidation", "hash" in body and "differs" in body)
        check("translation interpretation: translatedTerms fill", "translatedTerms" in body)
        check("translation interpretation: lang_parameters to locale", "lang_parameters" in body and "localization" in body)

    bat = next((b for b in by_kind.get("behavior", []) if b["name"] == "apply_translations"), None)
    if bat:
        check("apply_translations is boundary-level", bat["fields"].get("level") == "boundary")
        refs = set(re.findall(r'"([^"]+)"', bat["fields"].get("maps_to", "")))
        check("apply_translations maps_to real data", bool(refs) and refs <= data_names,
              f"refs={sorted(refs)}")

    bp2 = inv.get("coverage", {}).get("body", "")
    for facet in ("menu", "translation"):
        check(f"coverage maps backend payload '{facet}'",
              bool(re.search(rf'(?m)^\s*{facet}\s*=', bp2)))
    norm2 = inv.get("normativity", {}).get("fields", {})
    for clause in ("menu_payload_in_scope", "translation_is_boundary"):
        check(f"normativity has '{clause}'", clause in norm2)

    # --- action loop + access query + auxiliary payloads (9 new backends) ---
    new_data = ("action_load_result", "action_run_result", "action_breadcrumbs_result",
                "call_button_result", "access_query_result",
                "export_payload", "currency_rate_payload", "domain_validation_result",
                "field_translation_payload")
    new_sem = ("action_load_interpretation", "action_run_interpretation",
               "action_breadcrumbs_interpretation", "call_button_result_interpretation",
               "access_query_interpretation", "export_payload_interpretation",
               "currency_rate_interpretation", "domain_validation_interpretation",
               "field_translation_interpretation")
    new_beh2 = ("resolve_action_request", "execute_server_action", "build_breadcrumb_names",
                "dispatch_object_button_result", "gate_by_access_query",
                "export_data_selection", "apply_currency_rates",
                "validate_domain_expression", "edit_field_translation")
    for n in new_data:
        check(f"data.{n} present", n in data_names)
    for n in new_sem:
        check(f"semantic.{n} present", n in sem_names)
    for n in new_beh2:
        check(f"behavior.{n} present", n in beh_names)

    # every new behavior maps_to real data blocks
    for b in by_kind.get("behavior", []):
        if b["name"] in new_beh2:
            refs = set(re.findall(r'"([^"]+)"', b["fields"].get("maps_to", "")))
            check(f"{b['name']} maps_to real data", bool(refs) and refs <= data_names,
                  f"refs={sorted(refs)}")

    # level grading: 5 must data + 4 boundary data
    must_data = ("action_load_result", "action_run_result", "action_breadcrumbs_result",
                 "call_button_result", "access_query_result")
    boundary_data = ("export_payload", "currency_rate_payload",
                     "domain_validation_result", "field_translation_payload")
    for n in must_data:
        b = next((x for x in by_kind.get("data", []) if x["name"] == n), None)
        if b:
            check(f"{n} is must-level", b["fields"].get("level") == "must")
    for n in boundary_data:
        b = next((x for x in by_kind.get("data", []) if x["name"] == n), None)
        if b:
            check(f"{n} is boundary-level", b["fields"].get("level") == "boundary")
    for n in ("export_data_selection", "apply_currency_rates",
              "validate_domain_expression", "edit_field_translation"):
        b = next((x for x in by_kind.get("behavior", []) if x["name"] == n), None)
        if b:
            check(f"{n} is boundary-level", b["fields"].get("level") == "boundary")

    # substantive field checks
    alb = next((b for b in by_kind.get("data", []) if b["name"] == "action_load_result"), None)
    if alb:
        body = alb["body"]
        for token in ("action_id", "xmlid", "path", "clean_action", "MissingActionError", "disk-cached"):
            check(f"action_load_result has '{token}'", token in body)
    arb = next((b for b in by_kind.get("data", []) if b["name"] == "action_run_result"), None)
    if arb:
        body = arb["body"]
        for token in ("ir.actions.server", "clean_action", "act_window_close", "path"):
            check(f"action_run_result has '{token}'", token in body)
    ab = next((b for b in by_kind.get("data", []) if b["name"] == "action_breadcrumbs_result"), None)
    if ab:
        body = ab["body"]
        for token in ("display_name", "error", "BadRequest", "resId", "'new'"):
            check(f"action_breadcrumbs_result has '{token}'", token in body)
    cbr = next((b for b in by_kind.get("data", []) if b["name"] == "call_button_result"), None)
    if cbr:
        body = cbr["body"]
        for token in ("method", "non-empty 'type'", "False", "clean_action"):
            check(f"call_button_result has '{token}'", token in body)
    aqr = next((b for b in by_kind.get("data", []) if b["name"] == "access_query_result"), None)
    if aqr:
        body = aqr["body"]
        for token in ("has_group", "has_access", "disk-cached", "base.group_user",
                      "base.group_allow_export", "session_info.groups"):
            check(f"access_query_result has '{token}'", token in body)
    ep = next((b for b in by_kind.get("data", []) if b["name"] == "export_payload"), None)
    if ep:
        body = ep["body"]
        for token in ("formats", "get_fields", "namelist", "children", "xlsx"):
            check(f"export_payload has '{token}'", token in body)
    crp = next((b for b in by_kind.get("data", []) if b["name"] == "currency_rate_payload"), None)
    if crp:
        body = crp["body"]
        for token in ("inverse_rate", "rate_date", "to_currency", "update:'once'"):
            check(f"currency_rate_payload has '{token}'", token in body)
    dvr = next((b for b in by_kind.get("data", []) if b["name"] == "domain_validation_result"), None)
    if dvr:
        body = dvr["body"]
        for token in ("true", "false", "ValidationError", "ValueError"):
            check(f"domain_validation_result has '{token}'", token in body)
    ftp = next((b for b in by_kind.get("data", []) if b["name"] == "field_translation_payload"), None)
    if ftp:
        body = ftp["body"]
        for token in ("languages", "translation_mode", "target_lang", "terms", "xml_values"):
            check(f"field_translation_payload has '{token}'", token in body)

    # key semantic assertions
    ali = next((b for b in by_kind.get("semantic", []) if b["name"] == "action_load_interpretation"), None)
    if ali:
        check("action_load interpretation: registry shortcut", "registry" in ali["body"] and "no RPC" in ali["body"])
    ari = next((b for b in by_kind.get("semantic", []) if b["name"] == "action_run_interpretation"), None)
    if ari:
        check("action_run interpretation: falsy -> close", "act_window_close" in ari["body"])
    axi = next((b for b in by_kind.get("semantic", []) if b["name"] == "access_query_interpretation"), None)
    if axi:
        check("access query interpretation: seeds not replacement", "seeds" in axi["body"])

    # coverage + normativity mappings for the 9 new backends
    bp3 = inv.get("coverage", {}).get("body", "")
    for facet in ("action_load", "action_run", "breadcrumbs", "button", "access_query",
                  "export", "currency", "domain_check", "field_i18n"):
        check(f"coverage maps backend payload '{facet}'",
              bool(re.search(rf'(?m)^\s*{facet}\s*=', bp3)))
    norm3 = inv.get("normativity", {}).get("fields", {})
    for clause in ("action_loop_in_scope", "access_query_in_scope", "auxiliary_payloads_boundary"):
        check(f"normativity has '{clause}'", clause in norm3)

    # --- LAYER 5: shell replacement contract (substantive) ---
    for n in ("shell_surface", "runtime_substrate", "extension_mount"):
        check(f"data.{n} present", n in data_names)
    for n in ("shell_replacement_boundary", "extension_mount_interpretation",
              "substrate_fidelity_interpretation"):
        check(f"semantic.{n} present", n in sem_names)
    for n in ("replace_shell_surface", "preserve_extension_mounts", "gate_shell_conformance"):
        check(f"behavior.{n} present", n in beh_names)

    ss = next((b for b in by_kind.get("data", []) if b["name"] == "shell_surface"), None)
    if ss:
        b = ss["body"]
        for token in ("chrome", "layout", "dialog_framing", "theming", "webview"):
            check(f"shell_surface has '{token}'", token in b)
        check("shell_surface marks non-surface boundary", "not part of the shell surface" in b)
    rs = next((b for b in by_kind.get("data", []) if b["name"] == "runtime_substrate"), None)
    if rs:
        b = rs["body"]
        for token in ("owl", "registry", "patch_tool", "services", "qweb_compiler",
                      "orm_plugin", "view_field_classes", "identity-stable"):
            check(f"runtime_substrate has '{token}'", token in b)
        check("runtime_substrate forbids replacement", "none of these may be replaced" in b)
        check("runtime_substrate is framework-neutral",
              "framework-neutral" in b and "non-OWL framework" in b)
    em = next((b for b in by_kind.get("data", []) if b["name"] == "extension_mount"), None)
    if em:
        b = em["body"]
        check("extension_mount has append_mount", "append_mount" in b and "registry.category" in b)
        check("extension_mount has modify_mount", "modify_mount" in b and "patch(" in b)
        for token in ("views", "fields", "view_widgets", "services", "actions"):
            check(f"extension_mount append kind '{token}'", token in b)

    srb = next((b for b in by_kind.get("semantic", []) if b["name"] == "shell_replacement_boundary"), None)
    if srb:
        check("boundary is identity-based", "identity" in srb["body"] and "not by visual appearance" in srb["body"])
    emi = next((b for b in by_kind.get("semantic", []) if b["name"] == "extension_mount_interpretation"), None)
    if emi:
        check("mount interpretation: mass replace severs modify_mount",
              "severs every modify_mount" in emi["body"])
    sfi = next((b for b in by_kind.get("semantic", []) if b["name"] == "substrate_fidelity_interpretation"), None)
    if sfi:
        check("fidelity not executability", "executability is not compatibility" in sfi["body"])

    for bname, want in (
        ("replace_shell_surface", ("shell_surface", "runtime_substrate")),
        ("preserve_extension_mounts", ("extension_mount", "runtime_substrate")),
        ("gate_shell_conformance", ("shell_surface", "runtime_substrate", "extension_mount")),
    ):
        bb = next((b for b in by_kind.get("behavior", []) if b["name"] == bname), None)
        if bb:
            refs = set(re.findall(r'"([^"]+)"', bb["fields"].get("maps_to", "")))
            for ref in want:
                check(f"{bname} maps_to '{ref}'", ref in refs)
    gate = next((b for b in by_kind.get("behavior", []) if b["name"] == "gate_shell_conformance"), None)
    if gate:
        check("conformance gate is conjunctive", "all three conditions at once" in gate["body"])
        check("conformance gate ties to baseline", "registered baseline" in gate["body"])
    rss = next((b for b in by_kind.get("behavior", []) if b["name"] == "replace_shell_surface"), None)
    if rss:
        check("replace_shell_surface permits a non-OWL implementation",
              "non-OWL framework may implement them" in rss["body"])

    sc = inv.get("coverage", {}).get("body", "")
    for facet in ("surface", "substrate", "mounts", "gate"):
        check(f"coverage.shell_conformance has '{facet}'", bool(re.search(rf'(?m)^\s*{facet}\s*=', sc)))
    check("coverage declares layers = 7", cov.get("layers") == "7")
    for clause in ("shell_replacement_in_scope", "shell_boundary_identity_based",
                   "substrate_fidelity_not_executability", "dual_mount_required",
                   "conformance_gate_conjunctive", "desktop_host_neutral"):
        check(f"normativity has '{clause}'", clause in norm3)

    # --- LAYER 6: client runtime contract ---
    l6_data = ("runtime_interface", "runtime_identity", "runtime_lifecycle")
    l6_sem = ("runtime_interface_interpretation", "runtime_identity_interpretation",
              "runtime_lifecycle_interpretation")
    l6_beh = ("provide_runtime_interface", "preserve_runtime_identity", "gate_runtime_conformance")
    for n in l6_data + l6_sem + l6_beh:
        blk = next((b for b in by_kind.get("data", []) + by_kind.get("semantic", [])
                    + by_kind.get("behavior", []) if b["name"] == n), None)
        check(f"L6 block '{n}' present", blk is not None)
        if blk:
            check(f"L6 block '{n}' has level", "level =" in blk["body"])
            check(f"L6 block '{n}' has evidence", "evidence" in blk["body"])

    ri = next((b for b in by_kind.get("data", []) if b["name"] == "runtime_interface"), None)
    if ri:
        rb = ri["body"]
        for token in ("Component", "category(", "add(key", "get(key", "addValidation",
                      "UPDATE", "patch(", "Resource", "useService", "qweb_compiler", "async method",
                      "nameGet"):
            check(f"runtime_interface has '{token}'", token in rb)
        check("runtime_interface signature-bound note present", "registered-baseline" in rb)
        check("runtime_interface notes nameGet != backend name_get", "name_get" in rb)
    rid = next((b for b in by_kind.get("data", []) if b["name"] == "runtime_identity"), None)
    if rid:
        rb = rid["body"]
        for token in ("module_path", "registry_key", "class_identity", "service_identity", "by reference", "object reference"):
            check(f"runtime_identity has '{token}'", token in rb)
    rl = next((b for b in by_kind.get("data", []) if b["name"] == "runtime_lifecycle"), None)
    if rl:
        rb = rl["body"]
        for token in ("load", "register", "consume", "mutate", "level = should"):
            check(f"runtime_lifecycle has '{token}'", token in rb)

    for n in l6_sem:
        sb = next((b["body"] for b in by_kind.get("semantic", []) if b["name"] == n), "")
        check(f"L6 semantic '{n}' has given/rule", "given =" in sb and "rule =" in sb)
    rii = next((b["body"] for b in by_kind.get("semantic", []) if b["name"] == "runtime_identity_interpretation"), "")
    check("runtime_identity_interpretation is reference-based", "decided by reference" in rii)
    check("runtime_identity_interpretation severs look-alike mounts", "look-alike" in rii)

    want_maps = {
        "provide_runtime_interface": {"runtime_interface", "runtime_substrate"},
        "preserve_runtime_identity": {"runtime_identity", "runtime_substrate", "extension_mount"},
        "gate_runtime_conformance": {"runtime_interface", "runtime_identity", "runtime_lifecycle"},
    }
    for bn, want in want_maps.items():
        b = next((x for x in by_kind.get("behavior", []) if x["name"] == bn), None)
        if b:
            refs = set(re.findall(r'"([^"]+)"', b["fields"].get("maps_to", "")))
            for ref in want:
                check(f"{bn} maps_to '{ref}'", ref in refs)
    grc = next((b["body"] for b in by_kind.get("behavior", []) if b["name"] == "gate_runtime_conformance"), "")
    check("runtime conformance gate is conjunctive", "all three conditions together" in grc)
    check("runtime conformance gate ties to LAYER 5", "LAYER 5" in grc)

    rk = inv.get("coverage", {}).get("body", "")
    for facet in ("interface", "identity", "lifecycle", "gate"):
        check(f"coverage.runtime_contract has '{facet}'", bool(re.search(rf'(?m)^\s*{facet}\s*=', rk)))
    norm4 = inv.get("normativity", {}).get("fields", {})
    for clause in ("runtime_contract_in_scope", "runtime_identity_by_reference",
                   "runtime_interface_signature_bound", "runtime_lifecycle_is_should",
                   "runtime_conformance_conjunctive"):
        check(f"normativity has '{clause}'", clause in norm4)

    spec_body = by_kind["spec"][0]["body"]
    check("spec drops old replacement-side exclusion",
          "no replacement-side contract or gate" not in spec_body)
    check("spec declares shell_replacement_role", "shell_replacement_role" in spec_body)
    check("spec declares runtime_contract_role", "runtime_contract_role" in spec_body)

    # --- framework-neutral specification goal (non-OWL may implement both layers) ---
    check("spec declares specification_goal", "specification_goal" in spec_body)
    check("specification_goal permits non-OWL runtime and shell",
          "non-OWL" in spec_body and "runtime and shell" in spec_body)
    for clause in ("framework_neutral_goal", "no_framework_mandate", "non_owl_conformance"):
        check(f"normativity has '{clause}'", clause in norm4)
    non_owl = str(norm4.get("non_owl_conformance", ""))
    check("non_owl_conformance binds both layers to all three gates",
          "runtime or shell" in non_owl and "all three conformance gates" in non_owl
          and "both extension mounts" in non_owl
          and "LAYER 7 replaceable runtime" in non_owl)
    check("no_framework_mandate treats OWL facts as evidence only",
          "evidence" in str(norm4.get("no_framework_mandate", "")))
    check("spec declares runtime_subdivision_role", "runtime_subdivision_role" in spec_body)

    # --- specification elevation: BNF is the normative specification, not only a data contract ---
    check("spec declares specification_authority", "specification_authority" in spec_body)
    check("spec declares specification_scope", "specification_scope" in spec_body)
    check("spec declares data_contract_is_floor", "data_contract_is_floor" in spec_body)
    check("spec declares numbering_domains", "numbering_domains" in spec_body)
    check("spec subject is specification-wide",
          "observable specification" in spec_body and "conformance gates" in spec_body)
    check("spec view closes with invariants", "invariant coverage/normativity" in spec_body)
    check("numbering_domains registers K01b", "K01b" in spec_body)
    check("numbering_domains registers the acceptance ledger", "§13.6 execution ledger" in spec_body)
    for clause in ("specification_authority", "specification_scope",
                   "data_contract_is_floor", "three_conformance_gates"):
        check(f"normativity has '{clause}'", clause in norm4)
    check("header identifies OWSpec as Specification DSL",
          "OWSpec — Odoo Webclient Specification DSL" in raw)
    check("header grammar summary matches authoritative section kinds",
          'section_kind = "spec" | "data" | "semantic" | "behavior" | "polymorph" | "invariant" | "requirement"' in raw)
    check("no_engineering carves out LAYER 6/7 addressing points",
          "addressing points, signatures and identity relations in LAYER 6/7 are in scope" in str(norm4.get("no_engineering", "")))
    check("conformance_gate_conjunctive is scoped to LAYER 5",
          "LAYER 5 gate_shell_conformance" in str(norm4.get("conformance_gate_conjunctive", "")))
    check("shell boundary carves out rendered presentation",
          "visual output it renders is replaceable shell_surface.layout" in str(norm4.get("shell_boundary_identity_based", "")))
    rsb_body = next((b["body"] for b in by_kind.get("semantic", [])
                     if b["name"] == "runtime_subdivision_boundary"), "")
    check("runtime subdivision boundary carves out rendered presentation",
          "visual output that class renders remains replaceable shell_surface.layout" in rsb_body)

    # --- LAYER 7: replaceable runtime contract ---
    l7_data = ("module_substrate", "replaceable_runtime_middle", "patch_target_identity")
    l7_sem = ("runtime_subdivision_boundary", "patch_identity_interpretation")
    l7_beh = ("implement_replaceable_middle", "gate_replaceable_runtime_conformance")
    for n in l7_data + l7_sem + l7_beh:
        blk = next((b for b in by_kind.get("data", []) + by_kind.get("semantic", [])
                    + by_kind.get("behavior", []) if b["name"] == n), None)
        check(f"L7 block '{n}' present", blk is not None)
        if blk:
            check(f"L7 block '{n}' has level", "level =" in blk["body"])
            check(f"L7 block '{n}' has evidence", "evidence" in blk["body"])
    ms = next((b["body"] for b in by_kind.get("data", []) if b["name"] == "module_substrate"), "")
    for token in ("asset_bundles", "module_loader", "registry", "patch_tool",
                  "services_resource", "template_hooks", "lifecycle", "identity-referenced"):
        check(f"module_substrate has '{token}'", token in ms)
    rm = next((b["body"] for b in by_kind.get("data", []) if b["name"] == "replaceable_runtime_middle"), "")
    for token in ("env_services", "action_dispatch", "router_state", "view_chain",
                  "field_chain", "search_chain", "template_chain", "dialog_and_events",
                  "orm_payloads", "menu_i18n", "ENTIRE observable contract", "specification"):
        check(f"replaceable_runtime_middle has '{token}'", token in rm)
    pti = next((b["body"] for b in by_kind.get("data", []) if b["name"] == "patch_target_identity"), "")
    check("patch_target_identity requires patched object to be rendered object",
          "patched object must be the rendered object" in pti)
    check("patch_target_identity records the L3 baseline gap", "L3 boundary" in pti)
    rsb = next((b["body"] for b in by_kind.get("semantic", []) if b["name"] == "runtime_subdivision_boundary"), "")
    check("runtime subdivision is identity-based", "identity-referenced" in rsb
          and "framework packaging" in rsb)
    pii = next((b["body"] for b in by_kind.get("semantic", []) if b["name"] == "patch_identity_interpretation"), "")
    check("patch identity is reference-based", "shape or behavior equivalence does not satisfy" in pii)
    irm = next((b["body"] for b in by_kind.get("behavior", []) if b["name"] == "implement_replaceable_middle"), "")
    check("implement_replaceable_middle reuses substrate and provides patch targets",
          "reuse every module_substrate" in irm and "provide patch_target_identity" in irm
          and "no_engineering" in irm)
    grc7 = next((b["body"] for b in by_kind.get("behavior", []) if b["name"] == "gate_replaceable_runtime_conformance"), "")
    check("replaceable runtime gate is conjunctive", "all conditions at once" in grc7
          and "complete specification" in grc7)
    for clause in ("runtime_subdivision_in_scope", "runtime_boundary_identity_based",
                   "patch_target_identity_required", "replacement_needs_full_spec",
                   "replaceable_runtime_gate_conjunctive"):
        check(f"normativity has '{clause}'", clause in norm4)
    rep = re.search(r"replaceable_runtime\s*=\s*\{(.*?)\n  \}",
                    inv.get("coverage", {}).get("body", ""), re.S)
    rp = rep.group(1) if rep else ""
    for facet in ("substrate", "bundle", "loader", "middle", "identity", "gate"):
        check(f"coverage.replaceable_runtime has '{facet}'",
              bool(re.search(rf'(?m)^\s*{facet}\s*=', rp)))

    # --- LAYER 7 bundle / module-loader reuse contracts (non-replaceable) ---
    data_by_name = {b["name"]: b for b in by_kind.get("data", [])}
    sem_by_name = {b["name"]: b for b in by_kind.get("semantic", [])}
    for bn, tokens in (
        ("asset_bundle_contract", ("declaration", "compilation", "serving", "failure",
                                   "lazy_loading", "bootstrap", "immutable_identity", "bundle_params")),
        ("module_loader_contract", ("define_signature", "registration", "dependency_order",
                                    "execution", "failure", "export", "immutable_identity",
                                    "module-started", "odoo.loader")),
    ):
        blk = data_by_name.get(bn, {})
        body = blk.get("body", "")
        check(f"data.{bn} present with level + evidence",
              "level = must" in body and "evidence" in body)
        for token in tokens:
            check(f"data.{bn} has '{token}'", token in body)
    for sn, tokens in (
        ("asset_bundle_interpretation", ("bundle_params", "AssetsLoadingError", "substrate drift")),
        ("module_loader_interpretation", ("define signature", "dependency-ready order",
                                          "module-started", "odoo.loader.failed")),
    ):
        body = sem_by_name.get(sn, {}).get("body", "")
        check(f"semantic.{sn} present with level + evidence",
              "level = must" in body and "evidence" in body)
        for token in tokens:
            check(f"semantic.{sn} mentions '{token}'", token in body)
    pbl = next((b["body"] for b in by_kind.get("behavior", []) if b["name"] == "preserve_bundle_and_loader"), "")
    check("preserve_bundle_and_loader binds both contracts and forbids re-identification",
          "asset_bundle_contract" in pbl and "module_loader_contract" in pbl
          and "not replace, remove or re-identify" in pbl
          and "substrate drift" in pbl)
    check("spec registers modularity_contract_authority",
          "modularity_contract_authority" in spec_body
          and "asset_bundle_contract" in spec_body
          and "module_loader_contract" in spec_body)

    beh_by_name = {b["name"]: b for b in by_kind.get("behavior", [])}
    for bn in ("implement_replaceable_middle", "gate_replaceable_runtime_conformance"):
        mt = str(beh_by_name.get(bn, {}).get("fields", {}).get("maps_to", ""))
        for dep in ("shell_surface", "runtime_interface", "runtime_identity",
                    "runtime_lifecycle", "extension_mount"):
            check(f"{bn} maps_to declares {dep}", dep in mt)
    grc_mt = str(beh_by_name.get("gate_replaceable_runtime_conformance", {}).get("fields", {}).get("maps_to", ""))
    check("replaceable runtime gate maps_to bundle and loader contracts",
          "asset_bundle_contract" in grc_mt and "module_loader_contract" in grc_mt)

    # --- LAYER 7 companion spec: complete per-facet coverage ---
    MIDDLE_SPEC = os.path.join(ADDON, "doc", "odoo-webclient-runtime-spec.md")
    middle = open(MIDDLE_SPEC, encoding="utf-8").read() if os.path.exists(MIDDLE_SPEC) else ""
    check("replaceable runtime companion spec present", bool(middle), MIDDLE_SPEC)
    if middle:
        check("companion spec declares the BNF coverage index",
              "## 10. BNF 契约块覆盖索引" in middle)
        for kind in ("data", "semantic", "behavior", "polymorph"):
            blocks = [b["name"] for b in by_kind.get(kind, [])]
            absent = [n for n in blocks if n not in middle]
            check(f"companion spec registers every {kind} block", not absent,
                  f"{len(blocks)} blocks, absent={absent}")
        check("companion spec has all 12 middle facets",
              all(f"### 4.{i}" in middle for i in range(1, 13)))
        check("companion spec records the patch identity gap and acceptance state",
              "L3 边界" in middle and "全量实机验收仍未执行" in middle)

    # --- document family: native entrance + three layer specifications ---
    fam = re.search(r"document_family\s*=\s*\[(.*?)\]", spec_body, re.S)
    family = re.findall(r'"([^"]+)"', fam.group(1)) if fam else []
    check("spec declares a four-document family", len(family) == 4, str(family))
    check("spec declares document_entrance", "document_entrance" in spec_body
          and "entry document" in spec_body)
    ENTRANCE = "doc/odoo-webclient-native-spec.md"
    check("native spec is the declared entrance", bool(family)
          and family[0] == ENTRANCE
          and ENTRANCE in spec_body.split("document_entrance", 1)[-1][:300])

    # --- OWCS integration: spec registers the normative specification suite ---
    for clause in ("normative_prose", "normative_governance",
                   "compatibility_matrix", "facts_vs_obligations"):
        check(f"spec declares OWCS '{clause}'", clause in spec_body)
    check("spec OWCS prose points to SPECIFICATION.md",
          "docs/owcs/SPECIFICATION.md" in spec_body)
    check("spec OWCS governance points to charter/index/traceability",
          all(t in spec_body for t in ("SPECIFICATION-GOVERNANCE.md",
                                       "REQUIREMENTS-INDEX.md", "TRACEABILITY-MATRIX.md")))
    check("spec OWCS matrix points to COMPATIBILITY-MATRIX and version baseline",
          "COMPATIBILITY-MATRIX.md" in spec_body and "15-version-baseline" in spec_body)
    check("spec declares data contracts normative with semantics-as-UX basis",
          "data_contract_normativity" in spec_body
          and "express Odoo functions and UX correctly" in spec_body)

    for rel in family:
        check(f"document family member '{rel}' exists",
              os.path.exists(os.path.join(ADDON, rel)), rel)
    native = (open(os.path.join(ADDON, ENTRANCE), encoding="utf-8").read()
              if os.path.exists(os.path.join(ADDON, ENTRANCE)) else "")
    if native:
        check("native spec declares the §0 entrance route",
              "## 0. 文档族入口与维护约定" in native and "唯一入口" in native)
        for rel in family[1:]:
            check(f"native entrance routes to '{rel}'", rel in native)
        check("native entrance keeps §1–§15 numbering",
              "## 1. 范围与判读口径" in native
              and "## 15. 证据矩阵与文档关系" in native)
        check("native entrance registers OWCS suite in §0",
              "OWCS 兼容性规格体系" in native
              and "docs/owcs/SPECIFICATION.md" in native)
        check("native §14 records OWCS cross-version evidence",
              "跨版本差异取证正文（OWCS" in native
              and "COMPATIBILITY-MATRIX.md" in native)
        check("native §14 keeps no-HEAD-revision rule",
              "不记 HEAD Revision" in native)
        check("native §15 matrix registers OWCS cross-version evidence",
              "跨版本差异取证正文（OWCS 16.0–20.0）" in native
              and "§14 第 8 条" in native)
    for rel in family:
        doc = open(os.path.join(ADDON, rel), encoding="utf-8").read()
        check(f"'{rel}' uses 规范性规格 terminology",
              "规范性规格" in doc and "规范性契约" not in doc)
    for rel in family[1:]:
        path = os.path.join(ADDON, rel)
        layer = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
        check(f"layer spec '{rel}' links back to the entrance",
              "> **入口**" in layer and ENTRANCE in layer and "入口 §0" in layer)
        check(f"layer spec '{rel}' registers normative obligation prose in body",
              ("规范性义务正文" in layer or "规范性边界正文" in layer)
              and ("§8" in layer or "§12" in layer))
    for block_name, rel in (("module_substrate", "doc/odoo-webclient-modular-spec.md"),
                            ("replaceable_runtime_middle", "doc/odoo-webclient-runtime-spec.md"),
                            ("shell_surface", "doc/odoo-webclient-shell-spec.md")):
        body = next((b["body"] for b in by_kind.get("data", [])
                     if b["name"] == block_name), "")
        check(f"{block_name}.specification points to '{rel}'",
              f'specification = "{rel}' in body)
    # --- extension-grading authority: K01-K39 landed in runtime §11, inventory in native §13.1 ---
    auth = re.search(r'extension_contract_authority\s*=\s*"([^"]*)"', spec_body)
    auth_val = auth.group(1) if auth else ""
    check("spec declares extension_contract_authority", bool(auth))
    check("authority registers K01-K39 grading in runtime-spec section 11",
          "K01-K39" in auth_val and "runtime-spec.md" in auth_val
          and "section 11" in auth_val)
    check("authority registers full module inventory in native-spec section 13.1",
          "native-spec.md" in auth_val and "section 13.1" in auth_val)
    check("authority records retired extension-spec with K IDs unchanged",
          "extension-spec.md" in auth_val and "deleted" in auth_val
          and "K IDs unchanged" in auth_val)
    mid_body = next((b["body"] for b in by_kind.get("data", [])
                     if b["name"] == "replaceable_runtime_middle"), "")
    check("replaceable_runtime_middle.specification cites section 11 grading",
          "section 11" in mid_body and "K01-K39" in mid_body)
    # --- view presentation vs view stack: visual appearance is shell, identity is runtime ---
    vp = re.search(r'view_presentation_authority\s*=\s*"([^"]*)"', spec_body)
    vp_val = vp.group(1) if vp else ""
    check("spec declares view_presentation_authority", bool(vp))
    check("authority assigns view presentation to shell_surface",
          "view presentation" in vp_val and "shell_surface" in vp_val)
    check("authority assigns view stack identity to substrate and middle",
          "WithSearch" in vp_val and "Controller" in vp_val
          and "module_substrate" in vp_val and "replaceable_runtime_middle" in vp_val)
    check("authority records the SVG and the three layer specs",
          "odoo-client-layered-architecture.svg" in vp_val
          and "shell-spec.md" in vp_val and "runtime-spec.md" in vp_val)
    shell_body = next((b["body"] for b in by_kind.get("data", [])
                       if b["name"] == "shell_surface"), "")
    check("shell_surface.layout includes view presentation",
          "view presentation" in shell_body and "layout" in shell_body)
    check("shell_surface.boundary excludes view stack identity",
          "view stack" in shell_body and "patch targets" in shell_body)
    sb_body = next((b["body"] for b in by_kind.get("semantic", [])
                    if b["name"] == "shell_replacement_boundary"), "")
    check("shell_replacement_boundary distinguishes presentation from stack",
          "view_presentation" in sb_body and "view presentation" in sb_body)
    rep_body = next((b["body"] for b in by_kind.get("behavior", [])
                     if b["name"] == "replace_shell_surface"), "")
    check("replace_shell_surface replaces presentation but keeps the stack",
          "replace view presentation" in rep_body
          and "not treat view stack identity" in rep_body)
    check("replace_shell_surface enumerates view presentation in layout",
          "layout (including view presentation)" in rep_body)
    check("coverage.shell_conformance.surface includes view presentation",
          "including view presentation" in str(inv.get("coverage", {}).get("body", "")))
    for rel in ("doc/odoo-webclient-shell-spec.md",
                "doc/odoo-webclient-runtime-spec.md",
                "doc/odoo-webclient-native-spec.md"):
        doc = open(os.path.join(ADDON, rel), encoding="utf-8").read()
        check(f"'{rel}' registers the view presentation / view stack distinction",
              "视图呈现" in doc and "视图栈" in doc)
    check("native §2.1 table assigns view presentation to shell layout",
          "视图呈现" in native and "shell_surface.layout" in native)
    check("native §2.1 registers the LAYER 7 two-part / three-way routing",
          "②a 模块化底座" in native and "②b 可替换 runtime 中段" in native
          and "| ③ shell 表面" in native)
    check("native §2.4 diagram shows view stack and view presentation",
          "### 2.4 分层关系图（两部 + LAYER 7 细分）" in native
          and "视图栈身份" in native and "视图呈现 form / list / kanban 外观" in native)
    check("native §12 registers the view presentation / view stack split",
          "## 12. view 系统" in native
          and "本节取证的是**视图栈**" in native and "视图呈现" in native)
    check("native §2.2 marks §12 as a mixed-layer section",
          "| §12 view 系统 | 第一部，含 `[S]` |" in native)
    check("native §15 marks the view chain as a mixed-layer row",
          "| 视图链 | R（含 `[S]`） |" in native)
    runtime_spec = open(os.path.join(ADDON, "doc/odoo-webclient-runtime-spec.md"),
                        encoding="utf-8").read()
    check("runtime-spec §11 holds the K01-K39 grading contract",
          "## 11. 扩展面分级契约（K01–K39）" in runtime_spec)
    native_spec = native if native else ""
    check("native-spec §13.1 holds the full module expansion-surface inventory",
          "13.1" in native_spec)
    OLD_PATH = "doc/odoo-webclient-replaceable-runtime-spec.md"
    dangling = []
    for base in (os.path.join(ADDON, "doc"), HERE):
        for root, dirs, names in os.walk(base):
            dirs[:] = [d for d in dirs if d != "__pycache__"]
            for name in names:
                if name.endswith(".pyc"):
                    continue
                path = os.path.join(root, name)
                if os.path.abspath(path) == os.path.abspath(__file__):
                    continue
                if os.path.isfile(path) and OLD_PATH in open(
                        path, encoding="utf-8", errors="ignore").read():
                    dangling.append(os.path.relpath(path, ADDON))
    check("no dangling old companion-spec path in current docs/tests",
          not dangling, str(dangling))

    # --- ISO/IEC 14977 EBNF grammar file ---
    grammar = open(GRAMMAR, encoding="utf-8").read()
    check("grammar file present", os.path.exists(GRAMMAR), GRAMMAR)
    check("grammar identifies OWSpec as Specification DSL",
          "OWSpec — Odoo Webclient Specification DSL" in grammar
          and "Data-Contract DSL" not in grammar)
    required_prods = ["file", "meta", "section", "section_kind", "block", "field",
                      "key", "value", "list", "map", "string", "number",
                      "boolean", "identifier", "letter", "digit", "comment",
                      "end_of_line", "character"]
    missing_prod = [p for p in required_prods
                    if not re.search(rf"(?m)^\s*{p}\s*=", grammar)]
    check("grammar defines all productions", not missing_prod, str(missing_prod))
    check("grammar uses ISO '=' definition", bool(re.search(r"(?m)^\s*\w+\s*=\s*", grammar)))
    check("grammar uses ';' terminator", grammar.count(";") >= len(required_prods))
    check("grammar uses (* *) comments", "(*" in grammar and "*)" in grammar)
    check("grammar uses '? ... ?' special sequences", "? CR LF" in grammar and "except" in grammar)
    check("grammar uses [ ] optional + { } repetition", "[" in grammar and "{" in grammar)
    check("grammar describes open domains", "open domains" in grammar.lower()
          or "open set" in grammar.lower())
    check("grammar has no ':=' subset notation", ":=" not in grammar)
    header = raw[:raw.find("Field conventions")] if "Field conventions" in raw else raw[:4000]
    header_grammar = header[header.find("Grammar"):] if "Grammar" in header else ""
    check("instance header drops ':=' notation", ":=" not in header_grammar)
    check("instance header references grammar file", "odoo-webclient-grammar.bnf" in header_grammar)

    # --- requirement layer: 45 WCR obligations mirrored in SPECIFICATION.md ---
    req_groups = by_kind.get("requirement", [])
    req_children = []
    for g in req_groups:
        req_children.extend(c for c in g["children"] if c["kind"].startswith("wcr_"))
    check("requirement layer defines 45 WCR clauses", len(req_children) == 45,
          f"actual={len(req_children)}")
    req_ids = [c["fields"].get("id", "").strip('"') for c in req_children]
    check("requirement layer has 45 unique WCR ids", len(set(req_ids)) == 45,
          f"unique={len(set(req_ids))}")
    expected_prefixes = {"WCR-MODULE-", "WCR-REGISTRY-", "WCR-PATCH-", "WCR-SERVICE-",
                         "WCR-ENV-", "WCR-ACTION-", "WCR-VIEW-", "WCR-ORM-", "WCR-EXT-"}
    check("requirement ids use WCR namespace",
          all(any(w.startswith(p) for p in expected_prefixes) for w in req_ids))
    bad_req = []
    for c in req_children:
        f = c["fields"]
        st = f.get("statement", "").strip('"')
        if not (f.get("level") and f.get("evidence") and f.get("verification")
                and ("MUST" in st or "MUST NOT" in st or "MAY" in st)):
            bad_req.append(f.get("id", c["name"]))
    check("every WCR has level/evidence/verification and RFC 2119 statement",
          not bad_req, str(bad_req[:8]))

    spec_path = os.path.join(ADDON, "..", "docs", "owcs", "SPECIFICATION.md")
    spec_txt = open(spec_path, encoding="utf-8").read() if os.path.isfile(spec_path) else ""
    check("SPECIFICATION.md present", bool(spec_txt))
    spec_ids = set(re.findall(r"WCR-[A-Z]+-\d{3}", spec_txt))
    check("SPECIFICATION.md covers all 45 WCR ids", req_ids and set(req_ids) == spec_ids,
          f"bnf_only={sorted(set(req_ids) - spec_ids)[:5]} md_only={sorted(spec_ids - set(req_ids))[:5]}")
    check("SPECIFICATION.md references the BNF instance",
          "odoo-webclient-spec.bnf" in spec_txt)
    check("SPECIFICATION.md references the grammar",
          "odoo-webclient-grammar.bnf" in spec_txt)
    # audited status/maturity fields belong in contracts/, not in the normative spec
    leak = [t for t in ("成熟度", "DoD 六字段", "证据类别", "CONFORMANCE TEST STATUS", "OPEN / M2")
            if t in spec_txt]
    check("SPECIFICATION.md excludes audit-ledger fields", not leak, str(leak))
    # SPECIFICATION.md is plain prose: no internal markdown anchor links are used.
    check("SPECIFICATION.md has no markdown anchor links",
          '<a id=' not in spec_txt and not re.search(r"\[[^\]]+\]\(#[^)]+\)", spec_txt))

    # --- normative API type system and grammars are embedded verbatim (content, not links) ---
    idl_src = open(os.path.join(ADDON, "..", "docs", "owcs", "10-formal-models",
                                "02-types.ts"), encoding="utf-8").read().rstrip("\n")
    ebnf_src = open(os.path.join(ADDON, "..", "docs", "owcs", "10-formal-models",
                                 "01-grammar.ebnf"), encoding="utf-8").read().rstrip("\n")
    grammar_src = open(GRAMMAR, encoding="utf-8").read().rstrip("\n")
    check("SPECIFICATION.md §11 embeds the API type system verbatim",
          "## 11. Normative API Type System (Embedded)" in spec_txt
          and "```typescript\n" + idl_src + "\n```" in spec_txt)
    check("SPECIFICATION.md §12.1 embeds the OWSpec DSL grammar verbatim",
          "## 12. Normative Grammar (Embedded)" in spec_txt
          and "```bnf\n" + grammar_src + "\n```" in spec_txt)
    check("SPECIFICATION.md §12.2 embeds the Odoo call-surface EBNF verbatim",
          "### 12.2 Odoo Declarative Call-Surface Grammar" in spec_txt
          and "```ebnf\n" + ebnf_src + "\n```" in spec_txt)
    check("SPECIFICATION.md companion table marks embedded artifacts",
          "reproduced in §12.1" in spec_txt and "IDL reproduced in §11" in spec_txt
          and "EBNF in §12.2" in spec_txt)

    # --- normative data contracts (data layer) are embedded verbatim (content, not links) ---
    check("SPECIFICATION.md §13 embeds the data layer header",
          "## 13. Normative Data Contracts (Embedded)" in spec_txt
          and "### 13.1 View Data" in spec_txt and "### 13.2 Action Data" in spec_txt
          and "### 13.3 Menu Data" in spec_txt)
    # Reconstruct verbatim block text from the source (the parser's body field is normalized).
    dlines = open(DSL, encoding="utf-8").read().split("\n")
    data_bodies = []
    j = 0
    while j < len(dlines):
        dm = re.match(r"^data\s+\w+\s*\{$", dlines[j])
        if not dm:
            j += 1
            continue
        s = j
        j += 1
        while j < len(dlines) and dlines[j] != "}":
            j += 1
        data_bodies.append("\n".join(dlines[s:j + 1]))
        j += 1
    check("SPECIFICATION.md §13 embeds all 65 data blocks verbatim",
          len(data_bodies) == 65
          and all("```bnf\n" + body + "\n```" in spec_txt for body in data_bodies),
          f"blocks={len(data_bodies)}")
    check("SPECIFICATION.md §13 names view/action/menu data",
          all(("data " + n + " {") in spec_txt
              for n in ("get_views_result", "view_descriptor", "action_act_window",
                        "menu_payload")))
    check("SPECIFICATION.md companion table marks data layer embedded",
          "`data` layer reproduced in §13" in spec_txt)

    # --- custom arch extension contract (new view types need no spec edit) ---
    ca = next((b for b in by_kind.get("data", []) if b["name"] == "custom_arch"), None)
    check("custom_arch data contract exists", ca is not None)
    if ca:
        cf = ca["fields"]
        check("custom_arch is must-level with evidence",
              cf.get("level") == "must" and "evidence" in cf)
        check("custom_arch declares an open element set",
              "open" in cf.get("element_set", "").lower()
              and "not a closed grammar" in cf.get("element_set", ""))
        check("custom_arch defines the ArchParser.parse contract",
              "parse_contract" in cf
              and "new ArchParser().parse(arch, relatedModels, resModel)" in cf.get("parse_contract", "")
              and "description_shape = {" in ca["body"]
              and "ArchParser" in ca["body"])
        check("custom_arch fixes no closed archInfo schema",
              "open shape" in cf.get("arch_info", "").lower()
              and "must not assume" in cf.get("arch_info", ""))
        check("custom_arch forbids a closed arch allow-list",
              "must not carry a closed allow-list" in cf.get("conformance", ""))
    check("SPECIFICATION.md §13 carries custom_arch contract in body",
          "data custom_arch {" in spec_txt
          and "custom_arch` is the open extension contract" in spec_txt
          and "XML element set is never closed" in spec_txt)
    check("API type system supplies ArchParser/ViewDescription",
          "interface ArchParser {" in idl_src
          and "parse(" in idl_src
          and "interface ViewDescription {" in idl_src
          and "ArchParser?: ArchParser" in idl_src)

    # --- requirement prose is written into the doc-family BODY (not only linked) ---
    # 45 WCR statements are distributed across two layer documents, defined once each.
    mod_path = os.path.join(ADDON, "doc", "odoo-webclient-modular-spec.md")
    run_path = os.path.join(ADDON, "doc", "odoo-webclient-runtime-spec.md")
    shell_path = os.path.join(ADDON, "doc", "odoo-webclient-shell-spec.md")
    mod_txt = open(mod_path, encoding="utf-8").read() if os.path.isfile(mod_path) else ""
    run_txt = open(run_path, encoding="utf-8").read() if os.path.isfile(run_path) else ""
    shell_txt = open(shell_path, encoding="utf-8").read() if os.path.isfile(shell_path) else ""

    def wcr_def_ids(text):
        return set(re.findall(r"^\*\*(WCR-[A-Z]+-\d{3})\*\*", text, re.M))

    mod_ids = wcr_def_ids(mod_txt)
    run_ids = wcr_def_ids(run_txt)
    check("modular-spec §8 carries 28 WCR obligation bodies", len(mod_ids) == 28,
          f"actual={len(mod_ids)}")
    check("runtime-spec §12 carries 17 WCR obligation bodies", len(run_ids) == 17,
          f"actual={len(run_ids)}")
    check("doc-family WCR bodies cover all 45 ids exactly once",
          mod_ids.isdisjoint(run_ids) and mod_ids | run_ids == set(req_ids),
          f"overlap={sorted(mod_ids & run_ids)[:5]} missing={sorted(set(req_ids) - (mod_ids | run_ids))[:5]}")
    check("WCR obligation bodies are prose, not pointer-only sentences",
          "## 8. 规范性兼容义务正文" in mod_txt
          and "## 12. 规范性兼容义务正文" in run_txt)
    # every WCR RFC-2119 statement is present verbatim in one of the two bodies
    stmt_by_id = {c["fields"].get("id", "").strip('"'): c["fields"].get("statement", "").strip('"')
                  for c in req_children}
    body = mod_txt + "\n" + run_txt
    missing_stmt = [wid for wid, st in stmt_by_id.items() if st and st not in body]
    check("all 45 WCR statements appear verbatim in layer-doc bodies",
          not missing_stmt, str(missing_stmt[:6]))
    check("WCR bodies carry evidence and verification locators",
          all(f"证据 `{c['fields'].get('evidence','').strip(chr(34))}`" in body
              for c in req_children))

    # shell-spec §8 carries the replaceable-vs-preserved boundary prose
    check("shell-spec §8 carries replaceable/preserved boundary prose",
          "## 8. 规范性兼容边界正文" in shell_txt
          and "REPLACEABLE" in shell_txt and "PRESERVED" in shell_txt
          and "WCR-VIEW-006" in shell_txt and "扩展挂载保真" in shell_txt)
    check("shell-spec §8 does not redefine a WCR id",
          not wcr_def_ids(shell_txt))

    # native-spec §14 carries the full 26-surface version-verdict table
    check("native-spec §14 carries full version-verdict table",
          "跨版本差异取证正文" in native
          and "§3.1 先导三面" in native and "§3.5 Action / Router / NavBar" in native
          and "判定口径" in native)
    check("native-spec §14 table uses SAME/DIFFERENT/VERSION-SPECIFIC verdicts",
          all(t in native for t in ("SAME", "DIFFERENT", "VERSION-SPECIFIC", "N/A")))
    check("native-spec §1 registers obligation bodies in the family",
          "规范性兼容义务" in native and "modular-spec.md` §8" in native
          and "runtime-spec.md` §12" in native)

    print(f"\nSUMMARY: {len(PASS)} PASS / {len(FAIL)} FAIL")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
