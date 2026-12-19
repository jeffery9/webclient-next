/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// OWL 3 port of the WebClient Next webclient view types (pivot, graph, gantt,
// calendar, kanban, hierarchy, activity, period grid and tree editor).
// Sources (current HEAD, read-only): addons/web/static/src/client/pivot.ts,
// pivot-view.ts, graph.ts, graph-view.ts, calendar.ts, calendar-view.ts,
// gantt.ts, gantt-view.ts, kanban.ts, kanban-columns.ts, kanban-scope.ts,
// hierarchy.ts, activity-view.ts, period-grid.ts, tree-editor*.ts.
//
// Odoo 20 OWL 3 native primitives: proxy state, useProps, useService, orm.
// Record reads always go through the standard ``orm`` service; pure decision
// rules live in web_pure.js / web_views_pure.js so they replay offline.
import { Component, onWillStart, proxy, signal, t, useProps } from "@odoo/owl";
import { loadBundle } from "@web/core/assets";
import { registry } from "@web/core/registry";
import { useRegistry } from "@web/core/registry_hook";
import { getTemplate } from "@web/core/templates";
import { useService } from "@web/core/utils/hooks";
import { user } from "@web/core/user";
import {
    calendarRange, calendarStep, ganttPeriodRange, ganttStep, ganttRange,
    niceStep, formatCompactTick, GANTT_PAGE_SIZE, addressKey, readAddressKey,
    validKanbanFold, decodeKanbanFold, withKanbanColumn,
} from "./web_pure.js";
import {
    sectionsPanelForView, searchPanelDomain, searchPanelSelectionState,
    controlPanelPagerProps,
} from "./web_search_pure.js";
import {
    readPivotView, readGraphView, readCalendarView, kanbanRoot, kanbanLayout,
    kanbanGroupField, kanbanProgressConfig, kanbanProgressBars,
    kanbanSampleGraphValue, kanbanOpeningInfo, decodeKanbanGroups,
    decodeGroups, ListGroupModel, ClientError, groupRowToggleKey,
    hierarchyRoot, hierarchyCardFields, activityRoot, activitySummaryFields,
    viewReadonly, listEditableMode, listCanCreate, listCanDelete, listCanEdit,
    listColumnEditable, listDraftWriteValues,
} from "./web_views_pure.js";
import { buildSearchView, describeViewResponse, searchPanelFromArch, viewFieldCatalogue } from "./web_form_meta.js";
import { qwebKanbanScope, renderQwebTemplate } from "./web_qweb_pure.js";
import { odooActionRequest } from "./web_client_pure.js";
import { columnVisible, effectiveField, fieldDecorations } from "./web_forms_pure.js";
import { CogMenu, ControlPanel, Pager, SearchBar, SearchPanel, ViewSwitcher } from "./web_search.js";
import { RecordForm, ViewWidget, WidgetHost, formComponents, makeRecordRpc, resolveFieldWidgetFor } from "./web_form.js";
import {
    admitFieldComponent,
    admitFieldEntry,
    admitViewDescriptor,
    admitViewWidget,
    fieldExtractProps,
    fieldRegistryKeys,
    lazyViewBundle,
    mergeComponentTable,
    ownActionServiceProps,
    standardFieldProps,
    viewSubType,
    viewJsClass,
    viewRootClasses,
    admitKanbanExamples, admitLazyComponents, admitSampleServer, viewDescriptorProps,
    viewControllerContract as boundedViewControllerContract,
} from "./web_extensions_pure.js";

export const viewProps = {
    ...ownActionServiceProps(t),
    model: t.string().optional(),
    domain: t.array().optional(),
    fields: t.array().optional(),
    params: t.object().optional(),
    scale: t.string().optional(),
    date: t.string().optional(),
    recordId: t.number().optional(),
    search_panel: t.string().optional(),
    archAttrs: t.object().optional(),
    jsClass: t.string().optional(),
    readonly: t.boolean().optional(),
    viewId: t.number().optional(),
    searchQuery: t.object().optional(),
};

const today = () => new Date().toISOString().slice(0, 10);
const ARCH_VIEW_TYPES = new Set(["list", "pivot", "graph", "gantt", "calendar", "kanban", "hierarchy", "activity", "grid"]);
const specName = (field) => field ? `${field.name}${field.interval ? `:${field.interval}` : ""}` : "";
const textOf = (value) => {
    if (Array.isArray(value)) return String(value[1] ?? value[0] ?? "");
    if (value === false || value === null || value === undefined) return "";
    return String(value);
};

/** Shared bounded record loader for every WebClient Next view type. Also hosts the
 *  search view's panel (sections categories/filters or a single selection) that
 *  narrows the view domain and refreshes counts through SearchPanel. */
