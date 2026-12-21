# AGENTS.md

Instructions for coding agents and people working in this addon. Read this first. It records **conventions and rules only — not progress, not an inventory, not a changelog**. Current state, counts, backlog and per-round history live in `doc/webclient-next-spec.md` (§13.1 gate table, §13.6 evidence) and the append-only `.workbuddy/memory/YYYY-MM-DD.md` at the workspace root; they must not accumulate here.

## What this addon is

`webclient_next` is a self-contained OWL 3 replacement front end for the Odoo 20 webclient. It reuses Odoo's OWL 3 core (`@web/core/*`) but physically removes the native `webclient/**`, `views/**` and `search/**` asset trees from the replacement bundle and supplies its own app shell, view types, search/navigation, form/fields and session/realtime layer. Odoo source is **read-only evidence**; this addon is the only writable source tree for front-end work.

## Canonical repository and local working copy

Follow-on development is maintained in `https://github.com/jeffery9/webclient-next.git`; treat that repository as the source of truth for all subsequent work on this addon. The corresponding local working copy is `/Users/jeffery/Downloads/odoo-webclient/webclient-next`: make code and document changes there, and run the gates below from that checkout. The former path `/Users/jeffery/Downloads/webclient-next` no longer exists. This checkout is the active working copy; the addon under the original `rust-odoo` workspace is the pre-migration baseline and must not be used for new development unless a task is explicitly scoped to it.

## Document family and single entrance

The four webclient specification documents have one entrance:

- `doc/odoo-webclient-native-spec.md` — **the single entrance** and the baseline of natively observable facts (§0 routing, §1–15 numbering).
- `doc/odoo-webclient-modular-spec.md` — modular foundation; addressing points must be reused, not duplicated.
- `doc/odoo-webclient-runtime-spec.md` — replaceable runtime mid-layer, per-face contracts and gates (K01–K39 in §11).
- `doc/odoo-webclient-shell-spec.md` — LAYER 5 replaceable surface.

`doc/odoo-webclient-spec.bnf` (`spec.document_family` / `spec.document_entrance`) registers the same convention; the three layer documents point back to the entrance in their headers. `doc/webclient-next-spec.md` is the total implementation spec; `doc/odoo-webclient-contract.md` is the C1–C10 contract index; `doc/odoo-webclient-contract-audit.md` holds A–J/L/M line-level evidence.

When adding or changing a contract face, synchronise, in the same change: the owning layer document's checklist and evidence matrix, the matching BNF block, the entrance §15 “层” column, and the assertions in `tests/verify_ows_spec_dsl.py` and `tests/test_web_vectors.py`. Keep `[S]` markers and §1–15 numbering; do not invent duplicate IDs and do not write unexecuted acceptance items as accepted.

## Source layout and dependency direction

- `static/src/js/*_pure.js` — framework-free pure decision modules (no OWL import). Business rules and bounded parsing live here; keep them importable offline.
- `web_field_kernel.js` — registry, field widgets, `WidgetEnvironment`, `FieldShell`/`WidgetHost`, ORM adapter, save barrier. Leaf infrastructure.
- `web_view_widget.js` / `web_view_layout.js` — arch view widgets and form layout blocks. Depend on the kernel and pure modules only; never on form/base/aggregate.
- `web_view_form.js` — `FormView` and its in-form parts (`One2ManyControl`, `X2ManyRow`, `X2ManyLineDialog`, `RecordField`, toolbar/alerts). Depends on kernel/widget/layout/pure.
- `web_view_base.js` → `web_view_{pivot,graph,gantt,calendar,kanban,misc,list}.js` → `web_views.js` — base class, concrete view types by view type, then the aggregate that owns `ownViewInfo`, `OWN_VIEW_COMPONENTS`, action registrations and compatibility re-exports. Views depend on base, never on the aggregate.
- `web_app.js` / `web_action_container.js` / `web_search.js` / `web_session.js` — app shell, controller stack, search and session orchestration.
- `static/src/xml/*` — QWeb templates split by JS host: `web_fields.xml` (kernel field controls), `web_view_layout.xml` (layout blocks), `web_views.xml` (form and view controllers), `web_widgets.xml` (ViewWidget series), `web_search.xml`, `web_app.xml`, plus `web_file_handler.xml` and `web_relational_utils.xml` (shell-only native contracts). Native inheritance parents are the one deliberate exception: all `web.*` stubs live in a single `web_native_template_stubs.xml`, with list/x2many parents first and field/view/search/calendar parents after; register it once before the backend include. One template per JS host otherwise; no orphan templates.
- `static/src/js/web_native_stubs.js` — the single shell-only native stub module: standard field props, formatters, relational utils, file uploader and all `@web/views/*` / `@web/search/*` / `@web/webclient/*` import aliases, with aliases defined before pending jobs are drained. `web_native_compat_pure.js` stays separate as a framework-free decision module for offline tests, not as a stub asset.
- `models/*_pure.py` + `models/web_bootstrap_pure.py` / `web_action_gate.py` / `web_menu_pure.py` — bounded, offline-testable server-side decisions; `controllers/{home,session}.py` — route overrides; `views/*.xml` — bootstrap template and client actions; `security/ir.access.csv` — access.

