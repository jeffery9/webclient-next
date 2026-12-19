/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Statement-free OWL 3 port of the pure session, realtime, dialog and preference logic of the
// WebClient Next webclient. Sources (current HEAD, read-only):
//   chatter-activities.ts, chatter-followers.ts, chatter.ts, notifications.ts,
//   notification-classes.ts, dialog-service.ts, failure-owner.ts, login-return.ts, login.ts,
//   theme.ts, theme-manager.ts, translation-catalog.ts, translate.ts, identity-provider.ts,
//   password-flow.ts, vault.ts, technical-sessions.ts, status-page.ts, effects.ts,
//   message-widgets.ts.
// No @odoo / @web imports and no DOM access: every helper takes its inputs or an injected
// callback/storage dependency so it replays in plain Node.

import { ClientError } from "./web_pure.js";

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const byteLength = (text) => new TextEncoder().encode(text).byteLength;
const requireObject = (value, label) => {
    if (!isRecord(value)) throw new ClientError("server", `Invalid ${label}.`);
    return value;
};
const requireText = (value, label) => {
    if (typeof value !== "string") throw new ClientError("server", `Invalid ${label}.`);
    return value;
};
const requireArray = (value, label) => {
    if (!Array.isArray(value)) throw new ClientError("server", `Invalid ${label}.`);
    return value;
};
const requireInteger = (value, label) => {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new ClientError("server", `Invalid ${label}.`);
    return value;
};

// =========================================================================================
// chatter-activities.ts
// =========================================================================================

export const ACTIVITY_GROUPS = [
    { state: "overdue", title: "Overdue" },
    { state: "today", title: "Today" },
    { state: "planned", title: "Planned" },
];
export const ACTIVITY_STATES = ["overdue", "today", "planned"];
export const ACTIVITY_UNITS = ["days", "weeks", "months"];
export const ACTIVITY_TYPE_ICONS = { mail: "mail", phone: "phone", calendar_today: "calendar", check: "square-check-big", upload: "files", warning: "bell" };

/** `YYYY-MM-DD` as a local date, or null when it is not one. */
export function parseDay(value) {
    if (typeof value !== "string") return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** The deadline a type proposes: today plus its delay (month ends clamp). */
export function defaultDeadline(type, today) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const count = type?.delayCount ?? 0;
    if (type?.delayUnit === "weeks") date.setDate(date.getDate() + 7 * count);
    else if (type?.delayUnit === "months") {
        const day = date.getDate();
        date.setDate(1);
        date.setMonth(date.getMonth() + count);
        date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
    } else date.setDate(date.getDate() + count);
    return isoDay(date);
}

/** Due date as relative text ("Tomorrow", "In 3 days", "2 days ago") in the given language. */
export function relativeDay(value, today, locale = "en") {
    const day = parseDay(value);
    if (!day) return value;
    const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diff = Math.round((day.getTime() - base.getTime()) / 86_400_000);
    let format;
    try {
        format = new Intl.RelativeTimeFormat(locale.replaceAll("_", "-"), { numeric: "auto" });
    } catch {
        format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
    }
    const rel = format.format(diff, "day");
    return rel.charAt(0).toUpperCase() + rel.slice(1);
}

/** Group activities in the fixed overdue/today/planned order, omitting empty groups. */
export function groupActivities(items) {
    return ACTIVITY_GROUPS.flatMap((group) => {
        const rows = items.filter((item) => item.state === group.state);
        return rows.length ? [{ state: group.state, title: group.title, rows }] : [];
    });
}

/** Validate an activity row state name (server answer). */
export function validateActivityState(value) {
    if (typeof value !== "string" || !ACTIVITY_STATES.includes(value)) {
        throw new ClientError("server", `activity has an unknown state`);
    }
    return value;
}

/** Validate the server delay of an activity type. */
export function validateActivityTypeDelay(delayCount, delayUnit) {
    if (!Number.isSafeInteger(delayCount) || delayCount < 0) throw new ClientError("server", "activity type has no valid delay_count");
    if (typeof delayUnit !== "string" || !ACTIVITY_UNITS.includes(delayUnit)) {
        throw new ClientError("server", `activity type has an unknown delay_unit "${String(delayUnit)}"`);
    }
    return { delayCount, delayUnit };
}

// =========================================================================================
// chatter.ts / chatter-followers.ts pure payload helpers
// =========================================================================================

/** `storePayloadOf` of chatter.ts: text/bytes passthrough, object serialized, missing refused. */
export function chatterStorePayload(raw, what = "answer") {
    if (typeof raw === "string" || raw instanceof Uint8Array) return raw;
    if (isRecord(raw)) return JSON.stringify(raw);
    throw new ClientError("server", `${what} answered no store payload`);
}

/** `payloadGeneration` of chatter.ts: schema generation readable without decoding. */
export function chatterPayloadGeneration(raw) {
    let doc = raw;
    if (typeof raw === "string") {
        try { doc = JSON.parse(raw); } catch { return undefined; }
    }
    return isRecord(doc) && typeof doc["schema"] === "string" ? doc["schema"] : undefined;
}

