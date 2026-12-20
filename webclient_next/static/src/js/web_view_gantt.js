/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Gantt view: GanttView.
// Split from web_views.js by view type. No WCR, evidence grade or maturity
// is changed by this refactor.
import { GANTT_PAGE_SIZE, ganttPeriodRange, ganttRange, ganttStep } from "./web_pure.js";
import { AppView, today } from "./web_view_base.js";

export class GanttView extends AppView {
    static template = "webclient_next.GanttView";
    static viewType = "gantt";

    setup() {
        super.setup();
        this.state.scale = this.params.gantt_scale || this.props.scale || "month";
        this.state.date = this.params.gantt_date || this.props.date || today();
        this.state.order = undefined;
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        const node = view?.nodes?.[0];
        if (!node || node.kind !== "gantt") return;
        this.viewConfig = node;
        if (this.params.gantt_scale === undefined && !this.props.scale) {
            this.state.scale = node.defaultScale || "month";
        }
    }
    dateStartField() {
        return this.params.date_start || this.viewConfig?.dateStart?.name || "date_start";
    }
    dateStopField() {
        return this.params.date_stop || this.viewConfig?.dateStop?.name || "date_stop";
    }
    labelFieldName() {
        return this.viewConfig?.labelField?.name || "";
    }
    fields() {
        return [...new Set([
            ...super.fields(),
            this.dateStartField(),
            this.dateStopField(),
            this.params.group_by || this.viewConfig?.groupBy?.name || "display_name",
            ...(this.labelFieldName() ? [this.labelFieldName()] : []),
            ...(this.viewConfig?.color?.name ? [this.viewConfig.color.name] : []),
        ])];
    }
    pageSize() {
        return GANTT_PAGE_SIZE;
    }
    range() {
        return ganttPeriodRange(this.state.scale, new Date(this.state.date + "T00:00:00Z"));
    }
    move(direction) {
        const next = ganttStep(this.state.scale, new Date(this.state.date + "T00:00:00Z"), direction);
        this.state.date = next.toISOString().slice(0, 10);
    }
    /** Date fields are inclusive at stop, datetimes half-open (gantt.ts). */
    domainFor(startField, stopField, isDate) {
        return ganttRange(startField, stopField, this.range(), isDate);
    }
    bars() {
        const range = this.range();
        const startTs = range.start.getTime();
        const span = Math.max(1, range.end.getTime() - startTs);
        const startField = this.dateStartField();
        const stopField = this.dateStopField();
        const labelField = this.labelFieldName();
        return this.state.records.map((record) => {
            const rawStart = Date.parse(String(record[startField] || "").replace(" ", "T"));
            const rawStop = Date.parse(String(record[stopField] || "").replace(" ", "T"));
            const start = Number.isFinite(rawStart) ? rawStart : startTs;
            const stop = Number.isFinite(rawStop) && rawStop >= start ? rawStop : start + 86400000;
            const left = Math.max(0, Math.min(100, ((start - startTs) / span) * 100));
            const width = Math.max(2, Math.min(100 - left, ((stop - start) / span) * 100));
            const label = (labelField && this.text(record, labelField)) || this.text(record);
            return { id: record.id, label, left, width };
        });
    }
}

