/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Statement-free OWL 3 port of the pure decision logic of the WebClient Next webclient.
// Sources (current HEAD, read-only): addons/web/static/src/client/route.ts,
// menu-search.ts, dashboard-layout.ts, search/search-model.ts, pivot-address.ts,
// kanban-fold.ts, calendar.ts, gantt.ts, graph-view.ts, domain-editor.ts,
// session-boundary.ts, panel-recovery.ts, network-status.ts, chatter-realtime.ts.
// No @odoo / @web imports: every helper is replayable in plain Node.

// ---- errors ----------------------------------------------------------------------------
export class ClientError extends Error {
    constructor(code, message) {
        super(message);
        this.name = "ClientError";
        this.code = code;
    }
}
const invalid = (label) => { throw new ClientError("validation", `Invalid ${label}.`); };

// ========================================================================================
// GROUP: search & navigation -- route.ts / pivot-address.ts / kanban-fold.ts / menu-search.ts
// ========================================================================================

export const VIEW_TYPES = ["list", "form", "pivot", "calendar", "gantt", "graph", "kanban", "hierarchy", "activity", "map", "grid", "qweb"];
export const QUERY_KEYS = [
    "debug", "menu", "model", "id", "view_type", "active_id", "search", "search_facets",
    "search_filters", "search_groupby", "method_action", "list_tab", "search_panel",
    "pivot_rows", "pivot_cols", "pivot_measures", "pivot_open", "pivot_sort",
    "calendar_scale", "calendar_date", "gantt_scale", "gantt_date", "gantt_offset",
    "gantt_query", "graph_mode", "graph_measure", "graph_groupby", "graph_order",
    "graph_stacked", "graph_cumulated", "kanban_fold", "kanban_scope",
];
export const ROUTE_KEYS = new Set(["action", ...QUERY_KEYS, "cids"]);
const DIAGNOSTIC_KEYS = new Set([...ROUTE_KEYS, "url", "path", "hash"]);
export const RELATED_PAGE = "00000000-0000-4000-8000-000000000000:1";

const sizeRefusals = new WeakSet();
export const isAddressSizeRefusal = (error) => typeof error === "object" && error !== null && sizeRefusals.has(error);
function fail(key, size = false) {
    const label = DIAGNOSTIC_KEYS.has(key) ? key : "url";
    const error = new ClientError("validation", `Invalid navigation parameter: ${label}.`);
    if (size) sizeRefusals.add(error);
    throw error;
}
const byteLength = (value) => new TextEncoder().encode(value).length;

/** route.ts decimalId: 1..i64 decimal, no leading zero, no sign. */
export function decimalId(value, key = "id") {
    if (typeof value !== "string" || !/^[1-9][0-9]{0,18}$/.test(value)) return fail(key);
    try { if (BigInt(value) > 9223372036854775807n) return fail(key); }
    catch { return fail(key); }
    return value;
}
/** route.ts rpcId: browser-safe integer only. */
export function rpcId(value) {
    decimalId(value);
    const id = Number(value);
    if (!Number.isSafeInteger(id)) throw new ClientError("unsupported", "This record identifier exceeds the browser's safe integer range.");
    return id;
}
function transportString(value, key) {
    if (typeof value === "string" && value.length > 2048) return fail(key, true);
    if (typeof value !== "string" || !value.length || value.length > 2048
        || /[\u0000-\u001f\u007f-\u009f\\]/u.test(value) || value.includes("//")) return fail(key);
    try { encodeURIComponent(value); } catch { return fail(key); }
}
function decode(value, key) {
    try { return decodeURIComponent(value); } catch { return fail(key); }
}
const pivotField = (value) => value.length <= 128 && /^[a-z_][a-z0-9_]*$/.test(value);
function pivotSpecs(value, measures) {
    const parts = value.split(",");
    return parts.length <= (measures ? 16 : 6) && new Set(parts).size === parts.length && parts.every((part) => {
        const [name, interval, ...rest] = part.split(":");
        if (rest.length) return false;
        if (interval === undefined) return pivotField(name);
        return !measures && pivotField(name) && ["day", "week", "month", "quarter", "year"].includes(interval);
    });
}
function calendarDate(value) {
    const match = /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return day.toISOString().slice(0, 10) === value;
}
function pivotJson(value) { try { return JSON.parse(value); } catch { return undefined; } }