/** `messageIdsOf` of chatter.ts: sorted ids and older-page flag. */
export function chatterMessageIds(doc, what) {
    const messages = isRecord(doc) ? doc : undefined;
    const ids = messages?.["message_ids"];
    if (!Array.isArray(ids)) throw new ClientError("server", `store_fetch answered no message ids for ${what}`);
    return { ids: [...ids].sort((a, b) => a - b), hasOlder: Boolean(messages?.["has_more_before"]) };
}

/** `topicsOf` finder of chatter.ts: validates the topics array and finds one named topic. */
export function findChatterTopic(res, name) {
    if (!isRecord(res)) throw new ClientError("server", "store_fetch answered no topics list");
    const topics = res["topics"];
    if (!Array.isArray(topics)) throw new ClientError("server", "store_fetch answered no topics list");
    const found = topics.find((topic) => isRecord(topic) && topic["topic"] === name);
    return found;
}

/** chatter-followers.ts `payload`: text/bytes passthrough, anything else JSON (nullish -> `{}`). */
export function followerPayload(raw) {
    return typeof raw === "string" || raw instanceof Uint8Array ? raw : JSON.stringify(raw ?? {});
}

/** chatter-followers.ts `ids`: array of safe integers. */
export function decodeIdList(value, what) {
    if (!Array.isArray(value) || !value.every(Number.isSafeInteger)) {
        throw new ClientError("server", `${what} is not an id list`);
    }
    return value;
}

/** chatter-followers.ts follower count validation. */
export function decodeFollowerCount(raw) {
    const count = Number(raw);
    if (!Number.isSafeInteger(count) || count < 0) {
        throw new ClientError("server", "store_fetch answered an invalid follower count");
    }
    return count;
}

/** chatter-followers.ts: a follower row's effective name fallback. */
export function followerDisplayName(partnerId, names) {
    if (partnerId === null || partnerId === undefined) return "";
    return names instanceof Map ? (names.get(partnerId) ?? `#${partnerId}`) : (names?.[partnerId] ?? `#${partnerId}`);
}

// =========================================================================================
// notification-classes.ts / notifications.ts
// =========================================================================================

/** Bounded addon CSS hooks; never CSS source, markup or an action identity. */
export function notificationClasses(value, owner) {
    const invalid = (reason) => {
        throw new ClientError(owner === "notification" ? "validation" : "server", `Invalid ${owner} className: ${reason}`);
    };
    if (typeof value !== "string") return invalid("expected text");
    if (value.length > 512 || byteLength(value) > 512) return invalid("exceeds 512 UTF-8 bytes");
    const tokens = value.split(" ").filter((token) => token !== "");
    if (tokens.some((token) => !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(token))) {
        return invalid("tokens must match [A-Za-z_][A-Za-z0-9_-]* and be separated by ASCII spaces");
    }
    if (tokens.length > 8) return invalid("expected at most 8 tokens");
    const seen = new Set();
    for (const token of tokens) {
        if (token.length > 64) return invalid("token exceeds 64 bytes");
        if (seen.has(token)) return invalid(`duplicate token '${token}'`);
        seen.add(token);
    }
    return tokens.join(" ");
}

export const NOTIFICATION_LIMITS = { MAX_NOTICES: 32, MAX_BYTES: 65_536, MAX_ACTIONS: 16 };
export const NOTIFICATION_LIMIT_MESSAGE = "Notification limit exceeded: 32 notices or 65536 UTF-8 bytes.";
const NOTIFICATION_KEYS = ["title", "level", "sticky", "className", "delay", "actions", "onClose"];
const NOTIFICATION_LEVELS = ["info", "success", "warning", "danger"];

/** Pure validation of `NotificationService.add` options; returns normalized defaults. */
export function validateNotification(message, options = {}) {
    if (typeof message !== "string") throw new ClientError("validation", "Notification message must be text.");
    if (!isRecord(options)) throw new ClientError("validation", "Notification options must be an object.");
    for (const key of Object.keys(options)) {
        if (!NOTIFICATION_KEYS.includes(key)) throw new ClientError("validation", `Unknown notification option: ${key}.`);
    }
    const { title, sticky = false, delay = 4000, actions = [], onClose } = options;
    const className = Object.hasOwn(options, "className") ? notificationClasses(options.className, "notification") : "";
    const level = options.level === undefined ? "info" : options.level;
    if (typeof title !== "undefined" && typeof title !== "string") {
        throw new ClientError("validation", "Notification title must be text.");
    }
    if (!NOTIFICATION_LEVELS.includes(level)) throw new ClientError("validation", "Invalid notification severity.");
    if (typeof sticky !== "boolean") throw new ClientError("validation", "Notification sticky option must be boolean.");
    if (typeof delay !== "number" || !Number.isFinite(delay) || delay < 0 || delay > 2_147_483_647) {
        throw new ClientError("validation", "Notification delay must be a finite number from 0 to 2147483647.");
    }
    if (onClose !== undefined && typeof onClose !== "function") {
        throw new ClientError("validation", "Notification close callback must be a function.");
    }
    if (!Array.isArray(actions) || actions.length > NOTIFICATION_LIMITS.MAX_ACTIONS) {
        throw new ClientError("validation", "Notification actions must be an array of at most 16 controls.");
    }
    for (const action of actions) {
        if (action === null || typeof action !== "object" || typeof action.label !== "string" || typeof action.run !== "function") {
            throw new ClientError("validation", "Notification action requires a text label and callback.");
        }
        if (Object.keys(action).some((key) => key !== "label" && key !== "run")) {
            throw new ClientError("validation", "Unknown notification action option.");
        }
    }
    return { message, title, level, sticky, delay, className, actions, onClose };
}

