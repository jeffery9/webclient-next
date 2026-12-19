/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Statement-free OWL 3 port of the remaining pure decision logic of the WebClient Next
// webclient VIEW TYPES group. Sources (read-only, ERPForAll/addons/web/static/src/client):
// pivot.ts, pivot-view.ts, graph.ts, graph-view.ts, calendar.ts, calendar-view.ts,
// gantt.ts, gantt-view.ts, kanban.ts, kanban-columns.ts, kanban-scope.ts, hierarchy.ts,
// activity-view.ts, period-grid.ts, tree-editor-values.ts, tree-editor-fields.ts,
// list-groups.ts, list-group-model.ts, list-group-state.ts, list-tabs.ts, columns.ts,
// column-choices.ts and the calendar-projection registry.
// No @odoo / @web imports: every helper replays in plain Node.
// Calendar/Gantt range and step helpers plus address/pivot-address helpers already live in
// web_pure.js; they are imported/re-exported here, never duplicated.

import {
    ClientError,
    addressKey,
    readAddressKey,
    calendarRange,
    calendarStep,
    ganttPeriodRange,
    ganttStep,
    ganttRange,
    niceStep,
    GANTT_PAGE_SIZE,
    GANTT_MAX_BARS,
} from "./web_pure.js";

export {
    ClientError,
    addressKey,
    readAddressKey,
    calendarRange,
    calendarStep,
    ganttPeriodRange,
    ganttStep,
    ganttRange,
    niceStep,
    GANTT_PAGE_SIZE,
    GANTT_MAX_BARS,
};

// ---- shared bounded validators ---------------------------------------------------------
const refuse = (message) => { throw new ClientError("validation", message); };
const serverInvalid = (what) => { throw new ClientError("server", `Invalid ${what}.`); };
const unsupported = (message) => { throw new ClientError("unsupported", message); };
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const validObject = (value, label = "response") => {
    if (!isRecord(value)) throw new ClientError("server", `Invalid ${label}.`);
    return value;
};
const validText = (value, label) => {
    if (typeof value !== "string") throw new ClientError("server", `Invalid ${label}.`);
    return value;
};
const validArray = (value, label) => {
    if (!Array.isArray(value)) throw new ClientError("server", `Invalid ${label}.`);
    return value;
};
const validInteger = (value, label) => {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
        throw new ClientError("server", `Invalid ${label}.`);
    }
    return value;
};
const utf8Bytes = (value) => new TextEncoder().encode(value).length;
const byteText = (value, label, maxBytes) => {
    if (typeof value !== "string" || value.length > maxBytes || utf8Bytes(value) > maxBytes) {
        throw new ClientError("validation", `${label} must be text of at most ${maxBytes} bytes.`);
    }
    return value;
};

// ========================================================================================
// GROUP: list grouping -- list-groups.ts / list-group-state.ts / list-group-model.ts / list-tabs.ts
// ========================================================================================
export const LIST_GROUP_LIMITS = { maxGroups: 10_000, maxDomainTokens: 256, maxDomainDepth: 8, maxLabel: 4096, maxPath: 32, maxPathBytes: 2048 };

/** The label of a group: what the user reads on the row. An unset value reads "None". */
export function groupLabel(field, value) {
    switch (field.kind) {
        case "boolean":
            return typeof value === "boolean" ? value ? "Yes" : "No" : serverInvalid(`group value of ${field.name}`);
        case "selection": {
            if (value === false) return "None";
            const found = field.selection?.find(([key]) => key === value);
            return found ? found[1] : serverInvalid(`selection value of ${field.name}`);
        }
        case "many2one": {
            if (value === false) return "None";
            if (
                !Array.isArray(value) || value.length !== 2 || !Number.isSafeInteger(value[0])
                || typeof value[1] !== "string" && value[1] !== false
            ) return serverInvalid(`group value of ${field.name}`);
            return value[1] === false || value[1] === "" ? `#${value[0]}` : value[1];
        }
        case "integer": {
            if (value === false) return "None";
            return Number.isSafeInteger(value) ? String(value) : serverInvalid(`group value of ${field.name}`);
        }
        case "date":
        case "datetime": {
            if (value === false) return "None";
            if (
                !Array.isArray(value) || value.length !== 2 || typeof value[0] !== "string"
                || typeof value[1] !== "string" || !/^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}:\d{2})?$/.test(value[0])
            ) return serverInvalid(`group value of ${field.name}`);
            return value[1];
        }
        case "char": {
            if (value === false || value === "") return "None";
            return typeof value === "string" ? value : serverInvalid(`group value of ${field.name}`);
        }
    }
    return serverInvalid(`group value of ${field.name}`);
}

const domainDepth = (value, level = 0) => {
    if (!Array.isArray(value)) return level;
    if (level >= LIST_GROUP_LIMITS.maxDomainDepth || value.length > LIST_GROUP_LIMITS.maxDomainTokens) {
        return LIST_GROUP_LIMITS.maxDomainDepth + 1;
    }
    let deepest = level + 1;
    for (const item of value) {
        deepest = Math.max(deepest, domainDepth(item, level + 1));
        if (deepest > LIST_GROUP_LIMITS.maxDomainDepth) break;
    }
    return deepest;
};

/** Validate a `web_read_group` answer for a grouping by `field`: closed set of keys, checked values and counts. */
export function decodeGroups(raw, field, limit = LIST_GROUP_LIMITS.maxGroups, config) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return serverInvalid("group answer");
    const answer = raw;
    if (Object.keys(answer).some((key) => key !== "groups" && key !== "length")) return serverInvalid("group answer");
    const rows = answer["groups"], length = answer["length"];
    if (
        !Array.isArray(rows) || rows.length > Math.min(limit, LIST_GROUP_LIMITS.maxGroups)
        || typeof length !== "number" || !Number.isSafeInteger(length) || length < rows.length
    ) return serverInvalid("group answer");
    const spec = config?.spec ?? field.name;
    const aggregateKeys = new Set(
        config?.aggregates.flatMap((a) => [`${a.field}:${a.op}`, ...(a.currency ? [`${a.currency}:array_agg_distinct`] : [])]) ?? [],
    );
    const seen = new Set();
    const groups = rows.map((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) return serverInvalid("group");
        const row = item;
        if (Object.keys(row).some((key) => key !== spec && key !== "__count" && key !== "__extra_domain" && !aggregateKeys.has(key))) {
            return serverInvalid("group property");
        }
        const count = row["__count"], domain = row["__extra_domain"];
        if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) return serverInvalid("group count");
        if (!Array.isArray(domain) || domain.length > LIST_GROUP_LIMITS.maxDomainTokens || domainDepth(domain) > LIST_GROUP_LIMITS.maxDomainDepth) {
            return serverInvalid("group domain");
        }
        if (!Object.hasOwn(row, spec)) return serverInvalid(`group value of ${field.name}`);
        const value = row[spec];
        // A linked record is the same group when its name changes: key on the id alone.
        const key = JSON.stringify(["many2one", "date", "datetime"].includes(field.kind) && Array.isArray(value) ? value[0] : value);
        if (seen.has(key)) return serverInvalid("group list: duplicate group");
        seen.add(key);
        const label = groupLabel(field, value);
        if (label.length > LIST_GROUP_LIMITS.maxLabel) return serverInvalid("group label");
        if (config) {
            const aggregates = {};
            for (const a of config.aggregates) {
                const name = `${a.field}:${a.op}`, number = row[name];
                if (
                    number !== null && number !== false
                    && !(typeof number === "number" && Number.isFinite(number)
                        && (a.kind !== "integer" || a.op === "avg" || Number.isSafeInteger(number)))
                ) return serverInvalid(`aggregate ${name}`);
                aggregates[name] = number;
                if (a.currency) {
                    const cname = `${a.currency}:array_agg_distinct`, ids = row[cname];
                    if (
                        !Array.isArray(ids) || ids.length > LIST_GROUP_LIMITS.maxGroups
                        || ids.some((id) => id !== false && (!Number.isSafeInteger(id) || Number(id) <= 0))
                        || new Set(ids).size !== ids.length
                    ) return serverInvalid(`aggregate ${cname}`);
                    aggregates[cname] = ids;
                }
            }
            return { key, label, count, domain, value: JSON.parse(key), aggregates };
        }
        return { key, label, count, domain };
    });
    return { groups, length };
}

/** Pure parts of createGroupRow: accessible name, count text and arrow-key contract. */
export function groupRowAccessibleName(group, level = 1) {
    return `${group.label}, ${group.count} ${group.count === 1 ? "record" : "records"}${level > 1 ? `, level ${level}` : ""}`;
}
export function groupRowCountText(count) { return `(${count})`; }
export function groupRowToggleKey(eventKey, expanded) {
    return eventKey === "ArrowRight" && !expanded || eventKey === "ArrowLeft" && expanded;
}

// ---- list-group-state.ts ---------------------------------------------------------------
const listStateBad = () => { throw new ClientError("validation", "Invalid grouping state."); };
const pathSpec = (value) => typeof value === "string" && /^[a-z_][a-z0-9_]*(?::(?:day|week|month|quarter|year))?$/.test(value);
const natural = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const closedObject = (value, keys) => {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some((key) => !keys.includes(key))) {
        return listStateBad();
    }
    return value;
};

/** Internal paths admit long server labels; the complete saved state still has the 2048-byte shell bound. */
export function encodePath(path) {
    const bytes = new TextEncoder().encode(JSON.stringify(path));
    if (bytes.length > 32768) return listStateBad();
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodePath(encoded) {
    if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length > 43692) return listStateBad();
    let value;
    try {
        value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(
            Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
        ));
    } catch { return listStateBad(); }
    if (!Array.isArray(value) || !value.length || value.length > 32) return listStateBad();
    for (const part of value) {
        if (
            !Array.isArray(part) || part.length !== 2 || !pathSpec(part[0])
            || !(typeof part[1] === "string" || typeof part[1] === "boolean"
                || typeof part[1] === "number" && Number.isSafeInteger(part[1]))
        ) return listStateBad();
    }
    if (encodePath(value) !== encoded) return listStateBad();
    return value;
}
/** Legacy arrays carry dimensions only; the versioned object additionally carries open branches and paging. */
export function decodeListState(raw) {
    const value = Array.isArray(raw)
        ? { v: 1, by: raw, offset: 0, order: "", open: [] }
        : closedObject(raw, ["v", "by", "offset", "order", "open", ...(raw && typeof raw === "object" && "limit" in raw ? ["limit"] : [])]);
    const by = value["by"], open = value["open"], order = value["order"];
    if (
        value["v"] !== 1 || !Array.isArray(by) || by.length > 32 || !by.every(pathSpec)
        || new Set(by).size !== by.length || !natural(value["offset"]) || typeof order !== "string"
        || order.length > 256 || order !== "" && !/^[a-z_][a-z0-9_]* (asc|desc)$/.test(order)
        || !Array.isArray(open) || open.length > 32
    ) return listStateBad();
    const seen = new Set();
    const opened = open.map((item) => {
        const entry = closedObject(item, ["path", "offset"]), path = entry["path"];
        if (typeof path !== "string" || !natural(entry["offset"]) || seen.has(path)) return listStateBad();
        const parts = decodePath(path);
        if (parts.length > by.length || parts.some(([field], index) => field !== by[index])) return listStateBad();
        seen.add(path);
        return { path, offset: entry["offset"] };
    });
    const limit = value["limit"];
    if (limit !== undefined && (!natural(limit) || limit === 0)) return listStateBad();
    const result = {
        v: 1, by: [...by], offset: value["offset"], order, open: opened,
        ...(typeof limit === "number" ? { limit } : {}),
    };
    if (new TextEncoder().encode(JSON.stringify(result)).length > 2048) return listStateBad();
    return result;
}

// ---- list-group-model.ts ---------------------------------------------------------------
const groupModelBad = () => { throw new ClientError("server", "Invalid group records."); };

/** Owns only one captured search/context generation; disposing it invalidates every in-flight branch. */
export class ListGroupModel {
    constructor(config) {
        this.config = config;
        this.roots = [];
        this.dead = false;
    }
    nodes(raw, depth, parent) {
        const dimension = this.config.dimensions[depth];
        if (!dimension) throw new ClientError("validation", "Invalid group depth.");
        return decodeGroups(raw, dimension.field, this.config.limit, { spec: dimension.spec, aggregates: this.config.aggregates }).groups.map((group) => ({
            group,
            path: encodePath([...(parent ? decodePath(parent.path) : []), [dimension.spec, group.value]]),
            depth,
            domain: [...(parent?.domain ?? []), ...group.domain],
            expanded: false, busy: false, offset: 0, total: 0, children: [], records: [], token: 0,
        }));
    }
    adopt(raw) { this.roots = this.nodes(raw, 0); }
    opened() {
        const result = [];
        const visit = (nodes) => {
            for (const node of nodes) {
                if (node.expanded) { result.push({ path: node.path, offset: node.offset }); visit(node.children); }
            }
        };
        visit(this.roots);
        return result;
    }
    proposed(node, offset, expanded) {
        const path = decodePath(node.path);
        const result = this.opened().filter((entry) => {
            const other = decodePath(entry.path);
            return !(other.length >= path.length && path.every((part, index) => JSON.stringify(part) === JSON.stringify(other[index])));
        });
        if (expanded) result.push({ path: node.path, offset });
        return result;
    }
    close(node) {
        this.config.accept?.(this.proposed(node, node.offset, false));
        this.invalidate(node);
        node.expanded = false;
        node.children = [];
        node.records = [];
        delete node.error;
    }
    invalidate(node) {
        node.token++;
        node.busy = false;
        for (const child of node.children) this.invalidate(child);
    }
    async open(node) {
        if (!node.busy && !node.expanded) await this.page(node, node.offset);
    }
    async page(node, offset) {
        if (this.dead || node.busy) return;
        if (!Number.isSafeInteger(offset) || offset < 0) throw new ClientError("validation", "Invalid group page.");
        this.config.accept?.(this.proposed(node, offset, true));
        const token = ++node.token;
        node.busy = true;
        delete node.error;
        const leaf = node.depth + 1 === this.config.dimensions.length;
        try {
            const read = (from) => leaf
                ? this.config.records(node.domain, from)
                : this.config.groups(node.domain, this.config.dimensions.slice(node.depth + 1).map((d) => d.spec), from);
            let raw = await read(offset);
            if (this.dead || node.token !== token) return;
            const length = (answer) => {
                if (!answer || typeof answer !== "object" || Array.isArray(answer)) return groupModelBad();
                const value = answer["length"];
                return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : groupModelBad();
            };
            let total = length(raw);
            if (offset > 0 && offset >= total) {
                offset = total ? Math.floor((total - 1) / this.config.limit) * this.config.limit : 0;
                raw = await read(offset);
                if (this.dead || node.token !== token) return;
                total = length(raw);
            }
            let records = [], children = [];
            if (leaf) {
                const value = raw["records"];
                if (
                    !Array.isArray(value) || value.length > this.config.limit || value.length > total
                    || value.some((row) => !row || typeof row !== "object"
                        || !Number.isSafeInteger(row["id"]) || Number(row["id"]) <= 0)
                ) return groupModelBad();
                records = value;
            } else children = this.nodes(raw, node.depth + 1, node);
            this.config.accept?.(this.proposed(node, offset, true));
            for (const child of node.children) this.invalidate(child);
            Object.assign(node, { offset, total, records, children, expanded: true });
        } catch (error) {
            if (this.dead || node.token !== token) return;
            for (const child of node.children) this.invalidate(child);
            node.children = [];
            node.records = [];
            node.error = error instanceof Error ? error.message : String(error);
            throw error;
        } finally { if (node.token === token) node.busy = false; }
    }
    async restore(open) {
        const missing = [];
        const failures = [];
        for (let depth = 1; depth <= this.config.dimensions.length && !this.dead; depth++) {
            const entries = open.filter((entry) => decodePath(entry.path).length === depth);
            const outcomes = await Promise.allSettled(entries.map(async (entry) => {
                const parts = decodePath(entry.path);
                let nodes = this.roots, found;
                for (let i = 0; i < parts.length; i++) {
                    found = nodes.find((node) => node.path === encodePath(parts.slice(0, i + 1)));
                    if (!found || i + 1 < parts.length && !found.expanded) { found = undefined; break; }
                    nodes = found.children;
                }
                if (!found) { missing.push(entry.path); return; }
                try { await this.page(found, entry.offset); }
                catch (error) {
                    throw new ClientError("server", `${found.group.label}: ${error instanceof Error ? error.message : String(error)}`);
                }
            }));
            for (const result of outcomes) {
                if (result.status === "rejected") failures.push(result.reason instanceof Error ? result.reason.message : String(result.reason));
            }
        }
        if (failures.length) throw new ClientError("server", `Could not reopen ${failures.join("; ")}`);
        return missing;
    }
    dispose() { this.dead = true; for (const root of this.roots) this.invalidate(root); }
}

// ---- list-tabs.ts ----------------------------------------------------------------------
function selectionTabInvalid(message) { throw new ClientError("server", message); }

/** Validate the bounded opt-in contract independently of visible field names. */
export function validateSelectionTabField(field) {
    if (field.kind !== "selection" || !field.selection || field.selection.length < 1 || field.selection.length > 32) {
        selectionTabInvalid("List tabs require 1–32 declared selection choices.");
    }
    const keys = new Set(), encoder = new TextEncoder();
    for (const [key, label] of field.selection) {
        if (
            !key.trim() || !label.trim() || encoder.encode(key).length > 256
            || encoder.encode(label).length > 256 || keys.has(key)
        ) selectionTabInvalid("List tab choices require distinct nonempty keys and nonempty labels of at most 256 bytes.");
        keys.add(key);
    }
}
/** Decode one authorized grouped read; omitted declared groups mean zero, malformed reads never do. */
export function decodeSelectionCounts(raw, field) {
    validateSelectionTabField(field);
    if (!Array.isArray(raw) || raw.length > field.selection.length + 1) selectionTabInvalid("Invalid selection tab groups.");
    const values = new Map(field.selection.map(([key]) => [key, 0])), seen = new Set();
    let total = 0, unset = 0;
    for (const item of raw) {
        if (item === null || typeof item !== "object" || Array.isArray(item)) selectionTabInvalid("Invalid selection tab group.");
        const row = item;
        if (Object.keys(row).some((key) => key !== field.name && key !== "__count" && key !== "__extra_domain")) {
            selectionTabInvalid("Unknown selection tab count property.");
        }
        const key = row[field.name], count = row["__count"];
        if (typeof key !== "string" && key !== false) selectionTabInvalid("Invalid selection tab group value.");
        if (key === false && field.required) selectionTabInvalid("Required selection tab field returned an unset group.");
        if (typeof key === "string" && !values.has(key)) selectionTabInvalid(`Unknown selection tab group: ${key}.`);
        if (seen.has(key)) selectionTabInvalid("Duplicate selection tab group.");
        if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) selectionTabInvalid("Invalid selection tab count.");
        if (!Number.isSafeInteger(total + count)) selectionTabInvalid("Selection tab total exceeds the browser safe integer range.");
        seen.add(key); total += count;
        if (key === false) unset = count;
        else values.set(key, count);
    }
    return { total, values, unset };
}
export function listTabChoices(field) {
    validateSelectionTabField(field);
    return [
        { token: undefined, label: "All", value: undefined },
        ...field.selection.map(([value, label]) => ({ token: `value:${value}`, label, value })),
    ];
}
export function listTabRowDomain(field, selected, base) {
    const choices = listTabChoices(field);
    const choice = choices.find((item) => item.token === selected);
    if (!choice) throw new ClientError("validation", "Invalid list tab selection.");
    return choice.value === undefined ? [...base] : [...base, [field.name, "=", choice.value]];
}
export function listTabKeyTarget(eventKey, visible, currentIndex) {
    const position = visible.indexOf(currentIndex);
    if (position < 0) return undefined;
    if (eventKey === "ArrowRight") return visible[(position + 1) % visible.length];
    if (eventKey === "ArrowLeft") return visible[(position + visible.length - 1) % visible.length];
    if (eventKey === "Home") return visible[0];
    if (eventKey === "End") return visible.at(-1);
    return undefined;
}
export function listTabVisibility(choices, counts, expand) {
    return choices.map((choice) => !expand && choice.value !== undefined && counts.values.get(choice.value) === 0);
}
export function reconcileListTabState(choices, counts, selected, expand) {
    const hidden = listTabVisibility(choices, counts, expand);
    const current = choices.findIndex((choice) => choice.token === selected);
    if (current >= 0 && !hidden[current]) return { hidden, reset: false, selected };
    return { hidden, reset: true, selected: undefined };
}