/** pivot-address.ts addressKey / readAddressKey. */
export function addressKey(key) {
    if (typeof key !== "string") return key;
    const json = JSON.stringify(key);
    return json.includes("\\") || json.includes("//") || /[\u007f-\u009f]/u.test(key) ? { text: encodeURIComponent(key) } : key;
}
export function readAddressKey(key) {
    if (key === null || typeof key !== "object" || Array.isArray(key)) return key;
    const fields = Object.entries(key);
    if (fields.length !== 1 || fields[0][0] !== "text" || typeof fields[0][1] !== "string") return undefined;
    try {
        const decoded = decodeURIComponent(fields[0][1]);
        return encodeURIComponent(decoded) === fields[0][1] ? decoded : undefined;
    } catch { return undefined; }
}
const pivotPath = (value) => Array.isArray(value) && value.length <= 16
    && value.map(readAddressKey).every((key) => typeof key === "string" ? key.length <= 256 : typeof key === "boolean" || Number.isSafeInteger(key));
function pivotOpen(value) {
    const parsed = pivotJson(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return false;
    let paths = 0;
    return Object.entries(parsed).every(([axis, list]) => (axis === "r" || axis === "c") && Array.isArray(list) && (paths += list.length) <= 1024 && list.every(pivotPath));
}
const pathOversize = (path) => Array.isArray(path) && (path.length > 16 || path.map(readAddressKey).some((key) => typeof key === "string" && key.length > 256));
function pivotOpenOversize(value) {
    const parsed = pivotJson(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return false;
    return Object.values(parsed).some((list) => Array.isArray(list) && list.some(pathOversize));
}
function pivotSortOversize(value) {
    const parsed = pivotJson(value);
    return Array.isArray(parsed) && pathOversize(parsed[2]);
}
function pivotSort(value) {
    const parsed = pivotJson(value);
    return Array.isArray(parsed) && (parsed.length === 0 || parsed.length === 3 && typeof parsed[0] === "string" && (parsed[0] === "__count" || pivotField(parsed[0]))
        && (parsed[1] === "asc" || parsed[1] === "desc") && pivotPath(parsed[2]));
}
function searchPanel(value) {
    const parsed = pivotJson(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return false;
    const entries = Object.entries(parsed);
    return entries.length <= 64 && entries.every(([id, values]) => /^[1-9][0-9]{0,9}$/.test(id) && Number(id) <= 4294967295
        && Array.isArray(values) && values.length <= 256 && new Set(values.map((item) => JSON.stringify(item))).size === values.length
        && values.every((item) => typeof item === "string" ? item.length > 0 && item.length <= 256 : Number.isSafeInteger(item) && item > 0));
}

/** kanban-fold.ts -- closed bounded column state. */
export const KANBAN_FOLD_BOUNDS = { keys: 64, keyLength: 64, length: 1024 };
const KANBAN_SPEC = /^[a-z_][a-z0-9_]{0,127}(?::(?:day|week|month|quarter|year))?$/;
const kanbanKey = (value) => typeof value === "boolean" || (typeof value === "number" && Number.isSafeInteger(value))
    || (typeof value === "string" && value.length <= KANBAN_FOLD_BOUNDS.keyLength && !/[\u0000-\u001f\u007f-\u009f\\"]/u.test(value) && !value.includes("//"));
const kanbanKeys = (value) => Array.isArray(value) && value.length <= KANBAN_FOLD_BOUNDS.keys && value.every(kanbanKey)
    && new Set(value.map((item) => JSON.stringify(item))).size === value.length;
export function validKanbanFold(raw) {
    if (raw.length > KANBAN_FOLD_BOUNDS.length) return false;
    let value;
    try { value = JSON.parse(raw); } catch { return false; }
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const names = Object.keys(value);
    if (names.length !== 3 || !names.every((name) => name === "by" || name === "f" || name === "o")) return false;
    const by = value.by, folded = value.f, opened = value.o;
    if (typeof by !== "string" || !KANBAN_SPEC.test(by) || !kanbanKeys(folded) || !kanbanKeys(opened)) return false;
    const closed = new Set(folded.map((item) => JSON.stringify(item)));
    if (!opened.every((item) => !closed.has(JSON.stringify(item)))) return false;
    return JSON.stringify({ by, f: folded, o: opened }) === raw;
}
export function decodeKanbanFold(raw) {
    if (!validKanbanFold(raw)) throw new ClientError("validation", "Invalid kanban column state.");
    const state = JSON.parse(raw);
    return { by: state.by, folded: state.f, opened: state.o };
}
export function encodeKanbanFold(state) {
    if (!state.folded.length && !state.opened.length) return undefined;
    const raw = JSON.stringify({ by: state.by, f: state.folded, o: state.opened });
    if (validKanbanFold(raw)) return raw;
    if ([...state.folded, ...state.opened].some((item) => !kanbanKey(item)))
        throw new ClientError("validation", "This column cannot be folded or opened by hand: its value is too long, or holds characters the page address cannot keep.");
    throw new ClientError("validation", "Too many columns are folded or opened to keep in the page address.");
}
export function withKanbanColumn(state, column, folded) {
    const same = JSON.stringify(column);
    const without = (list) => list.filter((item) => JSON.stringify(item) !== same);
    return folded ? { by: state.by, folded: [...without(state.folded), column], opened: without(state.opened) }
        : { by: state.by, folded: without(state.folded), opened: [...without(state.opened), column] };
}

/** menu-search.ts -- indexMenus / searchMenus. */
export const foldKey = (value) => value.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase();
export function indexMenus(roots, menus) {
    const entries = [];
    const visit = (id, root, parentPath) => {
        const node = menus.get(id);
        const path = parentPath ? parentPath + " / " + node.label : node.label;
        const start = entries.length;
        const entry = { id, root: root.id, label: node.label, parentPath, menu: id, action: node.action ?? 0, path,
            icon: node.icon ?? root.icon, labelKey: foldKey(node.label), pathKey: foldKey(path) };
        entries.push(entry);
        for (const child of node.children) {
            const destination = visit(child, root, path);
            if (!entry.action && destination) { entry.action = destination.action; entry.menu = destination.menu; }
        }
        if (entry.action) return entry;
        entries.length = start;
        return undefined;
    };
    for (const root of roots) visit(root, menus.get(root), "");
    return entries;
}
export function searchMenus(entries, query, roots) {
    const words = foldKey(query).split(/[\s/]+/u).filter(Boolean);
    const phrase = words.join(" ");
    const exact = [], prefix = [], direct = [], descendants = [];
    for (const entry of entries) {
        if (roots && !roots.has(entry.root)) continue;
        if (entry.labelKey === phrase) exact.push(entry);
        else if (entry.labelKey.startsWith(phrase)) prefix.push(entry);
        else if (words.every((word) => entry.labelKey.includes(word))) direct.push(entry);
        else if (words.every((word) => entry.pathKey.includes(word))) descendants.push(entry);
    }
    return exact.concat(prefix, direct, descendants);
}

/** Same-origin URL of an addon image a menu icon names (icons.ts menuIconImageUrl).
 *  Accepts `<addon>,static/<path>.svg|.png` and bounded `data:image/(svg+xml|png)` URLs;
 *  anything else is not an image glyph and returns null. */
export const MENU_ICON_BOUNDS = { REFERENCE: 512, DATA_URL: 2048 };
const ADDON_ICON_NAME = /^[a-z][a-z0-9_]*$/;
const ADDON_ICON_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const LIKE_DATA_IMAGE = /^data:image\/(?:svg\+xml|png)(?:;base64)?,/;
export function menuIconImageUrl(value) {
    if (typeof value !== "string") return null;
    if (LIKE_DATA_IMAGE.test(value)) return value.length <= MENU_ICON_BOUNDS.DATA_URL ? value : null;
    if (!value.length || value.length > MENU_ICON_BOUNDS.REFERENCE) return null;
    const comma = value.indexOf(",");
    if (comma < 0) return null;
    const addon = value.slice(0, comma), path = value.slice(comma + 1);
    if (!ADDON_ICON_NAME.test(addon)) return null;
    const segments = path.split("/");
    if (segments.length < 2 || segments[0] !== "static") return null;
    if (!segments.slice(1).every((segment) => segment !== "." && segment !== ".." && ADDON_ICON_SEGMENT.test(segment))) return null;
    if (!/\.(?:svg|png)$/.test(path)) return null;
    return `/${addon}/${path}`;
}

/** addressSlug / parseRoute / routeUrl / addressUrl from route.ts. */
export function addressSlug(name) {
    const words = name.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
    let slug = "";
    for (const word of words) {
        const next = slug ? `${slug}-${word}` : word.slice(0, 48);
        if (next.length > 48) break;
        slug = next;
    }
    return slug;
}
export function validateRoute(route) {
    if (typeof route !== "object" || route === null || Array.isArray(route)) return fail("url");
    for (const key of Object.keys(route)) if (!ROUTE_KEYS.has(key)) return fail("url");
    if (route.action !== undefined) decimalId(route.action, "action");
    for (const key of QUERY_KEYS) {
        const value = route[key];
        if (value === undefined) continue;
        transportString(value, key);
        switch (key) {
            case "debug": if (value !== "1") return fail(key); break;
            case "menu": case "id": case "active_id": case "kanban_scope": decimalId(value, key); break;
            case "model": if (value.length > 128 || !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(value)) return fail(key); break;
            case "view_type": if (!VIEW_TYPES.includes(value)) return fail(key); break;
            case "calendar_scale": if (!["day", "week", "month", "year"].includes(value)) return fail(key); break;
            case "gantt_scale": if (!["day", "week", "month", "quarter"].includes(value)) return fail(key); break;
            case "gantt_offset": if (!/^(0|[1-9][0-9]{0,9})$/.test(value) || Number(value) > 2147483647) return fail(key); break;
            case "gantt_query": if (Array.from(value).length > 120) return fail(key); break;
            case "gantt_date": case "calendar_date": if (!calendarDate(value)) return fail(key); break;
            case "graph_mode": if (!["bar", "line", "pie"].includes(value)) return fail(key); break;
            case "graph_measure": if (!pivotField(value)) return fail(key); break;
            case "graph_groupby": if (!pivotSpecs(value, false) || value.split(",").length > 2) return fail(key); break;
            case "graph_order": if (!["asc", "desc", "none"].includes(value)) return fail(key); break;
            case "graph_stacked": case "graph_cumulated": if (value !== "0" && value !== "1") return fail(key); break;
            case "kanban_fold": if (!validKanbanFold(value)) return fail(key, value.length > KANBAN_FOLD_BOUNDS.length); break;
            case "pivot_rows": case "pivot_cols": if (!pivotSpecs(value, false)) return fail(key); break;
            case "pivot_measures": if (!pivotSpecs(value, true)) return fail(key); break;
            case "search_panel": if (!searchPanel(value)) return fail(key); break;
            case "pivot_open": if (!pivotOpen(value)) return fail(key, pivotOpenOversize(value)); break;
            case "pivot_sort": if (!pivotSort(value)) return fail(key, pivotSortOversize(value)); break;
            case "method_action": {
                const match = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}):([1-9][0-9]{0,15})$/.exec(value);
                if (!match || BigInt(match[2]) > BigInt(Number.MAX_SAFE_INTEGER)) return fail(key);
                break;
            }
        }
    }
    if (route.cids !== undefined) {
        if (!Array.isArray(route.cids) || !route.cids.length || route.cids.length > 64) return fail("cids");
        for (const id of route.cids) decimalId(id, "cids");
        if (new Set(route.cids).size !== route.cids.length) return fail("cids");
    }
    if (route.action === undefined && Object.keys(route).some((key) => key !== "cids" && key !== "debug" && route[key] !== undefined)) return fail("action");
    if (route.id !== undefined && route.view_type !== "form") return fail("view_type");
}
export function parseRoute(url) {
    if (url.href.includes("#")) return fail("hash");
    if (byteLength(url.pathname + url.search) > 2048) return fail("url");
    const route = {};
    // /web and /odoo are Odoo's own webclient routes; /odoo/action-<id> is the
    // reserved action- prefix no native ir.actions.actions path can claim.
    const pathKey = /^\/odoo\/action-/.test(url.pathname) ? "action" : "path";
    const path = decode(url.pathname, pathKey);
    if (path !== "/web" && path !== "/odoo") {
        const legacy = /^\/odoo\/action-([^/]*)$/.exec(path);
        if (!legacy) return fail("path");
        route.action = decimalId(legacy[1], "action");
    }
    const seen = new Set();
    if (url.search) for (const pair of url.search.slice(1).split("&")) {
        const equal = pair.indexOf("=");
        const key = decode((equal < 0 ? pair : pair.slice(0, equal)).replace(/\+/g, " "), "url");
        if (!ROUTE_KEYS.has(key)) return fail("url");
        if (equal < 0 || seen.has(key)) return fail(key);
        seen.add(key);
        const value = decode(pair.slice(equal + 1).replace(/\+/g, " "), key);
        transportString(value, key);
        if (key === "action") { if (route.action !== undefined) return fail(key); route.action = decimalId(value, key); }
        else if (key === "cids") route.cids = value.split(",");
        else { if (route[key] !== undefined) return fail(key); route[key] = value; }
    }
    validateRoute(route);
    routeUrl(route);
    return route;
}
/** Bounded shape of an address written by the native action service (makeState/router). */
const NATIVE_ACTION_ADDRESS = /^\/odoo\/([a-z][a-z0-9_-]*)(?:\/([1-9][0-9]{0,18})(?:\/[a-z][a-z0-9_-]*)?)?$/;
export function nativeActionAddress(url) {
    if (url.href.includes("#") || byteLength(url.pathname + url.search) > 2048) return null;
    let path;
    try { path = decode(url.pathname, "path"); } catch { return null; }
    const match = NATIVE_ACTION_ADDRESS.exec(path);
    if (!match || byteLength(match[1]) > 128) return null;
    // Odoo reserves these path prefixes/words (ir_actions._check_path); they are not native action paths.
    if (match[1].startsWith("action-") || match[1].startsWith("m-") || match[1] === "new") return null;
    if (match[2] === undefined) return { path: match[1] };
    try { return { path: match[1], id: decimalId(match[2], "id") }; } catch { return null; }
}
export function routeUrl(route) {
    validateRoute(route);
    const query = new URLSearchParams();
    for (const key of QUERY_KEYS) if (route[key] !== undefined) query.set(key, route[key]);
    const pairs = [...(query.size ? [String(query)] : []), ...(route.cids !== undefined ? [`cids=${route.cids.join(",")}`] : [])];
    const result = (route.action !== undefined ? `/odoo/action-${route.action}` : "/web") + (pairs.length ? `?${pairs.join("&")}` : "");
    if (byteLength(result) > 2048) return fail("url", true);
    return result;
}
/** The address bar is owned by Odoo's native routes; no replacement-only grammar. */
export function addressUrl(route) {
    return routeUrl(route);
}

// ========================================================================================
// GROUP: search & navigation -- search/search-model.ts pure parts
// ========================================================================================
export const SEARCH_LIMITS = { PARAM: 2048, ITEMS: 32, DECLARED: 64, VALUE: 256 };
export const OPERATORS = ["ilike", "=", "!=", ">", "<", ">=", "<="];
export const SEARCHABLE_KINDS = ["char", "text", "integer", "selection", "many2one", "one2many", "many2many"];
export const FAVORITE_PREFIX = "favorite_";
export const GROUP_BY_FACET = "groupby";
export const defaultOperator = (field) => field?.kind === "integer" || field?.kind === "selection" ? "=" : "ilike";
export function searchRecord(raw, keys, label) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid(label);
    if (Object.keys(raw).some((key) => !keys.includes(key))) invalid(label);
    return raw;
}
export function searchItems(raw, label) {
    if (!Array.isArray(raw) || raw.length > SEARCH_LIMITS.ITEMS) invalid(label);
    return raw;
}
export function searchTerm(raw, label) {
    if (typeof raw !== "string" || !raw.trim() || raw.length > SEARCH_LIMITS.VALUE) invalid(label);
    return raw.trim();
}
/** orDomains: join prefix expressions, retaining implicit AND inside each operand. */
export function orDomains(domains) {
    if (domains.length === 1) return domains[0];
    const result = Array(Math.max(0, domains.length - 1)).fill("|");
    for (const domain of domains) {
        let roots = 0;
        for (const token of domain) roots += token === "|" || token === "&" ? -1 : token === "!" ? 0 : 1;
        result.push(...Array(Math.max(0, roots - 1)).fill("&"), ...domain);
    }
    return result;
}
/** date windows from search-model.ts refreshDates(): this month/quarter/year/last year. */
export function dateWindows(now) {
    const year = now.getFullYear(), month = now.getMonth(), quarter = Math.floor(month / 3) * 3;
    const bounds = [[year, month, year, month + 1], [year, quarter, year, quarter + 3], [year, 0, year + 1, 0], [year - 1, 0, year, 0]];
    const format = (y, m) => {
        const date = new Date(y, m, 1);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
    };
    return bounds.map(([y0, m0, y1, m1]) => [[">=", format(y0, m0)], ["<", format(y1, m1)]]);
}

// ========================================================================================
// GROUP: session & realtime -- session-boundary / panel-recovery / network-status / chatter-realtime
// ========================================================================================
export const SESSION_PREFIX = "app.session.";
export const SESSION_EVENT = "app:session-ended";
/** Which sessionStorage keys the shell clears on sign-in/session end (session-boundary.ts). */
export function isProtectedSessionKey(key) { return typeof key === "string" && key.startsWith(SESSION_PREFIX); }

export const PANEL_GUARD = "app.panel-sections-v1.reload-consumed";
export const PANEL_MESSAGE = "The application changed. Reload the page to continue.";
/** attemptPanelRecovery: at most one automatic read-metadata recovery per tab session, no reset API. */
export function attemptPanelRecovery(getItem, setItem, safe, reload) {
    if (!safe) return false;
    try {
        if (getItem(PANEL_GUARD) !== null) return false;
        setItem(PANEL_GUARD, "1");
        if (getItem(PANEL_GUARD) !== "1") return false;
        reload();
        return true;
    } catch { return false; }
}
/** PanelRecoverySafety: all writes interlock recovery; an ambiguous write stays unsafe forever. */
export function makeRecoverySafety() {
    let pending = 0, uncertain = false;
    return {
        get safe() { return pending === 0 && !uncertain; },
        observe(event, options) {
            if (!options.write) return;
            if (event === "request") { pending++; return; }
            if (pending === 0) { uncertain = true; throw new ClientError("server", "Invalid write recovery event sequence."); }
            pending--;
            if (event === "offline") uncertain = true;
        },
    };
}

export const NETWORK_LABELS = {
    online: "Connected",
    offline: "Offline — check your connection. Changes are not retried automatically.",
    syncing: "Reconnecting — checking the server…",
    error: "Unable to reconnect. Check your connection and try a safe read again.",
};
/** Pure NetworkStatus state machine: reads counted, writes never change the visible state. */
export function makeNetworkStatus() {
    let dead = false, reads = 0, state = "online", recovery = "offline";
    return {
        get state() { return state; },
        get reads() { return reads; },
        set(next) {
            if (dead) throw new ClientError("validation", "Network status is disposed.");
            if (!Object.hasOwn(NETWORK_LABELS, next)) throw new ClientError("validation", "Invalid connection state.");
            state = next;
        },
        observe(event, options) {
            if (event === "request") {
                if (!options.write) {
                    reads++;
                    if (state !== "online") { if (state === "offline" || state === "error") recovery = state; state = "syncing"; }
                }
                return;
            }
            if (!options.write) reads--;
            if (event === "offline") { recovery = "offline"; state = reads > 0 ? "syncing" : "offline"; }
            else if (!options.write && event === "online") state = "online";
            else if (state === "syncing" && !options.write) {
                if (event === "error") recovery = "error";
                if (reads === 0) state = recovery;
            }
        },
        dispose() { dead = true; },
    };
}

export const RESYNC_FRAME = '{"type":"resync"}';
export const WS_CLOSE_POLICY = 1008;
/** isResyncFrame: only the fixed resync frame is accepted; any other frame closes the socket. */
export function isResyncFrame(data) { return data === RESYNC_FRAME; }
/** subscribe payload built on socket open (chatter-realtime.ts). */
export function subscribePayload(ref, policy) {
    return JSON.stringify({ type: "subscribe", model: ref.model, id: ref.id, company: policy.company,
        ...(policy.companies ? { companies: [...policy.companies] } : {}), csrf: policy.csrf });
}
/** bounded exponential backoff with jitter: wait = min(cap, delay*(1+rand/4)); next delay = min(cap, delay*2). */
export function nextResyncBackoff(delay, cap, rand) {
    return { wait: Math.min(cap, delay * (1 + rand / 4)), next: Math.min(cap, delay * 2) };
}

// ========================================================================================
// GROUP: view types -- calendar.ts / gantt.ts / graph-view.ts / domain-editor.ts
// ========================================================================================
/** Calendar scale range/step with UTC day arithmetic (source uses Luxon; semantics preserved). */
export function calendarRange(scale, date, monthOverflow = false) {
    const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    if (scale === "day") return { start: day, end: new Date(day.getTime() + 86400000) };
    if (scale === "week") {
        const shift = (day.getUTCDay() + 6) % 7;
        const start = new Date(day.getTime() - shift * 86400000);
        return { start, end: new Date(start.getTime() + 7 * 86400000) };
    }
    if (scale === "year") {
        const start = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
        return { start, end: new Date(Date.UTC(day.getUTCFullYear() + 1, 0, 1)) };
    }
    const first = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
    if (!monthOverflow) return { start: first, end: new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1)) };
    const shift = (first.getUTCDay() + 6) % 7;
    const start = new Date(first.getTime() - shift * 86400000);
    return { start, end: new Date(start.getTime() + 42 * 86400000) };
}
export function calendarStep(scale, date, direction) {
    const d = new Date(date.getTime());
    if (scale === "day") d.setUTCDate(d.getUTCDate() + direction);
    else if (scale === "week") d.setUTCDate(d.getUTCDate() + direction * 7);
    else if (scale === "month") d.setUTCMonth(d.getUTCMonth() + direction);
    else d.setUTCFullYear(d.getUTCFullYear() + direction);
    return d;
}
/** ganttPeriodRange: quarter snaps to Monday-bearing quarter boundaries (gantt.ts:59). */
export function ganttPeriodRange(scale, date) {
    if (scale !== "quarter") return calendarRange(scale, date, false);
    const qStartMonth = Math.floor(date.getUTCMonth() / 3) * 3;
    const quarterFirst = new Date(Date.UTC(date.getUTCFullYear(), qStartMonth, 1));
    const quarterNext = new Date(Date.UTC(quarterFirst.getUTCFullYear(), quarterFirst.getUTCMonth() + 3, 1));
    const startShift = (quarterFirst.getUTCDay() + 6) % 7;
    const start = new Date(quarterFirst.getTime() - startShift * 86400000);
    const nextShift = (quarterNext.getUTCDay() + 6) % 7;
    const end = nextShift === 0 ? quarterNext : new Date(quarterNext.getTime() + (8 - nextShift - 1) * 86400000);
    return { start, end };
}
export function ganttStep(scale, date, direction) {
    const d = new Date(date.getTime());
    if (scale === "quarter") d.setUTCMonth(d.getUTCMonth() + direction * 3);
    else if (scale === "day") d.setUTCDate(d.getUTCDate() + direction);
    else if (scale === "week") d.setUTCDate(d.getUTCDate() + direction * 7);
    else d.setUTCMonth(d.getUTCMonth() + direction);
    return d;
}
export const GANTT_PAGE_SIZE = 25;
export const GANTT_MAX_BARS = 1000;
/** Gantt date-domain: dates inclusive at the stop, datetimes half-open (gantt.ts ganttRange). */
export function ganttRange(startName, stopName, range, isDate) {
    const wire = (d) => isDate ? d.toISOString().slice(0, 10) : d.toISOString().slice(0, 19).replace("T", " ");
    return [[startName, "<", wire(range.end)], [stopName, isDate ? ">=" : ">", wire(range.start)]];
}
/** niceStep: 1, 2 or 5 times a power of ten (graph-view.ts:387). */
export function niceStep(rough) {
    if (!(rough > 0) || !Number.isFinite(rough)) return 1;
    const power = 10 ** Math.floor(Math.log10(rough)), unit = rough / power;
    return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}
