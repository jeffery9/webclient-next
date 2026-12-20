/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Replacement action manager, action stack and controller/view container.
//
// The shell owns the router (web_pure.js), the action stack (this file), and
// the container that decides which controller is on screen. Odoo's web layer
// stays underneath: mountComponent/@web/env, the service/plugin stack, orm,
// registry, rpc and the /web/action/* data endpoints, browser, and Odoo's
// View component as the bounded view-layer wrapper. Odoo's own webclient
// ActionPlugin is removed from the plugin stack and its legacy `action`
// service is replaced, so neither the native router nor
// native action-manager bus events nor a native controller stack drives this UI.
import { Component, proxy, t, useProps } from "@odoo/owl";
import { browser } from "@web/core/browser/browser";
import { Dialog } from "@web/core/dialog/dialog";
import { evaluateExpr } from "@web/core/py_js/py";
import { rpc } from "@web/core/network/rpc";
import { registry } from "@web/core/registry";
import { services } from "@web/core/services";
import { getTemplate } from "@web/core/templates";
import { useService } from "@web/core/utils/hooks";
import { user } from "@web/core/user";
import { ownViewInfo } from "./web_views.js";
import { clientActionContract } from "./web_extensions_pure.js";
import {
    ODOO_ACTION_CHAIN_LIMIT, admitOdooAction, odooActionPlan, odooActionRequest, odooReportUrl, switchedRoute,
} from "./web_client_pure.js";
import { nativeActionAddress, parseRoute, routeUrl } from "./web_pure.js";
import { nativeWebclientDisabled } from "./web_replacement_pure.js";
import {
    ACTION_STACK_LIMIT, SEARCH_QUERY_KEYS, admitSearchQuery, actionDialogInfo, actionServiceContract,
    controllerForAction, controllerState, admitActionStackState, popController as popStack,
    pushController as pushStack,
} from "./web_action_container_pure.js";

