/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Pure admission for the replacement client's Odoo-style extension interfaces.
// No @odoo / @web imports: every rule here can be replayed offline.

export const EXTENSION_LIMIT = 64;
export const CLIENT_ACTION_TARGETS = Object.freeze(["current", "fullscreen", "new", "main", "self"]);
export const ACTION_PROP_KEYS = Object.freeze([
    "action", "actionId", "className", "globalState", "state", "resId", "updateActionState",
]);

/** Own OWL prop schemas. The native `action_plugin` and `standard_widget_props`
 *  assets are excluded from the shell bundle, so the OWL type helpers are
 *  injected by callers and this module stays framework-free. */
export function ownActionServiceProps(t) {
    return {
        action: t.object(),
        actionId: t.number().optional(),
        className: t.string().optional(),
        globalState: t.object().optional(),
        state: t.object().optional(),
        resId: t.or([t.number(), t.boolean()]).optional(),
        updateActionState: t.function().optional(),
    };
}
export function ownWidgetProps(t) {
    return { readonly: t.boolean().optional(), record: t.object() };
}
export const VIEW_DESCRIPTOR_KEYS = Object.freeze([
    "type", "Controller", "Renderer", "Model", "ArchParser", "props", "Compiler",
    "buttonTemplate", "searchMenuTypes", "SearchModel", "SearchPanel", "ControlPanel",
    "buttonDialogTemplate",
]);

/** K33/K34: bus events shared between web core and business modules. */
export const BUS_EVENT_NAMES = Object.freeze([
    "ACTION_MANAGER:UPDATE", "ACTION_MANAGER:UI-UPDATED", "WEB_CLIENT_READY",
    "CLEAR-CACHES", "RPC:RESPONSE", "FIELD_IS_DIRTY", "NEED_LOCAL_CHANGES",
    "FORM-CONTROLLER:FORM-IN-DIALOG:ADD", "FORM-CONTROLLER:FORM-IN-DIALOG:REMOVE",
    "WILL_SAVE_URGENTLY", "ACCIDENTAL_DISCARD", "CLEAR-UNCOMMITTED-CHANGES",
]);
export const WEB_CLIENT_READY = "WEB_CLIENT_READY";
export const CLEAR_UNCOMMITTED_CHANGES = "CLEAR-UNCOMMITTED-CHANGES";
export const SHARE_TARGET_READY_EVENT = WEB_CLIENT_READY;

/** Event emitted by Odoo's action plugin and consumed by an ActionContainer. */
export const ACTION_MANAGER_UPDATE = "ACTION_MANAGER:UPDATE";
export const LAZY_VIEW_BUNDLES = Object.freeze(["web.assets_backend_lazy", "web.assets_backend_lazy_dark"]);
export const SHELL_STYLE_BUNDLES = Object.freeze([
    { bundle: "web.assets_web_print", media: "print" },
    { bundle: "web.assets_web_dark", media: "screen" },
    { bundle: "webclient_next.assets_web", media: "screen" },
]);

/** The extension-contract specification as data: id -> level, consumer, evidence.
 *  Levels: L1 = direct consumer, L2 = adapter host, L3 = explicit boundary. */
