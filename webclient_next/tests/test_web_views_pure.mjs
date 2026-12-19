// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the webclient VIEW TYPES pure decision logic. Only the
// statement-free module (no @odoo / @web imports) is loaded, so plain Node runs it.
import {
    LIST_GROUP_LIMITS, groupLabel, decodeGroups, groupRowAccessibleName, groupRowCountText,
    groupRowToggleKey, encodePath, decodePath, decodeListState, ListGroupModel,
    validateSelectionTabField, decodeSelectionCounts, listTabChoices, listTabRowDomain,
    listTabKeyTarget, listTabVisibility, reconcileListTabState,
    PIVOT_INTERVALS, PIVOT_MAX_LEVELS, PIVOT_MAX_MEASURES, COUNT, specOf, groupingKey,
    resolveSpec, decodePivotFields, readPivotView, applyContext, decodePivotAnswer,
    PIVOT_PARAMS, pivotArchState, PivotModel, pivotExportDocument, snapshotParams, paramsState,
    GRAPH_MODES, GRAPH_MAX_GROUPINGS, GRAPH_PARAMS, graphGrouping, readGraphView, graphArchState,
    graphCheckState, GraphModel, graphParams, graphParamsState,
    CALENDAR_SCALES, PALETTE_SIZE, CALENDAR_PARAMS, computeRange, step, readCalendarView,
    rangeDomain, colorIndex, decodeEvent, calendarFilterKey, CalendarModel, eventsOn, layoutDay,
    stateFromParams, paramsFromState,
    GANTT_SCALES, ganttGroupValue, ganttPalette, ganttBar, placeBars, placeDisplayBars,
    ganttTicks, ganttStateFromInitial, ganttPrevOffset, ganttNextOffset, ganttPageNumber,
    kanbanRoot, kanbanLayout, kanbanGroupField, kanbanGrouped, kanbanProgressColors, kanbanProgressConfig,
    kanbanProgressBars, kanbanSampleGraphValue, initials, kanbanCardId, kanbanIsEmptyValue, kanbanAccentClass,
    kanbanCardLineIcon, kanbanTileTone, kanbanFocusMove, kanbanFocusTarget, kanbanBoardFocusTarget,
    decodeKanbanGroups, kanbanOpeningInfo, kanbanColumnRecordsText, kanbanColumnAriaLabel,
    kanbanColumnStatus, expandScopedColumns,
    LIST_COLUMN_AUTO_MAX, LIST_COLUMN_FLEX_MIN, LIST_COLUMN_NAME_MIN, LIST_COLUMN_CELL_PADDING,
    LIST_COLUMN_CHOOSER_HEADER_MIN, LIST_COLUMN_MAX_WIDTH, LIST_COLUMN_FRAME_SELECTOR,
    LIST_COLUMN_FRAME_ACTIONS, LIST_COLUMN_WIDTH_RULES, fitColumns, listColumnRule,
    listColumnNameIndex, listColumnFloor, listColumnSpec, listColumnManualMin, listColumnClamp,
    listColumnResize, columnFrameActionsWidth, columnFrameSide, listColumnSpareIndex, tableIsWide,
    columnChoicesKey, columnChoiceFields, columnChoicePreferences, columnChoiceVisible,
    visibleColumnChoices, columnChoiceState,
    hierarchyRoot, hierarchyCardFields, hierarchyRelationId, hierarchyPaletteIndex, hierarchyBuild,
    hierarchyDescendantCount, hierarchyDescendants, hierarchyAncestorChain, hierarchyInitialState,
    hierarchyLevelView, hierarchyVisibleNodes, hierarchyToggleLabel, hierarchyTitleOf,
    activityRoot, activitySummaryFields, localDateIso, ACTIVITY_STATE_ORDER, activityBuildMatrix,
    activitySortItems, activityCellItems, activityTitleOf, validateActivitySchedule,
    activityColumnTotal, activityCountsLabel,
    PERIOD_GRID_PAGE_SIZE, periodGridDimension, periodGridNumericInput, periodGridValueText,
    isoWeekNumber, periodGridBuild, periodGridFormatRange, periodGridDates, periodGridClampOffset,
    periodGridShowMetric,
    EDITOR_TEXT_BYTES, EDITOR_OPTIONS_BYTES, editorText, editorOptions, AUTHORING_LIMITS,
    AuthoringError, resolveTreeLimits, checkAuthoredSource, checkAuthoredOutput,
    validateConditionPath, validateConditionLiteral, validateConditionTree, AuthoringReader,
    AuthoringWriter, parseConditionLiteral, serializeConditionLiteral, writeConditionLiteral,
    replaceConditionNode, removeConditionNode, appendConditionNode, nestConditionNode,
    defaultTreeEditorProvider, treeFieldMap, Registry, calendarProjections,
    registerCalendarProjection, pivotVariants, registerPivotVariant,
    ClientError, calendarRange, calendarStep, ganttStep, ganttRange, GANTT_PAGE_SIZE,
    GANTT_MAX_BARS, addressKey, readAddressKey,
    viewContextFalsy, viewAttrEnabled, viewActiveActions, viewReadonly,
    listEditableMode, listActionAllowed, listCanCreate, listCanDelete, listCanEdit,
    listColumnEditable, listDraftWriteValues,
} from "../static/src/js/web_views_pure.js";
import {
    evaluateQwebExpression, qwebInterpolate, qwebKanbanScope, qwebFieldDisplay,
    renderQwebTemplate, qwebTemplateNames,
} from "../static/src/js/web_qweb_pure.js";

const checks = [];
const check = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const throws = (name, fn, code) => {
    try { fn(); checks.push({ name, ok: false }); console.error(`  FAIL ${name}: no throw`); }
    catch (e) {
        const ok = !code || e.code === code;
        checks.push({ name, ok });
        if (!ok) console.error(`  FAIL ${name}: code=${e.code} want=${code} (${e.message})`);
    }
};
const throwsMessage = (name, fn, fragment, code) => {
    try {
        fn(); checks.push({ name, ok: false }); console.error(`  FAIL ${name}: no throw`);
    } catch (e) {
        const ok = (!code || e.code === code) && String(e.message).includes(fragment);
        checks.push({ name, ok });
        if (!ok) console.error(`  FAIL ${name}: code=${e.code} message=${e.message} want fragment=${fragment}`);
    }
};
const near = (value, want) => Math.abs(value - want) < 1e-6;

// ---- list grouping / tabs --------------------------------------------------------------
check("list group limits", LIST_GROUP_LIMITS, { maxGroups: 10000, maxDomainTokens: 256, maxDomainDepth: 8, maxLabel: 4096, maxPath: 32, maxPathBytes: 2048 });
const stageField = { name: "stage_id", label: "Stage", kind: "selection", selection: [["won", "Won"], ["open", "Open"]] };
check("groupLabel selection", groupLabel(stageField, "won"), "Won");
check("groupLabel selection unset", groupLabel(stageField, false), "None");
throws("groupLabel unknown choice", () => groupLabel(stageField, "lost"), "server");
check("groupLabel boolean", [groupLabel({ name: "b", kind: "boolean" }, true), groupLabel({ name: "b", kind: "boolean" }, false)], ["Yes", "No"]);
check("groupLabel many2one", [groupLabel({ name: "p", kind: "many2one" }, [7, "Acme"]), groupLabel({ name: "p", kind: "many2one" }, [7, false])], ["Acme", "#7"]);
check("groupLabel integer", [groupLabel({ name: "n", kind: "integer" }, 5), groupLabel({ name: "n", kind: "integer" }, false)], ["5", "None"]);
check("groupLabel date", groupLabel({ name: "d", kind: "date" }, ["2026-01-05", "Jan"]), "Jan");
check("groupLabel char", [groupLabel({ name: "c", kind: "char" }, ""), groupLabel({ name: "c", kind: "char" }, "x")], ["None", "x"]);
throws("groupLabel date malformed", () => groupLabel({ name: "d", kind: "date" }, ["bad", "Jan"]), "server");
throws("groupLabel boolean wrong", () => groupLabel({ name: "b", kind: "boolean" }, "yes"), "server");
check("group row accessible name", groupRowAccessibleName({ label: "Won", count: 1 }), "Won, 1 record");
check("group row accessible name level", groupRowAccessibleName({ label: "Won", count: 3 }, 2), "Won, 3 records, level 2");
check("group row count text", groupRowCountText(4), "(4)");
check("group row toggle keys", [groupRowToggleKey("ArrowRight", false), groupRowToggleKey("ArrowRight", true), groupRowToggleKey("ArrowLeft", true), groupRowToggleKey("ArrowLeft", false)], [true, false, true, false]);
const encodedPath = encodePath([["stage_id", "won"]]);
check("path roundtrip", decodePath(encodedPath), [["stage_id", "won"]]);
throws("path rejects junk", () => decodePath("!!!"), "validation");
check("decode list state legacy", decodeListState(["stage_id"]), { v: 1, by: ["stage_id"], offset: 0, order: "", open: [] });
check("decode list state object", decodeListState({ v: 1, by: ["stage_id"], offset: 0, order: "", open: [] }), { v: 1, by: ["stage_id"], offset: 0, order: "", open: [] });
throws("decode list state bad version", () => decodeListState({ v: 2, by: [], offset: 0, order: "", open: [] }), "validation");
const groupAnswer = { groups: [{ stage_id: "won", __count: 2, __extra_domain: [["stage_id", "=", "won"]] }], length: 1 };
const decodedGroups = decodeGroups(groupAnswer, stageField);
check("decodeGroups key label count", [decodedGroups.groups[0].key, decodedGroups.groups[0].label, decodedGroups.groups[0].count, decodedGroups.length], ['"won"', "Won", 2, 1]);
check("decodeGroups no aggregates key", decodedGroups.groups[0].aggregates, undefined);
throws("decodeGroups unknown key", () => decodeGroups({ groups: [{ stage_id: "won", __count: 1, __extra_domain: [], extra: 1 }], length: 1 }, stageField), "server");
throws("decodeGroups duplicate", () => decodeGroups({ groups: [{ stage_id: "won", __count: 1, __extra_domain: [] }, { stage_id: "won", __count: 1, __extra_domain: [] }], length: 2 }, stageField), "server");
throws("decodeGroups count negative", () => decodeGroups({ groups: [{ stage_id: "won", __count: -1, __extra_domain: [] }], length: 1 }, stageField), "server");
const decodedAgg = decodeGroups({ groups: [{ stage_id: "won", __count: 2, __extra_domain: [], "amount:sum": 12.5 }], length: 1 }, stageField, 10, { spec: "stage_id", aggregates: [{ field: "amount", op: "sum", kind: "float" }] });
check("decodeGroups aggregates", decodedAgg.groups[0].aggregates, { "amount:sum": 12.5 });
check("validateSelectionTabField ok", validateSelectionTabField(stageField), undefined);
throws("validateSelectionTabField kind", () => validateSelectionTabField({ name: "x", kind: "char", selection: null }), "server");
const tabCounts = decodeSelectionCounts([{ stage_id: "won", __count: 2 }], stageField);
check("decodeSelectionCounts values", [tabCounts.total, tabCounts.unset, tabCounts.values.get("won"), tabCounts.values.get("open")], [2, 0, 2, 0]);
const tabUnset = decodeSelectionCounts([{ stage_id: false, __count: 1 }], stageField);
check("decodeSelectionCounts unset", [tabUnset.total, tabUnset.unset], [1, 1]);
throws("decodeSelectionCounts duplicate", () => decodeSelectionCounts([{ stage_id: "won", __count: 1 }, { stage_id: "won", __count: 1 }], stageField), "server");
throws("decodeSelectionCounts unknown value", () => decodeSelectionCounts([{ stage_id: "lost", __count: 1 }], stageField), "server");
const tabChoices = listTabChoices(stageField);
check("listTabChoices", tabChoices.map((choice) => [choice.token, choice.label]), [[undefined, "All"], ["value:won", "Won"], ["value:open", "Open"]]);
check("listTabRowDomain all", listTabRowDomain(stageField, undefined, [["a", "=", 1]]), [["a", "=", 1]]);
check("listTabRowDomain value", listTabRowDomain(stageField, "value:wo" + "n", [["a", "=", 1]]), [["a", "=", 1], ["stage_id", "=", "won"]]);
throws("listTabRowDomain invalid", () => listTabRowDomain(stageField, "bogus", []), "validation");
check("listTabKeyTarget move", [listTabKeyTarget("ArrowRight", [0, 1, 2], 1), listTabKeyTarget("ArrowLeft", [0, 1, 2], 0), listTabKeyTarget("Home", [0, 1, 2], 2), listTabKeyTarget("End", [0, 1, 2], 1), listTabKeyTarget("ArrowRight", [0, 1, 2], 9)], [2, 2, 0, 2, undefined]);
check("listTabVisibility", listTabVisibility(tabChoices, { values: new Map([["won", 0], ["open", 3]]) }, false), [false, true, false]);
const tabReconciled = reconcileListTabState(tabChoices, { values: new Map([["won", 0], ["open", 3]]) }, "value:won", false);
check("reconcileListTabState resets hidden", [tabReconciled.reset, tabReconciled.selected], [true, undefined]);
const tabKept = reconcileListTabState(tabChoices, { values: new Map([["won", 0], ["open", 3]]) }, "value:open", false);
check("reconcileListTabState keeps visible", [tabKept.reset, tabKept.selected], [false, "value:open"]);

// ---- list group model ---------------------------------------------------------------
const pageCalls = [];
const groupModel = new ListGroupModel({
    dimensions: [{ field: stageField, spec: "stage_id" }],
    limit: 100,
    aggregates: [],
    records: async (domain, from) => { pageCalls.push({ kind: "records", domain, from }); return { records: [{ id: 11 }], length: 1 }; },
    groups: async () => ({ groups: [], length: 0 }),
});
groupModel.adopt({ groups: [{ stage_id: "won", __count: 1, __extra_domain: [["stage_id", "=", "won"]] }], length: 1 });
check("group model adopt", [groupModel.roots.length, groupModel.roots[0].group.label, groupModel.roots[0].expanded, groupModel.opened()], [1, "Won", false, []]);
await groupModel.open(groupModel.roots[0]);
check("group model open calls records", pageCalls.map((call) => call.from), [0]);
check("group model open state", [groupModel.roots[0].expanded, groupModel.roots[0].total, groupModel.roots[0].records.length, groupModel.roots[0].busy, groupModel.opened().length], [true, 1, 1, false, 1]);
groupModel.close(groupModel.roots[0]);
check("group model close", [groupModel.roots[0].expanded, groupModel.roots[0].records.length, groupModel.opened()], [false, 0, []]);
groupModel.dispose();