export class AppView extends Component {
    props = useProps(viewProps);

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.Overrides = useRegistry(registry.category("webclient_next.component_overrides"));
        this.params = this.props.action?.params || this.props.params || {};
        this.viewMeta = null;
        this.viewConfig = null;
        this.viewMessage = "";
        this._viewResponse = null;
        this._viewMetaLoaded = false;
        this.searchView = null;
        this.modelRawFields = null;
        this.searchIrFilters = null;
        this._lazyBundleLoaded = false;
        this.panel = null;
        this.selectionPanel = null;
        this.panelMessage = "";
        this._panelLoaded = false;
        this._cardRpc = null;
        this._loadSeq = 0;
        this._groupModel = null;
        this.searchBridge = { model: null };
        this.state = proxy({
            loading: true,
            error: "",
            records: [],
            limit: this.pageSize(),
            offset: 0,
            total: 0,
            panelSelection: this.initialPanelSelection(),
            selectionChoice: this.params.search_choice || "",
            searchDomain: [],
            searchGroupBy: [],
            searchListState: null,
            searchQuery: null,
            groupVersion: 0,
        });
        onWillStart(() => this.load());
    }
    get components() {
        return mergeComponentTable(viewComponents, this.Overrides.entries);
    }
    /** K13: view.js:362-366 loads the lazy backend bundle once when the view
     *  sub-type is not yet registered, so module-provided descriptors appear. */
    async loadLazyViewBundle() {
        if (this._lazyBundleLoaded) return false;
        this._lazyBundleLoaded = true;
        const scheme = typeof document !== "undefined" ? document.documentElement?.dataset?.theme : "";
        try { await loadBundle(lazyViewBundle(scheme)); } catch { return false; }
        return true;
    }
    /** Arch root attributes: the described view wins over props.archAttrs. */
    viewArchAttrs() {
        const provided = this.props.archAttrs && typeof this.props.archAttrs === "object" && !Array.isArray(this.props.archAttrs)
            ? this.props.archAttrs : {};
        const described = this.viewMeta?.view?.rootAttrs;
        return described && typeof described === "object" && !Array.isArray(described)
            ? { ...provided, ...described } : provided;
    }
    /** Resolved view sub-type: arch js_class > props.jsClass. */
    get jsClass() {
        return viewJsClass(this.viewMeta?.view?.rootAttrs, { jsClass: this.props.jsClass }) || "";
    }
    viewRootClass(base = "") {
        return viewRootClasses(this.viewMeta?.view?.rootAttrs, this.viewType(), base, this.jsClass,
            (name) => this.hasViewClass(name));
    }
    /** Odoo computeViewClassName membership: `views` registry entries plus the
     *  shell's own view types (the native views registry is removed). */
    hasViewClass(name) {
        if (typeof name !== "string" || !name) return false;
        if (ARCH_VIEW_TYPES.has(name) || name === "form") return true;
        try {
            const category = registry.category("views");
            return typeof category.contains === "function" && Boolean(category.contains(name));
        } catch { return false; }
    }
    viewDescriptorKey() {
        return viewSubType(this.viewArchAttrs(), { jsClass: this.props.jsClass, type: this.props.type || this.viewType() });
    }
    /** Odoo `views` descriptor for the current js_class / view type, if registered. */
    nativeViewDescriptor() {
        const category = registry.category("views");
        const key = this.viewDescriptorKey();
        if (!key || typeof category.get !== "function") return null;
        let descriptor = null;
        try { descriptor = category.get(key); } catch { return null; }
        return admitViewDescriptor(descriptor);
    }
    /** Odoo loadView viewProps: arch, fields, relatedModels, resModel, info,
     *  className, useSampleModel; then descr.props(viewProps, descr, config). */
    descriptorViewProps(descriptor) {
        const type = this.viewType();
        const metaFields = this.viewMeta?.fields;
        const rawFields = {};
        if (metaFields instanceof Map) {
            for (const [name, field] of metaFields) {
                if (!name || !field || typeof field !== "object") continue;
                rawFields[name] = {
                    ...(field.descriptor && typeof field.descriptor === "object" ? field.descriptor : {}),
                    name,
                    type: field.kind || field.type || "char",
                    string: field.label || field.string || name,
                };
            }
        }
        const relatedModels = {};
        const response = this._viewResponse;
        if (response && response.models && typeof response.models === "object" && !Array.isArray(response.models)) {
            for (const [name, payload] of Object.entries(response.models).slice(0, 64)) {
                if (!name || !payload || typeof payload !== "object" || Array.isArray(payload)) continue;
                const fields = {};
                if (payload.fields && typeof payload.fields === "object" && !Array.isArray(payload.fields)) {
                    for (const [fieldName, field] of Object.entries(payload.fields).slice(0, 512)) {
                        if (!fieldName || !field || typeof field !== "object" || Array.isArray(field)) continue;
                        fields[fieldName] = { ...field, name: field.name || fieldName };
                    }
                }
                relatedModels[name] = { fields };
            }
        }
        if (this.model && (!relatedModels[this.model] || !Object.keys(relatedModels[this.model].fields).length)) {
            relatedModels[this.model] = { fields: rawFields };
        }
        const rawView = response && response.views && typeof response.views === "object" ? response.views[type] : null;
        const arch = typeof rawView?.arch === "string" ? rawView.arch : "";
        const generic = {
            info: {},
            arch,
            fields: rawFields,
            relatedModels,
            resModel: this.model,
            useSampleModel: false,
            className: this.viewRootClass("o_view_controller"),
            readonly: Boolean(viewReadonly({ ...this.modeOptions(), view: this.viewMeta?.view })),
        };
        return this.nativeViewProps(generic, {});
    }
    /** Odoo `fields` registry lookup with js_class / view type prefixes. */
    nativeField(fieldType, widget) {
        const keys = fieldRegistryKeys(fieldType, widget, this.props.type || this.viewType(), this.jsClass);
        return admitFieldComponent(registry.category("fields"), keys);
    }
    /** Odoo `view_widgets` lookup by `<widget name="..."/>`. */
    nativeWidget(name) {
        return admitViewWidget(registry.category("view_widgets"), name);
    }
    /** Mode inputs shared by every view: props.readonly, action params and context.edit. */
    modeOptions() {
        return { props: this.props, params: this.params, context: this.context() };
    }
    isReadonly() {
        return viewReadonly({ ...this.modeOptions(), view: this.viewMeta?.view });
    }
    viewMode() { return this.isReadonly() ? "read" : "edit"; }
    viewModeClass(base = "") {
        return `${this.viewRootClass(base)} ${this.isReadonly() ? "appweb-view-readonly" : "appweb-view-editable"}`;
    }
    canCreateView() { return listCanCreate(this.viewMeta?.view, this.modeOptions()); }
    canDeleteView() { return listCanDelete(this.viewMeta?.view, this.modeOptions()); }
    canEditView() { return listCanEdit(this.viewMeta?.view, this.modeOptions()); }
    /** Read-only record host handed to view arch `<widget name="..."/>` components. */
    viewWidgetHost(record, viewContext = "list") {
        const view = this;
        const values = record && typeof record === "object" ? record : {};
        const id = Number.isSafeInteger(values.id) ? values.id : undefined;
        return {
            model: view.model,
            get values() { return values; },
            get fields() { return view.metaFields(); },
            get readonly() { try { return view.isReadonly(); } catch { return true; } },
            viewContext,
            recordId: () => id,
            context: () => { try { return view.context(); } catch { return {}; } },
            scope: () => { try { return view.evalScope(); } catch { return {}; } },
            editField: () => undefined,
            save: () => undefined,
            reload: () => { try { return view.reload(); } catch { return undefined; } },
            orm: view.orm,
            action: view.action,
            notification: view.notification,
            openRecord: (model, recordId) => view.openRecord(model, recordId),
        };
    }
    // ---- K26-K28/K31: bounded hosts for full-module view contracts -----------------
    kanbanExamples() {
        return admitKanbanExamples(registry.category("kanban_examples"), this.model);
    }
    sampleServer() {
        return admitSampleServer(registry.category("sample_server"), this.model);
    }
    lazyComponents(Component) {
        return admitLazyComponents(registry.category("lazy_components"), Component || this.constructor);
    }
    nativeViewProps(viewProps, config) {
        return viewDescriptorProps(viewProps, this.nativeViewDescriptor(), config);
    }
    /** K32/H07: closed config scope handed to a module-provided Controller. */
    controllerConfigScope() {
        const names = Array.isArray(this.viewFields) ? this.viewFields : [];
        const fields = Object.fromEntries(names.filter((name) => typeof name === "string")
            .slice(0, 64).map((name) => [name, { name }]));
        return {
            breadcrumbs: [],
            getDisplayName: () => this.model,
            historyBack: () => this.reload(),
            isReloadingController: () => Boolean(this.state.loading),
            archInfo: {
                arch: typeof this.viewMeta?.arch === "string" ? this.viewMeta.arch.slice(0, 4096) : "",
                activeActions: {},
                fields,
            },
        };
    }
    /** K32/L01-L09: descr.props(viewProps, descr, config) -> standard props ->
     *  config sub-env -> Controller/Renderer mount contract, all bounded. A
     *  controller is mounted only when it is a real OWL component whose
     *  template is registered; shell-only base contracts stay unmounted. */
    controllerMountable(controller) {
        if (typeof controller !== "function" || !controller.prototype || !(controller.prototype instanceof Component)) return false;
        const template = controller.template;
        if (typeof template !== "string" || !template) return false;
        try { return Boolean(getTemplate(template)); } catch { return false; }
    }
    viewControllerContract() {
        const descriptor = this.nativeViewDescriptor();
        if (!descriptor) return null;
        const contract = boundedViewControllerContract(descriptor, { ...this.props }, this.controllerConfigScope());
        return contract && typeof contract.Controller === "function" && this.controllerMountable(contract.Controller) ? contract : null;
    }
    viewControllerHostProps() {
        const contract = this.viewControllerContract();
        return contract ? { contract } : {};
    }
    /** K27: sample_server is a bounded data host behind the empty-view button. */
    async loadSample() {
        const admitted = this.sampleServer();
        if (!admitted) return 0;
        let records = null;
        try { records = await admitted.invoke(this.model); } catch { return 0; }
        if (!Array.isArray(records)) return 0;
        const bounded = records.filter((record) => record && typeof record === "object" && !Array.isArray(record))
            .slice(0, 64);
        this.state.records = bounded;
        this.state.total = bounded.length;
        this.state.error = "";
        return bounded.length;
    }
    initialPanelSelection() {
        const value = this.params.search_panel ?? this.props.search_panel ?? "";
        return typeof value === "string" ? value : "";
    }
    get model() {
        return this.params.model || this.props.model || this.props.action?.res_model || "";
    }
    get viewFields() {
        const explicit = this.params.fields || this.props.fields;
        if (explicit) return explicit;
        const described = this.viewMeta?.view?.fields;
        if (Array.isArray(described) && described.length) return described.map((field) => field.name);
        return ["display_name", "id"];
    }
    get viewDomain() {
        return this.params.domain || this.props.domain || [];
    }
    viewType() {
        return this.constructor.viewType || "";
    }
    context() {
        const base = user && user.context && typeof user.context === "object" ? user.context : {};
        return { ...base, ...(this.props.action?.context || {}), ...(this.params.context || {}) };
    }
    userId() {
        return user && typeof user.userId === "number" && Number.isSafeInteger(user.userId) ? user.userId : undefined;
    }
    evalScope() {
        const scope = { context: this.context() };
        const uid = this.userId();
        if (uid !== undefined) scope.uid = uid;
        return scope;
    }
    fields() {
        return this.viewFields;
    }
    metaFields() {
        if (this._metaFields && this._metaFieldsSource === this.viewMeta) return this._metaFields;
        const fields = this.viewMeta?.fields;
        let result = [];
        if (fields instanceof Map) result = [...fields.values()];
        else if (fields && typeof fields === "object") result = Object.values(fields);
        this._metaFields = result;
        this._metaFieldsSource = this.viewMeta;
        return result;
    }
    domain() {
        const search = Array.isArray(this.state.searchDomain) ? this.state.searchDomain : [];
        return [...this.viewDomain, ...this.searchPanelDomain(), ...search];
    }
    actionIdValue() {
        const raw = this.props.actionId ?? this.props.action?.id;
        return Number.isSafeInteger(raw) && raw > 0 ? raw : 0;
    }
    initialSearchQuery() {
        const raw = this.props.searchQuery;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
        const params = new URLSearchParams();
        for (const key of ["search", "search_facets", "search_filters", "search_groupby"]) {
            const value = raw[key];
            if (typeof value === "string" && value) params.set(key, value);
        }
        return [...params.keys()].length ? params : undefined;
    }
    onSearchChange(domain, info) {
        this.state.searchDomain = Array.isArray(domain) ? JSON.parse(JSON.stringify(domain)) : [];
        if (info && typeof info === "object") {
            this.state.searchGroupBy = Array.isArray(info.groupBy) ? JSON.parse(JSON.stringify(info.groupBy)) : [];
            this.state.searchListState = info.listState && typeof info.listState === "object"
                ? JSON.parse(JSON.stringify(info.listState)) : null;
            const query = info.query && typeof info.query === "object" && !Array.isArray(info.query)
                ? { ...info.query } : {};
            this.state.searchQuery = query;
            this.writeSearchAddress(query);
        }
        this.state.offset = 0;
        return this.reload();
    }
    /** Keep the page address in step with the search bar's facets, filters and grouping. */
    writeSearchAddress(query) {
        if (typeof this.action?.setSearchQuery !== "function") return;
        try { this.action.setSearchQuery(query); } catch { /* address rewrite is best effort */ }
    }
    /** Refresh the address from the pure search model after the view changes its list state. */
    syncSearchAddressFromModel() {
        const model = this.searchBridge?.model;
        if (!model || typeof model.serializeToUrlParams !== "function") return;
        try {
            const params = new URLSearchParams();
            model.serializeToUrlParams(params);
            const query = {
                search_facets: params.get("search_facets") ?? undefined,
                search_filters: params.get("search_filters") ?? undefined,
                search_groupby: params.get("search_groupby") ?? undefined,
            };
            this.state.searchQuery = query;
            this.writeSearchAddress(query);
        } catch { /* state stays local when it cannot fit in the address */ }
    }
    pageSize() {
        return Number(this.params.limit) > 0 ? Number(this.params.limit) : 80;
    }
    order() {
        return this.params.order || null;
    }
    /** Load and translate the get_views response of this view type (with the search
     *  view in the same call); failures leave the action params as the only config. */
    async loadViewMeta() {
        if (this._viewMetaLoaded) return;
        this._viewMetaLoaded = true;
        this.viewMeta = null;
        this.viewConfig = null;
        this.viewMessage = "";
        this._viewResponse = null;
        if (!this.model) return;
        const type = this.viewType();
        const views = [];
        const actionViewId = Number.isSafeInteger(this.props.viewId) && this.props.viewId > 0 ? this.props.viewId : false;
        if (ARCH_VIEW_TYPES.has(type)) views.push([actionViewId || this.params.view_id || false, type]);
        views.push([this.params.search_view_id || false, "search"]);
        const options = { toolbar: this.params.toolbar !== false };
        const actionId = this.actionIdValue();
        if (actionId) {
            options.action_id = actionId;
            options.load_filters = true;
        } else if (this.params.load_filters) {
            options.load_filters = true;
        }
        let response = null;
        try {
            response = await this.orm.call(this.model, "get_views", [], {
                views, options, context: this.context(),
            });
        } catch { response = null; }
        if (!response || typeof response !== "object" || Array.isArray(response)) response = null;
        this._viewResponse = response;
        this.searchView = null;
        this.modelRawFields = response && response.models && response.models[this.model]
            && response.models[this.model].fields && typeof response.models[this.model].fields === "object"
            ? response.models[this.model].fields : null;
        this.searchIrFilters = response && response.views && response.views.search
            && Array.isArray(response.views.search.filters) ? response.views.search.filters : null;
        if (response && response.views && typeof response.views.search?.arch === "string") {
            const rawFields = response.models && response.models[this.model] ? response.models[this.model].fields : null;
            if (rawFields) {
                try {
                    this.searchView = buildSearchView(this.model, response.views.search.arch, rawFields);
                } catch { this.searchView = null; }
            }
        }
        if (ARCH_VIEW_TYPES.has(type) && response) {
            try {
                this.viewMeta = describeViewResponse(this.model, type, response, { mobile: Boolean(this.params.mobile) });
            } catch (error) {
                this.viewMeta = null;
                this.viewMessage = String((error && error.message) || error);
            }
        }
        try { this.readViewConfig(); } catch { this.viewConfig = null; }
    }
    /** Subclasses translate `this.viewMeta` into their pure reader configuration. */
    readViewConfig() {}
    /** Admit a search panel candidate: either the search view arch of the model
     *  or an already admitted panel passed through `params.searchPanel`. */
    async loadSearchPanel() {
        this._panelLoaded = true;
        this.panel = null;
        this.selectionPanel = null;
        this.panelMessage = "";
        if (!this.model) return;
        let candidate = this.params.searchPanel || null;
        if (!candidate) {
            let response = this._viewResponse;
            if (!response) {
                try {
                    response = await this.orm.call(this.model, "get_views", [], {
                        views: [[this.params.search_view_id || false, "search"]],
                        options: {},
                        context: this.context(),
                    });
                } catch { response = null; }
            }
            const searchView = response && response.views && response.views.search;
            const rawFields = response && response.models && response.models[this.model]
                ? response.models[this.model].fields : null;
            if (searchView && typeof searchView.arch === "string" && rawFields) {
                candidate = searchPanelFromArch(searchView.arch, this.model, rawFields, { viewType: this.viewType() });
            }
        }
        if (!candidate || typeof candidate !== "object") return;
        if (candidate.kind === "sections") {
            if (!Array.isArray(candidate.sections) || !Array.isArray(candidate.viewTypes)) return;
            const panel = sectionsPanelForView(this.viewType(), [candidate]);
            if (panel) this.panel = panel;
            return;
        }
        if (candidate.kind === "selection") {
            this.selectionPanel = candidate;
            if (!this.state.selectionChoice && typeof candidate.defaultValue === "string") {
                this.state.selectionChoice = candidate.defaultValue;
            }
            return;
        }
        if (candidate.kind === "unsupported") {
            this.panelMessage = typeof candidate.message === "string" ? candidate.message : "";
        }
    }
    async load() {
        const seq = (this._loadSeq = (this._loadSeq || 0) + 1);
        try {
            if (!this.model) {
                if (seq === this._loadSeq) {
                    this.state.records = [];
                    this.state.total = 0;
                }
                return;
            }
            await this.ensureViewLoaded();
            if (seq !== this._loadSeq) return;
            const result = await this.loadRecords(seq);
            if (seq !== this._loadSeq) return;
            if (result && typeof result === "object") {
                if (Array.isArray(result.records)) this.state.records = result.records;
                if (typeof result.total === "number" && Number.isFinite(result.total)) this.state.total = result.total;
            }
        } catch (error) {
            if (seq === this._loadSeq) this.state.error = String((error && error.message) || error);
        } finally {
            if (seq === this._loadSeq) this.state.loading = false;
        }
    }
    async ensureViewLoaded() {
        const category = registry.category("views");
        const key = this.viewDescriptorKey();
        const registered = key && typeof category.contains === "function" && category.contains(key);
        if (!registered) await this.loadLazyViewBundle();
        if (!this._viewMetaLoaded) await this.loadViewMeta();
        if (!this._panelLoaded) await this.loadSearchPanel();
    }
    /** Read the records of one load generation; subclasses may replace the read (grouping). */
    async loadRecords() {
        const fields = [...new Set([...this.fields(), "id"])];
        const kwargs = { limit: this.state.limit || this.pageSize(), offset: this.state.offset };
        if (this.order()) kwargs.order = this.order();
        const records = await this.orm.searchRead(this.model, this.domain(), fields, kwargs);
        let total = this.state.total;
        if (this.params.with_count || this.params.show_pager !== false) {
            total = await this.orm.searchCount(this.model, this.domain());
        }
        return { records, total };
    }
    reload() {
        this.state.loading = true;
        return this.load();
    }
    value(record, name) {
        return record ? record[name] : undefined;
    }
    text(record, name = "display_name") {
        const value = this.value(record, name);
        return typeof value === "string" ? value : textOf(value);
    }
    // ---- search panel -----------------------------------------------------------------
    panelActive() {
        return Boolean(this.panel);
    }
    panelNotice() {
        if (this.panel?.notice) return this.panel.notice;
        if (this.selectionPanel?.notice) return this.selectionPanel.notice;
        return this.panelMessage;
    }
    searchPanelState() {
        if (!this.panel) return { activeCategories: new Map(), activeFilters: new Map() };
        try { return searchPanelSelectionState(this.panel, this.state.panelSelection); }
        catch { return searchPanelSelectionState(this.panel, ""); }
    }
    searchPanelDomain() {
        const domain = [];
        if (this.panel) {
            const { activeCategories, activeFilters } = this.searchPanelState();
            domain.push(...searchPanelDomain(this.panel.sections, activeCategories, activeFilters));
        }
        if (this.selectionPanel && this.state.selectionChoice) {
            domain.push([this.selectionPanel.field.name, "=", this.state.selectionChoice]);
        }
        return domain;
    }
    viewPanelProps() {
        return {
            panel: this.panel,
            model: this.model,
            domain: this.viewDomain,
            selection: this.state.panelSelection,
            context: this.context(),
            onChange: (selection) => this.onSearchPanelChange(selection),
        };
    }
    onSearchPanelChange(selection) {
        this.state.panelSelection = typeof selection === "string" ? selection : "";
        return this.reload();
    }
    // ---- cog menu (get_views toolbar + cogMenu registry) ------------------------------
    /** Toolbar of this view from the described view, its payload or the raw response. */
    cogToolbar() {
        const type = this.viewType();
        const described = this.viewMeta?.view?.actionMenus;
        if (described !== undefined && described !== null) return described;
        const payload = this.viewMeta?.viewPayloads?.get(type);
        if (payload?.actionMenus !== undefined && payload.actionMenus !== null) return payload.actionMenus;
        return this._viewResponse?.views?.[type]?.toolbar || {};
    }
    cogActiveIds() {
        return this.state.records.map((record) => record?.id)
            .filter((id) => Number.isSafeInteger(id) && id > 0);
    }
    cogMenuProps() {
        return {
            items: this.cogToolbar(),
            resModel: this.model,
            context: this.context(),
            domain: this.domain(),
            getActiveIds: () => this.cogActiveIds(),
            isDomainSelected: this.params.select_all === true,
            shouldExecuteAction: () => true,
            onActionExecuted: () => this.reload(),
            loadExtraPrintItems: () => [],
            printDropdownTitle: "Print",
        };
    }
    // ---- control panel (view + search + cog + pager + view switcher) ------------------
    viewTitle() {
        if (typeof this.params.title === "string" && this.params.title) return this.params.title;
        const type = this.viewType();
        return type ? type[0].toUpperCase() + type.slice(1) : "";
    }
    /** View types available in this action, from get_views payloads or the raw response. */
    viewEntryTypes() {
        const seen = new Set();
        const types = [];
        const add = (type) => {
            if (typeof type !== "string" || !type || type === "search" || seen.has(type)) return;
            seen.add(type);
            types.push(type);
        };
        const actionViews = this.props.action?.views || this.props.views;
        if (Array.isArray(actionViews)) {
            for (const entry of actionViews) if (Array.isArray(entry)) add(entry[1]);
        }
        if (this.viewMeta?.viewPayloads instanceof Map) {
            for (const type of this.viewMeta.viewPayloads.keys()) add(type);
        }
        for (const type of Object.keys(this._viewResponse?.views || {})) add(type);
        return types;
    }
    controlPanelProps() {
        const type = this.viewType();
        return {
            display: {
                showSearch: this.params.show_search !== false,
                showButtons: true,
                showPager: this.params.show_pager !== false,
                showViewSwitcher: this.params.show_view_switcher !== false,
                layout: this.params.mobile ? "compact" : "normal",
            },
            title: this.viewTitle(),
            model: this.model,
            search: {
                Component: this.components.SearchBar,
                props: {
                    record: {},
                    readonly: true,
                    model: this.model,
                    actionId: this.actionIdValue() || undefined,
                    view: this.searchView || null,
                    modelFields: this.modelRawFields || undefined,
                    initialQuery: this.initialSearchQuery(),
                    searchBridge: this.searchBridge,
                    context: this.context(),
                    onChange: (domain, info) => this.onSearchChange(domain, info),
                },
            },
            cogMenu: this.cogMenuProps(),
            pager: {
                ...controlPanelPagerProps(this.state.offset, this.state.limit, this.state.total),
                onUpdate: (bounds) => this.setPagerBounds(bounds),
            },
            viewSwitcher: {
                entries: this.viewEntryTypes(),
                activeType: type,
                onSwitchView: (viewType, options) => this.switchView(viewType, options),
            },
        };
    }
    /** Pager onUpdate: keep the bounded page size/offset, then reload the view. */
    setPagerBounds(bounds) {
        if (!bounds || typeof bounds !== "object") return undefined;
        if (Number.isSafeInteger(bounds.offset) && bounds.offset >= 0) this.state.offset = bounds.offset;
        if (Number.isSafeInteger(bounds.limit) && bounds.limit > 0) this.state.limit = bounds.limit;
        return this.reload();
    }
    /** View switcher handler: prefer the Odoo action service, fall back to doAction. */
    switchView(viewType, options = {}) {
        if (typeof viewType !== "string" || !viewType) return undefined;
        if (typeof this.action?.switchView === "function") return this.action.switchView(viewType, {}, options);
        if (typeof this.action?.doAction === "function") {
            return this.action.doAction({
                type: "ir.actions.act_window", res_model: this.model, views: [[false, viewType]],
            });
        }
        return undefined;
    }
    selectionChoices() {
        return (this.selectionPanel?.field?.selection || []).filter((entry) => Array.isArray(entry));
    }
    selectionActive(key) {
        return Boolean(this.state.selectionChoice) && this.state.selectionChoice === key;
    }
    selectionLabel() {
        return this.selectionPanel?.label || "";
    }
    pickSelection(key) {
        this.state.selectionChoice = this.state.selectionChoice === key ? "" : key;
        return this.reload();
    }
    /** Card sub-view adapter: read-only widget environment over one kanban record. */
    cardRpc() {
        if (!this._cardRpc) this._cardRpc = makeRecordRpc(this.orm);
        return this._cardRpc;
    }
    cardFields() {
        const raw = this.params.card_fields;
        if (!Array.isArray(raw)) return this.kanbanArchFields();
        const seen = new Set();
        const fields = [];
        for (const entry of raw) {
            const source = typeof entry === "string" ? { name: entry } : entry;
            if (!source || typeof source.name !== "string" || !source.name) continue;
            if (source.name === "id" || seen.has(source.name)) continue;
            seen.add(source.name);
            const kind = source.kind || source.type || "char";
            fields.push({
                name: source.name,
                label: source.string || source.label || source.name,
                kind,
                widget: source.widget || kind,
                selection: source.selection ?? null,
                relation: source.relation ?? null,
                relationField: source.relationField ?? null,
                readonly: true,
                options: source.options || {},
                modifiers: source.modifiers || {},
                ...(source.descriptor ? { descriptor: source.descriptor } : {}),
                ...(source.attrs ? { attrs: source.attrs } : {}),
                ...(source.className ? { className: source.className } : {}),
                ...(source.decorations ? { decorations: source.decorations } : {}),
                ...(source.invisible === true ? { invisible: true } : {}),
                ...(source.role ? { role: source.role } : {}),
            });
        }
        return fields;
    }
    cardLayout() {
        const fields = this.cardFields();
        if (!fields.length) return null;
        const title = fields.find((field) => field.role === "title") || fields.find((field) => !field.role) || fields[0];
        return {
            title,
            lines: fields.filter((field) => field !== title && (!field.role || field.role === "line")),
            aside: fields.find((field) => field.role === "aside") || null,
            footer: fields.filter((field) => field.role === "footer"),
        };
    }
    cardFieldVisible(record, field) {
        if (!field || field.invisible === true) return false;
        if (!field.modifiers?.invisible) return true;
        try {
            const effective = effectiveField(field, this.metaFields(), record || {}, this.evalScope());
            return !effective.invisible;
        } catch { return true; }
    }
    cardFieldDecorations(record, field) {
        return fieldDecorations(field, this.metaFields(), record || {}, this.evalScope());
    }
    cardFieldClass(record, field) {
        const names = [];
        if (field && typeof field.className === "string" && field.className.trim()) names.push(field.className.trim());
        for (const name of this.cardFieldDecorations(record, field)) names.push(`decoration-${name}`);
        names.push("field-view-card");
        try {
            const key = resolveFieldWidgetFor(field, "card", this.jsClass).key.replace(/[^a-zA-Z0-9_-]+/g, "-");
            if (key) names.push(`field-widget-resolved-${key}`);
        } catch { /* widget class is presentation only */ }
        return ` ${names.join(" ")}`;
    }
    cardEmpty(value) {
        return value === false || value === null || value === undefined || value === ""
            || (Array.isArray(value) && value.length === 0);
    }
    cardFieldWidget(field) {
        return resolveFieldWidgetFor(field, "card", this.jsClass).widget;
    }
    cardForm(record) {
        const values = record || {};
        return {
            components: formComponents,
            model: this.model,
            jsClass: () => this.jsClass,
            record: { values, fields: this.cardFields() },
            fieldValue: (name) => values[name],
            isReadonly: () => true,
            context: () => this.context(),
            locale: () => "en-US",
            numericLocale: () => ({ decimal_point: ".", thousands_sep: ",", grouping: [3, 0] }),
            dateLocale: () => ({ lang: "en-US", tz: "UTC", date_format: "%Y-%m-%d", time_format: "%H:%M:%S" }),
            rpc: this.cardRpc(),
            reportError: () => {},
            editField: () => {},
            openRecord: (model, id) => this.openRecord(model, id),
            searchRelation: async () => [],
            quickCreateRelation: async () => { throw new Error("Kanban card fields cannot be edited here."); },
        };
    }
    cardWidgetProps(field, record) {
        const resolved = resolveFieldWidgetFor(field, "card", this.jsClass);
        const widget = resolved.widget;
        const value = Object.hasOwn(record || {}, field.name) ? record[field.name] : false;
        const env = {
            field: { ...field, readonly: true },
            value: value === undefined ? false : value,
            form: this.cardForm(record),
            values: record || {},
            model: this.model,
            fields: this.cardFields(),
            changed: false,
            viewContext: "card",
            jsClass: this.jsClass,
            readonly: true,
            readOnly: true,
            resolvedWidget: resolved.key,
            rpc: this.cardRpc(),
            context: this.context(),
            run: (job) => Promise.resolve().then(job).catch(() => undefined),
            report: () => {},
            setError: () => {},
            change: () => {},
            openRecord: (model, id) => this.openRecord(model, id),
        };
        return { widget, env };
    }
    cardColorClass(record, layout) {
        const color = layout.aside ? record[layout.aside.name] : false;
        return typeof color === "number" && color > 0 ? ` kanban-card-tone-${Math.abs(Math.trunc(color)) % 12}` : "";
    }
    cardOpen(record) {
        const id = record ? record.id : undefined;
        if (typeof id !== "number") return undefined;
        return this.openRecord(this.model, id);
    }
    async openRecord(model, id, options = {}) {
        if (!this.action || typeof this.action.doAction !== "function") return;
        const current = typeof this.action.currentAction === "object" && this.action.currentAction
            ? this.action.currentAction : this.action.state?.current?.action;
        const targetOptions = { viewType: "form", resId: id, ...(options && typeof options === "object" ? options : {}) };
        if (model === this.model && current && current.type === "ir.actions.act_window") {
            return this.action.doAction({ ...current, res_model: model, res_id: id }, targetOptions);
        }
        await this.action.doAction({ type: "ir.actions.act_window", res_model: model, res_id: id, views: [[false, "form"]] }, targetOptions);
    }
    async openNewRecord() {
        if (!this.action || typeof this.action.doAction !== "function") return undefined;
        const current = typeof this.action.currentAction === "object" && this.action.currentAction
            ? this.action.currentAction : this.action.state?.current?.action;
        if (current && current.type === "ir.actions.act_window") {
            return this.action.doAction({ ...current, res_model: this.model, res_id: false }, { viewType: "form", resId: false });
        }
        return this.action.doAction({ type: "ir.actions.act_window", res_model: this.model, res_id: false, views: [[false, "form"]] });
    }
}

