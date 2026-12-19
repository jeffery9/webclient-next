/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// OWL 3 restoration of the WebClient Next webclient client app and client bootstrap.
// Sources (read-only, current HEAD):
//   addons/web/static/src/client/index.ts, app.ts (shell: header, navigation,
//   home app launcher, company switcher, user menu, systray), portal-shell.ts,
//   status-page.ts, login.ts, login-return.ts, product-name.ts, mount-point.ts,
//   company-selector.ts, reorder-apps.ts, navbar-overflow.ts, theme.ts,
//   systray.ts and actions.ts.
//
// Components compose the way the WebClient Next client does:
// - `boot()` is the page bootstrap: mount point preparation, bounded JSON
//   admission, colour scheme, login / portal / internal branch selection and
//   the boot-failure boundary.
// - `StatusPage` replaces the host on a boot failure or an expired session.
// - `LoginPage` carries the sign-in form, password reveal, Caps Lock hint and
//   the external identity-provider submit flow.
// - `PortalApp` is the portal user's shell: listed client-action tabs, the
//   `app_load_web_client_action` call, action-result admission and session
//   expiry back to the portal sign-in address.
// - `App` (`webclient_next.app` client action) is the internal shell:
//   `loadNavigation` through `app_load_web_menus`, the optional saved home
//   order, route history (`entryRoute`/`entryIndex`), `HomeLauncher`,
//   `NavigationBar`/`NavDropdown`, `CompanySwitcher`, `UserMenu`, `Systray`
//   and `Breadcrumbs`. The router, action stack and controller/view
//   container are the replacement's own (web_pure.js / web_action_manager.js);
//   Odoo's web layer stays underneath as mountComponent, services, orm,
//   registry, rpc, browser and the View wrapper.
// - `web_app.xml` holds one template per component; pure decisions stay in
//   web_client_pure.js so they replay offline.
//
// OWL 3 native primitives: proxy state, useProps, hooks, t-component,
// t-set-slot / t-slot, t-foreach + t-key. No imperative DOM building.
import { Component, onMounted, onWillDestroy, onWillStart, proxy, t, useProps } from "@odoo/owl";
import { mountComponent } from "@web/env";
import { LocalizationPlugin } from "@web/core/l10n/localization_plugin";
import { registry } from "@web/core/registry";
import { useRegistry } from "@web/core/registry_hook";
import { useBus, useService } from "@web/core/utils/hooks";
import {
    DEFAULT_PRODUCT_NAME,
    RESPONSE_LIMITS,
    CompanySelector,
    actionResult,
    admitMenuResponse,
    admitNativeComponents,
    admitNativeSystray,
    admitNativeUserMenuItems,
    appCategoryFor,
    appSwitcherClick,
    appSwitcherSmallScreen,
    appSwitcherState,
    drawerSwipeCloses,
    entryIndex,
    entryRoute,
    externalSignInTarget,
    homeMenuColumns,
    homeMenuDropOrder,
    homeMenuFocusedIndex,
    homeMenuKeyCommand,
    homeMenuPaletteQuery,
    homeMenuPaletteResults,
    homeMenuSearchValue,
    isLegacyMainMount,
    isPortalBootstrap,
    nativeActionScreen,
    navOverflowCount,
    normalizeProductName,
    parseBoundedJson,
    parseHomemenuConfigOrder,
    portalLoginAddress,
    portalQuery,
    portalStartAction,
    portalTabMove,
    readBootstrap,
    readLoginPage,
    readPortalBootstrap,
    reorderRootMenus,
    resolveColorScheme,
    selectBootPage,
    systrayOrder,
    userInitial,
    NATIVE_REGISTRY_LIMIT,
    NAV_TAB_LIMIT,
    NAV_APP_DRAG_TYPE,
    NAV_TAB_DRAG_TYPE,
    navTabStorageKey,
    decodeNavTabs,
    encodeNavTabs,
    openNavTab,
    closeNavTab,
    updateNavTab,
    moveNavTab,
    navTabById,
    navTabRouteObject,
    navTabIndex,
    navTabMove,
    navTabCloseKey,
    navTabAppToken,
    ODOO_ACTION_CHAIN_LIMIT,
    admitOdooActionResponse,
    odooActionRequest,
    odooActionPlan,
} from "./web_client_pure.js";
import { addressUrl, indexMenus, menuIconImageUrl, routeUrl, searchMenus } from "./web_pure.js";
import { AppActionContainer } from "./web_action_manager.js";
import { clearProtectedTabState } from "./web_session.js";
import {
    bootFailureTexts,
    capsLockHintHidden,
    expiredSessionTexts,
    guardSubmitDecision,
    loginReturnUrl,
    passwordRevealState,
    submitBusyView,
} from "./web_session_pure.js";
import { ClientError, array, integer, object, text } from "./web_forms_pure.js";
import {
    admitActionHandlers,
    admitReportHandlers,
    admitViewExtensions,
    clientActionContract,
    mergeComponentTable,
    APP_PUBLIC_COMPONENTS, LOGIN_PUBLIC_COMPONENTS, BUS_EVENT_NAMES, CLEAR_UNCOMMITTED_CHANGES,
    admitBusEvents, admitClearUncommittedCallbacks, admitErrorDialogs, admitErrorHandlers,
    admitFormatters, admitGroupConfigItems, admitPublicComponents, admitShareTargetItems,
    clientActionFromState, clientActionStateUrl as clientActionStateUrlPure,
    errorDialogFor, formatWithFormatter, runClearUncommittedCallbacks, runErrorHandlers,
} from "./web_extensions_pure.js";

/** Error text shown by the status pages and notices (dom.ts errorMessage). */
export function errorMessage(error) {
    return error instanceof Error ? error.message : "The operation failed. Please reload and try again.";
}

/** Bounded read of an Odoo registry category; a hostile category is ignored. */
function categoryEntries(category) {
    if (!category || typeof category.getEntries !== "function") return [];
    try { return category.getEntries(); } catch { return []; }
}
function categoryFor(name) {
    try { return registry.category(name); } catch { return null; }
}

/** Ctrl/Command click on an app tile asks for a new navigation tab. */
function newTabClick(event) {
    return Boolean(event && (event.ctrlKey || event.metaKey));
}

// =========================================================================================
// mount point, product name, theme (mount-point.ts, product-name.ts, theme.ts)
// =========================================================================================

/** The server's legacy main is only a mount point; the mounted page owns its main landmark. */
export function prepareClientMount(documentRoot = document) {
    const host = documentRoot.getElementById("app-root");
    if (!host) throw new Error("Application mount point is missing.");
    if (!isLegacyMainMount(host.tagName)) return host;
    const container = documentRoot.createElement("div");
    for (const attribute of host.attributes) container.setAttribute(attribute.name, attribute.value);
    container.append(...host.childNodes);
    host.replaceWith(container);
    return container;
}

/** The product name the server puts in `<meta name="application-name">`. */
export function productName(documentRoot = document) {
    const meta = documentRoot?.querySelector?.('meta[name="application-name"]');
    return normalizeProductName(meta?.getAttribute("content"));
}

let stopWatchingDevice;
/** Apply the colour scheme on the document element (theme.ts applyColorScheme). */
export function applyColorScheme(value, documentRoot = document) {
    if (value !== "system" && value !== false && value !== "light" && value !== "dark") {
        throw new ClientError("server", "Invalid colour scheme.");
    }
    if (typeof stopWatchingDevice === "function") stopWatchingDevice();
    stopWatchingDevice = undefined;
    const root = documentRoot.documentElement;
    if (value === "light" || value === "dark") {
        root.dataset.theme = value;
        return;
    }
    const device = documentRoot.defaultView?.matchMedia?.("(prefers-color-scheme: dark)");
    if (!device) {
        delete root.dataset.theme;
        return;
    }
    const sync = () => {
        root.dataset.theme = resolveColorScheme("system", Boolean(device.matches));
    };
    sync();
    device.addEventListener?.("change", sync);
    if (typeof device.addEventListener === "function") {
        stopWatchingDevice = () => device.removeEventListener?.("change", sync);
    }
}

// =========================================================================================
// status page (status-page.ts)
// =========================================================================================

export function expiredSessionProps(signIn, lostEdits, product = DEFAULT_PRODUCT_NAME) {
    const texts = expiredSessionTexts(lostEdits);
    return {
        productName: product,
        title: texts.title,
        description: texts.description,
        warning: texts.warning,
        actionLabel: texts.signIn,
        actionHref: signIn,
    };
}

export function bootFailureProps(message, product = DEFAULT_PRODUCT_NAME) {
    const texts = bootFailureTexts();
    return {
        productName: product,
        title: texts.title,
        description: message,
        actionLabel: texts.action,
        actionHref: texts.href,
    };
}

export class StatusPage extends Component {
    static template = "webclient_next.StatusPage";
    props = useProps({
        productName: t.string().optional(),
        title: t.string(),
        description: t.string(),
        warning: t.string().optional(),
        actionLabel: t.string(),
        actionHref: t.string(),
    });
    get brandName() {
        return normalizeProductName(this.props.productName);
    }
}

// Anonymous and failure pages must not start the native service stack: its menu
// plugin fetches /web/webclient/load_menus and parses the login HTML as JSON, and
// a second App starting the same plugins duplicates main_components entries.
// Templates still go through appTranslateFn, so the localization plugin (which
// loads the translations and fills localization.direction) is the one service
// these pages keep; OWL accepts an array of plugin constructors here.
const ANONYMOUS_PLUGINS = { plugins: [LocalizationPlugin] };

/**
 * K29: native public components are mounted by a public-page interaction once
 * the page DOM exists (public_component_interaction.js:5-18); web.user_switch
 * reads form.oe_login_form in setup(), so it cannot be a child of the OWL
 * template being rendered. Mount the named consumer from onMounted instead.
 */
async function mountLoginPublicComponents(documentRoot) {
    const anchor = documentRoot?.querySelector?.(".login-public-components");
    if (!anchor) return;
    const entries = admitPublicComponents(
        categoryEntries(categoryFor("public_components")),
        LOGIN_PUBLIC_COMPONENTS,
    );
    for (const item of entries) {
        const host = documentRoot.createElement("div");
        host.dataset.publicComponent = item.key;
        anchor.appendChild(host);
        try {
            await mountComponent(item.Component, host, ANONYMOUS_PLUGINS);
        } catch {
            host.remove();
        }
    }
}

/**
 * Odoo 20 mountComponent spreads appConfig into both the App and createRoot,
 * and createRoot reads `config.props`; a flat appConfig would leave the root
 * component without its props. Keep the service/plugin config at the top level.
 */
function mountPage(component, host, props, config = {}) {
    return mountComponent(component, host, { props, ...config });
}

/** Replace the host with the expired-session card (status-page.ts showExpiredSession). */
export function showExpiredSession(host, signIn, lostEdits, product = DEFAULT_PRODUCT_NAME) {
    return mountPage(StatusPage, host, expiredSessionProps(signIn, lostEdits, product), ANONYMOUS_PLUGINS);
}

/** Replace the host with the boot-failure card (status-page.ts showBootFailure). */
export function showBootFailure(host, message, product = DEFAULT_PRODUCT_NAME) {
    return mountPage(StatusPage, host, bootFailureProps(message, product), ANONYMOUS_PLUGINS);
}

