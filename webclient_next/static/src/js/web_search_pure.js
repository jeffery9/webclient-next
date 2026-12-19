/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Statement-free OWL 3 port of the pure search, navigation and dashboard decision logic of the
// WebClient Next webclient. Sources (current HEAD, read-only):
//   search/search-model.ts, search/search-bar.ts, search/search-menu-panel.ts, search/favorites.ts,
//   search-panel.ts, group-by-catalogue.ts, list-group-state.ts, command-palette.ts, dashboard.ts,
//   dashboard-card.ts, dashboard-layout.ts, header-search.ts, pager.ts, navigation.ts,
//   navigation-store.ts, columns.ts, column-choices.ts, action-menus.ts, home-menu.ts,
//   list-data-menu.ts.
// Helpers already ported in web_pure.js (route/menu-search/defaultOperator/orDomains/dateWindows/
// SEARCH_LIMITS/etc.) are imported, never duplicated. No @odoo / @web imports and no DOM access:
// every helper takes its inputs and is replayable in plain Node.

import {
    expressionValue,
    evalExpressionAst,
    jsonValue,
    isTruthy,
} from "./web_forms_pure.js";
import {
    ClientError,
    SEARCH_LIMITS,
    OPERATORS,
    SEARCHABLE_KINDS,
    FAVORITE_PREFIX,
    GROUP_BY_FACET,
    PANEL_MESSAGE,
    defaultOperator,
    orDomains,
    parseRoute,
    routeUrl,
} from "./web_pure.js";

export {
    ClientError,
    SEARCH_LIMITS,
    OPERATORS,
    SEARCHABLE_KINDS,
    FAVORITE_PREFIX,
    GROUP_BY_FACET,
    defaultOperator,
    orDomains,
};

// ---- arch search expressions (filter_domain / filter domains) ---------------------------
/** Names an arch search expression may read (self, uid, context) converted to ExprValue. */
function searchExpressionNames(options = {}) {
    const names = Object.create(null);
    if (options.self !== undefined) names.self = expressionValue(options.self);
    if (options.uid !== undefined) names.uid = expressionValue(options.uid);
    names.context = expressionValue(options.context || {});
    return names;
}

/** Evaluate a search arch filter_domain/domain AST into a plain domain list. */
export function searchExpressionDomain(ast, options = {}) {
    if (!ast) return [];
    const value = jsonValue(evalExpressionAst(ast, { names: searchExpressionNames(options) }));
    if (!Array.isArray(value)) throw new ClientError("validation", "Search domain must evaluate to a list.");
    return value;
}

/** Evaluate a search arch modifier (invisible) AST to a boolean. */
export function searchExpressionTruthy(ast, options = {}) {
    if (!ast) return false;
    return isTruthy(evalExpressionAst(ast, { names: searchExpressionNames(options) }));
}

/** Evaluate a search arch expression AST (filter context, ...) to its plain value. */
export function searchExpressionValue(ast, options = {}) {
    if (!ast) return undefined;
    return jsonValue(evalExpressionAst(ast, { names: searchExpressionNames(options) }));
}

// ---- shared bounds / constants -----------------------------------------------------------
export const GROUPABLE_KINDS = ["boolean", "char", "integer", "selection", "many2one"];
export const GROUP_INTERVALS = [["year", "Year"], ["quarter", "Quarter"], ["month", "Month"], ["week", "Week"], ["day", "Day"]];
export const MAX_FAVORITES = 256;
export const SEARCH_PURE_LIMITS = {
    FACETS: 32,
    VALUES: 32,
    DECLARED: 64,
    PARAM: 2048,
    VALUE: 256,
    GROUP_LEVELS: 6,
    FAVORITES: 256,
    PANEL_VALUES: 256,
    EXPORT_RECORDS: 10_000,
};
const MAX_PARAM = 2048;
const MAX_ITEMS = 32;
const MAX_DECLARED = 64;
const MAX_VALUE = 256;

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const clone = (value) => structuredClone(value);
const byteLength = (text) => new TextEncoder().encode(text).length;
const invalid = (label) => { throw new ClientError("validation", `Invalid ${label}.`); };
const serverInvalid = (what) => { throw new ClientError("server", `Invalid ${what}.`); };

function fieldOf(fields, name) {
    return fields instanceof Map ? fields.get(name) : fields?.[name];
}
function valuesOf(fields) {
    return fields instanceof Map ? fields.values() : Object.values(fields ?? {});
}

// =========================================================================================
// search/favorites.ts + favorites state rules
// =========================================================================================

export function namesFavorite(params) {
    let ids;
    try { ids = JSON.parse(params.get("search_filters") ?? "[]"); } catch { return false; }
    return Array.isArray(ids) && ids.some((id) => typeof id === "string" && id.startsWith(FAVORITE_PREFIX));
}

/** One favorite as `ir.filters` `app_get_favorites` and `create_or_replace` return it. */
export function decodeFavorite(raw) {
    if (!isRecord(raw)) serverInvalid("favorite");
    const { id, name, is_default: isDefault, shared, own, problem } = raw;
    if (
        typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 ||
        typeof name !== "string" || typeof isDefault !== "boolean" ||
        typeof shared !== "boolean" || typeof own !== "boolean"
    ) serverInvalid("favorite");
    const base = { id: String(id), name, isDefault, isShared: shared, isOwn: own, isActive: false };
    if (problem !== undefined) {
        if (typeof problem !== "string") serverInvalid("favorite problem");
        return { ...base, domain: [], groupBy: [], sort: [], problem };
    }
    if (!Array.isArray(raw["domain"])) serverInvalid("favorite domain");
    const strings = (value, what) => {
        if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) serverInvalid(what);
        return [...value];
    };
    return {
        ...base,
        domain: clone(raw["domain"]),
        groupBy: strings(raw["group_by"], "favorite grouping"),
        sort: strings(raw["sort"], "favorite sort"),
    };
}

/** Favorites store backed by the injected `rpc` (same call shape as search/favorites.ts). */
export function favoriteStore(rpc, model, actionId, context) {
    return {
        load: async () => {
            const rows = await rpc.call("ir.filters", "app_get_favorites", { model, action_id: actionId, context });
            if (!Array.isArray(rows) || rows.length > MAX_FAVORITES) serverInvalid("favorite list");
            return rows.map(decodeFavorite);
        },
        save: async (draft) => decodeFavorite(await rpc.call("ir.filters", "create_or_replace", {
            name: draft.name, model, action_id: actionId, domain: draft.domain, group_by: draft.groupBy,
            is_default: draft.isDefault, shared: draft.isShared, context,
        }, { write: true })),
        remove: async (id) => {
            await rpc.call("ir.filters", "unlink", { ids: [Number(id)], context }, { write: true });
        },
    };
}

// =========================================================================================
// search/search-model.ts -- value validation, facets, filters, group-by, favorites
// =========================================================================================

function term(raw, label) {
    if (typeof raw !== "string" || !raw.trim() || raw.length > MAX_VALUE) invalid(label);
    return raw.trim();
}

function items(raw, label) {
    if (!Array.isArray(raw) || raw.length > MAX_ITEMS) invalid(label);
    return raw;
}

function record(raw, keys, label) {
    if (!isRecord(raw)) invalid(label);
    if (Object.keys(raw).some((key) => !keys.includes(key))) invalid(label);
    return raw;
}

/** The bounded typed value of a search field/operator pair (`SearchModel.value`). */
export function validateSearchValue(fields, fieldName, operator, raw) {
    const field = fieldOf(fields, fieldName);
    if (!field) throw new ClientError("validation", `Unknown field '${fieldName}'.`);
    if (!OPERATORS.includes(operator)) throw new ClientError("validation", `Unsupported operator '${operator}'.`);
    if (operator === "ilike" && !["char", "text", "many2one", "one2many", "many2many"].includes(field.kind)) {
        invalid(`operator for ${field.label}`);
    }
    if (operator === "ilike" && field.kind !== "char" && field.kind !== "text") return term(raw, `value for ${field.label}`);
    if (field.kind === "boolean") {
        if (!["=", "!="].includes(operator)) invalid(`operator for ${field.label}`);
        if (raw === true || raw === "true") return true;
        if (raw === false || raw === "false") return false;
        return invalid(`boolean value for ${field.label}`);
    }
    if (["integer", "float", "many2one"].includes(field.kind)) {
        if ((typeof raw !== "number" && typeof raw !== "string") || String(raw).trim() === "" || String(raw).length > MAX_VALUE) {
            invalid(`number for ${field.label}`);
        }
        const numeric = String(raw).trim();
        const pattern = field.kind === "float"
            ? /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
            : /^-?\d+$/;
        if (!pattern.test(numeric)) invalid(`number for ${field.label}`);
        const value = Number(raw);
        if (!Number.isFinite(value)
            || (field.kind !== "float" && !Number.isSafeInteger(value))
            || (field.kind === "many2one" && value <= 0)) invalid(`number for ${field.label}`);
        return value;
    }
    if (!["char", "text", "selection", "date", "datetime"].includes(field.kind)) {
        throw new ClientError("unsupported", `Searching ${field.kind} fields is not supported.`);
    }
    const value = term(raw, `value for ${field.label}`);
    if (field.kind === "selection" && !field.selection?.some(([key]) => key === value)) invalid(`selection for ${field.label}`);
    if (field.kind === "date" || field.kind === "datetime") {
        const pattern = field.kind === "date" ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
        const parsed = new Date(value.replace(" ", "T") + (field.kind === "datetime" ? "Z" : "T00:00:00Z"));
        if (!pattern.test(value) || !Number.isFinite(parsed.getTime())
            || parsed.toISOString().slice(0, field.kind === "date" ? 10 : 19).replace("T", " ") !== value) {
            invalid(`date for ${field.label}`);
        }
    }
    return value;
}

/** Typed selection label -> key; trims the term and bounds its length. */
export function normalizeSearchValue(fields, fieldName, raw) {
    const field = fieldOf(fields, fieldName);
    let trimmed = term(raw, "search value");
    if (field?.kind === "selection" && !field.selection?.some(([key]) => key === trimmed)) {
        trimmed = field.selection?.find(([, label]) => label.toLowerCase() === trimmed.toLowerCase())?.[0] ?? trimmed;
    }
    return trimmed;
}

export function fieldDomainFor(fields, fieldName, values, operator) {
    return orDomains(values.map((value) => [[fieldName, operator, validateSearchValue(fields, fieldName, operator, value)]]));
}

/** list-group-state.ts `decodeListState` (also used by `search_groupby`). */
export function encodePath(path) {
    const bytes = new TextEncoder().encode(JSON.stringify(path));
    if (bytes.length > 32768) invalid("grouping state");
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodePath(encoded) {
    if (typeof encoded !== "string" || !/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length > 43692) invalid("grouping state");
    let value;
    try {
        value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(
            Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
        ));
    } catch { invalid("grouping state"); }
    if (!Array.isArray(value) || !value.length || value.length > 32) invalid("grouping state");
    for (const part of value) {
        if (!Array.isArray(part) || part.length !== 2 || typeof part[0] !== "string"
            || !/^[a-z_][a-z0-9_]*(?::(?:day|week|month|quarter|year))?$/.test(part[0])
            || !(typeof part[1] === "string" || typeof part[1] === "boolean"
                || typeof part[1] === "number" && Number.isSafeInteger(part[1]))) invalid("grouping state");
    }
    if (encodePath(value) !== encoded) invalid("grouping state");
    return value;
}

const GROUP_SPEC = /^[a-z_][a-z0-9_]*(?::(?:day|week|month|quarter|year))?$/;
const natural = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function decodeListState(raw) {
    const bad = () => invalid("grouping state");
    const rawKeys = isRecord(raw) && Object.hasOwn(raw, "limit")
        ? ["v", "by", "offset", "order", "open", "limit"]
        : ["v", "by", "offset", "order", "open"];
    const obj = (value, keys) => {
        if (!isRecord(value) || Object.keys(value).length !== keys.length
            || Object.keys(value).some((key) => !keys.includes(key))) return bad();
        return value;
    };
    const value = Array.isArray(raw)
        ? { v: 1, by: raw, offset: 0, order: "", open: [] }
        : obj(raw, rawKeys);
    const { by, open, order } = value;
    if (value["v"] !== 1 || !Array.isArray(by) || by.length > 32 || !by.every((spec) => typeof spec === "string" && GROUP_SPEC.test(spec))
        || new Set(by).size !== by.length || !natural(value["offset"]) || typeof order !== "string" || order.length > 256
        || order !== "" && !/^[a-z_][a-z0-9_]* (asc|desc)$/.test(order)
        || !Array.isArray(open) || open.length > 32) bad();
    const seen = new Set();
    const opened = open.map((entry) => {
        const item = obj(entry, ["path", "offset"]);
        const path = item["path"];
        if (typeof path !== "string" || !natural(item["offset"]) || seen.has(path)) bad();
        const parts = decodePath(path);
        if (parts.length > by.length || parts.some(([field], index) => field !== by[index])) bad();
        seen.add(path);
        return { path, offset: item["offset"] };
    });
    const limit = value["limit"];
    if (limit !== undefined && (!natural(limit) || limit === 0)) bad();
    const result = {
        v: 1, by: [...by], offset: value["offset"], order, open: opened,
        ...(typeof limit === "number" ? { limit } : {}),
    };
    if (byteLength(JSON.stringify(result)) > 2048) bad();
    return result;
}