/** Bytes the notification content claims against the store limit. */
export function notificationSize(notification) {
    const content = [
        notification.message,
        notification.title ?? "",
        notification.className,
        ...notification.actions.map((action) => action.label),
    ];
    if (content.some((value) => value.length > NOTIFICATION_LIMITS.MAX_BYTES)) return NOTIFICATION_LIMITS.MAX_BYTES + 1;
    return content.reduce((sum, value) => sum + byteLength(value), 0);
}

/** Whether a new notification fits the entry and byte bounds (replacing the same message frees its bytes). */
export function notificationFits(entries, bytes, message, size) {
    const exists = entries.has(message);
    const replacing = exists ? (entries.get(message)?.bytes ?? 0) : 0;
    return entries.size + (exists ? 0 : 1) <= NOTIFICATION_LIMITS.MAX_NOTICES
        && bytes - replacing + size <= NOTIFICATION_LIMITS.MAX_BYTES;
}

// =========================================================================================
// dialog-service.ts
// =========================================================================================

const DIALOG_TEXT_BYTES = 8192;

/** Shared admission for trusted-code message declarations. */
export function plainMessageObject(value) {
    return value !== null && typeof value === "object"
        && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function messageOptions(value, keys, label) {
    if (!plainMessageObject(value)) throw new ClientError("validation", `${label} options must be a plain object.`);
    for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== "string" || !keys.includes(key)) {
            throw new ClientError("validation", `Unknown ${label.toLowerCase()} option: ${String(key)}.`);
        }
    }
}

export function messageSignal(value) {
    if (value !== undefined && !(typeof AbortSignal !== "undefined" && value instanceof AbortSignal)) {
        throw new ClientError("validation", "Dialog signal must be an AbortSignal.");
    }
}

function dialogCallbacks(options, keys) {
    for (const key of keys) {
        if (options[key] !== undefined && typeof options[key] !== "function") {
            throw new ClientError("validation", `Dialog ${key} must be a function.`);
        }
    }
}

export function boundedDialogText(value, name) {
    if (typeof value !== "string" || byteLength(value) > DIALOG_TEXT_BYTES) {
        throw new ClientError("validation", `Dialog ${name} must be text of at most 8192 bytes.`);
    }
    return value;
}

/** Pure admission of `DialogService.open` options. */
export function validateDialogOptions(options) {
    messageOptions(options, ["title", "body", "size", "header", "footer", "dismiss", "signal", "onClose"], "Dialog");
    dialogCallbacks(options, ["dismiss", "onClose"]);
    messageSignal(options.signal);
    if (options.header !== undefined && typeof options.header !== "boolean") {
        throw new ClientError("validation", "Dialog header must be a boolean.");
    }
    if (options.footer !== undefined && !(typeof options.footer === "object" && options.footer !== null)) {
        throw new ClientError("validation", "Dialog footer must be a trusted element.");
    }
    if (options.title !== undefined) boundedDialogText(options.title, "title");
    if (typeof options.body === "string") boundedDialogText(options.body, "body");
    else if (!(typeof options.body === "object" && options.body !== null)) {
        throw new ClientError("validation", "Dialog body must be text or a trusted element.");
    }
    const size = options.size === undefined ? "md" : options.size;
    if (!["sm", "md", "lg", "xl"].includes(size)) throw new ClientError("validation", "Unknown dialog size.");
    return {
        title: options.title, body: options.body, size, header: options.header,
        footer: options.footer, dismiss: options.dismiss, signal: options.signal, onClose: options.onClose,
    };
}

/** Pure admission of `ConfirmationOptions`. */
export function validateConfirmationOptions(options) {
    messageOptions(options, ["title", "message", "confirm", "cancel", "dismiss", "confirmLabel", "cancelLabel", "contentClass", "destructive", "signal"], "Confirmation");
    dialogCallbacks(options, ["confirm", "cancel", "dismiss"]);
    messageSignal(options.signal);
    for (const key of ["title", "confirmLabel", "cancelLabel"]) {
        if (options[key] !== undefined) boundedDialogText(options[key], key);
    }
    boundedDialogText(options.message, "message");
    if (options.destructive !== undefined && typeof options.destructive !== "boolean") {
        throw new ClientError("validation", "Dialog destructive must be a boolean.");
    }
    if (options.contentClass !== undefined
        && (typeof options.contentClass !== "string" || !/^[a-zA-Z0-9_ -]{1,256}$/.test(options.contentClass))) {
        throw new ClientError("validation", "Invalid dialog content class.");
    }
    return { ...options };
}

