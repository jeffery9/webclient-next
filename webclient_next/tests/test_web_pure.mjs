// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the pure webclient helpers. Only the statement-free module
// (no @odoo / @web imports) is loaded, so this runs in plain Node with no browser.
import {
    decimalId, rpcId, addressSlug, validKanbanFold, decodeKanbanFold, encodeKanbanFold,
    withKanbanColumn, addressKey, readAddressKey, indexMenus, searchMenus, foldKey,
    menuIconImageUrl, MENU_ICON_BOUNDS,
    parseRoute, routeUrl, addressUrl, nativeActionAddress, RELATED_PAGE, validateRoute, VIEW_TYPES,
    SEARCH_LIMITS, defaultOperator, orDomains, searchTerm, searchItems, dateWindows,
    isProtectedSessionKey, SESSION_PREFIX, attemptPanelRecovery, makeRecoverySafety,
    makeNetworkStatus, isResyncFrame, subscribePayload, nextResyncBackoff, RESYNC_FRAME,
    calendarRange, calendarStep, ganttPeriodRange, ganttStep, ganttRange, niceStep,
    formatCompactTick, isArchiveNode, extractArchive, includeArchive,
    dashboardKey, validLayout, validLayoutIds, visibleLayoutOrder, ClientError,
} from "../static/src/js/web_pure.js";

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
        if (!ok) console.error(`  FAIL ${name}: code=${e.code} want=${code}`);
    }
};

// ---- route.ts --------------------------------------------------------------------------
check("decimalId ok", decimalId("26"), "26");
check("decimalId i64 max", decimalId("9223372036854775807"), "9223372036854775807");
throws("decimalId leading zero", () => decimalId("026"));
throws("decimalId i64 overflow", () => decimalId("9223372036854775808"));
throws("decimalId negative", () => decimalId("-1"));
check("rpcId ok", rpcId("42"), 42);
throws("rpcId unsafe", () => rpcId("9007199254740993"), "unsupported");
check("addressSlug accent", addressSlug("Café Crème"), "cafe-creme");
check("addressSlug punct", addressSlug("Hello, World! 123"), "hello-world-123");
check("addressSlug empty", addressSlug("!!!"), "");
check("addressSlug cap48", addressSlug("a".repeat(60)).length, 48);

// ---- kanban fold -----------------------------------------------------------------------
const foldState = { by: "stage_id", folded: ["won", 3], opened: [false] };
const foldRaw = JSON.stringify({ by: "stage_id", f: ["won", 3], o: [false] });
check("kanban valid", validKanbanFold(foldRaw), true);
check("kanban with spaces refused", validKanbanFold('{"by": "x", "f": [], "o": []}'), false);
check("kanban decode", decodeKanbanFold(foldRaw), foldState);
check("kanban encode", encodeKanbanFold(foldState), foldRaw);
check("kanban encode empty", encodeKanbanFold({ by: "x", folded: [], opened: [] }), undefined);
const folded = withKanbanColumn(foldState, 3, false);
check("kanban toggle leaves folded", folded.folded, ["won"]);
check("kanban toggle enters opened", folded.opened, [false, 3]);
check("kanban both lists", validKanbanFold('{"by":"x","f":[1],"o":[1]}'), false);
check("kanban double fold key", validKanbanFold('{"by":"x","f":[1,1],"o":[]}'), false);

// ---- pivot address ---------------------------------------------------------------------
check("addressKey plain", addressKey("hello"), "hello");
check("addressKey wraps slash", addressKey("a//b"), { text: "a%2F%2Fb" });
check("addressKey wraps control", addressKey("a\u007fb"), { text: "a%7Fb" });
check("readAddressKey plain", readAddressKey("hello"), "hello");
check("readAddressKey decode", readAddressKey({ text: "a%2F%2Fb" }), "a//b");
check("readAddressKey reject", readAddressKey({ text: "%ZZ" }), undefined);
check("readAddressKey shape reject", readAddressKey({ a: 1, b: 2 }), undefined);