/** Bounded pure state of the SearchModel facets/filters/group-by/favorites slice. */
export class SearchState {
    constructor(options) {
        this.fields = options.fields;
        this.model = options.model ?? "";
        this.initialDomain = options.initialDomain ?? [];
        this.facets = [];
        this.filters = [];
        this.declaredFilters = [];
        this.skippedFilters = [];
        this.sequence = 0;
        this.keepEmpty = false;
        this.groupByOpts = options.groupBy;
        this.multipleGroupBy = options.groupBy?.multiple === true;
        this.maxGroupLevels = options.groupBy?.maxLevels ?? 6;
        this.catalogue = undefined;
        this.favorites = undefined;
        this.favoriteStore = options.favoriteStore;
        this.favoriteStoreDeclared = false;
        this.listState = undefined;
        this.recordNames = new Map();
        this.now = options.now;
        this.addDeclaredFilters(options.filters ?? [], options.skippedFilters ?? []);
        if (fieldOf(this.fields, "active")?.kind === "boolean") {
            this.filters.push(
                { id: "filter_active", description: "Active", domain: [["active", "=", true]], isActive: false, groupNumber: 1 },
                { id: "filter_archived", description: "Archived", domain: [["active", "=", false]], isActive: false, groupNumber: 1 },
            );
        }
        let groupNumber = 2;
        for (const field of valuesOf(this.fields)) {
            if (field.kind !== "date" && field.kind !== "datetime") continue;
            this.filters.push({
                id: `filter_date_${field.name}`, fieldName: field.name, description: field.label,
                domain: [], isActive: false, groupNumber: groupNumber++, type: "dateFilter",
                dateOptions: [["month", "This Month"], ["quarter", "This Quarter"], ["year", "This Year"], ["last_year", "Last Year"]]
                    .map(([period, label]) => ({ id: `date_${field.name}_${period}`, label, domain: [], isActive: false })),
            });
        }
        this.refreshDates();
    }

    refreshDates(now = this.now ?? new Date()) {
        const year = now.getFullYear(), month = now.getMonth(), quarter = Math.floor(month / 3) * 3;
        const bounds = [[year, month, year, month + 1], [year, quarter, year, quarter + 3], [year, 0, year + 1, 0], [year - 1, 0, year, 0]];
        for (const filter of this.filters) {
            if (!filter.dateOptions || !filter.fieldName) continue;
            const field = fieldOf(this.fields, filter.fieldName);
            const format = (y, m) => {
                const date = new Date(y, m, 1);
                const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
                return field.kind === "datetime" ? day + " 00:00:00" : day;
            };
            filter.dateOptions.forEach((option, index) => {
                const b = bounds[index];
                option.domain = [[field.name, ">=", format(b[0], b[1])], [field.name, "<", format(b[2], b[3])]];
                const facet = this.facets.find((f) => f.filterId === filter.id && f.optionId === option.id);
                if (facet) facet.domain = option.domain;
            });
        }
    }

    addDeclaredFilters(filters, skipped = []) {
        if (this.declaredFilters.length + filters.length > MAX_DECLARED
            || filters.some((f) => this.filters.some((old) => old.id === f.id))
            || new Set(filters.map((f) => f.id)).size !== filters.length) invalid("Duplicate or excessive declared filters.");
        this.declaredFilters.push(...clone(filters));
        this.filters.push(...clone(filters));
        this.skippedFilters.push(...clone(skipped));
    }

    getSkippedFilters() { return clone(this.skippedFilters); }
    getFacets() { return clone(this.facets); }
    getFilters() { this.refreshDates(); return clone(this.filters); }
    keepEmptySearch() { this.keepEmpty = true; }
    hasGroupBy() { return this.groupByOpts !== undefined; }
    hasGroupByIntervals() { return this.multipleGroupBy; }
    groupByReady() { return this.catalogue !== undefined; }

    checkCapacity() {
        if (this.facets.length >= MAX_ITEMS) invalid("search: at most 32 facets");
    }

    addFieldFacet(fieldName, value, operator = defaultOperator(fieldOf(this.fields, fieldName)), display) {
        this.pushFieldValue(fieldName, value, operator, display);
    }

    pushFieldValue(fieldName, value, operator, display) {
        const field = fieldOf(this.fields, fieldName);
        const trimmed = normalizeSearchValue(this.fields, fieldName, value);
        if (display !== undefined && field?.kind === "many2one" && operator === "=") {
            this.recordNames.set(`${fieldName}:${trimmed}`, display);
        }
        validateSearchValue(this.fields, fieldName, operator, trimmed);
        const existing = this.facets.find((f) => f.type === "field" && f.fieldName === fieldName && f.operator === operator);
        if (existing) {
            if (existing.values.includes(trimmed)) return;
            if (existing.values.length >= MAX_ITEMS) invalid("search values: at most 32");
            const values = [...existing.values, trimmed];
            existing.domain = fieldDomainFor(this.fields, fieldName, values, operator);
            existing.values = values;
        } else {
            this.checkCapacity();
            this.facets.push({
                id: `field_${++this.sequence}`, type: "field", title: this.fieldLabel(fieldName),
                values: [trimmed], separator: "or", fieldName, operator,
                domain: fieldDomainFor(this.fields, fieldName, [trimmed], operator),
            });
        }
    }

    fieldLabel(name) {
        return fieldOf(this.fields, name)?.label || name;
    }

    valueLabel(fieldName, operator, value) {
        const field = fieldOf(this.fields, fieldName);
        if (field?.kind === "selection") return field.selection?.find(([key]) => key === value)?.[1] ?? value;
        if (field?.kind === "many2one" && operator === "=") return this.recordNames.get(`${fieldName}:${value}`) ?? `#${value}`;
        return value;
    }

    moveFieldFacet(id, oldValue, fieldName, value) {
        const facet = this.facets.find((f) => f.id === id);
        if (!facet || facet.type !== "field" || !facet.fieldName || !facet.operator || !facet.values.includes(oldValue)) {
            return invalid("field facet");
        }
        const typedInteger = facet.operator === "=" && fieldOf(this.fields, facet.fieldName)?.kind === "integer";
        if (facet.operator !== "ilike" && !typedInteger) {
            throw new ClientError("validation", `A chosen ${facet.title} cannot move to another field. Remove it and search again.`);
        }
        const kept = facet.values.filter((item) => item !== oldValue);
        if (kept.length) {
            facet.values = kept;
            facet.domain = fieldDomainFor(this.fields, facet.fieldName, kept, facet.operator);
        } else {
            this.facets = this.facets.filter((f) => f.id !== id);
        }
        this.pushFieldValue(fieldName, value, defaultOperator(fieldOf(this.fields, fieldName)));
    }

    editFieldFacet(id, value) {
        const facet = this.facets.find((f) => f.id === id);
        if (!facet || facet.type !== "field" || !facet.fieldName || !facet.operator) return invalid("field facet");
        if (!value.trim()) { this.removeFacet(id); return; }
        const values = [term(value, "search value")];
        facet.domain = fieldDomainFor(this.fields, facet.fieldName, values, facet.operator);
        facet.values = values;
    }

    removeFacet(id) {
        const facet = this.facets.find((f) => f.id === id);
        if (!facet) return;
        this.facets = this.facets.filter((f) => f.id !== id);
        const filter = this.filters.find((f) => f.id === facet.filterId);
        if (filter) {
            if (facet.optionId) {
                const option = filter.dateOptions?.find((o) => o.id === facet.optionId);
                if (option) option.isActive = false;
                filter.isActive = !!filter.dateOptions?.some((o) => o.isActive);
            } else filter.isActive = false;
            if (filter.custom) this.filters = this.filters.filter((f) => f !== filter);
        }
    }

    removeLastFacet() {
        const last = this.facets.at(-1);
        if (!last) return null;
        this.removeFacet(last.id);
        return clone(last);
    }

    toggleFilter(id) {
        const filter = this.filters.find((f) => f.id === id);
        if (!filter || filter.dateOptions) return invalid("filter");
        if (filter.isActive) { this.removeFacet(id); return; }
        this.checkCapacity();
        filter.isActive = true;
        this.facets.push({
            id, filterId: id, type: "filter", title: filter.description,
            values: [filter.description], separator: "or", domain: filter.domain,
        });
    }

    toggleDateOption(filterId, optionId) {
        this.refreshDates();
        const filter = this.filters.find((f) => f.id === filterId);
        const option = filter?.dateOptions?.find((o) => o.id === optionId);
        if (!filter || !option) return invalid("date option");
        const id = `${filterId}:${optionId}`;
        if (option.isActive) { this.removeFacet(id); return; }
        this.checkCapacity();
        option.isActive = true;
        filter.isActive = true;
        this.facets.push({
            id, filterId, optionId, type: "filter", title: `${filter.description}: ${option.label}`,
            values: [option.label], separator: "or", domain: option.domain,
        });
    }

    addCustomFilter(fieldName, operator, raw) {
        const value = validateSearchValue(this.fields, fieldName, operator, raw);
        this.checkCapacity();
        const id = `custom_${++this.sequence}`;
        const description = `${fieldOf(this.fields, fieldName).label} ${operator} "${String(value)}"`;
        const domain = [[fieldName, operator, value]];
        this.filters.push({ id, description, domain, isActive: true, custom: { field: fieldName, operator, value } });
        this.facets.push({ id, filterId: id, type: "filter", title: description, values: [description], separator: "or", domain });
    }

    getDomain() { return [...clone(this.initialDomain), ...this.facetDomain()]; }

    facetDomain() {
        this.refreshDates();
        const domain = [];
        const groups = new Map();
        for (const facet of this.facets) {
            if (!facet.domain?.length) continue;
            const filter = this.filters.find((f) => f.id === facet.filterId);
            if (!filter) domain.push(...facet.domain);
            else {
                const key = filter.groupNumber ?? filter.id;
                const group = groups.get(key) ?? [];
                group.push(facet.domain);
                groups.set(key, group);
            }
        }
        for (const group of groups.values()) domain.push(...orDomains(group));
        return clone(domain);
    }

    clearAll() {
        this.listState = undefined;
        this.facets = [];
        this.filters = this.filters.filter((f) => !f.custom);
        for (const filter of this.filters) {
            filter.isActive = false;
            for (const option of filter.dateOptions ?? []) option.isActive = false;
        }
    }

    // ---- group by ------------------------------------------------------------------------
    groupingUnavailable() {
        throw new ClientError("unsupported", "Grouped lists are not available yet.");
    }

    setCatalogue(catalogue) {
        const names = new Set(catalogue.fields.map((field) => field.name));
        if (catalogue.items.some((item) => !names.has(item.fieldName))) invalid("group by catalogue");
        this.catalogue = clone(catalogue);
    }

    getGroupableFields() { return clone(this.catalogue?.fields ?? []); }
    getSkippedGroupBys() { return clone(this.catalogue?.skipped ?? []); }
    activeGroupBy() { return this.facets.find((f) => f.type === "groupBy"); }

    getGroupBys() {
        const active = this.activeGroupBy(), ids = active?.groupByIds ?? [];
        const result = (this.catalogue?.items ?? []).map((item) => ({ ...item, isActive: ids.includes(item.id) }));
        ids.forEach((id, index) => {
            if (id.startsWith("custom:")) {
                result.push({
                    id, description: active.values[index], fieldName: active.groupByFields[index],
                    isActive: true, custom: true,
                });
            }
        });
        return result;
    }

    activateGroupBy(id, spec, label) {
        const active = this.activeGroupBy();
        if (active?.groupByFields?.includes(spec)) return;
        this.listState = undefined;
        if (!active) {
            this.checkCapacity();
            this.facets.push({
                id: GROUP_BY_FACET, type: "groupBy", title: "Group By", values: [label], separator: ">",
                groupByField: spec, groupById: id, groupByFields: [spec], groupByIds: [id],
            });
        } else {
            if (!this.multipleGroupBy) {
                throw new ClientError("unsupported", "Grouping by more than one field (nested groups) is not available yet. Remove the current grouping first.");
            }
            if (active.groupByIds.length >= this.maxGroupLevels) invalid(`group by: at most ${this.maxGroupLevels} fields`);
            active.groupByIds.push(id);
            active.groupByFields.push(spec);
            active.values.push(label);
        }
    }

    toggleGroupBy(id) {
        if (!this.groupByOpts) return this.groupingUnavailable();
        const active = this.activeGroupBy(), at = active?.groupByIds?.indexOf(id) ?? -1;
        if (active && at >= 0) {
            this.listState = undefined;
            if (active.groupByIds.length === 1) { this.removeFacet(active.id); return; }
            for (const list of [active.groupByIds, active.groupByFields, active.values]) list.splice(at, 1);
            active.groupById = active.groupByIds[0];
            active.groupByField = active.groupByFields[0];
            return;
        }
        const item = this.catalogue?.items.find((candidate) => candidate.id === id);
        if (!item) return invalid("group by item");
        this.activateGroupBy(item.id, item.interval ? `${item.fieldName}:${item.interval}` : item.fieldName, item.description);
    }

