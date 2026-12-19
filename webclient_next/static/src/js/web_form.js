/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// OWL 3 restoration of the WebClient Next webclient form layer. Sources (read-only,
// current HEAD): addons/web/static/src/client/registry.ts, fields.ts,
// field-shell.ts, field-scalars.ts, field-relations.ts, field-picker.ts,
// field-currency.ts, statusbar.ts, relation-count.ts, form-layout.ts,
// record-form.ts, x2many.ts, app.ts.
//
// Components compose the way the WebClient Next client does:
// - `fieldWidgets` is the WebClient Next Registry (key/context/jsClass resolution,
//   duplicate validation, explicit kinds) and stores FieldWidget descriptors
//   with `kinds`, `isEmpty`, `isValid`, `render(env)`.
// - `FieldShell` wraps a control with caption, required marker, error and
//   help; `RecordField` resolves the widget, owns validation state and
//   composes `FieldShell` + `WidgetHost`.
// - Controls are composed: `Many2OneControl` / `Many2ManyControl` compose
//   `RelationAutocomplete` and `RelationPicker`; `One2ManyControl` composes
//   `X2ManyRow` + `RecordField` cells; `StatusbarControl` composes track,
//   folded menu and compact trigger.
// - Form layout blocks mirror form-layout.ts (`TitleBlock`, `AsideBlock`,
//   `NotebookBlock`, `GroupBlock`, `HeaderBlock` + `HeaderActions`,
//   `ButtonBoxBlock`, `StatButton` via `ButtonControl`, `ChatterSlot`,
//   `DisplayWidget`) and compose children through `LayoutChildren` /
//   `LayoutBlock`.
// - `RecordForm` owns the record lifecycle (RecordState, effective nodes,
//   selected pages/aside, validation, buttons, save barrier) like the source
//   RecordForm; `RecordFormToolbar` and `RecordFormAlerts` are composed from
//   it. Pure decisions stay in web_forms_pure.js / web_form_meta.js.
//
// OWL 3 native primitives: proxy state, useProps, useService, hooks,
// t-component, t-set-slot / t-slot. No imperative DOM mounting is done here;
// WebClient Next's WidgetHandle/DOM presentation is carried by OWL components.
import { Component, markup, onError, onMounted, onWillStart, onWillUnmount, proxy, signal, t, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useRegistry } from "@web/core/registry_hook";
import { getTemplate } from "@web/core/templates";
import { evaluateExpr } from "@web/core/py_js/py";
import { rpc } from "@web/core/network/rpc";
import { useService } from "@web/core/utils/hooks";
import { user } from "@web/core/user";
import { session } from "@web/session";
import { isArchiveNode, extractArchive, includeArchive } from "./web_pure.js";
import { odooActionRequest } from "./web_client_pure.js";
import {
    ClientError,
    RecordState,
    SourceKeyed,
    applyOnchangeUpdate,
    asideContent,
    asideInitiallyCollapsed,
    attachSubviews,
    badgeTones,
    columnVisible,
    codeFieldMode,
    combineFields,
    displayValue,
    editorLocale,
    HTML_FIELD_LIMITS,
    imageDataFromDataUrl,
    imageFieldSource,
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
    formatEditorValue,
    formatNumeric,
    fractionFromPercent,
    groupColumnCount,
    groupGridColumn,
    isDuplicateX2manyCaption,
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
    parseEditorValue,
    parseNumeric,
    parseOnchangeWarning,
    percentFromFraction,
    readRelationChoice,
    relationQuery,
    resolveFieldWidgetEntry,
    rowIdentity,
    safeLink,
    sanitizeHtmlField,
    settingsActiveApp,
    settingsAppNav,
    shouldOmitEmptyGroup,
    specification,
    touchNewLine,
    updateInlineCellDraft,
    validateMonetaryAmount,
    viewReadonlyForced,
    titleContent,
    titleRowIcon,
    documentationLinkUrl,
    parseUploadAttachments,
    viewWidgetClassNames,
    viewWidgetClassTokens,
    viewWidgetInfo,
    viewWidgetRibbon,
    widgetNodeVisible,
} from "./web_forms_pure.js";
import { describeFormResponse, describeRelated } from "./web_form_meta.js";
import { CogMenu, ControlPanel, Pager, SearchBar, ViewSwitcher } from "./web_search.js";
import {
    admitFieldComponent, admitFormatters, fieldExtractProps, fieldRegistryKeys,
    formatWithFormatter, mergeComponentTable, ownActionServiceProps, ownWidgetProps,
    standardFieldProps, nativeFieldRecordCompatible,
    viewJsClass, viewRootClasses,
    viewWidgetEntryClasses, viewWidgetEntryExtractProps,
} from "./web_extensions_pure.js";

/** Double save barrier: Save and link actions wait for both in-line (one2many)
 *  changes and the parent form change; a failed or abandoned change clears its
 *  queue instead of leaving a stuck gate (webclient app.ts). */
export function makeSaveBarrier() {
    let scalarChange;
    const lineChanges = new Set();
    return {
        get busy() { return Boolean(scalarChange) || lineChanges.size > 0; },
        get canWrite() { return !scalarChange && lineChanges.size === 0; },
        holdLine(work) {
            const tracked = work.finally(() => lineChanges.delete(tracked));
            lineChanges.add(tracked);
            return tracked;
        },
        holdScalar(work) {
            const tracked = work.finally(() => { if (scalarChange === tracked) scalarChange = undefined; });
            scalarChange = tracked;
            return tracked;
        },
        async settle() {
            try {
                await Promise.all([...lineChanges]);
                if (scalarChange) await scalarChange;
                return true;
            } catch { return false; }
        },
    };
}

function errorText(error) {
    return error && typeof error.message === "string" ? error.message : String(error);
}

// ---- WebClient Next Registry (registry.ts) ---------------------------------------------------
export class Registry {
    constructor(category) {
        this.category = category;
        this.values = new Map();
    }
    add(key, value) {
        if (!/^[a-zA-Z][a-zA-Z0-9_.-]*$/.test(key)) throw new ClientError("validation", `Invalid ${this.category} identity.`);
        if (this.values.has(key)) throw new ClientError("validation", `Duplicate ${this.category}: ${key}.`);
        this.values.set(key, value);
    }
    get(key) {
        const value = this.values.get(key);
        if (value === undefined) throw new ClientError("unsupported", `Unknown ${this.category}: ${key}.`);
        return value;
    }
    entries() { return [...this.values.entries()]; }
    has(key) { return this.values.has(key); }
    remove(key) { return this.values.delete(key); }
}

/** Field widget descriptors registered like WebClient Next `registerFieldWidget`.
 *  Descriptors may declare the field `kinds` they render; resolution follows the
 *  field type and view context (see `resolveFieldWidgetFor`). */
export const fieldWidgets = new Registry("field widget");

export function registerFieldWidget(key, widget) {
    fieldWidgets.add(key, widget);
}

function fieldWidgetLookup(key) {
    return fieldWidgets.has(key) ? fieldWidgets.get(key) : undefined;
}

/** Resolve one field occurrence for a view; returns `{ key, widget, kind, requested }`.
 *  View-scoped and explicit widgets apply only when registered for the field kind,
 *  otherwise the type default (`list.<kind>`, `<kind>`, ...) and `char` take over. */
export function resolveFieldWidgetFor(field, context = "form", jsClass = "") {
    try {
        return resolveFieldWidgetEntry(field, context, fieldWidgetLookup, jsClass);
    } catch (error) {
        if (fieldWidgets.has("char")) {
            return { key: "char", widget: fieldWidgets.get("char"), kind: fieldKind(field), requested: fieldRequestedWidget(field) };
        }
        throw error;
    }
}

export function resolveFieldWidget(key, context, jsClass) {
    if (jsClass && fieldWidgets.has(`${jsClass}.${key}`)) return fieldWidgets.get(`${jsClass}.${key}`);
    if (fieldWidgets.has(`${context}.${key}`)) return fieldWidgets.get(`${context}.${key}`);
    return fieldWidgets.get(key);
}

/** OWL counterpart of `elangFieldWidget`: adapt a component to FieldWidget.render.
 *  The returned view descriptor is mounted by `WidgetHost` with the same
 *  WidgetEnvironment props (`field`, `value`, `change`, plus form/context). */
export function owlFieldWidget(component) {
    return (environment) => ({ component, environment });
}

function defineFieldWidget(key, kinds, component, extra = {}) {
    registerFieldWidget(key, { kinds, ...extra, render: owlFieldWidget(component) });
}

// ---- WidgetEnvironment + base component ------------------------------------------------
export function widgetEnvironment(field, form, options = {}) {
    const viewContext = options.viewContext || "form";
    const external = Boolean(options.external);
    const rawValue = external ? options.value : form.fieldValue(field.name);
    const value = rawValue === undefined ? false : rawValue;
    const readonly = options.readonly !== undefined ? Boolean(options.readonly) : Boolean(field.readonly || form.isReadonly());
    const widget = field.widget || field.kind;
    const subscribe = form && typeof form.subscribeRecordEvent === "function" ? form.subscribeRecordEvent.bind(form) : null;
    const mode = readonly ? "read" : "edit";
    return {
        field: { ...field, widget, readonly },
        value,
        form,
        values: form.record ? form.record.values : {},
        model: form.model,
        fields: form.record ? form.record.fields : undefined,
        changed: form.record && typeof form.record.isChanged === "function" ? form.record.isChanged(field.name) : false,
        viewContext,
        jsClass: typeof options.jsClass === "string" ? options.jsClass : "",
        readonly,
        mode,
        ...(subscribe ? {
            onRecordEvent: (listener) => {
                const stop = subscribe(listener);
                if (typeof stop === "function" && typeof options.trackRecordStop === "function") options.trackRecordStop(stop);
                return stop;
            },
        } : {}),
        resolvedWidget: options.resolvedWidget || widget,
        rpc: form.rpc,
        context: form.context(),
        run: (job) => Promise.resolve().then(job).catch((error) => form.reportError(error)),
        report: (error) => form.reportError(error),
        setError: options.setError || (() => {}),
        change: options.change || ((next) => form.editField(field.name, next)),
        openRecord: options.openRecord || ((model, id) => form.openRecord(model, id)),
        readOnly: readonly,
    };
}

export const widgetComponentProps = {
    env: t.object(),
};

export class FieldWidgetComponent extends Component {
    props = useProps(widgetComponentProps);

    setup() {
        this.components = this.props.env.form.components;
        this.Formatters = useRegistry(registry.category("formatters"));
    }
    get widgetEnv() { return this.props.env; }
    get field() { return this.props.env.field; }
    get form() { return this.props.env.form; }
    get value() { return this.props.env.value; }
    get options() { return this.field.options || {}; }
    get widget() { return this.field.widget || this.field.kind; }
    get resolvedWidget() { return this.props.env.resolvedWidget || this.widget; }
    get kind() { return this.field.kind; }
    get viewContext() { return this.props.env.viewContext || "form"; }
    get readonly() { return Boolean(this.props.env.readonly || this.field.readonly || this.form.isReadonly()); }
    get displayOnly() { return this.readonly || this.viewContext === "list" || this.viewContext === "card"; }
    get required() { return Boolean(this.field.required) && !this.readonly; }
    setError(message) {
        this.props.env.setError(message || "");
    }
    clearError() { this.setError(""); }
    reportError(error) { this.setError(errorText(error)); }
    changeValue(value) {
        this.clearError();
        this.props.env.change(value);
    }
    relationItems(value) {
        if (!Array.isArray(value)) return [];
        return value.map((item) => {
            if (Array.isArray(item)) return { id: item[0], display_name: String(item[1] ?? `#${item[0]}`) };
            if (item && typeof item === "object") return { id: item.id, display_name: String(item.display_name ?? `#${item.id}`) };
            return { id: item, display_name: `#${item}` };
        }).filter((item) => item.id !== false && item.id !== null && item.id !== undefined);
    }
    relationId(value = this.value) {
        if (typeof value === "number" && value > 0) return value;
        if (Array.isArray(value) && typeof value[0] === "number" && value[0] > 0) return value[0];
        if (value && typeof value === "object" && typeof value.id === "number" && value.id > 0) return value.id;
        return null;
    }
    relationText(value = this.value) {
        if (Array.isArray(value)) return value[1] === undefined || value[1] === null ? (value[0] ? `#${value[0]}` : "") : String(value[1]);
        if (value && typeof value === "object") return String(value.display_name ?? `#${value.id}`);
        if (typeof value === "number") return `#${value}`;
        return value === false || value === null || value === undefined ? "" : String(value);
    }
    displayText() {
        const value = this.value;
        if (this.kind === "many2one") return this.relationText(value);
        if (this.kind === "many2many") return this.relationItems(value).map((item) => item.display_name).join(", ");
        if (this.kind === "binary") return value ? "Binary content" : "";
        try { return displayValue(this.field, value, this.form.locale()); }
        catch {
            if (this.kind === "one2many") {
                try { const count = lineList(value).length; return count === 1 ? "1 record" : `${count} records`; }
                catch { return ""; }
            }
            return value === false || value === null || value === undefined ? "" : String(value);
        }
    }
    /** K30: bounded formatters.get(field.type) lookup for the field display chain. */
    formattedValue() {
        const entries = this.Formatters?.entries;
        if (!Array.isArray(entries)) return null;
        const type = typeof this.field?.type === "string" ? this.field.type : this.kind;
        try {
            return formatWithFormatter(admitFormatters(entries), type, this.value, this.options);
        } catch { return null; }
    }
    link() {
        if (!["email", "phone", "url"].includes(this.widget)) return null;
        const value = this.value;
        if (typeof value !== "string" || !value) return null;
        try { return safeLink(this.widget, value); }
        catch { return null; }
    }
}

/** Archive filter field toggles the `active in [true,false]` domain marker. */
export class ArchiveFilter extends Component {
    static template = "webclient_next.ArchiveFilter";
    props = useProps({ ...ownWidgetProps(t) });

