/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Shell host contracts for the native view/search base modules that
// `webclient_next.assets_web` removes through the three `("remove", ...)`
// manifest globs. Business modules (crm, stock, hr, project, account, mail,
// ...) import these base modules to extend view controllers, renderers,
// parsers and fields and to register their `js_class` descriptors in the
// `views`/`fields` registries. Defining the bounded base contracts here lets
// those business modules execute and register their descriptors/widgets with
// the shell, without loading Odoo's own view stack or templates.
//
// The contracts are intentionally minimal: the shell's own view components
// remain the renderer, `AppView.nativeViewDescriptor()` admits the registered
// descriptor (including the `ArchParser` contract below, so business parser
// overrides such as custom progressbar attributes run on the real arch) and
// `RecordField`/kanban cards mount module-provided field components when
// their record contract is available.
//
// Why this file exists (and why it is not a second kanban implementation):
// - The shell bundle physically removes Odoo's native view stack, but business
//   addons (stock, crm, project, account, mail, ...) still import these module
//   paths at evaluation time and register view descriptors / field widgets as
//   a side effect. Without these definitions their factories fail, entries land
//   in `odoo.loader.failed`, and the `views`/`fields` registries stay empty, so
//   `web_views.js` could not find business `js_class` descriptors or widgets.
// - Rendering, record loading, actions and QWeb card templates live in
//   `web_views.js` (`KanbanView`/`KanbanTemplateNode`) and `web_app.js`. This
//   file only supplies import-compatible symbols: inert placeholder classes for
//   imported symbols that business modules extend/register, plus the bounded
//   ArchParser/props adapters that business descriptors actually call.
// - Nothing here mounts an OWL component or renders a view. Do not move view
//   rendering logic into this file, and do not delete these aliases while
//   business addons are still bundled in the shell.
import { Component, t, useProps } from "@odoo/owl";
import { useChart } from "@web/core/utils/chart_hook";
import { standardFieldProps } from "@web/views/fields/standard_field_props";
import { x2manyListModel } from "./web_extensions_pure.js";

const REGISTRY_HOST_LIMIT = 64;

// Minimal constructor placeholder for symbols that business modules only
// import, extend or register (for example `KanbanController`, `KanbanRenderer`,
// `KanbanRecord`). These classes are never mounted: the shell's own AppView /
// KanbanView components in web_views.js do the actual rendering.
function hostClass(name) {
    const Host = class {};
    try {
        Object.defineProperty(Host, "name", { value: name, configurable: true });
    } catch { /* name is display-only */ }
    Host.components = {};
    Host.props = {};
    Host.services = [];
    return Host;
}

// Register an import-compatible module name in Odoo's module loader. Business
// addons import `@web/views/...` and `@web/search/...` while their modules are
// evaluated; aliasing those names lets their factories start and perform their
// registry side effects. Failures are contained so one bad alias cannot block
// the loader or the rest of the registrations.
function defineContract(name, deps, factory) {
    try {
        odoo.define(name, deps, factory);
    } catch {
        // The alias factory is registered before the loader runs dependents;
        // the loader records any failing dependent in `odoo.loader.failed`.
    }
}

// Business modules queued behind the aliases above may register views/fields as
// a side effect. Drain the pending loader jobs now so those registrations exist
// before `boot()` renders any view, while bounding the loop against circular or
// hostile module graphs.
function drainJobs() {
    const loader = globalThis.odoo && globalThis.odoo.loader;
    if (!loader || !loader.jobs || typeof loader.startModules !== "function") return;
    let rounds = 0;
    while (loader.jobs.size && rounds < REGISTRY_HOST_LIMIT * 16) {
        const before = loader.jobs.size;
        try {
            loader.startModules();
        } catch {
            // One failing factory is recorded in `loader.failed`; continue with
            // the remaining jobs so one module cannot block the registry.
        }
        rounds += 1;
        if (loader.jobs.size === before) break;
    }
}

function tagNameOf(node) {
    if (!node) return "";
    return String(node.tagName || node.nodeName || "").toLowerCase();
}