    addCustomGroupBy(spec) {
        if (!this.groupByOpts) return this.groupingUnavailable();
        const [fieldName, interval, ...rest] = spec.split(":");
        const field = this.catalogue?.fields.find((candidate) => candidate.name === fieldName);
        const intervalLabel = GROUP_INTERVALS.find(([key]) => key === interval)?.[1];
        const dated = field?.kind === "date" || field?.kind === "datetime";
        if (!field || rest.length || (this.groupByOpts.persist && dated && interval === undefined)
            || (interval !== undefined && !(this.multipleGroupBy && dated && intervalLabel))) return invalid("group by field");
        if (this.activeGroupBy()?.groupByIds?.includes(`custom:${spec}`)) return;
        this.activateGroupBy(`custom:${spec}`, spec, intervalLabel ? `${field.label}: ${intervalLabel}` : field.label);
    }

    getGroupBy() {
        return [...(this.activeGroupBy()?.groupByFields
            ?? this.facets.find((facet) => facet.type === "favorite" && facet.groupByFields?.length)?.groupByFields
            ?? [])];
    }

    getGroupableField(name) {
        const found = this.catalogue?.fields.find((field) => field.name === name);
        return found ? clone(found) : undefined;
    }

    getGroupAggregates() { return clone(this.catalogue?.aggregates ?? []); }

    clearListState() { this.listState = undefined; }
    getListState() { return this.listState ? clone(this.listState) : undefined; }
    setListState(state) { this.listState = decodeListState(state); }

    // ---- favorites -----------------------------------------------------------------------
    setFavorites(items) {
        this.favorites = clone(items).map((item) => ({ ...item, isActive: false }));
    }

    setFavoritesDeclared(declared) { this.favoriteStoreDeclared = declared; }
    declareFavorites(store) {
        if (this.favoriteStore) throw new ClientError("validation", "The favorites of this list are already declared.");
        this.favoriteStore = store;
    }
    hasFavorites() { return Boolean(this.favoriteStore) || this.favoriteStoreDeclared || this.favorites !== undefined; }
    favoritesReady() { return this.favorites !== undefined; }
    /** Read the favorites once; a failure is returned to the caller and the next call tries again. */
    async loadFavorites() {
        const store = this.favoriteStore;
        if (!store) return this.unsupportedFavorites();
        if (this.favorites) return;
        const items = await store.load();
        if (!Array.isArray(items) || items.length > MAX_FAVORITES) serverInvalid("favorite list");
        this.favorites = clone(items).map((item) => ({ ...item, isActive: false }));
    }
    unsupportedFavorites() {
        throw new ClientError("unsupported", "Saved favorites are not available for this list.");
    }

    getFavorites() {
        const active = new Set(this.facets.flatMap((facet) => facet.favoriteId === undefined ? [] : [facet.favoriteId]));
        return (this.favorites ?? []).map((item) => ({ ...clone(item), isActive: active.has(item.id) }));
    }

    defaultFavorite() {
        const defaults = (this.favorites ?? []).filter((item) => item.isDefault && item.isOwn);
        if (defaults.length > 1) {
            throw new ClientError("validation",
                `Several of your favorites are marked as the default (${defaults.map((item) => item.name).join(", ")}); none was applied. Save one of them as the default again.`);
        }
        return defaults[0] && clone(defaults[0]);
    }

    requireFavorite(id) {
        const found = this.favorites?.find((item) => item.id === id);
        if (!found) return invalid("favorite");
        if (found.problem) {
            throw new ClientError("unsupported", `The favorite “${found.name}” cannot be applied: ${found.problem}.`);
        }
        return found;
    }

    addFavoriteFacet(item) {
        if (this.facets.some((facet) => facet.favoriteId === item.id)) return;
        this.checkCapacity();
        this.listState = undefined;
        this.facets.push({
            id: `${FAVORITE_PREFIX}${item.id}`, type: "favorite", title: "Favorite", values: [item.name],
            separator: "or", domain: clone(item.domain), favoriteId: item.id,
            ...(item.groupBy?.length ? { groupByFields: [...item.groupBy] } : {}),
        });
    }

    toggleFavorite(id) {
        if (!this.favoriteStore && !this.favoriteStoreDeclared && this.favorites === undefined) {
            return this.unsupportedFavorites();
        }
        const facet = this.facets.find((candidate) => candidate.favoriteId === id);
        if (facet) { this.removeFacet(facet.id); return; }
        const item = this.requireFavorite(id);
        this.facets = [];
        this.filters = this.filters.filter((f) => !f.custom);
        for (const filter of this.filters) {
            filter.isActive = false;
            for (const option of filter.dateOptions ?? []) option.isActive = false;
        }
        this.addFavoriteFacet(item);
    }

    /** Save the current search (its facets' domain and grouping) as a favorite, then show the search as that favorite. */
    async saveFavorite(name, isDefault, isShared) {
        const store = this.favoriteStore;
        if (!store) return this.unsupportedFavorites();
        const saved = await store.save({
            name, domain: this.facetDomain(), groupBy: this.getGroupBy(), isDefault, isShared,
        });
        const others = (this.favorites ?? []).filter((item) => item.id !== saved.id)
            .map((item) => saved.isDefault && item.isOwn ? { ...item, isDefault: false } : item);
        this.favorites = [...others, { ...saved, isActive: false }];
        this.facets = [];
        this.filters = this.filters.filter((f) => !f.custom);
        for (const filter of this.filters) {
            filter.isActive = false;
            for (const option of filter.dateOptions ?? []) option.isActive = false;
        }
        this.addFavoriteFacet(saved);
        return clone(saved);
    }

    /** Delete one of the caller's own favorites; its facet leaves the search. */
    async deleteFavorite(id) {
        const store = this.favoriteStore;
        if (!store) return this.unsupportedFavorites();
        const item = this.favorites?.find((candidate) => candidate.id === id);
        if (!item?.isOwn) return invalid("favorite to delete");
        await store.remove(id);
        this.favorites = this.favorites.filter((candidate) => candidate.id !== id);
        const facet = this.facets.find((candidate) => candidate.favoriteId === id);
        if (facet) this.removeFacet(facet.id);
    }

    // ---- URL serialization ---------------------------------------------------------------
    serializeToUrlParams(params) {
        const fields = this.facets.filter((f) => f.type === "field")
            .map((f) => ({ field: f.fieldName, values: f.values, operator: f.operator }));
        const filters = this.facets.filter((f) => f.type === "filter" || f.type === "favorite").map((f) => {
            if (f.type === "favorite") return `${FAVORITE_PREFIX}${f.favoriteId}`;
            const filter = this.filters.find((item) => item.id === f.filterId);
            return filter.custom ?? (f.optionId ? `${f.filterId}:${f.optionId}` : f.filterId);
        });
        const entries = [["search_facets", fields], ["search_filters", filters]];
        const encoded = entries.map(([key, value]) => [key, value.length || this.keepEmpty && key === "search_filters" ? JSON.stringify(value) : ""]);
        for (const [key, value] of encoded) if (value.length > MAX_PARAM) invalid(`${key}: exceeds 2048 characters`);
        for (const [key, value] of encoded) {
            if (value) params.set(key, value); else params.delete(key);
        }
        const grouping = [...this.activeGroupBy()?.groupByFields ?? []];
        if (this.groupByOpts?.persist && grouping.length) {
            const state = this.listState ? { ...this.listState, by: grouping } : grouping;
            const value = JSON.stringify(state);
            if (value.length > MAX_PARAM) invalid("search_groupby: exceeds 2048 characters");
            params.set("search_groupby", value);
        } else params.delete("search_groupby");
        params.delete("search");
    }

    loadFromUrlParams(params) {
        const keys = ["search_facets", "search_filters", "search_groupby"];
        if (!keys.some((key) => params.has(key))) return false;
        const staging = new SearchState({
            model: this.model, fields: this.fields, initialDomain: this.initialDomain,
            filters: this.declaredFilters, groupBy: this.groupByOpts, now: this.now,
        });
        staging.catalogue = this.catalogue;
        staging.favoriteStoreDeclared = this.favoriteStoreDeclared;
        staging.favoriteStore = this.favoriteStore;
        staging.favorites = this.favorites;
        for (const key of keys) {
            const raw = params.get(key);
            if (raw === null) continue;
            if (params.getAll(key).length !== 1 || !raw || raw.length > MAX_PARAM) invalid(key);
            let data;
            try { data = JSON.parse(raw); } catch { return invalid(key); }
            try {
                if (key === "search_groupby") {
                    if (!this.groupByOpts?.persist) {
                        if (!Array.isArray(data) || data.length) {
                            throw new ClientError("unsupported", "Restoring a grouping from the address is not available yet.");
                        }
                        continue;
                    }
                    const state = decodeListState(data);
                    for (const spec of state.by) {
                        const declared = this.catalogue?.items.find((item) =>
                            (item.interval ? `${item.fieldName}:${item.interval}` : item.fieldName) === spec);
                        if (declared) staging.toggleGroupBy(declared.id);
                        else staging.addCustomGroupBy(spec);
                    }
                    staging.listState = state;
                    continue;
                }
                const values = items(data, key);
                const seen = new Set();
                for (const item of values) {
                    const identity = JSON.stringify(item);
                    if (seen.has(identity)) invalid(key);
                    seen.add(identity);
                    if (key === "search_facets") {
                        const entry = record(item, ["field", "values", "operator"], key);
                        const field = term(entry["field"], key);
                        const operator = entry["operator"] === undefined ? "ilike" : term(entry["operator"], key);
                        const terms = items(entry["values"], key);
                        if (!terms.length || new Set(terms).size !== terms.length) invalid(key);
                        for (const value of terms) staging.addFieldFacet(field, term(value, key), operator);
                    } else if (typeof item === "string" && item.startsWith(FAVORITE_PREFIX)) {
                        staging.addFavoriteFacet(staging.requireFavorite(item.slice(FAVORITE_PREFIX.length)));
                    } else if (typeof item === "string") {
                        const parts = item.split(":");
                        if (parts.length === 1) staging.toggleFilter(item);
                        else if (parts.length === 2) staging.toggleDateOption(parts[0], parts[1]);
                        else invalid(key);
                    } else {
                        const entry = record(item, ["field", "operator", "value"], key);
                        staging.addCustomFilter(term(entry["field"], key), term(entry["operator"], key), entry["value"]);
                    }
                }
            } catch (error) {
                if (error instanceof ClientError && (error.code === "unsupported" || error.kind === "unsupported")) throw error;
                if (error instanceof ClientError) return invalid(key);
                throw error;
            }
        }
        this.facets = staging.facets;
        this.filters = staging.filters;
        this.sequence = staging.sequence;
        this.listState = staging.listState;
        return true;
    }
}

// =========================================================================================
// search/search-bar.ts / header-search.ts / search-menu-panel.ts rules
// =========================================================================================

/** `typeIntoMenuSearch` admission: the first printable key is forwarded only outside editors. */
export function forwardableMenuSearchKey(event) {
    if (!event) return false;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey) return false;
    if (event.key === " " || [...String(event.key ?? "")].length !== 1) return false;
    if (event.inputDisabled) return false;
    if (event.focusedInEditable) return false;
    if (typeof event.maxLength === "number" && event.maxLength >= 0 && event.inputLength + 1 > event.maxLength) return false;
    return true;
}

/** Header search ArrowDown/ArrowUp wrap (including "no row" -1). */
export function menuSearchNextIndex(key, active, length) {
    if (!length || (key !== "ArrowDown" && key !== "ArrowUp")) return null;
    if (key === "ArrowDown") return active < 0 ? 0 : (active + 1) % length;
    return active < 0 ? length - 1 : (active - 1 + length) % length;
}

/** Enter with no active row selects the only result when there is exactly one. */
export function menuSearchEnterIndex(active, shownLength) {
    if (active >= 0 && active < shownLength) return active;
    return shownLength === 1 ? 0 : -1;
}

/** Number of results to render for a batch request bounded by the available set. */
export function menuSearchAppendLimit(current, shownLength, requested) {
    return Math.max(current, Math.min(requested, shownLength));
}

/** Whether a typed autocomplete row may be selected (the empty "no matching records" row may not). */
export function selectableAutocompleteItem(item) {
    return !(item?.isChild && item.searchTerm === "");
}

/** Search-bar `submitTyped` target field rule: picked field, else name/display_name, else first searchable. */
export function searchSubmitTargetField(fieldValue, fields, searchableFields) {
    if (fieldValue && fieldOf(fields, fieldValue)) return fieldValue;
    const target = searchableFields.find((field) => field.name === "name" || field.name === "display_name") || searchableFields[0];
    return target ? target.name : "name";
}

/** Search-bar facet chip text per facet type (without DOM escaping). */
export function searchFacetChipText(state, facet) {
    if (facet.type === "field") {
        const values = facet.values.map((value) => `"${state.valueLabel(facet.fieldName, facet.operator ?? "ilike", value)}"`);
        return `${facet.title}: ${values.join(` ${facet.separator} `)}`;
    }
    if (facet.type === "groupBy") return `Group by ${facet.values.join(` ${facet.separator} `)}`;
    return facet.values.join(` ${facet.separator} `);
}

/** Search-menu-panel custom operator labels. */
export const SEARCH_MENU_OPERATORS = [
    ["contains", "ilike"], ["is equal to", "="], ["is not equal to", "!="],
    ["greater than", ">"], ["less than", "<"], ["greater or equal", ">="], ["less or equal", "<="],
];