// ---- pivot ----------------------------------------------------------------------------
check("pivot intervals", PIVOT_INTERVALS, ["day", "week", "month", "quarter", "year"]);
check("pivot max rows", [PIVOT_MAX_LEVELS, PIVOT_MAX_MEASURES], [6, 16]);
const paidField = { name: "paid", label: "Paid", kind: "boolean", selection: null, interval: null };
const dateField = { name: "date", label: "Date", kind: "date", selection: null, interval: null };
const countMeasure = COUNT;
const amountMeasure = { id: "amount", label: "Amount", spec: "amount:sum", kind: "float" };
const groupable = new Map([["stage_id", stageField], ["paid", paidField], ["date", dateField]]);
check("pivot specs", [specOf(stageField), specOf({ ...dateField, interval: "month" }), groupingKey(dateField), groupingKey({ ...dateField, interval: "week" })], ["stage_id", "date:month", "date:month", "date:week"]);
check("resolveSpec selection", resolveSpec("stage_id", groupable), { ...stageField, interval: null });
check("resolveSpec date default", resolveSpec("date", groupable).interval, "month");
check("resolveSpec date week", resolveSpec("date:week", groupable).interval, "week");
throws("resolveSpec bad interval", () => resolveSpec("date:fortnight", groupable), "validation");
throws("resolveSpec interval on text", () => resolveSpec("stage_id:month", groupable), "validation");
throws("resolveSpec unknown", () => resolveSpec("nope", groupable), "validation");
throws("resolveSpec non-string", () => resolveSpec(5, groupable), "validation");
const fieldsRaw = {
    stage_id: { string: "Stage", type: "selection", groupable: true, selection: [["won", "Won"], ["open", "Open"]] },
    paid: { string: "Paid", type: "boolean", groupable: true },
    amount: { string: "Amount", type: "float", groupable: false, aggregator: "sum" },
    note: { string: "Note", type: "char", groupable: true },
};
const decodedFields = decodePivotFields(fieldsRaw);
check("decodePivotFields groupable", [...decodedFields.groupable.keys()].sort(), ["note", "paid", "stage_id"]);
check("decodePivotFields measures", decodedFields.measures.map((m) => [m.id, m.spec, m.kind]), [["amount", "amount:sum", "float"]]);
throws("decodePivotFields bad shape", () => decodePivotFields({ x: { string: "X", type: "char" } }), "server");
const pivotNode = (name, kind, label, role, interval = null, selection = null) => ({ kind: "pivot_field", role, label, interval, field: { name, label, kind, selection } });
const pivotView = { type: "pivot", nodes: [{ kind: "pivot", displayQuantity: true, defaultOrder: "amount desc", disableLinking: false, children: [
    pivotNode("stage_id", "selection", "Stage", "row", null, [["won", "Won"]]),
    pivotNode("date", "date", "Date", "col", "month"),
    pivotNode("amount", "float", "Amount", "measure"),
] }], fields: [] };
const pivotConfig = readPivotView(pivotView, { groupable, measures: [amountMeasure] });
check("readPivotView rows cols", [pivotConfig.rows.map((f) => [f.name, f.interval]), pivotConfig.cols.map((f) => [f.name, f.interval])], [[["stage_id", null]], [["date", "month"]]]);
check("readPivotView measures", pivotConfig.measures.map((m) => m.id), ["__count", "amount"]);
check("readPivotView initial", pivotConfig.initial, ["__count", "amount"]);
check("readPivotView defaultOrder", pivotConfig.defaultOrder, { measure: "amount", desc: true });
throws("readPivotView wrong type", () => readPivotView({ type: "graph", nodes: [] }, { groupable, measures: [] }), "server");
const contextConfig = applyContext(pivotConfig, { pivot_measures: ["amount"], pivot_row_groupby: ["stage_id"], pivot_column_groupby: ["date:week"] });
check("applyContext rows", contextConfig.rows[0].name, "stage_id");
check("applyContext cols", contextConfig.cols[0].interval, "week");
check("applyContext measures", contextConfig.initial, ["amount"]);
throws("applyContext unknown measure", () => applyContext(pivotConfig, { pivot_measures: ["ghost"] }), "validation");
throws("applyContext duplicate measure", () => applyContext(pivotConfig, { pivot_measures: ["amount", "amount"] }), "validation");
throws("applyContext malformed", () => applyContext(pivotConfig, { pivot_row_groupby: "stage_id" }), "validation");

// ---- fake grouping read shared by PivotModel and GraphModel ---------------------------
const pivotRecords = [
    { stage_id: "won", paid: true, amount: 10 },
    { stage_id: "won", paid: false, amount: 5 },
    { stage_id: "open", paid: true, amount: 7 },
];
const groupFor = (specs, records, aggregates) => {
    if (!specs.length) {
        const row = { __extra_domain: [] };
        for (const spec of aggregates) {
            if (spec === "__count") row[spec] = records.length;
            else if (spec.endsWith(":sum")) row[spec] = records.reduce((sum, rec) => sum + (rec[spec.split(":")[0]] ?? 0), 0);
        }
        return [row];
    }
    const map = new Map();
    for (const rec of records) {
        const key = JSON.stringify(specs.map((spec) => rec[spec.split(":")[0]]));
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(rec);
    }
    return [...map.values()].map((group) => {
        const row = { __extra_domain: [] };
        for (const spec of specs) row[spec] = group[0][spec.split(":")[0]];
        for (const spec of aggregates) {
            if (spec === "__count") row[spec] = group.length;
            else if (spec.endsWith(":sum")) row[spec] = group.reduce((sum, rec) => sum + (rec[spec.split(":")[0]] ?? 0), 0);
        }
        return row;
    });
};
const groupingCall = async ({ groupingSets, aggregates }) =>
    groupingSets.map((specs) => groupFor(specs, pivotRecords, aggregates));

const pivotModelConfig = {
    rows: [resolveSpec("stage_id", groupable)], cols: [resolveSpec("paid", groupable)],
    measures: [COUNT, amountMeasure], initial: ["__count"], groupable,
    defaultOrder: null, disableLinking: false, items: [],
};
const pivotLimits = { maxGroups: 100, maxCells: 100, maxOpen: 20 };
let acceptedPivot = null;
const pivotModel = new PivotModel(pivotModelConfig, groupingCall, () => [], pivotLimits, undefined, (snap) => { acceptedPivot = snap; });
await pivotModel.load();
let pivotTable = pivotModel.table();
check("pivot table rows", pivotTable.rows.map((row) => row.label), ["Total", "Won", "Open"]);
check("pivot table leaves", pivotTable.leaves.map((path) => JSON.parse(path[0])), [true, false]);
check("pivot table total column", pivotTable.totalColumn, true);
const totalRow = pivotTable.rows[0], wonRow = pivotTable.rows.find((row) => row.label === "Won");
check("pivot cell total", pivotTable.cell([], [], COUNT), 3);
check("pivot cell row total", pivotTable.cell(wonRow.path, [], COUNT), 2);
check("pivot cell total col", pivotTable.cell([], pivotTable.leaves[0], COUNT), 2);
check("pivot cell cross", pivotTable.cell(wonRow.path, pivotTable.leaves[0], COUNT), 1);
check("pivot snapshot default layout", [acceptedPivot.layoutDefault, acceptedPivot.measuresDefault, acceptedPivot.sortDefault], [true, true, true]);
check("pivot snapshot params empty", snapshotParams(acceptedPivot), {});
const exported = pivotExportDocument(pivotModel, { model: "res.partner", title: "Partners" });
check("pivot export meta", [exported.model, exported.title, exported.headers.length, exported.rows.length], ["res.partner", "Partners", 3, 3]);
check("pivot export row labels", exported.rows.map((row) => [row.label, row.bold, row.indent]), [["Total", true, undefined], ["Won", undefined, 1], ["Open", undefined, 1]]);
check("pivot export total cells", exported.rows[0].cells.map((cell) => [cell.kind, cell.value, cell.bold]), [["integer", 2, true], ["integer", 1, true], ["integer", 3, true]]);

await pivotModel.collapse("row", []);
check("pivot collapse rows", pivotModel.table().rows.map((row) => row.label), ["Total"]);
await pivotModel.expand("row", [], pivotModelConfig.rows[0]);
check("pivot expand rows", pivotModel.table().rows.map((row) => row.label), ["Total", "Won", "Open"]);
check("pivot expanded cell", pivotModel.table().cell(wonRow.path, pivotTable.leaves[0], COUNT), 1);

await pivotModel.toggleMeasure("amount");
pivotTable = pivotModel.table();
check("pivot toggle measure active", pivotModel.active, ["__count", "amount"]);
check("pivot toggle measure cell", pivotTable.cell(wonRow.path, [], amountMeasure), 15);
check("pivot toggle measure total", pivotTable.cell([], [], amountMeasure), 22);
const measureParams = snapshotParams(pivotModel.snapshot());
check("pivot snapshot params measure", [measureParams.pivot_measures, measureParams.pivot_rows, measureParams.pivot_cols, measureParams.pivot_open, measureParams.pivot_sort], ["__count,amount", "stage_id", "paid", JSON.stringify({ r: [[]], c: [[]] }), undefined]);
const restoredPivot = paramsState(measureParams, pivotModelConfig);
check("pivot params state", [restoredPivot.rows.map(specOf), restoredPivot.cols.map(specOf), restoredPivot.active, restoredPivot.sort], [["stage_id"], ["paid"], ["__count", "amount"], null]);
check("pivot unknown measure toggle", await pivotModel.toggleMeasure("nope").then(() => "ok", (e) => e.code), "validation");

await pivotModel.sortBy("amount", ["true"]);
check("pivot sort asc", pivotModel.sort, { measure: "amount", path: ["true"], desc: false });
await pivotModel.sortBy("amount", ["true"]);
check("pivot sort desc", pivotModel.sort.desc, true);
await pivotModel.sortBy("amount", ["true"]);
check("pivot sort cleared", pivotModel.sort, null);
await pivotModel.sortBy("amount", ["true"]);
const sortParams = snapshotParams(pivotModel.snapshot());
check("pivot sort params", [sortParams.pivot_sort, sortParams.pivot_measures], ['["amount","asc",[true]]', "__count,amount"]);
check("pivot sort restored", paramsState(sortParams, pivotModelConfig).sort, { measure: "amount", desc: false, path: ["true"] });
await pivotModel.collapseAll();
check("pivot collapse all rows", pivotModel.table().rows.map((row) => row.label), ["Total"]);
await pivotModel.expandAll();
check("pivot expand all rows", pivotModel.table().rows.map((row) => row.label), ["Total", "Won", "Open"]);
pivotModel.dispose();

const pivotBad = new PivotModel(pivotModelConfig, groupingCall, () => [], { maxGroups: 1, maxCells: 100, maxOpen: 20 });
check("pivot group bound code", await pivotBad.load().then(() => "ok", (e) => e.code), "validation");
pivotBad.dispose();
throws("pivot repeated row grouping", () => new PivotModel({ ...pivotModelConfig, rows: [resolveSpec("stage_id", groupable), resolveSpec("stage_id", groupable)] }, groupingCall, () => [], pivotLimits), "validation");
throws("pivot too many levels", () => new PivotModel({ ...pivotModelConfig, rows: new Array(8).fill(resolveSpec("stage_id", groupable)) }, groupingCall, () => [], pivotLimits), "validation");

// ---- graph ----------------------------------------------------------------------------
check("graph constants", [GRAPH_MODES, GRAPH_MAX_GROUPINGS, GRAPH_PARAMS], [["bar", "line", "pie"], 2, ["graph_mode", "graph_measure", "graph_groupby", "graph_order", "graph_stacked", "graph_cumulated"]]);
check("graphGrouping stage", graphGrouping("stage_id", groupable).name, "stage_id");
check("graphGrouping date week", graphGrouping("date:week", groupable).interval, "week");
throws("graphGrouping unknown", () => graphGrouping("ghost", groupable), "validation");
const graphView = { type: "graph", nodes: [{ kind: "graph", mode: "bar", stacked: true, cumulated: false, order: null, disableLinking: false, children: [
    { kind: "graph_field", role: "row", label: "Stage", interval: null, field: stageField },
    { kind: "graph_field", role: "measure", label: "Amount", interval: null, field: { name: "amount", kind: "float", label: "Amount" } },
] }], fields: [] };
const graphConfig = readGraphView(graphView, { groupable, measures: [amountMeasure] });
check("readGraphView mode measure", [graphConfig.mode, graphConfig.measure, graphConfig.stacked], ["bar", "amount", true]);
check("readGraphView measures", graphConfig.measures.map((m) => m.id), ["__count", "amount"]);
check("readGraphView groupBy", graphConfig.groupBy.map((f) => [f.name, f.interval]), [["stage_id", null]]);
throws("readGraphView wrong type", () => readGraphView({ type: "pivot", nodes: [] }, { groupable, measures: [] }), "server");
throws("graphCheckState bad mode", () => graphCheckState({ ...graphArchState(graphConfig), mode: "radar" }, graphConfig), "validation");
throws("graphCheckState unknown measure", () => graphCheckState({ ...graphArchState(graphConfig), measure: "ghost" }, graphConfig), "validation");
throws("graphCheckState too many groupings", () => graphCheckState({ ...graphArchState(graphConfig), groupBy: [resolveSpec("stage_id", groupable), resolveSpec("paid", groupable), { ...resolveSpec("date", groupable), interval: "month" }] }, graphConfig), "validation");
throws("graphCheckState repeated grouping", () => graphCheckState({ ...graphArchState(graphConfig), groupBy: [resolveSpec("date:month", groupable), resolveSpec("date:month", groupable)] }, graphConfig), "validation");
const graphModel = new GraphModel(graphConfig, groupingCall, () => [], 50);
await graphModel.load();
let graphData = graphModel.data();
check("graph data labels", graphData.labels, ["Won", "Open"]);
check("graph data series", graphData.series.map((s) => [s.label, s.points.map((pt) => pt.value)]), [["Amount", [15, 7]]]);
check("graph data domain", graphData.series[0].points[0].domain, []);
check("graph data empty false", [graphData.empty, graphData.unavailable], [false, false]);
graphModel.setLocal({ order: "asc" });
check("graph data order asc", graphModel.data().labels, ["Open", "Won"]);
graphModel.setLocal({ mode: "line", cumulated: true, order: null });
check("graph data cumulated", graphModel.data().series[0].points.map((pt) => pt.value), [15, 22]);
graphModel.setLocal({ mode: "pie" });
check("graph slices", graphModel.data().slices.map((slice) => [slice.label, slice.value, slice.index]), [["Won", 15, 0], ["Open", 7, 1]]);
await graphModel.setMeasure("__count");
graphData = graphModel.data();
check("graph measure count", [graphData.measure.id, graphData.series[0].label, graphData.series[0].points.map((pt) => pt.value)], ["__count", "Count", [2, 1]]);
await graphModel.setGroupBy([]);
graphData = graphModel.data();
check("graph no grouping", [graphData.labels, graphData.series[0].points.map((pt) => pt.value)], [["Total"], [3]]);
await graphModel.setGroupBy(null);
check("graph restores config grouping", graphModel.data().labels, ["Won", "Open"]);
throws("graph setLocal invalid", () => graphModel.setLocal({ mode: "radar" }), "validation");
const failingGraph = new GraphModel(graphConfig, async () => { throw new ClientError("server", "boom"); }, () => [], 50);
check("graph failed load code", await failingGraph.load().then(() => "ok", (e) => e.code), "server");
check("graph failed unavailable", [failingGraph.data().empty, failingGraph.data().unavailable], [true, true]);
const graphState = { ...graphArchState(graphConfig), mode: "pie", order: "desc", stacked: false };
check("graphParams", graphParams(graphState, graphConfig), { graph_mode: "pie", graph_order: "desc", graph_stacked: "0" });
check("graphParamsState", graphParamsState({ graph_mode: "pie", graph_measure: "amount", graph_groupby: "stage_id", graph_order: "none", graph_stacked: "1", graph_cumulated: "1" }, graphConfig), { mode: "pie", stacked: true, cumulated: true, order: null, measure: "amount", groupBy: [resolveSpec("stage_id", groupable)] });
throws("graphParamsState bad mode", () => graphParamsState({ graph_mode: "radar" }, graphConfig), "validation");
throws("graphParamsState bad order", () => graphParamsState({ graph_order: "up" }, graphConfig), "validation");
throws("graphParamsState bad flag", () => graphParamsState({ graph_stacked: "2" }, graphConfig), "validation");

