/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Statement-free OWL 3 port of the pure decision logic of the WebClient Next client app
// and client bootstrap. Sources (current HEAD, read-only):
//   addons/web/static/src/client/index.ts, mount-point.ts, status-page.ts,
//   portal-shell.ts, actions.ts, app.ts, company-selector.ts, reorder-apps.ts,
//   navbar-overflow.ts, theme.ts, registry.ts (product name / systray ordering),
//   web/packages/expr/src/reader.ts (parseBoundedJson).
// No @odoo / @web imports and no DOM access: every helper takes its inputs and
// replays in plain Node.

import {
    ClientError,
    object,
    array,
    text,
    integer,
    decodeEditorLocale,
} from "./web_forms_pure.js";
import { foldKey, parseRoute, routeUrl, RELATED_PAGE, searchMenus, VIEW_TYPES } from "./web_pure.js";
import { loginReturnUrl } from "./web_session_pure.js";
import { PIVOT_PARAMS, CALENDAR_PARAMS, GRAPH_PARAMS } from "./web_views_pure.js";
import { decodeListState } from "./web_search_pure.js";

const encoder = new TextEncoder();

// =========================================================================================
// bounded JSON reader (web/packages/expr/src/reader.ts)
// =========================================================================================

export const RESPONSE_LIMITS = Object.freeze({
    maxBytes: 64 * 1024 * 1024,
    maxDepth: 64,
    maxAllocationBytes: 64 * 1024 * 1024,
});

const NUMBER_TOKEN = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;

function utf8Bytes(value) {
    if (/^[\x00-\x7f]*$/.test(value)) return value.length;
    let bytes = 0;
    for (let index = 0; index < value.length; index++) {
        const unit = value.charCodeAt(index);
        if (unit < 0x80) bytes++;
        else if (unit < 0x800) bytes += 2;
        else if (unit >= 0xd800 && unit <= 0xdbff && index + 1 < value.length && value.charCodeAt(index + 1) >= 0xdc00 && value.charCodeAt(index + 1) <= 0xdfff) {
            bytes += 4;
            index++;
        } else if (unit >= 0xd800 && unit <= 0xdfff) {
            throw new ClientError("server", "$: unpaired Unicode surrogate");
        } else bytes += 3;
    }
    return bytes;
}

class BoundedReader {
    constructor(source, limits) {
        this.text = source;
        this.limits = limits;
        this.cursor = 0;
        this.path = [];
        this.stats = { bytes: utf8Bytes(source), tokens: 0, logicalAllocationBytes: 0 };
    }
    error(detail) {
        let path = "$";
        for (const segment of this.path) {
            path = typeof segment === "number" ? `${path}[${segment}]` : `${path}.${segment}`;
        }
        throw new ClientError("server", `${path}: ${detail}`);
    }
    reserve(bytes) {
        if (bytes > this.limits.maxAllocationBytes - this.stats.logicalAllocationBytes) {
            this.error(`logical allocation limit exceeded (${this.limits.maxAllocationBytes})`);
        }
        this.stats.logicalAllocationBytes += bytes;
    }
    whitespace() {
        while (this.cursor < this.text.length) {
            const char = this.text[this.cursor];
            if (char !== " " && char !== "\r" && char !== "\n" && char !== "\t") return;
            this.cursor++;
        }
    }
    unit() {
        if (this.cursor >= this.text.length) this.error("unterminated JSON string");
        const unit = this.text.charCodeAt(this.cursor);
        if (unit < 32) this.error("unescaped control character");
        if (unit === 34) this.error("unpaired Unicode surrogate");
        if (unit !== 92) {
            this.cursor++;
            return unit;
        }
        this.cursor++;
        const escape = this.text[this.cursor];
        this.cursor++;
        switch (escape) {
            case '"': return 34;
            case "\\": return 92;
            case "/": return 47;
            case "b": return 8;
            case "f": return 12;
            case "n": return 10;
            case "r": return 13;
            case "t": return 9;
            case "u": {
                let value = 0;
                for (let index = 0; index < 4; index++) {
                    const digit = this.text.charCodeAt(this.cursor + index);
                    let nibble;
                    if (digit >= 48 && digit <= 57) nibble = digit - 48;
                    else if (digit >= 65 && digit <= 70) nibble = digit - 55;
                    else if (digit >= 97 && digit <= 102) nibble = digit - 87;
                    else return this.error("invalid Unicode escape");
                    value = value * 16 + nibble;
                }
                this.cursor += 4;
                return value;
            }
            default: return this.error("invalid string escape");
        }
    }
    string() {
        this.cursor++;
        let result = "";
        while (this.cursor < this.text.length) {
            const start = this.cursor;
            while (this.cursor < this.text.length) {
                const point = this.text.charCodeAt(this.cursor);
                if (point === 34 || point === 92) break;
                if (point < 32) this.error("unescaped control character");
                if (point >= 0xdc00 && point <= 0xdfff) this.error("unpaired Unicode surrogate");
                if (point >= 0xd800 && point <= 0xdbff) {
                    const low = this.text.charCodeAt(this.cursor + 1);
                    if (!(low >= 0xdc00 && low <= 0xdfff)) this.error("unpaired Unicode surrogate");
                    this.cursor += 2;
                    continue;
                }
                this.cursor++;
            }
            result += this.text.slice(start, this.cursor);
            if (this.cursor >= this.text.length) this.error("unterminated JSON string");
            if (this.text[this.cursor] === '"') {
                this.cursor++;
                this.reserve(utf8Bytes(result));
                return result;
            }
            const first = this.unit();
            if (first >= 0xdc00 && first <= 0xdfff) this.error("unpaired Unicode surrogate");
            if (first >= 0xd800 && first <= 0xdbff) {
                const second = this.unit();
                if (second < 0xdc00 || second > 0xdfff) this.error("unpaired Unicode surrogate");
                const point = 0x10000 + (first - 0xd800) * 0x400 + (second - 0xdc00);
                result += String.fromCodePoint(point);
            } else {
                result += String.fromCharCode(first);
            }
        }
        this.error("unterminated JSON string");
    }
    value(depth) {
        this.whitespace();
        this.reserve(32);
        this.stats.tokens++;
        const token = this.text[this.cursor];
        if (token === '"') return this.string();
        if (token === "{" || token === "[") {
            if (depth > this.limits.maxDepth) this.error(`JSON depth limit exceeded (${this.limits.maxDepth})`);
            const isArray = token === "[";
            const container = isArray ? [] : {};
            this.cursor++;
            this.whitespace();
            const close = isArray ? "]" : "}";
            if (this.text[this.cursor] !== close) {
                let index = 0;
                while (true) {
                    let key = index;
                    if (!isArray) {
                        if (this.text[this.cursor] !== '"') this.error("expected object key");
                        key = this.string();
                        if (Object.hasOwn(container, key)) this.error("duplicate object key");
                        this.reserve(16);
                        this.whitespace();
                        if (this.text[this.cursor] !== ":") this.error("expected colon");
                        this.cursor++;
                    }
                    this.path.push(key);
                    const child = this.value(depth + 1);
                    this.path.pop();
                    if (isArray) container.push(child);
                    else Object.defineProperty(container, key, { value: child, enumerable: true, writable: true, configurable: true });
                    index++;
                    this.whitespace();
                    if (this.text[this.cursor] === close) break;
                    if (this.text[this.cursor] !== ",") this.error(`expected comma or ${close}`);
                    this.cursor++;
                    this.whitespace();
                }
            }
            this.cursor++;
            return Object.freeze(container);
        }
        if (token === "t" && this.text.startsWith("true", this.cursor)) { this.cursor += 4; return true; }
        if (token === "f" && this.text.startsWith("false", this.cursor)) { this.cursor += 5; return false; }
        if (token === "n" && this.text.startsWith("null", this.cursor)) { this.cursor += 4; return null; }
        NUMBER_TOKEN.lastIndex = this.cursor;
        const match = NUMBER_TOKEN.exec(this.text);
        if (!match) this.error("expected JSON value");
        const value = Number(match[0]);
        if (!Number.isFinite(value)) this.error("expected finite JSON number");
        this.cursor += match[0].length;
        return value;
    }
    parse() {
        const result = this.value(1);
        this.whitespace();
        if (this.cursor !== this.text.length) this.error("trailing JSON input");
        return result;
    }
}

/** Parse the whole bounded JSON document once (finite numbers, frozen containers). */
export function parseBoundedJson(input, requested = {}) {
    const limits = {
        maxBytes: Math.min(RESPONSE_LIMITS.maxBytes, requested.maxBytes ?? RESPONSE_LIMITS.maxBytes),
        maxDepth: Math.min(RESPONSE_LIMITS.maxDepth, requested.maxDepth ?? RESPONSE_LIMITS.maxDepth),
        maxAllocationBytes: Math.min(RESPONSE_LIMITS.maxAllocationBytes, requested.maxAllocationBytes ?? RESPONSE_LIMITS.maxAllocationBytes),
    };
    let textValue;
    let bytes;
    if (typeof input === "string") {
        if (input.length > limits.maxBytes) throw new ClientError("server", "$: response byte limit exceeded");
        textValue = input;
        bytes = utf8Bytes(input);
    } else if (input instanceof Uint8Array) {
        bytes = input.byteLength;
        if (bytes > limits.maxBytes) throw new ClientError("server", "$: response byte limit exceeded");
        try {
            textValue = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input);
        } catch {
            throw new ClientError("server", "$: invalid UTF-8 response");
        }
    } else {
        throw new ClientError("server", "$: expected JSON text or UTF-8 bytes");
    }
    if (bytes > limits.maxBytes) throw new ClientError("server", "$: response byte limit exceeded");
    return new BoundedReader(textValue, limits).parse();
}

// =========================================================================================
// boot / bootstrap contracts (index.ts, app.ts, portal-shell.ts, theme.ts)
// =========================================================================================

/** `prepareClientMount`: whether the legacy `<main id="app-root">` is a mount point to replace. */
export function isLegacyMainMount(tagName) {
    return String(tagName).toUpperCase() === "MAIN";
}

/** Product name fallback (meta[name=application-name] content, trimmed). */
export const DEFAULT_PRODUCT_NAME = "WebClient Next";
export function normalizeProductName(value) {
    if (typeof value !== "string") return DEFAULT_PRODUCT_NAME;
    const trimmed = value.trim();
    return trimmed ? trimmed : DEFAULT_PRODUCT_NAME;
}