export function skippedFiltersNote(skipped) {
    return skipped.length ? `Not offered here: ${skipped.map((item) => `${item.description} (${item.reason})`).join("; ")}.` : "";
}

// =========================================================================================
// search-panel.ts pure parsing / selection / domain rules
// =========================================================================================

const parseEntryId = (raw) => typeof raw === "number" && Number.isSafeInteger(raw) ? raw
    : typeof raw === "string" && raw.length > 0 ? raw : null;

const parseParentId = (raw) => {
    if (raw === false || raw === null || raw === undefined) return false;
    if (Array.isArray(raw) && raw.length >= 1) return parseEntryId(raw[0]) ?? false;
    return parseEntryId(raw) ?? false;
};

/** `parseRangeValues` of search-panel.ts (category and multi-range answers). */
export function parseSearchPanelRange(raw) {
    if (!isRecord(raw)) throw new ClientError("server", "Invalid search panel range.");
    if (typeof raw["error_msg"] === "string" && raw["error_msg"]) {
        return { parentField: false, values: [], error: raw["error_msg"] };
    }
    const parentField = typeof raw["parent_field"] === "string" && raw["parent_field"] ? raw["parent_field"] : false;
    const rows = raw["values"];
    if (!Array.isArray(rows)) throw new ClientError("server", "Invalid search panel values.");
    const values = [];
    for (const row of rows) {
        if (!isRecord(row)) throw new ClientError("server", "Invalid search panel value.");
        const id = parseEntryId(row["id"]);
        if (id === null) continue;
        const count = typeof row["__count"] === "number" ? row["__count"] : undefined;
        const parentId = parentField ? parseParentId(row[parentField]) : false;
        const groupId = row["group_id"] !== undefined ? parseParentId(row["group_id"]) : undefined;
        const groupName = typeof row["group_name"] === "string" ? row["group_name"] : undefined;
        values.push({
            id,
            label: (typeof row["display_name"] === "string" ? row["display_name"] : "") || String(id),
            ...(count !== undefined ? { count } : {}),
            ...(parentField ? { parentId } : {}),
            ...(groupId !== undefined ? { groupId } : {}),
            ...(groupName !== undefined ? { groupName } : {}),
        });
    }
    return { parentField, values };
}

/** Validate/apply an address `search_panel` selection against the panel sections. */
export function decodeSearchPanelSelection(selection, sections) {
    const activeCategories = new Map();
    const activeFilters = new Map();
    const refused = () => { throw new ClientError("validation", "Invalid navigation parameter: search_panel."); };
    let data;
    try { data = typeof selection === "string" ? JSON.parse(selection) : selection; } catch { return refused(); }
    if (!isRecord(data)) return refused();
    for (const [key, values] of Object.entries(data)) {
        if (!Array.isArray(values)) return refused();
        const section = sections.find((candidate) => candidate.id === Number(key));
        if (!section || (section.kind === "category" && values.length > 1)
            || values.some((value) => typeof value !== (section.field.kind === "selection" ? "string" : "number"))) refused();
        if (!values.length) continue;
        if (section.kind === "category") activeCategories.set(section.id, values[0]);
        else activeFilters.set(section.id, new Set(values));
    }
    return { activeCategories, activeFilters };
}

export function encodeSearchPanelSelection(activeCategories, activeFilters) {
    const kept = {};
    for (const [id, value] of activeCategories) kept[id] = [value];
    for (const [id, values] of activeFilters) if (values.size) kept[id] = [...values];
    return JSON.stringify(kept);
}

export function searchPanelCategoryDomain(sections, activeCategories, excludeId) {
    const domain = [];
    for (const section of sections) {
        if (section.kind !== "category" || section.id === excludeId) continue;
        const selected = activeCategories.get(section.id);
        if (selected === undefined) continue;
        const op = section.hierarchize && section.field.kind === "many2one" ? "child_of" : "=";
        domain.push([section.field.name, op, selected]);
    }
    return domain;
}

export function searchPanelFilterDomain(sections, activeFilters, excludeId) {
    const domain = [];
    for (const section of sections) {
        if (section.kind !== "filter" || section.id === excludeId) continue;
        const selected = activeFilters.get(section.id);
        if (!selected || selected.size === 0) continue;
        domain.push([section.field.name, "in", [...selected]]);
    }
    return domain;
}

export function searchPanelDomain(sections, activeCategories, activeFilters) {
    return [
        ...searchPanelCategoryDomain(sections, activeCategories),
        ...searchPanelFilterDomain(sections, activeFilters),
    ];
}

// ---- panel-metadata.ts + panel-recovery.ts ----------------------------------------------
export const unavailablePanelMessage = "Search panel categories and filters are not available here.";
export const UNAVAILABLE_PANEL_MESSAGE = unavailablePanelMessage;

/** A section panel from a newer renderer generation; the page reloads once (panel-recovery.ts). */
export class PanelCompatibilityError extends ClientError {
    constructor() {
        super("unsupported", PANEL_MESSAGE);
        this.name = "PanelCompatibilityError";
    }
}

const PANEL_OPERATORS = new Set([
    "=", "!=", "<", "<=", ">", ">=", "=?", "=like", "=ilike", "like", "not like",
    "ilike", "not ilike", "in", "not in", "child_of", "parent_of",
]);
const PANEL_PATH = /^[A-Za-z_][A-Za-z0-9_$]{0,62}(?:\.[A-Za-z_][A-Za-z0-9_$]{0,62})*$/;
const PANEL_VIEW_KEY = /^[a-z][a-z0-9_]{0,63}(?:\.[a-z][a-z0-9_]{0,63})?$/;
const PANEL_ICON = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

function panelBad(id, reason) {
    throw new ClientError("server", `Invalid search panel section ${id} ${reason}.`);
}
function panelObject(raw, id, label = "object") {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) panelBad(id, label);
    return raw;
}
function panelClosed(raw, keys, id) {
    const actual = Object.keys(raw);
    if (actual.length !== keys.length || keys.some((key) => !Object.hasOwn(raw, key)) || actual.some((key) => !keys.includes(key))) {
        panelBad(id, "members");
    }
}
function panelList(raw, id) {
    if (!Array.isArray(raw)) panelBad(id, "array");
    return raw;
}
function panelNumber(raw, id, kind) {
    if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) panelBad(id, kind);
    return raw;
}
function panelFlag(raw, id) {
    if (typeof raw !== "boolean") panelBad(id, "boolean");
    return raw;
}
function panelText(raw, max, id, kind) {
    if (typeof raw !== "string") panelBad(id, kind);
    if (raw.length > max || byteLength(raw) > max) {
        throw new ClientError("server", `Search panel section ${id} exceeds ${kind} byte limit.`);
    }
    if (!raw.trim()) panelBad(id, kind);
    return raw;
}
function panelSelectionKey(raw, id) {
    if (typeof raw !== "string" || raw.length === 0) panelBad(id, "selection key");
    if (raw.length > 256 || byteLength(raw) > 256) {
        throw new ClientError("server", `Search panel section ${id} exceeds selection key byte limit.`);
    }
    return raw;
}
function panelFieldHandle(raw, model, id) {
    const source = panelObject(raw, id);
    panelClosed(source, ["model", "name"], id);
    const name = panelText(source["name"], 4096, id, "field path");
    if (source["model"] !== model || !PANEL_PATH.test(name)) panelBad(id, "field scope");
    return { model, name };
}
/** Independent closed domain grammar admission; never evaluates the domain or category variables. */
function panelDomainDependencies(ast, id) {
    const dependencies = new Set();
    const nodes = ast && Array.isArray(ast.nodes) ? ast.nodes : [];
    const node = (index) => {
        const value = nodes[index];
        if (!value) panelBad(id, "domain tree");
        return value;
    };
    const stringAt = (index) => {
        const value = node(index);
        return value.kind === "literal" && value.value && value.value.kind === "str" ? value.value.value : undefined;
    };
    const numeric = (index) => {
        const value = node(index);
        return value.kind === "literal" && value.value && (value.value.kind === "int" || value.value.kind === "float");
    };
    const rhs = (index, depth) => {
        if (depth > 100) panelBad(id, "domain depth");
        const value = node(index);
        if (value.kind === "name") { dependencies.add(value.name); return; }
        if (value.kind === "literal") {
            if (value.value.kind === "bytes") panelBad(id, "domain literal");
            if (value.value.kind === "float") {
                let bits;
                try { bits = BigInt(`0x${value.value.value}`); } catch { panelBad(id, "domain finite literal"); }
                if (((bits >> 52n) & 0x7ffn) === 0x7ffn) panelBad(id, "domain finite literal");
            }
            return;
        }
        if (value.kind === "list" || value.kind === "tuple") {
            for (const child of value.items) rhs(child, depth + 1);
            return;
        }
        if (value.kind === "unary" && (value.op === "u_add" || value.op === "u_sub") && numeric(value.operand)) {
            rhs(value.operand, depth + 1);
            return;
        }
        panelBad(id, "domain grammar");
    };
    const root = nodes[nodes.length - 1];
    if (!root || (root.kind !== "list" && root.kind !== "tuple")) panelBad(id, "domain root");
    let needed = 0;
    for (const index of root.items) {
        if (needed === 0) needed = 1;
        const logical = stringAt(index);
        if (logical === "!" || logical === "&" || logical === "|") {
            if (logical !== "!") needed++;
            continue;
        }
        const criterion = node(index);
        if ((criterion.kind !== "list" && criterion.kind !== "tuple") || criterion.items.length !== 3) panelBad(id, "domain criterion");
        const lhs = stringAt(criterion.items[0]);
        const op = stringAt(criterion.items[1]);
        if (lhs === undefined || lhs.length > 4096 || !PANEL_PATH.test(lhs) || op === undefined || !PANEL_OPERATORS.has(op)) {
            panelBad(id, "domain criterion");
        }
        rhs(criterion.items[2], 1);
        needed--;
    }
    if (needed !== 0) panelBad(id, "domain prefix arity");
    return dependencies;
}

/** Admit a versioned structural panel (`readSectionsPanel`, panel-metadata.ts). */
export function readSectionsPanel(raw, model, fields, admitAst) {
    const lookup = (name) => (fields instanceof Map ? fields.get(name) : fields ? fields[name] : undefined);
    const panel = panelObject(raw, 0);
    if (panel["version"] !== 1) throw new PanelCompatibilityError();
    panelClosed(panel, ["kind", "version", "view_types", "sections", "notice"], 0);
    const types = panelList(panel["view_types"], 0);
    if (types.length < 1 || types.length > 64) panelBad(0, "view key count");
    const viewTypes = types.map((key) => panelText(key, 129, 0, "view key"));
    if (new Set(viewTypes).size !== viewTypes.length || viewTypes.some((key) => !PANEL_VIEW_KEY.test(key))) panelBad(0, "view key");
    const source = panelList(panel["sections"], 0);
    if (source.length < 1 || source.length > 64) panelBad(0, "section count");
    const seen = new Set();
    const categories = new Set();
    const dependencies = new Map();
    const sections = source.map((value) => {
        const section = panelObject(value, 0);
        const id = panelNumber(section["id"], 0, "identity");
        if (id === 0 || id > 4294967295 || seen.has(id)) panelBad(id, "identity");
        seen.add(id);
        const kind = section["kind"];
        if (kind !== "category" && kind !== "filter") panelBad(id, "kind");
        panelClosed(section, [
            "kind", "id", "field", "label", "icon", "enable_counters", "expand", "limit", "default_values",
            ...(kind === "category" ? ["hierarchize"] : ["domain", "group_by"]),
        ], id);
        const handle = panelFieldHandle(section["field"], model, id);
        const field = lookup(handle.name);
        if (!field || !["selection", "many2one", "many2many"].includes(field.kind)) panelBad(id, "field");
        if (field.kind === "selection") {
            if (!Array.isArray(field.selection) || !field.selection.length) panelBad(id, "static selection");
            const keys = new Set();
            for (const entry of field.selection) {
                const rawKey = Array.isArray(entry) ? entry[0] : undefined;
                if (!rawKey) panelBad(id, "static selection");
                const key = panelSelectionKey(rawKey, id);
                if (keys.has(key)) panelBad(id, "static selection");
                keys.add(key);
            }
        }
        const label = panelText(section["label"], 256, id, "label");
        const icon = section["icon"] === null ? null : panelText(section["icon"], 64, id, "icon");
        if (icon !== null && !PANEL_ICON.test(icon)) panelBad(id, "icon token");
        const defaults = panelList(section["default_values"], id);
        if (defaults.length > (kind === "category" ? 1 : 64)) panelBad(id, "default count");
        const defaultValues = defaults.map((defaultValue) => {
            if (field.kind === "selection") {
                const key = panelSelectionKey(defaultValue, id);
                if (!field.selection.some((entry) => Array.isArray(entry) && entry[0] === key)) panelBad(id, "default selection");
                return key;
            }
            const record = panelNumber(defaultValue, id, "default identity");
            if (record === 0) panelBad(id, "default identity");
            return record;
        });
        if (new Set(defaultValues).size !== defaultValues.length) panelBad(id, "duplicate defaults");
        const common = {
            id, field, label, icon,
            enable_counters: panelFlag(section["enable_counters"], id),
            expand: panelFlag(section["expand"], id),
            limit: panelNumber(section["limit"], id, "display limit"),
            default_values: defaultValues,
        };
        if (kind === "category") {
            if (categories.has(field.name)) panelBad(id, "category binding");
            categories.add(field.name);
            return { kind, ...common, hierarchize: panelFlag(section["hierarchize"], id) };
        }
        const groupBy = section["group_by"] === null ? null : panelFieldHandle(section["group_by"], field.relation ?? "", id);
        let domain = null;
        if (section["domain"] !== null) {
            const scoped = panelObject(section["domain"], id);
            panelClosed(scoped, ["model", "ast"], id);
            if (field.kind === "selection" || !field.relation || scoped["model"] !== field.relation) panelBad(id, "domain model");
            let ast;
            try {
                if (typeof admitAst !== "function") throw new Error("missing AST admission");
                ast = admitAst(scoped["ast"]);
            } catch { panelBad(id, "domain AST"); }
            dependencies.set(id, panelDomainDependencies(ast, id));
            domain = { model: field.relation, ast };
        }
        if (field.kind === "selection" && groupBy !== null) panelBad(id, "grouping field");
        return { kind, ...common, domain, group_by: groupBy };
    });
    for (const [id, names] of dependencies) {
        for (const name of names) if (!categories.has(name)) panelBad(id, "category dependency");
    }
    if (sections.some((section) => section.kind === "filter" && section.domain !== null)
        && sections.some((section) => section.kind === "category" && section.enable_counters)) panelBad(0, "counter flags");
    const notice = panel["notice"] === null ? null : panelText(panel["notice"], 4096, 0, "notice");
    return { kind: "sections", version: 1, viewTypes, sections, notice };
}