export class PivotView extends AppView {
    static template = "webclient_next.PivotView";
    static viewType = "pivot";

    setup() {
        super.setup();
        this.state.rowField = this.params.pivot_rows || this.params.group_by || "";
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        if (!view) return;
        try {
            const catalogue = viewFieldCatalogue(this.viewMeta.fields);
            this.viewConfig = readPivotView(view, catalogue);
        } catch { this.viewConfig = null; }
    }
    rowSpec() {
        const raw = this.params.pivot_rows || this.params.group_by;
        if (raw) return String(raw);
        const row = this.viewConfig?.rows?.[0];
        return row ? specName(row) : "";
    }
    colSpec() {
        if (this.params.pivot_cols !== undefined) return String(this.params.pivot_cols);
        const col = this.viewConfig?.cols?.[0];
        return col ? specName(col) : "";
    }
    measureSpecs() {
        if (this.params.pivot_measures !== undefined) return String(this.params.pivot_measures);
        const initial = this.viewConfig?.initial || [];
        return initial.filter((name) => name !== "__count").join(",");
    }
    fields() {
        const names = (spec) => String(spec || "").split(",").map((s) => s.split(":")[0]).filter((name) => name && name !== "__count");
        return [...new Set([
            ...super.fields(),
            ...names(this.rowSpec()),
            ...names(this.colSpec()),
            ...names(this.measureSpecs()),
        ])];
    }
    /** Rows/cols are kept as address-safe keys; text that cannot travel
     *  literally is wrapped by addressKey (pivot-address.ts). */
    key(value) {
        return addressKey(value);
    }
    readKey(value) {
        return readAddressKey(value);
    }
    rowFieldName() {
        return String(this.rowSpec() || "").split(",")[0].split(":")[0] || "__count";
    }
    colFieldName() {
        return String(this.colSpec() || "").split(",")[0].split(":")[0] || "";
    }
    measureName() {
        const raw = String(this.measureSpecs() || "").split(",")[0].split(":")[0];
        return raw || "";
    }
    measureValue(records) {
        const measure = this.measureName();
        if (!measure || measure === "__count") return records.length;
        let sum = 0;
        for (const record of records) {
            const value = Number(record[measure]);
            if (Number.isFinite(value)) sum += value;
        }
        return sum;
    }
    /** Group records on the row axis and, optionally, the column axis. */
    pivotModel() {
        const rowField = this.rowFieldName();
        const colField = this.colFieldName();
        const rows = new Map();
        const cols = new Set();
        for (const record of this.state.records) {
            const rowKey = rowField === "__count" ? "All" : this.key(textOf(record[rowField]) || "(empty)");
            const rowId = JSON.stringify(rowKey);
            if (!rows.has(rowId)) rows.set(rowId, { key: rowKey, label: rowField === "__count" ? "All" : (textOf(record[rowField]) || "(empty)"), records: [], byCol: new Map() });
            const group = rows.get(rowId);
            group.records.push(record);
            if (colField) {
                const colKey = this.key(textOf(record[colField]) || "(empty)");
                const colId = JSON.stringify(colKey);
                cols.add(colId);
                group.byCol.set(colId, [...(group.byCol.get(colId) || []), record]);
            }
        }
        const colIds = [...cols].sort();
        const rowList = [...rows.values()].map((row) => ({
            ...row,
            total: this.measureValue(row.records),
            cells: colIds.map((colId) => ({ colId, value: this.measureValue(row.byCol.get(colId) || []) })),
        }));
        const colLabels = new Map();
        for (const record of this.state.records) {
            if (!colField) continue;
            const colId = JSON.stringify(this.key(textOf(record[colField]) || "(empty)"));
            if (!colLabels.has(colId)) colLabels.set(colId, textOf(record[colField]) || "(empty)");
        }
        const colTotals = new Map();
        for (const colId of colIds) {
            const records = this.state.records.filter((record) => JSON.stringify(this.key(textOf(record[colField]) || "(empty)")) === colId);
            colTotals.set(colId, this.measureValue(records));
        }
        const grand = this.measureValue(this.state.records);
        return { rowField, colField, colIds, colLabels, rows: rowList, grand, colTotals };
    }
    decodeKey(value) {
        return typeof value === "string" ? value : this.readKey(value);
    }
}

export class GraphView extends AppView {
    static template = "webclient_next.GraphView";
    static viewType = "graph";

    setup() {
        super.setup();
        this.state.mode = this.params.graph_mode || "bar";
        this.state.stacked = this.params.graph_stacked === true;
        this.state.cumulated = this.params.graph_cumulated === true;
        this.state.order = undefined;
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        if (!view) return;
        try {
            const catalogue = viewFieldCatalogue(this.viewMeta.fields);
            this.viewConfig = readGraphView(view, catalogue);
        } catch { this.viewConfig = null; }
        const config = this.viewConfig;
        if (!config) return;
        if (this.params.graph_mode === undefined) this.state.mode = config.mode || "bar";
        if (this.params.graph_stacked === undefined) this.state.stacked = Boolean(config.stacked);
        if (this.params.graph_cumulated === undefined) this.state.cumulated = Boolean(config.cumulated);
        if (this.params.graph_order === undefined) this.state.order = config.order ?? undefined;
    }
    groupSpec() {
        if (this.params.graph_groupby !== undefined) return String(this.params.graph_groupby);
        if (this.params.group_by !== undefined) return String(this.params.group_by);
        const groups = this.viewConfig?.groupBy || [];
        return groups.map(specName).join(",");
    }
    fields() {
        const names = (spec) => String(spec || "").split(",").map((s) => s.split(":")[0]).filter((name) => name && name !== "__count");
        const measure = this.measureName();
        return [...new Set([
            ...super.fields(),
            ...names(this.groupSpec()),
            ...(measure && measure !== "__count" ? [measure] : []),
        ])];
    }
    /** Round chart axis step to 1/2/5 x 10^n (graph-view.ts niceStep). */
    step(rough) {
        return niceStep(rough);
    }
    tick(n) {
        return formatCompactTick(n);
    }
    groupField() {
        const raw = String(this.groupSpec() || "").split(",")[0].split(":")[0];
        if (raw) return raw;
        const candidate = this.fields().find((name) => name !== "id" && name !== "display_name");
        return candidate || "display_name";
    }
    measureName() {
        if (this.params.graph_measure !== undefined) return this.params.graph_measure;
        if (this.viewConfig?.measure) return this.viewConfig.measure;
        return "";
    }
    aggregate(records) {
        const measure = this.measureName();
        if (!measure || measure === "__count") return records.length;
        return records.reduce((sum, record) => {
            const value = Number(record[measure]);
            return Number.isFinite(value) ? sum + value : sum;
        }, 0);
    }
    series() {
        const field = this.groupField();
        const buckets = new Map();
        for (const record of this.state.records) {
            const label = textOf(record[field]) || "(empty)";
            if (!buckets.has(label)) buckets.set(label, []);
            buckets.get(label).push(record);
        }
        const rows = [...buckets.entries()].map(([label, records]) => ({ label, value: this.aggregate(records) }));
        const order = this.params.graph_order !== undefined ? this.params.graph_order : this.state.order;
        if (order === "asc") rows.sort((a, b) => a.value - b.value);
        else if (order !== "none") rows.sort((a, b) => b.value - a.value);
        let running = 0;
        const values = rows.map((row) => {
            if (!this.state.cumulated) return row.value;
            running += row.value;
            return running;
        });
        const max = Math.max(1, ...values);
        const step = niceStep(max / 5);
        return {
            field,
            rows: rows.map((row, index) => ({
                label: row.label,
                value: values[index],
                height: Math.round((values[index] / max) * 180),
                y: 200 - Math.round((values[index] / max) * 180),
            })),
            max,
            step,
            total: values.reduce((sum, value) => sum + value, 0),
        };
    }
    points() {
        const data = this.series();
        const count = Math.max(1, data.rows.length - 1);
        return data.rows.map((row, index) => ({
            x: data.rows.length === 1 ? 200 : Math.round((index / count) * 380 + 10),
            y: row.y,
            label: row.label,
            value: row.value,
        }));
    }
    setMode(mode) {
        this.state.mode = mode;
    }
    pie() {
        const data = this.series();
        const total = data.total || 1;
        let offset = 0;
        const circumference = 2 * Math.PI * 60;
        return data.rows.map((row) => {
            const share = row.value / total;
            const segment = {
                label: row.label,
                value: row.value,
                share: Math.round(share * 1000) / 10,
                dasharray: `${Math.max(0, share * circumference)} ${circumference}`,
                dashoffset: -offset,
            };
            offset += share * circumference;
            return segment;
        });
    }
}

export class GanttView extends AppView {
    static template = "webclient_next.GanttView";
    static viewType = "gantt";

