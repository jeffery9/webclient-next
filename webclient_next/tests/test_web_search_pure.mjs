// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the search & navigation pure helpers. Only statement-free modules are loaded.
import {
    ClientError, SEARCH_LIMITS, FAVORITE_PREFIX, defaultOperator, orDomains,
    namesFavorite, decodeFavorite, favoriteStore,
    validateSearchValue, normalizeSearchValue, fieldDomainFor,
    encodePath, decodePath, decodeListState, SearchState,
    forwardableMenuSearchKey, menuSearchNextIndex, menuSearchEnterIndex, menuSearchAppendLimit,
    selectableAutocompleteItem, searchSubmitTargetField, searchFacetChipText, skippedFiltersNote,
    parseSearchPanelRange, decodeSearchPanelSelection, encodeSearchPanelSelection,
    searchPanelCategoryDomain, searchPanelFilterDomain, searchPanelDomain,
    unavailablePanelMessage, UNAVAILABLE_PANEL_MESSAGE, PanelCompatibilityError,
    readSectionsPanel, searchPanelDefaults,
    sectionsPanelForView, searchPanelSelectionState, searchPanelBadgeCount, searchPanelTree, searchPanelDisplayLabel,
    GROUPABLE_KINDS, GROUP_INTERVALS, MAX_FAVORITES,
    decodeGroupableFields, buildGroupByCatalogue,
    resolveCommandQuery, orderCommands, commandEmptyMessage, commandArrowIndex, commandInvocationKind,
    readDashboard, dropAbsentDashboardFilters, dashboardMetricIcon, validateDashboardResponse,
    admitRequestContext, parseDashboardCard, mergeDashboardLayout,
    parsePagerRange, pagerBounds, pagerTargetOffset,
    columnWidthRule, fitColumns, columnClampWidth, columnMeasureSpec, columnManualMin,
    decodeSavedColumnChoices, columnChoicePlan, decodeImpexRights, MAX_EXPORT_RECORDS,
    validateExportRecordCount, SELECT_ALL_LIMIT, buildActionActiveContext, resolveSelectAllIds,
    loadAvailablePrintItems,
    admitCogToolbar, admitCogRegistry, cogRegistryDisplayed, cogActionItems, cogPrintItems, cogMenuItems, cogActionPlan,
    COG_STATIC_GROUP, COG_PRINT_GROUP, COG_ACTIONS_GROUP, COG_ITEM_LIMIT,
    CONTROL_PANEL_LAYOUTS, CONTROL_PANEL_VIEW_TYPES, CONTROL_PANEL_ENTRY_LIMIT,
    CONTROL_PANEL_DISPLAY_KEYS, admitControlPanelDisplay, controlPanelPagerProps,
    pagerEditBounds, controlPanelViewEntries, controlPanelCycleTarget, admitControlPanelExtensions,
    NAVIGATION_KEY, NAV_MAX_ENTRIES, BreadcrumbTrail, trailMatchesRoute, nextTrailIndex,
    decodeStoredCrumb, decodeNavigationSnapshot, encodeNavigationSnapshot,
} from "../static/src/js/web_search_pure.js";
import { decodeExpressionAst } from "../static/src/js/web_forms_pure.js";

const checks = [];
const check = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const throws = (name, fn, code, message) => {
    try {
        const value = fn();
        checks.push({ name, ok: false });
        console.error(`  FAIL ${name}: no throw (got ${JSON.stringify(value)})`);
    } catch (error) {
        const ok = (!code || error.code === code) && (!message || error.message === message);
        checks.push({ name, ok });
        if (!ok) console.error(`  FAIL ${name}: code=${error.code} message=${error.message}`);
    }
};
const throwsAsync = async (name, fn, code, includes) => {
    try {
        await fn();
        checks.push({ name, ok: false });
        console.error(`  FAIL ${name}: no rejection`);
    } catch (error) {
        const ok = (!code || error.code === code) && (!includes || error.message.includes(includes));
        checks.push({ name, ok });
        if (!ok) console.error(`  FAIL ${name}: code=${error.code} message=${error.message}`);
    }
};

// ---- fields used by validation / state ---------------------------------------------------
const fields = new Map([
    ["name", { name: "name", label: "Name", kind: "char" }],
    ["active", { name: "active", label: "Active", kind: "boolean" }],
    ["amount", { name: "amount", label: "Amount", kind: "float" }],
    ["count", { name: "count", label: "Count", kind: "integer" }],
    ["state", { name: "state", label: "State", kind: "selection", selection: [["open", "Open"], ["done", "Done"]] }],
    ["partner_id", { name: "partner_id", label: "Customer", kind: "many2one" }],
    ["date", { name: "date", label: "Date", kind: "date" }],
    ["when", { name: "when", label: "When", kind: "datetime" }],
    ["tags", { name: "tags", label: "Tags", kind: "many2many" }],
    ["binary", { name: "binary", label: "File", kind: "binary" }],
]);

// ---- favorites ---------------------------------------------------------------------------
const fav = decodeFavorite({
    id: 7, name: "My open orders", domain: [["state", "=", "open"]], group_by: ["state"],
    sort: ["date desc"], is_default: true, shared: false, own: true,
});
check("favorite decoded id string", fav.id, "7");
check("favorite decoded flags", [fav.isDefault, fav.isShared, fav.isOwn, fav.isActive], [true, false, true, false]);
check("favorite decoded domain", fav.domain, [["state", "=", "open"]]);
check("favorite decoded grouping", fav.groupBy, ["state"]);
const favProblem = decodeFavorite({ id: 8, name: "Broken", problem: "field removed", is_default: false, shared: true, own: false });
check("favorite problem shape", favProblem, { id: "8", name: "Broken", isDefault: false, isShared: true, isOwn: false, isActive: false, domain: [], groupBy: [], sort: [], problem: "field removed" });
throws("favorite rejects id 0", () => decodeFavorite({ id: 0, name: "x", is_default: false, shared: false, own: false }), "server");
throws("favorite rejects non-object", () => decodeFavorite(null), "server");
check("namesFavorite prefix", namesFavorite(new URLSearchParams({ search_filters: JSON.stringify([FAVORITE_PREFIX + "7"]) })), true);
check("namesFavorite plain", namesFavorite(new URLSearchParams({ search_filters: JSON.stringify(["filter_active"]) })), false);
check("namesFavorite malformed", namesFavorite(new URLSearchParams({ search_filters: "not-json" })), false);
const rpcCalls = [];
const fakeRpc = {
    call: async (model, method, args, options) => {
        rpcCalls.push([model, method, args, options]);
        if (method === "app_get_favorites") return [{ id: 1, name: "Saved", domain: [], group_by: [], sort: [], is_default: false, shared: false, own: true }];
        if (method === "create_or_replace") return { id: 2, name: args.name, domain: args.domain, group_by: args.group_by, sort: [], is_default: args.is_default, shared: args.shared, own: true };
        return true;
    },
};
const store = favoriteStore(fakeRpc, "sale.order", 26, { lang: "en" });
const loadedFavorites = await store.load();
check("favoriteStore load", loadedFavorites[0].name, "Saved");
const savedFavorite = await store.save({ name: "Draft", domain: [["state", "=", "draft"]], groupBy: ["date:month"], isDefault: true, isShared: false });
check("favoriteStore save id", savedFavorite.id, "2");
check("favoriteStore save call write", rpcCalls[1][3], { write: true });
check("favoriteStore save group_by", rpcCalls[1][2].group_by, ["date:month"]);
await store.remove("2");
check("favoriteStore remove ids", rpcCalls[2][2].ids, [2]);

// ---- value validation & domain construction ----------------------------------------------
check("validate integer", validateSearchValue(fields, "count", "=", "42"), 42);
check("validate float exponent", validateSearchValue(fields, "amount", ">=", "1.5e2"), 150);
check("validate many2one", validateSearchValue(fields, "partner_id", "=", "12"), 12);
check("validate boolean text", validateSearchValue(fields, "active", "=", "true"), true);
check("validate selection key", validateSearchValue(fields, "state", "=", "open"), "open");
check("validate date", validateSearchValue(fields, "date", "=", "2026-01-15"), "2026-01-15");
check("validate datetime", validateSearchValue(fields, "when", "=", "2026-01-15 10:20:30"), "2026-01-15 10:20:30");
check("validate ilike relation term", validateSearchValue(fields, "tags", "ilike", " urgent "), "urgent");
check("normalize selection label", normalizeSearchValue(fields, "state", " OPEN "), "open");
check("normalize trims text", normalizeSearchValue(fields, "name", "  foo  "), "foo");
throws("validate unknown field", () => validateSearchValue(fields, "nope", "=", "1"), "validation", "Unknown field 'nope'.");
throws("validate unsupported operator", () => validateSearchValue(fields, "name", "~", "x"), "validation", "Unsupported operator '~'.");
throws("validate ilike integer refused", () => validateSearchValue(fields, "count", "ilike", "1"), "validation", "Invalid operator for Count.");
throws("validate many2one zero", () => validateSearchValue(fields, "partner_id", "=", 0), "validation");
throws("validate boolean bad op", () => validateSearchValue(fields, "active", ">", true), "validation");
throws("validate boolean bad value", () => validateSearchValue(fields, "active", "=", "yes"), "validation");
throws("validate selection label refused as key", () => validateSearchValue(fields, "state", "=", "Open"), "validation");
throws("validate bad date", () => validateSearchValue(fields, "date", "=", "2026-02-30"), "validation");
throws("validate binary unsupported", () => validateSearchValue(fields, "binary", "=", "x"), "unsupported", "Searching binary fields is not supported.");
check("fieldDomainFor single", fieldDomainFor(fields, "state", ["open"], "="), [["state", "=", "open"]]);
check("fieldDomainFor two values", fieldDomainFor(fields, "state", ["open", "done"], "="),
    ["|", ["state", "=", "open"], ["state", "=", "done"]]);
check("defaultOperator integer reused", defaultOperator({ kind: "integer" }), "=");
check("orDomains reused", orDomains([[["a", "=", 1]], [["b", "=", 2]]]), ["|", ["a", "=", 1], ["b", "=", 2]]);
check("search limits reused", [SEARCH_LIMITS.ITEMS, SEARCH_LIMITS.DECLARED], [32, 64]);

// ---- list group state --------------------------------------------------------------------
const legacy = decodeListState(["state_id", "date:month"]);
check("list state legacy", [legacy.v, legacy.by, legacy.offset, legacy.order], [1, ["state_id", "date:month"], 0, ""]);
const pathEncoded = encodePath([["state_id", "open"], ["count", 5]]);
check("encode/decode path roundtrip", decodePath(pathEncoded), [["state_id", "open"], ["count", 5]]);
const versioned = decodeListState({ v: 1, by: ["state_id"], offset: 40, limit: 80, order: "date desc",
    open: [{ path: encodePath([["state_id", "open"]]), offset: 20 }] });
check("list state versioned", [versioned.offset, versioned.limit, versioned.order, versioned.open.length], [40, 80, "date desc", 1]);
throws("list state duplicate grouping", () => decodeListState(["a", "a"]), "validation");
throws("list state bad order", () => decodeListState({ v: 1, by: ["a"], offset: 0, order: "date sideways", open: [] }), "validation");
throws("list state wrong path depth", () => decodeListState({ v: 1, by: ["a"], offset: 0, order: "", open: [{ path: encodePath([["a", 1], ["b", 2]]), offset: 0 }] }), "validation");

// ---- SearchState facets/filters/domain ---------------------------------------------------
const now = new Date(2026, 0, 15, 12, 0, 0);
const state = new SearchState({
    model: "sale.order", fields, now,
    filters: [{ id: "filter_mine", description: "My Orders", domain: [["user_id", "=", 7]], isActive: false }],
    skippedFilters: [{ description: "Hidden", reason: "not available" }],
});
check("state active filters", state.getFilters().filter((f) => f.id.startsWith("filter_active") || f.id.startsWith("filter_archived")).length, 2);
check("state date filters count", state.getFilters().filter((f) => f.type === "dateFilter").length, 2);
const dateFilter = state.getFilters().find((f) => f.id === "filter_date_date");
check("state month option domain", dateFilter.dateOptions[0].domain, [["date", ">=", "2026-01-01"], ["date", "<", "2026-02-01"]]);
check("state last year option", dateFilter.dateOptions[3].domain, [["date", ">=", "2025-01-01"], ["date", "<", "2026-01-01"]]);
check("state datetime option formats time", state.getFilters().find((f) => f.fieldName === "when").dateOptions[0].domain,
    [["when", ">=", "2026-01-01 00:00:00"], ["when", "<", "2026-02-01 00:00:00"]]);
check("state skipped filters", state.getSkippedFilters(), [{ description: "Hidden", reason: "not available" }]);
throws("state duplicate declared filter", () => state.addDeclaredFilters([{ id: "filter_mine", description: "Dup", domain: [], isActive: false }]), "validation");

