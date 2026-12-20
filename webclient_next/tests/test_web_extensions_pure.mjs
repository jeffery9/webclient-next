// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the Odoo-style extension interfaces admission layer.
import { isDeepStrictEqual } from "node:util";
import {
    EXTENSION_LIMIT, CLIENT_ACTION_TARGETS, ACTION_PROP_KEYS, VIEW_DESCRIPTOR_KEYS,
    ACTION_MANAGER_UPDATE, LAZY_VIEW_BUNDLES, SHELL_STYLE_BUNDLES, EXTENSION_CONTRACTS,
    clientActionContract, admitActionHandlers, admitReportHandlers, viewSubType,
    viewJsClass, viewRootClasses,
    admitViewDescriptor, fieldRegistryKeys, admitFieldComponent, admitFieldEntry, admitViewWidget,
    viewWidgetEntryExtractProps, viewWidgetEntryClasses,
    admitViewExtensions, admitComponentOverrides, mergeComponentTable,
    contractById, contractsForCategory, contractsByLevel, admitActionManagerUpdate,
    standardFieldProps, fieldExtractProps, lazyViewBundle, shellStyleBundles,
    nativeFieldRecordCompatible, nativeRecordContract, admitNativeWidgetKey, x2manyListModel,
    nativeEmptyFieldValue,
    BUS_EVENT_NAMES, WEB_CLIENT_READY, CLEAR_UNCOMMITTED_CHANGES, SHARE_TARGET_READY_EVENT,
    admitErrorHandlers, runErrorHandlers, admitErrorDialogs, errorDialogFor,
    admitShareTargetItems, admitGroupConfigItems, admitKanbanExamples, admitSampleServer,
    admitLazyComponents, admitPublicComponents, admitFormatters, formatWithFormatter,
    APP_PUBLIC_COMPONENTS, LOGIN_PUBLIC_COMPONENTS,
    viewDescriptorProps, admitBusEvents, admitClearUncommittedCallbacks, clientActionFromState,
    STANDARD_VIEW_PROPS, viewArchInfo, standardViewProps, controllerConfig, viewControllerContract,
    runClearUncommittedCallbacks, clientActionStateUrl,
} from "../static/src/js/web_extensions_pure.js";