// ========================================================================================
// GROUP: pivot -- pivot.ts / pivot-view.ts pure parts
// ========================================================================================
export const PIVOT_INTERVALS = ["day", "week", "month", "quarter", "year"];
export const PIVOT_MAX_LEVELS = 6;
export const PIVOT_MAX_MEASURES = 16;
const PIVOT_KINDS = ["boolean", "char", "integer", "selection", "many2one", "date", "datetime"];
const PIVOT_MAX_DOMAIN_TOKENS = 256;
const PIVOT_MAX_LABEL = 4096;
export const COUNT = { id: "__count", label: "Count", spec: "__count", kind: "integer" };

const pivotIsDate = (field) => field.kind === "date" || field.kind === "datetime";
export const specOf = (field) => field.interval ? `${field.name}:${field.interval}` : field.name;
/** What a grouping groups by, whatever way it was written: a date with no interval groups by month. */
export const groupingKey = (field) => pivotIsDate(field) ? `${field.name}:${field.interval ?? "month"}` : field.name;

export function resolveSpec(spec, groupable) {
    if (typeof spec !== "string") return refuse("A pivot grouping must be a field name.");
    const [name, interval, ...rest] = spec.split(":");
    const base = groupable.get(name);
    if (!base || rest.length) return refuse(`The pivot cannot group by ${spec}.`);
    if (!pivotIsDate(base)) {
        return interval === undefined ? { ...base, interval: null } : refuse(`${base.label} is not a date field, so ${spec} has no interval.`);
    }
    if (interval !== undefined && !PIVOT_INTERVALS.includes(interval)) {
        return refuse(`${spec} names an interval that is not one of ${PIVOT_INTERVALS.join(", ")}.`);
    }
    return { ...base, interval: interval ?? "month" };
}

/** What `fields_get` says: the fields a header can expand by and the fields that can be summed. */
export function decodePivotFields(raw) {
    if (!isRecord(raw) || Object.keys(raw).length > 4096) return serverInvalid("field list");
    const groupable = new Map(), measures = [];
    for (const [name, value] of Object.entries(raw)) {
        if (!/^[a-z_][a-z0-9_]*$/.test(name) || !isRecord(value)) return serverInvalid("field description");
        const label = value.string, type = value.type, flag = value.groupable, aggregator = value.aggregator;
        if (typeof label !== "string" || typeof type !== "string" || typeof flag !== "boolean") {
            return serverInvalid(`description of field ${name}`);
        }
        if (flag && name !== "id" && PIVOT_KINDS.includes(type)) {
            let selection = null;
            if (type === "selection") {
                const pairs = value["selection"];
                if (!Array.isArray(pairs) || pairs.length > 1024) return serverInvalid(`selection of field ${name}`);
                selection = pairs.map((pair) => Array.isArray(pair) && pair.length === 2
                    && typeof pair[0] === "string" && typeof pair[1] === "string"
                    ? [pair[0], pair[1]] : serverInvalid(`selection of field ${name}`));
            }
            groupable.set(name, { name, label, kind: type, selection, interval: null });
        }
        if (aggregator === "sum" && (type === "integer" || type === "float" || type === "monetary") && name !== "id") {
            measures.push({ id: name, label, spec: `${name}:sum`, kind: type === "integer" ? "integer" : "float" });
        }
    }
    measures.sort((a, b) => a.label.localeCompare(b.label));
    return { groupable, measures };
}

/** The pivot arch as the server delivered it (`pivot` root, `pivot_field` children) and the field list. */
export function readPivotView(view, catalogue) {
    const root = view.nodes[0];
    if (view.type !== "pivot" || !root || root.kind !== "pivot") return serverInvalid("pivot view");
    const axes = { row: [], col: [] }, declared = [];
    for (const child of root.children) {
        if (child.kind !== "pivot_field") return serverInvalid("pivot child");
        if (child.role === "measure") declared.push(child); else axes[child.role].push(child);
    }
    const grouping = (node) => {
        const field = node.field;
        if (!PIVOT_KINDS.includes(field.kind)) {
            return unsupported(`Grouping by ${node.label} (a ${field.kind} field) is not available in the pivot view.`);
        }
        const interval = pivotIsDate(field) ? node.interval ?? "month" : null;
        return { name: field.name, label: node.label, kind: field.kind, selection: field.selection, interval };
    };
    const measureOf = (node) => {
        const kind = node.field.kind;
        if (kind !== "integer" && kind !== "float" && kind !== "monetary") {
            return unsupported(`The measure ${node.label} (a ${kind} field) is not available in the pivot view.`);
        }
        return { id: node.field.name, label: node.label, spec: `${node.field.name}:sum`, kind: kind === "integer" ? "integer" : "float" };
    };
    const named = declared.map(measureOf);
    if (new Set(named.map((measure) => measure.id)).size !== named.length) return serverInvalid("pivot measures: a field is declared twice");
    const byId = new Map(catalogue.measures.map((measure) => [measure.id, measure]));
    for (const measure of named) byId.set(measure.id, measure);
    const initial = named.map((measure) => measure.id);
    if (!initial.length || root.displayQuantity) initial.unshift(COUNT.id);
    let defaultOrder = null;
    if (root.defaultOrder !== null && root.defaultOrder !== undefined) {
        const [measure, direction] = root.defaultOrder.split(" ");
        if (measure === COUNT.id || byId.has(measure)) defaultOrder = { measure, desc: direction === "desc" };
    }
    return {
        rows: axes.row.map(grouping),
        cols: axes.col.map(grouping),
        measures: [COUNT, ...[...byId.values()].sort((a, b) => a.label.localeCompare(b.label))],
        initial,
        disableLinking: root.disableLinking,
        defaultOrder,
        groupable: catalogue.groupable,
        items: catalogue.items ?? [],
    };
}

/** The context keys `pivot_measures`, `pivot_row_groupby` and `pivot_column_groupby`. */
export function applyContext(config, context) {
    const list = (key, max) => {
        if (!Object.hasOwn(context, key)) return undefined;
        const value = context[key];
        if (!Array.isArray(value) || value.length > max || value.some((item) => typeof item !== "string")) {
            return refuse(`The context key ${key} must be a list of at most ${max} names.`);
        }
        return value;
    };
    const rows = list("pivot_row_groupby", PIVOT_MAX_LEVELS);
    const cols = list("pivot_column_groupby", PIVOT_MAX_LEVELS);
    const measures = list("pivot_measures", PIVOT_MAX_MEASURES);
    if (!rows && !cols && !measures) return config;
    const known = new Set(config.measures.map((measure) => measure.id));
    for (const id of measures ?? []) {
        if (!known.has(id)) refuse(`The context key pivot_measures names ${id}, which is not a measure of this model.`);
    }
    const twice = (measures ?? []).find((id, index, all) => all.indexOf(id) !== index);
    if (twice !== undefined) refuse(`The context key pivot_measures names ${twice} twice.`);
    return {
        ...config,
        rows: rows ? rows.map((spec) => resolveSpec(spec, config.groupable)) : config.rows,
        cols: cols ? cols.map((spec) => resolveSpec(spec, config.groupable)) : config.cols,
        initial: measures ?? config.initial,
    };
}

// ---- pivot model math ----
const pk = (path) => path.join("\u0000");
const cellKey = (row, col) => `${pk(row)}\u0001${pk(col)}`;
const emptyPart = () => ({ heads: [new Map(), new Map()], domains: [new Map(), new Map()], cells: new Map(), covered: [] });
const emptyHeld = () => ({ ...emptyPart(), covered: new Set(), aggregates: [] });
const cloneAxis = (axis) => ({ ...axis, levels: [...axis.levels], open: new Map(axis.open) });
const cloneState = (state) => ({
    axes: [cloneAxis(state.axes[0]), cloneAxis(state.axes[1])],
    active: [...state.active],
    sort: state.sort && { ...state.sort, path: [...state.sort.path] },
});
const used = (axis) => axis.all ? axis.levels.length
    : axis.open.size ? 1 + Math.max(...[...axis.open.values()].map((path) => path.length)) : 0;
const covKey = (axes, plan, res) =>
    `${axes[0].levels.slice(0, plan.r).map(specOf).join(",")}\u0002${axes[1].levels.slice(0, plan.c).map(specOf).join(",")}\u0002${res ? `${res.axis}:${pk(res.path)}` : ""}`;
const keyOf = (field, value) => {
    if ((field.kind === "many2one" || pivotIsDate(field)) && Array.isArray(value)) return JSON.stringify(value[0]);
    return JSON.stringify(value);
};
const labelOf = (field, value) => {
    if (pivotIsDate(field)) {
        if (value === false) return "None";
        if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== "string" || typeof value[1] !== "string") {
            return serverInvalid(`group value of ${field.name}`);
        }
        return value[1];
    }
    return groupLabel(field, value);
};

/** Validate the answer of `formatted_read_grouping_sets`: one list of rows per requested set. */
export function decodePivotAnswer(raw, plans, axes, aggregates, limits) {
    if (!Array.isArray(raw) || raw.length !== plans.length) return serverInvalid("pivot answer");
    const part = emptyPart();
    plans.forEach((plan, index) => {
        const rows = raw[index];
        if (!Array.isArray(rows)) return serverInvalid("pivot answer");
        const fields = [...axes[0].slice(0, plan.r), ...axes[1].slice(0, plan.c)];
        const bound = plan.r === 0 || plan.c === 0 ? limits.maxGroups : limits.maxCells;
        if (rows.length > bound) {
            const names = fields.map((field) => field.label).join(" and ");
            return refuse(plan.r === 0 || plan.c === 0
                ? `Grouping by ${names || "the Total"} returns more than ${limits.maxGroups} groups, the most the pivot view shows (set in Settings: Pivot view, most groups). Pick another field or narrow the search.`
                : `Grouping by ${names} gives more than ${limits.maxCells} cells, the most the pivot view holds (set in Settings: Pivot view, most cells). Pick another field or narrow the search.`);
        }
        const allowed = new Set([...fields.map(specOf), "__extra_domain", ...aggregates]);
        part.covered.push(`${plan.r}:${plan.c}`);
        const seen = new Set();
        for (const item of rows) {
            if (!isRecord(item)) return serverInvalid("pivot group");
            if (Object.keys(item).some((key) => !allowed.has(key))) return serverInvalid("pivot group property");
            const domain = item["__extra_domain"];
            if (!Array.isArray(domain) || domain.length > PIVOT_MAX_DOMAIN_TOKENS) return serverInvalid("pivot group domain");
            const keys = [], labels = [];
            for (const field of fields) {
                const spec = specOf(field);
                if (!Object.hasOwn(item, spec)) return serverInvalid(`pivot group value of ${spec}`);
                const label = labelOf(field, item[spec]);
                if (label.length > PIVOT_MAX_LABEL) return serverInvalid("pivot group label");
                keys.push(keyOf(field, item[spec]));
                labels.push(label);
            }
            const values = new Map();
            for (const spec of aggregates) {
                const value = item[spec];
                if (spec === "__count" && !(typeof value === "number" && Number.isSafeInteger(value) && value >= 0)) {
                    return serverInvalid("pivot group count");
                }
                if (value === null || value === false) values.set(spec, null);
                else if (typeof value === "number" && Number.isFinite(value)) values.set(spec, value);
                else return serverInvalid(`pivot value of ${spec}`);
            }
            const whole = keys.join("\u0000");
            if (seen.has(whole)) return serverInvalid("pivot group list: duplicate group");
            seen.add(whole);
            const rowPath = keys.slice(0, plan.r), colPath = keys.slice(plan.r);
            part.cells.set(cellKey(rowPath, colPath), { values });
            if (plan.c === 0 && plan.r > 0) {
                const parent = pk(rowPath.slice(0, -1)), list = part.heads[0].get(parent) ?? [];
                list.push({ key: rowPath[rowPath.length - 1], label: labels[plan.r - 1], domain });
                part.heads[0].set(parent, list);
                part.domains[0].set(pk(rowPath), domain);
            } else if (plan.r === 0 && plan.c > 0) {
                const parent = pk(colPath.slice(0, -1)), list = part.heads[1].get(parent) ?? [];
                list.push({ key: colPath[colPath.length - 1], label: labels[plan.c - 1], domain });
                part.heads[1].set(parent, list);
                part.domains[1].set(pk(colPath), domain);
            } else if (plan.r === 0 && plan.c === 0) {
                part.domains[0].set("", domain);
                part.domains[1].set("", domain);
            }
        }
        return undefined;
    });
    return part;
}

export const PIVOT_PARAMS = ["pivot_rows", "pivot_cols", "pivot_measures", "pivot_open", "pivot_sort"];

/** The state a model starts from: the arch's, or the address's. `open: null` expands every level. */
export function pivotArchState(config) {
    return {
        rows: config.rows, cols: config.cols, open: null, active: config.initial,
        sort: config.defaultOrder && { measure: config.defaultOrder.measure, path: [], desc: config.defaultOrder.desc },
    };
}

const repeated = (axis, field) => `These ${axis === "row" ? "rows" : "columns"} are already grouped by ${field.label}${field.interval ? ` (${field.interval})` : ""}. Choose another ${field.interval ? "field or period" : "field"}.`;
const declaredTwice = (axis, field) => `This pivot is set to group its ${axis === "row" ? "rows" : "columns"} by ${field.label}${field.interval ? ` (${field.interval})` : ""} twice. Remove one of the two from the view, the action's context or the page address.`;
const refuseRepeated = (levels, axis, message = repeated) => {
    const seen = new Set();
    for (const level of levels) {
        if (seen.has(groupingKey(level))) refuse(message(axis, level));
        seen.add(groupingKey(level));
    }
};

