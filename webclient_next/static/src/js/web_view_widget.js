/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Arch `<widget name="..."/>` host and its bounded built-in widget set,
// extracted from web_view_form.js. Owns the view-widget registry lookup,
// props/visibility resolution, error isolation and the eleven built-in
// widgets (ribbon, documentation link, notification, week days, signature,
// attachments, res-config editions/dev tools/invite users). Pure decisions
// stay in web_forms_pure.js / web_extensions_pure.js. No WCR, evidence grade
// or maturity is changed by this refactor.
import { viewWidgetEntryClasses, viewWidgetEntryExtractProps } from "./web_extensions_pure.js";
import { HTML_FIELD_LIMITS, documentationLinkUrl, parseUploadAttachments, viewWidgetClassNames, viewWidgetClassTokens, viewWidgetInfo, viewWidgetRibbon, widgetNodeVisible } from "./web_forms_pure.js";
import { Component, onError, onWillStart, proxy, signal, t, useProps } from "@odoo/owl";
import { rpc } from "@web/core/network/rpc";
import { registry } from "@web/core/registry";
import { user } from "@web/core/user";
import { useService } from "@web/core/utils/hooks";
import { session } from "@web/session";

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
        this.components = viewWidgetComponents;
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


// Built-in arch widget table. ViewWidget only resolves names from
// VIEW_WIDGET_BUILTINS (plus the fallback); keeping this table local removes
// the former ViewWidget -> formComponents -> ViewWidget cycle. The form layer
// still registers these classes in formComponents by importing them from here.
export const viewWidgetComponents = Object.freeze({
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
});

