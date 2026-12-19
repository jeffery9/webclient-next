/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Pure contract for a complete replacement of Odoo's native web client boot
// chain. No @odoo / @web imports: every rule replays offline.

/** Markers that would boot or render Odoo's own WebClient on the shell page. */
export const NATIVE_CLIENT_ENTRYPOINTS = Object.freeze([
    "web/static/src/main.js",
    "web/static/src/start.js",
    "startWebClient(WebClient)",
    't-call-assets="web.assets_web"',
    "web.webclient_bootstrap",
]);
/** Routes of Odoo's web client that the replacement shell owns. */
export const REPLACEMENT_ROUTES = Object.freeze([
    "/web", "/odoo", "/odoo/<path:subpath>", "/scoped_app/<path:subpath>",
    "/web/login", "/web/login_successful",
]);
export const BOOT_INFO_KEYS = Object.freeze(["db", "server_version", "server_version_info", "isEnterprise"]);
export const BOOT_BODY_CLASSES = Object.freeze(["o_rtl", "o_is_superuser", "o_debug", "o_touch_device"]);
/** Native webclient application assets disabled in the replacement bundle. */
export const NATIVE_WEBCLIENT_DISABLED_ASSETS = Object.freeze([
    "web/static/src/main.js",
    "web/static/src/start.js",
    "web/static/src/webclient/webclient.xml",
]);
/** Bounded evidence keys: every one must be false for the disable to hold. */
export const NATIVE_WEBCLIENT_DRIVER_KEYS = Object.freeze([
    "nativeBootBundle", "nativeWebClientRoot", "nativeWebClientTemplate",
    "nativeActionPlugin", "nativeActionService", "nativeActionContainer",
    "nativeRouterState", "nativeRouteInterceptor",
]);

const MAX_TEXT = 128;
const MAX_VERSION_PARTS = 16;
const MAX_BUNDLE_PATHS = 64;

function plainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function boundedText(value) {
    return typeof value === "string" && value.length <= MAX_TEXT ? value : "";
}
function versionParts(value) {
    if (!Array.isArray(value)) return [];
    const parts = [];
    for (const part of value.slice(0, MAX_VERSION_PARTS)) {
        if (typeof part === "string") parts.push(part.slice(0, MAX_TEXT));
        else if (typeof part === "number" && Number.isFinite(part)) parts.push(part);
        else return [];
    }
    return parts;
}

/** The odoo.info object that Odoo's own start.js installs (contract only). */
export function bootInfo(session) {
    if (!plainObject(session)) return null;
    const parts = versionParts(session.server_version_info);
    return {
        db: boundedText(session.db),
        server_version: boundedText(session.server_version),
        server_version_info: parts,
        isEnterprise: parts.length > 0 && parts.at(-1) === "e",
    };
}

/** Globals installed before boot(), and the single readiness flag after it. */
export function bootGlobals(session) {
    const info = bootInfo(session);
    return info ? { info, isReady: false } : null;
}
export function readyGlobals() {
    return { isReady: true };
}

/** start.js body class parity, with framework values supplied by the entry. */
export function bootBodyClasses(options = {}) {
    const env = plainObject(options) ? options : {};
    const classes = [];
    if (env.direction === "rtl") classes.push("o_rtl");
    if (env.userId === 1) classes.push("o_is_superuser");
    if (Boolean(env.debug)) classes.push("o_debug");
    if (Boolean(env.hasTouch)) classes.push("o_touch_device");
    return classes;
}

/** Admit shell asset paths and report any native web-client boot marker. */
export function admitShellBundle(paths) {
    if (!Array.isArray(paths)) return { admitted: [], native: [] };
    const admitted = [];
    const native = [];
    const seen = new Set();
    for (const raw of paths.slice(0, MAX_BUNDLE_PATHS)) {
        if (typeof raw !== "string" || !raw || raw.length > 256) continue;
        if (NATIVE_CLIENT_ENTRYPOINTS.some((marker) => raw.includes(marker))) {
            native.push(raw);
            continue;
        }
        if (seen.has(raw)) continue;
        seen.add(raw);
        admitted.push(raw);
    }
    return { admitted, native };
}

/** True when a native web-client route is owned by the replacement shell. */
export function ownsReplacementRoute(path) {
    return typeof path === "string" && REPLACEMENT_ROUTES.includes(path);
}

/** The native webclient is disabled only when every bounded driver is absent. */
export function nativeWebclientDisabled(evidence) {
    if (!plainObject(evidence)) return false;
    return NATIVE_WEBCLIENT_DRIVER_KEYS.every((key) => evidence[key] === false);
}

/** Admit shell asset paths, flagging the disabled native webclient assets. */
export function admitDisabledAssets(paths) {
    if (!Array.isArray(paths)) return { admitted: [], disabled: [] };
    const admitted = [];
    const disabled = [];
    for (const raw of paths.slice(0, MAX_BUNDLE_PATHS)) {
        if (typeof raw !== "string" || !raw) continue;
        if (NATIVE_WEBCLIENT_DISABLED_ASSETS.includes(raw)) disabled.push(raw);
        else admitted.push(raw);
    }
    return { admitted, disabled };
}