// ---- calendar -------------------------------------------------------------------------
check("calendar constants", [CALENDAR_SCALES, PALETTE_SIZE, CALENDAR_PARAMS], [["day", "week", "month", "year"], 11, ["calendar_scale", "calendar_date"]]);
const dateRoot = { kind: "calendar", children: [], dateStart: { name: "start", kind: "date" }, dateStop: null, allDay: null, color: { name: "color", kind: "integer" }, mode: "month", scales: ["month"], monthOverflow: false };
const timeRoot = { kind: "calendar", dateStart: { name: "start", kind: "datetime" }, dateStop: { name: "stop", kind: "datetime" }, allDay: { name: "all_day", kind: "boolean" }, color: { name: "color", kind: "integer" }, mode: "month", scales: ["month", "week"], monthOverflow: false };
const timedEvent = decodeEvent(timeRoot, { id: 5, start: "2026-01-05 09:00:00", stop: "2026-01-05 10:30:00", all_day: false, color: 3, display_name: "Meeting" }, "UTC");
check("decodeEvent timed", [timedEvent.title, timedEvent.allDay, timedEvent.start.toISOString(), timedEvent.end.toISOString(), timedEvent.color], ["Meeting", false, "2026-01-05T09:00:00.000Z", "2026-01-05T10:30:00.000Z", 3]);
const shortEvent = decodeEvent(timeRoot, { id: 6, start: "2026-01-05 09:00:00", stop: "2026-01-05 08:00:00" }, "UTC");
check("decodeEvent default duration", [shortEvent.title, shortEvent.end.toISOString()], ["#6", "2026-01-05T09:30:00.000Z"]);
const allDayEvent = decodeEvent(timeRoot, { id: 7, start: "2026-01-05 09:00:00", stop: "2026-01-06 08:00:00", all_day: true }, "UTC");
check("decodeEvent all day", [allDayEvent.allDay, allDayEvent.start.toISOString(), allDayEvent.end.toISOString()], [true, "2026-01-05T00:00:00.000Z", "2026-01-07T00:00:00.000Z"]);
const dateEvent = decodeEvent(dateRoot, { id: 1, start: "2026-01-05", color: { id: 3 } }, "UTC");
check("decodeEvent date", [dateEvent.allDay, dateEvent.start.toISOString(), dateEvent.end.toISOString(), dateEvent.color, dateEvent.title], [true, "2026-01-05T00:00:00.000Z", "2026-01-06T00:00:00.000Z", 3, "#1"]);
check("decodeEvent unscheduled", decodeEvent(dateRoot, { id: 1, start: false }, "UTC"), null);
throws("decodeEvent invalid date", () => decodeEvent(dateRoot, { id: 1, start: "2026-02-30" }, "UTC"), "server");
check("colorIndex", [colorIndex(0), colorIndex(-2), colorIndex(1), colorIndex(11), colorIndex(12), colorIndex({ id: 23 }), colorIndex(null)], [0, 0, 1, 11, 1, 1, 0]);
const dateRange = { start: new Date(Date.UTC(2026, 0, 5)), end: new Date(Date.UTC(2026, 0, 12)) };
check("rangeDomain date", rangeDomain(dateRoot, dateRange), [["start", "<=", "2026-01-11"], ["start", ">=", "2026-01-05"]]);
const timeRange = { start: new Date(Date.UTC(2026, 0, 5, 0, 0, 0)), end: new Date(Date.UTC(2026, 0, 5, 10, 0, 0)) };
check("rangeDomain datetime", rangeDomain(timeRoot, timeRange), ["&", ["start", "<=", "2026-01-05 09:59:59"], "|", ["stop", ">=", "2026-01-05 00:00:00"], "&", ["stop", "=", false], ["start", ">=", "2026-01-05 00:00:00"]]);
check("calendarFilterKey unset", calendarFilterKey(stageField, false), { key: "false", label: "Not set" });
check("calendarFilterKey selection", calendarFilterKey(stageField, "won"), { key: "won", label: "Won" });
check("calendarFilterKey many2one", calendarFilterKey({ name: "p", kind: "many2one" }, { id: 3, display_name: "Acme" }), { key: "3", label: "Acme" });
const calendarView = { type: "calendar", nodes: [dateRoot], fields: [stageField] };
const readCalendar = readCalendarView(calendarView);
check("readCalendarView", [readCalendar.root === dateRoot, readCalendar.fields.length, readCalendar.readFields], [true, 0, [stageField]]);
throws("readCalendarView wrong type", () => readCalendarView({ type: "kanban", nodes: [], fields: [] }), "server");
const calendarRecords = [
    { id: 1, start: "2026-01-05 09:00:00", stop: "2026-01-05 10:00:00", all_day: false, color: 3, stage_id: "won", display_name: "One" },
    { id: 2, start: "2026-01-20 09:00:00", stop: "2026-01-20 10:00:00", all_day: false, color: 0, stage_id: "open", display_name: "Two" },
];
let lastCalendarRequest = null;
const calendarConfig = { root: timeRoot, fields: [{ field: stageField, label: "Stage", filters: true }], readFields: [stageField] };
const calendarModel = new CalendarModel(calendarConfig, async (request) => { lastCalendarRequest = request; return { records: calendarRecords }; }, () => [["a", "=", 1]], { maxEvents: 10 }, "UTC", { scale: "month", date: new Date(Date.UTC(2026, 0, 5)) });
await calendarModel.load();
check("calendar load events", calendarModel.events.map((event) => event.id), [1, 2]);
check("calendar read request", [lastCalendarRequest.limit, lastCalendarRequest.searchDomain, lastCalendarRequest.domain[0]], [11, [["a", "=", 1]], ["a", "=", 1]]);
check("calendar sections", calendarModel.sections[0].values.map((value) => [value.key, value.label, value.active]), [["open", "Open", true], ["won", "Won", true]]);
check("calendar visible all", calendarModel.visible().map((event) => event.id), [1, 2]);
calendarModel.toggle("stage_id", "won");
check("calendar toggle hides", [calendarModel.visible().map((event) => event.id), calendarModel.sections[0].values.find((v) => v.key === "won").active], [[2], false]);
calendarModel.toggle("stage_id", "won");
calendarModel.toggleAll("stage_id");
check("calendar toggleAll off", calendarModel.visible().length, 0);
calendarModel.toggleAll("stage_id");
check("calendar toggleAll on", calendarModel.visible().length, 2);
await calendarModel.go({ scale: "week", date: new Date(Date.UTC(2026, 0, 14)) });
check("calendar go", [calendarModel.state.scale, calendarModel.state.date.toISOString()], ["week", "2026-01-14T00:00:00.000Z"]);
check("calendar go invalid scale", await calendarModel.go({ scale: "day" }).then(() => "ok", (e) => e.code), "validation");
throws("calendar toggleAll unknown section", () => calendarModel.toggleAll("nope"), "validation");
const boundCalendar = new CalendarModel(calendarConfig, async () => ({ records: calendarRecords }), () => [], { maxEvents: 1 }, "UTC", { scale: "month", date: new Date(Date.UTC(2026, 0, 5)) });
check("calendar event bound", await boundCalendar.load().then(() => "ok", (e) => e.code), "validation");
check("calendar bound clears events", boundCalendar.events, []);
check("stateFromParams defaults", stateFromParams({}, { mode: "month", scales: ["month", "week"] }, "UTC", new Date(Date.UTC(2026, 2, 15, 12))), { scale: "month", date: new Date(Date.UTC(2026, 2, 15)) });
check("stateFromParams explicit", stateFromParams({ calendar_scale: "week", calendar_date: "2026-02-01" }, { mode: "month", scales: ["month", "week"] }, "UTC"), { scale: "week", date: new Date(Date.UTC(2026, 1, 1)) });
throws("stateFromParams bad scale", () => stateFromParams({ calendar_scale: "day" }, { mode: "month", scales: ["month"] }, "UTC"), "validation");
throws("stateFromParams bad date", () => stateFromParams({ calendar_date: "2026-02-30" }, { mode: "month", scales: ["month"] }, "UTC"), "validation");
check("paramsFromState", paramsFromState({ scale: "week", date: new Date(Date.UTC(2026, 1, 1)) }), { calendar_scale: "week", calendar_date: "2026-02-01" });
const day = new Date(Date.UTC(2026, 0, 5));
const dayEvents = [
    { id: 1, title: "A", start: new Date(Date.UTC(2026, 0, 5, 9, 0)), end: new Date(Date.UTC(2026, 0, 5, 10, 0)), allDay: false, color: 0, record: {} },
    { id: 2, title: "B", start: new Date(Date.UTC(2026, 0, 5, 9, 30)), end: new Date(Date.UTC(2026, 0, 5, 11, 0)), allDay: false, color: 0, record: {} },
    { id: 3, title: "C", start: new Date(Date.UTC(2026, 0, 5, 10, 30)), end: new Date(Date.UTC(2026, 0, 5, 12, 0)), allDay: false, color: 0, record: {} },
    { id: 4, title: "D", start: new Date(Date.UTC(2026, 0, 5)), end: new Date(Date.UTC(2026, 0, 6)), allDay: true, color: 0, record: {} },
];
check("eventsOn order", eventsOn(dayEvents, day).map((event) => event.id), [4, 1, 2, 3]);
const placed = layoutDay(dayEvents, day);
check("layoutDay positions", placed.map((item) => [item.event.id, item.top, item.height, item.column, item.columns]), [[1, 540, 60, 0, 2], [2, 570, 90, 1, 2], [3, 630, 90, 0, 2]]);

// ---- gantt ----------------------------------------------------------------------------
check("gantt scales and page", [GANTT_SCALES, GANTT_PAGE_SIZE, GANTT_MAX_BARS], [["day", "week", "month", "quarter"], 25, 1000]);
check("ganttGroupValue", [ganttGroupValue({ name: "g", kind: "many2one" }, false), ganttGroupValue({ name: "g", kind: "many2one" }, [5, "Acme"]), ganttGroupValue({ name: "g", kind: "many2one" }, { id: 7 }), ganttGroupValue({ name: "g", kind: "many2one" }, 9), ganttGroupValue({ name: "g", kind: "selection" }, "open")], [false, 5, 7, 9, "open"]);
throws("ganttGroupValue zero id", () => ganttGroupValue({ name: "g", kind: "many2one" }, 0), "server");
throws("ganttGroupValue non-text", () => ganttGroupValue({ name: "g", kind: "selection" }, 5), "server");
check("ganttPalette", [ganttPalette(false), ganttPalette("a"), ganttPalette("ab")], [0, 10, 4]);
const ganttRootDate = { kind: "gantt", dateStart: { name: "start", kind: "date" }, dateStop: { name: "stop", kind: "date" }, labelField: { name: "name" }, groupBy: { name: "stage", kind: "selection" }, color: { name: "priority", kind: "selection" }, scales: ["day", "week", "month", "quarter"], defaultScale: "month" };
const ganttBarDate = ganttBar(ganttRootDate, { id: 3, start: "2026-01-05", stop: "2026-01-07", name: "Build", stage: "open", priority: "high" }, "UTC");
check("ganttBar date", [ganttBarDate.id, ganttBarDate.title, ganttBarDate.start.toISOString(), ganttBarDate.end.toISOString(), ganttBarDate.lane, ganttBarDate.color], [3, "Build", "2026-01-05T00:00:00.000Z", "2026-01-08T00:00:00.000Z", '"open"', ganttPalette("high")]);
throws("ganttBar bad duration", () => ganttBar(ganttRootDate, { id: 3, start: "2026-01-05", stop: "2026-01-04", name: "Build", stage: "open", priority: "high" }, "UTC"), "server");
throws("ganttBar bad date", () => ganttBar(ganttRootDate, { id: 3, start: "2026-02-30", stop: "2026-03-02", name: "Build", stage: "open", priority: "high" }, "UTC"), "server");
const ganttRootTime = { kind: "gantt", dateStart: { name: "start", kind: "datetime" }, dateStop: { name: "stop", kind: "datetime" }, labelField: null, groupBy: null, color: null, scales: ["day"], defaultScale: "day" };
const ganttBarTime = ganttBar(ganttRootTime, { id: 4, start: "2026-01-05 09:00:00.500", stop: "2026-01-05 10:30:00", display_name: "Call" }, "UTC");
check("ganttBar datetime", [ganttBarTime.title, ganttBarTime.start.toISOString(), ganttBarTime.end.toISOString(), ganttBarTime.lane, ganttBarTime.color], ["Call", "2026-01-05T09:00:00.500Z", "2026-01-05T10:30:00.000Z", "4", 0]);
throws("ganttBar missing title", () => ganttBar(ganttRootTime, { id: 4, start: "2026-01-05 09:00:00", stop: "2026-01-05 10:30:00" }, "UTC"), "server");

const ganttDay = { start: new Date(Date.UTC(2026, 0, 5)), end: new Date(Date.UTC(2026, 0, 6)) };
const ganttBars = [
    { id: 1, start: new Date(Date.UTC(2026, 0, 4, 12)), end: new Date(Date.UTC(2026, 0, 5, 6)) },
    { id: 2, start: new Date(Date.UTC(2026, 0, 5, 1)), end: new Date(Date.UTC(2026, 0, 5, 5)) },
    { id: 3, start: new Date(Date.UTC(2026, 0, 5, 5)), end: new Date(Date.UTC(2026, 0, 5, 7)) },
    { id: 4, start: new Date(Date.UTC(2026, 0, 6)), end: new Date(Date.UTC(2026, 0, 6, 5)) },
];
const placedBars = placeBars(ganttBars, ganttDay);
check("placeBars order and tracks", placedBars.map((item) => [item.bar.id, item.track]), [[1, 0], [2, 1], [3, 1]]);
check("placeBars clipping", [placedBars[0].left, placedBars[0].width, near(placedBars[1].left, 100 / 24), near(placedBars[1].width, 400 / 24)], [0, 25, true, true]);
const ganttMonth = { start: new Date(Date.UTC(2026, 0, 1)), end: new Date(Date.UTC(2026, 1, 1)) };
const displayBar = (id, start, end) => ({ id, start: new Date(start), end: new Date(end) });
const monthBar = placeDisplayBars([displayBar(1, Date.UTC(2026, 0, 5), Date.UTC(2026, 0,6))], ganttMonth, "month")[0];
check("placeDisplayBars month day", [near(monthBar.left, 400 / 31), near(monthBar.width, 100 / 31), monthBar.tier, monthBar.clippedStart, monthBar.clippedEnd, monthBar.track], [true, true, "compact", false, false, 0]);
const spanningBar = placeDisplayBars([displayBar(2, Date.UTC(2025, 11, 20), Date.UTC(2026, 0, 10))], ganttMonth, "month")[0];
check("placeDisplayBars clipped start", [spanningBar.left, near(spanningBar.width, 900 / 31), spanningBar.tier, spanningBar.clippedStart, spanningBar.clippedEnd], [0, true, "full", true, false]);
const trailingBar = placeDisplayBars([displayBar(3, Date.UTC(2026, 0, 20), Date.UTC(2026, 2, 1))], ganttMonth, "month")[0];
check("placeDisplayBars clipped end", [near(trailingBar.left, 1900 / 31), near(trailingBar.width, 1200 / 31), trailingBar.clippedStart, trailingBar.clippedEnd], [true, true, false, true]);
check("placeDisplayBars short day bar widens", placeDisplayBars([displayBar(4, Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 1, 0, 10))], ganttMonth, "day").map((item) => [near(item.left, 0), near(item.width, 4.8), item.tier]), [[true, true, "compact"]]);
check("placeDisplayBars zero range", placeDisplayBars([], { start: new Date(0), end: new Date(0) }, "day"), []);
const monthTicks = ganttTicks(ganttMonth, "month", new Date(Date.UTC(2026, 0, 5, 12)));
check("ganttTicks month count", [monthTicks.ticks.length, monthTicks.nowPct, near(monthTicks.ticks[0].width, 100 / 31)], [31, null, true]);
check("ganttTicks month weekends", [monthTicks.ticks[2].weekend, monthTicks.ticks[4].weekend, monthTicks.ticks[4].today, monthTicks.ticks[3].today], [true, false, true, false]);
const dayTicks = ganttTicks(ganttDay, "day", new Date(Date.UTC(2026, 0, 5, 6)));
check("ganttTicks day", [dayTicks.ticks.length, dayTicks.nowPct, dayTicks.ticks[3].today, dayTicks.ticks[0].today, dayTicks.ticks[3].weekend], [12, 25, false, false, false]);
const quarterRange = { start: new Date(Date.UTC(2026, 0, 1)), end: new Date(Date.UTC(2026, 0, 29)) };
const quarterTicks = ganttTicks(quarterRange, "quarter", new Date(Date.UTC(2026, 0, 10)));
check("ganttTicks quarter", [quarterTicks.ticks.length, near(quarterTicks.ticks[1].width, 25), quarterTicks.ticks[1].today, quarterTicks.ticks[0].today, near(quarterTicks.nowPct, 900 / 28)], [4, true, true, false, true]);
const noNowTicks = ganttTicks(monthTicks.ticks ? ganttMonth : ganttMonth, "month", null);
check("ganttTicks null now", [noNowTicks.nowPct, noNowTicks.ticks.every((tick) => tick.today === false)], [null, true]);
check("gantt state defaults", ganttStateFromInitial({ defaultScale: "month" }, {}, new Date(Date.UTC(2026, 0, 15, 10))), { date: "2026-01-15", scale: "month", query: "", offset: 0 });
check("gantt state restored", ganttStateFromInitial({ defaultScale: "month" }, { date: "2026-02-03", scale: "week", query: "  hi  ", offset: 25 }), { date: "2026-02-03", scale: "week", query: "  hi  ", offset: 25 });
check("gantt state invalid restored", ganttStateFromInitial({ defaultScale: "month" }, { date: "2026-13-01", scale: "year", query: 5, offset: -1 }, new Date(Date.UTC(2026, 0, 15))), { date: "2026-01-15", scale: "month", query: "", offset: 0 });
check("gantt paging", [ganttPrevOffset(0), ganttPrevOffset(50), ganttNextOffset(25), ganttPageNumber(0), ganttPageNumber(25), ganttPageNumber(49), ganttPageNumber(50)], [0, 25, 50, 1, 2, 2, 3]);