/** Effective colour scheme for boot (theme.ts applyColorScheme). */
export function resolveColorScheme(value, prefersDark = false) {
    if (value !== "system" && value !== false && value !== "light" && value !== "dark") {
        throw new ClientError("server", "Invalid colour scheme.");
    }
    if (value === "light" || value === "dark") return value;
    return prefersDark ? "dark" : "light";
}

/** Boot page branch: exactly one of the login/bootstrap scripts must be present. */
export function selectBootPage({ login = false, bootstrap = undefined } = {}) {
    if (Boolean(login) === Boolean(bootstrap)) throw new Error("Invalid application page data.");
    if (login) return "login";
    return isPortalBootstrap(bootstrap) ? "portal" : "internal";
}

/** Same-origin sign-in redirect and external-provider policy (index.ts boot login branch). */
export function readLoginPage(value, origin) {
    const data = object(value, "login page");
    const redirect = text(data["redirect"], "redirect");
    if (!redirect.startsWith("/") || redirect.startsWith("//")) throw new Error("Invalid sign-in redirect.");
    const target = new URL(redirect, origin);
    if (target.origin !== new URL(origin).origin) throw new Error("Invalid sign-in redirect origin.");
    const page = {
        csrf: text(data["csrf"], "CSRF token"),
        redirect,
        error: data["error"] === null ? null : text(data["error"], "login error"),
    };
    const externalLabel = data["external_label"];
    const canLink = data["can_link_external"];
    if (externalLabel !== undefined) page.external_label = text(externalLabel, "external sign-in provider");
    if (canLink !== undefined) {
        if (typeof canLink !== "boolean" || !page.external_label) throw new Error("Invalid external sign-in policy.");
        page.can_link_external = canLink;
    }
    return page;
}

/** Accepted external-provider target (https anywhere, http only loopback). */
export function externalSignInTarget(location) {
    const target = new URL(text(location, "identity provider URL"));
    if (target.protocol !== "https:" && !(target.protocol === "http:" && (target.hostname === "127.0.0.1" || target.hostname === "[::1]"))) {
        throw new Error("External sign-in is unavailable.");
    }
    return target.href;
}

function readCompanies(raw) {
    if (!Array.isArray(raw)) throw new ClientError("server", "Invalid companies.");
    return raw.map((value) => {
        const company = object(value);
        const parentRaw = company["parent_id"];
        return {
            id: integer(company["id"], "company id"),
            name: text(company["name"], "company name"),
            parent_id: parentRaw === null || parentRaw === undefined ? null : integer(parentRaw, "parent company id"),
        };
    });
}

function readThreadReconnect(raw, company, csrf) {
    if (raw === undefined || raw === null) return undefined;
    if (!Array.isArray(raw) || raw.length !== 2 || !raw.every((n) => Number.isSafeInteger(n) && n > 0) || raw[1] < raw[0]) {
        throw new Error("Invalid thread reconnect policy.");
    }
    return { company, csrf, retry: [raw[0], raw[1]] };
}

/** Internal bootstrap admission (HumanApp constructor, app.ts). */
export function readBootstrap(value) {
    const bootstrap = object(value, "bootstrap");
    if (bootstrap["wire_major"] !== 1) throw new ClientError("unsupported", "Unsupported application version. Reload the page.");
    const registry = text(bootstrap["registry_version"], "registry version");
    const assetVersion = text(bootstrap["asset_version"], "asset version");
    const identity = object(bootstrap["identity"]);
    const locale = object(bootstrap["locale"]);
    if (identity["internal"] !== true) throw new ClientError("permission", "An internal user account is required.");
    const userName = text(identity["name"], "user name");
    const userId = integer(identity["uid"], "user id");
    const companyId = integer(bootstrap["current_company_id"], "current company id");
    const editorLocale = decodeEditorLocale(locale);
    const numericLocale = {
        decimal_point: locale["decimal_point"],
        thousands_sep: locale["thousands_sep"],
        grouping: locale["grouping"],
    };
    const companies = readCompanies(bootstrap["companies"]);
    const currentCompanyId = integer(bootstrap["current_company_id"], "current company");
    const allowed = array(bootstrap["allowed_company_ids"], "allowed companies").map((id) => integer(id, "company id"));
    const active = array(bootstrap["active_company_ids"], "active companies").map((id) => integer(id, "company id"));
    if (!active.length || active.some((id) => !allowed.includes(id) || !companies.some((company) => company.id === id)) ||
        !companies.some((company) => company.id === currentCompanyId) || !allowed.includes(currentCompanyId) || !active.includes(currentCompanyId)) {
        throw new ClientError("server", "Invalid company context.");
    }
    const context = { allowed_company_ids: active, lang: locale["lang"], tz: text(locale["tz"], "timezone") };
    const csrf = text(object(bootstrap["csrf"])["logout"], "session token");
    const threadReconnect = readThreadReconnect(bootstrap["thread_reconnect_ms"], currentCompanyId, csrf);
    return {
        wire_major: 1,
        registry_version: registry,
        asset_version: assetVersion,
        identity: { internal: true, name: userName, uid: userId },
        userName,
        userId,
        companyId,
        currentCompanyId,
        editorLocale,
        numericLocale,
        locale: { ...editorLocale, direction: locale["direction"] },
        companies,
        allowedCompanyIds: allowed,
        activeCompanyIds: active,
        context,
        systrayContext: { ...context },
        csrf: { logout: csrf },
        threadReconnect,
        raw: bootstrap,
    };
}

/** A portal bootstrap is identified by its portal_actions list (portal-shell.ts). */
export function isPortalBootstrap(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) && "portal_actions" in value;
}

/** The validated portal actions of a portal bootstrap. */
export function readPortalActions(bootstrap) {
    const actions = array(bootstrap["portal_actions"], "portal actions").map((raw) => {
        const action = object(raw, "portal action");
        return {
            id: integer(action["id"], "portal action id"),
            name: text(action["name"], "portal action name"),
            tag: text(action["tag"], "portal action tag"),
        };
    });
    if (!actions.length || new Set(actions.map((action) => action.id)).size !== actions.length) {
        throw new ClientError("server", "Invalid portal actions.");
    }
    return actions;
}

/** Portal bootstrap admission (PortalApp constructor, portal-shell.ts). */
export function readPortalBootstrap(value) {
    const bootstrap = object(value, "bootstrap");
    if (bootstrap["wire_major"] !== 1) throw new ClientError("unsupported", "Unsupported application version. Reload the page.");
    const identity = object(bootstrap["identity"], "identity");
    const locale = object(bootstrap["locale"], "locale");
    if (identity["internal"] !== false) throw new ClientError("server", "A portal bootstrap must name a portal user.");
    const actions = readPortalActions(bootstrap);
    const userId = integer(identity["uid"], "user id");
    const companyId = integer(bootstrap["current_company_id"], "current company id");
    const active = array(bootstrap["active_company_ids"], "active companies").map((id) => integer(id, "company id"));
    if (!active.includes(companyId)) throw new ClientError("server", "Invalid company context.");
    const editorLocale = decodeEditorLocale(locale);
    const context = { allowed_company_ids: active, lang: locale["lang"], tz: text(locale["tz"], "timezone") };
    const csrf = text(object(bootstrap["csrf"], "csrf")["logout"], "session token");
    return {
        wire_major: 1,
        identity: { internal: false, name: text(identity["name"], "user name"), uid: userId },
        userName: text(identity["name"], "user name"),
        userId,
        companyId,
        editorLocale,
        context,
        csrf,
        asset_version: text(bootstrap["asset_version"], "asset version"),
        actions,
    };
}

export const PORTAL_QUERY_KEYS = ["cids", "debug"];
const ACTION_ADDRESS = /^\/odoo\/action-(\d+)$/;

/** Keep company and debug preferences across tabs, and an addressed record on the same action. */
export function portalQuery(search, sameAction = false) {
    const source = new URLSearchParams(search);
    const kept = new URLSearchParams();
    for (const key of PORTAL_QUERY_KEYS) {
        const value = source.get(key);
        if (value !== null) kept.set(key, value);
    }
    const record = source.get("active_id");
    if (sameAction && record !== null && /^[1-9][0-9]*$/.test(record) && Number.isSafeInteger(Number(record))) kept.set("active_id", record);
    const query = kept.toString();
    return query ? `?${query}` : "";
}

/** The sign-in address after the session expired at `location`. */
export function portalLoginAddress(location) {
    return loginReturnUrl({
        pathname: location.pathname,
        search: portalQuery(location.search, ACTION_ADDRESS.test(location.pathname)),
    });
}

/** The action id named by a portal address (`/odoo/action-<id>`), or null. */
export function portalActionId(pathname) {
    return ACTION_ADDRESS.exec(pathname)?.[1] ?? null;
}

/** The listed portal action the address names, or the first listed action. */
export function portalStartAction(actions, pathname) {
    const named = portalActionId(pathname);
    return actions.find((action) => String(action.id) === named) ?? actions[0];
}

/** Roving tab keyboard target: ArrowLeft/ArrowRight wrap, Home/End jump; other keys undefined. */
export function portalTabMove(key, index, count) {
    if (!count) return undefined;
    if (key === "ArrowRight") return (index + 1) % count;
    if (key === "ArrowLeft") return (index + count - 1) % count;
    if (key === "Home") return 0;
    if (key === "End") return count - 1;
    return undefined;
}

// =========================================================================================
// action result closed vocabulary (actions.ts)
// =========================================================================================

/** Open an existing record through the server-authorized current-window action. */
export function recordFormAction(model, id, name) {
    return { type: "ir.actions.act_window", name, res_model: model, res_id: id, views: [[false, "form"]], target: "current" };
}

const MODEL_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
const CLIENT_TAG_RE = /^(?:[a-z0-9_]+\.)*[a-z][a-z0-9_]*$/;
const SEARCH_DEFAULT_KEY_RE = /^search_default_[A-Za-z_][A-Za-z0-9_]*$/;
const DEFAULT_KEY_RE = /^default_[a-z_][a-z0-9_]*$/;