    setup() {
        super.setup();
        this.state.scale = this.params.gantt_scale || this.props.scale || "month";
        this.state.date = this.params.gantt_date || this.props.date || today();
        this.state.order = undefined;
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        const node = view?.nodes?.[0];
        if (!node || node.kind !== "gantt") return;
        this.viewConfig = node;
        if (this.params.gantt_scale === undefined && !this.props.scale) {
            this.state.scale = node.defaultScale || "month";
        }
    }
    dateStartField() {
        return this.params.date_start || this.viewConfig?.dateStart?.name || "date_start";
    }
    dateStopField() {
        return this.params.date_stop || this.viewConfig?.dateStop?.name || "date_stop";
    }
    labelFieldName() {
        return this.viewConfig?.labelField?.name || "";
    }
    fields() {
        return [...new Set([
            ...super.fields(),
            this.dateStartField(),
            this.dateStopField(),
            this.params.group_by || this.viewConfig?.groupBy?.name || "display_name",
            ...(this.labelFieldName() ? [this.labelFieldName()] : []),
            ...(this.viewConfig?.color?.name ? [this.viewConfig.color.name] : []),
        ])];
    }
    pageSize() {
        return GANTT_PAGE_SIZE;
    }
    range() {
        return ganttPeriodRange(this.state.scale, new Date(this.state.date + "T00:00:00Z"));
    }
    move(direction) {
        const next = ganttStep(this.state.scale, new Date(this.state.date + "T00:00:00Z"), direction);
        this.state.date = next.toISOString().slice(0, 10);
    }
    /** Date fields are inclusive at stop, datetimes half-open (gantt.ts). */
    domainFor(startField, stopField, isDate) {
        return ganttRange(startField, stopField, this.range(), isDate);
    }
    bars() {
        const range = this.range();
        const startTs = range.start.getTime();
        const span = Math.max(1, range.end.getTime() - startTs);
        const startField = this.dateStartField();
        const stopField = this.dateStopField();
        const labelField = this.labelFieldName();
        return this.state.records.map((record) => {
            const rawStart = Date.parse(String(record[startField] || "").replace(" ", "T"));
            const rawStop = Date.parse(String(record[stopField] || "").replace(" ", "T"));
            const start = Number.isFinite(rawStart) ? rawStart : startTs;
            const stop = Number.isFinite(rawStop) && rawStop >= start ? rawStop : start + 86400000;
            const left = Math.max(0, Math.min(100, ((start - startTs) / span) * 100));
            const width = Math.max(2, Math.min(100 - left, ((stop - start) / span) * 100));
            const label = (labelField && this.text(record, labelField)) || this.text(record);
            return { id: record.id, label, left, width };
        });
    }
}

export class CalendarView extends AppView {
    static template = "webclient_next.CalendarView";
    static viewType = "calendar";

    setup() {
        super.setup();
        this.state.scale = this.params.calendar_scale || this.props.scale || "month";
        this.state.date = this.params.calendar_date || this.props.date || today();
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        if (!view) return;
        try { this.viewConfig = readCalendarView(view); }
        catch { this.viewConfig = null; }
        const root = this.viewConfig?.root;
        if (!root) return;
        if (this.params.calendar_scale === undefined && !this.props.scale) this.state.scale = root.mode || "month";
        if (Array.isArray(root.scales) && !root.scales.includes(this.state.scale)) {
            this.state.scale = root.mode || root.scales[0] || this.state.scale;
        }
    }
    dateStartField() {
        return this.params.date_start || this.viewConfig?.root?.dateStart?.name || "date_start";
    }
    dateStopField() {
        if (this.params.date_stop) return String(this.params.date_stop);
        const root = this.viewConfig?.root;
        if (root) return root.dateStop?.name || "";
        return "date_stop";
    }
    fields() {
        const stop = this.dateStopField();
        return [...new Set([
            ...super.fields(),
            this.dateStartField(),
            ...(stop ? [stop] : []),
            ...(this.viewConfig?.root?.allDay?.name ? [this.viewConfig.root.allDay.name] : []),
            ...(this.viewConfig?.root?.color?.name ? [this.viewConfig.root.color.name] : []),
        ])];
    }
    range() {
        const overflow = this.viewConfig?.root?.monthOverflow ?? this.state.scale === "month";
        return calendarRange(this.state.scale, new Date(this.state.date + "T00:00:00Z"), overflow);
    }
    move(direction) {
        const next = calendarStep(this.state.scale, new Date(this.state.date + "T00:00:00Z"), direction);
        this.state.date = next.toISOString().slice(0, 10);
    }
    days() {
        const range = this.range();
        const days = [];
        const total = Math.max(1, Math.round((range.end.getTime() - range.start.getTime()) / 86400000));
        for (let index = 0; index < total; index++) {
            const day = new Date(range.start.getTime() + index * 86400000);
            days.push({ key: day.toISOString().slice(0, 10), day: day.getUTCDate(), weekend: [0, 6].includes(day.getUTCDay()) });
        }
        return days;
    }
    events() {
        const dateField = this.dateStartField();
        const byDay = new Map();
        for (const record of this.state.records) {
            const raw = String(record[dateField] || "").slice(0, 10);
            if (!raw) continue;
            if (!byDay.has(raw)) byDay.set(raw, []);
            byDay.get(raw).push({ id: record.id, label: this.text(record) });
        }
        return byDay;
    }
    eventsOn(day) {
        return this.events().get(day.key) || [];
    }
}

const kanbanTemplateComponents = {};
/** Recursive renderer of a kanban QWeb `<templates>` node tree. */
export class KanbanTemplateNode extends Component {
    static template = "webclient_next.KanbanTemplateNode";
    props = useProps({
        node: t.object(),
        record: t.object().optional(),
        host: t.object().optional(),
    });
    get components() { return kanbanTemplateComponents; }
    get node() { return this.props.node || {}; }
    get record() { return this.props.record || {}; }
    get host() { return this.props.host || {}; }
    get kind() { return this.node.kind || ""; }
    get text() { return typeof this.node.text === "string" ? this.node.text : ""; }
    get tag() {
        const tag = this.node.tag;
        return typeof tag === "string" && /^[a-z][a-z0-9]*$/.test(tag) ? tag : "span";
    }
    get attrs() {
        const attrs = this.node.attrs;
        return attrs && typeof attrs === "object" && !Array.isArray(attrs) ? attrs : {};
    }
    get children() {
        return Array.isArray(this.node.children) ? this.node.children : [];
    }
    get fieldVisible() {
        const field = this.node.field;
        if (!field) return false;
        if (typeof this.host.fieldVisible === "function") {
            try { return Boolean(this.host.fieldVisible(field, this.record)); } catch { return true; }
        }
        return field.invisible !== true;
    }
    get fieldAttrs() {
        const field = this.node.field || {};
        const attrs = { ...this.attrs };
        delete attrs.class;
        const classes = [];
        if (this.attrs.class) classes.push(this.attrs.class);
        let extra = "";
        if (typeof this.host.fieldClass === "function") {
            try { extra = String(this.host.fieldClass(field, this.record) || ""); } catch { extra = ""; }
        }
        if (extra.trim()) classes.push(extra.trim());
        if (!classes.join(" ").includes("field-view-card")) classes.push("field-view-card");
        const native = this.nativeFieldInfo;
        if (native) {
            const widgetKey = String(field.widget || field.kind || "char")
                .replace(/[^a-zA-Z0-9_-]+/g, "-");
            classes.push("appweb-qweb-field-native", "o_field_widget", `o_field_${widgetKey}`);
        }
        attrs.class = ["appweb-qweb-field", ...classes].join(" ").trim();
        attrs["data-field"] = field.name || "";
        attrs["data-view-context"] = "card";
        return attrs;
    }
    get nativeFieldInfo() {
        if (this.kind !== "field" || typeof this.host.nativeField !== "function") return null;
        try { return this.host.nativeField(this.node.field, this.attrs, this.record) || null; } catch { return null; }
    }
    get nativeFieldComponent() {
        const info = this.nativeFieldInfo;
        return info ? info.Component : null;
    }
    get nativeFieldProps() {
        const info = this.nativeFieldInfo;
        return info ? info.props : {};
    }
    childProps(child) {
        return { node: child, record: this.props.record, host: this.props.host };
    }
    onClick(ev) {
        const action = this.node.action;
        if (action && typeof action === "object") {
            ev.preventDefault();
            ev.stopPropagation();
            if (typeof this.host.action === "function") this.host.action(action, this.record);
            return;
        }
        const tag = this.node.tag;
        if (tag === "a") {
            const href = this.attrs.href;
            if (typeof href === "string" && href && href !== "#") ev.stopPropagation();
            return;
        }
        if (tag === "button") ev.stopPropagation();
    }
}
Object.assign(kanbanTemplateComponents, { KanbanTemplateNode, WidgetHost, ViewWidget });

export class KanbanView extends AppView {
    static template = "webclient_next.KanbanView";
    static viewType = "kanban";