/** Pane selection defaults from `default_values` of a sections panel. */
export function searchPanelDefaults(panel) {
    const activeCategories = new Map();
    const activeFilters = new Map();
    for (const section of panel?.sections || []) {
        if (section.kind === "category" && section.default_values?.length === 1) {
            activeCategories.set(section.id, section.default_values[0]);
        } else if (section.kind === "filter" && section.default_values?.length > 0) {
            activeFilters.set(section.id, new Set(section.default_values));
        }
    }
    return { activeCategories, activeFilters };
}

/** First sections-panel candidate that applies to `viewType` (app.ts sectionsPanelFor). */
export function sectionsPanelForView(viewType, candidates = []) {
    const candidate = candidates.find((item) => item !== undefined && item !== null);
    if (candidate && candidate.kind === "sections" && Array.isArray(candidate.viewTypes) && candidate.viewTypes.includes(viewType)) {
        return candidate;
    }
    return undefined;
}

/** Panel state from an address `search_panel` value, falling back to the sections' defaults. */
export function searchPanelSelectionState(panel, selection) {
    if (selection !== undefined && selection !== null && selection !== "") {
        return decodeSearchPanelSelection(selection, panel?.sections || []);
    }
    return searchPanelDefaults(panel);
}

/** Active category/filter count shown on the narrow-viewport summary (search-panel.ts). */
export function searchPanelBadgeCount(panel, activeCategories, activeFilters) {
    let activeCount = 0;
    for (const section of panel?.sections || []) {
        if (section.kind === "category" && activeCategories.has(section.id)) activeCount++;
        if (section.kind === "filter") activeCount += activeFilters.get(section.id)?.size ?? 0;
    }
    return activeCount;
}

/** Parent -> children tree of one category section's values plus the single-root auto-expand child. */
export function searchPanelTree(values, hierarchize, parentField) {
    const byId = new Map();
    for (const item of values) byId.set(item.id, item);
    const children = new Map();
    const push = (key, item) => {
        const bucket = children.get(key) ?? [];
        bucket.push(item);
        children.set(key, bucket);
    };
    if (hierarchize && parentField) {
        for (const item of values) {
            const pid = item.parentId;
            if (pid !== undefined && pid !== false && byId.has(pid) && pid !== item.id) push(pid, item);
            else push("ROOT", item);
        }
    } else {
        for (const item of values) push("ROOT", item);
    }
    const roots = children.get("ROOT") ?? [];
    const autoExpand = hierarchize && parentField && roots.length === 1 && (children.get(roots[0].id)?.length ?? 0) > 0
        ? roots[0].id : undefined;
    return { children, roots, autoExpand };
}

/** Nested category label: deep "Parent / Child" labels display the last segment with the full label as title. */
export function searchPanelDisplayLabel(label, hierarchize, parentField, depth) {
    if (hierarchize && parentField && depth > 0 && label.includes(" / ")) {
        return label.split(" / ").at(-1) ?? label;
    }
    return label;
}

// =========================================================================================
// group-by-catalogue.ts
// =========================================================================================

export function decodeGroupableFields(raw, intervals = false) {
    if (!isRecord(raw) || Object.keys(raw).length > 4096) serverInvalid("field list");
    const aggregates = [];
    const groupable = new Map(), excluded = new Map();
    const FIELD_NAME = /^[a-z_][a-z0-9_]*$/;
    for (const [name, value] of Object.entries(raw)) {
        if (!FIELD_NAME.test(name) || !isRecord(value)) serverInvalid("field description");
        const label = value["string"], type = value["type"], flag = value["groupable"];
        if (typeof label !== "string" || typeof type !== "string" || typeof flag !== "boolean") {
            serverInvalid(`description of field ${name}`);
        }
        if (intervals && Object.hasOwn(value, "aggregator")) {
            const op = value["aggregator"], currency = value["currency_field"];
            if (!["integer", "float", "monetary"].includes(type) || !["sum", "avg", "min", "max"].includes(String(op))) {
                serverInvalid(`aggregator of field ${name}`);
            }
            if (currency !== undefined && (typeof currency !== "string" || !FIELD_NAME.test(currency) || !Object.hasOwn(raw, currency))) {
                serverInvalid(`currency of field ${name}`);
            }
            aggregates.push({
                field: name, kind: type, op,
                ...(typeof currency === "string" ? { currency } : {}),
            });
        }
        if (!flag || name === "id") { excluded.set(name, "the server cannot group by it"); continue; }
        if (!GROUPABLE_KINDS.includes(type) && !(intervals && ["date", "datetime"].includes(type))) {
            excluded.set(name, `grouping by ${type} fields is not available yet`);
            continue;
        }
        let selection = null;
        if (type === "selection") {
            const pairs = value["selection"];
            if (!Array.isArray(pairs) || pairs.length > 1024) serverInvalid(`selection of field ${name}`);
            selection = pairs.map((pair) => {
                if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || typeof pair[1] !== "string") {
                    serverInvalid(`selection of field ${name}`);
                }
                return [pair[0], pair[1]];
            });
        }
        groupable.set(name, { name, label, kind: type, selection });
    }
    return { groupable, excluded, aggregates };
}

export function buildGroupByCatalogue(nodes, evaluate, fields, intervals = false, defaultInterval = false) {
    const catalogue = {
        items: [], fields: [...fields.groupable.values()], skipped: [],
        ...(intervals ? { aggregates: fields.aggregates ?? [] } : {}),
    };
    const names = new Set();
    let position = 0;
    const visit = (node) => {
        if (node.kind === "search_filter" && node.context !== null) {
            const slot = position++, name = node.name || `#${slot}`;
            let context;
            try { context = evaluate(node.context); } catch (error) {
                catalogue.skipped.push({
                    description: node.label,
                    reason: `its context cannot be read: ${error instanceof Error ? error.message : String(error)}`,
                });
                return;
            }
            if (!isRecord(context) || !Object.hasOwn(context, "group_by")) return;
            const spec = context["group_by"];
            const skip = (reason) => { catalogue.skipped.push({ description: node.label, reason }); };
            if (Array.isArray(spec)) return skip("it groups by several fields, which is not available yet");
            if (typeof spec !== "string" || !spec) return skip("its group_by is not a field name");
            const [fieldName, declared, ...rest] = spec.split(":");
            let interval = declared;
            if (interval !== undefined && (!intervals || rest.length || !["day", "week", "month", "quarter", "year"].includes(interval))) {
                return skip("a date interval is not available yet");
            }
            const field = fields.groupable.get(fieldName);
            if (!field) return skip(fields.excluded.get(fieldName) ?? `field ${fieldName} is not readable here`);
            if (interval !== undefined && !["date", "datetime"].includes(field.kind)) return skip("only date fields accept an interval");
            if (defaultInterval && interval === undefined && ["date", "datetime"].includes(field.kind)) interval = "month";
            if (names.has(name)) return skip(`another item is already named ${name}`);
            names.add(name);
            catalogue.items.push({
                id: `groupby_${name}`, description: node.label, fieldName: field.name,
                ...(interval !== undefined ? { interval } : {}),
            });
        } else if ("children" in node) for (const child of node.children) visit(child);
    };
    for (const node of nodes) visit(node);
    return catalogue;
}

// =========================================================================================
// command-palette.ts
// =========================================================================================

/** Namespace prefix resolution of `executeSearch`. */
export function resolveCommandQuery(searchValue, knownNamespaces, namespace = "default") {
    const known = knownNamespaces instanceof Set ? knownNamespaces : new Set(knownNamespaces);
    if (namespace && namespace !== "default") return { namespace, query: searchValue };
    if (searchValue.length > 0 && known.has(searchValue[0])) {
        return { namespace: searchValue[0], query: searchValue.slice(1).trimStart() };
    }
    const colonIdx = searchValue.indexOf(":");
    const spaceIdx = searchValue.indexOf(" ");
    let sepIdx = -1;
    if (colonIdx > 0 && spaceIdx > 0) sepIdx = Math.min(colonIdx, spaceIdx);
    else if (colonIdx > 0) sepIdx = colonIdx;
    else if (spaceIdx > 0) sepIdx = spaceIdx;
    if (sepIdx > 0) {
        const prefix = searchValue.slice(0, sepIdx);
        if (known.has(prefix)) return { namespace: prefix, query: searchValue.slice(sepIdx + 1).trimStart() };
    }
    return { namespace: "default", query: searchValue };
}

/** Sort commands by resolved category sequence (default 1000, matched 100). */
export function orderCommands(commands, categories, namespace = "default") {
    const active = categories.filter((cat) => (cat.namespace || "default") === namespace);
    const byKey = new Map(), byName = new Map();
    for (const cat of active) {
        if (cat.id) byKey.set(cat.id, cat);
        if (cat.key) byKey.set(cat.key, cat);
        if (cat.name) {
            byName.set(cat.name.toLowerCase(), cat);
            byName.set(cat.name, cat);
        }
    }
    const defaultCategory = byKey.get("default") ?? byName.get("default");
    const tagged = commands.map((cmd, originalIndex) => {
        let matched;
        if (cmd.category) {
            matched = byKey.get(cmd.category) ?? byName.get(cmd.category) ?? byName.get(cmd.category.toLowerCase());
        }
        if (!matched && defaultCategory) matched = defaultCategory;
        const sequence = typeof matched?.sequence === "number" ? matched.sequence : (matched ? 100 : 1000);
        return { cmd, sequence, originalIndex };
    });
    tagged.sort((a, b) => a.sequence !== b.sequence ? a.sequence - b.sequence : a.originalIndex - b.originalIndex);
    return tagged.map((tag) => tag.cmd);
}

export function commandEmptyMessage(searchValue, setup = {}) {
    return setup.emptyMessage || (searchValue.trim() ? "No commands found" : "Type to search menus and commands.");
}

export function commandArrowIndex(current, count, step) {
    if (count <= 0) return -1;
    return ((current + step) % count + count) % count;
}

export function commandInvocationKind(cmd, ctrlKey = false) {
    if (cmd.href && (ctrlKey || !cmd.action)) return "url";
    if (cmd.action) return "action";
    return "none";
}

// =========================================================================================
// dashboard.ts / dashboard-card.ts / dashboard-layout.ts
// =========================================================================================

function dashboardBad(message = "Invalid dashboard declaration.") {
    throw new ClientError("server", message);
}
const dashboardIsObject = (value) => isRecord(value);
function dashboardClosed(value, keys) {
    if (Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) dashboardBad();
}
function dashboardText(value, max = 4096) {
    if (typeof value !== "string" || !value.trim() || byteLength(value) > max) dashboardBad();
    return value;
}
function dashboardIdentity(value) {
    const name = dashboardText(value, 256);
    if (!/^[a-zA-Z0-9_]+$/.test(name)) dashboardBad();
    return name;
}
function dashboardDomain(value) {
    if (!Array.isArray(value) || JSON.stringify(value).length > 65536) dashboardBad();
    for (const term of value) {
        if (term === "&" || term === "|" || term === "!") continue;
        if (!Array.isArray(term) || term.length !== 3 || typeof term[0] !== "string" || typeof term[1] !== "string") {
            dashboardBad();
        }
    }
    return value;
}

