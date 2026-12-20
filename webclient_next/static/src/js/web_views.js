/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// View container: maps a replacement controller to one of our own view
// components. Concrete view types were split into web_view_*.js modules by
// view type; this file keeps the ownViewInfo dispatch map, action registrations
// and re-exports every view symbol for importer compatibility. No WCR,
// evidence grade or maturity is changed by this refactor.
import { registry } from "@web/core/registry";
import { viewProps, AppView, KanbanTemplateNode, ViewControllerHost, viewComponents, qwebTemplateProps, today, specName, textOf, ARCH_VIEW_TYPES } from "./web_view_base.js";
import { PivotView } from "./web_view_pivot.js";
import { GraphView } from "./web_view_graph.js";
import { GanttView } from "./web_view_gantt.js";
import { CalendarView } from "./web_view_calendar.js";
import { KanbanView } from "./web_view_kanban.js";
import { HierarchyView, ActivityView, PeriodGridView, TreeEditorView, QWebTemplateView } from "./web_view_misc.js";
import { ListView } from "./web_view_list.js";
import { FormView } from "./web_view_form.js";

// Symbols are imported above and re-exported below for compatibility.
export {
    viewProps,
    AppView,
    KanbanTemplateNode,
    ViewControllerHost,
    viewComponents,
    qwebTemplateProps,
    today,
    specName,
    textOf,
    ARCH_VIEW_TYPES,
    PivotView,
    GraphView,
    GanttView,
    CalendarView,
    KanbanView,
    HierarchyView,
    ActivityView,
    PeriodGridView,
    TreeEditorView,
    QWebTemplateView,
    ListView,
};

const OWN_VIEW_COMPONENTS = Object.freeze({
    form: FormView, list: ListView, kanban: KanbanView, pivot: PivotView,
    graph: GraphView, gantt: GanttView, calendar: CalendarView, hierarchy: HierarchyView,
    activity: ActivityView, grid: PeriodGridView, tree_editor: TreeEditorView,
    qweb: QWebTemplateView,
});
export function ownViewInfo(controller, viewProps = {}) {
    const type = controller?.viewType;
    const ViewComponent = typeof type === "string" ? OWN_VIEW_COMPONENTS[type] : null;
    if (!ViewComponent) return null;
    const action = controller.action || {};
    const params = viewProps.params || action.params;
    const props = {
        ...viewProps, action, actionId: action.id, type,
        model: viewProps.resModel || action.res_model || "",
        params: params && typeof params === "object" && !Array.isArray(params) ? params : {},
    };
    if (type === "form") {
        const resId = controller.resId || action.res_id;
        props.resId = Number.isSafeInteger(resId) && resId > 0 ? resId : undefined;
    }
    return { Component: ViewComponent, componentProps: props };
}

// Every view type is a full-screen client action. The tag strings match
// views/webclient_actions.xml and the restoration comparison document.
registry.category("actions").add("webclient_next.pivot", PivotView);
registry.category("actions").add("webclient_next.graph", GraphView);
registry.category("actions").add("webclient_next.gantt", GanttView);
registry.category("actions").add("webclient_next.calendar", CalendarView);
registry.category("actions").add("webclient_next.kanban", KanbanView);
registry.category("actions").add("webclient_next.hierarchy", HierarchyView);
registry.category("actions").add("webclient_next.activity", ActivityView);
registry.category("actions").add("webclient_next.period_grid", PeriodGridView);
registry.category("actions").add("webclient_next.tree_editor", TreeEditorView);
registry.category("actions").add("webclient_next.qweb", QWebTemplateView);