// =========================================================================================
// sign-in page (index.ts LoginPage + login.ts)
// =========================================================================================

export class LoginPage extends Component {
    static template = "webclient_next.LoginPage";
    props = useProps({
        page: t.object(),
        productName: t.string().optional(),
    });

    setup() {
        this.state = proxy({
            busy: false,
            revealed: false,
            capsLock: false,
            externalBusy: false,
            externalError: "",
        });
        this.restore = (event) => {
            if (event?.persisted && this.state.busy) this.state.busy = false;
        };
        onMounted(() => {
            if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
                window.addEventListener("pageshow", this.restore);
            }
            void mountLoginPublicComponents(typeof document === "undefined" ? null : document);
        });
        onWillDestroy(() => {
            if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
                window.removeEventListener("pageshow", this.restore);
            }
        });
    }

    get product() {
        return normalizeProductName(this.props.productName);
    }
    busyView() {
        return submitBusyView(this.state.busy);
    }
    submitBusy() {
        return this.busyView().busy;
    }
    submitAriaBusy() {
        return this.busyView().ariaBusy;
    }
    submitText() {
        return this.busyView().text;
    }
    passwordType() {
        return this.state.revealed ? "text" : "password";
    }
    revealText() {
        return passwordRevealState(this.state.revealed ? "password" : "text").text;
    }
    revealPressed() {
        return String(this.state.revealed);
    }
    capsLockHidden() {
        return capsLockHintHidden(this.state.capsLock);
    }
    /** One request per sign-in: a submit while the first is in flight is cancelled. */
    onSubmit(event) {
        if (guardSubmitDecision(this.state.busy) === "cancel") {
            event?.preventDefault?.();
            return;
        }
        this.state.busy = true;
    }
    onReveal() {
        this.state.revealed = !this.state.revealed;
    }
    onPasswordKey(event) {
        if (!event || typeof event.getModifierState !== "function") return;
        this.state.capsLock = Boolean(event.getModifierState("CapsLock"));
    }
    /**
     * Navigate separately from the form request so the OAuth hop never needs an
     * exception to the login CSP's form-action directive.
     */
    async onExternalSubmit(event) {
        event?.preventDefault?.();
        const form = event?.currentTarget;
        if (this.state.externalBusy || form?.dataset?.busy === "true") return false;
        this.state.externalBusy = true;
        if (form?.dataset) form.dataset.busy = "true";
        try {
            const fields = new URLSearchParams();
            if (typeof FormData !== "undefined" && form) {
                for (const [key, value] of new FormData(form)) {
                    if (typeof value === "string") fields.set(key, value);
                }
            }
            const reply = await fetch(form.action, {
                method: "POST",
                headers: { accept: "application/json" },
                body: fields,
                redirect: "error",
            });
            if (!reply.ok) throw new Error("External sign-in is unavailable.");
            const payload = object(await reply.json(), "external sign-in response");
            const next = externalSignInTarget(text(payload["location"], "identity provider URL"));
            if (typeof window !== "undefined" && window.location && typeof window.location.assign === "function") {
                window.location.assign(next);
            }
            this.externalTarget = next;
            return true;
        } catch {
            this.state.externalError = "External sign-in is unavailable.";
            return false;
        } finally {
            this.state.externalBusy = false;
            if (form?.dataset) form.dataset.busy = "false";
        }
    }
}

// =========================================================================================
// Odoo orm -> WebClient Next RpcClient shape
// =========================================================================================

/** Adapt Odoo's `orm` service to the `rpc.call(model, method, args, options)` shape. */
export function makeRpc(orm) {
    return {
        call(model, method, args, options = {}) {
            return orm.call(model, method, args === undefined ? [] : Array.isArray(args) ? args : [args], options ?? {});
        },
    };
}

/** Systray admission (systray.ts prepareSystrayItems): await isDisplayed, then reverse. */
export async function prepareSystrayItems(entries, environment) {
    const displayed = [];
    for (const [, item] of entries) {
        if (item && typeof item.isDisplayed === "function") {
            const shown = await item.isDisplayed(environment);
            displayed.push(Boolean(shown));
        } else {
            displayed.push(true);
        }
    }
    return systrayOrder(entries, displayed);
}

// =========================================================================================
// portal shell (portal-shell.ts)
// =========================================================================================

export class PortalApp extends Component {
    static template = "webclient_next.PortalApp";
    props = useProps({
        bootstrap: t.object(),
        productName: t.string().optional(),
        rpc: t.object().optional(),
        actionRegistry: t.object().optional(),
        location: t.object().optional(),
        history: t.object().optional(),
        onCanLeave: t.function().optional(),
    });

    setup() {
        const orm = useService("orm");
        let notification = null;
        try { notification = useService("notification"); } catch { /* optional */ }
        this.notification = notification;
        this.rpc = this.props.rpc || makeRpc(orm);
        this.components = clientComponents;
        this.boot = readPortalBootstrap(this.props.bootstrap);
        this.actions = this.boot.actions;
        this.product = normalizeProductName(this.props.productName);
        this.actionRegistry = this.props.actionRegistry || registry.category("actions");
        this.state = proxy({
            activeId: null,
            loading: false,
            error: "",
            notice: "",
            expired: null,
            currentAction: null,
            focusTabId: null,
        });
        onWillStart(() => this.start());
    }

    get productName() {
        return this.product;
    }
    location() {
        return this.props.location || (typeof window !== "undefined" ? window.location : null);
    }
    history() {
        return this.props.history || (typeof window !== "undefined" ? window.history : null);
    }
    userName() {
        return this.boot.userName;
    }
    isSelected(action) {
        return this.state.activeId === action.id;
    }
    tabIndex(action, index) {
        const active = this.state.activeId === null ? index === 0 : this.state.activeId === action.id;
        return active ? 0 : -1;
    }
    tabAriaSelected(action) {
        return this.state.activeId === action.id ? "true" : "false";
    }
    /** Open the listed action the address names when listed, the first one otherwise. */
    async start() {
        const loc = this.location();
        const target = portalStartAction(this.actions, loc?.pathname || "");
        if (target) await this.open(target.id);
    }
    hasScreen(tag) {
        try {
            return Boolean(this.actionRegistry.get(tag));
        } catch {
            return false;
        }
    }
    screenComponent() {
        if (!this.state.currentAction) return null;
        try {
            return this.actionRegistry.get(this.state.currentAction.tag) || null;
        } catch {
            return null;
        }
    }
    screenProps() {
        const action = this.state.currentAction;
        if (!action) return {};
        return {
            action: { id: action.id, name: action.name, tag: action.tag, params: action.params },
            route: { action: String(this.state.activeId) },
            editorLocale: this.boot.editorLocale,
            companies: [],
            rpc: this.rpc,
            context: this.boot.context,
        };
    }
    async open(id) {
        if (!this.actions.some((action) => action.id === id)) {
            const error = new ClientError("permission", "This screen is not available in the portal.");
            this.reportError(error);
            return false;
        }
        if (this.state.loading || this.state.activeId === id) return false;
        this.state.loading = true;
        this.state.error = "";
        try {
            const raw = await this.rpc.call("ir.actions.client", "app_load_web_client_action", {
                ids: [id],
                wire_major: 1,
                context: this.boot.context,
            });
            const result = actionResult(raw);
            if (result.kind !== "client" || result.id !== id) {
                throw new ClientError("server", "Mismatched client action.");
            }
            if (!this.hasScreen(result.tag)) {
                throw new ClientError("unsupported", "This screen is not available on this page. Reload the page.");
            }
            this.state.activeId = id;
            this.state.currentAction = result;
            this.state.focusTabId = id;
            const loc = this.location();
            const history = this.history();
            if (loc && history && typeof history.replaceState === "function") {
                const path = `/odoo/action-${id}`;
                const address = path + portalQuery(loc.search || "", loc.pathname === path);
                if ((loc.pathname || "") + (loc.search || "") !== address) {
                    history.replaceState(history.state, "", address);
                }
            }
            return true;
        } catch (error) {
            if (error instanceof ClientError && error.kind === "session") {
                this.expire();
            } else {
                this.state.error = errorMessage(error);
                this.reportError(error);
            }
            return false;
        } finally {
            this.state.loading = false;
        }
    }
    onTabClick(id) {
        return this.open(id);
    }
    /** Left/Right wrap, Home/End jump; focus follows a switch that happened. */
    async onTabKey(event, index) {
        const target = portalTabMove(event.key, index, this.actions.length);
        if (target === undefined) return;
        event.preventDefault?.();
        const id = this.actions[target].id;
        await this.open(id);
        this.state.focusTabId = this.state.activeId ?? id;
    }
    notice(message) {
        this.state.notice = message;
    }
    reportError(error) {
        if (error instanceof ClientError && (error.kind === "network" || error.kind === "ambiguous")) {
            this.state.notice = "The connection was lost. Check it and try again.";
        }
        if (error instanceof ClientError && error.kind === "session") {
            this.expire();
            return;
        }
        try { this.notification?.add?.(errorMessage(error), { type: "danger" }); } catch { /* optional */ }
    }
    /** Session denial: clear protected state and show the sign-in link back to this screen. */
    expire(lostEdits = false) {
        if (this.state.expired) return;
        clearProtectedTabState();
        const loc = this.location();
        const signIn = portalLoginAddress({
            pathname: loc?.pathname || "/web",
            search: loc?.search || "",
        });
        this.state.expired = expiredSessionProps(signIn, lostEdits, this.product);
    }
    async signOut(event) {
        event?.preventDefault?.();
        if (typeof this.props.onCanLeave === "function" && !(await this.props.onCanLeave())) return;
        clearProtectedTabState();
        if (event?.currentTarget && typeof event.currentTarget.submit === "function") {
            event.currentTarget.submit();
        }
    }
}

// =========================================================================================
// internal shell components (app.ts)
// =========================================================================================

/** Odoo-native `main_components` host: mail.ChatHub, bus.ConnectionAlert, ... */
export class RegistryComponents extends Component {
    static template = "webclient_next.RegistryComponents";
    setup() {
        this.MainComponents = useRegistry(registry.category("main_components"));
    }
    get entries() {
        return admitNativeComponents(this.MainComponents.entries, NATIVE_REGISTRY_LIMIT);
    }
}

export class ViewExtensionSlots extends Component {
    static template = "webclient_next.ViewExtensionSlots";
    props = useProps({ entries: t.array().optional() });
    get admitted() {
        return this.props.entries || [];
    }
}

/** Native client action screen resolved through the Odoo `actions` registry. */
export class NativeActionScreen extends Component {
    static template = "webclient_next.NativeActionScreen";
    props = useProps({ action: t.object(), registry: t.object().optional() });
    setup() {
        this.actionRegistry = this.props.registry || registry.category("actions");
        try { this.actionService = useService("action"); } catch { this.actionService = null; }
        onWillStart(() => this.invoke());
    }
    get screen() {
        return nativeActionScreen(this.actionRegistry, this.props.action.tag);
    }
    get contract() {
        const key = this.props.action?.tag;
        if (typeof key !== "string") return null;
        let entry = null;
        try { entry = this.actionRegistry.get(key); } catch { return null; }
        return clientActionContract(entry, this.props.action, Component);
    }
    get component() {
        return this.contract ? this.contract.Component : null;
    }
    screenProps() {
        if (!this.contract) return {};
        const action = this.props.action;
        return {
            ...this.contract.props,
            updateActionState: (patchState) => {
                const controller = this.actionService?.currentController;
                if (controller && (controller.action === action || controller.action?.id === action?.id)) {
                    return controller.props?.updateActionState?.(controller, patchState);
                }
                return false;
            },
        };
    }
    /** Function-shaped client actions: invoke and forward a returned next action. */
    async invoke() {
        const contract = this.contract;
        if (!contract || contract.kind !== "function") return null;
        let next = null;
        try { next = await contract.invoke(this.env, this.props.action, {}); } catch { return null; }
        if (next && this.actionService && typeof this.actionService.doAction === "function") {
            await this.actionService.doAction(next, {});
        }
        return next;
    }
}

