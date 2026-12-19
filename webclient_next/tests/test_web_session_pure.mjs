// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the session, realtime, dialog and preference pure helpers.
import {
    ACTIVITY_GROUPS, ACTIVITY_STATES, ACTIVITY_UNITS, ACTIVITY_TYPE_ICONS,
    parseDay, defaultDeadline, relativeDay, groupActivities,
    validateActivityState, validateActivityTypeDelay,
    chatterStorePayload, chatterPayloadGeneration, chatterMessageIds, findChatterTopic,
    followerPayload, decodeIdList, decodeFollowerCount, followerDisplayName,
    notificationClasses, NOTIFICATION_LIMITS, NOTIFICATION_LIMIT_MESSAGE,
    validateNotification, notificationSize, notificationFits,
    plainMessageObject, messageOptions, messageSignal, boundedDialogText,
    validateDialogOptions, validateConfirmationOptions, confirmationChrome,
    deliverFailure, reportFailure, launch,
    localReturnPath, loginReturnUrl, guardSubmitDecision, submitBusyView,
    passwordRevealState, capsLockHintHidden,
    ACTIVE_THEME_SETTING_KEY, parseThemeEntry, parseThemeCatalog, validateColorScheme,
    themeStateLabel, themeShellLabel, themeCardSearchText, themeAction, themeCatalogSummary,
    TRANSLATION_LANGUAGE, placeholdersOf, validateTranslationLanguage, languageTag,
    inferTextDirection, TranslationRuntime,
    PROVIDER_ENDPOINT, PROVIDER_KEY_STATES, PROVIDER_CALLBACK_PATH, providerStatus,
    IDENTITY_MODEL, IDENTITY_METHOD, passwordModels, passwordSubmission,
    passwordResubmitted, passwordArguments,
    VAULT_ACTIONS, vaultActions, vaultFieldPlan, vaultActionNote, vaultReceiptSummary,
    browserFamily, deviceTrust, sessionPageLabel, technicalAttachmentInfo,
    expiredSessionTexts, bootFailureTexts,
    MAX_ACTIVE_EFFECTS, MAX_EFFECT_BYTES, validateEffectRegistration, validateEffectOptions,
    effectShowPlan, validateRibbonProps, NOTIFICATION_PERMISSIONS,
    validateNotificationPermissionProps,
} from "../static/src/js/web_session_pure.js";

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

// ---- chatter activities ------------------------------------------------------------------
const today = new Date(2026, 0, 15, 12, 0, 0);
check("activity groups constant", ACTIVITY_GROUPS.map((g) => g.state), ["overdue", "today", "planned"]);
check("activity states constant", ACTIVITY_STATES, ["overdue", "today", "planned"]);
check("activity units constant", ACTIVITY_UNITS, ["days", "weeks", "months"]);
check("activity type icon map", ACTIVITY_TYPE_ICONS, { mail: "mail", phone: "phone", calendar_today: "calendar", check: "square-check-big", upload: "files", warning: "bell" });
const parsedDay = parseDay("2026-01-15");
check("parseDay date parts", [parsedDay.getFullYear(), parsedDay.getMonth(), parsedDay.getDate()], [2026, 0, 15]);
check("parseDay timestamp suffix", parseDay("2026-01-15T10:20:30").getHours(), 0);
check("parseDay invalid", parseDay("not-a-day"), null);
check("parseDay non string", parseDay(20260115), null);
check("defaultDeadline days", defaultDeadline({ delayCount: 3, delayUnit: "days" }, today), "2026-01-18");
check("defaultDeadline weeks", defaultDeadline({ delayCount: 2, delayUnit: "weeks" }, today), "2026-01-29");
check("defaultDeadline months clamps month end", defaultDeadline({ delayCount: 1, delayUnit: "months" }, new Date(2026, 0, 31)), "2026-02-28");
check("defaultDeadline months ordinary", defaultDeadline({ delayCount: 1, delayUnit: "months" }, today), "2026-02-15");
check("defaultDeadline missing type", defaultDeadline(undefined, today), "2026-01-15");
check("relativeDay tomorrow", relativeDay("2026-01-16", today), "Tomorrow");
check("relativeDay future", relativeDay("2026-01-18", today), "In 3 days");
check("relativeDay past", relativeDay("2026-01-13", today), "2 days ago");
check("relativeDay today", relativeDay("2026-01-15", today), "Today");
check("relativeDay invalid passthrough", relativeDay("bad-date", today), "bad-date");
check("relativeDay unknown locale fallback", relativeDay("2026-01-16", today, "bad!locale"), "Tomorrow");
const activityRows = [
    { id: 1, state: "planned", subject: "Plan" },
    { id: 2, state: "overdue", subject: "Late" },
    { id: 3, state: "today", subject: "Now" },
    { id: 4, state: "overdue", subject: "Later" },
];
const groupedActivities = groupActivities(activityRows);
check("groupActivities order", groupedActivities.map((g) => g.state), ["overdue", "today", "planned"]);
check("groupActivities titles", groupedActivities.map((g) => g.title), ["Overdue", "Today", "Planned"]);
check("groupActivities rows", groupedActivities[0].rows.map((r) => r.id), [2, 4]);
check("groupActivities omits empty", groupActivities([activityRows[1]]).map((g) => g.state), ["overdue"]);
check("validateActivityState accepted", validateActivityState("planned"), "planned");
throws("validateActivityState unknown", () => validateActivityState("late"), "server", "activity has an unknown state");
throws("validateActivityState non text", () => validateActivityState(1), "server", "activity has an unknown state");
check("validateActivityTypeDelay accepted", validateActivityTypeDelay(4, "months"), { delayCount: 4, delayUnit: "months" });
throws("validateActivityTypeDelay negative", () => validateActivityTypeDelay(-1, "days"), "server", "activity type has no valid delay_count");
throws("validateActivityTypeDelay fraction", () => validateActivityTypeDelay(1.5, "days"), "server", "activity type has no valid delay_count");
throws("validateActivityTypeDelay unit", () => validateActivityTypeDelay(1, "years"), "server", 'activity type has an unknown delay_unit "years"');
throws("validateActivityTypeDelay non text unit", () => validateActivityTypeDelay(1, undefined), "server", 'activity type has an unknown delay_unit "undefined"');

