/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// OWL 3 port of the WebClient Next webclient search & navigation layer: menu index /
// command palette (menu-search.ts, command-palette.ts), bounded search state
// (search/search-model.ts), dashboard layout persistence (dashboard-layout.ts)
// and short-address routing (route.ts). Pure decisions are in web_pure.js and
// web_search_pure.js.
//
// Odoo 20 OWL 3 native primitives: proxy state, signals, useProps, useService.
// Menus come from the validated "menu" service payload, records from "orm".
import { Component, onMounted, onWillStart, onWillUnmount, proxy, t, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { ownActionServiceProps, ownWidgetProps } from "./web_extensions_pure.js";
import { user } from "@web/core/user";
import {
    indexMenus, searchMenus, parseRoute, routeUrl, addressUrl, RELATED_PAGE,
    SEARCH_LIMITS, defaultOperator, orDomains, dashboardKey, validLayout,
    visibleLayoutOrder, FAVORITE_PREFIX,
} from "./web_pure.js";
import { homeMenuPaletteQuery, homeMenuSearchValue, odooActionRequest } from "./web_client_pure.js";
import {
    parseSearchPanelRange, encodeSearchPanelSelection, searchPanelDomain,
    searchPanelSelectionState, searchPanelBadgeCount, searchPanelTree, searchPanelDisplayLabel,
    searchPanelCategoryDomain, searchPanelFilterDomain,
    admitCogToolbar, admitCogRegistry, cogRegistryDisplayed, cogActionItems, cogPrintItems, cogMenuItems,
    cogActionPlan, loadAvailablePrintItems, resolveSelectAllIds, SELECT_ALL_LIMIT,
    admitControlPanelDisplay, controlPanelPagerProps, pagerEditBounds,
    controlPanelViewEntries, controlPanelCycleTarget, admitControlPanelExtensions,
    pagerTargetOffset, SearchState, searchExpressionDomain, searchExpressionTruthy,
    searchExpressionValue, favoriteStore, namesFavorite, decodeGroupableFields,
    buildGroupByCatalogue, GROUP_INTERVALS, SEARCH_MENU_OPERATORS, searchFacetChipText,
    skippedFiltersNote,
} from "./web_search_pure.js";

const cogErrorText = (error) => String((error && error.message) || error || "");

/** Command palette: indexes the validated menu tree once, then scores a query
 *  into exact/prefix/direct/descendants buckets (menu-search.ts). */
export class CommandPalette extends Component {
    static template = "webclient_next.CommandPalette";
    props = useProps({ ...ownActionServiceProps(t) });

    setup() {
        this.action = useService("action");
        this.menu = useService("menu");
        this.state = proxy({ query: "", searchValue: "/", results: [], open: false });
        this.entries = [];
        onWillStart(() => this.index());
    }

    /** Build the MenuNode map from the webclient menu payload. Only menus that
     *  are reachable in the loaded tree are indexed; an entry inherits the
     *  action of its first actionable descendant. */
    index() {
        const rows = (typeof this.menu.getAll === "function" && this.menu.getAll()) || [];
        const menus = new Map();
        for (const row of rows) {
            if (!row || row.id === "root") continue;
            menus.set(row.id, {
                id: row.id,
                label: row.name || "",
                icon: row.webIcon || null,
                action: typeof row.actionID === "number" ? row.actionID : null,
                children: Array.isArray(row.children) ? [...row.children] : [],
            });
        }
        let roots = [];
        const root = typeof this.menu.getMenu === "function" ? this.menu.getMenu("root") : null;
        if (root && Array.isArray(root.children)) {
            roots = root.children.filter((id) => menus.has(id));
        } else {
            const childIds = new Set();
            for (const node of menus.values()) for (const id of node.children) childIds.add(id);
            roots = [...menus.keys()].filter((id) => !childIds.has(id));
        }
        this.entries = indexMenus(roots, menus);
    }

    onQuery(value) {
        this.state.query = value;
        this.search();
    }

    /** "/" namespace of the Odoo EE main palette: an empty term lists every
     *  root app, a term searches app and menu paths. */
    search() {
        const raw = this.state.query === null || this.state.query === undefined ? "" : String(this.state.query);
        const searchValue = homeMenuSearchValue(raw.replace(/^\/+/, ""), false);
        const info = homeMenuPaletteQuery(searchValue);
        this.state.searchValue = searchValue;
        if (info.namespace) {
            const found = info.term
                ? searchMenus(this.entries, info.term)
                : this.entries.filter((entry) => entry.id === entry.root);
            this.state.results = found.slice(0, SEARCH_LIMITS.ITEMS);
            this.state.open = Boolean(raw.length);
            return;
        }
        this.state.results = searchMenus(this.entries, raw).slice(0, SEARCH_LIMITS.ITEMS);
        this.state.open = Boolean(raw.trim());
    }

    openAction(entry) {
        if (!entry.action) return;
        const request = odooActionRequest(entry.action);
        if (!request || request.kind === "none") return;
        const target = request.kind === "execute" ? request.action : request.id !== undefined ? request.id : entry.action;
        this.action.doAction(target);
        this.state.open = false;
    }

    /** Parse a pasted short address back into a route (route.ts). */
    parseAddress(address) {
        return parseRoute(address);
    }

    /** URL for the given route object (route.ts routeUrl). */
    urlFor(route) {
        return routeUrl(route);
    }

    /** Short address for the given route object (route.ts addressUrl). */
    addressFor(route, names) {
        return addressUrl(route, names || {});
    }
}

/** Bounded search bar: builds the domain, grouping and favorites of the current
 *  query from the search view arch. All state lives in SearchState so the
 *  domain/grouping/favorites rules stay pure and replayable. */
export class SearchBar extends Component {
    static template = "webclient_next.SearchBar";
    props = useProps({
        ...ownWidgetProps(t),
        model: t.string().optional(),
        view: t.object().optional(),
        context: t.object().optional(),
        onChange: t.function().optional(),
        actionId: t.any().optional(),
        modelFields: t.object().optional(),
        initialQuery: t.any().optional(),
        searchBridge: t.object().optional(),
    });

    setup() {
        this.orm = useService("orm");
        this.state = proxy({
            text: "",
            field: "",
            openFilters: false,
            openGroupBy: false,
            openFavorites: false,
            openCustomFilter: false,
            saveFavoriteOpen: false,
            customField: "",
            customOperator: "ilike",
            customValue: "",
            favoriteName: "",
            favoriteDefault: false,
            favoriteShared: false,
            version: 0,
            error: "",
        });
        this._state = null;
        this._signature = "";
        this._initSignature = "";
        this._initSeq = 0;
        this._sequence = 0;
        this._ormAdapter = null;
        this._storeSignature = "";
        this._store = null;
        this._mounted = false;
        this._pendingEmit = false;
        // Restoring a search from the address must not update the view before the
        // first render is committed: OWL would recycle the fiber and rebuild this
        // component, which would restore and emit again in an endless loop.
        onMounted(() => {
            this._mounted = true;
            if (!this._pendingEmit) return;
            this._pendingEmit = false;
            this.emit();
        });
    }
    uid() {
        return user && typeof user.userId === "number" ? user.userId : 0;
    }
    contextValue() {
        return { ...(this.props.context || {}) };
    }
    actionId() {
        const raw = this.props.actionId ?? this.props.action?.id;
        return Number.isSafeInteger(raw) && raw > 0 ? raw : 0;
    }
    view() {
        return this.props.view && typeof this.props.view === "object" ? this.props.view : null;
    }
    /** Map the WebClient Next favorites contract onto the shell's orm service. */
    ormAdapter() {
        if (this._ormAdapter) return this._ormAdapter;
        const orm = this.orm;
        this._ormAdapter = {
            call: (model, method, payload = {}) => {
                if (method === "unlink" && Array.isArray(payload.ids)) {
                    return orm.unlink(model, payload.ids, { context: payload.context || {} });
                }
                return orm.call(model, method, [], { ...payload });
            },
        };
        return this._ormAdapter;
    }
    favoriteStoreInstance() {
        const actionId = this.actionId();
        const model = this.props.model || "";
        if (!actionId || !model || !this.orm) return null;
        const signature = `${model}:${actionId}`;
        if (this._storeSignature !== signature) {
            this._storeSignature = signature;
            this._store = favoriteStore(this.ormAdapter(), model, actionId, this.contextValue());
        }
        return this._store;
    }
    fieldOptions() {
        const view = this.view();
        return view && Array.isArray(view.fields) ? view.fields : [];
    }
    fieldMap() {
        const map = new Map();
        for (const field of this.fieldOptions()) {
            if (!field || typeof field.name !== "string" || !field.name) continue;
            map.set(field.name, {
                name: field.name,
                label: field.label || field.name,
                kind: field.kind || "char",
                selection: Array.isArray(field.selection) ? field.selection : null,
                relation: field.relation || null,
            });
        }
        return map;
    }
    declaredFilters() {
        const view = this.view();
        const rows = [];
        if (!view || !Array.isArray(view.filters)) return rows;
        const uid = this.uid();
        const context = this.contextValue();
        for (const filter of view.filters) {
            if (!filter || !filter.name) continue;
            try {
                if (filter.invisible && searchExpressionTruthy(filter.invisible, { uid, context })) continue;
                const domain = filter.domainAst ? searchExpressionDomain(filter.domainAst, { uid, context }) : [];
                if (!domain.length) continue;
                rows.push({
                    id: filter.name,
                    description: filter.label || filter.name,
                    domain,
                    groupNumber: filter.groupNumber || rows.length + 1,
                });
            } catch { /* one unsupported filter must not break the search bar */ }
        }
        return rows;
    }
    /** Build the groupable field catalogue from the raw model fields and the search view's
     *  declared group-by items; the server already sent both with get_views. */
    ensureCatalogue(model) {
        if (!model || model.catalogue !== undefined) return;
        const view = this.view();
        if (!view || !Array.isArray(view.groupByNodes)) return;
        const raw = this.props.modelFields;
        const sanitized = {};
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
            for (const [name, field] of Object.entries(raw)) {
                if (!/^[a-z_][a-z0-9_]*$/.test(name) || !field || typeof field !== "object" || Array.isArray(field)) continue;
                const type = typeof field.type === "string" ? field.type : "char";
                const selectionOk = type !== "selection" || Array.isArray(field.selection);
                const entry = {
                    string: typeof field.string === "string" && field.string ? field.string : name,
                    type,
                    groupable: selectionOk && (typeof field.groupable === "boolean" ? field.groupable : true),
                };
                if (type === "selection" && selectionOk) entry.selection = field.selection;
                if (["integer", "float", "monetary"].includes(type) && ["sum", "avg", "min", "max"].includes(field.aggregator)) {
                    entry.aggregator = field.aggregator;
                }
                if (["integer", "float", "monetary"].includes(type)
                    && typeof field.currency_field === "string" && Object.hasOwn(raw, field.currency_field)) {
                    entry.currency_field = field.currency_field;
                }
                sanitized[name] = entry;
            }
        }
        let decoded;
        try { decoded = decodeGroupableFields(sanitized, true); }
        catch { decoded = { groupable: new Map(), excluded: new Map(), aggregates: [] }; }
        let catalogue;
        try {
            catalogue = buildGroupByCatalogue(
                view.groupByNodes,
                (ast) => searchExpressionValue(ast, { uid: this.uid(), context: this.contextValue() }),
                decoded, true, true,
            );
        } catch { return; }
        try { model.setCatalogue(catalogue); } catch { /* catalogue is optional */ }
    }
    /** Lazily (re)build the pure SearchState when the search view or context changes. */
    searchState() {
        const view = this.view();
        if (!view) return null;
        const contextKey = JSON.stringify(this.contextValue());
        const signature = `${this.props.model || ""}:${this.actionId()}:${this.uid()}:${contextKey}:${view.fields?.length || 0}:${view.filters?.length || 0}:${view.groupByNodes?.length || 0}:${view.defaultField || ""}`;
        if (!this._state || this._signature !== signature) {
            this._signature = signature;
            try {
                const store = this.favoriteStoreInstance();
                this._state = new SearchState({
                    fields: this.fieldMap(),
                    filters: this.declaredFilters(),
                    model: this.props.model || "",
                    now: new Date(),
                    groupBy: { persist: true, multiple: true, maxLevels: 6 },
                    ...(store ? { favoriteStore: store } : {}),
                });
                this.ensureCatalogue(this._state);
                if (this.props.searchBridge) this.props.searchBridge.model = this._state;
                for (const [key, value] of Object.entries(this.contextValue())) {
                    if (!key.startsWith("search_default_") || !value) continue;
                    const name = key.slice("search_default_".length);
                    const filter = this._state.filters.find((entry) => entry.id === name);
                    if (filter && !filter.dateOptions && !filter.isActive) {
                        try { this._state.toggleFilter(name); } catch { /* optional default filter */ }
                    } else if (!filter) {
                        try {
                            const item = this._state.getGroupBys().find((entry) => entry.id === `groupby_${name}`);
                            if (item) this._state.toggleGroupBy(item.id);
                        } catch { /* optional default grouping */ }
                    }
                }
                this._sequence = 0;
                this.state.error = "";
                this.state.customField = "";
                Promise.resolve().then(() => {
                    if (this._signature === signature) return this.initSearch(signature);
                    return undefined;
                }).catch(() => undefined);
            } catch (error) {
                this._state = null;
                if (this.props.searchBridge) this.props.searchBridge.model = null;
                this.state.error = searchErrorText(error);
            }
        }
        this.state.version;
        return this._state;
    }
    initialParams() {
        const raw = this.props.initialQuery;
        if (raw && typeof raw.has === "function" && typeof raw.get === "function") return raw;
        if (typeof raw === "string") {
            try { return new URLSearchParams(raw); } catch { return new URLSearchParams(); }
        }
        return new URLSearchParams();
    }
    /** Restore the search named by the address, else apply the caller's default favorite. */
    async initSearch(signature) {
        if (this._initSignature === signature) return;
        this._initSignature = signature;
        const model = this._state;
        if (!model) return;
        const seq = ++this._initSeq;
        let changed = false;
        try {
            const params = this.initialParams();
            const hasSearchState = ["search_facets", "search_filters", "search_groupby"].some((key) => params.has(key));
            if (hasSearchState) {
                if (namesFavorite(params)) {
                    try { await model.loadFavorites(); } catch { /* favorite named by the address is unavailable */ }
                }
                if (seq !== this._initSeq) return;
                try { changed = model.loadFromUrlParams(params); }
                catch (error) { this.state.error = searchErrorText(error); changed = false; }
            } else if (model.hasFavorites()) {
                try { await model.loadFavorites(); } catch { /* no stored favorites for this list */ }
                if (seq !== this._initSeq) return;
                let favorite = null;
                try { favorite = model.defaultFavorite(); }
                catch (error) { this.state.error = searchErrorText(error); }
                if (favorite) {
                    try { model.toggleFavorite(favorite.id); changed = true; }
                    catch (error) { this.state.error = searchErrorText(error); }
                }
            }
        } catch (error) {
            if (seq === this._initSeq) this.state.error = searchErrorText(error);
        }
        if (seq !== this._initSeq) return;
        this.bump();
        const active = Boolean(model.getDomain().length || model.getGroupBy().length);
        if (changed || active) this.emit();
    }
    selectedField() {
        const view = this.view();
        if (!view) return "";
        if (this.state.field && this.fieldOptions().some((field) => field.name === this.state.field)) return this.state.field;
        return view.defaultField || this.fieldOptions()[0]?.name || "";
    }
    pickField(name) {
        this.state.field = typeof name === "string" ? name : "";
        this.bump();
    }
    placeholder() {
        const view = this.view();
        const field = this.fieldOptions().find((item) => item.name === this.selectedField());
        return field ? `Search ${field.label}…` : "Search…";
    }
    bump() { this.state.version += 1; }
    closeMenus() {
        this.state.openFilters = false;
        this.state.openGroupBy = false;
        this.state.openFavorites = false;
        this.state.openCustomFilter = false;
        this.state.saveFavoriteOpen = false;
    }
    toggleFilters() {
        const next = !this.state.openFilters;
        this.closeMenus();
        this.state.openFilters = next;
    }
    toggleGroupByMenu() {
        const next = !this.state.openGroupBy;
        this.closeMenus();
        this.state.openGroupBy = next;
    }
    async toggleFavorites() {
        const next = !this.state.openFavorites;
        this.closeMenus();
        this.state.openFavorites = next;
        if (!next) return;
        const model = this._state;
        if (model && model.hasFavorites() && !model.favoritesReady()) {
            try { await model.loadFavorites(); this.state.error = ""; this.bump(); }
            catch (error) { this.state.error = searchErrorText(error); }
        }
    }
    toggleCustomFilter() {
        if (!this.state.openCustomFilter && !this.state.customField) {
            this.state.customField = this.selectedField();
        }
        this.state.openCustomFilter = !this.state.openCustomFilter;
    }
    filterRows() {
        this.state.version;
        const model = this.searchState();
        if (!model) return [];
        try { return model.getFilters(); } catch { return []; }
    }
    operatorOptions() { return SEARCH_MENU_OPERATORS; }
    groupByAvailable() {
        const model = this.searchState();
        if (!model) return false;
        try { return model.hasGroupBy(); } catch { return false; }
    }
    groupByRows() {
        this.state.version;
        const model = this.searchState();
        if (!model) return [];
        try { return model.getGroupBys(); } catch { return []; }
    }
    groupFields() {
        this.state.version;
        const model = this.searchState();
        if (!model) return [];
        try { return model.getGroupableFields(); } catch { return []; }
    }
    hasGroupByIntervals() {
        const model = this.searchState();
        if (!model) return false;
        try { return model.hasGroupByIntervals(); } catch { return false; }
    }
    groupIntervals() { return GROUP_INTERVALS; }
    groupSkippedText() {
        this.state.version;
        const model = this.searchState();
        if (!model) return "";
        try { return skippedFiltersNote(model.getSkippedGroupBys()); } catch { return ""; }
    }
    favoritesAvailable() {
        const model = this.searchState();
        if (!model) return false;
        try { return model.hasFavorites(); } catch { return false; }
    }
    favoriteRows() {
        this.state.version;
        const model = this.searchState();
        if (!model) return [];
        try { return model.getFavorites(); } catch { return []; }
    }
    favoriteLabel(item) {
        if (!item) return "";
        const marks = [item.isDefault ? "default" : "", item.isShared ? "shared" : ""].filter(Boolean);
        return marks.length ? `${item.name} (${marks.join(", ")})` : item.name;
    }
    favoriteNote(item) {
        if (!item) return "";
        if (item.problem) return `Cannot be applied: ${item.problem}.`;
        return item.sort && item.sort.length ? "Its list order is not applied." : "";
    }
    chips() {
        this.state.version;
        const model = this.searchState();
        if (!model) return [];
        try {
            return model.getFacets().map((facet) => ({
                id: facet.id,
                label: searchFacetChipText(model, facet),
            }));
        } catch { return []; }
    }
    submit(ev) {
        ev?.preventDefault?.();
        const model = this.searchState();
        const text = String(this.state.text || "").trim();
        if (!model || !text) return;
        const view = this.view();
        const fieldName = this.selectedField();
        const field = this.fieldOptions().find((item) => item.name === fieldName) || (view && view.fields && view.fields[0]);
        if (!field) return;
        try {
            if (field.filterDomain) {
                const domain = searchExpressionDomain(field.filterDomain, {
                    self: text, uid: this.uid(), context: this.contextValue(),
                });
                if (!domain.length) throw new Error("This search does not match any record.");
                model.checkCapacity();
                model.facets.push({
                    id: `field_text_${++this._sequence}`, type: "field", title: field.label || field.name,
                    values: [text], separator: "or", fieldName: field.name, operator: "ilike", domain,
                });
            } else {
                const operator = field.operator || defaultOperator({ kind: field.kind });
                model.addFieldFacet(field.name, text, operator);
            }
            this.state.error = "";
            this.state.text = "";
            this.bump();
            this.emit();
        } catch (error) {
            this.state.error = searchErrorText(error);
        }
    }
    toggleFilter(id) {
        const model = this.searchState();
        if (!model) return;
        try { model.toggleFilter(id); this.state.error = ""; this.bump(); this.emit(); }
        catch (error) { this.state.error = searchErrorText(error); }
    }
    toggleDateOption(filterId, optionId) {
        const model = this.searchState();
        if (!model) return;
        try { model.toggleDateOption(filterId, optionId); this.state.error = ""; this.bump(); this.emit(); }
        catch (error) { this.state.error = searchErrorText(error); }
    }
    toggleGroupBy(id) {
        const model = this.searchState();
        if (!model) return;
        try { model.toggleGroupBy(id); this.state.error = ""; this.bump(); this.emit(); }
        catch (error) { this.state.error = searchErrorText(error); }
    }
    addCustomGroup(ev) {
        const spec = String(ev?.target?.value || "");
        if (ev?.target) ev.target.value = "";
        if (!spec) return;
        const model = this.searchState();
        if (!model) return;
        try { model.addCustomGroupBy(spec); this.state.error = ""; this.bump(); this.emit(); }
        catch (error) { this.state.error = searchErrorText(error); }
    }
    addCustomFilter(ev) {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        const model = this.searchState();
        if (!model) return;
        const fieldName = this.state.customField || this.selectedField();
        const operator = this.state.customOperator || "ilike";
        const raw = String(this.state.customValue || "").trim();
        if (!fieldName || !raw) return;
        try {
            model.addCustomFilter(fieldName, operator, raw);
            this.state.customValue = "";
            this.state.error = "";
            this.state.openCustomFilter = false;
            this.bump();
            this.emit();
        } catch (error) {
            this.state.error = searchErrorText(error);
        }
    }
    async toggleFavorite(id) {
        const model = this.searchState();
        if (!model) return;
        try { model.toggleFavorite(id); this.state.error = ""; this.bump(); this.emit(); }
        catch (error) { this.state.error = searchErrorText(error); }
    }
    async saveFavorite(ev) {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        const name = String(this.state.favoriteName || "").trim();
        if (!name) { this.state.error = "A name for your favorite filter is required."; return; }
        const model = this.searchState();
        if (!model) return;
        try {
            await model.saveFavorite(name, Boolean(this.state.favoriteDefault), Boolean(this.state.favoriteShared));
            this.state.favoriteName = "";
            this.state.favoriteDefault = false;
            this.state.favoriteShared = false;
            this.state.saveFavoriteOpen = false;
            this.state.error = "";
            this.bump();
            this.emit();
        } catch (error) {
            this.state.error = searchErrorText(error);
        }
    }
    async deleteFavorite(id) {
        const model = this.searchState();
        if (!model) return;
        try {
            await model.deleteFavorite(id);
            this.state.error = "";
            this.bump();
            this.emit();
        } catch (error) {
            this.state.error = searchErrorText(error);
        }
    }
    removeChip(id) {
        const model = this.searchState();
        if (!model) return;
        try { model.removeFacet(id); this.state.error = ""; this.bump(); this.emit(); }
        catch (error) { this.state.error = searchErrorText(error); }
    }
    clearAll() {
        const model = this.searchState();
        if (!model) return;
        try { model.clearAll(); this.state.text = ""; this.state.error = ""; this.bump(); this.emit(); }
        catch (error) { this.state.error = searchErrorText(error); }
    }
    emit() {
        const model = this._state;
        if (!model) return;
        if (!this._mounted) {
            this._pendingEmit = true;
            return;
        }
        try {
            const domain = model.getDomain();
            const groupBy = model.getGroupBy();
            const params = new URLSearchParams();
            model.serializeToUrlParams(params);
            const info = {
                groupBy,
                listState: model.getListState ? model.getListState() : undefined,
                query: {
                    search_facets: params.get("search_facets") ?? undefined,
                    search_filters: params.get("search_filters") ?? undefined,
                    search_groupby: params.get("search_groupby") ?? undefined,
                },
            };
            if (typeof this.props.onChange === "function") this.props.onChange(domain, info);
        } catch (error) {
            this.state.error = searchErrorText(error);
        }
    }
    defaultOperator(field) { return defaultOperator(field); }
    domain(field) {
        const text = String(this.state.text || "").trim();
        if (!text) return [];
        const op = this.defaultOperator(field);
        return [[field.name, op, text]];
    }
    combine(domains) { return orDomains(domains); }
    domainPreview() {
        const model = this.searchState();
        return JSON.stringify(model ? model.getDomain() : []);
    }
}

