// SPDX-License-Identifier: MIT OR Apache-2.0
// Replay of the Odoo get_views -> WebClient Next form description module
// (web_form_meta.js). No @odoo / @web imports: runs in plain Node with no DOM.
import { isDeepStrictEqual, inspect } from "node:util";
import { ClientError, effectiveField, effectiveNodes, evalExpressionAst, isTruthy, relationQuery, attachSubviews, columnVisible, occurrenceFields } from "../static/src/js/web_forms_pure.js";
import {
    normalizeSelection, parseFieldMetadata, parseExpressionAst, parsePythonLiteral,
    parseXml, parseArchOptions, buildFormView, buildListView,
    describeRelated, describeFormResponse, parseSearchPanel, searchPanelFromArch,
    viewFieldCatalogue, buildPivotView, buildGraphView, buildCalendarView,
    buildKanbanView, buildHierarchyView, buildActivityView, buildGanttView,
    buildGridView, buildQwebView, describeViewResponse, buildSearchView,
} from "../static/src/js/web_form_meta.js";

const checks = [];
const check = (name, got, want) => {
    const ok = isDeepStrictEqual(got, want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${inspect(got, { depth: 8 })} want ${inspect(want, { depth: 8 })}`);
};
const ok = (name, value) => check(name, Boolean(value), true);
const throws = (name, fn, code) => {
    try { fn(); checks.push({ name, ok: false }); console.error(`  FAIL ${name}: no throw`); }
    catch (error) {
        const good = !code || (error instanceof ClientError && error.code === code);
        checks.push({ name, ok: good });
        if (!good) console.error(`  FAIL ${name}: code=${error.code} msg=${error.message}`);
    }
};

// ---- normalizeSelection / parseFieldMetadata ------------------------------------------
check("normalizeSelection pairs", normalizeSelection([["draft", "Draft"], ["done", "Done"]]), [["draft", "Draft"], ["done", "Done"]]);
check("normalizeSelection objects", normalizeSelection([{ value: 10, label: "Ten" }, { value: "x" }]), [["10", "Ten"], ["x", "x"]]);
check("normalizeSelection null", normalizeSelection(null), null);
throws("normalizeSelection rejects non-list", () => normalizeSelection("bad"), "server");

const rawFields = {
    name: { type: "char", string: "Name", required: true },
    note: { type: "text", string: "Note", help: "Some help" },
    active: { type: "boolean", string: "Active" },
    state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["done", "Done"]], required: true },
    amount: { type: "monetary", string: "Amount", digits: [16, 2], currency_field: "currency_id" },
    currency_id: { type: "many2one", string: "Currency", relation: "res.currency", readonly: true },
    ratio: { type: "float", string: "Ratio", digits: [8, 4] },
    partner_id: { type: "many2one", string: "Partner", relation: "res.partner" },
    tag_ids: { type: "many2many", string: "Tags", relation: "res.partner.category" },
    line_ids: { type: "one2many", string: "Lines", relation: "x.line", relation_field: "parent_id" },
    when: { type: "datetime", string: "When" },
};
const meta = parseFieldMetadata("x.test", rawFields);
ok("meta has all fields and id", meta.has("name") && meta.has("line_ids") && meta.has("id"));
check("meta char flags", meta.get("name").kind, "char");
check("meta char required", meta.get("name").required, true);
check("meta selection normalized", meta.get("state").selection, [["draft", "Draft"], ["done", "Done"]]);
check("meta relation", meta.get("partner_id").relation, "res.partner");
check("meta relationField", meta.get("line_ids").relationField, "parent_id");
check("meta help option", meta.get("note").options.help, "Some help");
check("meta digits option", meta.get("amount").options.digits, [16, 2]);
check("meta currency_field option", meta.get("amount").options.currency_field, { model: "x.test", name: "currency_id" });
check("meta ratio digits option", meta.get("ratio").options.digits, [8, 4]);
check("meta synthesized id", { kind: meta.get("id").kind, readonly: meta.get("id").readonly, label: meta.get("id").label }, { kind: "integer", readonly: true, label: "ID" });
check("meta null selection for non-selection", meta.get("name").selection, null);
check("meta null relation for scalar", meta.get("name").relation, null);
throws("parseFieldMetadata rejects missing payload", () => parseFieldMetadata("x.test", null), "server");

// ---- parseExpressionAst ----------------------------------------------------------------
ok("ast missing returns null", parseExpressionAst("") === null);
ok("ast call rejected", parseExpressionAst("foo()") === null);
const contextGetDoc = parseExpressionAst("context.get('hide_hidden', False)");
check("ast context.get call evaluated", [
    Boolean(contextGetDoc),
    contextGetDoc ? isTruthy(evalExpressionAst(contextGetDoc, { context: { hide_hidden: true } })) : null,
    contextGetDoc ? isTruthy(evalExpressionAst(contextGetDoc, { context: {} })) : null,
], [true, true, false]);
const conditionalDoc = parseExpressionAst("'yes' if active else 'no'");
const nestedConditionalDoc = parseExpressionAst("a == (b if b != a else (c or a))");
const builtinDoc = parseExpressionAst("bool(compute) and store");
ok("ast conditional parsed", conditionalDoc && conditionalDoc.nodes.some((node) => node.kind === "if_exp"));
ok("ast nested conditional parsed", Boolean(nestedConditionalDoc));
ok("ast builtin call parsed", builtinDoc && builtinDoc.nodes.some((node) => node.kind === "call"));
check("ast conditional evaluated", [evalExpressionAst(conditionalDoc, { active: true }).value, evalExpressionAst(conditionalDoc, { active: false }).value], ["yes", "no"]);
check("ast nested conditional evaluated", [
    isTruthy(evalExpressionAst(nestedConditionalDoc, { a: 3, b: 3, c: 3 })),
    isTruthy(evalExpressionAst(nestedConditionalDoc, { a: 1, b: 3, c: 1 })),
], [true, false]);
check("ast builtin call evaluated", [
    isTruthy(evalExpressionAst(builtinDoc, { compute: true, store: true })),
    isTruthy(evalExpressionAst(builtinDoc, { compute: false, store: true })),
    isTruthy(evalExpressionAst(builtinDoc, { compute: true, store: false })),
], [true, false, false]);
ok("ast unknown call still rejected", parseExpressionAst("foo(x)") === null);
ok("ast subscript rejected", parseExpressionAst("doc['state'] == 'done'") === null);
ok("ast trailing rejected", parseExpressionAst("state == 'done' extra") === null);
const astFields = [
    { name: "state", kind: "selection", label: "State", selection: [["draft", "Draft"], ["done", "Done"]], readonly: false, required: false, invisible: false },
    { name: "amount", kind: "float", label: "Amount", readonly: false, required: false, invisible: false },
    { name: "active", kind: "boolean", label: "Active", readonly: false, required: false, invisible: false },
    { name: "partner", kind: "many2one", label: "Partner", relation: "res.partner", readonly: false, required: false, invisible: false },
];
const invisibleOf = (source, values) => effectiveField(
    { name: "probe", label: "Probe", modifiers: { invisible: parseExpressionAst(source) } }, astFields, values,
).invisible;
check("ast equality", invisibleOf("state == 'done'", { state: "done" }), true);
check("ast inequality", invisibleOf("state != 'done'", { state: "done" }), false);
check("ast and", invisibleOf("state == 'done' and amount > 5", { state: "done", amount: 6 }), true);
check("ast or false", invisibleOf("state == 'draft' or amount > 9", { state: "done", amount: 6 }), false);
check("ast not", invisibleOf("not active", { active: false }), true);
check("ast in list", invisibleOf("state in ['draft', 'new']", { state: "draft" }), true);
check("ast not in list", invisibleOf("state not in ['draft', 'new']", { state: "done" }), true);
check("ast false literal", invisibleOf("state == False", { state: false }), true);
check("ast is true", invisibleOf("active is True", { active: true }), true);
check("ast many2one id compare", invisibleOf("partner == 3", { partner: { id: 3, display_name: "P" } }), true);
check("ast not many2one", invisibleOf("not partner", { partner: false }), true);
check("ast negative float", invisibleOf("amount < -1.5", { amount: -2 }), true);
check("ast bool literal", invisibleOf("active == False", { active: false }), true);
const attrDoc = parseExpressionAst("partner.display_name == 'P'");
ok("ast attribute parsed", attrDoc && attrDoc.nodes.some((node) => node.kind === "attribute"));
const astDoc = parseExpressionAst("state == 'done' and amount >= 10");
ok("ast document has nodes and height", astDoc && Array.isArray(astDoc.nodes) && astDoc.nodes.length > 0 && astDoc.height >= 1);

// ---- parsePythonLiteral ----------------------------------------------------------------
check("literal dict", parsePythonLiteral("{'a': 1, 'b': 'x', 'c': True, 'd': None}"), { a: 1, b: "x", c: true, d: null });
check("literal list", parsePythonLiteral("[1, -2, 'three']"), [1, -2, "three"]);
check("literal tuple", parsePythonLiteral("('a', 2)"), ["a", 2]);
ok("literal invalid", parsePythonLiteral("{bad") === undefined);
ok("literal non-string", parsePythonLiteral(5) === undefined);

// ---- parseXml --------------------------------------------------------------------------
const doc = parseXml(`<?xml version="1.0"?>
<!-- comment -->
<form string="A &amp; B" invisible="amount &gt; 10">
    <field name="x" readonly="1"/>
    <field name="y" invisible="amount > 10 &amp;&amp; state == 'draft'"/>
    <group><![CDATA[<not-a-tag>]]></group>
    <!-- inner -->
</form>`);
check("xml root tag", doc.tag, "form");
check("xml entity decode", doc.attrs.string, "A & B");
check("xml comparison entity decode", doc.attrs.invisible, "amount > 10");
check("xml child count", doc.children.filter((child) => child.tag !== "#text").length, 3);
check("xml self closing", doc.children.find((c) => c.tag === "field" && c.attrs.name === "x").attrs, { name: "x", readonly: "1" });
check("xml raw > inside attr", doc.children.find((c) => c.tag === "field" && c.attrs.name === "y").attrs.invisible, "amount > 10 && state == 'draft'");
ok("xml cdata text", doc.children.find((c) => c.tag === "group").children.some((c) => c.tag === "#text" && c.text.includes("<not-a-tag>")));
throws("xml mismatched tags", () => parseXml("<form><field></form>"), "server");
throws("xml unclosed", () => parseXml("<form><field name=\"x\">"), "server");
throws("xml missing root", () => parseXml("   "), "server");
throws("xml trailing", () => parseXml("<form></form><x/>"), "server");
throws("xml unquoted attr", () => parseXml("<form a=1/>"), "server");

// ---- parseArchOptions ------------------------------------------------------------------
const optionFields = parseFieldMetadata("x.test", rawFields);
const opt1 = parseArchOptions({ placeholder: "Type here", nolabel: "1", rows: "4", no_create: "true" }, rawFields.partner_id, "x.test", optionFields);
check("arch options flags and texts", { placeholder: opt1.placeholder, nolabel: opt1.nolabel, rows: opt1.rows, no_create: opt1.no_create }, { placeholder: "Type here", nolabel: true, rows: 4, no_create: true });
const opt2 = parseArchOptions({ options: "{'no_open': True, 'help': 'Pick one'}" }, rawFields.partner_id, "x.test", optionFields);
check("arch options literal", { no_open: opt2.no_open, help: opt2.help }, { no_open: true, help: "Pick one" });
const opt3 = parseArchOptions({ options: "{'unknown_option': 1}" }, rawFields.partner_id, "x.test", optionFields);
check("arch options fallback keeps safe attrs", { help: opt3.help, bad: opt3.unknown_option }, { help: undefined, bad: undefined });
const opt4 = parseArchOptions({ placeholder: "Keep", options: "{'bogus': 1}" }, rawFields.partner_id, "x.test", optionFields);
check("arch options invalid literal keeps placeholder", opt4.placeholder, "Keep");
const optRel = parseArchOptions({ domain: "[('state', '=', 'draft')]", context: "{'active_test': False}" }, rawFields.partner_id, "x.test", optionFields);
ok("arch domain/context stored as wire AST", optRel.domain && optRel.domain.schema === 1 && Array.isArray(optRel.domain.nodes) && optRel.context && optRel.context.schema === 1);
const relField = { ...optionFields.get("partner_id"), options: optRel };
const relQuery = relationQuery(relField, {}, { lang: "en_US" }, optionFields);
check("relationQuery evaluates arch domain", relQuery.domain, [["state", "=", "draft"]]);
check("relationQuery merges arch context", relQuery.context, { lang: "en_US", active_test: false });
const optBadRel = parseArchOptions({ domain: "foo()" }, rawFields.partner_id, "x.test", optionFields);
ok("unsupported arch domain omitted", optBadRel.domain === undefined);
const codeRawFields = { arch: { type: "text", string: "Arch" } };
const codeOptionFields = parseFieldMetadata("x.test", codeRawFields);
const optMode = parseArchOptions({ options: "{'mode': 'xml'}" }, codeRawFields.arch, "x.test", codeOptionFields);
check("arch options code mode", optMode.mode, "xml");
const optBadMode = parseArchOptions({ options: "{'mode': 'bogus'}" }, codeRawFields.arch, "x.test", codeOptionFields);
check("arch options invalid code mode dropped", optBadMode.mode, undefined);
const htmlFields = parseFieldMetadata("x.test", { body: { type: "html", string: "Body" } });
const optHtmlHeight = parseArchOptions({ options: "{'height': 120}" }, { type: "html", string: "Body" }, "x.test", htmlFields);
check("arch options html height", optHtmlHeight.height, 120);
const optHeightBad = parseArchOptions({ options: "{'height': 'tall'}" }, { type: "html", string: "Body" }, "x.test", htmlFields);
check("arch options html bad height dropped", optHeightBad.height, undefined);
const optLowerBool = parseArchOptions({ options: "{'codeview': true, 'height': 112, 'resizable': true, 'bad': false, 'none': null}" }, { type: "html", string: "Body" }, "x.test", htmlFields);
check("arch options lowercase json literals", optLowerBool.height, 112);
check("parsePythonLiteral json booleans", parsePythonLiteral("{'a': true, 'b': false, 'c': null}"), { a: true, b: false, c: null });
check("parsePythonLiteral python booleans", parsePythonLiteral("{'a': True, 'b': False, 'c': None}"), { a: true, b: false, c: null });

// ---- buildFormView ---------------------------------------------------------------------
const arch = `<form string="Test" edit_mode="edit">
  <header>
    <button name="action_confirm" type="object" string="Confirm" class="btn-primary" invisible="state == 'done'"/>
    <button name="action_wizard" type="action" string="Wizard"/>
    <field name="state" widget="statusbar" statusbar_visible="draft,done"/>
  </header>
  <sheet>
    <div class="oe_button_box"><button name="action_stats" type="object" class="oe_stat_button" string="Stats"/></div>
    <div class="oe_title"><h1><field name="name" placeholder="Name"/></h1></div>
    <group string="Main" col="4">
      <label for="partner_id" string="Customer"/>
      <field name="partner_id" readonly="state == 'done'" no_create="1"/>
      <field name="amount"/>
      <field name="tag_ids" widget="many2many_tags"/>
      <field name="active"/>
      <field name="missing_field"/>
    </group>
    <notebook>
      <page name="lines" string="Lines">
        <field name="line_ids" readonly="state == 'done'">
          <list><field name="id"/><field name="name"/></list>
          <form><field name="name"/></form>
        </field>
      </page>
      <page name="hidden" string="Hidden" invisible="not active"/>
    </notebook>
    <separator string="End"/>
    <field name="note" nolabel="1" force_save="1" required="1"/>
    <field name="when" widget="datetime"/>
    <chatter/>
  </sheet>
  <footer><button special="cancel" string="Close"/></footer>
</form>`;
const built = describeFormResponse("x.test", {
    views: { form: { arch, id: 7 } },
    models: { "x.test": { fields: rawFields } },
});
check("form view type/mode/id", { type: built.view.type, mode: built.view.mode, id: built.view.id, editMode: built.view.editMode }, { type: "form", mode: "record", id: 7, editMode: "edit" });
check("form root kinds", built.view.nodes[0].children.map((n) => n.kind), ["header", "sheet", "footer"]);
const header = built.view.nodes[0].children[0];
check("header children", header.children.map((n) => n.kind), ["button", "button", "field"]);
const confirm = header.children[0];
check("button object", { name: confirm.name, type: confirm.buttonType, label: confirm.label, className: confirm.className, stat: confirm.stat }, { name: "action_confirm", type: "object", label: "Confirm", className: "btn-primary", stat: false });
ok("button invisible expression", confirm.invisible && Array.isArray(confirm.invisible.nodes));
check("button action type", header.children[1].buttonType, "action");
const stateField = header.children[2];
check("statusbar field", { name: stateField.field.name, widget: stateField.widget, visible: stateField.field.statusbarVisible }, { name: "state", widget: "statusbar", visible: ["draft", "done"] });
const sheet = built.view.nodes[0].children[1];
const buttonBox = sheet.children[0];
check("button box", { kind: buttonBox.kind, stat: buttonBox.children[0].stat }, { kind: "button_box", stat: true });
const title = sheet.children[1];
check("title wrappers", { kind: title.kind, heading: title.children[0].kind, level: title.children[0].level }, { kind: "title", heading: "heading", level: 1 });
const group = sheet.children[2];
check("group", { kind: group.kind, label: group.label, columns: group.columns, colspan: group.colspan }, { kind: "group", label: "Main", columns: 4, colspan: 4 });
check("group children", group.children.map((n) => n.kind === "field" ? n.field.name : n.kind), ["partner_id", "amount", "tag_ids", "active"]);
const partner = group.children[0];
check("label override + readonly bool + ast", { label: partner.label, readonly: partner.field.readonly, nolabel: partner.nolabel, no_create: partner.field.options.no_create }, { label: "Customer", readonly: false, nolabel: false, no_create: true });
ok("readonly modifier ast", partner.field.modifiers && partner.field.modifiers.readonly && Array.isArray(partner.field.modifiers.readonly.nodes));
const omittedMissing = !built.view.fields.some((field) => field.name === "missing_field");
ok("missing field skipped + warning", omittedMissing && built.warnings.some((warning) => warning.includes("missing_field")));
const tagField = group.children[2];
check("m2m widget", { kind: tagField.field.kind, widget: tagField.widget, relation: tagField.field.relation }, { kind: "many2many", widget: "many2many_tags", relation: "res.partner.category" });
const notebook = sheet.children[3];
check("notebook pages", notebook.children.map((p) => [p.kind, p.name, p.label]), [["page", "lines", "Lines"], ["page", "hidden", "Hidden"]]);
const linesPage = notebook.children[0];
const linesField = linesPage.children[0];
check("x2many occurrence widget", { name: linesField.field.name, widget: linesField.widget, kind: linesField.field.kind }, { name: "line_ids", widget: "one2many", kind: "one2many" });
ok("x2many modifiers present", linesField.field.modifiers && linesField.field.modifiers.readonly);
const hiddenPage = notebook.children[1];
ok("page invisible ast", hiddenPage.invisible && Array.isArray(hiddenPage.invisible.nodes));
const separator = sheet.children[4];
check("separator", { kind: separator.kind, label: separator.label }, { kind: "separator", label: "End" });
const noteField = sheet.children[5];
check("field flags", { nolabel: noteField.nolabel, forceSave: noteField.field.forceSave, required: noteField.field.required }, { nolabel: true, forceSave: true, required: true });
ok("field options nolabel", noteField.field.options.nolabel === true);
const whenField = sheet.children[6];
check("datetime widget", { kind: whenField.field.kind, widget: whenField.widget }, { kind: "datetime", widget: "datetime" });
const chatter = sheet.children[7];
check("chatter node", chatter.kind, "chatter");
check("chatter default arch flags", [
    chatter.reloadOnPost, chatter.reloadOnActivity, chatter.reloadOnFollower,
    chatter.reloadOnAttachment, chatter.openAttachments,
], [false, false, false, false, false]);
check("form has_activities defaults false", built.view.hasActivities, false);
const mailBuilt = describeFormResponse("x.test", {
    views: {
        form: {
            arch: `<form>
                <sheet><field name="name"/></sheet>
                <chatter reload_on_post="1" reload_on_activity="true" reload_on_follower="1" reload_on_attachment="1" open_attachments="1"/>
            </form>`,
            id: 11,
        },
    },
    models: { "x.test": { fields: rawFields, has_activities: true } },
});
const mailChatter = mailBuilt.view.nodes[0].children[1];
check("form has_activities from response model", mailBuilt.view.hasActivities, true);
check("chatter arch flags parsed", {
    kind: mailChatter.kind,
    reloadOnPost: mailChatter.reloadOnPost,
    reloadOnActivity: mailChatter.reloadOnActivity,
    reloadOnFollower: mailChatter.reloadOnFollower,
    reloadOnAttachment: mailChatter.reloadOnAttachment,
    openAttachments: mailChatter.openAttachments,
}, {
    kind: "chatter",
    reloadOnPost: true,
    reloadOnActivity: true,
    reloadOnFollower: true,
    reloadOnAttachment: true,
    openAttachments: true,
});
const oeChatter = buildFormView("x.test", `<form><sheet><div class="oe_chatter" reload_on_post="0" open_attachments="0"/></sheet></form>`, optionFields).view;
const oeChatterNode = oeChatter.nodes[0].children[0].children[0];
check("oe_chatter div parsed without flags", [oeChatterNode.kind, oeChatterNode.reloadOnPost, oeChatterNode.openAttachments], ["chatter", false, false]);
const noActivities = buildFormView("x.test", `<form><sheet><field name="name"/></sheet><chatter/></form>`, optionFields).view;
check("form has_activities false when model omits it", noActivities.hasActivities, false);
const footer = built.view.nodes[0].children[2];
check("footer special button", { kind: footer.kind, buttonType: footer.children[0].buttonType, special: footer.children[0].special }, { kind: "footer", buttonType: "object", special: "cancel" });
const dialogButtonBuilt = buildFormView("x.test", `<form>
  <footer>
    <button name="action_save" type="object" string="Save" close="1" context="{'mail_activity_quick_update': True}"/>
    <button special="cancel"/>
  </footer>
</form>`, optionFields).view;
const dialogButtons = dialogButtonBuilt.nodes[0].children[0].children;
check("button close and context attributes", {
    close: dialogButtons[0].close,
    context: dialogButtons[0].context,
    specialClose: dialogButtons[1].close,
    special: dialogButtons[1].special,
    specialLabel: dialogButtons[1].label,
}, {
    close: true,
    context: "{'mail_activity_quick_update': True}",
    specialClose: false,
    special: "cancel",
    specialLabel: "",
});
check("form fields include required dependencies and id", ["name", "state", "amount", "active", "line_ids", "id"].every((name) => built.view.fields.some((field) => field.name === name)), true);
const stateOccurrence = built.view.fields.find((field) => field.name === "state");
ok("visible occurrence keeps its presentation", stateOccurrence && stateOccurrence.readonly === false && stateOccurrence.invisible === false);
const depBuilt = buildFormView("x.test", `<form><field name="name" invisible="active == False"/></form>`, optionFields);
const depActive = depBuilt.view.fields.find((field) => field.name === "active");
ok("modifier dependency field is readonly/invisible/not forced", depActive && depActive.readonly === true && depActive.invisible === true && depActive.forceSave === false);
ok("base metadata map retains original readonly for currency", built.fields.get("currency_id").readonly === true);
check("no unsupported warnings for clean arch except missing", built.warnings.filter((w) => !w.includes("missing_field")), []);

const badModifierArch = `<form><field name="name" invisible="foo()"/></form>`;
const bad = buildFormView("x.test", badModifierArch, optionFields);
ok("unsupported expression warns", bad.warnings.some((w) => w.includes("Unsupported invisible expression")));
ok("unsupported expression leaves no modifier", !bad.view.nodes[0].children[0].field.modifiers);
throws("buildFormView rejects non-form root", () => buildFormView("x.test", "<list><field name='name'/></list>", optionFields), "server");

const appBuilt = buildFormView("x.settings", `<form>
    <app data-string="General Settings" string="General Settings" name="general_settings" logo="/base/static/description/settings.png">
        <div id="users"><field name="name"/></div>
    </app>
</form>`, optionFields);
const appNode = appBuilt.view.nodes[0].children[0];
check("form app node", {
    kind: appNode.kind, name: appNode.name, label: appNode.label, logo: appNode.logo,
    children: appNode.children.map((node) => node.kind),
}, { kind: "app", name: "general_settings", label: "General Settings", logo: "/base/static/description/settings.png", children: ["container"] });
ok("form app children contribute fields", occurrenceFields(appNode.children).some((field) => field.name === "name"));
const appFallback = buildFormView("x.settings", `<form>
    <app name="hidden_app" string="Hidden" notApp="1"><field name="name"/></app>
    <app name="sale" data-string="Sales"><field name="name"/></app>
    <app name="base" string="Base" invisible="1 == 0"><field name="name"/></app>
</form>`, optionFields);
check("form app skip notApp and logo fallback", appFallback.view.nodes[0].children.map((node) => [node.kind, node.name, node.label, node.logo]), [
    ["app", "sale", "Sales", "/sale/static/description/icon.png"],
    ["app", "base", "Base", "/base/static/description/icon.png"],
]);
ok("form app invisible condition ast", Boolean(appFallback.view.nodes[0].children[1].invisible));

const blockBuilt = buildFormView("x.settings", `<form>
    <app data-string="Inventory" string="Inventory" name="stock">
        <block title="Operations" name="operations_setting_container">
            <setting id="process_transfers"><field name="name"/></setting>
        </block>
        <block id="traceability" string="Traceability" invisible="1 == 0"><field name="name"/></block>
    </app>
</form>`, optionFields);
const blockNodes = blockBuilt.view.nodes[0].children[0].children;
check("form block node", blockNodes.map((node) => ({
    kind: node.kind, name: node.name, label: node.label, children: node.children.map((child) => child.kind),
})), [
    { kind: "block", name: "operations_setting_container", label: "Operations", children: ["setting"] },
    { kind: "block", name: "traceability", label: "Traceability", children: ["field"] },
]);
const settingNode = blockNodes[0].children[0];
const settingField = settingNode.children[0];
check("form setting node", {
    kind: settingNode.kind, id: settingNode.id, label: settingNode.label, help: settingNode.help,
    fieldKey: settingNode.fieldKey === settingField.key, booleanField: settingNode.booleanField,
    showLabel: settingNode.showLabel, fieldLabelHidden: settingField.field.nolabel,
}, {
    kind: "setting", id: "process_transfers", label: "Name", help: "",
    fieldKey: true, booleanField: false, showLabel: true, fieldLabelHidden: true,
});
const booleanSettingBuilt = buildFormView("x.settings", `<form>
    <app name="base" string="Base">
        <block title="Options">
            <setting id="toggle" string="Enable feature" help="Turn it on" title="Tip">
                <field name="active"/>
                <button string="Configure" type="object" name="configure"/>
            </setting>
            <setting id="named" string="Hidden label"><field name="active" nolabel="1"/></setting>
        </block>
    </app>
</form>`, optionFields);
const booleanSettings = booleanSettingBuilt.view.nodes[0].children[0].children[0].children;
check("form setting boolean and nolabel", booleanSettings.map((node) => [
    node.kind, node.label, node.help, node.title, node.booleanField, node.showLabel,
    node.children.map((child) => child.kind),
]), [
    ["setting", "Enable feature", "Turn it on", "Tip", true, true, ["field", "button"]],
    ["setting", "Hidden label", "", "", true, false, ["field"]],
]);
ok("form setting invisible condition ast", Boolean(buildFormView("x.settings", `<form><setting invisible="1 == 0"><field name="name"/></setting></form>`, optionFields).view.nodes[0].children[0].invisible));
ok("form block invisible condition ast", Boolean(blockNodes[1].invisible));
ok("form block children contribute fields", occurrenceFields(blockNodes).some((field) => field.name === "name"));

// ---- readonly / required / invisible attributes (static and expressions) ----------------
const policyFields = {
    name: { type: "char", string: "Name" },
    state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["done", "Done"]] },
    active: { type: "boolean", string: "Active" },
    partner_id: { type: "many2one", string: "Partner", relation: "x.partner" },
    duplicate_ids: { type: "many2many", string: "Duplicates", relation: "x.partner" },
    hide: { type: "boolean", string: "Hide" },
};
const policyBuilt = buildFormView("x.policy", `<form>
    <group invisible="hide"><field name="active"/></group>
    <group><field name="name" readonly="state != 'draft'" required="state == 'draft'" invisible="not partner_id"/></group>
    <field name="duplicate_ids" invisible="duplicate_ids.length > 1"/>
    <field name="state" invisible="context.get('hide_state')"/>
    <field name="partner_id" invisible="1"/>
</form>`, policyFields);
const policyGroup = policyBuilt.view.nodes[0].children[0];
check("form group invisible ast + dependency", [policyGroup.invisible && Array.isArray(policyGroup.invisible.nodes), policyBuilt.view.fields.some((field) => field.name === "hide")], [true, true]);
const policyName = policyBuilt.view.nodes[0].children[1].children[0];
check("form field modifier attrs parsed", [
    Boolean(policyName.field.modifiers.readonly), Boolean(policyName.field.modifiers.required), Boolean(policyName.field.modifiers.invisible),
    Boolean(policyBuilt.view.nodes[0].children[3].field.modifiers.invisible),
], [true, true, true, true]);
check("form static invisible field flag", policyBuilt.view.nodes[0].children[4].field.invisible, true);
const policyOff = effectiveNodes(policyBuilt.view.nodes, policyBuilt.view.fields, { hide: true, state: "draft", active: false, partner_id: [5, "Partner"], duplicate_ids: [[1, "a"]] }, false, { context: { hide_state: true } });
check("effectiveNodes group invisible", [policyOff[0].children[0].hidden, policyOff[0].children[0].children[0].field.invisible], [true, true]);
check("effectiveNodes context modifier + static visible group", [
    policyOff[0].children[1].children[0].field.invisible,
    policyOff[0].children[3].field.invisible,
    policyOff[0].children[4].field.invisible,
], [false, true, true]);
const policyOn = effectiveNodes(policyBuilt.view.nodes, policyBuilt.view.fields, { hide: false, state: "draft", active: false, partner_id: [5, "Partner"], duplicate_ids: [[1, "a"]] }, false, { context: { hide_state: false } });
check("effectiveNodes group shown", policyOn[0].children[0].hidden, false);
const policyNameField = policyOn[0].children[1].children[0].field;
check("effectiveNodes readonly/required/invisible expressions on", [policyNameField.readonly, policyNameField.required, policyNameField.invisible], [false, true, false]);
check("effectiveNodes duplicate length modifier visible", policyOn[0].children[2].field.invisible, false);
const policyDone = effectiveNodes(policyBuilt.view.nodes, policyBuilt.view.fields, { hide: false, state: "done", active: false, partner_id: false, duplicate_ids: [[1, "a"], [2, "b"]] }, false, { context: {} });
const policyNameDone = policyDone[0].children[1].children[0].field;
check("effectiveNodes modifiers flip with values and length", [
    policyNameDone.readonly, policyNameDone.required, policyNameDone.invisible, policyDone[0].children[2].field.invisible,
], [true, false, true, true]);
const dynamicBuilt = buildFormView("x.policy", `<form>
    <field name="name" readonly="'1' if active else None" required="bool(active) and state"/>
    <field name="partner_id" invisible="id != uid"/>
    <field name="state" readonly="context.get('hide') or id != uid"/>
</form>`, policyFields);
const dynamicFields = (values, scope) => {
    const result = new Map();
    const visit = (nodes) => {
        for (const node of nodes) {
            if (node.kind === "field") result.set(node.field.name, node.field);
            else if (Array.isArray(node.children)) visit(node.children);
        }
    };
    visit(effectiveNodes(dynamicBuilt.view.nodes, dynamicBuilt.view.fields, values, false, scope));
    return result;
};
const dynamicFirst = dynamicFields({ id: 2, active: true, state: "draft", partner_id: false }, { uid: 2 });
const dynamicSecond = dynamicFields({ id: 2, active: false, state: "draft", partner_id: false }, { uid: 1, context: { hide: true } });
check("form dynamic conditional/builtin/uid modifiers", [
    dynamicFirst.get("name").readonly, dynamicFirst.get("name").required, dynamicFirst.get("partner_id").invisible, dynamicFirst.get("state").readonly,
    dynamicSecond.get("name").readonly, dynamicSecond.get("name").required, dynamicSecond.get("partner_id").invisible, dynamicSecond.get("state").readonly,
], [true, true, false, false, false, false, true, true]);
const uidModifier = { name: "x", label: "X", modifiers: { invisible: parseExpressionAst("id != uid") } };
const uidContextModifier = { name: "x", label: "X", modifiers: { invisible: parseExpressionAst("context.get('uid') != uid") } };
const uidFields = [{ name: "id", kind: "integer", label: "ID", readonly: false, required: false, invisible: false }];
check("effectiveField uid runtime name", [
    effectiveField(uidModifier, uidFields, { id: 2 }, { uid: 2 }).invisible,
    effectiveField(uidModifier, uidFields, { id: 2 }, { uid: 1 }).invisible,
    effectiveField(uidModifier, uidFields, { id: 2 }, { context: { uid: 2 } }).invisible,
], [false, true, false]);
check("effectiveField context.get uid with scope uid", [
    effectiveField(uidContextModifier, uidFields, {}, { uid: 5 }).invisible,
    effectiveField(uidContextModifier, uidFields, {}, { uid: 5, context: { uid: 4 } }).invisible,
], [false, true]);

// ---- list view / related views ---------------------------------------------------------
const listBuilt = buildListView("x.line", `<list><field name="name" string="Line name"/><field name="partner_id" widget="many2one"/></list>`, parseFieldMetadata("x.line", {
    name: { type: "char", string: "Name" },
    partner_id: { type: "many2one", string: "Partner", relation: "res.partner" },
}));
check("list view field names", listBuilt.view.fields.map((field) => field.name), ["name", "partner_id", "id"]);
check("list view label override/widget", { label: listBuilt.view.fields[0].label, widget: listBuilt.view.fields[1].widget }, { label: "Line name", widget: "many2one" });
ok("list view root has no layout nodes", listBuilt.view.nodes[0].children.length === 0);
throws("buildListView rejects non-list", () => buildListView("x.line", "<form/>", optionFields), "server");
const listPolicy = buildListView("x.line", `<list>
    <field name="name" invisible="state == 'done'"/>
    <field name="partner_id" column_invisible="context.get('default_move_type') not in ('in_invoice',)"/>
</list>`, parseFieldMetadata("x.line", {
    name: { type: "char", string: "Name" },
    partner_id: { type: "many2one", string: "Partner", relation: "x.partner" },
    state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["done", "Done"]] },
}));
const listPolicyName = listPolicy.view.columns.find((field) => field.name === "name");
const listPolicyPartner = listPolicy.view.columns.find((field) => field.name === "partner_id");
check("list field modifiers preserved", [Boolean(listPolicyName.modifiers.invisible), Boolean(listPolicyPartner.modifiers.columnInvisible)], [true, true]);
check("list modifiers evaluate per record and context", [
    effectiveField(listPolicyName, listPolicy.view.fields, { state: "done" }).invisible,
    effectiveField(listPolicyName, listPolicy.view.fields, { state: "draft" }).invisible,
    columnVisible(listPolicyPartner, listPolicy.view.fields, {}, { context: { default_move_type: "in_invoice" } }),
    columnVisible(listPolicyPartner, listPolicy.view.fields, {}, { context: { default_move_type: "out_invoice" } }),
], [true, false, true, false]);

const related = describeRelated("x.line", {
    views: {
        list: { arch: `<list><field name="name"/><field name="parent_id"/></list>`, id: 11 },
        form: { arch: `<form><field name="name"/><field name="parent_id"/></form>`, id: 12 },
    },
    models: { "x.line": { fields: { name: { type: "char", string: "Name" }, parent_id: { type: "many2one", string: "Parent", relation: "x.test" } } } },
});
check("related views keys", [...related.views.keys()].sort(), ["form", "list"]);
check("related view is form when form present", related.view.type, "form");
const relatedTree = describeRelated("x.line", {
    views: { tree: { arch: `<tree><field name="name"/></tree>`, id: 13 } },
    models: { "x.line": { fields: { name: { type: "char", string: "Name" } } } },
});
check("related tree aliases to list", [...relatedTree.views.keys()], ["list"]);
check("related fallback view is list", relatedTree.view.type, "list");
throws("describeRelated rejects missing fields", () => describeRelated("x.line", { views: {} }), "server");
throws("describeFormResponse rejects missing form", () => describeFormResponse("x.test", { views: {}, models: { "x.test": { fields: rawFields } } }), "server");
throws("describeFormResponse rejects missing fields", () => describeFormResponse("x.test", { views: { form: { arch: "<form/>" } }, models: {} }), "server");

// ---- metadata + attachSubviews integration ----------------------------------------------
const description = { model: "x.test", fields: built.fields, views: built.views };
const calls = [];
await attachSubviews(description, built.view, async (relation, refs) => {
    calls.push([relation, refs]);
    return describeRelated(relation, {
        views: {
            list: { arch: `<list><field name="name"/></list>`, id: 21 },
            form: { arch: `<form><field name="name"/></form>`, id: 22 },
        },
        models: { [relation]: { fields: { name: { type: "char", string: "Name" } } } },
    });
});
check("attachSubviews requested line model", calls.map((call) => call[0]), ["x.line"]);
const viewLineField = built.view.fields.find((field) => field.name === "line_ids");
const nodeLineField = linesField.field;
ok("subview attached on view field and node field", Boolean(viewLineField.subview) && Boolean(nodeLineField.subview) && viewLineField.subview === nodeLineField.subview);
check("subview list columns excluding inverse", viewLineField.subview.list.map((field) => field.name), ["name", "id"]);
check("subview form attached", viewLineField.subview.form && viewLineField.subview.form.type, "form");
const evalNodes = effectiveNodes(built.view.nodes, built.view.fields, { state: "draft", active: false, partner_id: false, amount: 1 });
const evalSheet = evalNodes[0].children[1];
const evalNotebook = evalSheet.children[3];
check("effectiveNodes hides page when not active", evalNotebook.children.map((page) => [page.name, page.hidden]), [["lines", false], ["hidden", true]]);
const sourceNotebook = built.view.nodes[0].children[1].children[3];
ok("effectiveNodes copies keep stable page key", evalNotebook !== sourceNotebook && evalNotebook.key === sourceNotebook.key && evalNotebook.children.length === sourceNotebook.children.length);
ok("effectiveNodes hides dependent readonly field", evalSheet.children[2].children[0].field.readonly === false);

// ---- search panel metadata (metadata.ts + panel-metadata.ts) ----------------------------
const panelMetaFields = parseFieldMetadata("x.panel", {
    state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["done", "Done"]] },
    partner_id: { type: "many2one", string: "Partner", relation: "res.partner" },
    category_id: { type: "many2one", string: "Category", relation: "res.partner.category" },
    tag_ids: { type: "many2many", string: "Tags", relation: "res.partner.category" },
    name: { type: "char", string: "Name" },
});
const selectionPanelRaw = {
    kind: "selection", field: { model: "x.panel", name: "state" }, label: "State",
    enable_counters: true, expand: false, default_value: "draft", notice: null,
};
const selectionPanel = parseSearchPanel(selectionPanelRaw, "x.panel", panelMetaFields, "list");
check("selection panel shape", { kind: selectionPanel.kind, label: selectionPanel.label, enableCounters: selectionPanel.enableCounters, expand: selectionPanel.expand, defaultValue: selectionPanel.defaultValue, notice: selectionPanel.notice }, { kind: "selection", label: "State", enableCounters: true, expand: false, defaultValue: "draft", notice: null });
check("selection panel field metadata", [selectionPanel.field.name, selectionPanel.field.kind], ["state", "selection"]);
check("selection panel null default and notice", (() => { const p = parseSearchPanel({ ...selectionPanelRaw, default_value: null, notice: "Hi" }, "x.panel", panelMetaFields, "list"); return [p.defaultValue, p.notice]; })(), [null, "Hi"]);
throws("selection panel unknown field", () => parseSearchPanel({ ...selectionPanelRaw, field: { model: "x.panel", name: "nope" } }, "x.panel", panelMetaFields, "list"), "server", false);
const unknownPanelField = (() => { try { parseSearchPanel({ ...selectionPanelRaw, field: { model: "x.panel", name: "nope" } }, "x.panel", panelMetaFields, "list"); return null; } catch (error) { return error.message; } })();
check("selection panel unknown field message", unknownPanelField, "Unknown search panel field: nope.");
const wrongModelPanel = (() => { try { parseSearchPanel({ ...selectionPanelRaw, field: { model: "x.other", name: "state" } }, "x.panel", panelMetaFields, "list"); return null; } catch (error) { return error.message; } })();
check("selection panel wrong model message", wrongModelPanel, "Unknown search panel field: state.");
throws("selection panel non-selection field", () => parseSearchPanel({ ...selectionPanelRaw, field: { model: "x.panel", name: "name" } }, "x.panel", panelMetaFields, "list"), "validation");
throws("selection panel bad default", () => parseSearchPanel({ ...selectionPanelRaw, default_value: "gone" }, "x.panel", panelMetaFields, "list"), "server");
throws("selection panel blank label", () => parseSearchPanel({ ...selectionPanelRaw, label: "  " }, "x.panel", panelMetaFields, "list"), "server");
throws("selection panel long label", () => parseSearchPanel({ ...selectionPanelRaw, label: "é".repeat(200) }, "x.panel", panelMetaFields, "list"), "server");
throws("selection panel blank notice", () => parseSearchPanel({ ...selectionPanelRaw, notice: " " }, "x.panel", panelMetaFields, "list"), "server");
throws("selection panel long notice", () => parseSearchPanel({ ...selectionPanelRaw, notice: "a".repeat(4097) }, "x.panel", panelMetaFields, "list"), "server");
throws("selection panel counters type", () => parseSearchPanel({ ...selectionPanelRaw, enable_counters: 1 }, "x.panel", panelMetaFields, "list"), "server");
throws("selection panel expand type", () => parseSearchPanel({ ...selectionPanelRaw, expand: "yes" }, "x.panel", panelMetaFields, "list"), "server");
throws("selection panel unknown member", () => parseSearchPanel({ ...selectionPanelRaw, extra: true }, "x.panel", panelMetaFields, "list"), "unsupported");
throws("selection panel missing member", () => {
    const copy = { ...selectionPanelRaw };
    delete copy.notice;
    parseSearchPanel(copy, "x.panel", panelMetaFields, "list");
}, "server");
const unsupportedPanel = parseSearchPanel({ kind: "unsupported", message: "Not here." }, "x.panel", panelMetaFields, "list");
check("unsupported panel shape", unsupportedPanel, { kind: "unsupported", message: "Not here." });
throws("unsupported panel blank", () => parseSearchPanel({ kind: "unsupported", message: " " }, "x.panel", panelMetaFields, "list"), "server");
throws("unsupported panel long", () => parseSearchPanel({ kind: "unsupported", message: "a".repeat(4097) }, "x.panel", panelMetaFields, "list"), "server");
throws("unsupported panel extra", () => parseSearchPanel({ kind: "unsupported", message: "x", extra: 1 }, "x.panel", panelMetaFields, "list"), "unsupported");
throws("panel unknown presentation", () => parseSearchPanel({ kind: "cards" }, "x.panel", panelMetaFields, "list"), "unsupported");
throws("panel not object", () => parseSearchPanel(null, "x.panel", panelMetaFields, "list"), "server");

const sectionsWire = {
    kind: "sections", version: 1, view_types: ["kanban"], notice: null,
    sections: [{
        kind: "category", id: 1, field: { model: "x.panel", name: "state" }, label: "State", icon: null,
        enable_counters: false, expand: false, limit: 200, default_values: [], hierarchize: false,
    }],
};
const sectionsPanel = parseSearchPanel(sectionsWire, "x.panel", panelMetaFields, "kanban");
check("sections panel admitted", [sectionsPanel.kind, sectionsPanel.viewTypes, sectionsPanel.sections[0].field.name], ["sections", ["kanban"], "state"]);
throws("sections panel does not apply to list", () => parseSearchPanel(sectionsWire, "x.panel", panelMetaFields, "list"), "server", false);
const notApplicableView = (() => { try { parseSearchPanel(sectionsWire, "x.panel", panelMetaFields, "list"); return null; } catch (error) { return error.message; } })();
check("sections panel list message", notApplicableView, "Search panel does not apply to this view.");

const searchArch = `<search>
  <field name="name"/>
  <searchpanel>
    <field name="category_id" string="Category" select="one"/>
    <field name="partner_id" string="Customer" select="multi" domain="[('category_id', 'child_of', category_id)]"/>
    <field name="state" string="Status" select="one" expand="1" enable_counters="0" icon="fa-filter" limit="50" hierarchize="0"/>
  </searchpanel>
</search>`;
const archPanel = searchPanelFromArch(searchArch, "x.panel", panelMetaFields);
check("arch panel view types", archPanel.viewTypes, ["list", "kanban", "hierarchy", "pivot", "graph"]);
check("arch panel section kinds", archPanel.sections.map((section) => section.kind), ["category", "filter", "category"]);
const archCategory = archPanel.sections[0];
check("arch category defaults", [archCategory.field.name, archCategory.label, archCategory.hierarchize, archCategory.limit, archCategory.expand, archCategory.enable_counters, archCategory.default_values], ["category_id", "Category", true, 200, false, false, []]);
const archFilter = archPanel.sections[1];
check("arch filter domain", [archFilter.field.name, archFilter.domain.model, archFilter.domain.ast.nodes.length, archFilter.group_by], ["partner_id", "res.partner", 5, null]);
const archState = archPanel.sections[2];
check("arch category flags", [archState.label, archState.icon, archState.limit, archState.expand, archState.enable_counters, archState.hierarchize, archState.id], ["Status", "fa-filter", 50, true, false, false, 3]);
check("arch panel without searchpanel", searchPanelFromArch('<search><field name="name"/></search>', "x.panel", panelMetaFields), null);
throws("arch panel non-search root", () => searchPanelFromArch("<list/>", "x.panel", panelMetaFields), "server");
throws("arch panel unknown field", () => searchPanelFromArch('<search><searchpanel><field name="nope"/></searchpanel></search>', "x.panel", panelMetaFields), "server");
throws("arch panel invalid domain", () => searchPanelFromArch('<search><searchpanel><field name="partner_id" select="multi" domain="foo()"/></searchpanel></search>', "x.panel", panelMetaFields), "server");
throws("arch panel invalid limit", () => searchPanelFromArch('<search><searchpanel><field name="state" limit="-1"/></searchpanel></search>', "x.panel", panelMetaFields), "server");
throws("arch panel fractional limit", () => searchPanelFromArch('<search><searchpanel><field name="state" limit="1.5"/></searchpanel></search>', "x.panel", panelMetaFields), "server");
const archUnlimitedPanel = searchPanelFromArch('<search><searchpanel><field name="state" limit="false"/></searchpanel></search>', "x.panel", panelMetaFields);
check("arch panel false limit means no limit", archUnlimitedPanel.sections[0].limit, 0);
throws("arch panel invalid select", () => searchPanelFromArch('<search><searchpanel><field name="state" select="many"/></searchpanel></search>', "x.panel", panelMetaFields), "server");
const archGroupPanel = searchPanelFromArch('<search><searchpanel><field name="partner_id" select="multi" groupby="category_id"/></searchpanel></search>', "x.panel", panelMetaFields);
check("arch filter groupby", archGroupPanel.sections[0].group_by, { model: "res.partner", name: "category_id" });
const archCustomTypes = searchPanelFromArch(searchArch, "x.panel", panelMetaFields, { viewTypes: ["list"] });
check("arch panel custom view types", archCustomTypes.viewTypes, ["list"]);
check("arch panel default view type when no list", (() => {
    const panel = searchPanelFromArch('<search><searchpanel><field name="state"/></searchpanel></search>', "x.panel", panelMetaFields, { viewTypes: ["kanban"] });
    return panel.viewTypes;
})(), ["kanban"]);

const listWithSelection = buildListView("x.panel", `<list><field name="name"/><field name="state"/></list>`, panelMetaFields, { searchPanel: selectionPanelRaw });
check("buildListView attaches wire panel", [listWithSelection.view.searchPanel.kind, listWithSelection.view.searchPanel.field.name], ["selection", "state"]);
const listWithArch = buildListView("x.panel", `<list><field name="name"/></list>`, panelMetaFields, { searchArch });
check("buildListView attaches arch panel", [listWithArch.view.searchPanel.kind, listWithArch.view.searchPanel.sections.length], ["sections", 3]);
const relatedWithSearch = describeRelated("x.panel", {
    views: {
        list: { arch: `<list><field name="name"/></list>`, id: 31 },
        form: { arch: `<form><field name="name"/></form>`, id: 32 },
        search: { arch: searchArch, id: 33 },
    },
    models: { "x.panel": { fields: {
        state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["done", "Done"]] },
        partner_id: { type: "many2one", string: "Partner", relation: "res.partner" },
        category_id: { type: "many2one", string: "Category", relation: "res.partner.category" },
        name: { type: "char", string: "Name" },
    } } },
});
check("describeRelated attaches search panel", [relatedWithSearch.views.get("list").searchPanel.kind, relatedWithSearch.searchPanel.sections.length], ["sections", 3]);

// ---- Odoo 20 fields_get full descriptor / new field types -------------------------------
const odoo20RawFields = {
    name: { type: "char", string: "Name" },
    payload: { type: "json", string: "Payload", store: true, searchable: false, sortable: false, groupable: false, translate: false, aggregator: false },
    props: { type: "properties", string: "Props", definition_record: "name", definition_record_field: "props_definition" },
    props_definition: { type: "properties_definition", string: "Props definition" },
    ref: { type: "reference", string: "Ref", selection: [["res.partner", "Partner"], ["x.line", "Line"]] },
    doc: { type: "many2one_reference", string: "Doc", model_field: "name" },
    partner_id: {
        type: "many2one", string: "Partner", relation: "res.partner",
        domain: [["is_company", "=", true]], context: { default_type: "contact" },
        company_dependent: true, change_default: true, groups: "base.group_user",
    },
    note: {
        type: "char", string: "Note", size: 64, trim: true, translate: true, related: "name",
        store: true, sortable: true, searchable: true, groupable: true, falsy_value_label: "None",
        group_expand: true, change_default: false, help: "Some note help",
    },
    amount: {
        type: "monetary", string: "Amount", digits: [16, 2], currency_field: "currency_id",
        min_display_digits: 2, aggregator: "sum",
    },
    currency_id: { type: "many2one", string: "Currency", relation: "res.currency" },
    line_ids: {
        type: "one2many", string: "Lines", relation: "x.line", relation_field: "parent_id",
        domain: "[('parent_id', '=', False)]", context: "{'active_test': False}",
    },
    future_type: { type: "future_type", string: "Future" },
};
const odoo20Meta = parseFieldMetadata("x.odoo20", odoo20RawFields);
check("odoo20 new field kinds", ["payload", "props", "props_definition", "ref", "doc"].map((name) => odoo20Meta.get(name).kind),
    ["json", "properties", "properties_definition", "reference", "many2one_reference"]);
check("odoo20 unknown type falls back char", odoo20Meta.get("future_type").kind, "char");
const noteMeta = odoo20Meta.get("note");
check("odoo20 descriptor retained", {
    type: noteMeta.descriptor.type, size: noteMeta.descriptor.size, trim: noteMeta.descriptor.trim,
    translate: noteMeta.descriptor.translate, related: noteMeta.descriptor.related,
    falsy_value_label: noteMeta.descriptor.falsy_value_label, group_expand: noteMeta.descriptor.group_expand,
    change_default: noteMeta.descriptor.change_default, searchable: noteMeta.descriptor.searchable,
}, {
    type: "char", size: 64, trim: true, translate: true, related: "name",
    falsy_value_label: "None", group_expand: true, change_default: false, searchable: true,
});
check("odoo20 relational descriptor retained", {
    relation: odoo20Meta.get("partner_id").descriptor.relation,
    company_dependent: odoo20Meta.get("partner_id").descriptor.company_dependent,
    change_default: odoo20Meta.get("partner_id").descriptor.change_default,
    groups: odoo20Meta.get("partner_id").descriptor.groups,
    definition_record: odoo20Meta.get("props").descriptor.definition_record,
    definition_record_field: odoo20Meta.get("props").descriptor.definition_record_field,
    model_field: odoo20Meta.get("doc").descriptor.model_field,
    aggregator: odoo20Meta.get("amount").descriptor.aggregator,
    min_display_digits: odoo20Meta.get("amount").descriptor.min_display_digits,
}, {
    relation: "res.partner", company_dependent: true, change_default: true, groups: "base.group_user",
    definition_record: "name", definition_record_field: "props_definition",
    model_field: "name", aggregator: "sum", min_display_digits: 2,
});
check("odoo20 reference selection retained", odoo20Meta.get("ref").descriptor.selection, [["res.partner", "Partner"], ["x.line", "Line"]]);
check("odoo20 metadata help option kept", noteMeta.options.help, "Some note help");
const odoo20FieldsList = [...odoo20Meta.values()];
const metadataPartner = relationQuery(odoo20Meta.get("partner_id"), {}, { lang: "en_US" }, odoo20FieldsList);
check("odoo20 metadata domain list evaluated", metadataPartner.domain, [["is_company", "=", true]]);
check("odoo20 metadata context object evaluated", metadataPartner.context, { lang: "en_US", default_type: "contact" });
const metadataLines = relationQuery(odoo20Meta.get("line_ids"), {}, { lang: "en_US" }, odoo20FieldsList);
check("odoo20 metadata domain expression evaluated", metadataLines.domain, [["parent_id", "=", false]]);
check("odoo20 metadata context expression evaluated", metadataLines.context, { lang: "en_US", active_test: false });
const badFieldMeta = parseFieldMetadata("x.odoo20", {
    name: { type: "char", string: "Name", help: "Keep me", domain: "foo()" },
});
check("odoo20 invalid domain keeps other options", [badFieldMeta.get("name").options.help, badFieldMeta.get("name").options.domain], ["Keep me", undefined]);
check("odoo20 descriptor drops non-json values", parseFieldMetadata("x.odoo20", {
    name: { type: "char", string: "Name", nested: { fn: () => 1, ok: [1, null, false] } },
}).get("name").descriptor.nested, { ok: [1, null, false] });

// ---- get_views response: multi-model, view payload extras, embedded subviews ------------
const embeddedFields = {
    "x.test": { fields: rawFields },
    "x.line": {
        fields: {
            name: { type: "char", string: "Line name" },
            qty: { type: "float", string: "Quantity", aggregator: "sum" },
            hidden_dep: { type: "char", string: "Hidden dependency" },
            parent_id: { type: "many2one", string: "Parent", relation: "x.test" },
        },
    },
    "res.partner": {
        fields: {
            name: { type: "char", string: "Partner name" },
            email: { type: "char", string: "Email" },
            is_company: { type: "boolean", string: "Company" },
        },
    },
};
const embeddedArch = `<form string="Parent" create="0" edit="1" delete="0">
  <sheet>
    <field name="line_ids" mode="list,kanban">
      <list limit="25" default_order="qty desc">
        <field name="name" string="Item"/>
        <field name="qty" sum="Total"/>
        <field name="hidden_dep" column_invisible="True"/>
        <field name="parent_id" column_invisible="1"/>
      </list>
      <form><field name="name"/><field name="qty"/></form>
      <kanban><field name="name"/></kanban>
    </field>
    <field name="partner_id">
      <form><field name="name"/><field name="email"/></form>
    </field>
  </sheet>
  <field name="name"/>
</form>`;
const toolbarPayload = { action: [{ id: 5, name: "Act" }], print: [] };
const filterPayload = [{ id: 1, name: "F", domain: "[]", is_default: true }];
const fullResponse = {
    views: {
        form: {
            arch: embeddedArch, id: 42, model: "x.test", custom_view_id: 9,
            models: { "x.test": ["name"], "x.line": ["name", "qty"], "res.partner": ["name", "email"] },
            toolbar: toolbarPayload, filters: filterPayload,
        },
        list: {
            arch: `<list limit="10" default_order="name asc"><field name="name"/></list>`,
            id: 43, model: "x.test", models: { "x.test": ["name"] },
        },
        search: { arch: `<search><field name="name"/></search>`, id: 44, model: "x.test", filters: [] },
        kanban: { arch: `<kanban><field name="name"/></kanban>`, id: 45, model: "x.test", toolbar: {} },
    },
    models: embeddedFields,
};
const fullMeta = describeFormResponse("x.test", fullResponse);
check("get_views relatedModels parsed", [...fullMeta.relatedModels.keys()].sort(), ["res.partner", "x.line", "x.test"]);
check("get_views relatedModels fields parsed", [fullMeta.relatedModels.get("x.line").get("qty").kind, fullMeta.relatedModels.get("res.partner").get("is_company").kind], ["float", "boolean"]);
check("get_views viewPayloads keep every view type", [...fullMeta.viewPayloads.keys()].sort(), ["form", "kanban", "list", "search"]);
check("get_views viewPayloads members", {
    id: fullMeta.viewPayloads.get("form").id,
    model: fullMeta.viewPayloads.get("form").model,
    customViewId: fullMeta.viewPayloads.get("form").customViewId,
    actionMenus: fullMeta.viewPayloads.get("form").actionMenus,
    irFilters: fullMeta.viewPayloads.get("form").irFilters,
    models: fullMeta.viewPayloads.get("form").models,
    kanbanId: fullMeta.viewPayloads.get("kanban").id,
    searchId: fullMeta.viewPayloads.get("search").id,
}, {
    id: 42, model: "x.test", customViewId: 9, actionMenus: toolbarPayload, irFilters: filterPayload,
    models: { "x.test": ["name"], "x.line": ["name", "qty"], "res.partner": ["name", "email"] },
    kanbanId: 45, searchId: 44,
});
const fullForm = fullMeta.view;
check("get_views form extras attached", [fullForm.id, fullForm.customViewId, fullForm.actionMenus, fullForm.irFilters], [42, 9, toolbarPayload, filterPayload]);
check("get_views form root capabilities", [fullForm.rootAttrs.create, fullForm.rootAttrs.edit, fullForm.rootAttrs.delete, fullForm.canCreate, fullForm.canEdit, fullForm.canDelete], ["0", "1", "0", false, true, false]);
const fullSheet = fullForm.nodes[0].children[0];
const linesNode = fullSheet.children[0];
const linesNodeField = linesNode.field;
check("embedded x2many viewMode and view metadata", {
    viewMode: linesNodeField.viewMode, nodeViewMode: linesNode.viewMode,
    limit: linesNodeField.limit, defaultOrder: linesNodeField.defaultOrder,
    views: Object.keys(linesNodeField.views).sort(),
}, { viewMode: "list", nodeViewMode: "list", limit: 25, defaultOrder: "qty desc", views: ["form", "kanban", "list"] });
check("embedded x2many comodel fields attached", [linesNodeField.relatedFields.get("qty").kind, linesNodeField.subview.model], ["float", "x.line"]);
check("embedded list columns exclude column_invisible", linesNodeField.subview.list.map((field) => field.name), ["name", "qty", "id"]);
check("embedded list hidden column stays in view fields", {
    hidden: linesNodeField.views.list.fields.find((field) => field.name === "hidden_dep").invisible,
    hiddenModifier: Boolean(linesNodeField.views.list.fields.find((field) => field.name === "hidden_dep").modifiers.columnInvisible),
    qtyLabel: linesNodeField.subview.list.find((field) => field.name === "qty").widget,
    qtySum: linesNodeField.views.list.rootAttrs.default_order,
    listLimit: linesNodeField.views.list.limit,
}, { hidden: true, hiddenModifier: true, qtyLabel: "float", qtySum: "qty desc", listLimit: 25 });
check("embedded form subview attached", [linesNodeField.subview.form.type, linesNodeField.subview.form.fields.map((field) => field.name)], ["form", ["name", "qty", "id"]]);
check("embedded kanban subview fields", linesNodeField.views.kanban.fields.map((field) => field.name), ["name", "id"]);
const partnerNodeField = fullSheet.children[1].field;
check("embedded many2one default view", {
    defaultType: partnerNodeField.views.default.type,
    formFields: partnerNodeField.views.default.fields.map((field) => field.name),
    relatedEmail: partnerNodeField.relatedFields.get("email").label,
}, { defaultType: "form", formFields: ["name", "email", "id"], relatedEmail: "Email" });
const embeddedDescription = { model: "x.test", fields: fullMeta.fields, views: fullMeta.views, relatedModels: fullMeta.relatedModels };
let embeddedLoads = 0;
await attachSubviews(embeddedDescription, fullForm, async () => { embeddedLoads += 1; throw new Error("unexpected load"); });
const embeddedViewLine = fullForm.fields.find((field) => field.name === "line_ids");
check("embedded subviews skip get_views RPC", embeddedLoads, 0);
check("attachSubviews keeps embedded subview identity", [embeddedViewLine.subview === linesNodeField.subview, embeddedViewLine.subview.list.map((field) => field.name)], [true, ["name", "qty", "id"]]);

const listOnlyArch = `<form><field name="line_ids"><list><field name="name"/><field name="qty" column_invisible="1"/></list></field></form>`;
const listOnlyMeta = describeFormResponse("x.test", {
    views: { form: { arch: listOnlyArch, id: 50, model: "x.test" } },
    models: embeddedFields,
});
const listOnlyField = listOnlyMeta.view.fields.find((field) => field.name === "line_ids");
check("embedded list without form built", [Boolean(listOnlyField.subview), listOnlyField.subview.form, listOnlyField.subview.list.map((field) => field.name)], [true, undefined, ["name", "id"]]);
let listOnlyLoads = 0;
await attachSubviews({ model: "x.test", fields: listOnlyMeta.fields, views: listOnlyMeta.views }, listOnlyMeta.view, async () => {
    listOnlyLoads += 1;
    throw new Error("no form available");
});
check("embedded list falls back to RPC for form and keeps list", [listOnlyLoads, listOnlyField.subview.list.map((field) => field.name), listOnlyField.subview.form, listOnlyField.subviewError], [1, ["name", "id"], undefined, undefined]);

const columnModels = {
    "x.parent": {
        fields: {
            state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["sale", "Sales Order"]] },
            tax_mode: { type: "selection", string: "Tax Mode", selection: [["tax_included", "Included"], ["tax_excluded", "Excluded"]] },
            line_ids: { type: "one2many", string: "Lines", relation: "x.line", relation_field: "parent_id" },
        },
    },
    "x.line": {
        fields: {
            name: { type: "char", string: "Name" },
            parent_id: { type: "many2one", string: "Parent", relation: "x.parent" },
            price_subtotal: { type: "float", string: "Subtotal" },
            price_total: { type: "float", string: "Total" },
            hidden_col: { type: "char", string: "Hidden" },
        },
    },
};
const columnArch = `<form><field name="line_ids"><list>
    <field name="name" optional="hide"/>
    <column column_invisible="parent.state != 'sale'">
        <field name="price_subtotal" optional="hide"/>
    </column>
    <column column_invisible="parent.state != 'sale'">
        <field name="price_subtotal"/>
        <field name="price_total" column_invisible="parent.tax_mode == 'tax_excluded'"/>
    </column>
    <column column_invisible="1"><field name="hidden_col"/></column>
</list></field></form>`;
const columnMeta = describeFormResponse("x.parent", {
    views: { form: { arch: columnArch, id: 60, model: "x.parent" } },
    models: columnModels,
});
const columnLine = columnMeta.view.fields.find((field) => field.name === "line_ids");
const embeddedColumnList = columnLine.subview.list.filter((field) => field.name !== "id");
check("embedded columns keep option, inherited modifier and unique keys", {
    columns: embeddedColumnList.map((field) => field.name),
    keys: embeddedColumnList.map((field) => field.columnKey),
    uniqueKeys: new Set(embeddedColumnList.map((field) => field.columnKey)).size === embeddedColumnList.length,
    optional: embeddedColumnList.find((field) => field.name === "name").optional,
    inherited: embeddedColumnList.filter((field) => field.name === "price_subtotal").every((field) => Boolean(field.modifiers?.columnInvisible)),
    hiddenExcluded: embeddedColumnList.some((field) => field.name === "hidden_col"),
    hiddenInViewFields: columnLine.views.list.fields.find((field) => field.name === "hidden_col").invisible,
}, {
    columns: ["name", "price_subtotal", "price_subtotal", "price_total"],
    keys: ["name#0", "price_subtotal#1", "price_subtotal#2", "price_total#3"],
    uniqueKeys: true,
    optional: "hide",
    inherited: true,
    hiddenExcluded: false,
    hiddenInViewFields: true,
});
const priceSubtotalFirst = embeddedColumnList.find((field) => field.columnKey === "price_subtotal#1");
const priceTotal = embeddedColumnList.find((field) => field.columnKey === "price_total#3");
check("inherited column_invisible follows parent record", [
    columnVisible(priceSubtotalFirst, embeddedColumnList, {}, { parentValues: { state: "draft", tax_mode: "tax_included" } }),
    columnVisible(priceSubtotalFirst, embeddedColumnList, {}, { parentValues: { state: "sale", tax_mode: "tax_included" } }),
    columnVisible(priceTotal, embeddedColumnList, {}, { parentValues: { state: "sale", tax_mode: "tax_excluded" } }),
    columnVisible(priceTotal, embeddedColumnList, {}, { parentValues: { state: "sale", tax_mode: "tax_included" } }),
], [false, true, false, true]);
const topColumnList = buildListView("x.line", `<list>
    <column column_invisible="parent.state != 'sale'">
        <field name="name"/>
        <column column_invisible="parent.tax_mode == 'tax_excluded'"><field name="price_total"/></column>
    </column>
</list>`, columnModels["x.line"].fields);
const topColumnFields = topColumnList.view.columns.filter((field) => field.name !== "id");
check("top-level list column keys and nested column_invisible", {
    names: topColumnFields.map((field) => field.name),
    keys: topColumnFields.map((field) => field.columnKey),
    visible: columnVisible(topColumnFields.find((field) => field.name === "price_total"), topColumnList.view.fields, {}, { parentValues: { state: "sale", tax_mode: "tax_included" } }),
    hiddenExcluded: columnVisible(topColumnFields.find((field) => field.name === "price_total"), topColumnList.view.fields, {}, { parentValues: { state: "sale", tax_mode: "tax_excluded" } }),
    stateHidden: columnVisible(topColumnFields.find((field) => field.name === "name"), topColumnList.view.fields, {}, { parentValues: { state: "draft", tax_mode: "tax_included" } }),
}, {
    names: ["name", "price_total"],
    keys: ["name#0", "price_total#1"],
    visible: true,
    hiddenExcluded: false,
    stateHidden: false,
});

const mobileMeta = describeFormResponse("x.test", {
    views: { form: { arch: embeddedArch, id: 51, model: "x.test" } },
    models: embeddedFields,
}, { mobile: true });
const mobileLineField = mobileMeta.view.fields.find((field) => field.name === "line_ids");
check("embedded x2many mobile mode chooses kanban", [mobileLineField.viewMode, mobileLineField.views.list !== undefined, mobileLineField.views.kanban !== undefined], ["kanban", true, true]);
check("get_views related list view metadata", (() => {
    const relatedFull = describeRelated("x.test", fullResponse);
    return {
        keys: [...relatedFull.views.keys()].sort(),
        listId: relatedFull.views.get("list").id,
        listLimit: relatedFull.views.get("list").limit,
        listDefaultOrder: relatedFull.views.get("list").defaultOrder,
        payloadTypes: [...relatedFull.viewPayloads.keys()].sort(),
        searchPanel: relatedFull.searchPanel,
    };
})(), { keys: ["form", "list"], listId: 43, listLimit: 10, listDefaultOrder: "name asc", payloadTypes: ["form", "kanban", "list", "search"], searchPanel: undefined });
throws("describeFormResponse rejects oversized model map", () => describeFormResponse("x.test", {
    views: { form: { arch: "<form/>" } },
    models: Object.fromEntries(Array.from({ length: 129 }, (_, index) => [`m${index}`, { fields: {} }])),
}), "server");

// ---- Odoo get_views arch -> typed view descriptions (pivot/graph/...) ------------------
const typedFields = {
    name: { type: "char", string: "Name" },
    date: { type: "date", string: "Date" },
    date_end: { type: "date", string: "End" },
    when: { type: "datetime", string: "When" },
    state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["done", "Done"]] },
    stage_id: { type: "many2one", string: "Stage", relation: "x.stage" },
    partner_id: { type: "many2one", string: "Partner", relation: "x.partner" },
    parent_id: { type: "many2one", string: "Parent", relation: "x.test" },
    user_id: { type: "many2one", string: "User", relation: "res.users" },
    currency_id: { type: "many2one", string: "Currency", relation: "res.currency" },
    amount: { type: "float", string: "Amount", aggregator: "sum" },
    qty: { type: "integer", string: "Qty", aggregator: "sum" },
    balance: { type: "monetary", string: "Balance", aggregator: "sum", currency_field: "currency_id" },
    price: { type: "monetary", string: "Price", currency_field: "currency_id" },
    active: { type: "boolean", string: "Active" },
    color: { type: "integer", string: "Color" },
    count: { type: "integer", string: "Count" },
    avatar: { type: "char", string: "Avatar" },
    tag_ids: { type: "many2many", string: "Tags", relation: "x.tag" },
    hidden_note: { type: "char", string: "Hidden", groupable: false },
};
const catalogue = viewFieldCatalogue(typedFields, "x.test");
check("viewFieldCatalogue groupable names", [...catalogue.groupable.keys()].sort(), [
    "active", "avatar", "color", "count", "currency_id", "date", "date_end", "name",
    "parent_id", "partner_id", "qty", "stage_id", "state", "user_id", "when",
]);
check("viewFieldCatalogue not-groupable excluded", [catalogue.groupable.has("hidden_note"), catalogue.groupable.has("id"), catalogue.groupable.has("tag_ids")], [false, false, false]);
check("viewFieldCatalogue selection and interval wire", {
    selection: catalogue.groupable.get("state").selection, interval: catalogue.groupable.get("state").interval,
}, { selection: [["draft", "Draft"], ["done", "Done"]], interval: null });
check("viewFieldCatalogue measures", catalogue.measures.map((measure) => [measure.id, measure.spec, measure.kind]), [
    ["amount", "amount:sum", "float"], ["balance", "balance:sum", "float"], ["qty", "qty:sum", "integer"],
]);

const pivotWarn = [];
const pivotBuilt = buildPivotView("x.test", `<pivot display_quantity="1" disable_linking="True" default_order="amount desc">
    <field name="date" type="row" interval="month"/>
    <field name="state" type="col"/>
    <field name="amount" type="measure" string="Total"/>
    <field name="qty" operator="+"/>
    <field name="hidden_note" type="measure" invisible="1"/>
    <field name="missing" type="measure"/>
</pivot>`, typedFields, { warnings: pivotWarn });
const pivotNode = pivotBuilt.view.nodes[0];
check("buildPivotView root", {
    type: pivotBuilt.view.type, kind: pivotNode.kind, displayQuantity: pivotNode.displayQuantity,
    disableLinking: pivotNode.disableLinking, defaultOrder: pivotNode.defaultOrder,
}, { type: "pivot", kind: "pivot", displayQuantity: true, disableLinking: true, defaultOrder: "amount desc" });
check("buildPivotView children", pivotNode.children.map((child) => [child.field.name, child.role, child.interval, child.label]), [
    ["date", "row", "month", "Date"], ["state", "col", null, "State"],
    ["amount", "measure", null, "Total"], ["qty", "measure", null, "Qty"],
]);
check("buildPivotView fields and warnings", {
    fields: pivotBuilt.view.fields.map((field) => field.name).sort(),
    missing: pivotWarn.some((text) => text.includes("missing")),
}, { fields: ["amount", "date", "id", "qty", "state"], missing: true });
throws("buildPivotView rejects other root", () => buildPivotView("x.test", "<graph/>", typedFields), "server");

const graphWarn = [];
const graphBuilt = buildGraphView("x.test", `<graph type="line" cumulated="1" stacked="0" order="DESC" disable_linking="1">
    <field name="date" interval="day"/>
    <field name="amount" type="measure"/>
    <field name="name"/>
    <field name="tag_ids"/>
    <field name="missing"/>
</graph>`, typedFields, { warnings: graphWarn });
const graphNode = graphBuilt.view.nodes[0];
check("buildGraphView root", {
    kind: graphNode.kind, mode: graphNode.mode, stacked: graphNode.stacked,
    cumulated: graphNode.cumulated, order: graphNode.order, disableLinking: graphNode.disableLinking,
}, { kind: "graph", mode: "line", stacked: false, cumulated: true, order: "desc", disableLinking: true });
check("buildGraphView children", graphNode.children.map((child) => [child.field.name, child.role, child.interval]), [
    ["date", "group", "day"], ["amount", "measure", null], ["name", "group", null],
]);
check("buildGraphView warnings", graphWarn.length, 1);
const graphDefaults = buildGraphView("x.test", `<graph type="weird" order="up"><field name="date"/></graph>`, typedFields).view.nodes[0];
check("buildGraphView default mode and order", [graphDefaults.mode, graphDefaults.order], ["bar", null]);

const calendarWarn = [];
const calendarBuilt = buildCalendarView("x.test", `<calendar date_start="date" date_stop="date_end" all_day="active" color="user_id"
    scales="week,month,bogus" mode="month" event_limit="7" create="0" hide_time="true" month_overflow="0">
    <field name="name" string="Title"/>
    <field name="hidden_note" invisible="1" filters="1"/>
</calendar>`, typedFields, { warnings: calendarWarn });
const calendarNode = calendarBuilt.view.nodes[0];
check("buildCalendarView root", {
    kind: calendarNode.kind, dateStart: calendarNode.dateStart.name, dateStop: calendarNode.dateStop.name,
    allDay: calendarNode.allDay.name, color: calendarNode.color.name, mode: calendarNode.mode,
    scales: calendarNode.scales, create: calendarNode.create, edit: calendarNode.edit, delete: calendarNode.delete,
    quickCreate: calendarNode.quickCreate, hideDate: calendarNode.hideDate, hideTime: calendarNode.hideTime,
    monthOverflow: calendarNode.monthOverflow, eventLimit: calendarNode.eventLimit,
}, {
    kind: "calendar", dateStart: "date", dateStop: "date_end", allDay: "active", color: "user_id",
    mode: "month", scales: ["week", "month"], create: false, edit: true, delete: true,
    quickCreate: true, hideDate: false, hideTime: true, monthOverflow: false, eventLimit: 7,
});
check("buildCalendarView children", calendarNode.children.map((child) => [child.field.name, child.label, child.invisible, child.filters]), [
    ["name", "Title", false, false], ["hidden_note", "Hidden", true, true],
]);
const calendarDefaults = buildCalendarView("x.test", `<calendar date_start="when"/>`, typedFields).view.nodes[0];
check("buildCalendarView defaults", {
    dateStop: calendarDefaults.dateStop, allDay: calendarDefaults.allDay, color: calendarDefaults.color,
    mode: calendarDefaults.mode, scales: calendarDefaults.scales, eventLimit: calendarDefaults.eventLimit,
    quickCreate: calendarDefaults.quickCreate, hideDate: calendarDefaults.hideDate,
    hideTime: calendarDefaults.hideTime, monthOverflow: calendarDefaults.monthOverflow,
}, {
    dateStop: null, allDay: null, color: null, mode: "week", scales: ["day", "week", "month", "year"],
    eventLimit: 5, quickCreate: true, hideDate: false, hideTime: false, monthOverflow: true,
});
throws("buildCalendarView requires date_start", () => buildCalendarView("x.test", `<calendar/>`, typedFields), "server");
throws("buildCalendarView rejects date_stop kind mismatch", () => buildCalendarView("x.test", `<calendar date_start="date" date_stop="when"/>`, typedFields), "server");
throws("buildCalendarView rejects mode outside scales", () => buildCalendarView("x.test", `<calendar date_start="date" scales="month" mode="week"/>`, typedFields), "server");
const calendarLimitWarn = [];
const calendarLimit = buildCalendarView("x.test", `<calendar date_start="date" event_limit="99"/>`, typedFields, { warnings: calendarLimitWarn });
check("buildCalendarView invalid event limit keeps default", [calendarLimit.view.nodes[0].eventLimit, calendarLimitWarn.length], [5, 1]);

const kanbanBuilt = buildKanbanView("x.test", `<kanban default_group_by="stage_id,state" quick_create="0" records_draggable="0"
    limit="12" group_scope="partner_id" create="1" edit="0" delete="1">
    <progressbar field="state" colors='[{"value": "draft", "tone": "info"}]' sum_field="amount" help="Progress"/>
    <templates><t t-name="card">
        <field name="name"/>
        <aside><field name="user_id"/></aside>
        <footer><field name="tag_ids"/></footer>
        <field name="amount"/>
    </t></templates>
</kanban>`, typedFields);
const kanbanNode = kanbanBuilt.view.nodes[0];
check("buildKanbanView root", {
    kind: kanbanNode.kind, quickCreate: kanbanNode.quickCreate, recordsDraggable: kanbanNode.recordsDraggable,
    groupsDraggable: kanbanNode.groupsDraggable, archivable: kanbanNode.archivable, canOpen: kanbanNode.canOpen,
    defaultGroupBy: kanbanNode.defaultGroupBy.name, groupScope: kanbanNode.groupScope.name,
    pageLimit: kanbanNode.pageLimit, create: kanbanNode.create, edit: kanbanNode.edit, delete: kanbanNode.delete,
}, {
    kind: "kanban", quickCreate: false, recordsDraggable: false, groupsDraggable: true, archivable: true,
    canOpen: true, defaultGroupBy: "stage_id", groupScope: "partner_id", pageLimit: 12,
    create: true, edit: false, delete: true,
});
const kanbanCard = kanbanNode.children[0];
check("buildKanbanView card regions", {
    cardKind: kanbanCard.kind,
    main: kanbanCard.children.filter((child) => child.kind === "field").map((child) => child.field.name),
    aside: kanbanCard.children.find((child) => child.kind === "kanban_section" && child.region === "aside").children.map((child) => child.field.name),
    footer: kanbanCard.children.find((child) => child.kind === "kanban_section" && child.region === "footer").children.map((child) => child.field.name),
    tagsWidget: kanbanCard.children.find((child) => child.kind === "kanban_section" && child.region === "footer").children[0].field.widget,
}, { cardKind: "kanban_card", main: ["name", "amount"], aside: ["user_id"], footer: ["tag_ids"], tagsWidget: "many2many_tags" });
const progressNode = kanbanNode.children[1];
check("buildKanbanView progressbar", {
    kind: progressNode.kind, field: progressNode.field.name, colors: progressNode.colors,
    sumField: progressNode.sumField.name, help: progressNode.help,
}, {
    kind: "kanban_progressbar", field: "state", colors: [{ value: "draft", tone: "info" }],
    sumField: "amount", help: "Progress",
});
const kanbanFlat = buildKanbanView("x.test", `<kanban><field name="name"/><field name="stage_id"/></kanban>`, typedFields).view.nodes[0];
check("buildKanbanView flat fields and defaults", {
    main: kanbanFlat.children[0].children.map((child) => child.field.name),
    quickCreate: kanbanFlat.quickCreate, recordsDraggable: kanbanFlat.recordsDraggable,
    pageLimit: kanbanFlat.pageLimit === undefined ? "absent" : kanbanFlat.pageLimit,
    defaultGroupBy: kanbanFlat.defaultGroupBy,
}, { main: ["name", "stage_id"], quickCreate: true, recordsDraggable: true, pageLimit: "absent", defaultGroupBy: null });
const kanbanOpen = buildKanbanView("x.test", `<kanban can_open="0" action="x.test.action_open" type="object"><field name="name"/></kanban>`, typedFields).view.nodes[0];
check("buildKanbanView can_open and open action", [
    kanbanOpen.canOpen, kanbanOpen.openAction, kanbanNode.openAction, kanbanFlat.openAction,
], [false, { action: "x.test.action_open", type: "object" }, undefined, undefined]);
const kanbanModifiers = buildKanbanView("x.test", `<kanban><templates><t t-name="card">
    <field name="name" required="state == 'draft'" readonly="state != 'draft'"/>
    <field name="stage_id" invisible="state == 'done'"/>
    <field name="partner_id" invisible="not partner_id"/>
</t></templates></kanban>`, typedFields);
const kanbanCardMod = kanbanModifiers.view.nodes[0].children[0];
const kanbanFieldByName = Object.fromEntries(kanbanCardMod.children.filter((child) => child.kind === "field").map((child) => [child.field.name, child.field]));
check("kanban field modifiers preserved", [
    Boolean(kanbanFieldByName.name.modifiers.required), Boolean(kanbanFieldByName.name.modifiers.readonly),
    Boolean(kanbanFieldByName.stage_id.modifiers.invisible), Boolean(kanbanFieldByName.partner_id.modifiers.invisible),
], [true, true, true, true]);
check("kanban modifier dependency field read", kanbanModifiers.view.fields.some((field) => field.name === "state"), true);
check("kanban effective modifiers", [
    effectiveField(kanbanFieldByName.stage_id, kanbanModifiers.view.fields, { state: "done", partner_id: false }).invisible,
    effectiveField(kanbanFieldByName.stage_id, kanbanModifiers.view.fields, { state: "draft", partner_id: [7, "P"] }).invisible,
    effectiveField(kanbanFieldByName.partner_id, kanbanModifiers.view.fields, { state: "draft", partner_id: false }).invisible,
    effectiveField(kanbanFieldByName.partner_id, kanbanModifiers.view.fields, { state: "draft", partner_id: [7, "P"] }).invisible,
    effectiveField(kanbanFieldByName.name, kanbanModifiers.view.fields, { state: "draft" }).required,
    effectiveField(kanbanFieldByName.name, kanbanModifiers.view.fields, { state: "done" }).readonly,
], [true, false, true, false, true, true]);

const hierarchyBuilt = buildHierarchyView("x.test", `<hierarchy parent_field="parent_id" child_field="name"
    avatar_field="avatar" color_field="color" count_field="count" draggable="1" label="Tree">
    <field name="name"/><field name="amount" invisible="1"/>
</hierarchy>`, typedFields);
const hierarchyNode = hierarchyBuilt.view.nodes[0];
check("buildHierarchyView root", {
    kind: hierarchyNode.kind, parentField: hierarchyNode.parentField.name, childField: hierarchyNode.childField.name,
    avatarField: hierarchyNode.avatarField.name, colorField: hierarchyNode.colorField.name,
    countField: hierarchyNode.countField.name, draggable: hierarchyNode.draggable, label: hierarchyNode.label,
    children: hierarchyNode.children.map((child) => [child.field.name, child.field.invisible]),
}, {
    kind: "hierarchy", parentField: "parent_id", childField: "name", avatarField: "avatar",
    colorField: "color", countField: "count", draggable: true, label: "Tree",
    children: [["name", false], ["amount", true]],
});
check("buildHierarchyView fields include parent", hierarchyBuilt.view.fields.map((field) => field.name).sort(),
    ["amount", "avatar", "color", "count", "id", "name", "parent_id"]);
const treeWarn = [];
const treeFallback = buildHierarchyView("x.tree", `<hierarchy><field name="name"/></hierarchy>`, {
    name: { type: "char", string: "Name" },
    ancestor_id: { type: "many2one", string: "Ancestor", relation: "x.tree" },
}, { warnings: treeWarn });
check("buildHierarchyView parent fallback", [treeFallback.view.nodes[0].parentField.name, treeWarn.length], ["ancestor_id", 1]);
throws("buildHierarchyView rejects missing parent", () => buildHierarchyView("x.tree", `<hierarchy/>`, { name: { type: "char", string: "Name" } }), "server");

const activityBuilt = buildActivityView("x.test", `<activity string="Activities" avatar_field="avatar">
    <field name="name"/><field name="amount" invisible="1"/>
</activity>`, typedFields);
const activityNode = activityBuilt.view.nodes[0];
check("buildActivityView root", {
    kind: activityNode.kind, avatarField: activityNode.avatarField.name,
    children: activityNode.children.map((child) => [child.field.name, child.field.invisible]),
}, { kind: "activity", avatarField: "avatar", children: [["name", false], ["amount", true]] });
const activityEmpty = buildActivityView("x.test", `<activity/>`, typedFields).view.nodes[0];
check("buildActivityView empty", [activityEmpty.children, activityEmpty.avatarField], [[], null]);

const ganttWarn = [];
const ganttBuilt = buildGanttView("x.test", `<gantt date_start="date" date_stop="date_end" group_by="state"
    label_field="name" color="user_id" default_scale="week" expand_groups="1" string="Plan"/>`, typedFields, { warnings: ganttWarn });
const ganttNode = ganttBuilt.view.nodes[0];
check("buildGanttView root", {
    kind: ganttNode.kind, dateStart: ganttNode.dateStart.name, dateStop: ganttNode.dateStop.name,
    groupBy: ganttNode.groupBy.name, labelField: ganttNode.labelField.name, color: ganttNode.color.name,
    defaultScale: ganttNode.defaultScale, expandGroups: ganttNode.expandGroups, label: ganttNode.label,
}, {
    kind: "gantt", dateStart: "date", dateStop: "date_end", groupBy: "state", labelField: "name",
    color: "user_id", defaultScale: "week", expandGroups: true, label: "Plan",
});
check("buildGanttView no warnings", ganttWarn.length, 0);
const ganttBad = [];
const ganttFallback = buildGanttView("x.test", `<gantt date_start="date" date_stop="date_end"
    label_field="user_id" default_scale="century"/>`, typedFields, { warnings: ganttBad }).view.nodes[0];
check("buildGanttView soft fallbacks", {
    labelField: ganttFallback.labelField, defaultScale: ganttFallback.defaultScale,
    groupBy: ganttFallback.groupBy, color: ganttFallback.color, expandGroups: ganttFallback.expandGroups,
    warnings: ganttBad.length,
}, { labelField: null, defaultScale: "month", groupBy: null, color: null, expandGroups: false, warnings: 2 });
throws("buildGanttView requires date_start", () => buildGanttView("x.test", `<gantt date_stop="date_end"/>`, typedFields), "server");
throws("buildGanttView requires distinct date fields", () => buildGanttView("x.test", `<gantt date_start="date" date_stop="date"/>`, typedFields), "server");
throws("buildGanttView rejects kind mismatch", () => buildGanttView("x.test", `<gantt date_start="date" date_stop="when"/>`, typedFields), "server");

const gridBuilt = buildGridView("x.test", `<grid row="state" period="date" measure="amount" edit="0"
    available="active" interval="week" lines="['amount', 'qty']" scope="partner_id"/>`, typedFields);
const gridNode = gridBuilt.view.nodes[0];
check("buildGridView root", {
    kind: gridNode.kind, row: gridNode.row.name, period: gridNode.period.name, measure: gridNode.measure.name,
    edit: gridNode.edit, available: gridNode.available.name, interval: gridNode.interval,
    lines: gridNode.lines.map((field) => field.name), scope: gridNode.scope.name,
}, {
    kind: "grid", row: "state", period: "date", measure: "amount", edit: false,
    available: "active", interval: "week", lines: ["amount", "qty"], scope: "partner_id",
});
const gridMonetary = buildGridView("x.test", `<grid row="state" period="date" measure="price" unit="currency_id" edit="0"/>`, typedFields).view.nodes[0];
check("buildGridView monetary", {
    measure: gridMonetary.measure.name, unit: gridMonetary.unit.name, edit: gridMonetary.edit,
    lines: gridMonetary.lines, interval: gridMonetary.interval, scope: gridMonetary.scope,
}, { measure: "price", unit: "currency_id", edit: false, lines: undefined, interval: undefined, scope: null });
throws("buildGridView rejects editable monetary measure", () => buildGridView("x.test", `<grid row="state" period="date" measure="price" unit="currency_id" edit="1"/>`, typedFields), "server");
throws("buildGridView rejects monetary without unit", () => buildGridView("x.test", `<grid row="state" period="date" measure="price"/>`, typedFields), "server");
throws("buildGridView rejects invalid row kind", () => buildGridView("x.test", `<grid row="amount" period="date" measure="qty"/>`, typedFields), "server");
throws("buildGridView rejects non-date period", () => buildGridView("x.test", `<grid row="state" period="when" measure="amount"/>`, typedFields), "server");
throws("buildGridView rejects lines without measure", () => buildGridView("x.test", `<grid row="state" period="date" measure="amount" lines="['qty']"/>`, typedFields), "server");
throws("buildGridView rejects interval", () => buildGridView("x.test", `<grid row="state" period="date" measure="amount" interval="month"/>`, typedFields), "server");
throws("buildGridView rejects wrong root", () => buildGridView("x.test", "<pivot/>", typedFields), "server");

const qwebBuilt = buildQwebView("x.test", `<t t-name="x.card"><div t-esc="name" t-if="name"><xpath expr="//div" position="inside"/></div></t>`, new Map());
const qwebNode = qwebBuilt.view.nodes[0];
check("buildQwebView root metadata", {
    type: qwebBuilt.view.type, kind: qwebNode.kind, rootTag: qwebNode.rootTag,
    templateName: qwebNode.templateName, elementCount: qwebNode.elementCount,
    directives: qwebNode.directives, inheritSpec: qwebNode.inheritSpec,
}, {
    type: "qweb", kind: "qweb", rootTag: "t", templateName: "x.card", elementCount: 3,
    directives: ["t-esc", "t-if", "t-name"], inheritSpec: true,
});
const qwebResponse = {
    views: { qweb: { arch: `<t t-name="x.card"><p><t t-out="value"/></p></t>`, id: 276 } },
    models: {},
};
const qwebDescribed = describeViewResponse("x.test", "qweb", qwebResponse);
check("describeViewResponse qweb", {
    type: qwebDescribed.type, id: qwebDescribed.view.id,
    rootTag: qwebDescribed.view.nodes[0].rootTag, directive: qwebDescribed.view.nodes[0].directives.includes("t-out"),
    inheritSpec: qwebDescribed.view.nodes[0].inheritSpec,
}, { type: "qweb", id: 276, rootTag: "t", directive: true, inheritSpec: false });
throws("buildQwebView rejects non text", () => buildQwebView("x.test", 5, new Map()), "server");

const typedResponse = {
    views: {
        pivot: { arch: `<pivot><field name="date" type="row"/><field name="amount" type="measure"/></pivot>`, id: 70, model: "x.test" },
        graph: { arch: `<graph type="pie"><field name="state"/><field name="amount" type="measure"/></graph>`, id: 71 },
        calendar: { arch: `<calendar date_start="date"><field name="name"/></calendar>`, id: 72 },
        kanban: { arch: `<kanban><templates><t t-name="card"><field name="name"/></t></templates></kanban>`, id: 73 },
        hierarchy: { arch: `<hierarchy parent_field="parent_id"><field name="name"/></hierarchy>`, id: 74 },
        activity: { arch: `<activity><field name="name"/></activity>`, id: 75 },
        gantt: { arch: `<gantt date_start="date" date_stop="date_end"/>`, id: 76 },
        grid: { arch: `<grid row="state" period="date" measure="amount"/>`, id: 77 },
        list: { arch: `<list><field name="name"/></list>`, id: 78 },
        search: { arch: `<search><field name="name"/></search>`, id: 79 },
    },
    models: { "x.test": { fields: typedFields } },
};
const describedPivot = describeViewResponse("x.test", "pivot", typedResponse);
check("describeViewResponse pivot", {
    type: describedPivot.type, id: describedPivot.view.id, kind: describedPivot.view.nodes[0].kind,
    amountKind: describedPivot.relatedModels.get("x.test").get("amount").kind,
    payloads: [...describedPivot.viewPayloads.keys()].sort(),
}, {
    type: "pivot", id: 70, kind: "pivot", amountKind: "float",
    payloads: ["activity", "calendar", "gantt", "graph", "grid", "hierarchy", "kanban", "list", "pivot", "search"],
});
check("describeViewResponse every typed view", {
    graph: describeViewResponse("x.test", "graph", typedResponse).view.nodes[0].mode,
    calendar: describeViewResponse("x.test", "calendar", typedResponse).view.nodes[0].dateStart.name,
    kanban: describeViewResponse("x.test", "kanban", typedResponse).view.nodes[0].children[0].children[0].field.name,
    hierarchy: describeViewResponse("x.test", "hierarchy", typedResponse).view.nodes[0].children[0].field.name,
    activity: describeViewResponse("x.test", "activity", typedResponse).view.nodes[0].children[0].field.name,
    gantt: describeViewResponse("x.test", "gantt", typedResponse).view.nodes[0].dateStop.name,
    grid: describeViewResponse("x.test", "grid", typedResponse).view.nodes[0].measure.name,
    list: describeViewResponse("x.test", "list", typedResponse).view.type,
}, {
    graph: "pie", calendar: "date", kanban: "name", hierarchy: "name", activity: "name",
    gantt: "date_end", grid: "amount", list: "list",
});
throws("describeViewResponse rejects invalid response", () => describeViewResponse("x.test", "pivot", null), "server");
throws("describeViewResponse rejects missing fields", () => describeViewResponse("x.test", "pivot", { views: typedResponse.views, models: {} }), "server");
throws("describeViewResponse rejects missing view", () => describeViewResponse("x.test", "gantt", {
    views: { pivot: typedResponse.views.pivot }, models: typedResponse.models,
}), "server");
throws("describeViewResponse rejects unknown type", () => describeViewResponse("x.test", "map", {
    views: { ...typedResponse.views, map: { arch: "<map/>" } }, models: typedResponse.models,
}), "unsupported");

// ---- real-view helpers: search view, field classes, labels through containers ----
const searchMeta = parseFieldMetadata("x.search", {
    name: { type: "char", string: "Name" },
    state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["posted", "Posted"]] },
    user_id: { type: "many2one", string: "User", relation: "res.users" },
});
const searchBuilt = buildSearchView("x.search", `<search>
    <field name="name" string="Invoice" filter_domain="[('name','ilike',self)]"/>
    <filter name="draft" string="Draft" domain="[('state','=','draft')]"/>
    <filter name="mine" domain="[('user_id','=',uid)]"/>
    <filter name="hidden" domain="[('state','=','posted')]" invisible="context.get('hide_hidden')"/>
</search>`, searchMeta);
check("buildSearchView fields/filters", [
    searchBuilt.model,
    searchBuilt.defaultField,
    searchBuilt.fields.map((field) => field.name),
    searchBuilt.filters.map((filter) => filter.name),
    Boolean(searchBuilt.fields[0].filterDomain),
    Boolean(searchBuilt.filters[2].invisible),
], ["x.search", "name", ["name"], ["draft", "mine", "hidden"], true, true]);

const classMeta = parseFieldMetadata("x.classes", {
    name: { type: "char", string: "Name" },
    partner_id: { type: "many2one", string: "Partner", relation: "res.partner" },
});
const classBuilt = buildFormView("x.classes", `<form><group>
    <label for="partner_id" string="Customer"/>
    <div class="o_col"><field name="partner_id" class="o_field_partner d-md-none"/></div>
    <field name="name" class="w-50 oe_inline"/>
</group></form>`, classMeta);
const findNode = (nodes, predicate) => {
    for (const node of nodes || []) {
        if (predicate(node)) return node;
        const nested = findNode(node.children, predicate);
        if (nested) return nested;
    }
    return null;
};
const classNodes = classBuilt.view.nodes[0].children;
const partnerNode = findNode(classNodes, (node) => node.kind === "field" && node.field?.name === "partner_id");
const nameNode = findNode(classNodes, (node) => node.kind === "field" && node.field?.name === "name");
const container = findNode(classNodes, (node) => node.kind === "container" && String(node.className).includes("o_col"));
check("field arch classes/label through container", [
    partnerNode?.label,
    partnerNode?.field?.className,
    nameNode?.field?.className,
    Boolean(container),
], ["Customer", "o_field_partner d-md-none", "w-50 oe_inline", true]);

const heroBuilt = buildFormView("x.hero", `<form><sheet>
    <div class="d-flex flex-column flex-md-row align-items-center gap-3">
        <field name="partner_id"/>
        <group class="o_form_header_details d-flex flex-column gap-md-0 w-100" style="min-width: 0">
            <h1><field name="name"/></h1>
            <div class="d-flex align-items-baseline w-md-50 gap-2">
                <i class="oi oi-filled d-none d-md-inline-flex" data-icon="mail" title="Email"/>
                <field name="name"/>
            </div>
        </group>
    </div>
</sheet></form>`, classMeta).view;
const heroGroup = findNode(heroBuilt.nodes, (node) => node.kind === "group");
const heroIcon = findNode(heroBuilt.nodes, (node) => node.kind === "container" && node.tag === "i");
check("hero group classes and icon metadata", [
    heroGroup?.className, heroGroup?.style, heroIcon?.icon, heroIcon?.title, heroIcon?.inline,
], ["o_form_header_details d-flex flex-column gap-md-0 w-100", "min-width: 0", "mail", "Email", true]);

// ---- view-specific field presentation: list columns, sums, decorations, kanban card fields ----
const presentationFields = {
    name: { type: "char", string: "Name" },
    amount_total: { type: "monetary", string: "Total" },
    state: { type: "selection", string: "State", selection: [["draft", "Draft"], ["posted", "Posted"]] },
    partner_id: { type: "many2one", string: "Partner", relation: "res.partner" },
};
const presentationList = buildListView("x.present", `<list decoration-info="state == 'draft'" decoration-muted="state == 'cancel'">
    <field name="name" optional="show" widget="char_with_placeholder_field" placeholder="/" decoration-bf="1" class="fw-bolder"/>
    <field name="amount_total" sum="Total" width="120px" decoration-danger="amount_total &lt; 0"/>
    <field name="state" widget="badge" optional="hide" decoration-info="state == 'draft'"/>
    <field name="partner_id" optional="hide" column_invisible="context.get('hide_partner')"/>
</list>`, presentationFields);
const listColumns = presentationList.view.columns;
const listByName = Object.fromEntries(listColumns.map((column) => [column.name, column]));
check("list column presentation metadata", [
    listByName.name.optional, listByName.name.widget, listByName.name.className,
    listByName.amount_total.sum, listByName.amount_total.width,
    listByName.state.optional, listByName.state.widget,
    listByName.partner_id.optional, listByName.partner_id.relation,
    Boolean(listByName.amount_total.decorations?.danger),
    Boolean(listByName.state.decorations?.info),
    Object.keys(presentationList.view.decorations || {}).sort(),
], ["show", "char_with_placeholder_field", "fw-bolder", "Total", "120px", "hide", "badge", "hide", "res.partner", true, true, ["info", "muted"]]);

const presentationKanban = buildKanbanView("x.present", `<kanban><templates><t t-name="card">
    <field name="name" class="fw-bolder"/>
    <field name="state" widget="badge" decoration-info="state == 'draft'"/>
    <field name="partner_id" widget="many2one_avatar_user" invisible="not partner_id"/>
</t></templates></kanban>`, presentationFields);
const cardNodes = presentationKanban.view.nodes[0].children[0].children;
const cardByName = Object.fromEntries(cardNodes.map((node) => [node.field.name, node.field]));
check("kanban card field presentation metadata", [
    cardByName.name.className,
    cardByName.state.widget,
    cardByName.state.selection?.[0]?.[1],
    Boolean(cardByName.state.decorations?.info),
    cardByName.partner_id.relation,
    cardByName.partner_id.widget,
    Boolean(cardByName.partner_id.modifiers?.invisible),
], ["fw-bolder", "badge", "Draft", true, "res.partner", "many2one_avatar_user", true]);

// ---- view arch <widget> nodes in form/list/kanban --------------------------------------
const widgetRawFields = {
    name: { type: "char", string: "Name" },
    active: { type: "boolean", string: "Active" },
    type: { type: "selection", string: "Type", selection: [["sale", "Sales"], ["purchase", "Purchase"]] },
    mon: { type: "boolean", string: "Monday" },
    show: { type: "boolean", string: "Show" },
};
const widgetFields = parseFieldMetadata("x.widgets", widgetRawFields);
const widgetForm = buildFormView("x.widgets", `<form><sheet>
    <widget name="documentation_link" path="/applications/general/users.html" label="Docs" icon="help" class="o_doc_link" invisible="not active" readonly="active" options="{'target': '_blank'}"/>
    <widget name="web_ribbon" title="Archived" bg_color="text-bg-danger" invisible="active"/>
    <widget name="week_days"/>
    <widget name="bad name!"/>
    <widget/>
    <field name="name"/>
</sheet></form>`, widgetFields);
const widgetSheet = widgetForm.view.nodes[0].children[0];
check("form widget nodes", widgetSheet.children.map((n) => n.kind === "field" ? "field:" + n.field.name : n.kind), ["widget", "ribbon", "widget", "field:name"]);
const docWidget = widgetSheet.children[0];
check("form widget descriptor", {
    widget: docWidget.widget,
    widgetInfo: docWidget.widgetInfo,
    label: docWidget.label,
    invisible: Boolean(docWidget.invisible && Array.isArray(docWidget.invisible.nodes)),
    readonly: Boolean(docWidget.readonly && Array.isArray(docWidget.readonly.nodes)),
}, {
    widget: "documentation_link",
    widgetInfo: {
        name: "documentation_link",
        attrs: { path: "/applications/general/users.html", label: "Docs", icon: "help", class: "o_doc_link" },
        options: { target: "_blank" },
        className: "o_doc_link",
    },
    label: "documentation_link",
    invisible: true,
    readonly: true,
});
check("form ribbon widget keeps ribbon node", [widgetSheet.children[1].kind, widgetSheet.children[1].text, widgetSheet.children[1].background, Boolean(widgetSheet.children[1].invisible)], ["ribbon", "Archived", "text-bg-danger", true]);
check("form widget invalid names skipped with warnings", widgetForm.warnings.filter((w) => w.includes("invalid name") && w.includes("skipped")).length, 2);
const formMon = widgetForm.view.fields.find((field) => field.name === "mon");
ok("form widget dependency field hidden/readable", formMon && formMon.invisible === true && formMon.readonly === false && formMon.forceSave === false);

const widgetList = buildListView("x.widgets", `<list>
    <field name="name"/>
    <widget name="mail_activity_list_reschedule_dropdown" invisible="not active" column_invisible="not show" label="Quick" options="{'compact': True}" class="w-auto" optional="show" width="80px"/>
    <widget name="week_days" string="Days" optional="hide"/>
    <widget name="bad name!"/>
</list>`, widgetFields);
const widgetColumns = widgetList.view.columns;
check("list widget columns", widgetColumns.slice(0, 3).map((c) => [c.name, c.kind, c.isWidget === true, c.label]), [
    ["name", "char", false, "Name"],
    ["widget:mail_activity_list_reschedule_dropdown:1", "widget", true, "Quick"],
    ["widget:week_days:2", "widget", true, "Days"],
]);
const listWidgetCol = widgetColumns[1];
check("list widget column descriptor", {
    widget: listWidgetCol.widget,
    columnKey: listWidgetCol.columnKey,
    options: listWidgetCol.options,
    className: listWidgetCol.className,
    optional: listWidgetCol.optional,
    width: listWidgetCol.width,
    hasInvisible: Boolean(listWidgetCol.modifiers?.invisible),
    hasColumnInvisible: Boolean(listWidgetCol.modifiers?.columnInvisible),
    widgetName: listWidgetCol.widgetInfo?.name,
}, {
    widget: "mail_activity_list_reschedule_dropdown",
    columnKey: "widget:mail_activity_list_reschedule_dropdown:1",
    options: { compact: true },
    className: "w-auto",
    optional: "show",
    width: "80px",
    hasInvisible: true,
    hasColumnInvisible: true,
    widgetName: "mail_activity_list_reschedule_dropdown",
});
check("list widget unsupported options warning", widgetList.warnings.filter((w) => w.includes("invalid name") && w.includes("skipped")).length, 1);
ok("list widget dependency field added", widgetList.view.fields.some((field) => field.name === "mon" && field.invisible === true && field.readonly === false));

const kanbanWidgetWarnings = [];
const widgetKanban = buildKanbanView("x.widgets", `<kanban><templates><t t-name="card">
    <field name="name"/>
    <widget name="web_ribbon" title="Lost" bg_color="text-bg-danger" invisible="not active"/>
    <widget name="account_file_uploader" title="Upload" class="m-1" options="{'btnClass': 'a'}"/>
    <widget name="bad name!"/>
    <aside><widget name="week_days"/></aside>
    <footer><widget name="documentation_link" path="/x" label="Docs"/></footer>
</t></templates></kanban>`, widgetFields, { warnings: kanbanWidgetWarnings });
const widgetCard = widgetKanban.view.nodes[0].children[0];
const widgetCardMain = widgetCard.children.filter((n) => !n.region);
check("kanban card widget nodes", widgetCardMain.map((n) => n.kind === "field" ? "field:" + n.field.name : n.kind + ":" + n.widget), ["field:name", "widget:web_ribbon", "widget:account_file_uploader"]);
const kanbanRibbon = widgetCardMain[1];
check("kanban ribbon widget descriptor", [
    kanbanRibbon.widgetInfo.attrs.title, kanbanRibbon.widgetInfo.attrs.bg_color,
    kanbanRibbon.widgetInfo.className, Boolean(kanbanRibbon.invisible), kanbanRibbon.label,
], ["Lost", "text-bg-danger", "", true, "web_ribbon"]);
const kanbanUploader = widgetCardMain[2];
check("kanban uploader widget descriptor", [
    kanbanUploader.widgetInfo.attrs.title, kanbanUploader.widgetInfo.attrs.class,
    kanbanUploader.widgetInfo.options.btnClass,
], ["Upload", "m-1", "a"]);
const kanbanAside = widgetCard.children.find((n) => n.kind === "kanban_section" && n.region === "aside");
const kanbanFooter = widgetCard.children.find((n) => n.kind === "kanban_section" && n.region === "footer");
check("kanban region widget nodes", [kanbanAside.children[0].kind + ":" + kanbanAside.children[0].widget, kanbanFooter.children[0].kind + ":" + kanbanFooter.children[0].widget], ["widget:week_days", "widget:documentation_link"]);
check("kanban widget invalid name warning", kanbanWidgetWarnings.filter((w) => w.includes("invalid name") && w.includes("skipped")).length, 1);
ok("kanban widget dependency fields added", !widgetKanban.view.fields.some((field) => field.name === "type") && widgetKanban.view.fields.some((field) => field.name === "mon" && field.invisible === true));

// ---- kanban embedded QWeb <templates> metadata ----------------------------------------
const kanbanTemplatesWarn = [];
const kanbanTemplatesBuilt = buildKanbanView("x.test", `<kanban highlight_color="color">
    <field name="color"/>
    <templates>
        <t t-name="menu" t-if="widget.editable">
            <a type="object" name="action_archive" context="{'active_id': id}">Archive</a>
            <field name="tag_ids" widget="many2many_tags"/>
        </t>
        <t t-name="card">
            <t t-set="hasPartner" t-value="record.partner_id.raw_value"/>
            <div t-att-class="{'o_highlight': record.active.raw_value}" t-if="record.state.raw_value === 'draft'">
                <field name="name" class="fw-bold"/>
            </div>
            <t t-elif="hasPartner"><span>Partner</span></t>
            <t t-else=""><span>Other</span></t>
            <button name="action_confirm" type="object" t-attf-class="btn btn-{{record.state.value}}">
                <field name="count"/> Confirm
            </button>
            <field name="hidden_note"/>
            <field name="missing_field"/>
        </t>
    </templates>
</kanban>`, typedFields, { warnings: kanbanTemplatesWarn });
const kanbanTemplatesNode = kanbanTemplatesBuilt.view.nodes[0];
check("kanban templates metadata names", kanbanTemplatesNode.templates.map((entry) => entry.name), ["menu", "card"]);
check("kanban templates metadata highlight color", kanbanTemplatesNode.highlightColor?.name, "color");
const kanbanCardTemplate = kanbanTemplatesNode.templates.find((entry) => entry.name === "card").node;
check("kanban card template root", [kanbanCardTemplate.kind, kanbanCardTemplate.tag, kanbanCardTemplate.attrs["t-name"]], ["element", "t", "card"]);
const kanbanCardDiv = kanbanCardTemplate.children.find((child) => child.kind === "element" && child.tag === "div");
const kanbanCardButton = kanbanCardTemplate.children.find((child) => child.kind === "element" && child.tag === "button");
check("kanban card template keeps markup and expressions", {
    divTag: kanbanCardDiv.tag,
    divAttrs: [kanbanCardDiv.attrs["t-if"], kanbanCardDiv.attrs["t-att-class"]],
    divChildField: [kanbanCardDiv.children[0].kind, kanbanCardDiv.children[0].field.name, kanbanCardDiv.children[0].attrs.class],
    buttonField: kanbanCardButton.children.find((child) => child.kind === "field").field.name,
    buttonText: kanbanCardButton.children.filter((child) => child.kind === "text").map((child) => child.text.trim()).join(""),
    hasSet: kanbanCardTemplate.children.some((child) => child.kind === "element" && child.attrs["t-set"] === "hasPartner"),
    hasElifElse: kanbanCardTemplate.children.filter((child) => child.kind === "element" && (child.attrs["t-elif"] !== undefined || child.attrs["t-else"] !== undefined)).length,
}, {
    divTag: "div",
    divAttrs: ["record.state.raw_value === 'draft'", "{'o_highlight': record.active.raw_value}"],
    divChildField: ["field", "name", "fw-bold"],
    buttonField: "count",
    buttonText: "Confirm",
    hasSet: true,
    hasElifElse: 2,
});
const kanbanMenuTemplate = kanbanTemplatesNode.templates.find((entry) => entry.name === "menu").node;
check("kanban menu template keeps action and field", {
    action: kanbanMenuTemplate.children.find((child) => child.tag === "a").attrs.name,
    field: kanbanMenuTemplate.children.find((child) => child.kind === "field").field.name,
}, { action: "action_archive", field: "tag_ids" });
check("kanban template fields enter view fields", ["name", "tag_ids", "count", "hidden_note", "color", "partner_id", "state", "active"]
    .every((name) => kanbanTemplatesBuilt.view.fields.some((field) => field.name === name)), true);
check("kanban template unknown field warning", kanbanTemplatesWarn.filter((warning) => warning.includes("missing_field")).length, 1);
const kanbanNoTemplates = buildKanbanView("x.test", `<kanban><field name="name"/></kanban>`, typedFields).view.nodes[0];
check("kanban without templates has no template tree", kanbanNoTemplates.templates, undefined);

// ---- view edit / read-only metadata ---------------------------------------------------
check("form edit mode validation values", [
    buildFormView("x.test", `<form><field name="name"/></form>`, typedFields).view.editMode,
    buildFormView("x.test", `<form edit_mode="read"><field name="name"/></form>`, typedFields).view.editMode,
    buildFormView("x.test", `<form edit_mode="edit"><field name="name"/></form>`, typedFields).view.editMode,
], [undefined, "read", "edit"]);
throws("form edit_mode invalid value rejected", () => buildFormView("x.test", `<form edit_mode="bogus"><field name="name"/></form>`, typedFields), "server");
throws("form edit_mode empty rejected", () => buildFormView("x.test", `<form edit_mode=""><field name="name"/></form>`, typedFields), "server");
throws("form edit_mode read requires editable form", () => buildFormView("x.test", `<form edit_mode="read" edit="0"><field name="name"/></form>`, typedFields), "server");
const formModeActions = buildFormView("x.test", `<form create="0" edit="1" delete="false" duplicate="0"><field name="name"/></form>`, typedFields).view;
check("form activeActions", formModeActions.activeActions, { type: "view", edit: true, create: false, delete: false, duplicate: false });
const formDefaultActions = buildFormView("x.test", `<form><field name="name"/></form>`, typedFields).view;
check("form activeActions defaults", [
    formDefaultActions.canCreate, formDefaultActions.canEdit, formDefaultActions.canDelete,
    formDefaultActions.activeActions,
], [undefined, undefined, undefined, { type: "view", edit: true, create: true, delete: true, duplicate: true }]);
const editableList = buildListView("x.test", `<list editable="bottom" create="0" edit="1" delete="0"><field name="name"/></list>`, typedFields).view;
check("list edit mode metadata", {
    editable: editableList.editable, canCreate: editableList.canCreate, canEdit: editableList.canEdit,
    canDelete: editableList.canDelete, activeActions: editableList.activeActions,
}, {
    editable: "bottom", canCreate: false, canEdit: true, canDelete: false,
    activeActions: { type: "view", edit: true, create: false, delete: false, duplicate: false },
});
const topList = buildListView("x.test", `<list editable="top"><field name="name"/></list>`, typedFields).view;
const trueList = buildListView("x.test", `<list editable="1"><field name="name"/></list>`, typedFields).view;
const plainList = buildListView("x.test", `<list><field name="name"/></list>`, typedFields).view;
check("list editable variants", [topList.editable, trueList.editable, plainList.editable, plainList.activeActions.edit], ["top", true, undefined, true]);
const kanbanActions = buildKanbanView("x.test", `<kanban create="0" edit="0" delete="1" duplicate="0"><field name="name"/></kanban>`, typedFields).view;
check("kanban activeActions and capabilities", {
    canCreate: kanbanActions.canCreate, canEdit: kanbanActions.canEdit, canDelete: kanbanActions.canDelete,
    activeActions: kanbanActions.activeActions,
}, {
    canCreate: false, canEdit: false, canDelete: true,
    activeActions: { type: "view", edit: false, create: false, delete: true, duplicate: false },
});

const searchGrouped = buildSearchView("x.search", `<search>
    <field name="name" string="Invoice" filter_domain="[('state','=','draft')]"/>
    <filter name="by_state" string="State" context="{'group_by': 'state'}"/>
    <filter name="by_user" context="{'group_by': 'user_id'}"/>
</search>`, searchMeta);
check("buildSearchView keeps group-by nodes", searchGrouped.groupByNodes.map((node) => [node.kind, node.name, node.label]),
    [["search_filter", "by_state", "State"], ["search_filter", "by_user", "by_user"]]);
check("buildSearchView group-by context ast", searchGrouped.groupByNodes.every((node) => Boolean(node.context) && typeof node.context === "object"), true);
check("buildSearchView filter_domain field stays searchable", [searchGrouped.fields.map((field) => field.name), Boolean(searchGrouped.fields[0].filterDomain)], [["name"], true]);
check("buildSearchView without group-by filters", [searchBuilt.groupByNodes, searchBuilt.fields.map((field) => field.name)], [[], ["name"]]);

const failures = checks.filter((item) => !item.ok);
const passed = checks.length - failures.length;
console.log(`web form meta replay: ${passed}/${checks.length} checks PASS`);
if (failures.length) process.exit(1);
