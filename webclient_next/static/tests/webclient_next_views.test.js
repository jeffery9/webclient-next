/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Real-browser compatibility tests for the WebClient Next views/form layer.
// The mock server produces Odoo 20 get_views/search_read/web_read/web_save
// responses; the addon components are mounted through Odoo's Hoot helpers.
import { describe, expect, queryAll, queryFirst, test, waitForNone } from "@odoo/hoot";
import {
    contains,
    defineModels,
    fields,
    MockServer,
    models,
    mountWithCleanup,
    onRpc,
} from "@web/../tests/web_test_helpers";
import { registry } from "@web/core/registry";
import { RecordForm } from "@webclient_next/js/web_form";
import { KanbanView, QWebTemplateView, RecordListView } from "@webclient_next/js/web_views";

class WcnPartner extends models.Model {
    _name = "webclient_next.test.partner";
    name = fields.Char({ string: "Partner Name" });
    _records = [{ id: 1, name: "Acme" }];
}

class WcnLine extends models.Model {
    _name = "webclient_next.test.line";
    name = fields.Char({ string: "Line Name" });
    qty = fields.Float({ string: "Quantity" });
    price_subtotal = fields.Float({ string: "Subtotal" });
    price_total = fields.Float({ string: "Total" });
    hidden_col = fields.Char({ string: "Hidden" });
    order_id = fields.Many2one({ relation: "webclient_next.test.order" });
    _records = [
        { id: 11, name: "Line A", qty: 2, price_subtotal: 20, price_total: 24, hidden_col: "x", order_id: 1 },
        { id: 12, name: "Line B", qty: 3, price_subtotal: 30, price_total: 36, hidden_col: "y", order_id: 1 },
    ];
}

class WcnOrder extends models.Model {
    _name = "webclient_next.test.order";
    name = fields.Char({ string: "Order Name" });
    amount = fields.Float({ string: "Amount" });
    count = fields.Integer({ string: "Count" });
    enabled = fields.Boolean({ string: "Enabled" });
    date = fields.Date({ string: "Date" });
    notes = fields.Html({ string: "Notes" });
    arch = fields.Text({ string: "View Architecture" });
    partner_id = fields.Many2one({ relation: "webclient_next.test.partner", string: "Partner" });
    state = fields.Selection({
        string: "State",
        selection: [
            ["draft", "Draft"],
            ["sale", "Sales Order"],
        ],
    });
    tax_mode = fields.Selection({
        string: "Tax Mode",
        selection: [
            ["tax_included", "Included"],
            ["tax_excluded", "Excluded"],
        ],
    });
    line_ids = fields.One2many({ string: "Lines", relation: "webclient_next.test.line" });
    _records = [
        { id: 1, name: "Alpha", amount: 10, count: 3, enabled: true, date: "2026-01-15", notes: "<p>Hello <b>World</b></p>", arch: `<t t-name="demo.card"><p>Hello</p></t>`, partner_id: 1, state: "sale", tax_mode: "tax_included", line_ids: [11, 12] },
        { id: 2, name: "Beta", amount: 20, count: 0, enabled: false, date: "2026-02-20", notes: false, arch: false, partner_id: false, state: "draft", tax_mode: "tax_excluded", line_ids: [] },
    ];
}

defineModels([WcnPartner, WcnOrder, WcnLine]);

describe.current.tags("desktop");

const elementTexts = (selector) => queryAll(selector).map((el) => el.textContent.trim());

test("addon uses its own field widgets when Odoo's native fields registry is present", async () => {
    // The unit-test setup bundle also loads Odoo's native field components,
    // whose relational-model Record contract the WebClient Next form adapter
    // does not implement. RecordField must fall back to its own widgets.
    const nativeFields = registry.category("fields").getEntries();
    expect(nativeFields.length).toBeGreaterThan(0);
    WcnOrder._views = {
        "form,false": `<form><sheet><group><field name="name"/><field name="state"/></group></sheet></form>`,
    };
    const form = await mountWithCleanup(RecordForm, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.form",
                params: { model: "webclient_next.test.order", res_id: 1 },
            },
        },
    });
    expect(form.state.error).toBe("");
    expect(form.state.loading).toBe(false);
    expect(queryFirst("input[name='name']").value).toBe("Alpha");
    expect(queryAll(".appweb-error").length).toBe(0);
});