/** Dashboard layout: card order / width is presentation-only, stored per
 *  user+company+action+view (dashboard-layout.ts). No record is written. */
export class DashboardLayout extends Component {
    static template = "webclient_next.DashboardLayout";
    props = useProps({
        ...ownWidgetProps(t),
        action: t.any().optional(),
        viewId: t.number().optional(),
        cards: t.array().optional(),
    });

    setup() {
        this.state = proxy({ editing: false, order: [], wide: [], note: "" });
        const allowed = (user.allowedCompanies || []).map((company) => company.id);
        const current = user.activeCompany ? user.activeCompany.id : 0;
        this.key = dashboardKey(
            user.userId,
            current,
            allowed,
            this.props.action,
            this.props.viewId
        );
        onWillStart(() => this.load());
    }

    load() {
        if (!this.key) return;
        let raw = null;
        try { raw = window.localStorage.getItem(this.key); } catch { /* disabled */ }
        if (!raw) return;
        try {
            const value = JSON.parse(raw);
            if (!validLayout(value)) throw new Error("layout");
            this.state.order = value.order;
            this.state.wide = value.wide;
        } catch { this.state.note = "Could not load your dashboard layout. Showing the default."; }
    }

    get cardIds() { return (this.props.cards || []).map((c) => c.id); }
    visibleOrder() { return visibleLayoutOrder(this.state.order, this.cardIds); }