export function formatCompactTick(n) {
    const abs = Math.abs(n);
    if (abs >= 1e9) return `${(n / 1e9).toFixed(abs % 1e9 ? 1 : 0)}B`;
    if (abs >= 1e6) return `${(n / 1e6).toFixed(abs % 1e6 ? 1 : 0)}M`;
    if (abs >= 1e3) return `${(n / 1e3).toFixed(abs % 1e3 ? 1 : 0)}k`;
    return String(n);
}

/** domain-editor.ts archive marker helpers. */
export function isArchiveNode(node) {
    return node.kind === "condition" && node.path === "active" && node.operator === "in"
        && node.value.kind === "list" && node.value.items.length === 2
        && node.value.items[0]?.kind === "boolean" && node.value.items[0].value === true
        && node.value.items[1]?.kind === "boolean" && node.value.items[1].value === false;
}
export function extractArchive(tree) {
    if (isArchiveNode(tree)) return { tree: { id: tree.id, kind: "and", children: [] }, archived: true };
    if (tree.kind !== "and") return { tree, archived: false };
    const children = tree.children.filter((child) => !isArchiveNode(child));
    return { tree: { ...tree, children }, archived: children.length !== tree.children.length };
}
export function includeArchive(tree, archived) {
    if (!archived) return tree;
    const ids = new Set();
    const visit = (node) => {
        ids.add(node.id);
        if (node.kind === "and" || node.kind === "or") node.children.forEach(visit);
        else if (node.kind === "not") visit(node.child);
    };
    visit(tree);
    let index = 0;
    const nextId = () => { while (ids.has(`archive-${index}`)) index++; const id = `archive-${index++}`; ids.add(id); return id; };
    const marker = { id: nextId(), kind: "condition", path: "active", operator: "in",
        value: { kind: "list", items: [{ kind: "boolean", value: true }, { kind: "boolean", value: false }] } };
    return tree.kind === "and" ? { ...tree, children: [...tree.children, marker] }
        : { id: nextId(), kind: "and", children: [tree, marker] };
}

/** dashboard-layout.ts key / read validation / visible order. */
export function dashboardKey(user, current, companies, action, view) {
    if (!action || !view) return undefined;
    return "app.dashboard.v1." + JSON.stringify([user, current, companies, action, view]);
}
export function validLayoutIds(ids) {
    return Array.isArray(ids) && ids.length <= 2048
        && ids.every((id) => typeof id === "string" && /^[a-zA-Z0-9_]{1,256}$/.test(id))
        && new Set(ids).size === ids.length;
}
export function validLayout(value) {
    if (!value || typeof value !== "object") return false;
    return validLayoutIds(value.order) && validLayoutIds(value.wide);
}
export function visibleLayoutOrder(order, availableIds) {
    const available = new Set(availableIds), ranked = new Set(order);
    return [...order.filter((id) => available.has(id)), ...availableIds.filter((id) => !ranked.has(id))];
}