/** Labels, title and ranks of a confirmation/alert dialog. */
export function confirmationChrome(options, alert = false) {
    return {
        title: options.title ?? (alert ? "Notice" : "Confirm"),
        confirmLabel: options.confirmLabel ?? "OK",
        cancelLabel: options.cancelLabel ?? "Cancel",
        showCancel: !alert || !!options.cancel,
        confirmRank: options.destructive ? "danger" : "primary",
        size: "sm",
    };
}

// =========================================================================================
// failure-owner.ts, login-return.ts, login.ts
// =========================================================================================

export function deliverFailure(owner, error, defer = (fn) => setTimeout(fn, 0)) {
    if (owner?.report) { owner.report(error); return "reported"; }
    defer(() => { throw error instanceof Error ? error : new Error(String(error)); });
    return "deferred";
}

export function reportFailure(promise, owner, defer) {
    return promise.catch((error) => { deliverFailure(owner, error, defer); });
}

export function launch(owner, job) {
    if (owner?.run) owner.run(async () => { await job(); });
    else reportFailure(job(), owner);
}

const LOGIN = "/web/login";
const RETURN_PATH_BYTES = 2048;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function strictDecode(value) {
    if (/%(?![0-9a-fA-F]{2})/.test(value)) return null;
    try { return decodeURIComponent(value); } catch { return null; }
}

/** Return path for the session-expired sign-in link (T-SHELL.8); null when refused. */
export function localReturnPath(value) {
    if (!value || new TextEncoder().encode(value).length > RETURN_PATH_BYTES) return null;
    if (CONTROL.test(value) || value.includes("\\") || value.includes(" ") || value.includes("#")) return null;
    if (!value.startsWith("/") || value.startsWith("//")) return null;
    const decoded = strictDecode(value);
    if (decoded === null || decoded.startsWith("//") || CONTROL.test(decoded) || decoded.includes("\\")) return null;
    if (value.toLowerCase().includes("%2f%2f")) return null;
    const path = decoded.split("?", 1)[0];
    if (path.split("/").some((segment) => segment === "." || segment === "..")) return null;
    if (new URL(value, "https://app.invalid").pathname.startsWith("//")) return null;
    return value;
}

export function loginReturnUrl(location) {
    const target = localReturnPath(location.pathname + location.search);
    return target === null ? LOGIN : `${LOGIN}?${new URLSearchParams({ redirect: target })}`;
}

export function guardSubmitDecision(busy) {
    return busy ? "cancel" : "submit";
}

export function submitBusyView(busy) {
    return { busy, ariaBusy: String(busy), text: busy ? "Signing in…" : "Sign in" };
}

export function passwordRevealState(currentType) {
    const reveal = currentType === "password";
    return { type: reveal ? "text" : "password", text: reveal ? "Hide" : "Show", pressed: String(reveal) };
}

export function capsLockHintHidden(modifierOn) {
    return !modifierOn;
}

// =========================================================================================
// theme.ts / theme-manager.ts
// =========================================================================================

export const ACTIVE_THEME_SETTING_KEY = "web.active_theme";
const THEME_ID_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function parseThemeEntry(raw) {
    const invalid = () => new ClientError("server", "Invalid database appearance declaration.");
    const item = requireObject(raw, "theme entry");
    const id = item["id"], addon = item["addon"], name = item["name"], description = item["description"];
    const stylesheet = item["stylesheet"], shell = item["shell"], state = item["state"];
    const builtin = item["builtin"], rawColors = item["preview_colors"];
    if (typeof id !== "string" || (id !== "default" && !THEME_ID_PATTERN.test(id))) throw invalid();
    if (typeof addon !== "string" || !/^[a-z][a-z0-9_]*$/.test(addon)) throw invalid();
    if (typeof name !== "string" || !name.trim() || typeof description !== "string") throw invalid();
    if (stylesheet !== null && (typeof stylesheet !== "string" || !stylesheet.startsWith(`/${addon}/static/`) || !stylesheet.endsWith(".css"))) {
        throw invalid();
    }
    if (shell !== "topbar" && shell !== "office_sidebar") throw invalid();
    if (state !== "active" && state !== "installed" && state !== "available") throw invalid();
    if (typeof builtin !== "boolean") throw invalid();
    if (!Array.isArray(rawColors) || rawColors.length !== 3 || rawColors.some((color) => typeof color !== "string" || !HEX_COLOR_PATTERN.test(color))) {
        throw invalid();
    }
    return { id, addon, name, description, stylesheet, shell, preview_colors: [rawColors[0], rawColors[1], rawColors[2]], state, builtin };
}