export class PivotModel {
    constructor(config, call, currentDomain, limits, initial = pivotArchState(config), accept = () => undefined) {
        if (initial.rows.length > PIVOT_MAX_LEVELS || initial.cols.length > PIVOT_MAX_LEVELS) {
            refuse(`The pivot groups by at most ${PIVOT_MAX_LEVELS} fields on an axis.`);
        }
        if (initial.active.length > PIVOT_MAX_MEASURES) refuse(`The pivot shows at most ${PIVOT_MAX_MEASURES} measures.`);
        refuseRepeated(initial.rows, "row", declaredTwice);
        refuseRepeated(initial.cols, "col", declaredTwice);
        for (const id of initial.active) {
            if (!config.measures.some((measure) => measure.id === id)) refuse(`Unknown pivot measure ${id}.`);
        }
        const axis = (levels, open) => {
            const map = new Map();
            for (const path of open ?? []) {
                if (path.length >= levels.length) refuse("The address expands a header deeper than its groupings.");
                map.set(pk(path), path);
            }
            return { levels: [...levels], open: map, all: open === undefined, full: open === undefined };
        };
        this.config = config;
        this.call = call;
        this.currentDomain = currentDomain;
        this.limits = limits;
        this.accept = accept;
        this.state = {
            axes: [axis(initial.rows, initial.open?.row), axis(initial.cols, initial.open?.col)],
            active: [...initial.active],
            sort: initial.sort,
        };
        this.held = emptyHeld();
        this.heldDomain = [];
        this.tail = Promise.resolve();
        this.stale = false;
        this.dead = false;
        this.defaults = {
            rows: config.rows.map(specOf).join(","),
            cols: config.cols.map(specOf).join(","),
            measures: config.initial.join(","),
            sort: JSON.stringify(pivotArchState(config).sort),
        };
    }
    get active() { return this.state.active; }
    get sort() { return this.state.sort; }
    levelAt(axis, depth) { return this.state.axes[axis === "row" ? 0 : 1].levels[depth]; }
    get levelCount() { return { row: this.state.axes[0].levels.length, col: this.state.axes[1].levels.length }; }
    dispose() { this.dead = true; }
    enqueue(job) {
        const run = this.tail.then(() => this.dead ? undefined : job());
        this.tail = run.catch(() => undefined);
        return run;
    }
    aggregatesOf(active, sort) {
        const ids = sort ? [...active, sort.measure] : active;
        return [...new Set(["__count", ...ids.flatMap((id) => this.config.measures.find((measure) => measure.id === id)?.spec ?? [])])];
    }
    load() { return this.enqueue(() => this.reload(this.state, true)); }
    snapshotOf(state) {
        const raw = (path) => path.map((key) => JSON.parse(key));
        const [rows, cols] = state.axes;
        return {
            rows: rows.levels.map(specOf),
            cols: cols.levels.map(specOf),
            open: { row: [...rows.open.values()].map(raw), col: [...cols.open.values()].map(raw) },
            measures: [...state.active],
            sort: state.sort && { measure: state.sort.measure, desc: state.sort.desc, path: raw(state.sort.path) },
            layoutDefault: rows.full && cols.full
                && rows.levels.map(specOf).join(",") === this.defaults.rows
                && cols.levels.map(specOf).join(",") === this.defaults.cols,
            measuresDefault: state.active.join(",") === this.defaults.measures,
            sortDefault: JSON.stringify(state.sort) === this.defaults.sort,
        };
    }
    snapshot() { return this.snapshotOf(this.state); }
    checkOpen(state) {
        const open = state.axes[0].open.size + state.axes[1].open.size;
        if (open > this.limits.maxOpen) {
            refuse(`More than ${this.limits.maxOpen} headers would stay expanded, the most the pivot view allows (set in Settings: Pivot view, most headers that may stay expanded). Collapse some headers first.`);
        }
    }
    plans(rowsUsed, colsUsed) {
        const plans = [];
        for (let r = 0; r <= rowsUsed; r++) for (let c = 0; c <= colsUsed; c++) plans.push({ r, c });
        return plans;
    }
    async read(plans, axes, aggregates, domain) {
        const levels = [axes[0].levels, axes[1].levels];
        const groupingSets = plans.map((plan) => [...levels[0].slice(0, plan.r), ...levels[1].slice(0, plan.c)].map(specOf));
        const answer = await this.call({ groupingSets, aggregates, domain });
        return decodePivotAnswer(answer, plans, levels, aggregates, this.limits);
    }
    merge(held, part, axes, res) {
        for (const axis of [0, 1]) {
            for (const [parent, list] of part.heads[axis]) held.heads[axis].set(parent, list);
            for (const [path, domain] of part.domains[axis]) held.domains[axis].set(path, domain);
        }
        for (const [key, cell] of part.cells) held.cells.set(key, cell);
        for (const plan of part.covered) {
            const [r, c] = plan.split(":").map(Number);
            held.covered.add(covKey(axes, { r, c }, res));
        }
    }
    settleOpen(axis, index, held) {
        const open = new Map();
        const walk = (path) => {
            const here = pk(path);
            if (path.length >= axis.levels.length || !(axis.all || axis.open.has(here))) return;
            open.set(here, path);
            if (open.size > this.limits.maxOpen) {
                refuse(`The table would have more than ${this.limits.maxOpen} expanded headers, the most the pivot view allows (set in Settings: Pivot view, most headers that may stay expanded). Group by fewer fields or narrow the search.`);
            }
            for (const child of held.heads[index].get(here) ?? []) walk([...path, child.key]);
        };
        walk([]);
        axis.open = open;
        axis.all = false;
    }
    async reload(next, fresh = false) {
        const state = cloneState(next);
        const aggregates = this.aggregatesOf(state.active, state.sort);
        const domain = this.currentDomain();
        const plans = this.plans(used(state.axes[0]), used(state.axes[1]));
        let part;
        try { part = await this.read(plans, state.axes, aggregates, domain); }
        catch (error) { if (!this.dead) this.stale = true; throw error; }
        if (this.dead) return;
        try {
            const held = emptyHeld();
            this.merge(held, part, state.axes, null);
            held.aggregates = aggregates;
            this.settleOpen(state.axes[0], 0, held);
            this.settleOpen(state.axes[1], 1, held);
            this.checkOpen(state);
            if (held.cells.size > this.limits.maxCells) {
                refuse(`The table would have more than ${this.limits.maxCells} cells, the most the pivot view holds (set in Settings: Pivot view, most cells). Group by fewer fields or narrow the search.`);
            }
            this.accept(this.snapshotOf(state));
            this.held = held;
            this.heldDomain = domain;
            this.state = state;
            this.stale = false;
        } catch (error) {
            if (fresh || JSON.stringify(domain) !== JSON.stringify(this.heldDomain)) this.stale = true;
            throw error;
        }
    }
    missing(state) {
        const groups = new Map();
        const need = (res, plan) => {
            if (this.held.covered.has(covKey(state.axes, plan, res)) || this.held.covered.has(covKey(state.axes, plan, null))) return;
            const id = res ? `${res.axis}:${pk(res.path)}` : "";
            const group = groups.get(id) ?? { res, plans: new Map() };
            group.plans.set(`${plan.r}:${plan.c}`, plan);
            groups.set(id, group);
        };
        const rows = state.axes[0], cols = state.axes[1];
        need(null, { r: 0, c: 0 });
        const opened = (axis) => [...state.axes[axis].open]
            .filter(([key]) => !this.state.axes[axis].open.has(key))
            .map(([, path]) => path);
        for (const path of opened(0)) {
            for (let c = 0; c <= used(cols); c++) need(path.length ? { axis: 0, path } : null, { r: path.length + 1, c });
        }
        for (const path of opened(1)) {
            for (let r = 0; r <= used(rows); r++) need(path.length ? { axis: 1, path } : null, { r, c: path.length + 1 });
        }
        return [...groups.values()];
    }
    async transition(next, options = {}) {
        this.checkOpen(next);
        this.accept(this.snapshotOf(next));
        const spec = (id) => this.config.measures.find((measure) => measure.id === id).spec;
        if (options.full || this.stale || next.active.some((id) => !this.held.aggregates.includes(spec(id)))) return this.reload(next);
        const fetched = [];
        for (const group of this.missing(next)) {
            let domain = this.heldDomain;
            if (group.res) {
                const own = this.held.domains[group.res.axis].get(pk(group.res.path));
                if (!own) return serverInvalid("pivot header: its records are not known");
                domain = [...this.heldDomain, ...own];
            }
            fetched.push({ part: await this.read([...group.plans.values()], next.axes, this.held.aggregates, domain), res: group.res });
            if (this.dead) return;
        }
        let added = 0;
        for (const { part } of fetched) for (const key of part.cells.keys()) if (!this.held.cells.has(key)) added++;
        if (this.held.cells.size + added > this.limits.maxCells) {
            refuse(`The table would have more than ${this.limits.maxCells} cells, the most the pivot view holds (set in Settings: Pivot view, most cells). Collapse some headers or narrow the search.`);
        }
        for (const { part, res } of fetched) this.merge(this.held, part, next.axes, res);
        this.state = next;
    }
    async applyNow(edit, options) {
        const next = cloneState(this.state);
        edit(next);
        const before = this.state.axes.map((axis) => axis.levels.length);
        await this.transition(next, options);
        if (this.dead || this.state !== next) return;
        next.axes.forEach((axis, index) => {
            if (axis.levels.length < before[index]) this.purge(index, axis.levels.length);
        });
    }
    change(edit, options) { return this.enqueue(() => this.applyNow(edit, options)); }
    purge(axis, levels) {
        const length = (path) => path === "" ? 0 : path.split("\u0000").length;
        for (const key of [...this.held.cells.keys()]) {
            if (length(key.split("\u0001")[axis]) > levels) this.held.cells.delete(key);
        }
        for (const parent of [...this.held.heads[axis].keys()]) {
            if (length(parent) >= levels) this.held.heads[axis].delete(parent);
        }
        for (const path of [...this.held.domains[axis].keys()]) {
            if (length(path) > levels) this.held.domains[axis].delete(path);
        }
        for (const key of [...this.held.covered]) {
            const specs = key.split("\u0002")[axis];
            if ((specs === "" ? 0 : specs.split(",").length) > levels) this.held.covered.delete(key);
        }
    }
    expandEdit(axis, path, field) {
        return (state) => {
            const target = state.axes[axis === "row" ? 0 : 1], depth = path.length;
            if (target.open.has(pk(path))) return;
            if (field && target.levels[depth] && specOf(target.levels[depth]) !== specOf(field)) {
                refuse(`This header is already grouped by ${target.levels[depth].label}; collapse the headers at that depth to choose another field.`);
            }
            if (!target.levels[depth]) {
                if (!field) return refuse("Choose a field to expand this header by.");
                if (depth !== target.levels.length) return refuse("A header can only be expanded one level deeper than the groupings so far.");
                if (depth >= PIVOT_MAX_LEVELS) return refuse(`The pivot groups by at most ${PIVOT_MAX_LEVELS} fields on an axis.`);
                if (target.levels.some((level) => groupingKey(level) === groupingKey(field))) return refuse(repeated(axis, field));
                target.levels.push(field);
            }
            target.open.set(pk(path), [...path]);
            target.full = false;
        };
    }
    collapseEdit(axis, path) {
        return (state) => {
            const target = state.axes[axis === "row" ? 0 : 1];
            if (!target.open.has(pk(path))) return;
            for (const [key, open] of target.open) {
                if (open.length >= path.length && path.every((item, i) => open[i] === item)) target.open.delete(key);
            }
            target.levels.length = Math.min(target.levels.length, used(target));
            target.full = false;
            if (axis === "col" && state.sort && state.sort.path.length > path.length && path.every((item, i) => state.sort.path[i] === item)) {
                state.sort = null;
            }
        };
    }
    expand(axis, path, field) { return this.change(this.expandEdit(axis, path, field)); }
    collapse(axis, path) { return this.change(this.collapseEdit(axis, path)); }
    setOpen(axis, path, open, field) {
        return this.enqueue(async () => {
            if (this.state.axes[axis === "row" ? 0 : 1].open.has(pk(path)) === open) return;
            await this.applyNow(open ? this.expandEdit(axis, path, field) : this.collapseEdit(axis, path));
        });
    }
    setRows(fields) {
        const levels = fields ?? this.config.rows;
        if (levels.length > PIVOT_MAX_LEVELS) {
            return Promise.reject(new ClientError("validation", `The pivot groups by at most ${PIVOT_MAX_LEVELS} fields on an axis.`));
        }
        try { refuseRepeated(levels, "row"); } catch (error) { return Promise.reject(error); }
        return this.change((state) => { state.axes[0] = { levels: [...levels], open: new Map(), all: true, full: true }; }, { full: true });
    }
    expandAll() {
        return this.change((state) => {
            for (const axis of state.axes) { axis.all = axis.levels.length > 0; axis.open = new Map(); axis.full = true; }
        }, { full: true });
    }
    collapseAll() {
        return this.change((state) => {
            for (const axis of state.axes) { axis.open = new Map(); axis.all = false; axis.full = false; }
            if (state.sort?.path.length) state.sort = null;
        });
    }
    flip() {
        return this.enqueue(async () => {
            const next = cloneState(this.state);
            next.axes = [next.axes[1], next.axes[0]];
            next.sort = null;
            this.accept(this.snapshotOf(next));
            const held = this.held;
            held.heads = [held.heads[1], held.heads[0]];
            held.domains = [held.domains[1], held.domains[0]];
            held.cells = new Map([...held.cells].map(([key, cell]) => {
                const [row, col] = key.split("\u0001");
                return [`${col}\u0001${row}`, cell];
            }));
            held.covered = new Set([...held.covered].map((key) => {
                const [r, c, res] = key.split("\u0002");
                return `${c}\u0002${r}\u0002${res ? `${res.startsWith("0") ? 1 : 0}${res.slice(1)}` : ""}`;
            }));
            this.state = next;
        });
    }
    toggleMeasure(id) {
        if (!this.config.measures.some((measure) => measure.id === id)) {
            return Promise.reject(new ClientError("validation", `Unknown pivot measure ${id}.`));
        }
        return this.change((state) => {
            if (state.active.includes(id)) state.active = state.active.filter((item) => item !== id);
            else if (state.active.length >= PIVOT_MAX_MEASURES) refuse(`The pivot shows at most ${PIVOT_MAX_MEASURES} measures; turn one off first.`);
            else state.active.push(id);
        });
    }
    sortBy(measure, column) {
        return this.change((state) => {
            const same = state.sort?.measure === measure && pk(state.sort.path) === pk(column);
            state.sort = !same ? { measure, path: [...column], desc: false }
                : state.sort.desc ? null : { ...state.sort, desc: true };
        });
    }
    cellDomain(row, col) {
        const cell = this.held.cells.get(cellKey(row, col));
        const rowDomain = this.held.domains[0].get(pk(row)), colDomain = this.held.domains[1].get(pk(col));
        if (!cell || !rowDomain || !colDomain) return undefined;
        return [...this.heldDomain, ...rowDomain, ...colDomain];
    }
    table() {
        const { axes, active, sort } = this.state, held = this.held;
        const cells = held.cells;
        const measures = active.map((id) => this.config.measures.find((measure) => measure.id === id));
        const sortMeasure = sort && this.config.measures.find((measure) => measure.id === sort.measure);
        const value = (row, col, spec) => cells.get(cellKey(row, col))?.values.get(spec) ?? 0;
        const children = (axis, path) => {
            const list = held.heads[axis].get(pk(path)) ?? [];
            if (axis !== 0 || !sort || !sortMeasure) return list;
            return [...list].sort((a, b) => (value([...path, a.key], sort.path, sortMeasure.spec) - value([...path, b.key], sort.path, sortMeasure.spec)) * (sort.desc ? -1 : 1));
        };
        const rows = [];
        const walkRows = (path, label, depth) => {
            const open = axes[0].open.has(pk(path));
            rows.push({ path, label, depth, open });
            if (open) for (const header of children(0, path)) walkRows([...path, header.key], header.label, depth + 1);
        };
        walkRows([], "Total", 0);
        const leaves = [], nodes = [];
        const walkCols = (path, label, depth) => {
            const open = axes[1].open.has(pk(path)), kids = open ? children(1, path) : [];
            const header = { path, label, depth, open, span: 1, rowSpan: 1 };
            nodes.push({ header, leaf: !kids.length });
            if (!kids.length) { leaves.push(path); return 1; }
            header.span = kids.reduce((sum, kid) => sum + walkCols([...path, kid.key], kid.label, depth + 1), 0);
            return header.span;
        };
        walkCols([], "Total", 0);
        const height = Math.max(...nodes.map((node) => node.header.depth)) + 1;
        const headerRows = Array.from({ length: height }, () => []);
        for (const { header, leaf } of nodes) {
            if (leaf) header.rowSpan = height - header.depth;
            headerRows[header.depth].push(header);
        }
        return {
            rows, headerRows, leaves, totalColumn: leaves.length > 1, measures, sort,
            unavailable: this.stale,
            hasData: (cells.get(cellKey([], []))?.values.get("__count") ?? 0) > 0,
            cell: (row, col, measure) => cells.get(cellKey(row, col))?.values.get(measure.spec),
        };
    }
}

/** The table on screen as the download route takes it. Refuses loudly when there is no table to download. */
export function pivotExportDocument(model, info) {
    const table = model.table();
    if (table.unavailable || !table.measures.length || !table.hasData) refuse("There is no table to download.");
    const m = table.measures.length;
    const { headerRows, leaves, totalColumn } = table;
    const columns = totalColumn ? [...leaves, []] : leaves;
    const rowLevels = Array.from({ length: model.levelCount.row }, (_, depth) => model.levelAt("row", depth).label);
    const headerCell = (label, colspan = 1, rowspan = 1, bold = false) => ({
        label, ...(colspan > 1 ? { colspan } : {}), ...(rowspan > 1 ? { rowspan } : {}), ...(bold ? { bold } : {}),
    });
    const headers = headerRows.map((cells, depth) => {
        const line = cells.map((cell) => headerCell(cell.path.length ? cell.label : "Total", cell.span * m, cell.rowSpan, !cell.path.length));
        if (depth === 0) line.unshift(headerCell(rowLevels.join(" / ") || "Records", 1, headerRows.length + 1));
        if (depth === 0 && totalColumn) line.push(headerCell("Total", m, headerRows.length, true));
        return line;
    });
    headers.push(columns.flatMap((_, index) => table.measures.map((measure) => headerCell(measure.label, 1, 1, totalColumn && index === columns.length - 1))));
    const rows = table.rows.map((row) => ({
        label: row.path.length ? row.label : "Total",
        ...(row.path.length ? { indent: row.depth } : { bold: true }),
        cells: columns.flatMap((col, index) => table.measures.map((measure) => {
            const value = table.cell(row.path, col, measure);
            const bold = !row.path.length || !col.length || (totalColumn && index === columns.length - 1);
            const tail = bold ? { bold } : {};
            if (value === undefined) return { kind: "empty", ...tail };
            return { kind: measure.kind, value: value ?? 0, ...(measure.kind === "float" ? { digits: 2 } : {}), ...tail };
        })),
    }));
    return { model: info.model, title: info.title, headers, rows };
}

/** The address parameters for a state. Only what differs from the arch is written. */
export function snapshotParams(snapshot) {
    const params = {};
    if (!snapshot.layoutDefault) {
        if (snapshot.rows.length) params.pivot_rows = snapshot.rows.join(",");
        if (snapshot.cols.length) params.pivot_cols = snapshot.cols.join(",");
        params.pivot_open = JSON.stringify({
            r: snapshot.open.row.map((path) => path.map(addressKey)),
            c: snapshot.open.col.map((path) => path.map(addressKey)),
        });
    }
    if (!snapshot.measuresDefault && snapshot.measures.length) params.pivot_measures = snapshot.measures.join(",");
    if (!snapshot.sortDefault) {
        params.pivot_sort = JSON.stringify(snapshot.sort
            ? [snapshot.sort.measure, snapshot.sort.desc ? "desc" : "asc", snapshot.sort.path.map(addressKey)]
            : []);
    }
    return params;
}
/** The state an address describes, or the arch's when it holds none. */
export function paramsState(params, config) {
    const base = pivotArchState(config);
    const specs = (text, fallback) => text === undefined ? fallback
        : text.split(",").map((spec) => resolveSpec(spec, config.groupable));
    const explicit = params.pivot_open !== undefined;
    const state = {
        ...base,
        rows: specs(params.pivot_rows, explicit ? [] : base.rows),
        cols: specs(params.pivot_cols, explicit ? [] : base.cols),
    };
    if (explicit) {
        const parsed = JSON.parse(params.pivot_open);
        const keys = (paths) => (paths ?? []).map((path) => path.map((key) => JSON.stringify(readAddressKey(key))));
        state.open = { row: keys(parsed.r), col: keys(parsed.c) };
    }
    if (params.pivot_measures !== undefined) state.active = params.pivot_measures.split(",");
    if (params.pivot_sort !== undefined) {
        const parsed = JSON.parse(params.pivot_sort);
        state.sort = parsed.length
            ? { measure: parsed[0], desc: parsed[1] === "desc", path: parsed[2].map((key) => JSON.stringify(readAddressKey(key))) }
            : null;
    }
    return state;
}

// ========================================================================================
// GROUP: graph -- graph.ts / graph-view.ts pure parts beyond niceStep
// ========================================================================================
export const GRAPH_MODES = ["bar", "line", "pie"];
export const GRAPH_MAX_GROUPINGS = 2;
export const GRAPH_PARAMS = ["graph_mode", "graph_measure", "graph_groupby", "graph_order", "graph_stacked", "graph_cumulated"];
const GRAPH_GROUPING_KINDS = ["boolean", "char", "integer", "selection", "many2one", "date", "datetime"];