test("list view renders records returned by get_views and search_read", async () => {
    WcnOrder._views = {
        "list,false": `<list limit="10" default_order="name asc">
            <field name="name"/>
            <field name="amount" sum="Total"/>
        </list>`,
        "search,false": `<search><field name="name"/></search>`,
    };
    const view = await mountWithCleanup(RecordListView, {
        props: {
            action: {
                type: "ir.actions.act_window",
                res_model: "webclient_next.test.order",
                views: [[false, "list"]],
                params: {},
            },
        },
    });
    expect(view.state.loading).toBe(false);
    expect(view.state.error).toBe("");
    expect(elementTexts(".appweb-list-table thead th")).toEqual(["Order Name", "Amount"]);
    expect(elementTexts(".appweb-list-table tbody td[data-field='name']")).toEqual(["Alpha", "Beta"]);
    expect(elementTexts(".appweb-list-table tbody td[data-field='amount']")).toEqual(["10", "20"]);
    expect(elementTexts(".appweb-meta")[0]).toBe("2 records");
    expect(elementTexts(".appweb-sum-row td .appweb-sum-value")).toEqual(["30"]);
});

test("list view optional column is hidden by default and toggled from the picker", async () => {
    WcnOrder._views = {
        "list,false": `<list>
            <field name="name"/>
            <field name="state" optional="hide"/>
        </list>`,
        "search,false": `<search/>`,
    };
    await mountWithCleanup(RecordListView, {
        props: {
            action: {
                type: "ir.actions.act_window",
                res_model: "webclient_next.test.order",
                views: [[false, "list"]],
                params: {},
            },
        },
    });
    expect(elementTexts(".appweb-list-table thead th")).toEqual(["Order Name"]);
    expect(queryAll("th[data-field='state']").length).toBe(0);
    await contains(".appweb-column-picker-item input").click();
    expect(elementTexts(".appweb-list-table thead th")).toEqual(["Order Name", "State"]);
    expect(queryAll("th[data-field='state']").length).toBe(1);
    expect(queryAll("tbody td[data-field='state']").length).toBe(2);
});

test("form view loads a record and renders an embedded one2many list", async () => {
    WcnOrder._views = {
        "form,false": `<form>
            <sheet>
                <group>
                    <field name="name"/>
                    <field name="state"/>
                </group>
                <field name="line_ids">
                    <list>
                        <field name="name"/>
                        <field name="qty" sum="Total"/>
                    </list>
                </field>
            </sheet>
        </form>`,
    };
    const form = await mountWithCleanup(RecordForm, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.form",
                params: { model: "webclient_next.test.order", res_id: 1 },
            },
        },
    });
    expect(form.state.loading).toBe(false);
    expect(form.state.error).toBe("");
    expect(queryFirst("input[name='name']").value).toBe("Alpha");
    expect(elementTexts(".x2many-table thead th")).toEqual(["Line Name", "Quantity", "Actions"]);
    expect(elementTexts(".x2many-table tbody td[data-column='name']")).toEqual(["Line A", "Line B"]);
    expect(elementTexts(".x2many-table tbody td[data-column='qty']")).toEqual(["2", "3"]);
    expect(queryAll(".x2many-table tbody tr").length).toBe(2);
});

test("form embedded x2many duplicate inherited columns keep unique keys and render in the browser", async () => {
    WcnOrder._views = {
        "form,false": `<form>
            <sheet>
                <field name="state"/>
                <field name="line_ids">
                    <list>
                        <field name="name" optional="hide"/>
                        <column column_invisible="parent.state != 'sale'">
                            <field name="price_subtotal" optional="show"/>
                        </column>
                        <column column_invisible="parent.state != 'sale'">
                            <field name="price_subtotal"/>
                            <field name="price_total" column_invisible="parent.tax_mode == 'tax_excluded'"/>
                        </column>
                        <column column_invisible="1"><field name="hidden_col"/></column>
                    </list>
                </field>
            </sheet>
        </form>`,
    };
    const form = await mountWithCleanup(RecordForm, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.form",
                params: { model: "webclient_next.test.order", res_id: 1 },
            },
        },
    });
    expect(form.state.error).toBe("");
    expect(form.state.loading).toBe(false);
    expect(elementTexts(".x2many-table thead th")).toEqual(["Subtotal", "Subtotal", "Total", "Actions"]);
    expect(queryAll(".x2many-table tbody tr").length).toBe(2);
    expect(elementTexts(".x2many-table tbody td[data-column='price_subtotal']")).toEqual([
        "20", "20", "30", "30",
    ]);
    expect(elementTexts(".x2many-table tbody td[data-column='price_total']")).toEqual([
        "24", "36",
    ]);
});