// ---- kanban ---------------------------------------------------------------------------
const kanbanView = { type: "kanban", nodes: [{ kind: "kanban", children: [{ kind: "kanban_card", children: [
    { kind: "field", field: { name: "name", kind: "char", invisible: false } },
    { kind: "kanban_section", region: "aside", children: [{ kind: "field", field: { name: "avatar", kind: "char", invisible: false } }] },
    { kind: "field", field: { name: "color", kind: "integer", invisible: true } },
    { kind: "kanban_section", region: "footer", children: [{ kind: "field", field: { name: "email", kind: "char", invisible: false } }] },
    { kind: "kanban_section", region: "main", children: [{ kind: "field", field: { name: "phone", kind: "char", invisible: false } }, { kind: "field", field: { name: "hidden", kind: "char", invisible: true } }] },
] }] }] };
check("kanbanRoot", kanbanRoot(kanbanView).kind, "kanban");
throws("kanbanRoot wrong type", () => kanbanRoot({ type: "list", nodes: [] }), "server");
const kanbanCardLayout = kanbanLayout(kanbanView);
check("kanbanLayout regions", [kanbanCardLayout.title.name, kanbanCardLayout.lines.map((f) => f.name), kanbanCardLayout.aside.name, kanbanCardLayout.footer.map((f) => f.name), kanbanCardLayout.accent.name], ["name", ["phone"], "avatar", ["email"], "color"]);
check("kanbanLayout no widgets", kanbanCardLayout.widgets, []);
const widgetKanbanView = { type: "kanban", nodes: [{ kind: "kanban", children: [{ kind: "kanban_card", children: [
    { kind: "field", field: { name: "name", kind: "char", invisible: false } },
    { kind: "widget", widget: "web_ribbon", widgetInfo: { name: "web_ribbon" } },
    { kind: "kanban_section", region: "aside", children: [{ kind: "widget", widget: "week_days", widgetInfo: { name: "week_days" } }] },
    { kind: "kanban_section", region: "footer", children: [{ kind: "field", field: { name: "email", kind: "char", invisible: false } }, { kind: "widget", widget: "documentation_link", widgetInfo: { name: "documentation_link" } }] },
] }] }] };
const layoutWithWidgets = kanbanLayout(widgetKanbanView);
check("kanbanLayout widgets", [layoutWithWidgets.widgets.map((w) => w.widget), layoutWithWidgets.title.name, layoutWithWidgets.aside, layoutWithWidgets.footer.map((f) => f.name), layoutWithWidgets.lines], [["web_ribbon", "week_days", "documentation_link"], "name", undefined, ["email"], []]);
throws("kanbanLayout no card", () => kanbanLayout({ type: "kanban", nodes: [{ kind: "kanban", children: [] }] }), "server");
const groupedKanbanView = { type: "kanban", nodes: [{ kind: "kanban", children: [], defaultGroupBy: { name: "stage_id" } }] };
const plainKanbanView = { type: "kanban", nodes: [{ kind: "kanban", children: [] }] };
check("kanbanGroupField", [
    kanbanGroupField(groupedKanbanView), kanbanGroupField(plainKanbanView),
    kanbanGroupField(plainKanbanView, { params: { group_by: "state" } }),
    kanbanGroupField(groupedKanbanView, { params: { group_by: "state,partner_id" } }),
    kanbanGroupField(groupedKanbanView, { params: { group_by: ["state", "partner_id"] } }),
    kanbanGroupField(plainKanbanView, { params: { group_by: ["", "state"] } }),
    kanbanGroupField(plainKanbanView, { params: {} }),
    kanbanGroupField(null),
], ["stage_id", "", "state", "state", "state", "state", "", ""]);
check("kanbanGroupField field availability", [
    kanbanGroupField(groupedKanbanView, { hasField: () => false }),
    kanbanGroupField(groupedKanbanView, { hasField: (name) => name === "stage_id" }),
    kanbanGroupField(plainKanbanView, { params: { group_by: "state" }, hasField: () => false }),
    kanbanGroupField(groupedKanbanView, { fields: ["name"] }),
    kanbanGroupField(groupedKanbanView, { fields: ["stage_id"] }),
    kanbanGrouped(groupedKanbanView), kanbanGrouped(plainKanbanView),
    kanbanGrouped(plainKanbanView, { params: { group_by: "state" } }),
], ["", "stage_id", "", "", "stage_id", true, false, true]);
check("initials", [initials("Café Crème"), initials("  john   doe "), initials("Cher"), initials(["img", "Ada Lovelace"]), initials(42)], ["CC", "JD", "C", "AL", ""]);
check("kanbanCardId", [kanbanCardId({ id: 5 }), kanbanCardId({ id: 0 })], [5, 0]);
throws("kanbanCardId missing", () => kanbanCardId({}), "server");
check("kanbanIsEmptyValue", [kanbanIsEmptyValue(false), kanbanIsEmptyValue(null), kanbanIsEmptyValue(undefined), kanbanIsEmptyValue(""), kanbanIsEmptyValue([]), kanbanIsEmptyValue(0), kanbanIsEmptyValue("x"), kanbanIsEmptyValue([1])], [true, true, true, true, true, false, false, false]);
check("kanbanAccentClass", [kanbanAccentClass({ color: 13 }, { name: "color" }), kanbanAccentClass({ color: 0 }, { name: "color" }), kanbanAccentClass({}, { name: "color" }), kanbanAccentClass({ color: -3 }, { name: "color" })], [" kanban-card-accent-1", "", "", ""]);
check("kanbanCardLineIcon", [kanbanCardLineIcon({ widget: "email" }), kanbanCardLineIcon({ widget: "phone" }), kanbanCardLineIcon({ kind: "date" }), kanbanCardLineIcon({ kind: "datetime" }), kanbanCardLineIcon({ kind: "char" })], ["mail", "phone", "calendar", "calendar", undefined]);
check("kanbanTileTone", [kanbanTileTone("a"), kanbanTileTone("a")], [10, 10]);
const kanbanCards = [
    { id: 1, offsetTop: 0, offsetLeft: 0 }, { id: 2, offsetTop: 0, offsetLeft: 100 },
    { id: 3, offsetTop: 100, offsetLeft: 0 }, { id: 4, offsetTop: 100, offsetLeft: 100 },
];
check("kanbanFocusMove", [kanbanFocusMove(kanbanCards, 0, "ArrowRight"), kanbanFocusMove(kanbanCards, 0, "ArrowLeft"), kanbanFocusMove(kanbanCards, 0, "Home"), kanbanFocusMove(kanbanCards, 0, "End"), kanbanFocusMove(kanbanCards, 0, "ArrowDown"), kanbanFocusMove(kanbanCards, 1, "ArrowDown"), kanbanFocusMove(kanbanCards, 2, "ArrowUp")], [1, -1, 0, 3, 2, 3, 0]);
check("kanbanFocusTarget", [kanbanFocusTarget(kanbanCards, 0, "ArrowUp").id, kanbanFocusTarget(kanbanCards, 0, "ArrowLeft").id, kanbanFocusTarget([], 0, "Home"), kanbanFocusTarget(kanbanCards, 9, "End").id], [1, 1, undefined, 4]);
const boardLists = [[{ id: 1 }, { id: 2 }], [], [{ id: 3 }]];
const card1 = boardLists[0][0], card2 = boardLists[0][1], card3 = boardLists[2][0];
const boardTarget = (card, key) => kanbanBoardFocusTarget(boardLists, card, key)?.id;
check("kanbanBoardFocusTarget vertical", [boardTarget(card2, "ArrowUp"), boardTarget(card1, "ArrowDown"), boardTarget(card2, "ArrowDown"), boardTarget(card1, "End")], [1, 2, undefined, 2]);
check("kanbanBoardFocusTarget horizontal", [boardTarget(card1, "ArrowRight"), boardTarget(card3, "ArrowLeft"), boardTarget(card1, "ArrowLeft"), boardTarget(card1, "Home")], [3, 1, undefined, 1]);
const kanbanRaw = { groups: [
    { stage_id: "open", __count: 2, __extra_domain: [], "amount:sum": 5, __records: [{ id: 1 }, { id: 2 }] },
    { stage_id: false, __count: 1, __extra_domain: [], "amount:sum": 0 },
    { stage_id: "won", __count: 1, __extra_domain: [], "amount:sum": 7, __records: [{ id: 3 }] },
], length: 3 };
const kanbanDecoded = decodeKanbanGroups(kanbanRaw, stageField, "stage_id", 10, 2, { field: "amount", op: "sum", kind: "float" });
check("decodeKanbanGroups columns order", kanbanDecoded.columns.map((column) => [column.value, column.label, column.count, column.sum]), [[false, "None", 1, 0], ["open", "Open", 2, 5], ["won", "Won", 1, 7]]);
check("decodeKanbanGroups records", [kanbanDecoded.columns[1].records.map((r) => r.id), "records" in kanbanDecoded.columns[0], kanbanDecoded.length], [[1, 2], false, 3]);
throws("decodeKanbanGroups too many records", () => decodeKanbanGroups({ groups: [{ stage_id: "won", __count: 1, __extra_domain: [], __records: [{ id: 1 }, { id: 2 }] }], length: 1 }, stageField, "stage_id", 10, 5), "server");
throws("decodeKanbanGroups duplicate card ids", () => decodeKanbanGroups({ groups: [{ stage_id: "won", __count: 2, __extra_domain: [], __records: [{ id: 1 }, { id: 1 }] }], length: 1 }, stageField, "stage_id", 10, 5), "server");
check("kanbanOpeningInfo", kanbanOpeningInfo({ folded: ["a"], opened: ["b"] }, 2, new Map([["b", 5], ["c", 4], ["d", 1]])), [
    { value: "a", folded: true },
    { value: "b", folded: false, limit: 5, offset: 0 },
    { value: "c", folded: false, limit: 4, offset: 0 },
]);
check("kanbanOpeningInfo empty", kanbanOpeningInfo(undefined, 2), undefined);
check("kanban column texts", [kanbanColumnRecordsText(1), kanbanColumnRecordsText(22), kanbanColumnAriaLabel({ label: "Won", count: 2 })], ["1 record", "22 records", "Won, 2 records"]);
check("kanbanColumnStatus error", kanbanColumnStatus({ count: 2, records: [{ id: 1 }], error: "oops" }, 5), { kind: "error", left: 1, message: "oops" });
check("kanbanColumnStatus bound", kanbanColumnStatus({ count: 5, records: [{ id: 1 }] }, 1), { kind: "bound", left: 4, message: "Showing the first 1 of 5 records. Narrow the search to see the others." });
check("kanbanColumnStatus loading", kanbanColumnStatus({ count: 3, records: [], busy: true }, 5), { kind: "loading", left: 3, message: "Loading records" });
check("kanbanColumnStatus loadMore", kanbanColumnStatus({ count: 3, records: [{ id: 1 }] }, 5), { kind: "loadMore", left: 2, label: "Load more (2 left)" });
check("kanbanColumnStatus empty", kanbanColumnStatus({ count: 0, records: [] }, 5), { kind: "empty", left: 0, message: "No records" });
check("kanbanColumnStatus none", kanbanColumnStatus({ count: 1, records: [{ id: 1 }] }, 5), { kind: "none", left: 0 });
const scoped = expandScopedColumns("stage_id", [{ id: 1, display_name: "New" }, { id: 2, display_name: "Won" }], [{ key: "1", value: 1, label: "Old", count: 3, domain: [["stage_id", "=", 1]], sum: 4 }], [2]);
check("expandScopedColumns merged", [scoped[0].label, scoped[0].count, scoped[0].sum, "records" in scoped[0]], ["New", 3, 4, false]);
check("expandScopedColumns added folded", [scoped[1].key, scoped[1].value, scoped[1].label, scoped[1].count, scoped[1].domain, scoped[1].sum, "records" in scoped[1]], ['2', 2, "Won", 0, [["stage_id", "=", 2]], 0, false]);
const scopedOpen = expandScopedColumns("stage_id", [{ id: 1, display_name: "New" }], [], []);
check("expandScopedColumns added open", scopedOpen.map((column) => [column.key, column.records]), [['1', []]]);
throws("expandScopedColumns stale populated", () => expandScopedColumns("stage_id", [{ id: 1, display_name: "New" }], [{ key: "9", value: 9, label: "Old", count: 1, domain: [] }], []), "server");
const progressConfig = kanbanProgressConfig(null, {
    progressAttributes: {
        fieldName: "activity_state",
        colors: { planned: "success", today: "warning", overdue: "danger" },
        sumField: { name: "expected_revenue" },
        recurring_revenue_sum_field: { name: "recurring_revenue_monthly" },
        help: "Activity state",
    },
});
check("kanbanProgressConfig archInfo", progressConfig, {
    fieldName: "activity_state",
    colors: { planned: "success", today: "warning", overdue: "danger" },
    sumFields: ["expected_revenue", "recurring_revenue_monthly"],
    help: "Activity state",
});
check("kanbanProgressConfig meta fallback", kanbanProgressConfig({
    kind: "kanban",
    children: [{ kind: "kanban_progressbar", field: { name: "state" }, colors: [{ value: "draft", tone: "info" }], sumField: { name: "amount" }, help: null }],
}, null), { fieldName: "state", colors: { draft: "info" }, sumFields: ["amount"], help: "" });
check("kanbanProgressConfig archInfo wins meta", kanbanProgressConfig({
    kind: "kanban",
    children: [{ kind: "kanban_progressbar", field: { name: "state" }, colors: [], help: "" }],
}, { progressAttributes: { fieldName: "kanban_state", colors: { normal: "muted" } } }).fieldName, "kanban_state");
check("kanbanProgressConfig missing and hostile", [
    kanbanProgressConfig(null, null), kanbanProgressConfig(null, { progressAttributes: { fieldName: 7 } }),
    kanbanProgressConfig(null, { progressAttributes: { fieldName: "state", colors: { ok: "bad tone!", ["x".repeat(80)]: "info" } } }),
], [null, null, { fieldName: "state", colors: {}, sumFields: [], help: "" }]);
check("kanbanProgressColors", kanbanProgressColors({ a: "success", b: "nope nope", c: 3 }), { a: "success" });
const progressBars = kanbanProgressBars(progressConfig, [
    { activity_state: "planned", expected_revenue: 10.5, recurring_revenue_monthly: 2 },
    { activity_state: "planned", expected_revenue: 4.5, recurring_revenue_monthly: 3 },
    { activity_state: "overdue", expected_revenue: 5, recurring_revenue_monthly: false },
    { activity_state: false, expected_revenue: false, recurring_revenue_monthly: 1 },
]);
check("kanbanProgressBars counts", progressBars.bars, [
    { value: "planned", tone: "success", count: 2, percent: 50 },
    { value: "overdue", tone: "danger", count: 1, percent: 25 },
    { value: "none", tone: "muted", count: 1, percent: 25 },
]);
check("kanbanProgressBars sums", progressBars.sums, [
    { name: "expected_revenue", value: 20 },
    { name: "recurring_revenue_monthly", value: 6 },
]);
check("kanbanProgressBars empty and hostile", [
    kanbanProgressBars(progressConfig, []).bars, kanbanProgressBars(null, []),
    kanbanProgressBars(progressConfig, [null, 7, [1], { activity_state: "planned" }]).bars[0].count,
], [[], null, 1]);