export function parseThemeCatalog(raw, expectedRegistry) {
    const response = requireObject(raw, "theme catalog");
    if (response["wire_major"] !== 1) throw new ClientError("unsupported", "Unsupported appearance response.");
    const registryVersion = requireText(response["registry_version"], "theme registry version");
    if (expectedRegistry !== undefined && registryVersion !== expectedRegistry) {
        throw new ClientError("unsupported", "Settings changed. Reload the application.");
    }
    const activeTheme = response["active_theme"];
    if (typeof activeTheme !== "string" || (activeTheme !== "default" && !THEME_ID_PATTERN.test(activeTheme))) {
        throw new ClientError("server", "Invalid database appearance setting.");
    }
    const revision = requireText(response["revision"], "theme settings revision");
    const canManage = response["can_manage"];
    if (typeof canManage !== "boolean") throw new ClientError("server", "Invalid database appearance declaration.");
    const themes = requireArray(response["themes"], "theme list").map(parseThemeEntry);
    const seen = new Set();
    for (const theme of themes) {
        if (seen.has(theme.id)) throw new ClientError("server", "Invalid database appearance declaration.");
        seen.add(theme.id);
    }
    const activeEntries = themes.filter((theme) => theme.state === "active");
    if (activeEntries.length > 1) {
        throw new ClientError("server", "More than one database appearance is selected. Choose one in Settings.");
    }
    const activeEntry = activeEntries[0];
    if (!activeEntry || activeEntry.id !== activeTheme) {
        throw new ClientError("server", "Invalid database appearance setting.");
    }
    return { wire_major: 1, registry_version: registryVersion, active_theme: activeTheme, revision, can_manage: canManage, themes };
}

export function validateColorScheme(value) {
    if (value !== "system" && value !== false && value !== "light" && value !== "dark") {
        throw new ClientError("server", "Invalid colour scheme.");
    }
    return value;
}

export function themeStateLabel(state) {
    return state === "active" ? "Active" : state === "installed" ? "Installed" : "Available";
}

export function themeShellLabel(shell) {
    return shell === "office_sidebar" ? "Sidebar layout" : "Top-bar layout";
}

export function themeCardSearchText(theme) {
    return `theme themes appearance ${theme.id} ${theme.addon} ${themeShellLabel(theme.shell)} ${themeStateLabel(theme.state)}`;
}

export function themeAction(theme, canManage) {
    if (theme.state === "active") return "active";
    if (canManage && theme.state === "installed") return "activate";
    if (canManage && theme.state === "available") return "install";
    return "readonly";
}

export function themeCatalogSummary(catalog) {
    const installedCount = catalog.themes.filter((item) => item.state === "active" || item.state === "installed").length;
    const availableCount = catalog.themes.filter((item) => item.state === "available").length;
    const activeEntry = catalog.themes.find((item) => item.state === "active");
    return { activeTheme: catalog.active_theme, activeName: activeEntry?.name ?? catalog.active_theme, installedCount, availableCount, canManage: catalog.can_manage };
}

// =========================================================================================
// translate.ts / translation-catalog.ts
// =========================================================================================

export const TRANSLATION_LANGUAGE = /^[a-z]{2,3}(?:_[A-Za-z0-9]{2,8}){0,2}(?:@[a-zA-Z]{2,16})?$/;
const PLACEHOLDER = /\{([a-z_][a-z0-9_]*)\}/g;
const MAX_TRANSLATION_TEXT = 4096;

export function placeholdersOf(text) {
    return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1]))].sort();
}

export function validateTranslationLanguage(lang) {
    if (typeof lang !== "string" || !TRANSLATION_LANGUAGE.test(lang)) {
        throw new Error(`Invalid translation language: ${JSON.stringify(lang)?.slice(0, 64)}.`);
    }
    return lang;
}

/** Map an ERP language code to a BCP 47 tag for the document and Intl formatters. */
export function languageTag(code) {
    const [base, modifier] = code.split("@");
    const pieces = base.split("_");
    if (modifier) {
        const script = modifier.toLowerCase();
        if (script === "latin" || script === "cyrl") pieces.splice(1, 0, script === "latin" ? "Latn" : "Cyrl");
    }
    return pieces.join("-");
}

/** Direction inferred from the locale's maximized script (RTL scripts). */
export function inferTextDirection(code) {
    const tag = new Intl.Locale(languageTag(code));
    return /^(Arab|Hebr|Syrc|Thaa|Nkoo|Adlm|Rohg)$/u.test(tag.maximize().script ?? "") ? "rtl" : "ltr";
}