test("form edit and save round-trip through Odoo web_save and web_read", async () => {
    WcnOrder._views = {
        "form,false": `<form><sheet><group><field name="name"/><field name="amount"/></group></sheet></form>`,
    };
    await mountWithCleanup(RecordForm, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.form",
                params: { model: "webclient_next.test.order", res_id: 1 },
            },
        },
    });
    const input = queryFirst("input[name='name']");
    expect(input.value).toBe("Alpha");
    await contains("input[name='name']").edit("Gamma");
    expect(queryAll(".appweb-dirty").length).toBe(1);
    await contains(".appweb-toolbar .btn-primary").click();
    await waitForNone(".appweb-dirty");
    expect(MockServer.env["webclient_next.test.order"].browse(1)[0].name).toBe("Gamma");
    expect(queryAll(".appweb-error").length).toBe(0);
    expect(queryFirst("input[name='name']").value).toBe("Gamma");
});

test("form renders editable widgets driven by each field type", async () => {
    WcnOrder._views = {
        "form,false": `<form><sheet><group>
            <field name="name"/>
            <field name="state"/>
            <field name="enabled"/>
            <field name="date"/>
            <field name="amount"/>
            <field name="notes"/>
            <field name="partner_id"/>
        </group></sheet></form>`,
    };
    await mountWithCleanup(RecordForm, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.form",
                params: { model: "webclient_next.test.order", res_id: 1 },
            },
        },
    });
    expect(queryFirst("[data-field='name']").getAttribute("data-view-context")).toBe("form");
    expect(queryFirst("[data-field='name']").classList.contains("field-widget-resolved-char")).toBe(true);
    expect(queryFirst("[data-field='state']").classList.contains("field-widget-resolved-selection")).toBe(true);
    expect(queryFirst("input[name='name']").value).toBe("Alpha");
    expect(queryFirst("select[name='state']").value).toBe("sale");
    expect(queryFirst("[data-field='enabled'] input[type='checkbox']").checked).toBe(true);
    expect(queryFirst("input[name='date']").value).toBe("2026-01-15");
    expect(queryFirst("textarea[name='notes']").value).toBe("<p>Hello <b>World</b></p>");
    expect(queryFirst("input[name='amount']").value !== "").toBe(true);
    expect(queryFirst("[data-field='partner_id'] .many2one-input").value).toBe("Acme");
    expect(queryAll(".field-view-form .field-caption").length).toBeGreaterThan(0);
});

test("list renders the same fields as read-only type-specific cells", async () => {
    WcnOrder._views = {
        "list,false": `<list>
            <field name="name"/>
            <field name="state"/>
            <field name="enabled"/>
            <field name="date"/>
            <field name="notes"/>
            <field name="amount"/>
            <field name="partner_id"/>
        </list>`,
        "search,false": `<search><field name="name"/></search>`,
    };
    const view = await mountWithCleanup(RecordListView, {
        props: {
            action: {
                type: "ir.actions.act_window",
                res_model: "webclient_next.test.order",
                views: [[false, "list"]],
                params: {},
            },
        },
    });
    expect(view.state.loading).toBe(false);
    expect(view.state.error).toBe("");
    expect(queryAll(".appweb-list-table input, .appweb-list-table select, .appweb-list-table textarea").length).toBe(0);
    const stateCells = queryAll("tbody td[data-field='state'] .appweb-cell");
    expect(stateCells.length).toBe(2);
    expect(stateCells.every((cell) => cell.classList.contains("field-view-list"))).toBe(true);
    expect(stateCells.every((cell) => cell.classList.contains("field-widget-resolved-list-selection"))).toBe(true);
    expect(stateCells.every((cell) => cell.getAttribute("data-view-context") === "list")).toBe(true);
    expect(queryAll("[data-field='state'] .field-badge").length).toBe(0);
    expect(elementTexts("tbody td[data-field='state']")).toEqual(["Sales Order", "Draft"]);
    expect(elementTexts("tbody td[data-field='enabled'] .field-boolean-display")).toEqual(["✓", "✗"]);
    expect(elementTexts("tbody td[data-field='date']")).toEqual(["2026-01-15", "2026-02-20"]);
    expect(elementTexts("tbody td[data-field='notes']")).toEqual(["Hello World", ""]);
    expect(queryFirst("tbody td[data-field='name'] .appweb-cell").classList.contains("field-widget-resolved-list-char")).toBe(true);
    expect(queryAll("tbody tr")[0].querySelector("[data-field='partner_id'] .many2one-open-btn").textContent.trim()).toBe("Acme");
    expect(queryAll("tbody tr")[1].querySelectorAll("[data-field='partner_id'] .many2one-open-btn").length).toBe(0);
    expect(queryFirst("tbody tr").classList.contains("field-view-card")).toBe(false);
});