function childElements(node) {
    if (!node) return [];
    if (node.children && typeof node.children.length === "number") return [...node.children];
    if (node.childNodes && typeof node.childNodes.length === "number") {
        return [...node.childNodes].filter((child) => child && child.nodeType === 1);
    }
    return [];
}

function attrOf(node, name) {
    if (!node || typeof node.getAttribute !== "function") return null;
    try {
        const value = node.getAttribute(name);
        return value === null || value === undefined ? null : String(value);
    } catch { return null; }
}

function archBoolean(value, fallback = true) {
    if (value === null || value === undefined || value === "") return fallback;
    const raw = String(value).trim().toLowerCase();
    if (["1", "true", "yes"].includes(raw)) return true;
    if (["0", "false", "no"].includes(raw)) return false;
    return fallback;
}

function parseColors(raw) {
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
        if (Array.isArray(parsed)) {
            const colors = {};
            for (const entry of parsed.slice(0, REGISTRY_HOST_LIMIT)) {
                if (!entry || typeof entry !== "object") continue;
                if (typeof entry.value === "string" && typeof entry.tone === "string") {
                    colors[entry.value] = entry.tone;
                }
            }
            return colors;
        }
    } catch { /* invalid JSON colors are ignored */ }
    return {};
}

/** Bounded DOM arch parser matching the contract business parsers override.
 *  Business `js_class` kanban descriptors subclass or replace it and it is
 *  called by `kanbanViewProps` / `AppView.nativeViewDescriptor`. It therefore
 *  reads the real arch root (activeActions, default_group_by, highlight_color,
 *  field nodes, progressbar) but does not build card DOM or QWeb templates. */
class KanbanArchParser {
    parse(xmlDoc, models = {}, modelName = "") {
        const model = models && typeof models === "object" && models[modelName]
            && typeof models[modelName] === "object" ? models[modelName] : {};
        const fields = model.fields && typeof model.fields === "object" ? model.fields : {};
        const root = xmlDoc || {};
        const activeActions = {
            create: archBoolean(attrOf(root, "create"), true),
            edit: archBoolean(attrOf(root, "edit"), true),
            delete: archBoolean(attrOf(root, "delete"), true),
            archiveGroup: archBoolean(attrOf(root, "archivable"), true),
            createGroup: archBoolean(attrOf(root, "group_create"), true),
            deleteGroup: archBoolean(attrOf(root, "group_delete"), true),
            editGroup: archBoolean(attrOf(root, "group_edit"), true),
            quickCreate: archBoolean(attrOf(root, "quick_create"), true),
        };
        const defaultGroupByRaw = attrOf(root, "default_group_by");
        const defaultGroupBy = defaultGroupByRaw
            ? defaultGroupByRaw.split(",").map((entry) => entry.trim()).filter(Boolean) : null;
        const openActionAttr = attrOf(root, "action");
        const openActionType = attrOf(root, "type");
        const limitRaw = Number.parseInt(attrOf(root, "limit") || "", 10);
        const fieldNodes = {};
        let progressAttributes = false;
        const collectFields = (node) => {
            for (const child of childElements(node)) {
                const tag = tagNameOf(child);
                if (tag === "field") {
                    const name = attrOf(child, "name");
                    if (name && !fieldNodes[name]) {
                        fieldNodes[name] = {
                            name,
                            fieldName: name,
                            widget: attrOf(child, "widget") || undefined,
                            options: {},
                        };
                    }
                } else if (tag !== "templates" && tag !== "progressbar") {
                    collectFields(child);
                }
            }
        };
        collectFields(root);
        for (const child of childElements(root)) {
            if (tagNameOf(child) !== "progressbar") continue;
            try { progressAttributes = this.parseProgressBar(child, fields); }
            catch { progressAttributes = false; }
            break;
        }
        return {
            arch: "",
            activeActions,
            canOpenRecords: archBoolean(attrOf(root, "can_open"), true),
            cardArchInfo: {},
            cardColorField: attrOf(root, "highlight_color") || null,
            className: attrOf(root, "class") || null,
            controls: [],
            defaultGroupBy,
            handleField: null,
            headerButtons: [],
            defaultOrder: [],
            onCreate: attrOf(root, "on_create") || null,
            openAction: openActionAttr && openActionType
                ? { action: openActionAttr, type: openActionType } : null,
            quickCreateView: attrOf(root, "quick_create_view") || null,
            recordsDraggable: archBoolean(attrOf(root, "records_draggable"), true),
            groupsDraggable: archBoolean(attrOf(root, "groups_draggable"), true),
            limit: Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 10000) : null,
            countLimit: null,
            progressAttributes,
            tooltipInfo: {},
            examples: attrOf(root, "examples") || null,
            fieldNodes,
        };
    }
    parseProgressBar(progressBar, fields = {}) {
        const name = attrOf(progressBar, "field") || "";
        const sumName = attrOf(progressBar, "sum_field") || "";
        const sumField = sumName && fields && typeof fields === "object" && fields[sumName]
            ? fields[sumName] : false;
        return {
            fieldName: name,
            colors: parseColors(attrOf(progressBar, "colors")),
            sumField,
            help: attrOf(progressBar, "help") || "",
        };
    }
    processButton(node) {
        return {
            name: attrOf(node, "name") || "",
            string: attrOf(node, "string") || "",
            class: attrOf(node, "class") || "",
            invisible: attrOf(node, "invisible") || null,
            type: attrOf(node, "type") || "object",
        };
    }
}