// ---- chatter payloads and followers ------------------------------------------------------
check("chatterStorePayload text passthrough", chatterStorePayload("plain"), "plain");
const storeBytes = new Uint8Array([1, 2, 3]);
check("chatterStorePayload bytes passthrough", chatterStorePayload(storeBytes) === storeBytes, true);
check("chatterStorePayload object serialized", chatterStorePayload({ schema: "v1", records: [] }), '{"schema":"v1","records":[]}');
throws("chatterStorePayload missing", () => chatterStorePayload(null, "store_fetch"), "server", "store_fetch answered no store payload");
throws("chatterStorePayload array refused", () => chatterStorePayload([]), "server", "answer answered no store payload");
check("chatterPayloadGeneration text json", chatterPayloadGeneration('{"schema":"gen-7"}'), "gen-7");
check("chatterPayloadGeneration object", chatterPayloadGeneration({ schema: "gen-8" }), "gen-8");
check("chatterPayloadGeneration bad json", chatterPayloadGeneration("{"), undefined);
check("chatterPayloadGeneration non text schema", chatterPayloadGeneration({ schema: 4 }), undefined);
check("chatterMessageIds sorted older flag", chatterMessageIds({ message_ids: [9, 2, 5], has_more_before: true }, "thread"), { ids: [2, 5, 9], hasOlder: true });
check("chatterMessageIds default older false", chatterMessageIds({ message_ids: [1] }, "thread"), { ids: [1], hasOlder: false });
throws("chatterMessageIds missing", () => chatterMessageIds({}, "the older messages"), "server", "store_fetch answered no message ids for the older messages");
const topicsRes = { topics: [{ topic: "thread", data: { message_ids: [1] } }, { topic: "schema", data: {} }, null] };
check("findChatterTopic found", findChatterTopic(topicsRes, "schema"), { topic: "schema", data: {} });
check("findChatterTopic missing returns undefined", findChatterTopic(topicsRes, "other"), undefined);
throws("findChatterTopic non object answer", () => findChatterTopic(null, "x"), "server", "store_fetch answered no topics list");
throws("findChatterTopic missing list", () => findChatterTopic({ topics: null }, "x"), "server", "store_fetch answered no topics list");
check("followerPayload text passthrough", followerPayload("raw"), "raw");
check("followerPayload null default", followerPayload(undefined), "{}");
check("followerPayload object", followerPayload({ a: 1 }), '{"a":1}');
const followerBytes = new Uint8Array([4]);
check("followerPayload bytes passthrough", followerPayload(followerBytes) === followerBytes, true);
check("decodeIdList accepted", decodeIdList([3, 4], "follower_ids"), [3, 4]);
throws("decodeIdList non list", () => decodeIdList("3", "follower_ids"), "server", "follower_ids is not an id list");
throws("decodeIdList bad entry", () => decodeIdList([3, "4"], "follower_ids"), "server", "follower_ids is not an id list");
check("decodeFollowerCount numeric text", decodeFollowerCount("12"), 12);
check("decodeFollowerCount zero", decodeFollowerCount(0), 0);
throws("decodeFollowerCount negative", () => decodeFollowerCount(-2), "server", "store_fetch answered an invalid follower count");
throws("decodeFollowerCount fraction", () => decodeFollowerCount("1.5"), "server", "store_fetch answered an invalid follower count");
throws("decodeFollowerCount text", () => decodeFollowerCount("many"), "server", "store_fetch answered an invalid follower count");
check("followerDisplayName map hit", followerDisplayName(5, new Map([[5, "Ada"]])), "Ada");
check("followerDisplayName map fallback", followerDisplayName(5, new Map()), "#5");
check("followerDisplayName plain object", followerDisplayName(7, { 7: "Bob" }), "Bob");
check("followerDisplayName null partner", followerDisplayName(null, new Map([[1, "X"]])), "");

// ---- notification admission --------------------------------------------------------------
check("notification limits", NOTIFICATION_LIMITS, { MAX_NOTICES: 32, MAX_BYTES: 65_536, MAX_ACTIONS: 16 });
check("notification limit message", NOTIFICATION_LIMIT_MESSAGE, "Notification limit exceeded: 32 notices or 65536 UTF-8 bytes.");
check("notificationClasses normalized", notificationClasses("  o_a   o_b ", "notification"), "o_a o_b");
check("notificationClasses empty", notificationClasses("", "notification"), "");
throws("notificationClasses non text", () => notificationClasses(5, "notification"), "validation", "Invalid notification className: expected text");
throws("notificationClasses onChange owner code", () => notificationClasses(5, "onchange warning"), "server", "Invalid onchange warning className: expected text");
throws("notificationClasses bad token", () => notificationClasses("ok bad!", "notification"), "validation");
throws("notificationClasses too many tokens", () => notificationClasses("a b c d e f g h i", "notification"), "validation", "Invalid notification className: expected at most 8 tokens");
throws("notificationClasses duplicate token", () => notificationClasses("a a", "notification"), "validation", "Invalid notification className: duplicate token 'a'");
throws("notificationClasses long token", () => notificationClasses("a".repeat(65), "notification"), "validation", "Invalid notification className: token exceeds 64 bytes");
throws("notificationClasses byte bound", () => notificationClasses("é".repeat(300), "notification"), "validation", "Invalid notification className: exceeds 512 UTF-8 bytes");
const noop = () => {};
const notice = validateNotification("Saved", { title: "Done", level: "success", sticky: true, delay: 0, className: "  o_a   o_b ", actions: [{ label: "Undo", run: noop }], onClose: noop });
check("validateNotification normalized fields", [notice.message, notice.title, notice.level, notice.sticky, notice.delay, notice.className], ["Saved", "Done", "success", true, 0, "o_a o_b"]);
check("validateNotification keeps callbacks", [notice.actions.length, notice.actions[0].label, typeof notice.actions[0].run, typeof notice.onClose], [1, "Undo", "function", "function"]);
const defaultNotice = validateNotification("Hello");
check("validateNotification defaults", [defaultNotice.title, defaultNotice.level, defaultNotice.sticky, defaultNotice.delay, defaultNotice.className, defaultNotice.actions], [undefined, "info", false, 4000, "", []]);
throws("validateNotification message text", () => validateNotification(5), "validation", "Notification message must be text.");
throws("validateNotification options object", () => validateNotification("x", null), "validation", "Notification options must be an object.");
throws("validateNotification unknown option", () => validateNotification("x", { extra: 1 }), "validation", "Unknown notification option: extra.");
throws("validateNotification bad class", () => validateNotification("x", { className: 5 }), "validation", "Invalid notification className: expected text");
throws("validateNotification title text", () => validateNotification("x", { title: 5 }), "validation", "Notification title must be text.");
throws("validateNotification severity", () => validateNotification("x", { level: "debug" }), "validation", "Invalid notification severity.");
throws("validateNotification sticky boolean", () => validateNotification("x", { sticky: "yes" }), "validation", "Notification sticky option must be boolean.");
throws("validateNotification negative delay", () => validateNotification("x", { delay: -1 }), "validation", "Notification delay must be a finite number from 0 to 2147483647.");
throws("validateNotification huge delay", () => validateNotification("x", { delay: 2147483648 }), "validation", "Notification delay must be a finite number from 0 to 2147483647.");
throws("validateNotification NaN delay", () => validateNotification("x", { delay: NaN }), "validation", "Notification delay must be a finite number from 0 to 2147483647.");
throws("validateNotification actions array", () => validateNotification("x", { actions: "none" }), "validation", "Notification actions must be an array of at most 16 controls.");
throws("validateNotification too many actions", () => validateNotification("x", { actions: Array.from({ length: 17 }, () => ({ label: "A", run: noop })) }), "validation", "Notification actions must be an array of at most 16 controls.");
throws("validateNotification action callback", () => validateNotification("x", { actions: [{ label: "A" }] }), "validation", "Notification action requires a text label and callback.");
throws("validateNotification action extra key", () => validateNotification("x", { actions: [{ label: "A", run: noop, extra: 1 }] }), "validation", "Unknown notification action option.");
throws("validateNotification onClose function", () => validateNotification("x", { onClose: 1 }), "validation", "Notification close callback must be a function.");
check("notificationSize counts bytes", notificationSize(validateNotification("Hello", { title: "T", className: "a b", actions: [{ label: "Go", run: noop }] })), 11);
check("notificationSize utf8 bytes", notificationSize({ message: "é", title: "", className: "", actions: [] }), 2);
check("notificationSize oversized content", notificationSize({ message: "x".repeat(NOTIFICATION_LIMITS.MAX_BYTES + 1), title: "", className: "", actions: [] }), NOTIFICATION_LIMITS.MAX_BYTES + 1);
const entries = new Map([["A", { bytes: 100 }]]);
check("notificationFits new entry", notificationFits(entries, 100, "B", 50), true);
check("notificationFits replaces own bytes", notificationFits(entries, 65536, "A", 100), true);
check("notificationFits byte boundary", notificationFits(new Map(), 65500, "M", 36), true);
check("notificationFits byte overflow", notificationFits(new Map(), 65500, "M", 37), false);
const fullEntries = new Map(Array.from({ length: 32 }, (_, i) => [`M${i}`, { bytes: 1 }]));
check("notificationFits notice bound new", notificationFits(fullEntries, 32, "new", 1), false);
check("notificationFits notice bound replace", notificationFits(fullEntries, 32, "M0", 1), true);