const sampleGraph = JSON.stringify([{
    key: "Sample data", picking_type_id: null,
    values: [
        { label: "Before", type: "sample", value: 0 },
        { label: "Today", type: "present", value: 4 },
    ],
}]);
const sampleNext = kanbanSampleGraphValue(sampleGraph);
const sampleParsed = JSON.parse(sampleNext);
check("kanbanSampleGraphValue sample", [
    sampleParsed[0].key, sampleParsed[0].picking_type_id,
    sampleParsed[0].values[0].type, sampleParsed[0].values[0].label,
    Number.isInteger(sampleParsed[0].values[0].value) && sampleParsed[0].values[0].value >= 1 && sampleParsed[0].values[0].value <= 9,
    sampleParsed[0].values[1], sampleGraph.includes('"value":0'), sampleNext.includes('"value":0'),
], ["Sample data", null, "sample", "Before", true, { label: "Today", type: "present", value: 4 }, true, false]);
check("kanbanSampleGraphValue passthrough", [
    kanbanSampleGraphValue("not json sample"), kanbanSampleGraphValue('{"sample": true}'),
    kanbanSampleGraphValue('[{"key": "Real", "values": [{"type": "past", "value": 3}]}]'),
    kanbanSampleGraphValue(""), kanbanSampleGraphValue(null), kanbanSampleGraphValue(7),
], ["not json sample", '{"sample": true}', '[{"key": "Real", "values": [{"type": "past", "value": 3}]}]', "", null, 7]);

// ---- kanban embedded QWeb <templates> -------------------------------------------------
const qwebFieldList = [
    { name: "name", kind: "char" }, { name: "state", kind: "selection", selection: [["draft", "Draft"], ["done", "Done"]] },
    { name: "partner_id", kind: "many2one" }, { name: "active", kind: "boolean" },
    { name: "amount", kind: "float" }, { name: "tag_ids", kind: "many2many" },
];
const qwebScope = qwebKanbanScope({
    id: 9, name: "Alpha", state: "draft", partner_id: [3, "Partner"], active: true,
    amount: 12.5, tag_ids: [[1, "A"], [2, "B"]], missing: false,
}, qwebFieldList, { editable: true, deletable: false, context: { lang: "en_US" }, selectionMode: false });
check("qweb record scope raw and display", [
    qwebScope.record.name.raw_value, qwebScope.record.name.value,
    qwebScope.record.state.raw_value, qwebScope.record.state.value,
    qwebScope.record.partner_id.raw_value, qwebScope.record.partner_id.value,
    qwebScope.record.tag_ids.value, qwebScope.record.missing.raw_value,
    qwebScope.id, qwebScope.context.lang, qwebScope.selection_mode,
    qwebScope.widget.editable, qwebScope.widget.deletable,
    qwebFieldDisplay({ kind: "many2one" }, false), qwebFieldDisplay({ kind: "selection", selection: [["a", "A"]] }, "a"),
], ["Alpha", "Alpha", "draft", "Draft", [3, "Partner"], "Partner", "A, B", false, 9, "en_US", false, true, false, "", "A"]);

const qwebExprScope = {
    a: 2, b: 3, items: [1, 2, 3], text: " hello ", obj: { x: "y" },
    record: qwebScope.record, widget: qwebScope.widget, selection_mode: false, id: 9, context: {},
};
check("qweb expression evaluator operators", [
    evaluateQwebExpression("a + b * 2", qwebExprScope),
    evaluateQwebExpression("(a + b) * 2", qwebExprScope),
    evaluateQwebExpression("b / a", qwebExprScope),
    evaluateQwebExpression("a < b and b > 1", qwebExprScope),
    evaluateQwebExpression("!selection_mode && a === 2", qwebExprScope),
    evaluateQwebExpression("a === '2'", qwebExprScope),
    evaluateQwebExpression("a == '2'", qwebExprScope),
    evaluateQwebExpression("items.includes(2)", qwebExprScope),
    evaluateQwebExpression("text.trim()", qwebExprScope),
    evaluateQwebExpression("obj.x", qwebExprScope),
    evaluateQwebExpression("obj['x']", qwebExprScope),
    evaluateQwebExpression("'x' in obj", qwebExprScope),
    evaluateQwebExpression("a > 1 ? 'big' : 'small'", qwebExprScope),
    evaluateQwebExpression("'plain' + ' ' + text.trim()", qwebExprScope),
    evaluateQwebExpression("Math.round(2.6)", qwebExprScope),
    evaluateQwebExpression("JSON.parse('{\"k\": 5}').k", qwebExprScope),
    evaluateQwebExpression("[...Array(3).keys()]", qwebExprScope),
    evaluateQwebExpression("['a', 'b'].includes('b')", qwebExprScope),
    evaluateQwebExpression("!record.active.raw_value or record.partner_id.value", qwebExprScope),
], [8, 10, 1.5, true, true, false, true, true, "hello", "y", "y", true, "big", "plain hello", 3, 5, [0, 1, 2], true, "Partner"]);
check("qweb expression record and widget access", [
    evaluateQwebExpression("record.partner_id.value", qwebExprScope),
    evaluateQwebExpression("record.partner_id.raw_value[0]", qwebExprScope),
    evaluateQwebExpression("record.count_missing", qwebExprScope),
    evaluateQwebExpression("widget.editable and !widget.deletable", qwebExprScope),
    evaluateQwebExpression("record.tag_ids.raw_value.length > 1", qwebExprScope),
    evaluateQwebExpression("{'opacity-50': ['draft'].includes(record.state.raw_value)}", qwebExprScope),
], ["Partner", 3, undefined, true, true, { "opacity-50": true }]);
check("qweb expression hostile and unsupported", [
    evaluateQwebExpression("record.__proto__", qwebExprScope),
    evaluateQwebExpression("record['constructor']", qwebExprScope),
    evaluateQwebExpression("constructor.constructor('return 1')()", qwebExprScope),
    evaluateQwebExpression("new RegExp('.*').test('x')", qwebExprScope),
    evaluateQwebExpression("missingName.foo", qwebExprScope),
    evaluateQwebExpression("a +", qwebExprScope),
    evaluateQwebExpression("'x'.repeat(999999)", qwebExprScope),
    qwebInterpolate("btn-#{a + b}-{{ text.trim() }}-#{record.state.raw_value}", qwebExprScope),
], [undefined, undefined, undefined, undefined, undefined, undefined, undefined, "btn-5-hello-draft"]);

const qwebField = (name, attrs = {}) => ({
    kind: "field", attrs, field: { name, kind: "char", label: name, widget: "char", invisible: false },
});
const qwebElement = (tag, attrs = {}, children = []) => ({ kind: "element", tag, attrs, children });
const qwebText = (text) => ({ kind: "text", text });
const qwebTemplates = [
    { name: "label", node: qwebElement("t", { "t-name": "label" }, [
        qwebElement("span", { class: "label" }, [qwebElement("t", { "t-out": "label" })]),
    ]) },
    { name: "menu", node: qwebElement("t", { "t-name": "menu" }, [
        qwebElement("a", { type: "object", name: "action_archive", context: "{'active_id': id}" }, [qwebText("Archive")]),
    ]) },
    { name: "card", node: qwebElement("t", { "t-name": "card" }, [
        qwebElement("t", { "t-set": "hasPartner", "t-value": "record.partner_id.raw_value" }),
        qwebElement("div", {
            class: "row", "t-att-class": "{'o_highlight': record.active.raw_value}",
            "t-if": "record.state.raw_value === 'draft'", "t-attf-class": "state-{{record.state.raw_value}}",
        }, [
            qwebElement("a", { class: "title", type: "object", name: "action_open", context: "{'active_id': id}" },
                [qwebField("name", { class: "fw-bold" })]),
        ]),
        qwebElement("t", { "t-elif": "hasPartner" }, [qwebElement("span", {}, [qwebText("Partner")])]),
        qwebElement("t", { "t-else": "" }, [qwebElement("span", {}, [qwebText("Other")])]),
        qwebElement("button", {
            name: "action_confirm", type: "object", class: "btn",
            "t-att-class": "{'btn-primary': true}", context: "{'force': widget.editable}",
        }, [qwebField("amount"), qwebText(" Confirm")]),
        qwebElement("t", { "t-foreach": "[...Array(2).keys()]", "t-as": "num", "t-key": "num" },
            [qwebElement("i", { class: "dot" }, [qwebElement("t", { "t-out": "num" })])]),
        qwebElement("t", { "t-call": "label" }, [qwebElement("t", { "t-set": "label", "t-value": "record.amount.value" })]),
        qwebElement("a", { href: "javascript:alert(1)", onclick: "evil()", "t-att-href": "'/x'" }, [qwebText("link")]),
        qwebElement("script", {}, [qwebText("alert(1)")]),
        qwebField("name", { class: "fw-bold" }),
    ]) },
];
check("qweb template names", qwebTemplateNames(qwebTemplates), ["label", "menu", "card"]);
const qwebRendered = renderQwebTemplate(qwebTemplates, "card", qwebExprScope);
const qwebRenderedDiv = qwebRendered[0];
const qwebRenderedButton = qwebRendered[1];
check("qweb kanban render card flow", [
    qwebRendered.map((node) => node.kind === "element" ? node.tag : node.kind),
    qwebRenderedDiv.attrs.class,
    qwebRenderedDiv.children[0].tag,
    qwebRenderedDiv.children[0].attrs["data-action-type"],
    qwebRenderedDiv.children[0].attrs["data-action-name"],
    qwebRenderedDiv.children[0].attrs.href,
    qwebRenderedDiv.children[0].action,
    qwebRenderedDiv.children[0].children[0].kind,
    qwebRenderedDiv.children[0].children[0].field.name,
    qwebRenderedDiv.children[0].children[0].attrs.class,
], [
    ["div", "button", "i", "i", "span", "a", "field"],
    "row o_highlight state-draft",
    "a",
    "object",
    "action_open",
    "#",
    { type: "object", name: "action_open", context: { active_id: 9 } },
    "field",
    "name",
    "fw-bold",
]);
check("qweb kanban render button action", [
    qwebRenderedButton.attrs.class,
    qwebRenderedButton.attrs.type,
    qwebRenderedButton.attrs["data-action-type"],
    qwebRenderedButton.attrs["data-action-name"],
    qwebRenderedButton.action,
    qwebRenderedButton.children.map((node) => node.kind === "field" ? "field:" + node.field.name
        : node.kind === "text" ? node.text.trim() : node.kind),
], [
    "btn btn-primary", "button", "object", "action_confirm",
    { type: "object", name: "action_confirm", context: { force: true } },
    ["field:amount", "Confirm"],
]);
check("qweb kanban render call loop link field", [
    qwebRendered[2].children[0].text, qwebRendered[3].children[0].text,
    qwebRendered[4].attrs.class, qwebRendered[4].children[0].text,
    qwebRendered[5].attrs.href, qwebRendered[5].attrs.onclick,
    qwebRendered[6].kind, qwebRendered[6].field.name, qwebRendered[6].attrs.class,
    JSON.stringify(qwebRendered).includes("alert(1)"),
], ["0", "1", "label", "12.5", "/x", undefined, "field", "name", "fw-bold", false]);
const qwebPartnerTree = renderQwebTemplate(qwebTemplates, "card", qwebKanbanScope(
    { id: 10, name: "Beta", state: "done", partner_id: [4, "Other"], active: false, amount: 1 }, qwebFieldList, { editable: false }));
const qwebOtherTree = renderQwebTemplate(qwebTemplates, "card", qwebKanbanScope(
    { id: 11, name: "Gamma", state: "done", partner_id: false, active: false, amount: 0 }, qwebFieldList, { editable: false }));
check("qweb kanban render elif else", [
    qwebPartnerTree[0].tag + ":" + qwebPartnerTree[0].children[0].text,
    qwebOtherTree[0].tag + ":" + qwebOtherTree[0].children[0].text,
], ["span:Partner", "span:Other"]);
check("qweb kanban render missing template", renderQwebTemplate(qwebTemplates, "nope", qwebExprScope), []);
const qwebMenuTree = renderQwebTemplate(qwebTemplates, "menu", qwebExprScope);
check("qweb kanban render menu action", [
    qwebMenuTree[0].tag, qwebMenuTree[0].attrs.href, qwebMenuTree[0].action, qwebMenuTree[0].children[0].text,
], ["a", "#", { type: "object", name: "action_archive", context: { active_id: 9 } }, "Archive"]);
const qwebHostileTemplates = [{ name: "card", node: qwebElement("t", { "t-name": "card" }, [
    qwebElement("iframe", { src: "javascript:alert(1)" }, [qwebText("x")]),
    qwebElement("img", { src: "javascript:alert(1)", onerror: "evil()", alt: "ok" }),
    qwebElement("a", { href: "javascript:alert(1)" }, [qwebText("bad")]),
    qwebElement("div", { "t-att-style": "'background:url(javascript:alert(1))'" }, []),
    qwebElement("div", { "t-att": "{'class': 'safe', 'onclick': 'evil()'}" }, []),
    qwebElement("t", { "t-if": "constructor.constructor('return 1')()" }, [qwebElement("b", {}, [qwebText("no")])]),
]) }];
const qwebHostile = renderQwebTemplate(qwebHostileTemplates, "card", qwebExprScope);
check("qweb kanban render hostile markup", JSON.stringify(qwebHostile), JSON.stringify([
    { kind: "element", tag: "img", attrs: { alt: "ok" }, children: [], key: "k1" },
    { kind: "element", tag: "a", attrs: {}, children: [{ kind: "text", text: "bad", key: "k2" }], key: "k3" },
    { kind: "element", tag: "div", attrs: {}, children: [], key: "k4" },
    { kind: "element", tag: "div", attrs: { class: "safe" }, children: [], key: "k5" },
]));