function closed(value, keys) {
    for (const key of Object.keys(value)) if (!keys.includes(key)) throw new ClientError("unsupported", `Unknown action result member: ${key}.`);
    for (const key of keys) if (!Object.hasOwn(value, key)) throw new ClientError("server", `Missing action result member: ${key}.`);
}
function bounded(value, label, max) {
    const result = text(value, label);
    if (encoder.encode(result).length > max) throw new ClientError("server", `Invalid ${label}: too long.`);
    return result;
}

/** Decode the server's closed action-result vocabulary before mounting any UI. */
export function actionResult(raw) {
    const envelope = object(raw, "action result envelope");
    closed(envelope, ["wire_major", "result"]);
    if (encoder.encode(JSON.stringify(envelope)).length > 16384) throw new ClientError("server", "Action result is too large.");
    if (envelope["wire_major"] !== 1) throw new ClientError("unsupported", "Unsupported action result version. Reload the page.");
    const value = object(envelope["result"], "action result");
    switch (value["kind"]) {
        case "current_window": {
            const single = Object.hasOwn(value, "res_id");
            closed(value, ["kind", "name", "model", "views", "domain", "context", ...(single ? ["res_id"] : [])]);
            const name = bounded(value["name"], "current-window title", 256);
            const model = bounded(value["model"], "current-window model", 256);
            if (!name || !MODEL_RE.test(model)) throw new ClientError("server", "Invalid current-window title or model.");
            const res_id = single ? integer(value["res_id"], "current-window record id") : undefined;
            if (res_id === 0) throw new ClientError("server", "Invalid current-window record id.");
            const rawViews = array(value["views"], "current-window views");
            const shape = single ? "A current window that opens one record requires exactly one form view." : "A current window requires list, optionally followed by form.";
            const grid = !single && rawViews.length === 3 && object(rawViews[0], "current-window view")["type"] === "grid";
            if (rawViews.length < 1 || rawViews.length > (single ? 1 : grid ? 3 : 2)) throw new ClientError("unsupported", shape);
            const views = rawViews.map((rawView, index) => {
                const view = object(rawView, "current-window view");
                closed(view, ["id", "type"]);
                const type = view["type"];
                const wanted = grid ? ["grid", "list", "form"][index] : single || index === 1 ? "form" : "list";
                if ((type !== "list" && type !== "form" && type !== "grid") || type !== wanted) throw new ClientError("unsupported", shape);
                const id = view["id"] === null ? null : integer(view["id"], "current-window view id");
                if (id === 0) throw new ClientError("server", "Invalid current-window view id.");
                return { id, type };
            });
            const domain = value["domain"];
            if (!Array.isArray(domain)) throw new ClientError("server", "Invalid current-window domain.");
            if (single && JSON.stringify(domain) !== JSON.stringify([["id", "=", res_id]])) {
                throw new ClientError("server", "A current window that opens one record must be scoped to that record.");
            }
            let terms = 0;
            for (const token of [...domain].reverse()) {
                if (token === "!" || token === "&" || token === "|") {
                    const arity = token === "!" ? 1 : 2;
                    if (terms < arity) throw new ClientError("server", "Invalid current-window domain.");
                    terms -= arity - 1;
                } else if (Array.isArray(token) && token.length === 3 &&
                    (typeof token[0] === "string" && typeof token[1] === "string" ||
                     (token[0] === 0 || token[0] === 1) && token[1] === "=" && token[2] === 1)) {
                    terms++;
                } else {
                    throw new ClientError("server", "Invalid current-window domain.");
                }
            }
            const context = object(value["context"], "current-window context");
            if (Object.keys(context).length > 64) throw new ClientError("server", "Too many current-window defaults.");
            for (const [key, item] of Object.entries(context)) {
                if (key === "active_test" || key === "create") {
                    if (typeof item !== "boolean") throw new ClientError("server", `Current-window ${key} must be a boolean.`);
                } else if (model === "product.uom" && key === "product_id") {
                    if (typeof item !== "number" || !Number.isSafeInteger(item) || item <= 0) throw new ClientError("server", "Packaging product_id must be a positive safe integer.");
                } else if (model === "product.uom" && key === "product_ids") {
                    if (!Array.isArray(item) || !item.every((id) => typeof id === "number" && Number.isSafeInteger(id) && id > 0)) throw new ClientError("server", "Packaging product_ids must be a list of positive safe integers.");
                } else if (model === "product.uom" && key === "active_model") {
                    if (item !== "product.template" && item !== "product.product" && item !== "uom.uom") throw new ClientError("server", "Packaging active_model must name a product or unit model.");
                } else if (key.startsWith("search_default_")) {
                    if (!SEARCH_DEFAULT_KEY_RE.test(key)) throw new ClientError("server", `Invalid current-window search default: ${key}.`);
                    if (!(typeof item === "boolean" || typeof item === "number" && Number.isSafeInteger(item) || typeof item === "string" && item.length <= 256)) {
                        throw new ClientError("server", `Invalid current-window search default value for ${key}.`);
                    }
                } else if (!DEFAULT_KEY_RE.test(key)) {
                    throw new ClientError("unsupported", `Unsupported current-window context key: ${key}.`);
                }
            }
            const check = (item, depth) => {
                if (depth > 6) throw new ClientError("server", "Current-window literals are too deeply nested.");
                if (typeof item === "number" && Number.isInteger(item) && !Number.isSafeInteger(item)) throw new ClientError("server", "Current-window integer literal exceeds the browser's safe range.");
                if (item === null || typeof item === "string" || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item)) return;
                if (Array.isArray(item)) { item.forEach((child) => check(child, depth + 1)); return; }
                for (const child of Object.values(object(item, "current-window literal"))) check(child, depth + 1);
            };
            check(domain, 0);
            check(context, 0);
            return { kind: "current_window", name, model, views, domain, context, ...(res_id === undefined ? {} : { res_id }) };
        }
        case "none":
        case "close":
            closed(value, ["kind"]);
            return { kind: value["kind"] };
        case "window": {
            closed(value, ["kind", "name", "model", "res_id", "views", "context"]);
            const name = bounded(value["name"], "dialog title", 256);
            const model = bounded(value["model"], "dialog model", 256);
            if (!name || !MODEL_RE.test(model)) throw new ClientError("server", "Invalid dialog title or model.");
            const res_id = value["res_id"] === null ? null : integer(value["res_id"], "dialog record id");
            if (res_id === 0) throw new ClientError("server", "Invalid dialog record id.");
            const views = array(value["views"], "dialog views");
            if (views.length !== 1) throw new ClientError("unsupported", "A wizard requires exactly one form view.");
            const view = object(views[0], "dialog view");
            closed(view, ["id", "type"]);
            if (view["type"] !== "form") throw new ClientError("unsupported", "A wizard requires a form view.");
            const id = view["id"] === null ? null : integer(view["id"], "dialog view id");
            if (id === 0) throw new ClientError("server", "Invalid dialog view id.");
            const context = object(value["context"], "dialog context");
            if (Object.keys(context).length > 64) throw new ClientError("server", "Too many dialog defaults.");
            for (const key of Object.keys(context)) if (!DEFAULT_KEY_RE.test(key)) throw new ClientError("unsupported", `Unsupported dialog context key: ${key}.`);
            const check = (item, depth) => {
                if (depth > 6) throw new ClientError("server", "Dialog defaults are too deeply nested.");
                if (item === null || typeof item === "string" || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item)) return;
                if (Array.isArray(item)) { item.forEach((child) => check(child, depth + 1)); return; }
                for (const child of Object.values(object(item, "dialog default"))) check(child, depth + 1);
            };
            check(context, 0);
            if (encoder.encode(JSON.stringify(context)).length > 16384) throw new ClientError("server", "Dialog defaults are too large.");
            return { kind: "window", name, model, res_id, views: [{ id, type: "form" }], context };
        }
        case "notification": {
            closed(value, ["kind", "title", "message", "level", "then_close"]);
            const title = value["title"] === null ? null : bounded(value["title"], "notification title", 256);
            const message = bounded(value["message"], "notification message", 4096);
            const level = value["level"];
            if (level !== "info" && level !== "success" && level !== "warning" && level !== "danger") throw new ClientError("server", "Invalid notification level.");
            if (typeof value["then_close"] !== "boolean") throw new ClientError("server", "Invalid notification close flag.");
            return { kind: "notification", title, message, level, then_close: value["then_close"] };
        }
        case "client": {
            closed(value, ["kind", "id", "name", "tag", "params"]);
            const name = bounded(value["name"], "client action name", 256);
            const tag = bounded(value["tag"], "client action tag", 64);
            if (!name || !CLIENT_TAG_RE.test(tag)) throw new ClientError("server", "Invalid client action name or tag.");
            const id = value["id"] === null ? null : integer(value["id"], "client action id");
            if (id === 0) throw new ClientError("server", "Invalid client action id.");
            const params = object(value["params"], "client action params");
            const check = (item, depth) => {
                if (depth > 6) throw new ClientError("server", "Client action params are too deeply nested.");
                if (item === null || typeof item === "string" || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item)) return;
                if (Array.isArray(item)) { item.forEach((child) => check(child, depth + 1)); return; }
                for (const child of Object.values(object(item, "client action param"))) check(child, depth + 1);
            };
            check(params, 0);
            return { kind: "client", id, name, tag, params };
        }
        case "attachment_download": {
            closed(value, ["kind", "attachment_id"]);
            const attachment_id = integer(value["attachment_id"], "attachment id");
            if (attachment_id <= 0) throw new ClientError("server", "Invalid attachment id.");
            return { kind: "attachment_download", attachment_id };
        }
        case "report": {
            closed(value, ["kind", "name", "report", "model", "ids"]);
            const name = bounded(value["name"], "report name", 256);
            const report = bounded(value["report"], "report", 128);
            const model = bounded(value["model"], "report model", 256);
            if (!name || !/^[A-Za-z0-9_.]+$/.test(report) || !MODEL_RE.test(model)) throw new ClientError("server", "Invalid report name, report or model.");
            const ids = array(value["ids"], "report records").map((id) => integer(id, "report record id"));
            if (!ids.length || ids.some((id) => id <= 0)) throw new ClientError("server", "Invalid report records.");
            return { kind: "report", name, report, model, ids };
        }
        default:
            throw new ClientError("unsupported", "Unsupported action result kind.");
    }
}


// =========================================================================================
// Odoo action descriptors (built-in action dispatch)
// =========================================================================================