export class Systray extends Component {
    static template = "webclient_next.Systray";
    props = useProps({ items: t.array().optional() });
    setup() {
        this.SystrayItems = useRegistry(registry.category("systray"));
    }
    get admitted() {
        return this.props.items || [];
    }
    get nativeItems() {
        const available = new Set(Object.keys(this.env.services || {}));
        return admitNativeSystray(this.SystrayItems.entries, this.env, NATIVE_REGISTRY_LIMIT, available);
    }
    onItem(item) {
        if (typeof item.onClick === "function") item.onClick();
    }
}

export class Breadcrumbs extends Component {
    static template = "webclient_next.Breadcrumbs";
    props = useProps({
        trail: t.array().optional(),
        onOpen: t.function().optional(),
    });
    get items() {
        return this.props.trail || [];
    }
    open(item) {
        if (typeof this.props.onOpen === "function") this.props.onOpen(item);
    }
}

/** Browser-style navigation tab strip: several screens stay open at once. */
export class NavTabs extends Component {
    static template = "webclient_next.NavTabs";
    props = useProps({
        tabs: t.array(),
        activeId: t.string().optional(),
        onSelect: t.function(),
        onClose: t.function(),
        onNew: t.function(),
        onKey: t.function().optional(),
        onAuxClose: t.function().optional(),
        onMove: t.function().optional(),
        onDropApp: t.function().optional(),
    });

    setup() {
        this.state = proxy({ dragTabId: null, dragOverTabId: null, dragOverStrip: false });
    }
    get tabs() {
        return this.props.tabs || [];
    }
    get activeId() {
        return this.props.activeId || "";
    }
    isActive(tab) {
        return tab.id === this.activeId;
    }
    tabIndex(tab, index) {
        const active = this.tabs.findIndex((item) => item.id === this.activeId);
        return (active < 0 ? 0 : active) === index ? 0 : -1;
    }
    ariaSelected(tab) {
        return this.isActive(tab) ? "true" : "false";
    }
    select(id) {
        this.props.onSelect(id);
    }
    close(event, id) {
        event?.stopPropagation?.();
        this.props.onClose(id);
    }
    newTab() {
        this.props.onNew();
    }
    onKey(event, index) {
        if (typeof this.props.onKey === "function") return this.props.onKey(event, index);
    }
    auxClose(event, id) {
        if (event && event.button === 1) {
            event.preventDefault?.();
            if (typeof this.props.onAuxClose === "function") this.props.onAuxClose(event, id);
        }
    }
    resetDrag() {
        this.state.dragTabId = null;
        this.state.dragOverTabId = null;
        this.state.dragOverStrip = false;
    }
    onDragStart(event, tab) {
        this.state.dragTabId = tab.id;
        if (event?.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(NAV_TAB_DRAG_TYPE, tab.id);
            event.dataTransfer.setData("text/plain", tab.id);
        }
    }
    onDragEnd() {
        this.resetDrag();
    }
    onDragOver(event, tabId) {
        event?.preventDefault?.();
        this.state.dragOverTabId = tabId || null;
        this.state.dragOverStrip = !tabId;
        if (event?.dataTransfer) {
            let appDrag = false;
            try { appDrag = Array.from(event.dataTransfer.types || []).includes(NAV_APP_DRAG_TYPE); } catch { appDrag = false; }
            event.dataTransfer.dropEffect = appDrag ? "copy" : "move";
        }
    }
    onNewDragOver(event) {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        this.onDragOver(event, null);
    }
    onDropOnTab(event, tabId) {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        return this.handleDrop(event, tabId);
    }
    onDropOnStrip(event) {
        event?.preventDefault?.();
        return this.handleDrop(event, null);
    }
    onNewDrop(event) {
        event?.stopPropagation?.();
        return this.onDropOnStrip(event);
    }
    handleDrop(event, tabId) {
        const data = event?.dataTransfer;
        const dragTab = this.state.dragTabId;
        const appRaw = data?.getData?.(NAV_APP_DRAG_TYPE) || "";
        const tabRaw = data?.getData?.(NAV_TAB_DRAG_TYPE) || "";
        this.resetDrag();
        let appToken = navTabAppToken(appRaw);
        let draggedTab = tabRaw ? navTabAppToken(tabRaw) : dragTab;
        if (!appToken && !draggedTab) {
            const plain = data?.getData?.("text/plain") || "";
            const token = navTabAppToken(plain);
            if (token) appToken = token;
        }
        if (appToken) {
            if (typeof this.props.onDropApp === "function") return this.props.onDropApp(appToken, tabId);
            return undefined;
        }
        if (!draggedTab || draggedTab === tabId) return undefined;
        if (typeof this.props.onMove === "function") return this.props.onMove(draggedTab, tabId);
        return undefined;
    }
}

export class CompanySwitcher extends Component {
    static template = "webclient_next.CompanySwitcher";
    props = useProps({
        selector: t.object(),
        companies: t.array(),
        currentCompanyId: t.number(),
        onApply: t.function(),
    });

    setup() {
        this.state = proxy({ open: false, filter: "", tick: 0 });
    }

    get selector() {
        return this.props.selector;
    }
    bump() {
        this.state.tick++;
    }
    isSingle() {
        return this.props.companies.length <= 1;
    }
    currentName() {
        return this.props.companies.find((company) => company.id === this.props.currentCompanyId)?.name || "";
    }
    triggerLabel() {
        return `Companies, current: ${this.currentName()}`;
    }
    visible() {
        return this.selector.computeVisibleCompanies(this.state.filter);
    }
    isSelected(id) {
        return this.selector.isCompanySelected(id);
    }
    isAllowed(id) {
        return this.selector.isCompanyAllowed(id);
    }
    isCurrent(id) {
        return id === this.props.currentCompanyId;
    }
    hasChanges() {
        return this.selector.hasSelectionChanged;
    }
    rowStyle(level) {
        return level > 0 ? `padding-left: ${level * 16}px` : undefined;
    }
    toggle() {
        this.state.open = !this.state.open;
    }
    onFilter(value) {
        this.state.filter = value;
        this.bump();
    }
    async applySelection(ids) {
        const ok = await Promise.resolve(this.props.onApply([...ids]));
        if (!ok) {
            this.selector.reset();
            this.bump();
        }
        return ok;
    }
    async toggleCompany(id) {
        this.selector.switchCompany("toggle", id);
        this.bump();
        return true;
    }
    async switchTo(id) {
        this.selector.switchCompany("loginto", id);
        this.bump();
        const selected = this.selector.selectedCompanyIds;
        const target = selected.length ? [...selected] : [id];
        return this.applySelection(target);
    }
    async confirm() {
        if (!this.selector.selectedCompanyIds.length) {
            this.discard();
            return false;
        }
        return this.applySelection([...this.selector.selectedCompanyIds]);
    }
    discard() {
        this.selector.reset();
        this.bump();
    }
}

export class UserMenu extends Component {
    static template = "webclient_next.UserMenu";
    props = useProps({
        userName: t.string(),
        userInitial: t.string(),
        csrfToken: t.string(),
        debug: t.boolean().optional(),
        shortcutHint: t.string().optional(),
        hasApprovals: t.boolean().optional(),
        onPreferences: t.function().optional(),
        onCommandPalette: t.function().optional(),
        onApprovals: t.function().optional(),
        onToggleDebug: t.function().optional(),
        onBeforeSignOut: t.function().optional(),
    });

    setup() {
        this.state = proxy({ open: false });
        this.UserMenuItems = useRegistry(registry.category("user_menuitems"));
    }
    get nativeItems() {
        return admitNativeUserMenuItems(
            this.UserMenuItems.entries.map(([, factory]) => factory),
            this.env,
            NATIVE_REGISTRY_LIMIT,
        );
    }
    toggle() {
        this.state.open = !this.state.open;
    }
    close() {
        this.state.open = false;
    }
    preferences() {
        this.close();
        this.props.onPreferences?.();
    }
    shortcuts() {
        this.close();
        this.props.onCommandPalette?.();
    }
    approvals() {
        this.close();
        this.props.onApprovals?.();
    }
    toggleDeveloper() {
        this.close();
        this.props.onToggleDebug?.();
    }
    async onSignOut(event) {
        event?.preventDefault?.();
        if (typeof this.props.onBeforeSignOut === "function" && !(await this.props.onBeforeSignOut())) return;
        clearProtectedTabState();
        if (event?.currentTarget && typeof event.currentTarget.submit === "function") {
            event.currentTarget.submit();
        }
    }
}

export class NavDropdown extends Component {
    static template = "webclient_next.NavDropdown";
    props = useProps({ app: t.object(), menu: t.object(), components: t.object().optional() });

    setup() {
        this.state = proxy({ open: false });
        this.components = this.props.components || clientComponents;
    }
    get rows() {
        return this.props.app.dropdownRows(this.props.menu.id);
    }
    toggle() {
        this.state.open = !this.state.open;
    }
    close() {
        this.state.open = false;
    }
    iconUrl() {
        return menuIconImageUrl(this.props.menu.icon);
    }
    openRow(row) {
        if (row.kind !== "item") return;
        this.close();
        return this.props.app.openMenu(row.menu.id);
    }
}

export class NavigationBar extends Component {
    static template = "webclient_next.NavigationBar";
    props = useProps({ app: t.object(), components: t.object().optional() });