// Import-only host symbols for the removed native view/search modules. They
// satisfy module imports and registry descriptor shapes; the actual view UI is
// rendered by the shell components in web_views.js / web_view_form.js / web_app.js.
const ActionMenus = hostClass("ActionMenus");
const ActionHelper = hostClass("ActionHelper");
const Breadcrumbs = hostClass("Breadcrumbs");
const CardCompiler = hostClass("CardCompiler");
const ColumnProgress = hostClass("ColumnProgress");
const ControlPanel = hostClass("ControlPanel");
const Field = hostClass("Field");
const GroupConfigMenu = hostClass("GroupConfigMenu");
const KanbanColumnQuickCreate = hostClass("KanbanColumnQuickCreate");
const KanbanController = hostClass("KanbanController");
const KanbanDropdownMenuWrapper = hostClass("KanbanDropdownMenuWrapper");
const KanbanHeader = hostClass("KanbanHeader");
const KanbanRecord = hostClass("KanbanRecord");
const KanbanRenderer = hostClass("KanbanRenderer");
// Inert progress-bar state adapter for business widgets that instantiate it
// from the contract module. The shell computes and renders the real kanban
// progress bars in web_views_pure.js / web_views.js; this shape only keeps
// constructor and method calls safe at registration time.
const ProgressBarState = class {
    constructor(progressAttributes = {}, model = null, aggregateFields = [], activeBars = {}) {
        this.progressAttributes = progressAttributes && typeof progressAttributes === "object" ? progressAttributes : {};
        this.model = model;
        this.aggregateFields = Array.isArray(aggregateFields) ? aggregateFields : [];
        this._aggregateFields = this.aggregateFields;
        this.activeBars = activeBars && typeof activeBars === "object" ? activeBars : {};
        this._groupsInfo = {};
        this._aggregateValues = [];
        this._pbCounts = null;
    }
    getGroupInfo() {
        return { activeBar: null, bars: [], isReady: false };
    }
    selectBar() {}
    getGroupCount() {
        return 0;
    }
    getAggregateValue() {
        return {};
    }
};
const SearchModel = hostClass("SearchModel");
const SearchPanel = hostClass("SearchPanel");
const SelectCreateDialog = hostClass("SelectCreateDialog");