/** Independently admit the dashboard node; metadata never grants data access. */
export function readDashboard(raw, fields, model) {
    const config = dashboardIsObject(raw) ? raw : dashboardBad();
    dashboardClosed(config, [...(Object.hasOwn(config, "kind") ? ["kind"] : []), "version", "revision", "items"]);
    if ((Object.hasOwn(config, "kind") && config["kind"] !== "dashboard")
        || config["version"] !== 1
        || typeof config["revision"] !== "string"
        || !/^[a-f0-9]{64}$/.test(config["revision"])) dashboardBad();
    const items = config["items"];
    if (!Array.isArray(items) || items.length < 1 || items.length > 32) dashboardBad();
    const names = new Set();
    return {
        version: 1,
        revision: config["revision"],
        items: items.map((rawItem) => {
            const item = dashboardIsObject(rawItem) ? rawItem : dashboardBad();
            const kind = item["kind"];
            const name = dashboardIdentity(item["name"]);
            const label = dashboardText(item["label"]);
            if (names.has(name)) dashboardBad();
            names.add(name);
            if (kind === "count") {
                dashboardClosed(item, ["kind", "name", "label", "domain", "filter", "color"]);
                if ((item["domain"] === null) === (item["filter"] === null)) dashboardBad();
                if (item["filter"] !== null) dashboardText(item["filter"], 256);
                if (item["color"] !== null
                    && (typeof item["color"] !== "string" || !["info", "success", "warning", "danger"].includes(item["color"]))) dashboardBad();
            } else if (kind === "kpi") {
                dashboardClosed(item, ["kind", "name", "label", "domain", "field", "date_field", "aggregate"]);
                if (typeof item["aggregate"] !== "string" || !["sum", "avg", "min", "max"].includes(item["aggregate"])) dashboardBad();
                for (const key of ["field", "date_field"]) {
                    const ref = dashboardIsObject(item[key]) ? item[key] : dashboardBad();
                    dashboardClosed(ref, ["model", "name"]);
                    const field = fieldOf(fields, dashboardText(ref["name"], 256));
                    if (ref["model"] !== model || !field
                        || !(key === "field" ? ["integer", "float"] : ["date", "datetime"]).includes(field.kind)) dashboardBad();
                }
            } else return dashboardBad();
            if (item["domain"] !== null) dashboardDomain(item["domain"]);
            return { kind, name, label, color: kind === "count" ? item["color"] : null };
        }),
    };
}

/** Drops address dashboard-card filters that are not registered now; other ids stay for the search model. */
export function dropAbsentDashboardFilters(params, known) {
    const raw = params.get("search_filters");
    if (raw === null) return;
    let ids;
    try { ids = JSON.parse(raw); } catch { return; }
    if (!Array.isArray(ids)) return;
    const kept = ids.filter((id) => !(typeof id === "string" && id.startsWith("dashboard_") && !known.has(id)));
    if (kept.length === ids.length) return;
    if (kept.length) params.set("search_filters", JSON.stringify(kept));
    else params.delete("search_filters");
}

/** Decorative icon choice for a declarative dashboard metric. */
export function dashboardMetricIcon(item) {
    if (item.kind === "kpi") return "trending-up";
    const key = `${item.name} ${item.label}`.toLowerCase().replace(/_/g, " ");
    if (/\b(quotation|quotations|rfq|rfqs)\b/.test(key)) return "file-text";
    if (/\b(sales?|order)\b/.test(key) && !/\bpurchase\b/.test(key)) return "shopping-bag";
    if (/\bpurchase\b/.test(key)) return "shopping-cart";
    if (/\b(invoice|invoices|bill|bills)\b/.test(key)) return "receipt-text";
    if (/\b(unpaid|overdue|payment|due)\b/.test(key)) return "wallet";
    if (/\b(approve|approval)\b/.test(key)) return "clipboard-check";
    if (/\b(ready|shipment|delivery|picking|transfer)\b/.test(key)) return "package";
    if (/\b(waiting|pending)\b/.test(key)) return "clock";
    if (/\b(draft|drafts)\b/.test(key)) return "notebook-pen";
    if (/\b(barcode|scan)\b/.test(key)) return "scan-barcode";
    if (/\b(progress|open)\b/.test(key)) return "timer";
    if (/\b(todo|to do)\b/.test(key)) return "list-todo";
    if (/\b(pass|passed)\b/.test(key)) return "shield-check";
    if (/\b(fail|failed|cancel|cancelled|reject|rejected)\b/.test(key)) return "shield";
    if (/\b(posted|done|complete|completed)\b/.test(key)) return "badge-check";
    if (/\bbook/.test(key)) return item.color === "success" ? "book-open" : "book";
    if (item.color === "success") return "badge-check";
    if (item.color === "warning") return "clock";
    if (item.color === "danger") return "shield";
    if (item.color === "info") return "file-text";
    return "layers";
}

/** Validate a dashboard refresh response against the declaration revision and items. */
export function validateDashboardResponse(raw, revision, items) {
    const bad = (message = "Invalid dashboard response.") => dashboardBad(message);
    const response = dashboardIsObject(raw) ? raw : bad();
    if (response["version"] !== 1 || typeof response["hidden"] !== "boolean") bad();
    if (response["hidden"]) {
        dashboardClosed(response, ["version", "hidden"]);
        return { hidden: true };
    }
    dashboardClosed(response, ["version", "hidden", "revision", "period", "periods", "values"]);
    if (response["revision"] !== revision) bad("Dashboard declaration changed. Reload this view.");
    const choices = response["periods"];
    if (!Array.isArray(choices) || choices.length < 1 || choices.length > 16) bad("Invalid dashboard periods.");
    const seen = new Set();
    const periods = choices.map((rawChoice) => {
        const choice = dashboardIsObject(rawChoice) ? rawChoice : bad("Invalid dashboard periods.");
        dashboardClosed(choice, ["id", "label", "kind", "days"]);
        const id = dashboardIdentity(choice["id"]);
        if (seen.has(id)) bad("Invalid dashboard periods.");
        seen.add(id);
        if (choice["kind"] === "rolling"
            ? !Number.isInteger(choice["days"]) || Number(choice["days"]) < 1 || Number(choice["days"]) > 3660
            : typeof choice["kind"] !== "string" || !["month", "year"].includes(choice["kind"]) || choice["days"] !== null) {
            bad("Invalid dashboard periods.");
        }
        return { id, label: dashboardText(choice["label"], 256), kind: choice["kind"], days: choice["days"] };
    });
    const chosen = dashboardText(response["period"], 64);
    if (!seen.has(chosen)) bad("Invalid dashboard periods.");
    const values = response["values"];
    if (!Array.isArray(values) || values.length !== items.length) bad("Invalid dashboard metric response.");
    const numeric = (value) => {
        if (value === null) return null;
        if (typeof value !== "string" || value.length > 256 || !/^[-+]?\d+(?:\.\d+)?$/.test(value)) bad("Invalid dashboard numeric value.");
        return value;
    };
    const results = items.map((item) => {
        const matches = values.filter((value) => dashboardIsObject(value) && value["name"] === item.name);
        if (matches.length !== 1) bad("Invalid dashboard metric response.");
        const row = matches[0];
        dashboardClosed(row, item.kind === "count" ? ["name", "value", "domain"] : ["name", "value", "previous", "change"]);
        if (item.kind === "kpi") numeric(row["previous"]);
        else if (typeof row["value"] !== "string" || !/^\d+$/.test(row["value"])) bad("Invalid dashboard count.");
        return {
            name: item.name,
            value: numeric(row["value"]),
            change: item.kind === "kpi" ? numeric(row["change"]) : null,
            domain: item.kind === "count" ? dashboardDomain(row["domain"]) : undefined,
        };
    });
    return { hidden: false, period: chosen, periods, values: results };
}

/** dashboard-card.ts `admitRequestContext`. */
export function admitRequestContext(value, path, fail = (at, problem) => {
    throw new ClientError("server", `Dashboard card: ${at} ${problem}.`);
}) {
    if (!isRecord(value)) return fail(path, "must be an object");
    const entries = Object.entries(value);
    if (entries.length > 16) fail(path, "has more than 16 keys");
    const admitted = {};
    for (const [key, item] of entries) {
        const at = `${path}[${JSON.stringify(key.slice(0, 64))}]`;
        if (!/^default_[a-z_][a-z0-9_]*$/.test(key) && !/^search_default_[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
            fail(at, "is not admitted: only default_<field> and search_default_<name> keys are");
        }
        if (!(typeof item === "string" || typeof item === "boolean" || typeof item === "number" && Number.isSafeInteger(item))) {
            fail(at, "must be a text, a boolean or a whole number");
        }
        admitted[key] = item;
    }
    return admitted;
}

/** dashboard-card.ts `parseDashboardCard` (contract v1). */
export function parseDashboardCard(raw) {
    const refuse = (path, problem) => { throw new ClientError("server", `Dashboard card: ${path} ${problem}.`); };
    const rec = (value, path, keys) => {
        if (!isRecord(value)) return refuse(path, "must be an object");
        for (const key of keys) if (!Object.hasOwn(value, key)) refuse(`${path}.${key}`, "is missing");
        for (const key of Object.keys(value)) if (!keys.includes(key)) refuse(`${path}.${key}`, "is not part of contract v1");
        return value;
    };
    const list = (value, path) => {
        if (!Array.isArray(value)) return refuse(path, "must be a list");
        if (value.length > 64) refuse(path, "has more than 64 entries");
        return value;
    };
    const label = (value, path) => {
        if (typeof value !== "string" || !value.trim()) return refuse(path, "must be a non-empty text");
        if (value.length > 256) refuse(path, "is longer than 256 characters");
        return value;
    };
    const reference = (value, path) => {
        if (typeof value !== "string" || value.length > 256 || !/^[A-Za-z0-9_]+\.[^.\s]+$/.test(value)) {
            return refuse(path, "must be a window action XML id (module.name)");
        }
        return value;
    };
    const decimal = (value, path) => {
        if (typeof value !== "string" || !/^-?\d{1,30}(\.\d{1,30})?$/.test(value)) {
            return refuse(path, 'must be a decimal text such as "1250.00"');
        }
        return value;
    };
    const tone = (value, path) => {
        if (typeof value !== "string" || !["neutral", "warning", "danger"].includes(value)) {
            return refuse(path, "must be neutral, warning or danger");
        }
        return value;
    };
    const domain = (value, path) => {
        const terms = list(value, path);
        terms.forEach((item, index) => {
            if (item === "&" || item === "|" || item === "!") return;
            if (!Array.isArray(item) || item.length !== 3 || typeof item[0] !== "string" || typeof item[1] !== "string") {
                refuse(`${path}[${index}]`, "must be an operator or a [field, operator, value] condition");
            }
        });
        return terms;
    };
    if (raw === null || raw === undefined || raw === false || raw === "") return null;
    if (typeof raw !== "string") return refuse("the value", "must be JSON text");
    if (raw.length > 65536) refuse("the value", "is longer than 65536 characters");
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return refuse("the value", "is not valid JSON"); }
    if (!isRecord(parsed)) return refuse("the value", "must be an object");
    if (parsed["v"] !== 1) {
        refuse("v", `${JSON.stringify(parsed["v"] ?? null)} is not a known version (expected 1)`);
    }
    const card = rec(parsed, "card", ["v", "buttons", "stats", "chart"]);
    const buttons = list(card["buttons"], "buttons").map((item, index) => {
        const path = `buttons[${index}]`;
        const button = rec(item, path, ["label", "action", "view_mode", "context", "primary"]);
        const viewMode = button["view_mode"];
        if (viewMode !== null && viewMode !== "form" && viewMode !== "list") {
            refuse(`${path}.view_mode`, 'must be "form", "list" or null');
        }
        if (typeof button["primary"] !== "boolean") refuse(`${path}.primary`, "must be true or false");
        return {
            label: label(button["label"], `${path}.label`),
            action: reference(button["action"], `${path}.action`),
            viewMode,
            context: admitRequestContext(button["context"], `${path}.context`),
            primary: button["primary"],
        };
    });
    const stats = list(card["stats"], "stats").map((item, index) => {
        const path = `stats[${index}]`;
        const stat = rec(item, path, ["label", "count", "amount", "currency_id", "action", "domain", "context", "tone"]);
        const count = stat["count"];
        if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
            refuse(`${path}.count`, "must be a whole number of zero or more");
        }
        const amount = stat["amount"] === null ? null : decimal(stat["amount"], `${path}.amount`);
        const currencyId = stat["currency_id"];
        if (currencyId !== null && (typeof currencyId !== "number" || !Number.isSafeInteger(currencyId) || currencyId <= 0)) {
            refuse(`${path}.currency_id`, "must be a currency id or null");
        }
        if ((amount === null) !== (currencyId === null)) refuse(`${path}.currency_id`, "must be null exactly when amount is null");
        return {
            label: label(stat["label"], `${path}.label`), count, amount, currencyId,
            action: reference(stat["action"], `${path}.action`),
            domain: domain(stat["domain"], `${path}.domain`),
            context: admitRequestContext(stat["context"], `${path}.context`),
            tone: tone(stat["tone"], `${path}.tone`),
        };
    });
    let chart = null;
    if (card["chart"] !== null) {
        const body = rec(card["chart"], "chart", ["type", "label", "points"]);
        if (body["type"] !== "bar" && body["type"] !== "line") refuse("chart.type", 'must be "bar" or "line"');
        chart = {
            type: body["type"],
            label: label(body["label"], "chart.label"),
            points: list(body["points"], "chart.points").map((item, index) => {
                const path = `chart.points[${index}]`;
                const point = rec(item, path, ["label", "value", "tone"]);
                return {
                    label: label(point["label"], `${path}.label`),
                    value: decimal(point["value"], `${path}.value`),
                    tone: tone(point["tone"], `${path}.tone`),
                };
            }),
        };
    }
    return { buttons, stats, chart };
}