export const EXTENSION_CONTRACTS = Object.freeze([
    { id: "K01", category: "ACTION_MANAGER:UPDATE", level: "L1", consumer: "AppActionContainer", evidence: "webclient/actions/action_container.js:9-25" },
    { id: "K01b", category: "action stack", level: "L2", consumer: "App", evidence: "webclient/actions/action_plugin.js" },
    { id: "K02", category: "services", level: "L1", consumer: "boot()/mountComponent", evidence: "core/services.js:7" },
    { id: "K03", category: "actions", level: "L1", consumer: "NativeActionScreen", evidence: "webclient/actions/action_plugin.js:1370-1397" },
    { id: "K04", category: "action_handlers", level: "L1", consumer: "App.executeOdooAction", evidence: "webclient/actions/action_plugin.js" },
    { id: "K05", category: "ir.actions.report handlers", level: "L1", consumer: "App.reportHandlerEntries", evidence: "webclient/actions/action_plugin.js:1422-1442" },
    { id: "K06", category: "views", level: "L1", consumer: "AppView.nativeViewDescriptor", evidence: "views/view.js:358-368" },
    { id: "K07", category: "fields", level: "L1", consumer: "RecordField.nativeComponent", evidence: "views/fields/field.js:115-136" },
    { id: "K08", category: "view_widgets", level: "L1", consumer: "AppView.nativeWidget", evidence: "views/widgets/widget.js:5,18-32" },
    { id: "K09", category: "main_components", level: "L1", consumer: "RegistryComponents", evidence: "core/main_components_container.js" },
    { id: "K10", category: "systray", level: "L1", consumer: "Systray.nativeItems", evidence: "webclient/navbar/navbar.js" },
    { id: "K11", category: "user_menuitems", level: "L1", consumer: "UserMenu.nativeItems", evidence: "webclient/user_menu/user_menu.js" },
    { id: "K12", category: "cogMenu", level: "L1", consumer: "CogMenu.loadRegistryItems", evidence: "search/cog_menu/cog_menu.js" },
    { id: "K13", category: "web.assets_backend_lazy", level: "L1", consumer: "AppView.loadLazyViewBundle", evidence: "views/view.js:362-366" },
    { id: "K14", category: "web.assets_web_print/web.assets_web_dark", level: "L1", consumer: "views/webclient_bootstrap.xml", evidence: "views/webclient_templates.xml:298,302" },
    { id: "K15", category: "standardFieldProps/extractProps", level: "L2", consumer: "RecordField.nativeProps", evidence: "views/fields/standard_field_props.js:11" },
    { id: "K16", category: "form_compilers", level: "L3", consumer: "webclient_next.view_extensions", evidence: "views/form/form_compiler.js:21,52" },
    { id: "K17", category: "debug/command_provider/formatters", level: "L3", consumer: "CommandPalette", evidence: "core/commands/command_service.js:38" },
    { id: "K18", category: "mail.*/discuss.*", level: "L3", consumer: "mail Store", evidence: "addons/mail/static/src" },
    { id: "K19", category: "web_tour.tours/public_components", level: "L3", consumer: "test assets", evidence: "web.assets_unit_tests" },
    { id: "K20", category: "web.assets_backend", level: "L1", consumer: "__manifest__.py", evidence: "odoo/tools/js_transpiler.py:98-106" },
    { id: "K21", category: "patch()/t-inherit web.*", level: "L3", consumer: "webclient_next.component_overrides", evidence: "core/utils/patch.js:71" },
    { id: "K22", category: "error_handlers", level: "L1", consumer: "App.errorHandlerEntries", evidence: "core/errors/error_handlers.js:26,176" },
    { id: "K23", category: "error_dialogs", level: "L1", consumer: "App.errorDialogFor", evidence: "core/errors/error_dialogs.js:317" },
    { id: "K24", category: "share_target_items", level: "L1", consumer: "App.shareTargetItems", evidence: "webclient/share_target/share_target_service.js:43,47" },
    { id: "K25", category: "group_config_items", level: "L1", consumer: "App.groupConfigItems", evidence: "views/view_components/group_config_menu.js:87" },
    { id: "K26", category: "kanban_examples", level: "L1", consumer: "AppView.kanbanExamples", evidence: "views/kanban/kanban_renderer.js:98" },
    { id: "K27", category: "sample_server", level: "L1", consumer: "AppView.sampleServer", evidence: "model/sample_server.js:141-146" },
    { id: "K28", category: "lazy_components", level: "L1", consumer: "AppView.lazyComponents", evidence: "core/lazy_component.js:19" },
    { id: "K29", category: "public_components", level: "L2", consumer: "App.publicComponents", evidence: "public/public_component_interaction.js:18" },
    { id: "K30", category: "formatters", level: "L1", consumer: "App.formatterEntries", evidence: "views/utils.js:144" },
    { id: "K31", category: "views descriptor keys", level: "L2", consumer: "admitViewDescriptor", evidence: "views/view.js:94-101" },
    { id: "K32", category: "view props chain", level: "L1", consumer: "AppView.viewControllerContract", evidence: "views/view.js:439" },
    { id: "K33", category: "bus events", level: "L1", consumer: "App.busEventSubscriptions", evidence: "core/errors/error_service.js:72" },
    { id: "K34", category: "ACTION_MANAGER:UPDATE {}", level: "L1", consumer: "AppActionContainer", evidence: "webclient/actions/action_plugin.js:1059" },
    { id: "K35", category: "client action state", level: "L1", consumer: "App.clientActionFromState", evidence: "webclient/actions/action_plugin.js:566-578" },
    { id: "K36", category: "client action URL roundtrip", level: "L2", consumer: "App.clientActionStateUrl", evidence: "webclient/actions/action_plugin.js:1906-1916" },
    { id: "K37", category: "asset/template boundary scale", level: "L3", consumer: "doc/webclient-next-spec.md", evidence: "web_enterprise/__manifest__.py:68" },
    { id: "K38", category: "declared differences", level: "L2", consumer: "doc/webclient-next-spec.md", evidence: "odoo-webclient-contract-audit.md:9.8-14" },
    { id: "K39", category: "module internal/test boundary", level: "L3", consumer: "doc/odoo-webclient-runtime-spec.md §11.8", evidence: "web_tour/__manifest__.py:34-37" },
].map(Object.freeze));

const KEY_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,127}$/;

function plainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function boundedKey(raw) {
    return typeof raw === "string" && KEY_RE.test(raw) ? raw : null;
}
function boundedFunction(raw) {
    return typeof raw === "function" ? raw : null;
}
function boundedAdmissible(raw) {
    return boundedFunction(raw) || (plainObject(raw) ? raw : null);
}
function boundedText(raw, max = 128) {
    return typeof raw === "string" && raw.length <= max ? raw : "";
}
function boundedSequence(raw) {
    return Number.isFinite(raw) ? raw : 50;
}

/** Normalize an `actions` registry item into a mountable or invokable contract. */
export function clientActionContract(entry, action, Component) {
    if (typeof entry !== "function" || !plainObject(action) || typeof Component !== "function") return null;
    const isComponent = Boolean(entry.prototype) && entry.prototype instanceof Component;
    let extracted = {};
    if (typeof entry.extractProps === "function") {
        try { extracted = entry.extractProps(action) || {}; } catch { return null; }
        if (!plainObject(extracted)) return null;
    }
    const displayName = typeof entry.displayName === "string" && entry.displayName.length <= 128
        ? entry.displayName : typeof entry.displayName === "number" ? String(entry.displayName) : "";
    const path = typeof entry.path === "string" && entry.path.length <= 128 ? entry.path : "";
    const target = CLIENT_ACTION_TARGETS.includes(entry.target) ? entry.target : null;
    return {
        kind: isComponent ? "component" : "function",
        Component: isComponent ? entry : null,
        invoke: isComponent ? null : entry,
        props: { ...extracted, ...(plainObject(action.params) ? action.params : {}), action, actionId: action.id ?? null },
        displayName,
        path,
        target,
    };
}

/** `action_handlers`: handlers keyed by action type (or the wildcard). */
export function admitActionHandlers(entries, actionType, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries) || typeof actionType !== "string") return [];
    const admitted = [];
    entries.forEach(([key, handler], index) => {
        if (admitted.length >= limit || typeof handler !== "function") return;
        if (key !== actionType && key !== "*") return;
        admitted.push({ key, index, invoke: handler });
    });
    return admitted;
}

/** `ir.actions.report handlers`: ordered short-circuit handlers. */
export function admitReportHandlers(entries, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    return entries.filter(([, handler]) => typeof handler === "function")
        .slice(0, limit).map(([key, invoke]) => ({ key, invoke }));
}

/** Odoo `loadView`: arch js_class > props.jsClass > props.type. */
export function viewSubType(archAttrs, props = {}) {
    const arch = plainObject(archAttrs) ? boundedKey(archAttrs.js_class) : null;
    const fromProps = plainObject(props) ? boundedKey(props.jsClass) : null;
    const type = plainObject(props) ? boundedKey(props.type) : null;
    return arch || fromProps || type || null;
}