// ---- dialog admission and confirmation chrome --------------------------------------------
check("plainMessageObject plain", plainMessageObject({}), true);
check("plainMessageObject null prototype", plainMessageObject(Object.create(null)), true);
check("plainMessageObject rejects array", plainMessageObject([]), false);
check("plainMessageObject rejects instance", plainMessageObject(new Date()), false);
check("plainMessageObject rejects null", plainMessageObject(null), false);
check("messageOptions accepts known keys", messageOptions({ a: 1, b: 2 }, ["a", "b"], "Dialog"), undefined);
throws("messageOptions unknown key", () => messageOptions({ extra: 1 }, ["a"], "Confirmation"), "validation", "Unknown confirmation option: extra.");
throws("messageOptions requires plain", () => messageOptions(null, ["a"], "Dialog"), "validation", "Dialog options must be a plain object.");
const abortController = new AbortController();
check("messageSignal accepts signal", messageSignal(abortController.signal), undefined);
check("messageSignal accepts undefined", messageSignal(undefined), undefined);
throws("messageSignal rejects object", () => messageSignal({}), "validation", "Dialog signal must be an AbortSignal.");
check("boundedDialogText accepts text", boundedDialogText("x".repeat(8192), "title"), "x".repeat(8192));
throws("boundedDialogText non text", () => boundedDialogText(5, "body"), "validation", "Dialog body must be text of at most 8192 bytes.");
throws("boundedDialogText byte bound", () => boundedDialogText("é".repeat(4097), "title"), "validation", "Dialog title must be text of at most 8192 bytes.");
const minimalDialog = validateDialogOptions({ body: "Hello" });
check("validateDialogOptions minimal normalized", JSON.stringify(minimalDialog), '{"body":"Hello","size":"md"}');
const fullDialog = validateDialogOptions({ title: "T", body: {}, size: "lg", header: true, footer: {}, dismiss: noop, signal: abortController.signal, onClose: noop });
check("validateDialogOptions full fields", [fullDialog.title, fullDialog.body, fullDialog.size, fullDialog.header, fullDialog.footer, fullDialog.dismiss === noop, fullDialog.signal === abortController.signal, fullDialog.onClose === noop],
    ["T", fullDialog.body, "lg", true, fullDialog.footer, true, true, true]);
check("validateDialogOptions full body kept", typeof fullDialog.body, "object");
throws("validateDialogOptions non plain", () => validateDialogOptions(null), "validation", "Dialog options must be a plain object.");
throws("validateDialogOptions unknown key", () => validateDialogOptions({ body: "x", extra: 1 }), "validation", "Unknown dialog option: extra.");
throws("validateDialogOptions dismiss callback", () => validateDialogOptions({ body: "x", dismiss: "no" }), "validation", "Dialog dismiss must be a function.");
throws("validateDialogOptions header boolean", () => validateDialogOptions({ body: "x", header: "yes" }), "validation", "Dialog header must be a boolean.");
throws("validateDialogOptions footer trusted", () => validateDialogOptions({ body: "x", footer: "no" }), "validation", "Dialog footer must be a trusted element.");
throws("validateDialogOptions size", () => validateDialogOptions({ body: "x", size: "xxl" }), "validation", "Unknown dialog size.");
throws("validateDialogOptions body trusted", () => validateDialogOptions({ body: 5 }), "validation", "Dialog body must be text or a trusted element.");
throws("validateDialogOptions body null", () => validateDialogOptions({ body: null }), "validation", "Dialog body must be text or a trusted element.");
throws("validateDialogOptions title text", () => validateDialogOptions({ body: "x", title: 5 }), "validation", "Dialog title must be text of at most 8192 bytes.");
const confirmation = validateConfirmationOptions({ message: "Delete?", title: "Confirm delete", confirm: noop, cancel: noop, dismiss: noop, confirmLabel: "Yes", cancelLabel: "No", contentClass: "danger-zone ok_1", destructive: true, signal: abortController.signal });
check("validateConfirmationOptions keeps fields", [confirmation.message, confirmation.title, confirmation.confirmLabel, confirmation.cancelLabel, confirmation.contentClass, confirmation.destructive, confirmation.confirm === noop, confirmation.cancel === noop, confirmation.signal === abortController.signal],
    ["Delete?", "Confirm delete", "Yes", "No", "danger-zone ok_1", true, true, true, true]);