/** A grouping from its `field` or `field:interval` text. */
export function graphGrouping(spec, groupable) {
    if (!groupable.has(spec.split(":")[0])) refuse(`The graph cannot group by ${spec}.`);
    return resolveSpec(spec, groupable);
}
/** The graph arch as the server delivered it (`graph` root, `graph_field` children). */
export function readGraphView(view, catalogue) {
    const root = view.nodes[0];
    if (view.type !== "graph" || !root || root.kind !== "graph") return serverInvalid("graph view");
    const groupBy = [], declared = [];
    for (const child of root.children) {
        if (child.kind !== "graph_field") return serverInvalid("graph child");
        if (child.role === "measure") { declared.push(child); continue; }
        const field = child.field;
        if (!GRAPH_GROUPING_KINDS.includes(field.kind)) return serverInvalid(`graph grouping ${field.name}`);
        const dated = field.kind === "date" || field.kind === "datetime";
        if (child.interval !== null && (!dated || !PIVOT_INTERVALS.includes(child.interval))) {
            return serverInvalid(`graph interval of ${field.name}`);
        }
        groupBy.push({
            name: field.name, label: child.label, kind: field.kind, selection: field.selection,
            interval: dated ? child.interval ?? "month" : null,
        });
    }
    const byId = new Map(catalogue.measures.map((measure) => [measure.id, measure]));
    for (const node of declared) {
        const kind = node.field.kind;
        if (kind !== "integer" && kind !== "float" && kind !== "monetary") return serverInvalid(`graph measure ${node.field.name}`);
        byId.set(node.field.name, {
            id: node.field.name, label: node.label, spec: `${node.field.name}:sum`,
            kind: kind === "integer" ? "integer" : "float",
        });
    }
    const config = {
        mode: root.mode, stacked: root.stacked, cumulated: root.cumulated, order: root.order,
        disableLinking: root.disableLinking, groupBy,
        measures: [COUNT, ...[...byId.values()].sort((a, b) => a.label.localeCompare(b.label))],
        measure: declared.length ? declared[declared.length - 1].field.name : COUNT.id,
        groupable: catalogue.groupable,
    };
    graphCheckState(graphArchState(config), config);
    return config;
}
export function graphArchState(config) {
    return {
        mode: config.mode, stacked: config.stacked, cumulated: config.cumulated,
        order: config.order, measure: config.measure, groupBy: config.groupBy,
    };
}
export function graphCheckState(state, config) {
    if (!GRAPH_MODES.includes(state.mode)) refuse(`The graph cannot draw a ${String(state.mode)} chart.`);
    if (!config.measures.some((measure) => measure.id === state.measure)) refuse(`The graph has no measure ${state.measure}.`);
    if (state.groupBy.length > GRAPH_MAX_GROUPINGS) {
        refuse(`The graph groups by at most ${GRAPH_MAX_GROUPINGS} fields (the axis, then the series). Remove a Group By field.`);
    }
    if (state.groupBy.length === 2 && groupingKey(state.groupBy[0]) === groupingKey(state.groupBy[1])) {
        refuse(`The graph is already grouped by ${state.groupBy[0].label}. Choose another field.`);
    }
    return state;
}

const graphKey = (path) => path.join("\u0000");
export class GraphModel {
    constructor(config, call, currentDomain, maxGroups, initial = graphArchState(config)) {
        this.config = config;
        this.call = call;
        this.currentDomain = currentDomain;
        this.maxGroups = maxGroups;
        this.state = graphCheckState(initial, config);
        this.part = null;
        this.heldDomain = [];
        this.heldMeasure = "";
        this.failed = false;
        this.tail = Promise.resolve();
    }
    get current() { return this.state; }
    /** Read the chart for the search on screen. The state changes only when the read succeeds. */
    load(next = this.state) {
        const job = this.tail.then(async () => {
            const state = graphCheckState(next, this.config);
            const domain = this.currentDomain();
            const measure = this.config.measures.find((item) => item.id === state.measure);
            const aggregates = measure.id === COUNT.id ? [COUNT.spec] : [COUNT.spec, measure.spec];
            const [first, second] = state.groupBy;
            const plans = second ? [{ r: 1, c: 0 }, { r: 0, c: 1 }, { r: 1, c: 1 }] : first ? [{ r: 1, c: 0 }] : [{ r: 0, c: 0 }];
            const axes = [first ? [first] : [], second ? [second] : []];
            const groupingSets = plans.map((plan) => [...axes[0].slice(0, plan.r), ...axes[1].slice(0, plan.c)].map(specOf));
            try {
                const raw = await this.call({ groupingSets, aggregates, domain });
                if (Array.isArray(raw)) {
                    raw.forEach((rows, index) => {
                        const plan = plans[index];
                        if (!plan || !Array.isArray(rows) || rows.length <= this.maxGroups) return;
                        const names = [...axes[0].slice(0, plan.r), ...axes[1].slice(0, plan.c)].map((field) => field.label).join(" and ");
                        refuse(`Grouping by ${names} gives more than ${this.maxGroups} groups, the most one chart draws (set in Settings: Graph view, most groups). Group by another field or narrow the search.`);
                    });
                }
                this.part = decodePivotAnswer(raw, plans, axes, aggregates, { maxGroups: this.maxGroups, maxCells: this.maxGroups, maxOpen: 0 });
            } catch (error) { this.failed = true; throw error; }
            this.heldDomain = domain;
            this.heldMeasure = measure.id;
            this.state = state;
            this.failed = false;
        });
        this.tail = job.catch(() => undefined);
        return job;
    }
    setLocal(change) { this.state = graphCheckState({ ...this.state, ...change }, this.config); }
    setMeasure(id) { return this.load({ ...this.state, measure: id }); }
    setGroupBy(fields) { return this.load({ ...this.state, groupBy: fields ?? this.config.groupBy }); }
    data() {
        const measure = this.config.measures.find((item) => item.id === this.heldMeasure) ?? COUNT;
        const empty = { labels: [], series: [], slices: [], measure, empty: true, unavailable: this.failed };
        const part = this.part;
        if (!part || this.failed) return empty;
        const { groupBy, mode, order, cumulated } = this.state;
        const total = { key: "", label: "Total", domain: [] };
        const unset = mode === "line" && groupBy.length > 0 && groupBy[0].kind !== "boolean";
        const xs = groupBy.length ? (part.heads[0].get("") ?? []).filter((x) => !(unset && x.key === "false")) : [total];
        const ss = groupBy.length > 1 ? part.heads[1].get("") ?? [] : [{ ...total, label: measure.label }];
        const point = (x, s) => {
            const cell = part.cells.get(`${graphKey(groupBy.length ? [x.key] : [])}\u0001${graphKey(groupBy.length > 1 ? [s.key] : [])}`);
            return { value: cell?.values.get(measure.spec) ?? 0, domain: cell ? [...this.heldDomain, ...x.domain, ...s.domain] : undefined };
        };
        let rows = xs.map((x) => ({ label: x.label, points: ss.map((s) => point(x, s)) }));
        if (!rows.some((row) => row.points.some((item) => item.domain !== undefined))) return empty;
        if (order && mode !== "pie") {
            const sum = (row) => row.points.reduce((acc, item) => acc + item.value, 0);
            rows = rows.map((row, index) => ({ row, index }))
                .sort((a, b) => (sum(a.row) - sum(b.row)) * (order === "asc" ? 1 : -1) || a.index - b.index)
                .map((item) => item.row);
        }
        const series = ss.map((s, index) => {
            let running = 0;
            return {
                label: s.label,
                points: rows.map((row) => {
                    const item = row.points[index];
                    if (!(cumulated && mode === "line")) return item;
                    running += item.value;
                    return { ...item, value: running };
                }),
            };
        });
        const slices = rows
            .flatMap((row) => row.points.map((item, index) => ({
                label: groupBy.length > 1 ? `${row.label} / ${ss[index].label}` : row.label,
                value: item.value, domain: item.domain, index: 0,
            })))
            .filter((slice) => slice.value > 0)
            .map((slice, index) => ({ ...slice, index }));
        return { labels: rows.map((row) => row.label), series, slices, measure, empty: false, unavailable: false };
    }
}

/** The address parameters of a state: only what differs from the arch. */
export function graphParams(state, config) {
    const params = {};
    const specs = (fields) => fields.map(specOf).join(",");
    if (state.mode !== config.mode) params.graph_mode = state.mode;
    if (state.measure !== config.measure) params.graph_measure = state.measure;
    if (specs(state.groupBy) !== specs(config.groupBy)) params.graph_groupby = specs(state.groupBy);
    if (state.order !== config.order) params.graph_order = state.order ?? "none";
    if (state.stacked !== config.stacked) params.graph_stacked = state.stacked ? "1" : "0";
    if (state.cumulated !== config.cumulated) params.graph_cumulated = state.cumulated ? "1" : "0";
    return params;
}
/** The state an address describes over the arch's. A malformed value is refused, never dropped. */
export function graphParamsState(params, config) {
    const state = graphArchState(config);
    const flag = (value, name, fallback) => value === undefined ? fallback
        : value === "1" ? true : value === "0" ? false : refuse(`The page address has an invalid ${name}.`);
    if (params.graph_mode !== undefined) {
        state.mode = GRAPH_MODES.includes(params.graph_mode) ? params.graph_mode : refuse("The page address has an invalid graph_mode.");
    }
    if (params.graph_measure !== undefined) state.measure = params.graph_measure;
    if (params.graph_groupby !== undefined) {
        state.groupBy = params.graph_groupby.split(",").map((spec) => graphGrouping(spec, config.groupable));
    }
    if (params.graph_order !== undefined) {
        state.order = params.graph_order === "none" ? null
            : params.graph_order === "asc" || params.graph_order === "desc" ? params.graph_order
                : refuse("The page address has an invalid graph_order.");
    }
    state.stacked = flag(params.graph_stacked, "graph_stacked", state.stacked);
    state.cumulated = flag(params.graph_cumulated, "graph_cumulated", state.cumulated);
    return graphCheckState(state, config);
}

// ========================================================================================
// GROUP: calendar -- calendar.ts / calendar-view.ts pure helpers
// ========================================================================================
export const CALENDAR_SCALES = ["day", "week", "month", "year"];
/** Number of palette colours (`--palette-1` to `--palette-11`). */
export const PALETTE_SIZE = 11;
export const CALENDAR_PARAMS = ["calendar_scale", "calendar_date"];
export const CALENDAR_LIMITS = { minMinutes: 30 };
export const computeRange = calendarRange;
export const step = calendarStep;

export function readCalendarView(view) {
    const root = view.nodes[0];
    if (view.type !== "calendar" || !root || root.kind !== "calendar") {
        throw new ClientError("server", "The calendar description has no calendar root.");
    }
    const fields = root.children.map((child) => {
        if (child.kind !== "calendar_field") throw new ClientError("server", "A calendar holds only calendar fields.");
        return child;
    });
    return { root, fields, readFields: view.fields };
}

const dateWire = (value) => value.toISOString().slice(0, 10);
const utcWire = (value) => value.toISOString().slice(0, 19).replace("T", " ");
const startOfUtcDay = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const makeUtcDate = (year, month, day, hour = 0, minute = 0, second = 0) => {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, 0);
    return date;
};
const parseDateWire = (value) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const date = makeUtcDate(Number(match[1]), Number(match[2]), Number(match[3]));
    return dateWire(date) === value ? date : null;
};
const parseDateTimeWire = (value) => {
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return null;
    const date = makeUtcDate(Number(value.slice(0, 4)), Number(value.slice(5, 7)), Number(value.slice(8, 10)),
        Number(value.slice(11, 13)), Number(value.slice(14, 16)), Number(value.slice(17, 19)));
    return utcWire(date) === value ? date : null;
};

/** Events that start before the range ends and stop after it starts. */
export function rangeDomain(root, range) {
    const isDate = root.dateStart.kind === "date";
    const first = isDate ? dateWire(range.start) : utcWire(range.start);
    const last = isDate ? dateWire(new Date(range.end.getTime() - 86400000)) : utcWire(new Date(range.end.getTime() - 1000));
    const start = root.dateStart.name, stop = root.dateStop?.name ?? start;
    if (stop === start) return [[start, "<=", last], [start, ">=", first]];
    return ["&", [start, "<=", last], "|", [stop, ">=", first], "&", [stop, "=", false], [start, ">=", first]];
}

/** The palette index of a colour value: a many2one id or an integer, cycled over the palette. */
export function colorIndex(value) {
    const n = typeof value === "number" ? value
        : value && typeof value === "object" ? value["id"] : null;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) return 0;
    return ((n - 1) % PALETTE_SIZE) + 1;
}
function wireValue(field, raw, zone) {
    if (raw === false || raw === null || raw === undefined) return null;
    const value = validText(raw, `${field.name} value`);
    const parsed = field.kind === "date"
        ? parseDateWire(value)
        : parseDateTimeWire(value);
    if (!parsed) throw new ClientError("server", `Invalid ${field.kind} value for ${field.name}.`);
    return parsed;
}
/** Decode one calendar record; an unscheduled record is not drawn. */
export function decodeEvent(root, raw, zone) {
    const record = validObject(raw, "calendar record");
    const id = validInteger(record["id"], "calendar record id");
    const start = wireValue(root.dateStart, record[root.dateStart.name], zone);
    if (!start) return null;
    const stop = root.dateStop ? wireValue(root.dateStop, record[root.dateStop.name], zone) : null;
    const allDay = root.dateStart.kind === "date" || Boolean(root.allDay && record[root.allDay.name] === true);
    let end;
    if (allDay) {
        end = new Date(startOfUtcDay(stop && stop > start ? stop : start).getTime() + 86400000);
    } else {
        end = stop && stop > start ? stop : new Date(start.getTime() + CALENDAR_LIMITS.minMinutes * 60000);
    }
    const displayName = record["display_name"];
    const title = typeof displayName === "string" && displayName ? displayName : `#${id}`;
    return {
        id, title, start: allDay ? startOfUtcDay(start) : start, end, allDay,
        color: root.color ? colorIndex(record[root.color.name]) : 0,
        record,
    };
}

/** Side-panel filter key/label for a field value. */
export function calendarFilterKey(field, value) {
    if (value === false || value === null || value === undefined) return { key: "false", label: "Not set" };
    if (field.kind === "many2one") {
        const item = validObject(value, `${field.name} value`);
        return {
            key: String(validInteger(item["id"], `${field.name} id`)),
            label: validText(item["display_name"], `${field.name} name`),
        };
    }
    const key = validText(value, `${field.name} value`);
    return { key, label: field.selection?.find(([choice]) => choice === key)?.[1] ?? key };
}

export class CalendarModel {
    constructor(config, read, domain, limits, zone, initial) {
        if (!config.root.scales.includes(initial.scale)) {
            throw new ClientError("validation", `This calendar does not offer the ${initial.scale} scale.`);
        }
        this.config = config;
        this.read = read;
        this.domain = domain;
        this.limits = limits;
        this.zone = zone;
        this.state = initial;
        this.events = [];
        this.sections = config.fields.filter((item) => item.filters)
            .map((item) => ({ field: item.field, label: item.label, values: [], collapsed: false }));
        this.inactive = new Map();
        this.request = 0;
    }
    get range() { return computeRange(this.state.scale, this.state.date, this.config.root.monthOverflow); }
    today() { return startOfUtcDay(new Date()); }
    /** Reads the events of the visible range; a read that a newer one overtook changes nothing. */
    async load() {
        const mine = ++this.request, maxEvents = this.limits.maxEvents;
        const range = this.range, searchDomain = this.domain();
        let response;
        try {
            response = await this.read({
                domain: [...searchDomain, ...rangeDomain(this.config.root, range)],
                searchDomain, limit: maxEvents + 1,
                start: utcWire(range.start), end: utcWire(range.end),
            });
        } catch (error) {
            if (mine !== this.request) return;
            throw error;
        }
        if (mine !== this.request) return;
        const answer = validObject(response, "calendar read");
        const records = validArray(answer["records"], "calendar records");
        if (records.length > maxEvents) {
            this.events = [];
            throw new ClientError("validation", `This range has more than ${maxEvents} events, the most a calendar shows (setting web.calendar_max_events). Choose a shorter scale or narrow the search.`);
        }
        this.events = records.map((raw) => decodeEvent(this.config.root, raw, this.zone)).filter((event) => event !== null);
        this.rebuildSections();
    }
    async go(next) {
        const scale = next.scale ?? this.state.scale;
        if (!this.config.root.scales.includes(scale)) {
            throw new ClientError("validation", `This calendar does not offer the ${scale} scale.`);
        }
        this.state = { scale, date: startOfUtcDay(next.date ?? this.state.date) };
        await this.load();
    }
    rebuildSections() {
        for (const section of this.sections) {
            const seen = new Map(), off = this.inactive.get(section.field.name);
            for (const event of this.events) {
                const raw = event.record[section.field.name], { key, label } = calendarFilterKey(section.field, raw);
                if (!seen.has(key)) {
                    seen.set(key, {
                        key, label,
                        color: this.config.root.color?.name === section.field.name ? colorIndex(raw) : 0,
                        active: !off?.has(key),
                    });
                }
            }
            section.values = [...seen.values()].sort((a, b) =>
                (a.key === "false" ? 1 : 0) - (b.key === "false" ? 1 : 0) || a.label.localeCompare(b.label));
        }
    }
    toggle(fieldName, key) {
        const off = this.inactive.get(fieldName) ?? new Set();
        if (off.has(key)) off.delete(key); else off.add(key);
        this.inactive.set(fieldName, off);
        this.rebuildSections();
    }
    toggleAll(fieldName) {
        const section = this.sections.find((item) => item.field.name === fieldName);
        if (!section) throw new ClientError("validation", `No filter section for ${fieldName}.`);
        const allOn = section.values.every((value) => value.active);
        this.inactive.set(fieldName, new Set(allOn ? section.values.map((value) => value.key) : []));
        this.rebuildSections();
    }
    visible() {
        return this.events.filter((event) => this.sections.every((section) =>
            !this.inactive.get(section.field.name)?.has(calendarFilterKey(section.field, event.record[section.field.name]).key)));
    }
}

/** Events touching one day, all-day ones first, then by start. */
export function eventsOn(events, day) {
    const next = new Date(day.getTime() + 86400000);
    return events
        .filter((event) => event.start < next && event.end > day)
        .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime() || a.id - b.id);
}
/** Timed events of one day as minutes from midnight, overlapping ones side by side. */
export function layoutDay(events, day) {
    const next = new Date(day.getTime() + 86400000);
    const clockMinute = (instant) => instant.getUTCHours() * 60 + instant.getUTCMinutes() + instant.getUTCSeconds() / 60;
    const startMinute = (event) => event.start <= day ? 0 : clockMinute(event.start);
    const timed = eventsOn(events, day).filter((event) => !event.allDay)
        .sort((a, b) => startMinute(a) - startMinute(b));
    const placed = [];
    let cluster = [], clusterEnd = -1, ends = [];
    const close = () => {
        for (const item of cluster) item.columns = ends.length;
        cluster = [];
        ends = [];
    };
    for (const event of timed) {
        const top = startMinute(event);
        const bottom = event.end >= next ? 24 * 60 : clockMinute(event.end);
        const height = Math.max(CALENDAR_LIMITS.minMinutes / 2, bottom - top);
        if (top >= clusterEnd) close();
        let column = ends.findIndex((end) => end <= top);
        if (column < 0) { column = ends.length; ends.push(top + height); }
        else ends[column] = top + height;
        const item = { event, top, height, column, columns: 1 };
        cluster.push(item);
        placed.push(item);
        clusterEnd = Math.max(clusterEnd, top + height);
    }
    close();
    return placed;
}
/** The calendar address state; absent parameters fall back to the arch's scale and today. */
export function stateFromParams(params, root, zone, now = new Date()) {
    const scale = params.calendar_scale ?? root.mode;
    if (!root.scales.includes(scale)) throw new ClientError("validation", `This calendar does not offer the ${scale} scale.`);
    let date;
    if (params.calendar_date === undefined) date = now;
    else {
        if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(params.calendar_date)) {
            throw new ClientError("validation", "Invalid navigation parameter: calendar_date.");
        }
        date = parseDateWire(params.calendar_date);
        if (!date) throw new ClientError("validation", "Invalid navigation parameter: calendar_date.");
    }
    return { scale, date: startOfUtcDay(date) };
}
export function paramsFromState(state) {
    return { calendar_scale: state.scale, calendar_date: dateWire(state.date) };
}