test("list uses badge for badge widget and falls back to the field type for incompatible widgets", async () => {
    WcnOrder._views = {
        "list,false": `<list>
            <field name="state" widget="badge"/>
            <field name="name" widget="progressbar"/>
            <field name="amount" widget="badge"/>
        </list>`,
        "search,false": `<search/>`,
    };
    await mountWithCleanup(RecordListView, {
        props: {
            action: {
                type: "ir.actions.act_window",
                res_model: "webclient_next.test.order",
                views: [[false, "list"]],
                params: {},
            },
        },
    });
    expect(elementTexts("tbody td[data-field='state'] .field-badge")).toEqual(["Sales Order", "Draft"]);
    expect(queryFirst("tbody td[data-field='name'] .appweb-cell").classList.contains("field-widget-resolved-list-char")).toBe(true);
    expect(elementTexts("tbody td[data-field='name']")).toEqual(["Alpha", "Beta"]);
    expect(queryAll("tbody .field-progressbar").length).toBe(0);
    expect(queryFirst("tbody td[data-field='amount'] .appweb-cell").classList.contains("field-widget-resolved-list-float")).toBe(true);
    expect(queryAll("tbody td[data-field='amount'] .field-badge").length).toBe(0);
    expect(elementTexts("tbody td[data-field='amount']")).toEqual(["10", "20"]);
});

test("kanban card renders the same fields with card-only appearance and behavior", async () => {
    WcnOrder._views = {
        "kanban,false": `<kanban default_group_by="state">
            <templates><t t-name="card">
                <field name="name"/>
                <field name="state"/>
                <field name="enabled"/>
                <field name="amount"/>
                <field name="partner_id"/>
            </t></templates>
        </kanban>`,
        "search,false": `<search/>`,
    };
    const view = await mountWithCleanup(KanbanView, {
        props: {
            action: {
                type: "ir.actions.act_window",
                res_model: "webclient_next.test.order",
                views: [[false, "kanban"]],
                params: {},
            },
        },
    });
    expect(view.state.loading).toBe(false);
    expect(view.state.error).toBe("");
    expect(queryAll(".kanban-card").length).toBe(2);
    expect(queryAll(".kanban-card .field-caption").length).toBe(0);
    expect(queryAll(".kanban-card input, .kanban-card select, .kanban-card textarea").length).toBe(0);
    const stateShells = queryAll(".kanban-card [data-field='state']");
    expect(stateShells.length).toBe(2);
    expect(stateShells.every((shell) => shell.classList.contains("field-view-card"))).toBe(true);
    expect(stateShells.every((shell) => shell.classList.contains("field-widget-resolved-card-selection"))).toBe(true);
    expect(stateShells.every((shell) => shell.getAttribute("data-view-context") === "card")).toBe(true);
    expect(elementTexts(".kanban-card [data-field='state'] .field-badge").sort()).toEqual(["Draft", "Sales Order"]);
    expect(elementTexts(".kanban-card [data-field='enabled'] .field-boolean-display")).toEqual(["✓"]);
    expect(elementTexts(".kanban-card-title").sort()).toEqual(["Alpha", "Beta"]);
    expect(elementTexts(".kanban-card [data-field='partner_id'] .many2one-open-btn")).toEqual(["Acme"]);
});