    setup() {
        this.components = this.props.components || clientComponents;
        this.state = proxy({ drawerStartX: null });
    }
    get app() {
        return this.props.app;
    }
    switcherState() {
        return this.app.switcherState();
    }
    switcherTitle() {
        return this.switcherState().title;
    }
    switcherHidden() {
        return !this.switcherState().visible;
    }
    switcherPrevious() {
        return this.switcherState().previousView;
    }
    chromeHidden() {
        return this.switcherState().hideChrome;
    }
    onAppSwitcher() {
        return this.app.handleAppSwitcher();
    }
    activeRoot() {
        return this.app.activeRoot();
    }
    children() {
        const root = this.activeRoot();
        if (!root) return [];
        return root.children.map((id) => this.app.menuById(id)).filter(Boolean);
    }
    isCurrent(menu) {
        return this.app.isCurrentMenu(menu.id);
    }
    hasLeaf(menu) {
        return this.app.hasLeafAction(menu.id);
    }
    iconUrl(menu) {
        return menuIconImageUrl(menu?.icon ?? null);
    }
    drawerRows() {
        const root = this.activeRoot();
        return root ? this.app.drawerRows(root.id) : [];
    }
    openMenu(menu) {
        return this.app.openMenu(menu.id);
    }
    openRoot() {
        const root = this.activeRoot();
        if (root) return this.app.openMenu(root.id);
    }
    toggleDrawer() {
        this.app.toggleMobileDrawer();
    }
    toggleHome() {
        return this.app.handleAppSwitcher();
    }
    onDrawerTouchStart(event) {
        const x = event?.touches?.[0]?.clientX;
        this.state.drawerStartX = typeof x === "number" ? x : null;
    }
    onDrawerTouchEnd(event) {
        const x = event?.changedTouches?.[0]?.clientX;
        const start = this.state.drawerStartX;
        this.state.drawerStartX = null;
        if (start !== null && typeof x === "number" && drawerSwipeCloses(start, x)) {
            return this.app.closeMobileDrawer();
        }
        return undefined;
    }
    overlayClick(event) {
        if (event && event.target === event.currentTarget) this.app.closeHomeMenu();
    }
    closeDrawer() {
        this.app.closeMobileDrawer();
    }
    openDrawerRow(row) {
        if (row.kind !== "item") return;
        this.closeDrawer();
        return this.app.openMenu(row.menu.id);
    }
    openDrawerApp(app) {
        this.closeDrawer();
        return this.app.openApp(app.id);
    }
    dropdownProps(menu) {
        return { app: this.app, menu, components: this.components };
    }
    drawerApps() {
        return this.app.homeApps();
    }
    drawerStyle(level) {
        return level > 0 ? `padding-left: ${12 + level * 12}px` : undefined;
    }
}

export class EnterpriseHomeMenu extends Component {
    static template = "webclient_next.EnterpriseHomeMenu";
    props = useProps({
        apps: t.array(),
        destinations: t.array().optional(),
        columns: t.number().optional(),
        onOpenApp: t.function(),
        onOpenEntry: t.function().optional(),
        onReorder: t.function().optional(),
        onClose: t.function().optional(),
    });

    setup() {
        this.state = proxy({ query: "", composing: false, focusedIndex: null, dragKey: null, paletteOpen: false });
    }

    apps() {
        return Array.isArray(this.props.apps) ? this.props.apps : [];
    }
    destinations() {
        return Array.isArray(this.props.destinations) ? this.props.destinations : [];
    }
    columnCount() {
        if (Number.isInteger(this.props.columns) && this.props.columns > 0) return this.props.columns;
        const width = typeof window !== "undefined" && Number.isFinite(window.innerWidth) ? window.innerWidth : 1024;
        return homeMenuColumns(width);
    }
    appKey(app) {
        return app.xmlid || String(app.id);
    }
    iconUrl(app) {
        return menuIconImageUrl(app.icon);
    }
    searchValue() {
        return homeMenuSearchValue(this.state.query, this.state.composing);
    }
    paletteInfo() {
        return homeMenuPaletteQuery(this.searchValue());
    }
    showPalette() {
        return Boolean(this.state.paletteOpen) && Boolean(this.paletteInfo().namespace);
    }
    paletteHeading() {
        const info = this.paletteInfo();
        if (!info.namespace) return "";
        return info.term ? "Search results" : "All Apps";
    }
    paletteResults() {
        if (!this.showPalette()) return [];
        return homeMenuPaletteResults(this.apps(), this.destinations(), this.searchValue());
    }
    resultBadge(result) {
        return result.kind === "app" ? "App" : "Menu";
    }
    isFocused(index) {
        return this.state.focusedIndex === index;
    }
    onSearchInput(event) {
        const target = event?.target;
        this.state.query = target && typeof target.value === "string" ? target.value : "";
        this.state.composing = false;
        this.state.paletteOpen = true;
        this.state.focusedIndex = null;
    }
    onSearchClick() {
        this.state.paletteOpen = true;
    }
    onCompositionStart() {
        this.state.composing = true;
        this.state.paletteOpen = true;
    }
    onCompositionEnd(event) {
        this.state.composing = false;
        const target = event?.target;
        if (target && typeof target.value === "string") this.state.query = target.value;
    }
    resetSearch() {
        this.state.query = "";
        this.state.composing = false;
        this.state.paletteOpen = false;
        this.state.focusedIndex = null;
    }
    onKeydown(event) {
        if (!event) return;
        if (this.showPalette() && event.key === "Escape" && String(this.state.query).length) {
            event.preventDefault?.();
            this.resetSearch();
            return;
        }
        const command = homeMenuKeyCommand(event.key, {
            defaultPrevented: Boolean(event.defaultPrevented),
            isComposing: Boolean(event.isComposing || this.state.composing),
            keyCode: event.keyCode,
            shiftKey: Boolean(event.shiftKey),
        });
        if (!command) return;
        if (command === "close") {
            event.preventDefault?.();
            if (this.state.paletteOpen) {
                this.resetSearch();
                return;
            }
            this.close();
            return;
        }
        if (command === "open") {
            if (this.showPalette()) {
                const results = this.paletteResults();
                if (!results.length) return;
                event.preventDefault?.();
                this.openPaletteResult(results[0]);
                return;
            }
            const focused = this.apps()[this.state.focusedIndex ?? 0];
            if (!focused) return;
            event.preventDefault?.();
            this.openApp(focused);
            return;
        }
        if (this.showPalette()) return;
        event.preventDefault?.();
        this.state.focusedIndex = homeMenuFocusedIndex({
            index: this.state.focusedIndex,
            count: this.apps().length,
            columns: this.columnCount(),
            command,
        });
    }
    close() {
        if (typeof this.props.onClose === "function") return this.props.onClose();
        return undefined;
    }
    openApp(app, newTab = false) {
        return this.props.onOpenApp(app.id, Boolean(newTab));
    }
    openPaletteResult(result, newTab = false) {
        if (result.kind === "app") return this.openApp(result.app, newTab);
        if (result.kind === "menu" && typeof this.props.onOpenEntry === "function") return this.props.onOpenEntry(result.entry, Boolean(newTab));
        return undefined;
    }
    onAppClick(app, event) {
        this.resetSearch();
        return this.openApp(app, newTabClick(event));
    }
    onAppAuxClick(event, app) {
        if (event && event.button === 1) {
            event.preventDefault?.();
            this.resetSearch();
            return this.openApp(app, true);
        }
        return undefined;
    }
    onPaletteResultClick(result, event) {
        this.resetSearch();
        return this.openPaletteResult(result, newTabClick(event));
    }
    onDragStart(event, app) {
        const key = this.appKey(app);
        this.state.dragKey = key;
        if (event?.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(NAV_APP_DRAG_TYPE, key);
            event.dataTransfer.setData("text/plain", key);
        }
    }
    onDragEnd() {
        this.state.dragKey = null;
    }
    onDragOver(event) {
        event?.preventDefault?.();
    }
    onDrop(event, app) {
        event?.preventDefault?.();
        const dragged = event?.dataTransfer?.getData?.("text/plain") || this.state.dragKey;
        this.state.dragKey = null;
        return this.dropApp(dragged, this.appKey(app));
    }
    dropApp(draggedKey, targetKey) {
        if (!draggedKey || draggedKey === targetKey) return false;
        const order = this.apps().map((app) => this.appKey(app));
        const next = homeMenuDropOrder(order, draggedKey, targetKey);
        if (!next) return false;
        return typeof this.props.onReorder === "function" ? this.props.onReorder(next) : false;
    }
}

export class HomeLauncher extends Component {
    static template = "webclient_next.HomeLauncher";
    props = useProps({
        apps: t.array(),
        categories: t.array(),
        destinations: t.array(),
        onOpenApp: t.function(),
        onOpenEntry: t.function(),
        onReorder: t.function(),
    });

    setup() {
        this.state = proxy({ query: "", category: "all", dragId: null });
    }

    get searching() {
        return Boolean(this.state.query.trim());
    }
    get showCategories() {
        return this.props.categories.length > 2;
    }
    rootsForCategory() {
        if (this.state.category === "all") return undefined;
        return new Set(this.props.apps.filter((app) => app.category === this.state.category).map((app) => app.id));
    }
    searchResults() {
        if (!this.searching) return [];
        return searchMenus(this.props.destinations, this.state.query, this.rootsForCategory());
    }
    visibleApps() {
        if (this.state.category === "all") return this.props.apps;
        return this.props.apps.filter((app) => app.category === this.state.category);
    }
    iconUrl(app) {
        return menuIconImageUrl(app.icon);
    }
    onSearch(value) {
        this.state.query = value;
    }
    setCategory(key) {
        this.state.category = key;
    }
    isCategory(key) {
        return this.state.category === key;
    }
    countText() {
        if (this.searching) {
            const count = this.searchResults().length;
            return count === 1 ? "1 result" : `${count} results`;
        }
        const count = this.visibleApps().length;
        return count === 1 ? "1 app" : `${count} apps`;
    }
    openApp(app, newTab = false) {
        this.props.onOpenApp(app.id, Boolean(newTab));
    }
    openEntry(entry, newTab = false) {
        this.props.onOpenEntry(entry, Boolean(newTab));
    }
    onAppClick(app, event) {
        return this.openApp(app, newTabClick(event));
    }
    onAppAuxClick(event, app) {
        if (event && event.button === 1) {
            event.preventDefault?.();
            return this.openApp(app, true);
        }
        return undefined;
    }
    nextOrder(appId, direction) {
        const order = this.visibleApps().map((app) => app.id);
        const from = order.indexOf(appId);
        const to = from + direction;
        if (from === -1 || to < 0 || to >= order.length) return null;
        order.splice(from, 1);
        order.splice(to, 0, appId);
        return order;
    }
    moveApp(appId, direction) {
        const order = this.nextOrder(appId, direction);
        if (!order) return false;
        return this.props.onReorder(order);
    }
    onKeydown(event, app) {
        if (!event.ctrlKey && !event.altKey && !event.metaKey) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
            event.preventDefault?.();
            return this.moveApp(app.id, -1);
        }
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault?.();
            return this.moveApp(app.id, 1);
        }
    }
    onDragStart(event, app) {
        this.state.dragId = app.id;
        if (event?.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData(NAV_APP_DRAG_TYPE, String(app.id));
            event.dataTransfer.setData("text/plain", String(app.id));
        }
    }
    onDragEnd() {
        this.state.dragId = null;
    }
    dropApp(draggedId, targetId) {
        if (!draggedId || draggedId === targetId) return false;
        const order = this.props.apps.map((app) => app.id);
        const from = order.indexOf(draggedId);
        const to = order.indexOf(targetId);
        if (from === -1 || to === -1) return false;
        order.splice(from, 1);
        order.splice(to, 0, draggedId);
        return this.props.onReorder(order);
    }
    onDrop(event, app) {
        event?.preventDefault?.();
        const dragged = event?.dataTransfer?.getData?.("text/plain") || this.state.dragId;
        this.state.dragId = null;
        return this.dropApp(Number(dragged), app.id);
    }
}

export class RouteOutlet extends Component {
    static template = "webclient_next.RouteOutlet";
    props = useProps({ app: t.object() });

    get app() {
        return this.props.app;
    }
    route() {
        return this.app.state.route;
    }
    title() {
        return this.app.routeTitle(this.route());
    }
    actionId() {
        return this.route().action ?? "";
    }
    crumbs() {
        return this.app.state.crumbs;
    }
    openCrumb(item) {
        return this.app.openCrumb(item);
    }
    breadcrumbProps() {
        return { trail: this.crumbs(), onOpen: (item) => this.openCrumb(item) };
    }
}