check("validateConfirmationOptions minimal", JSON.stringify(validateConfirmationOptions({ message: "Sure?" })), '{"message":"Sure?"}');
throws("validateConfirmationOptions message required", () => validateConfirmationOptions({}), "validation", "Dialog message must be text of at most 8192 bytes.");
throws("validateConfirmationOptions title text", () => validateConfirmationOptions({ message: "x", title: 5 }), "validation", "Dialog title must be text of at most 8192 bytes.");
throws("validateConfirmationOptions confirm callback", () => validateConfirmationOptions({ message: "x", confirm: "yes" }), "validation", "Dialog confirm must be a function.");
throws("validateConfirmationOptions destructive boolean", () => validateConfirmationOptions({ message: "x", destructive: "yes" }), "validation", "Dialog destructive must be a boolean.");
throws("validateConfirmationOptions content class", () => validateConfirmationOptions({ message: "x", contentClass: "bad!" }), "validation", "Invalid dialog content class.");
throws("validateConfirmationOptions unknown key", () => validateConfirmationOptions({ message: "x", extra: 1 }), "validation", "Unknown confirmation option: extra.");
throws("validateConfirmationOptions signal", () => validateConfirmationOptions({ message: "x", signal: {} }), "validation", "Dialog signal must be an AbortSignal.");
check("confirmationChrome confirm defaults", confirmationChrome({}), { title: "Confirm", confirmLabel: "OK", cancelLabel: "Cancel", showCancel: true, confirmRank: "primary", size: "sm" });
check("confirmationChrome alert defaults", confirmationChrome({}, true), { title: "Notice", confirmLabel: "OK", cancelLabel: "Cancel", showCancel: false, confirmRank: "primary", size: "sm" });
check("confirmationChrome alert with cancel", confirmationChrome({ cancel: noop }, true).showCancel, true);
check("confirmationChrome destructive", confirmationChrome({ destructive: true }).confirmRank, "danger");
check("confirmationChrome custom labels", confirmationChrome({ title: "Delete?", confirmLabel: "Delete", cancelLabel: "Keep" }), { title: "Delete?", confirmLabel: "Delete", cancelLabel: "Keep", showCancel: true, confirmRank: "primary", size: "sm" });

// ---- failure owner, login helpers --------------------------------------------------------
const reportedErrors = [];
check("deliverFailure reports to owner", deliverFailure({ report: (error) => reportedErrors.push(error) }, "boom"), "reported");
check("deliverFailure report receives error", reportedErrors, ["boom"]);
let deferredFn;
check("deliverFailure defers without report", deliverFailure({}, new Error("oops"), (fn) => { deferredFn = fn; }), "deferred");
let deferredError;
try { deferredFn(); } catch (error) { deferredError = error; }
check("deliverFailure deferred rethrows error", [deferredError instanceof Error, deferredError.message], [true, "oops"]);
let deferredWrapped;
deliverFailure({}, "text", (fn) => { deferredFn = fn; });
try { deferredFn(); } catch (error) { deferredWrapped = error; }
check("deliverFailure wraps non error", [deferredWrapped instanceof Error, deferredWrapped.message], [true, "text"]);
let asyncReport;
await reportFailure(Promise.reject(new Error("async bad")), { report: (error) => { asyncReport = error; } });
check("reportFailure catches rejection", asyncReport?.message, "async bad");
let ranJob = false;
await new Promise((resolve) => {
    launch({ run: async (job) => { await job(); resolve(); } }, async () => { ranJob = true; });
});
check("launch uses owner run", ranJob, true);
let launchedReport;
launch({ report: (error) => { launchedReport = error; } }, async () => { throw new Error("launch failed"); });
await new Promise((resolve) => setTimeout(resolve, 0));
check("launch reports job failure", launchedReport?.message, "launch failed");
check("localReturnPath keeps same origin path", localReturnPath("/odoo/action-26?view_type=list"), "/odoo/action-26?view_type=list");
check("localReturnPath empty refused", localReturnPath(""), null);
check("localReturnPath bytes bound", localReturnPath("/" + "a".repeat(2048)), null);
check("localReturnPath control refused", localReturnPath("/web/\u0007x"), null);
check("localReturnPath backslash refused", localReturnPath("/web\\x"), null);
check("localReturnPath space refused", localReturnPath("/web/a b"), null);
check("localReturnPath fragment refused", localReturnPath("/web/x#part"), null);
check("localReturnPath protocol relative refused", localReturnPath("//evil/x"), null);
check("localReturnPath relative refused", localReturnPath("app/x"), null);
check("localReturnPath encoded protocol relative refused", localReturnPath("/%2F%2Fevil"), null);
check("localReturnPath malformed escape refused", localReturnPath("/web/%zz"), null);
check("localReturnPath encoded control refused", localReturnPath("/web/%00"), null);
check("localReturnPath encoded backslash refused", localReturnPath("/web/%5c"), null);
check("localReturnPath dot segment refused", localReturnPath("/web/../x"), null);
check("localReturnPath encoded dot segment refused", localReturnPath("/web/%2e%2e/x"), null);
check("localReturnPath encoded query space allowed", localReturnPath("/web/x?q=a%20b"), "/web/x?q=a%20b");
check("loginReturnUrl keeps return path", loginReturnUrl({ pathname: "/odoo/action-26", search: "?view_type=list" }), "/web/login?redirect=%2Fodoo%2Faction-26%3Fview_type%3Dlist");
check("loginReturnUrl drops unsafe path", loginReturnUrl({ pathname: "//evil", search: "" }), "/web/login");
check("guardSubmitDecision free", guardSubmitDecision(false), "submit");
check("guardSubmitDecision busy", guardSubmitDecision(true), "cancel");
check("submitBusyView busy", submitBusyView(true), { busy: true, ariaBusy: "true", text: "Signing in…" });
check("submitBusyView idle", submitBusyView(false), { busy: false, ariaBusy: "false", text: "Sign in" });
check("passwordRevealState hidden", passwordRevealState("password"), { type: "text", text: "Hide", pressed: "true" });
check("passwordRevealState revealed", passwordRevealState("text"), { type: "password", text: "Show", pressed: "false" });
check("capsLockHintHidden on", capsLockHintHidden(true), false);
check("capsLockHintHidden off", capsLockHintHidden(false), true);

// ---- theme catalog -----------------------------------------------------------------------
check("theme setting key", ACTIVE_THEME_SETTING_KEY, "web.active_theme");
const themeRaw = {
    id: "ocean", addon: "web_theme_ocean", name: "Ocean", description: "Blue theme",
    stylesheet: "/web_theme_ocean/static/src/css/theme.css", shell: "office_sidebar",
    preview_colors: ["#112233", "#445566", "#778899"], state: "installed", builtin: false,
};
const parsedTheme = parseThemeEntry(themeRaw);
check("parseThemeEntry keeps id and addon", [parsedTheme.id, parsedTheme.addon], ["ocean", "web_theme_ocean"]);
check("parseThemeEntry keeps shell and state", [parsedTheme.shell, parsedTheme.state], ["office_sidebar", "installed"]);
check("parseThemeEntry copies preview colors", parsedTheme.preview_colors, ["#112233", "#445566", "#778899"]);
check("parseThemeEntry builtin flag", parsedTheme.builtin, false);
const badTheme = (patch) => ({ ...themeRaw, ...patch });
throws("parseThemeEntry non object", () => parseThemeEntry(null), "server", "Invalid theme entry.");
throws("parseThemeEntry bad id", () => parseThemeEntry(badTheme({ id: "Bad-Id" })), "server", "Invalid database appearance declaration.");
check("parseThemeEntry default id allowed", parseThemeEntry(badTheme({ id: "default" })).id, "default");
throws("parseThemeEntry bad addon", () => parseThemeEntry(badTheme({ addon: "Bad-Addon" })), "server", "Invalid database appearance declaration.");
throws("parseThemeEntry blank name", () => parseThemeEntry(badTheme({ name: "  " })), "server", "Invalid database appearance declaration.");
throws("parseThemeEntry stylesheet prefix", () => parseThemeEntry(badTheme({ stylesheet: "/other/static/a.css" })), "server", "Invalid database appearance declaration.");
throws("parseThemeEntry stylesheet suffix", () => parseThemeEntry(badTheme({ stylesheet: "/web_theme_ocean/static/a.js" })), "server", "Invalid database appearance declaration.");
check("parseThemeEntry null stylesheet allowed", parseThemeEntry(badTheme({ stylesheet: null })).stylesheet, null);
throws("parseThemeEntry bad shell", () => parseThemeEntry(badTheme({ shell: "sidebar" })), "server", "Invalid database appearance declaration.");
throws("parseThemeEntry bad state", () => parseThemeEntry(badTheme({ state: "uninstalled" })), "server", "Invalid database appearance declaration.");
throws("parseThemeEntry builtin boolean", () => parseThemeEntry(badTheme({ builtin: "no" })), "server", "Invalid database appearance declaration.");
throws("parseThemeEntry color length", () => parseThemeEntry(badTheme({ preview_colors: ["#112233", "#445566"] })), "server", "Invalid database appearance declaration.");
throws("parseThemeEntry bad hex", () => parseThemeEntry(badTheme({ preview_colors: ["#112233", "#445566", "#xyzxyz"] })), "server", "Invalid database appearance declaration.");