Dependency direction is kernel/widget/layout → form → base → concrete views → aggregate → app/shell. Do not introduce cycles or imports from a lower layer to a higher one. Register every JS/XML asset in `__manifest__.py` in topological order; pure modules before consumers, templates after their hosts.

## Naming conventions

- Every concrete view component in `OWN_VIEW_COMPONENTS` is `XxxView` with **no `Record` prefix**: `form: FormView`, `list: ListView`, `kanban: KanbanView`, `pivot: PivotView`, `graph: GraphView`, `gantt: GanttView`, `calendar: CalendarView`, `hierarchy: HierarchyView`, `activity: ActivityView`, `grid: PeriodGridView`, `tree_editor: TreeEditorView`, `qweb: QWebTemplateView`. `RecordForm` → `FormView` and `RecordListView` → `ListView` removed the last exceptions. The `View` suffix alone is not enough to catch a `Record`-prefix regression; `tests/test_web_vectors.py` checks both.
- Class names, `static template` strings and QWeb `t-name` values are renamed together with the import/re-export and the `OWN_VIEW_COMPONENTS` entry. Action keys (`webclient_next.form`, `webclient_next.list`, …) and view-type keys are stable and do not change with a class rename.
- `RecordFormToolbar`, `RecordFormAlerts`, `RecordField` are in-form parts, not view components; they keep their names.
- A view widget series uses the `ViewWidget*` prefix and lives in `web_widgets.xml`; field controls and layout blocks have their own files.

## Evidence, status and history rules

- Evidence grades: `A-O` (Odoo source, current HEAD), `B-O` (official docs), `B-R` (repo docs), `C` (inference). A substantive claim carries `path:line`. Source outranks documentation; when they conflict, record the conflict and follow the source.
- Status is one of 已实现 / 部分实现 / 未完成 / 有意简化. “A test exists” is not “a test passed”; keep 已写未执行 in its own bucket. No performance or security comparison without paired measurements — write 未验证, not 更快 / 更安全.
- **Do not record HEAD Revision.** New analysis prose, spec entries and work-log entries must not record or track HEAD Revision or write HEAD commit ids. Older revisions, when they appear, are history only; they are never a locator for new code reading or a substitute for current-HEAD verification. Do not batch-rewrite historical records.
- When a change supersedes an earlier description in `doc/webclient-next-spec.md`, **append a current-state entry** marked “当前态，不改写上条及更早快照”; do not rewrite the historical entry. Counts recorded in past entries are historical snapshots; current gate values come from the live gate table.
- Every “有意简化” appears twice — once as an improvement, once as an omission. Every improvement carries its cost.

## Gates — run before declaring a change done

All gates are static/offline; run them from the addon root.

- `python3 tests/test_web_vectors.py` — shell wiring and structural assertions (declaration / menu / action / bootstrap / shell wiring). Current value is in `doc/webclient-next-spec.md` §13.1; a rename or a new contract face must be added here and negatively verified.
- `python3 tests/verify_ows_spec_dsl.py` — BNF/spec DSL verification. Keep its assertions in sync with any BNF or document-family change.
- `python3 -m compileall -q models controllers tests` — Python syntax.
- ESM parse for every JS: `node --input-type=module --check < file`. Plain `node --check` defaults to CommonJS and can report a false PASS — always use the ESM form.
- Import/export graph and dead-import checks, template ownership assertions and XML well-formedness are part of `test_web_vectors.py`; do not bypass them.
- Hoot browser tests in `static/tests/*.test.js` are registered via `web.assets_unit_tests`. Report them as written, and as executed only when actually run in the Odoo Hoot harness.

A change that adds or alters behaviour comes with a test beside it, and the assertion is negatively verified (temporarily reintroduce the old form, confirm the check fails, then restore). Never claim what was not run.

## Working procedure

1. Read `doc/odoo-webclient-native-spec.md` §0 and the owning layer document before changing a contract face.
2. Gather evidence from the Odoo 20 source at current HEAD; verify every `path:line` before writing.
3. Implement in the correct layer; keep pure decision logic in `*_pure.js` and out of components.
4. Update the four synchronisation points listed above (layer doc, BNF, entrance §15, tests) when the contract surface changes.
5. Run every applicable gate; append a current-state entry for user-visible changes; append a brief note to the workspace work log.
6. One topic per change, small enough to review. Keep documents mutually consistent; if a finding changes, update all affected documents.