/** dashboard-layout.ts save merge: preserve slots of cards outside this page/hidden by search. */
export function mergeDashboardLayout({ saved, availableIds, order, wide, resetAll = false, defaultIds = [] }) {
    const available = availableIds instanceof Set ? availableIds : new Set(availableIds);
    const wideSet = wide instanceof Set ? wide : new Set(wide);
    let i = 0;
    const kept = resetAll ? [] : saved.order.map((id) => available.has(id) ? order[i++] : id);
    const merged = [...kept, ...order.slice(i)];
    const ids = merged.length > 2048 ? [...order] : merged;
    const next = { order: ids, wide: ids.filter((id) => wideSet.has(id)) };
    const remove = resetAll && wideSet.size === 0 && order.every((id, index) => defaultIds[index] === id);
    return { layout: next, remove };
}

// =========================================================================================
// pager.ts, columns.ts, column-choices.ts, list-data-menu.ts, action-menus.ts
// =========================================================================================

/** Parses "1-80", "1 80", "1,80", "20" and clamps to 1..total. */
export function parsePagerRange(value, total) {
    const parts = String(value).trim().split(/\s*[-\s,;]\s*/);
    if (!parts[0]) return null;
    const minRaw = parseInt(parts[0], 10);
    if (isNaN(minRaw)) return null;
    const maxRaw = parts.length > 1 && parts[1] ? parseInt(parts[1], 10) : minRaw;
    if (isNaN(maxRaw)) return null;
    if (minRaw > maxRaw) return null;
    const clampedMin = Math.max(1, Math.min(minRaw, total));
    const clampedMax = Math.max(1, Math.min(maxRaw, total));
    if (clampedMin > clampedMax) return null;
    const offset = clampedMin - 1;
    const limit = Math.max(1, clampedMax - clampedMin + (parts.length > 1 ? 1 : 0));
    return { offset, limit };
}

export function pagerBounds(offset, limit, total) {
    const minimum = offset + 1;
    const maximum = Math.min(offset + limit, total);
    const value = total <= 0 ? "" : limit === 1 ? `${minimum} / ${total}` : `${minimum}-${maximum} / ${total}`;
    return { minimum, maximum, value };
}

export function pagerTargetOffset(offset, limit, total, direction) {
    if (total <= 0) return offset;
    let target = offset + limit * direction;
    if (direction > 0) {
        if (target >= total) target = 0;
    } else if (target < 0 || offset === 0) {
        target = limit === 1 ? Math.max(0, total - 1) : Math.max(0, total - (total % limit || limit));
    }
    return target;
}

export const FLEX_MIN_WIDTH = 80;
export const NAME_MIN_WIDTH = 160;
export const CELL_PADDING = 24;
export const AUTO_COLUMN_MAX = 480;
export const CHOOSER_HEADER_MIN = CELL_PADDING / 2 + 44 + 6 + 44 + 16;
export const COLUMN_WIDTH_RULES = {
    integer: { fixed: true, lo: 64, hi: 140 },
    float: { fixed: true, lo: 80, hi: 180 },
    monetary: { fixed: true, lo: 80, hi: 180 },
    date: { fixed: true, lo: 96, hi: 200 },
    datetime: { fixed: true, lo: 140, hi: 240 },
    priority: { fixed: true, lo: 64, hi: 140 },
    color: { fixed: true, lo: 48, hi: 96 },
    handle: { fixed: true, lo: 40, hi: 48 },
    boolean: { fixed: false, lo: 56, hi: 100 },
    boolean_favorite: { fixed: false, lo: 56, hi: 100 },
    boolean_icon: { fixed: false, lo: 56, hi: 100 },
    boolean_toggle: { fixed: false, lo: 56, hi: 100 },
    many2many_tags: { fixed: false, lo: 98 },
    text: { fixed: false, lo: FLEX_MIN_WIDTH, hi: 600 },
    html: { fixed: false, lo: FLEX_MIN_WIDTH, hi: 600 },
};

export function columnWidthRule(column) {
    if (column.width) {
        const lo = column.width.min + CELL_PADDING;
        const hi = column.width.max === undefined ? undefined : column.width.max + CELL_PADDING;
        if (hi === lo) return { fixed: true, lo, hi };
        if (hi === undefined) return { fixed: false, lo };
        return { fixed: false, lo, hi };
    }
    return (column.widget ? COLUMN_WIDTH_RULES[column.widget] : undefined)
        ?? (column.kind ? COLUMN_WIDTH_RULES[column.kind] : undefined);
}

/** Fits measured widths to the room (columns.ts `fitColumns`), with integer rounding edges. */
export function fitColumns(columns, room) {
    const widths = columns.map(({ width, min, max }) => Math.max(min, max === undefined ? width : Math.min(width, max)));
    if (!(room > 0)) return widths;
    let diff = widths.reduce((sum, width) => sum + width, 0) - room;
    if (diff >= 1) {
        let open = columns.map((_, i) => i).filter((i) => widths[i] > columns[i].min);
        const spare = open.reduce((sum, i) => sum + widths[i] - columns[i].min, 0);
        if (diff >= spare) for (const i of open) widths[i] = columns[i].min;
        else while (diff >= 0.5 && open.length) {
            const step = diff / open.length;
            for (const i of open) {
                const next = Math.max(columns[i].min, widths[i] - step);
                diff -= widths[i] - next;
                widths[i] = next;
            }
            open = open.filter((i) => widths[i] > columns[i].min);
        }
    } else if (diff <= -1) {
        let room2 = -diff;
        let open = columns.map((_, i) => i).filter((i) => columns[i].max === undefined || widths[i] < columns[i].max);
        while (room2 >= 0.5 && open.length) {
            const step = room2 / open.length;
            for (const i of open) {
                const cap = columns[i].max ?? Infinity;
                const next = Math.min(cap, widths[i] + step);
                room2 -= next - widths[i];
                widths[i] = next;
            }
            open = open.filter((i) => columns[i].max === undefined || widths[i] < columns[i].max);
        }
    }
    let edge = 0;
    return widths.map((width) => {
        const start = Math.round(edge);
        edge += width;
        return Math.round(edge) - start;
    });
}

export function columnClampWidth(value, manualMin) {
    return Math.max(manualMin, Math.min(4096, Math.round(value)));
}

export function columnMeasureSpec(rule, floor, measured) {
    if (rule?.fixed) {
        const width = Math.max(floor, Math.min(rule.hi ?? floor, measured));
        return { width, min: width, max: width };
    }
    if (rule?.hi !== undefined) return { width: measured, min: floor, max: Math.max(floor, rule.hi) };
    return { width: Math.min(AUTO_COLUMN_MAX, measured), min: floor };
}

export function columnManualMin(floor, controlsMin = 0) {
    return Math.max(controlsMin, Math.min(floor, FLEX_MIN_WIDTH));
}

/** Column chooser admission: legacy hidden-name array or boolean map (column-choices.ts). */
export function decodeSavedColumnChoices(rawText) {
    const saved = JSON.parse(rawText ?? "{}");
    const choices = new Map();
    if (Array.isArray(saved) && saved.every((name) => typeof name === "string")) {
        for (const name of saved) choices.set(name, false);
        return choices;
    }
    if (isRecord(saved) && Object.values(saved).every((value) => typeof value === "boolean")) {
        for (const [name, value] of Object.entries(saved)) choices.set(name, value);
        return choices;
    }
    throw new Error("Invalid saved column choices.");
}

export function columnChoicePlan(fields, choicesByName = new Map()) {
    const allowed = fields.filter((field) => !field.invisible);
    const anchor = allowed.find((field) => !field.defaultHidden) ?? allowed[0];
    const optional = allowed.filter((field) => field.name !== anchor?.name);
    const visible = (field) => field.name === anchor?.name || (choicesByName.get(field.name) ?? !field.defaultHidden);
    return { allowed, anchor, optional, visible: allowed.filter(visible) };
}

export function decodeImpexRights(raw) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
        throw new ClientError("server", "The server did not answer the import and export rights with an object.");
    }
    if (Object.keys(raw).length !== 2 || typeof raw["export"] !== "boolean" || typeof raw["import"] !== "boolean") {
        throw new ClientError("server", "The server answered the import and export rights in an unknown form.");
    }
    return { export: raw["export"], import: raw["import"] };
}

export const MAX_EXPORT_RECORDS = 10_000;

export function validateExportRecordCount(count) {
    if (!count) throw new ClientError("validation", "There are no records to export.");
    if (count > MAX_EXPORT_RECORDS) throw new ClientError("validation", "Select at most 10,000 records to export.");
    return count;
}

export const SELECT_ALL_LIMIT = 5000;

export function buildActionActiveContext(domain, context, activeIds, model) {
    const activeContext = {
        ...(context ?? {}),
        active_id: activeIds[0],
        active_ids: activeIds,
        active_model: model,
    };
    if (domain !== undefined) activeContext["active_domain"] = domain;
    return activeContext;
}

export async function resolveSelectAllIds(searchRes, searchCount, limit = SELECT_ALL_LIMIT) {
    if (!Array.isArray(searchRes)) {
        throw new ClientError("server", "The server did not answer the select-all search with a list of ids.");
    }
    if (searchRes.length >= limit) {
        const matched = Number(await searchCount());
        if (!Number.isFinite(matched)) {
            throw new ClientError("server", "The server did not answer the select-all count with a number.");
        }
        if (matched > limit) {
            throw new ClientError("validation",
                `${matched} records match, more than the ${limit} an action can take at once. Narrow the filter or select fewer records.`);
        }
    }
    return searchRes.map(Number);
}

export async function loadAvailablePrintItems(options) {
    const { items, resModel, activeIds, fetchValidReportIds, loadExtraPrintItems } = options;
    const printActions = [...items];
    const domainActionIds = [];
    const validActionIds = [];
    for (const action of printActions) {
        const actionId = action.id ?? action.key;
        if (actionId !== undefined) {
            if (action.domain !== undefined) domainActionIds.push(actionId);
            else validActionIds.push(actionId);
        }
    }
    if (domainActionIds.length > 0 && fetchValidReportIds) {
        const valid = await fetchValidReportIds(domainActionIds, resModel, activeIds);
        if (Array.isArray(valid)) for (const id of valid) validActionIds.push(id);
    }
    const validItems = printActions.filter((action) => {
        const id = action.id ?? action.key;
        return id !== undefined && validActionIds.includes(id);
    });
    const extra = loadExtraPrintItems ? await loadExtraPrintItems() : [];
    const combined = [...validItems, ...extra];
    if (combined.length === 0) {
        return [{ description: "No report available.", disabled: true, class: "o_menu_item disabled" }];
    }
    return combined;
}

// =========================================================================================
// Odoo 20 cogMenu registry + get_views toolbar (action-menus.ts boundary)
// =========================================================================================

export const COG_STATIC_GROUP = 1;
export const COG_PRINT_GROUP = 10;
export const COG_ACTIONS_GROUP = 100;
export const COG_ITEM_LIMIT = 64;

const cogId = (value) => {
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
    if (typeof value === "string" && /^[1-9][0-9]{0,15}$/.test(value)) return value;
    serverInvalid("cog menu action id");
};
const cogLabel = (value) => {
    if (typeof value !== "string" || !value.trim() || byteLength(value) > MAX_VALUE) serverInvalid("cog menu item description");
    return value;
};
const cogGroup = (value, fallback) => {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 1000) serverInvalid("cog menu group");
    return value;
};

/** Admit the get_views toolbar of one view into the closed action/print shape. */
export function admitCogToolbar(raw) {
    if (raw === undefined || raw === null) return { action: [], print: [] };
    if (!isRecord(raw)) serverInvalid("cog menu toolbar");
    if (Object.keys(raw).some((key) => key !== "action" && key !== "print")) serverInvalid("cog menu toolbar member");
    const result = {};
    for (const kind of ["action", "print"]) {
        const rows = raw[kind];
        if (rows === undefined || rows === null) { result[kind] = []; continue; }
        if (!Array.isArray(rows) || rows.length > COG_ITEM_LIMIT) serverInvalid(`cog menu ${kind} items`);
        result[kind] = rows.map((row) => {
            if (!isRecord(row)) serverInvalid(`cog menu ${kind} item`);
            return {
                id: cogId(row.id),
                name: cogLabel(row.name),
                ...(row.domain !== undefined ? { domain: clone(row.domain) } : {}),
                ...(row.groupNumber !== undefined ? { groupNumber: cogGroup(row.groupNumber, COG_ACTIONS_GROUP) } : {}),
                ...(typeof row.url === "string" && byteLength(row.url) <= MAX_PARAM ? { url: row.url } : {}),
            };
        });
    }
    return result;
}

/** Evaluate each registry cogMenu `isDisplayed(env)` in isolation. Native
 *  entries may expect the full Odoo SearchModel/RelationalModel env; an entry
 *  that throws (or rejects) is hidden instead of failing the whole menu. */