    setup() {
        this.state = proxy({ archived: false });
    }
    domain(tree) {
        const extracted = extractArchive(tree);
        return includeArchive(extracted.tree, this.state.archived);
    }
    isArchive(node) { return isArchiveNode(node); }
    toggle() { this.state.archived = !this.state.archived; }
}

/** Inline x2many editor: row edits are held on the barrier so a parent save
 *  cannot commit before the line's onchange has landed. */
export class InlineX2Many extends Component {
    static template = "webclient_next.InlineX2Many";
    props = useProps({
        ...ownWidgetProps(t),
        model: t.string().optional(),
        resModel: t.string().optional(),
        resId: t.number().optional(),
    });

    setup() {
        this.orm = useService("orm");
        this.barrier = makeSaveBarrier();
        this.state = proxy({ rows: [], draft: {}, saving: false });
    }
    targetModel() {
        return this.props.model || this.props.resModel || this.props.record?.resModel || "";
    }
    editCell(rowId, field, value) {
        this.state.draft[`${rowId}:${field}`] = value;
    }
    async commitRow(rowId, values) {
        const work = this.orm.write(this.targetModel(), [rowId], values);
        await this.barrier.holdLine(work);
    }
    async saveParent(values) {
        if (!this.barrier.canWrite) await this.barrier.settle();
        const work = this.orm.write(this.props.resModel || this.targetModel(), [this.props.resId], values);
        await this.barrier.holdScalar(work);
        return this.barrier.settle();
    }
}

// ---- Odoo orm adapter for RecordState ---------------------------------------------------
export function makeRecordRpc(orm) {
    return {
        call(model, method, args = {}, options = {}) {
            const context = args && typeof args === "object" && args.context ? args.context : {};
            switch (method) {
                case "default_get":
                    return orm.call(model, "default_get", [args.fields ?? []], { context });
                case "web_read":
                    return orm.call(model, "web_read", [args.ids ?? []], {
                        specification: args.specification ?? {},
                        context,
                    });
                case "onchange":
                    return orm.call(model, "onchange", [
                        args.ids ?? [], args.values ?? {}, args.field_names ?? [], args.fields_spec ?? {},
                    ], { context });
                case "web_save":
                    return orm.call(model, "web_save", [args.ids ?? [], args.vals ?? {}], {
                        specification: args.specification ?? {},
                        context,
                    });
                case "web_name_search":
                    return orm.call(model, "web_name_search", [], {
                        name: args.name ?? "",
                        domain: args.domain ?? [],
                        specification: args.specification ?? { display_name: {} },
                        limit: args.limit ?? 8,
                        context: args.context ?? {},
                    });
                default:
                    return orm.call(model, method, Array.isArray(args) ? args : [args], options);
            }
        },
    };
}

export class WidgetHost extends Component {
    static template = "webclient_next.WidgetHost";
    props = useProps({ widget: t.object(), env: t.object() });

    get view() { return this.props.widget.render(this.props.env); }
    get component() { return this.view.component; }
    get widgetProps() { return { env: this.view.environment }; }
}

// ---- FieldShell (field-shell.ts) -------------------------------------------------------
export const fieldShellProps = {
    field: t.object(),
    viewContext: t.string().optional(),
    widgetKey: t.string().optional(),
    error: t.string().optional(),
    empty: t.boolean().optional(),
    cell: t.boolean().optional(),
};

/** Accessible state wrapper shared by every control: caption, required
 *  marker, control slot, error status and help text. */
export class FieldShell extends Component {
    static template = "webclient_next.FieldShell";
    props = useProps(fieldShellProps);

    get viewContext() {
        const context = this.props.viewContext || "form";
        return typeof context === "string" && context ? context : "form";
    }
    get compact() { return this.viewContext === "list" || Boolean(this.props.cell); }
    get showLabel() {
        return this.viewContext !== "card" && !this.compact && !this.props.field.nolabel && this.props.field.widget !== "statusbar";
    }
    get label() { return this.props.field.label || this.props.field.name; }
    get required() { return Boolean(this.props.field.required) && !this.props.field.readonly; }
    get help() { return this.props.field.options?.help || ""; }
    get controlId() { return `field-control-${this.props.field.name}`; }
    get errorId() { return `${this.controlId}-error`; }
    get helpId() { return `${this.controlId}-help`; }
    get describedBy() {
        const ids = [];
        if (this.help) ids.push(this.helpId);
        if (this.props.error) ids.push(this.errorId);
        return ids.join(" ");
    }
    get shellClass() {
        const names = [this.compact ? "field-cell field-shell" : "field-label field-shell"];
        names.push(`field-view-${this.viewContext.replace(/[^a-zA-Z0-9_-]+/g, "-")}`);
        if (this.props.field.kind) names.push(`field-kind-${this.props.field.kind}`);
        if (this.props.field.kind === "boolean") names.push("field-label-boolean");
        if (this.required) names.push("field-required");
        if (this.props.field.readonly) names.push("field-readonly");
        if (this.props.error) names.push("field-invalid");
        if (this.props.empty) names.push("field-empty");
        if (this.props.field.widget) names.push(`field-widget-${this.props.field.widget}`);
        if (this.props.widgetKey) {
            names.push(`field-widget-resolved-${this.props.widgetKey.replace(/[^a-zA-Z0-9_-]+/g, "-")}`);
        }
        if (typeof this.props.field.className === "string" && this.props.field.className.trim()) names.push(this.props.field.className.trim());
        return names.join(" ");
    }
}

// ---- scalar / boolean / numeric / selection / date controls ----------------------------
export class ScalarControl extends FieldWidgetComponent {
    static template = "webclient_next.ScalarControl";

    setup() {
        super.setup();
        this.state = proxy({ revealed: false, copied: false, dirty: false });
    }
    get isPassword() { return this.widget === "password" || this.options.password === true; }
    get isCopy() { return ["CopyClipboardChar", "CopyClipboardText", "CopyClipboardURL"].includes(this.widget); }
    get isTextarea() { return (this.kind === "text" || this.kind === "html") && !this.isPassword; }
    get inputType() {
        if (this.isPassword) return this.state.revealed ? "text" : "password";
        if (this.widget === "email") return "email";
        if (this.widget === "phone") return "tel";
        if (this.widget === "url") return "url";
        return "text";
    }
    get inputMode() {
        if (this.kind === "integer") return "numeric";
        if (this.kind === "float" || this.kind === "monetary") return "decimal";
        return "";
    }
    get placeholder() {
        if (this.options.placeholder) return this.options.placeholder;
        const reference = this.options.placeholder_field;
        if (!reference || typeof reference !== "object" || typeof reference.name !== "string") return "";
        try {
            const value = this.form.fieldValue(reference.name);
            return value === false || value === null || value === undefined ? "" : String(value);
        } catch { return ""; }
    }
    get rows() { return this.options.rows || 3; }
    textValue() {
        const value = this.value;
        if (value === false || value === null || value === undefined) return "";
        if (this.kind === "char" || this.kind === "text") return typeof value === "string" ? value : String(value);
        if (this.kind === "json" || this.kind === "properties" || this.kind === "properties_definition") {
            if (typeof value === "string") return value;
            if (this.kind === "properties" && Array.isArray(value) && value.length === 0) return "";
            if (this.kind === "properties" && value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0) return "";
            try { return JSON.stringify(value); } catch { return ""; }
        }
        return String(value);
    }
    get hideStructuredFallback() {
        if (!this.readonly) return false;
        if (this.kind !== "json" && this.kind !== "properties" && this.kind !== "properties_definition") return false;
        const widget = this.field && typeof this.field.widget === "string" ? this.field.widget : "";
        return Boolean(widget) && !["json", "properties", "properties_definition"].includes(widget);
    }
    displayText() { return super.displayText(); }
    readText() {
        const formatted = this.formattedValue();
        if (typeof formatted === "string") return this.viewContext === "form" ? formatted : this.plainReadText(formatted);
        if (typeof formatted === "number" && Number.isFinite(formatted)) return String(formatted);
        return this.viewContext === "form" ? this.textValue() : this.plainReadText(this.textValue());
    }
    plainReadText(text) {
        const raw = String(text ?? "");
        if (this.kind !== "html") return raw;
        return raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    }
    link() { return super.link(); }
    linkClick(ev) {
        if (this.viewContext === "list" || this.viewContext === "card") ev?.stopPropagation?.();
    }
    onInput(ev) {
        this.state.dirty = true;
        this.clearError();
        if (ev && ev.target && this.kind === "text" && this.isTextarea) return;
    }
    commitText(ev) {
        const raw = ev && ev.target ? String(ev.target.value ?? "") : "";
        this.state.dirty = false;
        if (raw === "") { this.changeValue(false); return; }
        if (this.kind === "json" || this.kind === "properties" || this.kind === "properties_definition") {
            let parsed;
            try { parsed = JSON.parse(raw); }
            catch { this.setError("Enter valid JSON."); return; }
            this.changeValue(parsed);
            return;
        }
        if (this.kind === "many2one_reference") {
            const id = Number(raw);
            if (!Number.isSafeInteger(id)) { this.setError("Enter a whole record ID."); return; }
            this.changeValue(id);
            return;
        }
        this.changeValue(raw);
    }
    onKeydown(ev) {
        if (!ev || ev.key !== "Escape") return;
        this.state.dirty = false;
        this.clearError();
    }
    toggleReveal() { this.state.revealed = !this.state.revealed; }
    async copyValue() {
        const text = this.textValue();
        if (!text) return;
        try { await navigator.clipboard?.writeText(text); } catch { /* clipboard unavailable */ }
        this.state.copied = true;
    }
}

/** `code` widget: the same scalar value edited in a monospace multi-line editor
 *  whose admitted mode (`codeFieldMode`) is exposed as `data-code-mode`. */
export class CodeControl extends ScalarControl {
    static template = "webclient_next.CodeControl";

    get codeMode() { return codeFieldMode(this.field); }
    get rows() {
        const configured = Number(this.options.rows);
        if (Number.isSafeInteger(configured) && configured >= 1 && configured <= 100) return configured;
        const lines = String(this.textValue() || "").split("\n").length;
        return Math.min(Math.max(lines, 10), 40);
    }
}

/** `html` field: sanitized HTML in readonly views; a contenteditable rich
 *  text editor with an HTML source mode when editable in a form. */
export class HtmlControl extends FieldWidgetComponent {
    static template = "webclient_next.HtmlControl";

    setup() {
        super.setup();
        this.lastSafeHtml = null;
        this.lastEditorMarkup = null;
        this.readonlyCacheText = null;
        this.readonlyCacheMarkup = markup("");
        this.state = proxy({ source: false, focused: false });
    }
    get rawText() {
        const value = this.value;
        return typeof value === "string" ? value : "";
    }
    get readonlyHtml() { return sanitizeHtmlField(this.rawText); }
    get readonlyMarkup() {
        const raw = this.rawText;
        if (this.readonlyCacheText !== raw) {
            this.readonlyCacheText = raw;
            this.readonlyCacheMarkup = markup(sanitizeHtmlField(raw));
        }
        return this.readonlyCacheMarkup;
    }
    get editorMarkup() {
        const safe = sanitizeHtmlField(this.rawText);
        if (!this.state.focused) {
            if (this.lastSafeHtml !== safe || this.lastEditorMarkup === null) {
                this.lastSafeHtml = safe;
                this.lastEditorMarkup = markup(safe);
            }
        } else if (this.lastEditorMarkup === null) {
            this.lastSafeHtml = safe;
            this.lastEditorMarkup = markup(safe);
        }
        return this.lastEditorMarkup;
    }
    get sourceValue() { return this.rawText; }
    get placeholder() { return typeof this.options.placeholder === "string" ? this.options.placeholder : ""; }
    get editorStyle() {
        const configured = Number(this.options.height);
        const height = Number.isSafeInteger(configured) && configured >= 40 && configured <= 800 ? configured : 160;
        return `min-height: ${height}px;`;
    }
    exec(ev, command, arg) {
        ev?.preventDefault?.();
        const target = ev?.currentTarget || ev?.target;
        let editor = null;
        try { editor = target?.closest?.(".field-html-editor")?.querySelector?.(".field-html-surface") || null; } catch { editor = null; }
        if (!editor) return;
        try { editor.focus(); } catch { /* focus unavailable */ }
        try {
            if (command === "formatBlock") document.execCommand("formatBlock", false, arg || "p");
            else document.execCommand(command, false, arg ?? null);
        } catch { /* editor commands unavailable */ }
        this.onEditorInput({ target: editor });
    }
    onEditorInput(ev) {
        const html = ev?.target ? String(ev.target.innerHTML ?? "") : "";
        const safe = sanitizeHtmlField(html);
        this.changeValue(safe || false);
    }
    onEditorFocus() {
        if (this.lastEditorMarkup === null) {
            this.lastSafeHtml = sanitizeHtmlField(this.rawText);
            this.lastEditorMarkup = markup(this.lastSafeHtml);
        }
        this.state.focused = true;
    }
    onEditorBlur() {
        this.state.focused = false;
        this.resetEditorMarkup();
    }
    resetEditorMarkup() {
        this.lastSafeHtml = sanitizeHtmlField(this.rawText);
        this.lastEditorMarkup = markup(this.lastSafeHtml);
    }
    toggleSource() {
        this.state.source = !this.state.source;
        this.state.focused = false;
        this.resetEditorMarkup();
    }
    commitSource(ev) {
        const raw = ev?.target ? String(ev.target.value ?? "") : "";
        const safe = sanitizeHtmlField(raw);
        this.lastSafeHtml = safe;
        this.lastEditorMarkup = markup(safe);
        this.changeValue(safe || false);
    }
}

