/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// OWL 3 restoration of the WebClient Next webclient form layer. Sources (read-only,
// current HEAD): addons/web/static/src/client/registry.ts, fields.ts,
// field-shell.ts, field-scalars.ts, field-relations.ts, field-picker.ts,
// field-currency.ts, statusbar.ts, relation-count.ts, form-layout.ts,
// record-form.ts, x2many.ts, app.ts.
//
// Responsibility split: the shared field-control kernel (Registry, field widget
// resolution, WidgetEnvironment, FieldShell/WidgetHost, ORM adapter and every
// field control) lives in web_field_kernel.js and is imported by both this
// module and web_views.js. This module owns the form-specific layer: record
// lifecycle, form/setting layout blocks and the arch `<widget>` components.
// Shared symbols are re-exported below for importer compatibility.
//
// Components compose the way the WebClient Next client does:
// - `RecordField` resolves the widget, owns validation state and composes
//   `FieldShell` + `WidgetHost` (kernel primitives).
// - `One2ManyControl` composes `X2ManyRow` + `RecordField` cells; the line form
//   dialog composes `FormLayout` + `RecordField`.
// - Form layout blocks mirror form-layout.ts (`TitleBlock`, `AsideBlock`,
//   `NotebookBlock`, `GroupBlock`, `HeaderBlock` + `HeaderActions`,
//   `ButtonBoxBlock`, `StatButton` via `ButtonControl`, `ChatterSlot`,
//   `DisplayWidget`) and compose children through `LayoutChildren` /
//   `LayoutBlock`.
// - `FormView` owns the record lifecycle (RecordState, effective nodes,
//   selected pages/aside, validation, buttons, save barrier) like the source
//   FormView; `RecordFormToolbar` and `RecordFormAlerts` are composed from
//   it. Pure decisions stay in web_forms_pure.js / web_form_meta.js.
//
// OWL 3 native primitives: proxy state, useProps, useService, hooks,
// t-component, t-set-slot / t-slot. No imperative DOM mounting is done here;
// WebClient Next's WidgetHandle/DOM presentation is carried by OWL components.
import { Component, onMounted, onWillStart, onWillUnmount, proxy, signal, t, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useRegistry } from "@web/core/registry_hook";
import { evaluateExpr } from "@web/core/py_js/py";
import { rpc } from "@web/core/network/rpc";
import { useService } from "@web/core/utils/hooks";
import { user } from "@web/core/user";
import { odooActionRequest } from "./web_client_pure.js";
import {
    ClientError,
    RecordState,
    SourceKeyed,
    applyOnchangeUpdate,
    attachSubviews,
    columnVisible,
    combineFields,
    editorLocale,
    effectiveField,
    effectiveNodes,
    evaluateFieldEmptiness,
    fieldDecorations,
    fieldKind,
    fieldRequestedWidget,
    fieldTooltip,
    formCanEdit,
    formCanSwitchToEdit,
    formInitialReadonly,
    formReadFirst,
    formReadonlyAfterSave,
    isInlineEditableColumn,
    lineFields,
    lineLabel,
    lineList,
    lineOnchangeValues,
    linePolicy,
    missingLineField,
    newLineKey,
    normalizeLineDefaults,
    notebookShownPage,
    occurrenceFields,
    parentOnchangeValues,
    parseOnchangeWarning,
    readRelationChoice,
    relationQuery,
    rowIdentity,
    specification,
    touchNewLine,
    updateInlineCellDraft,
    viewReadonlyForced,
} from "./web_forms_pure.js";
import { describeFormResponse, describeRelated } from "./web_form_meta.js";
import { CogMenu, ControlPanel, Pager, SearchBar, ViewSwitcher } from "./web_search.js";
import {
    admitFieldEntry, fieldExtractProps, fieldRegistryKeys, mergeComponentTable, ownActionServiceProps,
    standardFieldProps, nativeFieldRecordCompatible, nativeRecordContract, admitNativeWidgetKey,
    nativeEmptyFieldValue, viewJsClass, viewRootClasses,
} from "./web_extensions_pure.js";

// ---- Shared field-control kernel (re-exported for compatibility) ------------
// The field widget registry, controls, FieldShell/WidgetHost, ORM adapter and
// save barrier now live in web_field_kernel.js. They are re-exported here so
// existing importers keep working; web_views.js imports them from the kernel
// directly. See docs/owcs/formalism and the OWCS architecture notes.
import {
    makeSaveBarrier,
    errorText,
    Registry,
    fieldWidgets,
    registerFieldWidget,
    defineFieldWidget,
    resolveFieldWidgetFor,
    resolveFieldWidget,
    owlFieldWidget,
    widgetEnvironment,
    widgetComponentProps,
    FieldWidgetComponent,
    ArchiveFilter,
    InlineX2Many,
    makeRecordRpc,
    WidgetHost,
    fieldShellProps,
    FieldShell,
    ScalarControl,
    CodeControl,
    HtmlControl,
    BooleanControl,
    NumericControl,
    MonetaryControl,
    ProgressbarControl,
    DateControl,
    SelectionControl,
    RadioControl,
    PriorityControl,
    InlineSelectionControl,
    ColorControl,
    CopyClipboardControl,
    relationPickerProps,
    RelationPicker,
    relationAutocompleteProps,
    RelationAutocomplete,
    Many2OneControl,
    Many2ManyControl,
    StatusbarControl,
    RelationCountControl,
    StatInfoControl,
    AccountTaxTotalsControl,
    PaymentWidgetControl,
    ActionableErrorsControl,
    BinaryControl,
} from "./web_field_kernel.js";
export {
    makeSaveBarrier,
    Registry,
    fieldWidgets,
    registerFieldWidget,
    defineFieldWidget,
    resolveFieldWidgetFor,
    resolveFieldWidget,
    owlFieldWidget,
    widgetEnvironment,
    widgetComponentProps,
    FieldWidgetComponent,
    ArchiveFilter,
    InlineX2Many,
    makeRecordRpc,
    WidgetHost,
    fieldShellProps,
    FieldShell,
    ScalarControl,
    CodeControl,
    HtmlControl,
    BooleanControl,
    NumericControl,
    MonetaryControl,
    ProgressbarControl,
    DateControl,
    SelectionControl,
    RadioControl,
    PriorityControl,
    InlineSelectionControl,
    ColorControl,
    CopyClipboardControl,
    relationPickerProps,
    RelationPicker,
    relationAutocompleteProps,
    RelationAutocomplete,
    Many2OneControl,
    Many2ManyControl,
    StatusbarControl,
    RelationCountControl,
    StatInfoControl,
    AccountTaxTotalsControl,
    PaymentWidgetControl,
    ActionableErrorsControl,
    BinaryControl,
} from "./web_field_kernel.js";

export class One2ManyControl extends FieldWidgetComponent {
    static template = "webclient_next.One2ManyControl";

    setup() {
        super.setup();
        this.state = proxy({ adding: false });
    }
    get subview() { return this.field.subview; }
    get subviewError() { return this.field.subviewError || ""; }
    get caption() { return `${this.field.label}${this.required ? " *" : ""}`; }
    get rootClass() { return this.required ? "x2many-field field-required" : "x2many-field"; }
    get columnList() {
        const subview = this.subview;
        if (!subview) return [];
        const list = subview.list && subview.list.length ? subview.list : lineFields(subview);
        const fields = lineFields(subview);
        const scope = this.form && typeof this.form.lineScope === "function" ? this.form.lineScope(this.field) : {};
        return list
            .filter((field) => field && field.name !== "id" && !field.invisible
                && field.optional !== "hide" && columnVisible(field, fields, {}, scope))
            .map((field, index) => ({ ...field, columnKey: field.columnKey || `${field.name}:${index}` }));
    }
    get lines() {
        try { return lineList(this.form.fieldValue(this.field.name)); }
        catch { return []; }
    }
    get hasLines() { return this.lines.length > 0; }
    get editable() { return !this.readonly && Boolean(this.subview && this.subview.form); }
    get inlineCapable() { return this.editable && this.columnList.length > 0; }
    rowKey(line, index) { return rowIdentity(line, index); }
    inlineColumns() {
        return this.columnList.filter((column) => {
            try { return isInlineEditableColumn(column, { messages: true }); }
            catch { return false; }
        });
    }
    preferredColumn(line) {
        const scope = this.form && typeof this.form.lineScope === "function" ? this.form.lineScope(this.field) : {};
        const policy = linePolicy(this.subview, line || {}, scope);
        return this.inlineColumns().find((column) => {
            const candidate = policy.find((item) => item.name === column.name && !item.readonly && !item.invisible);
            if (!candidate) return false;
            try { return isInlineEditableColumn(column, { messages: true }); }
            catch { return false; }
        }) || null;
    }
    isEditing(line, index) {
        if (!this.form || typeof this.form.lineEditKey !== "function") return false;
        const key = this.form.lineEditKey(this.field.name);
        return Boolean(key) && key === rowIdentity(line, index);
    }
    rowProps(line, index) {
        return {
            field: this.field,
            form: this.form,
            line,
            index,
            columns: this.columnList,
            editing: this.isEditing(line, index),
            inlineCapable: this.inlineCapable,
        };
    }
    openLineForm(index) {
        if (!this.subview || !this.subview.form) return;
        if (typeof this.form.openLineDialog === "function") return this.form.openLineDialog(this.field, index);
    }
    openLine(line, index) {
        return this.openLineForm(index);
    }
    startEdit(line, index, column) {
        if (!this.inlineCapable) return this.openLineForm(index);
        if (typeof this.form.beginLineEdit === "function") {
            return this.form.beginLineEdit(this.field, rowIdentity(line, index), column || "");
        }
    }
    exitEdit(dropFresh) {
        if (typeof this.form.exitLineEdit === "function") return this.form.exitLineEdit(this.field, dropFresh);
    }
    addLine() {
        if (this.readonly) return undefined;
        if (!this.subview || !this.subview.form) {
            return typeof this.form.addLine === "function" ? this.form.addLine(this.field) : undefined;
        }
        if (!this.inlineCapable) return this.openLineForm(null);
        return this.addInlineLine();
    }
    async addInlineLine() {
        if (this.state.adding) return;
        this.state.adding = true;
        try {
            const key = typeof this.form.addLine === "function" ? await this.form.addLine(this.field) : undefined;
            if (!key) return;
            const rowKey = `k:${key}`;
            const lines = this.lines;
            const index = lines.findIndex((line, item) => rowIdentity(line, item) === rowKey);
            const line = index >= 0 ? lines[index] : { __key: key };
            const preferred = this.preferredColumn(line);
            if (!preferred) {
                this.openLineForm(index >= 0 ? index : null);
                return;
            }
            if (typeof this.form.beginLineEdit === "function") this.form.beginLineEdit(this.field, rowKey, preferred.name);
        } catch (error) {
            if (typeof this.form.reportError === "function") this.form.reportError(error);
        } finally {
            this.state.adding = false;
        }
    }
}