    toggleWide(id) {
        const i = this.state.wide.indexOf(id);
        if (i < 0) this.state.wide.push(id); else this.state.wide.splice(i, 1);
    }

    move(id, to) {
        const order = this.visibleOrder();
        const from = order.indexOf(id);
        if (from < 0 || to < 0 || to >= order.length || from === to) return;
        order.splice(from, 1);
        order.splice(to, 0, id);
        this.state.order = order;
    }

    save() {
        if (!this.key) return;
        const order = this.visibleOrder();
        const value = { order, wide: order.filter((id) => this.state.wide.includes(id)) };
        try {
            if (!order.length) window.localStorage.removeItem(this.key);
            else window.localStorage.setItem(this.key, JSON.stringify(value));
        } catch { this.state.note = "Storage unavailable. Layout applies to this view only."; }
        this.state.editing = false;
    }
}

registry.category("actions").add("webclient_next.command_palette", CommandPalette);
registry.category("view_widgets").add("webclient_next_search_bar", SearchBar);
registry.category("view_widgets").add("webclient_next_dashboard", DashboardLayout);

export { RELATED_PAGE, FAVORITE_PREFIX };

const searchErrorText = (error) => String((error && error.message) || error || "");

export const searchPanelProps = {
    panel: t.object(),
    model: t.string().optional(),
    domain: t.array().optional(),
    selection: t.string().optional(),
    context: t.object().optional(),
    onChange: t.function().optional(),
    onError: t.function().optional(),
};