// Mountable child components used by business renderer templates. Native
// ListRenderer supplies these through `static components`; section/note row
// templates inherit that table and reference `Dropdown`/`DropdownItem`. The
// stubs expose the nodes those templates own (`t-slot="content"`, labels and
// selection callbacks) without importing the removed native view stack.
function stubComponent(name, template = "webclient_next.NativeStubComponent") {
    const Stub = class extends Component {
        static template = template;
        static components = {};
        // OWL 3 only exposes `this.props` after `useProps`; without it the
        // inherited row templates would render Dropdown/Field shells with no
        // slots and no callbacks.
        props = useProps({
            slots: t.any().optional(),
            onSelected: t.any().optional(),
            position: t.any().optional(),
            attrs: t.any().optional(),
            className: t.any().optional(),
            name: t.any().optional(),
            value: t.any().optional(),
            onChange: t.any().optional(),
            disabled: t.any().optional(),
            record: t.any().optional(),
            type: t.any().optional(),
            string: t.any().optional(),
        });
    };
    Object.defineProperty(Stub, "name", { value: name, configurable: true });
    return Stub;
}
const DropdownItem = stubComponent("DropdownItem", "webclient_next.NativeStubDropdownItem");
const Dropdown = stubComponent("Dropdown", "webclient_next.NativeStubDropdown");
Dropdown.components = { DropdownItem };
const NativeCheckBox = stubComponent("CheckBox");
const NativeViewButton = stubComponent("ViewButton");
const NativeField = stubComponent("Field");
const NativeWidget = stubComponent("Widget");
const NativePager = stubComponent("Pager");

// Import-compatible bases for the removed native list renderer and x2many
// field modules. Business addons (account's `section_and_note_fields_backend`,
// `product_label_section_and_note_field_o2m` and sale's `sol_o2m`) subclass
// `ListRenderer`/`X2ManyField` and spread `listRendererProps`/`x2ManyFieldProps`
// at evaluation time. They are never mounted by the shell: the shell's own
// `One2ManyControl` renders x2many fields. These shapes only let those factory
// chains evaluate and register their `js_class` descriptors in the `fields`
// registry. Every method a business subclass calls through `super` is a safe
// no-op returning a neutral value; none reads a native List/Model contract.
class ListRenderer extends Component {
    static template = "web.ListRenderer";
    static recordRowTemplate = "web.ListRenderer.RecordRow";
    static rowsTemplate = "web.ListRenderer.Rows";
    static components = {
        Dropdown, DropdownItem,
        CheckBox: NativeCheckBox, ViewButton: NativeViewButton,
        Field: NativeField, Widget: NativeWidget, Pager: NativePager,
    };
    setup() {
        // Project `props.list` (a relational-model list) into the columns and
        // record shapes the inherited business renderers read. Business renderers
        // call these through `super`; keep every method total and side-effect-free.
        this.hasSelectors = false;
        this._fallbackColumns = [];
        this.optionalActiveFields = {};
        for (const column of this.columns) {
            const groupFields = column && Array.isArray(column.fields) ? column.fields : [];
            for (const field of [column, ...groupFields]) {
                if (field && field.name && field.optional) this.optionalActiveFields[field.name] = true;
            }
        }
    }
    get records() {
        const list = this.props && this.props.list;
        return list && Array.isArray(list.records) ? list.records : [];
    }
    get columns() {
        const archInfo = this.props && this.props.archInfo;
        const cols = archInfo && Array.isArray(archInfo.columns) ? archInfo.columns : this._fallbackColumns;
        return Array.isArray(cols) ? cols : [];
    }
    getList() { return this.props && this.props.list ? this.props.list : null; }
    canUseFormatter() { return false; }
    async editNextRecord() { return false; }
    getRowClass() { return ""; }
    getCellClass() { return ""; }
    getColumns() { return this.columns; }
    getFormattedValue(column, record) {
        const name = column && column.name;
        if (!name || !record || !record.data) return "";
        const value = record.data[name];
        return value === undefined || value === null || value === false ? "" : String(value);
    }
    getFieldProps() { return {}; }
    isColumnGroupFieldVisible() { return true; }
    getVisibleColumnGroupFields(column, record) {
        const fields = column && Array.isArray(column.fields) ? column.fields : [];
        return fields.filter((field) => this.isColumnGroupFieldVisible(column, field, record));
    }
    evalInvisible() { return false; }
    async sortDrop() { return false; }
    focusToName() {}
    editedRecord() { return null; }
    isSection() { return false; }
    hasNextSection() { return false; }
    hasPreviousSection() { return false; }
    isSectionInPage() { return true; }
    isTopSection() { return true; }
    isNextSectionInPage() { return true; }
    async expandPager() { return true; }
    getAggregateColumns() { return []; }
    getEmptyRowIds() { return []; }
}
const listRendererProps = {
    activeActions: t.any().optional(),
    list: t.any().optional(),
    archInfo: t.any().optional(),
    openRecord: t.any().optional(),
    onAdd: t.any().optional(),
    cycleOnTab: t.any().optional(),
    allowSelectors: t.any().optional(),
    editable: t.any().optional(),
    onOpenFormView: t.any().optional(),
    hasOpenFormViewButton: t.any().optional(),
    noContentHelp: t.any().optional(),
    readonly: t.any().optional(),
    aggregatedFields: t.any().optional(),
    subsections: t.any().optional(),
    hidePrices: t.any().optional(),
    hideComposition: t.any().optional(),
};