state.addFieldFacet("state", "Open");
check("selection label maps to key", state.getFacets()[0].values, ["open"]);
check("selection facet domain", state.getFacets()[0].domain, [["state", "=", "open"]]);
state.addFieldFacet("state", "open");
check("duplicate value not added", state.getFacets()[0].values, ["open"]);
state.addFieldFacet("state", "done");
check("second value appended", state.getFacets()[0].values, ["open", "done"]);
check("multi-value domain", state.getFacets()[0].domain, ["|", ["state", "=", "open"], ["state", "=", "done"]]);
check("valueLabel selection", state.valueLabel("state", "=", "open"), "Open");
state.addFieldFacet("partner_id", "42", "=", "Azure Interior");
check("valueLabel many2one display", state.valueLabel("partner_id", "=", "42"), "Azure Interior");
check("valueLabel many2one fallback", state.valueLabel("partner_id", "=", "99"), "#99");
throws("state invalid value leaves facets", () => state.addFieldFacet("count", "abc"), "validation");
check("state facet count after refused value", state.getFacets().length, 2);
state.addFieldFacet("name", "alpha", "ilike");
const nameFacet = state.getFacets().find((f) => f.fieldName === "name");
state.moveFieldFacet(nameFacet.id, "alpha", "tags", "beta");
check("move removes source facet", state.getFacets().some((f) => f.fieldName === "name"), false);
check("move creates destination", state.getFacets().find((f) => f.fieldName === "tags").domain, [["tags", "ilike", "beta"]]);
const stateFacet = state.getFacets().find((f) => f.fieldName === "state");
throws("chosen selection facet cannot move", () => state.moveFieldFacet(stateFacet.id, "open", "name", "x"), "validation");
state.editFieldFacet(stateFacet.id, "done");
check("edit field facet values", state.getFacets().find((f) => f.fieldName === "state").values, ["done"]);
state.editFieldFacet(stateFacet.id, "   ");
check("edit empty removes facet", state.getFacets().some((f) => f.fieldName === "state"), false);

state.toggleFilter("filter_mine");
check("toggle filter active", state.getFilters().find((f) => f.id === "filter_mine").isActive, true);
check("toggle filter adds facet", state.getFacets().some((f) => f.id === "filter_mine"), true);
state.toggleFilter("filter_mine");
check("toggle filter removes facet", state.getFacets().some((f) => f.id === "filter_mine"), false);
check("toggle filter deactivated", state.getFilters().find((f) => f.id === "filter_mine").isActive, false);
state.toggleDateOption("filter_date_date", "date_date_month");
const dateFacet = state.getFacets().find((f) => f.id === "filter_date_date:date_date_month");
check("date option facet title", dateFacet.title, "Date: This Month");
check("date option facet values", dateFacet.values, ["This Month"]);
check("date option filter active", state.getFilters().find((f) => f.id === "filter_date_date").isActive, true);
state.toggleDateOption("filter_date_date", "date_date_month");
check("date option off", state.getFacets().some((f) => f.id === "filter_date_date:date_date_month"), false);
check("date filter deactivated", state.getFilters().find((f) => f.id === "filter_date_date").isActive, false);
throws("toggle date option unknown", () => state.toggleDateOption("filter_date_date", "bogus"), "validation");
throws("toggle filter date filter", () => state.toggleFilter("filter_date_date"), "validation");

state.addCustomFilter("count", "=", "5");
const customFacet = state.getFacets().at(-1);
check("custom filter description", customFacet.title, 'Count = "5"');
check("custom filter domain typed", customFacet.domain, [["count", "=", 5]]);
check("custom filter appears in filters", state.getFilters().some((f) => f.id.startsWith("custom_") && f.custom), true);
const lastFacet = state.removeLastFacet();
check("removeLastFacet returns clone", lastFacet.id, customFacet.id);
check("removeLastFacet drops custom filter", state.getFilters().some((f) => f.id === customFacet.id), false);
check("removeLastFacet empty returns null", (() => { const s = new SearchState({ fields, now }); return s.removeLastFacet(); })(), null);

const domainState = new SearchState({ fields, now, initialDomain: [["company_id", "=", 1]] });
domainState.addFieldFacet("name", "abc");
domainState.toggleFilter("filter_active");
check("state getDomain initial plus facets", domainState.getDomain(),
    [["company_id", "=", 1], ["name", "ilike", "abc"], ["active", "=", true]]);
domainState.toggleFilter("filter_archived");
const groupedDomain = domainState.getDomain();
check("same group filter combined or", groupedDomain.includes("|"), true);
domainState.clearAll();
check("clearAll empties facets", domainState.getFacets(), []);
check("clearAll clears active flags", domainState.getFilters().filter((f) => f.isActive).length, 0);

const fullState = new SearchState({ fields, now });
for (let i = 0; i < 32; i++) fullState.addCustomFilter("count", "=", String(i));
throws("facet capacity 32", () => fullState.addCustomFilter("count", "=", "99"), "validation", "Invalid search: at most 32 facets.");
const valueCap = new SearchState({ fields, now });
for (let i = 0; i < 32; i++) valueCap.addFieldFacet("name", `v${i}`);
throws("facet value capacity 32", () => valueCap.addFieldFacet("name", "overflow"), "validation", "Invalid search values: at most 32.");

// ---- SearchState group by ----------------------------------------------------------------
const catalogue = {
    items: [
        { id: "groupby_stage", description: "Stage", fieldName: "state" },
        { id: "groupby_date", description: "Date", fieldName: "date", interval: "month" },
    ],
    fields: [
        { name: "state", label: "Stage", kind: "selection", selection: null },
        { name: "date", label: "Date", kind: "date", selection: null },
        { name: "amount", label: "Amount", kind: "integer", selection: null },
    ],
    skipped: [{ description: "Old", reason: "not groupable" }],
};
const gb = new SearchState({ fields, now, groupBy: { persist: true, multiple: true, maxLevels: 2 } });
check("groupBy initially unavailable until catalogue", gb.groupByReady(), false);
throws("toggle groupby before catalogue", () => gb.toggleGroupBy("groupby_stage"), "validation");
gb.setCatalogue(catalogue);
check("groupBy ready", gb.groupByReady(), true);
check("catalogue skipped", gb.getSkippedGroupBys(), [{ description: "Old", reason: "not groupable" }]);
check("groupBys initial inactive", gb.getGroupBys().map((i) => i.isActive), [false, false]);
gb.toggleGroupBy("groupby_stage");
check("toggle groupby activates", gb.getGroupBys().map((i) => i.isActive), [true, false]);
check("groupBy facet values", gb.getFacets()[0].values, ["Stage"]);
check("getGroupBy first", gb.getGroupBy(), ["state"]);
gb.addCustomGroupBy("amount");
check("groupBy multiple levels", gb.getGroupBy(), ["state", "amount"]);
check("groupBy separator", gb.getFacets()[0].separator, ">");
check("groupBy values order", gb.getFacets()[0].values, ["Stage", "Amount"]);
throws("groupBy max levels", () => gb.addCustomGroupBy("date:month"), "validation", "Invalid group by: at most 2 fields.");
gb.toggleGroupBy("groupby_stage");
check("remove first group keeps second", gb.getGroupBy(), ["amount"]);
gb.addCustomGroupBy("date:month");
check("custom date interval label", gb.getGroupBys().find((i) => i.id === "custom:date:month").description, "Date: Month");
check("custom groupBy flags", gb.getGroupBys().find((i) => i.id === "custom:date:month").custom, true);
throws("persisted date needs interval", () => { const s = new SearchState({ fields, now, groupBy: { persist: true, multiple: true } }); s.setCatalogue(catalogue); s.addCustomGroupBy("date"); }, "validation");
throws("bad interval refused", () => gb.addCustomGroupBy("date:century"), "validation");
const singleGb = new SearchState({ fields, now, groupBy: { persist: false } });
singleGb.setCatalogue(catalogue);
singleGb.toggleGroupBy("groupby_stage");
throws("nested group refused when single", () => singleGb.addCustomGroupBy("amount"), "unsupported");
const noGb = new SearchState({ fields, now });
throws("no groupBy loader unsupported", () => noGb.toggleGroupBy("any"), "unsupported", "Grouped lists are not available yet.");
gb.addCustomGroupBy("amount"); // active currently ["date:month"], becomes 2 levels
check("groupBy custom specs", gb.getGroupBy(), ["amount", "date:month"]);
gb.addCustomGroupBy("amount");
check("duplicate group spec no-op", gb.getGroupBy(), ["amount", "date:month"]);

// ---- SearchState serialization / URL loading ---------------------------------------------
const ser = new SearchState({ fields, now, groupBy: { persist: true, multiple: true, maxLevels: 6 } });
ser.setCatalogue(catalogue);
ser.addFieldFacet("name", "abc");
ser.toggleFilter("filter_active");
ser.toggleDateOption("filter_date_date", "date_date_month");
ser.addCustomFilter("count", "=", "5");
ser.toggleGroupBy("groupby_date");
const params = new URLSearchParams({ search: "old text", other: "keep" });
ser.serializeToUrlParams(params);
check("serialized search_facets", JSON.parse(params.get("search_facets")),
    [{ field: "name", values: ["abc"], operator: "ilike" }]);
check("serialized search_filters", JSON.parse(params.get("search_filters")),
    ["filter_active", "filter_date_date:date_date_month", { field: "count", operator: "=", value: 5 }]);
check("serialized search_groupby", JSON.parse(params.get("search_groupby")), ["date:month"]);
check("serialized deletes search", params.has("search"), false);
check("serialized keeps other", params.get("other"), "keep");
const keepEmpty = new SearchState({ fields, now });
keepEmpty.keepEmptySearch();
keepEmpty.serializeToUrlParams(params);
check("keepEmpty writes empty filters", params.get("search_filters"), "[]");

const loader = new SearchState({ fields, now, groupBy: { persist: true, multiple: true } });
loader.setCatalogue(catalogue);
const loadParams = new URLSearchParams({
    search_facets: JSON.stringify([{ field: "state", values: ["open"], operator: "=" }]),
    search_filters: JSON.stringify(["filter_active", "filter_date_date:date_date_month", { field: "count", operator: "=", value: 5 }]),
    search_groupby: JSON.stringify(["state", "date:month"]),
});
check("loadFromUrlParams returns loaded", loader.loadFromUrlParams(loadParams), true);
check("loaded facets count", loader.getFacets().length, 5);
check("loaded selection value", loader.getFacets().find((f) => f.type === "field").values, ["open"]);
check("loaded grouping", loader.getGroupBy(), ["state", "date:month"]);
check("loaded list state by", loader.listState.by, ["state", "date:month"]);
check("no search params returns false", loader.loadFromUrlParams(new URLSearchParams({ other: "1" })), false);
throws("load duplicate param refused", () => loader.loadFromUrlParams(new URLSearchParams({ search_facets: "[]&search_facets=[]" })), "validation");
throws("load bad JSON refused", () => { const p = new URLSearchParams(); p.set("search_filters", "{"); return loader.loadFromUrlParams(p); }, "validation");
throws("load duplicate item refused", () => loader.loadFromUrlParams(new URLSearchParams({ search_facets: JSON.stringify([{ field: "name", values: ["a"] }, { field: "name", values: ["a"] }]) })), "validation");
throws("load unknown field refused", () => loader.loadFromUrlParams(new URLSearchParams({ search_facets: JSON.stringify([{ field: "nope", values: ["a"] }]) })), "validation");
const noPersist = new SearchState({ fields, now, groupBy: { persist: false } });
throws("load grouping unsupported when not persisted",
    () => noPersist.loadFromUrlParams(new URLSearchParams({ search_groupby: JSON.stringify(["state"]) })), "unsupported");
check("load empty grouping allowed when not persisted",
    noPersist.loadFromUrlParams(new URLSearchParams({ search_groupby: "[]" })), true);

// ---- SearchState favorites ---------------------------------------------------------------
const favoriteState = new SearchState({ fields, now, groupBy: { persist: true, multiple: true } });
favoriteState.setCatalogue(catalogue);
favoriteState.setFavoritesDeclared(true);
favoriteState.setFavorites([
    { id: "1", name: "Open", domain: [["state", "=", "open"]], groupBy: ["state"], isDefault: true, isOwn: true, isShared: false },
    { id: "2", name: "Broken", domain: [], groupBy: [], isDefault: false, isOwn: true, isShared: false, problem: "missing field" },
]);
check("favorites initial inactive", favoriteState.getFavorites().map((f) => f.isActive), [false, false]);
favoriteState.addFieldFacet("name", "before");
favoriteState.toggleFavorite("1");
check("toggle favorite resets other facets", favoriteState.getFacets().map((f) => f.type), ["favorite"]);
check("favorite facet values", favoriteState.getFacets()[0].values, ["Open"]);
check("favorite facet groupByFields", favoriteState.getFacets()[0].groupByFields, ["state"]);
check("favorite active in list", favoriteState.getFavorites()[0].isActive, true);
check("getGroupBy favorite fallback", favoriteState.getGroupBy(), ["state"]);
check("defaultFavorite", favoriteState.defaultFavorite().name, "Open");
favoriteState.toggleFavorite("1");
check("favorite removal", favoriteState.getFacets(), []);
throws("favorite problem refuses apply", () => favoriteState.toggleFavorite("2"), "unsupported");
throws("unknown favorite", () => favoriteState.toggleFavorite("9"), "validation");
const multiDefault = new SearchState({ fields, now });
multiDefault.setFavoritesDeclared(true);
multiDefault.setFavorites([
    { id: "1", name: "A", domain: [], groupBy: [], isDefault: true, isOwn: true, isShared: false },
    { id: "2", name: "B", domain: [], groupBy: [], isDefault: true, isOwn: true, isShared: false },
]);
throws("several default favorites refused", () => multiDefault.defaultFavorite(), "validation", undefined);
const favLoader = new SearchState({ fields, now });
favLoader.setFavoritesDeclared(true);
favLoader.setFavorites([{ id: "1", name: "Open", domain: [["state", "=", "open"]], groupBy: [], isDefault: false, isOwn: true, isShared: false }]);
check("load favorite from address", favLoader.loadFromUrlParams(new URLSearchParams({ search_filters: JSON.stringify([FAVORITE_PREFIX + "1"]) })), true);
check("favorite facet from address", favLoader.getFacets()[0].favoriteId, "1");