/** Resolved view sub-type name (arch js_class > props.jsClass), or null. */
export function viewJsClass(archAttrs, props = {}) {
    const arch = plainObject(archAttrs) ? boundedKey(archAttrs.js_class) : null;
    const fromProps = plainObject(props) ? boundedKey(props.jsClass) : null;
    return arch || fromProps || null;
}

/** Odoo `computeViewClassName` contract: base classes, view type class,
 *  js_class class and the arch root classes. `hasView` (optional) is the
 *  `views` registry membership check: like Odoo, `o_<name>_view` is only
 *  emitted for a `viewType` or `js_class` the registry knows. */
export function viewRootClasses(archAttrs, viewType, base = "", jsClass = "", hasView = null) {
    const names = [];
    const known = (name) => {
        if (typeof hasView !== "function") return true;
        try { return Boolean(hasView(name)); } catch { return false; }
    };
    const push = (value) => {
        if (typeof value !== "string") return;
        for (const part of value.split(/\s+/)) if (part && !names.includes(part)) names.push(part);
    };
    push(base);
    if (typeof viewType === "string" && /^[a-z][a-z0-9_]*$/.test(viewType) && known(viewType)) push(`o_${viewType}_view`);
    const arch = plainObject(archAttrs) ? archAttrs : {};
    const klass = boundedKey(arch.js_class) || boundedKey(jsClass);
    if (klass && known(klass)) push(`o_${klass}_view`);
    if (typeof arch.class === "string") push(arch.class);
    return names.join(" ");
}

/** Validate an `views` registry descriptor without copying Odoo internals. */
export function admitViewDescriptor(descriptor, viewTypes = []) {
    if (!plainObject(descriptor)) return null;
    const type = boundedKey(descriptor.type);
    if (!type || (Array.isArray(viewTypes) && viewTypes.length && !viewTypes.includes(type))) return null;
    const Controller = boundedFunction(descriptor.Controller);
    if (!Controller) return null;
    for (const key of ["Renderer", "Model", "ArchParser", "Compiler", "props", "SearchModel", "SearchPanel", "ControlPanel"]) {
        if (descriptor[key] === undefined || descriptor[key] === null) continue;
        if (typeof descriptor[key] !== "function" && !plainObject(descriptor[key])) return null;
    }
    for (const key of ["buttonTemplate", "buttonDialogTemplate"]) {
        if (descriptor[key] !== undefined && descriptor[key] !== null && typeof descriptor[key] !== "string") return null;
    }
    if (descriptor.searchMenuTypes !== undefined && !Array.isArray(descriptor.searchMenuTypes)) return null;
    return {
        type,
        Controller,
        Renderer: boundedFunction(descriptor.Renderer),
        Model: boundedFunction(descriptor.Model),
        ArchParser: boundedFunction(descriptor.ArchParser),
        Compiler: boundedFunction(descriptor.Compiler),
        props: boundedFunction(descriptor.props),
        buttonTemplate: typeof descriptor.buttonTemplate === "string" ? descriptor.buttonTemplate : null,
        buttonDialogTemplate: typeof descriptor.buttonDialogTemplate === "string" ? descriptor.buttonDialogTemplate : null,
        searchMenuTypes: Array.isArray(descriptor.searchMenuTypes) ? [...descriptor.searchMenuTypes] : [],
        SearchModel: boundedAdmissible(descriptor.SearchModel),
        SearchPanel: boundedAdmissible(descriptor.SearchPanel),
        ControlPanel: boundedAdmissible(descriptor.ControlPanel),
    };
}

/** `getFieldFromRegistry` prefixes: js_class, view type, then bare keys. Like
 *  Odoo, the requested widget is searched across all prefixes first; only when
 *  no widget matches does the field type fall back across the same prefixes. */
export function fieldRegistryKeys(fieldType, widget, viewType, jsClass) {
    const prefixes = [];
    for (const prefix of [jsClass, viewType, ""]) {
        if (typeof prefix === "string" && prefix && boundedKey(prefix) && !prefixes.includes(prefix)) prefixes.push(prefix);
    }
    prefixes.push("");
    const keys = [];
    for (const part of [widget, fieldType]) {
        const key = boundedKey(part);
        if (!key) continue;
        for (const prefix of prefixes) {
            const candidate = prefix ? `${prefix}.${key}` : key;
            if (!keys.includes(candidate)) keys.push(candidate);
        }
    }
    return keys.slice(0, EXTENSION_LIMIT);
}

/** First registered field entry, or null (Odoo falls back to DefaultField). */
export function admitFieldEntry(registry, keys) {
    if (!registry || typeof registry.contains !== "function" || typeof registry.get !== "function") return null;
    if (!Array.isArray(keys)) return null;
    for (const key of keys.slice(0, EXTENSION_LIMIT)) {
        if (typeof key !== "string") continue;
        let value = null;
        try {
            if (!registry.contains(key)) continue;
            value = registry.get(key);
        } catch { continue; }
        if (typeof value === "function") return { key, entry: null, Component: value };
        if (plainObject(value) && typeof value.component === "function") {
            return { key, entry: value, Component: value.component };
        }
    }
    return null;
}

/** First registered field component, or null (Odoo falls back to DefaultField). */
export function admitFieldComponent(registry, keys) {
    const hit = admitFieldEntry(registry, keys);
    return hit ? { key: hit.key, Component: hit.Component } : null;
}

/** K15/K07: Odoo field components read the relational-model Record contract
 *  (`record.data`, `record.fields`, `record.model`). The WebClient Next form
 *  adapter only offers `fieldValue`/`editField`; admit a native component only
 *  when the adapter really exposes the Record contract. */
export function nativeFieldRecordCompatible(record) {
    if (!plainObject(record)) return false;
    const data = record.data;
    const fields = record.fields;
    if (data === null || typeof data !== "object" || Array.isArray(data)) return false;
    if (fields === null || typeof fields !== "object" || Array.isArray(fields)) return false;
    const model = record.model;
    if (model === null || typeof model !== "object") return false;
    return typeof record.isFieldTranslatable === "function";
}

