/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Secondary views: HierarchyView, ActivityView, PeriodGridView, TreeEditorView, QWebTemplateView.
// Split from web_views.js by view type. No WCR, evidence grade or maturity
// is changed by this refactor.
import { AppView, qwebTemplateProps, textOf, today, viewComponents } from "./web_view_base.js";
import { activityRoot, activitySummaryFields, hierarchyCardFields, hierarchyRoot } from "./web_views_pure.js";
import { Component, onWillStart, proxy, signal, useProps } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";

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