// ---- list columns ---------------------------------------------------------------------
check("column constants", [LIST_COLUMN_AUTO_MAX, LIST_COLUMN_FLEX_MIN, LIST_COLUMN_NAME_MIN, LIST_COLUMN_CELL_PADDING, LIST_COLUMN_CHOOSER_HEADER_MIN, LIST_COLUMN_MAX_WIDTH, LIST_COLUMN_FRAME_SELECTOR, LIST_COLUMN_FRAME_ACTIONS], [480, 80, 160, 24, 122, 4096, 40, 40]);
check("column width rules", [LIST_COLUMN_WIDTH_RULES.integer, LIST_COLUMN_WIDTH_RULES.many2many_tags, LIST_COLUMN_WIDTH_RULES.text], [{ fixed: true, lo: 64, hi: 140 }, { fixed: false, lo: 98 }, { fixed: false, lo: 80, hi: 600 }]);
check("fitColumns shrink", fitColumns([{ width: 200, min: 100 }, { width: 100, min: 80 }], 250), [170, 80]);
check("fitColumns to minimums", fitColumns([{ width: 100, min: 80 }, { width: 100, min: 80 }], 170), [85, 85]);
check("fitColumns minimum floor", fitColumns([{ width: 100, min: 80 }, { width: 100, min: 80 }], 100), [80, 80]);
check("fitColumns grow", fitColumns([{ width: 100, min: 80 }, { width: 100, min: 80 }], 260), [130, 130]);
check("fitColumns grow capped", fitColumns([{ width: 100, min: 80, max: 110 }, { width: 100, min: 80 }], 220), [110, 110]);
check("fitColumns clamp bounds no room", fitColumns([{ width: 300, min: 100, max: 200 }, { width: 20, min: 50 }], 0), [200, 50]);
check("listColumnRule width fixed", listColumnRule({ width: { min: 50, max: 50 } }), { fixed: true, lo: 74, hi: 74 });
check("listColumnRule width min only", listColumnRule({ width: { min: 50 } }), { fixed: false, lo: 74 });
check("listColumnRule width range", listColumnRule({ width: { min: 50, max: 100 } }), { fixed: false, lo: 74, hi: 124 });
check("listColumnRule kind fallback", [listColumnRule({ kind: "integer" }), listColumnRule({ kind: "text" }), listColumnRule({ widget: "email", kind: "char" }), listColumnRule({ widget: "boolean_toggle", kind: "char" })], [LIST_COLUMN_WIDTH_RULES.integer, LIST_COLUMN_WIDTH_RULES.text, undefined, LIST_COLUMN_WIDTH_RULES.boolean_toggle]);
check("listColumnNameIndex", [listColumnNameIndex([{ kind: "integer" }, { kind: "char" }, { kind: "char", width: { min: 20 } }]), listColumnNameIndex([{ kind: "char", width: { min: 20 } }])], [1, -1]);
check("listColumnFloor", [listColumnFloor({ kind: "char" }, 0, 0), listColumnFloor({ kind: "char" }, 0, 0, 200), listColumnFloor({ kind: "char" }, 1, 0), listColumnFloor({ kind: "integer" }, 0, 0)], [160, 200, 80, 64]);
check("listColumnSpec", [listColumnSpec({ kind: "integer" }, 100, 64), listColumnSpec({ kind: "integer" }, 300, 64), listColumnSpec({ width: { min: 50, max: 100 } }, 90, 74), listColumnSpec({ kind: "mystery" }, 600, 80)], [{ width: 100, min: 100, max: 100 }, { width: 140, min: 140, max: 140 }, { width: 90, min: 74, max: 124 }, { width: 480, min: 80 }]);
check("listColumnManualMin", [listColumnManualMin(100), listColumnManualMin(200), listColumnManualMin(100, 90), listColumnManualMin(40), listColumnManualMin(200, 150)], [80, 80, 90, 40, 150]);
check("listColumnClamp", [listColumnClamp(1000, 80), listColumnClamp(5000, 80), listColumnClamp(10, 80), listColumnClamp(100.4, 80), listColumnClamp(100.5, 80)], [1000, 4096, 80, 100, 101]);
check("listColumnResize", [listColumnResize(100, 50, 80), listColumnResize(100, -50, 80)], [150, 80]);
check("columnFrameActionsWidth", [columnFrameActionsWidth(), columnFrameActionsWidth({ selector: false, actions: true }), columnFrameActionsWidth({ actions: 55 }), columnFrameActionsWidth({ actions: 0 }), columnFrameActionsWidth({ actions: -3 })], [0, 40, 55, 0, 0]);
check("columnFrameSide", [columnFrameSide(), columnFrameSide({ selector: false, actions: true }), columnFrameSide({ selector: true, actions: 50 }), columnFrameSide({ selector: false, actions: false })], [40, 40, 90, 0]);
const spareEntries = [{ field: { name: "a" }, flexible: false }, { field: { name: "b" }, flexible: true }, { field: { name: "c" }, flexible: true }];
check("listColumnSpareIndex", [listColumnSpareIndex(spareEntries, new Set(["c"])), listColumnSpareIndex(spareEntries, new Set(["b", "c"])), listColumnSpareIndex(spareEntries, new Set(["a", "b", "c"])), listColumnSpareIndex(spareEntries, new Set())], [1, 0, -1, 2]);
check("tableIsWide", [tableIsWide(100, 90, 3), tableIsWide(103, 100, 3), tableIsWide(104, 100, 3), tableIsWide(100, 100, 0)], [true, false, true, false]);
check("columnChoicesKey", [columnChoicesKey("orders"), columnChoicesKey(undefined), columnChoicesKey("")], ["webclient_next.columns.orders", undefined, undefined]);
const choiceFields = [
    { name: "name", label: "Name", invisible: false },
    { name: "hidden", label: "Hidden", invisible: true },
    { name: "opt", label: "Opt", invisible: false, defaultHidden: true },
    { name: "def", label: "Def", invisible: false },
];
const choiceParts = columnChoiceFields(choiceFields);
check("columnChoiceFields", [choiceParts.allowed.map((f) => f.name), choiceParts.anchor.name, choiceParts.optional.map((f) => f.name)], [["name", "opt", "def"], "name", ["opt", "def"]]);
check("columnChoicePreferences legacy", [...columnChoicePreferences(choiceParts.optional, '["name","opt","ghost"]').entries()], [["opt", false]]);
check("columnChoicePreferences object", [...columnChoicePreferences(choiceParts.optional, '{"opt":true,"def":false}').entries()], [["opt", true], ["def", false]]);
check("columnChoicePreferences default", [...columnChoicePreferences(choiceParts.optional, undefined).entries()], []);
check("columnChoicePreferences unknown key ignored", [...columnChoicePreferences(choiceParts.optional, '{"ghost":true}').entries()], []);
throwsMessage("columnChoicePreferences invalid", () => columnChoicePreferences(choiceParts.optional, '{"opt":"x"}'), "Invalid saved column choices.");
throwsMessage("columnChoicePreferences null", () => columnChoicePreferences(choiceParts.optional, "null"), "Invalid saved column choices.");
const choiceMap = new Map([["name", false], ["opt", true], ["def", false]]);
check("columnChoiceVisible", [columnChoiceVisible(choiceFields[0], choiceParts.anchor, choiceMap), columnChoiceVisible(choiceFields[2], choiceParts.anchor, choiceMap), columnChoiceVisible(choiceFields[3], choiceParts.anchor, choiceMap), columnChoiceVisible(choiceFields[2], choiceParts.anchor, new Map())], [true, true, false, false]);
check("visibleColumnChoices", visibleColumnChoices(choiceFields, choiceMap).map((f) => f.name), ["name", "opt"]);
const choiceState = columnChoiceState(choiceFields, '{"opt":true,"def":false}');
check("columnChoiceState", [choiceState.anchor.name, choiceState.visible.map((f) => f.name), [...choiceState.choicesByName.entries()]], ["name", ["name", "opt"], [["opt", true], ["def", false]]]);

// ---- hierarchy ------------------------------------------------------------------------
const hModel = hierarchyBuild([
    { id: 1, parent_id: false, name: "Root" },
    { id: 2, parent_id: 1, name: "Child A" },
    { id: 3, parent_id: { id: 1, name: "Root" } },
    { id: 4, parent_id: [1, "Root"] },
    { id: 5, parent_id: 99 },
    { id: 6, parent_id: 6 },
], "parent_id");
check("hierarchyBuild roots", hModel.roots, [1, 5, 6]);
check("hierarchyBuild children", hModel.childrenMap.get(1), [2, 3, 4]);
check("hierarchyBuild parents", [hModel.parentMap.get(2), hModel.parentMap.get(5), hModel.parentMap.get(6)], [1, null, null]);
check("hierarchyRelationId", [hierarchyRelationId(5), hierarchyRelationId({ id: 7 }), hierarchyRelationId([8, "x"]), hierarchyRelationId(0), hierarchyRelationId("x"), hierarchyRelationId(-2), hierarchyRelationId({ id: -1 })], [5, 7, 8, null, null, null, null]);
check("hierarchyPaletteIndex", [hierarchyPaletteIndex(13, "x"), hierarchyPaletteIndex(24, "x"), hierarchyPaletteIndex(0, "a"), hierarchyPaletteIndex(false, "a")], [1, 0, 10, 10]);
const deep = hierarchyBuild([{ id: 1, parent_id: false }, { id: 2, parent_id: 1 }, { id: 3, parent_id: 2 }], "parent_id");
check("hierarchy descendants", [hierarchyDescendantCount(deep.childrenMap, 1), [...hierarchyDescendants(deep.childrenMap, 1)].sort(), [...hierarchyDescendants(hModel.childrenMap, 1)].sort()], [2, [2, 3], [2, 3, 4]]);
check("hierarchy ancestors", [hierarchyAncestorChain(deep.parentMap, 3), hierarchyAncestorChain(deep.parentMap, 1), hierarchyAncestorChain(hModel.parentMap, 4)], [[1, 2], [], [1]]);
const freshSingle = hierarchyInitialState(deep, undefined, {});
check("hierarchyInitialState single root", [[...freshSingle.expanded], freshSingle.activeFocus], [[1], null]);
const freshLeaf = hierarchyInitialState(deep, 3, {});
check("hierarchyInitialState leaf focus", [freshLeaf.activeFocus, [...freshLeaf.expanded]], [2, [2]]);
const freshBranch = hierarchyInitialState(deep, 1, {});
check("hierarchyInitialState branch focus", [freshBranch.activeFocus, [...freshBranch.expanded]], [1, [1]]);
const restoredHierarchy = hierarchyInitialState(deep, undefined, { expanded: new Set([1, 99]), focus: 99 });
check("hierarchyInitialState restored", [[...restoredHierarchy.expanded], restoredHierarchy.activeFocus], [[1], null]);
check("hierarchyLevelView", hierarchyLevelView(deep.childrenMap, new Set([1]), [1, 2]), { cards: [{ id: 1, expanded: true }, { id: 2, expanded: false }], openChildren: [{ parentId: 1, children: [2] }] });
check("hierarchyVisibleNodes", hierarchyVisibleNodes(deep.childrenMap, new Set([1, 2]), [1]), [{ id: 1, depth: 0, expanded: true }, { id: 2, depth: 1, expanded: true }, { id: 3, depth: 2, expanded: false }]);
check("hierarchyToggleLabel", [hierarchyToggleLabel("Users", 2, 2), hierarchyToggleLabel("Users", 2, 5)], ["Users: 2", "Users: 2 (5)"]);
check("hierarchyTitleOf", [hierarchyTitleOf({ id: 7, display_name: "Disp" }, null, () => "x"), hierarchyTitleOf({ id: 8, name: "N" }, { name: "name" }, () => ""), hierarchyTitleOf({ id: 9 }, null, () => ""), hierarchyTitleOf({ id: 10 }, { name: "name" }, () => "Formatted")], ["Disp", "N", "#9", "Formatted"]);
const hierarchyView = { type: "hierarchy", nodes: [{ kind: "hierarchy", children: [{ kind: "field", field: { name: "name", invisible: false } }, { kind: "field", field: { name: "hidden", invisible: true } }, { kind: "separator" }] }] };
check("hierarchyRoot fields", [hierarchyRoot(hierarchyView).kind, hierarchyCardFields(hierarchyRoot(hierarchyView)).map((f) => f.name)], ["hierarchy", ["name"]]);
throws("hierarchyRoot wrong type", () => hierarchyRoot({ type: "kanban", nodes: [] }), "server");

// ---- activity -------------------------------------------------------------------------
const activityView = { type: "activity", nodes: [{ kind: "activity", children: [{ kind: "field", field: { name: "name", invisible: false } }, { kind: "field", field: { name: "hidden", invisible: true } }] }] };
check("activityRoot fields", [activityRoot(activityView).kind, activitySummaryFields(activityRoot(activityView)).map((f) => f.name)], ["activity", ["name"]]);
throws("activityRoot wrong type", () => activityRoot({ type: "calendar", nodes: [] }), "server");
check("localDateIso", [localDateIso(new Date(2026, 0, 5, 12, 0)), localDateIso(new Date(2026, 11, 31, 23, 59))], ["2026-01-05", "2026-12-31"]);
check("activity state order", ACTIVITY_STATE_ORDER, { overdue: 0, today: 1, planned: 2 });
const activityTypes = [{ id: 1 }, { id: 2 }];
const activities = [
    { id: 10, res_id: 10, activity_type_id: 1, state: "planned", date_deadline: "2026-01-10" },
    { id: 11, res_id: 10, activity_type_id: 1, state: "overdue", date_deadline: "2026-01-02" },
    { id: 12, res_id: 11, activity_type_id: 2, state: "today", date_deadline: "2026-01-05" },
    { id: 13, res_id: 12, activity_type_id: 9, state: "overdue", date_deadline: "2026-01-01" },
];
const matrix = activityBuildMatrix(activityTypes, activities);
check("activityBuildMatrix counts", [matrix.colCounts.get(1), matrix.colCounts.get(2), matrix.colCounts.has(9)], [{ overdue: 1, today: 0, planned: 1 }, { overdue: 0, today: 1, planned: 0 }, false]);
check("activityCellItems", [activityCellItems(matrix.byCell, 10, 1).map((a) => a.id), activityCellItems(matrix.byCell, 10, 2), activityCellItems(matrix.byCell, 12, 9).length], [[10, 11], [], 1]);
check("activitySortItems", activitySortItems(activityCellItems(matrix.byCell, 10, 1)).map((a) => a.id), [11, 10]);
check("activitySortItems all states", activitySortItems(activities).map((a) => a.id), [13, 11, 12, 10]);
check("activityTitleOf", [activityTitleOf({ id: 3, display_name: "Task" }, null, () => ""), activityTitleOf({ id: 3, name: "N" }, null, () => ""), activityTitleOf({ id: 3 }, null, () => ""), activityTitleOf({ id: 3 }, { name: "name" }, () => "Fmt")], ["Task", "N", "#3", "Fmt"]);
check("validateActivitySchedule", validateActivitySchedule(5, 2), { recordId: 5, typeId: 2 });
throws("validateActivitySchedule record", () => validateActivitySchedule(0, 2), "validation");
throws("validateActivitySchedule type", () => validateActivitySchedule(5, 0), "validation");
throws("validateActivitySchedule fractional", () => validateActivitySchedule(1.5, 2), "validation");
check("activity totals and label", [activityColumnTotal({ overdue: 1, today: 2, planned: 3 }), activityCountsLabel({ overdue: 1, today: 2, planned: 3 })], [6, "1 overdue, 2 due today, 3 planned"]);