export class BooleanControl extends FieldWidgetComponent {
    static template = "webclient_next.BooleanControl";
    get checked() { return this.value === true; }
    get isSymbolic() { return this.widget === "boolean_favorite" || this.widget === "boolean_icon"; }
    get isToggle() { return this.widget === "boolean_toggle"; }
    get glyph() { return this.widget === "boolean_favorite" ? (this.checked ? "★" : "☆") : (this.options.icon || "●"); }
    get displayGlyph() {
        if (this.isSymbolic) return this.glyph;
        return this.checked ? "✓" : "✗";
    }
    toggleBoolean(ev) {
        if (this.readonly) return;
        this.changeValue(Boolean(ev.target.checked));
    }
    toggleButton() {
        if (this.readonly) return;
        this.changeValue(!this.checked);
    }
}

export class NumericControl extends FieldWidgetComponent {
    static template = "webclient_next.NumericControl";

    get isPercentage() { return this.widget === "percentage"; }
    get isInteger() { return this.kind === "integer"; }
    numericKind() { return this.isInteger && !this.isPercentage ? "integer" : "float"; }
    readonlyText() {
        const formatted = this.numericValue();
        return formatted === "" ? "—" : formatted;
    }
    numericValue() {
        const value = this.value;
        if (value === false || value === null || value === undefined) return "";
        try {
            const digits = this.options.digits && Array.isArray(this.options.digits) ? this.options.digits[1] : undefined;
            const shown = this.isPercentage ? percentFromFraction(value) : value;
            return formatNumeric(shown, this.isPercentage ? "float" : this.numericKind(), this.form.numericLocale(), digits);
        } catch { return String(value); }
    }
    onInput(ev) { this.clearError(); if (this.props.env.setDirty) this.props.env.setDirty(Boolean(ev)); }
    commitNumeric(ev) {
        this.clearError();
        const raw = ev && ev.target ? String(ev.target.value ?? "") : "";
        if (raw.trim() === "") { this.changeValue(false); return; }
        try {
            const cleaned = this.isPercentage ? raw.replace(/\s*%\s*$/, "") : raw;
            if (this.isPercentage && raw.trim() !== "%" && cleaned.trim() === "") throw new ClientError("validation", "Enter a percentage before the % symbol.");
            let value = parseNumeric(cleaned, this.numericKind(), this.form.numericLocale());
            if (value !== false && this.isPercentage) {
                value = fractionFromPercent(value);
                if (this.kind === "integer" && value !== false && !Number.isSafeInteger(value)) throw new ClientError("validation", "Enter a whole percentage that is a multiple of 100 for an integer field.");
            }
            if (value !== false && this.kind === "monetary" && this.options.digits) {
                validateMonetaryAmount(value, this.options.digits[1] ?? 2);
            }
            this.changeValue(value);
        } catch (error) { this.reportError(error); }
    }
}

/** Monetary amounts share the numeric control; `kind === "monetary"` adds
 *  digits validation and formatting. */
export class MonetaryControl extends NumericControl {
}

export class ProgressbarControl extends FieldWidgetComponent {
    static template = "webclient_next.ProgressbarControl";
    props = useProps(widgetComponentProps);

    setup() {
        super.setup();
        this.state = proxy({ percent: this.clamped(0) });
    }
    clamped(value) {
        const num = typeof value === "number" && Number.isFinite(value) ? value : 0;
        return Math.max(0, Math.min(100, num));
    }
    get percent() { return this.clamped(this.value); }
    get rounded() { return Math.round(this.percent); }
    get editable() { return !this.readonly && this.props.env.viewContext !== "list" && this.props.env.viewContext !== "card"; }
    commitProgress(ev) {
        const raw = ev && ev.target ? ev.target.value : "";
        if (String(raw).trim() === "") { this.changeValue(false); return; }
        const parsed = Math.max(0, Math.min(100, Number(raw) || 0));
        this.changeValue(this.kind === "integer" ? Math.round(parsed) : parsed);
    }
}

export class DateControl extends FieldWidgetComponent {
    static template = "webclient_next.DateControl";

    get inputType() { return this.kind === "date" ? "date" : "datetime-local"; }
    dateInputValue() {
        const value = this.value;
        if (value === false || value === null || value === undefined || value === "") return "";
        try {
            const formatted = formatEditorValue(this.kind, value, this.form.dateLocale());
            return this.kind === "datetime" ? formatted.replace(" ", "T") : formatted;
        } catch { return String(value).replace(" ", "T"); }
    }
    readonlyText() {
        const value = this.value;
        if (value === false || value === null || value === undefined || value === "") return "—";
        try { return formatEditorValue(this.kind, value, this.form.dateLocale()); }
        catch { return String(value); }
    }
    commitDate(ev) {
        this.clearError();
        const raw = ev && ev.target ? ev.target.value : "";
        if (!raw) { this.changeValue(false); return; }
        try {
            const parsed = parseEditorValue(this.kind, raw, this.form.dateLocale());
            if (!parsed.ok) { this.reportError(parsed.error?.message || "Enter a valid date."); return; }
            this.changeValue(parsed.value);
        } catch (error) { this.reportError(error); }
    }
}

export class SelectionControl extends FieldWidgetComponent {
    static template = "webclient_next.SelectionControl";

    get choices() {
        const all = this.field.selection || [];
        if (this.widget !== "filterable_selection") return all;
        const supplied = this.options.whitelisted_values;
        const blocked = this.options.blacklisted_values;
        return all.filter(([key]) => key === this.value || (Array.isArray(supplied) ? supplied.includes(key) : !(Array.isArray(blocked) && blocked.includes(key))));
    }
    get selectValue() {
        const value = this.value;
        return value === false || value === null || value === undefined ? "" : String(value);
    }
    get label() {
        const found = (this.field.selection || []).find(([key]) => key === this.value);
        return found ? found[1] : "";
    }
    isSelected(key) { return this.selectValue === String(key); }
    isReadonlyDisplay() { return this.readonly || this.widget === "badge" || this.widget === "label_selection"; }
    get useBadgeDisplay() {
        return this.widget === "badge" || this.widget === "label_selection" || this.viewContext === "card";
    }
    get showBadges() { return this.widget === "badges_selection"; }
    get badgeLimit() { return this.options.badge_limit ?? 5; }
    get badgeChoices() { return this.choices.slice(0, this.badgeLimit); }
    get showSelectMore() { return this.choices.length > this.badgeLimit; }
    badgeTone(key) {
        for (const tone of badgeTones) {
            const keys = this.options[`tone_${tone}`];
            if (Array.isArray(keys) && keys.includes(String(key))) return tone;
        }
        return "";
    }
    commitSelection(ev) {
        if (this.readonly) return;
        const raw = ev && ev.target ? ev.target.value : "";
        this.changeValue(raw === "" ? false : raw);
    }
    pick(key) {
        if (this.readonly) return;
        this.changeValue(key === this.value && !this.required ? false : key);
    }
}

export class RadioControl extends SelectionControl {
    static template = "webclient_next.RadioControl";
}

export class PriorityControl extends SelectionControl {
    static template = "webclient_next.PriorityControl";
}

/** Compact inline selector for title badges (receipt_selector, document_tax_mode_selector). */
export class InlineSelectionControl extends SelectionControl {
    static template = "webclient_next.InlineSelectionControl";
    get showEmptyOption() { return !this.required && !this.label; }
}

export class ColorControl extends FieldWidgetComponent {
    static template = "webclient_next.ColorControl";

    get isPicker() { return this.widget === "color_picker"; }
    get colorValue() {
        const value = this.value;
        if (this.isPicker) return typeof value === "number" ? String(value) : "0";
        return typeof value === "string" ? value : "";
    }
    commitColor(ev) {
        const raw = ev && ev.target ? ev.target.value : "";
        this.changeValue(this.isPicker ? (raw === "" ? false : Number(raw)) : (raw === "" ? false : raw));
    }
}

export class CopyClipboardControl extends FieldWidgetComponent {
    static template = "webclient_next.CopyClipboardControl";

    setup() {
        super.setup();
        this.state = proxy({ copied: false });
    }
    textValue() {
        const value = this.value;
        if (value === false || value === null || value === undefined) return "";
        return String(value);
    }
    async copyValue() {
        const text = this.textValue();
        if (!text) return;
        try { await navigator.clipboard?.writeText(text); } catch { /* clipboard unavailable */ }
        this.state.copied = true;
    }
}

// ---- relations: autocomplete, picker, many2one, many2many ------------------------------
export const relationPickerProps = {
    field: t.object(),
    form: t.object(),
    initialQuery: t.string().optional(),
    onPick: t.function(),
    onClose: t.function(),
};

/** Full relation picker (selectCreateDialog counterpart): the same bounded
 *  relation search, exposing results and quick-create in a composed panel. */
export class RelationPicker extends Component {
    static template = "webclient_next.RelationPicker";
    props = useProps(relationPickerProps);

    setup() {
        this.state = proxy({ query: this.props.initialQuery || "", suggestions: [], loading: false, error: "" });
        onMounted(() => this.runSearch());
    }
    get createName() { return this.state.query.trim(); }
    get canCreate() {
        const options = this.props.field.options || {};
        return this.createName !== "" && !options.no_create && !options.no_quick_create && options.create !== false;
    }
    async runSearch() {
        this.state.loading = true;
        this.state.error = "";
        try {
            const rows = await this.props.form.searchRelation(this.props.field, this.state.query);
            this.state.suggestions = Array.isArray(rows) ? rows : [];
        } catch (error) {
            this.state.suggestions = [];
            this.state.error = errorText(error);
        } finally {
            this.state.loading = false;
        }
    }
    search(ev) {
        this.state.query = ev.target.value;
        return this.runSearch();
    }
    pick(item) { this.props.onPick(item); }
    async create() {
        try {
            const item = await this.props.form.quickCreateRelation(this.props.field, this.createName);
            if (item) this.props.onPick(item);
        } catch (error) { this.state.error = errorText(error); }
    }
    close() { this.props.onClose(); }
}

export const relationAutocompleteProps = {
    query: t.string().optional(),
    suggestions: t.array(),
    loading: t.boolean().optional(),
    error: t.string().optional(),
    message: t.string().optional(),
    canCreate: t.boolean().optional(),
    createLabel: t.string().optional(),
    showSearchMore: t.boolean().optional(),
    onPick: t.function(),
    onSearchMore: t.function().optional(),
    onCreate: t.function().optional(),
};

/** Autocomplete list shared by many2one and many2many controls. */
export class RelationAutocomplete extends Component {
    static template = "webclient_next.RelationAutocomplete";
    props = useProps(relationAutocompleteProps);

    pick(item) { this.props.onPick(item); }
    searchMore() { if (this.props.onSearchMore) this.props.onSearchMore(); }
    create() { if (this.props.onCreate) this.props.onCreate(); }
}

export class Many2OneControl extends FieldWidgetComponent {
    static template = "webclient_next.Many2OneControl";

    setup() {
        super.setup();
        this.state = proxy({ query: "", open: false, loading: false, suggestions: [], picking: false, pickerQuery: "", error: "" });
    }
    get hasValue() { return this.relationId() !== null; }
    get canOpenRecord() { return Boolean(this.widgetEnv.openRecord) && !this.options.no_open && this.hasValue; }
    get canClear() { return !this.readonly && this.hasValue; }
    get inputValue() { return this.state.open ? this.state.query : this.relationText(); }
    get placeholder() { return `Search ${this.field.label}…`; }
    get threshold() { const n = this.options.search_threshold ?? 0; return Number.isSafeInteger(n) && n >= 0 ? n : 0; }
    get thresholdText() {
        if (!this.state.open) return "";
        const typed = [...this.state.query].length;
        if (typed >= this.threshold) return "";
        const remaining = this.threshold - typed;
        return `Start typing ${remaining} more character${remaining === 1 ? "" : "s"}…`;
    }
    get canCreate() {
        const query = this.state.query.trim();
        return query !== "" && !this.options.no_create && !this.options.no_quick_create && this.options.create !== false;
    }
    get createLabel() { return `Create "${this.state.query.trim()}"`; }
    get autocompleteProps() {
        return {
            query: this.state.query,
            suggestions: this.state.suggestions,
            loading: this.state.loading,
            error: this.state.error,
            message: this.thresholdText,
            canCreate: this.canCreate,
            createLabel: this.createLabel,
            showSearchMore: true,
            onPick: (item) => this.pick(item),
            onSearchMore: () => this.searchMore(),
            onCreate: () => this.quickCreate(),
        };
    }
    openMenu() {
        if (this.readonly) return;
        this.state.open = true;
        this.state.query = this.relationText();
        this.state.suggestions = [];
    }
    closeMenu() { this.state.open = false; }
    updateQuery(ev) {
        if (this.readonly) return;
        const query = ev.target.value;
        this.state.query = query;
        this.state.open = true;
        this.clearError();
        return this.runSearch(query);
    }
    async runSearch(query) {
        if ([...query].length < this.threshold) return;
        this.state.loading = true;
        this.state.error = "";
        try {
            const rows = await this.form.searchRelation(this.field, query);
            if (this.state.query !== query) return;
            this.state.suggestions = Array.isArray(rows) ? rows : [];
        } catch (error) { this.state.error = errorText(error); }
        finally { if (this.state.query === query) this.state.loading = false; }
    }
    pick(item) {
        if (!item) return;
        this.state.open = false;
        this.state.picking = false;
        this.state.query = "";
        this.state.suggestions = [];
        this.changeValue({ id: item.id, display_name: item.display_name });
    }
    async quickCreate() {
        const name = this.state.query.trim();
        if (!name || !this.canCreate) return;
        try {
            const item = await this.form.quickCreateRelation(this.field, name);
            if (item) this.pick(item);
        } catch (error) { this.state.error = errorText(error); }
    }
    clearRelation() {
        if (this.readonly) return;
        this.state.open = false;
        this.state.picking = false;
        this.state.query = "";
        this.changeValue(false);
    }
    async openCurrent(ev) {
        if (this.viewContext === "list" || this.viewContext === "card") ev?.stopPropagation?.();
        const id = this.relationId();
        if (id === null || !this.widgetEnv.openRecord) return;
        await this.widgetEnv.openRecord(this.field.relation, id);
    }
    searchMore() {
        if (this.readonly) return;
        const query = this.state.open ? this.state.query : "";
        this.state.open = false;
        this.state.picking = true;
        this.state.pickerQuery = query;
    }
    closePicker() { this.state.picking = false; }
    pickerProps() {
        return {
            field: this.field,
            form: this.form,
            initialQuery: this.state.pickerQuery || "",
            onPick: (item) => this.pick(item),
            onClose: () => this.closePicker(),
        };
    }
}