export class X2ManyRow extends Component {
    static template = "webclient_next.X2ManyRow";
    props = useProps({
        field: t.object(),
        form: t.object(),
        line: t.object(),
        index: t.number(),
        columns: t.array(),
        editing: t.boolean().optional(),
        inlineCapable: t.boolean().optional(),
    });

    setup() {
        this.components = this.props.form.components;
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
    }
    get rowLabel() { return lineLabel(this.props.line, this.props.field.subview); }
    lineScope() {
        const form = this.props.form;
        return form && typeof form.lineScope === "function" ? form.lineScope(this.props.field) : {};
    }
    get policy() {
        const subview = this.props.field.subview;
        return subview ? linePolicy(subview, this.props.line, this.lineScope()) : [];
    }
    get editing() { return Boolean(this.props.editing); }
    get dirty() { return this.props.line.id === undefined || this.props.line.__changed !== undefined; }
    get inlineCapable() {
        if (this.props.inlineCapable !== undefined) return Boolean(this.props.inlineCapable);
        return Boolean(this.props.field.subview && this.props.field.subview.form && this.props.columns.length > 0);
    }
    rowClass() {
        const names = ["x2many-row"];
        if (this.dirty) names.push("x2many-row-dirty");
        if (this.editing) names.push("x2many-row-editing");
        else names.push("x2many-row-open");
        return names.join(" ");
    }
    isEditing() { return this.editing; }
    rowAriaLabel() {
        const action = this.props.form.isReadonly() ? "Open" : this.inlineCapable ? "Edit" : "Open";
        return `${action} ${this.rowLabel}`;
    }
    hasForm() { return Boolean(this.props.field.subview && this.props.field.subview.form); }
    cellField(column) {
        const subview = this.props.field.subview;
        const base = this.policy.find((field) => field.name === column.name) || column;
        const fields = subview ? lineFields(subview) : [];
        const scope = this.lineScope();
        let policyField = base;
        if (subview) {
            try { policyField = effectiveField(base, fields, this.props.line, scope); }
            catch { policyField = base; }
        }
        if (!subview || !column) return policyField;
        try {
            const listField = effectiveField(column, fields, this.props.line, scope);
            return {
                ...policyField,
                readonly: Boolean(policyField.readonly) || Boolean(listField.readonly),
                required: Boolean(policyField.required) || Boolean(listField.required),
                invisible: Boolean(listField.invisible),
            };
        } catch {
            return policyField;
        }
    }
    isCellHidden(column) {
        try { return Boolean(this.cellField(column).invisible); }
        catch { return false; }
    }
    isEditable(column) {
        if (this.props.form.isReadonly()) return false;
        const field = this.cellField(column);
        if (field.readonly || field.invisible) return false;
        try { return isInlineEditableColumn(field, { messages: true }); }
        catch { return false; }
    }
    cellClass(column) {
        const field = this.cellField(column);
        const kind = column && column.kind ? column.kind : "char";
        const widget = column && typeof column.widget === "string" ? column.widget : "";
        const names = [`field-cell-${kind}`];
        if (["integer", "float", "monetary", "percentage"].includes(kind) || widget === "percentage") names.push("is-numeric");
        if (kind === "boolean" || widget === "boolean" || widget.startsWith("boolean_")) names.push("is-boolean");
        if (kind === "date" || kind === "datetime") names.push("is-date");
        if (typeof field.className === "string" && field.className.trim()) names.push(field.className.trim());
        const subview = this.props.field.subview;
        const fields = subview ? lineFields(subview) : [];
        for (const name of fieldDecorations(field, fields, this.props.line, this.lineScope())) names.push(`decoration-${name}`);
        return names.join(" ");
    }
    cellProps(column) {
        const field = this.cellField(column);
        const index = this.props.index;
        const editable = this.isEditing() && this.isEditable(column);
        return {
            field,
            form: this.props.form,
            value: this.props.line[field.name],
            readonly: !editable,
            viewContext: editable ? "form" : "list",
            cell: true,
            commit: (name, value) => this.props.form.editLine(this.props.field, index, name, value),
        };
    }
    cellViewWidgetProps(column) {
        const subview = this.props.field.subview;
        const scope = this.lineScope();
        const line = this.props.line || {};
        const form = this.props.form;
        const readonly = Boolean(form && typeof form.isReadonly === "function" ? form.isReadonly() : true);
        const host = {
            model: subview ? subview.model : "",
            values: line,
            fields: subview ? lineFields(subview) : [],
            readonly,
            recordId: () => (Number.isSafeInteger(line.id) ? line.id : undefined),
            context: () => (scope && scope.context && typeof scope.context === "object" ? scope.context : {}),
            scope: () => (scope && typeof scope === "object" ? scope : {}),
            editField: (name, value) => (form && typeof form.editLine === "function" ? form.editLine(this.props.field, this.props.index, name, value) : undefined),
            save: () => undefined,
            reload: () => undefined,
            orm: this.orm,
            action: this.action,
            notification: this.notification,
        };
        return {
            ...(column.widgetInfo ? { widgetInfo: column.widgetInfo } : {}),
            host,
            readonly,
            viewContext: "list",
        };
    }
    rowIdentityValue() { return rowIdentity(this.props.line, this.props.index); }
    startEdit(columnName) {
        const form = this.props.form;
        if (typeof form.beginLineEdit !== "function") return undefined;
        return form.beginLineEdit(this.props.field, this.rowIdentityValue(), columnName || "");
    }
    exitEdit(dropIfFresh) {
        const form = this.props.form;
        if (typeof form.exitLineEdit !== "function") return undefined;
        return form.exitLineEdit(this.props.field, Boolean(dropIfFresh));
    }
    openForm() {
        const form = this.props.form;
        if (typeof form.openLineDialog !== "function") return undefined;
        if (typeof form.exitLineEdit === "function") form.exitLineEdit(this.props.field, false);
        return form.openLineDialog(this.props.field, this.props.index);
    }
    activate(columnName) {
        if (this.props.form.isReadonly()) {
            const form = this.props.form;
            if (typeof form.openLineDialog === "function") form.openLineDialog(this.props.field, this.props.index);
            return;
        }
        if (this.inlineCapable) {
            this.startEdit(columnName);
            return;
        }
        this.openForm();
    }
    columnFromEvent(ev) {
        const target = ev && ev.target;
        if (!target || typeof target.closest !== "function") return "";
        const cell = target.closest("td[data-column]");
        return cell && cell.dataset && cell.dataset.column ? cell.dataset.column : "";
    }
    interactiveFromEvent(ev) {
        const target = ev && ev.target;
        if (!target || typeof target.closest !== "function") return false;
        return Boolean(target.closest("button, a[href], input, select, textarea"));
    }
    onRowClick(ev) {
        if (this.interactiveFromEvent(ev)) return;
        this.activate(this.columnFromEvent(ev));
    }
    onRowKeydown(ev) {
        if (!ev) return;
        const target = ev.target;
        if (this.editing) {
            if (ev.key === "Escape") {
                ev.preventDefault?.();
                ev.stopPropagation?.();
                this.exitEdit(true);
                return;
            }
            if (ev.key === "Enter") {
                const tag = String(target && target.tagName ? target.tagName : "").toUpperCase();
                if (tag !== "TEXTAREA" && (!target || !target.getAttribute || target.getAttribute("aria-expanded") !== "true")) {
                    ev.preventDefault?.();
                    if (target && typeof target.blur === "function") target.blur();
                    this.exitEdit(false);
                }
                return;
            }
        }
        if (target === ev.currentTarget || target === undefined) {
            if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault?.();
                this.activate("");
            }
        }
    }
    remove() {
        if (this.props.form.isReadonly()) return;
        return this.props.form.removeLine(this.props.field, this.props.index);
    }
}

/** Line form dialog (x2many.ts openLine): composes FormLayout + RecordField
 *  over the comodel's form sub-view. Save & New keeps it open; saved lines
 *  reach the parent record in one change when the dialog closes. */
export class X2ManyLineDialog extends Component {
    static template = "webclient_next.X2ManyLineDialog";
    props = useProps({
        field: t.object(),
        form: t.object(),
        index: t.number().optional(),
        initial: t.object().optional(),
        onClose: t.function().optional(),
    });