/** Left-hand Search Panel sidebar for sections panels (search-panel.ts): category
 *  trees and filter checklists, range RPCs with stale-response guards and the
 *  selection/domain it contributes to the view. */
export class SearchPanel extends Component {
    static template = "webclient_next.SearchPanel";
    props = useProps(searchPanelProps);

    setup() {
        this.orm = useService("orm");
        this.panel = this.props.panel || { kind: "sections", sections: [], viewTypes: [], notice: null };
        this.disposed = false;
        this.requestSeq = 0;
        this.activeCategories = new Map();
        this.activeFilters = new Map();
        this.expanded = new Map();
        this.sectionData = new Map();
        let initial;
        let initialError = "";
        try { initial = searchPanelSelectionState(this.panel, this.props.selection); }
        catch (error) {
            initial = searchPanelSelectionState(this.panel, "");
            initialError = searchErrorText(error);
        }
        this.activeCategories = new Map(initial.activeCategories);
        this.activeFilters = new Map(initial.activeFilters);
        for (const section of this.sections()) this.expanded.set(section.id, new Set());
        this.state = proxy({ open: true, version: 0, busy: false, error: initialError });
        onWillStart(() => this.refresh(this.props.domain || []));
        onWillUnmount(() => this.dispose());
    }
    dispose() {
        this.disposed = true;
        this.requestSeq += 1;
    }
    sections() { return this.panel.sections || []; }
    notice() { return this.panel.notice || ""; }
    isOpen() { return Boolean(this.state.open); }
    toggle() { this.state.open = !this.state.open; }
    toggleLabel() { return this.state.open ? "Hide categories panel" : "Show categories panel"; }
    errorText() { return this.state.error; }
    bump() { this.state.version += 1; }
    contextValue() { return { ...(this.props.context || {}) }; }
    badgeText() {
        this.state.version;
        const count = searchPanelBadgeCount(this.panel, this.activeCategories, this.activeFilters);
        return count > 0 ? `Categories (${count})` : "Categories";
    }
    sectionError(section) {
        this.state.version;
        return this.sectionData.get(section.id)?.error || "";
    }
    hasParentField(section) {
        this.state.version;
        return Boolean(this.sectionData.get(section.id)?.parentField);
    }
    isAllActive(section) {
        this.state.version;
        return !this.activeCategories.has(section.id);
    }
    allRowClass(section) {
        return this.isAllActive(section) ? "search-panel-row is-active" : "search-panel-row";
    }
    categoryRowClass(line) {
        return line.active ? "search-panel-row is-active" : "search-panel-row";
    }
    categoryLines(section) {
        this.state.version;
        const data = this.sectionData.get(section.id);
        const values = data?.values || [];
        const tree = searchPanelTree(values, section.hierarchize, data?.parentField);
        const expanded = this.expanded.get(section.id) || new Set();
        const active = this.activeCategories.get(section.id);
        const lines = [];
        const walk = (parentKey, depth) => {
            for (const item of tree.children.get(parentKey) || []) {
                const kids = tree.children.get(item.id) || [];
                const hasKids = kids.length > 0;
                const label = searchPanelDisplayLabel(item.label, section.hierarchize, Boolean(data?.parentField), depth);
                const open = expanded.has(item.id);
                lines.push({
                    key: `${section.id}:${String(item.id)}`, id: item.id, depth,
                    hasKids, open, active: active === item.id,
                    label, fullLabel: item.label,
                    showCount: Boolean(section.enable_counters && item.count !== undefined),
                    count: item.count,
                });
                if (hasKids && open) walk(item.id, depth + 1);
            }
        };
        walk("ROOT", 0);
        return lines;
    }
    filterLines(section) {
        this.state.version;
        const data = this.sectionData.get(section.id);
        const selected = this.activeFilters.get(section.id) || new Set();
        return (data?.values || []).map((item) => ({
            key: `${section.id}:${String(item.id)}`, id: item.id, label: item.label,
            checked: selected.has(item.id),
            showCount: Boolean(section.enable_counters && item.count !== undefined),
            count: item.count,
        }));
    }
    selectionString() {
        return encodeSearchPanelSelection(this.activeCategories, this.activeFilters);
    }
    domainValue() {
        return searchPanelDomain(this.sections(), this.activeCategories, this.activeFilters);
    }
    changed() {
        this.bump();
        if (typeof this.props.onChange === "function") this.props.onChange(this.selectionString());
        // Category/filter counts depend on the new selection; the RPC excludes each
        // section's own constraint (search-panel.ts refresh after a pick).
        this.refresh(this.props.domain || []).catch(() => {});
    }
    pickAll(section) {
        if (!this.activeCategories.has(section.id)) return;
        this.activeCategories.delete(section.id);
        this.changed();
    }
    pickCategory(section, line) {
        if (this.activeCategories.get(section.id) === line.id) this.activeCategories.delete(section.id);
        else this.activeCategories.set(section.id, line.id);
        if (line.hasKids) {
            const expanded = this.expanded.get(section.id) || new Set();
            if (!expanded.has(line.id)) expanded.add(line.id);
            this.expanded.set(section.id, expanded);
        }
        this.changed();
    }
    toggleExpand(section, id) {
        const expanded = this.expanded.get(section.id) || new Set();
        if (expanded.has(id)) expanded.delete(id);
        else expanded.add(id);
        this.expanded.set(section.id, expanded);
        this.bump();
    }
    toggleFilter(section, id, checked) {
        const next = new Set(this.activeFilters.get(section.id) || []);
        if (checked) next.add(id);
        else next.delete(id);
        this.activeFilters.set(section.id, next);
        this.changed();
    }
    parseSection(section, raw) {
        const parsed = parseSearchPanelRange(raw);
        this.sectionData.set(section.id, parsed);
        if (section.kind === "category") {
            const tree = searchPanelTree(parsed.values, section.hierarchize, parsed.parentField);
            const expanded = this.expanded.get(section.id);
            if (tree.autoExpand !== undefined && expanded && expanded.size === 0) expanded.add(tree.autoExpand);
        }
    }
    report(error) {
        this.state.error = searchErrorText(error);
        if (typeof this.props.onError === "function") this.props.onError(error);
    }
    async refresh(searchDomain = []) {
        const seq = ++this.requestSeq;
        this.state.busy = true;
        const sections = this.sections();
        try {
            await Promise.all(sections.map(async (section) => {
                const categoryDomain = searchPanelCategoryDomain(sections, this.activeCategories, section.kind === "category" ? section.id : undefined);
                const filterDomain = searchPanelFilterDomain(sections, this.activeFilters, section.kind === "filter" ? section.id : undefined);
                let raw;
                if (section.kind === "category") {
                    raw = await this.orm.call(this.props.model, "search_panel_select_range", [], {
                        field_name: section.field.name,
                        category_domain: categoryDomain,
                        filter_domain: filterDomain,
                        search_domain: [...searchDomain],
                        enable_counters: section.enable_counters,
                        expand: section.expand,
                        hierarchize: section.hierarchize,
                        limit: section.limit || undefined,
                        context: this.contextValue(),
                    });
                } else {
                    raw = await this.orm.call(this.props.model, "search_panel_select_multi_range", [], {
                        field_name: section.field.name,
                        category_domain: categoryDomain,
                        filter_domain: filterDomain,
                        search_domain: [...searchDomain],
                        enable_counters: section.enable_counters,
                        expand: section.expand,
                        group_by: section.group_by ? section.group_by.name : undefined,
                        limit: section.limit || undefined,
                        context: this.contextValue(),
                    });
                }
                if (this.disposed || seq !== this.requestSeq) return;
                this.parseSection(section, raw);
            }));
        } catch (error) {
            if (!this.disposed && seq === this.requestSeq) this.report(error);
        } finally {
            if (!this.disposed && seq === this.requestSeq) {
                this.state.busy = false;
                this.bump();
            }
        }
    }
}