/** L2/K15 rendering-layer compatibility: project the shell form adapter onto
 *  the minimal Odoo relational-model `Record` contract that native field
 *  components read (`record.data`, `record.fields`, `record.model`,
 *  `isFieldTranslatable`). The adapter only exposes `fieldValue`/`editField`
 *  and a `record` with `values`/`fields`, so this wrapper supplies the object
 *  shape without pretending to be a full Odoo Record. `enabled` is the
 *  opt-in gate: while false the shell keeps its own controls. The returned
 *  contract always passes `nativeFieldRecordCompatible` when `enabled` is
 *  true, so a caller can decide both steps with one pure function. */
export function nativeRecordContract(source, enabled = true) {
    if (!enabled || !plainObject(source) || !plainObject(source.record)) return null;
    const record = source.record;
    const data = record && plainObject(record.values) ? record.values : {};
    const fieldsList = record && Array.isArray(record.fields) ? record.fields : [];
    const fields = {};
    for (const field of fieldsList) {
        if (!plainObject(field) || typeof field.name !== "string" || !field.name) continue;
        fields[field.name] = field;
    }
    const resModel = typeof source.model === "string" ? source.model : "";
    // Native field components (html_editor's HtmlField, mail chatter patches,
    // ...) subscribe to `record.model.bus` and wrap `record.model.hooks`.
    // Supply bounded no-op contracts so their setup bodies run instead of
    // throwing on undefined model subobjects.
    const modelListeners = new Map();
    const bus = {
        addEventListener(type, listener) {
            if (typeof type !== "string" || typeof listener !== "function") return;
            if (!modelListeners.has(type)) modelListeners.set(type, new Set());
            modelListeners.get(type).add(listener);
        },
        removeEventListener(type, listener) {
            const bucket = modelListeners.get(type);
            if (bucket) bucket.delete(listener);
        },
        dispatchEvent(event) {
            const bucket = modelListeners.get(event && event.type);
            if (!bucket) return true;
            for (const listener of [...bucket]) {
                try { listener(event); } catch { /* isolated module listener */ }
            }
            return true;
        },
    };
    const hooks = {
        onRecordDiscarded: () => undefined,
        onWillSaveRecord: () => undefined,
        onRecordSaved: () => undefined,
    };
    const model = { name: resModel, resModel, allowTranslate: false, bus, hooks };
    const context = typeof source.context === "function" ? source.context() : {};
    const safeContext = plainObject(context) ? context : {};
    const fieldValue = typeof source.fieldValue === "function" ? source.fieldValue : () => undefined;
    const editField = typeof source.editField === "function" ? source.editField : () => undefined;
    const recordId = typeof source.recordId === "function" ? source.recordId : () => undefined;
    const isFieldTranslatable = (name) => Boolean(fields[boundedKey(name)]?.translate);
    const contract = {
        id: record ? record.id : undefined,
        resId: recordId(),
        resModel,
        model,
        fields,
        data,
        context: safeContext,
        readonly: typeof source.isReadonly === "function" ? Boolean(source.isReadonly()) : false,
        isNew: recordId() === undefined,
        isFieldTranslatable,
        isFieldInvalid: () => false,
        getFieldContext: () => safeContext,
        evalContext: data,
        evalContextWithVirtualIds: data,
        getFieldValue: (name) => fieldValue(name),
        update: (values) => {
            if (!plainObject(values)) return;
            for (const [name, value] of Object.entries(values)) editField(name, value);
        },
        // Shell adapter hooks kept for callers that want to bridge back.
        __shellAdapter: true,
    };
    return nativeFieldRecordCompatible(contract) ? contract : null;
}

/** Rendering-layer opt-in for a native field component key. `allowlist` is an
 *  ordered list of registry keys (or prefix `*`); an empty list admits every
 *  hit (the registry only carries business-module widgets in this shell),
 *  a non-empty list admits only listed keys, `*` alone admits all. */
export function admitNativeWidgetKey(key, allowlist) {
    if (typeof key !== "string" || !key) return false;
    if (!Array.isArray(allowlist)) return false;
    const list = allowlist;
    if (list.length === 0 || list.includes("*")) return true;
    return list.some((item) => typeof item === "string" && (item === key || item === "*"));
}

/** Minimal relational-model `list` projection for a native x2many field
 *  component mounted by the shell (e.g. account/sale `SectionAndNoteFieldOne2Many`).
 *  Business renderers read `list.records` (each with `data`/`fields`/`id`),
 *  `count`/`limit`/`offset`, and call command methods. Those methods are safe
 *  no-ops by default; when `onCommands` is supplied, commands are forwarded so
 *  the shell can apply them through its own editField path. Kept framework-free
 *  so it can be replayed offline. */
export function x2manyListModel(source = {}, options = {}) {
    const opts = plainObject(options) ? options : {};
    const src = plainObject(source) ? source : {};
    const rows = Array.isArray(src.rows) ? src.rows : [];
    const resModel = typeof src.resModel === "string" ? src.resModel : "";
    const fields = plainObject(src.fields) ? src.fields : {};
    const onCommands = typeof opts.onCommands === "function" ? opts.onCommands : null;
    const limit = Number.isFinite(opts.limit) && opts.limit > 0 ? opts.limit : rows.length || 80;
    const offset = Number.isFinite(opts.offset) && opts.offset >= 0 ? opts.offset : 0;
    const records = rows.map((row, index) => {
        const safe = plainObject(row) ? row : {};
        const id = Number.isSafeInteger(safe.id) && safe.id > 0 ? safe.id : false;
        return {
            id,
            resId: id,
            resModel,
            data: plainObject(safe) ? safe : {},
            fields,
            evalContext: safe,
            isNew: id === false,
            selected: false,
            index,
        };
    });
    const dispatch = (commands) => {
        if (!onCommands || !Array.isArray(commands)) return Promise.resolve(true);
        try { return Promise.resolve(onCommands(commands)); }
        catch { return Promise.resolve(false); }
    };
    // Native list/renderer patches register on `list.model.bus` with
    // `useBus`, which needs `addEventListener`/`removeEventListener`. Supply
    // a bounded, framework-free event target so module bodies keep running.
    const listeners = new Map();
    const bus = {
        addEventListener(type, listener) {
            if (typeof type !== "string" || typeof listener !== "function") return;
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(listener);
        },
        removeEventListener(type, listener) {
            const bucket = listeners.get(type);
            if (bucket) bucket.delete(listener);
        },
        dispatchEvent(event) {
            const type = event && event.type;
            const bucket = listeners.get(type);
            if (!bucket) return true;
            for (const listener of [...bucket]) {
                try { listener(event); } catch { /* isolated module listener */ }
            }
            return true;
        },
    };
    const model = { bus, resModel, records, count: rows.length };
    return {
        records,
        model,
        resModel,
        count: rows.length,
        limit,
        offset,
        grouped: false,
        async leaveEditMode() { return true; },
        async load() { return true; },
        async addNewRecordAtIndex(index, values = {}) {
            const at = Number.isInteger(index) && index >= 0 ? index : records.length;
            return dispatch([[0, 0, plainObject(values) ? values : {}]]);
        },
        async applyCommands(commands) { return dispatch(commands); },
        async duplicateRecords(recs, options = {}) {
            const ids = Array.isArray(recs) ? recs.filter((r) => plainObject(r) && r.id).map((r) => r.id) : [];
            return dispatch(ids.map((id) => [0, 0, { id, ...(plainObject(options) ? {} : {}) }]));
        },
        async delete(record) { return dispatch([[2, record && record.id ? record.id : 0, 0]]); },
        async forget(record) { return dispatch([[3, record && record.id ? record.id : 0, 0]]); },
    };
}