    setup() {
        this.components = formComponents;
        this.orm = useService("orm");
        this.rpc = this.props.form.rpc || makeRecordRpc(this.orm);
        this.field = this.props.field;
        this.subview = this.field.subview;
        this.currentIndex = typeof this.props.index === "number" ? this.props.index : null;
        this.initialValues = this.props.initial || undefined;
        this.working = this.safeLines();
        this.values = {};
        this.changed = new Set();
        this.committed = false;
        this.closed = false;
        this.lineEpoch = 0;
        this.pending = undefined;
        this.selectedPages = new Map();
        this.lineContext = this.computeLineContext();
        this.state = proxy({ version: 0, error: "", warning: "", busy: false });
        onWillStart(() => this.load());
    }
    safeLines() {
        try { return lineList(this.props.form.fieldValue(this.field.name)); }
        catch { return []; }
    }
    get readonly() {
        if (this.field.readonly) return true;
        const parent = this.props.form;
        return Boolean(parent && typeof parent.isReadonly === "function" && parent.isReadonly());
    }
    get model() { return this.subview ? this.subview.model : ""; }
    get record() {
        this.state.version;
        return { values: this.values, fields: lineFields(this.subview) };
    }
    formFields() {
        return lineFields(this.subview).filter((candidate) => candidate.name !== this.field.relationField && candidate.name !== "id");
    }
    computeLineContext() {
        const parent = this.props.form;
        let base = {};
        try { if (parent && typeof parent.context === "function") base = parent.context() || {}; }
        catch { base = {}; }
        try {
            const record = parent && parent.record ? parent.record : null;
            const values = record && record.values ? record.values : {};
            const fields = record && record.fields ? record.fields : [];
            return relationQuery(this.field, values, base, fields, "context").context;
        } catch { return base; }
    }
    context() { return this.lineContext || {}; }
    lineScope() {
        const parent = this.props.form;
        const record = parent && parent.record ? parent.record : null;
        const scope = {
            parentValues: record ? record.values : {},
            parentFields: record ? record.fields : [],
            context: this.context(),
        };
        try {
            if (parent && typeof parent.userId === "function") {
                const uid = parent.userId();
                if (uid !== undefined) scope.uid = uid;
            }
        } catch { /* keep the line context without a user id */ }
        return scope;
    }
    locale() {
        const parent = this.props.form;
        if (parent && typeof parent.locale === "function") return parent.locale();
        return "en-US";
    }
    numericLocale() {
        const parent = this.props.form;
        if (parent && typeof parent.numericLocale === "function") return parent.numericLocale();
        return { decimal_point: ".", thousands_sep: ",", grouping: [3, 0] };
    }
    dateLocale() {
        const parent = this.props.form;
        if (parent && typeof parent.dateLocale === "function") return parent.dateLocale();
        return { lang: "en-US", tz: "UTC", date_format: "%Y-%m-%d", time_format: "%H:%M:%S" };
    }
    isReadonly() { return this.readonly; }
    saveDisabled() { return Boolean(this.state.busy || this.readonly); }
    hasChatterHost() { return false; }
    title() {
        return this.currentIndex === null ? `Create ${this.field.label}` : `Open: ${this.field.label}`;
    }
    isExisting() { return this.currentIndex !== null; }
    errorText() { this.state.version; return this.state.error; }
    warningText() { this.state.version; return this.state.warning; }
    showWarning(warning) {
        if (!warning) return;
        this.state.warning = warning.title ? `${warning.title}: ${warning.message}` : String(warning.message || "");
    }
    formNodes() {
        const base = (this.subview && this.subview.form && this.subview.form.nodes) || [];
        try { return effectiveNodes(base, lineFields(this.subview), this.values, false, this.lineScope()); }
        catch { return base; }
    }
    layoutProps() {
        this.state.version;
        return { nodes: this.formNodes(), form: this, presentation: { viewContext: "form" } };
    }
    fieldValue(name) {
        this.state.version;
        return this.values[name];
    }
    recordId() { this.state.version; return this.values.id; }
    evaluateVisibility(document) {
        if (!document) return false;
        try {
            const probe = { name: "__visibility", kind: "char", label: "", modifiers: { invisible: document } };
            return Boolean(effectiveField(probe, lineFields(this.subview), this.values, this.lineScope()).invisible);
        } catch { return false; }
    }
    nodeVisible(node) {
        if (!node) return false;
        if (node.kind === "field") return !node.field.invisible;
        if (node.kind === "page" || node.kind === "ribbon") return !node.hidden;
        if (typeof node.hidden === "boolean") return !node.hidden;
        if (node.invisible) return !this.evaluateVisibility(node.invisible);
        return true;
    }
    pageChoice(node) { this.state.version; return this.selectedPages.get(node?.key ?? node); }
    selectPage(node, index) {
        if (node && typeof index === "number") this.selectedPages.set(node?.key ?? node, index);
        this.state.version += 1;
    }
    asideChoice(node) { this.state.version; return this.selectedPages.get(node?.key ?? node); }
    selectAside(node, choice) {
        this.selectedPages.set(node?.key ?? node, choice);
        this.state.version += 1;
    }
    reportError(error) { this.state.error = errorText(error); }
    notifyLayout() { this.state.version += 1; }
    async searchRelation(field, query) {
        const parent = this.props.form;
        if (parent && typeof parent.searchRelation === "function") return parent.searchRelation(field, query);
        return [];
    }
    async quickCreateRelation(field, name) {
        const parent = this.props.form;
        if (parent && typeof parent.quickCreateRelation === "function") return parent.quickCreateRelation(field, name);
        throw new ClientError("unsupported", "Quick create requires a relation.");
    }
    async openRecord(model, id) {
        if (this.closed || this.state.busy) return;
        await this.flush();
        if (this.closed) return;
        if (this.changed.size && !this.readonly) {
            try { this.commit(); }
            catch (error) { this.reportError(error); return; }
        }
        const parent = this.props.form;
        this.close();
        if (parent && typeof parent.openRecord === "function") await parent.openRecord(model, id);
    }
    async onButton() { return undefined; }
    async readLineDefaults() {
        const fields = this.formFields();
        const response = await this.rpc.call(this.subview.model, "default_get", {
            fields: fields.map((field) => field.name),
            context: this.context(),
        });
        const defaults = response && typeof response === "object" && !Array.isArray(response) ? response : {};
        return normalizeLineDefaults(defaults, fields);
    }
    async runLineOnchange(line, fieldNames, context) {
        const formFields = this.formFields();
        const payload = lineOnchangeValues(formFields, line);
        const inverse = this.field.relationField;
        const parent = this.props.form;
        const parentRecord = parent && parent.record ? parent.record : null;
        if (inverse) {
            const parentValues = parentRecord ? parentRecord.values : undefined;
            const parentFields = parentRecord ? parentRecord.fields : undefined;
            if (Array.isArray(parentFields) && parentFields.length && parentValues) {
                payload[inverse] = parentOnchangeValues(parentFields, parentValues);
            } else if (parentValues && typeof parentValues.id === "number" && Number.isSafeInteger(parentValues.id) && parentValues.id > 0) {
                payload[inverse] = parentValues.id;
            }
        }
        const id = line.id;
        const ids = typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? [id] : [];
        const response = await this.rpc.call(this.subview.model, "onchange", {
            ids,
            values: payload,
            field_names: [...fieldNames],
            fields_spec: specification(formFields),
            context,
        });
        const result = response && typeof response === "object" && !Array.isArray(response) ? response : {};
        const update = result.value && typeof result.value === "object" && !Array.isArray(result.value) ? result.value : {};
        const applied = applyOnchangeUpdate(formFields, line, update, fieldNames.length === 0);
        const warning = parseOnchangeWarning(result.warning);
        return { values: applied.values, changedKeys: applied.keys, warning };
    }
    async load() {
        this.lineEpoch += 1;
        this.pending = undefined;
        this.changed = new Set();
        this.selectedPages = new Map();
        this.lineContext = this.computeLineContext();
        try {
            if (this.currentIndex !== null) {
                this.values = { ...(this.working[this.currentIndex] || {}) };
                return;
            }
            if (this.initialValues) {
                const key = typeof this.initialValues.__key === "string" ? this.initialValues.__key : newLineKey();
                this.values = { ...this.initialValues, __key: key };
                this.initialValues = undefined;
                return;
            }
            const defaults = await this.readLineDefaults();
            const key = newLineKey();
            const outcome = await this.runLineOnchange({ ...defaults, __key: key }, [], this.lineContext);
            if (this.closed) return;
            this.values = { ...outcome.values, __key: key };
            if (outcome.changedKeys.length) touchNewLine(key, outcome.changedKeys);
            if (outcome.warning) this.showWarning(outcome.warning);
        } catch (error) {
            this.state.error = errorText(error);
        } finally {
            this.state.version += 1;
        }
    }
    applyFieldChange(name, value) {
        if (this.closed || this.readonly) return;
        const policy = linePolicy(this.subview, this.values, this.lineScope());
        const target = policy.find((candidate) => candidate.name === name);
        if (target && target.readonly) {
            this.state.error = "Readonly line fields cannot be changed.";
            return;
        }
        this.state.error = "";
        this.values = { ...this.values, [name]: value };
        this.changed.add(name);
        if (typeof this.values.__key === "string") touchNewLine(this.values.__key, [name]);
        this.state.version += 1;
        const sent = { ...this.values };
        const epoch = this.lineEpoch;
        const prior = this.pending;
        const work = (async () => {
            if (prior) { try { await prior; } catch { /* previous line onchange failed */ } }
            if (this.closed || epoch !== this.lineEpoch) return;
            const outcome = await this.runLineOnchange(sent, [name], this.lineContext);
            if (this.closed || epoch !== this.lineEpoch) return;
            const merged = { ...this.values };
            const appliedKeys = [];
            for (const key of outcome.changedKeys) {
                if (Object.is(this.values[key], sent[key]) && JSON.stringify(this.values[key]) !== JSON.stringify(outcome.values[key])) {
                    merged[key] = outcome.values[key];
                    appliedKeys.push(key);
                }
            }
            this.values = merged;
            for (const key of appliedKeys) this.changed.add(key);
            if (typeof this.values.__key === "string" && appliedKeys.length) touchNewLine(this.values.__key, appliedKeys);
            if (outcome.warning) this.showWarning(outcome.warning);
            if (appliedKeys.length) this.state.version += 1;
        })();
        const tracked = work.finally(() => { if (this.pending === tracked) this.pending = undefined; });
        tracked.catch((error) => { if (!this.closed) this.state.error = errorText(error); });
        this.pending = tracked;
    }
    editField(name, value) { this.applyFieldChange(name, value); }
    async flush() {
        const pending = this.pending;
        if (pending) { try { await pending; } catch { /* surfaced by the change itself */ } }
    }
    commit() {
        const absent = missingLineField(this.subview, this.field.relationField, this.values, this.lineScope());
        if (absent) throw new ClientError("validation", `${absent.label} is required.`);
        this.committed = true;
        if (this.currentIndex === null) {
            const key = typeof this.values.__key === "string" ? this.values.__key : newLineKey();
            touchNewLine(key, this.changed);
            this.working = [...this.working, { ...this.values, __key: key }];
            return;
        }
        const old = this.working[this.currentIndex] || {};
        if (old.id === undefined && typeof old.__key === "string") touchNewLine(old.__key, this.changed);
        const before = Array.isArray(old.__changed) ? old.__changed : [];
        const line = { ...old, ...this.values };
        if (old.id !== undefined && this.changed.size) line.__changed = [...new Set([...before, ...this.changed])];
        this.working = this.working.map((candidate, position) => (position === this.currentIndex ? line : candidate));
    }
    close(discard = false) {
        if (this.closed) return;
        this.lineEpoch += 1;
        this.pending = undefined;
        this.closed = true;
        if (this.committed && !discard) {
            const next = this.working.map((line) => ({ ...line }));
            if (typeof this.props.form.editField === "function") this.props.form.editField(this.field.name, next);
        }
        if (typeof this.props.onClose === "function") this.props.onClose();
    }
    async submitOnce(job) {
        if (this.state.busy || this.closed) return;
        this.state.busy = true;
        try { await job(); }
        catch (error) { this.reportError(error); }
        finally { this.state.busy = false; }
    }
    saveClose() {
        return this.submitOnce(async () => {
            await this.flush();
            if (this.closed) return;
            this.commit();
            this.close();
        });
    }
    saveNew() {
        return this.submitOnce(async () => {
            await this.flush();
            if (this.closed) return;
            this.commit();
            this.currentIndex = null;
            this.changed = new Set();
            this.values = {};
            this.selectedPages = new Map();
            await this.load();
        });
    }
    deleteLine() {
        if (this.closed) return;
        if (this.currentIndex === null) return this.close();
        const at = this.currentIndex;
        this.working = this.working.filter((_, position) => position !== at);
        this.committed = true;
        const next = this.working.map((line) => ({ ...line }));
        if (typeof this.props.form.editField === "function") this.props.form.editField(this.field.name, next);
        this.closed = true;
        this.lineEpoch += 1;
        if (typeof this.props.onClose === "function") this.props.onClose();
    }
    onSubmit(ev) {
        ev?.preventDefault?.();
        if (!this.readonly) return this.saveClose();
    }
}