// =========================================================================================
// Odoo 20 cogMenu registry + get_views toolbar (search/cog_menu boundary)
// =========================================================================================

export const cogMenuProps = {
    items: t.object().optional(),
    resModel: t.string().optional(),
    context: t.object().optional(),
    domain: t.array().optional(),
    getActiveIds: t.function().optional(),
    isDomainSelected: t.boolean().optional(),
    shouldExecuteAction: t.function().optional(),
    onActionExecuted: t.function().optional(),
    loadExtraPrintItems: t.function().optional(),
    printDropdownTitle: t.string().optional(),
};

/** Combined action/print cog menu. Registry entries come from
 *  registry.category("cogMenu").getAll() and are admitted after isDisplayed(env);
 *  server-provided action/print rows come from the get_views toolbar. All
 *  ordering, grouping and execution decisions stay in web_search_pure.js. */
export class CogMenu extends Component {
    static template = "webclient_next.CogMenu";
    props = useProps(cogMenuProps);

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.cogRegistry = registry.category("cogMenu");
        this.registryItems = [];
        this.toolbar = { action: [], print: [] };
        this.state = proxy({
            open: false,
            error: "",
            printItems: [],
            printNotice: "",
        });
        onWillStart(() => this.prepare());
    }
    report(error) { this.state.error = cogErrorText(error); }
    async prepare() {
        try { this.toolbar = admitCogToolbar(this.props.items); }
        catch (error) { this.toolbar = { action: [], print: [] }; this.report(error); }
        await this.loadRegistryItems();
    }
    /** Run isDisplayed(env) for every registry item in isolation, then admit
     *  the displayed ones; an entry needing the native search/model env hides. */
    async loadRegistryItems() {
        const entries = typeof this.cogRegistry.getAll === "function" ? this.cogRegistry.getAll() : [];
        const flags = await cogRegistryDisplayed(entries, this.env);
        try { this.registryItems = admitCogRegistry(entries, flags); }
        catch (error) { this.registryItems = []; this.report(error); }
    }
    /** Active ids of the current selection, or the bounded select-all domain. */
    async activeIds() {
        const direct = typeof this.props.getActiveIds === "function" ? this.props.getActiveIds() : [];
        if (!this.props.isDomainSelected) return Array.isArray(direct) ? direct : [];
        if (!this.orm || typeof this.orm.search !== "function") return [];
        const model = this.props.resModel || "";
        const domain = this.props.domain || [];
        const rows = await this.orm.search(model, domain, {
            limit: SELECT_ALL_LIMIT, context: this.props.context || {},
        });
        return resolveSelectAllIds(rows, () => this.orm.searchCount(model, domain, {
            context: this.props.context || {},
        }));
    }
    /** Print items are loaded when the menu opens (not on every render). */
    async loadPrintItems() {
        const rows = this.toolbar.print;
        if (!rows.length) {
            this.state.printItems = [];
            this.state.printNotice = "";
            return;
        }
        try {
            const valid = await loadAvailablePrintItems({
                items: rows,
                resModel: this.props.resModel,
                activeIds: await this.activeIds(),
                fetchValidReportIds: (ids, model, activeIds) => this.orm.call(
                    "ir.actions.report", "get_valid_action_reports", [ids, model, activeIds]),
                loadExtraPrintItems: typeof this.props.loadExtraPrintItems === "function"
                    ? this.props.loadExtraPrintItems : undefined,
            });
            this.state.printItems = valid;
            this.state.printNotice = valid.length === 1 && valid[0].disabled
                ? String(valid[0].description || "") : "";
        } catch (error) { this.state.printItems = []; this.state.printNotice = ""; this.report(error); }
    }
    /** Merge registry components, server actions and available reports. */
    cogItems() {
        try {
            return cogMenuItems(this.registryItems, cogActionItems(this.toolbar), cogPrintItems(this.state.printItems));
        } catch { return []; }
    }
    hasItems() {
        return !this.env?.inDialog && (this.cogItems().length > 0 || this.toolbar.print.length > 0);
    }
    printNotice() { return this.state.printNotice; }
    printTitle() { return this.props.printDropdownTitle || "Print"; }
    itemAriaLabel(item) {
        return item.kind === "print" ? `Print report: ${item.description}` : String(item.description || "");
    }
    async toggle() {
        this.state.open = !this.state.open;
        if (this.state.open) await this.loadPrintItems();
    }
    /** Dispatch one selected item through the pure action plan. */
    async onItemSelected(item) {
        if (typeof this.props.shouldExecuteAction === "function") {
            let allowed = false;
            try { allowed = await this.props.shouldExecuteAction(item); } catch (error) { this.report(error); }
            if (!allowed) return;
        }
        if (typeof item.callback === "function") {
            try { item.callback([item]); } catch (error) { this.report(error); }
            this.state.open = false;
            return;
        }
        let plan;
        try {
            plan = cogActionPlan(item, this.props.context, await this.activeIds(),
                this.props.resModel, this.props.domain);
        } catch (error) { this.report(error); return; }
        this.state.open = false;
        if (plan.kind === "url") { this.openUrl(plan.url); return; }
        try { return await this.executeAction(plan); } catch (error) { this.report(error); return undefined; }
    }
    executeAction(plan) {
        return this.action.doAction(plan.id, {
            additionalContext: plan.additionalContext,
            onClose: this.props.onActionExecuted,
        });
    }
    openUrl(url) {
        if (typeof window === "undefined" || !window.location) return false;
        try { window.location.assign(url); return true; } catch { return false; }
    }
}