    setup() {
        super.setup();
        this.state.foldRaw = this.params.kanban_fold || "";
        this._kanbanProgress = undefined;
        this._kanbanTemplateHost = null;
        this._kanbanCardData = new WeakMap();
        this._kanbanColumns = null;
        this._kanbanGroupSpec = "";
        this._kanbanLoaded = new Map();
    }
    /** js_class convention: only a descriptor whose `type` is "kanban" drives this view. */
    kanbanDescriptorProps() {
        const descriptor = this.nativeViewDescriptor();
        if (!descriptor || descriptor.type !== "kanban") return null;
        try { return this.descriptorViewProps(descriptor); } catch { return null; }
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        this._kanbanProgress = undefined;
        this._kanbanTemplateHost = null;
        this._kanbanCardData = new WeakMap();
        if (!view) return;
        try {
            const root = kanbanRoot(view);
            const descriptorProps = this.kanbanDescriptorProps();
            const archInfo = descriptorProps && descriptorProps.archInfo && typeof descriptorProps.archInfo === "object"
                ? descriptorProps.archInfo : null;
            const templates = Array.isArray(root.templates) ? root.templates : [];
            const templateFields = [];
            const seenFields = new Set();
            const collect = (node, depth = 0) => {
                if (!node || typeof node !== "object" || depth > 64) return;
                if (node.kind === "field" && node.field && typeof node.field.name === "string"
                    && !seenFields.has(node.field.name)) {
                    seenFields.add(node.field.name);
                    templateFields.push(node.field);
                }
                for (const child of Array.isArray(node.children) ? node.children : []) collect(child, depth + 1);
            };
            for (const template of templates) collect(template && template.node);
            this.viewConfig = {
                root,
                layout: kanbanLayout(view),
                archInfo,
                buttonTemplate: descriptorProps && typeof descriptorProps.buttonTemplate === "string"
                    ? descriptorProps.buttonTemplate : null,
                templates,
                templateFields,
            };
        } catch { this.viewConfig = null; }
    }
    /** Descriptor ArchParser `archInfo` (progressbar, activeActions, ...), if any. */
    kanbanArchInfo() {
        return this.viewConfig?.archInfo || null;
    }
    kanbanButtonTemplate() {
        return this.viewConfig?.buttonTemplate || "";
    }
    isReadonly() {
        if (super.isReadonly()) return true;
        const active = this.kanbanArchInfo()?.activeActions;
        return Boolean(active && active.edit === false);
    }
    kanbanProgressConfig() {
        if (this._kanbanProgress !== undefined) return this._kanbanProgress;
        try { this._kanbanProgress = kanbanProgressConfig(this.viewConfig?.root || null, this.kanbanArchInfo()); }
        catch { this._kanbanProgress = null; }
        return this._kanbanProgress;
    }
    /** Progressbar state for a column or the whole ungrouped board. */
    kanbanProgress(records) {
        const config = this.kanbanProgressConfig();
        if (!config) return null;
        try { return kanbanProgressBars(config, records); } catch { return null; }
    }
    kanbanTemplates() {
        const templates = this.viewConfig?.templates;
        return Array.isArray(templates) ? templates : [];
    }
    kanbanTemplateNode(name) {
        return this.kanbanTemplates().find((entry) => entry && entry.name === name)?.node || null;
    }
    hasKanbanTemplate(name) {
        return Boolean(this.kanbanTemplateNode(name));
    }
    kanbanCardTemplateName() {
        if (this.hasKanbanTemplate("card")) return "card";
        if (this.hasKanbanTemplate("kanban-box")) return "kanban-box";
        return "";
    }
    hasQwebCard() {
        return Boolean(this.kanbanCardTemplateName());
    }
    hasKanbanMenu() {
        return this.hasKanbanTemplate("menu");
    }
    kanbanTemplateFields() {
        return Array.isArray(this.viewConfig?.templateFields) ? this.viewConfig.templateFields : [];
    }
    kanbanTemplateFieldNames() {
        return this.kanbanTemplateFields().map((field) => field && field.name)
            .filter((name) => typeof name === "string" && name);
    }
    kanbanScopeFields() {
        const byName = new Map();
        const described = Array.isArray(this.viewMeta?.view?.fields) ? this.viewMeta.view.fields : [];
        for (const field of [...this.cardFields(), ...this.kanbanTemplateFields(), ...described]) {
            if (!field || typeof field.name !== "string" || !field.name || byName.has(field.name)) continue;
            byName.set(field.name, field);
        }
        return [...byName.values()];
    }
    kanbanTemplateHost() {
        if (!this._kanbanTemplateHost) {
            const view = this;
            this._kanbanTemplateHost = {
                fieldProps: (field, record) => view.cardWidgetProps(field, record),
                fieldClass: (field, record) => view.cardFieldClass(record, field),
                fieldVisible: (field, record) => view.cardFieldVisible(record, field),
                nativeField: (field, attrs, record) => view.cardNativeField(field, attrs, record),
                widgetProps: (node, record) => view.cardViewWidgetProps(record, node),
                action: (action, record) => view.kanbanAction(record, action),
            };
        }
        return this._kanbanTemplateHost;
    }
    kanbanCardScope(record) {
        const active = this.kanbanArchInfo()?.activeActions;
        const readonly = this.isReadonly();
        const editable = !readonly && active?.edit !== false && this.canEditView();
        const deletable = !readonly && active?.delete !== false && this.canDeleteView();
        return qwebKanbanScope(record, this.kanbanScopeFields(), {
            editable, deletable, readonly,
            context: this.context(),
            selectionMode: false,
        });
    }
    kanbanCardTree(record) {
        const name = this.kanbanCardTemplateName();
        if (!name) return [];
        try { return renderQwebTemplate(this.kanbanTemplates(), name, this.kanbanCardScope(record)); }
        catch { return []; }
    }
    kanbanMenuTree(record) {
        if (!this.hasKanbanMenu()) return [];
        try { return renderQwebTemplate(this.kanbanTemplates(), "menu", this.kanbanCardScope(record)); }
        catch { return []; }
    }
    kanbanNodeProps(node, record) {
        return { node, record, host: this.kanbanTemplateHost() };
    }
    kanbanCardColorClass(record) {
        const name = this.viewConfig?.root?.highlightColor?.name;
        if (!name || !record) return "";
        const value = Number(record[name]);
        return Number.isFinite(value) && value > 0 ? ` kanban-card-tone-${Math.abs(Math.trunc(value)) % 12}` : "";
    }
    /** Odoo field metadata map (`record.fields`) for business field widgets. */
    cardFieldMetadata() {
        const fields = {};
        for (const field of this.kanbanScopeFields()) {
            if (!field || typeof field.name !== "string" || !field.name) continue;
            fields[field.name] = {
                name: field.name,
                type: field.kind || "char",
                string: field.label || field.name,
                readonly: true,
                ...(field.relation ? { relation: field.relation } : {}),
                ...(Array.isArray(field.selection) ? { selection: field.selection } : {}),
            };
        }
        return fields;
    }
    /** Read-only data map for one card record; sample graph payloads get demo
     *  values once per record (Odoo's dashboard kanban convention). */
    cardRecordData(record) {
        if (!record || typeof record !== "object") return {};
        if (this._kanbanCardData?.has(record)) return this._kanbanCardData.get(record);
        const data = { ...record };
        for (const [name, value] of Object.entries(record)) {
            if (typeof value !== "string" || !value.includes("sample")) continue;
            const next = kanbanSampleGraphValue(value);
            if (next !== value) data[name] = next;
        }
        try { this._kanbanCardData?.set(record, data); } catch { /* record may be frozen */ }
        return data;
    }
    /** Minimal Odoo `Record` shape (data/fields/model/context) for native field
     *  widgets mounted in a read-only QWeb kanban card. */
    cardRecordContract(record) {
        const data = this.cardRecordData(record);
        const id = Number.isSafeInteger(record?.id) && record.id > 0 ? record.id : false;
        const context = this.context();
        const model = { resModel: this.model };
        return {
            id,
            resId: id,
            resIds: id ? [id] : [],
            resModel: this.model,
            model,
            fields: this.cardFieldMetadata(),
            data,
            context,
            readonly: true,
            isInEdition: false,
            isNew: false,
            isFieldTranslatable: () => false,
            isFieldInvalid: () => false,
            evalContext: data,
            evalContextWithVirtualIds: data,
            getFieldContext: () => context,
        };
    }
    /** Business `fields` registry entry for a declared card widget, if any.
     *  Only descriptors that declare `supportedTypes` for this field kind are
     *  admitted, so widgets expecting a full relational Record are left to the
     *  shell fallback instead of failing prop validation. */
    cardNativeField(field, attrs, record) {
        if (!field || typeof field.name !== "string" || !field.name) return null;
        const kind = field.kind || "char";
        const widget = typeof field.widget === "string" && field.widget && field.widget !== kind
            ? field.widget : "";
        if (!widget) return null;
        const keys = fieldRegistryKeys(kind, widget, "card", this.jsClass);
        const entry = admitFieldEntry(registry.category("fields"), keys);
        if (!entry || !entry.entry) return null;
        const descriptor = entry.entry;
        if (!Array.isArray(descriptor.supportedTypes) || !descriptor.supportedTypes.includes(kind)) return null;
        try {
            const contract = this.cardRecordContract(record);
            const standard = standardFieldProps(contract, field.name, { readonly: true })
                || { name: field.name, record: contract, readonly: true };
            const fieldAttrs = {
                ...(field.attrs && typeof field.attrs === "object" ? field.attrs : {}),
                ...(attrs && typeof attrs === "object" ? attrs : {}),
            };
            const extracted = fieldExtractProps(descriptor, { ...standard, attrs: fieldAttrs });
            return {
                key: entry.key,
                Component: entry.Component,
                props: {
                    ...standard,
                    ...extracted,
                    readonly: true,
                    className: typeof field.className === "string" ? field.className : "",
                },
            };
        } catch {
            return null;
        }
    }
    // ---- Kanban card click semantics (kanban_record.onGlobalClick) ------------
    kanbanCanOpenRecords() {
        const archInfo = this.kanbanArchInfo();
        if (archInfo && typeof archInfo.canOpenRecords === "boolean") return archInfo.canOpenRecords;
        const root = this.viewConfig?.root;
        return root && typeof root.canOpen === "boolean" ? root.canOpen : true;
    }
    kanbanOpenAction() {
        const archInfo = this.kanbanArchInfo();
        if (archInfo && archInfo.openAction && typeof archInfo.openAction === "object") return archInfo.openAction;
        const root = this.viewConfig?.root;
        return root && root.openAction && typeof root.openAction === "object" ? root.openAction : null;
    }
    /** Card background click: ignores interactive children and honours
     *  can_open / open_action like Odoo's KanbanRecord.onGlobalClick. */
    kanbanCardClick(ev, record) {
        const target = ev && ev.target;
        if (target && typeof target.closest === "function") {
            try {
                if (target.closest("a, button, input, select, textarea, label, summary, .dropdown, .oe_kanban_action, [data-action-type], [data-bs-toggle], .appweb-kanban-menu")) {
                    return undefined;
                }
            } catch { /* hostile target: treat as non-interactive */ }
        }
        return this.kanbanCardOpen(record);
    }
    kanbanCardOpen(record) {
        const id = record ? record.id : undefined;
        const openAction = this.kanbanOpenAction();
        if (openAction && typeof openAction.action === "string" && openAction.action) {
            const type = typeof openAction.type === "string" && openAction.type ? openAction.type : "object";
            if (this.action && typeof this.action.doActionButton === "function") {
                return this.action.doActionButton({
                    name: openAction.action,
                    type,
                    resModel: this.model,
                    resId: id,
                    resIds: Number.isSafeInteger(id) ? [id] : [],
                    context: this.context(),
                    onClose: async () => { try { await this.reload(); } catch { /* closed after reload */ } },
                }, { newWindow: false });
            }
            if (type === "object" || type === "action") {
                return this.kanbanAction(record, { type, name: openAction.action });
            }
            return undefined;
        }
        if (!this.kanbanCanOpenRecords()) return undefined;
        return this.cardOpen(record);
    }
    async kanbanAction(record, action) {
        if (!record || !action || typeof action !== "object") return undefined;
        const id = record.id;
        const hasId = Number.isSafeInteger(id) && id > 0;
        const confirmText = typeof action.confirm === "string" && action.confirm
            ? action.confirm
            : action.type === "delete" ? "Delete this record?"
            : action.type === "archive" ? "Archive this record?"
            : action.type === "unarchive" ? "Unarchive this record?" : "";
        if (confirmText) {
            const confirmFn = typeof globalThis !== "undefined" ? globalThis.confirm : null;
            if (typeof confirmFn === "function" && !confirmFn(confirmText)) return undefined;
        }
        try {
            if (action.type === "object" && action.name) {
                if (!hasId) return undefined;
                const context = { ...this.context(), ...(action.context && typeof action.context === "object" ? action.context : {}) };
                const extra = Array.isArray(action.args) ? action.args : [];
                const result = await this.orm.call(this.model, action.name, [[id], ...extra], { context });
                if (result && typeof result === "object" && (result.type || result.res_model || result.tag)) {
                    let raw = result;
                    if (result.res_id === 0 || result.res_id === null || result.res_id === false) {
                        raw = { ...result };
                        delete raw.res_id;
                    }
                    const request = odooActionRequest(raw);
                    const target = request && request.kind === "execute" ? request.action
                        : request && request.id !== undefined ? request.id
                        : Number.isSafeInteger(result.id) && result.id > 0 ? result.id : raw;
                    if (this.action && typeof this.action.doAction === "function") await this.action.doAction(target);
                    return result;
                }
                return this.reload();
            }
            if (action.type === "action" && action.name) {
                if (this.action && typeof this.action.doAction === "function") return this.action.doAction(action.name);
                return undefined;
            }
            if (action.type === "delete" || action.type === "archive" || action.type === "unarchive") {
                if (!hasId) return undefined;
                const method = action.type === "delete" ? "unlink"
                    : action.type === "archive" ? "action_archive" : "action_unarchive";
                const context = { ...this.context(), ...(action.context && typeof action.context === "object" ? action.context : {}) };
                await this.orm.call(this.model, method, [[id]], { context });
                return this.reload();
            }
            if (action.type === "open") return this.cardOpen(record);
            if (action.type === "edit") return this.openRecord(this.model, id, { mode: "edit" });
            return undefined;
        } catch (error) {
            this.state.error = String((error && error.message) || error);
            return undefined;
        }
    }
    cardWidgetNodes() {
        const layout = this.viewConfig?.layout;
        return layout && Array.isArray(layout.widgets) ? layout.widgets : [];
    }
    cardViewWidgetProps(record, node) {
        return {
            node,
            ...(node && node.widgetInfo ? { widgetInfo: node.widgetInfo } : {}),
            host: this.viewWidgetHost(record, "card"),
            readonly: this.isReadonly(),
            viewContext: "card",
        };
    }
    kanbanArchFields() {
        const layout = this.viewConfig?.layout;
        if (!layout) return [];
        const result = [];
        const push = (field, role) => {
            if (!field || typeof field.name !== "string" || !field.name || field.name === "id") return;
            if (result.some((entry) => entry.name === field.name)) return;
            result.push({
                name: field.name,
                label: field.label || field.name,
                kind: field.kind || "char",
                widget: field.widget || field.kind || "char",
                selection: field.selection ?? null,
                relation: field.relation ?? null,
                relationField: field.relationField ?? null,
                readonly: true,
                options: field.options || {},
                modifiers: field.modifiers || {},
                ...(field.descriptor ? { descriptor: field.descriptor } : {}),
                ...(field.attrs ? { attrs: field.attrs } : {}),
                ...(field.className ? { className: field.className } : {}),
                ...(field.decorations ? { decorations: field.decorations } : {}),
                ...(role ? { role } : {}),
            });
        };
        push(layout.title, "title");
        for (const field of layout.lines) push(field, "line");
        if (layout.aside) push(layout.aside, "aside");
        for (const field of layout.footer) push(field, "footer");
        if (layout.accent) push(layout.accent, "accent");
        return result;
    }
    hasModelField(name) {
        if (typeof name !== "string" || !name) return false;
        const fields = this.viewMeta?.fields;
        if (fields instanceof Map) return fields.has(name);
        if (fields && typeof fields === "object") return Object.hasOwn(fields, name);
        const raw = this._viewResponse?.models?.[this.model]?.fields;
        return Boolean(raw && typeof raw === "object" && Object.hasOwn(raw, name));
    }
    fields() {
        const root = this.viewConfig?.root;
        const modelFields = this.viewMeta?.fields || {};
        const group = this.groupField();
        const progress = this.kanbanProgressConfig();
        const progressFields = progress ? [progress.fieldName, ...(progress.sumFields || [])] : [];
        const barNodes = root && Array.isArray(root.children)
            ? root.children.filter((child) => child && child.kind === "kanban_progressbar") : [];
        for (const node of barNodes) {
            if (node.field?.name) progressFields.push(node.field.name);
            if (node.sumField?.name) progressFields.push(node.sumField.name);
        }
        const available = (name) => typeof name === "string" && name
            && (modelFields instanceof Map ? modelFields.has(name) : Object.hasOwn(modelFields, name));
        return [...new Set([
            ...super.fields(),
            ...(group && Object.hasOwn(modelFields, group) ? [group] : []),
            ...this.cardFields().map((field) => field.name),
            ...this.kanbanTemplateFieldNames().filter((name) => available(name)),
            ...(root?.groupScope?.name ? [root.groupScope.name] : []),
            ...progressFields.filter((name) => available(name)),
        ])];
    }
    groupField() {
        return kanbanGroupField(this.viewMeta?.view || null, {
            params: this.params,
            hasField: (name) => this.hasModelField(name),
        });
    }
    /** First chosen search grouping, else the arch/action default grouping (dates by month). */
    groupSpec() {
        const explicit = Array.isArray(this.state.searchGroupBy)
            ? this.state.searchGroupBy.find((spec) => typeof spec === "string" && spec) : "";
        if (explicit) return explicit;
        const field = this.groupField();
        if (!field) return "";
        const info = this.kanbanFieldInfo(field);
        return info && ["date", "datetime"].includes(info.kind) ? `${field}:month` : field;
    }
    kanbanFieldInfo(spec) {
        const name = String(spec).split(":")[0];
        const model = this.searchBridge?.model;
        try {
            const found = model && typeof model.getGroupableField === "function" ? model.getGroupableField(name) : null;
            if (found && typeof found.kind === "string") {
                return {
                    name: found.name || name, kind: found.kind, label: found.label || name,
                    selection: Array.isArray(found.selection) ? found.selection : null,
                };
            }
        } catch { /* fall back to the raw field description */ }
        const raw = this.modelRawFields && this.modelRawFields[name] && typeof this.modelRawFields[name] === "object"
            ? this.modelRawFields[name] : {};
        const meta = this.viewMeta?.fields instanceof Map ? this.viewMeta.fields.get(name) : this.viewMeta?.fields?.[name];
        const kind = typeof raw.type === "string" ? raw.type : (meta?.kind || meta?.type || "char");
        const rawSelection = Array.isArray(raw.selection) ? raw.selection : (Array.isArray(meta?.selection) ? meta.selection : null);
        return { name, kind, label: raw.string || meta?.label || name, selection: rawSelection };
    }
    isGrouped() {
        return Boolean(this.groupSpec());
    }
    pageSize() {
        if (Number(this.params.limit) > 0) return Number(this.params.limit);
        const limit = Number(this.viewConfig?.root?.pageLimit);
        return Number.isFinite(limit) && limit > 0 ? limit : super.pageSize();
    }
    foldState(raw = this.state.foldRaw) {
        const spec = this.groupSpec() || this.groupField();
        if (validKanbanFold(raw || "")) {
            const decoded = decodeKanbanFold(raw);
            if (!spec || decoded.by === spec) return decoded;
        }
        return { by: spec, folded: [], opened: [] };
    }
    toggle(state, column, folded) {
        const next = withKanbanColumn(state, column, folded);
        this.state.foldRaw = next.folded.length || next.opened.length
            ? JSON.stringify({ by: next.by || this.groupSpec() || this.groupField(), f: next.folded, o: next.opened })
            : "";
        return next;
    }
    async loadRecords(seq) {
        const spec = this.groupSpec();
        if (!spec) {
            this._kanbanColumns = null;
            this._kanbanGroupSpec = "";
            return super.loadRecords(seq);
        }
        const explicit = Array.isArray(this.state.searchGroupBy)
            && this.state.searchGroupBy.some((item) => typeof item === "string" && item);
        try {
            return await this.loadKanbanGroups(seq, spec);
        } catch (error) {
            if (seq !== this._loadSeq) return null;
            if (explicit) throw error;
            // Arch default grouping falls back to client-side columns when the
            // grouped read is not available.
            this._kanbanColumns = null;
            this._kanbanGroupSpec = "";
            return super.loadRecords(seq);
        }
    }
    async loadKanbanGroups(seq, spec) {
        const field = this.kanbanFieldInfo(spec);
        const kinds = ["boolean", "char", "integer", "selection", "many2one", "date", "datetime"];
        if (!field || !kinds.includes(field.kind)
            || field.kind === "selection" && !Array.isArray(field.selection)) {
            throw new ClientError("validation", `Cannot group by ${spec}.`);
        }
        const pageSize = this.pageSize();
        const limit = Number(this.params.kanban_columns_limit) > 0
            ? Math.min(1000, Math.trunc(Number(this.params.kanban_columns_limit))) : 1000;
        const foldState = this.foldState();
        const loaded = this._kanbanGroupSpec === spec ? this._kanbanLoaded : new Map();
        const info = kanbanOpeningInfo(foldState, pageSize, loaded);
        const specification = {};
        for (const name of [...new Set([...this.fields(), "id"])]) specification[name] = {};
        const domain = this.domain();
        const raw = await this.orm.call(this.model, "web_read_group", [], {
            domain,
            groupby: [spec],
            aggregates: ["__count"],
            limit,
            auto_unfold: true,
            ...(info ? { opening_info: info } : {}),
            unfold_read_specification: specification,
            unfold_read_default_limit: pageSize,
            context: this.context(),
        });
        const answer = decodeKanbanGroups(raw, field, spec, limit, pageSize, undefined);
        if (seq !== this._loadSeq) return null;
        this._kanbanColumns = answer.columns;
        this._kanbanGroupSpec = spec;
        const loadedMap = new Map();
        for (const column of answer.columns) {
            if (Array.isArray(column.records)) loadedMap.set(column.value, column.records.length);
        }
        this._kanbanLoaded = loadedMap;
        let total = 0;
        try { total = await this.orm.searchCount(this.model, domain); } catch { total = 0; }
        if (seq !== this._loadSeq) return null;
        return { records: [], total: Number.isFinite(total) ? total : 0 };
    }
    kanbanColumnCount(column) {
        if (!column) return 0;
        return typeof column.count === "number" ? column.count : (column.records || []).length;
    }
    isEmptyBoard() {
        return this.isGrouped() ? !this.columns().length : !this.state.records.length;
    }
    columns() {
        const field = this.groupSpec();
        if (!field) return [];
        const foldState = this.foldState();
        if (this._kanbanColumns && this._kanbanGroupSpec === field) {
            const foldedKeys = new Set((foldState.folded || []).map((value) => JSON.stringify(value)));
            return this._kanbanColumns.map((column) => {
                const hasRecords = Object.hasOwn(column, "records");
                const folded = !hasRecords || foldedKeys.has(JSON.stringify(column.value));
                return {
                    id: column.key,
                    key: column.value,
                    label: column.label,
                    count: column.count,
                    value: column.value,
                    domain: column.domain,
                    records: Array.isArray(column.records) ? column.records : [],
                    folded,
                };
            });
        }
        const fieldName = this.groupField();
        if (!fieldName) return [];
        const groups = new Map();
        for (const record of this.state.records) {
            const value = record[fieldName];
            const key = Array.isArray(value) ? value[0] : typeof value === "boolean" || typeof value === "number" ? value : value || false;
            const id = JSON.stringify(key);
            if (!groups.has(id)) {
                groups.set(id, {
                    id,
                    key,
                    label: Array.isArray(value) ? value[1] : textOf(value) || "(empty)",
                    records: [],
                    folded: foldState.folded.some((item) => JSON.stringify(item) === id),
                });
            }
            groups.get(id).records.push(record);
        }
        return [...groups.values()];
    }
    async toggleColumn(column) {
        const state = this.foldState();
        const next = this.toggle(state, column.key, !column.folded);
        if (this._kanbanColumns && this._kanbanGroupSpec === this.groupSpec()) {
            this.state.groupVersion = (this.state.groupVersion || 0) + 1;
            return this.reload();
        }
        return next;
    }
}

