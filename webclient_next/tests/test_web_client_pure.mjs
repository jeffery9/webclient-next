// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the pure client app / client bootstrap helpers. Only
// statement-free modules (no @odoo / @web imports) are loaded.
import { isDeepStrictEqual } from "node:util";
import {
    RESPONSE_LIMITS, parseBoundedJson, isLegacyMainMount, DEFAULT_PRODUCT_NAME,
    normalizeProductName, resolveColorScheme, selectBootPage, readLoginPage,
    externalSignInTarget, readBootstrap, isPortalBootstrap, readPortalActions,
    readPortalBootstrap, portalQuery, portalLoginAddress, portalActionId,
    portalStartAction, portalTabMove, recordFormAction, actionResult,
    listRouteOf, crumbId, defaultViewType, isFalsy, switchedRoute, isSwitchableView, reorderApps,
    parseHomemenuOrder, navOverflowCount, appCategoryFor, userInitial,
    entryIndex, entryRoute, readMenuModule, readMenuXmlid, admitMenuResponse, CompanySelector,
    systrayOrder,
    HOME_MENU_COLUMNS, HOME_MENU_SEARCH_NAMESPACE, APP_SWITCHER_SMALL_WIDTH,
    APP_SWITCHER_TITLES, homeMenuColumns, homeMenuFocusedIndex, homeMenuKeyCommand,
    homeMenuSearchValue, homeMenuPaletteQuery, homeMenuPaletteResults,
    appSwitcherState, appSwitcherClick, appSwitcherSmallScreen, homeMenuDropOrder,
    parseHomemenuConfigOrder, reorderRootMenus, drawerSwipeCloses,
    NAV_TAB_LIMIT, navTabStorageKey, emptyNavTabs, decodeNavTabs, encodeNavTabs,
    openNavTab, activateNavTab, closeNavTab, updateNavTab, navTabById,
    navTabRouteObject, navTabIndex, navTabIndexFor, navTabMove, navTabCloseKey,
    NAV_APP_DRAG_TYPE, NAV_TAB_DRAG_TYPE, moveNavTab, navTabAppToken,
    ODOO_ACTION_TYPES, ODOO_ACTION_CHAIN_LIMIT, admitOdooAction, admitOdooActionResponse,
    odooActionRequest, odooReportUrl, odooActionRoute, odooActionPlan,
    NATIVE_REGISTRY_LIMIT, nativeActionTag, admitNativeComponents, admitNativeSystray,
    admitNativeUserMenuItems, nativeActionScreen, NATIVE_USER_MENU_DEFAULT_SEQUENCE,
} from "../static/src/js/web_client_pure.js";