// ========================================================================================
// GROUP: gantt -- gantt.ts / gantt-view.ts pure parts
// ========================================================================================
export const GANTT_SCALES = ["day", "week", "month", "quarter"];
const ganttBad = (what) => { throw new ClientError("server", `Invalid Gantt ${what}.`); };
const ganttKey = (value) => JSON.stringify(value);
const ganttRecordId = (value) => {
    const n = validInteger(value, "Gantt record ID");
    return n > 0 ? n : ganttBad("record ID");
};
function parseGanttInstant(raw, isDate, zone) {
    const value = validText(raw, "Gantt date");
    let date = null;
    if (isDate && /^\d{4}-\d\d-\d\d$/.test(value)) date = parseDateWire(value);
    else if (!isDate && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,6})?$/.test(value)) {
        date = parseDateTimeWire(value.slice(0, 19));
        if (date && value.length > 19) {
            const fraction = value.slice(20).padEnd(3, "0").slice(0, 3);
            date = new Date(date.getTime() + Number(fraction));
        }
    }
    return date || ganttBad("date or time zone");
}
/** Group value carried by a Gantt record (many2one as id; unset as false). */
export function ganttGroupValue(field, raw) {
    if (raw === false || raw === null) return false;
    if (field.kind === "many2one") {
        return ganttRecordId(Array.isArray(raw) ? raw[0] : typeof raw === "object" ? validObject(raw)["id"] : raw);
    }
    return validText(raw, "Gantt group");
}
export function ganttPalette(value) {
    if (value === false) return 0;
    let hash = 0;
    for (const c of String(value)) hash = (Math.imul(hash, 31) + c.codePointAt(0)) >>> 0;
    return 1 + hash % 11;
}
/** Build one bar from a Gantt record; date-only stops are inclusive (end is next day). */
export function ganttBar(root, row, zone) {
    const isDate = root.dateStart.kind === "date", record = ganttRecordId(row["id"]);
    const start = parseGanttInstant(row[root.dateStart.name], isDate, zone);
    const stop = parseGanttInstant(row[root.dateStop.name], isDate, zone);
    const end = isDate ? new Date(stop.getTime() + 86400000) : stop;
    if (end <= start) return ganttBad("record duration");
    const title = root.labelField ? row[root.labelField.name] : row["display_name"];
    return {
        id: record,
        title: typeof title === "string" && title.trim() ? title : validText(row["display_name"], "Gantt record label"),
        lane: ganttKey(root.groupBy ? ganttGroupValue(root.groupBy, row[root.groupBy.name]) : record),
        start, end,
        color: root.color ? ganttPalette(ganttGroupValue(root.color, row[root.color.name])) : 0,
    };
}
export function placeBars(bars, range) {
    const first = range.start.getTime(), last = range.end.getTime(), tracks = [];
    const placed = [];
    for (const bar of [...bars].sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime() || a.id - b.id)) {
        const left = Math.max(bar.start.getTime(), first), right = Math.min(bar.end.getTime(), last);
        if (right <= left) continue;
        let track = tracks.findIndex((end) => end <= left);
        if (track < 0) track = tracks.length;
        tracks[track] = right;
        placed.push({
            bar, track,
            left: 100 * (left - first) / (last - first),
            width: 100 * (right - left) / (last - first),
        });
    }
    return placed;
}
/** Visual bar placement for the Gantt grid (minimum footprints, day snapping, clipping, tracks). */
export function placeDisplayBars(bars, range, scale) {
    const first = range.start.getTime(), last = range.end.getTime(), total = last - first;
    if (total <= 0) return [];
    let dayCount = 0;
    if (scale === "month") {
        for (let d = first; d < last; d += 86400000) dayCount++;
    }
    const minSpan = scale === "month" ? total / Math.max(1, dayCount)
        : scale === "quarter" ? total * 0.022
            : scale === "week" ? total * 0.046 : total * 0.048;
    const fullThreshold = scale === "quarter" ? 7 : scale === "month" ? 8 : scale === "week" ? 7 : 8;
    const tracks = [], placed = [];
    for (const bar of [...bars].sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime() || a.id - b.id)) {
        const rawLeft = Math.max(bar.start.getTime(), first), rawRight = Math.min(bar.end.getTime(), last);
        if (rawRight <= rawLeft) continue;
        const clippedStart = bar.start.getTime() < first;
        const clippedEnd = bar.end.getTime() > last;
        let visLeft = rawLeft, visRight = rawRight;
        if (scale === "month") {
            const dayStart = Math.max(first, Math.floor(rawLeft / 86400000) * 86400000);
            const dayEnd = Math.min(last, dayStart + 86400000);
            if (rawRight <= dayEnd) {
                visLeft = dayStart;
                visRight = dayEnd;
            } else if (visRight - visLeft < minSpan) {
                visRight = Math.min(last, visLeft + minSpan);
                visLeft = Math.max(first, visRight - minSpan);
            }
        } else if (visRight - visLeft < minSpan) {
            visRight = Math.min(last, visLeft + minSpan);
            visLeft = Math.max(first, visRight - minSpan);
        }
        let track = tracks.findIndex((end) => end <= visLeft);
        if (track < 0) track = tracks.length;
        tracks[track] = visRight;
        const left = 100 * (visLeft - first) / total;
        const width = 100 * (visRight - visLeft) / total;
        placed.push({
            bar, track, left, width, clippedStart, clippedEnd,
            tier: width >= fullThreshold ? "full" : "compact",
        });
    }
    return placed;
}
/** Axis ticks and "now" marker percentage from gantt-view.ts draw(). */
export function ganttTicks(range, scale, now = null) {
    const from = range.start, until = range.end, totalMs = until.getTime() - from.getTime();
    const isDay = scale === "day", isMonth = scale === "month", isQuarter = scale === "quarter";
    const tickDates = [];
    for (let d = from.getTime(); d < until.getTime(); d = isDay ? d + 2 * 3600000 : isQuarter ? d + 7 * 86400000 : d + 86400000) {
        tickDates.push(new Date(d));
    }
    const nowInstant = now ? now.getTime() : null, nowIso = now ? dateWire(now) : null;
    const ticks = tickDates.map((d, i) => {
        const stop = tickDates[i + 1] ?? until;
        const weekday = d.getUTCDay();
        return {
            start: d, stop,
            left: 100 * (d.getTime() - from.getTime()) / totalMs,
            width: 100 * (stop.getTime() - d.getTime()) / totalMs,
            weekend: !isDay && !isQuarter && (weekday === 6 || weekday === 0),
            today: now === null ? false : isQuarter
                ? nowInstant >= d.getTime() && nowInstant < stop.getTime()
                : !isDay && dateWire(d) === nowIso,
        };
    });
    const nowPct = now && (isDay || isQuarter) && nowInstant >= from.getTime() && nowInstant <= until.getTime()
        ? 100 * (nowInstant - from.getTime()) / totalMs : null;
    return { ticks, nowPct };
}
/** Initial Gantt state from the optional restored address values (gantt-view.ts:89-100). */
export function ganttStateFromInitial(root, restore = {}, now = new Date()) {
    const today = startOfUtcDay(now);
    const candidate = restore?.date && /^\d{4}-\d\d-\d\d$/.test(restore.date) ? parseDateWire(restore.date) : null;
    const chosen = candidate ?? today;
    return {
        date: dateWire(chosen),
        scale: restore?.scale && GANTT_SCALES.includes(restore.scale) ? restore.scale : root.defaultScale,
        query: typeof restore?.query === "string" ? restore.query.slice(0, 120) : "",
        offset: typeof restore?.offset === "number" && Number.isSafeInteger(restore.offset) && restore.offset >= 0 ? restore.offset : 0,
    };
}
export const ganttPrevOffset = (offset) => Math.max(0, offset - GANTT_PAGE_SIZE);
export const ganttNextOffset = (offset) => offset + GANTT_PAGE_SIZE;
export const ganttPageNumber = (offset) => 1 + Math.floor(offset / GANTT_PAGE_SIZE);

// ========================================================================================
// GROUP: kanban -- kanban.ts / kanban-columns.ts / kanban-scope.ts pure parts
// ========================================================================================
export function kanbanRoot(view) {
    const root = view.nodes[0];
    if (view.type !== "kanban" || root?.kind !== "kanban") {
        throw new ClientError("server", "Invalid kanban view description.");
    }
    return root;
}
/** Kanban grouping field from action params or arch default_group_by; "" means ungrouped grid. */
export function kanbanGroupField(view, options = {}) {
    if (!view || view.type !== "kanban" || !Array.isArray(view.nodes) || !view.nodes[0]) return "";
    const root = view.nodes[0];
    if (!root || root.kind !== "kanban") return "";
    const params = options.params && typeof options.params === "object" ? options.params : {};
    const rawParam = params.group_by;
    const explicit = Array.isArray(rawParam)
        ? rawParam.find((entry) => typeof entry === "string" && entry.trim()) || ""
        : typeof rawParam === "string" ? rawParam : "";
    const declared = root.defaultGroupBy && typeof root.defaultGroupBy.name === "string" ? root.defaultGroupBy.name : "";
    const name = String(explicit || declared).split(",")[0].trim();
    if (!name) return "";
    if (Array.isArray(options.fields) && !options.fields.includes(name)) return "";
    if (options.fields && !Array.isArray(options.fields) && typeof options.fields === "object") {
        const available = typeof options.fields.has === "function" ? options.fields.has(name) : Object.hasOwn(options.fields, name);
        if (!available) return "";
    }
    if (typeof options.hasField === "function" && !options.hasField(name)) return "";
    return name;
}
/** Whether a kanban view renders grouped columns (true) or the ungrouped card grid (false). */
export function kanbanGrouped(view, options = {}) {
    return Boolean(kanbanGroupField(view, options));
}
/** Pure card layout: title, lines, aside, footer and invisible integer color accent. */
export function kanbanLayout(view) {
    const card = kanbanRoot(view).children.find((child) => child.kind === "kanban_card");
    if (!card || card.kind !== "kanban_card") throw new ClientError("server", "A kanban view has no card.");
    const shown = (nodes) => nodes.flatMap((node) => node.kind === "field" && !node.field.invisible ? [node.field] : []);
    const region = (name) => {
        const section = card.children.find((child) => child.kind === "kanban_section" && child.region === name);
        return section && "children" in section ? shown(section.children) : [];
    };
    const main = [...shown(card.children), ...region("main")];
    const [title, ...lines] = main;
    const declared = [...card.children, ...card.children.flatMap((child) => child.kind === "kanban_section" ? child.children : [])];
    const accent = declared.flatMap((node) =>
        node.kind === "field" && node.field.invisible && node.field.name === "color" && node.field.kind === "integer" ? [node.field] : [])[0];
    const widgets = declared.flatMap((node) => node.kind === "widget" ? [node] : []);
    return { title, lines, aside: region("aside")[0], footer: region("footer"), accent, widgets };
}
const KANBAN_PROGRESS_TONE = /^[a-z][a-z0-9_-]{0,23}$/;
/** Valid value -> tone map of a `<progressbar colors="...">` (object or list). */
export function kanbanProgressColors(raw) {
    const colors = {};
    if (Array.isArray(raw)) {
        for (const entry of raw.slice(0, 32)) {
            if (!entry || typeof entry !== "object") continue;
            const value = entry.value === undefined || entry.value === null ? "" : String(entry.value);
            const tone = typeof entry.tone === "string" ? entry.tone : "";
            if (value.length <= 64 && KANBAN_PROGRESS_TONE.test(tone)) colors[value] = tone;
        }
    } else if (raw && typeof raw === "object") {
        for (const [value, tone] of Object.entries(raw).slice(0, 32)) {
            if (typeof value === "string" && value.length <= 64 && typeof tone === "string" && KANBAN_PROGRESS_TONE.test(tone)) {
                colors[value] = tone;
            }
        }
    }
    return colors;
}
/** Kanban progressbar config from the descriptor ArchParser `archInfo`
 *  (`progressAttributes`) or the shell's parsed `<progressbar>` node. */
export function kanbanProgressConfig(root, archInfo) {
    let fieldName = "";
    let rawColors = null;
    const sumFields = [];
    let help = "";
    const attributes = archInfo && typeof archInfo === "object" && archInfo.progressAttributes
        && typeof archInfo.progressAttributes === "object" ? archInfo.progressAttributes : null;
    if (attributes && typeof attributes.fieldName === "string" && attributes.fieldName) {
        fieldName = attributes.fieldName;
        rawColors = attributes.colors;
        help = typeof attributes.help === "string" ? attributes.help : "";
        const pushSum = (value) => {
            const name = typeof value === "string" ? value
                : value && typeof value === "object" && typeof value.name === "string" ? value.name : "";
            if (name && name.length <= 64 && !sumFields.includes(name)) sumFields.push(name);
        };
        pushSum(attributes.sumField);
        for (const [key, value] of Object.entries(attributes).slice(0, 32)) {
            if (key.endsWith("_sum_field") && key !== "sum_field") pushSum(value);
        }
    } else {
        const node = root && Array.isArray(root.children)
            ? root.children.find((child) => child && child.kind === "kanban_progressbar") : null;
        if (node && node.field && typeof node.field.name === "string") {
            fieldName = node.field.name;
            rawColors = node.colors;
            help = typeof node.help === "string" ? node.help : "";
            if (node.sumField && typeof node.sumField.name === "string") sumFields.push(node.sumField.name);
        }
    }
    if (!fieldName || fieldName.length > 64) return null;
    return {
        fieldName,
        colors: kanbanProgressColors(rawColors),
        sumFields: [...new Set(sumFields)].slice(0, 8),
        help: help.slice(0, 256),
    };
}
/** Kanban column/board progress bar: counts per value plus optional aggregates. */
export function kanbanProgressBars(config, records) {
    if (!config || typeof config.fieldName !== "string" || !config.fieldName) return null;
    const list = Array.isArray(records)
        ? records.filter((record) => record && typeof record === "object" && !Array.isArray(record)) : [];
    const counts = new Map();
    for (const record of list) {
        const raw = record[config.fieldName];
        let value = raw === false || raw === null || raw === undefined || raw === "" ? "none" : String(raw);
        if (value.length > 64) value = value.slice(0, 64);
        counts.set(value, (counts.get(value) || 0) + 1);
    }
    const total = list.length;
    const colors = config.colors && typeof config.colors === "object" ? config.colors : {};
    const order = [];
    for (const value of Object.keys(colors)) if (counts.has(value) && !order.includes(value)) order.push(value);
    for (const value of counts.keys()) if (!order.includes(value)) order.push(value);
    const bars = order.slice(0, 16).map((value) => {
        const count = counts.get(value) || 0;
        const tone = typeof colors[value] === "string" && KANBAN_PROGRESS_TONE.test(colors[value]) ? colors[value] : "muted";
        return { value, tone, count, percent: total ? Math.round((count * 1000) / total) / 10 : 0 };
    });
    const sums = [];
    for (const name of Array.isArray(config.sumFields) ? config.sumFields.slice(0, 8) : []) {
        let sum = 0;
        let filled = false;
        for (const record of list) {
            const value = record[name];
            if (typeof value === "number" && Number.isFinite(value)) { sum += value; filled = true; }
        }
        if (filled) sums.push({ name, value: Math.round(sum * 100) / 100 });
    }
    return { fieldName: config.fieldName, help: config.help || "", total, bars, sums };
}
/** Odoo dashboard kanban graphs mark empty data with `"type": "sample"` points
 *  (stock.picking.type and friends). Business renderers replace those points
 *  with demo values (1..9) before the field widget draws its chart; the shell
 *  applies the same data convention generically to QWeb card JSON strings
 *  without knowing the concrete business widget. Returns the original string
 *  when it is not a sample graph payload. */