export class HierarchyView extends AppView {
    static template = "webclient_next.HierarchyView";
    static viewType = "hierarchy";

    setup() {
        super.setup();
        this.state.expanded = proxy({});
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        if (!view) return;
        try {
            const root = hierarchyRoot(view);
            this.viewConfig = { root, cardFields: hierarchyCardFields(root) };
        } catch { this.viewConfig = null; }
    }
    fields() {
        const root = this.viewConfig?.root;
        const extra = (this.viewConfig?.cardFields || []).map((field) => field.name);
        for (const key of ["childField", "avatarField", "colorField", "countField"]) {
            if (root?.[key]?.name) extra.push(root[key].name);
        }
        return [...new Set([...super.fields(), this.parentField(), ...extra])];
    }
    parentField() {
        return this.params.parent_field || this.viewConfig?.root?.parentField?.name || "parent_id";
    }
    rows() {
        const field = this.parentField();
        const byId = new Map(this.state.records.map((record) => [record.id, record]));
        const children = new Map();
        const roots = [];
        for (const record of this.state.records) {
            const parent = record[field];
            const parentId = Array.isArray(parent) ? parent[0] : typeof parent === "number" ? parent : null;
            if (parentId && byId.has(parentId) && parentId !== record.id) {
                if (!children.has(parentId)) children.set(parentId, []);
                children.get(parentId).push(record);
            } else {
                roots.push(record);
            }
        }
        const rows = [];
        const seen = new Set();
        const visit = (record, depth) => {
            if (seen.has(record.id)) return;
            seen.add(record.id);
            rows.push({ id: record.id, label: this.text(record), depth, hasChildren: (children.get(record.id) || []).length > 0 });
            for (const child of children.get(record.id) || []) visit(child, depth + 1);
        };
        for (const root of roots) visit(root, 0);
        for (const record of this.state.records) if (!seen.has(record.id)) visit(record, 0);
        return rows;
    }
}

export class ActivityView extends AppView {
    static template = "webclient_next.ActivityView";
    static viewType = "activity";

    setup() {
        super.setup();
        this.state.today = today();
        this.state.activities = [];
    }
    modelFieldNames() {
        const raw = this._viewResponse?.models?.[this.model]?.fields;
        if (raw && typeof raw === "object") return new Set(Object.keys(raw));
        const fields = this.viewMeta?.fields;
        if (fields instanceof Map) return new Set(fields.keys());
        if (fields && typeof fields === "object") return new Set(Object.keys(fields));
        return null;
    }
    hasModelField(name) {
        if (!name) return false;
        const names = this.modelFieldNames();
        return !names || names.has(name);
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        if (!view) return;
        try {
            const root = activityRoot(view);
            this.viewConfig = { root, summaryFields: activitySummaryFields(root) };
        } catch { this.viewConfig = null; }
    }
    typeField() {
        if (this.params.type_field) return this.params.type_field;
        return this.hasModelField("activity_type_id") ? "activity_type_id" : "";
    }
    dateField() {
        if (this.params.date_field) return this.params.date_field;
        if (this.hasModelField("date_deadline")) return "date_deadline";
        if (this.hasModelField("activity_date_deadline")) return "activity_date_deadline";
        return "";
    }
    stateField() {
        return this.params.state_field || "state";
    }
    fields() {
        const root = this.viewConfig?.root;
        const extra = (this.viewConfig?.summaryFields || []).map((field) => field.name);
        if (root?.avatarField?.name) extra.push(root.avatarField.name);
        const wanted = [];
        const type = this.typeField();
        const date = this.dateField();
        if (type) wanted.push(type);
        if (date) wanted.push(date);
        if (this.hasModelField(this.stateField())) wanted.push(this.stateField());
        if (this.hasModelField("activity_ids")) wanted.push("activity_ids");
        const base = super.fields().filter((name) => this.hasModelField(name));
        return [...new Set([...base, ...wanted, ...extra.filter((name) => this.hasModelField(name))])];
    }
    localDateIso(value) {
        if (!value) return "";
        const raw = String(value).slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "";
    }
    bucket(record) {
        const raw = this.localDateIso(record[this.dateField()]);
        if (!raw) return "planned";
        if (raw < this.state.today) return "overdue";
        if (raw === this.state.today) return "today";
        return "planned";
    }
    matrix() {
        const typeField = this.typeField();
        const typeRows = new Map();
        const dateField = this.dateField();
        for (const record of this.state.records) {
            const value = typeField ? record[typeField] : false;
            if (!value && !(dateField && record[dateField])) continue;
            const id = Array.isArray(value) ? value[0] : value;
            const label = Array.isArray(value) ? value[1] : (value ? this.text(record) : "Activities");
            if (!typeRows.has(id)) typeRows.set(id, { id, label, overdue: [], today: [], planned: [] });
            typeRows.get(id)[this.bucket(record)].push({ id: record.id, label: this.text(record) });
        }
        return [...typeRows.values()];
    }
}

export class PeriodGridView extends AppView {
    static template = "webclient_next.PeriodGridView";
    static viewType = "grid";

    setup() {
        super.setup();
    }
    readViewConfig() {
        const root = this.viewMeta?.view?.nodes?.[0];
        if (root?.kind !== "grid") return;
        this.viewConfig = { root };
    }
    fields() {
        const root = this.viewConfig?.root;
        return [...new Set([
            ...super.fields(),
            this.params.row_field || root?.row?.name || "display_name",
            this.params.period_field || root?.period?.name || "date",
            this.params.measure_field || root?.measure?.name || "amount",
            ...(root?.scope?.name ? [root.scope.name] : []),
        ])];
    }
    rowField() {
        return this.params.row_field || this.viewConfig?.root?.row?.name
            || this.fields().find((name) => name !== "id" && name !== this.periodField()) || "display_name";
    }
    periodField() {
        return this.params.period_field || this.viewConfig?.root?.period?.name || "date";
    }
    measureField() {
        return this.params.measure_field || this.viewConfig?.root?.measure?.name || "";
    }
    periods() {
        return [...new Set(this.state.records.map((record) => String(record[this.periodField()] || "").slice(0, 7)).filter(Boolean))].sort();
    }
    rows() {
        const rowField = this.rowField();
        const periodField = this.periodField();
        const measure = this.measureField();
        const periods = this.periods();
        const rows = new Map();
        for (const record of this.state.records) {
            const label = textOf(record[rowField]) || "(empty)";
            const period = String(record[periodField] || "").slice(0, 7);
            if (!rows.has(label)) rows.set(label, { label, values: {}, total: 0 });
            const row = rows.get(label);
            const amount = measure ? Number(record[measure]) || 0 : 1;
            row.values[period] = (row.values[period] || 0) + amount;
            row.total += amount;
        }
        return { periods, rows: [...rows.values()] };
    }
}

export class TreeEditorView extends AppView {
    static template = "webclient_next.TreeEditorView";
    static viewType = "tree_editor";

    setup() {
        super.setup();
        this.state.edits = proxy({});
        this.saving = signal(false);
        this.saved = signal("");
    }
    get editableFields() {
        const names = this.params.edit_fields;
        if (Array.isArray(names) && names.length) return names;
        if (typeof names === "string") return names.split(",").map((name) => name.trim()).filter(Boolean);
        return this.fields().filter((name) => name !== "id");
    }
    cell(record, field) {
        const key = `${record.id}:${field}`;
        return Object.hasOwn(this.state.edits, key) ? this.state.edits[key] : record[field] ?? "";
    }
    editCell(record, field, value) {
        if (this.isReadonly()) return;
        this.state.edits[`${record.id}:${field}`] = value;
        this.saved.set("");
    }
    dirtyRows() {
        const rows = new Map();
        for (const [key, value] of Object.entries(this.state.edits)) {
            const [id, field] = key.split(":");
            if (!rows.has(id)) rows.set(id, {});
            rows.get(id)[field] = value;
        }
        return rows;
    }
    async saveAll() {
        if (this.isReadonly()) return;
        const rows = this.dirtyRows();
        if (!rows.size) return;
        this.saving.set(true);
        try {
            for (const [id, values] of rows.entries()) {
                await this.orm.write(this.model, [Number(id)], values);
            }
            this.state.edits = proxy({});
            this.saved.set("Saved.");
            await this.reload();
        } catch (error) {
            this.state.error = String((error && error.message) || error);
        } finally {
            this.saving.set(false);
        }
    }
}

/** Own list view. Odoo's @web/views/list assets are excluded from the shell
 *  bundle, so records are read through orm and rendered by our own template. */
export class RecordListView extends AppView {
    static template = "webclient_next.RecordListView";
    static viewType = "list";

