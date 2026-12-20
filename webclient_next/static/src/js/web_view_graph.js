/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Graph view: GraphView.
// Split from web_views.js by view type. No WCR, evidence grade or maturity
// is changed by this refactor.
import { viewFieldCatalogue } from "./web_form_meta.js";
import { formatCompactTick, niceStep } from "./web_pure.js";
import { AppView, specName, textOf } from "./web_view_base.js";
import { readGraphView } from "./web_views_pure.js";

export class GraphView extends AppView {
    static template = "webclient_next.GraphView";
    static viewType = "graph";

    setup() {
        super.setup();
        this.state.mode = this.params.graph_mode || "bar";
        this.state.stacked = this.params.graph_stacked === true;
        this.state.cumulated = this.params.graph_cumulated === true;
        this.state.order = undefined;
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        if (!view) return;
        try {
            const catalogue = viewFieldCatalogue(this.viewMeta.fields);
            this.viewConfig = readGraphView(view, catalogue);
        } catch { this.viewConfig = null; }
        const config = this.viewConfig;
        if (!config) return;
        if (this.params.graph_mode === undefined) this.state.mode = config.mode || "bar";
        if (this.params.graph_stacked === undefined) this.state.stacked = Boolean(config.stacked);
        if (this.params.graph_cumulated === undefined) this.state.cumulated = Boolean(config.cumulated);
        if (this.params.graph_order === undefined) this.state.order = config.order ?? undefined;
    }
    groupSpec() {
        if (this.params.graph_groupby !== undefined) return String(this.params.graph_groupby);
        if (this.params.group_by !== undefined) return String(this.params.group_by);
        const groups = this.viewConfig?.groupBy || [];
        return groups.map(specName).join(",");
    }
    fields() {
        const names = (spec) => String(spec || "").split(",").map((s) => s.split(":")[0]).filter((name) => name && name !== "__count");
        const measure = this.measureName();
        return [...new Set([
            ...super.fields(),
            ...names(this.groupSpec()),
            ...(measure && measure !== "__count" ? [measure] : []),
        ])];
    }
    /** Round chart axis step to 1/2/5 x 10^n (graph-view.ts niceStep). */
    step(rough) {
        return niceStep(rough);
    }
    tick(n) {
        return formatCompactTick(n);
    }
    groupField() {
        const raw = String(this.groupSpec() || "").split(",")[0].split(":")[0];
        if (raw) return raw;
        const candidate = this.fields().find((name) => name !== "id" && name !== "display_name");
        return candidate || "display_name";
    }
    measureName() {
        if (this.params.graph_measure !== undefined) return this.params.graph_measure;
        if (this.viewConfig?.measure) return this.viewConfig.measure;
        return "";
    }
    aggregate(records) {
        const measure = this.measureName();
        if (!measure || measure === "__count") return records.length;
        return records.reduce((sum, record) => {
            const value = Number(record[measure]);
            return Number.isFinite(value) ? sum + value : sum;
        }, 0);
    }
    series() {
        const field = this.groupField();
        const buckets = new Map();
        for (const record of this.state.records) {
            const label = textOf(record[field]) || "(empty)";
            if (!buckets.has(label)) buckets.set(label, []);
            buckets.get(label).push(record);
        }
        const rows = [...buckets.entries()].map(([label, records]) => ({ label, value: this.aggregate(records) }));
        const order = this.params.graph_order !== undefined ? this.params.graph_order : this.state.order;
        if (order === "asc") rows.sort((a, b) => a.value - b.value);
        else if (order !== "none") rows.sort((a, b) => b.value - a.value);
        let running = 0;
        const values = rows.map((row) => {
            if (!this.state.cumulated) return row.value;
            running += row.value;
            return running;
        });
        const max = Math.max(1, ...values);
        const step = niceStep(max / 5);
        return {
            field,
            rows: rows.map((row, index) => ({
                label: row.label,
                value: values[index],
                height: Math.round((values[index] / max) * 180),
                y: 200 - Math.round((values[index] / max) * 180),
            })),
            max,
            step,
            total: values.reduce((sum, value) => sum + value, 0),
        };
    }
    points() {
        const data = this.series();
        const count = Math.max(1, data.rows.length - 1);
        return data.rows.map((row, index) => ({
            x: data.rows.length === 1 ? 200 : Math.round((index / count) * 380 + 10),
            y: row.y,
            label: row.label,
            value: row.value,
        }));
    }
    setMode(mode) {
        this.state.mode = mode;
    }
    pie() {
        const data = this.series();
        const total = data.total || 1;
        let offset = 0;
        const circumference = 2 * Math.PI * 60;
        return data.rows.map((row) => {
            const share = row.value / total;
            const segment = {
                label: row.label,
                value: row.value,
                share: Math.round(share * 1000) / 10,
                dasharray: `${Math.max(0, share * circumference)} ${circumference}`,
                dashoffset: -offset,
            };
            offset += share * circumference;
            return segment;
        });
    }
}

