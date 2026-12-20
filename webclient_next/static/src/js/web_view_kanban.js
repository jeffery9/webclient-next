/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Kanban view: KanbanTemplateNode/KanbanView (recursive QWeb template renderer + grouped board).
// Split from web_views.js by view type. No WCR, evidence grade or maturity
// is changed by this refactor.
import { odooActionRequest } from "./web_client_pure.js";
import { admitFieldEntry, fieldExtractProps, fieldRegistryKeys, standardFieldProps } from "./web_extensions_pure.js";
import { decodeKanbanFold, validKanbanFold, withKanbanColumn } from "./web_pure.js";
import { qwebKanbanScope, renderQwebTemplate } from "./web_qweb_pure.js";
import { AppView, textOf } from "./web_view_base.js";
import { ClientError, decodeKanbanGroups, kanbanGroupField, kanbanLayout, kanbanOpeningInfo, kanbanProgressBars, kanbanProgressConfig, kanbanRoot, kanbanSampleGraphValue } from "./web_views_pure.js";
import { Component } from "@odoo/owl";
import { registry } from "@web/core/registry";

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