const checks = [];
const check = (name, got, want) => {
    const ok = isDeepStrictEqual(got, want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const throws = (name, fn, code, message) => {
    try { fn(); checks.push({ name, ok: false }); console.error(`  FAIL ${name}: no throw`); }
    catch (error) {
        const ok = (!code || error.code === code) && (!message || error.message === message);
        checks.push({ name, ok });
        if (!ok) console.error(`  FAIL ${name}: code=${error.code} message=${error.message}`);
    }
};

// ---- bounded JSON --------------------------------------------------------------
check("json limits", RESPONSE_LIMITS.maxDepth, 64);
check("json basic", parseBoundedJson('{"a":[1,true,null,"x"],"b":-2.5e2}'), { a: [1, true, null, "x"], b: -250 });
check("json unicode escape", parseBoundedJson('"\\u00e9\\n"'), "é\n");
check("json surrogate pair", parseBoundedJson('"\\ud83d\\ude00"'), "😀");
check("json frozen", Object.isFrozen(parseBoundedJson('{"a":[1]}').a), true);
check("json proto own", Object.hasOwn(parseBoundedJson('{"__proto__":{"x":1}}'), "__proto__"), true);
check("json proto safe", Object.getPrototypeOf(parseBoundedJson('{"__proto__":{"x":1}}')), Object.prototype);
check("json bytes", parseBoundedJson(new TextEncoder().encode('{"k":1}')), { k: 1 });
throws("json trailing", () => parseBoundedJson("1 2"));
throws("json duplicate", () => parseBoundedJson('{"a":1,"a":2}'));
throws("json control", () => parseBoundedJson('"a\u0001"'));
throws("json bad escape", () => parseBoundedJson('"\\x"'));
throws("json unpaired high", () => parseBoundedJson('"\\ud800x"'));
throws("json unpaired low", () => parseBoundedJson('"\\udc00"'));
throws("json non finite", () => parseBoundedJson("1e400"));
throws("json depth", () => parseBoundedJson("[[[1]]]", { maxDepth: 2 }));
throws("json bytes limit", () => parseBoundedJson("12345", { maxBytes: 4 }));
throws("json invalid utf8", () => parseBoundedJson(new Uint8Array([0xff])));
throws("json bad type", () => parseBoundedJson(42));

// ---- product / theme / mount -----------------------------------------------------
check("product default", DEFAULT_PRODUCT_NAME, "WebClient Next");
check("product trim", normalizeProductName("  Acme  "), "Acme");
check("product empty", normalizeProductName("   "), "WebClient Next");
check("product non string", normalizeProductName(null), "WebClient Next");
check("legacy main", isLegacyMainMount("main"), true);
check("legacy div", isLegacyMainMount("DIV"), false);
check("color system light", resolveColorScheme("system", false), "light");
check("color system dark", resolveColorScheme("system", true), "dark");
check("color light", resolveColorScheme("light", true), "light");
check("color false", resolveColorScheme(false, true), "dark");
throws("color invalid", () => resolveColorScheme("blue", false));

// ---- boot branches / login page ---------------------------------------------------
check("boot login", selectBootPage({ login: true }), "login");
check("boot internal", selectBootPage({ bootstrap: { wire_major: 1 } }), "internal");
check("boot portal", selectBootPage({ bootstrap: { portal_actions: [] } }), "portal");
throws("boot both", () => selectBootPage({ login: true, bootstrap: {} }), undefined, "Invalid application page data.");
throws("boot neither", () => selectBootPage({}), undefined, "Invalid application page data.");
const loginData = { csrf: "tok", redirect: "/web", error: null, external_label: "SSO", can_link_external: true };
check("login page ok", readLoginPage(loginData, "https://app.example"), {
    csrf: "tok", redirect: "/web", error: null, external_label: "SSO", can_link_external: true,
});
check("login page error", readLoginPage({ csrf: "t", redirect: "/", error: "Bad login" }, "https://app.example").error, "Bad login");
throws("login page cross origin", () => readLoginPage({ csrf: "t", redirect: "/\\evil", error: null }, "https://app.example"), undefined);
throws("login page protocol relative", () => readLoginPage({ csrf: "t", redirect: "//evil.example", error: null }, "https://app.example"), undefined, "Invalid sign-in redirect.");
throws("login page external without label", () => readLoginPage({ csrf: "t", redirect: "/", error: null, can_link_external: true }, "https://app.example"), undefined, "Invalid external sign-in policy.");
throws("login page external non bool", () => readLoginPage({ csrf: "t", redirect: "/", error: null, external_label: "SSO", can_link_external: "yes" }, "https://app.example"), undefined, "Invalid external sign-in policy.");
check("login redirect absolute path ok", readLoginPage({ csrf: "t", redirect: "/odoo/action-3?cids=1", error: null }, "https://app.example").redirect, "/odoo/action-3?cids=1");
throws("external target http remote", () => externalSignInTarget("http://idp.example/login"), undefined, "External sign-in is unavailable.");
throws("external target ftp", () => externalSignInTarget("ftp://idp.example/x"));
check("external target https", externalSignInTarget("https://idp.example/login?x=1"), "https://idp.example/login?x=1");
check("external target loopback", externalSignInTarget("http://127.0.0.1:8080/x"), "http://127.0.0.1:8080/x");
check("external target loopback v6", externalSignInTarget("http://[::1]:8080/x"), "http://[::1]:8080/x");

// ---- internal bootstrap ------------------------------------------------------------
const bootstrapRaw = {
    wire_major: 1,
    registry_version: "reg-1",
    asset_version: "asset-1",
    identity: { uid: 7, name: "Jane", internal: true },
    companies: [{ id: 1, name: "Root", parent_id: null }, { id: 2, name: "Child", parent_id: 1 }],
    current_company_id: 1,
    allowed_company_ids: [1, 2],
    active_company_ids: [1, 2],
    locale: { lang: "en_US", tz: "UTC", direction: "ltr", date_format: "YYYY-MM-DD", time_format: "HH:mm:ss", decimal_point: ".", thousands_sep: ",", grouping: [3, 0] },
    csrf: { logout: "tok" },
    thread_reconnect_ms: [1000, 12000],
    attachment_limits: null,
    rpc_body_bytes: 1048576,
    renderers: [{ key: "web.list", schema_major: 1 }],
};
const boot = readBootstrap(bootstrapRaw);
check("bootstrap version", boot.wire_major, 1);
check("bootstrap user", [boot.userId, boot.userName], [7, "Jane"]);
check("bootstrap company", [boot.companyId, boot.currentCompanyId], [1, 1]);
check("bootstrap companies", boot.companies.map((c) => [c.id, c.parent_id]), [[1, null], [2, 1]]);
check("bootstrap context", boot.context, { allowed_company_ids: [1, 2], lang: "en_US", tz: "UTC" });
check("bootstrap csrf", boot.csrf.logout, "tok");
check("bootstrap reconnect", boot.threadReconnect, { company: 1, csrf: "tok", retry: [1000, 12000] });
check("bootstrap locale", boot.editorLocale.lang, "en_US");
check("bootstrap numeric", boot.numericLocale.decimal_point, ".");
check("bootstrap no reconnect", readBootstrap({ ...bootstrapRaw, thread_reconnect_ms: null }).threadReconnect, undefined);
for (const [label, patch, code] of [
    ["wire", { wire_major: 2 }, "unsupported"],
    ["internal", { identity: { uid: 7, name: "J", internal: false } }, "permission"],
    ["registry", { registry_version: 5 }, "server"],
    ["active empty", { active_company_ids: [] }, "server"],
    ["active not allowed", { allowed_company_ids: [1], active_company_ids: [1, 2] }, "server"],
    ["active unknown company", { allowed_company_ids: [1, 2, 9], active_company_ids: [1, 9] }, "server"],
    ["current not active", { current_company_id: 2, active_company_ids: [1] }, "server"],
    ["current not allowed", { current_company_id: 2, allowed_company_ids: [1], active_company_ids: [1] }, "server"],
    ["thread retry shape", { thread_reconnect_ms: [1000] }, undefined],
    ["thread retry order", { thread_reconnect_ms: [2000, 1000] }, undefined],
    ["thread retry zero", { thread_reconnect_ms: [0, 1000] }, undefined],
]) {
    throws(`bootstrap rejects ${label}`, () => readBootstrap({ ...bootstrapRaw, ...patch }), code);
}

// ---- portal bootstrap -------------------------------------------------------------
check("portal detect", isPortalBootstrap({ portal_actions: [] }), true);
check("portal detect array", isPortalBootstrap([]), false);
check("portal detect null", isPortalBootstrap(null), false);
check("portal read actions", readPortalActions({ portal_actions: [{ id: 3, name: "Tickets", tag: "portal.ticket" }] }), [{ id: 3, name: "Tickets", tag: "portal.ticket" }]);
throws("portal actions empty", () => readPortalActions({ portal_actions: [] }), "server", "Invalid portal actions.");
throws("portal actions dup", () => readPortalActions({ portal_actions: [{ id: 3, name: "A", tag: "a.b" }, { id: 3, name: "B", tag: "a.c" }] }), "server", "Invalid portal actions.");
throws("portal actions bad tag text", () => readPortalActions({ portal_actions: [{ id: 3, name: 5, tag: "a.b" }] }));
const portalRaw = {
    wire_major: 1,
    asset_version: "asset-1",
    identity: { uid: 9, name: "Pat", internal: false },
    current_company_id: 1,
    active_company_ids: [1],
    locale: bootstrapRaw.locale,
    csrf: { logout: "ptok" },
    portal_actions: [{ id: 4, name: "Invoices", tag: "portal.invoice" }],
};
const portal = readPortalBootstrap(portalRaw);
check("portal bootstrap identity", [portal.identity.internal, portal.userName, portal.userId], [false, "Pat", 9]);
check("portal bootstrap actions", portal.actions.length, 1);
check("portal bootstrap csrf", portal.csrf, "ptok");
check("portal bootstrap context", portal.context, { allowed_company_ids: [1], lang: "en_US", tz: "UTC" });
throws("portal bootstrap internal true", () => readPortalBootstrap({ ...portalRaw, identity: { uid: 9, name: "Pat", internal: true } }), "server", "A portal bootstrap must name a portal user.");
throws("portal bootstrap company", () => readPortalBootstrap({ ...portalRaw, active_company_ids: [2] }), "server", "Invalid company context.");
throws("portal bootstrap wire", () => readPortalBootstrap({ ...portalRaw, wire_major: 0 }), "unsupported");

check("portal query", portalQuery("?cids=1-2&debug=1&active_id=4&x=9", true), "?cids=1-2&debug=1&active_id=4");
check("portal query same action only active id", portalQuery("?active_id=4", false), "");
check("portal query active id zero", portalQuery("?active_id=0", true), "");
check("portal action id", portalActionId("/odoo/action-42"), "42");
check("portal action id none", portalActionId("/odoo/action-x"), null);
const pa = [{ id: 4, name: "A", tag: "a.b" }, { id: 5, name: "B", tag: "a.c" }];
check("portal start named", portalStartAction(pa, "/odoo/action-5").id, 5);
check("portal start fallback", portalStartAction(pa, "/web").id, 4);
check("portal tab right", portalTabMove("ArrowRight", 1, 2), 0);
check("portal tab left", portalTabMove("ArrowLeft", 0, 2), 1);
check("portal tab home", portalTabMove("Home", 1, 3), 0);
check("portal tab end", portalTabMove("End", 0, 3), 2);
check("portal tab other", portalTabMove("Enter", 0, 3), undefined);
check("portal login address", portalLoginAddress({ pathname: "/odoo/action-4", search: "?cids=1&active_id=4&x=1" }), "/web/login?redirect=%2Fodoo%2Faction-4%3Fcids%3D1%26active_id%3D4");
check("portal login address other", portalLoginAddress({ pathname: "/web", search: "?active_id=4" }), "/web/login?redirect=%2Fweb");
check("record form action", recordFormAction("res.partner", 7, "Jane"), { type: "ir.actions.act_window", name: "Jane", res_model: "res.partner", res_id: 7, views: [[false, "form"]], target: "current" });

// ---- action result ------------------------------------------------------------------
const wrap = (result) => ({ wire_major: 1, result });
const listWindow = {
    kind: "current_window", name: "Orders", model: "sale.order",
    views: [{ id: null, type: "list" }, { id: 12, type: "form" }],
    domain: [["state", "=", "sale"]], context: { default_name: "x", active_test: true, search_default_open: 1 },
};
check("action current list", actionResult(wrap(listWindow)), listWindow);
const singleWindow = { kind: "current_window", name: "Order", model: "sale.order", res_id: 5, views: [{ id: null, type: "form" }], domain: [["id", "=", 5]], context: {} };
check("action current single", actionResult(wrap(singleWindow)), singleWindow);
const gridWindow = { kind: "current_window", name: "Grid", model: "x.model", views: [{ id: 1, type: "grid" }, { id: 2, type: "list" }, { id: 3, type: "form" }], domain: [], context: {} };
check("action current grid", actionResult(wrap(gridWindow)).views.map((v) => v.type), ["grid", "list", "form"]);
throws("action unknown member", () => actionResult(wrap({ ...listWindow, extra: 1 })), "unsupported", "Unknown action result member: extra.");
throws("action missing member", () => actionResult(wrap({ kind: "none", extra2: 1 })));
throws("action envelope extra", () => actionResult({ wire_major: 1, result: { kind: "none" }, x: 1 }), "unsupported");
throws("action wire", () => actionResult({ wire_major: 2, result: { kind: "none" } }), "unsupported");
throws("action large", () => actionResult(wrap({ kind: "notification", title: null, message: "x".repeat(5000), level: "info", then_close: true })));
throws("action bad model", () => actionResult(wrap({ ...listWindow, model: "Bad Model" })));
throws("action single shape", () => actionResult(wrap({ ...singleWindow, views: [{ id: null, type: "list" }] })), "unsupported");
throws("action list shape order", () => actionResult(wrap({ ...listWindow, views: [{ id: 1, type: "form" }] })), "unsupported");
throws("action single domain scope", () => actionResult(wrap({ ...singleWindow, domain: [] })));
throws("action bad domain", () => actionResult(wrap({ ...listWindow, domain: [["state", "="]] })));
throws("action domain arity", () => actionResult(wrap({ ...listWindow, domain: ["&"] })));
throws("action bad context key", () => actionResult(wrap({ ...listWindow, context: { foo: 1 } })), "unsupported");
throws("action search default key", () => actionResult(wrap({ ...listWindow, context: { search_default_1: 1 } })));
throws("action active_test type", () => actionResult(wrap({ ...listWindow, context: { active_test: 1 } })));
throws("action product uom product_id", () => actionResult(wrap({ ...listWindow, model: "product.uom", context: { product_id: 0 } })));
throws("action product uom product_ids", () => actionResult(wrap({ ...listWindow, model: "product.uom", context: { product_ids: [1, -2] } })));
throws("action product uom active_model", () => actionResult(wrap({ ...listWindow, model: "product.uom", context: { active_model: "x" } })));
check("action product uom ok", actionResult(wrap({ ...listWindow, model: "product.uom", context: { product_id: 2, active_model: "product.template" } })).context.product_id, 2);
throws("action literal depth", () => actionResult(wrap({ ...listWindow, context: { default_name: [[[[[[["deep"]]]]]]] } })));
const wizard = { kind: "window", name: "Wizard", model: "x.wizard", res_id: null, views: [{ id: 3, type: "form" }], context: { default_count: 2 } };
check("action window", actionResult(wrap(wizard)), wizard);
throws("action window view count", () => actionResult(wrap({ ...wizard, views: [] })), "unsupported");
throws("action window view type", () => actionResult(wrap({ ...wizard, views: [{ id: 3, type: "list" }] })), "unsupported");
throws("action window context key", () => actionResult(wrap({ ...wizard, context: { name: "x" } })), "unsupported");
throws("action window large", () => actionResult(wrap({ ...wizard, context: { default_text: "x".repeat(20000) } })));
throws("action window depth", () => actionResult(wrap({ ...wizard, context: { default_name: [[[[[[["deep"]]]]]]] } })));
const notification = { kind: "notification", title: null, message: "Saved", level: "success", then_close: false };
check("action notification", actionResult(wrap(notification)), notification);
throws("action notification level", () => actionResult(wrap({ ...notification, level: "fatal" })));
throws("action notification close", () => actionResult(wrap({ ...notification, then_close: 0 })));
const clientResult = { kind: "client", id: 4, name: "Board", tag: "webclient_next.app", params: { a: [1, { b: true }] } };
check("action client", actionResult(wrap(clientResult)), clientResult);
check("action client native tag", actionResult(wrap({ ...clientResult, tag: "reload_context" })), { ...clientResult, tag: "reload_context" });
throws("action client tag", () => actionResult(wrap({ ...clientResult, tag: "BadTag" })));
throws("action client params depth", () => actionResult(wrap({ ...clientResult, params: { a: [[[[[[1]]]]]] } })));
check("action attachment", actionResult(wrap({ kind: "attachment_download", attachment_id: 9 })), { kind: "attachment_download", attachment_id: 9 });
throws("action attachment zero", () => actionResult(wrap({ kind: "attachment_download", attachment_id: 0 })), "server", "Invalid attachment id.");
const report = { kind: "report", name: "Invoices", report: "account.report_invoice", model: "account.move", ids: [1, 2] };
check("action report", actionResult(wrap(report)), report);
throws("action report ids", () => actionResult(wrap({ ...report, ids: [] })), "server", "Invalid report records.");
throws("action report name", () => actionResult(wrap({ ...report, report: "bad report" })));
check("action none", actionResult(wrap({ kind: "none" })), { kind: "none" });
check("action close", actionResult(wrap({ kind: "close" })), { kind: "close" });
throws("action kind", () => actionResult(wrap({ kind: "launch" })), "unsupported", "Unsupported action result kind.");

// ---- app shell helpers ------------------------------------------------------------
const route = { action: "26", menu: "3", id: "5", view_type: "form", cids: ["1"], debug: "1", search_groupby: "[{\"by\":\"stage_id\",\"values\":[]}]" };
check("list route", listRouteOf(route), { action: "26", menu: "3", cids: ["1"], debug: "1", search_groupby: route.search_groupby });
check("crumb id list", crumbId(route), "action-26-list");
check("crumb id form", crumbId(route, 5), "action-26-form-5");
check("crumb id via", crumbId({ action: "26", method_action: "x:1" }, 5), "action-26-via-x:1-form-5");
check("default view record", defaultViewType([[1, "list"], [2, "form"]], "5"), "list");
check("default view list no record", defaultViewType([[1, "list"], [2, "form"]], undefined), "list");
check("default view pivot record", defaultViewType([[1, "pivot"], [2, "form"]], "5"), "form");
check("default view pivot no record", defaultViewType([[1, "pivot"], [2, "form"]], undefined), "pivot");
check("default view pinned board", defaultViewType([[1, "kanban"], [2, "form"]], "5", [], true), "form");
check("default view dashboard card", defaultViewType([[null, "kanban"], [2, "form"]], undefined, [{ widget: "dashboard_card" }], false), "kanban");
check("default hierarchy", defaultViewType([[1, "hierarchy"]], "5"), "hierarchy");
check("default qweb", defaultViewType([[91, "qweb"]], undefined), "qweb");
check("default qweb record with form", defaultViewType([[91, "qweb"], [2, "form"]], "5"), "form");
check("default qweb record without form", defaultViewType([[91, "qweb"]], "5"), "qweb");
check("switchable qweb", isSwitchableView("qweb"), true);
check("isFalsy false", isFalsy(false), true);
check("isFalsy zero string", isFalsy(" 0 "), true);
check("isFalsy false string", isFalsy("FALSE"), true);
check("isFalsy empty", isFalsy(""), false);
check("isFalsy one", isFalsy(1), false);

const switchedPivot = switchedRoute(route, "pivot");
check("switched pivot view", switchedPivot.view_type, "pivot");
check("switched pivot drops record and grouping", [switchedPivot.id, switchedPivot.search_groupby], [undefined, undefined]);
check("switched pivot keeps others", switchedPivot.action, "26");
const kanbanRoute = { action: "1", search_groupby: JSON.stringify({ v: 1, by: ["stage_id"], offset: 0, order: "", open: [] }) };
check("switched kanban trims grouping", switchedRoute(kanbanRoute, "kanban").search_groupby, JSON.stringify(["stage_id"]));
check("switched kanban empty grouping dropped", Object.hasOwn(switchedRoute({ action: "1", search_groupby: JSON.stringify({ v: 1, by: [], offset: 0, order: "", open: [] }) }, "kanban"), "search_groupby"), false);
throws("switched kanban bad grouping", () => switchedRoute({ action: "1", search_groupby: "{" }, "kanban"), "validation", "Invalid grouping state.");
const calendarRoute = { action: "1", view_type: "calendar", calendar_date: "2026-02-01", calendar_scale: "week", graph_measure: "x", pivot_rows: "a" };
const ganttRoute = switchedRoute(calendarRoute, "gantt");
check("switched gantt date", [ganttRoute.gantt_date, ganttRoute.gantt_scale], ["2026-02-01", "week"]);
check("switched gantt drops calendar/pivot/graph", ["calendar_date" in ganttRoute, "calendar_scale" in ganttRoute, "pivot_rows" in ganttRoute, "graph_measure" in ganttRoute], [false, false, false, false]);
const calendarBack = switchedRoute(ganttRoute, "calendar");
check("switched calendar date back", calendarBack.calendar_date, "2026-02-01");
check("switched graph default", switchedRoute({ action: "1" }, "graph").graph_measure, undefined);
check("switched qweb view", switchedRoute({ action: "1", view_type: "list" }, "qweb").view_type, "qweb");
check("reorder apps", reorderApps([1, 2, 3, 4], [3, 1]), [3, 1, 2, 4]);
check("reorder apps unknown", reorderApps([1, 2], [9]), [1, 2]);
check("homemenu order", parseHomemenuOrder('["3", 2, -1, 0, "x"]'), [3, 2]);
check("homemenu order bad", parseHomemenuOrder("{"), null);
check("homemenu order non string", parseHomemenuOrder(null), null);
check("homemenu order not array", parseHomemenuOrder('{"a":1}'), null);
check("nav overflow fits", navOverflowCount(100, [50, 50], 400, 46, 10), 0);
check("nav overflow move tail", navOverflowCount(100, [50, 50, 50], 220, 46, 10), 2);
check("nav overflow move all", navOverflowCount(100, [150], 120, 46, 10), 1);
check("app category crm", appCategoryFor("crm"), { key: "sales", label: "Sales & CRM" });
check("app category stock", appCategoryFor("stock"), { key: "operations", label: "Operations" });
check("app category mail", appCategoryFor("mail"), { key: "productivity", label: "Productivity" });
check("app category unknown", appCategoryFor(null), { key: "system", label: "Administration" });
check("user initial", userInitial(" jane"), "J");
check("user initial empty", userInitial(""), "U");

check("entry index ok", entryIndex({ appIndex: 3 }), 3);
check("entry index negative", entryIndex({ appIndex: -1 }), undefined);
check("entry index non int", entryIndex({ appIndex: 1.5 }), undefined);
check("entry index null", entryIndex(null), undefined);
const keptUrl = new URL("https://app.example/odoo/action-26?id=5&view_type=form&cids=2&debug=1");
const keptState = { appIndex: 1, route: "/odoo/action-26?id=5&view_type=form&search_filters=x&cids=1" };
const entry = entryRoute(keptState, keptUrl);
check("entry route kept", [entry.action, entry.id, entry.cids, entry.debug], ["26", "5", ["2"], "1"]);
check("entry route kept param", entry.search_filters, "x");
check("entry route mismatch", entryRoute({ route: "/odoo/action-99" }, keptUrl).action, "26");
check("entry route bad kept", entryRoute({ route: "//evil" }, keptUrl).action, "26");
const relatedUrl = new URL("https://app.example/odoo/action-26?method_action=00000000-0000-4000-8000-000000000000%3A1");
const relatedEntry = entryRoute({ route: "/odoo/action-26?method_action=00000000-0000-4000-8000-000000000000%3A1" }, relatedUrl);
check("entry route related", relatedEntry.method_action, "00000000-0000-4000-8000-000000000000:1");
check("entry route bad related", entryRoute({ route: "/odoo/action-26?method_action=real%3A1" }, relatedUrl).method_action, "00000000-0000-4000-8000-000000000000:1");
check("menu module null", readMenuModule(null), null);
throws("menu module empty", () => readMenuModule(""), "server", "Invalid menu module.");
throws("menu module non string", () => readMenuModule(5));
const menuResponse = {
    wire_major: 1, registry_version: "reg-1",
    nodes: [
        { id: 10, label: "Sales", action_id: null, children: [11], parent_id: null, icon: "icon", module: "sale", action_kind: null },
        { id: 11, label: "Orders", action_id: 501, children: [], parent_id: 10, icon: null, module: "sale", action_kind: "window" },
    ],
    roots: [10],
};
const admittedMenus = admitMenuResponse(menuResponse, "reg-1");
check("menus accepted", [admittedMenus.menus.size, admittedMenus.roots], [2, [10]]);
check("menu kind window", admittedMenus.menus.get(11).kind, "window");
throws("menus registry change", () => admitMenuResponse(menuResponse, "reg-2"), "unsupported", "Menus changed. Reload the application.");
throws("menus wire", () => admitMenuResponse({ ...menuResponse, wire_major: 2 }, "reg-1"), "unsupported");
throws("menus duplicate id", () => admitMenuResponse({ ...menuResponse, nodes: [...menuResponse.nodes, { ...menuResponse.nodes[1] }] }, "reg-1"), "server", "Invalid menu identity.");
throws("menus unreachable", () => admitMenuResponse({ ...menuResponse, roots: [] }, "reg-1"), "server", "Unreachable menu nodes.");
throws("menus cycle", () => admitMenuResponse({ ...menuResponse, nodes: [{ ...menuResponse.nodes[0], children: [10] }], roots: [10] }, "reg-1"), "server", "Invalid menu tree.");
throws("menus bad action kind", () => admitMenuResponse({ ...menuResponse, nodes: [menuResponse.nodes[0], { ...menuResponse.nodes[1], action_kind: "report" }] }, "reg-1"), "server", "Invalid menu action kind.");
check("menu client kind", admitMenuResponse({ ...menuResponse, nodes: [menuResponse.nodes[0], { ...menuResponse.nodes[1], action_kind: "client" }] }, "reg-1").menus.get(11).kind, "client");

// ---- company selector ----------------------------------------------------------------
const companies = [
    { id: 1, name: "Root", parentId: null },
    { id: 2, name: "Alpha", parentId: 1 },
    { id: 3, name: "Beta", parentId: 1 },
    { id: 4, name: "Gamma", parentId: 2 },
    { id: 5, name: "Other", parentId: null },
];
const selector = new CompanySelector(companies, [1], [1, 2, 3, 4, 5]);
check("selector roots sorted", selector.computeVisibleCompanies().map((v) => [v.company.id, v.level]), [[5, 0], [1, 0], [2, 1], [4, 2], [3, 1]]);
check("selector filter", selector.computeVisibleCompanies("beta").map((v) => v.company.id), [3]);
check("selector single mode initial", selector.isSingleCompanyMode(), true);
selector.switchCompany("toggle", 2);
check("selector toggle cascades child", selector.selectedCompanyIds, [1, 2, 4]);
check("selector changed", selector.hasSelectionChanged, true);
selector.deselectCompany(2);
check("selector deselect cascades", selector.selectedCompanyIds, [1]);
selector.selectCompany(5);
check("selector two roots not single", [selector.selectedCompanyIds, selector.isSingleCompanyMode()], [[1, 5], false]);
selector.reset();
check("selector reset", [selector.selectedCompanyIds, selector.hasSelectionChanged], [[1], false]);
selector.switchCompany("loginto", 4);
check("selector loginto", selector.selectedCompanyIds, [4]);
selector.reset();
selector.selectCompany(1);
selector.selectAll([1, 2, 3, 4]);
check("selector selectAll deselect when any", selector.selectedCompanyIds, []);
check("selector allowed", [selector.isCompanyAllowed(2), selector.isCompanyAllowed(9)], [true, false]);
const restricted = new CompanySelector(companies, [1, 2], [1, 2]);
check("selector partial branch not single", restricted.isSingleCompanyMode(), false);
restricted.selectCompany(4);
check("selector denied branch", [restricted.selectedCompanyIds, restricted.isSingleCompanyMode()], [[1, 2], false]);

// ---- systray order --------------------------------------------------------------------
const entries = [["a", { sequence: 1 }], ["b", { sequence: 2 }], ["c", { sequence: 3 }]];
check("systray reverse filter", systrayOrder(entries, [true, false, true]).map((item) => item.key), ["c", "a"]);
check("systray keeps key", systrayOrder(entries, [true, true, true])[0].sequence, 3);

// ---- navigation tabs (browser-style multi-screen strip) ----------------------------------
check("navtab storage key", navTabStorageKey(7), "app.navtabs.v1.7");
check("navtab limit", NAV_TAB_LIMIT, 16);
check("navtab empty", emptyNavTabs(), { tabs: [], activeId: "", nextId: 1 });
check("navtab decode non string", decodeNavTabs(null, 7), null);
check("navtab decode bad json", decodeNavTabs("{", 7), null);
let tabState = emptyNavTabs();
const opened1 = openNavTab(tabState, { action: "501", cids: ["1", "2"] }, " Orders ");
check("navtab open creates", [opened1.created, opened1.tabId, opened1.state.activeId, opened1.state.tabs[0].title, opened1.state.tabs[0].route],
    [true, "t1", "t1", "Orders", "/odoo/action-501?cids=1,2"]);
check("navtab open bad route", openNavTab(tabState, { action: "0" }, "x").created, false);
check("navtab open bad route keeps state", openNavTab(tabState, { action: "0" }, "x").state.tabs.length, 0);
const opened2 = openNavTab(opened1.state, { action: "601" }, "");
check("navtab second id", [opened2.tabId, opened2.state.activeId, opened2.state.tabs[1].title], ["t2", "t2", "Untitled"]);
const openedDup = openNavTab(opened2.state, { action: "501", cids: ["1", "2"] }, "Ignored");
check("navtab duplicate route activates existing", [openedDup.created, openedDup.tabId, openedDup.state.activeId, openedDup.state.tabs.length],
    [false, "t1", "t1", 2]);
check("navtab duplicate route keeps title", openedDup.state.tabs[0].title, "Orders");
check("navtab activate missing no-op", activateNavTab(openedDup.state, "t9").activeId, "t1");
check("navtab activate", activateNavTab(openedDup.state, "t2").activeId, "t2");
const updated = updateNavTab(openedDup.state, "t2", { action: "777", view_type: "list" }, "List");
check("navtab update route and title", [updated.tabs[1].route, updated.tabs[1].title], ["/odoo/action-777?view_type=list", "List"]);
check("navtab update unknown no-op", updateNavTab(updated, "t9", { action: "1" }, "x"), updated);
check("navtab update invalid route keeps old", updateNavTab(updated, "t1", { action: "0" }, "Keep").tabs[0].route, "/odoo/action-501?cids=1,2");
const three = openNavTab(updated, { action: "801" }, "Third").state;
const closedInactive = closeNavTab(three, "t2");
check("navtab close inactive keeps active", [closedInactive.activeId, closedInactive.tabs.map((tab) => tab.id)], ["t3", ["t1", "t3"]]);
const closedActive = closeNavTab(three, "t3");
check("navtab close active picks left neighbour", [closedActive.activeId, closedActive.tabs.map((tab) => tab.id)], ["t2", ["t1", "t2"]]);
const closedFirst = closeNavTab(closeNavTab(activateNavTab(three, "t1"), "t1"), "t2");
check("navtab close active middle picks right neighbour", closeNavTab(three, "t2").activeId, "t3");
check("navtab close active first picks right", closedFirst.activeId, "t3");
const closedLast = closeNavTab(closedFirst, "t3");
check("navtab close last empties active", [closedLast.activeId, closedLast.tabs.length], ["", 0]);
check("navtab close missing no-op", closeNavTab(three, "t9"), three);
check("navtab by id", [navTabById(three, "t2").title, navTabById(three, "t9")], ["List", null]);
check("navtab route object", navTabRouteObject(three, "t1"), { action: "501", cids: ["1", "2"] });
check("navtab route object missing", navTabRouteObject(three, "t9"), null);
check("navtab index", [navTabIndex(three, "t3"), navTabIndex(three, "t9")], [2, -1]);
check("navtab roving index", [0, 1, 2].map((index) => navTabIndexFor(three, index)), [-1, -1, 0]);
check("navtab roving no active uses first", [0, 1].map((index) => navTabIndexFor(opened1.state && { ...opened1.state, activeId: "" }, index)), [0, -1]);
check("navtab key move", [navTabMove("ArrowRight", 2, 3), navTabMove("ArrowLeft", 0, 3), navTabMove("Home", 2, 3), navTabMove("End", 0, 3), navTabMove("x", 0, 3), navTabMove("ArrowRight", 0, 0)], [0, 2, 0, 2, undefined, undefined]);
check("navtab close keys", [navTabCloseKey("Delete"), navTabCloseKey("Backspace"), navTabCloseKey("a")], [true, true, false]);
const encoded = encodeNavTabs(three, 7);
const decoded = decodeNavTabs(encoded, 7);
check("navtab roundtrip", decoded, { tabs: three.tabs, activeId: three.activeId, nextId: three.nextId });
check("navtab decode wrong user", decodeNavTabs(encoded, 8), null);
check("navtab decode wrong version", decodeNavTabs(encoded.replace('"version":1', '"version":2'), 7), null);
check("navtab decode extra key", decodeNavTabs(JSON.stringify({ ...JSON.parse(encoded), extra: 1 }), 7), null);
check("navtab decode unknown active", decodeNavTabs(JSON.stringify({ ...JSON.parse(encoded), activeId: "t9" }), 7), null);
check("navtab decode missing active", decodeNavTabs(JSON.stringify({ ...JSON.parse(encoded), activeId: "" }), 7), null);
check("navtab decode duplicate id", decodeNavTabs(JSON.stringify({ ...JSON.parse(encoded), tabs: [three.tabs[0], { ...three.tabs[1], id: "t1" }] }), 7), null);
check("navtab decode large nextId", decodeNavTabs(JSON.stringify({ ...JSON.parse(encoded), nextId: 1 }), 7), null);
check("navtab decode bad route", decodeNavTabs(JSON.stringify({ ...JSON.parse(encoded), tabs: [{ id: "t1", title: "X", route: "/odoo/action-0" }] }), 7), null);
check("navtab decode bad title", decodeNavTabs(JSON.stringify({ ...JSON.parse(encoded), tabs: [{ id: "t1", title: "", route: "/odoo/action-501" }] }), 7), null);
check("navtab decode tab limit", decodeNavTabs(JSON.stringify({ ...JSON.parse(encoded), tabs: Array.from({ length: 17 }, (_, i) => ({ id: "t" + (i + 1), title: "T", route: "/odoo/action-501" })) }), 7), null);
let fullState = emptyNavTabs();
for (let index = 1; index <= NAV_TAB_LIMIT; index++) fullState = openNavTab(fullState, { action: String(index) }, `T${index}`).state;
const overflow = openNavTab(fullState, { action: "999" }, "Overflow");
check("navtab limit enforced", [overflow.full, overflow.created, overflow.state.tabs.length, overflow.state.activeId], [true, false, 16, "t16"]);
check("navtab drag mime types", [NAV_APP_DRAG_TYPE, NAV_TAB_DRAG_TYPE], ["application/x-app-app", "application/x-app-tab"]);
const insertedMiddle = openNavTab(three, { action: "901" }, "Middle", 1);
check("navtab insert middle", [insertedMiddle.created, insertedMiddle.tabId, insertedMiddle.state.tabs.map((tab) => tab.id), insertedMiddle.state.activeId],
    [true, "t4", ["t1", "t4", "t2", "t3"], "t4"]);
check("navtab insert first", openNavTab(three, { action: "902" }, "First", -3).state.tabs.map((tab) => tab.id), ["t4", "t1", "t2", "t3"]);
check("navtab insert clamp end", openNavTab(three, { action: "903" }, "Last", 99).state.tabs.map((tab) => tab.id), ["t1", "t2", "t3", "t4"]);
check("navtab insert non integer appends", openNavTab(three, { action: "904" }, "Float", 1.5).state.tabs.map((tab) => tab.id), ["t1", "t2", "t3", "t4"]);
check("navtab insert duplicate activates existing", openNavTab(three, { action: "501", cids: ["1", "2"] }, "Dup", 0).state.tabs.map((tab) => tab.id), ["t1", "t2", "t3"]);
check("navtab insert duplicate active", openNavTab(three, { action: "501", cids: ["1", "2"] }, "Dup", 0).tabId, "t1");
check("navtab insert invalid keeps state", openNavTab(three, { action: "0" }, "Bad", 0).state, three);
check("navtab move to end", moveNavTab(three, "t1", null).tabs.map((tab) => tab.id), ["t2", "t3", "t1"]);
check("navtab move empty target to end", moveNavTab(three, "t2", "").tabs.map((tab) => tab.id), ["t1", "t3", "t2"]);
check("navtab move undefined target to end", moveNavTab(three, "t2", undefined).tabs.map((tab) => tab.id), ["t1", "t3", "t2"]);
check("navtab move right onto tab", moveNavTab(three, "t1", "t2").tabs.map((tab) => tab.id), ["t2", "t1", "t3"]);
check("navtab move right to last tab", moveNavTab(three, "t1", "t3").tabs.map((tab) => tab.id), ["t2", "t3", "t1"]);
check("navtab move left before tab", moveNavTab(three, "t3", "t1").tabs.map((tab) => tab.id), ["t3", "t1", "t2"]);
check("navtab move keeps active", moveNavTab(three, "t1", "t2").activeId, "t3");
check("navtab move preserves tab objects", moveNavTab(three, "t3", "t1").tabs, [three.tabs[2], three.tabs[0], three.tabs[1]]);
check("navtab move same no-op", moveNavTab(three, "t2", "t2"), three);
check("navtab move missing dragged no-op", moveNavTab(three, "t9", "t1"), three);
check("navtab move missing target no-op", moveNavTab(three, "t1", "t9"), three);
check("navtab move empty dragged no-op", moveNavTab(three, "", "t1"), three);
check("navtab move immutable", three.tabs.map((tab) => tab.id), ["t1", "t2", "t3"]);
check("navtab app token number", navTabAppToken(42), "42");
check("navtab app token trimmed string", navTabAppToken(" 12 "), "12");
check("navtab app token xmlid", navTabAppToken("base.menu_main"), "base.menu_main");
check("navtab app token zero", navTabAppToken(0), null);
check("navtab app token negative", navTabAppToken(-1), null);
check("navtab app token fraction", navTabAppToken(1.5), null);
check("navtab app token nan", navTabAppToken(Number.NaN), null);
check("navtab app token empty", navTabAppToken("   "), null);
check("navtab app token too long", navTabAppToken("x".repeat(129)), null);
check("navtab app token max length", navTabAppToken("x".repeat(128)), "x".repeat(128));
check("navtab app token non string", navTabAppToken(null), null);
check("navtab app token object", navTabAppToken({ id: 1 }), null);

// ---- Odoo EE app home / app switcher ------------------------------------------------------
check("menu xmlid null", readMenuXmlid(null), null);
check("menu xmlid undefined", readMenuXmlid(undefined), null);
check("menu xmlid empty", readMenuXmlid(""), null);
check("menu xmlid value", readMenuXmlid("sale.menu_root"), "sale.menu_root");
check("menu xmlid max", readMenuXmlid("x".repeat(512)).length, 512);
throws("menu xmlid too long", () => readMenuXmlid("x".repeat(513)), "server", "Invalid menu xmlid.");
throws("menu xmlid non string", () => readMenuXmlid(5), "server", "Invalid menu xmlid.");
const xmlMenu = admitMenuResponse({
    ...menuResponse,
    nodes: [{ ...menuResponse.nodes[0], xmlid: "sale.menu_root" }, { ...menuResponse.nodes[1], xmlid: null }],
}, "reg-1");
check("menu xmlid admitted", xmlMenu.menus.get(10).xmlid, "sale.menu_root");
check("menu xmlid missing null", xmlMenu.menus.get(11).xmlid, null);
check("menu xmlid legacy missing null", admittedMenus.menus.get(10).xmlid, null);
throws("menu xmlid long payload", () => admitMenuResponse({ ...menuResponse, nodes: [{ ...menuResponse.nodes[0], xmlid: "x".repeat(513) }, menuResponse.nodes[1]] }, "reg-1"), "server", "Invalid menu xmlid.");
throws("menu xmlid payload type", () => admitMenuResponse({ ...menuResponse, nodes: [{ ...menuResponse.nodes[0], xmlid: 7 }, menuResponse.nodes[1]] }, "reg-1"));

check("home columns constants", [HOME_MENU_COLUMNS.SMALL, HOME_MENU_COLUMNS.MEDIUM, HOME_MENU_COLUMNS.LARGE], [3, 4, 6]);
check("home search namespace", HOME_MENU_SEARCH_NAMESPACE, "/");
check("app switcher small width", APP_SWITCHER_SMALL_WIDTH, 768);
check("app switcher titles", [APP_SWITCHER_TITLES.HOME, APP_SWITCHER_TITLES.PREVIOUS], ["Home menu", "Previous view"]);
check("home columns small", homeMenuColumns(0), 3);
check("home columns small edge", homeMenuColumns(575), 3);
check("home columns medium edge", homeMenuColumns(576), 4);
check("home columns medium", homeMenuColumns(767), 4);
check("home columns large edge", homeMenuColumns(768), 6);
check("home columns large", homeMenuColumns(2000), 6);
check("home columns numeric string", homeMenuColumns("600"), 4);
check("home columns invalid", homeMenuColumns(null), 3);

check("home focus empty", homeMenuFocusedIndex({ index: 0, count: 0 }), null);
check("home focus first", homeMenuFocusedIndex({ index: null, count: 8, columns: 3 }), 0);
check("home focus next line", homeMenuFocusedIndex({ index: 0, count: 8, columns: 3, command: "nextLine" }), 3);
check("home focus next line last row", homeMenuFocusedIndex({ index: 6, count: 8, columns: 3, command: "nextLine" }), 0);
check("home focus next line partial", homeMenuFocusedIndex({ index: 7, count: 8, columns: 3, command: "nextLine" }), 1);
check("home focus previous line wraps", homeMenuFocusedIndex({ index: 0, count: 8, columns: 3, command: "previousLine" }), 6);
check("home focus previous line partial wraps", homeMenuFocusedIndex({ index: 1, count: 8, columns: 3, command: "previousLine" }), 7);
check("home focus previous line", homeMenuFocusedIndex({ index: 3, count: 8, columns: 3, command: "previousLine" }), 0);
check("home focus next column", homeMenuFocusedIndex({ index: 0, count: 8, columns: 3, command: "nextColumn" }), 1);
check("home focus next column wraps", homeMenuFocusedIndex({ index: 2, count: 8, columns: 3, command: "nextColumn" }), 0);
check("home focus next column last", homeMenuFocusedIndex({ index: 7, count: 8, columns: 3, command: "nextColumn" }), 6);
check("home focus previous column", homeMenuFocusedIndex({ index: 4, count: 8, columns: 3, command: "previousColumn" }), 3);
check("home focus previous column wraps", homeMenuFocusedIndex({ index: 3, count: 8, columns: 3, command: "previousColumn" }), 5);
check("home focus next elem wraps", homeMenuFocusedIndex({ index: 7, count: 8, columns: 3, command: "nextElem" }), 0);
check("home focus previous elem wraps", homeMenuFocusedIndex({ index: 0, count: 8, columns: 3, command: "previousElem" }), 7);
check("home focus unknown command", homeMenuFocusedIndex({ index: 2, count: 8, columns: 3, command: "x" }), 2);
check("home focus default columns", homeMenuFocusedIndex({ index: 0, count: 10, command: "nextLine" }), 6);

check("home key down", homeMenuKeyCommand("ArrowDown"), "nextLine");
check("home key right", homeMenuKeyCommand("ArrowRight"), "nextColumn");
check("home key up", homeMenuKeyCommand("ArrowUp"), "previousLine");
check("home key left", homeMenuKeyCommand("ArrowLeft"), "previousColumn");
check("home key tab", homeMenuKeyCommand("Tab"), "nextElem");
check("home key shift tab", homeMenuKeyCommand("Tab", { shiftKey: true }), "previousElem");
check("home key enter", homeMenuKeyCommand("Enter"), "open");
check("home key escape", homeMenuKeyCommand("Escape"), "close");
check("home key other", homeMenuKeyCommand("a"), null);
check("home key prevented", homeMenuKeyCommand("ArrowDown", { defaultPrevented: true }), null);
check("home key composing", homeMenuKeyCommand("Enter", { isComposing: true }), null);
check("home key keycode 229", homeMenuKeyCommand("Enter", { keyCode: 229 }), null);

check("home search value", homeMenuSearchValue("  orders ", false), "/orders");
check("home search empty", homeMenuSearchValue("", false), "/");
check("home search null", homeMenuSearchValue(null, false), "/");
check("home search composing", homeMenuSearchValue("sales", true), "/");
check("palette query namespace", homeMenuPaletteQuery("/sales"), { namespace: "/", term: "sales", query: "/sales" });
check("palette query plain", homeMenuPaletteQuery("sales"), { namespace: "", term: "sales", query: "sales" });
check("palette query slash only", homeMenuPaletteQuery("/"), { namespace: "/", term: "", query: "/" });
check("palette query spaces", homeMenuPaletteQuery("/  x "), { namespace: "/", term: "x", query: "/  x " });
check("palette query null", homeMenuPaletteQuery(null), { namespace: "", term: "", query: "" });

const paletteApps = [{ id: 10, label: "Sales" }, { id: 20, label: "Settings" }, { id: 30, label: "Inventory" }];
const paletteDestinations = [
    { id: 10, root: 10, menu: 11, label: "Sales", path: "Sales", labelKey: "sales", pathKey: "sales", action: 501 },
    { id: 11, root: 10, menu: 11, label: "Orders", path: "Sales / Orders", labelKey: "orders", pathKey: "sales / orders", action: 501 },
    { id: 20, root: 20, menu: 21, label: "Settings", path: "Settings", labelKey: "settings", pathKey: "settings", action: 601 },
    { id: 21, root: 20, menu: 21, label: "Users", path: "Settings / Users", labelKey: "users", pathKey: "settings / users", action: 601 },
];
check("palette results no namespace", homeMenuPaletteResults(paletteApps, paletteDestinations, "sales"), []);
check("palette results empty term lists apps", homeMenuPaletteResults(paletteApps, paletteDestinations, "/").map((r) => [r.kind, r.key, r.label]),
    [["app", "app-10", "Sales"], ["app", "app-20", "Settings"], ["app", "app-30", "Inventory"]]);
check("palette results app and menu", homeMenuPaletteResults(paletteApps, paletteDestinations, "/sal").map((r) => [r.kind, r.label]),
    [["app", "Sales"], ["menu", "Sales / Orders"]]);
check("palette results menu only", homeMenuPaletteResults(paletteApps, paletteDestinations, "/orders").map((r) => [r.kind, r.key, r.label]),
    [["menu", "menu-11", "Sales / Orders"]]);
check("palette results path word", homeMenuPaletteResults(paletteApps, paletteDestinations, "/settings").map((r) => r.kind),
    ["app", "menu"]);
check("palette results none", homeMenuPaletteResults(paletteApps, paletteDestinations, "/zzz"), []);
check("palette results exclude root entry", homeMenuPaletteResults(paletteApps, [
    { id: 40, root: 40, menu: 41, label: "RootApp", path: "RootApp", labelKey: "rootapp", pathKey: "rootapp", action: 9 },
], "/rootapp"), []);
check("palette results bad inputs", homeMenuPaletteResults(null, null, "/"), []);

check("switcher home closed no action", appSwitcherState({ homeMenuOpen: false, hasBackgroundAction: false }),
    { visible: true, previousView: false, hideChrome: false, title: "Home menu" });
check("switcher home closed action", appSwitcherState({ homeMenuOpen: false, hasBackgroundAction: true }),
    { visible: true, previousView: false, hideChrome: false, title: "Home menu" });
check("switcher home open action", appSwitcherState({ homeMenuOpen: true, hasBackgroundAction: true }),
    { visible: true, previousView: true, hideChrome: true, title: "Previous view" });
check("switcher home open no action", appSwitcherState({ homeMenuOpen: true, hasBackgroundAction: false }),
    { visible: false, previousView: false, hideChrome: true, title: "Home menu" });
check("switcher default", appSwitcherState(), { visible: true, previousView: false, hideChrome: false, title: "Home menu" });
check("switcher click desktop", appSwitcherClick({ isSmall: false, homeMenuOpen: false }), "open-home");
check("switcher click mobile", appSwitcherClick({ isSmall: true, homeMenuOpen: false }), "open-sidebar");
check("switcher click mobile home open", appSwitcherClick({ isSmall: true, homeMenuOpen: true }), "close-home");
check("switcher click desktop home open", appSwitcherClick({ isSmall: false, homeMenuOpen: true }), "close-home");
check("switcher click default", appSwitcherClick(), "open-home");
check("switcher small screen", [appSwitcherSmallScreen(767), appSwitcherSmallScreen(768), appSwitcherSmallScreen(NaN)], [true, false, false]);

check("home drop order", homeMenuDropOrder([10, 20, 30], 10, 30), [20, 30, 10]);
check("home drop order backwards", homeMenuDropOrder([10, 20, 30], 30, 10), [30, 10, 20]);
check("home drop order xmlid", homeMenuDropOrder(["a", "b", "c"], "b", "a"), ["b", "a", "c"]);
check("home drop order same", homeMenuDropOrder([10, 20], 10, 10), null);
check("home drop order missing", homeMenuDropOrder([10, 20], 10, 30), null);
check("home drop order bad list", homeMenuDropOrder(null, 1, 2), null);

check("homemenu config order mixed", parseHomemenuConfigOrder(JSON.stringify(["base.menu_sale", 20, "30", -1, 0, "", "x".repeat(129), true, null])),
    ["base.menu_sale", 20, 30]);
check("homemenu config order max identifier", parseHomemenuConfigOrder(JSON.stringify(["y".repeat(128)])), ["y".repeat(128)]);
check("homemenu config order bad json", parseHomemenuConfigOrder("{"), null);
check("homemenu config order not array", parseHomemenuConfigOrder('{"a":1}'), null);
check("homemenu config order non string", parseHomemenuConfigOrder(null), null);
check("homemenu config order blank", parseHomemenuConfigOrder("  "), null);

const rootMenus = new Map([
    [10, { id: 10, xmlid: "sale.menu_root" }],
    [20, { id: 20, xmlid: "base.menu_settings" }],
    [30, { id: 30, xmlid: null }],
]);
check("reorder roots numeric", reorderRootMenus([10, 20, 30], rootMenus, [20]), [20, 10, 30]);
check("reorder roots numeric pair", reorderRootMenus([10, 20, 30], rootMenus, [20, 10]), [20, 10, 30]);
check("reorder roots numeric empty", reorderRootMenus([10, 20, 30], rootMenus, []), [10, 20, 30]);
check("reorder roots xmlid", reorderRootMenus([10, 20, 30], rootMenus, ["base.menu_settings", "sale.menu_root"]), [30, 20, 10]);
check("reorder roots id fallback", reorderRootMenus([10, 20, 30], rootMenus, ["stock.menu_root", 10]), [20, 30, 10]);
check("reorder roots bad inputs", reorderRootMenus(null, null, null), []);

check("drawer swipe closes", drawerSwipeCloses(300, 200), true);
check("drawer swipe short", drawerSwipeCloses(300, 201), false);
check("drawer swipe forward", drawerSwipeCloses(100, 200), false);
check("drawer swipe custom threshold", [drawerSwipeCloses(300, 250, 50), drawerSwipeCloses(300, 260, 50)], [true, false]);
check("drawer swipe invalid", [drawerSwipeCloses(null, 100), drawerSwipeCloses(NaN, 100)], [false, false]);


// ---- Odoo action descriptors (built-in dispatch) -----------------------------------------
check("odoo action type count", ODOO_ACTION_TYPES.length, 6);
check("odoo action types", ODOO_ACTION_TYPES.includes("ir.actions.act_window") && ODOO_ACTION_TYPES.includes("ir.actions.act_window_close"), true);
check("odoo action chain limit", ODOO_ACTION_CHAIN_LIMIT, 8);
const windowAction = { type: "ir.actions.act_window", id: 501, name: "Orders", res_model: "sale.order", views: [[false, "list"], [12, "form"]], target: "current" };
check("odoo window admit", admitOdooAction(windowAction), { type: "ir.actions.act_window", id: 501, name: "Orders", res_model: "sale.order", views: [[null, "list"], [12, "form"]], target: "current" });
check("odoo window full", admitOdooAction({ ...windowAction, xml_id: "sale.action_orders", path: "orders", res_id: 42, view_mode: "list,form", domain: [["state", "=", "draft"]], context: { search_default_my: true }, limit: 80, view_id: 12, target: "inline", extra: "ignored" }),
    { type: "ir.actions.act_window", id: 501, name: "Orders", xmlid: "sale.action_orders", path: "orders", context: { search_default_my: true }, res_model: "sale.order", res_id: 42, views: [[null, "list"], [12, "form"]], view_mode: "list,form", domain: [["state", "=", "draft"]], limit: 80, view_id: 12, target: "inline" });
check("odoo window context string", admitOdooAction({ ...windowAction, context: "{'default_x': 1}" }).context, "{'default_x': 1}");
check("odoo window domain string", admitOdooAction({ ...windowAction, domain: "[('id','=',1)]" }).domain, "[('id','=',1)]");
check("odoo window false optionals", admitOdooAction({ ...windowAction, res_id: false, limit: false, view_id: null, target: false }).res_id, undefined);
check("odoo window qweb view", admitOdooAction({ ...windowAction, views: [[91, "qweb"]] }).views, [[91, "qweb"]]);
check("odoo window immutable", windowAction.views, [[false, "list"], [12, "form"]]);
throws("odoo window unsupported type", () => admitOdooAction({ type: "ir.actions.act_window_view" }), "unsupported");
throws("odoo window missing model", () => admitOdooAction({ type: "ir.actions.act_window", id: 1 }), "server");
throws("odoo window bad model", () => admitOdooAction({ ...windowAction, res_model: "Sale.Order" }), "server");
throws("odoo window zero id", () => admitOdooAction({ ...windowAction, id: 0 }), "server");
throws("odoo window bad id", () => admitOdooAction({ ...windowAction, id: "501" }), "server");
throws("odoo window bad views", () => admitOdooAction({ ...windowAction, views: "list" }), "server");
throws("odoo window bad view pair", () => admitOdooAction({ ...windowAction, views: [["list"]] }), "server");
throws("odoo window bad view type", () => admitOdooAction({ ...windowAction, views: [[false, "sheet"]] }), "unsupported");
throws("odoo window too many views", () => admitOdooAction({ ...windowAction, views: Array.from({ length: 17 }, () => [false, "form"]) }), "server");
throws("odoo window bad target", () => admitOdooAction({ ...windowAction, target: "popup" }), "unsupported");
throws("odoo window bad context", () => admitOdooAction({ ...windowAction, context: 5 }), "server");
throws("odoo window deep context", () => admitOdooAction({ ...windowAction, context: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } } }), "server");
throws("odoo window long context", () => admitOdooAction({ ...windowAction, context: { a: "x".repeat(8193) } }), "server");
throws("odoo window too many members", () => admitOdooAction({ ...windowAction, ...Object.fromEntries(Array.from({ length: 64 }, (_, i) => ["k" + i, 1])) }), "server");
throws("odoo window too large", () => admitOdooAction({ ...windowAction, name: "x".repeat(33000) }), "server");
throws("odoo window non serializable", () => admitOdooAction({ ...windowAction, cyclic: globalThis }), "server");
throws("odoo window bad xmlid", () => admitOdooAction({ ...windowAction, xml_id: "sale" }), "server");
throws("odoo window bad path", () => admitOdooAction({ ...windowAction, path: "Orders" }), "server");
throws("odoo window bad limit", () => admitOdooAction({ ...windowAction, limit: -1 }), "server");
throws("odoo window bad res id", () => admitOdooAction({ ...windowAction, res_id: 0 }), "server");
const clientAction = { type: "ir.actions.client", id: 3, name: "Form", tag: "webclient_next.form", params: { x: 1 }, res_model: "sale.order", target: "main" };
check("odoo client admit", admitOdooAction(clientAction), { type: "ir.actions.client", id: 3, name: "Form", tag: "webclient_next.form", params: { x: 1 }, res_model: "sale.order", target: "main" });
check("odoo client minimal", admitOdooAction({ type: "ir.actions.client", tag: "webclient_next.app" }), { type: "ir.actions.client", tag: "webclient_next.app" });
check("odoo client native reload tag", admitOdooAction({ type: "ir.actions.client", tag: "reload_context" }), { type: "ir.actions.client", tag: "reload_context" });
check("odoo client params immutable", clientAction.params, { x: 1 });
throws("odoo client missing tag", () => admitOdooAction({ type: "ir.actions.client" }), "server");
throws("odoo client bad tag", () => admitOdooAction({ ...clientAction, tag: "web.Form" }), "server");
throws("odoo client bad target", () => admitOdooAction({ ...clientAction, target: "dialog" }), "unsupported");
throws("odoo client bad params", () => admitOdooAction({ ...clientAction, params: 7 }), "server");
throws("odoo client deep params", () => admitOdooAction({ ...clientAction, params: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } } }), "server");
throws("odoo client bad model", () => admitOdooAction({ ...clientAction, res_model: "7" }), "server");
const urlAction = { type: "ir.actions.act_url", id: 5, url: "https://example.org/report", target: "self" };
check("odoo url admit", admitOdooAction(urlAction), { type: "ir.actions.act_url", id: 5, url: "https://example.org/report", target: "self" });
check("odoo url default target", admitOdooAction({ type: "ir.actions.act_url", url: "/web" }).target, "new");
check("odoo url trimmed", admitOdooAction({ type: "ir.actions.act_url", url: "  /odoo/action-1  " }).url, "/odoo/action-1");
check("odoo url relative", admitOdooAction({ type: "ir.actions.act_url", url: "../shop", target: "download" }).target, "download");
throws("odoo url missing", () => admitOdooAction({ type: "ir.actions.act_url" }), "server");
throws("odoo url javascript", () => admitOdooAction({ ...urlAction, url: "javascript:alert(1)" }), "server");
throws("odoo url data", () => admitOdooAction({ ...urlAction, url: "DATA:text/html,x" }), "server");
throws("odoo url file", () => admitOdooAction({ ...urlAction, url: "file:///etc/passwd" }), "server");
throws("odoo url empty", () => admitOdooAction({ ...urlAction, url: "   " }), "server");
throws("odoo url too long", () => admitOdooAction({ ...urlAction, url: "https://x/" + "a".repeat(2050) }), "server");
throws("odoo url bad target", () => admitOdooAction({ ...urlAction, target: "current" }), "unsupported");
const reportAction = { type: "ir.actions.report", id: 9, name: "Quotation", report_name: "sale.report_saleorder", report_type: "qweb-pdf", model: "sale.order", report_file: "sale.report" };
check("odoo report admit", admitOdooAction(reportAction), { ...reportAction });
check("odoo report minimal", admitOdooAction({ type: "ir.actions.report", report_name: "base.report", report_type: "qweb-text" }), { type: "ir.actions.report", report_name: "base.report", report_type: "qweb-text" });
throws("odoo report missing name", () => admitOdooAction({ type: "ir.actions.report", report_type: "qweb-pdf" }), "server");
throws("odoo report bad name", () => admitOdooAction({ ...reportAction, report_name: "a b" }), "server");
throws("odoo report missing type", () => admitOdooAction({ type: "ir.actions.report", report_name: "a.b" }), "server");
throws("odoo report bad type", () => admitOdooAction({ ...reportAction, report_type: "QWEB PDF" }), "server");
throws("odoo report bad model", () => admitOdooAction({ ...reportAction, model: "Sale" }), "server");
check("odoo server admit", admitOdooAction({ type: "ir.actions.server", id: 12, name: "Reorder" }), { type: "ir.actions.server", id: 12, name: "Reorder" });
throws("odoo server missing id", () => admitOdooAction({ type: "ir.actions.server" }), "server");
throws("odoo server zero id", () => admitOdooAction({ type: "ir.actions.server", id: 0 }), "server");
check("odoo close admit", admitOdooAction({ type: "ir.actions.act_window_close", infos: { special: true } }), { type: "ir.actions.act_window_close", infos: { special: true } });
check("odoo close empty", admitOdooAction({ type: "ir.actions.act_window_close" }), { type: "ir.actions.act_window_close" });
throws("odoo close bad infos", () => admitOdooAction({ type: "ir.actions.act_window_close", infos: "x" }), "server");
const actionEnvelope = { wire_major: 1, registry_version: "reg-1", result: windowAction };
check("odoo action response", admitOdooActionResponse(actionEnvelope, "reg-1").id, 501);
throws("odoo action response version", () => admitOdooActionResponse(actionEnvelope, "reg-2"), "unsupported");
throws("odoo action response wire", () => admitOdooActionResponse({ ...actionEnvelope, wire_major: 2 }, "reg-1"), "unsupported");
throws("odoo action response result", () => admitOdooActionResponse({ ...actionEnvelope, result: null }, "reg-1"), "server");
check("odoo request number", odooActionRequest(501), { kind: "load", id: 501 });
check("odoo request numeric string", odooActionRequest(" 501 "), { kind: "load", id: 501 });
check("odoo request xmlid", odooActionRequest("sale.action_orders"), { kind: "load", xmlid: "sale.action_orders" });
check("odoo request descriptor", odooActionRequest(clientAction).kind, "execute");
check("odoo request descriptor id", odooActionRequest(clientAction).action.id, 3);
check("odoo request none", [odooActionRequest(null), odooActionRequest(undefined), odooActionRequest(false), odooActionRequest("")], [{ kind: "none" }, { kind: "none" }, { kind: "none" }, { kind: "none" }]);
check("odoo request invalid", [odooActionRequest(0), odooActionRequest(-1), odooActionRequest(1.5), odooActionRequest("9".repeat(40)), odooActionRequest("a"), odooActionRequest("x".repeat(129)), odooActionRequest([]), odooActionRequest({ id: 1 }), odooActionRequest({ type: "ir.actions.unknown" })], Array(9).fill(null));
check("odoo report url pdf", odooReportUrl(reportAction), "/report/pdf/sale.report_saleorder");
check("odoo report url ids", odooReportUrl({ ...reportAction, context: { active_ids: [1, 2, 3] } }), "/report/pdf/sale.report_saleorder/1,2,3");
check("odoo report url active id", odooReportUrl({ ...reportAction, context: { active_id: 17 } }), "/report/pdf/sale.report_saleorder/17");
check("odoo report url string ids", odooReportUrl({ ...reportAction, context: { active_ids: ["4", "5"] } }), "/report/pdf/sale.report_saleorder/4,5");
check("odoo report url text/html", [odooReportUrl({ ...reportAction, report_type: "qweb-text" }), odooReportUrl({ ...reportAction, report_type: "qweb-html" })], ["/report/text/sale.report_saleorder", "/report/html/sale.report_saleorder"]);
check("odoo report url unknown type", odooReportUrl({ ...reportAction, report_type: "xlsx" }), null);
check("odoo report url bad ids", odooReportUrl({ ...reportAction, context: { active_ids: [-1] } }), null);
check("odoo report url too many ids", odooReportUrl({ ...reportAction, context: { active_ids: Array.from({ length: 65 }, (_, i) => i + 1) } }), null);
check("odoo report url not report", odooReportUrl(windowAction), null);
check("odoo route list", odooActionRoute(admitOdooAction(windowAction)), { action: "501" });
check("odoo route form", odooActionRoute(admitOdooAction({ ...windowAction, views: [[false, "form"]] })), { action: "501", view_type: "form" });
check("odoo route record", odooActionRoute(admitOdooAction({ ...windowAction, views: [[false, "form"]], res_id: 42 })), { action: "501", view_type: "form", id: "42" });
check("odoo route view mode", odooActionRoute(admitOdooAction({ ...windowAction, views: undefined, view_mode: "kanban,form" })), { action: "501", view_type: "kanban" });
check("odoo route unknown view mode", odooActionRoute(admitOdooAction({ ...windowAction, views: undefined, view_mode: "sheet" })), { action: "501" });
check("odoo route qweb", odooActionRoute(admitOdooAction({ ...windowAction, views: [[91, "qweb"]] })), { action: "501", view_type: "qweb" });
check("odoo route no id", [odooActionRoute(admitOdooAction({ type: "ir.actions.act_window", res_model: "sale.order" })), odooActionRoute(clientAction), odooActionRoute(null)], [null, null, null]);
check("odoo plan navigate", odooActionPlan(windowAction).kind, "navigate");
check("odoo plan navigate route", odooActionPlan(windowAction).route, { action: "501" });
check("odoo plan navigate target", odooActionPlan({ ...windowAction, target: "new" }).target, "new");
check("odoo plan delegate window", odooActionPlan({ type: "ir.actions.act_window", res_model: "sale.order" }).kind, "delegate");
check("odoo plan client", odooActionPlan(clientAction).tag, "webclient_next.form");
check("odoo plan client params", odooActionPlan(clientAction).params, { x: 1 });
check("odoo plan url", [odooActionPlan(urlAction).kind, odooActionPlan(urlAction).url, odooActionPlan(urlAction).target], ["url", "https://example.org/report", "self"]);
check("odoo plan report", [odooActionPlan(reportAction).kind, odooActionPlan(reportAction).url], ["report", "/report/pdf/sale.report_saleorder"]);
check("odoo plan report delegate", odooActionPlan({ ...reportAction, report_type: "xlsx" }).kind, "delegate");
check("odoo plan server", [odooActionPlan({ type: "ir.actions.server", id: 12 }).kind, odooActionPlan({ type: "ir.actions.server", id: 12 }).id], ["server", 12]);
check("odoo plan close", odooActionPlan({ type: "ir.actions.act_window_close" }), { kind: "close", action: { type: "ir.actions.act_window_close" } });
throws("odoo plan invalid", () => odooActionPlan({ type: "ir.actions.unknown" }), "unsupported");