test("x2many row cells switch from list display to form editing in place", async () => {
    WcnOrder._views = {
        "form,false": `<form>
            <sheet>
                <field name="name"/>
                <field name="line_ids">
                    <list>
                        <field name="name"/>
                        <field name="qty"/>
                    </list>
                </field>
            </sheet>
        </form>`,
    };
    await mountWithCleanup(RecordForm, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.form",
                params: { model: "webclient_next.test.order", res_id: 1 },
            },
        },
    });
    const cells = queryAll(".x2many-table tbody td[data-column='name'] .field-shell");
    expect(cells.length).toBe(2);
    expect(cells.every((cell) => cell.classList.contains("field-view-list"))).toBe(true);
    expect(queryAll(".x2many-table input[name='name']").length).toBe(0);
    await contains(".x2many-table tbody tr.x2many-row td[data-column='name']").click();
    expect(queryAll(".x2many-table tr.x2many-row-editing").length).toBe(1);
    const editing = queryAll(".x2many-table tbody td[data-column='name'] .field-shell");
    expect(editing.some((cell) => cell.classList.contains("field-view-form"))).toBe(true);
    expect(queryAll(".x2many-table input[name='name']").length).toBe(1);
});

test("form renders settings app blocks with logo, title and notApp skip", async () => {
    WcnOrder._views = {
        "form,false": `<form>
            <app data-string="Ignored" string="General Settings" name="general_settings" logo="/base/static/description/settings.png">
                <div id="users"><field name="name"/></div>
            </app>
            <app name="hidden_app" string="Hidden App" notApp="1"><field name="amount"/></app>
        </form>`,
    };
    await mountWithCleanup(RecordForm, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.form",
                params: { model: "webclient_next.test.order", res_id: 1 },
            },
        },
    });
    expect(queryAll(".appweb-app").length).toBe(1);
    expect(queryFirst(".appweb-app").getAttribute("data-key")).toBe("general_settings");
    expect(queryFirst(".appweb-app").getAttribute("data-string")).toBe("General Settings");
    expect(queryFirst(".appweb-app-title").textContent).toBe("General Settings");
    expect(queryAll(".appweb-app-logo").length).toBe(1);
    expect(queryFirst(".appweb-app-logo").getAttribute("alt")).toBe("");
    expect(queryFirst(".appweb-app input[name='name']").value).toBe("Alpha");
    expect(queryAll(".appweb-app input[name='amount']").length).toBe(0);
});

test("form renders code fields with a bounded code editor mode", async () => {
    WcnOrder._views = {
        "form,false": `<form><sheet><group>
            <field name="arch" widget="code_ir_ui_view" options="{'mode': 'xml'}"/>
        </group></sheet></form>`,
    };
    await mountWithCleanup(RecordForm, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.form",
                params: { model: "webclient_next.test.order", res_id: 1 },
            },
        },
    });
    const editor = queryFirst("textarea[name='arch']");
    expect(editor.classList.contains("field-code-editor")).toBe(true);
    expect(editor.getAttribute("data-code-mode")).toBe("qweb");
    expect(editor.getAttribute("spellcheck")).toBe("false");
    expect(editor.value).toBe(`<t t-name="demo.card"><p>Hello</p></t>`);
    expect(queryAll("textarea[name='arch'] p").length).toBe(0);
    await contains("textarea[name='arch']").edit(`<t t-name="demo.card"><p>Edited</p></t>`);
    expect(queryAll(".appweb-dirty").length).toBe(1);
    await contains(".appweb-toolbar .btn-primary").click();
    await waitForNone(".appweb-dirty");
    expect(MockServer.env["webclient_next.test.order"].browse(1)[0].arch).toBe(`<t t-name="demo.card"><p>Edited</p></t>`);
});