/** `view_widgets`: name -> component or `{component, extractProps, ...}`, used by `<widget name="..."/>`. */
export function admitViewWidget(registry, name) {
    const key = boundedKey(name);
    if (!key || !registry || typeof registry.get !== "function") return null;
    let value = null;
    try { value = registry.get(key); } catch { return null; }
    if (typeof value === "function") return { key, Component: value };
    if (plainObject(value) && typeof value.component === "function") return { key, Component: value.component };
    return null;
}
/** Dynamic props of a native `view_widgets` entry: `extractProps(widgetInfo, {readonly})`, bounded. */
export function viewWidgetEntryExtractProps(entry, widgetInfo, readonly = false) {
    if (!plainObject(entry) || typeof entry.extractProps !== "function") return {};
    if (!plainObject(widgetInfo)) return {};
    let extracted = null;
    try { extracted = entry.extractProps(widgetInfo, { readonly: Boolean(readonly) }); } catch { return {}; }
    if (!plainObject(extracted)) return {};
    return Object.fromEntries(Object.entries(extracted).slice(0, EXTENSION_LIMIT));
}
/** Static classes declared by a native `view_widgets` entry (`additionalClasses`). */
export function viewWidgetEntryClasses(entry) {
    if (!plainObject(entry)) return [];
    const raw = entry.additionalClasses;
    const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/\s+/) : [];
    return items
        .filter((item) => typeof item === "string" && /^[A-Za-z0-9_:-]{1,64}$/.test(item))
        .slice(0, EXTENSION_LIMIT);
}

/** Declarative view extension slots: match view type / js_class / model. */
export function admitViewExtensions(entries, scope = {}, env = null, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const wanted = plainObject(scope) ? scope : {};
    const admitted = [];
    entries.forEach(([key, entry]) => {
        if (admitted.length >= limit || !boundedKey(key) || !plainObject(entry)) return;
        const Component = boundedFunction(entry.Component);
        if (!Component) return;
        for (const dimension of ["viewType", "jsClass", "model"]) {
            const value = entry[dimension];
            if (value === undefined || value === null || value === "*") continue;
            if (typeof value !== "string" || value !== wanted[dimension]) return;
        }
        if (typeof entry.isDisplayed === "function") {
            let visible = false;
            try { visible = Boolean(entry.isDisplayed(env, wanted)); } catch { return; }
            if (!visible) return;
        }
        const sequence = Number.isFinite(entry.sequence) ? entry.sequence : 50;
        admitted.push({ key, Component, props: plainObject(entry.props) ? entry.props : {}, sequence });
    });
    return admitted.sort((a, b) => a.sequence - b.sequence);
}

/** Overrides for named components: the last (highest sequence) wins. */
export function admitComponentOverrides(entries, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    entries.forEach(([key, entry]) => {
        if (admitted.length >= limit || !plainObject(entry)) return;
        const target = boundedKey(entry.target || key);
        const Component = boundedFunction(entry.Component);
        if (!target || !Component) return;
        const sequence = Number.isFinite(entry.sequence) ? entry.sequence : 50;
        admitted.push({ target, Component, sequence });
    });
    return admitted.sort((a, b) => a.sequence - b.sequence);
}

/** Pure merge of a component table; only existing names can be overridden. */
export function mergeComponentTable(table, overrides) {
    const merged = plainObject(table) ? { ...table } : {};
    for (const override of admitComponentOverrides(overrides)) {
        if (Object.hasOwn(merged, override.target)) merged[override.target] = override.Component;
    }
    return merged;
}

/** Look up one declared contract, or the contracts for a registry category/bus event. */
export function contractById(id) {
    return EXTENSION_CONTRACTS.find((contract) => contract.id === id) || null;
}
export function contractsForCategory(category) {
    if (typeof category !== "string") return [];
    return EXTENSION_CONTRACTS.filter((contract) => contract.category === category);
}
export function contractsByLevel(level) {
    if (level !== "L1" && level !== "L2" && level !== "L3") return [];
    return EXTENSION_CONTRACTS.filter((contract) => contract.level === level);
}

/** Admit the detail of ACTION_MANAGER:UPDATE without reproducing Odoo's action stack. */
export function admitActionManagerUpdate(detail, Component) {
    if (!plainObject(detail) || typeof Component !== "function") return null;
    // K34/D08: Odoo uses an empty detail to clear the action container.
    if (Object.keys(detail).length === 0) {
        return { id: null, Component: null, componentProps: {}, fullscreen: false, clear: true };
    }
    if (!Number.isFinite(detail.id) || detail.id < 0) return null;
    const Candidate = boundedFunction(detail.Component);
    if (!Candidate || !Candidate.prototype || !(Candidate.prototype instanceof Component)) return null;
    return {
        id: detail.id,
        Component: Candidate,
        componentProps: plainObject(detail.componentProps) ? detail.componentProps : {},
        fullscreen: Boolean(detail.fullscreen),
        clear: false,
    };
}