// ---- period grid ----------------------------------------------------------------------
check("period grid page size", PERIOD_GRID_PAGE_SIZE, 96);
check("periodGridDimension", [periodGridDimension({ name: "p", kind: "char", selection: [["a", "Alpha"]] }, "a"), periodGridDimension({ name: "p", kind: "char", selection: [["a", "Alpha"]] }, "z"), periodGridDimension({ name: "p", kind: "char" }, false), periodGridDimension({ name: "p", kind: "many2one", label: "Partner" }, { id: 3, display_name: "Acme" }), periodGridDimension({ name: "p", kind: "many2one", label: "Partner" }, { id: 4, display_name: "" })], [{ key: "a", label: "Alpha" }, { key: "z", label: "z" }, { key: "", label: "—" }, { key: 3, label: "Acme" }, { key: 4, label: "#4" }]);
throws("periodGridDimension bad text", () => periodGridDimension({ name: "p", kind: "char" }, 5), "server");
throws("periodGridDimension bad relation", () => periodGridDimension({ name: "p", kind: "many2one", label: "Partner" }, "x"), "server");
check("periodGridNumericInput", [periodGridNumericInput("42", { kind: "integer" }), periodGridNumericInput("-7", { kind: "integer" }), periodGridNumericInput("1.5", { kind: "float" }), periodGridNumericInput("-.5", { kind: "float" }), periodGridNumericInput("1.", { kind: "float" })], [42, -7, "1.5", "-.5", "1."]);
throws("periodGridNumericInput bad integer", () => periodGridNumericInput("1.5", { kind: "integer" }), "validation");
throws("periodGridNumericInput unsafe", () => periodGridNumericInput("9223372036854775808", { kind: "integer" }), "validation");
throws("periodGridNumericInput bad float", () => periodGridNumericInput("abc", { kind: "float" }), "validation");
check("periodGridValueText", [periodGridValueText(null), periodGridValueText(false), periodGridValueText(0), periodGridValueText("x")], ["", "", "0", "x"]);
check("isoWeekNumber", [isoWeekNumber(new Date(Date.UTC(2026, 0, 1))), isoWeekNumber(new Date(Date.UTC(2026, 0, 4))), isoWeekNumber(new Date(Date.UTC(2026, 0, 5))), isoWeekNumber(new Date(Date.UTC(2025, 11, 29))), isoWeekNumber(new Date(Date.UTC(2021, 0, 1))), isoWeekNumber(new Date(Date.UTC(2024, 11, 30)))], [1, 1, 2, 1, 53, 1]);
check("periodGridFormatRange", [typeof periodGridFormatRange(new Date(Date.UTC(2026, 0, 5)), new Date(Date.UTC(2026, 0, 11))), periodGridFormatRange(new Date(Date.UTC(2026, 0, 5)), new Date(Date.UTC(2026, 0, 11))).includes("2026")], ["string", true]);
const gridDates = periodGridDates(["2026-01-12", "2026-01-05"], true);
check("periodGridDates weekly", [gridDates.map((d) => d.iso), gridDates[0].week, gridDates[0].monthKey, gridDates[0].end.toISOString().slice(0, 10), gridDates[0].label.includes("2026")], [["2026-01-05", "2026-01-12"], 2, "2026-01", "2026-01-11", true]);
const gridDaily = periodGridDates(["2026-01-05"], false);
check("periodGridDates daily", [gridDaily[0].end.toISOString().slice(0, 10), gridDaily[0].date.toISOString().slice(0, 10)], ["2026-01-05", "2026-01-05"]);
throws("periodGridDates invalid", () => periodGridDates(["2026-02-30"]), "validation");
const dims = { row: { name: "product", label: "Product", kind: "char" }, scope: { name: "warehouse_id", label: "Warehouse", kind: "selection", selection: [["w1", "Main"]] }, unit: { name: "uom_id", label: "Unit", kind: "selection", selection: [["u1", "Unit"], ["u2", "Box"]] }, period: { name: "date", label: "Date", kind: "date" } };
const gridRecords = [
    { id: 1, warehouse_id: "w1", product: "A", uom_id: "u1", date: "2026-01-05" },
    { id: 2, warehouse_id: "w1", product: "A", uom_id: "u1", date: "2026-01-12" },
    { id: 3, warehouse_id: "w1", product: "B", uom_id: "u1", date: "2026-01-05" },
];
const builtGrid = periodGridBuild(gridRecords, dims);
const section = builtGrid.sections.get("w1");
check("periodGridBuild sections rows", [builtGrid.sections.size, section.label, section.rows.size, section.rows.get("A").label, section.rows.get("A").unit, section.rows.get("A").cells.size, section.rows.get("A").cells.get("2026-01-05").id, [...builtGrid.periods].sort()], [1, "Main", 2, "A", { key: "u1", label: "Unit" }, 2, 1, ["2026-01-05", "2026-01-12"]]);
throwsMessage("periodGridBuild duplicate cell", () => periodGridBuild([...gridRecords, { id: 9, warehouse_id: "w1", product: "A", uom_id: "u1", date: "2026-01-05" }], dims), "Multiple records match one grid cell", "validation");
throwsMessage("periodGridBuild unit mismatch", () => periodGridBuild([...gridRecords, { id: 9, warehouse_id: "w1", product: "A", uom_id: "u2", date: "2026-01-19" }], dims), "One grid row contains different units", "validation");
throwsMessage("periodGridBuild bad period", () => periodGridBuild([{ id: 1, warehouse_id: "w1", product: "A", uom_id: "u1", date: "2026/01/05" }], dims), "Each grid record needs a period date", "validation");
check("periodGridClampOffset", [periodGridClampOffset(96, 100), periodGridClampOffset(150, 100), periodGridClampOffset(50, 100), periodGridClampOffset(0, 100), periodGridClampOffset(100, 100), periodGridClampOffset(10, 10)], [96, 96, 50, 0, 96, 0]);
check("periodGridShowMetric", [periodGridShowMetric({ name: "calc" }, { calc: 12 }), periodGridShowMetric({ name: "calc" }, { calc: -5 }), periodGridShowMetric({ name: "calc" }, {}), periodGridShowMetric({ name: "calc" }, { calc: 0 })], [{ missing: false, value: "12", text: "12", negative: false }, { missing: false, value: "-5", text: "-5", negative: true }, { missing: false, value: "", text: "—", negative: false }, { missing: false, value: "0", text: "0", negative: false }]);
check("periodGridShowMetric availability", [periodGridShowMetric({ name: "calc" }, { calc: 3, ok: false }, { name: "ok" }), periodGridShowMetric({ name: "calc" }, { calc: 3, ok: true }, { name: "ok" })], [{ missing: true, value: "", text: "—", negative: false }, { missing: false, value: "3", text: "3", negative: false }]);


// ---- authoring: editor bounds ---------------------------------------------------------
check("editor constants", [EDITOR_TEXT_BYTES, EDITOR_OPTIONS_BYTES], [4096, 262144]);
check("editorText ok", editorText("hello", "Label"), undefined);
throwsMessage("editorText non-text", () => editorText(5, "Label"), "Label must be text of at most 4096 bytes.", "validation");
throwsMessage("editorText multibyte", () => editorText("é".repeat(3000), "Label"), "Label must be text of at most 4096 bytes.", "validation");
check("editorText custom limit", editorText("ok", "Label", 2), undefined);
throwsMessage("editorText bad limit", () => editorText("x", "Label", -1), "Editor text limit must be an integer from 0 to 262144.", "validation");
check("editorOptions ok", editorOptions({ a: 1 }, ["a"], "Test"), undefined);
throwsMessage("editorOptions unknown", () => editorOptions({ a: 1, b: 2 }, ["a"], "Test"), "Unknown test option: b.", "validation");
throwsMessage("editorOptions non-plain", () => editorOptions([], ["a"], "Test"), "Test options must be a plain object.", "validation");
check("resolveTreeLimits defaults", resolveTreeLimits(), { sourceBytes: 65536, outputBytes: 65536, nodes: 1024, depth: 32 });
check("resolveTreeLimits narrowed", resolveTreeLimits({ nodes: 10 }).nodes, 10);
throwsMessage("resolveTreeLimits bad value", () => resolveTreeLimits({ nodes: 0 }), "Editor nodes limit must be an integer from 1 to 1024.", "validation");
throwsMessage("resolveTreeLimits unknown key", () => resolveTreeLimits({ extra: 1 }), "Unknown editor limits key: extra.", "validation");
throwsMessage("resolveTreeLimits non-plain", () => resolveTreeLimits(null), "Editor limits must be a plain object.", "validation");
check("validateConditionLiteral valid", validateConditionLiteral({ kind: "list", items: [{ kind: "integer", value: "9223372036854775807" }, { kind: "float", value: 1.5 }, { kind: "none" }] }), undefined);
throwsMessage("validateConditionLiteral leading zero", () => validateConditionLiteral({ kind: "integer", value: "01" }), "Integer literal must be canonical signed 64-bit decimal text.", "validation");
throwsMessage("validateConditionLiteral overflow", () => validateConditionLiteral({ kind: "integer", value: "9223372036854775808" }), "Integer is outside the signed 64-bit range.", "validation");
throwsMessage("validateConditionLiteral negative zero", () => validateConditionLiteral({ kind: "integer", value: "-0" }), "Integer literal must be canonical signed 64-bit decimal text.", "validation");
throwsMessage("validateConditionLiteral non-finite", () => validateConditionLiteral({ kind: "float", value: Infinity }), "Float must be finite.", "validation");
throwsMessage("validateConditionLiteral boolean type", () => validateConditionLiteral({ kind: "boolean", value: "true" }), "Boolean literal must contain a boolean.", "validation");
throwsMessage("validateConditionLiteral unknown kind", () => validateConditionLiteral({ kind: "date" }), "Unknown condition literal kind.", "validation");
const cyclicLiteral = { kind: "list", items: [] };
cyclicLiteral.items.push(cyclicLiteral);
throwsMessage("validateConditionLiteral cycle", () => validateConditionLiteral(cyclicLiteral), "Condition tree contains a cycle.", "validation");
const validTree = { id: "root", kind: "and", children: [{ id: "c1", kind: "constant", value: true }, { id: "c2", kind: "not", child: { id: "c3", kind: "field", path: "a.b" } }, { id: "c4", kind: "condition", path: "stage", operator: "=", value: { kind: "string", value: "won" } }] };
check("validateConditionTree valid", validateConditionTree(validTree), undefined);
throwsMessage("validateConditionTree duplicate id", () => validateConditionTree({ id: "root", kind: "and", children: [{ id: "same", kind: "constant", value: true }, { id: "same", kind: "constant", value: false }] }), "Condition node IDs must be unique: same.", "validation");
throwsMessage("validateConditionTree empty id", () => validateConditionTree({ id: "", kind: "constant", value: true }), "Condition node ID must not be empty.", "validation");
const sparseChildren = [{ id: "c1", kind: "constant", value: true }];
sparseChildren.length = 2;
throwsMessage("validateConditionTree sparse children", () => validateConditionTree({ id: "root", kind: "and", children: sparseChildren }), "Condition collections must be dense data arrays.", "validation");
const cyclicTree = { id: "root", kind: "and", children: [] };
cyclicTree.children.push(cyclicTree);
throwsMessage("validateConditionTree cycle", () => validateConditionTree(cyclicTree), "Condition tree contains a cycle.");
check("validateConditionPath", validateConditionPath("res.partner.name"), undefined);
throwsMessage("validateConditionPath dotted", () => validateConditionPath("a..b"), "Condition field path must contain valid technical names.", "validation");
throwsMessage("validateConditionPath deep", () => validateConditionPath(new Array(33).fill("a").join(".")), "Condition field path must contain valid technical names.", "validation");
check("checkAuthoredSource ok", checkAuthoredSource("x"), undefined);
throwsMessage("checkAuthoredSource over", () => checkAuthoredSource("x".repeat(65537)), "Authored source exceeds 65536 UTF-8 bytes.", "validation");
throwsMessage("checkAuthoredOutput non-text", () => checkAuthoredOutput(5), "Authored output must be text.", "validation");
throwsMessage("checkAuthoredSource narrowed", () => checkAuthoredSource("abcd", { sourceBytes: 3 }), "Authored source exceeds 3 UTF-8 bytes.", "validation");
try { checkAuthoredSource("x".repeat(65537)); check("checkAuthoredSource admission flag", false, true); }
catch (e) { check("checkAuthoredSource admission flag", [e instanceof AuthoringError, e.admission, e.offset], [true, true, 0]); }

// ---- authoring: literals --------------------------------------------------------------
check("parseConditionLiteral string", parseConditionLiteral("'hello'"), { kind: "string", value: "hello" });
check("parseConditionLiteral escaped quote", parseConditionLiteral("'it\\'s'"), { kind: "string", value: "it's" });
check("parseConditionLiteral double quote", parseConditionLiteral('"double"'), { kind: "string", value: "double" });
check("parseConditionLiteral unicode escapes", [parseConditionLiteral("'\\u0041'"), parseConditionLiteral("'\\x42'")], [{ kind: "string", value: "A" }, { kind: "string", value: "B" }]);
check("parseConditionLiteral keywords", [parseConditionLiteral("True"), parseConditionLiteral("False"), parseConditionLiteral("None")], [{ kind: "boolean", value: true }, { kind: "boolean", value: false }, { kind: "none" }]);
check("parseConditionLiteral integers", [parseConditionLiteral("42"), parseConditionLiteral("-9223372036854775808")], [{ kind: "integer", value: "42" }, { kind: "integer", value: "-9223372036854775808" }]);
throwsMessage("parseConditionLiteral integer overflow", () => parseConditionLiteral("9223372036854775808"), "Integer is outside the signed 64-bit range.");
check("parseConditionLiteral floats", [parseConditionLiteral("1.5"), parseConditionLiteral("1e3")], [{ kind: "float", value: 1.5 }, { kind: "float", value: 1000 }]);
const parsedList = parseConditionLiteral("[1, 2, 'a']");
check("parseConditionLiteral list", [parsedList.kind, parsedList.items.map((item) => item.kind)], ["list", ["integer", "integer", "string"]]);
check("parseConditionLiteral tuple one", parseConditionLiteral("(1,)"), { kind: "tuple", items: [{ kind: "integer", value: "1" }] });
check("parseConditionLiteral grouped literal", parseConditionLiteral("(1)"), { kind: "integer", value: "1" });
check("parseConditionLiteral empty collections", [parseConditionLiteral("[]"), parseConditionLiteral("()")], [{ kind: "list", items: [] }, { kind: "tuple", items: [] }]);
throwsMessage("parseConditionLiteral trailing text", () => parseConditionLiteral("'a' 'b'"), "Unexpected text after the literal.");
throwsMessage("parseConditionLiteral dynamic", () => parseConditionLiteral("tru"), "Dynamic operands are outside the authoring grammar.", "validation");
throwsMessage("parseConditionLiteral unescaped newline", () => parseConditionLiteral("'a\nb'"), "Unescaped newline in string literal.");
throwsMessage("parseConditionLiteral unterminated", () => parseConditionLiteral("'abc"), "Unterminated string literal.");
throwsMessage("parseConditionLiteral bad escape", () => parseConditionLiteral("'\\q'"), "Unsupported string escape \\q.");
throwsMessage("parseConditionLiteral hex suffix", () => parseConditionLiteral("0x10"), "Malformed numeric literal.");
throwsMessage("parseConditionLiteral huge float", () => parseConditionLiteral("1e999"), "Float must be finite.");
check("serializeConditionLiteral primitives", [serializeConditionLiteral({ kind: "none" }), serializeConditionLiteral({ kind: "boolean", value: true }), serializeConditionLiteral({ kind: "integer", value: "9223372036854775807" }), serializeConditionLiteral({ kind: "float", value: 1 }), serializeConditionLiteral({ kind: "float", value: 1.5 }), serializeConditionLiteral({ kind: "float", value: -0 })], ["None", "True", "9223372036854775807", "1.0", "1.5", "-0.0"]);
check("serializeConditionLiteral string escapes", serializeConditionLiteral({ kind: "string", value: "a'b\\c\nd\te\u0001" }), "'a\\'b\\\\c\\nd\\te\\u0001'");
check("serializeConditionLiteral collections", [serializeConditionLiteral({ kind: "list", items: [{ kind: "string", value: "a" }, { kind: "boolean", value: true }] }), serializeConditionLiteral({ kind: "tuple", items: [{ kind: "integer", value: "1" }] }), serializeConditionLiteral({ kind: "tuple", items: [{ kind: "integer", value: "1" }, { kind: "integer", value: "2" }] })], ["['a', True]", "(1,)", "(1, 2)"]);
throwsMessage("serializeConditionLiteral output bound", () => serializeConditionLiteral({ kind: "string", value: "a".repeat(100) }, { outputBytes: 10 }), "Authored output exceeds 10 UTF-8 bytes.");
const roundTrip = parseConditionLiteral(serializeConditionLiteral({ kind: "list", items: [{ kind: "string", value: "x'y" }, { kind: "float", value: 2.5 }, { kind: "integer", value: "-9007199254740993" }] }));
check("parse serialize roundtrip", roundTrip.items.map((item) => item.kind), ["string", "float", "integer"]);
const writer = new AuthoringWriter({ outputBytes: 5 });
writer.push("abc");
throwsMessage("AuthoringWriter byte bound", () => writer.push("def"), "Authored output exceeds 5 UTF-8 bytes.");
try { const w = new AuthoringWriter({ outputBytes: 3 }); w.push("éé"); check("AuthoringWriter multibyte bound", false, true); }
catch (e) { check("AuthoringWriter multibyte bound", [e instanceof AuthoringError, e.admission], [true, true]); }
const directWriter = new AuthoringWriter();
writeConditionLiteral({ kind: "string", value: "x" }, directWriter);
check("writeConditionLiteral direct", directWriter.finish(), "'x'");

// ---- authoring: tree operations -------------------------------------------------------
const tree = { id: "root", kind: "and", children: [{ id: "c1", kind: "constant", value: true }, { id: "c2", kind: "field", path: "a.b" }] };
const replaced = replaceConditionNode(tree, "c1", { id: "c1", kind: "constant", value: false });
check("replaceConditionNode", [replaced.children[0].value, tree.children[0].value, replaced === tree], [false, true, false]);
throwsMessage("replaceConditionNode missing", () => replaceConditionNode(tree, "zz", { id: "zz", kind: "constant", value: true }), "Condition node zz does not exist.");
const removedOne = removeConditionNode(tree, "c1");
check("removeConditionNode one", [removedOne.children.map((c) => c.id), tree.children.length], [["c2"], 2]);
const removedAll = removeConditionNode(removeConditionNode(tree, "c1"), "c2");
check("removeConditionNode keeps empty root", removedAll, { id: "root", kind: "and", children: [] });
const removedRoot = removeConditionNode(tree, "root");
check("removeConditionNode root", removedRoot, { id: "root", kind: "and", children: [] });
const appended = appendConditionNode(tree, "root", { id: "c3", kind: "constant", value: true });
check("appendConditionNode", appended.children.map((c) => c.id), ["c1", "c2", "c3"]);
throwsMessage("appendConditionNode non-group", () => appendConditionNode(tree, "c1", { id: "c3", kind: "constant", value: true }), "Conditions can only be appended to AND/OR groups.");
throwsMessage("appendConditionNode duplicate id", () => appendConditionNode(tree, "root", { id: "c2", kind: "constant", value: true }), "Condition node IDs must be unique: c2.");
const nested = nestConditionNode(tree, "c1", "n1");
check("nestConditionNode alternating", [nested.children[0].id, nested.children[0].kind, nested.children[0].children[0].id], ["n1", "or", "c1"]);
const nestedAgain = nestConditionNode(nested, "c1", "n2");
check("nestConditionNode inside or", [nestedAgain.children[0].children[0].id, nestedAgain.children[0].children[0].kind], ["n2", "and"]);