// ---- search-panel helpers ----------------------------------------------------------------
const panelSections = [
    { id: 1, kind: "category", hierarchize: true, field: { name: "company_id", kind: "many2one" }, default_values: [], label: "Company" },
    { id: 2, kind: "category", hierarchize: false, field: { name: "state", kind: "selection" }, default_values: [], label: "State" },
    { id: 3, kind: "filter", field: { name: "tag_ids", kind: "many2many" }, default_values: [], label: "Tags" },
];
const panelRange = parseSearchPanelRange({
    parent_field: "parent_id",
    values: [
        { id: 1, display_name: "Root", __count: 2, parent_id: false },
        { id: 2, display_name: "", __count: 0, parent_id: [1] },
        { id: null, display_name: "skip" },
        { id: "s3", display_name: "Other", parent_id: [false], group_id: 4, group_name: "G" },
    ],
});
check("panel range parentField", panelRange.parentField, "parent_id");
check("panel range values length", panelRange.values.length, 3);
check("panel range count", panelRange.values[0].count, 2);
check("panel range parent id from list", panelRange.values[1].parentId, 1);
check("panel range label fallback", panelRange.values[1].label, "2");
check("panel range parent false", panelRange.values[2].parentId, false);
check("panel range group fields", [panelRange.values[2].groupId, panelRange.values[2].groupName], [4, "G"]);
check("panel range error message", parseSearchPanelRange({ error_msg: "Access denied" }), { parentField: false, values: [], error: "Access denied" });
throws("panel range non-object", () => parseSearchPanelRange(null), "server");
throws("panel range missing values", () => parseSearchPanelRange({}), "server");

const decodedSelection = decodeSearchPanelSelection(JSON.stringify({ 1: [5], 3: [2, 4] }), panelSections);
check("panel selection category", decodedSelection.activeCategories.get(1), 5);
check("panel selection filter", [...decodedSelection.activeFilters.get(3)], [2, 4]);
check("panel selection encode roundtrip", encodeSearchPanelSelection(decodedSelection.activeCategories, decodedSelection.activeFilters), '{"1":[5],"3":[2,4]}');
throws("panel selection unknown section", () => decodeSearchPanelSelection('{"9":[1]}', panelSections), "validation", "Invalid navigation parameter: search_panel.");
throws("panel selection category multiple", () => decodeSearchPanelSelection('{"1":[1,2]}', panelSections), "validation");
throws("panel selection wrong type", () => decodeSearchPanelSelection('{"1":["5"]}', panelSections), "validation");
check("panel category domain child_of", searchPanelCategoryDomain(panelSections, new Map([[1, 5], [2, "open"]]), undefined),
    [["company_id", "child_of", 5], ["state", "=", "open"]]);
check("panel category domain exclude", searchPanelCategoryDomain(panelSections, new Map([[1, 5]]), 1), []);
check("panel filter domain in", searchPanelFilterDomain(panelSections, new Map([[3, new Set([2, 4])]]), undefined), [["tag_ids", "in", [2, 4]]]);
check("panel combined domain", searchPanelDomain(panelSections, new Map([[2, "open"]]), new Map([[3, new Set([1])]])),
    [["state", "=", "open"], ["tag_ids", "in", [1]]]);

// ---- search panel view helpers (search-panel.ts) ----------------------------------------
const panelForView = { kind: "sections", version: 1, viewTypes: ["list", "kanban"], sections: panelSections, notice: null };
check("sectionsPanelForView applies", sectionsPanelForView("kanban", [undefined, panelForView]) === panelForView, true);
check("sectionsPanelForView other type", sectionsPanelForView("pivot", [panelForView]), undefined);
check("sectionsPanelForView first candidate wins", sectionsPanelForView("list", [{ kind: "selection" }, panelForView]), undefined);
check("sectionsPanelForView none", sectionsPanelForView("list", []), undefined);
const panelDefaultsState = searchPanelSelectionState(panelForView, "");
check("panel selection state defaults", [panelDefaultsState.activeCategories.size, panelDefaultsState.activeFilters.size], [0, 0]);
const panelExplicitState = searchPanelSelectionState(panelForView, '{"2":["open"],"3":[1,2]}');
check("panel selection state explicit", [panelExplicitState.activeCategories.get(2), [...panelExplicitState.activeFilters.get(3)]], ["open", [1, 2]]);
throws("panel selection state invalid", () => searchPanelSelectionState(panelForView, '{"9":[1]}'), "validation");
check("panel badge count", searchPanelBadgeCount(panelForView, new Map([[1, 5]]), new Map([[3, new Set([2, 4])]])), 3);
check("panel badge count empty", searchPanelBadgeCount(panelForView, new Map(), new Map()), 0);
const treeValues = [
    { id: 1, label: "Root", parentId: false },
    { id: 2, label: "Root / Child", parentId: 1 },
    { id: 3, label: "Root / Child / Leaf", parentId: 2 },
    { id: 4, label: "Other", parentId: 9 },
];
const panelTree = searchPanelTree(treeValues, true, "parent_id");
check("panel tree roots", panelTree.roots.map((item) => item.id), [1, 4]);
check("panel tree children", panelTree.children.get(1).map((item) => item.id), [2]);
check("panel tree grandchildren", panelTree.children.get(2).map((item) => item.id), [3]);
check("panel tree orphan root", panelTree.children.get("ROOT").map((item) => item.id), [1, 4]);
check("panel tree auto expand", panelTree.autoExpand, undefined);
check("panel tree auto expand single", searchPanelTree([{ id: 1, label: "A", parentId: false }, { id: 2, label: "B", parentId: 1 }], true, "parent_id").autoExpand, 1);
check("panel tree flat", searchPanelTree([{ id: 1, label: "A" }, { id: 2, label: "B" }], false, false).roots.map((item) => item.id), [1, 2]);
check("panel tree flat no expand", searchPanelTree([{ id: 1, label: "A" }, { id: 2, label: "B" }], false, false).autoExpand, undefined);
check("panel display label nested", searchPanelDisplayLabel("Root / Child / Leaf", true, "parent_id", 2), "Leaf");
check("panel display label root", searchPanelDisplayLabel("Root / Child", true, "parent_id", 0), "Root / Child");
check("panel display label flat", searchPanelDisplayLabel("Root / Child", false, "parent_id", 1), "Root / Child");

// ---- group-by catalogue ------------------------------------------------------------------
const rawFields = {
    name: { string: "Name", type: "char", groupable: true },
    id: { string: "ID", type: "integer", groupable: true },
    active: { string: "Active", type: "boolean", groupable: false },
    state: { string: "State", type: "selection", groupable: true, selection: [["open", "Open"]] },
    date: { string: "Date", type: "date", groupable: true },
    amount: { string: "Amount", type: "integer", groupable: true, aggregator: "sum" },
    line_ids: { string: "Lines", type: "one2many", groupable: true },
};
const decodedFields = decodeGroupableFields(rawFields, false);
check("groupable kinds constant", GROUPABLE_KINDS, ["boolean", "char", "integer", "selection", "many2one"]);
check("groupable keeps allowed", [...decodedFields.groupable.keys()], ["name", "state", "amount"]);
check("groupable excludes id reason", decodedFields.excluded.get("id"), "the server cannot group by it");
check("groupable excludes one2many reason", decodedFields.excluded.get("line_ids"), "grouping by one2many fields is not available yet");
check("groupable excludes unflagged date", decodedFields.excluded.get("date"), "grouping by date fields is not available yet");
check("groupable selection pairs", decodedFields.groupable.get("state").selection, [["open", "Open"]]);
check("groupable no aggregates unless intervals", decodedFields.aggregates, []);
const intervalFields = decodeGroupableFields(rawFields, true);
check("interval fields include date", intervalFields.groupable.has("date"), true);
check("aggregates decoded", intervalFields.aggregates, [{ field: "amount", kind: "integer", op: "sum" }]);
throws("aggregator non numeric field refused", () => decodeGroupableFields({ x: { string: "X", type: "char", groupable: true, aggregator: "sum" } }, true), "server");
throws("bad field name refused", () => decodeGroupableFields({ "Bad-Name": { string: "X", type: "char", groupable: true } }), "server");
throws("bad selection shape refused", () => decodeGroupableFields({ state: { string: "S", type: "selection", groupable: true, selection: [["open"]] } }), "server");

const nodes = [
    { kind: "search_filter", name: "stage", label: "Stage", context: { group_by: "state" } },
    { kind: "search_filter", name: "grouped", label: "Grouped", context: { group_by: ["a", "b"] } },
    { kind: "search_filter", name: "bad", label: "Bad", context: { group_by: "nope" } },
    { kind: "search_filter", name: "date", label: "By Date", context: { group_by: "date" } },
    { kind: "search_filter", name: "stage", label: "Duplicate", context: { group_by: "name" } },
    { kind: "search_filter", name: "other", label: "Other", context: { group_by: "state", extra: 1 } },
    { kind: "search_filter", name: "boom", label: "Boom", context: { group_by: "state", boom: true } },
    { kind: "search_filter", name: "plain", label: "Plain", context: {} },
    { kind: "search_filter", name: "absent", label: "Absent", context: null },
    { kind: "group", children: [{ kind: "search_filter", name: "nested", label: "Nested", context: { group_by: "name" } }] },
];
const catalogueBuilt = buildGroupByCatalogue(nodes, (context) => {
    if (context.boom) throw new Error("cannot evaluate");
    return context;
}, intervalFields, true, true);
check("catalogue built items", catalogueBuilt.items.map((i) => i.id), ["groupby_stage", "groupby_date", "groupby_other", "groupby_nested"]);
check("catalogue default interval applied", catalogueBuilt.items.find((i) => i.id === "groupby_date").interval, "month");
check("catalogue nested node visited", catalogueBuilt.items.some((i) => i.fieldName === "name"), true);
check("catalogue skipped grouped array", catalogueBuilt.skipped.find((s) => s.description === "Grouped").reason, "it groups by several fields, which is not available yet");
check("catalogue skipped excluded field", catalogueBuilt.skipped.find((s) => s.description === "Bad").reason, "field nope is not readable here");
check("catalogue skipped duplicate name", catalogueBuilt.skipped.find((s) => s.description === "Duplicate").reason, "another item is already named stage");
check("catalogue skipped evaluate failure", catalogueBuilt.skipped.find((s) => s.description === "Boom").reason, "its context cannot be read: cannot evaluate");
check("catalogue plain context ignored", catalogueBuilt.skipped.some((s) => s.description === "Plain"), false);
check("catalogue absent context ignored", catalogueBuilt.skipped.some((s) => s.description === "Absent"), false);
const nonIntervalCatalogue = buildGroupByCatalogue(nodes, (context) => context, decodedFields, false, false);
check("catalogue interval refused when disabled", nonIntervalCatalogue.skipped.find((s) => s.description === "By Date").reason, "grouping by date fields is not available yet");
check("catalogue date skipped without intervals", nonIntervalCatalogue.items.some((i) => i.fieldName === "date"), false);

// ---- command palette / menus -------------------------------------------------------------
check("command query first char namespace", resolveCommandQuery("s order", new Set(["s"])), { namespace: "s", query: "order" });
check("command query colon namespace", resolveCommandQuery("sales:order", new Set(["sales"])), { namespace: "sales", query: "order" });
check("command query space namespace", resolveCommandQuery("sales order", new Set(["sales"])), { namespace: "sales", query: "order" });
check("command query unknown prefix", resolveCommandQuery("xyz", new Set(["sales"])), { namespace: "default", query: "xyz" });
check("command query explicit namespace", resolveCommandQuery("anything", new Set(["sales"]), "crm"), { namespace: "crm", query: "anything" });
const ordered = orderCommands(
    [{ name: "unknown-cat", category: "missing" }, { name: "recent", category: "recent" }, { name: "plain" }],
    [{ id: "default", name: "Default", sequence: 5 }, { key: "recent", name: "Recent", sequence: 1 }],
);
check("command ordering", ordered.map((c) => c.name), ["recent", "unknown-cat", "plain"]);
check("command empty typed", commandEmptyMessage("abc", {}), "No commands found");
check("command empty blank", commandEmptyMessage("   ", {}), "Type to search menus and commands.");
check("command empty custom", commandEmptyMessage("", { emptyMessage: "Nothing" }), "Nothing");
check("command arrow wrap down", commandArrowIndex(2, 3, 1), 0);
check("command arrow wrap up", commandArrowIndex(0, 3, -1), 2);
check("command arrow empty", commandArrowIndex(0, 0, 1), -1);
check("command invocation href", commandInvocationKind({ href: "/web" }, false), "url");
check("command invocation action", commandInvocationKind({ href: "/web", action() {} }, false), "action");
check("command invocation ctrl href", commandInvocationKind({ href: "/web", action() {} }, true), "url");
check("command invocation none", commandInvocationKind({}, false), "none");
check("forward key printable", forwardableMenuSearchKey({ key: "a" }), true);
check("forward key space refused", forwardableMenuSearchKey({ key: " " }), false);
check("forward key composing refused", forwardableMenuSearchKey({ key: "a", isComposing: true }), false);
check("forward key editable refused", forwardableMenuSearchKey({ key: "a", focusedInEditable: true }), false);
check("forward key maxlength refused", forwardableMenuSearchKey({ key: "a", maxLength: 5, inputLength: 5 }), false);
check("menu search next down wrap", menuSearchNextIndex("ArrowDown", 2, 3), 0);
check("menu search next down from -1", menuSearchNextIndex("ArrowDown", -1, 3), 0);
check("menu search next up from -1", menuSearchNextIndex("ArrowUp", -1, 3), 2);
check("menu search enter single fallback", menuSearchEnterIndex(-1, 1), 0);
check("menu search enter none multiple", menuSearchEnterIndex(-1, 2), -1);
check("menu search append bounded", menuSearchAppendLimit(10, 20, 32), 20);
check("autocomplete empty child not selectable", selectableAutocompleteItem({ isChild: true, searchTerm: "" }), false);
check("autocomplete child selectable", selectableAutocompleteItem({ isChild: true, searchTerm: "5" }), true);
check("submit target prefers name", searchSubmitTargetField("", fields, [fields.get("state"), fields.get("name")]), "name");
check("submit target uses picked field", searchSubmitTargetField("tags", fields, [fields.get("name")]), "tags");
const chipState = { valueLabel: (name, op, value) => value === "open" ? "Open" : value };
check("field chip text", searchFacetChipText(chipState, { type: "field", title: "State", fieldName: "state", operator: "=", values: ["open", "done"], separator: "or" }),
    'State: "Open" or "done"');