test("list renders code fields read-only with the code mode", async () => {
    WcnOrder._views = {
        "list,false": `<list><field name="arch" widget="code"/></list>`,
        "search,false": `<search/>`,
    };
    await mountWithCleanup(RecordListView, {
        props: {
            action: {
                type: "ir.actions.act_window",
                res_model: "webclient_next.test.order",
                views: [[false, "list"]],
                params: {},
            },
        },
    });
    const cell = queryFirst("tbody td[data-field='arch'] .list-code");
    expect(cell.getAttribute("data-code-mode")).toBe("qweb");
    expect(cell.textContent).toBe(`<t t-name="demo.card"><p>Hello</p></t>`);
    expect(queryAll("tbody td[data-field='arch'] textarea").length).toBe(0);
});

test("qweb template view shows bounded source and sandboxed preview", async () => {
    onRpc("ir.ui.view", "app_qweb_template", ({ kwargs }) => {
        expect(kwargs.view_id).toBe(276);
        return {
            id: 276, name: "http_routing.400", key: "http_routing.400", model: "",
            type: "qweb", arch: `<t t-name="http_routing.400"><b t-out="value"/></t>`,
            truncated: false, inherit_id: false, inherit_key: "",
        };
    });
    onRpc("ir.ui.view", "app_qweb_preview", ({ kwargs }) => {
        expect(kwargs.view_id).toBe(276);
        return { ok: true, error: "", html: "<p>Hello <b>World</b></p>", truncated: false };
    });
    const view = await mountWithCleanup(QWebTemplateView, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.qweb",
                id: 77,
                params: { view_id: 276 },
            },
        },
    });
    await waitForNone(".appweb-loading");
    expect(view.state.error).toBe("");
    expect(elementTexts(".appweb-qweb-template-meta")).toEqual(["#276 · http_routing.400"]);
    const source = queryFirst(".appweb-qweb-source");
    expect(source.getAttribute("data-view-id")).toBe("276");
    expect(source.textContent).toBe(`<t t-name="http_routing.400"><b t-out="value"/></t>`);
    expect(queryAll(".appweb-qweb-source b").length).toBe(0);
    const previewButton = queryAll("button").find((button) => button.textContent.trim() === "Preview");
    await contains(previewButton).click();
    await waitForNone(".appweb-loading");
    const iframe = queryFirst("iframe.appweb-qweb-preview");
    expect(iframe.getAttribute("sandbox")).toBe("");
    expect(iframe.getAttribute("srcdoc")).toBe("<p>Hello <b>World</b></p>");
    expect(queryAll("iframe.appweb-qweb-preview").length).toBe(1);
});

test("qweb template view supports key lookup and surfaces preview errors", async () => {
    onRpc("ir.ui.view", "app_qweb_template", ({ kwargs }) => {
        expect(kwargs.key).toBe("base.contact_name");
        return {
            id: 91, name: "Contact Name", key: "base.contact_name", model: "",
            type: "qweb", arch: `<t t-name="base.contact_name"><span t-out="name"/></t>`,
            truncated: true, inherit_id: false, inherit_key: "",
        };
    });
    onRpc("ir.ui.view", "app_qweb_preview", ({ kwargs }) => {
        expect(kwargs.key).toBe("base.contact_name");
        return { ok: false, error: "RuntimeError: request not bound", html: "", truncated: false };
    });
    const view = await mountWithCleanup(QWebTemplateView, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.qweb",
                id: 78,
                params: { key: "base.contact_name" },
            },
        },
    });
    await waitForNone(".appweb-loading");
    expect(view.state.template.id).toBe(91);
    expect(queryAll(".appweb-warning").length).toBe(1);
    const previewButton = queryAll("button").find((button) => button.textContent.trim() === "Preview");
    await contains(previewButton).click();
    await waitForNone(".appweb-loading");
    expect(elementTexts(".appweb-qweb-preview-error")).toEqual(["RuntimeError: request not bound"]);
    expect(queryAll("iframe.appweb-qweb-preview").length).toBe(0);
});

test("qweb template view requires a template identifier", async () => {
    const view = await mountWithCleanup(QWebTemplateView, {
        props: {
            action: {
                type: "ir.actions.client",
                tag: "webclient_next.qweb",
                id: 79,
                params: {},
            },
        },
    });
    await waitForNone(".appweb-loading");
    expect(view.state.error).toBe("No QWeb template selected.");
    expect(elementTexts(".appweb-qweb-error")).toEqual(["No QWeb template selected."]);
});