/** Pure translation registry mirroring registerTranslations/setClientLanguage/t. */
export class TranslationRuntime {
    constructor(language = "en_US") {
        this.catalogs = new Map();
        this.language = language;
    }
    registerTranslations(lang, catalog) {
        const target = validateTranslationLanguage(lang);
        if (catalog === null || typeof catalog !== "object" || Array.isArray(catalog) || Object.getPrototypeOf(catalog) !== Object.prototype) {
            throw new Error(`The ${target} translation catalog must be an object of English texts to translations.`);
        }
        const known = this.catalogs.get(target);
        const accepted = [];
        for (const [source, translated] of Object.entries(catalog)) {
            if (!source || source.length > MAX_TRANSLATION_TEXT) {
                throw new Error(`The ${target} translation catalog has an empty or overlong source text.`);
            }
            if (typeof translated !== "string" || !translated || translated.length > MAX_TRANSLATION_TEXT) {
                throw new Error(`The ${target} translation of "${source.slice(0, 80)}" must be a non-empty text.`);
            }
            if (placeholdersOf(source).join() !== placeholdersOf(translated).join()) {
                throw new Error(`The ${target} translation of "${source.slice(0, 80)}" must keep the placeholders ${placeholdersOf(source).map((name) => `{${name}}`).join(", ") || "(none)"}.`);
            }
            const previous = known?.get(source);
            if (previous !== undefined && previous !== translated) {
                throw new Error(`"${source.slice(0, 80)}" already has another ${target} translation.`);
            }
            accepted.push([source, translated]);
        }
        const entries = known ?? new Map();
        for (const [source, translated] of accepted) entries.set(source, translated);
        this.catalogs.set(target, entries);
    }
    setLanguage(lang, direction) {
        const code = validateTranslationLanguage(lang);
        if (direction !== undefined && direction !== "ltr" && direction !== "rtl") throw new Error("Invalid language direction.");
        this.language = code;
        return { lang: new Intl.Locale(languageTag(code)).toString(), dir: direction ?? inferTextDirection(code) };
    }
    t(source, values = {}) {
        const base = this.language.split(/[_@]/)[0];
        const text = this.catalogs.get(this.language)?.get(source) ?? this.catalogs.get(base)?.get(source) ?? source;
        return text.replace(PLACEHOLDER, (_whole, name) => {
            if (!Object.hasOwn(values, name)) throw new Error(`The text "${source.slice(0, 80)}" needs a value for {${name}}.`);
            return String(values[name]);
        });
    }
    reset() {
        this.catalogs.clear();
        this.language = "en_US";
    }
}

// =========================================================================================
// identity-provider.ts
// =========================================================================================

export const PROVIDER_ENDPOINT = "/web/session/external/provider";
export const PROVIDER_KEY_STATES = {
    ready: "Ready", not_loaded: "Waiting for the first sign-in", refresh_failed: "Last refresh failed", expired: "Keys expired",
};
export const PROVIDER_CALLBACK_PATH = "/web/login/external/callback";

/** Pure status/rows derivation of the identity provider page. */
export function providerStatus(data) {
    const info = requireObject(data, "provider status");
    const enabled = info["enabled"] === true;
    const configured = info["configured"] === true;
    const neutralized = info["neutralized"] === true;
    const state = neutralized ? "Neutralized" : !configured ? "Not configured" : enabled ? "Enabled" : "Disabled";
    const rows = [];
    if (configured) {
        const keys = requireObject(info["keys"], "signing keys");
        rows.push(
            ["Provider", requireText(info["label"], "provider")],
            ["Issuer", requireText(info["issuer"], "issuer")],
            ["Redirect URI", requireText(info["callback_url"], "redirect URI")],
            ["Signing keys", keys["mode"] === "file" ? "Operator file" : "HTTPS key set"],
            ["Verification status", PROVIDER_KEY_STATES[requireText(keys["status"], "key status")] ?? "Unknown"],
            ["Cached signing keys", String(requireInteger(keys["key_count"], "key count"))],
        );
        if (keys["mode"] === "remote") {
            const stamp = (raw) => raw == null ? "—" : String(requireInteger(raw, "refresh time") * 1000);
            rows.push(["Last refresh attempt", stamp(keys["last_attempt_unix"])], ["Last successful refresh", stamp(keys["last_success_unix"])]);
        }
    }
    return { state, trusted: configured && enabled && !neutralized, configured, enabled, neutralized, rows };
}

// =========================================================================================
// password-flow.ts
// =========================================================================================

export const IDENTITY_MODEL = "res.users.identitycheck";
export const IDENTITY_METHOD = "run_check";
export const passwordModels = new Set(["res.users.identitycheck", "change.password.own", "change.password.wizard", "change.password.user"]);
const PASSWORD_SUBMISSIONS = new Map([
    ["res.users.identitycheck/run_check", "confirm_identity"],
    ["change.password.own/change_password", "change_own"],
    ["change.password.wizard/change_password_button", "reset_users"],
]);
const PASSWORD_RESUBMITTED = new Set([
    "res.users/action_change_password_wizard",
    "res.users/preference_change_password",
    "change.password.own/change_password",
    "change.password.wizard/change_password_button",
]);

export function passwordSubmission(model, method) {
    return PASSWORD_SUBMISSIONS.get(`${model}/${method}`);
}

export function passwordResubmitted(model, method) {
    return PASSWORD_RESUBMITTED.has(`${model}/${method}`);
}

