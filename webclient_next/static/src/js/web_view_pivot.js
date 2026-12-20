/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Pivot view: PivotView.
// Split from web_views.js by view type. No WCR, evidence grade or maturity
// is changed by this refactor.
import { viewFieldCatalogue } from "./web_form_meta.js";
import { addressKey, readAddressKey } from "./web_pure.js";
import { AppView, specName, textOf } from "./web_view_base.js";
import { readPivotView } from "./web_views_pure.js";

export class PivotView extends AppView {
    static template = "webclient_next.PivotView";
    static viewType = "pivot";

    setup() {
        super.setup();
        this.state.rowField = this.params.pivot_rows || this.params.group_by || "";
    }
    readViewConfig() {
        const view = this.viewMeta?.view;
        if (!view) return;
        try {
            const catalogue = viewFieldCatalogue(this.viewMeta.fields);
            this.viewConfig = readPivotView(view, catalogue);
        } catch { this.viewConfig = null; }
    }
    rowSpec() {
        const raw = this.params.pivot_rows || this.params.group_by;
        if (raw) return String(raw);
        const row = this.viewConfig?.rows?.[0];
        return row ? specName(row) : "";
    }
    colSpec() {
        if (this.params.pivot_cols !== undefined) return String(this.params.pivot_cols);
        const col = this.viewConfig?.cols?.[0];
        return col ? specName(col) : "";
    }
    measureSpecs() {
        if (this.params.pivot_measures !== undefined) return String(this.params.pivot_measures);
        const initial = this.viewConfig?.initial || [];
        return initial.filter((name) => name !== "__count").join(",");
    }
    fields() {
        const names = (spec) => String(spec || "").split(",").map((s) => s.split(":")[0]).filter((name) => name && name !== "__count");
        return [...new Set([
            ...super.fields(),
            ...names(this.rowSpec()),
            ...names(this.colSpec()),
            ...names(this.measureSpecs()),
        ])];
    }
    /** Rows/cols are kept as address-safe keys; text that cannot travel
     *  literally is wrapped by addressKey (pivot-address.ts). */
    key(value) {
        return addressKey(value);
    }
    readKey(value) {
        return readAddressKey(value);
    }
    rowFieldName() {
        return String(this.rowSpec() || "").split(",")[0].split(":")[0] || "__count";
    }
    colFieldName() {
        return String(this.colSpec() || "").split(",")[0].split(":")[0] || "";
    }
    measureName() {
        const raw = String(this.measureSpecs() || "").split(",")[0].split(":")[0];
        return raw || "";
    }
    measureValue(records) {
        const measure = this.measureName();
        if (!measure || measure === "__count") return records.length;
        let sum = 0;
        for (const record of records) {
            const value = Number(record[measure]);
            if (Number.isFinite(value)) sum += value;
        }
        return sum;
    }
    /** Group records on the row axis and, optionally, the column axis. */
    pivotModel() {
        const rowField = this.rowFieldName();
        const colField = this.colFieldName();
        const rows = new Map();
        const cols = new Set();
        for (const record of this.state.records) {
            const rowKey = rowField === "__count" ? "All" : this.key(textOf(record[rowField]) || "(empty)");
            const rowId = JSON.stringify(rowKey);
            if (!rows.has(rowId)) rows.set(rowId, { key: rowKey, label: rowField === "__count" ? "All" : (textOf(record[rowField]) || "(empty)"), records: [], byCol: new Map() });
            const group = rows.get(rowId);
            group.records.push(record);
            if (colField) {
                const colKey = this.key(textOf(record[colField]) || "(empty)");
                const colId = JSON.stringify(colKey);
                cols.add(colId);
                group.byCol.set(colId, [...(group.byCol.get(colId) || []), record]);
            }
        }
        const colIds = [...cols].sort();
        const rowList = [...rows.values()].map((row) => ({
            ...row,
            total: this.measureValue(row.records),
            cells: colIds.map((colId) => ({ colId, value: this.measureValue(row.byCol.get(colId) || []) })),
        }));
        const colLabels = new Map();
        for (const record of this.state.records) {
            if (!colField) continue;
            const colId = JSON.stringify(this.key(textOf(record[colField]) || "(empty)"));
            if (!colLabels.has(colId)) colLabels.set(colId, textOf(record[colField]) || "(empty)");
        }
        const colTotals = new Map();
        for (const colId of colIds) {
            const records = this.state.records.filter((record) => JSON.stringify(this.key(textOf(record[colField]) || "(empty)")) === colId);
            colTotals.set(colId, this.measureValue(records));
        }
        const grand = this.measureValue(this.state.records);
        return { rowField, colField, colIds, colLabels, rows: rowList, grand, colTotals };
    }
    decodeKey(value) {
        return typeof value === "string" ? value : this.readKey(value);
    }
}