export class Many2ManyControl extends FieldWidgetComponent {
    static template = "webclient_next.Many2ManyControl";

    setup() {
        super.setup();
        this.state = proxy({ expanded: false, query: "", open: false, loading: false, suggestions: [], picking: false, pickerQuery: "", error: "" });
    }
    get items() { return this.relationItems(this.value); }
    get tagLimit() { return this.options.tag_limit ?? this.items.length; }
    get hiddenCount() { return Math.max(0, this.items.length - this.tagLimit); }
    get moreLabel() { return this.state.expanded ? "Show fewer" : `Show ${this.hiddenCount} more`; }
    get hasColors() { return Boolean(this.options.color_field); }
    get canOpen() { return Boolean(this.options.can_open) || this.widget === "x2many_buttons"; }
    get isColorDot() { return this.widget === "many2many_tags_color_dot"; }
    get placeholder() { return this.items.length ? "" : `Add ${this.field.label}…`; }
    get threshold() { const n = this.options.search_threshold ?? 0; return Number.isSafeInteger(n) && n >= 0 ? n : 0; }
    get canCreate() {
        const query = this.state.query.trim();
        return query !== "" && !this.options.no_create && !this.options.no_quick_create && this.options.create !== false;
    }
    get createLabel() { return `Create "${this.state.query.trim()}"`; }
    get autocompleteProps() {
        return {
            query: this.state.query,
            suggestions: this.state.suggestions,
            loading: this.state.loading,
            error: this.state.error,
            canCreate: this.canCreate,
            createLabel: this.createLabel,
            showSearchMore: true,
            onPick: (item) => this.addItem(item),
            onSearchMore: () => this.searchMore(),
            onCreate: () => this.quickCreate(),
        };
    }
    isHidden(item, index) { return !this.state.expanded && index >= this.tagLimit; }
    toggleMore() { this.state.expanded = !this.state.expanded; }
    tagColorNumber(item) {
        const name = this.options.color_field?.name;
        const color = item && typeof item === "object" ? item[name] : undefined;
        return typeof color === "number" ? String(color) : "";
    }
    tagDotColor(item) {
        const name = this.options.color_field?.name;
        const color = item && typeof item === "object" ? item[name] : undefined;
        return typeof color === "string" ? color : "";
    }
    registerItem(item) {
        if (!item) return;
        const existing = this.items.filter((entry) => entry.id !== item.id);
        this.changeValue([...existing, { id: item.id, display_name: item.display_name }]);
    }
    addItem(item) {
        this.state.open = false;
        this.state.picking = false;
        this.state.query = "";
        this.state.suggestions = [];
        this.registerItem(item);
    }
    removeRelation(item) {
        if (this.readonly) return;
        this.changeValue(this.items.filter((entry) => entry.id !== item.id));
    }
    openRelation(item, ev) {
        if (this.viewContext === "list" || this.viewContext === "card") ev?.stopPropagation?.();
        if (!this.canOpen || !this.widgetEnv.openRecord || !item) return;
        return this.widgetEnv.openRecord(this.field.relation, item.id);
    }
    updateQuery(ev) {
        if (this.readonly) return;
        const query = ev.target.value;
        this.state.query = query;
        this.state.open = true;
        this.clearError();
        return this.runSearch(query);
    }
    async runSearch(query) {
        if ([...query].length < this.threshold) return;
        this.state.loading = true;
        this.state.error = "";
        try {
            const rows = await this.form.searchRelation(this.field, query);
            if (this.state.query !== query) return;
            const chosen = new Set(this.items.map((item) => item.id));
            this.state.suggestions = (Array.isArray(rows) ? rows : []).filter((item) => !chosen.has(item.id));
        } catch (error) { this.state.error = errorText(error); }
        finally { if (this.state.query === query) this.state.loading = false; }
    }
    async quickCreate() {
        const name = this.state.query.trim();
        if (!name || !this.canCreate) return;
        try {
            const item = await this.form.quickCreateRelation(this.field, name);
            if (item) this.addItem(item);
        } catch (error) { this.state.error = errorText(error); }
    }
    onKeydown(ev) {
        if (ev.key === "Backspace" && this.state.query === "" && this.items.length) {
            ev.preventDefault?.();
            this.changeValue(this.items.slice(0, -1));
        }
    }
    searchMore() {
        if (this.readonly) return;
        const query = this.state.open ? this.state.query : "";
        this.state.open = false;
        this.state.picking = true;
        this.state.pickerQuery = query;
    }
    closePicker() { this.state.picking = false; }
    pickerProps() {
        const chosen = new Set(this.items.map((item) => item.id));
        return {
            field: { ...this.field, relationDomainExclude: [...chosen] },
            form: this.form,
            initialQuery: this.state.pickerQuery || "",
            onPick: (item) => this.addItem(item),
            onClose: () => this.closePicker(),
        };
    }
}

// ---- statusbar, progress, relation count, statinfo, binary, x2many ---------------------
export class StatusbarControl extends FieldWidgetComponent {
    static template = "webclient_next.StatusbarControl";

    setup() {
        super.setup();
        this.state = proxy({ menuOpen: false });
    }
    get allChoices() { return this.field.selection || []; }
    get choices() {
        const value = this.value;
        const visible = this.field.statusbarVisible;
        return this.allChoices.filter(([key]) => !Array.isArray(visible) || !visible.length || visible.includes(key) || key === value);
    }
    get foldedKeys() { return new Set(this.field.statusbarFolded || []); }
    get inlineChoices() { return this.choices.filter(([key]) => !this.foldedKeys.has(key) || key === this.value); }
    get foldedChoices() { return this.choices.filter(([key]) => this.foldedKeys.has(key) && key !== this.value); }
    get clickable() { return this.field.statusbarClickable === true && !this.readonly && typeof this.widgetEnv.change === "function"; }
    get currentLabel() {
        const found = this.choices.find(([key]) => key === this.value);
        return found ? found[1] : this.field.label;
    }
    get currentIndex() { return this.choices.findIndex(([key]) => key === this.value); }
    get compactLabel() { return `${this.field.label}: ${this.currentLabel}`; }
    isCurrent(key) { return key === this.value; }
    stepClass(key) {
        const names = ["statusbar-step"];
        if (this.isCurrent(key)) names.push("is-current");
        else if (this.isPassed(key)) names.push("is-passed");
        return names.join(" ");
    }
    isPassed(key) {
        const current = this.currentIndex;
        const index = this.choices.findIndex(([candidate]) => candidate === key);
        return current >= 0 && index >= 0 && index < current;
    }
    canPick(key) { return this.clickable && key !== this.value; }
    pick(key) {
        if (!this.canPick(key)) return;
        this.state.menuOpen = false;
        this.changeValue(key);
    }
    toggleMenu() { if (this.clickable) this.state.menuOpen = !this.state.menuOpen; }
}

export class RelationCountControl extends Component {
    static template = "webclient_next.RelationCountControl";
    props = useProps({ form: t.object(), field: t.string(), label: t.string(), id: t.function() });

    setup() {
        this.state = proxy({ value: "—", loading: false, failed: false, busy: false, title: "" });
        this.alive = true;
        onMounted(() => this.load());
        onWillUnmount(() => { this.alive = false; });
    }
    get displayValue() { return this.state.value; }
    get isUnsaved() { return this.props.id() === undefined; }
    get fieldTitle() { return this.state.title || (this.isUnsaved ? "Save the record to count related records." : ""); }
    async load() {
        const id = this.props.id();
        if (id === undefined) return;
        if (!Number.isSafeInteger(id) || id <= 0) { this.state.failed = true; this.state.value = "Unavailable"; return; }
        this.state.loading = true;
        this.state.busy = true;
        try {
            const count = await this.props.form.rpc.call(this.props.form.model, "relation_count", {
                ids: [id], field: this.props.field, context: this.props.form.context(),
            }, { background: true });
            if (!this.alive) return;
            if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) throw new ClientError("server", `Invalid relation count for ${this.props.field}.`);
            this.state.value = String(count);
        } catch (error) {
            if (!this.alive) return;
            this.state.failed = true;
            this.state.value = "Unavailable";
            this.state.title = errorText(error);
            this.props.form.reportError(error);
        } finally {
            this.state.loading = false;
            this.state.busy = false;
        }
    }
}

export class StatInfoControl extends Component {
    static template = "webclient_next.StatInfoControl";
    props = useProps({ value: t.any().optional(), label: t.string() });

    get displayValue() {
        const value = this.props.value;
        if (value === undefined || value === null || value === false) return "—";
        return typeof value === "number" ? String(value) : String(value);
    }
}

function formatWidgetNumber(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "";
    try { return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(number); }
    catch { return number.toFixed(2); }
}

/** account-tax-totals-field: readable totals table for the tax_totals JSON value. */
export class AccountTaxTotalsControl extends FieldWidgetComponent {
    static template = "webclient_next.AccountTaxTotalsControl";

    get data() { return this.value && typeof this.value === "object" && !Array.isArray(this.value) ? this.value : {}; }
    get rows() {
        const subtotals = Array.isArray(this.data.subtotals) ? this.data.subtotals : [];
        const rows = [];
        for (const subtotal of subtotals) {
            if (!subtotal || typeof subtotal !== "object") continue;
            const name = String(subtotal.name || "Subtotal");
            const base = Number(subtotal.base_amount_currency ?? subtotal.base_amount ?? 0);
            rows.push({ key: `${name}:base`, name, amount: formatWidgetNumber(base) });
            const tax = Number(subtotal.tax_amount_currency ?? subtotal.tax_amount ?? 0);
            if (tax) rows.push({ key: `${name}:tax`, name: "Tax", amount: formatWidgetNumber(tax) });
            const groups = Array.isArray(subtotal.tax_groups) ? subtotal.tax_groups : [];
            for (const group of groups) {
                if (!group || typeof group !== "object") continue;
                const amount = Number(group.tax_amount_currency ?? group.tax_amount ?? 0);
                if (!amount) continue;
                rows.push({ key: `${name}:${String(group.id ?? group.name ?? amount)}`, name: String(group.name || "Tax"), amount: formatWidgetNumber(amount) });
            }
        }
        return rows;
    }
    get total() {
        const value = this.data.total_amount_currency ?? this.data.total_amount ?? 0;
        return formatWidgetNumber(value);
    }
    get currency() {
        try {
            const currency = this.form.fieldValue ? this.form.fieldValue("currency_id") : false;
            if (Array.isArray(currency) && typeof currency[1] === "string") return currency[1];
        } catch { /* optional display helper */ }
        return "";
    }
}

/** payment widget: payments or outstanding credits/debits JSON summaries. */
export class PaymentWidgetControl extends FieldWidgetComponent {
    static template = "webclient_next.PaymentWidgetControl";

    get data() { return this.value && typeof this.value === "object" && !Array.isArray(this.value) ? this.value : {}; }
    get rows() {
        const content = Array.isArray(this.data.content) ? this.data.content : [];
        return content.filter((row) => row && typeof row === "object").map((row, index) => ({
            key: String(row.id ?? row.move_id ?? row.account_payment_id ?? index),
            name: String(row.name || row.move_name || row.journal_name || "Payment"),
            date: typeof row.date === "string" ? row.date : "",
            amount: `${row.amount ?? row.amount_currency ?? 0} ${row.currency || this.data.currency || ""}`.trim(),
        }));
    }
    get title() { return String(this.data.title || this.field.label || "Payments"); }
}

/** actionable_errors: text every alert message without injecting server HTML. */
export class ActionableErrorsControl extends FieldWidgetComponent {
    static template = "webclient_next.ActionableErrorsControl";

    textOf(value) {
        if (value === false || value === null || value === undefined) return "";
        if (typeof value === "string") return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        if (typeof value === "object") {
            if (typeof value.message === "string") return value.message.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
            if (typeof value.text === "string") return value.text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        }
        return "";
    }
    get messages() {
        const value = this.value;
        if (Array.isArray(value)) return value.map((item) => this.textOf(item)).filter(Boolean);
        const text = this.textOf(value);
        return text ? [text] : [];
    }
}

export class BinaryControl extends FieldWidgetComponent {
    static template = "webclient_next.BinaryControl";