/** Odoo standardFieldProps = {name, record, readonly?, id?}; record is the
 *  WebClient Next form adapter, not an Odoo relational-model Record (L2/K15). */
export function standardFieldProps(record, name, options = {}) {
    const fieldName = boundedKey(name);
    if (!fieldName || !record || (typeof record !== "object" && typeof record !== "function")) return null;
    const opts = plainObject(options) ? options : {};
    const props = { name: fieldName, record };
    if (opts.readonly !== undefined && opts.readonly !== null) props.readonly = Boolean(opts.readonly);
    const id = boundedKey(opts.id);
    if (id) props.id = id;
    return props;
}

// Some business field components read `record.data[name]` before the shell has
// fetched a computed field. Only declared JSON widgets get a projection; every
// other field keeps `undefined` so no module silently sees a fabricated shape.
// `sale-extra-totals` iterates a list, while `account-tax-totals-field` calls
// JSON.parse(JSON.stringify(value)) and needs a nullish-but-parseable value.
const NATIVE_JSON_WIDGET_EMPTY_VALUES = new Map([
    ["sale-extra-totals", () => []],
    ["account-tax-totals-field", () => null],
]);

/** Bounded empty value projected into a native field component's record. */
export function nativeEmptyFieldValue(field) {
    if (!plainObject(field)) return undefined;
    const kind = field.kind || "";
    if (kind === "one2many" || kind === "many2many" || kind === "many2one_reference") return [];
    if (kind === "json" && NATIVE_JSON_WIDGET_EMPTY_VALUES.has(field.widget)) {
        return NATIVE_JSON_WIDGET_EMPTY_VALUES.get(field.widget)();
    }
    return undefined;
}

/** Field component extractProps, bounded and failure-isolated. Accepts both a
 *  component function carrying `extractProps` and a `fields` registry entry
 *  object `{ component, extractProps }`. The optional `dynamicInfo` mirrors
 *  Odoo's `extractProps(staticInfo, dynamicInfo)` signature used by x2many
 *  descriptors (context/domain). */
export function fieldExtractProps(entry, props, dynamicInfo) {
    const extract = typeof entry === "function"
        ? (typeof entry.extractProps === "function" ? entry.extractProps : null)
        : (plainObject(entry) && typeof entry.extractProps === "function" ? entry.extractProps : null);
    if (!extract) return {};
    let extracted = null;
    try { extracted = extract.call(entry, props, dynamicInfo); } catch { return {}; }
    if (!plainObject(extracted)) return {};
    return Object.fromEntries(Object.entries(extracted).slice(0, EXTENSION_LIMIT));
}

/** View.js lazy bundle selection: dark colour scheme has its own bundle. */
export function lazyViewBundle(colorScheme) {
    return colorScheme === "dark" ? LAZY_VIEW_BUNDLES[1] : LAZY_VIEW_BUNDLES[0];
}

/** CSS-only shell style calls: print always, dark replaces the light CSS call. */
export function shellStyleBundles(colorScheme) {
    const dark = colorScheme === "dark";
    return SHELL_STYLE_BUNDLES.filter((entry) => dark
        ? entry.bundle !== "webclient_next.assets_web"
        : entry.bundle !== "web.assets_web_dark")
        .map((entry) => ({ ...entry }));
}

// ---- K22-K35: bounded admission for the full-module contract surface ------------

/** K22: ordered error handlers; entries may be a function or { fn }. */
export function admitErrorHandlers(entries, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    entries.forEach(([key, entry], index) => {
        if (admitted.length >= limit || !boundedKey(key)) return;
        const invoke = boundedFunction(entry) || (plainObject(entry) && boundedFunction(entry.fn));
        if (invoke) admitted.push({ key, index, invoke });
    });
    return admitted;
}

/** K22: first truthy handler wins; a throwing handler is isolated. */
export function runErrorHandlers(handlers, error, env = null) {
    if (!Array.isArray(handlers)) return null;
    for (const handler of handlers.slice(0, EXTENSION_LIMIT)) {
        if (!plainObject(handler) || typeof handler.invoke !== "function") continue;
        let result = null;
        try { result = handler.invoke(error, env); } catch { continue; }
        if (result) return { key: handler.key, result };
    }
    return null;
}

/** K23: error_dialogs maps an exception name to a dialog component. */
export function admitErrorDialogs(entries, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    entries.forEach(([key, entry]) => {
        if (admitted.length >= limit || !boundedKey(key)) return;
        const Component = boundedFunction(entry)
            || (plainObject(entry) && boundedFunction(entry.Component));
        if (Component) admitted.push({ key, Component });
    });
    return admitted;
}

export function errorDialogFor(admitted, error) {
    if (!Array.isArray(admitted)) return null;
    const name = typeof error === "string" ? error
        : plainObject(error) && typeof error.name === "string" ? error.name : "";
    if (!name) return null;
    const hit = admitted.find((entry) => plainObject(entry) && entry.key === name);
    return hit ? hit.Component : null;
}

/** K24: share_target_items consumed once on WEB_CLIENT_READY. */
export function admitShareTargetItems(entries, env = null, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    entries.forEach(([key, entry]) => {
        if (admitted.length >= limit || !boundedKey(key) || !plainObject(entry)) return;
        const Component = boundedFunction(entry.Component);
        if (!Component) return;
        if (typeof entry.isDisplayed === "function") {
            let visible = false;
            try { visible = Boolean(entry.isDisplayed(env)); } catch { return; }
            if (!visible) return;
        }
        admitted.push({
            key, Component, label: boundedText(entry.label),
            sequence: boundedSequence(entry.sequence),
        });
    });
    return admitted.sort((a, b) => a.sequence - b.sequence);
}