const defaultTheme = {
    id: "default", addon: "web", name: "Default", description: "Built in", stylesheet: null,
    shell: "topbar", preview_colors: ["#000000", "#ffffff", "#cccccc"], state: "active", builtin: true,
};
const sunsetTheme = { ...themeRaw, id: "sunset", addon: "web_theme_sunset", name: "Sunset", stylesheet: "/web_theme_sunset/static/sunset.css", state: "available", shell: "topbar" };
const catalogRaw = { wire_major: 1, registry_version: "reg-1", active_theme: "default", revision: "rev-1", can_manage: true, themes: [defaultTheme, themeRaw, sunsetTheme] };
const parsedCatalog = parseThemeCatalog(catalogRaw, "reg-1");
check("parseThemeCatalog header", [parsedCatalog.wire_major, parsedCatalog.registry_version, parsedCatalog.active_theme, parsedCatalog.revision, parsedCatalog.can_manage],
    [1, "reg-1", "default", "rev-1", true]);
check("parseThemeCatalog themes count", parsedCatalog.themes.length, 3);
check("parseThemeCatalog theme entries", parsedCatalog.themes.map((theme) => theme.id), ["default", "ocean", "sunset"]);
throws("parseThemeCatalog non object", () => parseThemeCatalog(null), "server", "Invalid theme catalog.");
throws("parseThemeCatalog wire major", () => parseThemeCatalog({ ...catalogRaw, wire_major: 2 }), "unsupported", "Unsupported appearance response.");
throws("parseThemeCatalog registry mismatch", () => parseThemeCatalog(catalogRaw, "reg-2"), "unsupported", "Settings changed. Reload the application.");
throws("parseThemeCatalog active theme shape", () => parseThemeCatalog({ ...catalogRaw, active_theme: "Bad" }), "server", "Invalid database appearance setting.");
throws("parseThemeCatalog can manage boolean", () => parseThemeCatalog({ ...catalogRaw, can_manage: "yes" }), "server", "Invalid database appearance declaration.");
throws("parseThemeCatalog themes list", () => parseThemeCatalog({ ...catalogRaw, themes: null }), "server", "Invalid theme list.");
throws("parseThemeCatalog duplicate theme", () => parseThemeCatalog({ ...catalogRaw, themes: [defaultTheme, { ...themeRaw, id: "default", state: "available" }] }), "server", "Invalid database appearance declaration.");
throws("parseThemeCatalog multiple active", () => parseThemeCatalog({ ...catalogRaw, themes: [defaultTheme, { ...themeRaw, state: "active" }] }), "server", "More than one database appearance is selected. Choose one in Settings.");
throws("parseThemeCatalog missing active entry", () => parseThemeCatalog({ ...catalogRaw, themes: [{ ...defaultTheme, state: "installed" }, themeRaw] }), "server", "Invalid database appearance setting.");
throws("parseThemeCatalog active id mismatch", () => parseThemeCatalog({ ...catalogRaw, active_theme: "ocean" }), "server", "Invalid database appearance setting.");
throws("parseThemeCatalog bad theme entry", () => parseThemeCatalog({ ...catalogRaw, themes: [{ ...defaultTheme, shell: "bad" }, themeRaw] }), "server", "Invalid database appearance declaration.");
check("validateColorScheme system", validateColorScheme("system"), "system");
check("validateColorScheme false", validateColorScheme(false), false);
check("validateColorScheme light", validateColorScheme("light"), "light");
check("validateColorScheme dark", validateColorScheme("dark"), "dark");
throws("validateColorScheme invalid", () => validateColorScheme("blue"), "server", "Invalid colour scheme.");
check("themeStateLabel active", themeStateLabel("active"), "Active");
check("themeStateLabel installed", themeStateLabel("installed"), "Installed");
check("themeStateLabel available", themeStateLabel("available"), "Available");
check("themeShellLabel sidebar", themeShellLabel("office_sidebar"), "Sidebar layout");
check("themeShellLabel topbar", themeShellLabel("topbar"), "Top-bar layout");
check("themeCardSearchText", themeCardSearchText(themeRaw), "theme themes appearance ocean web_theme_ocean Sidebar layout Installed");
check("themeAction active", themeAction(defaultTheme, true), "active");
check("themeAction installed manageable", themeAction(themeRaw, true), "activate");
check("themeAction installed read only", themeAction(themeRaw, false), "readonly");
check("themeAction available manageable", themeAction(sunsetTheme, true), "install");
check("themeAction available read only", themeAction(sunsetTheme, false), "readonly");
check("themeCatalogSummary", themeCatalogSummary(parsedCatalog), { activeTheme: "default", activeName: "Default", installedCount: 2, availableCount: 1, canManage: true });