function plain(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function boundedError(error) {
    return String(error?.message || error || "").slice(0, 256);
}
function normalizeAction(raw) {
    const value = { ...raw };
    if (value.res_id === 0 || value.res_id === null || value.res_id === false) delete value.res_id;
    // many2one fields arrive as [id, display_name] from Odoo's action endpoint.
    for (const key of ["view_id", "search_view_id"]) {
        if (Array.isArray(value[key])) {
            value[key] = Number.isSafeInteger(value[key][0]) && value[key][0] > 0 ? value[key][0] : false;
        }
    }
    for (const key of ["context", "domain"]) {
        if (typeof value[key] !== "string") continue;
        try { value[key] = evaluateExpr(value[key]); } catch { delete value[key]; }
    }
    return value;
}
function contextFor(additional) {
    const context = { ...(user.context || {}) };
    delete context.params;
    if (plain(additional)) Object.assign(context, additional);
    return context;
}
/** Native `_preprocessAction`: user context < additionalContext < action context. */
function withAdditionalContext(action, additional) {
    if (!plain(additional)) return action;
    const context = contextFor(null);
    Object.assign(context, additional);
    if (plain(action.context)) Object.assign(context, action.context);
    return { ...action, context };
}
function searchQueryFromUrl(url) {
    const raw = {};
    try {
        for (const key of SEARCH_QUERY_KEYS) {
            const value = url.searchParams.get(key);
            if (typeof value === "string" && value) raw[key] = value;
        }
    } catch { return undefined; }
    return admitSearchQuery(raw);
}
function switchedSearchQuery(query, viewType) {
    const admitted = admitSearchQuery(query);
    if (!admitted || !viewType) return admitted;
    try {
        const route = switchedRoute({ action: "1", ...admitted }, viewType);
        const next = {};
        for (const key of SEARCH_QUERY_KEYS) if (typeof route[key] === "string") next[key] = route[key];
        return admitSearchQuery(next);
    } catch { return admitted; }
}

/** The replacement service: own action stack, own controller container, own router state. */
export class ActionContainer {
    constructor(env, deps = {}) {
        this.env = env;
        this.orm = deps.orm || env.services?.orm || null;
        this.notification = deps.notification || env.services?.notification || null;
        this.actionRegistry = registry.category("actions");
        this.stack = [];
        this.sequence = 0;
        this.lastActionError = "";
        this.state = proxy({ stack: [], current: null, crumbs: [], loading: false });
        this.dialog = null;
    }

    get currentController() {
        return this.state.current;
    }
    get currentAction() {
        return this.state.current?.action || null;
    }
    get breadcrumbs() {
        return this.state.crumbs;
    }

    _sync() {
        this.stack = this.stack.slice(-ACTION_STACK_LIMIT);
        for (const controller of this.stack) this._attachControllerProps(controller);
        this.state.stack = this.stack.slice();
        this.state.current = this.stack.at(-1) || null;
        this.state.crumbs = this.stack.map((item, index) => ({
            id: index + "-" + item.id, title: item.title, viewType: item.viewType,
        }));
    }
    /** Native mail/discuss controllers read `props.updateActionState` from the
     *  current controller; expose the bounded state patch contract at runtime
     *  without widening the pure admitController shape. */
    _attachControllerProps(controller) {
        if (!plain(controller)) return controller;
        const updateActionState = (target, patchState) => {
            if (!plain(target) || !plain(patchState)) return false;
            const state = { ...(plain(target.state) ? target.state : {}) };
            for (const [key, value] of Object.entries(patchState).slice(0, 16)) {
                if (["string", "number", "boolean"].includes(typeof value) || value === null) {
                    state[key] = value;
                }
            }
            target.state = state;
            return true;
        };
        if (plain(controller.props)) {
            if (typeof controller.props.updateActionState !== "function") {
                controller.props.updateActionState = updateActionState;
            }
            if (!("action" in controller.props)) controller.props.action = controller.action;
            if (!("actionId" in controller.props)) controller.props.actionId = controller.action?.id ?? false;
            return controller;
        }
        controller.props = {
            action: controller.action,
            actionId: controller.action?.id ?? false,
            updateActionState,
        };
        return controller;
    }
    _push(controller, options = {}) {
        const next = pushStack(this.stack, controller, options);
        if (!next.length) return null;
        this.stack = next;
        this._sync();
        this._writeAddress(this.state.current);
        return this.state.current;
    }
    _pop() {
        const popped = popStack(this.stack);
        this.stack = popped.stack;
        this._sync();
        this._writeAddress(this.state.current);
        return popped.controller;
    }

    /** Own router state: never reads the native history action stack. */
    _writeAddress(controller) {
        if (!controller) return false;
        const action = controller.action || {};
        if (!Number.isSafeInteger(action.id) || action.id <= 0) return false;
        const query = admitSearchQuery(controller.query) || {};
        const base = { action: String(action.id) };
        if (controller.viewType && controller.viewType !== "list") base.view_type = controller.viewType;
        if (controller.viewType === "form" && controller.resId) base.id = String(controller.resId);
        let address;
        try { address = routeUrl({ ...base, ...query }); }
        catch {
            // A search too large for the address keeps the page state but not the query.
            try { address = routeUrl(base); } catch { return false; }
        }
        const history = browser.history;
        if (!history || typeof history.replaceState !== "function") return false;
        const previous = plain(history.state) ? history.state : {};
        const state = {
            wcnActionStack: this.stack.map(controllerState).filter(Boolean).slice(-ACTION_STACK_LIMIT),
        };
        for (const key of ["appIndex", "route", "clientAction"]) {
            if (Object.hasOwn(previous, key)) state[key] = previous[key];
        }
        try { history.replaceState(state, "", address); } catch { return false; }
        return true;
    }
    /** Keep the search keys of the current controller's address in step with its search bar.
     *  The controller is updated on the raw stack entry, not through the reactive state:
     *  a search restored on view mount must not mark the container dirty and remount
     *  the view that is still loading. */
    setSearchQuery(query) {
        const current = this.stack.at(-1) || null;
        if (!current) return false;
        const admitted = admitSearchQuery(query);
        if (admitted) current.query = admitted;
        else delete current.query;
        this._writeAddress(current);
        return true;
    }
    _location() {
        return browser.location;
    }

    /** Read an action descriptor through Odoo's own /web/action/load endpoint. */
    async loadAction(request, context = {}) {
        if (plain(request)) {
            try { return admitOdooAction(normalizeAction(request)); }
            catch (error) { this.lastActionError = boundedError(error); return null; }
        }
        const value = typeof request === "string" ? request.trim() : request;
        if (typeof value !== "string" && typeof value !== "number") return null;
        if (!value || (typeof value === "string" && value.length > 128)) return null;
        try {
            if (typeof value === "string" && this.actionRegistry.contains(value)) {
                return { type: "ir.actions.client", tag: value, target: "current" };
            }
        } catch { /* registry lookup failed */ }
        try {
            const raw = await rpc("/web/action/load", { action_id: value, context: contextFor(context) });
            return admitOdooAction(normalizeAction(raw));
        } catch (error) {
            this.lastActionError = boundedError(error);
            return null;
        }
    }

    /** Restore an own action stack or a /odoo/<path>[/<id>] action address. */
    async loadState(state = null) {
        const historyState = plain(state) ? state : (plain(browser.history?.state) ? browser.history.state : {});
        const restored = admitActionStackState(historyState.wcnActionStack);
        if (restored.length) {
            const controllers = [];
            for (const entry of restored) {
                const action = await this.loadAction(entry.action);
                const controller = action && controllerForAction(action, {
                    viewType: entry.viewType, resId: entry.resId, sequence: ++this.sequence,
                    ...(entry.query ? { query: entry.query } : {}),
                });
                if (controller) controllers.push(controller);
            }
            if (controllers.length) {
                this.stack = controllers.slice(-ACTION_STACK_LIMIT);
                this._sync();
                return true;
            }
        }
        let url = null;
        try { url = new URL(this._location()?.href || "https://app.invalid/web"); } catch { return false; }
        const path = nativeActionAddress(url);
        if (!path) {
            // Own /odoo/action-<id> grammar: no native router state is consulted.
            let route = null;
            try { route = parseRoute(url); } catch { return false; }
            if (route.action === undefined) return false;
            const query = admitSearchQuery(route);
            const loaded = await this.doAction(route.action, {
                viewType: route.view_type,
                resId: route.id !== undefined && Number.isSafeInteger(Number(route.id)) ? Number(route.id) : null,
                clearBreadcrumbs: true,
                ...(query ? { query } : {}),
            });
            return Boolean(loaded);
        }
        const action = await this.loadAction(path.path);
        if (!action) return false;
        const query = searchQueryFromUrl(url);
        const controller = controllerForAction(action, {
            viewType: path.id && action.views?.some((pair) => Array.isArray(pair) && pair[1] === "form") ? "form" : undefined,
            resId: Number.isSafeInteger(Number(path.id)) && Number(path.id) > 0 ? Number(path.id) : null,
            sequence: ++this.sequence,
            ...(query ? { query } : {}),
        });
        return Boolean(controller && this._push(controller, { clearBreadcrumbs: true }));
    }
    /** Restore a named controller from the own stack (native `restore` shape). */
    async restore(id) {
        if (typeof id !== "string") return false;
        const index = this.stack.findIndex((item) => item.id === id);
        if (index < 0) return false;
        this.stack = this.stack.slice(0, index + 1);
        this._sync();
        this._writeAddress(this.state.current);
        return true;
    }
    /** OWL view switcher / native `switchView` consumer. */
    async switchView(viewType, props = {}, options = {}) {
        const current = this.state.current;
        if (!current || typeof viewType !== "string" || !viewType) return undefined;
        const env = plain(options) ? options : {};
        const query = switchedSearchQuery(current.query, viewType);
        const next = controllerForAction(current.action, {
            viewType, resId: plain(props) ? props.resId ?? current.resId : current.resId,
            sequence: ++this.sequence, ...(query ? { query } : {}),
        });
        return this._push(next, { stackPosition: "replaceCurrentAction", ...(env.clearBreadcrumbs ? { clearBreadcrumbs: true } : {}) });
    }
    /** Bounded button-action call through Odoo's /web/action/run endpoint. */
    async doActionButton(params) {
        if (!plain(params)) return undefined;
        const id = params.action ?? params.name;
        if (id === undefined || id === null) return undefined;
        try {
            const result = await rpc("/web/action/run", {
                action_id: id, context: contextFor(params.context),
            });
            return result ? this.doAction(result) : undefined;
        } catch {
            return undefined;
        }
    }

    /** doAction: load, bound and dispatch onto the own controller stack. */
    async doAction(request, options = {}) {
        const parsed = odooActionRequest(request);
        if (!parsed || parsed.kind === "none") return undefined;
        const env = plain(options) ? options : {};
        let action = null;
        if (parsed.kind === "execute") action = parsed.action;
        else action = await this.loadAction(parsed.id ?? parsed.xmlid, env.additionalContext);
        if (!action) return undefined;
        return this._execute(action, env, 0);
    }
    async _execute(action, options = {}, depth = 0) {
        if (depth >= ODOO_ACTION_CHAIN_LIMIT) return undefined;
        action = withAdditionalContext(action, options.additionalContext);
        let plan;
        try { plan = odooActionPlan(action); } catch { return undefined; }
        switch (plan.kind) {
            case "navigate":
            case "delegate": {
                const controller = controllerForAction(action, {
                    viewType: options.viewType, resId: options.props?.resId ?? options.resId,
                    sequence: ++this.sequence,
                    ...(options.query ? { query: options.query } : {}),
                });
                if (!controller) return undefined;
                if (action.target === "new") return this._openActionDialog(controller, action, options);
                return this._push(controller, {
                    ...(options.clearBreadcrumbs ? { clearBreadcrumbs: true } : {}),
                    ...(options.stackPosition ? { stackPosition: options.stackPosition } : {}),
                    ...(Number.isSafeInteger(options.index) ? { index: options.index } : {}),
                });
            }
            case "client": {
                // Native `reload_context` (e.g. res.users.preference_save)
                // reloads the whole interface to refresh the session context.
                if (action.type === "ir.actions.client" && action.tag === "reload_context" && this._reloadPage()) {
                    return true;
                }
                const controller = controllerForAction(action, { sequence: ++this.sequence });
                if (!controller) return undefined;
                if (action.target === "new") return this._openActionDialog(controller, action, options);
                return this._push(controller, { ...(options.clearBreadcrumbs ? { clearBreadcrumbs: true } : {}) });
            }
            case "url":
                return this._openUrl(plan.url, plan.target);
            case "report":
                return this._openUrl(plan.url || odooReportUrl(plan.action || action), "new");
            case "server": {
                if (!this.orm || !plan.id) return undefined;
                let result;
                try { result = await this.orm.call("ir.actions.server", "run", [[plan.id]], { context: contextFor(options.additionalContext) }); }
                catch { return undefined; }
                if (!result) return undefined;
                const parsed = odooActionRequest(result);
                if (!parsed || parsed.kind === "none") return undefined;
                const next = parsed.kind === "execute" ? parsed.action : await this.loadAction(parsed.id ?? parsed.xmlid);
                return next ? this._execute(next, options, depth + 1) : undefined;
            }
            case "close":
                if (action.type === "ir.actions.act_window_close") {
                    return this._closeAction(options.onClose, action.infos);
                }
                return this._pop();
            default:
                return this._pop();
        }
    }
    /** Native ActionDialog host: a `target: "new"` action opens over the
     *  current controller without touching the own stack or the address. */
    _openActionDialog(controller, action, options = {}) {
        const info = actionDialogInfo(action, options.additionalContext);
        const content = info ? this.containerInfo(controller) : null;
        const dialogService = this._dialogService();
        const pushFallback = () => this._push(controller, {
            ...(options.clearBreadcrumbs ? { clearBreadcrumbs: true } : {}),
            ...(options.stackPosition ? { stackPosition: options.stackPosition } : {}),
        });
        if (!info || !content || !dialogService || typeof dialogService.add !== "function") return pushFallback();
        let onClose = typeof options.onClose === "function" ? options.onClose : null;
        const previous = this.dialog;
        if (previous) {
            // Replacing an open dialog carries its closing callback to the new
            // one (native nextDialog.onClose) and removes the previous overlay.
            this.dialog = null;
            if (typeof previous.onClose === "function") onClose = previous.onClose;
            previous.onClose = null;
            try { void previous.remove(); } catch { /* already removed */ }
        }
        const entry = { remove: null, onClose };
        let remove;
        try {
            remove = dialogService.add(ActionDialog, {
                title: info.title,
                size: info.size,
                header: info.header,
                footer: info.footer,
                bodyClass: info.bodyClass,
                ActionComponent: content.Component,
                actionProps: content.componentProps,
                actionType: action.type,
            }, {
                onClose: async (closeParams) => {
                    const callback = entry.onClose;
                    entry.onClose = null;
                    if (this.dialog === entry) this.dialog = null;
                    if (typeof callback === "function") {
                        try { await callback(closeParams); } catch { /* caller boundary */ }
                    }
                },
            });
        } catch {
            return pushFallback();
        }
        entry.remove = remove;
        this.dialog = entry;
        return controller;
    }
    _dialogService() {
        try { return this.env?.services?.dialog || null; } catch { return null; }
    }
    _reloadPage() {
        try {
            if (typeof browser.location?.reload === "function") {
                browser.location.reload();
                return true;
            }
        } catch { /* location unavailable */ }
        return false;
    }
    _closeAction(onClose, infos) {
        if (this.dialog) {
            const entry = this.dialog;
            this.dialog = null;
            try { return entry.remove(infos); } catch { return undefined; }
        }
        if (typeof onClose === "function") {
            try { return onClose(infos); } catch { return undefined; }
        }
        return this._pop();
    }
    _openUrl(url, target) {
        if (typeof url !== "string" || !url) return false;
        const loc = this._location();
        try {
            if (target === "self" || target === "download") {
                if (loc && typeof loc.assign === "function") loc.assign(url);
                else return false;
            } else if (typeof browser.open === "function") {
                browser.open(url, "_blank", "noopener");
            } else if (loc && typeof loc.assign === "function") {
                loc.assign(url);
            } else return false;
            return true;
        } catch { return false; }
    }

    /** Props for Odoo's View wrapper, computed by the replacement container. */
    viewProps(controller) {
        const action = controller.action || {};
        const views = Array.isArray(action.views) ? action.views : [[false, controller.viewType]];
        const pair = views.find((entry) => Array.isArray(entry) && entry[1] === controller.viewType);
        const context = plain(action.context) ? action.context : {};
        const actionParams = plain(action.params) ? action.params : {};
        let groupBy = context.group_by || [];
        if (typeof groupBy === "string") groupBy = [groupBy];
        const readonly = actionParams.readonly === true || actionParams.readOnly === true
            || actionParams.mode === "readonly" || actionParams.mode === "read";
        const props = {
            type: controller.viewType,
            resModel: action.res_model || "",
            views,
            context,
            params: actionParams,
            readonly,
            domain: action.domain || [],
            groupBy,
            loadActionMenus: action.target !== "new" && action.res_model !== "res.config.settings",
            loadIrFilters: views.some((entry) => Array.isArray(entry) && entry[1] === "search"),
            display: { mode: action.target === "new" ? "inDialog" : action.target || "current" },
            resId: controller.resId || action.res_id || false,
            updateActionState: () => {},
            selectRecord: (resId) => this.switchView("form", { resId }),
            createRecord: () => this.switchView("form", { resId: false }),
            action,
            actionId: action.id ?? false,
            searchQuery: controller.query ? { ...controller.query } : {},
            globalState: {},
            state: {},
        };
        if (pair && pair[0]) props.viewId = pair[0];
        if (typeof action.help === "string") props.noContentHelp = action.help;
        for (const key of ["useSampleModel", "limit", "count"]) {
            if (key in action) props[key] = action[key];
        }
        return props;
    }
    /** The one mount decision: client action component or Odoo View wrapper. */
    containerInfo(controller) {
        if (!controller || !plain(controller.action)) return null;
        const action = controller.action;
        const fullscreen = action.target === "fullscreen";
        if (action.type === "ir.actions.client") {
            let entry = null;
            try { entry = this.actionRegistry.get(controller.tag); } catch { return null; }
            const contract = clientActionContract(entry, action, Component);
            if (contract?.kind === "component" && contract.Component) {
                this._attachControllerProps(controller);
                const controllerProps = controller.props;
                return {
                    id: controller.id,
                    Component: contract.Component,
                    componentProps: {
                        ...contract.props,
                        updateActionState: (patchState) => controllerProps.updateActionState(controller, patchState),
                    },
                    fullscreen,
                    nativeClientAction: true,
                };
            }
            return null;
        }
        if (action.type !== "ir.actions.act_window" || !action.res_model) return null;
        const view = ownViewInfo(controller, this.viewProps(controller));
        return view ? { id: controller.id, ...view, fullscreen } : null;
    }
}

/** Native dialog host for `target: "new"` actions. Native `ActionDialog` lives
 *  in the removed webclient tree; this composes the native Dialog and renders
 *  the controller component in its default slot with the same body contract. */
export class ActionDialog extends Component {
    static template = "webclient_next.ActionDialog";
    static components = { Dialog };
    props = useProps({
        title: t.string().optional("Odoo"),
        size: t.selection(["sm", "md", "lg", "xl", "fs", "fullscreen"]).optional("lg"),
        header: t.boolean().optional(true),
        footer: t.boolean().optional(true),
        bodyClass: t.string().optional(""),
        ActionComponent: t.any().optional(),
        actionProps: t.object().optional(),
        actionType: t.string().optional(),
        close: t.function().optional(),
    });
    dialogProps() {
        return {
            title: this.props.title,
            size: this.props.size,
            header: this.props.header,
            footer: this.props.footer,
            bodyClass: this.props.bodyClass,
            withBodyPadding: false,
        };
    }
}

/** Own ActionContainer: reads the own action stack, not native bus events. */
export class AppActionContainer extends Component {
    static template = "webclient_next.AppActionContainer";
    setup() {
        this.manager = useService("action");
    }
    get info() {
        return this.manager.containerInfo(this.manager.state.current);
    }
}

export const actionService = {
    dependencies: ["notification", "orm"],
    start(env, deps) {
        return new ActionContainer(env, deps);
    },
};

/** Explicit replacement channel: native consumers get this implementation. */
let ownRouterInstalled = false;
function currentManager() {
    return odoo.__WOWL_DEBUG__?.root?.env?.services?.action || null;
}
/** The native router intercepts same-host /odoo anchors at the window bubble
 *  phase; preventDefault in the capture phase makes that listener bail out. */
function nativeRouterTarget(href) {
    if (typeof href !== "string" || !href || href.startsWith("#")) return null;
    try {
        const url = new URL(href, browser.location.href);
        if (url.host !== browser.location.host) return null;
        if (!browser.location.pathname.startsWith("/odoo")) return null;
        if (!["/web", "/odoo"].includes(url.pathname) && !url.pathname.startsWith("/odoo/")) return null;
        return url.href;
    } catch {
        return null;
    }
}
function installOwnRouter() {
    if (ownRouterInstalled || typeof browser.addEventListener !== "function") return false;
    ownRouterInstalled = true;
    browser.addEventListener("click", (event) => {
        if (event.defaultPrevented || event.__wcnRouted) return;
        const anchor = event.target?.closest?.("a");
        if (!anchor || anchor.target === "_blank") return;
        const address = nativeRouterTarget(anchor.getAttribute("href"));
        if (!address) return;
        event.preventDefault();
        event.__wcnRouted = true;
        const history = browser.history;
        try { history.pushState({}, "", address); } catch { return; }
        const manager = currentManager();
        if (manager) void manager.loadState().catch(() => undefined);
    }, true);
    browser.addEventListener("popstate", (event) => {
        const manager = currentManager();
        if (!manager) return;
        void manager.loadState(event.state || undefined)
            .then(() => manager._writeAddress(manager.state.current))
            .catch(() => undefined);
    }, true);
    return true;
}

/** Remove legacy service entries whose dependencies cannot be satisfied. The
 *  native webclient/views/search trees are absent from the bundle, so a few
 *  business-module services lose their own dependencies. Iterating to a fixed
 *  point also removes services that depend on an already removed service.
 *  Returns the removed names: the loss is explicit, never silent. */
export function pruneUnstartableServices() {
    const category = registry.category("services");
    let available;
    try {
        available = new Set(category.getEntries().map(([name]) => name));
    } catch { return []; }
    const removed = [];
    let changed = true;
    while (changed) {
        changed = false;
        let entries;
        try { entries = category.getEntries(); } catch { break; }
        for (const [name, service] of entries) {
            if (!available.has(name)) continue;
            const deps = Array.isArray(service?.dependencies) ? service.dependencies : [];
            if (!deps.some((dep) => !available.has(dep))) continue;
            try { category.remove(name); } catch { continue; }
            available.delete(name);
            removed.push(name);
            changed = true;
        }
    }
    return removed;
}

/** Hard disable switch: called once from the boot entry before boot(). */
export function disableNativeWebclient() {
    // OWL 3 Resource: items() lists the Plugin classes. The native webclient
    // tree is absent from the shell bundle, so no ActionPlugin import exists.
    try {
        for (const plugin of services.items()) {
            if (plugin?.name === "ActionPlugin") services.delete(plugin);
        }
    } catch { /* the plugin resource is optional */ }
    registry.category("services").add("action", actionService, { force: true });
    odoo.__WCN_PRUNED_SERVICES__ = Object.freeze(pruneUnstartableServices());
    return installOwnRouter();
}

/** Bounded real-machine evidence for the pure disable contract. */
export function nativeWebclientEvidence() {
    const root = odoo.__WOWL_DEBUG__?.root;
    const env = root?.env;
    const plugins = root?.__owl__?.app?.pluginManager?.plugins;
    const scripts = [...document.querySelectorAll("script[src]")].map((item) => item.getAttribute("src") || "");
    let template = null;
    try { template = getTemplate("web.WebClient"); } catch { template = null; }
    return {
        nativeBootBundle: scripts.some((src) => /\/web\/assets\/[^/]+\/web\.assets_web(?:_dark)?\.min\.js/.test(src)),
        nativeWebClientRoot: root?.constructor?.name === "WebClient",
        nativeWebClientTemplate: template !== null,
        nativeActionPlugin: Boolean(plugins && Object.hasOwn(plugins, "ActionPlugin")),
        nativeActionService: env?.services?.action?.constructor?.name !== "ActionContainer",
        nativeActionContainer: Boolean(document.querySelector(".o_action_manager")),
        nativeRouterState: Object.hasOwn(browser.history?.state || {}, "nextState"),
        nativeRouteInterceptor: !ownRouterInstalled,
    };
}

/** Publish evidence after the shell mounts; the pure contract judges it. */
export function publishDisableEvidence() {
    const evidence = nativeWebclientEvidence();
    odoo.__WCN_NATIVE_DISABLED__ = { ...evidence, valid: nativeWebclientDisabled(evidence) };
    return odoo.__WCN_NATIVE_DISABLED__;
}

/** Bounded self-check exposed for real-machine evidence and offline replay. */
export function actionServiceShape(service) {
    return actionServiceContract(service);
}