    setup() {
        super.setup();
        this.state = proxy({ uploading: false });
    }
    get isImage() {
        return ["image", "contact_image", "background_image", "attachment_image", "image_with_media_dialog", "image_url"].includes(this.widget);
    }
    get isImageUrl() { return this.widget === "image_url"; }
    get accepted() { return String(this.options.accepted_file_extensions || "").split(",").map((item) => item.trim()).filter(Boolean); }
    get acceptAttr() {
        if (this.isImageUrl) return "";
        if (this.accepted.length) return this.accepted.map((item) => (item.startsWith(".") ? item : `.${item}`)).join(",");
        return this.isImage ? "image/*" : "";
    }
    get imageResource() {
        const form = this.form;
        const env = this.props?.env || {};
        const model = typeof form?.model === "string" ? form.model : (typeof env.model === "string" ? env.model : "");
        let id;
        if (form && typeof form.recordId === "function") {
            try { id = form.recordId(); } catch { id = undefined; }
        }
        if (!Number.isSafeInteger(id)) {
            const candidate = form?.record?.values?.id ?? form?.record?.id ?? env.values?.id ?? env.resId;
            if (Number.isSafeInteger(candidate)) id = candidate;
        }
        const field = this.field?.name;
        if (!model || typeof field !== "string" || !Number.isSafeInteger(id) || id <= 0) return null;
        return { model, id, field };
    }
    get imageSrc() {
        if (!this.isImage) return "";
        const value = this.value;
        return value && typeof value === "object" && !Array.isArray(value)
            ? imageFieldSource(value, this.imageResource)
            : imageFieldSource(value);
    }
    get imageAlt() {
        const configured = typeof this.options.alt === "string" ? this.options.alt.trim() : "";
        return configured || this.field.label || this.field.name || "";
    }
    get previewClass() {
        const names = ["binary-image-preview", "field-image-preview"];
        const imgClass = typeof this.options.img_class === "string" ? this.options.img_class.trim() : "";
        if (imgClass) names.push(imgClass);
        return names.join(" ");
    }
    get previewStyle() {
        const size = Array.isArray(this.options.size) ? this.options.size : null;
        if (!size) return "";
        const parts = [];
        if (size[0]) parts.push(`width: ${Math.min(size[0], 1024)}px`);
        if (size[1]) parts.push(`height: ${Math.min(size[1], 1024)}px`);
        return parts.join("; ");
    }
    get placeholderText() {
        if (this.state.uploading) return "Uploading…";
        return this.imageSrc ? "" : "No image";
    }
    get urlValue() { return typeof this.value === "string" ? this.value : ""; }
    onFile(ev) {
        const input = ev && ev.target ? ev.target : null;
        const file = input && input.files && input.files[0] ? input.files[0] : null;
        if (!file) return;
        const name = String(file.name || "").toLowerCase();
        if (this.accepted.length) {
            const allowed = this.accepted.some((item) => {
                const ext = item.toLowerCase().startsWith(".") ? item.toLowerCase() : `.${item.toLowerCase()}`;
                return name.endsWith(ext);
            });
            if (!allowed) { this.setError("Unsupported image format."); input.value = ""; return; }
        }
        if (!/^image\//i.test(String(file.type || "")) && !this.accepted.length) {
            this.setError("Choose an image file."); input.value = ""; return;
        }
        if (typeof file.size === "number" && file.size > HTML_FIELD_LIMITS.uploadBytes) {
            this.setError("Image is too large."); input.value = ""; return;
        }
        if (typeof FileReader !== "function") {
            this.setError("Image upload is not available."); input.value = ""; return;
        }
        this.clearError();
        this.state.uploading = true;
        const settle = () => {
            this.state.uploading = false;
            try { input.value = ""; } catch { /* ignore */ }
        };
        const reader = new FileReader();
        reader.onerror = () => { settle(); this.setError("Could not read the image."); };
        reader.onload = () => {
            try {
                const data = imageDataFromDataUrl(typeof reader.result === "string" ? reader.result : "");
                if (!data) { settle(); this.setError("Choose a valid image up to 20 MB."); return; }
                settle();
                this.changeValue(data.base64);
            } catch {
                settle();
                this.setError("Could not read the image.");
            }
        };
        try { reader.readAsDataURL(file); }
        catch { settle(); this.setError("Could not read the image."); }
    }
    clearImage() {
        if (this.readonly) return;
        this.clearError();
        this.changeValue(false);
    }
    commitImageUrl(ev) {
        const raw = ev && ev.target ? String(ev.target.value ?? "").trim() : "";
        if (!raw) { this.clearError(); this.changeValue(false); return; }
        if (!imageFieldSource(raw)) { this.setError("Enter a valid image URL."); return; }
        this.clearError();
        this.changeValue(raw);
    }
    displayText() {
        const value = this.value;
        if (this.isImage) return value ? "Image" : "";
        if (!value) return "";
        if (typeof value === "string" && this.options.filename) return this.options.filename;
        if (typeof value === "object" && typeof value.filename === "string" && value.filename) return value.filename.slice(0, 128);
        return "Binary content";
    }
}

/** Inline x2many editor composed of table rows; each cell is a RecordField.
 *  Rows edit inline when the line has inline-editable list columns; otherwise
 *  (or through the row's Open form button) a line form dialog opens the
 *  comodel's form sub-view (x2many.ts one2manyField). */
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

// ---- layout blocks mirroring form-layout.ts semantics ----------------------------------
export const layoutNodeProps = {
    node: t.object(),
    form: t.object().optional(),
    presentation: t.object().optional(),
    parentGrid: t.boolean().optional(),
    columns: t.number().optional(),
};

export class LayoutBlockComponent extends Component {
    props = useProps(layoutNodeProps);

    setup() {
        this.components = this.props.form.components;
    }
    get node() { return this.props.node; }
    get form() { return this.props.form; }
    get presentation() { return this.props.presentation || {}; }
    blockProps(extra = {}) {
        return {
            node: this.node,
            form: this.form,
            presentation: this.presentation,
            parentGrid: Boolean(this.props.parentGrid),
            columns: this.props.columns || 2,
            ...extra,
        };
    }
}

export class LayoutChildren extends LayoutBlockComponent {
    static template = "webclient_next.LayoutChildren";
    props = useProps({
        ...layoutNodeProps,
        node: t.object().optional(),
        form: t.object(),
        nodes: t.array().optional(),
    });

    setup() {
        super.setup();
    }
    get sourceNodes() { return this.props.nodes || (this.props.node ? this.props.node.children || [] : []); }
    get visibleNodes() { return this.sourceNodes.filter((node) => this.form.nodeVisible(node)); }
    childProps(node) {
        return {
            node,
            form: this.form,
            presentation: this.presentation,
            parentGrid: Boolean(this.props.parentGrid),
            columns: this.props.columns || 2,
        };
    }
}

/** Settings root: top-level arch `<app>` nodes act as navigation tabs; the
 *  active app's children (blocks/settings) fill the content panel. */
export class SettingsLayout extends LayoutChildren {
    static template = "webclient_next.SettingsLayout";

    setup() {
        super.setup();
        const context = typeof this.props.form.context === "function" ? this.props.form.context() : null;
        const requested = context && typeof context.module === "string" ? context.module : "";
        this.state = proxy({ activeApp: requested });
    }
    get appEntries() { return settingsAppNav(this.visibleNodes); }
    get hasApps() { return this.appEntries.length > 0; }
    get otherNodes() { return this.visibleNodes.filter((node) => node.kind !== "app"); }
    get activeApp() { return settingsActiveApp(this.appEntries, this.state.activeApp); }
    get activeAppKey() { return this.activeApp ? this.activeApp.key : null; }
    get activeAppNode() {
        const key = this.activeAppKey;
        if (key === null || key === undefined) return null;
        return this.visibleNodes.find((node) => node.kind === "app" && node.key === key) || null;
    }
    get activeAppChildren() {
        const node = this.activeAppNode;
        if (!node) return [];
        return (node.children || []).filter((child) => this.props.form.nodeVisible(child));
    }
    selectApp(entry) {
        if (!entry) return;
        this.state.activeApp = entry.key;
    }
}

/** Dynamic node composition: mirrors renderFormLayout's node switch through a
 *  small component map, not a general Odoo form-compiler registry. */
export class LayoutBlock extends LayoutBlockComponent {
    static template = "webclient_next.LayoutBlock";

    get visible() {
        const node = this.props.node;
        if (!this.form.nodeVisible(node)) return false;
        if (node.kind === "title") return titleContent(node.children || []);
        if (node.kind === "aside") return asideContent(node.children || []);
        return true;
    }
    get rootApps() {
        const node = this.props.node;
        if (!node || node.kind !== "root") return [];
        return settingsAppNav((node.children || []).filter((child) => this.form.nodeVisible(child)));
    }
    get componentName() {
        switch (this.props.node.kind) {
            case "root": return this.rootApps.length ? "SettingsLayout" : "LayoutChildren";
            case "sheet": return "SheetBlock";
            case "header": return "HeaderBlock";
            case "footer": return "FooterBlock";
            case "group": return "GroupBlock";
            case "field": return "RecordField";
            case "notebook": return "NotebookBlock";
            case "page": return "PageBlock";
            case "title": return "TitleBlock";
            case "heading": return "HeadingBlock";
            case "aside": return "AsideBlock";
            case "separator": return "SeparatorBlock";
            case "button": return "ButtonControl";
            case "stat_button": return "ButtonControl";
            case "button_box": return "ButtonBoxBlock";
            case "chatter": return "ChatterSlot";
            case "ribbon": return "DisplayWidget";
            case "notification_alert": return "DisplayWidget";
            case "widget": return "WidgetBlock";
            case "app": return "AppBlock";
            case "block": return "SettingsBlock";
            case "setting": return "SettingBlock";
            case "container": return "ContainerBlock";
            case "text": return "TextBlock";
            default: return "GenericBlock";
        }
    }
    get component() { return this.components[this.componentName]; }
    get blockProps() {
        const node = this.props.node;
        const base = {
            node,
            form: this.form,
            presentation: this.presentation,
            parentGrid: Boolean(this.props.parentGrid),
            columns: this.props.columns || 2,
        };
        if (node.kind === "root") return { ...base, nodes: node.children || [] };
        if (node.kind === "field") {
            return {
                node,
                field: node.field,
                form: this.form,
                viewContext: this.props.presentation?.viewContext || "form",
            };
        }
        if (node.kind === "button" || node.kind === "stat_button") return base;
        return base;
    }
}

export class SheetBlock extends LayoutBlockComponent {
    static template = "webclient_next.SheetBlock";

    get children() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

export class PageBlock extends LayoutBlockComponent {
    static template = "webclient_next.PageBlock";

    get children() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

export class GenericBlock extends LayoutBlockComponent {
    static template = "webclient_next.GenericBlock";

    get children() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

/** Settings `<app>` block: logo/name header over the app's settings content. */
export class AppBlock extends LayoutBlockComponent {
    static template = "webclient_next.AppBlock";

    get appName() { return this.node.name || ""; }
    get label() { return this.node.label || ""; }
    get logo() { return this.node.logo || ""; }
    get children() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

/** Settings `<block>` section: titled block over its setting children. */
export class SettingsBlock extends LayoutBlockComponent {
    static template = "webclient_next.SettingsBlock";

    get blockName() { return this.node.name || ""; }
    get label() { return this.node.label || ""; }
    get children() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

/** Settings `<setting>` box: a boolean field sits in the left pane, its label,
 *  help text and remaining controls fill the right pane. */
export class SettingBlock extends LayoutBlockComponent {
    static template = "webclient_next.SettingBlock";

    get settingId() { return this.node.id || ""; }
    get label() { return this.node.label || ""; }
    get help() { return this.node.help || ""; }
    get title() { return this.node.title || ""; }
    get documentation() { return this.node.documentation || ""; }
    get showLabel() { return Boolean(this.node.showLabel) && Boolean(this.label); }
    get visibleChildren() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get leftChildren() {
        const key = this.node.fieldKey;
        if (!this.node.booleanField || !key) return [];
        return this.visibleChildren.filter((child) => child.key === key);
    }
    get contentChildren() {
        if (!this.node.booleanField) return this.visibleChildren;
        const key = this.node.fieldKey;
        return this.visibleChildren.filter((child) => child.key !== key);
    }
    childProps(node) { return this.blockProps({ node }); }
}

export class ContainerBlock extends LayoutBlockComponent {
    static template = "webclient_next.ContainerBlock";

    get inline() { return Boolean(this.node.inline); }
    get isLink() { return this.node.tag === "a" && typeof this.node.href === "string"; }
    get href() { return this.node.href || "#"; }
    get className() {
        const original = String(this.node.className || "").trim();
        const extra = this.inline ? "appweb-inline" : "appweb-container";
        return original ? `${original} ${extra}` : extra;
    }
    get style() { return this.node.style || undefined; }
    get role() { return this.node.role || (this.isLink && !this.node.role ? "link" : undefined); }
    get icon() { return this.node.icon || ""; }
    get title() { return this.node.title || ""; }
    get children() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

export class WidgetBlock extends LayoutBlockComponent {
    static template = "webclient_next.WidgetBlock";

    get widgetName() { return this.node.widget || (this.node.widgetInfo ? this.node.widgetInfo.name : "") || ""; }
    get children() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
    get widgetProps() {
        const widgetInfo = this.node.widgetInfo;
        const viewContext = this.props.presentation && typeof this.props.presentation.viewContext === "string"
            ? this.props.presentation.viewContext : "form";
        return {
            node: this.node,
            ...(widgetInfo ? { widgetInfo } : {}),
            form: this.form,
            viewContext,
        };
    }
}

export class GroupBlock extends LayoutBlockComponent {
    static template = "webclient_next.GroupBlock";

    get label() { return this.node.label || ""; }
    get visibleChildren() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get isEmpty() { return shouldOmitEmptyGroup((this.node.children || []).length, this.visibleChildren.length); }
    get columnCount() { return groupColumnCount(this.node.columns || 2); }
    get gridColumn() { return groupGridColumn(Boolean(this.props.parentGrid), this.props.columns || 2, this.node.colspan || 2); }
    get sectionClass() {
        const original = String(this.node.className || "").trim();
        return original ? `form-group ${original}` : "form-group";
    }
    get groupStyle() {
        const style = String(this.node.style || "").trim();
        const base = `grid-column: ${this.gridColumn};`;
        return style ? `${base} ${style}` : base;
    }
    get hasNestedGroups() { return (this.node.children || []).some((child) => child && child.kind === "group"); }
    get gridStyle() {
        const base = Number(this.columnCount) || 1;
        const columns = this.hasNestedGroups ? Math.max(2, base) : base;
        return `--form-columns: ${Math.max(1, Math.ceil(columns))};`;
    }
    get childrenProps() {
        return this.blockProps({
            nodes: this.visibleChildren,
            node: this.node,
            parentGrid: true,
            columns: (this.node.columns || 2) / 2,
        });
    }
}

export class SeparatorBlock extends LayoutBlockComponent {
    static template = "webclient_next.SeparatorBlock";
    get label() { return this.node.label || ""; }
}

export class HeadingBlock extends LayoutBlockComponent {
    static template = "webclient_next.HeadingBlock";