// =========================================================================================
// control-panel.ts / pager.ts / view-switcher.ts (OWL 3 composition)
// =========================================================================================

export const pagerComponentProps = {
    pager: t.object(),
    onUpdate: t.function().optional(),
    isEditable: t.boolean().optional(),
};

/** Pager of the control panel tools slot: paging and typed ranges are decided
 *  by the pure pager helpers, the component only dispatches the new bounds. */
export class Pager extends Component {
    static template = "webclient_next.Pager";
    props = useProps(pagerComponentProps);

    setup() {
        this.state = proxy({ editing: false, text: "", error: "" });
    }
    bounds() {
        const raw = this.props.pager || {};
        return controlPanelPagerProps(raw.offset, raw.limit, raw.total);
    }
    label() { return this.bounds().value; }
    visible() { return this.bounds().total > 0; }
    editable() { return this.props.isEditable !== false; }
    canPrev() { return this.bounds().offset > 0; }
    canNext() {
        const { offset, limit, total } = this.bounds();
        return offset + limit < total;
    }
    update(bounds, hasNavigated) {
        if (typeof this.props.onUpdate === "function") {
            return this.props.onUpdate(bounds, Boolean(hasNavigated));
        }
        return undefined;
    }
    step(direction) {
        const { offset, limit, total } = this.bounds();
        const target = pagerTargetOffset(offset, limit, total, direction > 0 ? 1 : -1);
        return this.update({ offset: target, limit }, true);
    }
    edit() {
        if (!this.editable()) return;
        this.state.text = this.label();
        this.state.error = "";
        this.state.editing = true;
    }
    cancel() { this.state.editing = false; this.state.text = ""; this.state.error = ""; }
    commit() {
        const { total, limit } = this.bounds();
        try {
            const bounds = pagerEditBounds(this.state.text, total, limit);
            this.state.editing = false;
            this.state.error = "";
            return this.update(bounds, true);
        } catch (error) {
            this.state.error = cogErrorText(error);
            return undefined;
        }
    }
}