class X2ManyField extends Component {
    static template = "web.X2ManyField";
    static components = { ListRenderer };
    setup() {
        const props = this.props || {};
        this.archInfo = props.views && props.viewMode && props.views[props.viewMode]
            ? props.views[props.viewMode] : {};
        const record = props.record;
        const name = props.name;
        const data = record && record.data && record.data[name];
        const rows = data && typeof data === "object" && !Array.isArray(data) && Array.isArray(data.records)
            ? data.records.map((r) => (r && r.data ? r.data : r))
            : Array.isArray(data) ? data : [];
        const fields = data && typeof data === "object" && !Array.isArray(data) && data.fields
            ? data.fields : {};
        const resModel = (data && typeof data === "object" && data.resModel)
            || (record && record.resModel) || "";
        this.list = x2manyListModel({ rows, fields, resModel }, {
            limit: data && typeof data === "object" ? data.limit : undefined,
            offset: data && typeof data === "object" ? data.offset : undefined,
        });
    }
    get className() {
        const mode = this.props && this.props.viewMode ? this.props.viewMode : "";
        return mode ? `o_field_x2many o_field_x2many_${mode}` : "o_field_x2many";
    }
    get rendererProps() {
        return {
            archInfo: this.archInfo,
            list: this.list,
            readonly: Boolean(this.props && this.props.readonly),
            viewMode: this.props && this.props.viewMode ? this.props.viewMode : "list",
        };
    }
}
const x2ManyFieldProps = {
    addLabel: t.string().optional(),
    editable: t.string().optional(),
    viewMode: t.string().optional(),
    widget: t.string().optional(),
    crudOptions: t.object().optional(),
    string: t.string().optional(),
    relatedFields: t.object().optional(),
    views: t.object().optional(),
    domain: t.any().optional(),
    context: t.object().optional(),
    name: t.string().optional(),
    record: t.object().optional(),
    readonly: t.boolean().optional(),
};
const x2ManyField = {
    component: X2ManyField,
    displayName: "Relational table",
    supportedTypes: ["one2many", "many2many"],
    useSubView: true,
    extractProps: () => ({}),
};

const columnProgressProps = {
    aggregate: t.object().optional(),
    group: t.object().optional(),
    onBarClicked: t.function().optional(),
    progressBar: t.object().optional(),
};
const kanbanRendererProps = {
    archInfo: t.any().optional(),
    list: t.any().optional(),
    readonly: t.boolean().optional(),
};
const standardWidgetProps = {
    readonly: t.boolean().optional(),
    record: t.object(),
};
// Import-compatible base for the removed `journal_dashboard_graph_field`
// module. Business addons (stock, account, mrp, ...) subclass it and supply
// their own chart configs and field registration; the shell owns only this
// generic base shape (template hook, chart lifecycle, JSON data) so those
// business modules can evaluate. No business chart config lives here.
class JournalDashboardGraphField extends Component {
    static template = "webclient_next.DashboardGraphField";
    props = useProps({
        ...standardFieldProps,
        graphType: t.string().optional(),
        className: t.string().optional(),
    });
    chart = useChart(() => this.getChartConfig());
    setup() {
        const record = this.props.record;
        const raw = record && record.data && typeof record.data === "object"
            ? record.data[this.props.name] : "[]";
        if (typeof raw === "string") {
            try {
                const parsed = JSON.parse(raw);
                this.data = Array.isArray(parsed) ? parsed : [];
            } catch {
                this.data = [];
            }
        } else {
            this.data = Array.isArray(raw) ? raw : [];
        }
    }
    getChartConfig() {
        try {
            if (this.props.graphType === "line") return this.getLineChartConfig();
            return this.getBarChartConfig();
        } catch {
            return this.emptyChartConfig("bar");
        }
    }
    emptyChartConfig(type) {
        return { type, data: { labels: [], datasets: [] }, options: {} };
    }
    getLineChartConfig() {
        return this.emptyChartConfig("line");
    }
    getBarChartConfig() {
        return this.emptyChartConfig("bar");
    }
}
const journalDashboardGraphField = {
    component: JournalDashboardGraphField,
    supportedTypes: ["text"],
    extractProps: ({ attrs }) => ({ graphType: attrs && attrs.graph_type }),
};
const INTERVAL_OPTIONS = Object.freeze({
    year: Object.freeze({ description: "Year", id: "year", groupNumber: 1 }),
    quarter: Object.freeze({ description: "Quarter", id: "quarter", groupNumber: 1 }),
    month: Object.freeze({ description: "Month", id: "month", groupNumber: 1 }),
    week: Object.freeze({ description: "Week", id: "week", groupNumber: 1 }),
    day: Object.freeze({ description: "Day", id: "day", groupNumber: 1 }),
});
const SEARCH_KEYS = Object.freeze(["context", "domain", "groupBy", "orderBy"]);