check("groupby chip text", searchFacetChipText(chipState, { type: "groupBy", values: ["Stage", "Date"], separator: ">" }), "Group by Stage > Date");
check("filter chip text", searchFacetChipText(chipState, { type: "filter", values: ["Active"], separator: "or" }), "Active");
check("skipped filters note", skippedFiltersNote([{ description: "X", reason: "Y" }]), "Not offered here: X (Y).");

// ---- dashboard ---------------------------------------------------------------------------
const dashRevision = "a".repeat(64);
const dashboardFields = new Map([
    ["amount_total", { name: "amount_total", label: "Total", kind: "float" }],
    ["date_order", { name: "date_order", label: "Order Date", kind: "date" }],
    ["name", { name: "name", label: "Name", kind: "char" }],
]);
const dashboardConfig = {
    kind: "dashboard", version: 1, revision: dashRevision,
    items: [
        { kind: "count", name: "count_all", label: "All Orders", domain: [["state", "=", "sale"]], filter: null, color: "info" },
        { kind: "kpi", name: "total_kpi", label: "Revenue", domain: null, field: { model: "sale.order", name: "amount_total" },
            date_field: { model: "sale.order", name: "date_order" }, aggregate: "sum" },
    ],
};
const admittedDashboard = readDashboard(dashboardConfig, dashboardFields, "sale.order");
check("dashboard admitted revision", admittedDashboard.revision, dashRevision);
check("dashboard admitted items", admittedDashboard.items, [
    { kind: "count", name: "count_all", label: "All Orders", color: "info" },
    { kind: "kpi", name: "total_kpi", label: "Revenue", color: null },
]);
throws("dashboard count needs domain xor filter", () => readDashboard({
    version: 1, revision: dashRevision,
    items: [{ kind: "count", name: "c", label: "C", domain: null, filter: null, color: null }],
}, dashboardFields, "sale.order"), "server");
throws("dashboard count both domain and filter refused", () => readDashboard({
    version: 1, revision: dashRevision,
    items: [{ kind: "count", name: "c", label: "C", domain: [], filter: "x", color: null }],
}, dashboardFields, "sale.order"), "server");
throws("dashboard bad color", () => readDashboard({
    version: 1, revision: dashRevision,
    items: [{ kind: "count", name: "c", label: "C", domain: [], filter: null, color: "pink" }],
}, dashboardFields, "sale.order"), "server");
throws("dashboard duplicate item names", () => readDashboard({
    version: 1, revision: dashRevision,
    items: [
        { kind: "count", name: "c", label: "C", domain: [], filter: null, color: null },
        { kind: "count", name: "c", label: "D", domain: [], filter: null, color: null },
    ],
}, dashboardFields, "sale.order"), "server");
throws("dashboard bad revision", () => readDashboard({ version: 1, revision: "zz", items: dashboardConfig.items }, dashboardFields, "sale.order"), "server");
throws("dashboard kpi kind mismatch", () => readDashboard({
    version: 1, revision: dashRevision,
    items: [{ kind: "kpi", name: "k", label: "K", domain: null, field: { model: "sale.order", name: "name" },
        date_field: { model: "sale.order", name: "date_order" }, aggregate: "sum" }],
}, dashboardFields, "sale.order"), "server");
throws("dashboard items empty", () => readDashboard({ version: 1, revision: dashRevision, items: [] }, dashboardFields, "sale.order"), "server");
throws("dashboard unknown kind", () => readDashboard({ kind: "chart", version: 1, revision: dashRevision, items: dashboardConfig.items }, dashboardFields, "sale.order"), "server");
check("dashboard icon kpi", dashboardMetricIcon({ kind: "kpi", name: "x", label: "y", color: null }), "trending-up");
check("dashboard icon quotation", dashboardMetricIcon({ kind: "count", name: "quotations", label: "Quotations", color: null }), "file-text");
check("dashboard icon sales order", dashboardMetricIcon({ kind: "count", name: "sales", label: "Sales Orders", color: null }), "shopping-bag");
check("dashboard icon purchase", dashboardMetricIcon({ kind: "count", name: "purchase", label: "Purchase Orders", color: null }), "shopping-cart");
check("dashboard icon overdue", dashboardMetricIcon({ kind: "count", name: "overdue", label: "Overdue Balance", color: null }), "wallet");
check("dashboard icon book color", dashboardMetricIcon({ kind: "count", name: "book", label: "Book", color: "success" }), "book-open");
check("dashboard icon color danger", dashboardMetricIcon({ kind: "count", name: "misc", label: "Misc", color: "danger" }), "shield");
check("dashboard icon fallback", dashboardMetricIcon({ kind: "count", name: "zeta", label: "Zeta", color: null }), "layers");

const dropParams = new URLSearchParams({ search_filters: JSON.stringify(["dashboard_gone", "dashboard_known", "favorite_1", "filter_active"]) });
dropAbsentDashboardFilters(dropParams, new Set(["dashboard_known"]));
check("dashboard filters absent dropped", JSON.parse(dropParams.get("search_filters")), ["dashboard_known", "favorite_1", "filter_active"]);
const dropAllParams = new URLSearchParams({ search_filters: JSON.stringify(["dashboard_gone"]) });
dropAbsentDashboardFilters(dropAllParams, new Set());
check("dashboard filters all absent removes key", dropAllParams.has("search_filters"), false);
const badParams = new URLSearchParams({ search_filters: "not-json" });
dropAbsentDashboardFilters(badParams, new Set());
check("dashboard filters malformed untouched", badParams.get("search_filters"), "not-json");

const ctx = admitRequestContext({ default_name: "SO", default_active: true, default_count: 3, search_default_open: "1" }, "button.context");
check("admit context accepted", Object.keys(ctx), ["default_name", "default_active", "default_count", "search_default_open"]);
try { admitRequestContext({ bad_key: 1 }, "ctx"); checks.push({ name: "context rejects unknown key", ok: false }); }
catch (e) { check("context rejects unknown key", [e.code, e.message], ["server", 'Dashboard card: ctx["bad_key"] is not admitted: only default_<field> and search_default_<name> keys are.']); }
throws("context rejects nested object", () => admitRequestContext({ default_x: {} }, "ctx"), "server");
throws("context rejects 17 keys", () => admitRequestContext(Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`default_k${i}`, 1])), "ctx"), "server");
check("context custom fail path", (() => {
    try {
        admitRequestContext({ bad_key: 1 }, "ctx", () => { throw new Error("ctx:fail"); });
    } catch (error) {
        return error.message;
    }
    return null;
})(), "ctx:fail");
check("context custom fail shape", admitRequestContext({}, "ctx", (path, problem) => `${path}:${problem}`), {});

check("dashboard card empty text", parseDashboardCard(""), null);
check("dashboard card false", parseDashboardCard(false), null);
check("dashboard card null", parseDashboardCard(null), null);
const cardRaw = JSON.stringify({
    v: 1,
    buttons: [{ label: "Open", action: "sale.action_quotations", view_mode: "list", context: { default_state: "draft" }, primary: true }],
    stats: [{ label: "Orders", count: 2, amount: "1250.00", currency_id: 1, action: "sale.action_orders", domain: [["state", "=", "sale"]], context: {}, tone: "warning" }],
    chart: { type: "bar", label: "Trend", points: [{ label: "2026-11", value: "10.50", tone: "neutral" }] },
});
const parsedCard = parseDashboardCard(cardRaw);
check("dashboard card button", parsedCard.buttons[0], { label: "Open", action: "sale.action_quotations", viewMode: "list",
    context: { default_state: "draft" }, primary: true });
check("dashboard card stat amount", [parsedCard.stats[0].amount, parsedCard.stats[0].currencyId, parsedCard.stats[0].tone], ["1250.00", 1, "warning"]);
check("dashboard card chart point", parsedCard.chart.points[0], { label: "2026-11", value: "10.50", tone: "neutral" });
throws("dashboard card bad JSON", () => parseDashboardCard("{"), "server");
throws("dashboard card missing v", () => parseDashboardCard(JSON.stringify({ buttons: [], stats: [], chart: null })), "server");
throws("dashboard card unsupported version", () => parseDashboardCard(JSON.stringify({ v: 2, buttons: [], stats: [], chart: null })), "server");
throws("dashboard card unknown key", () => parseDashboardCard(JSON.stringify({ v: 1, buttons: [], stats: [], chart: null, extra: 1 })), "server");
throws("dashboard card amount/currency mismatch", () => parseDashboardCard(JSON.stringify({ v: 1, buttons: [], stats: [
    { label: "S", count: 1, amount: "1.00", currency_id: null, action: "a.b", domain: [], context: {}, tone: "neutral" }], chart: null })), "server");
throws("dashboard card negative count", () => parseDashboardCard(JSON.stringify({ v: 1, buttons: [], stats: [
    { label: "S", count: -1, amount: null, currency_id: null, action: "a.b", domain: [], context: {}, tone: "neutral" }], chart: null })), "server");
throws("dashboard card bad chart value", () => parseDashboardCard(JSON.stringify({ v: 1, buttons: [], stats: [], chart: {
    type: "line", label: "L", points: [{ label: "p", value: "abc", tone: "neutral" }] } })), "server");
throws("dashboard card bad context", () => parseDashboardCard(JSON.stringify({ v: 1, buttons: [
    { label: "B", action: "a.b", view_mode: null, context: { evil: 1 }, primary: false }], stats: [], chart: null })), "server");

const hiddenResponse = validateDashboardResponse({ version: 1, hidden: true }, dashRevision, admittedDashboard.items);
check("dashboard response hidden", hiddenResponse, { hidden: true });
const responseItems = [{ name: "count_all", kind: "count" }, { name: "total_kpi", kind: "kpi" }];
const goodResponse = validateDashboardResponse({
    version: 1, hidden: false, revision: dashRevision, period: "month",
    periods: [
        { id: "month", label: "This Month", kind: "month", days: null },
        { id: "rolling", label: "30 days", kind: "rolling", days: 30 },
    ],
    values: [
        { name: "count_all", value: "12", domain: [["state", "=", "sale"]] },
        { name: "total_kpi", value: "1250.50", previous: "1000.00", change: "25.05" },
    ],
}, dashRevision, responseItems);
check("dashboard response period", goodResponse.period, "month");
check("dashboard response count domain", goodResponse.values[0].domain, [["state", "=", "sale"]]);
check("dashboard response kpi change", goodResponse.values[1].change, "25.05");
throws("dashboard response revision mismatch", () => validateDashboardResponse({
    version: 1, hidden: false, revision: "b".repeat(64), period: "month", periods: [{ id: "month", label: "M", kind: "month", days: null }],
    values: [{ name: "count_all", value: "1", domain: [] }, { name: "total_kpi", value: "1", previous: null, change: null }],
}, dashRevision, responseItems), "server");
throws("dashboard response rolling days zero", () => validateDashboardResponse({
    version: 1, hidden: false, revision: dashRevision, period: "rolling",
    periods: [{ id: "rolling", label: "R", kind: "rolling", days: 0 }],
    values: [{ name: "count_all", value: "1", domain: [] }, { name: "total_kpi", value: "1", previous: null, change: null }],
}, dashRevision, responseItems), "server");
throws("dashboard response duplicate period", () => validateDashboardResponse({
    version: 1, hidden: false, revision: dashRevision, period: "month",
    periods: [{ id: "month", label: "M", kind: "month", days: null }, { id: "month", label: "M2", kind: "month", days: null }],
    values: [{ name: "count_all", value: "1", domain: [] }, { name: "total_kpi", value: "1", previous: null, change: null }],
}, dashRevision, responseItems), "server");
throws("dashboard response count non digits", () => validateDashboardResponse({
    version: 1, hidden: false, revision: dashRevision, period: "month", periods: [{ id: "month", label: "M", kind: "month", days: null }],
    values: [{ name: "count_all", value: "-1", domain: [] }, { name: "total_kpi", value: "1", previous: null, change: null }],
}, dashRevision, responseItems), "server");
throws("dashboard response hidden extra key", () => validateDashboardResponse({ version: 1, hidden: true, extra: 1 }, dashRevision, responseItems), "server");