/** Odoo 20 action types admitted by the restored client's own dispatcher. */
export const ODOO_ACTION_TYPES = Object.freeze([
    "ir.actions.act_window",
    "ir.actions.client",
    "ir.actions.act_url",
    "ir.actions.report",
    "ir.actions.server",
    "ir.actions.act_window_close",
]);
/** Server actions may return another action; stop after this many links. */
export const ODOO_ACTION_CHAIN_LIMIT = 8;
const ODOO_WINDOW_TARGETS = ["current", "new", "fullscreen", "inline", "dialog", "main"];
const ODOO_CLIENT_TARGETS = ["current", "new", "fullscreen", "main"];
const ODOO_URL_TARGETS = ["new", "self", "download"];
const ODOO_XMLID_RE = /^[a-z0-9_]+\.[a-z0-9_.-]+$/;
const ODOO_PATH_RE = /^[a-z][a-z0-9_-]*$/;
const ODOO_REPORT_NAME_RE = /^[A-Za-z0-9_.-]+$/;
const ODOO_REPORT_TYPE_RE = /^[a-z0-9_-]+$/;
const ODOO_UNSAFE_URL_RE = /^(javascript|data|vbscript|file):/i;
const ODOO_ACTION_MEMBER_LIMIT = 64;
const ODOO_ACTION_BYTE_LIMIT = 32768;
const ODOO_LITERAL_BYTE_LIMIT = 8192;

function odooActionBytes(value, label) {
    try {
        const size = encoder.encode(JSON.stringify(value)).length;
        if (size > ODOO_ACTION_BYTE_LIMIT) throw new ClientError("server", "Invalid " + label + ": too large.");
        return size;
    } catch (error) {
        if (error instanceof ClientError) throw error;
        throw new ClientError("server", "Invalid " + label + ": not serializable.");
    }
}
function odooLiteral(item, depth, label) {
    if (depth > 6) throw new ClientError("server", "Invalid " + label + ": too deeply nested.");
    if (item === null || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item)) return;
    if (typeof item === "string") {
        if (encoder.encode(item).length > ODOO_LITERAL_BYTE_LIMIT) throw new ClientError("server", "Invalid " + label + ": string too long.");
        return;
    }
    if (Array.isArray(item)) {
        if (item.length > ODOO_ACTION_MEMBER_LIMIT) throw new ClientError("server", "Invalid " + label + ": too many entries.");
        for (const child of item) odooLiteral(child, depth + 1, label);
        return;
    }
    const value = object(item, label);
    const keys = Object.keys(value);
    if (keys.length > ODOO_ACTION_MEMBER_LIMIT) throw new ClientError("server", "Invalid " + label + ": too many keys.");
    for (const child of Object.values(value)) odooLiteral(child, depth + 1, label);
}
function odooPositive(value, label) {
    const id = integer(value, label);
    if (id <= 0) throw new ClientError("server", "Invalid " + label + ": outside the supported range.");
    return id;
}
function odooOptionalId(value, label) {
    if (value === undefined || value === null || value === false) return null;
    return odooPositive(value, label);
}
function odooTarget(value, allowed, label) {
    if (value === undefined || value === null || value === false || value === "") return null;
    const target = text(value, label);
    if (!allowed.includes(target)) throw new ClientError("unsupported", "Unsupported " + label + ": " + target.slice(0, 64) + ".");
    return target;
}
function odooCandidate(raw, label) {
    const value = object(raw, label);
    if (Object.keys(value).length > ODOO_ACTION_MEMBER_LIMIT) throw new ClientError("server", "Invalid " + label + ": too many members.");
    odooActionBytes(value, label);
    return value;
}
function odooContext(value, label) {
    if (value === undefined || value === null || value === false) return undefined;
    if (typeof value === "string") return bounded(value, label, ODOO_LITERAL_BYTE_LIMIT);
    odooLiteral(value, 0, label);
    odooActionBytes(value, label);
    return { ...object(value, label) };
}
function odooViews(value) {
    if (value === undefined || value === null || value === false) return undefined;
    const raw = array(value, "Odoo action views");
    if (raw.length > 16) throw new ClientError("server", "Invalid Odoo action views: too many views.");
    return raw.map((pair) => {
        const entry = array(pair, "Odoo action view");
        if (entry.length !== 2) throw new ClientError("server", "Invalid Odoo action view pair.");
        const type = text(entry[1], "Odoo action view type");
        if (!VIEW_TYPES.includes(type)) throw new ClientError("unsupported", "Unsupported Odoo action view type: " + type.slice(0, 64) + ".");
        return [odooOptionalId(entry[0], "Odoo action view id"), type];
    });
}

/** Admit and project one Odoo action descriptor onto the client's bounded shape. */
export function admitOdooAction(raw) {
    const source = odooCandidate(raw, "Odoo action");
    const type = source["type"];
    if (typeof type !== "string" || !ODOO_ACTION_TYPES.includes(type)) {
        throw new ClientError("unsupported", "Unsupported Odoo action type: " + String(type).slice(0, 64) + ".");
    }
    const value = { type };
    if (source["id"] !== undefined && source["id"] !== null && source["id"] !== false) value.id = odooPositive(source["id"], "Odoo action id");
    if (source["name"] !== undefined && source["name"] !== null && source["name"] !== false) value.name = bounded(source["name"], "Odoo action name", 256);
    if (source["xml_id"] !== undefined && source["xml_id"] !== null && source["xml_id"] !== false) {
        const xmlid = bounded(source["xml_id"], "Odoo action xmlid", 128);
        if (!ODOO_XMLID_RE.test(xmlid)) throw new ClientError("server", "Invalid Odoo action xmlid.");
        value.xmlid = xmlid;
    }
    if (source["path"] !== undefined && source["path"] !== null && source["path"] !== false) {
        const path = bounded(source["path"], "Odoo action path", 128);
        if (!ODOO_PATH_RE.test(path)) throw new ClientError("server", "Invalid Odoo action path.");
        value.path = path;
    }
    const context = odooContext(source["context"], "Odoo action context");
    if (context !== undefined) value.context = context;
    switch (type) {
        case "ir.actions.act_window": {
            const model = bounded(source["res_model"], "Odoo action model", 128);
            if (!MODEL_RE.test(model)) throw new ClientError("server", "Invalid Odoo action model.");
            value.res_model = model;
            if (source["res_id"] !== undefined) {
                const resId = odooOptionalId(source["res_id"], "Odoo action record id");
                if (resId !== null) value.res_id = resId;
            }
            const views = odooViews(source["views"]);
            if (views) value.views = views;
            if (source["view_mode"] !== undefined && source["view_mode"] !== null && source["view_mode"] !== false) {
                value.view_mode = bounded(source["view_mode"], "Odoo action view mode", 128);
            }
            if (source["domain"] !== undefined && source["domain"] !== null && source["domain"] !== false) {
                if (typeof source["domain"] === "string") value.domain = bounded(source["domain"], "Odoo action domain", ODOO_LITERAL_BYTE_LIMIT);
                else { odooLiteral(source["domain"], 0, "Odoo action domain"); odooActionBytes(source["domain"], "Odoo action domain"); value.domain = source["domain"]; }
            }
            if (source["limit"] !== undefined) {
                const limit = odooOptionalId(source["limit"], "Odoo action limit");
                if (limit !== null) value.limit = limit;
            }
            if (source["view_id"] !== undefined) {
                const viewId = odooOptionalId(source["view_id"], "Odoo action view id");
                if (viewId !== null) value.view_id = viewId;
            }
            const target = odooTarget(source["target"], ODOO_WINDOW_TARGETS, "Odoo action window target");
            if (target) value.target = target;
            return value;
        }
        case "ir.actions.client": {
            const tag = bounded(source["tag"], "Odoo action tag", 64);
            if (!CLIENT_TAG_RE.test(tag)) throw new ClientError("server", "Invalid Odoo action tag.");
            value.tag = tag;
            if (source["params"] !== undefined && source["params"] !== null && source["params"] !== false) {
                const params = object(source["params"], "Odoo action params");
                odooLiteral(params, 0, "Odoo action params");
                odooActionBytes(params, "Odoo action params");
                value.params = { ...params };
            }
            if (source["res_model"] !== undefined && source["res_model"] !== null && source["res_model"] !== false) {
                const model = bounded(source["res_model"], "Odoo action model", 128);
                if (!MODEL_RE.test(model)) throw new ClientError("server", "Invalid Odoo action model.");
                value.res_model = model;
            }
            const target = odooTarget(source["target"], ODOO_CLIENT_TARGETS, "Odoo action client target");
            if (target) value.target = target;
            return value;
        }
        case "ir.actions.act_url": {
            const url = bounded(source["url"], "Odoo action url", 2048).trim();
            if (!url || ODOO_UNSAFE_URL_RE.test(url)) throw new ClientError("server", "Invalid Odoo action url.");
            value.url = url;
            const target = odooTarget(source["target"], ODOO_URL_TARGETS, "Odoo action url target");
            value.target = target || "new";
            return value;
        }
        case "ir.actions.report": {
            const report = bounded(source["report_name"], "Odoo action report name", 128);
            if (!ODOO_REPORT_NAME_RE.test(report)) throw new ClientError("server", "Invalid Odoo action report name.");
            value.report_name = report;
            const reportType = bounded(source["report_type"], "Odoo action report type", 32);
            if (!ODOO_REPORT_TYPE_RE.test(reportType)) throw new ClientError("server", "Invalid Odoo action report type.");
            value.report_type = reportType;
            if (source["model"] !== undefined && source["model"] !== null && source["model"] !== false) {
                const model = bounded(source["model"], "Odoo action report model", 128);
                if (!MODEL_RE.test(model)) throw new ClientError("server", "Invalid Odoo action report model.");
                value.model = model;
            }
            if (source["report_file"] !== undefined && source["report_file"] !== null && source["report_file"] !== false) {
                value.report_file = bounded(source["report_file"], "Odoo action report file", 256);
            }
            return value;
        }
        case "ir.actions.server":
            if (value.id === undefined) throw new ClientError("server", "Invalid Odoo action id.");
            return value;
        case "ir.actions.act_window_close":
            if (source["infos"] !== undefined && source["infos"] !== null && source["infos"] !== false) {
                const infos = object(source["infos"], "Odoo action close infos");
                odooLiteral(infos, 0, "Odoo action close infos");
                value.infos = { ...infos };
            }
            return value;
        default:
            throw new ClientError("unsupported", "Unsupported Odoo action type.");
    }
}