export const viewSwitcherComponentProps = {
    entries: t.array().optional(),
    activeType: t.string().optional(),
    onSwitchView: t.function().optional(),
};

/** View switcher of the tools slot. Entries come from the get_views view
 *  payloads; switching is delegated to the owning view/action service. */
export class ViewSwitcher extends Component {
    static template = "webclient_next.ViewSwitcher";
    props = useProps(viewSwitcherComponentProps);

    entries() { return controlPanelViewEntries(this.props.entries, this.props.activeType); }
    activeType() { return this.props.activeType || ""; }
    visible() { return this.entries().length > 1; }
    entryClass(entry) { return entry.active ? "appweb-switch-view is-active" : "appweb-switch-view"; }
    entryLabel(entry) { return String(entry.label || entry.type); }
    switchView(type, options) {
        if (typeof type !== "string" || !type || type === this.activeType()) return undefined;
        if (typeof this.props.onSwitchView === "function") return this.props.onSwitchView(type, options);
        return undefined;
    }
    cycle() { return this.switchView(controlPanelCycleTarget(this.entries(), this.activeType()), {}); }
}

export const controlPanelProps = {
    display: t.object().optional(),
    title: t.string().optional(),
    model: t.string().optional(),
    search: t.object().optional(),
    cogMenu: t.object().optional(),
    pager: t.object().optional(),
    viewSwitcher: t.object().optional(),
    slots: t.object().optional(),
};