const merged = mergeDashboardLayout({
    saved: { order: ["a", "x", "b"], wide: ["x"] }, availableIds: new Set(["a", "b", "c"]),
    order: ["a", "c", "b"], wide: new Set(["x", "b"]), resetAll: false, defaultIds: ["a", "b", "c"],
});
check("dashboard layout merge preserves unseen slot", merged.layout.order, ["a", "x", "c", "b"]);
check("dashboard layout merge keeps wide of available", merged.layout.wide, ["x", "b"]);
check("dashboard layout merge no remove", merged.remove, false);
const resetLayout = mergeDashboardLayout({
    saved: { order: ["a", "x"], wide: ["a"] }, availableIds: new Set(["a", "b"]),
    order: ["a", "b"], wide: new Set(), resetAll: true, defaultIds: ["a", "b"],
});
check("dashboard layout reset order", resetLayout.layout, { order: ["a", "b"], wide: [] });
check("dashboard layout reset removes default", resetLayout.remove, true);
const resetDifferent = mergeDashboardLayout({
    saved: { order: ["a", "b"], wide: [] }, availableIds: new Set(["a", "b"]), order: ["b", "a"],
    wide: new Set(), resetAll: true, defaultIds: ["a", "b"],
});
check("dashboard layout reset non-default keeps", resetDifferent.remove, false);

// ---- pager / columns / list data menu ----------------------------------------------------
check("pager range range", parsePagerRange("1-80", 100), { offset: 0, limit: 80 });
check("pager range single", parsePagerRange("20", 100), { offset: 19, limit: 1 });
check("pager range clamp", parsePagerRange("90-120", 100), { offset: 89, limit: 11 });
check("pager range separators", parsePagerRange(" 5 ; 10 ", 100), { offset: 4, limit: 6 });
check("pager range reversed", parsePagerRange("10-5", 100), null);
check("pager range non numeric", parsePagerRange("abc", 100), null);
check("pager range empty", parsePagerRange("", 100), null);
check("pager bounds range", pagerBounds(0, 40, 100), { minimum: 1, maximum: 40, value: "1-40 / 100" });
check("pager bounds single", pagerBounds(0, 1, 10), { minimum: 1, maximum: 1, value: "1 / 10" });
check("pager bounds empty", pagerBounds(0, 40, 0), { minimum: 1, maximum: 0, value: "" });
check("pager next loops start", pagerTargetOffset(80, 20, 100, 1), 0);
check("pager prev loops last page", pagerTargetOffset(0, 20, 100, -1), 80);
check("pager prev partial last page", pagerTargetOffset(0, 20, 95, -1), 80);
check("pager prev single loops last record", pagerTargetOffset(0, 1, 10, -1), 9);
check("pager prev from middle", pagerTargetOffset(40, 20, 100, -1), 20);
check("column rule integer", columnWidthRule({ name: "c", label: "C", kind: "integer" }), { fixed: true, lo: 64, hi: 140 });
check("column rule arch min width", columnWidthRule({ name: "n", label: "N", kind: "char", width: { min: 100 } }), { fixed: false, lo: 124 });
check("column rule arch fixed width", columnWidthRule({ name: "n", label: "N", kind: "char", width: { min: 100, max: 100 } }), { fixed: true, lo: 124, hi: 124 });
check("fit columns shrink evenly", fitColumns([{ width: 200, min: 100 }, { width: 200, min: 100 }], 300), [150, 150]);
check("fit columns grow evenly", fitColumns([{ width: 100, min: 50 }, { width: 100, min: 50 }], 500), [250, 250]);
check("fit columns respect max", fitColumns([{ width: 100, min: 50, max: 120 }, { width: 100, min: 50, max: 300 }], 300), [120, 180]);
check("fit columns floors scroll", fitColumns([{ width: 50, min: 80 }, { width: 50, min: 80 }], 100), [80, 80]);
check("fit columns zero room", fitColumns([{ width: 200, min: 50 }], 0), [200]);
check("column clamp max 4096", columnClampWidth(9999, 0), 4096);
check("column clamp min", columnClampWidth(10, 80), 80);
check("column measure fixed capped", columnMeasureSpec({ fixed: true, lo: 64, hi: 140 }, 64, 200), { width: 140, min: 140, max: 140 });
check("column measure bounded flex", columnMeasureSpec({ fixed: false, lo: 80, hi: 600 }, 80, 1000), { width: 1000, min: 80, max: 600 });
check("column measure auto capped", columnMeasureSpec(undefined, 80, 900), { width: 480, min: 80 });
check("column manual min floor", columnManualMin(64, 0), 64);
check("column manual min controls", columnManualMin(100, 130), 130);
check("saved column choices legacy array", [...decodeSavedColumnChoices(JSON.stringify(["b", "c"]))], [["b", false], ["c", false]]);
check("saved column choices map", [...decodeSavedColumnChoices(JSON.stringify({ a: true, b: false }))], [["a", true], ["b", false]]);
throws("saved column choices invalid", () => decodeSavedColumnChoices(JSON.stringify({ a: "yes" })));
const choiceFields = [
    { name: "a", label: "A", invisible: false, defaultHidden: false },
    { name: "b", label: "B", invisible: false, defaultHidden: true },
    { name: "c", label: "C", invisible: false, defaultHidden: false },
    { name: "d", label: "D", invisible: true, defaultHidden: false },
];
const plan = columnChoicePlan(choiceFields, new Map([["b", true], ["c", false]]));
check("column choice anchor first visible", plan.anchor.name, "a");
check("column choice visible fields", plan.visible.map((f) => f.name), ["a", "b"]);
check("column choice optional excludes anchor", plan.optional.map((f) => f.name), ["b", "c"]);
check("impex rights decoded", decodeImpexRights({ export: true, import: false }), { export: true, import: false });
throws("impex rights wrong keys", () => decodeImpexRights({ export: true }), "server");
throws("impex rights wrong type", () => decodeImpexRights({ export: "yes", import: true }), "server");
check("export max constant", MAX_EXPORT_RECORDS, 10000);
check("export count allowed", validateExportRecordCount(10000), 10000);
throws("export count none refused", () => validateExportRecordCount(0), "validation", "There are no records to export.");
throws("export count over max refused", () => validateExportRecordCount(10001), "validation", "Select at most 10,000 records to export.");
check("select all limit", SELECT_ALL_LIMIT, 5000);
check("action context with domain", buildActionActiveContext([], { lang: "en" }, [3, 4], "sale.order"),
    { lang: "en", active_id: 3, active_ids: [3, 4], active_model: "sale.order", active_domain: [] });
check("action context without domain", buildActionActiveContext(undefined, undefined, [9], "res.partner"),
    { active_id: 9, active_ids: [9], active_model: "res.partner" });
let countCalled = false;
check("select all under limit", await resolveSelectAllIds(["1", "2"], async () => { countCalled = true; return 5000; }), [1, 2]);
check("select all count not needed", countCalled, false);
check("select all at limit", await resolveSelectAllIds(Array(5000).fill(1), async () => 5000), Array(5000).fill(1));
await throwsAsync("select all over limit refused", () => resolveSelectAllIds(Array(5000).fill(1), async () => 6000), "validation", "6000 records match");
await throwsAsync("select all non-list refused", () => resolveSelectAllIds("bad", async () => 1), "server");
await throwsAsync("select all non-numeric count refused", () => resolveSelectAllIds(Array(5000).fill(1), async () => "NaN"), "server");
const printEmpty = await loadAvailablePrintItems({ items: [{ id: 1, description: "A", domain: [] }], resModel: "m", activeIds: [], fetchValidReportIds: async () => [] });
check("print empty unavailable item", printEmpty, [{ description: "No report available.", disabled: true, class: "o_menu_item disabled" }]);
const printFetched = await loadAvailablePrintItems({
    items: [{ id: 1, description: "A" }, { key: "k2", description: "B", domain: [] }, { id: 3, description: "C" }],
    resModel: "m", activeIds: [1],
    fetchValidReportIds: async (ids) => { check("print fetch receives domain ids", ids, ["k2"]); return ["k2"]; },
    loadExtraPrintItems: async () => [{ id: 9, description: "Extra" }],
});
check("print items filtered and extra appended", printFetched.map((i) => i.id ?? i.key), [1, "k2", 3, 9]);

// ---- navigation trails -------------------------------------------------------------------
const routeA = { action: "26", view_type: "list" };
const trail = new BreadcrumbTrail(2);
trail.push({ id: "a", title: "Orders", route: routeA, url: "/odoo/action-26", isFormView: false });
trail.push({ id: "b", title: "Order 1", route: { action: "26", id: "1", view_type: "form" }, url: "/odoo/action-26/1", isFormView: true });
check("trail pushes current", trail.current.id, "b");
check("trail previous", trail.previous.id, "a");
routeA.view_type = "kanban";
check("trail below entry snapshots route", trail.items[0].route.view_type, "list");
trail.push({ id: "c", title: "Third", route: { action: "30" }, url: "/odoo/action-30", isFormView: false });
check("trail bounded cap", trail.items.map((i) => i.id), ["b", "c"]);
check("trail cap property", trail.cap, 2);
const wideTrail = new BreadcrumbTrail(5);
for (const id of ["a", "b", "c", "d"]) wideTrail.push({ id, title: id.toUpperCase(), route: { action: "26" }, url: "/odoo/action-26", isFormView: false });
check("trail collapsed older reverse", wideTrail.collapsed.map((i) => i.id), ["b", "a"]);
wideTrail.truncateTo("b");
check("trail truncateTo keeps prefix", wideTrail.items.map((i) => i.id), ["a", "b"]);
wideTrail.replaceCurrent({ id: "b2", title: "B2", route: { action: "26" }, url: "/odoo/action-26", isFormView: false });
check("trail replaceCurrent", wideTrail.current.id, "b2");
wideTrail.replace([{ id: "x", title: "X", route: { action: "26" }, url: "/odoo/action-26" }, { id: "y", title: "Y", route: { action: "26" }, url: "/odoo/action-26" },
    { id: "z", title: "Z", route: { action: "26" }, url: "/odoo/action-26" }, { id: "w", title: "W", route: { action: "26" }, url: "/odoo/action-26" },
    { id: "v", title: "V", route: { action: "26" }, url: "/odoo/action-26" }, { id: "u", title: "U", route: { action: "26" }, url: "/odoo/action-26" }]);
check("trail replace keeps newest cap entries", wideTrail.items.map((i) => i.id), ["y", "z", "w", "v", "u"]);
wideTrail.clear();
check("trail clear", wideTrail.items, []);
wideTrail.replaceCurrent({ id: "first", title: "First", route: { action: "26" }, url: "/odoo/action-26" });
check("trail replaceCurrent on empty pushes", wideTrail.items.length, 1);
check("navigation key", NAVIGATION_KEY, "app.session.navigation");
check("navigation max entries", NAV_MAX_ENTRIES, 64);
check("trail matches route", trailMatchesRoute([
    { id: "a", title: "A", route: { action: "26", view_type: "list" }, url: "/odoo/action-26" },
    { id: "b", title: "B", route: { action: "26", id: "5", view_type: "form" }, url: "/odoo/action-26/5" },
], { action: "26", id: "5", view_type: "form", search: "changed" }), true);
check("trail mismatched route", trailMatchesRoute([{ id: "a", route: { action: "27" } }], { action: "26" }), false);
check("next trail index empty", nextTrailIndex([]), 0);
check("next trail index past max", nextTrailIndex([2, 7, 3]), 8);
const crumb = decodeStoredCrumb({ id: "a:1", title: "Orders", url: "/odoo/action-26?view_type=list", form: false });
check("stored crumb route action", crumb.route.action, "26");
check("stored crumb url canonical", crumb.url, "/odoo/action-26?view_type=list");
check("stored crumb form flag", crumb.isFormView, false);
check("stored crumb refuses relative host", decodeStoredCrumb({ id: "a", title: "X", url: "//evil/x", form: false }), undefined);
check("stored crumb refuses bad title", decodeStoredCrumb({ id: "a", title: " ", url: "/odoo/action-26", form: false }), undefined);
const snapshotTrail = [
    [{ id: "a:1", title: "Orders", route: { action: "26", view_type: "list" }, url: "/odoo/action-26?view_type=list", isFormView: false }],
];
const snapshotText = encodeNavigationSnapshot(new Map([[1, snapshotTrail[0]]]), 7);
const snapshot = decodeNavigationSnapshot(snapshotText, 7);
check("navigation snapshot trail index", [...snapshot.trails.keys()], [1]);
check("navigation snapshot roundtrip title", snapshot.trails.get(1)[0].title, "Orders");
check("navigation snapshot roundtrip route", snapshot.trails.get(1)[0].route.action, "26");
check("navigation snapshot wrong uid empty", decodeNavigationSnapshot(snapshotText, 8).trails.size, 0);
check("navigation snapshot oversized empty", decodeNavigationSnapshot("x".repeat(1024 * 1024 + 1), 7).trails.size, 0);
check("navigation snapshot bad json empty", decodeNavigationSnapshot("{", 7).trails.size, 0);

