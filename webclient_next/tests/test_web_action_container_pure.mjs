// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the replacement action manager's pure decisions.
import { isDeepStrictEqual } from "node:util";
import {
    NATIVE_ACTION_DRIVERS, ACTION_SERVICE_METHODS, ACTION_SERVICE_GETTERS,
    ACTION_STACK_LIMIT, CONTROLLER_TITLE_LIMIT, viewTypeFor, admitController,
    controllerForAction, pushController, popController, currentController,
    breadcrumbsFor, controllerState, admitControllerState, admitActionStackState,
    actionServiceContract, driverMarkers, SEARCH_QUERY_KEYS, admitSearchQuery,
    DIALOG_SIZES, actionDialogInfo,
} from "../static/src/js/web_action_container_pure.js";

const checks = [];
const check = (name, got, want) => {
    const ok = isDeepStrictEqual(got, want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

// ---- closed sets ---------------------------------------------------------------
check("native drivers", NATIVE_ACTION_DRIVERS.length, 5);
check("native drivers frozen", Object.isFrozen(NATIVE_ACTION_DRIVERS), true);
check("service methods", ACTION_SERVICE_METHODS,
    ["doAction", "doActionButton", "loadAction", "loadState", "restore", "switchView"]);
check("service getters", ACTION_SERVICE_GETTERS, ["currentAction", "currentController"]);
check("stack limit", ACTION_STACK_LIMIT, 32);
check("title limit", CONTROLLER_TITLE_LIMIT, 256);

// ---- view type selection -------------------------------------------------------
const window = {
    type: "ir.actions.act_window", id: 501, name: "Orders", res_model: "sale.order",
    views: [[false, "list"], [12, "form"]], view_mode: "list,form", target: "current",
};
check("view default", viewTypeFor({}), "list");
check("view from views", viewTypeFor(window), "list");
check("view from view mode", viewTypeFor({ view_mode: "kanban,form" }), "kanban");
check("view option first", viewTypeFor(window, { viewType: "form" }), "form");
check("view option snake", viewTypeFor(window, { view_type: "pivot" }), "pivot");
check("view option invalid", viewTypeFor(window, { viewType: "FORM" }), "list");
check("view mode invalid", viewTypeFor({ view_mode: "sheet,form" }), "form");
check("view pairs invalid", viewTypeFor({ views: [["list"], [false, "kanban"]] }), "kanban");
check("view bounded", viewTypeFor({ view_mode: "x".repeat(40) }), "list");
check("view hostile", [viewTypeFor(null, null), viewTypeFor(7, "x")], ["list", "list"]);
check("view qweb pair", viewTypeFor({ views: [[91, "qweb"]] }), "qweb");
check("view qweb mode", viewTypeFor({ view_mode: "qweb" }), "qweb");
check("view qweb option", viewTypeFor({ views: [[91, "qweb"], [false, "form"]] }, { viewType: "qweb" }), "qweb");

// ---- controller admission ------------------------------------------------------
const controller = controllerForAction(window, { sequence: 3 });
check("controller shape", controller, {
    id: "controller-3", action: window, viewType: "list", resId: null, tag: "", title: "Orders",
});
check("controller form", controllerForAction(window, { viewType: "form", resId: 9, sequence: 4 }),
    { id: "controller-4", action: window, viewType: "form", resId: 9, tag: "", title: "Orders" });
check("controller res id from action", controllerForAction({ ...window, res_id: 7 }, { viewType: "form" }).resId, 7);
check("controller tag", controllerForAction({ type: "ir.actions.client", tag: "mail.action_discuss" }).tag,
    "mail.action_discuss");
check("controller title from tag", admitController({ id: "c1", action: { type: "ir.actions.client", tag: "mail.action_discuss" } }).title,
    "mail.action_discuss");
check("controller title rejects long", admitController({ id: "c1", action: { type: "x", name: "y".repeat(300) } }).title, "c1");
check("controller id required", admitController({ action: { type: "x" } }), null);
check("controller action required", admitController({ id: "c1" }), null);
check("controller hostile", [admitController(null), admitController(7), admitController([])], Array(3).fill(null));
check("controller type bounded", admitController({ id: "c", action: { type: "x".repeat(70) } }), null);
check("controller res id invalid", admitController({ id: "c", action: { type: "x" }, resId: -1 }).resId, null);

// ---- stack operations ----------------------------------------------------------
const c1 = controllerForAction(window, { sequence: 1 });
const c2 = controllerForAction({ ...window, name: "Form" }, { viewType: "form", sequence: 2 });
const c3 = controllerForAction({ ...window, name: "Kanban" }, { viewType: "kanban", sequence: 3 });
let stack = pushController([], c1);
check("stack push", stack.length, 1);
stack = pushController(stack, c2);
check("stack push two", stack.map((item) => item.title), ["Orders", "Form"]);
check("stack current", currentController(stack).title, "Form");
check("stack crumbs", breadcrumbsFor(stack), [
    { id: "0-controller-1", title: "Orders", viewType: "list" },
    { id: "1-controller-2", title: "Form", viewType: "form" },
]);
check("stack replace current", pushController(stack, c3, { stackPosition: "replaceCurrentAction" })
    .map((item) => item.title), ["Orders", "Kanban"]);
check("stack replace previous", pushController(stack, c3, { stackPosition: "replacePreviousAction" })
    .map((item) => item.title), ["Kanban"]);
check("stack clear", pushController(stack, c3, { clearBreadcrumbs: true }).map((item) => item.title), ["Kanban"]);
check("stack index", pushController([c1, c2, c3], c2, { index: 0 }).map((item) => item.title), ["Orders", "Form"]);
check("stack invalid push", pushController(stack, null), stack);
check("stack pop", (() => { const p = popController(stack); return [p.stack.length, p.controller.title]; })(), [1, "Form"]);
check("stack pop empty", popController([]), { stack: [], controller: null });
check("stack empty current", currentController([]), null);
check("stack empty crumbs", breadcrumbsFor(null), []);
const full = Array.from({ length: 40 }, (_, index) => controllerForAction(window, { sequence: index + 1 }));
check("stack bound", pushController(full, c3).length, 32);
check("stack bound keeps newest", pushController(full, c3).at(-1).id, "controller-3");
check("stack crumbs bound", breadcrumbsFor(full).length, 32);

// ---- own history state ---------------------------------------------------------
check("controller state id", controllerState(c1), { action: "501", viewType: "list", resId: null });
check("controller state path", controllerState(controllerForAction({ ...window, path: "customer-invoices", id: undefined })),
    { action: "customer-invoices", viewType: "list", resId: null });
check("controller state xmlid", controllerState(controllerForAction({ ...window, xmlid: "sale.action_orders", id: undefined })),
    { action: "sale.action_orders", viewType: "list", resId: null });
check("controller state tag", controllerState(controllerForAction({ type: "ir.actions.client", tag: "mail.action_discuss" })),
    { action: "mail.action_discuss", viewType: "list", resId: null });
check("controller state no name", controllerState(controllerForAction({ type: "ir.actions.client" })), null);
check("controller state hostile", controllerState(null), null);
check("state admit", admitControllerState({ action: "501", viewType: "form", resId: 9 }),
    { action: "501", viewType: "form", resId: 9 });
check("state admit default view", admitControllerState({ action: "sale.action_orders" }).viewType, "list");
check("state admit hostile", [admitControllerState(null), admitControllerState({ action: "javascript:alert(1)" }),
    admitControllerState({ action: "x".repeat(200) })], Array(3).fill(null));
check("state admit res id", admitControllerState({ action: "1", resId: -2 }).resId, null);
check("stack state admit", admitActionStackState([{ action: "1" }, null, { action: "2", viewType: "form" }]),
    [{ action: "1", viewType: "list", resId: null }, { action: "2", viewType: "form", resId: null }]);
check("stack state bound", admitActionStackState(Array(50).fill({ action: "1" })).length, 32);
check("stack state hostile", admitActionStackState("x"), []);

// ---- replacement channel contract ----------------------------------------------
const service = {
    doAction() {}, doActionButton() {}, loadAction() {}, loadState() {}, restore() {}, switchView() {},
    get currentAction() { return null; }, get currentController() { return null; },
};
check("service contract", actionServiceContract(service), {
    methods: ["doAction", "doActionButton", "loadAction", "loadState", "restore", "switchView"],
    getters: ["currentAction", "currentController"], missing: [],
});
check("service contract missing", actionServiceContract({ doAction() {} }).missing,
    ["doActionButton", "loadAction", "loadState", "restore", "switchView"]);
check("service contract hostile", actionServiceContract(null).missing, ACTION_SERVICE_METHODS);

// ---- reverse gate helper --------------------------------------------------------
check("driver markers", driverMarkers('useBus(bus, ACTION_MANAGER_UPDATE, fn)'), ["ACTION_MANAGER_UPDATE"]);
check("driver markers multiple", driverMarkers('import { router } from "@web/core/browser/router"; ACTION_MANAGER:UPDATE'),
    ["ACTION_MANAGER:UPDATE", "@web/core/browser/router"]);
check("driver markers clean", driverMarkers('import { browser } from "@web/core/browser/browser";'), []);
check("driver markers hostile", [driverMarkers(null), driverMarkers(7)], [[], []]);

// ---- search query on controllers and history state -----------------------------
check("search query keys", SEARCH_QUERY_KEYS, ["search", "search_facets", "search_filters", "search_groupby"]);
check("search query admitted", admitSearchQuery({ search: "abc", search_filters: '["active"]', other: "x", empty: "" }),
    { search: "abc", search_filters: '["active"]' });
check("search query empty", admitSearchQuery({ other: "x" }), undefined);
check("search query hostile", [admitSearchQuery(null), admitSearchQuery("x"),
    admitSearchQuery({ search: 7 }), admitSearchQuery({ search: "a".repeat(2049) })], Array(4).fill(undefined));
check("search query bounds length", admitSearchQuery({ search: "a".repeat(2048) }).search.length, 2048);
const queryController = controllerForAction(window, { sequence: 5, query: { search_filters: '["active"]', search: "x".repeat(2049) } });
check("controller keeps bounded query", queryController.query, { search_filters: '["active"]' });
check("controller without query omits field", "query" in controller, false);
check("controller state keeps query", controllerState(queryController),
    { action: "501", viewType: "list", resId: null, query: { search_filters: '["active"]' } });
check("state admit keeps query", admitControllerState({ action: "501", viewType: "form", resId: 9, query: { search_groupby: '["state"]' } }),
    { action: "501", viewType: "form", resId: 9, query: { search_groupby: '["state"]' } });
check("state admit drops hostile query", admitControllerState({ action: "501", query: { bogus: "1" } }),
    { action: "501", viewType: "list", resId: null });

// ---- action dialog (target "new") ----------------------------------------------
check("dialog sizes", DIALOG_SIZES, { "extra-large": "xl", large: "lg", medium: "md", small: "sm" });
check("dialog sizes frozen", Object.isFrozen(DIALOG_SIZES), true);
const dialogAction = {
    type: "ir.actions.act_window", name: "Schedule Activity", res_model: "mail.activity.schedule",
    views: [[false, "form"]], target: "new", context: { active_model: "res.partner", active_id: 1 },
};
check("dialog info only new", [actionDialogInfo(window), actionDialogInfo(null), actionDialogInfo("x")], [null, null, null]);
check("dialog info act window", actionDialogInfo(dialogAction), {
    title: "Schedule Activity", size: "lg", header: true, footer: true,
    type: "ir.actions.act_window", bodyClass: "o_act_window",
});
check("dialog info size mapping", [
    actionDialogInfo({ ...dialogAction, context: { dialog_size: "medium" } }).size,
    actionDialogInfo({ ...dialogAction, context: { dialog_size: "extra-large" } }).size,
    actionDialogInfo({ ...dialogAction, context: { dialog_size: "small" } }).size,
    actionDialogInfo({ ...dialogAction, context: { dialog_size: "large" } }).size,
    actionDialogInfo({ ...dialogAction, context: { dialog_size: "giant" } }).size,
], ["md", "xl", "sm", "lg", "lg"]);
check("dialog info additional context", actionDialogInfo(dialogAction, { dialog_size: "medium" }).size, "md");
check("dialog info action context wins", actionDialogInfo({ ...dialogAction, context: { dialog_size: "small" } }, { dialog_size: "medium" }).size, "sm");
check("dialog info title variants", [
    actionDialogInfo({ ...dialogAction, name: ["Wizard", "Sub"] }).title,
    actionDialogInfo({ type: "ir.actions.act_window", target: "new" }).title,
    actionDialogInfo({ ...dialogAction, name: 7 }).title,
], ["Wizard", "Odoo", "7"]);
check("dialog info header footer flags", (() => {
    const info = actionDialogInfo({ ...dialogAction, context: { header: false, footer: false } });
    return [info.header, info.footer];
})(), [false, false]);
check("dialog info client action", actionDialogInfo({ type: "ir.actions.client", tag: "x.test", target: "new", name: "Client" }), {
    title: "Client", size: "lg", header: true, footer: true, type: "ir.actions.client", bodyClass: "",
});

const failed = checks.filter((item) => !item.ok);
console.log(`action manager pure replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exitCode = 1;