    setup() {
        super.setup();
        this.state.optionalShown = {};
        this.state.drafts = {};
        this.state.baselines = {};
        this.state.dirtyRows = {};
        this.state.activeRow = "";
        this.state.newRow = null;
        this.state.rowBusy = false;
        this.newRowSeq = 0;
    }
    // ---- record grouping (search bar Group By) ------------------------------------------
    groupSpecs() {
        return Array.isArray(this.state.searchGroupBy)
            ? this.state.searchGroupBy.filter((spec) => typeof spec === "string" && spec) : [];
    }
    hasGrouping() {
        return this.groupSpecs().length > 0;
    }
    groupFieldInfo(spec) {
        const name = String(spec).split(":")[0];
        const model = this.searchBridge?.model;
        try {
            const found = model && typeof model.getGroupableField === "function" ? model.getGroupableField(name) : null;
            if (found && typeof found.kind === "string") {
                return {
                    name: found.name || name, kind: found.kind, label: found.label || name,
                    selection: Array.isArray(found.selection) ? found.selection : null,
                };
            }
        } catch { /* fall back to the raw field description */ }
        const raw = this.modelRawFields && this.modelRawFields[name] && typeof this.modelRawFields[name] === "object"
            ? this.modelRawFields[name] : {};
        const meta = this.viewMeta?.fields instanceof Map ? this.viewMeta.fields.get(name) : this.viewMeta?.fields?.[name];
        const kind = typeof raw.type === "string" ? raw.type : (meta?.kind || meta?.type || "char");
        const rawSelection = Array.isArray(raw.selection) ? raw.selection : (Array.isArray(meta?.selection) ? meta.selection : null);
        return { name, kind, label: raw.string || meta?.label || name, selection: rawSelection };
    }
    groupAggregates() {
        const out = [];
        for (const column of this.visibleColumns()) {
            if (!column || !column.sum || !["integer", "float", "monetary", "percentage"].includes(column.kind || "")) continue;
            out.push({ field: column.name, kind: column.kind === "percentage" ? "float" : column.kind, op: "sum" });
        }
        return out;
    }
    async fetchListGroups(domain, specs, offset) {
        const limit = this.state.limit || this.pageSize();
        const aggregates = ["__count", ...this.groupAggregates().map((a) => `${a.field}:${a.op}`)];
        return this.orm.call(this.model, "web_read_group", [], {
            domain, groupby: specs, aggregates, offset, limit, context: this.context(),
        });
    }
    async fetchListGroupRecords(domain, offset) {
        const limit = this.state.limit || this.pageSize();
        const fields = [...new Set([...this.fields(), "id"])];
        const kwargs = { limit, offset };
        if (this.order()) kwargs.order = this.order();
        const [records, total] = await Promise.all([
            this.orm.searchRead(this.model, domain, fields, kwargs),
            this.orm.searchCount(this.model, domain),
        ]);
        return { records: Array.isArray(records) ? records : [], length: Number.isFinite(total) ? total : 0 };
    }
    async loadGroupedRecords(seq) {
        const specs = this.groupSpecs();
        const dimensions = specs.map((spec) => ({ spec, field: this.groupFieldInfo(spec) }));
        for (const dim of dimensions) {
            if (!dim.field || !["boolean", "char", "integer", "selection", "many2one", "date", "datetime"].includes(dim.field.kind)
                || dim.field.kind === "selection" && !Array.isArray(dim.field.selection)) {
                throw new ClientError("validation", `Cannot group by ${dim.spec}.`);
            }
        }
        const pageLimit = this.state.limit || this.pageSize();
        const model = new ListGroupModel({
            dimensions,
            aggregates: this.groupAggregates(),
            limit: pageLimit,
            groups: (domain, nextSpecs, offset) => this.fetchListGroups(domain, nextSpecs, offset),
            records: (domain, offset) => this.fetchListGroupRecords(domain, offset),
        });
        const domain = this.domain();
        const raw = await this.fetchListGroups(domain, specs, 0);
        model.adopt(raw);
        const saved = this.state.searchListState;
        if (saved && Array.isArray(saved.open) && saved.open.length) {
            const by = Array.isArray(saved.by) ? saved.by : [];
            if (by.length === specs.length && by.every((spec, index) => spec === specs[index])) {
                try { await model.restore(saved.open); }
                catch (error) { this.state.error = String((error && error.message) || error); }
            }
        }
        if (seq !== this._loadSeq) { model.dispose(); return null; }
        if (this._groupModel && this._groupModel !== model) this._groupModel.dispose();
        this._groupModel = model;
        this.state.groupVersion = (this.state.groupVersion || 0) + 1;
        let total = 0;
        try { total = await this.orm.searchCount(this.model, domain); } catch { total = 0; }
        if (seq !== this._loadSeq) return null;
        return { records: [], total: Number.isFinite(total) ? total : 0 };
    }
    async loadRecords(seq) {
        if (!this.hasGrouping()) {
            if (this._groupModel) { this._groupModel.dispose(); this._groupModel = null; }
            this.state.groupVersion = (this.state.groupVersion || 0) + 1;
            return super.loadRecords(seq);
        }
        return this.loadGroupedRecords(seq);
    }
    groupRows() {
        this.state.groupVersion;
        const rows = [];
        const model = this._groupModel;
        if (!model) return rows;
        const limit = this.state.limit || this.pageSize();
        const visit = (nodes) => {
            for (const node of nodes || []) {
                rows.push({
                    kind: "group", key: `g:${node.path}`, node, path: node.path,
                    label: node.group.label, count: node.group.count, level: node.depth + 1,
                    expanded: node.expanded, busy: node.busy, error: node.error || "",
                });
                if (!node.expanded) continue;
                if (node.children && node.children.length) visit(node.children);
                for (const record of node.records || []) {
                    rows.push({ kind: "record", key: this.rowKey(record) || `r:${record.id}`, record, level: node.depth + 1 });
                }
                const shown = (node.records || []).length;
                if (node.total > node.offset + shown) {
                    const left = Math.min(limit, node.total - node.offset - shown);
                    rows.push({ kind: "more", key: `m:${node.path}`, node, level: node.depth + 1, label: `Load more (${left} left)` });
                }
            }
        };
        visit(model.roots || []);
        return rows;
    }
    displayRows() {
        if (!this.hasGrouping()) {
            return this.displayRecords().map((record, index) => ({
                kind: "record", key: this.rowKey(record) || `row:${index}`, record, level: 0,
            }));
        }
        return this.groupRows();
    }
    groupColspan() {
        return this.visibleColumns().length + (this.showRowControls() ? 1 : 0);
    }
    groupAriaLabel(row) {
        if (!row) return "";
        const records = row.count === 1 ? "1 record" : `${row.count} records`;
        return `${row.label}, ${records}${row.level > 1 ? `, level ${row.level}` : ""}`;
    }
    groupToggleKeydown(ev, node) {
        if (!groupRowToggleKey(ev?.key, Boolean(node?.expanded))) return;
        ev.preventDefault?.();
        return this.toggleGroup(node);
    }
    async toggleGroup(node) {
        const model = this._groupModel;
        if (!node || !model || node.busy) return;
        this.state.error = "";
        try {
            if (node.expanded) model.close(node);
            else await model.open(node);
            this.persistListGroupState();
        } catch (error) {
            this.state.error = String((error && error.message) || error);
        }
        this.state.groupVersion = (this.state.groupVersion || 0) + 1;
    }
    async loadMoreGroup(node) {
        const model = this._groupModel;
        if (!node || !model || node.busy) return;
        const limit = this.state.limit || this.pageSize();
        this.state.error = "";
        try {
            await model.page(node, node.offset + limit);
            this.persistListGroupState();
        } catch (error) {
            this.state.error = String((error && error.message) || error);
        }
        this.state.groupVersion = (this.state.groupVersion || 0) + 1;
    }
    persistListGroupState() {
        const model = this.searchBridge?.model;
        const groupModel = this._groupModel;
        if (!model || typeof model.setListState !== "function" || !groupModel) return;
        try {
            model.setListState({
                v: 1,
                by: this.groupSpecs(),
                offset: this.state.offset || 0,
                order: typeof this.order() === "string" ? this.order() : "",
                open: groupModel.opened(),
                limit: this.state.limit || this.pageSize(),
            });
            this.syncSearchAddressFromModel();
        } catch { /* the address keeps its last valid state */ }
    }
    get viewFields() {
        const names = new Set();
        const columns = this.columnObjects();
        if (columns.length) for (const column of columns) if (!column.isWidget) names.add(column.name);
        const described = this.viewMeta?.view?.fields;
        if (Array.isArray(described)) {
            for (const field of described) {
                if (field && typeof field.name === "string" && field.name) names.add(field.name);
            }
        }
        if (names.size) return [...names];
        return super.viewFields;
    }
    columnObjects() {
        const described = this.viewMeta?.view?.columns;
        if (Array.isArray(described) && described.length) {
            const modelFields = this.metaFields();
            const scope = this.evalScope();
            return described
                .filter((field) => field && typeof field.name === "string" && !field.invisible && columnVisible(field, modelFields, {}, scope))
                .slice(0, 24).map((field) => ({
                name: field.name,
                label: field.isWidget ? (field.label || "") : (field.label || field.name),
                kind: field.kind || (field.isWidget ? "widget" : "char"),
                widget: field.widget || field.kind || (field.isWidget ? "widget" : "char"),
                selection: field.selection ?? null,
                relation: field.relation ?? null,
                relationField: field.relationField ?? null,
                options: field.options || {},
                ...(field.descriptor ? { descriptor: field.descriptor } : {}),
                ...(field.isWidget ? { isWidget: true, widgetInfo: field.widgetInfo || null } : {}),
                ...(field.columnKey ? { columnKey: field.columnKey } : {}),
                ...(field.className ? { className: field.className } : {}),
                ...(field.decorations ? { decorations: field.decorations } : {}),
                ...(field.optional !== undefined ? { optional: field.optional } : {}),
                ...(field.sum !== undefined ? { sum: field.sum } : {}),
                ...(field.width !== undefined ? { width: field.width } : {}),
                ...(field.modifiers ? { modifiers: field.modifiers } : {}),
                ...(field.readonly ? { readonly: true } : {}),
                ...(field.required ? { required: true } : {}),
                ...(field.invisible ? { invisible: true } : {}),
                ...(field.forceSave ? { forceSave: true } : {}),
            }));
        }
        const fields = this.params.fields || this.props.fields;
        const names = Array.isArray(fields) && fields.length ? fields.slice(0, 24) : ["display_name", "id"];
        const rawMeta = this.viewMeta?.fields;
        const meta = rawMeta instanceof Map ? Object.fromEntries(rawMeta) : (rawMeta || {});
        return names.map((name) => {
            const field = meta[name] || {};
            return {
                name,
                label: field.label || (name === "display_name" ? "Name" : name),
                kind: field.kind || "char",
                widget: field.widget || field.kind || "char",
                selection: field.selection ?? null,
                relation: field.relation ?? null,
                relationField: field.relationField ?? null,
                options: field.options || {},
                ...(field.descriptor ? { descriptor: field.descriptor } : {}),
                ...(field.columnKey ? { columnKey: field.columnKey } : {}),
                ...(field.modifiers ? { modifiers: field.modifiers } : {}),
                ...(field.readonly ? { readonly: true } : {}),
                ...(field.required ? { required: true } : {}),
                ...(field.invisible ? { invisible: true } : {}),
            };
        });
    }
    optionalKey(column) {
        return column ? (column.columnKey || column.name) : "";
    }
    optionalHidden(column) {
        if (!column || typeof column.optional !== "string") return false;
        const shown = this.state.optionalShown || {};
        const key = this.optionalKey(column);
        if (Object.hasOwn(shown, key)) return !shown[key];
        return column.optional === "hide";
    }
    optionalColumns() {
        return this.columnObjects().filter((column) => column.optional === "show" || column.optional === "hide");
    }
    toggleOptional(column) {
        if (!column) return;
        this.state.optionalShown = {
            ...(this.state.optionalShown || {}),
            [this.optionalKey(column)]: this.optionalHidden(column),
        };
    }
    visibleColumns() {
        return this.columnObjects().filter((column) => !this.optionalHidden(column));
    }
    columns() {
        return this.visibleColumns().map((column) => column.name);
    }
    columnLabel(column) {
        if (column && column.isWidget) return column.label || "";
        return column.label || column.name;
    }
    columnStyle(column) {
        const width = column && typeof column.width === "string" ? column.width.trim() : "";
        return /^[0-9.]+(?:px|%|rem|em)?$/.test(width) ? `width: ${width}` : "";
    }
    columnClass(column) {
        if (column && column.isWidget) {
            const names = ["appweb-col", "appweb-col-widget"];
            if (typeof column.className === "string" && column.className.trim()) names.push(column.className.trim());
            return names.join(" ");
        }
        const kind = column && column.kind ? column.kind : "char";
        const widget = column && typeof column.widget === "string" ? column.widget : "";
        const names = ["appweb-col", `appweb-col-${kind}`];
        if (["integer", "float", "monetary", "percentage"].includes(kind) || widget === "percentage") names.push("is-numeric");
        if (kind === "boolean" || widget === "boolean" || widget.startsWith("boolean_")) names.push("is-boolean");
        if (kind === "date" || kind === "datetime") names.push("is-date");
        return names.join(" ");
    }
    cellHidden(record, column) {
        if (!column || !column.modifiers?.invisible) return false;
        try {
            const effective = effectiveField(column, this.metaFields(), this.rowValues(record), this.evalScope());
            return Boolean(effective.invisible);
        } catch { return false; }
    }
    cellDecorations(record, column) {
        return fieldDecorations(column, this.metaFields(), this.rowValues(record), this.evalScope());
    }
    cellClass(record, column) {
        if (column && column.isWidget) {
            const names = ["appweb-cell", "appweb-cell-widget", "o_widget_cell", "field-view-list"];
            if (this.cellHidden(record, column)) return names.join(" ");
            if (typeof column.className === "string" && column.className.trim()) names.push(column.className.trim());
            return names.join(" ");
        }
        const value = this.rowValues(record)[column.name];
        const kind = column && column.kind ? column.kind : "char";
        const widget = column && typeof column.widget === "string" ? column.widget : "";
        const names = ["appweb-cell", `appweb-cell-${kind}`, "field-view-list"];
        try {
            const key = resolveFieldWidgetFor(column, "list", this.jsClass).key.replace(/[^a-zA-Z0-9_-]+/g, "-");
            if (key) names.push(`field-widget-resolved-${key}`);
        } catch { /* widget class is presentation only */ }
        if (this.cellHidden(record, column)) return names.join(" ");
        const boolean = kind === "boolean" || widget === "boolean" || widget.startsWith("boolean_");
        if (boolean) {
            names.push("is-boolean");
            names.push(value ? "is-true" : "is-false");
        } else {
            const empty = value === false || value === null || value === undefined || value === "";
            if (empty) names.push("is-empty");
            if (["integer", "float", "monetary", "percentage"].includes(kind) || widget === "percentage") names.push("is-number");
            if (kind === "date" || kind === "datetime") names.push("is-date");
            if (Array.isArray(column.selection) && !empty && widget === "selection") names.push("is-selection");
        }
        if (column && typeof column.className === "string" && column.className.trim()) names.push(column.className.trim());
        for (const name of this.cellDecorations(record, column)) names.push(`decoration-${name}`);
        return names.join(" ");
    }
    cellText(record, column) {
        if (this.cellHidden(record, column)) return "";
        if (column && column.isWidget) return "";
        const value = this.rowValues(record)[column.name];
        const widget = column && typeof column.widget === "string" ? column.widget : "";
        if (column.kind === "boolean" || widget === "boolean" || widget.startsWith("boolean_")) return value ? "✓" : "✗";
        if (value === false || value === null || value === undefined) return "";
        if (Array.isArray(column.selection)) {
            const match = column.selection.find((choice) => Array.isArray(choice) && choice[0] === value);
            if (match) return match[1];
        }
        if (Array.isArray(value)) {
            if (value.length && Array.isArray(value[0])) return value.map((item) => String(item[1] ?? item[0] ?? "")).join(", ");
            return String(value[1] ?? value[0] ?? "");
        }
        if (typeof value === "number" && column.kind === "monetary") {
            try { return new Intl.NumberFormat(this.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value); }
            catch { return String(value); }
        }
        return String(value);
    }
    cellFieldWidget(column) {
        return resolveFieldWidgetFor(column, "list", this.jsClass).widget;
    }
    // ---- edit / read-only row mode -------------------------------------------------------
    editableMode() {
        return listEditableMode(this.viewMeta?.view, this.modeOptions());
    }
    rowKey(record) {
        if (!record || typeof record !== "object") return "";
        if (typeof record.__rowKey === "string" && record.__rowKey) return record.__rowKey;
        if (typeof record.id === "number" && Number.isSafeInteger(record.id)) return `i:${record.id}`;
        return "";
    }
    draftFromRecord(record) {
        const draft = {};
        if (!record || typeof record !== "object") return draft;
        for (const [key, value] of Object.entries(record)) {
            if (key === "__rowKey" || key === "__changed") continue;
            draft[key] = value;
        }
        return draft;
    }
    rowValues(record) {
        const key = this.rowKey(record);
        const draft = key && this.state.drafts ? this.state.drafts[key] : undefined;
        if (!draft) return record && typeof record === "object" ? record : {};
        return { ...(record && typeof record === "object" ? record : {}), ...draft };
    }
    isRowEditing(record) {
        const key = this.rowKey(record);
        return Boolean(key && this.state.activeRow === key && this.editableMode());
    }
    cellEditable(record, column) {
        if (!listColumnEditable(column)) return false;
        if (!column.modifiers || !column.modifiers.readonly) return true;
        try {
            return !effectiveField(column, this.metaFields(), this.rowValues(record), this.evalScope()).readonly;
        } catch { return false; }
    }
    displayRecords() {
        const records = Array.isArray(this.state.records) ? [...this.state.records] : [];
        const fresh = this.state.newRow;
        if (!fresh || !this.editableMode()) return records;
        return this.editableMode() === "top" ? [fresh, ...records] : [...records, fresh];
    }
    recordByKey(key) {
        if (!key) return null;
        if (this.state.newRow && this.rowKey(this.state.newRow) === key) return this.state.newRow;
        return (this.state.records || []).find((record) => this.rowKey(record) === key) || null;
    }
    clearRowState(key) {
        if (!key) return;
        const drafts = { ...(this.state.drafts || {}) };
        delete drafts[key];
        this.state.drafts = drafts;
        const dirty = { ...(this.state.dirtyRows || {}) };
        delete dirty[key];
        this.state.dirtyRows = dirty;
        const baselines = { ...(this.state.baselines || {}) };
        delete baselines[key];
        this.state.baselines = baselines;
        if (this.state.newRow && this.rowKey(this.state.newRow) === key) this.state.newRow = null;
    }
    async beginRowEdit(record) {
        if (!this.editableMode() || !record) return;
        const key = this.rowKey(record);
        if (!key || this.state.activeRow === key) return;
        if (this.state.activeRow && this.state.dirtyRows && this.state.dirtyRows[this.state.activeRow]) {
            const saved = await this.saveRow();
            if (!saved) return;
        }
        if (!this.state.drafts[key]) {
            const values = this.draftFromRecord(record);
            this.state.drafts = { ...(this.state.drafts || {}), [key]: values };
            this.state.baselines = { ...(this.state.baselines || {}), [key]: { ...values } };
        }
        this.state.activeRow = key;
        this.state.error = "";
    }
    editListValue(record, name, value) {
        if (!this.isRowEditing(record)) return;
        const key = this.rowKey(record);
        if (!key || typeof name !== "string" || !name) return;
        const current = this.state.drafts[key] || this.draftFromRecord(record);
        this.state.drafts = { ...(this.state.drafts || {}), [key]: { ...current, [name]: value } };
        this.state.dirtyRows = { ...(this.state.dirtyRows || {}), [key]: true };
        this.state.error = "";
    }
    async saveRow() {
        const key = this.state.activeRow;
        if (!key || this.state.rowBusy) return false;
        const record = this.recordByKey(key);
        const draft = this.state.drafts ? this.state.drafts[key] : null;
        if (!record || !draft) return true;
        const columns = this.columnObjects();
        const isNew = record.id === undefined;
        const initial = isNew ? (this.state.baselines?.[key] || {}) : this.draftFromRecord(record);
        const values = listDraftWriteValues(columns, initial, draft, { isNew });
        if (!isNew && !Object.keys(values).length) {
            this.clearRowState(key);
            this.state.activeRow = "";
            return true;
        }
        this.state.rowBusy = true;
        this.state.error = "";
        try {
            if (isNew) await this.orm.create(this.model, [values], { context: this.context() });
            else await this.orm.write(this.model, [record.id], values, { context: this.context() });
            this.clearRowState(key);
            this.state.activeRow = "";
            await this.reload();
            return true;
        } catch (error) {
            this.state.error = String(error && error.message ? error.message : error);
            return false;
        } finally {
            this.state.rowBusy = false;
        }
    }
    async discardRow() {
        const key = this.state.activeRow;
        if (!key || this.state.rowBusy) return;
        this.clearRowState(key);
        this.state.activeRow = "";
        this.state.error = "";
    }
    async addNewRow() {
        if (!this.editableMode()) return this.openNewRecord();
        if (!this.canCreateView() || this.state.rowBusy || this.state.newRow) return;
        if (this.state.activeRow && this.state.dirtyRows && this.state.dirtyRows[this.state.activeRow]) {
            const saved = await this.saveRow();
            if (!saved) return;
        }
        this.newRowSeq += 1;
        const key = `new:${this.newRowSeq}`;
        const record = { __rowKey: key };
        let defaults = {};
        try {
            const names = this.columnObjects().filter((column) => listColumnEditable(column)).map((column) => column.name);
            if (names.length) {
                const raw = await this.orm.call(this.model, "default_get", [names], { context: this.context() });
                if (raw && typeof raw === "object" && !Array.isArray(raw)) defaults = raw;
            }
        } catch { /* keep the blank row */ }
        this.state.newRow = record;
        this.state.drafts = { ...(this.state.drafts || {}), [key]: { ...defaults } };
        this.state.baselines = { ...(this.state.baselines || {}), [key]: { ...defaults } };
        this.state.dirtyRows = { ...(this.state.dirtyRows || {}), [key]: true };
        this.state.activeRow = key;
        this.state.error = "";
    }
    async deleteRow(record) {
        if (!record || this.state.rowBusy || !this.editableMode()) return;
        const key = this.rowKey(record);
        if (record.id === undefined) {
            if (this.state.activeRow === key) this.state.activeRow = "";
            this.clearRowState(key);
            return;
        }
        if (!this.canDeleteView()) return;
        this.state.rowBusy = true;
        this.state.error = "";
        try {
            await this.orm.unlink(this.model, [record.id], { context: this.context() });
            this.clearRowState(key);
            if (this.state.activeRow === key) this.state.activeRow = "";
            await this.reload();
        } catch (error) {
            this.state.error = String(error && error.message ? error.message : error);
        } finally {
            this.state.rowBusy = false;
        }
    }
    showNewButton() { return this.canCreateView(); }
    showRowActions() {
        const key = this.state.activeRow;
        if (!key || !this.editableMode()) return false;
        if (key === this.rowKey(this.state.newRow)) return true;
        return Boolean(this.state.dirtyRows && this.state.dirtyRows[key]);
    }
    showRowControls() { return this.editableMode() !== "" && this.canDeleteView(); }
    hasRowId(record) { return Boolean(record && typeof record.id === "number"); }
    rowDeletable(record) {
        if (!record || !this.editableMode()) return false;
        if (record.id === undefined) return true;
        return this.canDeleteView();
    }
    cellForm(record, columns) {
        const view = this;
        return {
            components: formComponents,
            model: this.model,
            jsClass: () => this.jsClass,
            get record() { return { values: view.rowValues(record), fields: columns }; },
            fieldValue: (name) => view.rowValues(record)[name],
            isReadonly: () => !view.isRowEditing(record),
            context: () => this.context(),
            locale: () => this.locale(),
            numericLocale: () => ({ decimal_point: ".", thousands_sep: ",", grouping: [3, 0] }),
            dateLocale: () => ({ lang: "en-US", tz: "UTC", date_format: "%Y-%m-%d", time_format: "%H:%M:%S" }),
            rpc: this.cardRpc(),
            reportError: (error) => { this.state.error = String(error && error.message ? error.message : error); },
            editField: (name, value) => this.editListValue(record, name, value),
            openRecord: (model, id) => this.openRecord(model, id),
            searchRelation: async (field, query) => this.searchListRelation(field, query),
            quickCreateRelation: async (field, name) => this.quickCreateListRelation(field, name),
        };
    }
    async searchListRelation(field, query) {
        if (!field || !field.relation) return [];
        const rows = await this.orm.call(field.relation, "name_search", [], {
            name: query || "", operator: "ilike", limit: 8, context: this.context(),
        });
        if (!Array.isArray(rows)) return [];
        return rows.slice(0, 8).map((row) => {
            if (Array.isArray(row) && row.length >= 2) return { id: row[0], display_name: String(row[1]) };
            if (row && typeof row === "object" && typeof row.id === "number") {
                return { id: row.id, display_name: String(row.display_name ?? `#${row.id}`) };
            }
            if (typeof row === "number") return { id: row, display_name: `#${row}` };
            return null;
        }).filter(Boolean);
    }
    async quickCreateListRelation(field, name) {
        if (!field || !field.relation) throw new Error("Quick create requires a relation.");
        const trimmed = String(name || "").trim();
        if (!trimmed) throw new Error("Enter a name to create a record.");
        const result = await this.orm.call(field.relation, "name_create", [trimmed], { context: this.context() });
        if (Array.isArray(result) && result.length >= 2) return { id: result[0], display_name: String(result[1]) };
        if (result && typeof result === "object" && typeof result.id === "number") {
            return { id: result.id, display_name: String(result.display_name ?? `#${result.id}`) };
        }
        throw new Error("Invalid quick-create response.");
    }
    cellWidgetProps(record, column) {
        const resolved = resolveFieldWidgetFor(column, "list", this.jsClass);
        const widget = resolved.widget;
        const columns = this.columnObjects();
        const values = this.rowValues(record);
        const editing = this.isRowEditing(record) && this.cellEditable(record, column);
        const readonly = !editing;
        const value = Object.hasOwn(values || {}, column.name) ? values[column.name] : false;
        const key = this.rowKey(record);
        const env = {
            field: { ...column, readonly },
            value: value === undefined ? false : value,
            form: this.cellForm(record, columns),
            values,
            model: this.model,
            fields: columns,
            changed: Boolean(key && this.state.dirtyRows && this.state.dirtyRows[key]),
            viewContext: "list",
            jsClass: this.jsClass,
            readonly,
            readOnly: readonly,
            mode: readonly ? "read" : "edit",
            resolvedWidget: resolved.key,
            rpc: this.cardRpc(),
            context: this.context(),
            run: (job) => Promise.resolve().then(job).catch((error) => this.cellForm(record, columns).reportError(error)),
            report: () => {},
            setError: (message) => { if (message) this.state.error = String(message); },
            change: readonly ? () => {} : (next) => this.editListValue(record, column.name, next),
            openRecord: (model, id) => this.openRecord(model, id),
        };
        return { widget, env };
    }
    cellViewWidgetProps(record, column) {
        return {
            ...(column && column.widgetInfo ? { widgetInfo: column.widgetInfo } : {}),
            host: this.viewWidgetHost(record, "list"),
            readonly: this.isReadonly(),
            viewContext: "list",
        };
    }
    hasSums() {
        return this.visibleColumns().some((column) => column.sum && ["integer", "float", "monetary", "percentage"].includes(column.kind || ""));
    }
    sumValue(column) {
        let total = 0;
        for (const record of this.state.records) {
            if (!record || this.cellHidden(record, column)) continue;
            const value = Number(record[column.name]);
            if (Number.isFinite(value)) total += value;
        }
        return total;
    }
    sumText(column) {
        if (!column || !column.sum) return "";
        const total = this.sumValue(column);
        try {
            const options = column.kind === "monetary"
                ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                : {};
            return new Intl.NumberFormat(this.locale(), options).format(total);
        } catch { return String(total); }
    }
    rowClass(record) {
        if (!record) return "";
        const key = this.rowKey(record);
        if (record.id === undefined && !key) return "";
        const names = ["appweb-list-row"];
        if (record.id === undefined) names.push("appweb-list-row-new");
        if (key && this.editableMode() && this.state.activeRow === key) names.push("appweb-list-row-editing");
        if (key && this.state.dirtyRows && this.state.dirtyRows[key]) names.push("appweb-list-row-dirty");
        const decorations = this.viewMeta?.view?.decorations;
        if (decorations) {
            try {
                for (const name of fieldDecorations({ decorations }, this.metaFields(), this.rowValues(record), this.evalScope())) {
                    names.push(`decoration-${name}`);
                }
            } catch { /* row decorations never block rendering */ }
        }
        return names.join(" ");
    }
    rowOpen(record) {
        if (this.editableMode()) return this.beginRowEdit(record);
        const id = record ? record.id : undefined;
        if (typeof id !== "number") return undefined;
        return this.openRecord(this.model, id);
    }
    rowKeydown(ev, record) {
        if (!ev || (ev.key !== "Enter" && ev.key !== " ")) return;
        if (this.isRowEditing(record)) return;
        ev.preventDefault?.();
        return this.rowOpen(record);
    }
    locale() {
        return typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
    }
}