// ---- search panel sections (panel-metadata.ts / panel-recovery.ts) -----------------------
const strLit = (value) => ({ kind: "literal", value: { kind: "str", value } });
const intLit = (value) => ({ kind: "literal", value: { kind: "int", value } });
const admDoc = (document) => decodeExpressionAst(document);
const panelFields = new Map([
    ["state", { name: "state", kind: "selection", selection: [["open", "Open"], ["done", "Done"]] }],
    ["partner_id", { name: "partner_id", kind: "many2one", relation: "res.partner" }],
    ["category_id", { name: "category_id", kind: "many2one", relation: "res.partner.category" }],
    ["groups", { name: "groups", kind: "many2many", relation: "res.groups" }],
    ["name", { name: "name", kind: "char" }],
    ["dyn", { name: "dyn", kind: "selection" }],
    ["badsel", { name: "badsel", kind: "selection", selection: [["dup", "A"], ["dup", "B"]] }],
    ["emptyk", { name: "emptyk", kind: "selection", selection: [["", "A"]] }],
    ["longsel", { name: "longsel", kind: "selection", selection: [["k".repeat(257), "X"]] }],
]);
const categorySec = (over = {}) => ({
    kind: "category", id: 1, field: { model: "sale.order", name: "state" }, label: "Status", icon: null,
    enable_counters: false, expand: true, limit: 200, default_values: [], hierarchize: false, ...over,
});
const filterSec = (over = {}) => ({
    kind: "filter", id: 2, field: { model: "sale.order", name: "partner_id" }, label: "Customer", icon: null,
    enable_counters: true, expand: false, limit: 100, default_values: [], domain: null, group_by: null, ...over,
});
const panelDoc = (over = {}) => ({
    kind: "sections", version: 1, view_types: ["list"], sections: [categorySec(), filterSec()], notice: null, ...over,
});
const domainAstDoc = {
    schema: 1,
    nodes: [
        strLit("id"), strLit("in"), intLit("1"), intLit("2"), { kind: "list", items: [2, 3] },
        { kind: "list", items: [0, 1, 4] },
        strLit("category_id"), strLit("child_of"), { kind: "name", name: "category_id" },
        { kind: "list", items: [6, 7, 8] },
        { kind: "list", items: [5, 9] },
    ],
};
const simpleDomainDoc = {
    schema: 1,
    nodes: [strLit("id"), strLit("="), intLit("1"), { kind: "list", items: [0, 1, 2] }, { kind: "list", items: [3] }],
};
const domainFilter = (ast, over = {}) => filterSec({ domain: { model: "res.partner", ast }, ...over });
const rawAdmit = (...nodes) => () => ({ nodes });
const grammarPanel = (nodes) => panelDoc({ sections: [filterSec({ domain: { model: "res.partner", ast: {} } })] });
const readWith = (nodes, fields = panelFields) => readSectionsPanel(grammarPanel(nodes), "sale.order", fields, rawAdmit(...nodes));