/** K25: group_config_items of { label, isVisible, class, icon, method }. */
export function admitGroupConfigItems(entries, env = null, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    entries.forEach(([key, entry]) => {
        if (admitted.length >= limit || !plainObject(entry)) return;
        const label = boundedText(entry.label);
        const method = boundedFunction(entry.method);
        if (!label || !method) return;
        if (typeof entry.isVisible === "function") {
            let visible = false;
            try { visible = Boolean(entry.isVisible(env)); } catch { return; }
            if (!visible) return;
        }
        admitted.push({
            key: boundedKey(key) || "", label, method,
            class: boundedText(entry.class), icon: boundedText(entry.icon),
            sequence: boundedSequence(entry.sequence),
        });
    });
    return admitted.sort((a, b) => a.sequence - b.sequence);
}

/** K26: kanban_examples.get(model) returns bounded example paths. */
export function admitKanbanExamples(registry, model) {
    const key = boundedKey(model);
    if (!key || !registry || typeof registry.get !== "function") return [];
    let value = null;
    try { value = registry.get(key, null); } catch { return []; }
    const list = Array.isArray(value) ? value
        : plainObject(value) && Array.isArray(value.examples) ? value.examples : [];
    return list.filter((entry) => typeof entry === "string" && entry.length <= 128)
        .slice(0, EXTENSION_LIMIT);
}

/** K27: sample_server.get(model) yields a bounded sample-data factory. */
export function admitSampleServer(registry, model) {
    const key = boundedKey(model);
    if (!key || !registry || typeof registry.get !== "function") return null;
    let entry = null;
    try { entry = registry.get(key, null); } catch { return null; }
    const invoke = boundedFunction(entry) || (plainObject(entry) && boundedFunction(entry.invoke));
    return invoke ? { key, invoke } : null;
}

/** K28: lazy_components.get(Component) yields lazily loaded components. */
export function admitLazyComponents(registry, Component, limit = EXTENSION_LIMIT) {
    if (!registry || typeof registry.get !== "function" || typeof Component !== "function") return {};
    let entries = null;
    try { entries = registry.get(Component); } catch { return {}; }
    if (!plainObject(entries)) return {};
    const admitted = {};
    for (const [key, value] of Object.entries(entries).slice(0, limit)) {
        if (!boundedKey(key)) continue;
        const lazy = boundedFunction(value) || (plainObject(value) && boundedFunction(value.Component));
        if (lazy) admitted[key] = lazy;
    }
    return admitted;
}

/**
 * K29 (L2): named public_components consumers a page actually hosts. Native
 * entries are mounted from <owl-component name="..."> on public pages
 * (public_component_interaction.js:5-18) and expect their page anchors, e.g.
 * web.user_switch reads form.oe_login_form, input#login and label.form-label.
 * The internal shell has no such anchor, so it hosts none of them; the sign-in
 * page hosts the one named consumer whose anchors its markup provides.
 */
export const APP_PUBLIC_COMPONENTS = Object.freeze([]);
export const LOGIN_PUBLIC_COMPONENTS = Object.freeze(["web.user_switch"]);

/** K29 (L2): bounded public_components admission, optionally by named host. */
export function admitPublicComponents(entries, allowedNames = null, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    entries.forEach(([key, entry]) => {
        if (admitted.length >= limit || !boundedKey(key)) return;
        if (Array.isArray(allowedNames) && !allowedNames.includes(key)) return;
        const Component = boundedFunction(entry)
            || (plainObject(entry) && boundedFunction(entry.Component));
        if (Component) admitted.push({ key, Component });
    });
    return admitted;
}

/** K30: formatters.get(field.type) with extractOptions support. */
export function admitFormatters(entries, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    entries.forEach(([key, entry]) => {
        if (admitted.length >= limit || !boundedKey(key)) return;
        const invoke = boundedFunction(entry) || (plainObject(entry) && boundedFunction(entry.format));
        if (!invoke) return;
        admitted.push({
            key, invoke,
            extractOptions: plainObject(entry) ? boundedFunction(entry.extractOptions) : null,
        });
    });
    return admitted;
}

export function formatWithFormatter(admitted, fieldType, value, options = {}) {
    if (!Array.isArray(admitted) || typeof fieldType !== "string") return null;
    const hit = admitted.find((entry) => plainObject(entry) && entry.key === fieldType);
    if (!hit || typeof hit.invoke !== "function") return null;
    const opts = plainObject(options) ? { ...options } : {};
    if (hit.extractOptions) {
        let extracted = null;
        try { extracted = hit.extractOptions(opts); } catch { return null; }
        if (!plainObject(extracted)) return null;
        Object.assign(opts, Object.fromEntries(Object.entries(extracted).slice(0, EXTENSION_LIMIT)));
    }
    try { return hit.invoke(value, opts); } catch { return null; }
}

/** K31/K32: bounded descr.props(viewProps, descr, config) with generic props
 *  taking priority over the descriptor's default button templates. */
export function viewDescriptorProps(viewProps, descriptor, config = {}) {
    const base = plainObject(viewProps) ? { ...viewProps } : {};
    const admitted = admitViewDescriptor(descriptor);
    if (!admitted || !admitted.props) return base;
    let extra = null;
    try { extra = admitted.props(base, admitted, plainObject(config) ? config : {}); } catch { return base; }
    if (!plainObject(extra)) return base;
    const merged = { ...base, ...Object.fromEntries(Object.entries(extra).slice(0, EXTENSION_LIMIT)) };
    for (const key of ["buttonTemplate", "buttonDialogTemplate"]) {
        if (base[key] !== undefined) merged[key] = base[key];
    }
    return merged;
}

/** K33: subscriptions limited to the declared bus-event closed set. */
export function admitBusEvents(subscriptions, allowed = BUS_EVENT_NAMES, limit = EXTENSION_LIMIT) {
    if (!plainObject(subscriptions)) return [];
    const names = Array.isArray(allowed) ? allowed.filter((name) => BUS_EVENT_NAMES.includes(name)) : [];
    const admitted = [];
    for (const [name, invoke] of Object.entries(subscriptions).slice(0, EXTENSION_LIMIT)) {
        if (admitted.length >= limit || !names.includes(name) || typeof invoke !== "function") continue;
        admitted.push({ name, invoke });
    }
    return admitted.sort((a, b) => BUS_EVENT_NAMES.indexOf(a.name) - BUS_EVENT_NAMES.indexOf(b.name));
}