// ---- translations ------------------------------------------------------------------------
check("translation language pattern", [TRANSLATION_LANGUAGE.test("id"), TRANSLATION_LANGUAGE.test("en_US"), TRANSLATION_LANGUAGE.test("sr_RS@latin"), TRANSLATION_LANGUAGE.test("EN")], [true, true, true, false]);
check("placeholdersOf sorted unique", placeholdersOf("Hi {name}, {count} of {name}"), ["count", "name"]);
check("placeholdersOf none", placeholdersOf("plain text"), []);
check("validateTranslationLanguage accepted", validateTranslationLanguage("en_US"), "en_US");
throws("validateTranslationLanguage invalid", () => validateTranslationLanguage("EN"), undefined, 'Invalid translation language: "EN".');
throws("validateTranslationLanguage non text", () => validateTranslationLanguage(5), undefined, "Invalid translation language: 5.");
check("languageTag locale", languageTag("en_US"), "en-US");
check("languageTag script modifier", languageTag("sr_RS@latin"), "sr-Latn-RS");
check("languageTag cyrillic modifier", languageTag("sr_RS@cyrl"), "sr-Cyrl-RS");
check("languageTag unknown modifier ignored", languageTag("en_US@foo"), "en-US");
check("inferTextDirection arabic", inferTextDirection("ar"), "rtl");
check("inferTextDirection hebrew", inferTextDirection("he_IL"), "rtl");
check("inferTextDirection english", inferTextDirection("en_US"), "ltr");
check("inferTextDirection indonesian", inferTextDirection("id_ID"), "ltr");
const translations = new TranslationRuntime();
check("translation default language", translations.language, "en_US");
translations.registerTranslations("id", { "Hello {name}": "Halo {name}", "No records yet": "Belum ada data" });
const selectedLanguage = translations.setLanguage("id");
check("translation setLanguage return", selectedLanguage, { lang: "id", dir: "ltr" });
check("translation exact match", translations.t("Hello {name}", { name: "Ada" }), "Halo Ada");
check("translation plain text", translations.t("No records yet"), "Belum ada data");
check("translation falls back to source", translations.t("Untranslated"), "Untranslated");
translations.setLanguage("id_ID");
check("translation base language fallback", translations.t("No records yet"), "Belum ada data");
throws("translation missing placeholder value", () => translations.t("Hello {name}"), undefined, 'The text "Hello {name}" needs a value for {name}.');
throws("translation catalog non plain", () => translations.registerTranslations("fr", []), undefined, "The fr translation catalog must be an object of English texts to translations.");
throws("translation bad source text", () => translations.registerTranslations("fr", { "": "x" }), undefined, "The fr translation catalog has an empty or overlong source text.");
throws("translation bad target text", () => translations.registerTranslations("fr", { "Hi": 5 }), undefined, 'The fr translation of "Hi" must be a non-empty text.');
throws("translation placeholder mismatch", () => translations.registerTranslations("fr", { "Hi {name}": "Salut" }), undefined, 'The fr translation of "Hi {name}" must keep the placeholders {name}.');
translations.registerTranslations("fr", { "Hi {name}": "Salut {name}" });
throws("translation conflicting duplicate", () => translations.registerTranslations("fr", { "Hi {name}": "Bonjour {name}" }), undefined, '"Hi {name}" already has another fr translation.');
check("translation identical duplicate accepted", (() => { translations.registerTranslations("fr", { "Hi {name}": "Salut {name}" }); return translations.setLanguage("fr").dir; })(), "ltr");
check("translation uses new language", translations.t("Hi {name}", { name: "Léa" }), "Salut Léa");
throws("translation bad direction", () => translations.setLanguage("en", "up"), undefined, "Invalid language direction.");
check("translation reset restores english", (() => { translations.reset(); return [translations.language, translations.t("No records yet")]; })(), ["en_US", "No records yet"]);

// ---- identity provider and password flow -------------------------------------------------
check("provider constants", [PROVIDER_ENDPOINT, PROVIDER_CALLBACK_PATH], ["/web/session/external/provider", "/web/login/external/callback"]);
check("provider key states", PROVIDER_KEY_STATES, { ready: "Ready", not_loaded: "Waiting for the first sign-in", refresh_failed: "Last refresh failed", expired: "Keys expired" });
const providerBase = {
    label: "Staff SSO", issuer: "https://id.example",
    callback_url: "https://app.example/web/login/external/callback",
    configured: true, enabled: true, neutralized: false,
    keys: { mode: "file", status: "ready", key_count: 3 },
};
const providerReady = providerStatus(providerBase);
check("providerStatus enabled flags", [providerReady.state, providerReady.trusted, providerReady.configured, providerReady.enabled, providerReady.neutralized],
    ["Enabled", true, true, true, false]);
check("providerStatus file rows", providerReady.rows, [
    ["Provider", "Staff SSO"], ["Issuer", "https://id.example"], ["Redirect URI", "https://app.example/web/login/external/callback"],
    ["Signing keys", "Operator file"], ["Verification status", "Ready"], ["Cached signing keys", "3"],
]);
const providerRemote = providerStatus({
    ...providerBase, keys: { mode: "remote", status: "refresh_failed", key_count: 2, last_attempt_unix: 1700000000, last_success_unix: null },
});
check("providerStatus remote rows", providerRemote.rows.slice(3), [
    ["Signing keys", "HTTPS key set"], ["Verification status", "Last refresh failed"], ["Cached signing keys", "2"],
    ["Last refresh attempt", "1700000000000"], ["Last successful refresh", "—"],
]);
check("providerStatus unknown key status", providerStatus({ ...providerBase, keys: { mode: "file", status: "new_state", key_count: 0 } }).rows[4], ["Verification status", "Unknown"]);
check("providerStatus not configured", providerStatus({ configured: false, enabled: false, neutralized: false }), { state: "Not configured", trusted: false, configured: false, enabled: false, neutralized: false, rows: [] });
check("providerStatus disabled", providerStatus({ ...providerBase, enabled: false }).state, "Disabled");
check("providerStatus neutralized", providerStatus({ ...providerBase, neutralized: true }), { state: "Neutralized", trusted: false, configured: true, enabled: true, neutralized: true, rows: providerReady.rows });
throws("providerStatus non object", () => providerStatus(null), "server", "Invalid provider status.");
throws("providerStatus missing label", () => providerStatus({ ...providerBase, label: null }), "server", "Invalid provider.");
throws("providerStatus missing keys", () => providerStatus({ ...providerBase, keys: null }), "server", "Invalid signing keys.");
throws("providerStatus bad key count", () => providerStatus({ ...providerBase, keys: { mode: "file", status: "ready", key_count: -1 } }), "server", "Invalid key count.");
throws("providerStatus bad refresh time", () => providerStatus({ ...providerBase, keys: { mode: "remote", status: "ready", key_count: 1, last_attempt_unix: "soon" } }), "server", "Invalid refresh time.");
check("password flow constants", [IDENTITY_MODEL, IDENTITY_METHOD], ["res.users.identitycheck", "run_check"]);
check("passwordModels members", ["res.users.identitycheck", "change.password.own", "change.password.wizard", "change.password.user", "res.users"].map((model) => passwordModels.has(model)), [true, true, true, true, false]);
check("passwordSubmission mappings", [
    passwordSubmission("res.users.identitycheck", "run_check"),
    passwordSubmission("change.password.own", "change_password"),
    passwordSubmission("change.password.wizard", "change_password_button"),
    passwordSubmission("res.users", "write"),
], ["confirm_identity", "change_own", "reset_users", undefined]);
check("passwordResubmitted mappings", [
    passwordResubmitted("res.users", "action_change_password_wizard"),
    passwordResubmitted("res.users", "preference_change_password"),
    passwordResubmitted("change.password.own", "change_password"),
    passwordResubmitted("change.password.wizard", "change_password_button"),
    passwordResubmitted("res.users", "write"),
], [true, true, true, true, false]);
const passwordContext = { lang: "en" };
check("passwordArguments confirm identity", passwordArguments("confirm_identity", { password: " secret " }, undefined, passwordContext), { password: " secret ", context: passwordContext });
check("passwordArguments confirm empty secret", passwordArguments("confirm_identity", { password: false }, undefined, passwordContext), { password: "", context: passwordContext });
throws("passwordArguments secret text", () => passwordArguments("confirm_identity", { password: 5 }, undefined, passwordContext), "validation", "Password must be text.");
check("passwordArguments change own", passwordArguments("change_own", { new_password: "new", confirm_password: "new" }, 7, passwordContext), { ids: [7], new_password: "new", confirm_password: "new", context: passwordContext });
check("passwordArguments change own defaults", passwordArguments("change_own", {}, 7, passwordContext), { ids: [7], new_password: "", confirm_password: "", context: passwordContext });
throws("passwordArguments change own needs id", () => passwordArguments("change_own", {}, undefined, passwordContext), "validation", "The password form was not opened by the server; close it and open it again.");
throws("passwordArguments change own secret text", () => passwordArguments("change_own", { new_password: 1 }, 7, passwordContext), "validation", "New password must be text.");
check("passwordArguments reset users", passwordArguments("reset_users", { user_ids: [5, { id: 6, new_passwd: "pw" }, { id: 7 }] }, 9, passwordContext), {
    ids: [9], changes: [{ line_id: 5, new_passwd: "" }, { line_id: 6, new_passwd: "pw" }, { line_id: 7, new_passwd: "" }], context: passwordContext,
});
throws("passwordArguments reset users list", () => passwordArguments("reset_users", { user_ids: "none" }, 9, passwordContext), "validation", "The reset wizard holds no selected users.");
throws("passwordArguments reset users line id", () => passwordArguments("reset_users", { user_ids: [{}] }, 9, passwordContext), "validation", "Selected users are added by the server; close the wizard and open it again.");
throws("passwordArguments reset users secret", () => passwordArguments("reset_users", { user_ids: [{ id: 1, new_passwd: 5 }] }, 9, passwordContext), "validation", "New password must be text.");
check("passwordArguments unknown kind", passwordArguments("other", {}, 1, passwordContext), undefined);

