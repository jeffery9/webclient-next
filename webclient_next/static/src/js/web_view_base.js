/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Shared view base: viewProps, AppView record loader, common helpers, viewComponents and generic template hosts. Imported by every concrete view module.
// Split from web_views.js by view type. No WCR, evidence grade or maturity
// is changed by this refactor.
import { admitFieldComponent, admitKanbanExamples, admitLazyComponents, admitSampleServer, admitViewDescriptor, admitViewWidget, fieldRegistryKeys, lazyViewBundle, mergeComponentTable, ownActionServiceProps, viewControllerContract as boundedViewControllerContract, viewDescriptorProps, viewJsClass, viewRootClasses, viewSubType } from "./web_extensions_pure.js";
import { WidgetHost, makeRecordRpc, resolveFieldWidgetFor } from "./web_field_kernel.js";
import { formComponents } from "./web_view_form.js";
import { ViewWidget } from "./web_view_widget.js";
import { buildSearchView, describeViewResponse, searchPanelFromArch } from "./web_form_meta.js";
import { effectiveField, fieldDecorations } from "./web_forms_pure.js";
import { CogMenu, ControlPanel, Pager, SearchBar, SearchPanel, ViewSwitcher } from "./web_search.js";
import { controlPanelPagerProps, searchPanelDomain, searchPanelSelectionState, sectionsPanelForView } from "./web_search_pure.js";
import { listCanCreate, listCanDelete, listCanEdit, viewReadonly } from "./web_views_pure.js";
import { Component, onWillStart, proxy, t, useProps } from "@odoo/owl";
import { loadBundle } from "@web/core/assets";
import { registry } from "@web/core/registry";
import { useRegistry } from "@web/core/registry_hook";
import { getTemplate } from "@web/core/templates";
import { user } from "@web/core/user";
import { useService } from "@web/core/utils/hooks";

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


export const today = () => new Date().toISOString().slice(0, 10);

export const ARCH_VIEW_TYPES = new Set(["list", "pivot", "graph", "gantt", "calendar", "kanban", "hierarchy", "activity", "grid"]);

export const specName = (field) => field ? `${field.name}${field.interval ? `:${field.interval}` : ""}` : "";

export const textOf = (value) => {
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

export const qwebTemplateProps = {
    ...ownActionServiceProps(t),
    viewId: t.any().optional(),
    view_id: t.any().optional(),
    key: t.string().optional(),
    model: t.string().optional(),
    params: t.object().optional(),
};