/** K34: callbacks collected before an action leaves a dirty form. */
export function admitClearUncommittedCallbacks(entries, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(entries)) return [];
    const admitted = [];
    entries.forEach(([key, invoke]) => {
        if (admitted.length >= limit || typeof invoke !== "function") return;
        admitted.push({ key: boundedKey(key) || "", invoke });
    });
    return admitted;
}

/** K35: reverse lookup of a client action from URL state (contains / path / tag). */
export function clientActionFromState(registry, state) {
    if (!registry || !plainObject(state)) return null;
    const raw = typeof state.action === "string" ? state.action : "";
    if (!raw) return null;
    let tag = "";
    if (typeof registry.contains === "function") {
        let hit = false;
        try { hit = Boolean(registry.contains(raw)); } catch { hit = false; }
        if (hit) tag = boundedKey(raw) || "";
    }
    if (!tag && typeof registry.getEntries === "function") {
        let entries = null;
        try { entries = registry.getEntries(); } catch { entries = null; }
        if (Array.isArray(entries)) {
            const found = entries.slice(0, EXTENSION_LIMIT)
                .find(([, entry]) => plainObject(entry) && entry.path === raw);
            if (found) tag = boundedKey(found[0]) || "";
        }
    }
    if (!tag && raw.includes(".")) tag = boundedKey(raw) || "";
    if (!tag) return null;
    const context = plainObject(state.context) ? { ...state.context } : {};
    if (Number.isFinite(state.active_id)) context.active_id = state.active_id;
    if (Array.isArray(state.active_ids)) {
        context.active_ids = state.active_ids.filter((id) => Number.isFinite(id)).slice(0, EXTENSION_LIMIT);
    }
    return { type: "ir.actions.client", tag, params: state, context };
}

// ---- K32/K34/K36: bounded hosts for the remaining implementation layer ----------

/** Standard props a native/third-party Controller receives (L07-L09). */
export const STANDARD_VIEW_PROPS = Object.freeze([
    "Model", "Renderer", "Compiler", "buttonTemplate", "buttonDialogTemplate", "archInfo",
]);

/** K32/L: bounded archInfo shape with activeActions and field metadata. */
export function viewArchInfo(viewProps, descriptor, config = {}) {
    const admitted = admitViewDescriptor(descriptor);
    const props = plainObject(viewProps) ? viewProps : {};
    const scope = plainObject(config) ? config : {};
    const source = plainObject(props.archInfo) ? props.archInfo
        : plainObject(scope.archInfo) ? scope.archInfo : {};
    return {
        arch: typeof source.arch === "string" ? source.arch.slice(0, 4096) : "",
        activeActions: plainObject(source.activeActions)
            ? Object.fromEntries(Object.entries(source.activeActions).slice(0, EXTENSION_LIMIT)) : {},
        fields: plainObject(source.fields)
            ? Object.fromEntries(Object.entries(source.fields).slice(0, EXTENSION_LIMIT)) : {},
        type: admitted ? admitted.type : "",
    };
}

/** K32/L: generic props win over the descriptor's default button templates. */
export function standardViewProps(viewProps, descriptor, config = {}) {
    const base = plainObject(viewProps) ? { ...viewProps } : {};
    const admitted = admitViewDescriptor(descriptor);
    if (!admitted) return base;
    const props = {
        Model: admitted.Model || null,
        Renderer: admitted.Renderer || null,
        Compiler: admitted.Compiler || null,
        buttonTemplate: admitted.buttonTemplate || null,
        buttonDialogTemplate: admitted.buttonDialogTemplate || null,
        archInfo: viewArchInfo(base, admitted, config),
    };
    return { ...props, ...base, archInfo: props.archInfo };
}

/** K32/H07: closed config scope exposed to a hosted Controller. */
export function controllerConfig(scope = {}) {
    const value = plainObject(scope) ? scope : {};
    return Object.freeze({
        breadcrumbs: Array.isArray(value.breadcrumbs) ? value.breadcrumbs.slice(0, EXTENSION_LIMIT) : [],
        getDisplayName: boundedFunction(value.getDisplayName),
        historyBack: boundedFunction(value.historyBack),
        isReloadingController: boundedFunction(value.isReloadingController),
    });
}

/** K32/H01/H02/I01/L: one bounded contract for descr.props(), standard props,
 *  config scope and the Controller/Renderer mount targets. */
export function viewControllerContract(descriptor, viewProps, config = {}) {
    const admitted = admitViewDescriptor(descriptor);
    if (!admitted) return null;
    const base = plainObject(viewProps) ? { ...viewProps } : {};
    const scope = plainObject(config) ? config : {};
    const merged = viewDescriptorProps(base, admitted, scope);
    const props = standardViewProps(merged, admitted, scope);
    const cfg = controllerConfig(scope);
    return {
        type: admitted.type,
        Controller: admitted.Controller,
        Renderer: admitted.Renderer,
        props: { ...props, config: cfg },
        config: cfg,
    };
}

/** K34: wait for collected CLEAR-UNCOMMITTED-CHANGES callbacks before leaving. */
export async function runClearUncommittedCallbacks(callbacks, limit = EXTENSION_LIMIT) {
    if (!Array.isArray(callbacks)) return { ok: true, count: 0 };
    let count = 0;
    for (const entry of callbacks.slice(0, limit)) {
        if (!plainObject(entry) || typeof entry.invoke !== "function") continue;
        try {
            const result = await entry.invoke();
            if (result === false) return { ok: false, count };
        } catch { return { ok: false, count }; }
        count += 1;
    }
    return { ok: true, count };
}

/** K36/M04: bounded path || id || tag recovery for client action URL state. */
export function clientActionStateUrl(action, state = {}) {
    const a = plainObject(action) ? action : {};
    const s = plainObject(state) ? state : {};
    const key = typeof a.path === "string" ? boundedKey(a.path)
        : Number.isFinite(a.id) ? String(a.id)
        : typeof a.tag === "string" ? boundedKey(a.tag) : "";
    if (!key) return null;
    return { key, params: s, action: { ...a, path: typeof a.path === "string" ? a.path : key } };
}