// ---- Form layout blocks (re-exported for compatibility) ---------------------
// Layout blocks live in web_view_layout.js. They are imported here for the
// formComponents table and re-exported so existing importers keep working.
import {
    layoutNodeProps,
    LayoutBlockComponent,
    LayoutChildren,
    SettingsLayout,
    LayoutBlock,
    SheetBlock,
    PageBlock,
    GenericBlock,
    AppBlock,
    SettingsBlock,
    SettingBlock,
    ContainerBlock,
    WidgetBlock,
    GroupBlock,
    SeparatorBlock,
    HeadingBlock,
    TextBlock,
    TitleBlock,
    AsideBlock,
    NotebookBlock,
    HeaderActions,
    HeaderBlock,
    FooterBlock,
    ButtonControl,
    ButtonBoxBlock,
    ChatterSlot,
    DisplayWidget,
    FormLayout,
} from "./web_view_layout.js";
export {
    layoutNodeProps,
    LayoutBlockComponent,
    LayoutChildren,
    SettingsLayout,
    LayoutBlock,
    SheetBlock,
    PageBlock,
    GenericBlock,
    AppBlock,
    SettingsBlock,
    SettingBlock,
    ContainerBlock,
    WidgetBlock,
    GroupBlock,
    SeparatorBlock,
    HeadingBlock,
    TextBlock,
    TitleBlock,
    AsideBlock,
    NotebookBlock,
    HeaderActions,
    HeaderBlock,
    FooterBlock,
    ButtonControl,
    ButtonBoxBlock,
    ChatterSlot,
    DisplayWidget,
    FormLayout,
} from "./web_view_layout.js";

// ---- Arch view widgets (re-exported for compatibility) ----------------------
// The arch <widget/> host and its built-in widgets live in web_view_widget.js.
// They are imported here for the formComponents table and re-exported so
// existing importers keep working; web_view_base.js imports ViewWidget from
// the widget module directly.
import {
    ViewWidget,
    ViewWidgetFallback,
    ViewWidgetRibbon,
    ViewWidgetDocumentationLink,
    ViewWidgetNotificationAlert,
    ViewWidgetWeekDays,
    ViewWidgetSignature,
    ViewWidgetAttachDocument,
    ViewWidgetResConfigEdition,
    ViewWidgetResConfigDevTool,
    ViewWidgetResConfigInviteUsers,
    viewWidgetProps,
} from "./web_view_widget.js";
export {
    ViewWidget,
    ViewWidgetFallback,
    ViewWidgetRibbon,
    ViewWidgetDocumentationLink,
    ViewWidgetNotificationAlert,
    ViewWidgetWeekDays,
    ViewWidgetSignature,
    ViewWidgetAttachDocument,
    ViewWidgetResConfigEdition,
    ViewWidgetResConfigDevTool,
    ViewWidgetResConfigInviteUsers,
    viewWidgetProps,
} from "./web_view_widget.js";

// ---- RecordField: field node -> widget resolution + FieldShell -------------------------
export const formFieldProps = {
    field: t.object().optional(),
    node: t.object().optional(),
    form: t.object(),
    value: t.any().optional(),
    readonly: t.boolean().optional(),
    commit: t.function().optional(),
    viewContext: t.string().optional(),
    cell: t.boolean().optional(),
};

export class RecordField extends Component {
    static template = "webclient_next.RecordField";
    props = useProps(formFieldProps);

    setup() {
        this.components = this.props.form.components;
        this.state = proxy({ error: "" });
        this.recordEventStops = [];
        onWillUnmount(() => { for (const stop of this.recordEventStops.splice(0)) { try { stop(); } catch { /* already stopped */ } } });
    }
    get external() { return Boolean(this.props.commit); }
    get field() { return this.props.field || this.props.node.field; }
    get form() { return this.props.form; }
    get viewContext() { return this.props.viewContext || "form"; }
    get jsClass() {
        const raw = typeof this.form?.jsClass === "function" ? this.form.jsClass() : this.form?.jsClass;
        return typeof raw === "string" ? raw.trim() : "";
    }
    get kind() { return this.field.kind; }
    get widgetName() { return this.field.widget || this.field.kind; }
    isReadonly() {
        return Boolean(this.props.readonly) || Boolean(this.field.readonly) || this.form.isReadonly();
    }
    resolvedWidget() {
        try { return resolveFieldWidgetFor(this.field, this.viewContext, this.jsClass); }
        catch { return { key: "char", widget: fieldWidgets.get("char"), kind: fieldKind(this.field), requested: fieldRequestedWidget(this.field) }; }
    }
    widgetDescriptor() { return this.resolvedWidget().widget; }
    get widget() { return this.widgetDescriptor(); }
    get resolvedWidgetKey() { return this.resolvedWidget().key; }
    get relationCount() { return this.widgetName === "relation_count"; }
    get statInfo() { return this.widgetName === "statinfo"; }
    get hiddenWidget() {
        if (!["payment", "actionable_errors", "x2many_buttons"].includes(this.widgetName)) return false;
        const value = this.rawValue();
        if (value === false || value === null || value === undefined || value === "") return true;
        if (Array.isArray(value)) return value.length === 0;
        if (typeof value === "object") return Object.keys(value).length === 0;
        return false;
    }
    rawValue() {
        if (this.external) return this.props.value === undefined ? false : this.props.value;
        return this.form.fieldValue(this.field.name);
    }
    isEmpty() {
        try { return evaluateFieldEmptiness(this.field, this.rawValue(), this.widget); }
        catch { return false; }
    }
    isValid() {
        try {
            return this.widget.isValid ? Boolean(this.widget.isValid(this.rawValue())) : true;
        } catch { return false; }
    }
    tooltip() { return fieldTooltip(this.field, this.widgetName, Boolean(this.form.context?.().debug)); }
    environment() {
        return widgetEnvironment(this.field, this.form, {
            external: this.external,
            value: this.props.value,
            readonly: this.isReadonly(),
            viewContext: this.viewContext,
            jsClass: this.jsClass,
            resolvedWidget: this.resolvedWidgetKey,
            setError: (message) => { this.state.error = message || ""; },
            trackRecordStop: (stop) => { this.recordEventStops.push(stop); },
            change: this.external
                ? (value) => this.props.commit(this.field.name, value)
                : (value) => this.form.editField(this.field.name, value),
            openRecord: (model, id) => this.form.openRecord(model, id),
        });
    }
    get widgetHostProps() { return { widget: this.widget, env: this.environment() }; }
    /** Rendering-layer Record contract: use the host form directly when it is
     *  already a native-shaped Record (e.g. a kanban card), otherwise project
     *  the shell form adapter onto the minimal contract. `null` keeps the
     *  shell control fallback. */
    nativeRecord() {
        if (nativeFieldRecordCompatible(this.form)) return this.form;
        const params = this.form.params || {};
        const enabled = params.nativeFieldWidgets !== false;
        return nativeRecordContract({
            record: this.form.record,
            model: this.form.model,
            fieldValue: (name) => this.form.fieldValue(name),
            editField: (name, value) => this.form.editField(name, value),
            recordId: () => this.form.recordId(),
            isReadonly: () => this.form.isReadonly(),
            context: () => this.form.context(),
        }, enabled);
    }
    /** Registry keys explicitly admitted for native mounting. An empty list
     *  admits every business-module widget present in the registry. */
    nativeWidgetAllowlist() {
        const params = this.form.params || {};
        return Array.isArray(params.nativeFieldWidgetAllowlist) ? params.nativeFieldWidgetAllowlist : [];
    }
    /** Odoo `fields` registry descriptor for this field node. The descriptor
     *  carries `extractProps`, which the business module owns and must run. */
    nativeFieldEntry() {
        const field = this.field;
        if (!field || !this.nativeRecord()) return null;
        const keys = fieldRegistryKeys(field.kind || "", field.widget || "", this.viewContext, this.jsClass);
        const hit = admitFieldEntry(registry.category("fields"), keys);
        if (!hit || !admitNativeWidgetKey(hit.key, this.nativeWidgetAllowlist())) return null;
        return hit;
    }
    /** Odoo `fields` registry component for this field node (prefix lookup). */
    get nativeComponent() {
        const hit = this.nativeFieldEntry();
        return hit ? hit.Component : null;
    }
    /** Props given to a native field component (K15: Odoo standardFieldProps
     *  adapter plus the WebClient Next form environment compatibility keys). */
    nativeProps() {
        let record = this.nativeRecord() || this.form;
        const field = this.field;
        const isX2Many = field && (field.kind === "one2many" || field.kind === "many2many");
        if (isX2Many) record = this.x2manyRecordContract(record, field);
        const standard = standardFieldProps(record, field?.name || "", {
            readonly: this.isReadonly(),
            id: field?.id || "",
        }) || {};
        // Business field widgets (e.g. sale's `sale-extra-totals`) read
        // `record.data[name]` directly and assume list-valued computed fields
        // are always present. The shell may not have fetched such a field, so
        // project a shallow record with a bounded empty default. Never mutate
        // the form's own values, and never invent a value for plain fields.
        if (field && standard.record && standard.record.data && standard.record.data[field.name] === undefined) {
            const empty = nativeEmptyFieldValue(field);
            if (empty !== undefined) {
                standard.record = {
                    ...standard.record,
                    data: { ...standard.record.data, [field.name]: empty },
                };
            }
        }
        // Native module descriptors read arch attributes, options and sub-view
        // metadata from `staticInfo`; build it BEFORE extractProps so their
        // own bodies (not shell equivalents) produce the component props.
        const nativeExtra = isX2Many ? this.x2manyNativeProps(field, standard) : null;
        const staticInfo = {
            ...standard,
            attrs: field?.attrs || {},
            options: field?.options || {},
            string: field?.label || field?.string || field?.name || "",
            widget: field?.widget || "",
            ...nativeExtra,
        };
        const context = this.form.context ? this.form.context() : {};
        const dynamicInfo = {
            context: context && typeof context === "object" ? context : {},
            domain: field?.domain || [],
            readonly: this.isReadonly(),
        };
        const hit = this.nativeFieldEntry();
        const extractSource = hit ? (hit.entry || hit.Component) : null;
        const extracted = fieldExtractProps(extractSource, staticInfo, dynamicInfo);
        return {
            ...standard,
            ...extracted,
            ...nativeExtra,
            field,
            form: this.form,
            value: this.rawValue(),
            readonly: this.isReadonly(),
            env: this.environment(),
        };
    }
    /** Wrap the shell record so `record.data[name]` is an x2many datapoint
     *  (`records`/`fields`/`resModel`/`count`) — the shape native x2many
     *  components and their section/note subclasses read in setup(). */
    x2manyRecordContract(contract, field) {
        const name = field.name;
        const rows = this.rawValue();
        const listRows = Array.isArray(rows) ? rows : [];
        const subview = field.subview || {};
        const fields = subview.fields || {};
        const datapoint = {
            resModel: subview.model || "",
            fields,
            records: listRows.map((row) => ({
                id: row && row.id, data: row || {}, fields,
            })),
            count: listRows.length,
            limit: field.limit || listRows.length || 80,
            offset: 0,
        };
        return { ...contract, data: { ...(contract.data || {}), [name]: datapoint } };
    }
    /** Additional props native x2many components require (viewMode, views,
     *  relatedFields) plus the section/note static-info keys their extractProps
     *  reads. Derived from the shell field descriptor, no native model needed. */
    x2manyNativeProps(field, standard) {
        const subview = field.subview || {};
        const rawColumns = Array.isArray(subview.list) ? subview.list : [];
        const groupNames = ["product_template_id", "product_id", "label", "name"];
        const groupFields = rawColumns.filter((column) => groupNames.includes(column?.name));
        let columns = rawColumns.map((column) => ({
            ...column,
            type: column && column.isWidget ? "widget" : "field",
        }));
        if (groupFields.length) {
            const first = columns.findIndex((column) => groupNames.includes(column.name));
            columns = columns.filter((column) => !groupNames.includes(column.name));
            columns.splice(Math.max(0, first), 0, {
                id: "product_and_description",
                name: "product_and_description",
                type: "column_group",
                label: groupFields.find((column) => column.name === "name")?.label || "Product",
                fields: groupFields.map((column) => ({ ...column, type: "field" })),
                colspan: 1,
            });
        }
        const listView = {
            columns,
            fields: subview.fields || {},
            activeActions: { create: true, write: true, unlink: true },
            archInfo: { columns },
        };
        const views = { list: listView };
        if (subview.form) views.form = { ...subview.form };
        const viewMode = field.viewMode || (subview.form && !subview.list ? "form" : "list");
        const attrs = field.attrs || {};
        return {
            viewMode,
            views,
            relatedFields: subview.fields || {},
            crudOptions: {},
            editable: viewMode === "list",
            record: standard.record,
            attrs,
            options: field.options || {},
        };
    }
    get shellProps() {
        return {
            field: { ...this.field, readonly: this.isReadonly() },
            viewContext: this.viewContext,
            widgetKey: this.resolvedWidgetKey,
            error: this.state.error,
            empty: this.isEmpty(),
            cell: Boolean(this.props.cell),
        };
    }
    get relationCountProps() {
        return {
            form: this.form,
            field: this.field.name,
            label: this.field.label || this.field.name,
            id: () => this.form.recordId(),
        };
    }
    get statInfoProps() {
        return { value: this.rawValue(), label: this.field.label || this.field.name };
    }
}