// ---- native OWL registry admission ---------------------------------------------------
class NativeA {}
class NativeB {}
class NativeC {}
const nativeEnv = { services: {} };
const nativePairs = [
    ["mail.ChatHub", { Component: NativeA }],
    ["bus.ConnectionAlert", { Component: NativeB, props: { message: "offline" } }],
    ["web.debug_mode_menu", { Component: NativeC, props: null }],
];
check("native tag discuss", nativeActionTag("mail.action_discuss"), "mail.action_discuss");
check("native tag settings", nativeActionTag("mail.discuss_notification_settings_action"), "mail.discuss_notification_settings_action");
check("native tag own", nativeActionTag("webclient_next.form"), "webclient_next.form");
check("native tag reject", [nativeActionTag(""), nativeActionTag("mail"), nativeActionTag("mail.*"), nativeActionTag("mail action"), nativeActionTag("x".repeat(129)), nativeActionTag(7), nativeActionTag(null), nativeActionTag(".mail.action")], Array(8).fill(null));
check("native component limit", NATIVE_REGISTRY_LIMIT, 64);
check("native components keys", admitNativeComponents(nativePairs).map((e) => e.key), ["mail.ChatHub", "bus.ConnectionAlert", "web.debug_mode_menu"]);
check("native components shape", [admitNativeComponents(nativePairs)[0].Component, admitNativeComponents(nativePairs)[0].props, admitNativeComponents(nativePairs)[1].props], [NativeA, {}, { message: "offline" }]);
check("native components null props", admitNativeComponents(nativePairs)[2].props, {});
check("native components skip", admitNativeComponents([["bad", {}], ["ok", { Component: NativeA }], ["bad-props", { Component: NativeB, props: [] }], [7, { Component: NativeC }]]).map((e) => e.key), ["ok"]);
check("native components hostile", [admitNativeComponents(null), admitNativeComponents({}), admitNativeComponents([null, "x"])], [[], [], []]);
check("native components bound", admitNativeComponents(Array.from({ length: 70 }, (_, i) => [`k${i}`, { Component: NativeA }])).length, 64);
const systrayPairs = [
    ["mail.activity_menu", { Component: NativeA, isDisplayed: () => true }],
    ["mail.messaging_menu", { Component: NativeB, isDisplayed: () => false }],
    ["discuss.CallMenu", { Component: NativeC }],
    ["broken", { Component: NativeA, isDisplayed: () => { throw new Error("boom"); } }],
    ["not-a-function", { Component: NativeB, isDisplayed: 1 }],
];
check("native systray reverse", admitNativeSystray(systrayPairs, nativeEnv).map((e) => e.key), ["discuss.CallMenu", "mail.activity_menu"]);
check("native systray receives env", admitNativeSystray([["env", { Component: NativeA, isDisplayed: (env) => env === nativeEnv }]], nativeEnv).length, 1);
check("native systray props", admitNativeSystray([["p", { Component: NativeA, props: { a: 1 } }]], nativeEnv)[0].props, { a: 1 });
check("native systray hostile", [admitNativeSystray(null, nativeEnv), admitNativeSystray([["bad", {}]], nativeEnv)], [[], []]);
check("native systray bound", admitNativeSystray(Array.from({ length: 70 }, (_, i) => [`k${i}`, { Component: NativeA }]), nativeEnv, 3).length, 3);
const userFactories = [
    () => ({ type: "component", contentComponent: NativeA, sequence: 30 }),
    () => ({ type: "component", contentComponent: NativeB }),
    () => { throw new Error("boom"); },
    () => null,
    () => ({ type: "component", contentComponent: NativeC, sequence: 10 }),
];
check("native user menu order", admitNativeUserMenuItems(userFactories, nativeEnv).map((e) => e.Component), [NativeC, NativeA, NativeB]);
check("native user menu sequence", admitNativeUserMenuItems(userFactories, nativeEnv).map((e) => e.sequence), [10, 30, 100]);
check("native user menu default sequence", NATIVE_USER_MENU_DEFAULT_SEQUENCE, 100);
check("native user menu keys", admitNativeUserMenuItems(userFactories, nativeEnv).map((e) => e.key), ["user-item-4", "user-item-0", "user-item-1"]);
check("native user menu env", admitNativeUserMenuItems([(env) => ({ type: "component", contentComponent: NativeA, sequence: env.services ? 1 : 2 })], nativeEnv)[0].sequence, 1);
check("native user menu skips", admitNativeUserMenuItems([
    () => ({ type: "item", contentComponent: NativeA }),
    () => ({ type: "component", contentComponent: NativeA, hide: true }),
    () => ({ type: "component" }),
], nativeEnv), []);
check("native user menu hostile", [admitNativeUserMenuItems(null, nativeEnv), admitNativeUserMenuItems([3, () => ({})], nativeEnv)], [[], []]);
check("native user menu props", admitNativeUserMenuItems(userFactories, nativeEnv)[0].props, {});
const nativeActions = { get: (tag) => ({ "mail.action_discuss": NativeA, "webclient_next.form": NativeB })[tag] };
check("native action screen", [nativeActionScreen(nativeActions, "mail.action_discuss").tag, nativeActionScreen(nativeActions, "mail.action_discuss").Component], ["mail.action_discuss", NativeA]);
check("native action own tag", nativeActionScreen(nativeActions, "webclient_next.form").Component, NativeB);
check("native action missing", [nativeActionScreen(nativeActions, "mail.unknown"), nativeActionScreen(nativeActions, "mail"), nativeActionScreen(null, "mail.action_discuss"), nativeActionScreen({ get: () => { throw new Error("boom"); } }, "mail.action_discuss"), nativeActionScreen({ get: () => 42 }, "mail.action_discuss")], Array(5).fill(null));
const failed = checks.filter((c) => !c.ok);
console.log(`client app/bootstrap pure vector replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exit(1);