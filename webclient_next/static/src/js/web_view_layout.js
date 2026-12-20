/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Form layout blocks mirroring form-layout.ts semantics, extracted from
// web_view_form.js. Owns the LayoutBlock kind->component dispatch, root/sheet/
// group/notebook/page/title/aside/header/footer/button containers, the
// settings-specific layouts (SettingsLayout/SettingsBlock/SettingBlock),
// chatter slot, display widget and FormLayout. Field nodes resolve at runtime
// to "RecordField" via this.components, so no code-level dependency on the
// record-form layer exists here. Pure decisions stay in web_forms_pure.js.
// No WCR, evidence grade or maturity is changed by this refactor.
import { asideContent, asideInitiallyCollapsed, groupColumnCount, groupGridColumn, notebookShownPage, settingsActiveApp, settingsAppNav, shouldOmitEmptyGroup, titleContent, titleRowIcon } from "./web_forms_pure.js";
import { Component, proxy, t, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { getTemplate } from "@web/core/templates";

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