// ---- authoring: tree editor provider --------------------------------------------------
const charField = { name: "name", label: "Name", kind: "char", selection: null };
const integerField = { name: "age", label: "Age", kind: "integer", selection: null };
const floatField = { name: "ratio", label: "Ratio", kind: "float", selection: null };
const booleanField = { name: "active", label: "Active", kind: "boolean", selection: null };
const selectionField = { name: "stage", label: "Stage", kind: "selection", selection: [["a", "A"], ["b", "B"]] };
const binaryField = { name: "data", label: "Data", kind: "binary", selection: null };
const providerDomain = defaultTreeEditorProvider("domain");
const providerExpr = defaultTreeEditorProvider("expression");
throwsMessage("tree provider invalid mode", () => defaultTreeEditorProvider("other"), "Invalid tree editor mode.", "validation");
check("provider operators char domain", providerDomain.operators(charField).map((o) => o.value), ["=", "!=", "in", "not in", "like", "not like", "ilike", "not ilike", "=like", "not =like", "=ilike", "not =ilike", "=?"]);
check("provider operators char expression", providerExpr.operators(charField).map((o) => o.value), ["==", "!=", "in", "not in", "is", "is not"]);
check("provider operators integer domain", providerDomain.operators(integerField).map((o) => o.value), ["=", "!=", "in", "not in", "<", "<=", ">", ">=", "=?"]);
check("provider operators integer expression", providerExpr.operators(integerField).map((o) => o.value), ["==", "!=", "in", "not in", "<", "<=", ">", ">=", "is", "is not"]);
check("provider operators date expression", providerExpr.operators({ name: "d", kind: "date" }).map((o) => o.value), ["==", "!=", "in", "not in", "<", "<=", ">", ">=", "is", "is not"]);
check("provider operators binary", [providerDomain.operators(binaryField), providerExpr.operators(binaryField)], [[], []]);
check("provider initial values", [providerDomain.initialValue(integerField, "="), providerDomain.initialValue(floatField, "="), providerDomain.initialValue(booleanField, "="), providerDomain.initialValue(selectionField, "="), providerDomain.initialValue(charField, "="), providerDomain.initialValue(integerField, "in"), providerExpr.initialValue(integerField, "is")], [{ kind: "integer", value: "0" }, { kind: "float", value: 0 }, { kind: "boolean", value: false }, { kind: "string", value: "a" }, { kind: "string", value: "" }, { kind: "list", items: [] }, { kind: "none" }]);
throws("provider initial unsupported operator", () => providerDomain.initialValue(charField, "<"), "unsupported");
throws("provider initial binary field", () => providerDomain.initialValue(binaryField, "="), "unsupported");
throwsMessage("provider initial empty selection", () => providerDomain.initialValue({ ...selectionField, selection: [] }, "="), "Selection condition field has no available choices.", "validation");
const acceptsDomain = (field, operator, value) => providerDomain.accepts(field, operator, value);
check("provider accepts scalars", [acceptsDomain(integerField, "=", { kind: "integer", value: "5" }), acceptsDomain(integerField, "=", { kind: "float", value: 5 }), acceptsDomain(floatField, "=", { kind: "integer", value: 5 }), acceptsDomain(charField, "=", { kind: "string", value: "x" }), acceptsDomain(selectionField, "=", { kind: "string", value: "a" }), acceptsDomain(selectionField, "=", { kind: "string", value: "z" })], [true, false, true, true, true, false]);
check("provider accepts membership", [acceptsDomain(integerField, "in", { kind: "list", items: [{ kind: "integer", value: "1" }] }), acceptsDomain(integerField, "in", { kind: "list", items: [{ kind: "string", value: "x" }] }), acceptsDomain(integerField, "=", { kind: "integer", value: "1" })], [true, false, true]);
check("provider accepts identity", [providerExpr.accepts(integerField, "is", { kind: "none" }), providerExpr.accepts(integerField, "is", { kind: "boolean", value: true }), providerExpr.accepts(integerField, "is", { kind: "integer", value: "1" }), providerDomain.accepts(integerField, "is", { kind: "none" })], [true, true, false, false]);
check("provider describe", [providerDomain.describe(integerField, "=", { kind: "integer", value: "5" }), providerDomain.describe(charField, "=", { kind: "string", value: "x" })], ["Age = 5", "Name = 'x'"]);

// ---- authoring: field map snapshot ----------------------------------------------------
const fieldDef = { name: "name", label: "Name", kind: "char", required: false, readonly: false, relation: null, selection: null };
const fieldSnapshot = treeFieldMap(new Map([["name", fieldDef]]));
check("treeFieldMap char", [fieldSnapshot.size, fieldSnapshot.get("name").kind, fieldSnapshot.get("name") === fieldDef], [1, "char", false]);
const relField = { ...fieldDef, name: "partner_id", label: "Partner", kind: "many2one", relation: "res.partner" };
check("treeFieldMap relation", treeFieldMap(new Map([["partner_id", relField]])).get("partner_id").relation, "res.partner");
const selChoice = [["a", "A"]];
const selField = { ...fieldDef, name: "stage", label: "Stage", kind: "selection", selection: selChoice };
const selSnapshot = treeFieldMap(new Map([["stage", selField]])).get("stage").selection;
check("treeFieldMap selection copy", [selSnapshot, selSnapshot === selChoice], [[["a", "A"]], false]);
throwsMessage("treeFieldMap not a map", () => treeFieldMap({}), "Field metadata must be a map of at most 1024 fields.", "validation");
throwsMessage("treeFieldMap bad name", () => treeFieldMap(new Map([["bad-name", { ...fieldDef, name: "bad-name" }]])), "Invalid field metadata identity.", "validation");
throwsMessage("treeFieldMap name mismatch", () => treeFieldMap(new Map([["x", { ...fieldDef, name: "y" }]])), "Invalid field metadata identity.", "validation");
throwsMessage("treeFieldMap unsupported kind", () => treeFieldMap(new Map([["name", { ...fieldDef, kind: "xml" }]])), "Unsupported tree field kind: xml.", "unsupported");
throwsMessage("treeFieldMap policy", () => treeFieldMap(new Map([["name", { ...fieldDef, required: "no" }]])), "Invalid field metadata policy.", "validation");
throwsMessage("treeFieldMap bad relation", () => treeFieldMap(new Map([["partner_id", { ...relField, relation: "Res.Partner" }]])), "Invalid field relation metadata.", "validation");
throwsMessage("treeFieldMap bad selection", () => treeFieldMap(new Map([["stage", { ...selField, selection: "x" }]])), "Field selection metadata exceeds 1024 choices.", "validation");
throwsMessage("treeFieldMap bad selection pair", () => treeFieldMap(new Map([["stage", { ...selField, selection: [["a"]] }]])), "Invalid field selection metadata.", "validation");
throwsMessage("treeFieldMap duplicate selection", () => treeFieldMap(new Map([["stage", { ...selField, selection: [["a", "A"], ["a", "B"]] }]])), "Duplicate field selection identity.", "validation");
throwsMessage("treeFieldMap selection required", () => treeFieldMap(new Map([["stage", { ...selField, selection: null }]])), "Selection condition field requires choices.", "validation");
const bigPairs = Array.from({ length: 1000 }, (_, index) => [String(index), "x".repeat(300)]);
throwsMessage("treeFieldMap metadata bytes", () => treeFieldMap(new Map([["stage", { ...selField, selection: bigPairs }]])), "Field metadata text exceeds 262144 bytes.", "validation");

// ---- registries -----------------------------------------------------------------------
const registry = new Registry("widget");
registry.add("alpha", 1);
check("Registry add get has", [registry.has("alpha"), registry.get("alpha"), registry.entries()], [true, 1, [["alpha", 1]]]);
throwsMessage("Registry duplicate", () => registry.add("alpha", 2), "Duplicate widget: alpha.", "validation");
throwsMessage("Registry bad key", () => registry.add("1bad", 2), "Invalid widget identity.", "validation");
throwsMessage("Registry unknown get", () => registry.get("beta"), "Unknown widget: beta.", "unsupported");
check("Registry remove", [registry.remove("alpha"), registry.remove("alpha"), registry.has("alpha")], [true, false, false]);
registerCalendarProjection("test_projection", () => ({}));
check("calendarProjections registered", calendarProjections.has("test_projection"), true);
throwsMessage("calendarProjections duplicate", () => registerCalendarProjection("test_projection", () => ({})), "Duplicate calendar projection: test_projection.", "validation");
throwsMessage("calendarProjections invalid", () => registerCalendarProjection("bad key", () => ({})), "Invalid calendar projection identity.", "validation");
calendarProjections.remove("test_projection");
registerPivotVariant("test_variant", {});
check("pivotVariants registered", pivotVariants.has("test_variant"), true);
pivotVariants.remove("test_variant");
check("re-exported helpers", [calendarStep("day", new Date(Date.UTC(2026, 0, 5)), 1).toISOString().slice(0, 10), ganttStep("quarter", new Date(Date.UTC(2026, 0, 5)), 1).toISOString().slice(0, 10), typeof ganttRange, typeof addressKey, typeof readAddressKey, typeof calendarRange], ["2026-01-06", "2026-04-05", "function", "function", "function", "function"]);

// ---- view edit / read-only mode -------------------------------------------------------
check("viewContextFalsy", [
    viewContextFalsy(false), viewContextFalsy(0), viewContextFalsy("false"),
    viewContextFalsy("0"), viewContextFalsy("False"), viewContextFalsy(true),
    viewContextFalsy(1), viewContextFalsy("yes"), viewContextFalsy(""), viewContextFalsy(undefined),
], [true, true, true, true, true, false, false, false, false, false]);
check("viewAttrEnabled", [
    viewAttrEnabled(undefined), viewAttrEnabled(undefined, false), viewAttrEnabled("1"),
    viewAttrEnabled("true"), viewAttrEnabled("True"), viewAttrEnabled("0"),
    viewAttrEnabled("false"), viewAttrEnabled("False"), viewAttrEnabled(false),
    viewAttrEnabled(true, false), viewAttrEnabled(""),
], [true, false, true, true, true, false, false, false, false, true, true]);
check("viewActiveActions defaults and flags", [
    viewActiveActions({}),
    viewActiveActions({ create: "0", edit: "false", delete: "False", duplicate: "1" }),
    viewActiveActions({ create: "1", edit: "1", delete: "0", duplicate: "0" }),
], [
    { type: "view", edit: true, create: true, delete: true, duplicate: true },
    { type: "view", edit: false, create: false, delete: false, duplicate: false },
    { type: "view", edit: true, create: true, delete: false, duplicate: false },
]);
check("viewReadonly inputs", [
    viewReadonly({}), viewReadonly({ props: { readonly: true } }),
    viewReadonly({ params: { readonly: true } }), viewReadonly({ params: { readOnly: true } }),
    viewReadonly({ params: { mode: "readonly" } }), viewReadonly({ params: { mode: "read" } }),
    viewReadonly({ params: { mode: "edit" } }), viewReadonly({ context: { edit: false } }),
    viewReadonly({ context: { edit: "0" } }), viewReadonly({ context: { edit: true } }),
    viewReadonly({ view: { canEdit: false } }), viewReadonly({ view: { canEdit: true } }),
    viewReadonly({ view: { activeActions: { edit: false } } }),
    viewReadonly({ view: { activeActions: { edit: true } } }),
], [false, true, true, true, true, true, false, true, true, false, true, false, true, false]);
check("listEditableMode", [
    listEditableMode({ editable: "top" }, {}), listEditableMode({ editable: "bottom" }, {}),
    listEditableMode({ editable: true }, {}), listEditableMode({ editable: "1" }, {}),
    listEditableMode({ editable: "false" }, {}), listEditableMode({}, {}),
    listEditableMode({ editable: "bottom" }, { props: { readonly: true } }),
    listEditableMode({ editable: "bottom" }, { context: { edit: false } }),
    listEditableMode({ editable: "bottom", canEdit: false }, {}),
    listEditableMode({ editable: "bottom", activeActions: { edit: false } }, {}),
    listEditableMode({ editable: "bottom" }, { params: { mode: "read" } }),
    listEditableMode({ editable: "bottom" }, { params: { mode: "edit" } }),
], ["top", "bottom", "bottom", "bottom", "", "", "", "", "", "", "", "bottom"]);
check("list actions", [
    listCanCreate({ canCreate: true }, {}), listCanCreate({ canCreate: false }, {}),
    listCanCreate({}, { context: { create: false } }), listCanCreate({}, { props: { readonly: true } }),
    listCanCreate({ activeActions: { create: false, edit: true } }, {}),
    listCanDelete({ canDelete: true }, {}), listCanDelete({ canDelete: false }, {}),
    listCanDelete({}, { context: { delete: "0" } }), listCanDelete({}, { context: { edit: false } }),
    listCanEdit({}, {}), listCanEdit({}, { context: { edit: false } }),
    listActionAllowed("edit", { canEdit: false }, {}),
], [true, false, false, false, false, true, false, false, false, true, false, false]);
check("listColumnEditable", [
    listColumnEditable({ name: "name", kind: "char", widget: "char" }),
    listColumnEditable({ name: "amount", kind: "float", widget: "monetary" }),
    listColumnEditable({ name: "state", kind: "selection", widget: "selection" }),
    listColumnEditable({ name: "active", kind: "boolean", widget: "boolean" }),
    listColumnEditable({ name: "partner_id", kind: "many2one", widget: "many2one" }),
    listColumnEditable({ name: "name", kind: "char", widget: "char", readonly: true }),
    listColumnEditable({ name: "html", kind: "text", widget: "html" }),
    listColumnEditable({ name: "code", kind: "text", widget: "ace" }),
    listColumnEditable({ name: "tags", kind: "many2many", widget: "many2many_tags" }),
    listColumnEditable({ name: "lines", kind: "one2many", widget: "one2many" }),
    listColumnEditable({ name: "w", kind: "widget", isWidget: true }),
    listColumnEditable(null),
], [true, true, true, true, true, false, false, false, false, false, false, false]);
const editColumns = [
    { name: "name", kind: "char", widget: "char" },
    { name: "amount", kind: "float", widget: "monetary" },
    { name: "partner_id", kind: "many2one", widget: "many2one" },
    { name: "code", kind: "text", widget: "ace" },
    { name: "display_name", kind: "char", widget: "char", readonly: true },
];
check("listDraftWriteValues existing row", [
    listDraftWriteValues(editColumns, { name: "Old", amount: 1, partner_id: [5, "P"] }, { name: "New", amount: 1, partner_id: { id: 7, display_name: "Q" }, code: "x", display_name: "ignored" }),
    listDraftWriteValues(editColumns, { name: "Same" }, { name: "Same" }),
    listDraftWriteValues(editColumns, {}, { partner_id: false }),
    listDraftWriteValues(editColumns, {}, null),
    listDraftWriteValues(null, {}, { name: "x" }),
], [
    { name: "New", partner_id: 7 },
    {},
    { partner_id: false },
    {},
    {},
]);
check("listDraftWriteValues new row", [
    listDraftWriteValues(editColumns, { name: "Default" }, { name: "Default", amount: 3, code: "x" }, { isNew: true }),
    listDraftWriteValues(editColumns, {}, { partner_id: [9, "R"] }, { isNew: true }),
], [
    { name: "Default", amount: 3 },
    { partner_id: 9 },
]);

const passed = checks.filter((item) => item.ok).length;
if (passed !== checks.length) {
    console.error(`web views pure vector replay: ${passed}/${checks.length} checks PASS`);
    process.exit(1);
}
console.log(`web views pure vector replay: ${passed}/${checks.length} checks PASS`);