/** Admit the bounded wire envelope returned by app_load_web_action. */
export function admitOdooActionResponse(raw, registryVersion) {
    const payload = odooCandidate(raw, "Odoo action response");
    if (payload["wire_major"] !== 1 || payload["registry_version"] !== registryVersion) {
        throw new ClientError("unsupported", "Actions changed. Reload the application.");
    }
    return admitOdooAction(payload["result"]);
}

/** Classify doAction input: a numeric id, an xmlid, a descriptor or nothing. */
export function odooActionRequest(raw) {
    if (raw === null || raw === undefined || raw === false || raw === "") return { kind: "none" };
    if (typeof raw === "number") {
        try { return { kind: "load", id: odooPositive(raw, "Odoo action id") }; }
        catch { return null; }
    }
    if (typeof raw === "string") {
        const value = raw.trim();
        if (!value || encoder.encode(value).length > 128) return null;
        if (/^[0-9]+$/.test(value)) {
            const id = Number(value);
            return Number.isSafeInteger(id) && id > 0 ? { kind: "load", id } : null;
        }
        return ODOO_XMLID_RE.test(value) ? { kind: "load", xmlid: value } : null;
    }
    if (typeof raw === "object" && !Array.isArray(raw) && Object.hasOwn(raw, "type")) {
        try { return { kind: "execute", action: admitOdooAction(raw) }; }
        catch { return null; }
    }
    return null;
}
const ODOO_REPORT_CONVERTERS = { "qweb-pdf": "pdf", "qweb-text": "text", "qweb-html": "html" };

/** Built-in report address for Odoo's /report/<converter>/<name>/<ids> route. */
export function odooReportUrl(action) {
    if (!action || action.type !== "ir.actions.report") return null;
    const converter = ODOO_REPORT_CONVERTERS[action.report_type] || null;
    if (!converter || !action.report_name) return null;
    let ids = "";
    const context = action.context;
    if (context && typeof context === "object" && !Array.isArray(context)) {
        const activeIds = Array.isArray(context.active_ids) ? context.active_ids : context.active_id ? [context.active_id] : [];
        if (activeIds.length > 64) return null;
        const numbers = activeIds.map((id) => (typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : typeof id === "string" && /^[0-9]+$/.test(id) ? Number(id) : 0));
        if (numbers.some((id) => !Number.isSafeInteger(id) || id <= 0)) return null;
        if (numbers.length) ids = "/" + numbers.join(",");
    }
    const url = "/report/" + converter + "/" + encodeURIComponent(action.report_name) + ids;
    return encoder.encode(url).length <= 2048 ? url : null;
}

/** ERP route object for an Odoo window action with an id, or null. */
export function odooActionRoute(action) {
    const value = action && action.type === "ir.actions.act_window" ? action : null;
    if (!value || !value.id) return null;
    const route = { action: String(value.id) };
    const first = Array.isArray(value.views) ? value.views[0]?.[1] : undefined;
    const viewType = VIEW_TYPES.includes(first) ? first : typeof value.view_mode === "string" ? value.view_mode.split(",")[0] : "";
    if (VIEW_TYPES.includes(viewType) && viewType !== "list") route.view_type = viewType;
    if (value.res_id) route.id = String(value.res_id);
    try { routeUrl(route); } catch { return null; }
    return route;
}

/** Decide how the restored client executes one admitted Odoo action. */
export function odooActionPlan(raw) {
    const action = admitOdooAction(raw);
    switch (action.type) {
        case "ir.actions.act_window": {
            const route = odooActionRoute(action);
            return route
                ? { kind: "navigate", route, target: action.target || "current", action }
                : { kind: "delegate", action };
        }
        case "ir.actions.client":
            return { kind: "client", tag: action.tag, params: action.params || {}, id: action.id ?? null, action };
        case "ir.actions.act_url":
            return { kind: "url", url: action.url, target: action.target || "new", action };
        case "ir.actions.report": {
            const url = odooReportUrl(action);
            return url ? { kind: "report", url, action } : { kind: "delegate", action };
        }
        case "ir.actions.server":
            return { kind: "server", id: action.id, action };
        default:
            return { kind: "close", action };
    }
}

// =========================================================================================
// app shell pure helpers (app.ts, company-selector.ts, reorder-apps.ts, navbar-overflow.ts)
// =========================================================================================

/** The list this record view came from: the whole route minus the record. */
export function listRouteOf(route) {
    const list = { ...route };
    delete list.id;
    delete list.view_type;
    return list;
}

/** The trail identity of a list or record page. */
export function crumbId(route, id) {
    const via = route.method_action ? `-via-${route.method_action}` : "";
    return `action-${route.action}${via}-${id === undefined ? "list" : `form-${id}`}`;
}

/** Open reports and operational dashboards on their declared presentation. */
export function defaultViewType(views, recordId, boardFields, groupedBoard = false) {
    const first = String(views[0]?.[1]);
    const pinnedBoard = groupedBoard && typeof views[0]?.[0] === "number";
    const openBoard = first === "kanban" && (pinnedBoard || boardFields?.some((field) => field.widget === "dashboard_card"));
    if (first === "graph" || first === "pivot" || first === "calendar" || first === "gantt" || first === "grid" || first === "qweb" || openBoard) {
        return recordId && views.some((view) => view[1] === "form") ? "form" : first;
    }
    if (first === "hierarchy" || first === "activity" || first === "map") return first;
    return !recordId && views.some((view) => view[1] === "list") ? "list" : first;
}

export function isFalsy(value) {
    if (value === false || value === 0) return true;
    if (typeof value === "string") {
        const s = value.trim().toLowerCase();
        return s === "false" || s === "0";
    }
    return false;
}

const SWITCHABLE_VIEWS = ["list", "form", "pivot", "calendar", "gantt", "graph", "kanban", "hierarchy", "activity", "map", "grid", "qweb"];

/** The route of a view switch (keeps view-specific state keys, drops search_groupby for non-list views). */
export function switchedRoute(route, view) {
    const next = { ...route, id: view === "form" ? route.id : undefined, view_type: view };
    if (view === "pivot" || view === "calendar" || view === "gantt" || view === "graph" || view === "hierarchy" || view === "activity" || view === "map" || view === "grid") {
        delete next.search_groupby;
    } else if ((view === "kanban" || route.view_type === "kanban") && next.search_groupby !== undefined) {
        let parsed;
        try { parsed = JSON.parse(next.search_groupby); } catch { throw new ClientError("validation", "Invalid grouping state."); }
        const by = decodeListState(parsed).by;
        if (by.length) next.search_groupby = JSON.stringify(by);
        else delete next.search_groupby;
    }
    if (view === "gantt" && route.calendar_date) {
        next.gantt_date = route.calendar_date;
        if (route.calendar_scale && route.calendar_scale !== "year") next.gantt_scale = route.calendar_scale;
    } else if (view === "calendar" && route.gantt_date) {
        next.calendar_date = route.gantt_date;
    }
    if (view !== "kanban") delete next.kanban_fold;
    if (view !== "pivot") for (const key of PIVOT_PARAMS) delete next[key];
    if (view !== "calendar") for (const key of CALENDAR_PARAMS) delete next[key];
    if (view !== "gantt") for (const key of ["gantt_scale", "gantt_date", "gantt_offset", "gantt_query"]) delete next[key];
    if (view !== "graph") for (const key of GRAPH_PARAMS) delete next[key];
    return next;
}

export function isSwitchableView(view) {
    return SWITCHABLE_VIEWS.includes(view);
}

/** Reorder root applications: unlisted items retain their relative order after the ordered items. */
export function reorderApps(apps, order) {
    const result = [...apps];
    result.sort((a, b) => {
        const aIndex = order.indexOf(a);
        const bIndex = order.indexOf(b);
        if (aIndex === -1 && bIndex === -1) return 0;
        if (aIndex === -1) return 1;
        if (bIndex === -1) return -1;
        return aIndex - bIndex;
    });
    return result;
}

/** Saved home-menu order (res.users.settings.homemenu_config), or null when absent/invalid. */
export function parseHomemenuOrder(raw) {
    if (typeof raw !== "string" || !raw.trim().length) return null;
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return null; }
    if (!Array.isArray(parsed)) return null;
    return parsed.map((value) => Number(value)).filter((value) => Number.isInteger(value) && value > 0);
}


// =========================================================================================
// Odoo EE app home / app switcher (web_enterprise home_menu.js, navbar.js, menu_helpers.js)
// =========================================================================================

/** Odoo EE home menu columns (HomeMenu.maxIconNumber by viewport width). */
export const HOME_MENU_COLUMNS = Object.freeze({ SMALL: 3, MEDIUM: 4, LARGE: 6 });
export const HOME_MENU_SEARCH_NAMESPACE = "/";
export const APP_SWITCHER_SMALL_WIDTH = 768;
export const APP_SWITCHER_TITLES = Object.freeze({ HOME: "Home menu", PREVIOUS: "Previous view" });

export function homeMenuColumns(width) {
    const value = Number(width);
    if (!Number.isFinite(value) || value < 576) return HOME_MENU_COLUMNS.SMALL;
    if (value < 768) return HOME_MENU_COLUMNS.MEDIUM;
    return HOME_MENU_COLUMNS.LARGE;
}

/** Next focused tile of the app home grid (Odoo EE HomeMenu._updateFocusedIndex). */
export function homeMenuFocusedIndex({ index = null, count = 0, columns = HOME_MENU_COLUMNS.LARGE, command = "" } = {}) {
    const total = Number.isInteger(count) && count > 0 ? count : 0;
    if (!total) return null;
    const last = total - 1;
    const current = Number.isInteger(index) && index >= 0 && index <= last ? index : null;
    if (current === null) return 0;
    const cols = Number.isInteger(columns) && columns > 0 ? columns : 1;
    const lines = Math.ceil(total / cols);
    const line = Math.ceil((current + 1) / cols);
    let next;
    switch (command) {
        case "previousElem":
            next = current - 1;
            break;
        case "nextElem":
            next = current + 1;
            break;
        case "previousColumn":
            next = current % cols ? current - 1 : current + Math.min(last - current, cols - 1);
            break;
        case "nextColumn":
            next = current === last || (current + 1) % cols === 0 ? (line - 1) * cols : current + 1;
            break;
        case "previousLine":
            if (line === 1) {
                next = current + (lines - 1) * cols;
                if (next > last) next = last;
            } else {
                next = current - cols;
            }
            break;
        case "nextLine":
            next = line === lines ? current % cols : current + Math.min(cols, last - current);
            break;
        default:
            next = current;
    }
    if (next < 0) next = last;
    else if (next > last) next = 0;
    return next;
}