    get isH1() { return this.node.level === 1; }
    get children() { return (this.node.children || []).filter((node) => this.form.nodeVisible(node)); }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

export class TextBlock extends LayoutBlockComponent {
    static template = "webclient_next.TextBlock";
    get text() { return this.node.text || ""; }
}

export class TitleBlock extends LayoutBlockComponent {
    static template = "webclient_next.TitleBlock";

    get visibleChildren() { return (this.node.children || []).filter((child) => child.kind !== "field" || !child.field.invisible); }
    get profile() { return this.props.presentation?.profile; }
    get isProfile() { return Boolean(this.profile); }
    get profileInitial() { return this.profile?.initial || "U"; }
    get imageChild() {
        return this.visibleChildren.find((child) => child.kind === "field" && (child.widget === "image" || child.widget === "image_url"));
    }
    get restChildren() {
        const image = this.imageChild;
        return image ? this.visibleChildren.filter((child) => child !== image) : this.visibleChildren;
    }
    get hasHero() {
        if (!this.imageChild || this.isProfile) return false;
        return this.restChildren.some((child) => child.kind === "field" && !child.field.invisible);
    }
    get titleClass() {
        const names = ["form-title-block"];
        if (this.isProfile) names.push("form-title-profile");
        if (this.hasHero) names.push("form-title-hero");
        return names.join(" ");
    }
    rowIcon(child) {
        if (!child || child.kind !== "field" || child.field.invisible) return "";
        if (this.isProfile) return child.widget === "email" ? "mail" : child.widget === "phone" ? "phone" : "";
        return titleRowIcon(child, this.hasHero);
    }
    childBlockProps(child) {
        return { node: child, form: this.form, presentation: this.presentation };
    }
    get imageBlockProps() { return this.childBlockProps(this.imageChild); }
}

export class AsideBlock extends LayoutBlockComponent {
    static template = "webclient_next.AsideBlock";

    setup() {
        super.setup();
        const chosen = this.form.asideChoice ? this.form.asideChoice(this.node) : undefined;
        this.state = proxy({ collapsed: asideInitiallyCollapsed(chosen, this.fieldCount(this.node.children || [])) });
    }
    fieldCount(nodes) {
        let count = 0;
        for (const node of nodes || []) {
            if (node.kind === "field" && !node.field.invisible) count++;
            else if ((node.kind === "group" || node.kind === "separator") && node.children) count += this.fieldCount(node.children);
        }
        return count;
    }
    get contentVisible() { return asideContent(this.node.children || []); }
    get collapsed() { return this.state.collapsed; }
    get label() {
        const title = (this.node.children || []).find((child) => child.kind === "group" && child.label);
        return title ? title.label : "Details";
    }
    get toggleLabel() { return this.label; }
    get toggleClass() { return this.collapsed ? "form-aside-toggle is-collapsed" : "form-aside-toggle"; }
    get expanded() { return String(!this.collapsed); }
    get childrenProps() { return this.blockProps({ nodes: this.node.children || [], node: this.node }); }
    toggle() {
        this.state.collapsed = !this.state.collapsed;
        if (this.form.selectAside) this.form.selectAside(this.node, this.state.collapsed ? 0 : 1);
    }
}

export class NotebookBlock extends LayoutBlockComponent {
    static template = "webclient_next.NotebookBlock";

    setup() {
        super.setup();
        this.state = proxy({ overflowOpen: false });
    }
    get allPages() {
        const children = this.node.children || [];
        return children.map((page, index) => ({ page, index, key: page.key || page.name || String(index), label: page.label || "" }))
            .filter((entry) => entry.page.kind === "page" && !entry.page.hidden && this.form.nodeVisible(entry.page));
    }
    get selectedDeclared() {
        const remembered = this.form.pageChoice ? this.form.pageChoice(this.node) : undefined;
        return remembered === undefined ? 0 : remembered;
    }
    get currentEntry() {
        const entries = this.allPages;
        if (!entries.length) return null;
        const chosen = notebookShownPage(entries.findIndex((entry) => entry.index === this.selectedDeclared), entries.map((entry) => entry.index));
        if (chosen === undefined) return entries[0];
        return entries.find((entry) => entry.index === chosen) || entries[0];
    }
    get currentPage() { return this.currentEntry ? this.currentEntry.page : null; }
    get currentProps() { return { nodes: this.currentPage ? this.currentPage.children || [] : [], form: this.form, presentation: this.presentation }; }
    get tabs() {
        const entries = this.allPages;
        if (entries.length <= 2) return entries;
        const current = this.currentEntry;
        const kept = entries.slice(0, 2);
        if (current && !kept.some((entry) => entry.index === current.index)) kept.push(current);
        return kept;
    }
    get overflowEntries() {
        const tabs = this.tabs;
        return this.allPages.filter((entry) => !tabs.some((tab) => tab.index === entry.index));
    }
    get showOverflow() { return this.overflowEntries.length > 0; }
    get moreLabel() { return "More"; }
    isCurrent(entry) { return this.currentEntry && entry.index === this.currentEntry.index; }
    tabClass(entry) { return this.isCurrent(entry) ? "form-tab active" : "form-tab"; }
    select(entry) {
        if (!entry) return;
        this.state.overflowOpen = false;
        if (this.form.selectPage) this.form.selectPage(this.node, entry.index);
    }
    toggleOverflow() { this.state.overflowOpen = !this.state.overflowOpen; }
    onTabKeydown(ev, entry) {
        const entries = this.allPages;
        const position = entries.findIndex((candidate) => candidate.index === entry.index);
        if (position < 0) return;
        let next;
        if (ev.key === "Home") next = 0;
        else if (ev.key === "End") next = entries.length - 1;
        else if (ev.key === "ArrowRight") next = (position + 1) % entries.length;
        else if (ev.key === "ArrowLeft") next = (position + entries.length - 1) % entries.length;
        else return;
        ev.preventDefault?.();
        this.select(entries[next]);
    }
}

export class HeaderActions extends LayoutBlockComponent {
    static template = "webclient_next.HeaderActions";
    props = useProps({
        ...layoutNodeProps,
        node: t.object().optional(),
        form: t.object(),
        nodes: t.array(),
    });

    setup() { super.setup(); }
    get children() { return this.props.nodes.filter((node) => this.form.nodeVisible(node)); }
    get hasActions() { return this.children.length > 0; }
    get childrenProps() { return { nodes: this.children, form: this.form, presentation: this.presentation }; }
}

export class HeaderBlock extends LayoutBlockComponent {
    static template = "webclient_next.HeaderBlock";

    get children() { return (this.node.children || []).filter((child) => this.form.nodeVisible(child)); }
    get buttons() { return this.children.filter((child) => child.kind === "button" || child.kind === "stat_button"); }
    get rest() { return this.children.filter((child) => child.kind !== "button" && child.kind !== "stat_button"); }
    get hasActions() { return this.buttons.length > 0; }
    get actionsProps() { return this.blockProps({ nodes: this.buttons, node: this.node }); }
    get restProps() { return this.blockProps({ nodes: this.rest, node: this.node }); }
}

export class FooterBlock extends LayoutBlockComponent {
    static template = "webclient_next.FooterBlock";

    get children() {
        return (this.node.children || []).filter((child) => (child.kind === "button" || child.kind === "cancel_button" || child.kind === "button") && this.form.nodeVisible(child));
    }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

export class ButtonControl extends LayoutBlockComponent {
    static template = "webclient_next.ButtonControl";

    get label() {
        if (!this.node.label && this.node.special === "cancel") return "Discard";
        return this.node.label || this.node.name || "";
    }
    get isStat() { return this.node.kind === "stat_button" || this.node.stat === true; }
    get buttonClass() {
        const name = this.node.className || "";
        const names = [];
        const tokens = name.split(/\s+/).filter(Boolean);
        if (tokens.includes("btn")) names.push(name);
        else if (tokens.some((token) => token.startsWith("btn-"))) names.push("btn", name);
        else names.push("btn", name || "btn-secondary");
        if (this.isStat) names.push("form-stat-button");
        return names.join(" ");
    }
    get disabled() { return Boolean(this.form.saveDisabled && this.form.saveDisabled()); }
    get children() { return (this.node.children || []).filter((child) => this.form.nodeVisible(child)); }
    get childrenProps() { return { nodes: this.children, form: this.form, presentation: this.presentation }; }
    get statLabel() { return this.label; }
    click() {
        if (this.disabled) return;
        return this.form.onButton(this.node);
    }
}

export class ButtonBoxBlock extends LayoutBlockComponent {
    static template = "webclient_next.ButtonBoxBlock";

    get children() { return (this.node.children || []).filter((child) => this.form.nodeVisible(child)); }
    get hasButtons() { return this.children.length > 0; }
    get childrenProps() { return this.blockProps({ nodes: this.children, node: this.node }); }
}

// Odoo's mail chatter is a native OWL component mounted by mail's form
// compiler patch (`@mail/chatter/web/form_compiler`). This shell renders its
// own form layout, so it resolves the already-defined native Chatter module
// from Odoo's module loader when the mail addon is installed and falls back to
// the placeholder block otherwise. No static `@mail/...` import: the addon
// manifest does not depend on mail, and a missing module must not break forms.
const NATIVE_CHATTER_MODULE = "@mail/chatter/web_portal_project/chatter";
const NATIVE_CHATTER_PATCH_MODULE = "@mail/chatter/web/chatter_patch";

function resolveNativeChatter(env) {
    try {
        const services = env && env.services;
        if (!services || !services["mail.store"]) return null;
        const loader = globalThis.odoo && globalThis.odoo.loader;
        if (!loader || !loader.modules) return null;
        if (loader.jobs && loader.jobs.size && typeof loader.startModules === "function") {
            try { loader.startModules(); } catch { /* failed modules stay in loader.failed */ }
        }
        const chatterModule = loader.modules.get(NATIVE_CHATTER_MODULE);
        const patchModule = loader.modules.get(NATIVE_CHATTER_PATCH_MODULE);
        const Chatter = chatterModule && chatterModule.Chatter;
        if (typeof Chatter !== "function" || !patchModule) return null;
        let template = null;
        try { template = getTemplate("mail.Chatter"); } catch { template = null; }
        if (!template) return null;
        return Chatter;
    } catch {
        return null;
    }
}

export class ChatterSlot extends LayoutBlockComponent {
    static template = "webclient_next.ChatterSlot";

    setup() {
        super.setup();
        this.nativeChatter = resolveNativeChatter(this.env);
    }
    get enabled() { return Boolean(this.props.form.hasChatterHost ? this.props.form.hasChatterHost() : true); }
    get usesNativeChatter() { return Boolean(this.nativeChatter); }
    get chatterComponent() { return this.nativeChatter; }
    get threadId() {
        const id = typeof this.props.form.recordId === "function" ? this.props.form.recordId() : undefined;
        return Number.isSafeInteger(id) && id > 0 ? id : false;
    }
    get threadModel() {
        return typeof this.props.form.model === "string" ? this.props.form.model : "";
    }
    get hasActivities() {
        if (typeof this.props.form.hasActivities === "function") return Boolean(this.props.form.hasActivities());
        return Boolean(this.node.hasActivities);
    }
    get reloadOnPost() { return String(Boolean(this.node.reloadOnPost)); }
    get reloadOnAttachment() { return String(Boolean(this.node.reloadOnAttachment)); }
    get reloadOnActivity() { return String(Boolean(this.node.reloadOnActivity)); }
    get reloadOnFollower() { return String(Boolean(this.node.reloadOnFollower)); }
    get openAttachments() { return String(Boolean(this.node.openAttachments)); }
    get chatterProps() {
        const form = this.props.form;
        return {
            threadId: this.threadId,
            threadModel: this.threadModel,
            has_activities: this.hasActivities,
            hasAttachmentPreview: false,
            hasParentReloadOnActivityChanged: Boolean(this.node.reloadOnActivity),
            hasParentReloadOnAttachmentsChanged: Boolean(this.node.reloadOnAttachment),
            hasParentReloadOnFollowersUpdate: Boolean(this.node.reloadOnFollower),
            hasParentReloadOnMessagePosted: Boolean(this.node.reloadOnPost),
            isAttachmentBoxVisibleInitially: Boolean(this.node.openAttachments),
            isChatterAside: false,
            isInFormSheetBg: false,
            saveRecord: () => (typeof form.chatterSaveRecord === "function" ? form.chatterSaveRecord() : Promise.resolve(false)),
        };
    }
}

export class DisplayWidget extends LayoutBlockComponent {
    static template = "webclient_next.DisplayWidget";