check("unavailable panel message", unavailablePanelMessage, "Search panel categories and filters are not available here.");
check("unavailable panel message alias", UNAVAILABLE_PANEL_MESSAGE === unavailablePanelMessage, true);
const compatPanel = readSectionsPanel(panelDoc(), "sale.order", panelFields, admDoc);
check("sections panel success", [compatPanel.kind, compatPanel.version, compatPanel.viewTypes, compatPanel.notice, compatPanel.sections.length], ["sections", 1, ["list"], null, 2]);
const catOut = compatPanel.sections[0];
check("category section shape", [catOut.kind, catOut.id, catOut.label, catOut.icon, catOut.enable_counters, catOut.expand, catOut.limit, catOut.hierarchize, catOut.default_values], ["category", 1, "Status", null, false, true, 200, false, []]);
check("category section field metadata", [catOut.field.name, catOut.field.kind], ["state", "selection"]);
const filterOut = compatPanel.sections[1];
check("filter section shape", [filterOut.kind, filterOut.id, filterOut.domain, filterOut.group_by, filterOut.enable_counters, filterOut.expand, filterOut.limit, filterOut.default_values], ["filter", 2, null, null, true, false, 100, []]);
check("panel plain object fields", readSectionsPanel(panelDoc(), "sale.order", { state: panelFields.get("state"), partner_id: panelFields.get("partner_id") }, admDoc).sections.length, 2);
const notedPanel = readSectionsPanel(panelDoc({ notice: "Heads up", sections: [categorySec({ icon: "fa-star" })] }), "sale.order", panelFields, admDoc);
check("panel notice and icon", [notedPanel.notice, notedPanel.sections[0].icon], ["Heads up", "fa-star"]);
const domPanel = readSectionsPanel(panelDoc({
    sections: [categorySec({ field: { model: "sale.order", name: "category_id" }, label: "Category" }), domainFilter(domainAstDoc)],
}), "sale.order", panelFields, admDoc);
check("filter domain output", [domPanel.sections[1].domain.model, domPanel.sections[1].domain.ast.nodes.length], ["res.partner", 11]);
const groupedPanel = readSectionsPanel(panelDoc({
    sections: [filterSec({ group_by: { model: "res.partner", name: "category_id" }, default_values: [2, 3] })],
}), "sale.order", panelFields, admDoc);
check("filter group_by handle", groupedPanel.sections[0].group_by, { model: "res.partner", name: "category_id" });
check("filter numeric defaults", groupedPanel.sections[0].default_values, [2, 3]);
const catDefaultPanel = readSectionsPanel(panelDoc({ sections: [categorySec({ default_values: ["done"] })] }), "sale.order", panelFields, admDoc);
const catDefaults = searchPanelDefaults(catDefaultPanel);
check("panel default category", [[...catDefaults.activeCategories], catDefaults.activeFilters.size], [[[1, "done"]], 0]);
const filterDefaults = searchPanelDefaults(groupedPanel);
check("panel default filter", [[...filterDefaults.activeFilters.get(2)], filterDefaults.activeCategories.size], [[2, 3], 0]);
check("panel defaults empty", [searchPanelDefaults(null).activeCategories.size, searchPanelDefaults({}).activeFilters.size], [0, 0]);
check("panel defaults none", searchPanelDefaults(compatPanel).activeFilters.size, 0);
const compatError = (() => {
    try { readSectionsPanel(panelDoc({ version: 2 }), "sale.order", panelFields, admDoc); return null; }
    catch (error) { return [error instanceof PanelCompatibilityError, error instanceof ClientError, error.name, error.code, error.message]; }
})();
check("panel version compatibility error", compatError, [true, true, "PanelCompatibilityError", "unsupported", "The application changed. Reload the page to continue."]);
throws("panel missing version compatibility", () => readSectionsPanel(panelDoc({ version: undefined }), "sale.order", panelFields, admDoc), "unsupported");
throws("panel not object", () => readSectionsPanel([], "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 object.");
throws("panel extra key", () => readSectionsPanel(panelDoc({ extra: 1 }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 members.");
throws("panel missing key", () => readSectionsPanel({ kind: "sections", version: 1, view_types: ["list"], sections: [categorySec()] }, "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 members.");
throws("panel view_types type", () => readSectionsPanel(panelDoc({ view_types: "list" }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 array.");
throws("panel view_types empty", () => readSectionsPanel(panelDoc({ view_types: [] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 view key count.");
throws("panel view_types overflow", () => readSectionsPanel(panelDoc({ view_types: Array.from({ length: 65 }, (_, i) => `v${i}`) }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 view key count.");
throws("panel view key duplicate", () => readSectionsPanel(panelDoc({ view_types: ["list", "list"] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 view key.");
throws("panel view key syntax", () => readSectionsPanel(panelDoc({ view_types: ["List"] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 view key.");
throws("panel view key bytes", () => readSectionsPanel(panelDoc({ view_types: ["a".repeat(130)] }), "sale.order", panelFields, admDoc), "server", "Search panel section 0 exceeds view key byte limit.");
throws("panel sections empty", () => readSectionsPanel(panelDoc({ sections: [] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 section count.");
throws("panel sections type", () => readSectionsPanel(panelDoc({ sections: {} }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 array.");
throws("panel section object", () => readSectionsPanel(panelDoc({ sections: [null] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 object.");
throws("panel section id zero", () => readSectionsPanel(panelDoc({ sections: [categorySec({ id: 0 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 identity.");
throws("panel section id duplicate", () => readSectionsPanel(panelDoc({ sections: [categorySec({ id: 1 }), filterSec({ id: 1 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 identity.");
throws("panel section id overflow", () => readSectionsPanel(panelDoc({ sections: [categorySec({ id: 4294967296 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 4294967296 identity.");
throws("panel section kind", () => readSectionsPanel(panelDoc({ sections: [categorySec({ kind: "group" })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 kind.");
throws("panel section extra key", () => readSectionsPanel(panelDoc({ sections: [categorySec({ domain: null })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 members.");
throws("panel filter missing key", () => {
    const section = filterSec();
    delete section.domain;
    readSectionsPanel(panelDoc({ sections: [section] }), "sale.order", panelFields, admDoc);
}, "server", "Invalid search panel section 2 members.");
throws("panel field scope model", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "res.partner", name: "state" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 field scope.");
throws("panel field scope path", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "sale.order", name: "state..x" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 field scope.");
throws("panel field path bytes", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "sale.order", name: "a".repeat(4097) } })] }), "sale.order", panelFields, admDoc), "server", "Search panel section 1 exceeds field path byte limit.");
throws("panel field unknown", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "sale.order", name: "missing" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 field.");
throws("panel field kind", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "sale.order", name: "name" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 field.");
throws("panel selection dynamic", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "sale.order", name: "dyn" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 static selection.");
throws("panel selection duplicate key", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "sale.order", name: "badsel" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 static selection.");
throws("panel selection empty key", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "sale.order", name: "emptyk" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 static selection.");
throws("panel selection key bytes", () => readSectionsPanel(panelDoc({ sections: [categorySec({ field: { model: "sale.order", name: "longsel" } })] }), "sale.order", panelFields, admDoc), "server", "Search panel section 1 exceeds selection key byte limit.");
throws("panel label type", () => readSectionsPanel(panelDoc({ sections: [categorySec({ label: 5 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 label.");
throws("panel label blank", () => readSectionsPanel(panelDoc({ sections: [categorySec({ label: "  " })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 label.");
throws("panel label bytes", () => readSectionsPanel(panelDoc({ sections: [categorySec({ label: "é".repeat(200) })] }), "sale.order", panelFields, admDoc), "server", "Search panel section 1 exceeds label byte limit.");
throws("panel icon token", () => readSectionsPanel(panelDoc({ sections: [categorySec({ icon: "1bad" })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 icon token.");
throws("panel icon bytes", () => readSectionsPanel(panelDoc({ sections: [categorySec({ icon: "a".repeat(65) })] }), "sale.order", panelFields, admDoc), "server", "Search panel section 1 exceeds icon byte limit.");
throws("panel counter flag type", () => readSectionsPanel(panelDoc({ sections: [categorySec({ enable_counters: 1 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 boolean.");
throws("panel expand flag type", () => readSectionsPanel(panelDoc({ sections: [categorySec({ expand: "yes" })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 boolean.");
throws("panel hierarchize flag type", () => readSectionsPanel(panelDoc({ sections: [categorySec({ hierarchize: 0 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 boolean.");
throws("panel limit negative", () => readSectionsPanel(panelDoc({ sections: [categorySec({ limit: -1 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 display limit.");
throws("panel limit fraction", () => readSectionsPanel(panelDoc({ sections: [categorySec({ limit: 1.5 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 display limit.");
throws("panel defaults type", () => readSectionsPanel(panelDoc({ sections: [categorySec({ default_values: "open" })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 array.");
throws("panel category default count", () => readSectionsPanel(panelDoc({ sections: [categorySec({ default_values: ["open", "done"] })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 default count.");
throws("panel default selection unknown", () => readSectionsPanel(panelDoc({ sections: [categorySec({ default_values: ["gone"] })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 default selection.");
throws("panel default selection type", () => readSectionsPanel(panelDoc({ sections: [categorySec({ default_values: [5] })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 1 selection key.");
throws("panel default identity zero", () => readSectionsPanel(panelDoc({ sections: [filterSec({ default_values: [0] })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 default identity.");
throws("panel default identity type", () => readSectionsPanel(panelDoc({ sections: [filterSec({ default_values: ["2"] })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 default identity.");
throws("panel duplicate defaults", () => readSectionsPanel(panelDoc({ sections: [filterSec({ default_values: [2, 2] })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 duplicate defaults.");
throws("panel category binding", () => readSectionsPanel(panelDoc({ sections: [categorySec({ id: 1 }), categorySec({ id: 3 })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 3 category binding.");
throws("panel domain model mismatch", () => readSectionsPanel(panelDoc({ sections: [filterSec({ domain: { model: "res.groups", ast: simpleDomainDoc } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 domain model.");
throws("panel domain selection field", () => readSectionsPanel(panelDoc({ sections: [filterSec({ field: { model: "sale.order", name: "state" }, domain: { model: "res.partner", ast: simpleDomainDoc } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 domain model.");
throws("panel domain members", () => readSectionsPanel(panelDoc({ sections: [filterSec({ domain: { model: "res.partner", ast: simpleDomainDoc, extra: 1 } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 members.");
throws("panel domain ast rejected", () => readSectionsPanel(panelDoc({ sections: [filterSec({ domain: { model: "res.partner", ast: { schema: 1, nodes: [] } } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 domain AST.");
throws("panel domain ast missing admit", () => readSectionsPanel(panelDoc({ sections: [filterSec({ domain: { model: "res.partner", ast: simpleDomainDoc } })] }), "sale.order", panelFields, undefined), "server", "Invalid search panel section 2 domain AST.");
throws("panel grouping on selection", () => readSectionsPanel(panelDoc({ sections: [filterSec({ field: { model: "sale.order", name: "state" }, group_by: { model: "", name: "state" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 grouping field.");
throws("panel group_by scope", () => readSectionsPanel(panelDoc({ sections: [filterSec({ group_by: { model: "res.groups", name: "category_id" } })] }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 2 field scope.");
throws("panel category dependency", () => {
    const nodes = [strLit("id"), strLit("="), { kind: "name", name: "partner_id" }, { kind: "list", items: [0, 1, 2] }, { kind: "list", items: [3] }];
    readWith(nodes);
}, "server", "Invalid search panel section 2 category dependency.");
const counterDoc = panelDoc({ sections: [categorySec({ enable_counters: true }), domainFilter(simpleDomainDoc)] });
throws("panel counter flags conflict", () => readSectionsPanel(counterDoc, "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 counter flags.");
const noCounterDoc = panelDoc({ sections: [categorySec({ enable_counters: false }), domainFilter(simpleDomainDoc)] });
check("panel domain without counters", readSectionsPanel(noCounterDoc, "sale.order", panelFields, admDoc).sections[1].domain.model, "res.partner");
throws("panel notice type", () => readSectionsPanel(panelDoc({ notice: 5 }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 notice.");
throws("panel notice blank", () => readSectionsPanel(panelDoc({ notice: " " }), "sale.order", panelFields, admDoc), "server", "Invalid search panel section 0 notice.");
throws("panel notice bytes", () => readSectionsPanel(panelDoc({ notice: "a".repeat(4097) }), "sale.order", panelFields, admDoc), "server", "Search panel section 0 exceeds notice byte limit.");

// Domain grammar admission (panel-metadata.ts domainDependencies): root and criteria.
const grammarBase = () => [strLit("a"), strLit("="), intLit("1")];
const grammarCrit = (items) => ({ kind: "list", items });
check("panel domain empty root", readWith([{ kind: "list", items: [] }]).sections[0].domain.ast, { nodes: [{ kind: "list", items: [] }] });
const fullDomain = [...grammarBase(), grammarCrit([0, 1, 2]), grammarCrit([3])];
check("panel domain single criterion", readWith(fullDomain).sections[0].domain.model, "res.partner");
check("panel domain unary rhs", readWith([...grammarBase(), { kind: "unary", op: "u_sub", operand: 2 }, grammarCrit([0, 1, 3]), grammarCrit([4])]).sections[0].id, 2);
check("panel domain tuple rhs", readWith([...grammarBase(), intLit("2"), { kind: "tuple", items: [3] }, grammarCrit([0, 1, 4]), grammarCrit([5])]).sections[0].id, 2);
check("panel domain list rhs", readWith([...grammarBase(), intLit("2"), intLit("3"), { kind: "list", items: [2, 3] }, grammarCrit([0, 1, 5]), grammarCrit([6])]).sections[0].id, 2);
check("panel domain finite float", readWith([strLit("a"), strLit("="), { kind: "literal", value: { kind: "float", value: "3ff0000000000000" } }, grammarCrit([0, 1, 2]), grammarCrit([3])]).sections[0].id, 2);
check("panel domain not prefix", readWith([strLit("!"), strLit("a"), strLit("="), intLit("1"), grammarCrit([1, 2, 3]), grammarCrit([0, 4])]).sections[0].id, 2);
throws("panel domain root literal", () => readWith([strLit("x")]), "server", "Invalid search panel section 2 domain root.");
throws("panel domain root name", () => readWith([grammarCrit([0]), { kind: "name", name: "x" }]), "server", "Invalid search panel section 2 domain root.");
throws("panel domain criterion node", () => readWith([{ kind: "name", name: "x" }, grammarCrit([0])]), "server", "Invalid search panel section 2 domain criterion.");
throws("panel domain criterion shape", () => readWith([strLit("a"), strLit("="), grammarCrit([0, 1]), grammarCrit([2])]), "server", "Invalid search panel section 2 domain criterion.");
throws("panel domain criterion literal", () => readWith([strLit("a"), grammarCrit([0]), grammarCrit([1])]), "server", "Invalid search panel section 2 domain criterion.");
throws("panel domain criterion lhs path", () => readWith([strLit("1bad"), strLit("="), intLit("1"), grammarCrit([0, 1, 2]), grammarCrit([3])]), "server", "Invalid search panel section 2 domain criterion.");
throws("panel domain criterion operator", () => readWith([strLit("a"), strLit("~"), intLit("1"), grammarCrit([0, 1, 2]), grammarCrit([3])]), "server", "Invalid search panel section 2 domain criterion.");
throws("panel domain criterion lhs type", () => readWith([intLit("1"), strLit("="), intLit("1"), grammarCrit([0, 1, 2]), grammarCrit([3])]), "server", "Invalid search panel section 2 domain criterion.");
throws("panel domain rhs grammar", () => readWith([...grammarBase(), { kind: "binary", op: "add", left: 0, right: 2 }, grammarCrit([0, 1, 3]), grammarCrit([4])]), "server", "Invalid search panel section 2 domain grammar.");
throws("panel domain rhs bytes", () => readWith([strLit("a"), strLit("="), { kind: "literal", value: { kind: "bytes", value: [1] } }, grammarCrit([0, 1, 2]), grammarCrit([3])]), "server", "Invalid search panel section 2 domain literal.");
throws("panel domain rhs infinity", () => readWith([strLit("a"), strLit("="), { kind: "literal", value: { kind: "float", value: "7ff0000000000000" } }, grammarCrit([0, 1, 2]), grammarCrit([3])]), "server", "Invalid search panel section 2 domain finite literal.");
throws("panel domain rhs nan", () => readWith([strLit("a"), strLit("="), { kind: "literal", value: { kind: "float", value: "7ff8000000000000" } }, grammarCrit([0, 1, 2]), grammarCrit([3])]), "server", "Invalid search panel section 2 domain finite literal.");
throws("panel domain unary op", () => readWith([...grammarBase(), { kind: "unary", op: "not", operand: 2 }, grammarCrit([0, 1, 3]), grammarCrit([4])]), "server", "Invalid search panel section 2 domain grammar.");
throws("panel domain unary operand", () => readWith([strLit("a"), strLit("="), strLit("x"), { kind: "unary", op: "u_add", operand: 2 }, grammarCrit([0, 1, 3]), grammarCrit([4])]), "server", "Invalid search panel section 2 domain grammar.");
throws("panel domain rhs missing", () => readWith([strLit("a"), strLit("="), intLit("1"), grammarCrit([0, 1, 9]), grammarCrit([3])]), "server", "Invalid search panel section 2 domain tree.");
throws("panel domain depth", () => readWith([strLit("a"), strLit("="), { kind: "list", items: [2] }, grammarCrit([0, 1, 2]), grammarCrit([3])]), "server", "Invalid search panel section 2 domain depth.");
throws("panel domain prefix arity", () => readWith([strLit("&"), strLit("a"), strLit("="), intLit("1"), grammarCrit([1, 2, 3]), grammarCrit([0, 4])]), "server", "Invalid search panel section 2 domain prefix arity.");
throws("panel domain logical only", () => readWith([strLit("!"), grammarCrit([0])]), "server", "Invalid search panel section 2 domain prefix arity.");

// ---- Odoo cogMenu registry + get_views toolbar ------------------------------------------
const cogToolbar = {
    action: [{ id: 5, name: "Archive", groupNumber: 100 }, { id: 6, name: "Export", url: "/web/export" }],
    print: [{ id: 9, name: "Quotation", domain: [] }, { id: 10, name: "Order" }],
};
class CogA {}
class CogB {}
const cogEntries = [{ Component: CogA, groupNumber: 1 }, { Component: CogB, groupNumber: 100 }];
check("cog toolbar empty", admitCogToolbar(null), { action: [], print: [] });
check("cog toolbar no members", admitCogToolbar({}), { action: [], print: [] });
check("cog toolbar admitted", admitCogToolbar(cogToolbar), {
    action: [{ id: 5, name: "Archive", groupNumber: 100 }, { id: 6, name: "Export", url: "/web/export" }],
    print: [{ id: 9, name: "Quotation", domain: [] }, { id: 10, name: "Order" }],
});
check("cog toolbar numeric string id", admitCogToolbar({ action: [{ id: "12", name: "Act" }] }).action[0].id, "12");
throws("cog toolbar shape", () => admitCogToolbar([]), "server", "Invalid cog menu toolbar.");
throws("cog toolbar member", () => admitCogToolbar({ action: [], extra: [] }), "server", "Invalid cog menu toolbar member.");
throws("cog toolbar too many", () => admitCogToolbar({ action: Array.from({ length: COG_ITEM_LIMIT + 1 }, (_, i) => ({ id: i + 1, name: "A" })) }), "server", "Invalid cog menu action items.");
throws("cog toolbar row", () => admitCogToolbar({ print: [null] }), "server", "Invalid cog menu print item.");
throws("cog toolbar id", () => admitCogToolbar({ action: [{ id: 0, name: "A" }] }), "server", "Invalid cog menu action id.");
throws("cog toolbar name blank", () => admitCogToolbar({ action: [{ id: 1, name: "  " }] }), "server", "Invalid cog menu item description.");
throws("cog toolbar name long", () => admitCogToolbar({ action: [{ id: 1, name: "x".repeat(257) }] }), "server", "Invalid cog menu item description.");
throws("cog toolbar group", () => admitCogToolbar({ action: [{ id: 1, name: "A", groupNumber: -1 }] }), "server", "Invalid cog menu group.");
check("cog registry empty", admitCogRegistry([], []), []);
const cogEnv = { searchModel: { resModel: "x.model" } };
check("cog display isolated per entry", await cogRegistryDisplayed([
    { Component: CogA },
    { Component: CogA, isDisplayed: (env) => env === cogEnv },
    { Component: CogA, isDisplayed: async () => true },
    { Component: CogA, isDisplayed: ({ searchModel }) => searchModel.resModel === "x.model" },
    { Component: CogA, isDisplayed: ({ searchModel }) => searchModel.missing.resModel === "x.model" },
    { Component: CogA, isDisplayed: async () => { throw new Error("boom"); } },
    { Component: CogA, isDisplayed: 1 },
    { Component: CogA, isDisplayed: () => false },
], cogEnv), [true, true, true, true, false, false, false, false]);
check("cog display non-array", await cogRegistryDisplayed(null, cogEnv), []);
check("cog display skip non-record", await cogRegistryDisplayed([null, "x"], cogEnv), [true, true]);
check("cog display empty", await cogRegistryDisplayed([], cogEnv), []);
const cogRegistry = admitCogRegistry(cogEntries, [true, false]);
check("cog registry displayed", cogRegistry.map((i) => [i.key, i.groupNumber, i.kind]), [["cog-CogA", COG_STATIC_GROUP, "component"]]);
check("cog registry component class", cogRegistry[0].Component === CogA, true);
check("cog registry fallback group", admitCogRegistry([{ Component: CogA }], [true])[0].groupNumber, COG_STATIC_GROUP);
throws("cog registry flags", () => admitCogRegistry(cogEntries, [true]), "server", "Invalid cog menu display flags.");
throws("cog registry too many", () => admitCogRegistry(Array(COG_ITEM_LIMIT + 1).fill({ Component: CogA }), Array(COG_ITEM_LIMIT + 1).fill(true)), "server", "Invalid cog menu registry.");
throws("cog registry component shape", () => admitCogRegistry([{ Component: 7 }], [true]), "server", "Invalid cog menu registry entry.");
check("cog action items", cogActionItems(cogToolbar), [
    { key: "action-5", description: "Archive", groupNumber: COG_ACTIONS_GROUP, kind: "action", id: 5 },
    { key: "action-6", description: "Export", groupNumber: COG_ACTIONS_GROUP, kind: "action", id: 6, url: "/web/export" },
]);
check("cog action items empty", cogActionItems(null), []);
check("cog print items", cogPrintItems([{ id: 9, description: "Quotation" }, { disabled: true, description: "None" }, { id: 10, description: "Order", url: "/report/10" }]), [
    { key: "print-9", description: "Quotation", groupNumber: COG_PRINT_GROUP, kind: "print", id: 9 },
    { key: "print-10", description: "Order", groupNumber: COG_PRINT_GROUP, kind: "print", id: 10, url: "/report/10" },
]);
check("cog print items empty", cogPrintItems([{ description: "No report available.", disabled: true }]), []);
throws("cog print items shape", () => cogPrintItems("x"), "server", "Invalid cog menu print items.");
throws("cog print items long description", () => cogPrintItems([{ id: 1, description: "x".repeat(257) }]), "server", "Invalid cog menu item description.");
const cogMerged = cogMenuItems(cogRegistry, cogActionItems(cogToolbar), cogPrintItems([{ id: 9, description: "Quotation" }]));
check("cog menu group order", cogMerged.map((i) => [i.groupNumber, i.kind]), [
    [COG_STATIC_GROUP, "component"], [COG_PRINT_GROUP, "print"],
    [COG_ACTIONS_GROUP, "action"], [COG_ACTIONS_GROUP, "action"],
]);
check("cog menu separators", cogMerged.map((i) => i.separator), [false, true, true, false]);
check("cog menu stable order", cogMenuItems([{ key: "a", groupNumber: 1 }, { key: "b", groupNumber: 1 }], [], []).map((i) => i.key), ["a", "b"]);
check("cog menu non-array sources", cogMenuItems(null, undefined, []), []);
throws("cog menu too many", () => cogMenuItems(Array(3 * COG_ITEM_LIMIT + 1).fill({ key: "x" }), [], []), "server", "Invalid cog menu items.");
check("cog plan action", cogActionPlan({ id: 5 }, { lang: "en_US" }, [1, 2], "sale.order", undefined), {
    kind: "action", id: 5,
    additionalContext: { lang: "en_US", active_id: 1, active_ids: [1, 2], active_model: "sale.order" },
});
check("cog plan domain", cogActionPlan({ action: { id: 9 } }, {}, [3], "x.model", [["id", "=", 3]]).additionalContext, {
    active_id: 3, active_ids: [3], active_model: "x.model", active_domain: [["id", "=", 3]],
});
check("cog plan url", cogActionPlan({ url: "/web/export" }, {}, [], "x.model", undefined), {
    kind: "url", url: "/web/export",
    additionalContext: { active_id: undefined, active_ids: [], active_model: "x.model" },
});
check("cog plan filters ids", cogActionPlan({ id: 1 }, {}, [0, -1, 4, "x"], "x.model", undefined).additionalContext.active_ids, [4]);
throws("cog plan shape", () => cogActionPlan(null, {}, [], "x", undefined), "server", "Invalid cog menu item.");
throws("cog plan missing id", () => cogActionPlan({}, {}, [], "x", undefined), "server", "Invalid cog menu action id.");
throws("cog plan bad id", () => cogActionPlan({ id: true }, {}, [], "x", undefined), "server", "Invalid cog menu action id.");


// ---- control panel adapter, pager and view switcher ---------------------------------------
check("control panel display defaults", admitControlPanelDisplay(null), {
    showSearch: true, showButtons: true, showPager: true, showViewSwitcher: true,
    adaptToScroll: false, layout: "normal",
});
check("control panel display overrides", admitControlPanelDisplay({ showSearch: false, showPager: false, layout: "compact", adaptToScroll: true }), {
    showSearch: false, showButtons: true, showPager: false, showViewSwitcher: true,
    adaptToScroll: true, layout: "compact",
});
check("control panel layouts", CONTROL_PANEL_LAYOUTS, ["none", "compact", "normal"]);
check("control panel display keys", CONTROL_PANEL_DISPLAY_KEYS.length, 6);
check("control panel view types closed set", CONTROL_PANEL_VIEW_TYPES.includes("grid") && CONTROL_PANEL_VIEW_TYPES.includes("qweb") && !CONTROL_PANEL_VIEW_TYPES.includes("bogus"), true);
const cpQweb = controlPanelViewEntries(["list", "qweb"], "qweb");
check("control panel qweb entries", cpQweb.map((e) => [e.type, e.label, e.active, e.icon]), [
    ["list", "List", false, "oi-view-list"], ["qweb", "QWeb", true, "oi-view-qweb"],
]);
throws("control panel display shape", () => admitControlPanelDisplay([]), "server", "Invalid control panel display.");
throws("control panel display member", () => admitControlPanelDisplay({ extra: true }), "server", "Invalid control panel display member.");
throws("control panel display flag", () => admitControlPanelDisplay({ showSearch: 1 }), "server", "Invalid control panel display flag.");
throws("control panel display layout", () => admitControlPanelDisplay({ layout: "wide" }), "server", "Invalid control panel layout.");
check("control panel pager props", controlPanelPagerProps(80, 80, 250), {
    offset: 80, limit: 80, total: 250, minimum: 81, maximum: 160, value: "81-160 / 250",
});
check("control panel pager single", controlPanelPagerProps(4, 1, 9).value, "5 / 9");
check("control panel pager empty", controlPanelPagerProps(0, 80, 0), {
    offset: 0, limit: 80, total: 0, minimum: 1, maximum: 0, value: "",
});
check("control panel pager hostile bounds", controlPanelPagerProps(-3, 0, -1), {
    offset: 0, limit: 1, total: 0, minimum: 1, maximum: 0, value: "",
});
check("control panel pager edit range", pagerEditBounds("21-40", 250, 80), { offset: 20, limit: 20 });
check("control panel pager edit single", pagerEditBounds("7", 250, 80), { offset: 6, limit: 1 });
check("control panel pager edit clamps", pagerEditBounds("900", 12, 80), { offset: 11, limit: 1 });
throws("control panel pager edit shape", () => pagerEditBounds("40-20", 250, 80), "validation", "Invalid pager range.");
const cpEntries = controlPanelViewEntries(["pivot", "list", "pivot", "bogus", "grid"], "pivot");
check("control panel view entries", cpEntries.map((e) => [e.type, e.active, e.icon]), [
    ["pivot", true, "oi-view-pivot"], ["list", false, "oi-view-list"], ["grid", false, "oi-view-grid"],
]);
check("control panel view labels", cpEntries.map((e) => e.label), ["Pivot", "List", "Grid"]);
check("control panel view entries from map", controlPanelViewEntries(new Map([["form", {}], ["kanban", {}]]), "form").map((e) => e.type), ["form", "kanban"]);
check("control panel view entries non-array", controlPanelViewEntries(null, "form"), []);
throws("control panel view entries too many", () => controlPanelViewEntries(Array(CONTROL_PANEL_ENTRY_LIMIT + 1).fill("form"), "form"), "server", "Invalid control panel view entries.");
check("control panel cycle target", controlPanelCycleTarget(cpEntries, "pivot"), "list");
check("control panel cycle wraps", controlPanelCycleTarget(cpEntries, "grid"), "pivot");
check("control panel cycle unknown active", controlPanelCycleTarget(cpEntries, "bogus"), "pivot");
check("control panel cycle single", controlPanelCycleTarget([{ type: "form" }], "form"), "");
class CpExtension {}
check("control panel extensions", admitControlPanelExtensions([
    { Component: CpExtension, model: "x.model" }, { Component: CpExtension, model: "other" }, { Component: 7 },
], "x.model"), [{ key: "cp-extension-0", Component: CpExtension, model: "x.model" }]);
check("control panel extension default model", admitControlPanelExtensions([{ Component: CpExtension }], "x.model")[0].model, "x.model");
throws("control panel extensions shape", () => admitControlPanelExtensions("x", "x.model"), "server", "Invalid control panel extensions.");
throws("control panel extensions model", () => admitControlPanelExtensions([], ""), "server", "Invalid control panel model.");

// ---- list state on SearchState and grouping state in the address -------------------------
const stateOwner = new SearchState({ fields, now, groupBy: { persist: true, multiple: true } });
stateOwner.setCatalogue({ ...catalogue, aggregates: [{ field: "amount", kind: "integer", op: "sum" }] });
check("group aggregates from catalogue", stateOwner.getGroupAggregates(), [{ field: "amount", kind: "integer", op: "sum" }]);
stateOwner.setListState(["state"]);
check("setListState normalizes shorthand", stateOwner.getListState(), { v: 1, by: ["state"], offset: 0, order: "", open: [] });
const listClone = stateOwner.getListState();
listClone.by.push("mutated");
check("getListState returns clone", stateOwner.getListState().by, ["state"]);
stateOwner.clearListState();
check("clearListState", stateOwner.getListState(), undefined);
throws("setListState rejects hostile", () => stateOwner.setListState({ v: 1, by: ["state"], offset: 0, order: "date sideways", open: [] }), "validation", "Invalid grouping state.");
throws("decodeListState rejects version", () => decodeListState({ v: 2, by: ["state"], offset: 0, order: "", open: [] }), "validation", "Invalid grouping state.");
throws("decodeListState rejects duplicate by", () => decodeListState(["state", "state"]), "validation", "Invalid grouping state.");
throws("decodeListState rejects bad open path", () => decodeListState({ v: 1, by: ["state"], offset: 0, order: "", open: [{ path: "not-base64!", offset: 0 }] }), "validation", "Invalid grouping state.");
throws("decodeListState rejects extra key", () => decodeListState({ v: 1, by: ["state"], offset: 0, order: "", open: [], extra: 1 }), "validation", "Invalid grouping state.");
throws("decodeListState rejects zero limit", () => decodeListState({ v: 1, by: ["state"], offset: 0, limit: 0, order: "", open: [] }), "validation", "Invalid grouping state.");
throws("decodeListState rejects oversized state", () => decodeListState(Array.from({ length: 32 }, (_, index) => ("g" + index.toString(36)).padStart(62, "a"))), "validation", "Invalid grouping state.");
check("decodeListState keeps limit", decodeListState({ v: 1, by: ["state"], offset: 0, limit: 40, order: "", open: [] }).limit, 40);
const groupedLoader = new SearchState({ fields, now, groupBy: { persist: true, multiple: true } });
groupedLoader.setCatalogue(catalogue);
const openedPath = encodePath([["state", "open"]]);
const groupedUrl = new URLSearchParams({
    search_groupby: JSON.stringify({ v: 1, by: ["state"], offset: 0, order: "", open: [{ path: openedPath, offset: 0 }] }),
});
check("loadFromUrlParams restores listState object", groupedLoader.loadFromUrlParams(groupedUrl), true);
check("loadFromUrlParams grouping from listState", groupedLoader.getGroupBy(), ["state"]);
check("loadFromUrlParams listState open preserved", groupedLoader.getListState().open, [{ path: openedPath, offset: 0 }]);
const outParams = new URLSearchParams();
groupedLoader.serializeToUrlParams(outParams);
const mergedGroup = JSON.parse(outParams.get("search_groupby"));
check("serializeToUrlParams merges listState", [mergedGroup.v, mergedGroup.by, mergedGroup.open.length], [1, ["state"], 1]);

// ---- favorites store, save and delete ----------------------------------------------------
let loadCount = 0;
const removedFavorites = [];
const stateStore = {
    load: async () => {
        loadCount++;
        return [
            { id: "1", name: "Own Default", domain: [["state", "=", "open"]], groupBy: ["state"], sort: [], isDefault: true, isOwn: true, isShared: false },
            { id: "2", name: "Shared Default", domain: [], groupBy: [], sort: [], isDefault: true, isOwn: false, isShared: true },
        ];
    },
    save: async (draft) => ({
        id: draft.name === "Own Default" ? "1" : "3", name: draft.name, domain: draft.domain, groupBy: draft.groupBy,
        sort: [], isDefault: draft.isDefault, isOwn: true, isShared: draft.isShared,
    }),
    remove: async (id) => { removedFavorites.push(id); },
};
const favState = new SearchState({ fields, now, groupBy: { persist: true, multiple: true } });
check("no favorite store means unavailable", favState.hasFavorites(), false);
await throwsAsync("loadFavorites without store unsupported", () => favState.loadFavorites(), "unsupported", "Saved favorites are not available for this list.");
favState.declareFavorites(stateStore);
check("declareFavorites marks available", favState.hasFavorites(), true);
throws("declareFavorites twice refused", () => favState.declareFavorites(stateStore), "validation", "The favorites of this list are already declared.");
check("favorites not ready before load", favState.favoritesReady(), false);
await favState.loadFavorites();
check("favorites loaded once", [loadCount, favState.favoritesReady(), favState.getFavorites().length], [1, true, 2]);
await favState.loadFavorites();
check("favorites second load is cached", loadCount, 1);
check("defaultFavorite ignores shared default", favState.defaultFavorite().name, "Own Default");
favState.toggleFavorite("1");
favState.addCustomFilter("count", "=", "5");
favState.addFieldFacet("name", "abc");
const replaced = await favState.saveFavorite("Own Default", true, false);
check("saveFavorite returns saved favorite", [replaced.id, replaced.name, replaced.isDefault], ["1", "Own Default", true]);
check("saveFavorite replaces same favorite", favState.getFavorites().map((f) => f.name), ["Shared Default", "Own Default"]);
check("saveFavorite resets facets to favorite", favState.getFacets().map((f) => f.type), ["favorite"]);
check("saveFavorite drops custom filters", favState.getFilters().some((f) => f.custom), false);
const ownState = new SearchState({ fields, now });
ownState.declareFavorites({
    load: async () => [],
    save: async (draft) => ({ id: "3", name: draft.name, domain: draft.domain, groupBy: draft.groupBy, sort: [], isDefault: draft.isDefault, isOwn: true, isShared: draft.isShared }),
    remove: async () => {},
});
ownState.setFavorites([
    { id: "1", name: "Old Default", domain: [], groupBy: [], sort: [], isDefault: true, isOwn: true, isShared: false },
    { id: "2", name: "Shared Off", domain: [], groupBy: [], sort: [], isDefault: true, isOwn: false, isShared: true },
]);
const newDefault = await ownState.saveFavorite("New Default", true, false);
check("saveFavorite marks new default", newDefault.isDefault, true);
check("saveFavorite clears other own defaults", ownState.getFavorites().map((f) => [f.name, f.isDefault]),
    [["Old Default", false], ["Shared Off", true], ["New Default", true]]);
const deleteState = new SearchState({ fields, now });
deleteState.declareFavorites({
    load: async () => [],
    save: async () => { throw new Error("unused"); },
    remove: async (id) => { removedFavorites.push(id); },
});
deleteState.setFavorites([
    { id: "10", name: "Mine", domain: [], groupBy: [], sort: [], isDefault: false, isOwn: true, isShared: false },
    { id: "11", name: "Not mine", domain: [], groupBy: [], sort: [], isDefault: false, isOwn: false, isShared: true },
]);
deleteState.toggleFavorite("10");
await throwsAsync("deleteFavorite refuses non-own", () => deleteState.deleteFavorite("11"), "validation", "Invalid favorite to delete.");
check("deleteFavorite non-own leaves favorites", [removedFavorites.length, deleteState.getFavorites().length], [0, 2]);
await deleteState.deleteFavorite("10");
check("deleteFavorite removes favorite and facet", [removedFavorites, deleteState.getFavorites().map((f) => f.id), deleteState.getFacets()], [["10"], ["11"], []]);
await throwsAsync("deleteFavorite without store", () => new SearchState({ fields, now }).deleteFavorite("10"), "unsupported", "Saved favorites are not available for this list.");
const badLoadState = new SearchState({ fields, now });
badLoadState.declareFavorites({ load: async () => Array.from({ length: MAX_FAVORITES + 1 }, () => ({})) });
await throwsAsync("loadFavorites rejects oversized list", () => badLoadState.loadFavorites(), "server", "Invalid favorite list.");
let loadAttempts = 0;
const flakyState = new SearchState({ fields, now });
flakyState.declareFavorites({
    load: async () => { loadAttempts++; if (loadAttempts === 1) throw new ClientError("server", "boom"); return []; },
});
await throwsAsync("loadFavorites surfaces failure", () => flakyState.loadFavorites(), "server", "boom");
await flakyState.loadFavorites();
check("loadFavorites retries after failure", [loadAttempts, flakyState.favoritesReady()], [2, true]);

const failed = checks.filter((c) => !c.ok);
console.log(`web search/navigation pure replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exit(1);