/** Keyboard command of the app home (Odoo EE HomeMenu._registerHotkeys). */
export function homeMenuKeyCommand(key, options = {}) {
    if (options.defaultPrevented || options.isComposing || options.keyCode === 229) return null;
    switch (key) {
        case "ArrowDown": return "nextLine";
        case "ArrowRight": return "nextColumn";
        case "ArrowUp": return "previousLine";
        case "ArrowLeft": return "previousColumn";
        case "Tab": return options.shiftKey ? "previousElem" : "nextElem";
        case "Enter": return "open";
        case "Escape": return "close";
        default: return null;
    }
}

/** Search value of the app home search input: "/" namespace plus the trimmed query. */
export function homeMenuSearchValue(raw, composing = false) {
    if (composing) return HOME_MENU_SEARCH_NAMESPACE;
    const value = raw === null || raw === undefined ? "" : String(raw);
    return HOME_MENU_SEARCH_NAMESPACE + value.trim();
}

/** Split a palette search value into its "/" namespace and its trimmed term. */
export function homeMenuPaletteQuery(searchValue) {
    const raw = typeof searchValue === "string" ? searchValue : "";
    const namespace = raw.startsWith(HOME_MENU_SEARCH_NAMESPACE) ? HOME_MENU_SEARCH_NAMESPACE : "";
    const body = namespace ? raw.slice(HOME_MENU_SEARCH_NAMESPACE.length) : raw;
    return { namespace, term: body.trim(), query: raw };
}

/** "/" menu palette results: every app while the term is empty, else matching apps and menu items. */
export function homeMenuPaletteResults(apps, destinations, searchValue) {
    const info = homeMenuPaletteQuery(searchValue);
    if (!info.namespace) return [];
    const appList = Array.isArray(apps) ? apps : [];
    const results = [];
    if (!info.term) {
        for (const app of appList) results.push({ kind: "app", key: `app-${app.id}`, label: app.label, app });
        return results;
    }
    const needle = foldKey(info.term);
    for (const app of appList) {
        if (foldKey(String(app.label ?? "")).includes(needle)) {
            results.push({ kind: "app", key: `app-${app.id}`, label: app.label, app });
        }
    }
    const entries = (Array.isArray(destinations) ? destinations : []).filter((entry) => entry.id !== entry.root);
    for (const entry of searchMenus(entries, info.term)) {
        results.push({ kind: "menu", key: `menu-${entry.id}`, label: entry.path, entry });
    }
    return results;
}

/** App switcher toggle state (Odoo EE EnterpriseNavBar._updateMenuAppsIcon). */
export function appSwitcherState({ homeMenuOpen = false, hasBackgroundAction = false } = {}) {
    const inApp = !homeMenuOpen;
    const previousView = !inApp && Boolean(hasBackgroundAction);
    return {
        visible: inApp || Boolean(hasBackgroundAction),
        previousView,
        hideChrome: !inApp,
        title: previousView ? APP_SWITCHER_TITLES.PREVIOUS : APP_SWITCHER_TITLES.HOME,
    };
}

/** What the app switcher click does (Odoo EE EnterpriseNavBar toggle / _openAppMenuSidebar). */
export function appSwitcherClick({ isSmall = false, homeMenuOpen = false } = {}) {
    if (homeMenuOpen) return "close-home";
    return isSmall ? "open-sidebar" : "open-home";
}

/** Whether a viewport width belongs to Odoo's small device range. */
export function appSwitcherSmallScreen(width) {
    const value = Number(width);
    return Number.isFinite(value) && value < APP_SWITCHER_SMALL_WIDTH;
}

/** New root order after dropping draggedId on targetId, or null when nothing moves. */
export function homeMenuDropOrder(ids, draggedId, targetId) {
    if (!Array.isArray(ids) || draggedId === targetId) return null;
    const from = ids.indexOf(draggedId);
    const to = ids.indexOf(targetId);
    if (from === -1 || to === -1) return null;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, draggedId);
    return next;
}

/** Saved home-menu order as positive menu ids and/or string identifiers (Odoo EE xmlid order). */
export function parseHomemenuConfigOrder(raw) {
    if (typeof raw !== "string" || !raw.trim().length) return null;
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return null; }
    if (!Array.isArray(parsed)) return null;
    const order = [];
    for (const value of parsed) {
        if (typeof value === "number") {
            if (Number.isInteger(value) && value > 0) order.push(value);
        } else if (typeof value === "string" && value.length >= 1 && value.length <= 128) {
            if (/^[0-9]+$/.test(value)) {
                const identifier = Number(value);
                if (Number.isSafeInteger(identifier) && identifier > 0) order.push(identifier);
            } else {
                order.push(value);
            }
        }
    }
    return order;
}

/** Reorder root menu ids from a saved order: identifier orders follow Odoo EE
 *  reorderApps (unlisted first, listed by index), numeric-only orders keep the
 *  WebClient Next rule (unlisted after listed). */
export function reorderRootMenus(roots, menus, order) {
    const ids = Array.isArray(roots) ? [...roots] : [];
    const tokens = Array.isArray(order) ? order : [];
    if (!tokens.some((token) => typeof token === "string")) {
        return ids.sort((a, b) => {
            const aIndex = tokens.indexOf(a);
            const bIndex = tokens.indexOf(b);
            if (aIndex === -1 && bIndex === -1) return 0;
            if (aIndex === -1) return 1;
            if (bIndex === -1) return -1;
            return aIndex - bIndex;
        });
    }
    const entries = ids.map((id, position) => {
        const xmlid = menus && typeof menus.get === "function" ? menus.get(id)?.xmlid || "" : "";
        let index = xmlid ? tokens.indexOf(xmlid) : -1;
        if (index === -1) index = tokens.indexOf(id);
        return { id, position, index };
    });
    entries.sort((a, b) => {
        if (a.index === -1 && b.index === -1) return a.position - b.position;
        if (a.index === -1) return -1;
        if (b.index === -1) return 1;
        return a.index - b.index;
    });
    return entries.map((entry) => entry.id);
}

/** Mobile sidebar closes on a leftward swipe of at least 100px (Odoo EE SWIPE_ACTIVATION_THRESHOLD). */
export function drawerSwipeCloses(startX, endX, threshold = 100) {
    if (typeof startX !== "number" || typeof endX !== "number") return false;
    if (!Number.isFinite(startX) || !Number.isFinite(endX)) return false;
    return startX - endX >= threshold;
}

/** How many trailing top-bar entries must move into the "More" dropdown. */
export function navOverflowCount(lead, entries, available, more, gap) {
    const total = entries.reduce((sum, width) => sum + gap + width, lead);
    if (total <= available) return 0;
    let used = lead + gap + more;
    let kept = 0;
    for (const width of entries) {
        if (used + gap + width > available) break;
        used += gap + width;
        kept += 1;
    }
    return entries.length - kept;
}

/** App-launcher category for a module name (app.ts appCategoryFor). */
export function appCategoryFor(moduleName) {
    switch (moduleName) {
        case "crm":
        case "sale":
        case "point_of_sale":
        case "membership":
            return { key: "sales", label: "Sales & CRM" };
        case "purchase":
        case "stock":
        case "product":
        case "project":
        case "helpdesk":
            return { key: "operations", label: "Operations" };
        case "account":
        case "hr_expense":
            return { key: "finance", label: "Finance" };
        case "hr":
        case "hr_leave":
        case "hr_timesheet":
        case "contacts":
            return { key: "hr", label: "HR & People" };
        case "mail":
        case "ai_base":
        case "documents":
        case "sign":
        case "approvals":
        case "calendar":
        case "acceptance_notes":
            return { key: "productivity", label: "Productivity" };
        default:
            return { key: "system", label: "Administration" };
    }
}

export function userInitial(name) {
    return String(name ?? "").trim().charAt(0).toUpperCase() || "U";
}

/** The place of a history entry in this tab's numbering, when its state is one this client wrote. */
export function entryIndex(state) {
    const index = typeof state === "object" && state !== null ? state["appIndex"] : undefined;
    return typeof index === "number" && Number.isSafeInteger(index) && index >= 0 ? index : undefined;
}

/** The route of a history entry: the kept route when it names the same page, else the address's. */
export function entryRoute(state, url) {
    const shown = parseRoute(url);
    const kept = typeof state === "object" && state !== null ? state["route"] : undefined;
    if (typeof kept !== "string" || !kept.startsWith("/") || kept.startsWith("//")) return shown;
    let route;
    try { route = parseRoute(new URL(kept, url.origin ?? "https://app.invalid")); } catch { return shown; }
    const related = shown.method_action === RELATED_PAGE ? route.method_action !== undefined : route.method_action === shown.method_action;
    if (route.action !== shown.action || !related) return shown;
    if (shown.method_action !== RELATED_PAGE && (route.id !== shown.id || shown.view_type !== undefined && route.view_type !== shown.view_type)) return shown;
    delete route.cids;
    delete route.debug;
    return { ...route, ...(shown.cids === undefined ? {} : { cids: shown.cids }), ...(shown.debug === undefined ? {} : { debug: shown.debug }) };
}

/** Menu module: null, or a non-empty string (settings-items.ts readMenuModule). */
export function readMenuModule(raw) {
    if (raw === null) return null;
    const moduleName = text(raw, "menu module");
    if (!moduleName.length) throw new ClientError("server", "Invalid menu module.");
    return moduleName;
}

/** Menu xmlid: null, or a non-empty string bounded to 512 characters. */
export function readMenuXmlid(raw) {
    if (raw === null || raw === undefined || raw === "") return null;
    const xmlid = text(raw, "menu xmlid");
    if (!xmlid.length) return null;
    if (xmlid.length > 512) throw new ClientError("server", "Invalid menu xmlid.");
    return xmlid;
}