export function kanbanSampleGraphValue(raw) {
    if (typeof raw !== "string" || raw.length < 2 || raw.length > 65536) return raw;
    if (!raw.includes("sample")) return raw;
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return raw; }
    if (!Array.isArray(parsed) || !parsed.length || parsed.length > 16) return raw;
    let changed = false;
    const next = [];
    for (const entry of parsed) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry) || !Array.isArray(entry.values)) {
            next.push(entry);
            continue;
        }
        const values = [];
        for (const point of entry.values.slice(0, 128)) {
            if (!point || typeof point !== "object" || Array.isArray(point) || point.type !== "sample") {
                values.push(point);
                continue;
            }
            changed = true;
            values.push({ ...point, value: Math.floor(Math.random() * 9 + 1) });
        }
        next.push({ ...entry, values });
    }
    if (!changed) return raw;
    try {
        const text = JSON.stringify(next);
        return text.length <= 65536 ? text : raw;
    } catch { return raw; }
}
/** Up to two initials of a value, for the tile that stands where an image will go. */
export function initials(value) {
    const text = typeof value === "string" ? value : Array.isArray(value) && typeof value[1] === "string" ? value[1] : "";
    const words = text.trim().split(/\s+/u).filter(Boolean);
    const letters = (words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1))
        .map((word) => [...word][0].toLocaleUpperCase());
    return letters.join("");
}
export function kanbanCardId(record) {
    const id = record["id"];
    if (typeof id !== "number") throw new ClientError("server", "A kanban record has no id.");
    return id;
}
export function kanbanIsEmptyValue(value) {
    if (value === false || value === null || value === undefined || value === "") return true;
    if (Array.isArray(value) && value.length === 0) return true;
    return false;
}
export function kanbanAccentClass(record, accent) {
    const rawColor = accent ? record[accent.name] : undefined;
    return typeof rawColor === "number" && rawColor > 0
        ? ` kanban-card-accent-${Math.abs(Math.trunc(rawColor)) % 12}` : "";
}
export function kanbanCardLineIcon(field) {
    if (field.widget === "email") return "mail";
    if (field.widget === "phone") return "phone";
    if (field.kind === "date" || field.kind === "datetime") return "calendar";
    return undefined;
}
export function kanbanTileTone(seed) {
    let hash = 0;
    for (const ch of seed) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return (hash % 11) + 1;
}
/** Geometric roving focus move of kanban.ts renderKanbanCards (cards carry offsetTop/offsetLeft). */
export function kanbanFocusMove(cards, from, key) {
    if (key === "ArrowLeft") return from - 1;
    if (key === "ArrowRight") return from + 1;
    if (key === "Home") return 0;
    if (key === "End") return cards.length - 1;
    const top = cards[from].offsetTop, left = cards[from].offsetLeft;
    const rows = key === "ArrowDown"
        ? cards.slice(from + 1).filter((card) => card.offsetTop > top)
        : cards.slice(0, from).filter((card) => card.offsetTop < top).reverse();
    const row = rows.filter((card) => card.offsetTop === rows[0]?.offsetTop);
    const target = row.reduce((best, card) =>
        !best || Math.abs(card.offsetLeft - left) < Math.abs(best.offsetLeft - left) ? card : best, undefined);
    return target ? cards.indexOf(target) : from;
}
export function kanbanFocusTarget(cards, from, key) {
    if (!cards.length) return undefined;
    const index = Math.max(0, Math.min(cards.length - 1, kanbanFocusMove(cards, from, key)));
    return cards[index];
}
/** Arrow-key target on the grouped board, skipping folded/empty columns. */
export function kanbanBoardFocusTarget(lists, card, key) {
    const shown = lists.filter((list) => list.length);
    const at = shown.findIndex((list) => list.includes(card));
    if (at < 0) return undefined;
    const own = shown[at], row = own.indexOf(card);
    return key === "ArrowUp" ? own[row - 1]
        : key === "ArrowDown" ? own[row + 1]
            : key === "Home" ? own[0]
                : key === "End" ? own[own.length - 1]
                    : shown[at + (key === "ArrowLeft" ? -1 : 1)]?.[0];
}
const badKanbanRecords = () => { throw new ClientError("server", "Invalid kanban column records."); };
/** Validate a grouped read with `auto_unfold` and first cards (`__records`). */
export function decodeKanbanGroups(raw, field, spec, limit, maxCards, sum) {
    const answer = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : undefined;
    const rows = Array.isArray(answer?.["groups"]) ? answer["groups"] : undefined;
    const cards = [];
    const plain = rows?.map((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) { cards.push(undefined); return item; }
        const { __records: records, ...rest } = item;
        if (records === undefined) { cards.push(undefined); return rest; }
        const count = rest["__count"];
        if (!Array.isArray(records) || typeof count !== "number" || records.length > count || records.length > maxCards) return badKanbanRecords();
        const ids = new Set();
        for (const record of records) {
            const id = record && typeof record === "object" && !Array.isArray(record) ? record["id"] : undefined;
            if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || ids.has(id)) return badKanbanRecords();
            ids.add(id);
        }
        cards.push(records);
        return rest;
    });
    const decoded = decodeGroups(plain === undefined ? raw : { ...answer, groups: plain }, field, limit, { spec, aggregates: sum ? [sum] : [] });
    const columns = decoded.groups.map((group, index) => {
        const records = cards[index];
        const total = sum ? group.aggregates?.[`${sum.field}:sum`] : null;
        return {
            ...(sum ? { sum: typeof total === "number" ? total : 0 } : {}),
            key: group.key, label: group.label, count: group.count, domain: group.domain,
            value: group.value, ...(records ? { records } : {}),
        };
    });
    const unset = columns.findIndex((item) => item.value === false);
    if (unset > 0) columns.unshift(...columns.splice(unset, 1));
    return { columns, length: decoded.length };
}
/** What the grouped read is told about the user's columns (`opening_info`). */
export function kanbanOpeningInfo(state, pageSize, loaded) {
    const same = (value) => JSON.stringify(value);
    const folded = new Set((state?.folded ?? []).map(same)), named = new Set();
    const info = (state?.folded ?? []).map((value) => ({ value, folded: true }));
    const opened = (value) => {
        named.add(same(value));
        info.push({ value, folded: false, limit: Math.max(pageSize, loaded?.get(value) ?? 0), offset: 0 });
    };
    for (const value of state?.opened ?? []) opened(value);
    for (const [value, count] of loaded ?? []) {
        if (count > pageSize && !folded.has(same(value)) && !named.has(same(value))) opened(value);
    }
    return info.length ? info : undefined;
}
export const kanbanColumnRecordsText = (count) => count === 1 ? "1 record" : `${count} records`;
export function kanbanColumnAriaLabel(column) {
    return `${column.label}, ${kanbanColumnRecordsText(column.count)}`;
}
/** Pure footer state of one open kanban column (renderKanbanBoard). */
export function kanbanColumnStatus(column, maxCards) {
    const left = column.count - column.records.length;
    if (column.error !== undefined) return { kind: "error", left, message: column.error };
    if (left > 0 && column.records.length >= maxCards) {
        return {
            kind: "bound", left,
            message: `Showing the first ${column.records.length} of ${kanbanColumnRecordsText(column.count)}. Narrow the search to see the others.`,
        };
    }
    if (column.busy && !column.records.length) return { kind: "loading", left, message: "Loading records" };
    if (left > 0) return { kind: "loadMore", left, label: `Load more (${left} left)` };
    if (!column.records.length) return { kind: "empty", left, message: "No records" };
    return { kind: "none", left };
}

/** A stage is identified by its id, independently of its name or its count under the current filter. */
export function expandScopedColumns(field, catalogue, populated, folded) {
    const groups = new Map(populated.map((column) => [column.value, column]));
    const columns = catalogue.map((choice) => {
        const existing = groups.get(choice.id);
        groups.delete(choice.id);
        if (existing) return { ...existing, label: choice.display_name };
        return {
            key: JSON.stringify(choice.id), value: choice.id, label: choice.display_name,
            count: 0, domain: [[field, "=", choice.id]], sum: 0,
            ...(folded.includes(choice.id) ? {} : { records: [] }),
        };
    });
    if (groups.size) throw new ClientError("server", "The column catalogue has changed. Reload the board.");
    return columns;
}

// ========================================================================================
// GROUP: columns -- columns.ts / column-choices.ts pure parts
// ========================================================================================
export const LIST_COLUMN_AUTO_MAX = 480;
export const LIST_COLUMN_FLEX_MIN = 80;
export const LIST_COLUMN_NAME_MIN = 160;
export const LIST_COLUMN_CELL_PADDING = 24;
export const LIST_COLUMN_CHOOSER_HEADER_MIN = LIST_COLUMN_CELL_PADDING / 2 + 44 + 6 + 44 + 16;
export const LIST_COLUMN_MAX_WIDTH = 4096;
export const LIST_COLUMN_FRAME_SELECTOR = 40;
export const LIST_COLUMN_FRAME_ACTIONS = 40;
const LIST_COLUMN_NAME_KINDS = new Set(["char", "many2one"]);
export const LIST_COLUMN_WIDTH_RULES = Object.freeze({
    integer: Object.freeze({ fixed: true, lo: 64, hi: 140 }),
    float: Object.freeze({ fixed: true, lo: 80, hi: 180 }),
    monetary: Object.freeze({ fixed: true, lo: 80, hi: 180 }),
    date: Object.freeze({ fixed: true, lo: 96, hi: 200 }),
    datetime: Object.freeze({ fixed: true, lo: 140, hi: 240 }),
    priority: Object.freeze({ fixed: true, lo: 64, hi: 140 }),
    color: Object.freeze({ fixed: true, lo: 48, hi: 96 }),
    handle: Object.freeze({ fixed: true, lo: 40, hi: 48 }),
    boolean: Object.freeze({ fixed: false, lo: 56, hi: 100 }),
    boolean_favorite: Object.freeze({ fixed: false, lo: 56, hi: 100 }),
    boolean_icon: Object.freeze({ fixed: false, lo: 56, hi: 100 }),
    boolean_toggle: Object.freeze({ fixed: false, lo: 56, hi: 100 }),
    many2many_tags: Object.freeze({ fixed: false, lo: 98 }),
    text: Object.freeze({ fixed: false, lo: LIST_COLUMN_FLEX_MIN, hi: 600 }),
    html: Object.freeze({ fixed: false, lo: LIST_COLUMN_FLEX_MIN, hi: 600 }),
});

/** Fits measured widths to the room: each column kept within its bounds, then share spare/excess. */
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
                const cap = columns[i].max ?? Infinity, next = Math.min(cap, widths[i] + step);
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
/** Width rule chosen by an arch width, then widget, then kind. */
export function listColumnRule(column) {
    if (column.width) {
        const lo = column.width.min + LIST_COLUMN_CELL_PADDING;
        const hi = column.width.max === undefined ? undefined : column.width.max + LIST_COLUMN_CELL_PADDING;
        return hi === lo ? { fixed: true, lo, hi } : hi === undefined ? { fixed: false, lo } : { fixed: false, lo, hi };
    }
    return (column.widget ? LIST_COLUMN_WIDTH_RULES[column.widget] : undefined)
        ?? (column.kind ? LIST_COLUMN_WIDTH_RULES[column.kind] : undefined);
}
export function listColumnNameIndex(columns) {
    return columns.findIndex((column) => column.kind !== undefined && LIST_COLUMN_NAME_KINDS.has(column.kind) && !listColumnRule(column));
}
export function listColumnFloor(column, index, nameIndex, controlsMin = 0) {
    const rule = listColumnRule(column);
    return Math.max(controlsMin, rule?.lo ?? (index === nameIndex ? LIST_COLUMN_NAME_MIN : LIST_COLUMN_FLEX_MIN));
}
/** Spec from a measured one-line content width bounded by the column's rule. */
export function listColumnSpec(column, measured, floor) {
    const rule = listColumnRule(column);
    if (rule?.fixed) {
        const width = Math.max(floor, Math.min(rule.hi ?? floor, measured));
        return { width, min: width, max: width };
    }
    if (rule?.hi !== undefined) return { width: measured, min: floor, max: Math.max(floor, rule.hi) };
    return { width: Math.min(LIST_COLUMN_AUTO_MAX, measured), min: floor };
}
export function listColumnManualMin(floor, controlsMin = 0) {
    return Math.max(controlsMin, Math.min(floor, LIST_COLUMN_FLEX_MIN));
}
export function listColumnClamp(value, manualMin) {
    return Math.max(manualMin, Math.min(LIST_COLUMN_MAX_WIDTH, Math.round(value)));
}
export function listColumnResize(width, delta, manualMin) {
    return listColumnClamp(width + delta, manualMin);
}
export function columnFrameActionsWidth(frame = { selector: true, actions: false }) {
    return frame.actions === true ? LIST_COLUMN_FRAME_ACTIONS
        : typeof frame.actions === "number" && frame.actions > 0 ? frame.actions : 0;
}
export function columnFrameSide(frame = { selector: true, actions: false }) {
    return (frame.selector ? LIST_COLUMN_FRAME_SELECTOR : 0) + columnFrameActionsWidth(frame);
}
/** Index of the column that receives the spare width (last unpinned flexible, else last unpinned). */
export function listColumnSpareIndex(entries, pinned) {
    for (let index = entries.length - 1; index >= 0; index--) {
        if (!pinned.has(entries[index].field.name) && entries[index].flexible) return index;
    }
    for (let index = entries.length - 1; index >= 0; index--) {
        if (!pinned.has(entries[index].field.name)) return index;
    }
    return -1;
}
export function tableIsWide(offsetWidth, clientWidth, colCount) {
    return offsetWidth > clientWidth + colCount;
}

/** Preference key for scoped column choices (`webclient_next.columns.<scope>`). */
export function columnChoicesKey(scope) {
    return scope ? `webclient_next.columns.${scope}` : undefined;
}
export function columnChoiceFields(fields) {
    const allowed = fields.filter((field) => !field.invisible);
    const anchor = allowed.find((field) => !field.defaultHidden) ?? allowed[0];
    const optional = allowed.filter((field) => field.name !== anchor?.name);
    return { allowed, anchor, optional };
}
/** Parse a saved localStorage column preference (`raw` JSON text or null) for the optional fields. */
export function columnChoicePreferences(optional, raw) {
    const choicesByName = new Map();
    const saved = JSON.parse(raw ?? "{}");
    if (Array.isArray(saved) && saved.every((name) => typeof name === "string")) {
        for (const field of optional) if (saved.includes(field.name)) choicesByName.set(field.name, false);
    } else if (saved !== null && typeof saved === "object" && !Array.isArray(saved) && Object.values(saved).every((value) => typeof value === "boolean")) {
        for (const field of optional) if (Object.hasOwn(saved, field.name)) choicesByName.set(field.name, saved[field.name]);
    } else throw new Error("Invalid saved column choices.");
    return choicesByName;
}
export function columnChoiceVisible(field, anchor, choicesByName) {
    return field.name === anchor?.name || (choicesByName.get(field.name) ?? !field.defaultHidden);
}
export function visibleColumnChoices(fields, choicesByName) {
    const { allowed, anchor } = columnChoiceFields(fields);
    return allowed.filter((field) => columnChoiceVisible(field, anchor, choicesByName));
}
/** Combined visibility state from an optional saved JSON preference string. */
export function columnChoiceState(fields, raw) {
    const { allowed, anchor, optional } = columnChoiceFields(fields);
    const choicesByName = columnChoicePreferences(optional, raw);
    return {
        allowed, anchor, optional, choicesByName,
        visible: allowed.filter((field) => columnChoiceVisible(field, anchor, choicesByName)),
    };
}

// ========================================================================================
// GROUP: hierarchy -- hierarchy.ts pure tree building / flattening
// ========================================================================================
export function hierarchyRoot(view) {
    const root = view.nodes[0];
    if (view.type !== "hierarchy" || root?.kind !== "hierarchy") {
        throw new ClientError("server", "Invalid hierarchy view description.");
    }
    return root;
}
export function hierarchyCardFields(root) {
    return root.children.flatMap((child) => child.kind === "field" && !child.field.invisible ? [child.field] : []);
}
export function hierarchyRelationId(value) {
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const id = value["id"];
        if (typeof id === "number" && Number.isSafeInteger(id) && id > 0) return id;
    }
    if (Array.isArray(value) && typeof value[0] === "number" && value[0] > 0) return value[0];
    return null;
}
export function hierarchyPaletteIndex(raw, seedText) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.abs(Math.trunc(raw)) % 12;
    let hash = 0;
    for (const ch of seedText) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return (hash % 11) + 1;
}
/** Build the parent/children maps and top-level roots from loaded records. */
export function hierarchyBuild(records, parentFieldName) {
    const byId = new Map(), childrenMap = new Map(), parentMap = new Map();
    for (const rec of records) {
        const id = rec["id"];
        if (typeof id !== "number") continue;
        byId.set(id, rec);
    }
    for (const [id, rec] of byId) {
        const pid = hierarchyRelationId(rec[parentFieldName]);
        const validParent = pid !== null && pid !== id && byId.has(pid) ? pid : null;
        parentMap.set(id, validParent);
        if (validParent !== null) {
            const list = childrenMap.get(validParent) ?? [];
            list.push(id);
            childrenMap.set(validParent, list);
        }
    }
    const roots = [];
    for (const [id] of byId) if (parentMap.get(id) === null) roots.push(id);
    return { byId, childrenMap, parentMap, roots };
}
export function hierarchyDescendantCount(childrenMap, id, visited = new Set()) {
    if (visited.has(id)) return 0;
    visited.add(id);
    const direct = childrenMap.get(id) ?? [];
    let total = direct.length;
    for (const childId of direct) total += hierarchyDescendantCount(childrenMap, childId, visited);
    return total;
}
export function hierarchyDescendants(childrenMap, id, found = new Set()) {
    for (const child of childrenMap.get(id) ?? []) {
        if (!found.has(child)) { found.add(child); hierarchyDescendants(childrenMap, child, found); }
    }
    return found;
}
export function hierarchyAncestorChain(parentMap, id) {
    const chain = [], seen = new Set();
    let current = parentMap.get(id) ?? null;
    while (current !== null && !seen.has(current)) {
        seen.add(current);
        chain.unshift(current);
        current = parentMap.get(current) ?? null;
    }
    return chain;
}
/** Initial expanded/focused state (kept across renders through the `state` object). */
export function hierarchyInitialState(model, focusId, state = {}) {
    const { byId, childrenMap, parentMap, roots } = model;
    const restored = state.expanded !== undefined;
    const expanded = state.expanded ?? new Set();
    state.expanded = expanded;
    let activeFocus = restored
        ? state.focus !== undefined && state.focus !== null && byId.has(state.focus) ? state.focus : null
        : focusId !== undefined && byId.has(focusId) ? focusId : null;
    if (restored) {
        for (const id of [...expanded]) if (!byId.has(id)) expanded.delete(id);
    } else if (activeFocus !== null) {
        if ((childrenMap.get(activeFocus)?.length ?? 0) > 0) expanded.add(activeFocus);
        else if (parentMap.get(activeFocus) !== null) {
            activeFocus = parentMap.get(activeFocus);
            expanded.add(activeFocus);
        }
    } else if (roots.length === 1 && (childrenMap.get(roots[0])?.length ?? 0) > 0) {
        expanded.add(roots[0]);
    }
    return { expanded, activeFocus };
}
/** One renderLevel result: cards in order and branches opened under them. */
export function hierarchyLevelView(childrenMap, expanded, ids) {
    const cards = [], openChildren = [];
    for (const id of ids) {
        const kids = childrenMap.get(id) ?? [];
        const isExpanded = expanded.has(id) && kids.length > 0;
        cards.push({ id, expanded: isExpanded });
        if (isExpanded) openChildren.push({ parentId: id, children: kids });
    }
    return { cards, openChildren };
}
/** Visible nodes in draw order (cards at each level, then opened branches recursively). */
export function hierarchyVisibleNodes(childrenMap, expanded, ids, depth = 0) {
    const out = [];
    for (const id of ids) {
        const kids = childrenMap.get(id) ?? [];
        const isExpanded = expanded.has(id) && kids.length > 0;
        out.push({ id, depth, expanded: isExpanded });
        if (isExpanded) out.push(...hierarchyVisibleNodes(childrenMap, expanded, kids, depth + 1));
    }
    return out;
}
export function hierarchyToggleLabel(childNoun, directCount, totalSub) {
    return totalSub > directCount ? `${childNoun}: ${directCount} (${totalSub})` : `${childNoun}: ${directCount}`;
}
export function hierarchyTitleOf(record, titleField, formatField) {
    if (titleField) {
        const text = formatField(titleField, record);
        if (text) return text;
    }
    const name = record["display_name"] ?? record["name"];
    return typeof name === "string" && name ? name : `#${String(record["id"])}`;
}

// ========================================================================================
// GROUP: activity -- activity-view.ts pure matrix rules
// ========================================================================================
export function activityRoot(view) {
    const root = view.nodes[0];
    if (view.type !== "activity" || root?.kind !== "activity") {
        throw new ClientError("server", "Invalid activity view description.");
    }
    return root;
}
export function activitySummaryFields(root) {
    return root.children.flatMap((child) => child.kind === "field" && !child.field.invisible ? [child.field] : []);
}
/** Today's date as `YYYY-MM-DD` in the browser's own time zone. */
export function localDateIso(now = new Date()) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}
export const ACTIVITY_STATE_ORDER = { overdue: 0, today: 1, planned: 2 };
/** Group activities by `${res_id}:${activity_type_id}` and count states per type column. */
export function activityBuildMatrix(types, activities) {
    const byCell = new Map(), colCounts = new Map();
    for (const type of types) colCounts.set(type.id, { overdue: 0, today: 0, planned: 0 });
    for (const act of activities) {
        const key = `${act.res_id}:${act.activity_type_id}`;
        const bucket = byCell.get(key) ?? [];
        bucket.push(act);
        byCell.set(key, bucket);
        const counts = colCounts.get(act.activity_type_id);
        if (counts) counts[act.state]++;
    }
    return { byCell, colCounts };
}
export function activitySortItems(items) {
    return [...items].sort((a, b) =>
        ACTIVITY_STATE_ORDER[a.state] - ACTIVITY_STATE_ORDER[b.state]
        || a.date_deadline.localeCompare(b.date_deadline));
}
export function activityCellItems(byCell, resId, typeId) {
    return byCell.get(`${resId}:${typeId}`) ?? [];
}
export function activityTitleOf(record, titleField, formatField) {
    if (titleField) {
        const value = formatField(titleField, record);
        if (value) return value;
    }
    const name = record["display_name"] ?? record["name"];
    return typeof name === "string" && name ? name : `#${String(record["id"])}`;
}
export function validateActivitySchedule(recordId, typeId) {
    if (!Number.isSafeInteger(recordId) || recordId <= 0) {
        throw new ClientError("validation", "Choose the record to schedule the activity for.");
    }
    if (!Number.isSafeInteger(typeId) || typeId <= 0) {
        throw new ClientError("validation", "Choose an activity type.");
    }
    return { recordId, typeId };
}
export function activityColumnTotal(counts) {
    return counts.overdue + counts.today + counts.planned;
}
export function activityCountsLabel(counts) {
    return `${counts.overdue} overdue, ${counts.today} due today, ${counts.planned} planned`;
}