// ---- menu search -----------------------------------------------------------------------
const menus = new Map([
    [1, { id: 1, label: "Sales", icon: null, action: null, children: [2, 3] }],
    [2, { id: 2, label: "Orders", icon: null, action: 10, children: [] }],
    [3, { id: 3, label: "Quotations", icon: null, action: 11, children: [] }],
    [4, { id: 4, label: "Empty", icon: null, action: null, children: [] }],
]);
const idx = indexMenus([1, 4], menus);
check("index reachable only", idx.length, 3); // Sales section + 2 reachable leaves; Empty dropped
check("index empty branch dropped", idx.some((e) => e.label === "Empty"), false);
check("index section inherits child action", idx[0].action, 10);
check("index parentPath", idx[1].parentPath, "Sales");
check("foldKey diacritics", foldKey("Café"), "cafe");
const q = searchMenus(idx, "quo");
check("search prefix", q[0].label, "Quotations");
const q2 = searchMenus(idx, "sales orders");
check("search descendant path", q2[0].label, "Orders");
check("menu icon addon png", menuIconImageUrl("sale,static/description/icon.png"), "/sale/static/description/icon.png");
check("menu icon addon svg", menuIconImageUrl("stock,static/src/img/logo.svg"), "/stock/static/src/img/logo.svg");
check("menu icon data url", menuIconImageUrl("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
check("menu icon data svg", menuIconImageUrl("data:image/svg+xml,%3Csvg%3E"), "data:image/svg+xml,%3Csvg%3E");
check("menu icon data limit", [MENU_ICON_BOUNDS.DATA_URL, menuIconImageUrl("data:image/png;base64," + "A".repeat(2048)), menuIconImageUrl("data:image/png;base64," + "A".repeat(2049))], [2048, null, null]);
check("menu icon non static", menuIconImageUrl("sale,views/icon.png"), null);
check("menu icon traversal", menuIconImageUrl("sale,static/../secret.png"), null);
check("menu icon query", menuIconImageUrl("sale,static/icon.png?x=1"), null);
check("menu icon ext", menuIconImageUrl("sale,static/icon.jpg"), null);
check("menu icon addon case", menuIconImageUrl("Sale,static/icon.png"), null);
check("menu icon ref limit", [MENU_ICON_BOUNDS.REFERENCE, menuIconImageUrl("sale,static/" + "a".repeat(500) + ".png"), menuIconImageUrl("sale,static/" + "a".repeat(501) + ".png")], [512, null, null]);
check("menu icon non string", menuIconImageUrl(null), null);
check("menu icon lucide not image", menuIconImageUrl("lucide:box"), null);

// ---- parseRoute / routeUrl / addressUrl (native /web and /odoo only) ------------------
const r1 = parseRoute(new URL("https://x/odoo/action-26?view_type=list&cids=1,2"));
check("parse action", r1.action, "26");
check("parse view_type", r1.view_type, "list");
const rq = parseRoute(new URL("https://x/odoo/action-26?view_type=qweb"));
check("parse view_type qweb", rq.view_type, "qweb");
check("routeUrl qweb", routeUrl(rq), "/odoo/action-26?view_type=qweb");
check("view_type qweb valid", validateRoute({ action: "26", view_type: "qweb" }), undefined);
throws("qweb id needs form", () => validateRoute({ action: "26", id: "3", view_type: "qweb" }));
check("qweb in VIEW_TYPES", VIEW_TYPES.includes("qweb"), true);
check("parse cids", r1.cids, ["1", "2"]);
check("routeUrl canonical", routeUrl(r1), "/odoo/action-26?view_type=list&cids=1,2"); // commas in cids need no escape
check("parse web home", parseRoute(new URL("https://x/web")), {});
check("parse odoo home", parseRoute(new URL("https://x/odoo?debug=1")), { debug: "1" });
check("routeUrl home", routeUrl({}), "/web");
check("addressUrl is canonical", addressUrl({ action: "26", id: "44", view_type: "form" }, { action: "Sales", record: "Azure Interior" }), "/odoo/action-26?id=44&view_type=form");
check("related page", parseRoute(new URL("https://x/odoo/action-26?method_action=00000000-0000-4000-8000-000000000000%3A1")).method_action, RELATED_PAGE);
throws("hash refused", () => parseRoute(new URL("https://x/odoo/action-26#x")));
throws("unknown key", () => parseRoute(new URL("https://x/odoo/action-26?bogus=1")));
throws("duplicate key", () => parseRoute(new URL("https://x/odoo/action-26?id=1&id=2")));
throws("web subpath refused", () => parseRoute(new URL("https://x/web/action-26")));
throws("odoo slug refused", () => parseRoute(new URL("https://x/odoo/sales-26")));
throws("odoo native path refused", () => parseRoute(new URL("https://x/odoo/customer-invoices")));
throws("id needs form", () => validateRoute({ action: "26", id: "3", view_type: "list" }));
throws("cids empty", () => validateRoute({ action: "26", cids: [] }));
throws("transport slash", () => validateRoute({ action: "26", search: "a//b" }));

// ---- nativeActionAddress (native action-service URL state) --------------------------------
check("native path", nativeActionAddress(new URL("https://x/odoo/customer-invoices")), { path: "customer-invoices" });
check("native resId", nativeActionAddress(new URL("https://x/odoo/customer-invoices/1")), { path: "customer-invoices", id: "1" });
check("native stack", nativeActionAddress(new URL("https://x/odoo/customer-invoices/1/customer-invoices")), { path: "customer-invoices", id: "1" });
check("native query", nativeActionAddress(new URL("https://x/odoo/discuss?debug=1")), { path: "discuss" });
check("native app grammar", nativeActionAddress(new URL("https://x/odoo/action-26")), null);
check("native legacy action", nativeActionAddress(new URL("https://x/odoo/action-275")), null);
check("native reserved new", nativeActionAddress(new URL("https://x/odoo/new")), null);
check("native reserved menu", nativeActionAddress(new URL("https://x/odoo/m-1")), null);
check("native hash", nativeActionAddress(new URL("https://x/odoo/discuss#x")), null);
check("native uppercase", nativeActionAddress(new URL("https://x/odoo/Discuss")), null);
check("native zero id", nativeActionAddress(new URL("https://x/odoo/customer-invoices/0")), null);
check("native huge id", nativeActionAddress(new URL("https://x/odoo/customer-invoices/9223372036854775808")), null);
check("native long path", nativeActionAddress(new URL("https://x/odoo/" + "a".repeat(129))), null);
check("native bad encoding", nativeActionAddress(new URL("https://x/odoo/%ZZ")), null);

// ---- search model ----------------------------------------------------------------------
check("search limits", [SEARCH_LIMITS.ITEMS, SEARCH_LIMITS.DECLARED], [32, 64]);
check("defaultOperator int", defaultOperator({ kind: "integer" }), "=");
check("defaultOperator char", defaultOperator({ kind: "char" }), "ilike");
check("searchTerm trim", searchTerm("  hi  ", "term"), "hi");
throws("searchTerm empty", () => searchTerm("   ", "term"));
check("orDomains single", orDomains([[["a", "=", 1]]]), [["a", "=", 1]]);
check("orDomains two", orDomains([[["a", "=", 1]], [["b", "=", 2]]]), ["|", ["a", "=", 1], ["b", "=", 2]]);
check("orDomains implicit AND", orDomains([[["a", "=", 1], ["c", "=", 3]], [["b", "=", 2]]]), ["|", "&", ["a", "=", 1], ["c", "=", 3], ["b", "=", 2]]);
const windows = dateWindows(new Date(2026, 0, 15));
check("date month window", windows[0], [[">=", "2026-01-01"], ["<", "2026-02-01"]]);
check("date last year window", windows[3], [[">=", "2025-01-01"], ["<", "2026-01-01"]]);

// ---- session & realtime ----------------------------------------------------------------
check("protected key", isProtectedSessionKey("app.session.foo"), true);
check("protected key other", isProtectedSessionKey("app.other"), false);
check("session prefix", SESSION_PREFIX, "app.session.");
let store = {}, reloaded = 0;
const get = (k) => k in store ? store[k] : null;
const set = (k, v) => { store[k] = v; };
check("recovery first", attemptPanelRecovery(get, set, true, () => reloaded++), true);
check("recovery reloaded", reloaded, 1);
check("recovery once", attemptPanelRecovery(get, set, true, () => reloaded++), false);
check("recovery guard consumed", store["app.panel-sections-v1.reload-consumed"], "1");
check("recovery unsafe", attemptPanelRecovery(() => null, () => {}, false, () => {}), false);
const safety = makeRecoverySafety();
check("safety initial safe", safety.safe, true);
safety.observe("request", { write: true });
check("safety pending blocked", safety.safe, false);
safety.observe("online", { write: true });
check("safety settled", safety.safe, true);
const s2 = makeRecoverySafety();
s2.observe("request", { write: true });
s2.observe("offline", { write: true });
check("safety offline uncertain", s2.safe, false);
throws("safety bad sequence", () => { const s = makeRecoverySafety(); s.observe("online", { write: true }); }, "server");
const net = makeNetworkStatus();
check("net initial", net.state, "online");
net.observe("request", { write: false });
check("net read syncing from offline", (() => { net.set("offline"); net.observe("request", { write: false }); return net.state; })(), "syncing");
check("resync frame", isResyncFrame(RESYNC_FRAME), true);
check("resync other", isResyncFrame('{"type":"mail.message"}'), false);
check("subscribe payload", JSON.parse(subscribePayload({ model: "discuss.channel", id: 3 }, { company: 1, csrf: "x" })),
    { type: "subscribe", model: "discuss.channel", id: 3, company: 1, csrf: "x" });
check("backoff wait", nextResyncBackoff(100, 1000, 0).wait, 100);
check("backoff jitter max", nextResyncBackoff(100, 1000, 4).wait, 200);
check("backoff next", nextResyncBackoff(600, 1000, 0).next, 1000);

// ---- view types ------------------------------------------------------------------------
const day = new Date(Date.UTC(2026, 0, 7)); // Wednesday
check("calendar day range", [calendarRange("day", day).start.toISOString().slice(0, 10), calendarRange("day", day).end.toISOString().slice(0, 10)], ["2026-01-07", "2026-01-08"]);
check("calendar week start Monday", calendarRange("week", day).start.toISOString().slice(0, 10), "2026-01-05");
check("calendar month", calendarRange("month", day).end.toISOString().slice(0, 10), "2026-02-01");
check("calendar step month", calendarStep("month", day, 1).toISOString().slice(0, 10), "2026-02-07");
check("calendar step week back", calendarStep("week", day, -1).toISOString().slice(0, 10), "2025-12-31");
const qRange = ganttPeriodRange("quarter", new Date(Date.UTC(2026, 4, 15))); // May -> Q2 Apr-Jun
check("gantt quarter start", qRange.start.toISOString().slice(0, 10), "2026-03-30");
check("gantt quarter step", ganttStep("quarter", day, 1).toISOString().slice(0, 10), "2026-04-07");
check("gantt range dates", ganttRange("start", "stop", { start: new Date(Date.UTC(2026, 0, 1)), end: new Date(Date.UTC(2026, 1, 1)) }, true),
    [["start", "<", "2026-02-01"], ["stop", ">=", "2026-01-01"]]);
check("gantt range datetimes", ganttRange("start", "stop", { start: new Date(Date.UTC(2026, 0, 1)), end: new Date(Date.UTC(2026, 1, 1)) }, false),
    [["start", "<", "2026-02-01 00:00:00"], ["stop", ">", "2026-01-01 00:00:00"]]);
check("niceStep 1", niceStep(3), 5);
check("niceStep power", niceStep(0.3), 0.5);
check("niceStep invalid", niceStep(-1), 1);
check("compact tick k", formatCompactTick(1500), "1.5k");
check("compact tick plain", formatCompactTick(999), "999");

// ---- domain editor archive -------------------------------------------------------------
const archiveNode = { id: "a", kind: "condition", path: "active", operator: "in",
    value: { kind: "list", items: [{ kind: "boolean", value: true }, { kind: "boolean", value: false }] } };
check("archive detect", isArchiveNode(archiveNode), true);
const andTree = { id: "r", kind: "and", children: [archiveNode, { id: "b", kind: "condition", path: "name", operator: "ilike", value: {} }] };
const extracted = extractArchive(andTree);
check("archive extracted", extracted.archived, true);
check("archive children trimmed", extracted.tree.children.length, 1);
const restored = includeArchive(extracted.tree, true);
check("archive restored", restored.children.length, 2);
check("archive unique id", restored.children[1].id, "archive-0");

// ---- dashboard layout ------------------------------------------------------------------
check("dashboard key", dashboardKey(7, 1, [1, 2], "26", 5), 'app.dashboard.v1.[7,1,[1,2],"26",5]');
check("dashboard key no view", dashboardKey(7, 1, [1], "26", undefined), undefined);
check("valid layout ids", validLayoutIds(["a_1", "b2"]), true);
check("invalid layout ids dup", validLayoutIds(["a", "a"]), false);
check("valid layout", validLayout({ order: ["a"], wide: ["a"] }), true);
check("invalid layout path", validLayout({ order: ["a.b"], wide: [] }), false);
check("visible order", visibleLayoutOrder(["c", "a"], ["a", "b", "c"]), ["c", "a", "b"]);

const failed = checks.filter((c) => !c.ok);
console.log(`webclient pure vector replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exit(1);