/** Validate an `ir.ui.menu` `app_load_web_menus` payload (app.ts loadNavigation). */
export function admitMenuResponse(response, registryVersion) {
    const payload = object(response);
    if (payload["wire_major"] !== 1 || payload["registry_version"] !== registryVersion) {
        throw new ClientError("unsupported", "Menus changed. Reload the application.");
    }
    const menus = new Map();
    for (const value of array(payload["nodes"], "menus")) {
        const node = object(value);
        const id = integer(node["id"], "menu id");
        if (!id || menus.has(id)) throw new ClientError("server", "Invalid menu identity.");
        const parentId = node["parent_id"] === null ? null : integer(node["parent_id"], "parent id");
        const icon = node["icon"] === null || node["icon"] === undefined ? null : text(node["icon"], "menu icon");
        const action = node["action_id"] === null ? null : integer(node["action_id"], "action id");
        const children = array(node["children"], "menu children").map((child) => integer(child, "menu child"));
        const moduleName = readMenuModule(node["module"]);
        const xmlid = readMenuXmlid(node["xmlid"]);
        const rawKind = node["action_kind"];
        if (rawKind !== undefined && rawKind !== null && rawKind !== "window" && rawKind !== "client") throw new ClientError("server", "Invalid menu action kind.");
        menus.set(id, {
            module: moduleName,
            id,
            label: text(node["label"], "menu label"),
            action,
            children,
            parentId,
            icon,
            xmlid,
            kind: rawKind === "client" ? "client" : "window",
        });
    }
    const roots = array(payload["roots"], "menu roots").map((id) => integer(id, "root menu"));
    const visited = new Set();
    const walk = (id, depth) => {
        const menu = menus.get(id);
        if (!menu || visited.has(id) || depth > 32) throw new ClientError("server", "Invalid menu tree.");
        visited.add(id);
        for (const child of menu.children) walk(child, depth + 1);
    };
    for (const id of roots) walk(id, 0);
    if (visited.size !== menus.size) throw new ClientError("server", "Unreachable menu nodes.");
    return { menus, roots };
}

/** Company tree hierarchy and active-company selection model (company-selector.ts). */
export class CompanySelector {
    constructor(companies, activeCompanyIds, allowedCompanyIds) {
        this.companies = companies;
        this.activeCompanyIds = [...activeCompanyIds];
        this.allowedCompanyIds = [...allowedCompanyIds];
        this.companiesMap = new Map();
        this.allowedSet = new Set(allowedCompanyIds);
        this.childrenMap = new Map();
        this.roots = [];
        for (const company of companies) {
            this.companiesMap.set(company.id, company);
            this.childrenMap.set(company.id, []);
        }
        for (const company of companies) {
            if (company.parentId !== null && this.companiesMap.has(company.parentId)) {
                this.childrenMap.get(company.parentId).push(company.id);
            } else {
                this.roots.push(company.id);
            }
        }
        const sorter = (aId, bId) => {
            const a = this.companiesMap.get(aId);
            const b = this.companiesMap.get(bId);
            const seqA = a.sequence ?? 0;
            const seqB = b.sequence ?? 0;
            if (seqA !== seqB) return seqA - seqB;
            const nameCmp = a.name.localeCompare(b.name);
            if (nameCmp !== 0) return nameCmp;
            return a.id - b.id;
        };
        this.roots.sort(sorter);
        for (const children of this.childrenMap.values()) children.sort(sorter);
        this.selectedCompanyIds = [...this.activeCompanyIds];
    }
    get currentCompanyId() {
        return this.activeCompanyIds[0] ?? this.companies[0]?.id ?? 1;
    }
    get selectedCurrentCompanyId() {
        return this.selectedCompanyIds[0] ?? this.currentCompanyId;
    }
    getCompany(id) {
        return this.companiesMap.get(id);
    }
    getBranches(companyId) {
        return this.childrenMap.get(companyId) ?? [];
    }
    isCompanyAllowed(companyId) {
        return this.allowedSet.has(companyId);
    }
    isCompanySelected(companyId) {
        return this.selectedCompanyIds.includes(companyId);
    }
    get hasSelectionChanged() {
        if (this.selectedCompanyIds.length !== this.activeCompanyIds.length) return true;
        for (let index = 0; index < this.selectedCompanyIds.length; index++) {
            if (this.selectedCompanyIds[index] !== this.activeCompanyIds[index]) return true;
        }
        return false;
    }
    reset() {
        this.selectedCompanyIds = [...this.activeCompanyIds];
    }
    selectCompany(companyId, unshift = false) {
        if (this.isCompanyAllowed(companyId)) {
            if (!this.selectedCompanyIds.includes(companyId)) {
                if (unshift) this.selectedCompanyIds.unshift(companyId);
                else this.selectedCompanyIds.push(companyId);
            } else if (unshift) {
                const index = this.selectedCompanyIds.indexOf(companyId);
                if (index > 0) {
                    this.selectedCompanyIds.splice(index, 1);
                    this.selectedCompanyIds.unshift(companyId);
                }
            }
        }
        for (const childId of this.getBranches(companyId)) this.selectCompany(childId, false);
    }
    deselectCompany(companyId) {
        const index = this.selectedCompanyIds.indexOf(companyId);
        if (index !== -1) this.selectedCompanyIds.splice(index, 1);
        for (const childId of this.getBranches(companyId)) this.deselectCompany(childId);
    }
    switchCompany(mode, companyId) {
        if (mode === "toggle") {
            if (this.selectedCompanyIds.includes(companyId)) this.deselectCompany(companyId);
            else this.selectCompany(companyId, false);
        } else if (mode === "loginto") {
            if (this.isSingleCompanyMode()) this.selectedCompanyIds = [];
            this.selectCompany(companyId, true);
        }
    }
    isSingleCompanyMode() {
        if (this.selectedCompanyIds.length <= 1) return true;
        const active = (id) => id !== null && this.selectedCompanyIds.includes(id) ? this.companiesMap.get(id) ?? null : null;
        let rootCompany = null;
        for (const companyId of this.selectedCompanyIds) {
            let company = active(companyId);
            if (!company) continue;
            while (company.parentId !== null && active(company.parentId)) company = active(company.parentId);
            if (rootCompany === null) rootCompany = company;
            else if (rootCompany.id !== company.id) return false;
        }
        if (rootCompany) {
            const queue = [...this.getBranches(rootCompany.id)];
            while (queue.length > 0) {
                const branchId = queue.pop();
                const branch = active(branchId);
                if (!branch) return false;
                queue.push(...this.getBranches(branch.id));
            }
        }
        return true;
    }
    selectAll(visibleCompanyIds) {
        const hasAnySelected = visibleCompanyIds.some((id) => this.selectedCompanyIds.includes(id));
        if (hasAnySelected) {
            for (const id of visibleCompanyIds) this.deselectCompany(id);
        } else {
            for (const id of visibleCompanyIds) this.selectCompany(id, false);
        }
    }
    computeVisibleCompanies(filter = "") {
        const normalizedFilter = filter.toLowerCase().replace(/\s+/g, "");
        const matches = (name) => !normalizedFilter || name.toLowerCase().replace(/\s+/g, "").includes(normalizedFilter);
        const result = [];
        const addCompany = (companyId, level) => {
            const company = this.companiesMap.get(companyId);
            if (!company) return;
            if (matches(company.name)) result.push({ company, level });
            for (const childId of this.getBranches(company.id)) addCompany(childId, level + 1);
        };
        for (const rootId of this.roots) addCompany(rootId, 0);
        return result;
    }
}

/** Systray admission: filter by the resolved display flags and reverse the order (systray.ts). */
export function systrayOrder(entries, displayed) {
    const admitted = [];
    entries.forEach(([key, item], index) => {
        if (displayed[index] === false) return;
        admitted.push({ key, ...item });
    });
    return admitted.reverse();
}

// =========================================================================================
// browser-style navigation tabs (App multi-screen tab strip)
// =========================================================================================
// The WebClient Next client keeps one screen per browser tab. The OWL restoration adds an
// in-app navigation tab strip on top of App so several screens can stay open at
// once: each tab remembers its route, title and position, closing picks the neighbour,
// and the strip persists per user (bounded, validated on load).

export const NAV_TAB_LIMIT = 16;
export const NAV_TAB_TITLE_MAX = 512;
export const NAV_TAB_ROUTE_MAX = 2048;
export const NAV_TAB_STORAGE_PREFIX = "app.navtabs.v1.";
/** Drag MIME types: an app dropped on the strip opens a tab; a tab reorders the strip. */
export const NAV_APP_DRAG_TYPE = "application/x-app-app";
export const NAV_TAB_DRAG_TYPE = "application/x-app-tab";

export function navTabStorageKey(userId) {
    return `${NAV_TAB_STORAGE_PREFIX}${String(userId ?? "")}`;
}

export function emptyNavTabs() {
    return { tabs: [], activeId: "", nextId: 1 };
}

function navTabRoute(route) {
    if (typeof route === "string") {
        if (!route || route.length > NAV_TAB_ROUTE_MAX) return null;
        try {
            return routeUrl(parseRoute(new URL(route, "https://app.invalid")));
        } catch {
            return null;
        }
    }
    if (!route || typeof route !== "object" || Array.isArray(route)) return null;
    try {
        return routeUrl(route);
    } catch {
        return null;
    }
}

function navTabTitle(title) {
    const value = typeof title === "string" ? title.trim() : "";
    return (value || "Untitled").slice(0, NAV_TAB_TITLE_MAX);
}

function navTabIdNumber(id) {
    const match = /^t([1-9][0-9]{0,8})$/.exec(typeof id === "string" ? id : "");
    return match ? Number(match[1]) : 0;
}