function orderByToString(orderBy) {
    if (!Array.isArray(orderBy)) return "";
    return orderBy.slice(0, REGISTRY_HOST_LIMIT).map((term) => {
        if (!term || typeof term !== "object") return "";
        const name = typeof term.name === "string" ? term.name : "";
        return name ? `${name} ${term.asc ? "ASC" : "DESC"}` : "";
    }).filter(Boolean).join(", ");
}

function getPropertyFieldInfo(propertyField = {}) {
    if (!propertyField || typeof propertyField !== "object") return { name: "properties", type: "properties", widget: "properties" };
    return {
        name: typeof propertyField.name === "string" ? propertyField.name : "properties",
        type: typeof propertyField.type === "string" ? propertyField.type : "properties",
        widget: typeof propertyField.widget === "string" ? propertyField.widget : "properties",
    };
}

function useSetupAction() {}

function parseArchRoot(arch) {
    if (!arch) return null;
    if (typeof arch === "string") {
        try {
            if (typeof DOMParser !== "function") return null;
            const document = new DOMParser().parseFromString(arch, "text/xml");
            const root = document && document.documentElement;
            return root && tagNameOf(root) !== "parsererror" ? root : null;
        } catch { return null; }
    }
    return arch && typeof arch.getAttribute === "function" ? arch : null;
}

// Generic props helper for the base `kanbanView` descriptor (mirrors the shape
// Odoo's kanban view expects). Business descriptors call it through
// `descr.props(viewProps, descr, config)`; it only normalizes props/archInfo
// and never renders anything.
function kanbanViewProps(genericProps, view) {
    const base = genericProps && typeof genericProps === "object" ? { ...genericProps } : {};
    try {
        const ArchParser = view && view.ArchParser;
        const root = parseArchRoot(base.arch);
        let archInfo = base.archInfo;
        if (!archInfo && root && typeof ArchParser === "function") {
            const models = base.relatedModels && typeof base.relatedModels === "object" ? { ...base.relatedModels } : {};
            if (base.resModel && !models[base.resModel]) {
                models[base.resModel] = { fields: base.fields && typeof base.fields === "object" ? base.fields : {} };
            }
            archInfo = new ArchParser().parse(root, models, base.resModel || "");
        }
        return {
            ...base,
            readonly: Boolean(base.readonly) || !(archInfo && archInfo.activeActions && archInfo.activeActions.edit),
            Compiler: view && view.Compiler,
            Model: view && view.Model,
            Renderer: view && view.Renderer,
            buttonTemplate: view && view.buttonTemplate,
            archInfo: archInfo || null,
        };
    } catch { return base; }
}