    get isRibbon() { return this.node.kind === "ribbon"; }
    get hidden() { return Boolean(this.node.hidden); }
    get ribbonText() { return this.node.text || ""; }
    get ribbonBackground() { return this.node.background || ""; }
    get ribbonTitle() { return this.node.tooltip || ""; }
    get alertText() { return this.node.message || "Enable browser notifications to receive alerts."; }
}

// ---- view arch `<widget name="..."/>` components --------------------------------------
const WEEKDAY_KEYS = Object.freeze(["sun", "mon", "tue", "wed", "thu", "fri", "sat"]);
const WEEKDAY_LABELS = Object.freeze({ sun: "Sun", mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat" });
const SIGNATURE_DATA_PREFIX = "data:image/png;base64,";
const SIGNATURE_DATA_LIMIT = 2 * 1024 * 1024;
const VIEW_WIDGET_BUILTINS = Object.freeze({
    web_ribbon: "ViewWidgetRibbon",
    documentation_link: "ViewWidgetDocumentationLink",
    notification_alert: "ViewWidgetNotificationAlert",
    week_days: "ViewWidgetWeekDays",
    signature: "ViewWidgetSignature",
    attach_document: "ViewWidgetAttachDocument",
    res_config_edition: "ViewWidgetResConfigEdition",
    res_config_dev_tool: "ViewWidgetResConfigDevTool",
    res_config_invite_users: "ViewWidgetResConfigInviteUsers",
});

function truthyWidgetAttr(value) {
    if (value === true || value === 1) return true;
    return typeof value === "string" && ["1", "true", "yes", "highlight"].includes(value.trim().toLowerCase());
}

function serverVersionLabel() {
    try {
        const version = session && typeof session.server_version === "string" ? session.server_version.trim() : "";
        return /^[0-9A-Za-z._-]{1,24}$/.test(version) ? version : "20.0";
    } catch { return "20.0"; }
}

export const viewWidgetProps = {
    node: t.object().optional(),
    widgetInfo: t.object().optional(),
    form: t.object().optional(),
    host: t.object().optional(),
    readonly: t.boolean().optional(),
    viewContext: t.string().optional(),
};

/** One arch `<widget name="..."/>`: bounded registry/built-in lookup, props and error isolation. */
export class ViewWidget extends Component {
    static template = "webclient_next.ViewWidget";
    props = useProps(viewWidgetProps);

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.notification = useService("notification");
        this.error = signal(null);
        onError((error) => { this.error.set(error); });
        this.components = formComponents;
    }
    get form() { return this.props.form || null; }
    get viewContext() { return this.props.viewContext || "form"; }
    get info() {
        const raw = this.props.widgetInfo || (this.props.node ? this.props.node.widgetInfo : null);
        if (raw && typeof raw === "object") return viewWidgetInfo(raw);
        return viewWidgetInfo({ name: this.props.node ? this.props.node.widget || "" : "" });
    }
    get name() { return this.info.name; }
    formHost() {
        const form = this.form;
        if (!form) return null;
        const view = this;
        return {
            model: typeof form.model === "string" ? form.model : "",
            get values() { return form.record && form.record.values ? form.record.values : {}; },
            get fields() { return form.record && Array.isArray(form.record.fields) ? form.record.fields : []; },
            get readonly() { try { return Boolean(form.isReadonly && form.isReadonly()); } catch { return true; } },
            get mode() { try { return form.mode && typeof form.mode === "function" ? form.mode() : (form.isReadonly && form.isReadonly() ? "read" : "edit"); } catch { return "read"; } },
            onRecordEvent: (listener) => (form && typeof form.subscribeRecordEvent === "function" ? form.subscribeRecordEvent(listener) : () => {}),
            recordId: () => {
                try {
                    const id = form.record ? form.record.id : undefined;
                    return Number.isSafeInteger(id) ? id : undefined;
                } catch { return undefined; }
            },
            context: () => { try { return typeof form.context === "function" ? form.context() : {}; } catch { return {}; } },
            scope: () => { try { return typeof form.evalScope === "function" ? form.evalScope() : {}; } catch { return {}; } },
            editField: (name, value) => (typeof form.editField === "function" ? form.editField(name, value) : undefined),
            save: () => (typeof form.save === "function" ? form.save() : undefined),
            reload: () => (typeof form.reload === "function" ? form.reload() : undefined),
            openRecord: (model, id) => (typeof form.openRecord === "function" ? form.openRecord(model, id) : undefined),
            orm: view.orm,
            action: view.action,
            notification: view.notification,
            info: view.info,
            node: view.props.node || null,
        };
    }
    get widgetHost() { return this.props.host || this.formHost(); }
    values() {
        try {
            const host = this.widgetHost;
            const values = host ? host.values : null;
            return values && typeof values === "object" && !Array.isArray(values) ? values : {};
        } catch { return {}; }
    }
    fieldsList() {
        try {
            const host = this.widgetHost;
            return host && Array.isArray(host.fields) ? host.fields : [];
        } catch { return []; }
    }
    scope() {
        try {
            const host = this.widgetHost;
            const scope = host && typeof host.scope === "function" ? host.scope() : {};
            return scope && typeof scope === "object" ? scope : {};
        } catch { return {}; }
    }
    get readonly() {
        if (this.props.readonly === true) return true;
        if (this.props.node && this.props.node.readonly === true) return true;
        try { return Boolean(this.widgetHost && this.widgetHost.readonly); } catch { return true; }
    }
    get hidden() {
        const node = this.props.node;
        if (!node) return false;
        try { return !widgetNodeVisible(node, this.fieldsList(), this.values(), this.scope()); } catch { return false; }
    }
    get builtinName() { return VIEW_WIDGET_BUILTINS[this.name] || ""; }
    get builtinComponent() {
        const key = this.builtinName;
        return key ? this.components[key] || null : null;
    }
    get nativeEntry() {
        if (this.builtinName || !this.name) return null;
        try {
            const category = registry.category("view_widgets");
            if (!category || typeof category.contains !== "function" || typeof category.get !== "function") return null;
            if (!category.contains(this.name)) return null;
            const value = category.get(this.name);
            if (typeof value === "function") return { component: value };
            if (value && typeof value === "object" && typeof value.component === "function") return value;
            return null;
        } catch { return null; }
    }
    get nativeComponent() { return this.nativeEntry ? this.nativeEntry.component : null; }
    get classNames() {
        const extra = this.nativeEntry ? viewWidgetEntryClasses(this.nativeEntry) : [];
        return `${viewWidgetClassNames(this.info, extra)} appweb-widget`;
    }
    get failure() { return Boolean(this.error()); }
    get childProps() {
        return {
            info: this.info,
            node: this.props.node || null,
            host: this.widgetHost,
            readonly: this.readonly,
            viewContext: this.viewContext,
        };
    }
    get fallbackProps() { return { name: this.name, viewContext: this.viewContext }; }
    editField(name, value) {
        const host = this.widgetHost;
        return host && typeof host.editField === "function" ? host.editField(name, value) : undefined;
    }
    save() {
        const host = this.widgetHost;
        return host && typeof host.save === "function" ? host.save() : undefined;
    }
    reloadRecord() {
        const host = this.widgetHost;
        return host && typeof host.reload === "function" ? host.reload() : undefined;
    }
    recordFieldMap() {
        const map = {};
        for (const field of this.fieldsList()) {
            if (!field || typeof field.name !== "string" || !field.name) continue;
            map[field.name] = {
                ...field,
                type: field.kind || field.type || "char",
                string: field.label || field.string || field.name,
            };
        }
        return map;
    }
    /** Bounded Odoo-like Record adapter handed to native `view_widgets` components. */
    nativeRecord() {
        const view = this;
        const host = this.widgetHost;
        const context = (() => { try { return host && typeof host.context === "function" ? host.context() : {}; } catch { return {}; } })();
        const scope = view.scope();
        return {
            get data() { return view.values(); },
            get fields() { return view.recordFieldMap(); },
            get resModel() { return host && typeof host.model === "string" ? host.model : ""; },
            get resId() { try { return host && typeof host.recordId === "function" ? host.recordId() : undefined; } catch { return undefined; } },
            get resIds() { const id = this.resId; return Number.isSafeInteger(id) ? [id] : []; },
            get model() {
                return {
                    root: { load: () => view.reloadRecord() },
                    notify: () => undefined,
                };
            },
            get isInEdition() { return !view.readonly; },
            get isNew() { return this.resId === undefined; },
            context,
            evalContextWithVirtualIds: scope,
            async update(changes) {
                if (!changes || typeof changes !== "object" || Array.isArray(changes)) return;
                for (const [name, value] of Object.entries(changes).slice(0, 32)) await view.editField(name, value);
            },
            async save() { return view.save(); },
            async load() { return view.reloadRecord(); },
        };
    }
    get nativeProps() {
        const entry = this.nativeEntry;
        const info = this.info;
        const widgetInfo = {
            name: info.name,
            widget: entry,
            attrs: { ...info.attrs },
            options: { ...info.options },
        };
        const extracted = viewWidgetEntryExtractProps(entry, widgetInfo, this.readonly);
        return { record: this.nativeRecord(), readonly: this.readonly, ...extracted };
    }
}

export class ViewWidgetFallback extends Component {
    static template = "webclient_next.ViewWidgetFallback";
    props = useProps({ name: t.string().optional(), viewContext: t.string().optional() });
}

export class ViewWidgetRibbon extends Component {
    static template = "webclient_next.ViewWidgetRibbon";
    props = useProps({ info: t.object() });
    get ribbon() { return viewWidgetRibbon(this.props.info); }
}

export class ViewWidgetDocumentationLink extends Component {
    static template = "webclient_next.ViewWidgetDocumentationLink";
    props = useProps({ info: t.object() });
    get attrs() { return this.props.info && this.props.info.attrs ? this.props.info.attrs : {}; }
    get url() { return documentationLinkUrl(this.attrs.path || "", serverVersionLabel()); }
    get label() {
        const raw = this.attrs.label ?? this.attrs.string;
        return typeof raw === "string" ? raw.slice(0, 256) : "";
    }
    get icon() {
        const raw = this.attrs.icon;
        return typeof raw === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : "";
    }
    get linkClass() {
        const tokens = [
            "o_doc_link", "d-inline",
            ...viewWidgetClassTokens(this.attrs.class || ""),
            ...viewWidgetClassTokens(this.attrs.icon_class || "", 4),
        ];
        return [...new Set(tokens)].join(" ");
    }
    get iconClass() {
        return ["oi", "pe-1", ...viewWidgetClassTokens(this.attrs.icon_class || "", 4)].join(" ");
    }
}

export class ViewWidgetNotificationAlert extends Component {
    static template = "webclient_next.ViewWidgetNotificationAlert";
    props = useProps({ host: t.object().optional() });
    setup() { this.state = proxy({ help: false }); }
    get blocked() {
        try { return typeof Notification !== "undefined" && Notification.permission === "denied"; } catch { return false; }
    }
    toggleHelp() { this.state.help = !this.state.help; }
}

export class ViewWidgetWeekDays extends Component {
    static template = "webclient_next.ViewWidgetWeekDays";
    props = useProps({ host: t.object(), readonly: t.boolean().optional() });
    get days() { return WEEKDAY_KEYS; }
    dayLabel(day) {
        const fields = this.props.host && Array.isArray(this.props.host.fields) ? this.props.host.fields : [];
        const field = fields.find((item) => item && item.name === day);
        const label = field && (field.label || field.string);
        return typeof label === "string" && label ? label.slice(0, 32) : WEEKDAY_LABELS[day];
    }
    checked(day) {
        const values = this.props.host && this.props.host.values ? this.props.host.values : {};
        const value = values[day];
        return value === true || value === 1 || value === "1" || value === "true";
    }
    toggle(day, ev) {
        if (this.props.readonly || (this.props.host && this.props.host.readonly)) return;
        const input = ev && ev.target;
        const host = this.props.host;
        if (host && typeof host.editField === "function") host.editField(day, Boolean(input && input.checked));
    }
}

export class ViewWidgetSignature extends Component {
    static template = "webclient_next.ViewWidgetSignature";
    props = useProps({ info: t.object(), host: t.object(), readonly: t.boolean().optional() });
    canvasRef = signal.ref();

    setup() {
        this.state = proxy({ open: false, error: "", saving: false });
        this.drawing = false;
        this.dirty = false;
        this.lastX = 0;
        this.lastY = 0;
    }
    get attrs() { return this.props.info && this.props.info.attrs ? this.props.info.attrs : {}; }
    get label() {
        const raw = this.attrs.string;
        return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 64) : "Sign";
    }
    get highlight() { return truthyWidgetAttr(this.attrs.highlight); }
    get readonly() { return Boolean(this.props.readonly); }
    get signatureField() {
        const raw = this.attrs.signature_field;
        return typeof raw === "string" && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(raw) ? raw : "signature";
    }
    open() {
        if (this.readonly) return;
        this.state.error = "";
        this.state.open = true;
        this.drawing = false;
        this.dirty = false;
    }
    close() {
        if (this.state.saving) return;
        this.drawing = false;
        this.state.open = false;
    }
    canvasOf(target) {
        if (!target || typeof target.getContext !== "function") return null;
        let ctx = null;
        try { ctx = target.getContext("2d"); } catch { return null; }
        if (!ctx) return null;
        try {
            ctx.lineWidth = 2.4;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.strokeStyle = "#1f2937";
        } catch { /* styling is optional */ }
        return { canvas: target, ctx };
    }
    canvasPoint(canvas, ev) {
        let rect = null;
        try { rect = typeof canvas.getBoundingClientRect === "function" ? canvas.getBoundingClientRect() : null; } catch { rect = null; }
        const cssWidth = rect && rect.width > 0 ? rect.width : Number(canvas.width) || 1;
        const cssHeight = rect && rect.height > 0 ? rect.height : Number(canvas.height) || 1;
        const left = rect ? rect.left : 0;
        const top = rect ? rect.top : 0;
        const clientX = ev && Number.isFinite(ev.clientX) ? ev.clientX : 0;
        const clientY = ev && Number.isFinite(ev.clientY) ? ev.clientY : 0;
        return {
            x: (clientX - left) * ((Number(canvas.width) || cssWidth) / cssWidth),
            y: (clientY - top) * ((Number(canvas.height) || cssHeight) / cssHeight),
        };
    }
    start(ev) {
        if (this.readonly) return;
        const target = ev && ev.target;
        const hit = this.canvasOf(target);
        if (!hit) { this.state.error = "Signature drawing is not available."; return; }
        try { ev.preventDefault(); } catch { /* default action is optional */ }
        try { if (typeof target.setPointerCapture === "function") target.setPointerCapture(ev.pointerId); } catch { /* capture is optional */ }
        const point = this.canvasPoint(target, ev);
        this.drawing = true;
        this.lastX = point.x;
        this.lastY = point.y;
        try {
            hit.ctx.beginPath();
            hit.ctx.moveTo(point.x, point.y);
            hit.ctx.lineTo(point.x + 0.01, point.y + 0.01);
            hit.ctx.stroke();
        } catch { /* drawing failure is reported on confirm */ }
        this.dirty = true;
    }
    move(ev) {
        if (!this.drawing) return;
        const target = ev && ev.target;
        const hit = this.canvasOf(target);
        if (!hit) return;
        try { ev.preventDefault(); } catch { /* default action is optional */ }
        const point = this.canvasPoint(target, ev);
        try {
            hit.ctx.beginPath();
            hit.ctx.moveTo(this.lastX, this.lastY);
            hit.ctx.lineTo(point.x, point.y);
            hit.ctx.stroke();
        } catch { /* drawing failure is reported on confirm */ }
        this.lastX = point.x;
        this.lastY = point.y;
        this.dirty = true;
    }
    end(ev) {
        if (!this.drawing) return;
        this.drawing = false;
        try {
            const target = ev && ev.target;
            if (target && typeof target.releasePointerCapture === "function") target.releasePointerCapture(ev.pointerId);
        } catch { /* capture is optional */ }
    }
    clear() {
        const canvas = this.canvasRef();
        if (!canvas) return;
        try {
            const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
            if (ctx) ctx.clearRect(0, 0, Number(canvas.width) || 0, Number(canvas.height) || 0);
        } catch { /* clearing is best effort */ }
        this.dirty = false;
        this.state.error = "";
    }
    async confirm() {
        if (this.state.saving) return;
        this.state.error = "";
        const canvas = this.canvasRef();
        if (!canvas || typeof canvas.toDataURL !== "function") {
            this.state.error = "Signature drawing is not available.";
            return;
        }
        if (!this.dirty) {
            this.state.error = "Please sign before validating.";
            return;
        }
        let dataUrl = "";
        try { dataUrl = String(canvas.toDataURL("image/png")); } catch { this.state.error = "Could not read the signature."; return; }
        if (!dataUrl.startsWith(SIGNATURE_DATA_PREFIX) || dataUrl.length > SIGNATURE_DATA_LIMIT) {
            this.state.error = "The signature is too large.";
            return;
        }
        const base64 = dataUrl.slice(SIGNATURE_DATA_PREFIX.length);
        if (!/^[A-Za-z0-9+/=]+$/.test(base64)) {
            this.state.error = "Could not read the signature.";
            return;
        }
        const host = this.props.host || {};
        this.state.saving = true;
        try {
            let id = typeof host.recordId === "function" ? host.recordId() : undefined;
            if (!Number.isSafeInteger(id)) {
                if (typeof host.save === "function") await host.save();
                id = typeof host.recordId === "function" ? host.recordId() : undefined;
                if (!Number.isSafeInteger(id)) {
                    this.state.error = "Save the record before signing.";
                    return;
                }
            }
            await host.orm.call(host.model, "write", [[id], { [this.signatureField]: base64 }], { context: typeof host.context === "function" ? host.context() : {} });
            this.state.open = false;
            if (typeof host.reload === "function") await host.reload();
        } catch (error) {
            this.state.error = String((error && error.message) || error || "Could not save the signature.").slice(0, 240);
        } finally {
            this.state.saving = false;
        }
    }
}

export class ViewWidgetAttachDocument extends Component {
    static template = "webclient_next.ViewWidgetAttachDocument";
    props = useProps({ info: t.object(), host: t.object(), readonly: t.boolean().optional() });
    fileInputRef = signal.ref();