export async function cogRegistryDisplayed(entries, environment) {
    if (!Array.isArray(entries)) return [];
    const flags = [];
    for (const entry of entries) {
        if (!isRecord(entry) || !Object.hasOwn(entry, "isDisplayed")) {
            flags.push(true);
            continue;
        }
        if (typeof entry.isDisplayed !== "function") {
            flags.push(false);
            continue;
        }
        try {
            flags.push(Boolean(await entry.isDisplayed(environment)));
        } catch {
            flags.push(false);
        }
    }
    return flags;
}

/** Admit registry.category("cogMenu").getAll() entries after isDisplayed ran. */
export function admitCogRegistry(entries, displayed) {
    if (!Array.isArray(entries) || entries.length > COG_ITEM_LIMIT) serverInvalid("cog menu registry");
    if (!Array.isArray(displayed) || displayed.length !== entries.length) serverInvalid("cog menu display flags");
    const items = [];
    for (const [index, entry] of entries.entries()) {
        if (!isRecord(entry) || typeof entry.Component !== "function") serverInvalid("cog menu registry entry");
        if (!displayed[index]) continue;
        const name = entry.Component.name;
        if (typeof name !== "string" || !name || byteLength(name) > MAX_VALUE) serverInvalid("cog menu registry key");
        items.push({
            key: `cog-${name}`,
            Component: entry.Component,
            groupNumber: cogGroup(entry.groupNumber, COG_STATIC_GROUP),
            kind: "component",
        });
    }
    return items;
}

/** Project the admitted toolbar's server-provided actions onto cog entries. */
export function cogActionItems(toolbar) {
    return admitCogToolbar(toolbar).action.map((row) => ({
        key: `action-${row.id}`,
        description: row.name,
        groupNumber: row.groupNumber ?? COG_ACTIONS_GROUP,
        kind: "action",
        id: row.id,
        ...(row.url ? { url: row.url } : {}),
    }));
}

/** Project available report items (already domain-filtered) onto cog entries. */
export function cogPrintItems(rows) {
    if (!Array.isArray(rows) || rows.length > COG_ITEM_LIMIT) serverInvalid("cog menu print items");
    return rows.filter((row) => isRecord(row) && !row.disabled).map((row) => ({
        key: `print-${row.id ?? row.key ?? row.description}`,
        description: cogLabel(row.description ?? row.name),
        groupNumber: COG_PRINT_GROUP,
        kind: "print",
        ...(row.id !== undefined || row.key !== undefined ? { id: row.id ?? row.key } : {}),
        ...(typeof row.url === "string" ? { url: row.url } : {}),
    }));
}

/** Merge the three sources into one ordered list with group separators. */
export function cogMenuItems(registryItems, actionItems, printItems = []) {
    const all = [registryItems, actionItems, printItems].flatMap((rows) => Array.isArray(rows) ? rows : []);
    if (all.length > 3 * COG_ITEM_LIMIT) serverInvalid("cog menu items");
    const sorted = all
        .map((item, index) => isRecord(item) ? { ...item, order: index } : null)
        .filter(Boolean)
        .sort((left, right) => (left.groupNumber || 0) - (right.groupNumber || 0) || left.order - right.order);
    let group = null;
    return sorted.map((entry, index) => {
        const { order, ...item } = entry;
        const separator = index > 0 && (item.groupNumber || 0) !== group;
        group = item.groupNumber || 0;
        return { ...item, separator };
    });
}

/** Decide how one selected item is executed; the component only dispatches. */
export function cogActionPlan(item, context, activeIds, model, domain) {
    if (!isRecord(item)) serverInvalid("cog menu item");
    const ids = (Array.isArray(activeIds) ? activeIds : []).filter((id) => Number.isSafeInteger(id) && id > 0);
    const additionalContext = buildActionActiveContext(domain, context, ids, model);
    if (typeof item.url === "string" && item.url) return { kind: "url", url: item.url, additionalContext };
    const id = item.id ?? item.action?.id;
    if (id === undefined || id === null) serverInvalid("cog menu action id");
    return { kind: "action", id: cogId(id), additionalContext };
}


// =========================================================================================
// control-panel.ts / pager.ts / view-switcher.ts (the ControlPanelAdapter boundary)
// =========================================================================================

export const CONTROL_PANEL_LAYOUTS = ["none", "compact", "normal"];
export const CONTROL_PANEL_VIEW_TYPES = [
    "list", "form", "pivot", "graph", "gantt", "calendar", "kanban",
    "hierarchy", "activity", "grid", "tree_editor", "search", "qweb",
];
export const CONTROL_PANEL_ENTRY_LIMIT = 16;
export const CONTROL_PANEL_DISPLAY_KEYS = [
    "showSearch", "showButtons", "showPager", "showViewSwitcher", "adaptToScroll", "layout",
];

/** Admit the ControlPanelDisplayFlags of one screen into a closed flag set. */
export function admitControlPanelDisplay(raw) {
    const flags = {
        showSearch: true, showButtons: true, showPager: true,
        showViewSwitcher: true, adaptToScroll: false, layout: "normal",
    };
    if (raw === undefined || raw === null) return flags;
    if (!isRecord(raw)) serverInvalid("control panel display");
    for (const key of Object.keys(raw)) {
        if (!CONTROL_PANEL_DISPLAY_KEYS.includes(key)) serverInvalid("control panel display member");
    }
    for (const key of CONTROL_PANEL_DISPLAY_KEYS.slice(0, 5)) {
        if (raw[key] !== undefined) {
            if (typeof raw[key] !== "boolean") serverInvalid("control panel display flag");
            flags[key] = raw[key];
        }
    }
    if (raw.layout !== undefined) {
        if (!CONTROL_PANEL_LAYOUTS.includes(raw.layout)) serverInvalid("control panel layout");
        flags.layout = raw.layout;
    }
    return flags;
}

/** PagerProps plus the rendered range label; decisions stay replayable. */
export function controlPanelPagerProps(offset, limit, total) {
    const start = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
    const size = Number.isSafeInteger(limit) && limit > 0 && limit <= SEARCH_PURE_LIMITS.EXPORT_RECORDS
        ? limit : 1;
    const count = Number.isSafeInteger(total) && total >= 0 ? total : 0;
    return { offset: start, limit: size, total: count, ...pagerBounds(start, size, count) };
}

/** Clamp a typed pager range ("1-80", "20") into new offset/limit bounds. */
export function pagerEditBounds(value, total, limit) {
    const parsed = parsePagerRange(value, total);
    if (!parsed) invalid("pager range");
    const size = Number.isSafeInteger(limit) && limit > 0 ? limit : parsed.limit;
    return { offset: Math.min(parsed.offset, Math.max(0, total - 1)), limit: Math.max(1, Math.min(parsed.limit, size)) };
}

const controlPanelViewLabel = (type) => type === "qweb" ? "QWeb" : type.split("_").map((part) =>
    part ? part[0].toUpperCase() + part.slice(1) : part).join(" ");

/** ViewSwitcher entries from the get_views view payload types (bounded, deduplicated). */
export function controlPanelViewEntries(types, activeType) {
    const rows = types instanceof Map ? [...types.keys()] : (Array.isArray(types) ? types : []);
    if (rows.length > CONTROL_PANEL_ENTRY_LIMIT) serverInvalid("control panel view entries");
    const seen = new Set();
    const entries = [];
    for (const type of rows) {
        if (typeof type !== "string" || !CONTROL_PANEL_VIEW_TYPES.includes(type) || seen.has(type)) continue;
        seen.add(type);
        entries.push({
            type,
            label: controlPanelViewLabel(type),
            icon: "oi-view-" + (type === "tree_editor" ? "list" : type),
            active: type === activeType,
        });
    }
    return entries;
}

/** Next entry of the view switcher hotkey cycle (cycleThroughViews). */
export function controlPanelCycleTarget(entries, activeType) {
    if (!Array.isArray(entries) || entries.length <= 1) return "";
    const current = entries.findIndex((entry) => isRecord(entry) && entry.type === activeType);
    return entries[(current + 1) % entries.length]?.type ?? "";
}

/** Admit a control panel extension registry entry (model-scoped Component). */
export function admitControlPanelExtensions(entries, model) {
    if (!Array.isArray(entries) || entries.length > CONTROL_PANEL_ENTRY_LIMIT) serverInvalid("control panel extensions");
    if (typeof model !== "string" || !model || byteLength(model) > MAX_VALUE) serverInvalid("control panel model");
    return entries.filter((entry) => isRecord(entry)
        && typeof entry.Component === "function"
        && (entry.model === undefined || entry.model === model))
        .map((entry, index) => ({
            key: "cp-extension-" + index,
            Component: entry.Component,
            model: entry.model ?? model,
        }));
}

// =========================================================================================
// navigation.ts / navigation-store.ts pure trail and snapshot helpers
// =========================================================================================

export const NAVIGATION_KEY = "app.session.navigation";
export const NAV_MAX_ENTRIES = 64;
export const NAV_MAX_STORED = 1024 * 1024;
export const NAV_MAX_TITLE = 512;
export const METHOD_ACTION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}:[1-9][0-9]{0,15}$/;

/** Bounded stack of breadcrumb entries (`BreadcrumbTrail`). */
export class BreadcrumbTrail {
    constructor(maxDepth = 32) {
        this.maxDepth = maxDepth;
        this.stack = [];
    }
    get items() { return this.stack; }
    get current() { return this.stack.at(-1); }
    get previous() { return this.stack.at(-2); }
    get collapsed() {
        if (this.stack.length <= 2) return [];
        return this.stack.slice(0, -2).reverse();
    }
    get cap() { return this.maxDepth; }
    push(item) {
        const below = this.stack.at(-1);
        if (below) {
            this.stack[this.stack.length - 1] = {
                id: below.id, title: below.title, route: { ...below.route },
                url: below.url, isFormView: below.isFormView,
            };
        }
        this.stack.push(item);
        if (this.stack.length > this.maxDepth) this.stack.shift();
    }
    clear() { this.stack = []; }
    replace(items) { this.stack = items.slice(-this.maxDepth); }
    truncateTo(id) {
        const index = this.stack.findIndex((item) => item.id === id);
        if (index >= 0) this.stack = this.stack.slice(0, index + 1);
    }
    replaceCurrent(item) {
        if (this.stack.length > 0) this.stack[this.stack.length - 1] = item;
        else this.push(item);
    }
}

/** A trail kept for another page is not shown: top route must share action/method_action/id. */
export function trailMatchesRoute(items, route) {
    const top = items?.at(-1)?.route;
    return !!top && top.action === route.action && top.method_action === route.method_action && top.id === route.id;
}

/** History index past every entry a tab keeps a trail for. */
export function nextTrailIndex(keys) {
    const list = [...keys];
    return list.length ? Math.max(...list) + 1 : 0;
}

const storedTitle = (value) => typeof value === "string" && !!value.trim() && value.length <= NAV_MAX_TITLE
    && !/[\u0000-\u001f\u007f]/u.test(value);

/** Decode one stored trail crumb (`crumb` of navigation-store.ts) with a fixed origin. */
export function decodeStoredCrumb(raw, origin = "https://app.invalid") {
    if (!isRecord(raw)) return undefined;
    const { id, title, url, form } = raw;
    if (typeof id !== "string" || !/^[A-Za-z0-9:_-]{1,256}$/.test(id) || !storedTitle(title) || typeof form !== "boolean") return undefined;
    if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//")) return undefined;
    try {
        const route = parseRoute(new URL(url, origin));
        if (route.action === undefined) return undefined;
        return { id, title, route, url: routeUrl(route), isFormView: form };
    } catch { return undefined; }
}

/** Decode the tab navigation snapshot (trails only; invalid entries are skipped entry by entry). */
export function decodeNavigationSnapshot(text, uid, cap = 32) {
    if (typeof text !== "string" || text.length > NAV_MAX_STORED) return { trails: new Map(), actions: [] };
    let data;
    try { data = JSON.parse(text); } catch { return { trails: new Map(), actions: [] }; }
    if (!isRecord(data) || data["v"] !== 1 || data["uid"] !== uid || !Array.isArray(data["trails"])) {
        return { trails: new Map(), actions: [] };
    }
    const trails = new Map();
    for (const pair of data["trails"].slice(-NAV_MAX_ENTRIES)) {
        if (!Array.isArray(pair) || pair.length !== 2 || !Number.isSafeInteger(pair[0]) || pair[0] < 0 || !Array.isArray(pair[1])) continue;
        const items = pair[1].slice(-cap).map((crumb) => decodeStoredCrumb(crumb)).filter(Boolean);
        if (items.length) trails.set(pair[0], items);
    }
    const actions = [];
    if (Array.isArray(data["actions"])) {
        for (const pair of data["actions"].slice(-64)) {
            if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || !METHOD_ACTION_ID.test(pair[0])) continue;
            actions.push(pair);
        }
    }
    return { trails, actions };
}

/** Encode trails as the tab navigation snapshot writes them. */
export function encodeNavigationSnapshot(trails, uid, cap = 32) {
    const pairs = [...trails].map(([index, items]) => [
        index,
        items.slice(-cap).map((item) => ({ id: item.id, title: item.title, url: item.url, form: item.isFormView === true })),
    ]);
    return JSON.stringify({ v: 1, uid, trails: pairs, actions: [] });
}