const checks = [];
const check = (name, got, want) => {
    const ok = isDeepStrictEqual(got, want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

class Component {}
class Screen extends Component {}
class Other extends Component {}
class Renderer extends Component {}
const action = { type: "ir.actions.client", tag: "mail.action_discuss", id: 12, params: { x: 1 } };
Screen.extractProps = (a) => ({ params: a.params, tag: a.tag });
Screen.displayName = "Discuss";
Screen.path = "discuss";
Screen.target = "current";

check("extension limit", EXTENSION_LIMIT, 64);
check("client action targets", CLIENT_ACTION_TARGETS.length, 5);
check("action prop keys", [ACTION_PROP_KEYS[0], ACTION_PROP_KEYS.at(-1)], ["action", "updateActionState"]);
check("view descriptor keys", [VIEW_DESCRIPTOR_KEYS[0], VIEW_DESCRIPTOR_KEYS[1]], ["type", "Controller"]);
const componentContract = clientActionContract(Screen, action, Component);
check("client action component", [componentContract.kind, componentContract.Component, componentContract.invoke], ["component", Screen, null]);
check("client action props", componentContract.props, { params: { x: 1 }, tag: "mail.action_discuss", x: 1, action, actionId: 12 });
check("client action statics", [componentContract.displayName, componentContract.path, componentContract.target], ["Discuss", "discuss", "current"]);
const fnAction = (env, a) => a.tag;
check("client action function", [clientActionContract(fnAction, action, Component).kind, clientActionContract(fnAction, action, Component).invoke], ["function", fnAction]);
check("client action no id", clientActionContract(fnAction, { tag: "x" }, Component).props.actionId, null);
check("client action hostile", [clientActionContract(null, action, Component), clientActionContract(Screen, null, Component), clientActionContract(Screen, action, null)], Array(3).fill(null));
class Throwing extends Component {}
Throwing.extractProps = () => { throw new Error("boom"); };
check("client action extract throws", clientActionContract(Throwing, action, Component), null);
class BadProps extends Component {}
BadProps.extractProps = () => [1];
check("client action extract shape", clientActionContract(BadProps, action, Component), null);
check("client action bad target", clientActionContract(Object.assign(class extends Component {}, { target: "bogus" }), action, Component).target, null);

const handlers = [["ir.actions.client", () => 1], ["*", () => 2], ["ir.actions.act_window", 3]];
check("action handlers", admitActionHandlers(handlers, "ir.actions.client").map((h) => h.key), ["ir.actions.client", "*"]);
check("action handlers wildcard", admitActionHandlers(handlers, "ir.actions.act_url").map((h) => h.key), ["*"]);
check("action handlers bound", admitActionHandlers(handlers, "*", 1).length, 1);
check("action handlers hostile", [admitActionHandlers(null, "x"), admitActionHandlers(handlers, 7)], [[], []]);
check("report handlers", admitReportHandlers(handlers).map((h) => h.key), ["ir.actions.client", "*"]);
check("report handlers bound", admitReportHandlers(handlers, 1).length, 1);
check("report handlers hostile", admitReportHandlers(null), []);

check("view sub type arch", viewSubType({ js_class: "mail.form" }, { jsClass: "x", type: "form" }), "mail.form");
check("view sub type props", [viewSubType({}, { jsClass: "special", type: "form" }), viewSubType(null, { type: "kanban" })], ["special", "kanban"]);
check("view sub type hostile", [viewSubType({ js_class: 7 }, {}), viewSubType({}, null)], [null, null]);
check("view js class arch over props", viewJsClass({ js_class: "stock_dashboard_kanban" }, { jsClass: "mail.form" }), "stock_dashboard_kanban");
check("view js class props and hostile", [viewJsClass({}, { jsClass: "special" }), viewJsClass(null, {}), viewJsClass({ js_class: 7 }, { jsClass: "ok" })], ["special", null, "ok"]);
check("view root classes", viewRootClasses({ js_class: "stock_dashboard_kanban", class: "o_stock_kanban" }, "kanban", "appweb-view appweb-kanban"), "appweb-view appweb-kanban o_kanban_view o_stock_dashboard_kanban_view o_stock_kanban");
check("view root classes props and hostile", [viewRootClasses({}, "form", "", "mail.form"), viewRootClasses(null, "bad type", "base")], ["o_form_view o_mail.form_view", "base"]);
check("view root classes registry membership", [
    viewRootClasses({ js_class: "crm_kanban" }, "kanban", "appweb-view", "crm_kanban", (name) => ["kanban", "crm_kanban"].includes(name)),
    viewRootClasses({ js_class: "unknown_kanban" }, "kanban", "appweb-view", "unknown_kanban", (name) => name === "kanban"),
    viewRootClasses({ js_class: "crm_kanban" }, "kanban", "appweb-view", "crm_kanban", () => { throw new Error("boom"); }),
], [
    "appweb-view o_kanban_view o_crm_kanban_view",
    "appweb-view o_kanban_view",
    "appweb-view",
]);
const descriptor = { type: "form", Controller: Screen, Renderer, buttonTemplate: "web.FormView.Buttons", searchMenuTypes: ["filter"] };
const admittedView = admitViewDescriptor(descriptor, ["form", "list"]);
check("view descriptor", [admittedView.type, admittedView.Controller, admittedView.Renderer], ["form", Screen, Renderer]);
check("view descriptor extras", [admittedView.buttonTemplate, admittedView.searchMenuTypes], ["web.FormView.Buttons", ["filter"]]);
check("view descriptor rejects", [admitViewDescriptor(descriptor, ["list"]), admitViewDescriptor({ type: "form" }, ["form"]), admitViewDescriptor({ type: "form", Controller: Screen, searchMenuTypes: "x" }, ["form"]), admitViewDescriptor(null, [])], Array(4).fill(null));

check("field keys", fieldRegistryKeys("many2one", "many2one_avatar_user", "form", "mail.form"),
    ["mail.form.many2one_avatar_user", "form.many2one_avatar_user", "many2one_avatar_user", "mail.form.many2one", "form.many2one", "many2one"]);
check("field keys default", fieldRegistryKeys("char", "", "list", ""), ["list.char", "char"]);
check("field keys bound", fieldRegistryKeys("char", "widget", "list", "js").length <= EXTENSION_LIMIT, true);
const fieldReg = {
    contains: (k) => ["form.many2one_avatar_user", "char"].includes(k),
    get: (k) => ({ "form.many2one_avatar_user": Screen, char: { component: Other } })[k],
};
check("field component prefixed", admitFieldComponent(fieldReg, fieldRegistryKeys("many2one", "many2one_avatar_user", "form", "")), { key: "form.many2one_avatar_user", Component: Screen });
check("field component shape", admitFieldComponent(fieldReg, ["char"]), { key: "char", Component: Other });
check("field entry descriptor", admitFieldEntry(fieldReg, ["form.many2one_avatar_user"]), { key: "form.many2one_avatar_user", entry: null, Component: Screen });
check("field entry object", admitFieldEntry({ contains: (k) => k === "x", get: () => ({ component: Other, supportedTypes: ["char"] }) }, ["x"]),
    { key: "x", entry: { component: Other, supportedTypes: ["char"] }, Component: Other });
check("field entry miss", [admitFieldEntry(fieldReg, ["none"]), admitFieldEntry(null, ["char"]), admitFieldEntry(fieldReg, null)], Array(3).fill(null));
check("field component miss", [admitFieldComponent(fieldReg, ["none"]), admitFieldComponent(null, ["char"]), admitFieldComponent(fieldReg, null)], Array(3).fill(null));
check("field component throwing", admitFieldComponent({ contains: () => { throw new Error("boom"); }, get: () => Screen }, ["char"]), null);
check("view widget", admitViewWidget({ get: (k) => k === "x" ? Screen : null }, "x"), { key: "x", Component: Screen });
check("view widget hostile", [admitViewWidget(null, "x"), admitViewWidget({ get: () => 1 }, "x"), admitViewWidget({ get: () => { throw new Error("boom"); } }, "x"), admitViewWidget({}, "")], Array(4).fill(null));
const widgetEntry = {
    get: (k) => k === "x" ? { component: Other, extractProps: (info, options) => ({ title: info.name, readonly: options.readonly }), additionalClasses: ["a", "bad class", "b"] } : null,
};
check("view widget object entry", admitViewWidget(widgetEntry, "x"), { key: "x", Component: Other });
check("view widget object entry hostile", [
    admitViewWidget({ get: () => ({ component: 1 }) }, "x"),
    admitViewWidget({ get: () => ({ extractProps: () => ({}) }) }, "x"),
    admitViewWidget({ get: () => [] }, "x"),
], Array(3).fill(null));
check("view widget entry extractProps", [
    viewWidgetEntryExtractProps(widgetEntry.get("x"), { name: "x" }, true),
    viewWidgetEntryExtractProps(widgetEntry.get("x"), { name: "x" }),
    viewWidgetEntryExtractProps({ extractProps: () => 7 }, { name: "x" }),
    viewWidgetEntryExtractProps({ extractProps: () => { throw new Error("boom"); } }, { name: "x" }),
    viewWidgetEntryExtractProps({ extractProps: (info) => ({ title: info.name }) }, null),
    viewWidgetEntryExtractProps(null, { name: "x" }),
], [
    { title: "x", readonly: true },
    { title: "x", readonly: false },
    {}, {}, {}, {},
]);
check("view widget entry classes", [
    viewWidgetEntryClasses(widgetEntry.get("x")),
    viewWidgetEntryClasses({ additionalClasses: "o_one o_two" }),
    viewWidgetEntryClasses({ additionalClasses: [1, "ok", "also-ok"] }),
    viewWidgetEntryClasses({ additionalClasses: "bad class!" }),
    viewWidgetEntryClasses(null),
], [["a", "b"], ["o_one", "o_two"], ["ok", "also-ok"], ["bad"], []]);

const scope = { viewType: "form", jsClass: "mail.form", model: "res.partner" };
const viewEntries = [
    ["generic", { Component: Screen, sequence: 10 }],
    ["scoped", { Component: Other, viewType: "form", model: "res.partner", isDisplayed: (env) => env === 1, props: { a: 1 } }],
    ["wrong", { Component: Screen, viewType: "list" }],
    ["hidden", { Component: Screen, isDisplayed: () => false }],
    ["broken", { Component: Screen, isDisplayed: () => { throw new Error("boom"); } }],
    ["wildcard", { Component: Renderer, viewType: "*", sequence: 5 }],
];
check("view extensions", admitViewExtensions(viewEntries, scope, 1).map((e) => e.key), ["wildcard", "generic", "scoped"]);
check("view extensions props", admitViewExtensions(viewEntries, scope, 1).at(-1).props, { a: 1 });
check("view extensions hidden env", admitViewExtensions(viewEntries, scope, 2).map((e) => e.key), ["wildcard", "generic"]);
check("view extensions bound", admitViewExtensions(viewEntries, scope, 1, 2).length, 2);
check("view extensions hostile", [admitViewExtensions(null, scope, 1), admitViewExtensions([["bad", {}]], scope, 1), admitViewExtensions([["", { Component: Screen }]], scope, 1)], [[], [], []]);
const overrideEntries = [["low", { target: "Systray", Component: Screen, sequence: 10 }], ["high", { target: "Systray", Component: Other, sequence: 20 }], ["new", { target: "Missing", Component: Renderer }], ["bad", { target: "Systray" }]];
check("overrides ordered", admitComponentOverrides(overrideEntries).map((o) => o.target), ["Systray", "Systray", "Missing"]);
const table = Object.freeze({ Systray: Screen, UserMenu: Screen });
const merged = mergeComponentTable(table, overrideEntries);
check("merge overrides", [merged.Systray, merged.UserMenu, merged.Missing], [Other, Screen, undefined]);
check("merge is pure", [Object.isFrozen(table), table.Systray, Object.hasOwn(merged, "Missing")], [true, Screen, false]);
check("merge hostile", [mergeComponentTable(null, null), mergeComponentTable(table, null)], [{}, { Systray: Screen, UserMenu: Screen }]);

// ---- extension contract specification (K01-K21) ----------------------------------
check("action manager event", ACTION_MANAGER_UPDATE, "ACTION_MANAGER:UPDATE");
check("lazy bundles", LAZY_VIEW_BUNDLES, ["web.assets_backend_lazy", "web.assets_backend_lazy_dark"]);
check("shell style bundles", SHELL_STYLE_BUNDLES.map((b) => b.bundle),
    ["web.assets_web_print", "web.assets_web_dark", "webclient_next.assets_web"]);
check("contracts frozen", Object.isFrozen(EXTENSION_CONTRACTS), true);
check("contracts sorted", EXTENSION_CONTRACTS.map((c) => c.id).join(","), [...EXTENSION_CONTRACTS].map((c) => c.id).sort().join(","));
check("contracts unique ids", new Set(EXTENSION_CONTRACTS.map((c) => c.id)).size, EXTENSION_CONTRACTS.length);
check("contract levels", ["L1", "L2", "L3"].map((level) => contractsByLevel(level).length), [27, 6, 7]);
check("contracts count", EXTENSION_CONTRACTS.length, 40);
check("K22-K39 defined", Array.from({ length: 18 }, (_, i) => "K" + (22 + i)).every((id) => contractById(id)), true);
check("decisions resolved", ["K32", "K33", "K34", "K36"].map((id) => contractById(id).level), ["L1", "L1", "L1", "L2"]);
check("contract by id", [contractById("K01").consumer, contractById("K16").level], ["AppActionContainer", "L3"]);
check("contract missing", [contractById("K99"), contractById(null)], [null, null]);
check("contracts for category", contractsForCategory("fields").map((c) => c.id), ["K07"]);
check("contracts for category hostile", [contractsForCategory(null), contractsByLevel("L4")], [[], []]);
check("L1 consumers", contractsByLevel("L1").every((c) => typeof c.consumer === "string" && c.consumer.length > 0), true);
check("L3 evidence", contractsByLevel("L3").every((c) => typeof c.evidence === "string"), true);

class Blank extends Component {}
const controller = new (class Controller extends Component {})();
const info = { id: 7, Component: Screen, componentProps: { action: {} }, fullscreen: true };
check("action manager update", (() => {
    const hit = admitActionManagerUpdate(info, Component);
    return [hit.id, hit.Component, hit.componentProps, hit.fullscreen];
})(), [7, Screen, { action: {} }, true]);
check("action manager blank component", admitActionManagerUpdate({ id: 8, Component: Blank }, Component).Component, Blank);
check("action manager no props", admitActionManagerUpdate({ id: 1, Component: Screen }, Component).componentProps, {});
check("action manager rejects", [
    admitActionManagerUpdate(null, Component), admitActionManagerUpdate(info, null),
    admitActionManagerUpdate({ Component: Screen }, Component),
    admitActionManagerUpdate({ id: -1, Component: Screen }, Component),
    admitActionManagerUpdate({ id: 1, Component: controller }, Component),
    admitActionManagerUpdate({ id: 1, Component: 7 }, Component),
], Array(6).fill(null));

const formAdapter = { fieldValue: () => 3 };
check("standard field props", standardFieldProps(formAdapter, "message_ids"), { name: "message_ids", record: formAdapter });
check("standard field props extras", standardFieldProps(formAdapter, "name", { readonly: true, id: "f1" }),
    { name: "name", record: formAdapter, readonly: true, id: "f1" });
check("standard field props false readonly", standardFieldProps(formAdapter, "x", { readonly: 0 }).readonly, false);
check("standard field props hostile", [
    standardFieldProps(null, "x"), standardFieldProps(formAdapter, 7),
    standardFieldProps(formAdapter, "a".repeat(200)), standardFieldProps(formAdapter, ""),
], Array(4).fill(null));
check("native field record compatible form adapter", nativeFieldRecordCompatible(formAdapter), false);
check("native field record compatible odoo record",
    nativeFieldRecordCompatible({ data: {}, fields: {}, model: {}, isFieldTranslatable: () => false }), true);
check("native field record compatible hostile", [
    nativeFieldRecordCompatible(null), nativeFieldRecordCompatible([]),
    nativeFieldRecordCompatible({ data: [], fields: {}, model: {}, isFieldTranslatable: () => false }),
    nativeFieldRecordCompatible({ data: {}, fields: null, model: {}, isFieldTranslatable: () => false }),
    nativeFieldRecordCompatible({ data: {}, fields: {}, model: null, isFieldTranslatable: () => false }),
    nativeFieldRecordCompatible({ data: {}, fields: {}, model: {} }),
], Array(6).fill(false));

// Rendering-layer compatibility: project the shell form adapter onto the Odoo
// Record contract so native field components can be mounted (L2/K15).
const shellSource = {
    record: { id: 7, values: { name: "Acme", amount: 42 }, fields: [
        { name: "name", type: "char", translate: true }, { name: "amount", type: "float" },
    ] },
    model: "sale.order",
    fieldValue: (n) => shellSource.record.values[n],
    editField: (n, v) => { shellSource.record.values[n] = v; },
    recordId: () => 7,
    isReadonly: () => false,
    context: () => ({ lang: "en_US" }),
};
const projected = nativeRecordContract(shellSource);
check("native record contract compatible", nativeFieldRecordCompatible(projected), true);
check("native record contract data", projected.data, { name: "Acme", amount: 42 });
check("native record contract fields", Object.keys(projected.fields), ["name", "amount"]);
check("native record contract model", [projected.model.name, projected.resModel], ["sale.order", "sale.order"]);
check("native record contract model hooks", Object.keys(projected.model.hooks),
    ["onRecordDiscarded", "onWillSaveRecord", "onRecordSaved"]);
const modelSeen = [];
projected.model.bus.addEventListener("NEED_LOCAL_CHANGES", (e) => modelSeen.push(e.detail));
projected.model.bus.dispatchEvent({ type: "NEED_LOCAL_CHANGES", detail: "html_editor" });
check("native record contract model bus", [modelSeen, projected.model.hooks.onRecordDiscarded()],
    [["html_editor"], undefined]);
check("native record contract translatable", [projected.isFieldTranslatable("name"), projected.isFieldTranslatable("amount")], [true, false]);
check("native record contract getFieldValue", projected.getFieldValue("amount"), 42);
projected.update({ amount: 99 });
check("native record contract update bridge", shellSource.record.values.amount, 99);
check("native record contract context", projected.context, { lang: "en_US" });
check("native record contract field context", projected.getFieldContext(), { lang: "en_US" });
check("native record contract disabled", nativeRecordContract(shellSource, false), null);
check("native record contract hostile", [
    nativeRecordContract(null), nativeRecordContract({}), nativeRecordContract([]),
], Array(3).fill(null));
check("native widget key empty allowlist", admitNativeWidgetKey("analytic_distribution", []), true);
check("native widget key explicit allowlist", [
    admitNativeWidgetKey("analytic_distribution", ["analytic_distribution"]),
    admitNativeWidgetKey("many2one_avatar", ["analytic_distribution"]),
], [true, false]);
check("native widget key wildcard", admitNativeWidgetKey("anything", ["*"]), true);
check("native widget key hostile", [
    admitNativeWidgetKey("", []), admitNativeWidgetKey(null, []), admitNativeWidgetKey("x", null),
], Array(3).fill(false));
class WithExtract extends Component {}
WithExtract.extractProps = (props) => ({ name: props.name, extra: 1 });
class ThrowingExtract extends Component {}
ThrowingExtract.extractProps = () => { throw new Error("boom"); };
class BadExtract extends Component {}
BadExtract.extractProps = () => [1];
check("field extract props", fieldExtractProps(WithExtract, { name: "x" }), { name: "x", extra: 1 });
check("field extract props absent", [fieldExtractProps(Other, {}), fieldExtractProps(null, {})], [{}, {}]);
check("field extract props failure", [fieldExtractProps(ThrowingExtract, {}), fieldExtractProps(BadExtract, {})], [{}, {}]);
const wideExtract = () => null;
wideExtract.extractProps = () => Object.fromEntries(Array(100).fill(0).map((_, i) => ["k" + i, i]));
check("field extract props bound", Object.keys(fieldExtractProps(wideExtract, {})).length, 64);
const objectExtract = { extractProps: (props) => ({ graphType: props.attrs.graph_type }) };
check("field extract props object entry", [
    fieldExtractProps(objectExtract, { attrs: { graph_type: "bar" } }),
    fieldExtractProps({ component: Other }, {}),
    fieldExtractProps({ extractProps: () => { throw new Error("boom"); } }, {}),
], [{ graphType: "bar" }, {}, {}]);
const dynamicExtract = { extractProps: (staticInfo, dynamicInfo) => ({ ctx: dynamicInfo.context }) };
check("field extract props dynamic info",
    fieldExtractProps(dynamicExtract, { name: "x" }, { context: { lang: "en_US" } }),
    { ctx: { lang: "en_US" } });

check("lazy view bundle", [lazyViewBundle("dark"), lazyViewBundle("light"), lazyViewBundle(null)],
    ["web.assets_backend_lazy_dark", "web.assets_backend_lazy", "web.assets_backend_lazy"]);
check("shell style light", shellStyleBundles("light").map((b) => [b.bundle, b.media]),
    [["web.assets_web_print", "print"], ["webclient_next.assets_web", "screen"]]);
check("shell style dark", shellStyleBundles("dark").map((b) => [b.bundle, b.media]),
    [["web.assets_web_print", "print"], ["web.assets_web_dark", "screen"]]);
check("shell style copy", (() => { const rows = shellStyleBundles(); rows[0].media = "x"; return shellStyleBundles()[0].media; })(), "print");

// ---- K22-K35: full-module admission surface ------------------------------------
check("bus event names", [BUS_EVENT_NAMES.length, BUS_EVENT_NAMES[0], BUS_EVENT_NAMES.at(-1)],
    [12, "ACTION_MANAGER:UPDATE", "CLEAR-UNCOMMITTED-CHANGES"]);
check("ready event", [WEB_CLIENT_READY, CLEAR_UNCOMMITTED_CHANGES, SHARE_TARGET_READY_EVENT],
    ["WEB_CLIENT_READY", "CLEAR-UNCOMMITTED-CHANGES", "WEB_CLIENT_READY"]);
check("view descriptor new keys",
    VIEW_DESCRIPTOR_KEYS.includes("buttonDialogTemplate") && VIEW_DESCRIPTOR_KEYS.includes("ControlPanel"), true);
const richView = { type: "form", Controller: Screen, SearchModel: Other, SearchPanel: Renderer, ControlPanel: Screen, buttonDialogTemplate: "web.Dialog.Buttons" };
const admittedRich = admitViewDescriptor(richView);
check("view descriptor extended keys",
    [admittedRich.SearchModel, admittedRich.SearchPanel, admittedRich.ControlPanel, admittedRich.buttonDialogTemplate],
    [Other, Renderer, Screen, "web.Dialog.Buttons"]);
check("view descriptor rejects new key", admitViewDescriptor({ type: "form", Controller: Screen, buttonDialogTemplate: 7 }), null);
check("view descriptor props", viewDescriptorProps(
    { info: "x", buttonTemplate: "generic" },
    { type: "form", Controller: Screen, props: (base, descr, config) => ({ Model: Renderer, buttonTemplate: "descriptor", from: config.from }) },
    { from: 1 }), { info: "x", buttonTemplate: "generic", Model: Renderer, from: 1 });
check("view descriptor props no function", viewDescriptorProps({ a: 1 }, descriptor), { a: 1 });
check("view descriptor props hostile", [viewDescriptorProps(null, richView), viewDescriptorProps({ a: 1 }, null)], [{}, { a: 1 }]);
check("view descriptor props throws", viewDescriptorProps({ a: 1 }, { type: "form", Controller: Screen, props: () => { throw new Error("boom"); } }), { a: 1 });
check("view descriptor props bad shape", viewDescriptorProps({ a: 1 }, { type: "form", Controller: Screen, props: () => [1] }), { a: 1 });

const errHandlers = [["beforeunload", () => null], ["pos", { fn: (e) => ({ handled: e }) }], ["bad", 3]];
check("error handlers", admitErrorHandlers(errHandlers).map((h) => h.key), ["beforeunload", "pos"]);
check("error handlers bound", admitErrorHandlers(errHandlers, 1).length, 1);
check("error handlers hostile", [admitErrorHandlers(null), admitErrorHandlers([["", () => 1]])], [[], []]);
check("run error handlers", (() => {
    const hit = runErrorHandlers(admitErrorHandlers(errHandlers), { x: 1 });
    return [hit.key, hit.result];
})(), ["pos", { handled: { x: 1 } }]);
check("run error handlers throwing",
    runErrorHandlers([{ key: "t", invoke: () => { throw new Error("boom"); } }, { key: "u", invoke: () => true }], null),
    { key: "u", result: true });
check("run error handlers hostile", [runErrorHandlers(null), runErrorHandlers([{ key: "x" }])], [null, null]);

const dialogs = [["ValidationError", Screen], ["AccessError", { Component: Other }], ["bad", 1]];
check("error dialogs", admitErrorDialogs(dialogs).map((d) => d.key), ["ValidationError", "AccessError"]);
check("error dialog for name", errorDialogFor(admitErrorDialogs(dialogs), { name: "ValidationError" }), Screen);
check("error dialog for string", errorDialogFor(admitErrorDialogs(dialogs), "AccessError"), Other);
check("error dialog miss", [errorDialogFor(admitErrorDialogs(dialogs), { name: "Nope" }), errorDialogFor(admitErrorDialogs(dialogs), null), errorDialogFor(null, "x")], Array(3).fill(null));

const share = [["low", { Component: Screen, sequence: 20, label: "Low" }], ["high", { Component: Other, isDisplayed: (env) => env === 1, sequence: 10 }], ["hidden", { Component: Renderer, isDisplayed: () => false }], ["bad", { Component: 3 }]];
check("share targets", admitShareTargetItems(share, 1).map((s) => s.key), ["high", "low"]);
check("share targets label", admitShareTargetItems(share, 1)[1].label, "Low");
check("share targets hidden", admitShareTargetItems(share, 2).map((s) => s.key), ["low"]);
check("share targets hostile", [admitShareTargetItems(null, 1), admitShareTargetItems(share, 1, 1).length], [[], 1]);

const groups = [["a", { label: "A", method: () => 1, sequence: 5, class: "c", icon: "fa" }], ["b", { label: "B", method: () => 2, isVisible: (env) => env === 1 }], ["bad", { label: "C" }], ["throw", { label: "D", method: () => 1, isVisible: () => { throw new Error("boom"); } }]];
check("group config items", admitGroupConfigItems(groups, 1).map((g) => g.key), ["a", "b"]);
check("group config shape", (() => { const g = admitGroupConfigItems(groups, 1)[0]; return [g.label, g.class, g.icon, typeof g.method]; })(), ["A", "c", "fa", "function"]);
check("group config hidden", admitGroupConfigItems(groups, 2).map((g) => g.key), ["a"]);
check("group config hostile", [admitGroupConfigItems(null, 1), admitGroupConfigItems(groups, 1, 1).length], [[], 1]);

const exampleReg = { get: (k) => k === "project.task" ? { examples: ["a.xml", "b.xml"] } : null };
check("kanban examples", admitKanbanExamples(exampleReg, "project.task"), ["a.xml", "b.xml"]);
check("kanban examples miss", [admitKanbanExamples(exampleReg, "x"), admitKanbanExamples(null, "project.task"), admitKanbanExamples(exampleReg, "")], [[], [], []]);
check("kanban examples throwing", admitKanbanExamples({ get: () => { throw new Error("boom"); } }, "project.task"), []);
check("kanban examples bound", admitKanbanExamples({ get: () => Array(100).fill("x") }, "project.task").length, 64);

const sampleReg = { get: (k) => k === "res.partner" ? () => ({ a: 1 }) : null };
check("sample server", (() => { const s = admitSampleServer(sampleReg, "res.partner"); return [s.key, typeof s.invoke]; })(), ["res.partner", "function"]);
check("sample server hostile", [admitSampleServer(sampleReg, ""), admitSampleServer(null, "x"), admitSampleServer({ get: () => 3 }, "x"), admitSampleServer({ get: () => { throw new Error("boom"); } }, "x")], Array(4).fill(null));

const lazyReg = { get: (C) => C === Screen ? { Header: Other, bad: 3 } : null };
check("lazy components", admitLazyComponents(lazyReg, Screen), { Header: Other });
check("lazy components invalid", [admitLazyComponents(null, Screen), admitLazyComponents(lazyReg, null), admitLazyComponents({ get: () => 3 }, Screen), admitLazyComponents({ get: () => { throw new Error("boom"); } }, Screen)], Array(4).fill({}));

check("public components", admitPublicComponents([["sign", Screen], ["meter", { Component: Other }], ["bad", 1]]).map((p) => p.key), ["sign", "meter"]);
check("public components hostile", [admitPublicComponents(null), admitPublicComponents([["", Screen]])], [[], []]);
const pub = [["web.user_switch", Screen], ["other", Other]];
check("public component hosts", [APP_PUBLIC_COMPONENTS, LOGIN_PUBLIC_COMPONENTS], [[], ["web.user_switch"]]);
check("public components login host", admitPublicComponents(pub, LOGIN_PUBLIC_COMPONENTS).map((p) => p.key), ["web.user_switch"]);
check("public components shell host", admitPublicComponents(pub, APP_PUBLIC_COMPONENTS), []);
check("public components named limit", admitPublicComponents(pub, ["other"], 0), []);

const fmts = [["float", (v) => v.toFixed(2)], ["date", { format: (v) => "D" + v, extractOptions: (o) => ({ sep: o.sep || ":" }) }], ["bad", 3]];
check("formatters", admitFormatters(fmts).map((f) => f.key), ["float", "date"]);
check("format value", formatWithFormatter(admitFormatters(fmts), "float", 1.234), "1.23");
check("format value options", formatWithFormatter(admitFormatters(fmts), "date", "x", { sep: "-" }), "Dx");
check("format value miss", [formatWithFormatter(admitFormatters(fmts), "char", "x"), formatWithFormatter(null, "float", 1), formatWithFormatter(admitFormatters(fmts), 7, 1)], Array(3).fill(null));
check("format value throws", formatWithFormatter([{ key: "x", invoke: () => { throw new Error("boom"); } }], "x", 1), null);
check("format options throws", formatWithFormatter([{ key: "x", invoke: () => 1, extractOptions: () => { throw new Error("boom"); } }], "x", 1), null);

check("bus events closed set", admitBusEvents({ "CLEAR-CACHES": () => 1, "NOT-AN-EVENT": () => 2, "FIELD_IS_DIRTY": 3 }).map((e) => e.name), ["CLEAR-CACHES"]);
check("bus events order", admitBusEvents({ "CLEAR-CACHES": () => 1, "ACTION_MANAGER:UPDATE": () => 2 }).map((e) => e.name), ["ACTION_MANAGER:UPDATE", "CLEAR-CACHES"]);
check("bus events allowed subset", admitBusEvents({ "CLEAR-CACHES": () => 1, "FIELD_IS_DIRTY": () => 2 }, ["FIELD_IS_DIRTY"]).map((e) => e.name), ["FIELD_IS_DIRTY"]);
check("bus events hostile", [admitBusEvents(null), admitBusEvents({}), admitBusEvents({ "CLEAR-CACHES": () => 1 }, [], 1)], [[], [], []]);

check("action manager clear", (() => { const c = admitActionManagerUpdate({}, Component); return [c.clear, c.id, c.Component]; })(), [true, null, null]);
check("action manager normal clear flag", admitActionManagerUpdate(info, Component).clear, false);
check("callbacks", admitClearUncommittedCallbacks([["a", () => 1], ["b", 2]]).map((c) => c.key), ["a"]);
check("callbacks hostile", [admitClearUncommittedCallbacks(null), admitClearUncommittedCallbacks([["a", () => 1]], 0)], [[], []]);

const actionReg = { contains: (k) => k === "mail.action_discuss", getEntries: () => [["stock_forecasted", { path: "forecasted" }]] };
check("client action state contains", clientActionFromState(actionReg, { action: "mail.action_discuss" }).tag, "mail.action_discuss");
check("client action state path", clientActionFromState(actionReg, { action: "forecasted" }).tag, "stock_forecasted");
check("client action state bare tag", clientActionFromState(actionReg, { action: "other.tag", active_id: 3, active_ids: [1, 2] }),
    { type: "ir.actions.client", tag: "other.tag", params: { action: "other.tag", active_id: 3, active_ids: [1, 2] }, context: { active_id: 3, active_ids: [1, 2] } });
check("client action state hostile", [clientActionFromState(null, { action: "x" }), clientActionFromState(actionReg, null), clientActionFromState(actionReg, { action: "nodot" }), clientActionFromState({}, { action: "x" })], Array(4).fill(null));

// ---- K32/K34/K36: bounded host contracts -------------------------------------------
check("standard view props shape", [STANDARD_VIEW_PROPS.length, STANDARD_VIEW_PROPS[0], STANDARD_VIEW_PROPS.at(-1), Object.isFrozen(STANDARD_VIEW_PROPS)],
    [6, "Model", "archInfo", true]);
check("arch info", viewArchInfo({ archInfo: { arch: "<form/>", activeActions: { create: 1 }, fields: { a: {} } } }, descriptor),
    { arch: "<form/>", activeActions: { create: 1 }, fields: { a: {} }, type: "form" });
check("arch info config", viewArchInfo({}, descriptor, { archInfo: { arch: "<tree/>" } }).arch, "<tree/>");
check("arch info hostile", [viewArchInfo(null, null), viewArchInfo({ archInfo: { arch: 7, fields: [] } }, null).fields],
    [{ arch: "", activeActions: {}, fields: {}, type: "" }, {}]);
const richDescriptor = { type: "form", Controller: Screen, Renderer, Model: Other, buttonTemplate: "web.FormView.Buttons", buttonDialogTemplate: "web.Dialog.Buttons" };
check("standard props", standardViewProps({ info: "x", buttonTemplate: "generic" }, richDescriptor, { archInfo: { arch: "<form/>" } }),
    { info: "x", buttonTemplate: "generic", Model: Other, Renderer, Compiler: null,
      buttonDialogTemplate: "web.Dialog.Buttons", archInfo: { arch: "<form/>", activeActions: {}, fields: {}, type: "form" } });
check("standard props hostile", [standardViewProps(null, null), standardViewProps({ a: 1 }, null)], [{}, { a: 1 }]);
const cfg = controllerConfig({ breadcrumbs: [1, 2], getDisplayName: () => "x", historyBack: () => 1, isReloadingController: () => false, extra: 3 });
check("controller config", [Object.keys(cfg), Object.isFrozen(cfg), cfg.breadcrumbs, typeof cfg.getDisplayName],
    [["breadcrumbs", "getDisplayName", "historyBack", "isReloadingController"], true, [1, 2], "function"]);
check("controller config hostile", [controllerConfig(null).breadcrumbs, controllerConfig(7).getDisplayName], [[], null]);
const contractDescriptor = { type: "form", Controller: Screen, Renderer, props: (base, descr, config) => ({ Model: Other, from: config.from }) };
const contract = viewControllerContract(contractDescriptor, { info: "x" }, { from: 1, archInfo: { arch: "<form/>" } });
check("controller contract", [contract.type, contract.Controller, contract.Renderer, contract.props.Model,
    contract.props.from, contract.props.info, contract.props.config === contract.config, contract.props.archInfo.arch],
    ["form", Screen, Renderer, Other, 1, "x", true, "<form/>"]);
check("controller contract standard keys", STANDARD_VIEW_PROPS.every((key) => Object.hasOwn(contract.props, key)), true);
check("controller contract hostile", [viewControllerContract(null, { a: 1 }), viewControllerContract({ type: "form" }, {})],
    Array(2).fill(null));
check("controller contract hostile props", viewControllerContract(contractDescriptor, 7).props.archInfo.type, "form");
check("clear callbacks all", await runClearUncommittedCallbacks([{ key: "a", invoke: () => 1 }, { key: "b", invoke: async () => 2 }]),
    { ok: true, count: 2 });
check("clear callbacks veto", await runClearUncommittedCallbacks([{ key: "a", invoke: () => 1 }, { key: "b", invoke: () => false }, { key: "c", invoke: () => 3 }]),
    { ok: false, count: 1 });
check("clear callbacks throw", await runClearUncommittedCallbacks([{ key: "a", invoke: () => { throw new Error("boom"); } }]),
    { ok: false, count: 0 });
check("clear callbacks bound", await runClearUncommittedCallbacks(Array(100).fill({ key: "a", invoke: () => 1 }), 2), { ok: true, count: 2 });
check("clear callbacks hostile", [await runClearUncommittedCallbacks(null), await runClearUncommittedCallbacks([1])],
    [{ ok: true, count: 0 }, { ok: true, count: 0 }]);
check("client action url path", clientActionStateUrl({ path: "discuss", tag: "mail.action_discuss" }, { x: 1 }),
    { key: "discuss", params: { x: 1 }, action: { path: "discuss", tag: "mail.action_discuss" } });
check("client action url id", clientActionStateUrl({ id: 12, tag: "x" }, {}),
    { key: "12", params: {}, action: { id: 12, tag: "x", path: "12" } });
check("client action url tag", [clientActionStateUrl({ tag: "x.y" }, { a: 1 }).key, clientActionStateUrl({ tag: "x.y" }).params], ["x.y", {}]);
check("client action url hostile", [clientActionStateUrl(null), clientActionStateUrl({ tag: 7 }), clientActionStateUrl({ path: "bad path!" })],
    Array(3).fill(null));

// Native x2many component host: relational list projection.
const listModel = x2manyListModel({
    rows: [{ id: 3, name: "A", display_type: "line_section" }, { name: "B" }],
    fields: { name: { type: "char" }, display_type: { type: "selection" } },
    resModel: "sale.order.line",
});
check("x2many list records", listModel.records.length, 2);
check("x2many list record shape", [
    listModel.records[0].id, listModel.records[0].data.name, listModel.records[0].resModel,
    listModel.records[1].id, listModel.records[1].isNew,
], [3, "A", "sale.order.line", false, true]);
check("x2many list counts", [listModel.count, listModel.offset, listModel.grouped], [2, 0, false]);
check("x2many list no-op commands", [
    await listModel.leaveEditMode(), await listModel.load(), await listModel.addNewRecordAtIndex(0),
], [true, true, true]);
const commandsSeen = [];
const bridgedList = x2manyListModel({ rows: [{ id: 9 }], resModel: "x" }, { onCommands: (c) => { commandsSeen.push(c); return true; } });
await bridgedList.applyCommands([[1, 9, { name: "z" }]]);
check("x2many list command bridge", commandsSeen, [[[1, 9, { name: "z" }]]]);
check("x2many list hostile", [
    x2manyListModel().records.length, x2manyListModel({ rows: "bad" }).records.length,
    x2manyListModel(null).count,
], [0, 0, 0]);
// Native module renderers register useBus(list.model.bus, ...): the projection
// must expose add/removeEventListener and dispatch to the registered listener.
const busSeen = [];
const busListener = (event) => busSeen.push(event.detail);
listModel.model.bus.addEventListener("NEED_LOCAL_CHANGES", busListener);
listModel.model.bus.dispatchEvent({ type: "NEED_LOCAL_CHANGES", detail: "module" });
check("x2many list bus", [busSeen, typeof listModel.model.bus.removeEventListener],
    [["module"], "function"]);
listModel.model.bus.removeEventListener("NEED_LOCAL_CHANGES", busListener);
listModel.model.bus.dispatchEvent({ type: "NEED_LOCAL_CHANGES", detail: "ignored" });
check("x2many list bus removal", busSeen, ["module"]);

// Native module field components may read a computed field before the shell
// has fetched it. Projection is bounded to list-valued fields and declared
// list-valued JSON widgets; a plain JSON field must not be fabricated.
check("native empty field value x2many", [nativeEmptyFieldValue({ kind: "one2many" }),
    nativeEmptyFieldValue({ kind: "many2many" }),
    nativeEmptyFieldValue({ kind: "many2one_reference" })], [[], [], []]);
check("native empty field value json widget", [nativeEmptyFieldValue({ kind: "json", widget: "sale-extra-totals" }),
    nativeEmptyFieldValue({ kind: "json", widget: "account-tax-totals-field" })], [[], null]);
check("native empty field value untouched", [nativeEmptyFieldValue({ kind: "json" }),
    nativeEmptyFieldValue({ kind: "json", widget: "other" }),
    nativeEmptyFieldValue({ kind: "char" }), nativeEmptyFieldValue(null)],
    [undefined, undefined, undefined, undefined]);

const failed = checks.filter((c) => !c.ok);
console.log(`extension interface pure vector replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exit(1);