// ---- vault -------------------------------------------------------------------------------
check("vault action labels", [VAULT_ACTIONS.open, VAULT_ACTIONS.lock, VAULT_ACTIONS.redeem, VAULT_ACTIONS.invite, VAULT_ACTIONS.revoke, VAULT_ACTIONS.recover, VAULT_ACTIONS.rotate, VAULT_ACTIONS.found],
    ["Unlock for this session", "Lock this session", "Accept an invitation", "Invite a member", "Revoke a member", "Use a recovery code", "Rotate the vault key", "Found the vault and seal existing fields"]);
check("vaultActions ready member", vaultActions(true, false), ["open", "lock", "redeem"]);
check("vaultActions inactive member", vaultActions(false, false), []);
check("vaultActions inactive steward", vaultActions(false, true), ["found"]);
check("vaultActions active steward", vaultActions(true, true), ["open", "lock", "redeem", "invite", "revoke", "recover", "rotate"]);
check("vaultFieldPlan invite", vaultFieldPlan("invite"), [{ name: "target", label: "Member user ID", type: "number" }]);
check("vaultFieldPlan revoke", vaultFieldPlan("revoke"), [{ name: "target", label: "Member user ID", type: "number" }]);
check("vaultFieldPlan recover", vaultFieldPlan("recover"), [
    { name: "code", label: "Recovery code", type: "password" },
    { name: "passphrase", label: "New vault passphrase (at least 12 bytes)", type: "password" },
]);
check("vaultFieldPlan redeem", vaultFieldPlan("redeem"), [
    { name: "code", label: "Invitation code", type: "password" },
    { name: "passphrase", label: "New vault passphrase (at least 12 bytes)", type: "password" },
]);
check("vaultFieldPlan open", vaultFieldPlan("open"), [{ name: "passphrase", label: "Vault passphrase", type: "password" }]);
check("vaultFieldPlan lock", vaultFieldPlan("lock"), []);
check("vaultActionNote rotate", vaultActionNote("rotate", 7), "Rotation queues a reseal job. Keep this session open until the job finishes, then unlock with your new passphrase.");
check("vaultActionNote revoke", vaultActionNote("revoke", 7), "Revocation closes this member’s vault sessions and cancels their outstanding job tickets.");
check("vaultActionNote no options", vaultActionNote("rotate", 0), "A steward must found the vault before it can be opened.");
check("vaultActionNote ordinary", vaultActionNote("open", 3), "");
throws("vaultReceiptSummary non object", () => vaultReceiptSummary(null), "server", "Invalid vault receipt.");
check("vaultReceiptSummary failed", vaultReceiptSummary({ ok: false }), { ok: false, status: "Unable to confirm the vault operation.", lines: [] });
check("vaultReceiptSummary empty success", vaultReceiptSummary({ ok: true }), { ok: true, lines: [], status: "" });
const rotationReceipt = vaultReceiptSummary({ ok: true, job_id: "job-1", epoch: 3, code: "INV-1", recovery_code: "REC-1", invitations: [{ user: 5, code: "C5" }, { user: 7, code: "C7" }] });
check("vaultReceiptSummary rotation lines", rotationReceipt.lines, ["Rotation job: job-1 (target epoch 3)", "Invitation code: INV-1", "Recovery code: REC-1", "User 5: C5", "User 7: C7"]);
check("vaultReceiptSummary rotation status", rotationReceipt.status, "The rotation is queued. Any codes below appear once and take effect when the job commits. Keep the recovery code offline and hand each invitation to its recipient.");
const plainReceipt = vaultReceiptSummary({ ok: true, code: "INV-2" });
check("vaultReceiptSummary plain status", [plainReceipt.lines, plainReceipt.status], [["Invitation code: INV-2"], "These codes appear once. Keep the recovery code offline and deliver each invitation privately."]);