function passwordSecret(value, label) {
    if (value === undefined || value === null || value === false) return "";
    if (typeof value !== "string") throw new ClientError("validation", `${label} must be text.`);
    return value;
}

function passwordWizardId(id) {
    if (id === undefined) {
        throw new ClientError("validation", "The password form was not opened by the server; close it and open it again.");
    }
    return id;
}

function resetLine(line) {
    if (typeof line === "number") return { line_id: line, new_passwd: "" };
    const values = line;
    const id = values?.["id"];
    if (typeof id !== "number") {
        throw new ClientError("validation", "Selected users are added by the server; close the wizard and open it again.");
    }
    return { line_id: id, new_passwd: passwordSecret(values["new_passwd"], "New password") };
}

/** The operation parameters of `kind`: secrets from typed values, never stored. */
export function passwordArguments(kind, values, id, context) {
    switch (kind) {
        case "confirm_identity":
            return { password: passwordSecret(values["password"], "Password"), context };
        case "change_own":
            return {
                ids: [passwordWizardId(id)],
                new_password: passwordSecret(values["new_password"], "New password"),
                confirm_password: passwordSecret(values["confirm_password"], "Confirm password"),
                context,
            };
        case "reset_users": {
            const lines = values["user_ids"];
            if (!Array.isArray(lines)) throw new ClientError("validation", "The reset wizard holds no selected users.");
            return { ids: [passwordWizardId(id)], changes: lines.map(resetLine), context };
        }
        default:
            return undefined;
    }
}

// =========================================================================================
// vault.ts
// =========================================================================================

export const VAULT_ACTIONS = {
    open: "Unlock for this session",
    lock: "Lock this session",
    redeem: "Accept an invitation",
    invite: "Invite a member",
    revoke: "Revoke a member",
    recover: "Use a recovery code",
    rotate: "Rotate the vault key",
    found: "Found the vault and seal existing fields",
};

export function vaultActions(active, steward) {
    const options = active ? ["open", "lock", "redeem"] : [];
    if (steward) options.push(...(active ? ["invite", "revoke", "recover", "rotate"] : ["found"]));
    return options;
}

export function vaultFieldPlan(action) {
    const fields = [];
    if (action === "invite" || action === "revoke") fields.push({ name: "target", label: "Member user ID", type: "number" });
    if (action === "recover" || action === "redeem") {
        fields.push({ name: "code", label: action === "recover" ? "Recovery code" : "Invitation code", type: "password" });
    }
    if (["open", "found", "redeem", "recover", "rotate"].includes(action)) {
        fields.push({
            name: "passphrase",
            label: action === "open" ? "Vault passphrase" : "New vault passphrase (at least 12 bytes)",
            type: "password",
        });
    }
    return fields;
}

export function vaultActionNote(action, optionCount) {
    let note = "";
    if (action === "rotate") note = "Rotation queues a reseal job. Keep this session open until the job finishes, then unlock with your new passphrase.";
    if (action === "revoke") note = "Revocation closes this member’s vault sessions and cancels their outstanding job tickets.";
    if (!optionCount) note = "A steward must found the vault before it can be opened.";
    return note;
}

export function vaultReceiptSummary(receipt) {
    const data = requireObject(receipt, "vault receipt");
    if (data["ok"] !== true) return { ok: false, status: "Unable to confirm the vault operation.", lines: [] };
    const lines = [];
    if (data["job_id"]) lines.push(`Rotation job: ${data["job_id"]} (target epoch ${data["epoch"]})`);
    if (data["code"]) lines.push(`Invitation code: ${data["code"]}`);
    if (data["recovery_code"]) lines.push(`Recovery code: ${data["recovery_code"]}`);
    if (Array.isArray(data["invitations"])) {
        for (const invitation of data["invitations"]) {
            if (isRecord(invitation)) lines.push(`User ${invitation["user"]}: ${invitation["code"]}`);
        }
    }
    const status = lines.length
        ? data["job_id"]
            ? "The rotation is queued. Any codes below appear once and take effect when the job commits. Keep the recovery code offline and hand each invitation to its recipient."
            : "These codes appear once. Keep the recovery code offline and deliver each invitation privately."
        : "";
    return { ok: true, lines, status };
}

// =========================================================================================
// technical-sessions.ts, status-page.ts, effects.ts, message-widgets.ts
// =========================================================================================

/** Browser family from a user agent string (technical sessions table). */
export function browserFamily(agent) {
    if (!agent) return "Unavailable";
    const raw = requireText(agent, "browser");
    const match = /(?:Edg(?:e|A|iOS)?|OPR)\/[\d.]+/.exec(raw)
        ?? /(?:Firefox|FxiOS|Chromium|Chrome|CriOS|Safari)\/[\d.]+/.exec(raw);
    if (!match) return raw;
    const family = match[0].split("/")[0];
    if (family.startsWith("Edg")) return "Edge";
    return ({ OPR: "Opera", FxiOS: "Firefox", CriOS: "Chrome" })[family] ?? family;
}