export class App extends Component {
    static template = "webclient_next.App";
    props = useProps({
        action: t.object().optional(),
        bootstrap: t.object().optional(),
        host: t.object().optional(),
        productName: t.string().optional(),
        onNavigate: t.function().optional(),
        systrayEntries: t.array().optional(),
        actionRegistry: t.object().optional(),
        location: t.object().optional(),
        history: t.object().optional(),
        storage: t.object().optional(),
    });

    setup() {
        this.orm = useService("orm");
        this.actionService = useService("action");
        this.actionRegistry = this.props.actionRegistry || registry.category("actions");
        let notification = null;
        try { notification = useService("notification"); } catch { /* optional */ }
        this.notification = notification;
        this.rpc = makeRpc(this.orm);
        this.Overrides = useRegistry(registry.category("webclient_next.component_overrides"));
        this.ViewExtensions = useRegistry(registry.category("webclient_next.view_extensions"));
        this.ActionHandlers = registry.category("action_handlers");
        this.ReportHandlers = registry.category("ir.actions.report handlers");
        // K22-K30/K35: bounded admission hosts for the full-module contract surface.
        this.ErrorHandlers = categoryFor("error_handlers");
        this.ErrorDialogs = categoryFor("error_dialogs");
        this.ShareTargetItems = categoryFor("share_target_items");
        this.GroupConfigItems = categoryFor("group_config_items");
        this.Formatters = categoryFor("formatters");
        this.PublicComponents = categoryFor("public_components");
        this.nativeEvents = new Map();
        this.uncommittedCallbacks = [];
        const bus = this.env?.bus;
        if (bus && typeof bus.addEventListener === "function") {
            // K33: only the declared closed set is subscribed; the action
            // manager owns its controller stack instead of bus events.
            const subscriptions = admitBusEvents(
                Object.fromEntries(BUS_EVENT_NAMES.map((name) => [name, (event) => this.onNativeBusEvent(name, event?.detail)])),
                ["CLEAR-CACHES", "RPC:RESPONSE", "FIELD_IS_DIRTY", "NEED_LOCAL_CHANGES", CLEAR_UNCOMMITTED_CHANGES],
            );
            for (const subscription of subscriptions) useBus(bus, subscription.name, subscription.invoke);
        }
        this.boot = readBootstrap(this.props.bootstrap ?? this.readEmbeddedBootstrap());
        this.product = normalizeProductName(this.props.productName || (typeof document !== "undefined" ? productName() : DEFAULT_PRODUCT_NAME));
        this.registryVersion = this.boot.registry_version;
        this.context = this.boot.context;
        this.systrayContext = this.boot.systrayContext;
        this.debug = false;
        this.menus = new Map();
        this.menuDestinations = [];
        this.rootMenuIds = [];
        this.settingsRootMenuIds = [];
        this.actionNames = new Map();
        this.navigationRequest = 0;
        this.historyIndex = 0;
        this.mounted = false;
        this.pendingNativeAction = null;
        this.crumbs = [];
        this.tabNextId = 1;
        this.selector = new CompanySelector(
            this.boot.companies.map((company) => ({ id: company.id, name: company.name, parentId: company.parent_id })),
            this.boot.activeCompanyIds,
            this.boot.allowedCompanyIds,
        );
        this.state = proxy({
            ready: false,
            loading: true,
            errorText: "",
            errorName: "",
            noticeText: "",
            route: {},
            menuRootIds: [],
            menuDestinations: [],
            homeOpen: false,
            navOpen: false,
            crumbs: [],
            systray: [],
            tabs: [],
            activeTabId: "",
            nativeAction: null,
            version: 0,
            expired: null,
        });
        this.restoreTabs();
        this.bootstrapSystray().catch(() => undefined);
        onWillStart(() => this.start());
        onMounted(() => {
            this.mounted = true;
            const pending = this.pendingNativeAction;
            this.pendingNativeAction = null;
            try { this.env?.bus?.trigger?.("WEB_CLIENT_READY"); } catch { /* optional bus bridge */ }
            if (pending) void Promise.resolve().then(pending).catch((error) => this.report(error));
        });
    }
    /** The native action service needs its ActionContainer mounted before doAction resolves. */
    deferNativeAction(run) {
        if (typeof run !== "function") return undefined;
        if (this.mounted) return run();
        this.pendingNativeAction = run;
        return undefined;
    }

    get components() {
        return mergeComponentTable(clientComponents, this.Overrides.entries);
    }
    viewScope() {
        const route = this.state.route || {};
        return {
            viewType: route.view_type || "",
            jsClass: route.js_class || "",
            model: this.state.nativeAction?.action?.res_model || "",
        };
    }
    viewExtensionProps() {
        return { entries: admitViewExtensions(this.ViewExtensions.entries, this.viewScope(), this.env) };
    }
    actionHandlerEntries(action) {
        const entries = typeof this.ActionHandlers.getEntries === "function" ? this.ActionHandlers.getEntries() : [];
        return admitActionHandlers(entries, action?.type || "");
    }
    reportHandlerEntries() {
        const entries = typeof this.ReportHandlers.getEntries === "function" ? this.ReportHandlers.getEntries() : [];
        return admitReportHandlers(entries);
    }

    // ---- K22-K35: named consumers for full-module contracts -------------------------
    errorHandlerEntries() {
        return admitErrorHandlers(categoryEntries(this.ErrorHandlers));
    }
    handleError(error) {
        return runErrorHandlers(this.errorHandlerEntries(), error, this.env);
    }
    errorDialogFor(error) {
        return errorDialogFor(admitErrorDialogs(categoryEntries(this.ErrorDialogs)), error);
    }
    shareTargetItems() {
        return admitShareTargetItems(categoryEntries(this.ShareTargetItems), this.env);
    }
    groupConfigItems() {
        return admitGroupConfigItems(categoryEntries(this.GroupConfigItems), this.env);
    }
    publicComponents() {
        return admitPublicComponents(categoryEntries(this.PublicComponents), APP_PUBLIC_COMPONENTS);
    }
    formatterEntries() {
        return admitFormatters(categoryEntries(this.Formatters));
    }
    formatValue(fieldType, value, options) {
        return formatWithFormatter(this.formatterEntries(), fieldType, value, options);
    }
    busEventSubscriptions(subscriptions, allowed) {
        return admitBusEvents(subscriptions, allowed);
    }
    onNativeBusEvent(name, detail) {
        if (name === CLEAR_UNCOMMITTED_CHANGES && typeof detail === "function") {
            if (this.uncommittedCallbacks.length >= 64) return;
            this.uncommittedCallbacks.push(...admitClearUncommittedCallbacks([[name, detail]]));
            return;
        }
        if (this.nativeEvents.size >= 64) return;
        this.nativeEvents.set(name, detail ?? null);
    }
    clientActionFromState(state) {
        return clientActionFromState(this.actionRegistry, state);
    }
    /** K34: dirty controllers save or veto before an action leaves the screen. */
    async clearUncommittedChanges() {
        const pending = this.uncommittedCallbacks;
        this.uncommittedCallbacks = [];
        const result = await runClearUncommittedCallbacks(pending);
        if (!result.ok) this.notice("Your unsaved changes could not be saved.", "warning");
        return result.ok;
    }
    /** K36/M04: bounded path || id || tag recovery for client action URL state. */
    clientActionStateUrl(state = {}, action = null) {
        const current = action || this.state.nativeAction?.action || {};
        let path = "";
        try {
            const contract = clientActionContract(this.actionRegistry.get(current.tag), current, Component);
            path = contract?.path || "";
        } catch { path = ""; }
        return clientActionStateUrlPure(path ? { ...current, path } : current, state);
    }

    // ---- K23-K25/K29/K30: render hosts for admitted extension surfaces --------------
    errorDialog() {
        return this.state.errorName ? this.errorDialogFor(this.state.errorName) : null;
    }
    errorDialogProps() {
        return {
            name: this.state.errorName, message: this.state.errorText,
            onClose: () => this.dismissError(),
        };
    }
    dismissError() {
        this.state.errorText = "";
        this.state.errorName = "";
    }
    shareItemProps(item) {
        return { label: item.label, sequence: item.sequence };
    }
    publicItemProps() {
        return {};
    }
    runGroupItem(item) {
        if (typeof item?.method !== "function") return;
        try { item.method(this.env); } catch { /* hostile group-config callback */ }
    }
    /** K30: the formatter chain gets rendering hosts, not only an admission list. */
    noticeText() {
        return this.formattedText(this.state.noticeText);
    }
    errorText() {
        return this.formattedText(this.state.errorText);
    }
    formattedText(value) {
        const text = typeof value === "string" ? value : "";
        const formatted = this.formatValue("text", text, {});
        return typeof formatted === "string" ? formatted : text;
    }