// ========================================================================================
// GROUP: period grid -- period-grid.ts pure grid/period calculations
// ========================================================================================
export const PERIOD_GRID_PAGE_SIZE = 96;
export function periodGridDimension(field, value) {
    if (value === false || value == null) return { key: "", label: "—" };
    if (field.kind === "many2one") {
        const record = validObject(value, field.label);
        const id = validInteger(record["id"], field.label);
        return { key: id, label: String(record["display_name"] || "#" + id) };
    }
    if (typeof value !== "string") throw new ClientError("server", "Invalid grid row.");
    return { key: value, label: field.selection?.find(([key]) => key === value)?.[1] ?? value };
}
export function periodGridNumericInput(raw, field) {
    if (field.kind === "integer" && /^-?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) return Number(raw);
    if (field.kind === "float" && /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return raw;
    throw new ClientError("validation", "Enter a numeric value.");
}
export const periodGridValueText = (value) => value == null || value === false ? "" : String(value);
/** ISO week number of a date (Luxon DateTime.weekNumber semantics). */
export function isoWeekNumber(date) {
    const d = makeUtcDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = makeUtcDate(d.getUTCFullYear(), 1, 1);
    return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
}
/** Build section/row/cell maps from `web_search_read` records, validating the grid shape. */
export function periodGridBuild(records, dims) {
    const sections = new Map(), periods = new Set();
    for (const record of records) {
        const group = dims.scope ? periodGridDimension(dims.scope, record[dims.scope.name]) : undefined;
        const key = group?.key ?? "";
        const section = sections.get(key) ?? { label: group?.label, rows: new Map() };
        const rowDimension = periodGridDimension(dims.row, record[dims.row.name]);
        const rowUnit = dims.unit ? periodGridDimension(dims.unit, record[dims.unit.name]) : undefined;
        const item = section.rows.get(rowDimension.key) ?? { label: rowDimension.label, unit: rowUnit, cells: new Map() };
        const date = record[dims.period.name];
        if (typeof date !== "string" || !/^\d{4}-\d\d-\d\d$/.test(date)) {
            throw new ClientError("validation", "Each grid record needs a period date.");
        }
        if (item.cells.has(date)) {
            throw new ClientError("validation", "Multiple records match one grid cell. Narrow the search or add a scope dimension.");
        }
        if (item.unit?.key !== rowUnit?.key) throw new ClientError("validation", "One grid row contains different units.");
        item.cells.set(date, record);
        section.rows.set(rowDimension.key, item);
        sections.set(key, section);
        periods.add(date);
    }
    return { sections, periods };
}
let periodRangeFormatter;
function periodDateFormat(locale) {
    return new Intl.DateTimeFormat(locale, { timeZone: "UTC", dateStyle: "long" });
}
export function periodGridFormatRange(start, end, locale = "en-US") {
    const formatter = periodDateFormat(locale);
    try {
        if (typeof formatter.formatRange === "function") return formatter.formatRange(start, end);
    } catch { /* fall through to two formatted dates */ }
    return `${formatter.format(start)} – ${formatter.format(end)}`;
}
/** Sorted period entries with dates, ISO week numbers and display labels. */
export function periodGridDates(periods, weekly = false, locale = "en-US") {
    return [...periods].sort().map((iso) => {
        const start = parseDateWire(iso);
        if (!start) throw new ClientError("validation", "Each grid record needs a period date.");
        const end = weekly ? new Date(start.getTime() + 6 * 86400000) : start;
        return {
            iso, date: start, end, week: isoWeekNumber(start), monthKey: iso.slice(0, 7),
            label: periodGridFormatRange(start, end, locale),
        };
    });
}
export function periodGridClampOffset(start, total) {
    return start && start >= total ? Math.max(0, Math.floor((total - 1) / PERIOD_GRID_PAGE_SIZE) * PERIOD_GRID_PAGE_SIZE) : start;
}
/** Pure cell display decision for a calculated metric. */
export function periodGridShowMetric(field, record, availableField) {
    if (availableField && record[availableField.name] !== true) {
        return { missing: true, value: "", text: "—", negative: false };
    }
    const value = periodGridValueText(record[field.name]);
    return { missing: false, value, text: value || "—", negative: /^-/.test(value) && Number(value) < 0 };
}

// ========================================================================================
// GROUP: authoring -- editor-types.ts / condition-tree.ts / condition-literals.ts /
// tree-editor-fields.ts / tree-editor-values.ts (pure validation, parsing, serialization)
// ========================================================================================
export const EDITOR_TEXT_BYTES = 4096;
export const EDITOR_OPTIONS_LIMIT = 1024;
export const EDITOR_OPTIONS_BYTES = 262144;

/** Bounded text acceptance with a byte ceiling; returns nothing and throws ClientError. */
export function editorText(value, label, maxBytes = EDITOR_TEXT_BYTES) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > EDITOR_OPTIONS_BYTES) {
        throw new ClientError("validation", "Editor text limit must be an integer from 0 to 262144.");
    }
    if (typeof value !== "string" || value.length > maxBytes || utf8Bytes(value) > maxBytes) {
        throw new ClientError("validation", `${label} must be text of at most ${maxBytes} bytes.`);
    }
}
/** Plain options object whose own enumerable/string keys all appear in the allow list. */
export function editorOptions(value, keys, label) {
    if (value === null || typeof value !== "object" ||
        (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
        throw new ClientError("validation", `${label} options must be a plain object.`);
    }
    for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== "string" || !keys.includes(key)) {
            throw new ClientError("validation", `Unknown ${label.toLowerCase()} option: ${String(key)}.`);
        }
    }
}

/** Hard safety ceilings for authored condition trees; callers may only lower them. */
export const AUTHORING_LIMITS = Object.freeze({
    sourceBytes: 65536,
    outputBytes: 65536,
    nodes: 1024,
    depth: 32,
});

/** Error carrying a source offset and whether the refusal is an admission ceiling. */
export class AuthoringError extends ClientError {
    constructor(message, offset = 0, admission = false, kind = "validation") {
        super(kind, message);
        this.name = "AuthoringError";
        this.offset = offset;
        this.admission = admission;
        this.kind = kind;
    }
}

export function fail(message) {
    throw new AuthoringError(message);
}
export function failAdmission(message) {
    throw new AuthoringError(message, 0, true);
}

const AUTHORING_PLAIN = (value, keys, label) => {
    if (!value || typeof value !== "object" ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
        fail(`${label} must be a plain object.`);
    }
    for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== "string" || !keys.includes(key)) {
            fail(`Unknown ${label.toLowerCase()} key: ${String(key)}.`);
        }
        if (!Object.getOwnPropertyDescriptor(value, key)?.enumerable ||
            !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), "value")) {
            fail(`${label} must contain data properties.`);
        }
    }
};

/** Validate all limit keys and positive lowerings before parsing or allocating a tree. */
export function resolveTreeLimits(limits = {}) {
    AUTHORING_PLAIN(limits, ["sourceBytes", "outputBytes", "nodes", "depth"], "Editor limits");
    const result = { ...AUTHORING_LIMITS };
    for (const key of ["sourceBytes", "outputBytes", "nodes", "depth"]) {
        const value = Object.hasOwn(limits, key) ? limits[key] : undefined;
        if (value !== undefined) {
            if (typeof value !== "number" || !Number.isSafeInteger(value) ||
                value < 1 || value > AUTHORING_LIMITS[key]) {
                fail(`Editor ${key} limit must be an integer from 1 to ${AUTHORING_LIMITS[key]}.`);
            }
            result[key] = value;
        }
    }
    return result;
}

const authoringTextBytes = (value, maximum, label) => {
    if (typeof value !== "string") fail(`${label} must be text.`);
    if (value.length > maximum) failAdmission(`${label} exceeds ${maximum} UTF-8 bytes.`);
    const bytes = utf8Bytes(value);
    if (bytes > maximum) failAdmission(`${label} exceeds ${maximum} UTF-8 bytes.`);
    return bytes;
};

/** Source ceiling check applied before any parsing or allocation. */
export function checkAuthoredSource(source, limits) {
    authoringTextBytes(source, resolveTreeLimits(limits).sourceBytes, "Authored source");
}
/** Output ceiling check applied to serialized literals before callbacks. */
export function checkAuthoredOutput(source, limits) {
    authoringTextBytes(source, resolveTreeLimits(limits).outputBytes, "Authored output");
}

/** Validate a technical field path using the selector's admission bounds. */
export function validateConditionPath(path) {
    authoringTextBytes(path, 1024, "Condition field path");
    if (typeof path !== "string" || path.split(".").length > 32 ||
        !/^[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)*$/.test(path)) {
        fail("Condition field path must contain valid technical names.");
    }
}

const makeBudget = (limits) => ({
    count: 0, bytes: 0, active: new Set(), ids: new Set(), limits: resolveTreeLimits(limits),
});

const enter = (value, depth, budget) => {
    if (!value || typeof value !== "object") fail("Condition tree entries must be objects.");
    if (budget.active.has(value)) fail("Condition tree contains a cycle.");
    AUTHORING_PLAIN(value, ["id", "kind", "value", "path", "operator", "children", "child", "items"], "Condition tree entry");
    if (depth > budget.limits.depth) failAdmission(`Condition tree exceeds ${budget.limits.depth} levels.`);
    if (++budget.count > budget.limits.nodes) failAdmission(`Condition tree exceeds ${budget.limits.nodes} nodes.`);
    budget.active.add(value);
};

const charge = (value, label, budget, maximum = 65536) => {
    budget.bytes += authoringTextBytes(value, maximum, label);
    if (budget.bytes > 65536) failAdmission("Condition tree text exceeds 65536 UTF-8 bytes.");
};

const dense = (value) => {
    if (Object.getPrototypeOf(value) !== Array.prototype ||
        Reflect.ownKeys(value).length !== value.length + 1) {
        fail("Condition collections must be dense data arrays.");
    }
    for (let index = 0; index < value.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !Object.hasOwn(descriptor, "value") || !descriptor.enumerable) {
            fail("Condition collections must be dense data arrays.");
        }
    }
};

const validateLiteralAt = (value, depth, budget) => {
    enter(value, depth, budget);
    switch (value.kind) {
        case "none":
            AUTHORING_PLAIN(value, ["kind"], "Condition literal");
            break;
        case "string":
            AUTHORING_PLAIN(value, ["kind", "value"], "Condition literal");
            charge(value.value, "Condition string", budget);
            break;
        case "integer":
            AUTHORING_PLAIN(value, ["kind", "value"], "Condition literal");
            if (typeof value.value !== "string" || value.value.length > 20 ||
                !/^(?:0|-[1-9][0-9]*|[1-9][0-9]*)$/.test(value.value)) {
                fail("Integer literal must be canonical signed 64-bit decimal text.");
            }
            if (BigInt(value.value) < -9223372036854775808n || BigInt(value.value) > 9223372036854775807n) {
                fail("Integer is outside the signed 64-bit range.");
            }
            break;
        case "float":
            AUTHORING_PLAIN(value, ["kind", "value"], "Condition literal");
            if (typeof value.value !== "number" || !Number.isFinite(value.value)) {
                fail("Float must be finite.");
            }
            break;
        case "boolean":
            AUTHORING_PLAIN(value, ["kind", "value"], "Condition literal");
            if (typeof value.value !== "boolean") fail("Boolean literal must contain a boolean.");
            break;
        case "list":
        case "tuple":
            AUTHORING_PLAIN(value, ["kind", "items"], "Condition literal");
            if (!Array.isArray(value.items)) fail("Collection literal items must be an array.");
            if (value.items.length > budget.limits.nodes - budget.count) {
                failAdmission(`Condition tree exceeds ${budget.limits.nodes} nodes.`);
            }
            dense(value.items);
            for (const item of value.items) validateLiteralAt(item, depth + 1, budget);
            break;
        default:
            fail("Unknown condition literal kind.");
    }
    budget.active.delete(value);
};

/** Shared literal admission includes every nested item and refuses cycles. */
export function validateConditionLiteral(value, limits) {
    validateLiteralAt(value, 1, makeBudget(limits));
}

/** Refuse malformed caller trees before cloning, rendering or serializing them. */
export function validateConditionTree(tree, limits) {
    const budget = makeBudget(limits);
    const visit = (value, depth) => {
        enter(value, depth, budget);
        charge(value.id, "Condition node ID", budget, 256);
        if (typeof value.id !== "string" || value.id.length === 0) {
            fail("Condition node ID must not be empty.");
        }
        if (budget.ids.has(value.id)) fail(`Condition node IDs must be unique: ${value.id}.`);
        budget.ids.add(value.id);
        switch (value.kind) {
            case "constant":
                AUTHORING_PLAIN(value, ["id", "kind", "value"], "Condition node");
                if (typeof value.value !== "boolean") fail("Condition constant must contain a boolean.");
                break;
            case "field":
                AUTHORING_PLAIN(value, ["id", "kind", "path"], "Condition node");
                validateConditionPath(value.path);
                charge(value.path, "Condition field path", budget, 1024);
                break;
            case "condition":
                AUTHORING_PLAIN(value, ["id", "kind", "path", "operator", "value"], "Condition node");
                validateConditionPath(value.path);
                charge(value.path, "Condition field path", budget, 1024);
                charge(value.operator, "Condition operator", budget, 32);
                if (value.operator === "") fail("Condition operator must not be empty.");
                validateLiteralAt(value.value, depth + 1, budget);
                break;
            case "not":
                AUTHORING_PLAIN(value, ["id", "kind", "child"], "Condition node");
                visit(value.child, depth + 1);
                break;
            case "and":
            case "or":
                AUTHORING_PLAIN(value, ["id", "kind", "children"], "Condition node");
                if (!Array.isArray(value.children)) fail("Condition group children must be an array.");
                if (value.children.length > budget.limits.nodes - budget.count) {
                    failAdmission(`Condition tree exceeds ${budget.limits.nodes} nodes.`);
                }
                dense(value.children);
                for (const child of value.children) visit(child, depth + 1);
                break;
            default:
                fail("Unknown condition node kind.");
        }
        budget.active.delete(value);
    };
    visit(tree, 1);
}