/** Admit one persisted strip: closed shape, unique ids, bounded count, canonical routes. */
export function decodeNavTabs(raw, userId) {
    if (typeof raw !== "string" || !raw || raw.length > 512 * 1024) return null;
    let value;
    try { value = JSON.parse(raw); } catch { return null; }
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const keys = Object.keys(value);
    if (keys.length !== 5 || !["version", "uid", "activeId", "nextId", "tabs"].every((key) => Object.hasOwn(value, key))) return null;
    if (value.version !== 1 || String(value.uid) !== String(userId ?? "")) return null;
    if (!Array.isArray(value.tabs) || value.tabs.length > NAV_TAB_LIMIT) return null;
    if (!Number.isSafeInteger(value.nextId) || value.nextId < 1) return null;
    const tabs = [];
    const seen = new Set();
    let highest = 0;
    for (const entry of value.tabs) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
        const entryKeys = Object.keys(entry);
        if (entryKeys.length !== 3 || !["id", "title", "route"].every((key) => Object.hasOwn(entry, key))) return null;
        const serial = navTabIdNumber(entry.id);
        if (!serial || seen.has(entry.id)) return null;
        if (typeof entry.title !== "string" || !entry.title.trim() || entry.title.length > NAV_TAB_TITLE_MAX) return null;
        const route = navTabRoute(entry.route);
        if (route === null) return null;
        seen.add(entry.id);
        highest = Math.max(highest, serial);
        tabs.push({ id: entry.id, title: entry.title, route });
    }
    const activeId = typeof value.activeId === "string" ? value.activeId : "";
    if (activeId && !seen.has(activeId)) return null;
    if (!activeId && tabs.length) return null;
    if (tabs.length && value.nextId <= highest) return null;
    return { tabs, activeId, nextId: value.nextId };
}

export function encodeNavTabs(state, userId) {
    const tabs = (state?.tabs || []).slice(0, NAV_TAB_LIMIT).map((tab) => ({
        id: tab.id,
        title: navTabTitle(tab.title),
        route: tab.route,
    }));
    return JSON.stringify({
        version: 1,
        uid: String(userId ?? ""),
        activeId: tabs.some((tab) => tab.id === state.activeId) ? state.activeId : (tabs[0]?.id || ""),
        nextId: Number.isSafeInteger(state.nextId) && state.nextId > 0 ? state.nextId : 1,
        tabs,
    });
}

function cloneNavTabState(state) {
    return {
        tabs: (state?.tabs || []).map((tab) => ({ ...tab })),
        activeId: state?.activeId || "",
        nextId: Number.isSafeInteger(state?.nextId) && state.nextId > 0 ? state.nextId : 1,
    };
}

/** Add a tab for `route`, or activate the existing tab already showing that route.
 *  An optional `index` inserts the new tab at that position (clamped); otherwise it is appended. */
export function openNavTab(state, route, title, index) {
    const current = cloneNavTabState(state);
    const canonical = navTabRoute(route);
    if (canonical === null) return { state: current, tabId: current.activeId, created: false, full: false };
    const existing = current.tabs.find((tab) => tab.route === canonical);
    if (existing) {
        current.activeId = existing.id;
        return { state: current, tabId: existing.id, created: false, full: false };
    }
    if (current.tabs.length >= NAV_TAB_LIMIT) {
        return { state: current, tabId: current.activeId, created: false, full: true };
    }
    const id = `t${current.nextId}`;
    const position = Number.isInteger(index) ? Math.max(0, Math.min(index, current.tabs.length)) : current.tabs.length;
    current.tabs.splice(position, 0, { id, title: navTabTitle(title), route: canonical });
    current.activeId = id;
    current.nextId += 1;
    return { state: current, tabId: id, created: true, full: false };
}

export function activateNavTab(state, id) {
    const current = cloneNavTabState(state);
    if (current.tabs.some((tab) => tab.id === id)) current.activeId = id;
    return current;
}

/** Close one tab; closing the active tab activates its right neighbour, else the left. */
export function closeNavTab(state, id) {
    const current = cloneNavTabState(state);
    const index = current.tabs.findIndex((tab) => tab.id === id);
    if (index < 0) return current;
    const wasActive = current.activeId === id;
    current.tabs.splice(index, 1);
    if (wasActive) {
        const next = current.tabs[index] || current.tabs[index - 1];
        current.activeId = next ? next.id : "";
    }
    return current;
}

/** Update the active (or named) tab after navigation in place. */
export function updateNavTab(state, id, route, title) {
    const current = cloneNavTabState(state);
    const tab = current.tabs.find((entry) => entry.id === id);
    if (!tab) return current;
    const canonical = navTabRoute(route);
    if (canonical !== null) tab.route = canonical;
    if (title !== undefined) tab.title = navTabTitle(title);
    return current;
}

/** Reorder a tab by dropping it on another tab (before it when moving left, after it
 *  when moving right) or on the strip end (`targetId` null/empty). */
export function moveNavTab(state, draggedId, targetId) {
    const current = cloneNavTabState(state);
    if (!draggedId || draggedId === targetId) return current;
    const from = current.tabs.findIndex((tab) => tab.id === draggedId);
    if (from < 0) return current;
    if (targetId === null || targetId === undefined || targetId === "") {
        const [tab] = current.tabs.splice(from, 1);
        current.tabs.push(tab);
        return current;
    }
    const to = current.tabs.findIndex((tab) => tab.id === targetId);
    if (to < 0) return current;
    const [tab] = current.tabs.splice(from, 1);
    current.tabs.splice(to, 0, tab);
    return current;
}

/** Menu id or xmlid carried by an app drag payload (string or positive id), or null. */
export function navTabAppToken(raw) {
    if (typeof raw === "number") return Number.isSafeInteger(raw) && raw > 0 ? String(raw) : null;
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (!value || value.length > 128) return null;
    return value;
}

export function navTabById(state, id) {
    return (state?.tabs || []).find((tab) => tab.id === id) || null;
}

/** Parsed route of one tab, or null when the stored address was refused. */
export function navTabRouteObject(state, id) {
    const tab = navTabById(state, id);
    if (!tab) return null;
    try { return parseRoute(new URL(tab.route, "https://app.invalid")); }
    catch { return null; }
}

export function navTabIndex(state, id) {
    return (state?.tabs || []).findIndex((tab) => tab.id === id);
}

/** Roving tab-index: the active tab, or the first one when none is active yet. */
export function navTabIndexFor(state, index) {
    const tabs = state?.tabs || [];
    const active = tabs.findIndex((tab) => tab.id === state.activeId);
    return (active < 0 ? 0 : active) === index ? 0 : -1;
}

/** Left/Right wrap, Home/End jump on the tab strip (automatic activation). */
export function navTabMove(key, index, count) {
    if (!count || index < 0 || index >= count) return undefined;
    if (key === "ArrowLeft") return (index - 1 + count) % count;
    if (key === "ArrowRight") return (index + 1) % count;
    if (key === "Home") return 0;
    if (key === "End") return count - 1;
    return undefined;
}

/** Keyboard close on a tab button; Delete/Backspace close the focused tab. */
export function navTabCloseKey(key) {
    return key === "Delete" || key === "Backspace";
}

// =========================================================================================
// native OWL component admission (Odoo 20 backend assets hosted by our shell)
// =========================================================================================

/** Bounded number of registry-driven components rendered in one host. */
export const NATIVE_REGISTRY_LIMIT = 64;
const NATIVE_TAG_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_-]+)+$/;

/** Client action tag before looking it up in the Odoo actions registry. */
export function nativeActionTag(raw) {
    if (typeof raw !== "string" || raw.length > 128 || !NATIVE_TAG_RE.test(raw)) return null;
    return raw;
}

function nativeComponentShape(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    if (typeof value.Component !== "function") return null;
    const props = value.props === undefined || value.props === null ? {} : value.props;
    if (!props || typeof props !== "object" || Array.isArray(props)) return null;
    return { Component: value.Component, props };
}

/** Admit `[key, { Component, props? }]` pairs in registry (sequence) order. */
export function admitNativeComponents(entries, limit = NATIVE_REGISTRY_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    for (const entry of entries) {
        if (admitted.length >= limit) break;
        if (!Array.isArray(entry) || typeof entry[0] !== "string" || !entry[0]) continue;
        const shape = nativeComponentShape(entry[1]);
        if (!shape) continue;
        admitted.push({ key: entry[0], ...shape });
    }
    return admitted;
}

/** Systray entries: guarded `isDisplayed(env)`, then reversed as the Odoo NavBar does. */
/** Explicit replacement channel: systray entries whose components require a
 *  legacy service supplied by the removed webclient/views/search assets. */
export const NATIVE_SERVICE_DEPENDENT_SYSTRAY = Object.freeze({
    "discuss.CallMenu": "discuss.rtc",
});
export function admitNativeSystray(entries, env, limit = NATIVE_REGISTRY_LIMIT, availableServices = null) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    for (const entry of entries) {
        if (admitted.length >= limit) break;
        if (!Array.isArray(entry) || typeof entry[0] !== "string" || !entry[0]) continue;
        const required = NATIVE_SERVICE_DEPENDENT_SYSTRAY[entry[0]];
        if (required && availableServices && !availableServices.has(required)) continue;
        const shape = nativeComponentShape(entry[1]);
        if (!shape) continue;
        if ("isDisplayed" in entry[1]) {
            if (typeof entry[1].isDisplayed !== "function") continue;
            let visible = false;
            try { visible = Boolean(entry[1].isDisplayed(env)); } catch { continue; }
            if (!visible) continue;
        }
        admitted.push({ key: entry[0], ...shape });
    }
    return admitted.reverse();
}

/** `user_menuitems` factories: Odoo descriptors use `type` + `contentComponent`. */
export const NATIVE_USER_MENU_DEFAULT_SEQUENCE = 100;
export function admitNativeUserMenuItems(factories, env, limit = NATIVE_REGISTRY_LIMIT) {
    if (!Array.isArray(factories)) return [];
    const admitted = [];
    factories.forEach((factory, index) => {
        if (admitted.length >= limit || typeof factory !== "function") return;
        let descriptor;
        try { descriptor = factory(env); } catch { return; }
        if (!descriptor || typeof descriptor !== "object" || descriptor.type !== "component") return;
        if (typeof descriptor.contentComponent !== "function" || descriptor.hide) return;
        const sequence = Number.isFinite(descriptor.sequence) ? descriptor.sequence : NATIVE_USER_MENU_DEFAULT_SEQUENCE;
        admitted.push({ key: `user-item-${index}`, sequence, Component: descriptor.contentComponent, props: {} });
    });
    return admitted.sort((a, b) => a.sequence - b.sequence);
}

/** Resolve a native client action tag to a mountable OWL component. */
export function nativeActionScreen(actionRegistry, tag) {
    const admitted = nativeActionTag(tag);
    if (!admitted || !actionRegistry || typeof actionRegistry.get !== "function") return null;
    let Component = null;
    try { Component = actionRegistry.get(admitted); } catch { return null; }
    if (typeof Component !== "function") return null;
    return { tag: admitted, Component };
}
