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
SEXPECTED = {"data": 53, "semantic": 51, "behavior": 48, "polymorph": 9, "invariant": 2, "spec": 1}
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

    sc = inv.get("coverage", {}).get("body", "")
    for facet in ("surface", "substrate", "mounts", "gate"):
        check(f"coverage.shell_conformance has '{facet}'", bool(re.search(rf'(?m)^\s*{facet}\s*=', sc)))
    check("coverage declares layers = 6", cov.get("layers") == "6")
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

    # --- ISO/IEC 14977 EBNF grammar file ---
    grammar = open(GRAMMAR, encoding="utf-8").read()
    check("grammar file present", os.path.exists(GRAMMAR), GRAMMAR)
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

    print(f"\nSUMMARY: {len(PASS)} PASS / {len(FAIL)} FAIL")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