    setup() { this.state = proxy({ uploading: false, error: "" }); }
    get attrs() { return this.props.info && this.props.info.attrs ? this.props.info.attrs : {}; }
    get options() { return this.props.info && this.props.info.options ? this.props.info.options : {}; }
    get label() {
        const raw = this.attrs.string;
        return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 64) : "Attach";
    }
    get highlight() { return truthyWidgetAttr(this.attrs.highlight); }
    get accepted() {
        const raw = this.options.accepted_file_extensions ?? this.attrs.accepted_file_extensions;
        if (typeof raw !== "string") return "";
        const tokens = raw.split(",")
            .map((item) => item.trim())
            .filter((item) => /^\.[A-Za-z0-9]{1,12}$/.test(item) || /^[A-Za-z0-9*]+\/[A-Za-z0-9.+-]+$/.test(item));
        return tokens.slice(0, 16).join(",");
    }
    get actionName() {
        const raw = this.attrs.action;
        return typeof raw === "string" && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(raw) ? raw : "";
    }
    async triggerUpload() {
        if (this.props.readonly || this.state.uploading) return;
        this.state.error = "";
        const host = this.props.host || {};
        try {
            if (typeof host.save === "function") await host.save();
            const id = typeof host.recordId === "function" ? host.recordId() : undefined;
            if (!Number.isSafeInteger(id) || id <= 0) {
                this.state.error = "Save the record before attaching a document.";
                return;
            }
            const input = this.fileInputRef();
            if (!input || typeof input.click !== "function") {
                this.state.error = "File upload is not available.";
                return;
            }
            input.click();
        } catch (error) {
            this.state.error = String((error && error.message) || error || "The document could not be uploaded.").slice(0, 240);
        }
    }
    async onFiles(ev) {
        const input = ev && ev.target;
        const files = input && input.files ? Array.from(input.files).slice(0, 16) : [];
        if (!files.length) return;
        this.state.error = "";
        const host = this.props.host || {};
        const id = typeof host.recordId === "function" ? host.recordId() : undefined;
        if (!Number.isSafeInteger(id) || id <= 0) {
            this.state.error = "Save the record before attaching a document.";
            if (input) { try { input.value = ""; } catch { /* ignore */ } }
            return;
        }
        for (const file of files) {
            if (file && typeof file.size === "number" && file.size > HTML_FIELD_LIMITS.uploadBytes) {
                this.state.error = "The file is too large.";
                if (input) { try { input.value = ""; } catch { /* ignore */ } }
                return;
            }
        }
        this.state.uploading = true;
        try {
            const form = new FormData();
            let csrf = "";
            try { if (typeof odoo !== "undefined" && odoo && typeof odoo.csrf_token === "string") csrf = odoo.csrf_token; } catch { csrf = ""; }
            form.append("csrf_token", csrf);
            form.append("model", String(host.model || ""));
            form.append("id", String(id));
            for (const file of files) form.append("ufile", file, file && file.name ? file.name : "file");
            const response = await fetch("/web/binary/upload_attachment", { method: "POST", body: form, credentials: "same-origin" });
            const text = await response.text();
            const parsed = parseUploadAttachments(text);
            if (!response.ok || parsed.errors.length || !parsed.ids.length) {
                this.state.error = parsed.errors[0] || "The document could not be uploaded.";
                return;
            }
            if (this.actionName && host.orm) {
                await host.orm.call(host.model, this.actionName, [[id]], { attachment_ids: parsed.ids });
                if (typeof host.reload === "function") await host.reload();
            }
        } catch (error) {
            this.state.error = String((error && error.message) || error || "The document could not be uploaded.").slice(0, 240);
        } finally {
            this.state.uploading = false;
            if (input) { try { input.value = ""; } catch { /* ignore */ } }
        }
    }
}

export class ViewWidgetResConfigEdition extends Component {
    static template = "webclient_next.ViewWidgetResConfigEdition";
    props = useProps({ info: t.object().optional(), host: t.object().optional() });
    get version() { return serverVersionLabel(); }
}

export class ViewWidgetResConfigDevTool extends Component {
    static template = "webclient_next.ViewWidgetResConfigDevTool";
    props = useProps({ info: t.object().optional(), host: t.object().optional() });
    get debugMode() {
        try {
            if (typeof window === "undefined" || !window.location) return "";
            return new URLSearchParams(window.location.search).get("debug") || "";
        } catch { return ""; }
    }
    get active() { const value = this.debugMode; return Boolean(value) && value !== "0"; }
    isActive(mode) {
        const value = this.debugMode;
        if (!value || value === "0") return false;
        if (mode === undefined) return true;
        return value.split(",").includes(String(mode));
    }
    activate(value) {
        try {
            if (typeof window === "undefined" || !window.location) return;
            const url = new URL(window.location.href);
            if (!value || value === 0 || value === "0") url.searchParams.delete("debug");
            else url.searchParams.set("debug", "1");
            window.location.assign(url.toString());
        } catch { /* navigation is optional outside a browser */ }
    }
    loadDemo() {
        const action = this.props.host && this.props.host.action;
        if (action && typeof action.doAction === "function") return action.doAction("base.demo_force_install_action");
        return undefined;
    }
}

const INVITE_EMAIL_LIMIT = 64;
function validInviteEmail(email) {
    return typeof email === "string" && email.length <= 254 && /^[^\s@,;]+@[^\s@,;]+\.[A-Za-z]{2,63}$/.test(email);
}

export class ViewWidgetResConfigInviteUsers extends Component {
    static template = "webclient_next.ViewWidgetResConfigInviteUsers";
    props = useProps({ info: t.object().optional(), host: t.object().optional() });

    setup() {
        this.state = proxy({ emails: "", status: "idle", error: "", pending: [], pendingCount: 0, actionPending: null });
        onWillStart(() => this.loadInvite());
    }
    async loadInvite(cache = true) {
        try {
            const data = await rpc("/base_setup/data", {}, { cache });
            const raw = data && Array.isArray(data.pending_users) ? data.pending_users : [];
            this.state.pending = raw
                .filter((entry) => Array.isArray(entry) && entry.length >= 2)
                .slice(0, 20)
                .map((entry) => [entry[0], String(entry[1] ?? "").slice(0, 128)]);
            const count = data && Number.isSafeInteger(data.pending_count) && data.pending_count >= 0 ? data.pending_count : this.state.pending.length;
            this.state.pendingCount = count;
            this.state.actionPending = data && data.action_pending_users && typeof data.action_pending_users === "object" ? data.action_pending_users : null;
        } catch { /* pending invitations are optional */ }
    }
    get emails() {
        const seen = new Set();
        const out = [];
        for (const raw of String(this.state.emails || "").split(/[ ,;\n]+/)) {
            const email = raw.trim();
            if (!email || seen.has(email)) continue;
            seen.add(email);
            out.push(email.slice(0, 254));
            if (out.length >= INVITE_EMAIL_LIMIT) break;
        }
        return out;
    }
    get buttonLabel() { return this.state.status === "inviting" ? "Inviting..." : "Invite"; }
    get pendingMore() { return Math.max(0, this.state.pendingCount - this.state.pending.length); }
    onInput(ev) { this.state.emails = String(ev && ev.target ? ev.target.value ?? "" : "").slice(0, 4096); }
    onKeydown(ev) {
        const key = ev && ev.key;
        if (key !== "Enter" && key !== "Tab" && key !== ",") return;
        if (key === "Tab" && !this.emails.length) return;
        try { ev.preventDefault(); } catch { /* default action is optional */ }
        this.sendInvite();
    }
    async sendInvite() {
        if (this.state.status !== "idle") return;
        this.state.error = "";
        const emails = this.emails;
        if (!emails.length) { this.state.error = "Empty email address"; return; }
        const invalid = emails.filter((email) => !validInviteEmail(email));
        if (invalid.length) {
            this.state.error = invalid.length === 1
                ? `Invalid email address: ${invalid[0]}`
                : `Invalid email addresses: ${invalid.slice(0, 5).join(", ")}`;
            return;
        }
        this.state.status = "inviting";
        try {
            const host = this.props.host || {};
            const pendingEmails = new Set(this.state.pending.map((entry) => entry[1]));
            const remaining = emails.filter((email) => !pendingEmails.has(email));
            if (remaining.length && host.orm) {
                await host.orm.call("res.users", "web_create_users", [remaining]);
                await this.loadInvite(false);
            }
        } catch (error) {
            const message = String((error && error.message) || error || "Could not invite users.").slice(0, 240);
            this.state.error = message;
            try { if (this.props.host && this.props.host.notification) this.props.host.notification.add(message, { type: "danger" }); } catch { /* notification is optional */ }
        } finally {
            this.state.emails = "";
            this.state.status = "idle";
        }
    }
    openPending(user) {
        const action = this.state.actionPending;
        const service = this.props.host && this.props.host.action;
        if (!action || !service || typeof service.doAction !== "function") return undefined;
        const payload = { ...action };
        if (Array.isArray(user)) payload.res_id = user[0];
        return service.doAction(payload);
    }
    openMore() { return this.openPending(null); }
}

export class FormLayout extends Component {
    static template = "webclient_next.FormLayout";
    props = useProps({ nodes: t.array(), form: t.object(), presentation: t.object().optional() });

    setup() {
        this.components = this.props.form.components;
    }
    get presentation() { return this.props.presentation || {}; }
    get visibleNodes() { return this.props.nodes.filter((node) => this.props.form.nodeVisible(node)); }
    childProps(node) {
        return { node, form: this.props.form, presentation: this.presentation, parentGrid: false, columns: 2 };
    }
}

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
    /** Odoo `fields` registry component for this field node (prefix lookup). */
    get nativeComponent() {
        const field = this.field;
        if (!field) return null;
        if (!nativeFieldRecordCompatible(this.form)) return null;
        const keys = fieldRegistryKeys(field.kind || "", field.widget || "", this.viewContext, this.jsClass);
        const hit = admitFieldComponent(registry.category("fields"), keys);
        return hit ? hit.Component : null;
    }
    /** Props given to a native field component (K15: Odoo standardFieldProps
     *  adapter plus the WebClient Next form environment compatibility keys). */
    nativeProps() {
        const standard = standardFieldProps(this.form, this.field?.name || "", {
            readonly: this.isReadonly(),
            id: this.field?.id || "",
        }) || {};
        const extracted = fieldExtractProps(this.nativeComponent, standard);
        return {
            ...standard,
            ...extracted,
            field: this.field,
            form: this.form,
            value: this.rawValue(),
            readonly: this.isReadonly(),
            env: this.environment(),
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
 *  RecordForm lifecycle and composes toolbar, alerts and the layout blocks. */
export class RecordForm extends Component {
    static template = "webclient_next.RecordForm";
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
    RecordForm,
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
registry.category("actions").add("webclient_next.form", RecordForm);