// Base descriptor for the `views` registry key `kanban` and for business
// descriptors that spread it (`{ ...kanbanView, ... }`). Controller, Renderer,
// Model and Compiler are inert placeholders so descriptor lookups succeed;
// `web_views.js`'s KanbanView consumes this descriptor's ArchParser/props/
// buttonTemplate instead of mounting these placeholder classes.
const kanbanView = {
    type: "kanban",
    ArchParser: KanbanArchParser,
    Controller: KanbanController,
    Model: null,
    Renderer: KanbanRenderer,
    Compiler: CardCompiler,
    buttonTemplate: "web.KanbanView.Buttons",
    props: kanbanViewProps,
};

// Module names imported by business addons. Each export keeps the native module
// shape expected by those imports, but only the ArchParser/props adapters above
// carry behavior; the rest are inert symbols used for registry registration.
// The `@web/views/kanban/*` aliases are the reason business addons can register
// their kanban `js_class` descriptors and field widgets while the native view
// stack stays physically removed from the shell bundle.
defineContract("@web/search/action_hook", [], () => ({ useSetupAction }));
defineContract("@web/search/action_menus/action_menus", [], () => ({ ActionMenus }));
defineContract("@web/search/breadcrumbs/breadcrumbs", [], () => ({ Breadcrumbs }));
defineContract("@web/search/control_panel/control_panel", [], () => ({ ControlPanel }));
defineContract("@web/search/search_model", [], () => ({ SearchModel }));
defineContract("@web/search/search_panel/search_panel", [], () => ({ SearchPanel }));
defineContract("@web/search/utils/dates", [], () => ({ INTERVAL_OPTIONS }));
defineContract("@web/search/utils/order_by", [], () => ({ orderByToString }));
defineContract("@web/search/with_search/with_search", [], () => ({ SEARCH_KEYS }));
defineContract("@web/views/action_helper", [], () => ({ ActionHelper }));
defineContract("@web/views/card/card_compiler", [], () => ({ CardCompiler }));
defineContract("@web/views/fields/field", [], () => ({ Field, getPropertyFieldInfo }));
// account/sale section-and-note field chain: `section_and_note_one2many`,
// `product_label_section_and_note_field_o2m` and `sol_o2m` import these two
// removed modules at evaluation time. Without the aliases their factories fail
// into `odoo.loader.failed` and no descriptor reaches the `fields` registry.
defineContract("@web/views/fields/x2many/x2many_field", [], () => ({
    X2ManyField, x2ManyField, x2ManyFieldProps,
}));
defineContract("@web/views/list/list_renderer", [], () => ({
    ListRenderer, listRendererProps,
}));
defineContract("@web/views/fields/journal_dashboard_graph/journal_dashboard_graph_field", [], () => ({
    JournalDashboardGraphField,
    journalDashboardGraphField,
}));
defineContract("@web/views/kanban/kanban_arch_parser", [], () => ({ KanbanArchParser }));
defineContract("@web/views/kanban/kanban_column_quick_create", [], () => ({ KanbanColumnQuickCreate }));
defineContract("@web/views/kanban/kanban_controller", [], () => ({ KanbanController }));
defineContract("@web/views/kanban/kanban_dropdown_menu_wrapper", [], () => ({ KanbanDropdownMenuWrapper }));
defineContract("@web/views/kanban/kanban_header", [], () => ({ KanbanHeader }));
defineContract("@web/views/kanban/kanban_record", [], () => ({
    CANCEL_GLOBAL_CLICK: "a,.dropdown,.oe_kanban_action,[data-bs-toggle]",
    KanbanRecord,
}));
defineContract("@web/views/kanban/kanban_renderer", [], () => ({ KanbanRenderer, kanbanRendererProps }));
defineContract("@web/views/kanban/kanban_view", [], () => ({ kanbanView }));
defineContract("@web/views/kanban/progress_bar_hook", [], () => ({ ProgressBarState }));
defineContract("@web/views/view_components/column_progress", [], () => ({ ColumnProgress, columnProgressProps }));
defineContract("@web/views/view_components/group_config_menu", [], () => ({ GroupConfigMenu }));
defineContract("@web/views/view_dialogs/select_create_dialog", [], () => ({ SelectCreateDialog }));
defineContract("@web/views/widgets/standard_widget_props", [], () => ({ standardWidgetProps }));
drainJobs();