/** Bounded lexical reader shared by the authoring codecs; never executes source. */
export class AuthoringReader {
    constructor(source, limits, domainEnvelope = false) {
        this.source = source;
        this.domainEnvelope = domainEnvelope;
        this.offset = 0;
        this.items = 0;
        this.limits = resolveTreeLimits(limits);
        checkAuthoredSource(source, limits);
    }
    skip() {
        while (this.offset < this.source.length) {
            const character = this.source[this.offset];
            if (/[ \t\r\n]/.test(character)) {
                this.offset++;
                continue;
            }
            if (/\s/.test(character)) {
                const code = character.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
                this.error(`Invalid whitespace U+${code} in authored source.`);
            }
            break;
        }
    }
    peek() {
        this.skip();
        return this.source[this.offset] ?? "";
    }
    consume(text) {
        this.skip();
        if (!this.source.startsWith(text, this.offset)) return false;
        this.offset += text.length;
        return true;
    }
    word(text) {
        this.skip();
        if (!this.source.startsWith(text, this.offset) ||
            /[a-zA-Z0-9_]/.test(this.source[this.offset + text.length] ?? "")) return false;
        this.offset += text.length;
        return true;
    }
    error(message, kind = "validation") {
        throw new AuthoringError(message, this.offset, false, kind);
    }
    depth(depth) {
        if (depth > this.limits.depth + (this.domainEnvelope ? 1 : 0)) {
            throw new AuthoringError(`Condition tree exceeds ${this.limits.depth} levels.`, this.offset, true);
        }
    }
    charge() {
        if (++this.items > (this.domainEnvelope ? 5 * this.limits.nodes + 1 : this.limits.nodes)) {
            throw new AuthoringError(`Condition tree exceeds ${this.limits.nodes} nodes.`, this.offset, true);
        }
    }
    end(message) {
        if (this.peek() !== "") this.error(message);
    }
    literal(depth = 1) {
        this.depth(depth);
        const start = this.offset;
        const character = this.peek();
        if (character === "'" || character === '"') {
            this.charge();
            return { kind: "string", value: this.string() };
        }
        if (this.word("True")) {
            this.charge();
            return { kind: "boolean", value: true };
        }
        if (this.word("False")) {
            this.charge();
            return { kind: "boolean", value: false };
        }
        if (this.word("None")) {
            this.charge();
            return { kind: "none" };
        }
        if (character === "[" || character === "(") {
            if (character === "[") this.charge();
            this.offset++;
            const closing = character === "[" ? "]" : ")";
            const items = [];
            if (this.consume(closing)) {
                if (character === "(") this.charge();
                return { kind: character === "[" ? "list" : "tuple", items };
            }
            while (true) {
                items.push(this.literal(depth + 1));
                if (this.consume(closing)) break;
                if (!this.consume(",")) this.error(`Expected comma or ${closing} in literal collection.`);
                if (this.consume(closing)) break;
            }
            if (character === "(" && items.length === 1 &&
                !this.source.slice(start, this.offset).match(/,\s*\)$/)) return items[0];
            if (character === "(") this.charge();
            return { kind: character === "[" ? "list" : "tuple", items };
        }
        if (/[+\-0-9.]/.test(character) && character !== "") {
            this.charge();
            const match = /^[+-]?(?:(?:0|[1-9][0-9]*)(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/
                .exec(this.source.slice(this.offset));
            if (!match) this.error("Malformed numeric literal.");
            const token = match[0];
            this.offset += token.length;
            if (/[a-zA-Z0-9_.]/.test(this.source[this.offset] ?? "")) {
                this.error("Malformed numeric literal.");
            }
            if (/[.eE]/.test(token)) {
                const value = Number(token);
                if (!Number.isFinite(value)) this.error("Float must be finite.");
                return { kind: "float", value };
            }
            if (token.length > 21) this.error("Integer is outside the signed 64-bit range.");
            const value = BigInt(token);
            if (value < -9223372036854775808n || value > 9223372036854775807n) {
                this.error("Integer is outside the signed 64-bit range.");
            }
            return { kind: "integer", value: value.toString() };
        }
        if (character === "" || character === "]" || character === ")" || character === ",") {
            this.error("Expected a literal.");
        }
        this.error("Dynamic operands are outside the authoring grammar.", "unsupported");
    }
    string() {
        const quote = this.source[this.offset++];
        let result = "";
        while (this.offset < this.source.length) {
            const character = this.source[this.offset++];
            if (character === quote) return result;
            if (character === "\n" || character === "\r") this.error("Unescaped newline in string literal.");
            if (character !== "\\") {
                result += character;
                continue;
            }
            const escape = this.source[this.offset++];
            switch (escape) {
                case "\\":
                case "'":
                case '"':
                    result += escape;
                    break;
                case "n":
                    result += "\n";
                    break;
                case "r":
                    result += "\r";
                    break;
                case "t":
                    result += "\t";
                    break;
                case "b":
                    result += "\b";
                    break;
                case "f":
                    result += "\f";
                    break;
                case "x":
                case "u":
                case "U": {
                    const width = escape === "x" ? 2 : escape === "u" ? 4 : 8;
                    const hex = this.source.slice(this.offset, this.offset + width);
                    if (hex.length !== width || !/^[0-9a-fA-F]+$/.test(hex)) {
                        this.error("Malformed Unicode string escape.");
                    }
                    const point = Number.parseInt(hex, 16);
                    if (point > 0x10ffff) this.error("Unicode string escape is out of range.");
                    result += String.fromCodePoint(point);
                    this.offset += width;
                    break;
                }
                case undefined:
                    this.error("Unterminated string literal.");
                default:
                    this.error(`Unsupported string escape \\${escape}.`);
            }
        }
        this.error("Unterminated string literal.");
    }
}

/** Strict standalone literal conversion for value controls; refuses rather than defaulting. */
export function parseConditionLiteral(source, limits) {
    const reader = new AuthoringReader(source, limits);
    try {
        const value = reader.literal();
        reader.end("Unexpected text after the literal.");
        validateConditionLiteral(value, limits);
        return value;
    } catch (error) {
        if (error instanceof AuthoringError && error.kind === "unsupported") {
            throw new AuthoringError(error.message, error.offset);
        }
        throw error;
    }
}

/** Incremental UTF-8 output admission avoids building an oversized serialization. */
export class AuthoringWriter {
    constructor(limits) {
        this.limits = limits;
        this.chunks = [];
        this.bytes = 0;
        resolveTreeLimits(limits);
    }
    push(value) {
        const maximum = resolveTreeLimits(this.limits).outputBytes;
        if (value.length > maximum - this.bytes) {
            throw new AuthoringError(`Authored output exceeds ${maximum} UTF-8 bytes.`, 0, true);
        }
        this.bytes += utf8Bytes(value);
        if (this.bytes > maximum) {
            throw new AuthoringError(`Authored output exceeds ${maximum} UTF-8 bytes.`, 0, true);
        }
        this.chunks.push(value);
    }
    finish() {
        return this.chunks.join("");
    }
}

/** Write a previously admitted literal, retaining all semantic kind distinctions. */
export function writeConditionLiteral(value, writer) {
    switch (value.kind) {
        case "none":
            writer.push("None");
            break;
        case "boolean":
            writer.push(value.value ? "True" : "False");
            break;
        case "integer":
            writer.push(value.value);
            break;
        case "float": {
            const text = Object.is(value.value, -0) ? "-0" : String(value.value);
            writer.push(/[.eE]/.test(text) ? text : `${text}.0`);
            break;
        }
        case "string": {
            writer.push("'");
            for (const character of value.value) {
                const escaped = character === "'" ? "\\'"
                    : character === "\\" ? "\\\\"
                    : character === "\n" ? "\\n"
                    : character === "\r" ? "\\r"
                    : character === "\t" ? "\\t"
                    : character === "\b" ? "\\b"
                    : character === "\f" ? "\\f"
                    : character.charCodeAt(0) < 32 ||
                        (character.length === 1 && character.charCodeAt(0) >= 0xd800 &&
                            character.charCodeAt(0) <= 0xdfff)
                    ? `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`
                    : character;
                writer.push(escaped);
            }
            writer.push("'");
            break;
        }
        case "list":
        case "tuple":
            writer.push(value.kind === "list" ? "[" : "(");
            value.items.forEach((item, index) => {
                if (index > 0) writer.push(", ");
                writeConditionLiteral(item, writer);
            });
            if (value.kind === "tuple" && value.items.length === 1) writer.push(",");
            writer.push(value.kind === "list" ? "]" : ")");
            break;
    }
}

/** Serialize a strictly admitted literal without losing large integer precision. */
export function serializeConditionLiteral(value, limits) {
    validateConditionLiteral(value, limits);
    const writer = new AuthoringWriter(limits);
    writeConditionLiteral(value, writer);
    const source = writer.finish();
    checkAuthoredOutput(source, limits);
    return source;
}

const transformTree = (tree, id, update, limits) => {
    validateConditionTree(tree, limits);
    let found = false;
    const walk = (node, parent) => {
        if (node.id === id) {
            found = true;
            return update(node, parent);
        }
        if (node.kind === "and" || node.kind === "or") {
            const children = [];
            for (const child of node.children) {
                const changed = walk(child, node);
                if (changed !== undefined) children.push(changed);
            }
            return children.length === 0 && node.children.length !== 0
                ? undefined
                : { ...node, children };
        }
        if (node.kind === "not") {
            const child = walk(node.child, node);
            return child === undefined ? undefined : { ...node, child };
        }
        return node;
    };
    const edited = walk(tree);
    if (!found) fail(`Condition node ${id} does not exist.`);
    const result = edited ?? { id: tree.id, kind: "and", children: [] };
    validateConditionTree(result, limits);
    return result;
};

/** Replace one node atomically; failures leave the original untouched. */
export function replaceConditionNode(tree, id, replacement, limits) {
    validateConditionTree(replacement, limits);
    return transformTree(tree, id, () => replacement, limits);
}
/** Delete and prune empty ancestors, retaining an empty root editing container. */
export function removeConditionNode(tree, id, limits) {
    return transformTree(tree, id, () => undefined, limits);
}
/** Append only to an admitted AND/OR group. */
export function appendConditionNode(tree, parentId, node, limits) {
    validateConditionTree(node, limits);
    return transformTree(tree, parentId, (parent) => {
        if (parent.kind !== "and" && parent.kind !== "or") {
            fail("Conditions can only be appended to AND/OR groups.");
        }
        return { ...parent, children: [...parent.children, node] };
    }, limits);
}
/** Wrap a node in an alternating group while preserving its identity. */
export function nestConditionNode(tree, id, newId, limits) {
    return transformTree(tree, id, (node, parent) => ({
        id: newId,
        kind: parent?.kind === "and" ? "or" : "and",
        children: [node],
    }), limits);
}

// ---- tree editor provider policies ------------------------------------------------------
const treeMembership = (operator) => operator === "in" || operator === "not in";
const treeNumeric = (field) => ["integer", "many2one", "float", "monetary"].includes(field.kind);
const treeStringKind = (field) => ["char", "text", "date", "datetime", "selection"].includes(field.kind);
const TREE_UNSUPPORTED_MESSAGE = "Binary and collection condition values require a custom tree editor provider.";

/** Default policies are conservative; relation identities stay checked integer literals. */
export function defaultTreeEditorProvider(mode) {
    if (mode !== "domain" && mode !== "expression") {
        throw new ClientError("validation", "Invalid tree editor mode.");
    }
    const scalar = (field, value) => {
        if (field.kind === "boolean") return value.kind === "boolean";
        if (field.kind === "integer" || field.kind === "many2one") return value.kind === "integer";
        if (field.kind === "float" || field.kind === "monetary") {
            return value.kind === "float" || value.kind === "integer";
        }
        if (treeStringKind(field)) {
            return value.kind === "string" &&
                (field.kind !== "selection" ||
                    field.selection?.some(([key]) => key === value.value) === true);
        }
        return false;
    };
    const operators = (field) => {
        // An empty choice list explicitly excludes this kind from automatic creation.
        if (!treeNumeric(field) && !treeStringKind(field) && field.kind !== "boolean") return [];
        const values = [mode === "domain" ? "=" : "==", "!=", "in", "not in"];
        if (treeNumeric(field) || field.kind === "date" || field.kind === "datetime") {
            values.push("<", "<=", ">", ">=");
        }
        if (mode === "domain" && ["char", "text"].includes(field.kind)) {
            values.push("like", "not like", "ilike", "not ilike", "=like", "not =like", "=ilike", "not =ilike");
        }
        if (mode === "domain") values.push("=?");
        if (mode === "expression") values.push("is", "is not");
        return values.map((value) => ({ value, label: value }));
    };
    const initialValue = (field, operator) => {
        if (!operators(field).some((choice) => choice.value === operator)) {
            throw new ClientError("unsupported", TREE_UNSUPPORTED_MESSAGE);
        }
        if (treeMembership(operator)) return { kind: "list", items: [] };
        if (operator === "is" || operator === "is not") return { kind: "none" };
        if (field.kind === "boolean") return { kind: "boolean", value: false };
        if (field.kind === "integer" || field.kind === "many2one") return { kind: "integer", value: "0" };
        if (field.kind === "float" || field.kind === "monetary") return { kind: "float", value: 0 };
        if (field.kind === "selection") {
            const first = field.selection?.[0];
            if (!first) {
                throw new ClientError("validation", "Selection condition field has no available choices.");
            }
            return { kind: "string", value: first[0] };
        }
        if (treeStringKind(field)) return { kind: "string", value: "" };
        throw new ClientError("unsupported", TREE_UNSUPPORTED_MESSAGE);
    };
    const accepts = (field, operator, value) => {
        if (!operators(field).some((item) => item.value === operator)) return false;
        if (operator === "is" || operator === "is not") {
            return value.kind === "none" || value.kind === "boolean";
        }
        if (treeMembership(operator)) {
            return (value.kind === "list" || value.kind === "tuple") &&
                value.items.every((item) => scalar(field, item));
        }
        return scalar(field, value);
    };
    return {
        operators,
        initialValue,
        accepts,
        describe: (field, operator, value) => `${field.label} ${operator} ${serializeConditionLiteral(value)}`,
    };
}

const TREE_FIELD_KINDS = [
    "char", "text", "boolean", "integer", "float", "monetary", "date", "datetime",
    "selection", "many2one", "one2many", "many2many", "binary", "json",
];

/** Bounded snapshot of caller metadata, shared by rendering and path replacement. */
export function treeFieldMap(value) {
    if (!(value instanceof Map) || value.size > 1024) {
        throw new ClientError("validation", "Field metadata must be a map of at most 1024 fields.");
    }
    const snapshot = new Map();
    let bytes = 0;
    for (const [name, field] of value) {
        editorText(name, "Field identity", 256);
        if (!field || typeof field !== "object" ||
            !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) || field.name !== name) {
            throw new ClientError("validation", "Invalid field metadata identity.");
        }
        editorText(field.label, "Field label");
        if (!TREE_FIELD_KINDS.includes(field.kind)) {
            throw new ClientError("unsupported", `Unsupported tree field kind: ${String(field.kind)}.`);
        }
        if (typeof field.required !== "boolean" || typeof field.readonly !== "boolean") {
            throw new ClientError("validation", "Invalid field metadata policy.");
        }
        if (field.relation !== null) {
            editorText(field.relation, "Field relation identity", 256);
            if (!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(field.relation)) {
                throw new ClientError("validation", "Invalid field relation metadata.");
            }
        }
        bytes += utf8Bytes(name + field.label + (field.relation ?? ""));
        if (field.selection !== null) {
            if (!Array.isArray(field.selection) || field.selection.length > 1024) {
                throw new ClientError("validation", "Field selection metadata exceeds 1024 choices.");
            }
            const seen = new Set();
            for (const pair of field.selection) {
                if (!Array.isArray(pair) || pair.length !== 2) {
                    throw new ClientError("validation", "Invalid field selection metadata.");
                }
                editorText(pair[0], "Selection identity");
                editorText(pair[1], "Selection label");
                if (seen.has(pair[0])) {
                    throw new ClientError("validation", "Duplicate field selection identity.");
                }
                seen.add(pair[0]);
                bytes += utf8Bytes(pair[0] + pair[1]);
            }
        }
        if (bytes > 262144) {
            throw new ClientError("validation", "Field metadata text exceeds 262144 bytes.");
        }
        if (field.kind === "selection" && field.selection === null) {
            throw new ClientError("validation", "Selection condition field requires choices.");
        }
        snapshot.set(name, {
            ...field,
            selection: field.selection?.map((pair) => [pair[0], pair[1]]) ?? null,
        });
    }
    return snapshot;
}

// ========================================================================================
// GROUP: registries -- registry.ts (pure key admission), calendar-projection.ts, pivot-view.ts
// ========================================================================================
export class Registry {
    constructor(category) {
        this.category = category;
        this.values = new Map();
    }
    add(key, value) {
        if (!/^[a-zA-Z][a-zA-Z0-9_.]*$/.test(key)) {
            throw new ClientError("validation", `Invalid ${this.category} identity.`);
        }
        if (this.values.has(key)) {
            throw new ClientError("validation", `Duplicate ${this.category}: ${key}.`);
        }
        this.values.set(key, value);
    }
    get(key) {
        const value = this.values.get(key);
        if (value === undefined) {
            throw new ClientError("unsupported", `Unknown ${this.category}: ${key}.`);
        }
        return value;
    }
    entries() {
        return [...this.values.entries()];
    }
    has(key) {
        return this.values.has(key);
    }
    remove(key) {
        return this.values.delete(key);
    }
}

export const calendarProjections = new Registry("calendar projection");
export function registerCalendarProjection(model, factory) {
    calendarProjections.add(model, factory);
}

export const pivotVariants = new Registry("pivot variant");
export function registerPivotVariant(name, variant) {
    pivotVariants.add(name, variant);
}

// ========================================================================================
// GROUP: view edit / read mode -- view arch activeActions, list editable rows
// ========================================================================================
/** Context values treated as false (false, 0, "false", "0"). */
export function viewContextFalsy(value) {
    if (value === false || value === 0) return true;
    if (typeof value === "string") {
        const text = value.trim().toLowerCase();
        return text === "false" || text === "0";
    }
    return false;
}

/** Parse one arch capability attribute (`create`/`edit`/`delete`/`duplicate`). */
export function viewAttrEnabled(value, fallback = true) {
    if (value === undefined || value === null) return fallback;
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    const text = String(value).trim().toLowerCase();
    if (!text) return fallback;
    return !["0", "false", "off", "no"].includes(text);
}

/** Odoo `archInfo.activeActions` derived from the arch root attributes. */
export function viewActiveActions(attrs) {
    const source = attrs && typeof attrs === "object" ? attrs : {};
    const create = viewAttrEnabled(source.create, true);
    return {
        type: "view",
        edit: viewAttrEnabled(source.edit, true),
        create,
        delete: viewAttrEnabled(source.delete, true),
        duplicate: create && viewAttrEnabled(source.duplicate, true),
    };
}

/** Effective read-only mode of a view: props/params, context.edit and arch edit capability. */
export function viewReadonly(options = {}) {
    const props = options.props && typeof options.props === "object" ? options.props : {};
    const params = options.params && typeof options.params === "object" ? options.params : {};
    const view = options.view;
    if (props.readonly === true || params.readonly === true || params.readOnly === true
        || params.mode === "readonly" || params.mode === "read") return true;
    const context = options.context && typeof options.context === "object" ? options.context : {};
    if (viewContextFalsy(context.edit)) return true;
    if (view && view.canEdit === false) return true;
    if (view && view.activeActions && view.activeActions.edit === false) return true;
    return false;
}

/** Inline editing position of a list (`"top"`/`"bottom"`), or `""` when the list stays read-only. */
export function listEditableMode(view, options = {}) {
    if (viewReadonly({ ...options, view })) return "";
    const params = options.params && typeof options.params === "object" ? options.params : {};
    if (params.mode === "read") return "";
    const raw = view ? view.editable : undefined;
    if (raw === true) return "bottom";
    if (typeof raw === "string") {
        const text = raw.trim().toLowerCase();
        if (text === "top") return "top";
        if (text === "bottom" || text === "1" || text === "true") return "bottom";
    }
    return "";
}

/** Whether a list action (create/delete) is allowed in the current mode. */
export function listActionAllowed(kind, view, options = {}) {
    if (viewReadonly({ ...options, view })) return false;
    const context = options.context && typeof options.context === "object" ? options.context : {};
    if (viewContextFalsy(context[kind])) return false;
    const cap = kind === "create" ? "canCreate" : kind === "delete" ? "canDelete" : "canEdit";
    if (view && view[cap] === false) return false;
    if (view && view.activeActions && view.activeActions[kind] === false) return false;
    return true;
}
export function listCanCreate(view, options = {}) { return listActionAllowed("create", view, options); }
export function listCanDelete(view, options = {}) { return listActionAllowed("delete", view, options); }
export function listCanEdit(view, options = {}) { return !viewReadonly({ ...options, view }); }

const LIST_INLINE_KINDS = new Set([
    "char", "text", "integer", "float", "monetary", "boolean", "selection",
    "date", "datetime", "many2one", "reference", "many2one_reference", "json",
]);
const LIST_INLINE_WIDGETS = new Set([
    "char", "text", "integer", "float", "monetary", "boolean", "selection",
    "date", "datetime", "many2one", "reference", "many2one_reference", "json",
    "password", "email", "phone", "url", "badge", "label_selection",
    "boolean_checkbox", "boolean_toggle", "boolean_favorite", "radio",
    "percentage", "color", "color_picker", "copyclipboardchar", "copyclipboardurl",
    "copyclipboardtext", "many2one_avatar",
]);

/** Whether one list column can be edited inline (single-field controls only). */
export function listColumnEditable(column) {
    if (!column || typeof column !== "object" || column.isWidget || column.readonly === true) return false;
    const kind = typeof column.kind === "string" ? column.kind : "";
    if (!LIST_INLINE_KINDS.has(kind)) return false;
    const widget = typeof column.widget === "string" && column.widget ? column.widget : kind;
    return LIST_INLINE_WIDGETS.has(widget.toLowerCase());
}

/** Writable values for an inline-edited list row, from its draft and saved baseline. */
export function listDraftWriteValues(columns, initial, draft, options = {}) {
    const result = {};
    if (!draft || typeof draft !== "object" || Array.isArray(draft)) return result;
    const source = initial && typeof initial === "object" ? initial : {};
    const isNew = options.isNew === true;
    for (const column of Array.isArray(columns) ? columns : []) {
        if (!listColumnEditable(column)) continue;
        const name = column.name;
        if (typeof name !== "string" || !name || !Object.hasOwn(draft, name)) continue;
        let value = draft[name];
        if (!isNew && Object.is(value, source[name])) continue;
        if (column.kind === "many2one") {
            if (Array.isArray(value)) value = value.length ? value[0] : false;
            else if (value && typeof value === "object") value = value.id ?? false;
            if (value === undefined || value === null) value = false;
        }
        result[name] = value;
    }
    return result;
}