/** The single screen container. It composes the control panel (heading, search,
 *  cog/actions slot, pager, view switcher, model-scoped extensions) with the
 *  view content in the default slot. Flags, ranges, entries and extension
 *  admission are decided by the pure module; this component only dispatches. */
export class ControlPanel extends Component {
    static template = "webclient_next.ControlPanel";
    props = useProps(controlPanelProps);

    setup() {
        this.components = controlPanelComponents;
        this.extensionRegistry = registry.category("webclient_next.control_panel_extensions");
        this.state = proxy({ extensions: [], error: "" });
        onWillStart(() => this.loadExtensions());
    }
    display() {
        try { return admitControlPanelDisplay(this.props.display); }
        catch { return admitControlPanelDisplay(null); }
    }
    title() { return this.props.title || ""; }
    model() { return this.props.model || ""; }
    panelClass() {
        const display = this.display();
        return display.layout === "compact" ? "appweb-control-panel is-compact" : "appweb-control-panel";
    }
    searchComponent() { return this.props.search?.Component || this.components.SearchBar; }
    searchProps() { return this.props.search?.props || { record: {}, readonly: true }; }
    cogProps() { return this.props.cogMenu || {}; }
    pagerProps() {
        const raw = this.props.pager || {};
        return {
            pager: raw.pager || raw,
            ...(typeof raw.onUpdate === "function" ? { onUpdate: raw.onUpdate } : {}),
            ...(raw.isEditable !== undefined ? { isEditable: raw.isEditable } : {}),
        };
    }
    switcherProps() { return this.props.viewSwitcher || {}; }
    extensionProps(extension) {
        return { title: this.title(), model: extension.model || this.model() };
    }
    showSearch() { return this.display().showSearch; }
    showButtons() { return this.display().showButtons; }
    showPager() {
        if (!this.display().showPager || !this.props.pager) return false;
        const { offset, limit, total } = this.pagerProps().pager;
        return controlPanelPagerProps(offset, limit, total).total > 0;
    }
    showSwitcher() {
        return this.display().showViewSwitcher
            && controlPanelViewEntries(this.props.viewSwitcher?.entries, this.props.viewSwitcher?.activeType).length > 1;
    }
    async loadExtensions() {
        const entries = typeof this.extensionRegistry.getAll === "function"
            ? this.extensionRegistry.getAll() : [];
        try { this.state.extensions = admitControlPanelExtensions(entries, this.model()); }
        catch (error) { this.state.extensions = []; this.state.error = cogErrorText(error); }
    }
}

export const controlPanelComponents = Object.freeze({
    CogMenu, SearchBar, Pager, ViewSwitcher,
});
