/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Calendar view: CalendarView.
// Split from web_views.js by view type. No WCR, evidence grade or maturity
// is changed by this refactor.
import { calendarRange, calendarStep } from "./web_pure.js";
import { AppView, today } from "./web_view_base.js";
import { readCalendarView } from "./web_views_pure.js";

export class CalendarView extends AppView {
    static template = "webclient_next.CalendarView";
    static viewType = "calendar";

    setup() {
        super.setup();
        this.state.scale = this.params.calendar_scale || this.props.scale || "month";
        this.state.date = this.params.calendar_date || this.props.date || today();
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        if (!view) return;
        try { this.viewConfig = readCalendarView(view); }
        catch { this.viewConfig = null; }
        const root = this.viewConfig?.root;
        if (!root) return;
        if (this.params.calendar_scale === undefined && !this.props.scale) this.state.scale = root.mode || "month";
        if (Array.isArray(root.scales) && !root.scales.includes(this.state.scale)) {
            this.state.scale = root.mode || root.scales[0] || this.state.scale;
        }
    }
    dateStartField() {
        return this.params.date_start || this.viewConfig?.root?.dateStart?.name || "date_start";
    }
    dateStopField() {
        if (this.params.date_stop) return String(this.params.date_stop);
        const root = this.viewConfig?.root;
        if (root) return root.dateStop?.name || "";
        return "date_stop";
    }
    fields() {
        const stop = this.dateStopField();
        return [...new Set([
            ...super.fields(),
            this.dateStartField(),
            ...(stop ? [stop] : []),
            ...(this.viewConfig?.root?.allDay?.name ? [this.viewConfig.root.allDay.name] : []),
            ...(this.viewConfig?.root?.color?.name ? [this.viewConfig.root.color.name] : []),
        ])];
    }
    range() {
        const overflow = this.viewConfig?.root?.monthOverflow ?? this.state.scale === "month";
        return calendarRange(this.state.scale, new Date(this.state.date + "T00:00:00Z"), overflow);
    }
    move(direction) {
        const next = calendarStep(this.state.scale, new Date(this.state.date + "T00:00:00Z"), direction);
        this.state.date = next.toISOString().slice(0, 10);
    }
    days() {
        const range = this.range();
        const days = [];
        const total = Math.max(1, Math.round((range.end.getTime() - range.start.getTime()) / 86400000));
        for (let index = 0; index < total; index++) {
            const day = new Date(range.start.getTime() + index * 86400000);
            days.push({ key: day.toISOString().slice(0, 10), day: day.getUTCDate(), weekend: [0, 6].includes(day.getUTCDay()) });
        }
        return days;
    }
    events() {
        const dateField = this.dateStartField();
        const byDay = new Map();
        for (const record of this.state.records) {
            const raw = String(record[dateField] || "").slice(0, 10);
            if (!raw) continue;
            if (!byDay.has(raw)) byDay.set(raw, []);
            byDay.get(raw).push({ id: record.id, label: this.text(record) });
        }
        return byDay;
    }
    eventsOn(day) {
        return this.events().get(day.key) || [];
    }
}