/** QWeb templates are not data views: the view opens one `ir.ui.view` record of
 *  type `qweb` by id or key, shows its bounded source and renders a sandboxed
 *  preview through the server's own `ir.qweb` engine. */
export const qwebTemplateProps = {
    ...ownActionServiceProps(t),
    viewId: t.any().optional(),
    view_id: t.any().optional(),
    key: t.string().optional(),
    model: t.string().optional(),
    params: t.object().optional(),
};

export class QWebTemplateView extends Component {
    static template = "webclient_next.QWebTemplateView";
    props = useProps(qwebTemplateProps);

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.params = this.props.action?.params || this.props.params || {};
        this.state = proxy({
            loading: true,
            error: "",
            tab: "source",
            template: null,
            preview: null,
            previewError: "",
            previewLoading: false,
        });
        onWillStart(() => this.load());
    }
    get components() { return viewComponents; }
    get templateId() {
        const value = this.props.viewId ?? this.props.view_id ?? this.params.view_id ?? this.props.action?.params?.view_id;
        return value === undefined || value === null || value === false || value === "" ? null : value;
    }
    get templateKey() {
        const value = this.props.key ?? this.params.key ?? this.props.action?.params?.key;
        return typeof value === "string" && value.trim() ? value.trim() : null;
    }
    qwebArgs() {
        if (this.templateId !== null) return { view_id: this.templateId };
        if (this.templateKey) return { key: this.templateKey };
        return null;
    }
    errorMessage(error) {
        return String((error && error.message) || error || "QWeb template request failed.");
    }
    async load() {
        const args = this.qwebArgs();
        this.state.error = "";
        this.state.template = null;
        this.state.preview = null;
        this.state.previewError = "";
        this.state.previewLoading = false;
        if (!args) {
            this.state.loading = false;
            this.state.error = "No QWeb template selected.";
            return;
        }
        this.state.loading = true;
        try {
            const template = await this.orm.call("ir.ui.view", "app_qweb_template", [], args);
            if (!template || typeof template !== "object" || Array.isArray(template)) {
                throw new Error("Invalid QWeb template response.");
            }
            this.state.template = template;
        } catch (error) {
            this.state.template = null;
            this.state.error = this.errorMessage(error);
        }
        this.state.loading = false;
        if (this.state.template) await this.loadPreview();
    }
    async loadPreview() {
        const args = this.qwebArgs();
        if (!args) return;
        this.state.previewLoading = true;
        this.state.previewError = "";
        try {
            const result = await this.orm.call("ir.ui.view", "app_qweb_preview", [], args);
            if (result && result.ok === true && typeof result.html === "string") {
                this.state.preview = { html: result.html, truncated: Boolean(result.truncated) };
                this.state.previewError = "";
            } else {
                this.state.preview = null;
                this.state.previewError = String((result && result.error) || "QWeb preview failed.");
            }
        } catch (error) {
            this.state.preview = null;
            this.state.previewError = this.errorMessage(error);
        }
        this.state.previewLoading = false;
    }
    reload() { return this.load(); }
    showSource() { this.state.tab = "source"; }
    showPreview() {
        this.state.tab = "preview";
        if (!this.state.previewLoading && !this.state.preview && !this.state.previewError) {
            return this.loadPreview();
        }
        return undefined;
    }
    title() {
        const template = this.state.template;
        return template && template.name ? String(template.name) : "QWeb Template";
    }
    templateMeta() {
        const template = this.state.template;
        if (!template) return "";
        const parts = [`#${template.id}`];
        if (template.key) parts.push(String(template.key));
        return parts.join(" · ");
    }
    controlPanelProps() {
        return {
            display: {
                showSearch: false, showButtons: true, showPager: false,
                showViewSwitcher: false, layout: "normal",
            },
            title: this.title(),
            model: "ir.ui.view",
            cogMenu: {
                items: {}, resModel: "", context: {}, domain: [],
                getActiveIds: () => [], isDomainSelected: false,
                shouldExecuteAction: () => true, onActionExecuted: () => {},
                loadExtraPrintItems: () => [], printDropdownTitle: "Print",
            },
        };
    }
    previewHtml() {
        return this.state.preview && typeof this.state.preview.html === "string" ? this.state.preview.html : "";
    }
}

/** K32: bounded OWL 3 host for a module-provided Controller and its props. */
export class ViewControllerHost extends Component {
    static template = "webclient_next.ViewControllerHost";
    props = useProps({ contract: t.object().optional() });
    get controller() {
        return this.props.contract && typeof this.props.contract.Controller === "function"
            ? this.props.contract.Controller : null;
    }
    controllerProps() {
        return this.props.contract && this.props.contract.props ? this.props.contract.props : {};
    }
}

/** Components exposed to view templates through `this.components`. */
export const viewComponents = Object.freeze({
    CogMenu, ControlPanel, Pager, SearchBar, SearchPanel, ViewSwitcher, WidgetHost,
    ViewControllerHost, ViewWidget, KanbanTemplateNode,
});

/** Own view container: maps a replacement controller to one of our own view
 *  components. No native @web/views/view module is present in the bundle. */
const OWN_VIEW_COMPONENTS = Object.freeze({
    form: RecordForm, list: RecordListView, kanban: KanbanView, pivot: PivotView,
    graph: GraphView, gantt: GanttView, calendar: CalendarView, hierarchy: HierarchyView,
    activity: ActivityView, grid: PeriodGridView, tree_editor: TreeEditorView,
    qweb: QWebTemplateView,
});
export function ownViewInfo(controller, viewProps = {}) {
    const type = controller?.viewType;
    const ViewComponent = typeof type === "string" ? OWN_VIEW_COMPONENTS[type] : null;
    if (!ViewComponent) return null;
    const action = controller.action || {};
    const params = viewProps.params || action.params;
    const props = {
        ...viewProps, action, actionId: action.id, type,
        model: viewProps.resModel || action.res_model || "",
        params: params && typeof params === "object" && !Array.isArray(params) ? params : {},
    };
    if (type === "form") {
        const resId = controller.resId || action.res_id;
        props.resId = Number.isSafeInteger(resId) && resId > 0 ? resId : undefined;
    }
    return { Component: ViewComponent, componentProps: props };
}

// Every view type is a full-screen client action. The tag strings match
// views/webclient_actions.xml and the restoration comparison document.
registry.category("actions").add("webclient_next.pivot", PivotView);
registry.category("actions").add("webclient_next.graph", GraphView);
registry.category("actions").add("webclient_next.gantt", GanttView);
registry.category("actions").add("webclient_next.calendar", CalendarView);
registry.category("actions").add("webclient_next.kanban", KanbanView);
registry.category("actions").add("webclient_next.hierarchy", HierarchyView);
registry.category("actions").add("webclient_next.activity", ActivityView);
registry.category("actions").add("webclient_next.period_grid", PeriodGridView);
registry.category("actions").add("webclient_next.tree_editor", TreeEditorView);
registry.category("actions").add("webclient_next.qweb", QWebTemplateView);
