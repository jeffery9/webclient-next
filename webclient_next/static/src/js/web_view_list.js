/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// List view: ListView.
// Split from web_views.js by view type. No WCR, evidence grade or maturity
// is changed by this refactor.
import { resolveFieldWidgetFor } from "./web_field_kernel.js";
import { formComponents } from "./web_view_form.js";
import { columnVisible, effectiveField, fieldDecorations } from "./web_forms_pure.js";
import { AppView } from "./web_view_base.js";
import { ClientError, ListGroupModel, groupRowToggleKey, listColumnEditable, listDraftWriteValues, listEditableMode } from "./web_views_pure.js";

export class ListView extends AppView {
    static template = "webclient_next.ListView";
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