export function deviceTrust(trusted) {
    if (typeof trusted !== "boolean") {
        throw new ClientError("server", "Browser session is missing its trusted-device status.");
    }
    return trusted ? "Trusted" : "Untrusted";
}

export function sessionPageLabel(previousCount, count) {
    return `Page ${previousCount + 1} · ${count} ${count === 1 ? "session" : "sessions"}`;
}

export function technicalAttachmentInfo(model, values) {
    const id = values?.["id"];
    if (model === "ir.attachment" && values?.["type"] === "binary"
        && typeof id === "number" && Number.isSafeInteger(id) && id > 0) {
        return { href: `/web/content/${id}?download=true`, download: "" };
    }
    return null;
}

export function expiredSessionTexts(lostEdits) {
    return {
        title: "Session expired",
        description: "Your session has expired. Sign in again.",
        signIn: "Sign in",
        warning: lostEdits ? "Unsaved changes on this page were lost. Sign in, then enter them again." : undefined,
    };
}

export function bootFailureTexts() {
    return { title: "Unable to load the application", action: "Go to home", href: "/web" };
}

export const MAX_ACTIVE_EFFECTS = 8;
export const MAX_EFFECT_BYTES = 8192;

export function validateEffectRegistration(effect) {
    if (typeof effect !== "function") throw new ClientError("validation", "Effect registration requires a callback.");
    return effect;
}

/** EffectService.show option admission. */
export function validateEffectOptions(options) {
    if (!isRecord(options) || typeof options.message !== "string" || typeof options.enabled !== "boolean"
        || Object.keys(options).some((name) => name !== "message" && name !== "enabled")) {
        throw new ClientError("validation", "Effect options require text message and boolean enabled.");
    }
    if (options.message.length > MAX_EFFECT_BYTES || byteLength(options.message) > MAX_EFFECT_BYTES) {
        throw new ClientError("validation", "Effect message exceeds 8192 UTF-8 bytes.");
    }
    return { message: options.message, enabled: options.enabled };
}

/** Disabled effects fall back to a success notification; enabled ones respect the active limit. */
export function effectShowPlan(options, activeCount) {
    const normalized = validateEffectOptions(options);
    if (!normalized.enabled) return { kind: "notification", level: "success", message: normalized.message };
    if (activeCount >= MAX_ACTIVE_EFFECTS) throw new ClientError("validation", "Active effect limit exceeded: 8.");
    return { kind: "effect", message: normalized.message };
}

const RIBBON_LEVELS = ["info", "success", "warning", "danger"];

/** Ribbon display admission (message-widgets.ts `renderRibbon`). */
export function validateRibbonProps(props) {
    if (!isRecord(props) || Object.keys(props).some((key) => !["text", "tooltip", "background", "backgroundClass"].includes(key))) {
        throw new ClientError("validation", "Invalid ribbon declaration.");
    }
    const bounded = (value, label, bytes) => {
        if (typeof value !== "string" || byteLength(value) > bytes) {
            throw new ClientError("validation", `${label} must be a string of at most ${bytes} bytes.`);
        }
    };
    bounded(props.text, "Ribbon text", 4096);
    if (props.tooltip !== undefined) bounded(props.tooltip, "Ribbon tooltip", 4096);
    if (props.background !== undefined && !RIBBON_LEVELS.includes(props.background)) {
        throw new ClientError("validation", "Invalid ribbon background.");
    }
    if (props.backgroundClass !== undefined
        && (typeof props.backgroundClass !== "string" || !RIBBON_LEVELS.map((level) => `bg-${level}`).includes(props.backgroundClass))) {
        throw new ClientError("validation", `Unsupported ribbon background class: ${String(props.backgroundClass)}.`);
    }
    if (props.background !== undefined && props.backgroundClass !== undefined && props.backgroundClass !== `bg-${props.background}`) {
        throw new ClientError("validation", "Ribbon background and background class disagree.");
    }
    const level = props.background ?? (props.backgroundClass === undefined ? "info" : props.backgroundClass.slice(3));
    return {
        text: props.text, tooltip: props.tooltip, background: props.background,
        backgroundClass: props.backgroundClass, level, compact: Array.from(props.text).length > 20,
    };
}

export const NOTIFICATION_PERMISSIONS = ["denied", "granted", "default", "unsupported"];

/** Notification permission alert admission. */
export function validateNotificationPermissionProps(props) {
    if (!isRecord(props) || Object.keys(props).some((key) => !["permission", "open"].includes(key))) {
        throw new ClientError("validation", "Invalid notification permission declaration.");
    }
    if (!NOTIFICATION_PERMISSIONS.includes(props.permission)) {
        throw new ClientError("validation", "Invalid notification permission state.");
    }
    if (typeof props.open !== "function") {
        throw new ClientError("validation", "Notification permission guidance requires an open callback.");
    }
    return { permission: props.permission, open: props.open, hidden: props.permission !== "denied" };
}