// ---- form action components -------------------------------------------------------------
export const formActionProps = {
    ...ownActionServiceProps(t),
    model: t.string().optional(),
    resId: t.number().optional(),
    viewId: t.number().optional(),
    mode: t.string().optional(),
    context: t.object().optional(),
    profileTitle: t.boolean().optional(),
    jsClass: t.string().optional(),
    readonly: t.boolean().optional(),
    params: t.object().optional(),
};

export class RecordFormToolbar extends Component {
    static template = "webclient_next.RecordFormToolbar";
    props = useProps({ form: t.object() });
}

export class RecordFormAlerts extends Component {
    static template = "webclient_next.RecordFormAlerts";
    props = useProps({ form: t.object() });
}

/** Main record form (client action `webclient_next.form`). Owns the source
 *  FormView lifecycle and composes toolbar, alerts and the layout blocks. */
export class FormView extends Component {
    static template = "webclient_next.FormView";
    props = useProps(formActionProps);
    rootRef = signal.ref();

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.params = this.props.action?.params || this.props.params || {};
        this.rpc = makeRecordRpc(this.orm);
        this.Overrides = useRegistry(registry.category("webclient_next.component_overrides"));
        this.selectedPages = new SourceKeyed();
        this.lineEdit = null;
        this.state = proxy({
            loading: true,
            error: "",
            saving: false,
            tick: 0,
            readonly: this.initialReadonly(),
            activePage: "",
            lineDialog: null,
        });
        this.record = null;
        this.meta = null;
        this.recordEventListeners = new Set();
        this.disposed = false;
        this._onFormKeydown = (ev) => this.handleFormKeydown(ev);
        this.relatedCache = new Map();
        this.unbindOwner = null;
        this._layoutTick = -1;
        this._layoutContextKey = "";
        this._layoutNodes = [];
        this._layoutFailure = null;
        onWillStart(() => this.load());
        onMounted(() => this.bindFormHotkeys());
        onWillUnmount(() => {
            this.disposed = true;
            this.unbindFormHotkeys();
            this.recordEventListeners.clear();
            if (this.unbindOwner) this.unbindOwner();
        });
    }
    get components() {
        return mergeComponentTable(formComponents, this.Overrides.entries);
    }
    get jsClass() {
        return viewJsClass(this.meta?.view?.rootAttrs, { jsClass: this.props?.jsClass }) || "";
    }
    viewRootClass(base = "") {
        return viewRootClasses(this.meta?.view?.rootAttrs, "form", base, this.jsClass, (name) => {
            if (name === "form") return true;
            try {
                const category = registry.category("views");
                return typeof category.contains === "function" && Boolean(category.contains(name));
            } catch { return false; }
        });
    }
    forcedReadonly() { return viewReadonlyForced(this.props, this.params); }
    initialReadonly(saved = false) {
        return formInitialReadonly(this.meta?.view || null, {
            saved,
            props: this.props,
            params: this.params,
            context: this.context(),
        });
    }
    get model() {
        return this.params.model || this.props.model || this.props.action?.res_model || "";
    }
    get resId() {
        const value = this.params.res_id ?? this.params.resId ?? this.props.resId ?? this.props.action?.res_id;
        return typeof value === "number" ? value : undefined;
    }
    get viewId() { return this.params.view_id || this.props.viewId || false; }
    context() {
        const base = user && user.context && typeof user.context === "object" ? user.context : {};
        return { ...base, ...(this.props.context || {}), ...(this.params.context || {}) };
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
    contextKey() {
        try { return JSON.stringify(this.context()); } catch { return ""; }
    }
    /** get_views toolbar + cogMenu registry props for RecordFormToolbar. */
    cogMenuProps() {
        const id = this.recordId();
        return {
            items: this.meta?.view?.actionMenus
                || this.meta?.viewPayloads?.get("form")?.actionMenus || {},
            resModel: this.model,
            context: this.context(),
            domain: this.params.domain || [],
            getActiveIds: () => (typeof id === "number" && id > 0 ? [id] : []),
            isDomainSelected: this.params.select_all === true,
            shouldExecuteAction: () => true,
            onActionExecuted: () => this.load(),
            loadExtraPrintItems: () => [],
            printDropdownTitle: "Print",
        };
    }
    /** Control panel adapter of the form: cog menu, view switcher and buttons slot. */
    controlPanelProps() {
        const payloads = this.meta?.viewPayloads;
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
        if (payloads instanceof Map) for (const type of payloads.keys()) add(type);
        for (const type of Object.keys(payloads || {})) add(type);
        return {
            display: {
                showSearch: false, showButtons: true, showPager: false,
                showViewSwitcher: true, layout: this.params.mobile ? "compact" : "normal",
            },
            title: this.recordTitle(),
            model: this.model,
            cogMenu: this.cogMenuProps(),
            viewSwitcher: {
                entries: types,
                activeType: "form",
                onSwitchView: (viewType, options) => this.switchView(viewType, options),
            },
        };
    }
    /** View switcher handler: Odoo action service first, doAction as fallback. */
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
    isReadonly() { return Boolean(this.state.readonly); }
    /** The form is rendered inside a native Dialog (action `target: "new"`). */
    inDialog() { return Boolean(this.env && this.env.inDialog); }
    async closeDialog(params) {
        if (!this.inDialog()) return false;
        const close = this.env?.dialogData?.close;
        if (typeof close !== "function") return false;
        try { await close(params); return true; } catch { return false; }
    }
    async saveAndClose() {
        const saved = await this.save();
        if (saved && this.inDialog()) await this.closeDialog();
        return saved;
    }
    /** Native dialog form keeps the arch footer buttons; otherwise fall back
     *  to the default Save/Discard dialog actions. */
    hasFooterActions() {
        this.state.tick;
        if (!this.meta?.view) return false;
        let nodes = [];
        try { nodes = this.effectiveLayout(); } catch { nodes = this.meta.view.nodes || []; }
        const hasButton = (node) => {
            if (!node || node.kind !== "footer" || !this.nodeVisible(node)) return false;
            return (node.children || []).some((child) =>
                (child.kind === "button" || child.kind === "cancel_button") && this.nodeVisible(child));
        };
        const walk = (list) => (list || []).some((node) => hasButton(node) || walk(node.children));
        return walk(nodes);
    }
    lineScope(field) {
        this.state.tick;
        const record = this.record;
        const base = this.context();
        let context = base;
        if (field && typeof field === "object" && field.relation) {
            try { context = relationQuery(field, record ? record.values : {}, base, record ? record.fields : [], "context").context; }
            catch { context = base; }
        }
        const scope = {
            parentValues: record ? record.values : {},
            parentFields: record ? record.fields : [],
            context,
        };
        const uid = this.userId();
        if (uid !== undefined) scope.uid = uid;
        return scope;
    }
    bump() { this.state.tick += 1; }
    reportError(error) { this.state.error = errorText(error); }
    locale() {
        return user && typeof user.lang === "string" && user.lang ? user.lang : "en-US";
    }
    numericLocale() { return { decimal_point: ".", thousands_sep: ",", grouping: [3, 0] }; }
    dateLocale() {
        const candidate = {
            lang: this.locale(),
            tz: user && typeof user.tz === "string" && user.tz ? user.tz : "UTC",
            date_format: "%Y-%m-%d",
            time_format: "%H:%M:%S",
        };
        try { editorLocale(candidate); return candidate; }
        catch { return { ...candidate, lang: "en-US", tz: "UTC" }; }
    }
    async load() {
        try {
            if (!this.model) throw new Error("No model configured for the WebClient Next form view.");
            const response = await this.orm.call(this.model, "get_views", [], {
                views: [[this.viewId || false, "form"]],
                options: { toolbar: true },
                context: this.context(),
            });
            this.meta = describeFormResponse(this.model, response, { mobile: Boolean(this.params.mobile) });
            const description = {
                model: this.model,
                fields: this.meta.fields,
                views: this.meta.views,
                relatedModels: this.meta.relatedModels,
                viewPayloads: this.meta.viewPayloads,
            };
            await attachSubviews(description, this.meta.view, (relation, refs) => this.loadRelated(relation, refs));
            this.meta.fields = description.fields;
            const recordFields = [...this.meta.view.fields];
            if (!recordFields.some((field) => field.name === "display_name")) {
                recordFields.push({
                    name: "display_name", kind: "char", label: "Display Name", required: false,
                    readonly: true, invisible: false, forceSave: false, selection: null, relation: null, relationField: null,
                });
            }
            this.record = new RecordState(this.rpc, this.model, recordFields, this.context());
            this.unbindOwner = this.record.bindEditorOwner({
                admit: () => {},
                reset: () => { this.state.activePage = ""; },
                onchangeAccepted: () => {},
                beforeSave: () => {},
                setSaving: (flag) => { this.state.saving = Boolean(flag); },
            });
            await this.record.load(this.resId);
            this.state.error = "";
            this.state.readonly = this.initialReadonly(this.record.id !== undefined);
        } catch (error) {
            this.state.error = errorText(error);
        } finally {
            this.state.loading = false;
            this.bump();
        }
    }
    async loadRelated(relation, refs) {
        const key = relation + (refs ? JSON.stringify(refs) : "");
        if (this.relatedCache.has(key)) return this.relatedCache.get(key);
        const promise = (async () => {
            const response = await this.orm.call(relation, "get_views", [], {
                views: [[false, "list"], [false, "form"]],
                options: {},
                context: { ...this.context(), ...(refs || {}) },
            });
            return describeRelated(relation, response, { mobile: Boolean(this.params.mobile) });
        })();
        this.relatedCache.set(key, promise);
        return promise;
    }

    // Reactive read helpers (touch state.tick before reading RecordState).
    fieldValue(name) {
        this.state.tick;
        if (!this.record) return undefined;
        return this.record.values[name];
    }
    fieldRaw(name) { return this.fieldValue(name); }
    recordId() { this.state.tick; return this.record ? this.record.id : undefined; }
    dirty() { this.state.tick; return Boolean(this.record && this.record.dirty); }
    saveDisabled() {
        this.state.tick;
        return Boolean(this.state.saving || this.state.readonly || (this.record && this.record.operationBusy));
    }
    warningText() { this.state.tick; return this.record ? this.record.warning : ""; }
    readonlyUncertain() { this.state.tick; return Boolean(this.record && this.record.writeUncertain); }
    policyFailure() { return this._layoutFailure ? errorText(this._layoutFailure) : ""; }
    recordTitle() {
        this.state.tick;
        if (!this.record) return `${this.model} (new)`;
        const values = this.record.values || {};
        for (const key of ["display_name", "name"]) {
            const value = values[key];
            if (typeof value === "string" && value.trim() && value.trim() !== "/") return value.trim();
        }
        const id = this.record.id;
        return id === undefined ? "New" : `${this.model} #${id}`;
    }
    mode() { return this.isReadonly() ? "read" : "edit"; }
    canEdit() {
        return formCanEdit(this.meta?.view || null, {
            props: this.props,
            params: this.params,
            context: this.context(),
        });
    }
    canModify() {
        if (!this.record || this.state.readonly) return false;
        if (this.record.id !== undefined && !this.canEdit()) return false;
        return true;
    }
    readFirst() {
        return formReadFirst(this.meta?.view || null, {
            props: this.props,
            params: this.params,
            context: this.context(),
        });
    }
    enableEdit() {
        if (!this.isReadonly() || !this.record) return false;
        if (!formCanSwitchToEdit(this.meta?.view || null, {
            recordId: this.record.id,
            props: this.props,
            params: this.params,
            context: this.context(),
        })) return false;
        this.state.readonly = false;
        this.state.error = "";
        this.bump();
        this.emitRecordEvent({ type: "modeChanged", mode: "edit" });
        this.focusFirstControl();
        return true;
    }
    focusFirstControl() {
        const attempt = () => {
            try {
                const root = this.rootRef ? this.rootRef() : null;
                const control = root && typeof root.querySelector === "function"
                    ? root.querySelector("input:not([disabled]):not([type=hidden]),textarea:not([disabled]),select:not([disabled]),[contenteditable='true']")
                    : null;
                if (control && typeof control.focus === "function") {
                    control.focus();
                    return true;
                }
            } catch { /* focus is presentation only */ }
            return false;
        };
        if (attempt()) return;
        let tries = 0;
        const retry = () => {
            if (this.disposed || attempt()) return;
            tries += 1;
            if (tries < 16) {
                try { setTimeout(retry, 16); } catch { /* focus is presentation only */ }
            }
        };
        try { setTimeout(retry, 0); } catch { /* focus is presentation only */ }
    }
    bindFormHotkeys() {
        try {
            if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
                document.addEventListener("keydown", this._onFormKeydown);
            }
        } catch { /* keyboard shortcuts are optional */ }
    }
    unbindFormHotkeys() {
        try {
            if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
                document.removeEventListener("keydown", this._onFormKeydown);
            }
        } catch { /* nothing to remove */ }
    }
    handleFormKeydown(ev) {
        if (!ev || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
        if (typeof ev.key !== "string" || ev.key.toLowerCase() !== "e") return;
        if (!this.isReadonly() || this.props.profileTitle) return;
        if (!this.record || this.record.id === undefined) return;
        const target = ev.target;
        if (target && typeof target === "object") {
            const tag = typeof target.tagName === "string" ? target.tagName.toUpperCase() : "";
            if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || target.isContentEditable === true) return;
            if (typeof target.closest === "function" && target.closest("[contenteditable='true']")) return;
        }
        if (!this.canEdit()) return;
        ev.preventDefault?.();
        this.enableEdit();
    }
    subscribeRecordEvent(listener) {
        if (typeof listener !== "function") throw new ClientError("validation", "A record event listener must be a function.");
        if (this.disposed) throw new ClientError("validation", "A disposed widget cannot listen to record events.");
        const entry = (event) => {
            try { listener(event); }
            catch (error) { this.reportError(error); }
        };
        this.recordEventListeners.add(entry);
        let stopped = false;
        return () => {
            if (stopped) return;
            stopped = true;
            this.recordEventListeners.delete(entry);
        };
    }
    emitRecordEvent(event) {
        if (this.disposed) return;
        for (const listener of [...this.recordEventListeners]) {
            try { listener(event); } catch (error) { this.reportError(error); }
        }
    }
    hasChatterHost() { return true; }
    hasActivities() { return Boolean(this.meta?.view?.hasActivities); }
    /** Native Chatter saveRecord contract: save a new/dirty record, then
     *  refresh the form (the record prop itself is not an Odoo Record). */
    async chatterSaveRecord() {
        if (!this.record) return false;
        const needsSave = this.record.id === undefined || (!this.isReadonly() && this.dirty());
        if (needsSave) {
            const saved = await this.save();
            if (!saved) return false;
        }
        await this.reload();
        return true;
    }
    presentation() {
        const values = this.record ? this.record.values : {};
        const name = typeof values.name === "string" ? values.name.trim() : "";
        const initial = name ? [...name][0].toUpperCase() : "U";
        return {
            viewContext: "form",
            ...(this.props.profileTitle ? { profile: { initial } } : {}),
        };
    }

    // Effective layout: effectiveNodes + occurrence field policy (same as source RecordForm).
    effectiveLayout() {
        const tick = this.state.tick;
        if (!this.record || !this.meta) return [];
        const contextKey = this.contextKey();
        if (this._layoutTick === tick && this._layoutContextKey === contextKey) return this._layoutNodes;
        this.record.context = this.context();
        let nodes = this.meta.view.nodes;
        let failure = null;
        try {
            nodes = effectiveNodes(this.meta.view.nodes, this.record.fields, this.record.values, false, this.evalScope());
        } catch (error) {
            failure = error;
            nodes = this.meta.view.nodes;
        }
        if (failure) {
            try { this.record.updatePolicy(this.record.fields, failure); }
            catch { /* the failure stays recorded on the state */ }
        } else {
            try {
                const occurrences = combineFields(occurrenceFields(nodes));
                const byName = new Map(occurrences.map((field) => [field.name, field]));
                const merged = this.record.fields.map((field) => byName.has(field.name)
                    ? { ...field, ...byName.get(field.name) }
                    : field);
                this.record.updatePolicy(merged, undefined);
            } catch (error) {
                failure = error;
                try { this.record.updatePolicy(this.record.fields, error); } catch { /* keep blocking */ }
            }
        }
        this._layoutFailure = failure;
        if (failure) nodes = this.meta.view.nodes;
        this._layoutTick = tick;
        this._layoutContextKey = contextKey;
        this._layoutNodes = nodes;
        return nodes;
    }
    layout() { this.state.tick; return this.effectiveLayout(); }
    rootNode() {
        const nodes = this.layout();
        return nodes.length ? nodes[0] : null;
    }
    rootProps() { return { nodes: this.layout(), form: this, presentation: this.presentation() }; }
    layoutProps() { return this.rootProps(); }
    toolbarProps() { return { form: this }; }
    evaluateVisibility(document) {
        if (!this.record || !document) return false;
        try {
            const probe = { name: "__visibility", kind: "char", label: "", modifiers: { invisible: document } };
            return Boolean(effectiveField(probe, this.record.fields, this.record.values, this.evalScope()).invisible);
        } catch { return false; }
    }
    nodeVisible(node) {
        if (!node) return false;
        if (node.kind === "field") return !node.field.invisible;
        if (node.kind === "page" || node.kind === "ribbon") return !node.hidden;
        if (typeof node.hidden === "boolean") return !node.hidden;
        if (node.invisible) return !this.evaluateVisibility(node.invisible);
        return true;
    }
    notebookPages(node) {
        this.state.tick;
        return (node.children || []).filter((page) => page.kind === "page" && !page.hidden && this.nodeVisible(page));
    }
    pageChoice(node) { this.state.tick; return this.selectedPages.get(node?.key ?? node); }
    notebookPage(node, pages) {
        if (!pages || !pages.length) return null;
        const children = node.children || [];
        const indexes = pages.map((page) => children.indexOf(page));
        const selected = this.selectedPages.get(node?.key ?? node) ?? 0;
        const remembered = indexes.indexOf(selected);
        const chosen = notebookShownPage(remembered >= 0 ? remembered : 0, indexes);
        if (chosen === undefined) return pages[0];
        return pages.find((page) => children.indexOf(page) === chosen) || pages[0];
    }
    selectPage(node, index) {
        if (node && typeof node === "object" && node.kind === "page") {
            this.state.activePage = node.name || "";
            this.bump();
            return;
        }
        if (node && typeof index === "number") {
            this.selectedPages.set(node?.key ?? node, index);
            const page = this.notebookPage(node, this.notebookPages(node));
            this.state.activePage = page ? (page.name || "") : "";
            this.bump();
        }
    }
    asideChoice(node) { this.state.tick; return this.selectedPages.get(node?.key ?? node); }
    selectAside(node, choice) {
        this.selectedPages.set(node?.key ?? node, choice);
        this.bump();
    }

    // Record editing.
    async editField(name, value) {
        if (!this.canModify()) return;
        this.state.error = "";
        const version = this.record.draftVersion;
        try {
            this.effectiveLayout();
            this.record.change(name, value);
            this.bump();
            await this.record.onchange(name);
        } catch (error) {
            if (this.record.draftVersion === version) this.state.error = errorText(error);
        } finally {
            this.bump();
        }
    }
    async editLine(field, index, name, value) {
        if (!this.canModify()) return;
        const current = lineList(this.fieldValue(field.name));
        const line = current[index];
        if (!line) return;
        const draft = updateInlineCellDraft(line, name, value);
        const next = current.map((entry, position) => (position === index ? draft : entry));
        await this.editField(field.name, next);
    }
    async addLine(field) {
        if (!this.canModify()) return;
        const key = newLineKey();
        let line = { __key: key };
        if (field.relation && field.subview) {
            try {
                const fields = lineFields(field.subview);
                const defaults = await this.orm.call(field.relation, "default_get", [fields.map((item) => item.name)], {
                    context: this.context(),
                });
                if (defaults && typeof defaults === "object") {
                    line = { ...normalizeLineDefaults(defaults, fields), __key: key };
                }
            } catch { /* keep the empty line so the user can fill it */ }
        }
        const current = lineList(this.fieldValue(field.name));
        await this.editField(field.name, [...current, line]);
        return key;
    }
    // ---- inline row editing bridge (x2many.ts subListInlineEdit) -------------------------
    lineEditKey(fieldName) {
        this.state.tick;
        return this.lineEdit && this.lineEdit.field === fieldName ? this.lineEdit.rowKey : "";
    }
    beginLineEdit(field, rowKey, column) {
        if (!field || !this.canModify()) return;
        if (this.lineEdit && this.lineEdit.field === field.name && this.lineEdit.rowKey === rowKey) {
            if (column) this.lineEdit.column = column;
        } else {
            this.lineEdit = { field: field.name, rowKey, column: column || "" };
        }
        this.bump();
    }
    exitLineEdit(field, dropIfFresh = false) {
        if (!field || !this.lineEdit || this.lineEdit.field !== field.name) return;
        const rowKey = this.lineEdit.rowKey;
        this.lineEdit = null;
        if (dropIfFresh && typeof rowKey === "string" && rowKey.startsWith("k:")) {
            const lines = lineList(this.fieldValue(field.name));
            const index = lines.findIndex((line, item) => rowIdentity(line, item) === rowKey);
            if (index >= 0 && lines[index].id === undefined) {
                this.editField(field.name, lines.filter((_, item) => item !== index)).catch(() => undefined);
            }
        }
        this.bump();
    }
    // ---- line form dialog (x2many.ts openLine) -------------------------------------------
    openLineDialog(field, index = null) {
        if (!field || !field.subview || !field.subview.form) return;
        if (index === null && !this.canModify()) return;
        this.lineEdit = null;
        this.state.lineDialog = { field, index: typeof index === "number" ? index : null };
        this.bump();
    }
    closeLineDialog() {
        this.state.lineDialog = null;
        this.bump();
    }
    hasLineDialog() {
        this.state.tick;
        return Boolean(this.state.lineDialog);
    }
    lineDialogProps() {
        this.state.tick;
        const open = this.state.lineDialog;
        if (!open) return {};
        return { field: open.field, index: open.index, form: this, onClose: () => this.closeLineDialog() };
    }
    async removeLine(field, index) {
        if (!this.canModify()) return;
        const current = lineList(this.fieldValue(field.name));
        await this.editField(field.name, current.filter((_, position) => position !== index));
    }
    async searchRelation(field, query) {
        if (!field || !field.relation) return [];
        let domain = [];
        let context = this.context();
        try {
            const computed = relationQuery(field, this.record ? this.record.values : {}, context, this.record ? this.record.fields : []);
            domain = computed.domain;
            context = computed.context;
        } catch { /* options that cannot be evaluated keep the base domain */ }
        const rows = await this.orm.call(field.relation, "name_search", [], {
            name: query || "",
            operator: "ilike",
            limit: 8,
            domain,
            context,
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
    async quickCreateRelation(field, name) {
        if (!field || !field.relation) throw new ClientError("validation", "Quick create requires a relation.");
        const trimmed = String(name || "").trim();
        if (!trimmed) throw new ClientError("validation", "Enter a name to create a record.");
        let context = this.context();
        try {
            const computed = relationQuery(field, this.record ? this.record.values : {}, context, this.record ? this.record.fields : []);
            context = computed.context;
        } catch { /* keep base context */ }
        const result = await this.orm.call(field.relation, "name_create", [trimmed], { context });
        if (Array.isArray(result) && result.length >= 2) {
            return readRelationChoice({ id: result[0], display_name: result[1] });
        }
        if (result && typeof result === "object" && typeof result.id === "number") {
            return readRelationChoice(result);
        }
        throw new ClientError("server", "Invalid quick-create response.");
    }
    async openRecord(model, id) {
        if (!this.action || typeof this.action.doAction !== "function") return;
        const current = typeof this.action.currentAction === "object" && this.action.currentAction
            ? this.action.currentAction : this.action.state?.current?.action;
        if (model === this.model && current && current.type === "ir.actions.act_window") {
            return this.action.doAction({ ...current, res_model: model, res_id: id }, { viewType: "form", resId: id });
        }
        await this.action.doAction({ type: "ir.actions.act_window", res_model: model, res_id: id, views: [[false, "form"]] });
    }

    // Actions.
    async save() {
        if (!this.record) return false;
        if (this.isReadonly() && (this.forcedReadonly() || this.record.id !== undefined)) return false;
        if (!this.canEdit() && this.record.id !== undefined) return false;
        this.state.error = "";
        let saved = false;
        try {
            this.effectiveLayout();
            await this.record.save();
            saved = true;
        } catch (error) {
            this.state.error = errorText(error);
            this.emitRecordEvent({ type: "saveFailed" });
        } finally {
            if (saved) {
                const wasReadonly = this.state.readonly;
                this.state.readonly = formReadonlyAfterSave(this.meta?.view || null, {
                    props: this.props,
                    params: this.params,
                    context: this.context(),
                });
                this.bump();
                const id = this.record ? this.record.id : undefined;
                if (typeof id === "number" && Number.isSafeInteger(id)) this.emitRecordEvent({ type: "saved", id });
                if (!wasReadonly && this.state.readonly) this.emitRecordEvent({ type: "modeChanged", mode: "read" });
            } else {
                this.bump();
            }
        }
        return saved;
    }
    async settleOnchange() {
        const pending = this.record ? this.record.pendingOnchange : undefined;
        if (!pending) return;
        try { await pending; } catch { /* superseded reset or reported by the field edit */ }
    }
    async discard() {
        if (this.inDialog()) {
            if (this.record && !this.isReadonly()) await this.discardRecord();
            await this.closeDialog();
            return true;
        }
        return this.discardRecord();
    }
    async discardRecord() {
        if (!this.record || this.isReadonly()) return false;
        this.state.error = "";
        let discarded = false;
        let toRead = false;
        try {
            toRead = this.record.id !== undefined && this.readFirst();
            this.record.discard();
            if (toRead) this.state.readonly = true;
            discarded = true;
        } catch (error) { this.state.error = errorText(error); }
        finally { this.bump(); }
        if (discarded) {
            this.emitRecordEvent({ type: "discarded" });
            if (toRead) this.emitRecordEvent({ type: "modeChanged", mode: "read" });
        }
        return discarded;
    }
    async reload() {
        if (!this.record) return;
        this.state.error = "";
        try {
            await this.settleOnchange();
            await this.record.load(this.record.id);
            this.state.readonly = this.initialReadonly(this.record.id !== undefined);
        } catch (error) { this.state.error = errorText(error); }
        finally { this.bump(); }
    }
    async onButton(button) {
        if (!this.record || !button) return;
        this.state.error = "";
        try {
            await this.settleOnchange();
            let buttonContext = {};
            if (button.context) {
                try {
                    const evaluated = evaluateExpr(String(button.context), this.evalScope());
                    if (evaluated && typeof evaluated === "object" && !Array.isArray(evaluated)) buttonContext = evaluated;
                } catch { buttonContext = {}; }
            }
            const context = { ...this.context(), ...buttonContext };
            const dialog = this.inDialog();
            // Native doActionButton checks `special` before `type`/`name`:
            // `<button name="..." special="cancel"/>` closes the dialog, it
            // never calls the object method.
            if (button.special === "save") {
                if (dialog) { await this.saveAndClose(); return; }
                await this.save();
                return;
            }
            if (button.special === "cancel") { await this.discard(); return; }
            if (dialog && button.special) { await this.closeDialog(); return; }
            if (button.buttonType === "object" && button.name) {
                if (dialog) {
                    // Native beforeExecuteActionButton saves the record first
                    // (a readonly existing record is already saved).
                    if (this.record.id === undefined || (this.dirty() && this.canModify())) {
                        const saved = await this.save();
                        if (!saved) return;
                    }
                } else if (this.record.id === undefined) {
                    await this.record.save();
                }
                if (this.record.id === undefined) return;
                const result = await rpc(`/web/dataset/call_button/${encodeURIComponent(this.model)}/${encodeURIComponent(button.name)}`, {
                    args: [[this.record.id]],
                    kwargs: { context },
                    method: button.name,
                    model: this.model,
                });
                if (result && typeof result === "object" && (result.type || result.res_model || result.tag)) {
                    const request = odooActionRequest(result);
                    const target = request && request.kind === "execute" ? request.action : request && request.id !== undefined ? request.id : result;
                    if (this.action && typeof this.action.doAction === "function") await this.action.doAction(target);
                    if (button.close && dialog) await this.closeDialog();
                    return;
                }
                if (dialog) {
                    // A button method with no action closes the dialog (native
                    // doActionButton maps a falsy result to act_window_close).
                    await this.closeDialog();
                    return;
                }
                await this.record.load(this.record.id);
                return;
            }
            if (button.buttonType === "action" && button.name) {
                if (this.action && typeof this.action.doAction === "function") await this.action.doAction(button.name);
                if (button.close && dialog) await this.closeDialog();
                return;
            }
        } catch (error) {
            this.state.error = errorText(error);
        } finally {
            this.bump();
        }
    }
}

// ---- built-in field widget registration (WebClient Next keys/kinds) -------------------------
defineFieldWidget("char", ["char", "text"], ScalarControl);
defineFieldWidget("text", ["text"], ScalarControl);
defineFieldWidget("html", ["html"], HtmlControl);
defineFieldWidget("boolean", ["boolean"], BooleanControl);
defineFieldWidget("integer", ["integer"], NumericControl);
defineFieldWidget("float", ["float", "monetary"], NumericControl);
defineFieldWidget("monetary", ["integer", "float", "monetary"], MonetaryControl);
defineFieldWidget("date", ["date"], DateControl);
defineFieldWidget("datetime", ["datetime"], DateControl);
defineFieldWidget("selection", ["selection"], SelectionControl);
defineFieldWidget("many2one", ["many2one"], Many2OneControl);
defineFieldWidget("many2many", ["many2many"], Many2ManyControl);
defineFieldWidget("one2many", ["one2many"], One2ManyControl);
defineFieldWidget("binary", ["binary"], BinaryControl);
defineFieldWidget("json", ["json"], ScalarControl);
defineFieldWidget("properties", ["properties"], ScalarControl);
defineFieldWidget("properties_definition", ["properties_definition"], ScalarControl);
defineFieldWidget("reference", ["reference"], ScalarControl);
defineFieldWidget("many2one_reference", ["many2one_reference"], ScalarControl);
defineFieldWidget("statusbar", ["selection"], StatusbarControl, {
    isEmpty: (value) => value === false || value === null || value === undefined || value === "",
});
defineFieldWidget("password", ["char", "text"], ScalarControl);
defineFieldWidget("email", ["char"], ScalarControl);
defineFieldWidget("phone", ["char"], ScalarControl);
defineFieldWidget("url", ["char"], ScalarControl);
defineFieldWidget("code", ["text", "html"], CodeControl);
defineFieldWidget("code_ir_ui_view", ["text", "html"], CodeControl);
defineFieldWidget("ace", ["text", "html"], CodeControl);
defineFieldWidget("percentage", ["integer", "float"], NumericControl);
for (const key of ["badge", "label_selection", "badges_selection", "filterable_selection"]) {
    defineFieldWidget(key, ["selection", "char", "many2one"], SelectionControl);
}
defineFieldWidget("image", ["binary"], BinaryControl);
for (const key of ["contact_image", "background_image", "attachment_image", "image_with_media_dialog"]) defineFieldWidget(key, ["binary"], BinaryControl);
defineFieldWidget("image_url", ["char"], BinaryControl);
defineFieldWidget("daterange", ["date", "datetime"], DateControl);
for (const key of ["boolean_checkbox", "boolean_toggle", "boolean_favorite", "boolean_icon"]) {
    defineFieldWidget(key, ["boolean"], BooleanControl);
}
for (const key of ["radio"]) defineFieldWidget(key, ["selection", "many2one"], RadioControl);
for (const key of ["receipt_selector", "document_tax_mode_selector"]) defineFieldWidget(key, ["selection"], InlineSelectionControl);
defineFieldWidget("priority", ["selection"], PriorityControl);
defineFieldWidget("color", ["char", "integer"], ColorControl);
defineFieldWidget("color_picker", ["integer"], ColorControl);
defineFieldWidget("progressbar", ["integer", "float"], ProgressbarControl);
for (const key of ["CopyClipboardChar", "CopyClipboardURL"]) defineFieldWidget(key, ["char"], CopyClipboardControl);
defineFieldWidget("CopyClipboardText", ["text"], CopyClipboardControl);
defineFieldWidget("many2one_avatar", ["many2one"], Many2OneControl);
for (const key of ["many2many_tags", "many2many_tags_avatar", "many2many_tags_color_dot"]) defineFieldWidget(key, ["many2many"], Many2ManyControl);
defineFieldWidget("list.one2many", ["one2many"], ScalarControl);
defineFieldWidget("list.code", ["text"], CodeControl);
defineFieldWidget("card.code", ["text"], CodeControl);
defineFieldWidget("list.html", ["html"], HtmlControl);
defineFieldWidget("relation_count", ["many2one"], RelationCountControl);
defineFieldWidget("statinfo", ["integer", "float"], StatInfoControl);
defineFieldWidget("x2many_buttons", ["many2many", "one2many"], Many2ManyControl);
defineFieldWidget("account-tax-totals-field", ["json"], AccountTaxTotalsControl);
defineFieldWidget("payment", ["json"], PaymentWidgetControl);
defineFieldWidget("actionable_errors", ["json", "html"], ActionableErrorsControl);

// View-specific default bindings: the same field occurrence resolves to a
// different widget descriptor per view even when the arch only names its type.
// The controls then branch on their viewContext for distinct behavior and look.
const VIEW_KIND_WIDGETS = [
    ["char", ["char", "text"], ScalarControl],
    ["text", ["text"], ScalarControl],
    ["html", ["html"], HtmlControl],
    ["boolean", ["boolean"], BooleanControl],
    ["integer", ["integer"], NumericControl],
    ["float", ["float", "monetary"], NumericControl],
    ["monetary", ["integer", "float", "monetary"], MonetaryControl],
    ["date", ["date"], DateControl],
    ["datetime", ["datetime"], DateControl],
    ["selection", ["selection"], SelectionControl],
    ["many2one", ["many2one"], Many2OneControl],
    ["many2many", ["many2many"], Many2ManyControl],
    ["binary", ["binary"], BinaryControl],
    ["json", ["json"], ScalarControl],
    ["properties", ["properties"], ScalarControl],
    ["properties_definition", ["properties_definition"], ScalarControl],
    ["reference", ["reference"], ScalarControl],
    ["many2one_reference", ["many2one_reference"], ScalarControl],
    ["one2many", ["one2many"], ScalarControl],
    ["code", ["text"], ScalarControl],
];
for (const view of ["list", "card"]) {
    for (const [key, kinds, component] of VIEW_KIND_WIDGETS) {
        const name = `${view}.${key}`;
        if (!fieldWidgets.has(name)) defineFieldWidget(name, kinds, component);
    }
}

/** Components exposed to child templates through `form.components`. */
export const formComponents = Object.freeze({
    CogMenu, ControlPanel, Pager, SearchBar, ViewSwitcher,
    ArchiveFilter,
    InlineX2Many,
    FormView,
    RecordFormToolbar,
    RecordFormAlerts,
    Registry,
    FieldShell,
    WidgetHost,
    ScalarControl,
    CodeControl,
    HtmlControl,
    BooleanControl,
    NumericControl,
    MonetaryControl,
    ProgressbarControl,
    DateControl,
    SelectionControl,
    InlineSelectionControl,
    RadioControl,
    PriorityControl,
    ColorControl,
    CopyClipboardControl,
    RelationPicker,
    RelationAutocomplete,
    Many2OneControl,
    Many2ManyControl,
    StatusbarControl,
    RelationCountControl,
    StatInfoControl,
    BinaryControl,
    One2ManyControl,
    X2ManyRow,
    X2ManyLineDialog,
    FormLayout,
    LayoutChildren,
    SettingsLayout,
    LayoutBlock,
    SheetBlock,
    PageBlock,
    GenericBlock,
    AppBlock,
    SettingsBlock,
    SettingBlock,
    ContainerBlock,
    WidgetBlock,
    GroupBlock,
    AccountTaxTotalsControl,
    PaymentWidgetControl,
    ActionableErrorsControl,
    SeparatorBlock,
    HeadingBlock,
    TextBlock,
    TitleBlock,
    AsideBlock,
    NotebookBlock,
    HeaderActions,
    HeaderBlock,
    FooterBlock,
    ButtonControl,
    ButtonBoxBlock,
    ChatterSlot,
    DisplayWidget,
    ViewWidget,
    ViewWidgetFallback,
    ViewWidgetRibbon,
    ViewWidgetDocumentationLink,
    ViewWidgetNotificationAlert,
    ViewWidgetWeekDays,
    ViewWidgetSignature,
    ViewWidgetAttachDocument,
    ViewWidgetResConfigEdition,
    ViewWidgetResConfigDevTool,
    ViewWidgetResConfigInviteUsers,
    RecordField,
    fieldWidgets,
});

registry.category("view_widgets").add("webclient_next_archive_filter", ArchiveFilter);
registry.category("view_widgets").add("webclient_next_inline_x2many", InlineX2Many);
registry.category("actions").add("webclient_next.form", FormView);