    // ---- navigation tabs -------------------------------------------------------------
    storage() {
        if (this.props.storage) return this.props.storage;
        try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
    }
    tabSnapshot() {
        return { tabs: this.state.tabs, activeId: this.state.activeTabId, nextId: this.tabNextId };
    }
    restoreTabs() {
        const storage = this.storage();
        if (!storage || typeof storage.getItem !== "function") return;
        let raw = null;
        try { raw = storage.getItem(navTabStorageKey(this.boot.userId)); } catch { return; }
        const decoded = decodeNavTabs(raw, this.boot.userId);
        if (!decoded) return;
        this.state.tabs = decoded.tabs.map((tab) => ({ ...tab }));
        this.state.activeTabId = decoded.activeId;
        this.tabNextId = decoded.nextId;
    }
    persistTabs() {
        const storage = this.storage();
        if (!storage || typeof storage.setItem !== "function") return;
        try {
            storage.setItem(navTabStorageKey(this.boot.userId), encodeNavTabs(this.tabSnapshot(), this.boot.userId));
        } catch { /* storage disabled or full */ }
    }
    applyTabs(next) {
        this.state.tabs = next.tabs.map((tab) => ({ ...tab }));
        this.state.activeTabId = next.activeId;
        this.tabNextId = next.nextId;
        this.persistTabs();
    }
    tabTitle(route) {
        if (!route || route.action === undefined) return "Home";
        return this.routeTitle(route);
    }
    syncTabAfterNavigate(next, options) {
        const full = routeUrl(next);
        const title = this.tabTitle(next);
        const active = navTabById(this.tabSnapshot(), this.state.activeTabId);
        if (options.newTab || !active) {
            const opened = openNavTab(this.tabSnapshot(), full, title, options.insertIndex);
            if (opened.full) {
                this.notice(`At most ${NAV_TAB_LIMIT} tabs can stay open. Close one first.`, "warning");
                this.applyTabs(updateNavTab(this.tabSnapshot(), this.state.activeTabId, full, title));
            } else {
                this.applyTabs(opened.state);
            }
            return;
        }
        this.applyTabs(updateNavTab(this.tabSnapshot(), this.state.activeTabId, full, title));
    }
    async selectTab(id) {
        if (!id || id === this.state.activeTabId) return;
        const route = navTabRouteObject(this.tabSnapshot(), id);
        if (!route) return;
        this.state.activeTabId = id;
        this.persistTabs();
        await this.safeNavigate(route, { tabSwitch: true });
    }
    newTab() {
        return this.safeNavigate({}, { newTab: true });
    }
    reorderTabs(draggedId, targetId) {
        const before = this.tabSnapshot();
        const next = moveNavTab(before, draggedId, targetId);
        const same = next.tabs.length === before.tabs.length && next.tabs.every((tab, index) => tab.id === before.tabs[index].id);
        if (same) return false;
        this.applyTabs(next);
        return true;
    }
    menuByXmlid(xmlid) {
        if (typeof xmlid !== "string" || !xmlid) return undefined;
        for (const menu of this.menus.values()) if (menu.xmlid === xmlid) return menu;
        return undefined;
    }
    resolveDroppedApp(token) {
        const value = navTabAppToken(token);
        if (!value) return undefined;
        if (/^[0-9]+$/.test(value)) {
            const menu = this.menus.get(Number(value));
            if (menu) return menu;
        }
        return this.menuByXmlid(value);
    }
    openDroppedApp(token, targetTabId = null) {
        const menu = this.resolveDroppedApp(token);
        if (!menu) return Promise.resolve(undefined);
        const insertIndex = targetTabId ? navTabIndex(this.tabSnapshot(), targetTabId) : undefined;
        const options = Number.isInteger(insertIndex) && insertIndex >= 0 ? { insertIndex } : {};
        return this.openAppInNewTab(menu.id, options);
    }
    async closeTab(id) {
        const before = this.tabSnapshot();
        const wasActive = before.activeId === id;
        const next = closeNavTab(before, id);
        if (next.tabs.length === before.tabs.length) return;
        if (!next.tabs.length) {
            this.applyTabs(next);
            await this.safeNavigate({}, { newTab: true });
            return;
        }
        this.applyTabs(next);
        if (wasActive && next.activeId) {
            const route = navTabRouteObject(next, next.activeId);
            if (route) await this.safeNavigate(route, { tabSwitch: true });
        }
    }
    async onTabKey(event, index) {
        const tabs = this.state.tabs;
        if (!tabs || index < 0 || index >= tabs.length) return;
        if (event && navTabCloseKey(event.key)) {
            event.preventDefault?.();
            await this.closeTab(tabs[index].id);
            return;
        }
        const target = navTabMove(event?.key, index, tabs.length);
        if (target === undefined) return;
        event.preventDefault?.();
        await this.selectTab(tabs[target].id);
    }
    onAuxClose(event, id) {
        if (event && event.button === 1) {
            event.preventDefault?.();
            return this.closeTab(id);
        }
    }
    tabProps() {
        return {
            tabs: this.state.tabs,
            activeId: this.state.activeTabId,
            onSelect: (id) => this.selectTab(id),
            onClose: (id) => this.closeTab(id),
            onNew: () => this.newTab(),
            onKey: (event, index) => this.onTabKey(event, index),
            onAuxClose: (event, id) => this.onAuxClose(event, id),
            onMove: (draggedId, targetId) => this.reorderTabs(draggedId, targetId),
            onDropApp: (token, targetTabId) => this.openDroppedApp(token, targetTabId),
        };
    }

    get productName() {
        return this.product;
    }
    get userName() {
        return this.boot.userName;
    }
    get userInitial() {
        return userInitial(this.boot.userName);
    }
    get csrfToken() {
        return this.boot.csrf.logout;
    }
    readEmbeddedBootstrap() {
        const doc = typeof document !== "undefined" ? document : null;
        const node = doc?.getElementById?.("app-bootstrap");
        if (!node) throw new Error("Invalid application page data.");
        return parseBoundedJson(node.textContent || "");
    }
    async bootstrapSystray() {
        const entries = (this.props.systrayEntries || []).map((item, index) => [item.key || `item-${index}`, item]);
        if (!entries.length) return;
        this.state.systray = await prepareSystrayItems(entries, this.systrayEnvironment());
    }
    systrayEnvironment() {
        return {
            userId: this.boot.userId,
            csrfToken: this.csrfToken,
            rpc: this.rpc,
            context: this.context,
            assistantContext: this.systrayContext,
        };
    }
    location() {
        return this.props.location || (typeof window !== "undefined" ? window.location : null);
    }
    history() {
        return this.props.history || (typeof window !== "undefined" ? window.history : null);
    }
    historyState() {
        const history = this.history();
        return history && "state" in history ? history.state : null;
    }
    contextForRoute(route) {
        const context = { ...this.context };
        if (Array.isArray(route?.cids) && route.cids.length) {
            context.allowed_company_ids = route.cids.map((id) => Number(id)).filter((id) => Number.isSafeInteger(id) && id > 0);
        }
        return context;
    }

    // ---- navigation data -------------------------------------------------------------
    async loadNavigation() {
        const request = ++this.navigationRequest;
        const response = await this.rpc.call("ir.ui.menu", "app_load_web_menus", { context: this.context });
        if (request !== this.navigationRequest) return;
        const admitted = admitMenuResponse(response, this.registryVersion);
        const serverRoots = admitted.roots;
        let displayRoots = serverRoots;
        try {
            const settings = object(await this.rpc.call("res.users.settings", "get_res_users_settings", {}), "settings");
            const order = parseHomemenuConfigOrder(settings["homemenu_config"]);
            if (order !== null) displayRoots = reorderRootMenus(serverRoots, admitted.menus, order);
        } catch (error) {
            // The saved order is optional; startup goes on with the default order.
            if (request === this.navigationRequest) {
                this.notice(`Your saved app order could not be applied: ${errorMessage(error)}`, "danger");
            }
        }
        if (request !== this.navigationRequest) return;
        this.menus = admitted.menus;
        displayRoots = displayRoots.filter((id) => this.menus.get(id)?.module !== "approvals");
        this.rootMenuIds = displayRoots;
        this.settingsRootMenuIds = serverRoots;
        this.menuDestinations = indexMenus(displayRoots, this.menus);
        this.state.menuRootIds = [...displayRoots];
        this.state.menuDestinations = [...this.menuDestinations];
        this.state.version++;
    }
    menuById(id) {
        return this.menus.get(Number(id));
    }
    defaultActionForMenu(menuId, action) {
        const menu = this.menus.get(menuId);
        if (!menu) return undefined;
        if (menu.action !== null && (action === undefined || menu.action === action)) {
            return { action: menu.action, menu: menu.id };
        }
        for (const childId of menu.children) {
            const found = this.defaultActionForMenu(childId, action);
            if (found) return found;
        }
        return undefined;
    }
    menuForRoute(route) {
        const menu = route.menu ? this.menus.get(Number(route.menu)) : undefined;
        if (!route.action) return menu;
        const action = Number(route.action);
        if (menu) {
            if (menu.action !== null || route.method_action) return menu;
            const child = this.defaultActionForMenu(menu.id, action);
            return child ? this.menus.get(child.menu) : menu;
        }
        return [...this.menus.values()].find((entry) => entry.action === action);
    }
    resolveActiveRoot(route) {
        let current = this.menuForRoute(route);
        if (!current) return undefined;
        const seen = new Set();
        while (current.parentId !== null && this.menus.has(current.parentId) && !seen.has(current.id)) {
            seen.add(current.id);
            current = this.menus.get(current.parentId);
        }
        return current;
    }
    activeRoot() {
        return this.resolveActiveRoot(this.state.route) || null;
    }
    isCurrentMenu(menuId) {
        return this.menuForRoute(this.state.route)?.id === menuId;
    }
    hasLeafAction(menuId, visited = new Set()) {
        if (visited.has(menuId)) return false;
        visited.add(menuId);
        const menu = this.menus.get(menuId);
        if (!menu) return false;
        return menu.children.some((childId) => {
            const child = this.menus.get(childId);
            return child !== undefined && !visited.has(childId) && (child.action !== null || this.hasLeafAction(childId, visited));
        });
    }
    dropdownRows(menuId) {
        const rows = [];
        const visited = new Set([menuId]);
        const append = (parentId) => {
            const parent = this.menus.get(parentId);
            if (!parent) return;
            for (const memberId of parent.children) {
                const member = this.menus.get(memberId);
                if (!member || visited.has(member.id)) continue;
                visited.add(member.id);
                if (member.action !== null) rows.push({ kind: "item", menu: member });
                else if (this.hasLeafAction(member.id)) {
                    rows.push({ kind: "header", menu: member });
                    append(member.id);
                }
            }
        };
        append(menuId);
        return rows;
    }
    drawerRows(rootId) {
        const rows = [];
        const visited = new Set([rootId]);
        const append = (parentId, level = 0) => {
            const parent = this.menus.get(parentId);
            if (!parent) return;
            for (const memberId of parent.children) {
                const member = this.menus.get(memberId);
                if (!member || visited.has(member.id)) continue;
                visited.add(member.id);
                if (member.action !== null) rows.push({ kind: "item", menu: member, level });
                else if (this.hasLeafAction(member.id)) {
                    rows.push({ kind: "header", menu: member, level });
                    append(member.id, level + 1);
                }
            }
        };
        append(rootId, 0);
        return rows;
    }
    homeApps() {
        const apps = [];
        for (const rootId of this.state.menuRootIds) {
            const menu = this.menus.get(rootId);
            if (!menu) continue;
            const category = appCategoryFor(menu.module);
            apps.push({
                id: menu.id,
                label: menu.label,
                icon: menu.icon,
                xmlid: menu.xmlid || null,
                module: menu.module,
                action: menu.action,
                category: category.key,
                categoryLabel: category.label,
            });
        }
        return apps;
    }
    homeCategories() {
        const order = ["productivity", "sales", "operations", "finance", "hr", "system"];
        const labels = new Map();
        const counts = new Map();
        const apps = this.homeApps();
        for (const app of apps) {
            labels.set(app.category, app.categoryLabel);
            counts.set(app.category, (counts.get(app.category) || 0) + 1);
        }
        const populated = order.filter((key) => (counts.get(key) || 0) > 0);
        return [
            { key: "all", label: "All Apps", count: apps.length },
            ...populated.map((key) => ({ key, label: labels.get(key), count: counts.get(key) })),
        ];
    }
    routeTitle(route) {
        const menu = this.menuForRoute(route);
        if (menu) return menu.label;
        if (route.action !== undefined) {
            return this.actionNames.get(route.action) || [...this.menus.values()].find((entry) => String(entry.action) === route.action)?.label || `Action ${route.action}`;
        }
        return this.product;
    }
    routeNames(route) {
        const names = {};
        if (route.action !== undefined) {
            const id = Number(route.action);
            const action = this.actionNames.get(route.action) || [...this.menus.values()].find((menu) => menu.action === id)?.label;
            if (action !== undefined) names.action = action;
        }
        if (route.id !== undefined) {
            const crumb = [...this.state.crumbs].reverse().find((item) => item.route.id === route.id && item.route.action === route.action);
            if (crumb) names.record = crumb.title;
        }
        return names;
    }
    recordCrumb(route) {
        const crumb = {
            id: `crumb-${route.action ?? "home"}-${route.id ?? "page"}-${route.view_type ?? (route.method_action ? "related" : "list")}`,
            title: this.routeTitle(route),
            route: { ...route },
        };
        const crumbs = [...this.state.crumbs];
        const last = crumbs[crumbs.length - 1];
        if (last && last.id === crumb.id) crumbs[crumbs.length - 1] = crumb;
        else crumbs.push(crumb);
        this.state.crumbs = crumbs.slice(-32);
    }