// ---- technical sessions, status page -----------------------------------------------------
check("browserFamily firefox", browserFamily("Mozilla/5.0 Firefox/120.0"), "Firefox");
check("browserFamily chrome", browserFamily("Mozilla/5.0 Chrome/120.0 Safari/537.36"), "Chrome");
check("browserFamily safari", browserFamily("Mozilla/5.0 Safari/605.1.15"), "Safari");
check("browserFamily edge desktop", browserFamily("Mozilla/5.0 Chrome/120.0 Safari/537.36 Edg/120.0"), "Edge");
check("browserFamily edge android", browserFamily("Mozilla/5.0 EdgA/120.0"), "Edge");
check("browserFamily edge ios", browserFamily("Mozilla/5.0 EdgiOS/120.0"), "Edge");
check("browserFamily opera", browserFamily("Mozilla/5.0 OPR/100.0"), "Opera");
check("browserFamily firefox ios", browserFamily("Mozilla/5.0 FxiOS/120.0"), "Firefox");
check("browserFamily chrome ios", browserFamily("Mozilla/5.0 CriOS/120.0"), "Chrome");
check("browserFamily unknown raw", browserFamily("curl/8.0"), "curl/8.0");
check("browserFamily empty", browserFamily(""), "Unavailable");
throws("browserFamily non text", () => browserFamily(5), "server", "Invalid browser.");
check("deviceTrust trusted", deviceTrust(true), "Trusted");
check("deviceTrust untrusted", deviceTrust(false), "Untrusted");
throws("deviceTrust boolean", () => deviceTrust("yes"), "server", "Browser session is missing its trusted-device status.");
check("sessionPageLabel single", sessionPageLabel(0, 1), "Page 1 · 1 session");
check("sessionPageLabel plural", sessionPageLabel(1, 3), "Page 2 · 3 sessions");
check("technicalAttachmentInfo binary attachment", technicalAttachmentInfo("ir.attachment", { id: 5, type: "binary" }), { href: "/web/content/5?download=true", download: "" });
check("technicalAttachmentInfo non binary", technicalAttachmentInfo("ir.attachment", { id: 5, type: "url" }), null);
check("technicalAttachmentInfo other model", technicalAttachmentInfo("res.partner", { id: 5, type: "binary" }), null);
check("technicalAttachmentInfo zero id", technicalAttachmentInfo("ir.attachment", { id: 0, type: "binary" }), null);
check("technicalAttachmentInfo string id", technicalAttachmentInfo("ir.attachment", { id: "5", type: "binary" }), null);
check("technicalAttachmentInfo missing values", technicalAttachmentInfo("ir.attachment", null), null);
const expiredLost = expiredSessionTexts(true);
check("expiredSessionTexts title and action", [expiredLost.title, expiredLost.description, expiredLost.signIn], ["Session expired", "Your session has expired. Sign in again.", "Sign in"]);
check("expiredSessionTexts lost edits warning", expiredLost.warning, "Unsaved changes on this page were lost. Sign in, then enter them again.");
check("expiredSessionTexts no edits warning", expiredSessionTexts(false).warning, undefined);
check("bootFailureTexts", bootFailureTexts(), { title: "Unable to load the application", action: "Go to home", href: "/web" });

// ---- effects, ribbon, notification permission widget ------------------------------------
check("effect limits", [MAX_ACTIVE_EFFECTS, MAX_EFFECT_BYTES], [8, 8192]);
check("validateEffectRegistration accepts callback", validateEffectRegistration(noop) === noop, true);
throws("validateEffectRegistration non function", () => validateEffectRegistration("x"), "validation", "Effect registration requires a callback.");
check("validateEffectOptions normalized", validateEffectOptions({ message: "Pop", enabled: true }), { message: "Pop", enabled: true });
throws("validateEffectOptions non object", () => validateEffectOptions(null), "validation", "Effect options require text message and boolean enabled.");
throws("validateEffectOptions extra key", () => validateEffectOptions({ message: "Pop", enabled: true, extra: 1 }), "validation", "Effect options require text message and boolean enabled.");
throws("validateEffectOptions missing flag", () => validateEffectOptions({ message: "Pop" }), "validation", "Effect options require text message and boolean enabled.");
throws("validateEffectOptions byte bound", () => validateEffectOptions({ message: "é".repeat(4097), enabled: true }), "validation", "Effect message exceeds 8192 UTF-8 bytes.");
check("effectShowPlan disabled falls back to notification", effectShowPlan({ message: "Done", enabled: false }, 8), { kind: "notification", level: "success", message: "Done" });
check("effectShowPlan enabled under limit", effectShowPlan({ message: "Done", enabled: true }, 7), { kind: "effect", message: "Done" });
throws("effectShowPlan active limit", () => effectShowPlan({ message: "Done", enabled: true }, 8), "validation", "Active effect limit exceeded: 8.");
check("validateRibbonProps minimal", validateRibbonProps({ text: "Sale" }), { text: "Sale", tooltip: undefined, background: undefined, backgroundClass: undefined, level: "info", compact: false });
check("validateRibbonProps compact long text", validateRibbonProps({ text: "x".repeat(21) }).compact, true);
check("validateRibbonProps short text not compact", validateRibbonProps({ text: "x".repeat(20) }).compact, false);
check("validateRibbonProps background level", validateRibbonProps({ text: "New", background: "danger" }).level, "danger");
check("validateRibbonProps background class level", validateRibbonProps({ text: "New", backgroundClass: "bg-warning" }).level, "warning");
check("validateRibbonProps matching pair", validateRibbonProps({ text: "New", background: "success", backgroundClass: "bg-success", tooltip: "Tip" }).backgroundClass, "bg-success");
throws("validateRibbonProps non object", () => validateRibbonProps(null), "validation", "Invalid ribbon declaration.");
throws("validateRibbonProps unknown key", () => validateRibbonProps({ text: "New", extra: 1 }), "validation", "Invalid ribbon declaration.");
throws("validateRibbonProps text bound", () => validateRibbonProps({ text: "é".repeat(2049) }), "validation", "Ribbon text must be a string of at most 4096 bytes.");
throws("validateRibbonProps tooltip bound", () => validateRibbonProps({ text: "New", tooltip: "é".repeat(2049) }), "validation", "Ribbon tooltip must be a string of at most 4096 bytes.");
throws("validateRibbonProps background invalid", () => validateRibbonProps({ text: "New", background: "primary" }), "validation", "Invalid ribbon background.");
throws("validateRibbonProps background class invalid", () => validateRibbonProps({ text: "New", backgroundClass: "bg-primary" }), "validation", "Unsupported ribbon background class: bg-primary.");
throws("validateRibbonProps pair disagree", () => validateRibbonProps({ text: "New", background: "info", backgroundClass: "bg-danger" }), "validation", "Ribbon background and background class disagree.");
check("notification permission states", NOTIFICATION_PERMISSIONS, ["denied", "granted", "default", "unsupported"]);
const permissionDenied = validateNotificationPermissionProps({ permission: "denied", open: noop });
check("validateNotificationPermissionProps denied", [permissionDenied.permission, permissionDenied.open === noop, permissionDenied.hidden], ["denied", true, false]);
check("validateNotificationPermissionProps granted hidden", validateNotificationPermissionProps({ permission: "granted", open: noop }).hidden, true);
check("validateNotificationPermissionProps unsupported hidden", validateNotificationPermissionProps({ permission: "unsupported", open: noop }).hidden, true);
throws("validateNotificationPermissionProps non object", () => validateNotificationPermissionProps(null), "validation", "Invalid notification permission declaration.");
throws("validateNotificationPermissionProps unknown key", () => validateNotificationPermissionProps({ permission: "denied", open: noop, extra: 1 }), "validation", "Invalid notification permission declaration.");
throws("validateNotificationPermissionProps bad permission", () => validateNotificationPermissionProps({ permission: "maybe", open: noop }), "validation", "Invalid notification permission state.");
throws("validateNotificationPermissionProps open callback", () => validateNotificationPermissionProps({ permission: "denied", open: "no" }), "validation", "Notification permission guidance requires an open callback.");

const failed = checks.filter((c) => !c.ok);
console.log(`web session/realtime pure replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exit(1);