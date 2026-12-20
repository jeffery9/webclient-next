/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Shared field-control kernel extracted from web_view_form.js. This module owns the
// WebClient Next Registry, field widget resolution, WidgetEnvironment, the
// FieldShell/WidgetHost primitives, the ORM adapter and every field control
// (scalar, boolean, numeric, selection, relation, statusbar, binary, x2many
// inline). It is consumed by both web_view_form.js (form/record lifecycle) and
// web_views.js (list/card cells and kanban cards), removing the former
// views -> form dependency inversion. Pure decisions stay in the *_pure.js
// modules. No WCR, evidence grade or maturity is changed by this refactor.
import { Component, markup, onMounted, onWillUnmount, proxy, t, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useRegistry } from "@web/core/registry_hook";
import { rpc } from "@web/core/network/rpc";
import { useService } from "@web/core/utils/hooks";
import { isArchiveNode, extractArchive, includeArchive } from "./web_pure.js";
import {
    ClientError, RecordState, badgeTones, codeFieldMode, displayValue,
    HTML_FIELD_LIMITS, imageDataFromDataUrl, imageFieldSource, fieldKind,
    fieldRequestedWidget, formatEditorValue, formatNumeric, fractionFromPercent,
    lineList, parseEditorValue, parseNumeric, percentFromFraction,
    resolveFieldWidgetEntry, safeLink, sanitizeHtmlField, specification,
    validateMonetaryAmount,
} from "./web_forms_pure.js";
import { admitFormatters, formatWithFormatter, ownWidgetProps } from "./web_extensions_pure.js";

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

export function errorText(error) {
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

export function defineFieldWidget(key, kinds, component, extra = {}) {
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