    // ---- start / navigate ------------------------------------------------------------
    async openHomeAction(initial) {
        try {
            const rows = array(
                // Odoo's orm.call shape: web_read takes [ids] as args and the
                // specification as a keyword (orm_plugin.js webRead).
                await this.rpc.call("res.users", "web_read", [[this.boot.userId]], {
                    specification: { action_id: {} },
                    context: this.context,
                }),
                "user rows",
            );
            if (rows.length !== 1) throw new ClientError("server", "Invalid home action response.");
            const value = object(rows[0], "user row")["action_id"];
            if (value === false) return false;
            const action = String(integer(value, "home action"));
            await this.navigate(
                { action, ...(initial.cids === undefined ? {} : { cids: initial.cids }) },
                { initial: true },
            );
            return this.state.route.action === action;
        } catch (error) {
            this.notice(`Your home action could not be opened, so the apps are shown instead: ${errorMessage(error)}`, "warning");
            return false;
        }
    }
    async start() {
        try {
            await this.loadNavigation();
            const loc = this.location();
            const url = new URL(loc?.href || "https://app.invalid/web");
            const state = this.historyState();
            // The own action manager restores /odoo/<path>[/<resId>] and its
            // own bounded action stack; no native router or actionStack is read.
            const loaded = await this.actionService.loadState();
            if (loaded) {
                this.state.nativeAction = null;
                const route = this.restoredRoute();
                this.state.route = route;
                if (route.action !== undefined) {
                    this.recordCrumb(route);
                    this.syncTabAfterNavigate(route, {});
                }
                this.state.homeOpen = false;
                this.state.navOpen = false;
                return;
            }
            const route = entryRoute(state, url);
            const index = entryIndex(state);
            this.historyIndex = index ?? 0;
            if (route.action === undefined && (await this.openHomeAction(route))) return;
            // K36: a client action with path/id/tag is restored from bounded URL state.
            const kept = state && typeof state === "object" && state.clientAction
                && typeof state.clientAction === "object" && !Array.isArray(state.clientAction)
                ? state.clientAction : {};
            const restored = this.clientActionFromState({
                ...kept,
                action: typeof kept.action === "string" ? kept.action : route.action,
            });
            if (restored && await this.runOdooAction(restored, { initial: true })) return;
            await this.navigate(route, { initial: true });
        } catch (error) {
            this.report(error);
        } finally {
            this.state.loading = false;
            this.state.ready = true;
        }
    }
    updateHistory(mode, full, address, extra = {}) {
        const history = this.history();
        if (!history) return;
        if (mode === "push") this.historyIndex += 1;
        const state = { appIndex: this.historyIndex, route: full };
        if (extra && typeof extra === "object" && !Array.isArray(extra)) {
            for (const [key, value] of Object.entries(extra).slice(0, 8)) {
                if (/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(key)) state[key] = value;
            }
        }
        try {
            if (mode === "push" && typeof history.pushState === "function") history.pushState(state, "", address);
            else if (typeof history.replaceState === "function") history.replaceState(state, "", address);
        } catch { /* history disabled or cross-origin */ }
    }
    async openRouteScreen(route) {
        if (typeof this.props.onNavigate === "function") return this.props.onNavigate(route);
        if (route.action !== undefined && this.actionService && typeof this.actionService.doAction === "function") {
            const request = odooActionRequest(route.action);
            if (request && request.kind === "load" && request.id !== undefined) {
                return this.deferNativeAction(() => this.actionService.doAction(request.id, {
                    additionalContext: this.contextForRoute(route),
                }));
            }
        }
        return undefined;
    }
    /** Run an Odoo action (id, xmlid or descriptor) through the built-in dispatcher. */
    async runOdooAction(raw, options = {}) {
        const request = odooActionRequest(raw);
        if (!request) {
            this.notice("Unsupported Odoo action.", "warning");
            return undefined;
        }
        if (request.kind === "none") return undefined;
        const depth = Number.isInteger(options.depth) && options.depth >= 0 ? options.depth : 0;
        if (depth >= ODOO_ACTION_CHAIN_LIMIT) {
            this.notice("Too many chained Odoo actions.", "warning");
            return undefined;
        }
        if (!(await this.clearUncommittedChanges())) return undefined;
        let action = request.kind === "execute" ? request.action : null;
        if (!action) {
            const payload = { wire_major: 1, ...(request.id !== undefined ? { action_id: request.id } : { xmlid: request.xmlid }) };
            try {
                action = admitOdooActionResponse(
                    await this.rpc.call("ir.actions.actions", "app_load_web_action", payload),
                    this.registryVersion,
                );
            } catch (error) {
                if (request.id !== undefined && this.actionService && typeof this.actionService.doAction === "function") {
                    await this.deferNativeAction(() => this.actionService.doAction(request.id, { additionalContext: this.contextForRoute(this.state.route) }));
                    return { kind: "fallback", id: request.id };
                }
                this.report(error);
                return undefined;
            }
        }
        return this.executeOdooAction(action, depth);
    }
    async executeOdooAction(action, depth = 0) {
        const handlers = this.actionHandlerEntries(action);
        if (handlers.length) {
            try {
                return await handlers[0].invoke({ env: this.env, action, options: {} });
            } catch (error) {
                this.report(error);
                return undefined;
            }
        }
        let plan;
        try {
            plan = odooActionPlan(action);
        } catch (error) {
            this.report(error);
            return undefined;
        }
        switch (plan.kind) {
            case "navigate":
                return this.safeNavigate(plan.route, plan.target === "new" ? { newTab: true } : {});
            case "url":
                return this.openOdooUrl(plan.url, plan.target);
            case "report": {
                for (const handler of this.reportHandlerEntries()) {
                    let result = null;
                    try { result = await handler.invoke(plan.action || action, {}, this.env); } catch (error) { this.report(error); return undefined; }
                    if (result) return result;
                }
                return this.openOdooUrl(plan.url, "new");
            }
            case "server": {
                const result = await this.rpc.call("ir.actions.server", "run", [[plan.id]], { context: this.context });
                return result ? this.runOdooAction(result, { depth: depth + 1 }) : undefined;
            }
            case "client":
                return this.openNativeAction(plan);
            case "close":
                return this.closeTab(this.state.activeTabId);
            default: {
                if (this.actionService && typeof this.actionService.doAction === "function") {
                    await this.deferNativeAction(() => this.actionService.doAction(plan.action, { additionalContext: this.contextForRoute(this.state.route) }));
                    return plan;
                }
                return undefined;
            }
        }
    }
    /** Host an Odoo-native client action component (e.g. mail.action_discuss). */
    async openNativeAction(plan) {
        if (!(await this.clearUncommittedChanges())) return undefined;
        const screen = nativeActionScreen(this.actionRegistry, plan.tag);
        if (!screen) {
            if (this.actionService && typeof this.actionService.doAction === "function") {
                await this.deferNativeAction(() => this.actionService.doAction(plan.action, { additionalContext: this.contextForRoute(this.state.route) }));
                return plan;
            }
            return undefined;
        }
        this.state.nativeAction = { tag: screen.tag, id: plan.id, params: plan.params, action: plan.action };
        this.state.route = {};
        this.state.homeOpen = false;
        // K36: write the bounded path || id || tag state back for refresh/share.
        const urlState = this.clientActionStateUrl({
            ...(plan.params || {}), action: screen.tag, context: this.context,
        }, plan.action);
        if (urlState) {
            const previous = this.historyState();
            const full = typeof previous?.route === "string" && previous.route.startsWith("/")
                && !previous.route.startsWith("//") && previous.route.length <= 2048
                ? previous.route : "/web";
            const loc = this.location();
            const shown = typeof loc?.pathname === "string" ? loc.pathname : "/web";
            const address = (shown + (typeof loc?.search === "string" ? loc.search : "")).slice(0, 2048);
            this.updateHistory("replace", full, address, { clientAction: { ...urlState.params, action: urlState.key } });
        }
        return { kind: "client", tag: screen.tag };
    }
    /** Open an Odoo URL action or a built-in report address in this or a new window. */
    openOdooUrl(url, target) {
        if (typeof url !== "string" || !url) return false;
        const loc = this.location();
        const win = typeof window !== "undefined" ? window : null;
        try {
            if (target === "self" || target === "download") {
                if (loc && typeof loc.assign === "function") loc.assign(url);
                else if (win && typeof win.location?.assign === "function") win.location.assign(url);
                else return false;
            } else if (win && typeof win.open === "function") {
                win.open(url, "_blank", "noopener");
            } else if (loc && typeof loc.assign === "function") {
                loc.assign(url);
            } else return false;
            return true;
        } catch { /* browser denied the navigation */ }
        return false;
    }
    async navigate(route, options = {}) {
        const { initial = false, fromHistory = false, replaceHistory = false } = options;
        if (!(await this.clearUncommittedChanges())) return this.state.route;
        let next = { ...route };
        if (this.debug && next.debug === undefined) next.debug = "1";
        if (next.cids === undefined && this.state.route && this.state.route.cids !== undefined && !fromHistory) {
            next.cids = [...this.state.route.cids];
        }
        const full = routeUrl(next);
        const address = addressUrl(next, this.routeNames(next));
        const mode = replaceHistory || initial ? "replace" : "push";
        this.state.route = next;
        this.state.nativeAction = null;
        this.state.homeOpen = false;
        this.state.navOpen = false;
        if (!fromHistory) this.recordCrumb(next);
        this.updateHistory(mode, full, address);
        this.syncTabAfterNavigate(next, options);
        await this.openRouteScreen(next);
        return next;
    }
    async safeNavigate(route, options) {
        try {
            return await this.navigate(route, options);
        } catch (error) {
            this.report(error);
            return undefined;
        }
    }
    openHome() {
        return this.safeNavigate({});
    }
    openCrumb(item) {
        return this.safeNavigate(item.route, { fromHistory: false });
    }
    openAppRouteFor(menuId) {
        const menu = this.menus.get(Number(menuId));
        if (!menu) return null;
        const target = this.defaultActionForMenu(menu.id);
        if (target) return { action: String(target.action), menu: String(target.menu) };
        if (menu.action !== null) return { action: String(menu.action), menu: String(menu.id) };
        return null;
    }
    openMenu(menuId) {
        const route = this.openAppRouteFor(menuId);
        return route ? this.safeNavigate(route) : Promise.resolve(undefined);
    }
    openApp(menuId) {
        return this.openMenu(menuId);
    }
    openAppInNewTab(menuId, options = {}) {
        const route = this.openAppRouteFor(menuId);
        if (!route) return Promise.resolve(undefined);
        const next = { newTab: true };
        if (Number.isInteger(options.insertIndex) && options.insertIndex >= 0) next.insertIndex = options.insertIndex;
        return this.safeNavigate(route, next);
    }
    openDestination(entry) {
        return this.safeNavigate({
            action: String(entry.action),
            menu: String(entry.menu),
            cids: this.boot.activeCompanyIds.map(String),
        });
    }
    openDestinationInNewTab(entry, options = {}) {
        const route = {
            action: String(entry.action),
            menu: String(entry.menu),
            cids: this.boot.activeCompanyIds.map(String),
        };
        const navigateOptions = { newTab: true };
        if (Number.isInteger(options.insertIndex) && options.insertIndex >= 0) navigateOptions.insertIndex = options.insertIndex;
        return this.safeNavigate(route, navigateOptions);
    }
    async reorderApplications(order) {
        const previous = [...this.state.menuRootIds];
        const computed = reorderRootMenus(previous, this.menus, order);
        const usesXmlid = Array.isArray(order) && order.some((token) => typeof token === "string" && !/^\d+$/.test(token));
        const saved = usesXmlid ? computed.map((id) => this.menus.get(id)?.xmlid || id) : computed;
        this.state.menuRootIds = computed;
        this.rootMenuIds = computed;
        try {
            await this.rpc.call(
                "res.users.settings",
                "set_res_users_settings",
                { new_settings: { homemenu_config: JSON.stringify(saved) } },
                { write: true },
            );
            return true;
        } catch (error) {
            this.state.menuRootIds = previous;
            this.rootMenuIds = previous;
            this.report(error);
            return false;
        }
    }
    async applyCompanies(companyIds) {
        const chosen = [...companyIds];
        try {
            await this.rpc.call(
                "res.users.settings",
                "set_res_users_settings",
                { new_settings: { active_company_ids: chosen } },
                { write: true },
            );
        } catch (error) {
            this.selector.reset();
            this.report(error);
            return false;
        }
        try {
            await this.navigate({ ...this.state.route, cids: chosen.map(String) });
            return true;
        } catch (error) {
            this.selector.reset();
            this.report(error);
            return false;
        }
    }
    toggleHomeMenu() {
        this.state.homeOpen = !this.state.homeOpen;
    }
    openHomeMenu() {
        this.state.navOpen = false;
        this.state.homeOpen = true;
    }
    closeHomeMenu() {
        this.state.homeOpen = false;
    }
    homeMenuOpen() {
        return Boolean(this.state.homeOpen);
    }
    viewportWidth() {
        const width = typeof window !== "undefined" ? window.innerWidth : NaN;
        return Number.isFinite(width) ? width : 1024;
    }
    isSmallScreen() {
        return appSwitcherSmallScreen(this.viewportWidth());
    }
    hasBackgroundAction() {
        return Boolean(this.state.route && this.state.route.action !== undefined);
    }
    /** True while the own action container has a controller on screen. */
    hasActionScreen() {
        const manager = this.actionService;
        if (!manager) return false;
        if (manager.currentController) return true;
        return Boolean(manager.state && manager.state.current);
    }
    /** Route of the controller restored by the own action manager (deep link or stack). */
    restoredRoute() {
        const controller = this.actionService?.currentController
            || this.actionService?.state?.current || null;
        const action = controller?.action || null;
        const id = action?.id;
        if (!Number.isSafeInteger(id) || id <= 0) return {};
        const route = { action: String(id) };
        const viewType = controller.viewType;
        if (typeof viewType === "string" && viewType && viewType !== "list") route.view_type = viewType;
        if (viewType === "form" && controller.resId) route.id = String(controller.resId);
        return route;
    }
    switcherState() {
        return appSwitcherState({
            homeMenuOpen: Boolean(this.state.homeOpen),
            hasBackgroundAction: this.hasBackgroundAction(),
        });
    }
    handleAppSwitcher() {
        const action = appSwitcherClick({ isSmall: this.isSmallScreen(), homeMenuOpen: Boolean(this.state.homeOpen) });
        if (action === "close-home") return this.closeHomeMenu();
        if (action === "open-sidebar") {
            this.state.homeOpen = false;
            this.state.navOpen = true;
            return undefined;
        }
        return this.openHomeMenu();
    }
    toggleMobileDrawer() {
        this.state.navOpen = !this.state.navOpen;
    }
    closeMobileDrawer() {
        this.state.navOpen = false;
    }
    toggleDebugMode() {
        const route = { ...this.state.route };
        if (route.debug) delete route.debug;
        else route.debug = "1";
        return this.safeNavigate(route);
    }
    notice(message, level = "info") {
        this.state.noticeText = message;
        try {
            this.notification?.add?.(message, { type: level });
        } catch { /* notifications unavailable */ }
    }
    expire(lostEdits = false) {
        if (this.state.expired) return;
        clearProtectedTabState();
        let address = "/web";
        try {
            address = addressUrl(this.state.route || {}, this.routeNames(this.state.route || {}));
        } catch { /* fall back to home */ }
        const url = new URL(address, "https://app.invalid");
        const signIn = loginReturnUrl({ pathname: url.pathname, search: url.search });
        this.state.expired = expiredSessionProps(signIn, lostEdits, this.product);
    }
    report(error) {
        if (error instanceof ClientError && error.kind === "session") {
            this.expire();
            return;
        }
        // K22: the ordered handler chain owns presentation when it claims the error.
        if (this.handleError(error)) return;
        const message = errorMessage(error);
        this.state.errorText = message;
        this.state.errorName = typeof error?.name === "string" ? error.name : "";
        try {
            this.notification?.add?.(message, { type: "danger" });
        } catch { /* notifications unavailable */ }
    }
    skipToContent() {
        this.state.navOpen = false;
        if (typeof document === "undefined") return;
        const content = document.getElementById("app-content");
        if (content && typeof content.focus === "function") content.focus();
    }
    brandLabel() {
        return `${this.product} home`;
    }
    navOverflowCount(lead, entries, available, more = 46, gap = 10) {
        return navOverflowCount(lead, entries, available, more, gap);
    }

    // ---- child props -----------------------------------------------------------------
    componentsReady() {
        return this.components;
    }
    systrayProps() {
        return { items: this.state.systray };
    }
    nativeActionProps() {
        return { action: this.state.nativeAction?.action || {}, registry: this.actionRegistry };
    }
    companyProps() {
        return {
            selector: this.selector,
            companies: this.boot.companies,
            currentCompanyId: this.boot.currentCompanyId,
            onApply: (ids) => this.applyCompanies(ids),
        };
    }
    /** Native user menu `preferencesItem`: res.users.action_get opens the
     *  user's own form in a target="new" dialog (the ActionManager host). */
    async openPreferences() {
        try {
            const action = await this.rpc.call("res.users", "action_get", []);
            if (!action || typeof action !== "object" || Array.isArray(action)) {
                this.notice("Preferences are unavailable.", "warning");
                return undefined;
            }
            const description = { ...action, res_id: this.boot.userId };
            if (this.actionService && typeof this.actionService.doAction === "function") {
                return await this.actionService.doAction(description, {});
            }
        } catch (error) {
            this.report(error);
        }
        return undefined;
    }
    userMenuProps() {
        return {
            userName: this.userName,
            userInitial: this.userInitial,
            csrfToken: this.csrfToken,
            debug: Boolean(this.state.route && this.state.route.debug),
            shortcutHint: /Mac|iPhone|iPad/.test(typeof navigator !== "undefined" ? navigator.platform || "" : "") ? "\u2318K" : "Ctrl+K",
            hasApprovals: [...this.menus.values()].some((menu) => menu.module === "approvals" && menu.parentId === null),
            onPreferences: () => this.openPreferences(),
            onCommandPalette: () => this.notice("Press Ctrl+K or \u2318K to open the command palette."),
            onApprovals: () => {
                const menu = [...this.menus.values()].find((item) => item.module === "approvals" && item.parentId === null);
                if (menu) return this.openMenu(menu.id);
            },
            onToggleDebug: () => this.toggleDebugMode(),
            onBeforeSignOut: () => typeof this.props.onCanLeave === "function" ? this.props.onCanLeave() : true,
        };
    }
    navProps() {
        return { app: this, components: this.components };
    }
    homeProps() {
        return {
            apps: this.homeApps(),
            categories: this.homeCategories(),
            destinations: this.state.menuDestinations,
            onOpenApp: (menuId, newTab) => newTab ? this.openAppInNewTab(menuId) : this.openApp(menuId),
            onOpenEntry: (entry, newTab) => newTab ? this.openDestinationInNewTab(entry) : this.openDestination(entry),
            onReorder: (order) => this.reorderApplications(order),
        };
    }
    enterpriseHomeProps() {
        return {
            apps: this.homeApps(),
            destinations: this.state.menuDestinations,
            columns: homeMenuColumns(this.viewportWidth()),
            onOpenApp: (menuId, newTab) => newTab ? this.openAppInNewTab(menuId) : this.openApp(menuId),
            onOpenEntry: (entry, newTab) => newTab ? this.openDestinationInNewTab(entry) : this.openDestination(entry),
            onReorder: (order) => this.reorderApplications(order),
            onClose: () => this.closeHomeMenu(),
        };
    }
    outletProps() {
        return { app: this };
    }
}

// =========================================================================================
// boot (index.ts)
// =========================================================================================

/** Prepare the mount point and select the page branch from the embedded JSON scripts. */
export function readBootPage(documentRoot, origin) {
    const login = documentRoot.getElementById("app-login");
    const bootstrap = documentRoot.getElementById("app-bootstrap");
    if (Boolean(login) === Boolean(bootstrap)) throw new Error("Invalid application page data.");
    const value = parseBoundedJson((login || bootstrap).textContent || "");
    if (login) {
        return { kind: "login", page: readLoginPage(value, origin) };
    }
    if (isPortalBootstrap(value)) return { kind: "portal", value };
    return { kind: "internal", value };
}

export async function boot(documentRoot = document) {
    if (!documentRoot.documentElement.hasAttribute("data-theme")) {
        applyColorScheme("system", documentRoot);
    }
    const host = prepareClientMount(documentRoot);
    const fail = (error) => showBootFailure(host, errorMessage(error), productName(documentRoot));
    try {
        const origin = documentRoot.location?.origin || "https://app.invalid";
        const page = readBootPage(documentRoot, origin);
        if (page.kind === "login") {
            clearProtectedTabState();
            await mountPage(LoginPage, host, {
                page: page.page,
                productName: productName(documentRoot),
            }, ANONYMOUS_PLUGINS);
        } else if (page.kind === "portal") {
            await mountPage(PortalApp, host, {
                bootstrap: page.value,
                host,
                productName: productName(documentRoot),
            });
        } else {
            await mountPage(App, host, {
                bootstrap: page.value,
                host,
                productName: productName(documentRoot),
            });
            const browser = documentRoot.defaultView;
            if (browser?.isSecureContext) {
                void Promise.resolve()
                    .then(() => browser.navigator?.serviceWorker?.register(
                        "/web/service-worker.js",
                        { scope: "/odoo", updateViaCache: "none" },
                    ))
                    .catch(() => console.warn("Workspace offline support is unavailable in this browser."));
            }
        }
        return host;
    } catch (error) {
        console.warn("WebClient Next boot failed.", error);
        await fail(error);
        return host;
    }
}

// =========================================================================================
// component registry surface
// =========================================================================================

export const clientComponents = Object.freeze({
    StatusPage,
    LoginPage,
    PortalApp,
    App,
    Systray,
    Breadcrumbs,
    NavTabs,
    CompanySwitcher,
    UserMenu,
    NavDropdown,
    NavigationBar,
    EnterpriseHomeMenu,
    HomeLauncher,
    RouteOutlet,
    RegistryComponents,
    NativeActionScreen,
    ViewExtensionSlots,
    ActionContainer: AppActionContainer,
    RESPONSE_LIMITS,
    CompanySelector,
});

registry.category("actions").add("webclient_next.app", App);
