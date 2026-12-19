// SPDX-License-Identifier: MIT OR Apache-2.0
// Replay of the statement-free form/field pure module (web_forms_pure.js).
// No @odoo / @web imports: runs in plain Node with no browser or DOM.
import { isDeepStrictEqual, inspect } from "node:util";
import {
    ClientError, object, array, text, integer, combineFields,
    AUTHORING_LIMITS, AuthoringError, fail, failAdmission, resolveTreeLimits,
    checkAuthoredSource, checkAuthoredOutput, validateConditionPath,
    validateConditionLiteral, validateConditionTree, replaceConditionNode,
    removeConditionNode, appendConditionNode, nestConditionNode,
    AuthoringReader, parseConditionLiteral, AuthoringWriter,
    writeConditionLiteral, serializeConditionLiteral, DOMAIN_OPERATORS,
    validateDomainCondition, codecFailure, parseDomainSource,
    serializeDomainTree, RESERVED_EXPRESSION_FIELDS, admitExpressionField,
    EXPRESSION_OPERATORS, parseExpressionSource, serializeExpressionTree,
    NONE, TRUE, FALSE, boolVal, intVal, floatVal, strVal, listVal, tupleVal,
    dictVal, bytesVal, callableVal, isTruthy, evalExpressionAst,
    validateExpressionDocument, decodeExpressionAst, expressionValue,
    jsonValue, constantRelationContext, relationQuery, recordExpressionValue,
    effectiveField, effectiveNodes, columnVisible, fieldDecorations, occurrenceFields, badgeTones,
    FIELD_VIEW_CONTEXTS, fieldKind, fieldRequestedWidget, widgetAcceptsKind, CODE_FIELD_MODES, codeFieldMode,
    fieldWidgetKeyCandidates, resolveFieldWidgetEntry,
    readFieldOptions, absentPlaceholderInput, fieldTooltip, readRelationChoice,
    HTML_FIELD_LIMITS, sanitizeHtmlField, imageFieldSource, imageDataFromDataUrl,
    displayValue, safeLink, validateMonetaryAmount, asideContent, titleContent, appDisplay, blockDisplay,
    settingsAppNav, settingsActiveApp,
    groupGridColumn, groupColumnCount, notebookShownPage,
    asideInitiallyCollapsed, titleRowIcon, isDuplicateX2manyCaption,
    shouldOmitEmptyGroup, DATETIME_INPUT_LIMIT, DATETIME_FORMAT_LIMIT,
    decodeEditorLocale, editorLocaleFor, editorLocale, assertEditorValue,
    formatEditorValue, partsFromValue, valueFromParts, parseEditorValue,
    formatTimeValue, roundTimeValue, parseTimeValue, timeSuggestions,
    parseNumeric, formatNumeric, percentFromFraction, fractionFromPercent,
    BIN_SIZE_CONTEXT, isBinarySize, passwordModels, notificationClasses,
    specification, lineFields, newLineKey, lineCommands, linePolicy,
    touchNewLine, clearTouchedNewLines, applyLinePayload, lineDiff,
    writableValue, parentOnchangeValues, lineOnchangeValues,
    parseOnchangeWarning, applyOnchangeUpdate, relationDiff, RecordState,
    workspacePage, relatedId, SUBVIEW_DEPTH, rowIdentity, getInlineEdit,
    setInlineEdit, clearInlineEdit, isInlineEditableColumn, viewRefs,
    attachSubviews, lineList, lineLabel, lineDefault, normalizeLineDefaults,
    missingLineField, nativeLineScalars, lineDependency, presentationReads,
    beginInlineEditRow, startFreshInlineEdit, dropFreshInlineEdit,
    updateInlineCellDraft, mergeInlineOnchange, SourceKeyed, NON_TITLE_CHARS,
    declaredTitle, fallbackTitleField, markReadonlyNodes, normalizeDraftValue,
    draftValuesEqual, evaluateFieldEmptiness, evaluateFieldValidity,
    VIEW_WIDGET_LIMITS, viewWidgetInfo, viewWidgetDependencies, viewWidgetDependencyFields,
    widgetNodeVisible, documentationLinkUrl, viewWidgetClassTokens, viewWidgetClassNames,
    viewWidgetRibbon, parseUploadAttachments,
    FORM_EDIT_MODES, falsyContextValue, formEditMode, viewReadonlyForced,
    formCanEdit, formReadFirst, formInitialReadonly, formReadonlyAfterSave,
    formCanSwitchToEdit,
} from "../static/src/js/web_forms_pure.js";

const checks = [];
const check = (name, got, want) => {
    const ok = isDeepStrictEqual(got, want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${inspect(got, { depth: 6 })} want ${inspect(want, { depth: 6 })}`);
};
const throws = (name, fn, code, admission) => {
    try { fn(); checks.push({ name, ok: false }); console.error(`  FAIL ${name}: no throw`); }
    catch (e) {
        let ok = !code || e.code === code;
        if (admission !== undefined) ok = ok && e.admission === admission;
        checks.push({ name, ok });
        if (!ok) console.error(`  FAIL ${name}: code=${e.code} kind=${e.kind} admission=${e.admission} msg=${e.message}`);
    }
};
const rejects = async (name, fn, code) => {
    try { await fn(); checks.push({ name, ok: false }); console.error(`  FAIL ${name}: no rejection`); }
    catch (e) {
        const ok = !code || e.code === code;
        checks.push({ name, ok });
        if (!ok) console.error(`  FAIL ${name}: code=${e.code} kind=${e.kind} msg=${e.message}`);
    }
};
const codecRejects = (name, result, status, kind) => {
    const ok = result.status === status && typeof result.source === "string" && result.error?.kind === kind;
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${inspect(result, { depth: 6 })} want status=${status} kind=${kind}`);
};
const doc = (...nodes) => ({ schema: 1, nodes });
const literal = (value) => ({ kind: "literal", value });
const nameRef = (name) => ({ kind: "name", name });

// ---- errors & metadata ----------------------------------------------------------------
throws("object null", () => object(null), "server");
throws("object array", () => object([]), "server");
check("object ok", object({ a: 1 }), { a: 1 });
throws("array non-array", () => array("x", "items"), "server");
check("array ok", array([1, 2], "items"), [1, 2]);
throws("text non-string", () => text(3, "label"), "server");
check("text ok", text("abc", "label"), "abc");
check("integer 0 ok", integer(0, "count"), 0);
throws("integer negative", () => integer(-1, "count"), "server");
throws("integer fraction", () => integer(1.5, "count"), "server");
throws("integer unsafe", () => integer(9007199254740992, "count"), "server");
const combinedFields = combineFields([
    { name: "a", type: "first", readonly: true, required: false, invisible: true, forceSave: true },
    { name: "a", type: "second", readonly: false, required: true, invisible: false, forceSave: false },
    { name: "b", type: "only", readonly: false, required: false, invisible: false, forceSave: false },
]);
check("combineFields len", combinedFields.length, 2);
check("combineFields merged policy", [combinedFields[0].readonly, combinedFields[0].required, combinedFields[0].invisible, combinedFields[0].forceSave], [false, true, false, true]);
check("combineFields visible spread", combinedFields[0].type, "second");
check("combineFields keeps single", combinedFields[1], { name: "b", type: "only", readonly: false, required: false, invisible: false, forceSave: false });

// ---- authoring limits & literals ------------------------------------------------------
check("authoring limits", AUTHORING_LIMITS, { sourceBytes: 65536, outputBytes: 65536, nodes: 1024, depth: 32 });
check("resolveTreeLimits defaults", resolveTreeLimits(), { sourceBytes: 65536, outputBytes: 65536, nodes: 1024, depth: 32 });
check("resolveTreeLimits lowered", resolveTreeLimits({ nodes: 5 }).nodes, 5);
throws("resolveTreeLimits zero", () => resolveTreeLimits({ nodes: 0 }), "validation", false);
throws("resolveTreeLimits over max", () => resolveTreeLimits({ depth: 33 }), "validation", false);
throws("resolveTreeLimits unknown key", () => resolveTreeLimits({ bogus: 1 }), "validation", false);
throws("resolveTreeLimits fraction", () => resolveTreeLimits({ sourceBytes: 1.5 }), "validation", false);
check("checkAuthoredSource ok", checkAuthoredSource("abc"), undefined);
throws("checkAuthoredSource too long", () => checkAuthoredSource("x".repeat(65537)), "validation", true);
throws("checkAuthoredSource multibyte", () => checkAuthoredSource("é".repeat(32769)), "validation", true);
throws("checkAuthoredOutput too long", () => checkAuthoredOutput("x".repeat(65537)), "validation", true);
check("validateConditionPath ok", validateConditionPath("partner_id.name_1"), undefined);
throws("validateConditionPath leading digit", () => validateConditionPath("1name"), "validation");
throws("validateConditionPath double dot", () => validateConditionPath("a..b"), "validation");
throws("validateConditionPath too long", () => validateConditionPath("a".repeat(1025)), "validation", true);
check("validateConditionLiteral none", validateConditionLiteral({ kind: "none" }), undefined);
check("validateConditionLiteral int64 max", validateConditionLiteral({ kind: "integer", value: "9223372036854775807" }), undefined);
throws("validateConditionLiteral int leading zero", () => validateConditionLiteral({ kind: "integer", value: "01" }), "validation");
throws("validateConditionLiteral int overflow", () => validateConditionLiteral({ kind: "integer", value: "9223372036854775808" }), "validation");
throws("validateConditionLiteral float inf", () => validateConditionLiteral({ kind: "float", value: Infinity }), "validation");
throws("validateConditionLiteral bool string", () => validateConditionLiteral({ kind: "boolean", value: "true" }), "validation");
throws("validateConditionLiteral unknown kind", () => validateConditionLiteral({ kind: "weird" }), "validation");
throws("validateConditionLiteral extra key", () => validateConditionLiteral({ kind: "none", extra: 1 }), "validation");
const cyclicLiteral = { kind: "list", items: [] };
cyclicLiteral.items.push(cyclicLiteral);
throws("validateConditionLiteral cycle", () => validateConditionLiteral(cyclicLiteral), "validation");
throws("validateConditionLiteral depth", () => validateConditionLiteral({ kind: "list", items: [{ kind: "list", items: [{ kind: "none" }] }] }, { depth: 2 }), "validation", true);
throws("validateConditionLiteral nodes", () => validateConditionLiteral({ kind: "list", items: [{ kind: "none" }, { kind: "none" }] }, { nodes: 2 }), "validation", true);

// ---- condition trees ------------------------------------------------------------------
const condA = { id: "a", kind: "condition", path: "name", operator: "=", value: { kind: "string", value: "x" } };
const condB = { id: "b", kind: "condition", path: "active", operator: "=", value: { kind: "boolean", value: true } };
const rootAnd = { id: "r", kind: "and", children: [condA, condB] };
check("validateConditionTree ok", validateConditionTree(rootAnd), undefined);
check("validateConditionTree constant", validateConditionTree({ id: "c", kind: "constant", value: false }), undefined);
throws("validateConditionTree duplicate id", () => validateConditionTree({ id: "r", kind: "and", children: [{ ...condA, id: "r" }] }), "validation");
throws("validateConditionTree empty id", () => validateConditionTree({ id: "", kind: "constant", value: true }), "validation");
throws("validateConditionTree unknown kind", () => validateConditionTree({ id: "x", kind: "xor" }), "validation");
throws("validateConditionTree empty operator", () => validateConditionTree({ ...condA, operator: "" }), "validation");
throws("validateConditionTree bad path", () => validateConditionTree({ ...condA, path: "a..b" }), "validation");
throws("validateConditionTree depth", () => validateConditionTree({ id: "r", kind: "and", children: [condA] }, { depth: 1 }), "validation", true);
throws("validateConditionTree nodes", () => validateConditionTree(rootAnd, { nodes: 2 }), "validation", true);
const cyclicTree = { id: "r", kind: "and", children: [] };
cyclicTree.children.push(cyclicTree);
throws("validateConditionTree cycle", () => validateConditionTree(cyclicTree), "validation");
throws("validateConditionTree condition no value", () => validateConditionTree({ id: "a", kind: "condition", path: "name", operator: "=" }), "validation");
throws("validateConditionTree constant nonbool", () => validateConditionTree({ id: "c", kind: "constant", value: 1 }), "validation");
const replaced = replaceConditionNode(rootAnd, "a", { id: "c", kind: "constant", value: true });
check("replaceConditionNode", replaced.children.map((n) => n.id), ["c", "b"]);
check("replaceConditionNode root kept", replaced.id, "r");
check("replaceConditionNode original untouched", rootAnd.children[0].id, "a");
throws("replaceConditionNode missing", () => replaceConditionNode(rootAnd, "zz", { id: "c", kind: "constant", value: true }), "validation");
throws("replaceConditionNode invalid replacement", () => replaceConditionNode(rootAnd, "a", { id: "c", kind: "constant", value: 1 }), "validation");
const removed = removeConditionNode(rootAnd, "a");
check("removeConditionNode sibling", removed.children.map((n) => n.id), ["b"]);
const emptied = removeConditionNode(rootAnd, "b");
check("removeConditionNode keeps b?", emptied.children.map((n) => n.id), ["a"]);
check("removeConditionNode prunes root", (() => { const t = { id: "r", kind: "and", children: [condA] }; return removeConditionNode(t, "a"); })(), { id: "r", kind: "and", children: [] });
const nestedNot = { id: "r", kind: "and", children: [{ id: "n", kind: "not", child: condA }, condB] };
check("removeConditionNode prunes not", removeConditionNode(nestedNot, "a").children.map((n) => n.id), ["b"]);
const appended = appendConditionNode(rootAnd, "r", { id: "c", kind: "constant", value: true });
check("appendConditionNode", appended.children.map((n) => n.id), ["a", "b", "c"]);
throws("appendConditionNode to condition", () => appendConditionNode(rootAnd, "a", { id: "c", kind: "constant", value: true }), "validation");
throws("appendConditionNode missing parent", () => appendConditionNode(rootAnd, "zz", { id: "c", kind: "constant", value: true }), "validation");
const nested = nestConditionNode(rootAnd, "a", "g");
check("nestConditionNode wrapper", [nested.children[0].id, nested.children[0].kind, nested.children[0].children[0].id], ["g", "or", "a"]);
const nestedRoot = nestConditionNode(rootAnd, "r", "g2");
check("nestConditionNode root", [nestedRoot.id, nestedRoot.kind, nestedRoot.children[0].id], ["g2", "and", "r"]);
throws("nestConditionNode missing", () => nestConditionNode(rootAnd, "zz", "g"), "validation");

// ---- literal reader / writer ----------------------------------------------------------
check("parseConditionLiteral True", parseConditionLiteral("  True  "), { kind: "boolean", value: true });
check("parseConditionLiteral False", parseConditionLiteral("False"), { kind: "boolean", value: false });
check("parseConditionLiteral None", parseConditionLiteral("None"), { kind: "none" });
check("parseConditionLiteral int", parseConditionLiteral("-45"), { kind: "integer", value: "-45" });
check("parseConditionLiteral int -0 canonical", parseConditionLiteral("-0"), { kind: "integer", value: "0" });
check("parseConditionLiteral float", parseConditionLiteral("1.5"), { kind: "float", value: 1.5 });
check("parseConditionLiteral exponent", parseConditionLiteral("1e3"), { kind: "float", value: 1000 });
check("parseConditionLiteral string escapes", parseConditionLiteral("'a\\n\\t\\x41\\u0042'"), { kind: "string", value: "a\n\tAB" });
check("parseConditionLiteral double quote", parseConditionLiteral('"hi"'), { kind: "string", value: "hi" });
check("parseConditionLiteral list", parseConditionLiteral("[1, 2]"), { kind: "list", items: [{ kind: "integer", value: "1" }, { kind: "integer", value: "2" }] });
check("parseConditionLiteral tuple one", parseConditionLiteral("(1,)"), { kind: "tuple", items: [{ kind: "integer", value: "1" }] });
check("parseConditionLiteral paren scalar", parseConditionLiteral("(1)"), { kind: "integer", value: "1" });
check("parseConditionLiteral empty list", parseConditionLiteral("[]"), { kind: "list", items: [] });
check("parseConditionLiteral empty tuple", parseConditionLiteral("()"), { kind: "tuple", items: [] });
throws("parseConditionLiteral trailing text", () => parseConditionLiteral("True False"), "validation");
throws("parseConditionLiteral dynamic operand", () => parseConditionLiteral("field_x"), "validation");
throws("parseConditionLiteral leading zero", () => parseConditionLiteral("01"), "validation");
throws("parseConditionLiteral overflow", () => parseConditionLiteral("9223372036854775808"), "validation");
throws("parseConditionLiteral float overflow", () => parseConditionLiteral("1e999"), "validation");
throws("parseConditionLiteral unterminated string", () => parseConditionLiteral("'abc"), "validation");
throws("parseConditionLiteral raw newline", () => parseConditionLiteral("'a\nb'"), "validation");
throws("parseConditionLiteral bad escape", () => parseConditionLiteral("'a\\q'"), "validation");
throws("parseConditionLiteral bad hex escape", () => parseConditionLiteral("'\\x4'"), "validation");
throws("parseConditionLiteral source limit", () => parseConditionLiteral("True", { sourceBytes: 2 }), "validation", true);
const reader = new AuthoringReader("  abc  ");
check("AuthoringReader peek skip", reader.peek(), "a");
check("AuthoringReader word prefix guard", reader.word("ab"), false);
check("AuthoringReader word ok", [reader.word("abc"), reader.offset], [true, 5]);
throws("AuthoringReader invalid whitespace", () => new AuthoringReader("\u00a0a").peek(), "validation");
const outWriter = new AuthoringWriter({ outputBytes: 4 });
outWriter.push("abc");
throws("AuthoringWriter output limit", () => outWriter.push("de"), "validation", true);
check("AuthoringWriter finish", outWriter.finish(), "abc");
check("serializeConditionLiteral int", serializeConditionLiteral({ kind: "integer", value: "123" }), "123");
check("serializeConditionLiteral float", serializeConditionLiteral({ kind: "float", value: 1 }), "1.0");
check("serializeConditionLiteral neg zero", serializeConditionLiteral({ kind: "float", value: -0 }), "-0.0");
check("serializeConditionLiteral bool", serializeConditionLiteral({ kind: "boolean", value: false }), "False");
check("serializeConditionLiteral string", serializeConditionLiteral({ kind: "string", value: "it's\n" }), "'it\\'s\\n'");
check("serializeConditionLiteral list", serializeConditionLiteral({ kind: "list", items: [{ kind: "integer", value: "1" }, { kind: "boolean", value: true }] }), "[1, True]");
check("serializeConditionLiteral tuple one", serializeConditionLiteral({ kind: "tuple", items: [{ kind: "integer", value: "1" }] }), "(1,)");
check("serializeConditionLiteral control escape", serializeConditionLiteral({ kind: "string", value: "\u0001" }), "'\\u0001'");
throws("serializeConditionLiteral output limit", () => serializeConditionLiteral({ kind: "string", value: "abcdef" }, { outputBytes: 4 }), "validation", true);

// ---- domain codec ---------------------------------------------------------------------
check("DOMAIN_OPERATORS known", [DOMAIN_OPERATORS.has("=?"), DOMAIN_OPERATORS.has("not ilike"), DOMAIN_OPERATORS.has("!")], [true, true, false]);
check("validateDomainCondition eq none", validateDomainCondition("=", { kind: "none" }), undefined);
check("validateDomainCondition in list", validateDomainCondition("in", { kind: "list", items: [] }), undefined);
throws("validateDomainCondition any!", () => validateDomainCondition("any!", { kind: "none" }), "validation");
throws("validateDomainCondition not any!", () => validateDomainCondition("not any!", { kind: "none" }), "validation");
throws("validateDomainCondition unknown", () => validateDomainCondition("~", { kind: "none" }), "unsupported");
throws("validateDomainCondition in scalar", () => validateDomainCondition("in", { kind: "integer", value: "1" }), "validation");
throws("validateDomainCondition like int", () => validateDomainCondition("like", { kind: "integer", value: "1" }), "validation");
const domainParsed = parseDomainSource('[("name", "=", "x")]');
check("parseDomainSource status", domainParsed.status, "supported");
check("parseDomainSource source retained", domainParsed.source, '[("name", "=", "x")]');
check("parseDomainSource condition", [domainParsed.tree.kind, domainParsed.tree.path, domainParsed.tree.operator, domainParsed.tree.value], ["condition", "name", "=", { kind: "string", value: "x" }]);
check("parseDomainSource none to false", parseDomainSource('[("parent_id", "=", None)]').tree.value, { kind: "boolean", value: false });
check("parseDomainSource true constant", parseDomainSource("[(1, '=', 1)]").tree, { id: "n0", kind: "constant", value: true });
check("parseDomainSource false constant", parseDomainSource("[(0, '=', 1)]").tree, { id: "n0", kind: "constant", value: false });
check("parseDomainSource bare True", parseDomainSource("True").tree, { id: "n0", kind: "constant", value: true });
const domainAnd = parseDomainSource('["&", ("a", "=", 1), ("b", "=", 2)]');
check("parseDomainSource and", [domainAnd.status, domainAnd.tree.kind, domainAnd.tree.children.map((n) => n.path)], ["supported", "and", ["a", "b"]]);
check("parseDomainSource or", parseDomainSource('["|", ("a", "=", 1), ("b", "=", 2)]').tree.kind, "or");
check("parseDomainSource not", (() => { const t = parseDomainSource('["!", ("a", "=", 1)]').tree; return [t.kind, t.child.path]; })(), ["not", "a"]);
const flattened = parseDomainSource('["&", "&", ("a", "=", 1), ("b", "=", 2), ("c", "=", 3)]').tree;
check("parseDomainSource flatten and", [flattened.kind, flattened.children.length, flattened.children.map((n) => n.path)], ["and", 3, ["a", "b", "c"]]);
const d1 = parseDomainSource('[("a", "=")]');
codecRejects("parseDomainSource tuple arity", d1, "invalid", "validation");
check("parseDomainSource failure preserves source", d1.source, '[("a", "=")]');
codecRejects("parseDomainSource forbidden operator", parseDomainSource('[("a", "any!", 1)]'), "invalid", "validation");
codecRejects("parseDomainSource unsupported operator", parseDomainSource('[("a", "~", 1)]'), "unsupported", "unsupported");
codecRejects("parseDomainSource bad path", parseDomainSource('[("1a", "=", 1)]'), "invalid", "validation");
codecRejects("parseDomainSource missing operand", parseDomainSource('["&", ("a", "=", 1)]'), "invalid", "validation");
codecRejects("parseDomainSource not list", parseDomainSource('"abc"'), "invalid", "validation");
codecRejects("parseDomainSource dynamic", parseDomainSource("foo"), "unsupported", "unsupported");
throws("parseDomainSource non-string", () => parseDomainSource(42), "validation");
const limitedDomain = parseDomainSource("True", { sourceBytes: 2 });
check("parseDomainSource source limit", [limitedDomain.status, limitedDomain.error.kind, limitedDomain.error.admission], ["invalid", "validation", true]);
check("serializeDomainTree condition", serializeDomainTree({ id: "r", kind: "condition", path: "name", operator: "=", value: { kind: "string", value: "x" } }), "[('name', '=', 'x')]");
check("serializeDomainTree constant true", serializeDomainTree({ id: "r", kind: "constant", value: true }), "[(1, '=', 1)]");
check("serializeDomainTree constant false", serializeDomainTree({ id: "r", kind: "constant", value: false }), "[(0, '=', 1)]");
check("serializeDomainTree and", serializeDomainTree(rootAnd), "['&', ('name', '=', 'x'), ('active', '=', True)]");
check("serializeDomainTree or", serializeDomainTree({ id: "r", kind: "or", children: [condA, condB] }), "['|', ('name', '=', 'x'), ('active', '=', True)]");
check("serializeDomainTree not", serializeDomainTree({ id: "r", kind: "not", child: condA }), "['!', ('name', '=', 'x')]");
check("serializeDomainTree none value", serializeDomainTree({ id: "r", kind: "condition", path: "a", operator: "=", value: { kind: "none" } }), "[('a', '=', False)]");
check("serializeDomainTree empty and", serializeDomainTree({ id: "r", kind: "and", children: [] }), "[]");
check("serializeDomainTree empty or", serializeDomainTree({ id: "r", kind: "or", children: [] }), "[(0, '=', 1)]");
check("serializeDomainTree empty nested and", serializeDomainTree({ id: "r", kind: "or", children: [{ id: "e", kind: "and", children: [] }] }), "[(1, '=', 1)]");
throws("serializeDomainTree field node", () => serializeDomainTree({ id: "r", kind: "field", path: "a" }), "validation");
throws("serializeDomainTree bad operator", () => serializeDomainTree({ id: "r", kind: "condition", path: "a", operator: "~", value: { kind: "none" } }), "unsupported");
throws("serializeDomainTree duplicate ids", () => serializeDomainTree({ id: "r", kind: "and", children: [{ ...condA, id: "r" }] }), "validation");

// ---- expression codec ----------------------------------------------------------------
check("RESERVED_EXPRESSION_FIELDS", [RESERVED_EXPRESSION_FIELDS.has("class"), RESERVED_EXPRESSION_FIELDS.has("__debug__"), RESERVED_EXPRESSION_FIELDS.has("name")], [true, true, false]);
check("admitExpressionField ok", admitExpressionField("name"), undefined);
throws("admitExpressionField reserved", () => admitExpressionField("class", 5), "unsupported");
check("admitExpressionField offset", (() => { try { admitExpressionField("for", 7); } catch (e) { return [e.offset, e.kind]; } })(), [7, "unsupported"]);
check("EXPRESSION_OPERATORS", [EXPRESSION_OPERATORS.has("=="), EXPRESSION_OPERATORS.has("not in"), EXPRESSION_OPERATORS.has("="), EXPRESSION_OPERATORS.size], [true, true, false, 10]);
const exprField = parseExpressionSource("a", ["a"]);
check("parseExpressionSource field", [exprField.status, exprField.tree.kind, exprField.tree.path], ["supported", "field", "a"]);
const exprOr = parseExpressionSource("a and b or c", ["a", "b", "c"]).tree;
check("parseExpressionSource precedence", [exprOr.kind, exprOr.children[0].kind, exprOr.children[1].path], ["or", "and", "c"]);
check("parseExpressionSource not shape", (() => { const t = parseExpressionSource("not a", ["a"]).tree; return [t.kind, t.child.kind, t.child.path]; })(), ["not", "field", "a"]);
check("parseExpressionSource compare", (() => { const t = parseExpressionSource("a == 1", ["a"]).tree; return [t.kind, t.path, t.operator, t.value]; })(), ["condition", "a", "==", { kind: "integer", value: "1" }]);
check("parseExpressionSource in", (() => { const t = parseExpressionSource("a in [1, 2]", ["a"]).tree; return [t.operator, t.value.kind, t.value.items.length]; })(), ["in", "list", 2]);
check("parseExpressionSource not in tuple", (() => { const t = parseExpressionSource("a not in (1,)", ["a"]).tree; return [t.operator, t.value.kind]; })(), ["not in", "tuple"]);
check("parseExpressionSource is None", (() => { const t = parseExpressionSource("a is None", ["a"]).tree; return [t.operator, t.value.kind]; })(), ["is", "none"]);
check("parseExpressionSource is not bool", (() => { const t = parseExpressionSource("a is not True", ["a"]).tree; return [t.operator, t.value]; })(), ["is not", { kind: "boolean", value: true }]);
check("parseExpressionSource parentheses", (() => { const t = parseExpressionSource("(a or b) and c", ["a", "b", "c"]).tree; return [t.kind, t.children[0].kind, t.children[1].path]; })(), ["and", "or", "c"]);
check("parseExpressionSource constant", parseExpressionSource("False", []).tree, { id: "n0", kind: "constant", value: false });
codecRejects("parseExpressionSource is int", parseExpressionSource("a is 1", ["a"]), "unsupported", "unsupported");
codecRejects("parseExpressionSource in scalar", parseExpressionSource("a in 1", ["a"]), "invalid", "validation");
codecRejects("parseExpressionSource lone not", parseExpressionSource("a not 1", ["a"]), "unsupported", "unsupported");
codecRejects("parseExpressionSource unknown field", parseExpressionSource("unknown", ["a"]), "unsupported", "unsupported");
codecRejects("parseExpressionSource dotted", parseExpressionSource("a.b", ["a"]), "unsupported", "unsupported");
codecRejects("parseExpressionSource reserved", parseExpressionSource("class", ["class"]), "unsupported", "unsupported");
codecRejects("parseExpressionSource call", parseExpressionSource("a()", ["a"]), "unsupported", "unsupported");
codecRejects("parseExpressionSource trailing", parseExpressionSource("a == 1 b", ["a", "b"]), "unsupported", "unsupported");
codecRejects("parseExpressionSource empty", parseExpressionSource("", ["a"]), "invalid", "validation");
codecRejects("parseExpressionSource bad literal", parseExpressionSource("a == [1,", ["a"]), "invalid", "validation");
codecRejects("parseExpressionSource missing paren", parseExpressionSource("(a", ["a"]), "invalid", "validation");
const deepExpr = parseExpressionSource("(".repeat(33) + "a" + ")".repeat(33), ["a"]);
check("parseExpressionSource paren limit", [deepExpr.status, deepExpr.error.kind, deepExpr.error.admission], ["invalid", "validation", true]);
throws("parseExpressionSource non-string", () => parseExpressionSource(42, []), "validation");
throws("parseExpressionSource fields not array", () => parseExpressionSource("a", null), "validation");
throws("parseExpressionSource fields bad element", () => parseExpressionSource("a", [1]), "validation");
throws("parseExpressionSource too many fields", () => parseExpressionSource("a", Array.from({ length: 1025 }, (_, i) => `f${i}`)), "validation");
const exprTree = { id: "r", kind: "and", children: [{ id: "a", kind: "field", path: "a" }, { id: "b", kind: "field", path: "b" }] };
check("serializeExpressionTree and", serializeExpressionTree(exprTree), "a and b");
check("serializeExpressionTree constant", serializeExpressionTree({ id: "r", kind: "constant", value: true }), "True");
check("serializeExpressionTree condition", serializeExpressionTree({ id: "r", kind: "condition", path: "a", operator: "==", value: { kind: "integer", value: "1" } }), "a == 1");
check("serializeExpressionTree string", serializeExpressionTree({ id: "r", kind: "condition", path: "a", operator: "!=", value: { kind: "string", value: "x" } }), "a != 'x'");
check("serializeExpressionTree not", serializeExpressionTree({ id: "r", kind: "not", child: { id: "a", kind: "field", path: "a" } }), "not a");
check("serializeExpressionTree parens", serializeExpressionTree({ id: "r", kind: "and", children: [{ id: "o", kind: "or", children: [{ id: "a", kind: "field", path: "a" }, { id: "b", kind: "field", path: "b" }] }, { id: "c", kind: "field", path: "c" }] }), "(a or b) and c");
check("serializeExpressionTree no extra parens", serializeExpressionTree({ id: "r", kind: "or", children: [{ id: "g", kind: "and", children: [{ id: "a", kind: "field", path: "a" }, { id: "b", kind: "field", path: "b" }] }, { id: "c", kind: "field", path: "c" }] }), "a and b or c");
check("serializeExpressionTree not parens", serializeExpressionTree({ id: "r", kind: "not", child: { id: "g", kind: "and", children: [{ id: "a", kind: "field", path: "a" }, { id: "b", kind: "field", path: "b" }] } }), "not (a and b)");
check("serializeExpressionTree not not", serializeExpressionTree({ id: "r", kind: "not", child: { id: "n", kind: "not", child: { id: "a", kind: "field", path: "a" } } }), "not not a");
check("serializeExpressionTree empty and", serializeExpressionTree({ id: "r", kind: "and", children: [] }), "True");
check("serializeExpressionTree empty or", serializeExpressionTree({ id: "r", kind: "or", children: [] }), "False");
throws("serializeExpressionTree dotted field", () => serializeExpressionTree({ id: "r", kind: "field", path: "a.b" }), "unsupported");
throws("serializeExpressionTree dotted condition", () => serializeExpressionTree({ id: "r", kind: "condition", path: "a.b", operator: "==", value: { kind: "integer", value: "1" } }), "unsupported");
throws("serializeExpressionTree reserved", () => serializeExpressionTree({ id: "r", kind: "field", path: "class" }), "unsupported");
throws("serializeExpressionTree bad operator", () => serializeExpressionTree({ id: "r", kind: "condition", path: "a", operator: "=", value: { kind: "integer", value: "1" } }), "unsupported");
throws("serializeExpressionTree is int", () => serializeExpressionTree({ id: "r", kind: "condition", path: "a", operator: "is", value: { kind: "integer", value: "1" } }), "unsupported");
throws("serializeExpressionTree in scalar", () => serializeExpressionTree({ id: "r", kind: "condition", path: "a", operator: "in", value: { kind: "integer", value: "1" } }), "validation");

// ---- expression value model & evaluator ----------------------------------------------
check("NONE TRUE FALSE", [NONE, TRUE, FALSE], [{ kind: "none" }, { kind: "bool", value: true }, { kind: "bool", value: false }]);
check("truthiness literals", [NONE, TRUE, FALSE].map(isTruthy), [false, true, false]);
check("value constructors", [boolVal(0), intVal(5n), floatVal(0.5), strVal(3), listVal([TRUE]), tupleVal([FALSE]), bytesVal(new Uint8Array()), dictVal([[strVal("k"), NONE]])], [
    { kind: "bool", value: false }, { kind: "int", value: 5n }, { kind: "float", value: 0.5 }, { kind: "str", value: "3" },
    { kind: "list", items: [TRUE] }, { kind: "tuple", items: [FALSE] }, { kind: "bytes", value: new Uint8Array() }, { kind: "dict", entries: [[{ kind: "str", value: "k" }, NONE]] },
]);
const fn = () => TRUE;
check("callableVal shape", (() => { const c = callableVal("lower", fn); return [c.kind, c.name, c.qualname, typeof c.call]; })(), ["callable", "lower", "lower", "function"]);
check("callableVal qualname", callableVal("x", fn, "obj.x").qualname, "obj.x");
const truthyCases = [NONE, FALSE, TRUE, intVal(0n), intVal(1n), floatVal(0), floatVal(NaN), floatVal(1), strVal(""), strVal("a"), bytesVal(new Uint8Array()), bytesVal(new Uint8Array([0])), listVal([]), listVal([FALSE]), tupleVal([]), dictVal([]), dictVal([[strVal("a"), FALSE]]), callableVal("f", fn)];
check("isTruthy cases", truthyCases.map(isTruthy), [false, false, true, false, true, false, false, true, false, true, false, true, false, true, false, false, true, true]);
check("eval literal bool", evalExpressionAst({ nodes: [literal({ kind: "bool", value: true })] }), TRUE);
check("eval literal none", evalExpressionAst({ nodes: [literal({ kind: "none" })] }), NONE);
check("eval literal int", evalExpressionAst({ nodes: [literal({ kind: "int", value: "42" })] }), intVal(42n));
check("eval literal float bits", evalExpressionAst({ nodes: [literal({ kind: "float", value: "3ff8000000000000" })] }), floatVal(1.5));
check("eval literal str", evalExpressionAst({ nodes: [literal({ kind: "str", value: "hi" })] }), strVal("hi"));
check("eval literal bytes", evalExpressionAst({ nodes: [literal({ kind: "bytes", value: [65, 66] })] }), bytesVal(new Uint8Array([65, 66])));
check("eval name context", evalExpressionAst({ nodes: [nameRef("x")] }, { x: 5 }), intVal(5n));
check("eval name nested context", evalExpressionAst({ nodes: [nameRef("x")] }, { names: { x: "hi" } }), strVal("hi"));
throws("eval unknown name", () => evalExpressionAst({ nodes: [nameRef("zzz")] }, {}), undefined);
check("eval unary not", evalExpressionAst({ nodes: [literal({ kind: "bool", value: false }), { kind: "unary", op: "not", operand: 0 }] }), TRUE);
check("eval unary u_sub", evalExpressionAst({ nodes: [literal({ kind: "int", value: "5" }), { kind: "unary", op: "u_sub", operand: 0 }] }), intVal(-5n));
check("eval binary add", evalExpressionAst({ nodes: [literal({ kind: "int", value: "2" }), literal({ kind: "int", value: "3" }), { kind: "binary", op: "add", left: 0, right: 1 }] }), intVal(5n));
check("eval binary float add", evalExpressionAst({ nodes: [literal({ kind: "int", value: "1" }), literal({ kind: "float", value: "3fe0000000000000" }), { kind: "binary", op: "add", left: 0, right: 1 }] }), floatVal(1.5));
check("eval binary string add", evalExpressionAst({ nodes: [literal({ kind: "str", value: "a" }), literal({ kind: "str", value: "b" }), { kind: "binary", op: "add", left: 0, right: 1 }] }), strVal("ab"));
check("eval binary floor_div", evalExpressionAst({ nodes: [literal({ kind: "int", value: "7" }), literal({ kind: "int", value: "-2" }), { kind: "binary", op: "floor_div", left: 0, right: 1 }] }), intVal(-4n));
check("eval binary mod", evalExpressionAst({ nodes: [literal({ kind: "int", value: "7" }), literal({ kind: "int", value: "2" }), { kind: "binary", op: "mod", left: 0, right: 1 }] }), intVal(1n));
throws("eval division by zero", () => evalExpressionAst({ nodes: [literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "0" }), { kind: "binary", op: "div", left: 0, right: 1 }] }));
check("eval compare", evalExpressionAst({ nodes: [literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "2" }), { kind: "compare", left: 0, ops: ["lt"], comparators: [1] }] }), TRUE);
check("eval compare chained", evalExpressionAst({ nodes: [literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "2" }), literal({ kind: "int", value: "3" }), { kind: "compare", left: 0, ops: ["lt", "lt"], comparators: [1, 2] }] }), TRUE);
check("eval compare in", evalExpressionAst({ nodes: [literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "2" }), literal({ kind: "int", value: "3" }), { kind: "list", items: [0, 1] }, { kind: "compare", left: 0, ops: ["in"], comparators: [3] }] }), TRUE);
check("eval bool_op and short circuit", evalExpressionAst({ nodes: [literal({ kind: "bool", value: false }), literal({ kind: "bool", value: true }), { kind: "bool_op", op: "and", values: [0, 1] }] }), FALSE);
check("eval bool_op or short circuit", evalExpressionAst({ nodes: [literal({ kind: "bool", value: true }), literal({ kind: "bool", value: false }), { kind: "bool_op", op: "or", values: [0, 1] }] }), TRUE);
check("eval if_exp", evalExpressionAst({ nodes: [literal({ kind: "bool", value: true }), literal({ kind: "str", value: "yes" }), literal({ kind: "str", value: "no" }), { kind: "if_exp", test: 0, body: 1, orelse: 2 }] }), strVal("yes"));
check("eval strip attribute", evalExpressionAst({ nodes: [literal({ kind: "str", value: " Ab " }), { kind: "attribute", attr: "strip", value: 0 }, { kind: "call", func: 1, args: [], keywords: [] }] }), strVal("Ab"));
check("eval subscript negative", evalExpressionAst({ nodes: [literal({ kind: "int", value: "10" }), literal({ kind: "int", value: "20" }), { kind: "list", items: [0, 1] }, literal({ kind: "int", value: "-1" }), { kind: "subscript", value: 2, slice: { kind: "index", value: 3 } }] }), intVal(20n));
check("eval slice", evalExpressionAst({ nodes: [literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "2" }), literal({ kind: "int", value: "3" }), { kind: "list", items: [0, 1, 2] }, literal({ kind: "int", value: "2" }), { kind: "subscript", value: 3, slice: { kind: "slice", lower: null, upper: 4, step: null } }] }), listVal([intVal(1n), intVal(2n)]));
check("eval builtin len", evalExpressionAst({ nodes: [literal({ kind: "str", value: "abc" }), nameRef("len"), { kind: "call", func: 1, args: [0], keywords: [] }] }), intVal(3n));
check("eval builtin min", evalExpressionAst({ nodes: [literal({ kind: "int", value: "3" }), literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "2" }), { kind: "list", items: [0, 1, 2] }, nameRef("min"), { kind: "call", func: 4, args: [3], keywords: [] }] }), intVal(1n));
throws("eval empty ast", () => evalExpressionAst({ nodes: [] }));
throws("eval invalid node ref", () => evalExpressionAst({ nodes: [literal({ kind: "bool", value: true }), { kind: "unary", op: "not", operand: 5 }] }));
throws("eval unknown node kind", () => evalExpressionAst({ nodes: [{ kind: "mystery" }] }));

// ---- expression wire document validation ---------------------------------------------
const validDoc = doc(literal({ kind: "bool", value: true }));
const validated = validateExpressionDocument(validDoc);
check("validateExpressionDocument ok", [validated.height, Object.isFrozen(validated), validated.nodes.length], [1, true, 1]);
check("decodeExpressionAst alias", decodeExpressionAst(doc(literal({ kind: "none" }))).height, 1);
throws("expression doc schema", () => validateExpressionDocument({ schema: 2, nodes: [literal({ kind: "none" })] }), "validation");
throws("expression doc extra key", () => validateExpressionDocument({ schema: 1, nodes: [literal({ kind: "none" })], extra: 1 }), "validation");
throws("expression doc null", () => validateExpressionDocument(null), "validation");
throws("expression doc empty nodes", () => validateExpressionDocument({ schema: 1, nodes: [] }), "validation");
throws("expression doc bad literal", () => validateExpressionDocument(doc(literal({ kind: "bool", value: "true" }))), "validation");
throws("expression doc none with value", () => validateExpressionDocument(doc({ kind: "literal", value: { kind: "none", value: null } })), "validation");
throws("expression doc int leading zero", () => validateExpressionDocument(doc(literal({ kind: "int", value: "01" }))), "validation");
throws("expression doc int overflow", () => validateExpressionDocument(doc(literal({ kind: "int", value: "9223372036854775808" }))), "validation");
throws("expression doc bool literal kind", () => validateExpressionDocument(doc(literal({ kind: "bool" }))), "validation");
throws("expression doc float hex length", () => validateExpressionDocument(doc(literal({ kind: "float", value: "3ff000000000000" }))), "validation");
throws("expression doc bytes range", () => validateExpressionDocument(doc(literal({ kind: "bytes", value: [256] }))), "validation");
throws("expression doc self reference", () => validateExpressionDocument(doc({ kind: "unary", op: "not", operand: 0 })), "validation");
throws("expression doc unreferenced node", () => validateExpressionDocument(doc(literal({ kind: "bool", value: true }), literal({ kind: "bool", value: false }))), "validation");
throws("expression doc shared child", () => validateExpressionDocument(doc(literal({ kind: "bool", value: true }), { kind: "unary", op: "not", operand: 0 }, { kind: "unary", op: "not", operand: 0 })), "validation");
throws("expression doc bad binary op", () => validateExpressionDocument(doc(literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "1" }), { kind: "binary", op: "xor", left: 0, right: 1 })), "validation");
throws("expression doc bool_op one value", () => validateExpressionDocument(doc(literal({ kind: "bool", value: true }), { kind: "bool_op", op: "and", values: [0] })), "validation");
throws("expression doc compare mismatch", () => validateExpressionDocument(doc(literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "2" }), { kind: "compare", left: 0, ops: ["lt"], comparators: [] })), "validation");
const deepNodes = [literal({ kind: "bool", value: true })];
for (let i = 1; i <= 101; i++) deepNodes.push({ kind: "unary", op: "not", operand: i - 1 });
throws("expression doc depth limit", () => validateExpressionDocument(doc(...deepNodes)), "validation");
check("expression doc binary height", validateExpressionDocument(doc(literal({ kind: "int", value: "1" }), literal({ kind: "int", value: "2" }), { kind: "binary", op: "add", left: 0, right: 1 })).height, 2);
check("expression doc valid call", validateExpressionDocument(doc(literal({ kind: "str", value: "ab" }), nameRef("len"), { kind: "call", func: 1, args: [0], keywords: [] })).height, 2);

// ---- relation values & modifiers ------------------------------------------------------
check("expressionValue scalars", [expressionValue(null), expressionValue(undefined), expressionValue(false), expressionValue(true), expressionValue("abc"), expressionValue(5), expressionValue(1.5)], [NONE, NONE, FALSE, TRUE, strVal("abc"), intVal(5n), floatVal(1.5)]);
check("expressionValue list", expressionValue([1, "a"]), listVal([intVal(1n), strVal("a")]));
check("expressionValue id object", expressionValue({ id: 7, name: "x" }), intVal(7n));
check("expressionValue dict object", expressionValue({ a: 1 }), dictVal([[strVal("a"), intVal(1n)]]));
throws("expressionValue NaN", () => expressionValue(NaN), "validation");
throws("expressionValue Infinity", () => expressionValue(Infinity), "validation");
throws("expressionValue bigint", () => expressionValue(1n), "validation");
throws("expressionValue node budget", () => expressionValue(1, 0, { nodes: 4096, bytes: 0 }), "validation");
let deepInput = 1;
for (let i = 0; i < 18; i++) deepInput = [deepInput];
throws("expressionValue depth", () => expressionValue(deepInput), "validation");
check("jsonValue scalars", [jsonValue(NONE), jsonValue(TRUE), jsonValue(strVal("x")), jsonValue(intVal(42n)), jsonValue(floatVal(1.5))], [null, true, "x", 42, 1.5]);
check("jsonValue sequence", [jsonValue(listVal([intVal(1n)])), jsonValue(tupleVal([strVal("a")]))], [[1], ["a"]]);
const jsonDict = jsonValue(dictVal([[strVal("a"), intVal(1n)]]));
check("jsonValue dict", [Object.getPrototypeOf(jsonDict), jsonDict.a], [null, 1]);
throws("jsonValue unsafe int", () => jsonValue(intVal(9007199254740992n)), "validation");
throws("jsonValue nonfinite float", () => jsonValue(floatVal(Infinity)), "validation");
throws("jsonValue dict non-str key", () => jsonValue(dictVal([[intVal(1n), TRUE]])), "validation");
throws("jsonValue callable", () => jsonValue(callableVal("f", fn)), "validation");
let deepOutput = intVal(1n);
for (let i = 0; i < 17; i++) deepOutput = listVal([deepOutput]);
throws("jsonValue depth", () => jsonValue(deepOutput), "validation");
const constContextDoc = doc(literal({ kind: "str", value: "a" }), literal({ kind: "int", value: "1" }), { kind: "dict", items: [[0, 1]] });
const constContext = constantRelationContext({ relation: "res.partner", options: { context: constContextDoc } });
check("constantRelationContext dict", [constContext.a, Object.getPrototypeOf(constContext)], [1, null]);
check("constantRelationContext no context", constantRelationContext({ relation: "res.partner" }), undefined);
check("constantRelationContext free name", constantRelationContext({ relation: "res.partner", options: { context: doc(nameRef("x")) } }), undefined);
throws("constantRelationContext scalar", () => constantRelationContext({ relation: "res.partner", options: { context: doc(literal({ kind: "int", value: "1" })) } }), "validation");
const plainQuery = relationQuery({}, {}, { a: 1 });
check("relationQuery no options", plainQuery, { domain: [], context: { a: 1 } });
const fieldDomain = { options: { domain: doc(nameRef("active"), { kind: "list", items: [0] }) } };
check("relationQuery domain from values", relationQuery(fieldDomain, { active: true }, {}), { domain: [true], context: {} });
check("relationQuery field name none", relationQuery({ options: { domain: doc(nameRef("partner_id"), { kind: "list", items: [0] }) } }, {}, {}, [{ name: "partner_id", kind: "many2one" }]).domain, [null]);
check("relationQuery parts skip domain", relationQuery(fieldDomain, { active: true }, {}, [], "context").domain, []);
const ctxField = { options: { context: doc(literal({ kind: "str", value: "k" }), nameRef("x"), { kind: "dict", items: [[0, 1]] }) } };
const ctxQuery = relationQuery(ctxField, { x: "v" }, { base: 1 });
check("relationQuery context merge", [ctxQuery.context.base, ctxQuery.context.k], [1, "v"]);
throws("relationQuery group_by", () => relationQuery({ options: { context: doc(literal({ kind: "str", value: "group_by" }), literal({ kind: "str", value: "x" }), { kind: "dict", items: [[0, 1]] }) } }, {}, {}), "unsupported");
throws("relationQuery domain scalar", () => relationQuery({ options: { domain: doc(literal({ kind: "int", value: "1" })) } }, {}, {}), "validation");
throws("relationQuery context scalar", () => relationQuery({ options: { context: doc(literal({ kind: "int", value: "1" })) } }, {}, {}), "validation");
check("recordExpressionValue empty", [recordExpressionValue({ name: "a", kind: "char" }, undefined), recordExpressionValue({ name: "a", kind: "char" }, null), recordExpressionValue({ name: "a", kind: "char" }, false)], [FALSE, FALSE, FALSE]);
check("recordExpressionValue bool/string", [recordExpressionValue({ name: "b", kind: "boolean" }, false), recordExpressionValue({ name: "b", kind: "boolean" }, true), recordExpressionValue({ name: "s", kind: "char" }, "x")], [FALSE, TRUE, strVal("x")]);
check("recordExpressionValue numbers", [recordExpressionValue({ name: "i", kind: "integer" }, 3), recordExpressionValue({ name: "i", kind: "integer" }, 3.5), recordExpressionValue({ name: "f", kind: "float" }, 2)], [intVal(3n), floatVal(3.5), floatVal(2)]);
check("recordExpressionValue many2one", recordExpressionValue({ name: "m", kind: "many2one" }, { id: 5 }), intVal(5n));
check("recordExpressionValue many2one pair", recordExpressionValue({ name: "m", kind: "many2one" }, [5, "P"]), intVal(5n));
check("recordExpressionValue x2many", recordExpressionValue({ name: "lines", kind: "one2many" }, [{ id: 1 }, 2, { __key: "k" }]), listVal([intVal(1n), intVal(2n), strVal("k")]));
check("recordExpressionValue x2many pairs", recordExpressionValue({ name: "tags", kind: "many2many" }, [[1, "A"], [2, "B"]]), listVal([intVal(1n), intVal(2n)]));
throws("recordExpressionValue anonymous line", () => recordExpressionValue({ name: "lines", kind: "one2many" }, [{}]), "unsupported");
throws("recordExpressionValue unsupported kind", () => recordExpressionValue({ name: "m", kind: "many2one" }, { display_name: "x" }), "unsupported");
check("eval attribute length", [
    evalExpressionAst(doc(nameRef("a"), { kind: "attribute", value: 0, attr: "length" }), { a: [1, 2, 3] }),
    evalExpressionAst(doc(nameRef("s"), { kind: "attribute", value: 0, attr: "length" }), { s: "hé" }),
], [intVal(3n), intVal(2n)]);
const modifierField = { name: "x", kind: "boolean", label: "X", readonly: false, required: false, invisible: false, modifiers: { readonly: doc(nameRef("active")) } };
const modifierFields = [{ name: "active", kind: "boolean", label: "Active" }, { name: "x", kind: "boolean", label: "X" }];
check("effectiveField no modifiers identity", effectiveField({ name: "y", kind: "char" }, [], {}), { name: "y", kind: "char" });
check("effectiveField modifier false", effectiveField(modifierField, modifierFields, { active: false, x: false }).readonly, false);
check("effectiveField modifier true", effectiveField(modifierField, modifierFields, { active: true, x: false }).readonly, true);
check("effectiveField static readonly", effectiveField({ ...modifierField, readonly: true }, modifierFields, { active: false, x: false }).readonly, true);
check("effectiveField id forced readonly", effectiveField({ name: "id", kind: "integer", label: "ID", modifiers: { readonly: doc(nameRef("active")) } }, modifierFields, { active: false }).readonly, true);
const failingModifier = { name: "x", kind: "char", label: "X", modifiers: { required: doc(nameRef("missing")) } };
check("effectiveField failure", (() => { try { effectiveField(failingModifier, modifierFields, {}); return null; } catch (e) { return [e.code, e.message.startsWith("Cannot evaluate required for X:")]; } })(), ["validation", true]);
const policyModifier = { name: "x", kind: "char", label: "X", readonly: false, required: false, invisible: false, modifiers: { required: doc(nameRef("flag")), invisible: doc(nameRef("flag")) } };
check("effectiveField required/invisible modifiers", [
    effectiveField(policyModifier, [{ name: "flag", kind: "boolean" }], { flag: true }).required,
    effectiveField(policyModifier, [{ name: "flag", kind: "boolean" }], { flag: true }).invisible,
    effectiveField(policyModifier, [{ name: "flag", kind: "boolean" }], { flag: false }).required,
    effectiveField(policyModifier, [{ name: "flag", kind: "boolean" }], { flag: false }).invisible,
], [true, true, false, false]);
const lengthDoc = doc(nameRef("ids"), { kind: "attribute", value: 0, attr: "length" }, literal({ kind: "int", value: "1" }), { kind: "compare", left: 1, ops: ["gt"], comparators: [2] });
const lengthField = { name: "x", kind: "char", label: "X", modifiers: { invisible: lengthDoc } };
check("effectiveField length attribute", [
    effectiveField(lengthField, [{ name: "ids", kind: "many2many" }], { ids: [[1, "a"]] }).invisible,
    effectiveField(lengthField, [{ name: "ids", kind: "many2many" }], { ids: [[1, "a"], [2, "b"]] }).invisible,
], [false, true]);
const uidDoc = doc(nameRef("id"), nameRef("uid"), { kind: "compare", left: 0, ops: ["not_eq"], comparators: [1] });
const uidField = { name: "x", kind: "char", label: "X", modifiers: { invisible: uidDoc } };
check("effectiveField uid scope", [
    effectiveField(uidField, [{ name: "id", kind: "integer" }], { id: 2 }, { uid: 2 }).invisible,
    effectiveField(uidField, [{ name: "id", kind: "integer" }], { id: 2 }, { uid: 1 }).invisible,
    effectiveField(uidField, [{ name: "id", kind: "integer" }], { id: 2 }, { context: { uid: 2 } }).invisible,
], [false, true, false]);
const parentDoc = doc(nameRef("parent"), { kind: "attribute", value: 0, attr: "kind" }, literal({ kind: "str", value: "bill" }), { kind: "compare", left: 1, ops: ["eq"], comparators: [2] });
const parentModifierField = { name: "x", kind: "char", label: "X", modifiers: { invisible: parentDoc } };
check("effectiveField parent scope", [
    effectiveField(parentModifierField, [], {}, { parentValues: { kind: "bill" } }).invisible,
    effectiveField(parentModifierField, [], {}, { parentValues: { kind: "invoice" } }).invisible,
    effectiveField(parentModifierField, [], {}, { parentValues: {}, parentFields: [{ name: "kind", kind: "char" }] }).invisible,
], [true, false, false]);
const boolNode = (name) => ({ kind: "field", field: { name, kind: "boolean", label: name, invisible: false, readonly: false, required: false } });
const layoutNodes = [
    boolNode("a"),
    { kind: "page", label: "P", invisible: doc(nameRef("hide")), children: [boolNode("b")] },
    { kind: "ribbon", text: "R", invisible: doc(nameRef("hide")) },
    { kind: "group", children: [boolNode("c")] },
];
const pageFields = [{ name: "hide", kind: "boolean", label: "Hide" }, { name: "a", kind: "boolean", label: "a" }, { name: "b", kind: "boolean", label: "b" }, { name: "c", kind: "boolean", label: "c" }];
const effectiveHidden = effectiveNodes(layoutNodes, pageFields, { hide: true, a: false, b: false, c: false });
check("effectiveNodes page hidden", effectiveHidden[1].hidden, true);
check("effectiveNodes child hidden by ancestor", effectiveHidden[1].children[0].field.invisible, true);
check("effectiveNodes sibling visible", effectiveHidden[0].field.invisible, false);
check("effectiveNodes ribbon hidden", effectiveHidden[2].hidden, true);
check("effectiveNodes group recurses", effectiveHidden[3].children[0].field.name, "c");
const effectiveShown = effectiveNodes(layoutNodes, pageFields, { hide: false, a: false, b: false, c: false });
check("effectiveNodes page shown", [effectiveShown[1].hidden, effectiveShown[1].children[0].field.invisible, effectiveShown[2].hidden], [false, false, false]);
check("effectiveNodes ancestorHidden direct", effectiveNodes([boolNode("a")], pageFields, {}, true)[0].field.invisible, true);
const groupInvisibleNode = { kind: "group", label: "G", invisible: doc(nameRef("hide")), children: [boolNode("a")] };
const hiddenGroupNodes = effectiveNodes([groupInvisibleNode], pageFields, { hide: true, a: false });
check("effectiveNodes group invisible", [hiddenGroupNodes[0].hidden, hiddenGroupNodes[0].children[0].field.invisible], [true, true]);
const shownGroupNodes = effectiveNodes([groupInvisibleNode], pageFields, { hide: false, a: false });
check("effectiveNodes group shown", [shownGroupNodes[0].hidden, shownGroupNodes[0].children[0].field.invisible], [false, false]);
const buttonNode = { kind: "button", invisible: doc(nameRef("hide")) };
check("effectiveNodes button invisible", [effectiveNodes([buttonNode], pageFields, { hide: true })[0].hidden, effectiveNodes([buttonNode], pageFields, { hide: false })[0].hidden], [true, false]);
const brokenContainer = { kind: "container", invisible: doc(nameRef("missing")), children: [boolNode("a")] };
check("effectiveNodes container expression failure stays visible", (() => {
    const result = effectiveNodes([brokenContainer], pageFields, {});
    return [result[0].hidden, result[0].children[0].field.invisible];
})(), [false, false]);
check("effectiveNodes container hidden by ancestor", (() => {
    const result = effectiveNodes([groupInvisibleNode], pageFields, {}, true);
    return [result[0].hidden, result[0].children[0].field.invisible];
})(), [true, true]);
const pageFailure = { kind: "page", label: "P", invisible: doc(nameRef("missing")), children: [] };
check("effectiveNodes page failure", (() => { try { effectiveNodes([pageFailure], pageFields, {}); return null; } catch (e) { return [e.code, e.message.startsWith("Cannot evaluate invisible for the page P:")]; } })(), ["validation", true]);
const ribbonFailure = { kind: "ribbon", text: "R", invisible: doc(nameRef("missing")) };
check("effectiveNodes ribbon failure", (() => { try { effectiveNodes([ribbonFailure], pageFields, {}); return null; } catch (e) { return [e.code, e.message.startsWith("Cannot evaluate invisible for the ribbon R:")]; } })(), ["validation", true]);
check("occurrenceFields flatten", occurrenceFields([
    boolNode("a"),
    { kind: "field", widget: "relation_count", field: { name: "count", kind: "integer" } },
    { kind: "page", label: "P", children: [boolNode("b")] },
]).map((f) => f.name), ["a", "b"]);

// ---- field options & presentation -----------------------------------------------------
check("badgeTones", [...badgeTones], ["success", "info", "warning", "danger", "muted"]);
const rawOptions = { help: "Hint", password: true, rows: 4, badge_limit: 10, tag_limit: 5 };
check("readFieldOptions ok", readFieldOptions(rawOptions, "m", new Set(), "r"), rawOptions);
check("readFieldOptions no options", readFieldOptions({}, "m", new Set(), "r"), {});
throws("readFieldOptions unknown", () => readFieldOptions({ bogus: 1 }, "m", new Set(), "r"), "unsupported");
throws("readFieldOptions help type", () => readFieldOptions({ help: 1 }, "m", new Set(), "r"), "server");
throws("readFieldOptions help long", () => readFieldOptions({ help: "x".repeat(4097) }, "m", new Set(), "r"), "server");
throws("readFieldOptions password type", () => readFieldOptions({ password: "yes" }, "m", new Set(), "r"), "server");
throws("readFieldOptions rows low", () => readFieldOptions({ rows: 0 }, "m", new Set(), "r"), "server");
throws("readFieldOptions rows high", () => readFieldOptions({ rows: 101 }, "m", new Set(), "r"), "server");
throws("readFieldOptions badge_limit", () => readFieldOptions({ badge_limit: 257 }, "m", new Set(), "r"), "server");
throws("readFieldOptions whitelist", () => readFieldOptions({ whitelist_fname: { model: "m", name: "x" } }, "m", new Set(["x"]), "r"), "unsupported");
check("readFieldOptions placeholder", readFieldOptions({ placeholder_field: { model: "m", name: "p" } }, "m", new Set(["p"]), "r").placeholder_field.name, "p");
throws("readFieldOptions placeholder missing", () => readFieldOptions({ placeholder_field: { model: "m", name: "p" } }, "m", new Set(), "r"), "server");
throws("readFieldOptions placeholder model", () => readFieldOptions({ placeholder_field: { model: "other", name: "p" } }, "m", new Set(["p"]), "r"), "server");
throws("readFieldOptions placeholder shape", () => readFieldOptions({ placeholder_field: { model: "m", name: "p", extra: 1 } }, "m", new Set(["p"]), "r"), "server");
check("readFieldOptions color_field relation", readFieldOptions({ color_field: { model: "r", name: "color" } }, "m", new Set(), "r").color_field.name, "color");
throws("readFieldOptions color_field bad relation", () => readFieldOptions({ color_field: { model: "x", name: "color" } }, "m", new Set(), "r"), "server");
throws("readFieldOptions whitelisted bad item", () => readFieldOptions({ whitelisted_values: [1] }, "m", new Set(), "r"), "server");
throws("readFieldOptions whitelisted long", () => readFieldOptions({ whitelisted_values: ["x".repeat(257)] }, "m", new Set(), "r"), "server");
throws("readFieldOptions tone unknown", () => readFieldOptions({ tone_bogus: [] }, "m", new Set(), "r"), "unsupported");
throws("readFieldOptions size", () => readFieldOptions({ size: [10] }, "m", new Set(), "r"), "server");
throws("readFieldOptions digits order", () => readFieldOptions({ digits: [2, 3] }, "m", new Set(), "r"), "server");
throws("readFieldOptions digits range", () => readFieldOptions({ digits: [21, 0] }, "m", new Set(), "r"), "server");
check("readFieldOptions digits ok", readFieldOptions({ digits: [5, 2] }, "m", new Set(), "r").digits, [5, 2]);
check("readFieldOptions code mode ok", readFieldOptions({ mode: "xml" }, "m", new Set(), "r"), { mode: "xml" });
throws("readFieldOptions code mode unknown", () => readFieldOptions({ mode: "bogus" }, "m", new Set(), "r"), "server");
throws("readFieldOptions code mode type", () => readFieldOptions({ mode: 1 }, "m", new Set(), "r"), "server");
throws("readFieldOptions domain invalid", () => readFieldOptions({ domain: { schema: 2, nodes: [] } }, "m", new Set(), "r"), "validation");
check("readFieldOptions domain valid", readFieldOptions({ domain: doc(literal({ kind: "bool", value: true })) }, "m", new Set(), "r").domain.schema, 1);
const charFields = [{ name: "x", kind: "char" }, { name: "y", kind: "text" }, { name: "n", kind: "integer" }];
check("absentPlaceholderInput", [
    absentPlaceholderInput({ name: "x", values: undefined, fields: charFields }),
    absentPlaceholderInput({ name: "x", values: {}, fields: charFields }),
    absentPlaceholderInput({ name: "y", values: {}, fields: charFields }),
    absentPlaceholderInput({ name: "n", values: {}, fields: charFields }),
    absentPlaceholderInput({ name: "z", values: {}, fields: charFields }),
    absentPlaceholderInput({ name: "x", values: { x: undefined }, fields: charFields }),
], [false, true, true, false, false, false]);
const tipField = { name: "partner_id", label: "Partner", kind: "many2one", relation: "res.partner", readonly: false, required: true, options: { help: "Hi" } };
check("fieldTooltip normal", [fieldTooltip(tipField, "many2one", false), fieldTooltip({ name: "a", label: "A", kind: "char" }, "char", false)], ["Hi", ""]);
check("fieldTooltip debug", fieldTooltip(tipField, "many2one", true), "Hi\n\nPartner (partner_id)\nType: many2one\nWidget: many2one\nRelation: res.partner\nReadonly: false\nRequired: true");
check("fieldTooltip debug no relation", fieldTooltip({ name: "a", label: "A", kind: "char", readonly: true, required: false }, "char", true), "A (a)\nType: char\nWidget: char\nReadonly: true\nRequired: false");
check("readRelationChoice ok", readRelationChoice({ id: 5, display_name: "Alice" }), { id: 5, display_name: "Alice" });
check("readRelationChoice fallback", [readRelationChoice({ id: 5, display_name: false }), readRelationChoice({ id: 6, display_name: "" }), readRelationChoice({ id: 7 })], [{ id: 5, display_name: "#5" }, { id: 6, display_name: "#6" }, { id: 7, display_name: "#7" }]);
throws("readRelationChoice zero id", () => readRelationChoice({ id: 0, display_name: "x" }), "server");
throws("readRelationChoice bad label", () => readRelationChoice({ id: 2, display_name: 42 }), "server");
throws("readRelationChoice non-object", () => readRelationChoice(null), "server");
check("displayValue empty", [displayValue({ kind: "char" }, null, "en-US"), displayValue({ kind: "char" }, false, "en-US"), displayValue({ kind: "integer" }, undefined, "en-US")], ["", "", ""]);
check("displayValue boolean", [displayValue({ kind: "boolean" }, true, "en-US"), displayValue({ kind: "boolean" }, false, "en-US")], ["Yes", "No"]);
check("displayValue selection", [displayValue({ kind: "selection", selection: [["a", "Label A"], ["b", "Label B"]] }, "b", "en-US"), displayValue({ kind: "selection", selection: [["a", "Label A"]] }, "c", "en-US")], ["Label B", "c"]);
check("displayValue one2many", [displayValue({ kind: "one2many" }, [], "en-US"), displayValue({ kind: "one2many" }, [{}], "en-US"), displayValue({ kind: "one2many" }, [{}, {}], "en-US")], ["0 records", "1 record", "2 records"]);
check("displayValue many2many", displayValue({ kind: "many2many", relation: "res.partner" }, [1, { id: 2, display_name: "B" }], "en-US"), "#1, B");
check("displayValue many2one", [displayValue({ kind: "many2one", relation: "res.partner" }, { id: 3, display_name: "C" }, "en-US"), displayValue({ kind: "many2one", relation: "res.partner" }, 4, "en-US")], ["C", "#4"]);
check("displayValue numbers", [displayValue({ kind: "integer" }, 1234, "en-US"), displayValue({ kind: "float" }, 1234.5, "en-US"), displayValue({ kind: "float" }, 1234.5, "de-DE")], ["1,234", "1,234.5", "1.234,5"]);
check("displayValue string", displayValue({ kind: "char" }, "plain", "en-US"), "plain");
check("displayValue json kinds", [
    displayValue({ kind: "json" }, { a: [1, true] }, "en-US"),
    displayValue({ kind: "properties" }, { p: 1 }, "en-US"),
    displayValue({ kind: "properties_definition" }, false, "en-US"),
], ["{\"a\":[1,true]}", "{\"p\":1}", ""]);
check("displayValue reference kinds", [
    displayValue({ kind: "reference" }, "res.partner,3", "en-US"),
    displayValue({ kind: "many2one_reference" }, 12, "en-US"),
], ["res.partner,3", "12"]);
check("displayValue unsupported", (() => { try { displayValue({ name: "x", kind: "char" }, { a: 1 }, "en-US"); return null; } catch (e) { return e.message; } })(), "Unsupported value for x.");
check("safeLink email", safeLink("email", "a@b.com"), "mailto:a%40b.com");
check("safeLink phone", safeLink("phone", "+1 23"), "tel:%2B1%2023");
check("safeLink control", [safeLink("email", "a\u0000b"), safeLink("url", "example.com\n")], [null, null]);
check("safeLink urls", [safeLink("url", "example.com"), safeLink("url", "https://example.com/x"), safeLink("url", "ftp://files.example.com/x")], ["http://example.com", "https://example.com/x", "ftp://files.example.com/x"]);
check("safeLink refused", [safeLink("url", "/local"), safeLink("url", "javascript:alert(1)")], [null, null]);
throws("validateMonetaryAmount digits low", () => validateMonetaryAmount(1, -1), "server");
throws("validateMonetaryAmount digits high", () => validateMonetaryAmount(1, 21), "server");
check("validateMonetaryAmount false", validateMonetaryAmount(false, 2), undefined);
check("validateMonetaryAmount simple", [validateMonetaryAmount(0, 2), validateMonetaryAmount(12.34, 2), validateMonetaryAmount(12.3, 2), validateMonetaryAmount(-12.34, 2)], [undefined, undefined, undefined, undefined]);
throws("validateMonetaryAmount excess scale", () => validateMonetaryAmount(12.345, 2), "unsupported");
throws("validateMonetaryAmount large", () => validateMonetaryAmount(1e20, 0), "unsupported");
throws("validateMonetaryAmount exponent", () => validateMonetaryAmount(1e22, 0), "unsupported");
throws("validateMonetaryAmount NaN", () => validateMonetaryAmount(NaN, 2), "unsupported");
throws("validateMonetaryAmount digits shift", () => validateMonetaryAmount(0.1, 20), "unsupported");
throws("validateMonetaryAmount non-number", () => validateMonetaryAmount("10", 2), "unsupported");

// ---- layout pure rules ---------------------------------------------------------------
check("asideContent empty", asideContent([]), false);
check("asideContent field", [asideContent([{ kind: "field", field: { invisible: false } }]), asideContent([{ kind: "field", field: { invisible: true } }])], [true, false]);
check("asideContent group/ribbon", [asideContent([{ kind: "group", children: [{ kind: "field", field: { invisible: false } }] }]), asideContent([{ kind: "ribbon" }]), asideContent([{ kind: "notification_alert" }]), asideContent([{ kind: "separator" }])], [true, true, true, false]);
throws("asideContent unknown", () => asideContent([{ kind: "page" }]));
check("asideContent hidden node", asideContent([{ kind: "group", hidden: true, children: [{ kind: "field", field: { invisible: false } }] }]), false);
check("titleContent hidden node", titleContent([{ kind: "heading", hidden: true, children: [{ kind: "field", field: { invisible: false } }] }]), false);
check("titleContent", [titleContent([{ kind: "field", field: { invisible: false } }]), titleContent([{ kind: "field", field: { invisible: true } }]), titleContent([{ kind: "heading", children: [{ kind: "field", field: { invisible: false } }] }]), titleContent([{ kind: "heading", children: [] }])], [true, false, true, false]);
throws("titleContent unknown", () => titleContent([{ kind: "separator" }]));
check("groupGridColumn", [groupGridColumn(true, 4, 4), groupGridColumn(true, 2, 6), groupGridColumn(true, 1, 4), groupGridColumn(false, 4, 4)], ["span 2", "span 2", "span 1", "1 / -1"]);
check("groupColumnCount", [groupColumnCount(4), groupColumnCount(5), groupColumnCount(6)], ["2", "2.5", "3"]);
check("notebookShownPage", [notebookShownPage(1, [0, 1, 2]), notebookShownPage(2, [0, 1, 3]), notebookShownPage(5, [0, 2, 4]), notebookShownPage(0, [1, 2]), notebookShownPage(undefined, [0, 2]), notebookShownPage(3, [])], [1, 1, 4, 1, 0, undefined]);
check("asideInitiallyCollapsed", [asideInitiallyCollapsed(undefined, 4), asideInitiallyCollapsed(undefined, 3), asideInitiallyCollapsed(0, 2), asideInitiallyCollapsed(2, 9), asideInitiallyCollapsed(undefined, 0)], [true, false, true, false, false]);
check("titleRowIcon", [titleRowIcon({ kind: "field", widget: "email", field: { invisible: false } }), titleRowIcon({ kind: "field", widget: "phone", field: { invisible: false } }), titleRowIcon({ kind: "field", widget: "many2many_tags", field: { invisible: false } }), titleRowIcon({ kind: "field", widget: "many2many_tags", field: { invisible: false } }, true), titleRowIcon({ kind: "field", widget: "email", field: { invisible: true } }), titleRowIcon({ kind: "heading" })], ["mail", "phone", undefined, "tags", undefined, undefined]);
check("isDuplicateX2manyCaption", [isDuplicateX2manyCaption("Lines", " lines "), isDuplicateX2manyCaption("Order Lines", "order lines"), isDuplicateX2manyCaption("Lines", ""), isDuplicateX2manyCaption("Lines", null)], [true, true, false, false]);
check("shouldOmitEmptyGroup", [shouldOmitEmptyGroup(0, 0), shouldOmitEmptyGroup(2, 0), shouldOmitEmptyGroup(2, 3), shouldOmitEmptyGroup(1, 1)], [false, true, false, false]);

// ---- datetime values -----------------------------------------------------------------
check("datetime limits", [DATETIME_INPUT_LIMIT, DATETIME_FORMAT_LIMIT], [256, 128]);
const dateLocale = { lang: "en_US", tz: "UTC", date_format: "%Y-%m-%d", time_format: "%H:%M:%S" };
const dmyLocale = { lang: "en_US", tz: "UTC", date_format: "%d/%m/%Y", time_format: "%H:%M:%S" };
const tokyoLocale = { lang: "en_US", tz: "Asia/Tokyo", date_format: "%Y-%m-%d", time_format: "%H:%M:%S" };
const decodedLocale = decodeEditorLocale(dateLocale);
check("decodeEditorLocale", decodedLocale, dateLocale);
check("decodeEditorLocale frozen", Object.isFrozen(decodedLocale), true);
throws("decodeEditorLocale non-object", () => decodeEditorLocale(null), "server");
throws("decodeEditorLocale missing", () => decodeEditorLocale({ ...dateLocale, lang: "" }), "server");
throws("decodeEditorLocale long lang", () => decodeEditorLocale({ ...dateLocale, lang: "x".repeat(129) }), "validation");
throws("decodeEditorLocale long tz", () => decodeEditorLocale({ ...dateLocale, tz: "x".repeat(129) }), "validation");
check("editorLocaleFor date", editorLocaleFor("date", dateLocale), dateLocale);
check("editorLocale alias", editorLocale({ lang: "en_US", tz: "UTC", date_format: "%d/%m/%Y", time_format: "%I:%M %p" }).tz, "UTC");
throws("editorLocale bad kind", () => editorLocaleFor("datetime-local", dateLocale), "validation");
throws("editorLocale unsupported language", () => editorLocaleFor("date", { ...dateLocale, lang: "xx_XX" }), "unsupported");
throws("editorLocale unsupported tz", () => editorLocaleFor("datetime", { ...dateLocale, tz: "Not/AZone" }), "unsupported");
check("editorLocaleFor time skips tz", editorLocaleFor("time", { lang: "en_US", tz: "Not/AZone", date_format: "%Q", time_format: "%H:%M" }).tz, "Not/AZone");
throws("editorLocale bad directive", () => editorLocaleFor("date", { ...dateLocale, date_format: "%Y-%m-%d %Q" }), "unsupported");
throws("editorLocale incomplete directive", () => editorLocaleFor("date", { ...dateLocale, date_format: "%Y-%m-%d%" }), "unsupported");
throws("editorLocale repeated component", () => editorLocaleFor("date", { ...dateLocale, date_format: "%Y-%Y-%m-%d" }), "unsupported");
throws("editorLocale date with time", () => editorLocaleFor("date", { ...dateLocale, date_format: "%Y-%m-%d %H" }), "unsupported");
throws("editorLocale date missing day", () => editorLocaleFor("date", { ...dateLocale, date_format: "%Y-%m" }), "unsupported");
throws("editorLocale time missing hour", () => editorLocaleFor("time", { ...dateLocale, time_format: "%M:%S" }), "unsupported");
throws("editorLocale 12h without p", () => editorLocaleFor("time", { ...dateLocale, time_format: "%I:%M" }), "unsupported");
throws("editorLocale p with H", () => editorLocaleFor("time", { ...dateLocale, time_format: "%H:%M %p" }), "unsupported");
throws("editorLocale H and I", () => editorLocaleFor("time", { ...dateLocale, time_format: "%H:%M %I" }), "unsupported");
throws("editorLocale repeated second", () => editorLocaleFor("time", { ...dateLocale, time_format: "%H:%M:%S:%S" }), "unsupported");
check("editorLocale time 12h valid", editorLocaleFor("time", { ...dateLocale, time_format: "%I:%M %p" }).time_format, "%I:%M %p");
throws("editorLocale format length", () => editorLocaleFor("date", { ...dateLocale, date_format: "%Y-%m-%d" + "x".repeat(130) }), "validation");
check("assertEditorValue date", [assertEditorValue("date", "2026-01-02"), assertEditorValue("date", false)], [undefined, undefined]);
throws("assertEditorValue date invalid day", () => assertEditorValue("date", "2026-02-30"), "server");
throws("assertEditorValue date format", () => assertEditorValue("date", "2026-1-2"), "server");
throws("assertEditorValue date empty", () => assertEditorValue("date", ""), "server");
check("assertEditorValue datetime", [assertEditorValue("datetime", "2026-01-02 03:04:05"), assertEditorValue("datetime", false)], [undefined, undefined]);
throws("assertEditorValue datetime T", () => assertEditorValue("datetime", "2026-01-02T03:04:05"), "server");
throws("assertEditorValue datetime hour", () => assertEditorValue("datetime", "2026-01-02 24:00:00"), "server");
check("assertEditorValue time", [assertEditorValue("time", "23:59:59"), assertEditorValue("time", false)], [undefined, undefined]);
throws("assertEditorValue time hour", () => assertEditorValue("time", "24:00:00"), "server");
throws("assertEditorValue time short", () => assertEditorValue("time", "12:00"), "server");
throws("assertEditorValue kind", () => assertEditorValue("month", "2026-01"), "validation");
check("formatEditorValue date", [formatEditorValue("date", "2026-01-02", dateLocale), formatEditorValue("date", false, dateLocale), formatEditorValue("date", "2026-01-02", dmyLocale)], ["2026-01-02", "", "02/01/2026"]);
check("formatEditorValue datetime", formatEditorValue("datetime", "2026-01-02 03:04:05", dateLocale), "2026-01-02 03:04:05");
check("formatEditorValue no seconds", formatEditorValue("datetime", "2026-01-02 03:04:05", dateLocale, { showSeconds: false }), "2026-01-02 03:04");
check("formatEditorValue timezone", formatEditorValue("datetime", "2026-01-02 00:30:00", tokyoLocale), "2026-01-02 09:30:00");
check("formatEditorValue date ignores tz", formatEditorValue("date", "2026-01-02", tokyoLocale), "2026-01-02");
check("formatEditorValue names", formatEditorValue("date", "2026-01-02", { ...dateLocale, date_format: "%A %d %B %Y" }), "Friday 02 January 2026");
check("formatEditorValue short names", formatEditorValue("date", "2026-01-02", { ...dateLocale, date_format: "%a %d %b %y" }), "Fri 02 Jan 26");
throws("formatEditorValue options null", () => formatEditorValue("date", "2026-01-02", dateLocale, null), "validation");
throws("formatEditorValue options unknown", () => formatEditorValue("date", "2026-01-02", dateLocale, { bogus: true }), "validation");
throws("formatEditorValue showSeconds type", () => formatEditorValue("date", "2026-01-02", dateLocale, { showSeconds: "no" }), "validation");
throws("formatEditorValue invalid value", () => formatEditorValue("date", "2026-02-30", dateLocale), "server");
check("partsFromValue date", [partsFromValue("date", "2026-01-02", dateLocale), partsFromValue("date", false, dateLocale)], [{ year: 2026, month: 1, day: 2, hour: 0, minute: 0, second: 0 }, null]);
check("partsFromValue datetime tz", partsFromValue("datetime", "2026-01-02 20:00:00", tokyoLocale), { year: 2026, month: 1, day: 3, hour: 5, minute: 0, second: 0 });
const partsDate = { year: 2026, month: 1, day: 2, hour: 0, minute: 0, second: 0 };
check("valueFromParts date", valueFromParts("date", partsDate, dateLocale), { ok: true, value: "2026-01-02" });
check("valueFromParts invalid date", (() => { const r = valueFromParts("date", { ...partsDate, month: 13 }, dateLocale); return [r.ok, r.error?.code, r.error?.message]; })(), [false, "validation", "Enter a valid date."]);
check("valueFromParts datetime UTC", valueFromParts("datetime", { ...partsDate, hour: 3, minute: 4, second: 5 }, dateLocale), { ok: true, value: "2026-01-02 03:04:05" });
check("valueFromParts datetime Tokyo", valueFromParts("datetime", { ...partsDate, hour: 12 }, tokyoLocale), { ok: true, value: "2026-01-02 03:00:00" });
const dstGap = { year: 2026, month: 3, day: 29, hour: 2, minute: 30, second: 0 };
const parisLocale = { lang: "en_US", tz: "Europe/Paris", date_format: "%Y-%m-%d", time_format: "%H:%M:%S" };
check("valueFromParts DST gap", (() => { const r = valueFromParts("datetime", dstGap, parisLocale); return [r.ok, r.error?.message]; })(), [false, "This local time does not exist in Europe/Paris."]);
throws("valueFromParts invalid previous", () => valueFromParts("date", partsDate, dateLocale, "bad"), "server");
check("parseEditorValue empty", [parseEditorValue("date", "", dateLocale), parseEditorValue("date", "   ", dateLocale)], [{ ok: true, value: false }, { ok: true, value: false }]);
check("parseEditorValue non-string", (() => { const r = parseEditorValue("date", 42, dateLocale); return [r.ok, r.error?.message]; })(), [false, "Date/time input must be text."]);
check("parseEditorValue too long", (() => { const r = parseEditorValue("date", "x".repeat(257), dateLocale); return [r.ok, r.error?.message]; })(), [false, "Date/time input exceeds 256 characters."]);
check("parseEditorValue date ISO", parseEditorValue("date", "2026-01-02", dateLocale), { ok: true, value: "2026-01-02" });
check("parseEditorValue date localized", parseEditorValue("date", "02/01/2026", dmyLocale), { ok: true, value: "2026-01-02" });
check("parseEditorValue date whitespace", parseEditorValue("date", "  2026-01-02  ", dateLocale), { ok: true, value: "2026-01-02" });
check("parseEditorValue date invalid", (() => { const r = parseEditorValue("date", "2026-02-30", dateLocale); return [r.ok, r.error?.message]; })(), [false, "Enter a valid date."]);
check("parseEditorValue date text invalid", (() => { const r = parseEditorValue("date", "hello", dateLocale); return [r.ok, r.error?.message]; })(), [false, "Enter a valid date."]);
check("parseEditorValue date weekday", parseEditorValue("date", "Fri 02 01 2026", { ...dateLocale, date_format: "%a %d %m %Y" }), { ok: true, value: "2026-01-02" });
check("parseEditorValue date weekday mismatch", (() => { const r = parseEditorValue("date", "Mon 02 01 2026", { ...dateLocale, date_format: "%a %d %m %Y" }); return [r.ok, r.error?.message]; })(), [false, "Enter a valid date."]);
check("parseEditorValue datetime localized", parseEditorValue("datetime", "02/01/2026 03:04:05", dmyLocale), { ok: true, value: "2026-01-02 03:04:05" });
check("parseEditorValue datetime Z", parseEditorValue("datetime", "2026-01-02T03:04:05Z", dateLocale), { ok: true, value: "2026-01-02 03:04:05" });
check("parseEditorValue datetime offset", parseEditorValue("datetime", "2026-01-02T03:04:05+02:00", dateLocale), { ok: true, value: "2026-01-02 01:04:05" });
check("parseEditorValue datetime tz local", parseEditorValue("datetime", "2026-01-02 12:00:00", tokyoLocale), { ok: true, value: "2026-01-02 03:00:00" });
check("parseEditorValue datetime invalid offset", (() => { const r = parseEditorValue("datetime", "2026-01-02T03:04:05+25:00", dateLocale); return [r.ok, r.error?.message]; })(), [false, "Enter a valid date and time."]);
check("parseEditorValue datetime invalid hour", (() => { const r = parseEditorValue("datetime", "2026-01-02 25:00:00", dateLocale); return [r.ok, r.error?.message]; })(), [false, "Enter a valid date and time."]);
check("parseEditorValue no seconds default", parseEditorValue("datetime", "2026-01-02 03:04", dateLocale, { showSeconds: false }), { ok: true, value: "2026-01-02 03:04:00" });
check("parseEditorValue no seconds previous", parseEditorValue("datetime", "2026-01-02 03:04", dateLocale, { showSeconds: false, previous: "2026-01-02 03:04:57" }), { ok: true, value: "2026-01-02 03:04:57" });
check("parseEditorValue previous kept", parseEditorValue("datetime", "2026-01-02 03:04:05", dateLocale, { previous: "2026-01-02 03:04:05" }), { ok: true, value: "2026-01-02 03:04:05" });
throws("parseEditorValue options unknown", () => parseEditorValue("date", "2026-01-02", dateLocale, { bogus: 1 }), "validation");
throws("parseEditorValue showSeconds type", () => parseEditorValue("date", "2026-01-02", dateLocale, { showSeconds: 1 }), "validation");
throws("parseEditorValue previous invalid", () => parseEditorValue("date", "2026-01-02", dateLocale, { previous: "bad" }), "server");
const timeLocale = { lang: "en_US", tz: "UTC", date_format: "%Y-%m-%d", time_format: "%H:%M:%S" };
check("formatTimeValue", [formatTimeValue("03:04:05", timeLocale, true), formatTimeValue("03:04:05", timeLocale, false), formatTimeValue(false, timeLocale, true)], ["03:04:05", "03:04", ""]);
throws("formatTimeValue invalid", () => formatTimeValue("25:00:00", timeLocale, true), "server");
check("formatTimeValue 12h", formatTimeValue("15:04:00", { ...timeLocale, time_format: "%I:%M %p" }, false), "03:04 PM");
throws("formatTimeValue showSeconds type", () => formatTimeValue("03:04:05", timeLocale, "yes"), "validation");
check("roundTimeValue", [roundTimeValue("10:07:30", 5), roundTimeValue("10:07:30", 1), roundTimeValue("10:07:30", 10), roundTimeValue("10:07:30", 15), roundTimeValue("10:07:30", 60), roundTimeValue("23:58:00", 5), roundTimeValue("12:34:56", 7)], ["10:05:30", "10:07:30", "10:10:30", "10:00:30", "10:00:30", "00:00:00", "12:35:56"]);
throws("roundTimeValue rounding low", () => roundTimeValue("10:00:00", -1), "validation");
throws("roundTimeValue rounding high", () => roundTimeValue("10:00:00", 61), "validation");
throws("roundTimeValue rounding fraction", () => roundTimeValue("10:00:00", 5.5), "validation");
throws("roundTimeValue non-string", () => roundTimeValue(false, 5), "server");
throws("roundTimeValue invalid value", () => roundTimeValue("24:00:00", 5), "server");
check("parseTimeValue empty", [parseTimeValue("", timeLocale), parseTimeValue("  ", timeLocale)], [{ ok: true, value: false }, { ok: true, value: false }]);
check("parseTimeValue non-string", (() => { const r = parseTimeValue(7, timeLocale); return [r.ok, r.error?.message]; })(), [false, "Date/time input must be text."]);
check("parseTimeValue native", [parseTimeValue("9:05", timeLocale), parseTimeValue("09:05:30", timeLocale), parseTimeValue("23:59", timeLocale)], [{ ok: true, value: "09:05:00" }, { ok: true, value: "09:05:30" }, { ok: true, value: "23:59:00" }]);
check("parseTimeValue localized 12h", parseTimeValue("03:04 PM", { ...timeLocale, time_format: "%I:%M %p" }), { ok: true, value: "15:04:00" });
check("parseTimeValue previous seconds", parseTimeValue("12:34", timeLocale, { previous: "12:34:56" }), { ok: true, value: "12:34:56" });
check("parseTimeValue rounding", [parseTimeValue("10:07", timeLocale, { rounding: 5 }), parseTimeValue("23:58", timeLocale, { rounding: 5 })], [{ ok: true, value: "10:05:00" }, { ok: true, value: "00:00:00" }]);
check("parseTimeValue invalid hour", (() => { const r = parseTimeValue("25:00", timeLocale); return [r.ok, r.error?.message]; })(), [false, "Enter a valid time."]);
check("parseTimeValue text invalid", (() => { const r = parseTimeValue("abc", timeLocale); return [r.ok, r.error?.message]; })(), [false, "Enter a valid time."]);
throws("parseTimeValue options unknown", () => parseTimeValue("10:00", timeLocale, { bogus: 1 }), "validation");
throws("parseTimeValue rounding low", () => parseTimeValue("10:00", timeLocale, { rounding: -1 }), "validation");
throws("parseTimeValue previous invalid", () => parseTimeValue("10:00", timeLocale, { previous: "bad" }), "server");
check("timeSuggestions quarter", (() => { const s = timeSuggestions(); return [s.length, s[0], s[1], s.at(-1)]; })(), [96, "00:00:00", "00:15:00", "23:45:00"]);
check("timeSuggestions 0 uses quarter", timeSuggestions(0).length, 96);
check("timeSuggestions 10", (() => { const s = timeSuggestions(10); return [s.length, s[1], s.at(-1)]; })(), [144, "00:10:00", "23:50:00"]);
check("timeSuggestions 30", (() => { const s = timeSuggestions(30); return [s.length, s.at(-1)]; })(), [48, "23:30:00"]);
check("timeSuggestions 60", (() => { const s = timeSuggestions(60); return [s.length, s[0], s.at(-1)]; })(), [24, "00:00:00", "23:00:00"]);
throws("timeSuggestions invalid", () => timeSuggestions(61), "validation");

// ---- numeric values ------------------------------------------------------------------
const enNumeric = { decimal_point: ".", thousands_sep: ",", grouping: [3] };
const deNumeric = { decimal_point: ",", thousands_sep: ".", grouping: [3] };
check("parseNumeric basics", [parseNumeric("", "integer", enNumeric), parseNumeric("   ", "float", enNumeric), parseNumeric("42", "integer", enNumeric), parseNumeric("-42", "integer", enNumeric), parseNumeric("+42", "integer", enNumeric), parseNumeric("0042", "integer", enNumeric)], [false, false, 42, -42, 42, 42]);
check("parseNumeric grouping", [parseNumeric("1,234", "integer", enNumeric), parseNumeric("1.234,5", "float", deNumeric), parseNumeric("\t42\n", "integer", enNumeric)], [1234, 1234.5, 42]);
check("parseNumeric decimals", [parseNumeric("12.5", "float", enNumeric), parseNumeric("0.10", "float", enNumeric), parseNumeric(".5", "float", enNumeric), parseNumeric("12.", "float", enNumeric)], [12.5, 0.1, 0.5, 12]);
check("parseNumeric negative zero", Object.is(parseNumeric("-0", "integer", enNumeric), -0), true);
throws("parseNumeric non-string", () => parseNumeric(42, "integer", enNumeric), "validation");
throws("parseNumeric too long", () => parseNumeric("1".repeat(257), "integer", enNumeric), "validation");
throws("parseNumeric bad grouping", () => parseNumeric("12,34", "integer", enNumeric), "validation");
throws("parseNumeric integer decimal", () => parseNumeric("12.5", "integer", enNumeric), "validation");
throws("parseNumeric bad text", () => parseNumeric("abc", "float", enNumeric), "validation");
throws("parseNumeric overflow", () => parseNumeric("9007199254740993", "integer", enNumeric), "validation");
throws("parseNumeric precision loss", () => parseNumeric("9007199254740991.1", "float", enNumeric), "validation");
throws("parseNumeric invalid kind", () => parseNumeric("1", "number", enNumeric), "validation");
throws("parseNumeric locale null", () => parseNumeric("1", "integer", null), "server");
throws("parseNumeric locale extra key", () => parseNumeric("1", "integer", { ...enNumeric, extra: 1 }), "server");
throws("parseNumeric locale decimal digit", () => parseNumeric("1", "integer", { ...enNumeric, decimal_point: "1" }), "server");
throws("parseNumeric locale same separators", () => parseNumeric("1", "integer", { decimal_point: ".", thousands_sep: ".", grouping: [3] }), "server");
throws("parseNumeric locale grouping zero first", () => parseNumeric("1", "integer", { ...enNumeric, grouping: [0] }), "server");
throws("parseNumeric locale grouping zero middle", () => parseNumeric("1", "integer", { ...enNumeric, grouping: [3, 0, 2] }), "server");
throws("parseNumeric locale grouping 127 middle", () => parseNumeric("1", "integer", { ...enNumeric, grouping: [127, 3] }), "server");
throws("parseNumeric locale grouping width", () => parseNumeric("1", "integer", { ...enNumeric, grouping: [10] }), "server");
throws("parseNumeric locale grouping length", () => parseNumeric("1", "integer", { ...enNumeric, grouping: [3, 3, 3, 3, 3, 3, 3, 3, 3] }), "server");
check("formatNumeric basics", [formatNumeric(1234.5, "float", enNumeric), formatNumeric(1234.5, "float", deNumeric), formatNumeric(false, "float", enNumeric), formatNumeric(-1234.5, "float", enNumeric)], ["1,234.5", "1.234,5", "", "-1,234.5"]);
check("formatNumeric digits", [formatNumeric(1234.5, "float", enNumeric, 2), formatNumeric(1234.5, "float", enNumeric, 0), formatNumeric(1234, "integer", enNumeric, 0), formatNumeric(0.0000001, "float", enNumeric)], ["1,234.50", "1,235", "1,234", "0.0000001"]);
const indianNumeric = { decimal_point: ".", thousands_sep: ",", grouping: [3, 2] };
const repeatNumeric = { decimal_point: ".", thousands_sep: ",", grouping: [3, 0] };
check("formatNumeric grouping program", [formatNumeric(1234567, "integer", indianNumeric), formatNumeric(1234567890, "integer", repeatNumeric), formatNumeric(1234567, "integer", { ...enNumeric, grouping: [127] }), formatNumeric(1234567, "integer", { ...enNumeric, grouping: [] })], ["12,34,567", "1,234,567,890", "1234567", "1234567"]);
throws("formatNumeric invalid kind", () => formatNumeric(1, "number", enNumeric), "validation");
throws("formatNumeric integer digits", () => formatNumeric(1, "integer", enNumeric, 2), "validation");
throws("formatNumeric digits high", () => formatNumeric(1, "float", enNumeric, 21), "validation");
throws("formatNumeric digits fraction", () => formatNumeric(1, "float", enNumeric, 1.5), "validation");
throws("formatNumeric bad value", () => formatNumeric("12", "float", enNumeric), "server");
throws("formatNumeric NaN", () => formatNumeric(NaN, "float", enNumeric), "server");
throws("formatNumeric unsafe", () => formatNumeric(9007199254740992, "float", enNumeric), "server");
throws("formatNumeric integer fraction", () => formatNumeric(1.5, "integer", enNumeric), "server");
throws("formatNumeric locale", () => formatNumeric(1, "float", []), "server");
check("percent conversions", [percentFromFraction(0.5), fractionFromPercent(50), percentFromFraction(0.015), fractionFromPercent(1.5), percentFromFraction(-0.5), fractionFromPercent(5), percentFromFraction(0), fractionFromPercent(0)], [50, 0.5, 1.5, 0.015, -50, 0.05, 0, 0]);
throws("percentFromFraction NaN", () => percentFromFraction(NaN), "server");
throws("fractionFromPercent Infinity", () => fractionFromPercent(Infinity), "server");
throws("percentFromFraction overflow", () => percentFromFraction(1e14), "validation");
check("percentFromFraction string", (() => { try { percentFromFraction("1"); return null; } catch (e) { return e.message; } })(), "Invalid represented numeric value.");

// ---- record helpers & pure x2many rules ----------------------------------------------
check("BIN_SIZE_CONTEXT", BIN_SIZE_CONTEXT, { bin_size: true });
check("isBinarySize", ["123.45 bytes", "1.00 Kb", "1.00 Mb", "1.00 Gb", "1.00 Tb", "12.34 Kb"].map(isBinarySize), [true, true, true, true, true, true]);
check("isBinarySize refused", ["1.0 Kb", "1.00 KB", " 1.00 Kb", "1.00 kb", 12].map(isBinarySize), [false, false, false, false, false]);
check("isBinarySize web metadata object", isBinarySize({ size: 70, checksum: "b2bbe763c7e1828c750d53f78550709a6fea19be" }), true);
check("isBinarySize metadata with filename", isBinarySize({ size: 0, checksum: "abc", filename: "a.png" }), true);
check("isBinarySize content or hostile objects refused", [
    isBinarySize({ size: 70, checksum: "abc", content: "AAAA" }),
    isBinarySize({ size: 70, checksum: "a/b" }),
    isBinarySize({ size: -1, checksum: "abc" }),
    isBinarySize({ size: 70 }),
    isBinarySize([1, 2]),
], [false, false, false, false, false]);
check("passwordModels", [passwordModels.size, passwordModels.has("res.users.identitycheck"), passwordModels.has("change.password.own"), passwordModels.has("res.other")], [4, true, true, false]);
check("notificationClasses ok", ["  a   b-c _d1  ", "a-b", "_x", "a", "a-"].map((value) => notificationClasses(value, "notification")), ["a b-c _d1", "a-b", "_x", "a", "a-"]);
check("notificationClasses empty", notificationClasses("", "notification"), "");
check("notificationClasses eight tokens", notificationClasses("a b c d e f g h", "notification"), "a b c d e f g h");
check("notificationClasses invalid kind", (() => { try { notificationClasses(5, "notification"); return null; } catch (e) { return [e.code, e.message]; } })(), ["validation", "Invalid notification className: expected text"]);
check("notificationClasses owner kind", (() => { try { notificationClasses(5, "onchange warning"); return null; } catch (e) { return e.code; } })(), "server");
throws("notificationClasses long", () => notificationClasses("x".repeat(513), "notification"), "validation");
throws("notificationClasses multibyte", () => notificationClasses("é".repeat(257), "notification"), "validation");
throws("notificationClasses nine tokens", () => notificationClasses("a b c d e f g h i", "notification"), "validation");
throws("notificationClasses bad token", () => notificationClasses("1a", "notification"), "validation");
throws("notificationClasses punctuation", () => notificationClasses("a.b", "notification"), "validation");
throws("notificationClasses token long", () => notificationClasses("a".repeat(65), "notification"), "validation");
throws("notificationClasses duplicate", () => notificationClasses("a a", "notification"), "validation");
const spec = specification([
    { name: "name", kind: "char" },
    { name: "partner_id", kind: "many2one", relation: "res.partner" },
    { name: "colored", kind: "many2one", relation: "res.partner", options: { color_field: { model: "res.partner", name: "color" } } },
    { name: "lines", kind: "one2many", label: "Lines", subview: { list: [{ name: "qty", kind: "float" }] } },
]);
check("specification scalar", spec.name, {});
check("specification relation", spec.partner_id, { fields: { display_name: {} } });
check("specification color field", spec.colored.fields, { display_name: {}, color: {} });
check("specification one2many subview", spec.lines, { fields: { display_name: {}, qty: {} } });
const lineFieldsSub = lineFields({ list: [{ name: "a", kind: "char" }, { name: "b", kind: "char", required: false }], form: { fields: [{ name: "b", kind: "char", required: true }, { name: "c", kind: "char" }] } });
check("lineFields list then form", [lineFieldsSub.map((f) => f.name), lineFieldsSub[1].required], [["a", "b", "c"], true]);
const key1 = newLineKey(), key2 = newLineKey();
check("newLineKey unique", [key1.startsWith("line_"), key2.startsWith("line_"), key1 !== key2], [true, true, true]);
const lineSub = { list: [{ name: "parent_id", kind: "many2one", relation: "p" }, { name: "name", kind: "char", label: "Name", required: true }, { name: "note", kind: "char", readonly: true }, { name: "count", kind: "integer", readonly: true, forceSave: true }, { name: "flag", kind: "boolean" }] };
const lineField = { label: "Lines", relationField: "parent_id", subview: lineSub };
check("lineCommands empty", lineCommands(lineField, undefined, undefined), []);
check("lineCommands create", lineCommands(lineField, [{ name: "A" }], undefined), [[0, 0, { name: "A" }]]);
check("lineCommands create refs", [lineCommands(lineField, [{ __key: "k1", name: "A" }], undefined, true), lineCommands(lineField, [{ name: "A" }], undefined, true)], [[[0, "k1", { name: "A" }]], [[0, 0, { name: "A" }]]]);
check("lineCommands writable fields", lineCommands(lineField, [{ name: "A", note: "x", count: 2, flag: false }], undefined), [[0, 0, { name: "A", count: 2, flag: false }]]);
throws("lineCommands required missing", () => lineCommands(lineField, [{ name: "" }], undefined), "validation");
const storelessLineSub = { list: [{ name: "parent_id", kind: "many2one", relation: "p" }, { name: "name", kind: "char", required: true }, { name: "label", kind: "char", required: true, descriptor: { store: false } }] };
check("required non-stored presentation field is not validated", [
    lineCommands({ label: "Lines", relationField: "parent_id", subview: storelessLineSub }, [{ name: "A" }], undefined),
    missingLineField(storelessLineSub, "parent_id", { name: "A" }),
], [[[0, 0, { name: "A" }]], undefined]);
throws("lineCommands create no subview", () => lineCommands({ label: "Lines", relationField: "parent_id" }, [{ name: "A" }]), "unsupported");
const lineWithId = { ...lineField, subview: lineSub };
check("lineCommands update and delete", lineCommands(lineWithId, [{ id: 10, __changed: ["name"], name: "B", count: 7 }, { id: 11 }], [{ id: 10, name: "A" }, { id: 9, name: "Z" }]), [[1, 10, { name: "B" }], [2, 9, 0]]);
throws("lineCommands delete no subview", () => lineCommands({ label: "Lines", relationField: "parent_id" }, [{ id: 3, __changed: ["name"], name: "B" }], undefined), "unsupported");
const touchedLineSub = { list: [{ name: "name", kind: "char" }, { name: "tags", kind: "many2many" }] };
const touchedField = { label: "Lines", relationField: "parent_id", subview: touchedLineSub };
clearTouchedNewLines();
check("lineCommands untouched many2many skipped", lineCommands(touchedField, [{ __key: "touch1", name: "A", tags: [] }], undefined), [[0, 0, { name: "A" }]]);
touchNewLine("touch1", ["tags"]);
check("lineCommands touched many2many included", lineCommands(touchedField, [{ __key: "touch1", name: "A", tags: [] }], undefined), [[0, 0, { name: "A", tags: [[6, 0, []]] }]]);
clearTouchedNewLines();
const formLineSub = { list: [{ name: "a", kind: "char" }], form: { nodes: [{ kind: "field", field: { name: "a", kind: "char", modifiers: { readonly: doc(literal({ kind: "bool", value: true })) } } }], fields: [{ name: "a", kind: "char" }] } };
check("linePolicy without form", linePolicy({ list: [{ name: "a", kind: "char" }] }, {}), [{ name: "a", kind: "char" }]);
check("linePolicy with modifiers", linePolicy(formLineSub, { a: "x" })[0].readonly, true);
const dynamicLineSub = {
    list: [{ name: "parent_id", kind: "many2one", relation: "p" }, { name: "a", kind: "char" }],
    form: {
        nodes: [{ kind: "field", field: { name: "a", kind: "char", modifiers: { required: parentDoc, readonly: doc(nameRef("uid"), literal({ kind: "int", value: "1" }), { kind: "compare", left: 0, ops: ["not_eq"], comparators: [1] }) } } }],
        fields: [{ name: "a", kind: "char" }],
    },
};
const dynamicLineFields = linePolicy(dynamicLineSub, { a: "x" }, { parentValues: { kind: "bill" }, uid: 2 });
const dynamicLineFieldsOff = linePolicy(dynamicLineSub, { a: "x" }, { parentValues: { kind: "invoice" }, uid: 1 });
check("linePolicy dynamic parent and uid", [
    dynamicLineFields.find((field) => field.name === "a").required,
    dynamicLineFields.find((field) => field.name === "a").readonly,
    dynamicLineFieldsOff.find((field) => field.name === "a").required,
    dynamicLineFieldsOff.find((field) => field.name === "a").readonly,
], [true, true, false, false]);
check("applyLinePayload previous", applyLinePayload(touchedLineSub, { id: 5, name: "A" }, { name: "B" }, false), { id: 5, name: "B" });
check("applyLinePayload m2m new", applyLinePayload(touchedLineSub, undefined, { tags: [[6, 0, [1, 2]]] }, true), { tags: [1, 2] });
check("applyLinePayload plain m2m", applyLinePayload(touchedLineSub, undefined, { tags: [1, 2] }, true), { tags: [1, 2] });
const diffLines = lineDiff([{ id: 1, name: "A" }], [[1, 1, { name: "B" }], [4, 2, { name: "C" }]], lineSub);
check("lineDiff update and link", diffLines, [{ id: 1, name: "B" }, { name: "C", id: 2 }]);
check("lineDiff delete", lineDiff([{ id: 1, name: "A" }], [[2, 1, 0]], lineSub), []);
check("lineDiff unlink", lineDiff([{ id: 1, name: "A" }], [[3, 1, 0]], lineSub), []);
check("lineDiff clear", lineDiff([{ id: 1, name: "A" }], [[5]], lineSub), []);
check("lineDiff link existing ignored", lineDiff([{ id: 7, name: "Old" }], [[4, 7, { name: "New" }]], lineSub), [{ id: 7, name: "Old" }]);
const createdLine = lineDiff(undefined, [[0, 0, { name: "A" }]], lineSub);
check("lineDiff create adds key", [createdLine.length, createdLine[0].name, createdLine[0].__key.startsWith("line_")], [1, "A", true]);
const renamedLine = lineDiff([{ __key: "k1", name: "A" }], [[1, "k1", { name: "B" }]], lineSub);
check("lineDiff update by key", renamedLine, [{ __key: "k1", name: "B" }]);
const deletedByKey = lineDiff([{ __key: "k1", name: "A" }, { __key: "k2", name: "B" }], [[2, "k1", 0]], lineSub);
check("lineDiff delete by key", deletedByKey, [{ __key: "k2", name: "B" }]);
throws("lineDiff update unknown", () => lineDiff([{ id: 1 }], [[1, 99, { name: "B" }]], lineSub), "server");
throws("lineDiff id zero command", () => lineDiff([], [[1, 0, { name: "B" }]], lineSub), "server");
throws("lineDiff key command unsupported", () => lineDiff([{ __key: "k1" }], [[4, "k1", {}]], lineSub), "unsupported");
throws("lineDiff bad key ref", () => lineDiff([{ __key: "k1" }], [[1, null, {}]], lineSub), "unsupported");
throws("lineDiff unknown code", () => lineDiff([{ id: 1 }], [[9, 1, {}]], lineSub), "unsupported");
throws("lineDiff bad command", () => lineDiff([], [{ id: 1 }], lineSub), "server");
check("writableValue empty", [writableValue({ kind: "char" }, false), writableValue({ kind: "integer" }, null), writableValue({ kind: "date" }, undefined), writableValue({ kind: "many2many" }, false)], [null, null, null, [[6, 0, []]]]);
check("writableValue boolean false", [writableValue({ kind: "boolean" }, false), writableValue({ kind: "boolean" }, true)], [false, true]);
check("writableValue many2one", [writableValue({ kind: "many2one" }, { id: 5 }), writableValue({ kind: "many2one" }, [6]), writableValue({ kind: "many2one" }, 7)], [5, 6, 7]);
throws("writableValue many2one bad", () => writableValue({ kind: "many2one" }, { id: "5" }), "server");
check("writableValue many2many", [writableValue({ kind: "many2many" }, []), writableValue({ kind: "many2many" }, [1, 2]), writableValue({ kind: "many2many" }, [{ id: 3 }, { id: 4 }]), writableValue({ kind: "many2many" }, [[6, 0, [1, 2]]])], [[[6, 0, []]], [[6, 0, [1, 2]]], [[6, 0, [3, 4]]], [[6, 0, [1, 2]]]]);
check("writableValue scalar passthrough", [writableValue({ kind: "char" }, "A"), writableValue({ kind: "integer" }, 5), writableValue({ kind: "binary" }, "12.00 Kb")], ["A", 5, "12.00 Kb"]);
const parentFields = [{ name: "id", kind: "integer" }, { name: "display_name", kind: "char" }, { name: "name", kind: "char" }, { name: "lines", kind: "one2many", label: "Lines", subview: lineSub, relationField: "parent_id" }, { name: "data", kind: "binary" }, { name: "partner_id", kind: "many2one" }];
check("parentOnchangeValues", parentOnchangeValues(parentFields, { id: 1, display_name: "D", name: "A", lines: [{ id: 1 }], data: "12.00 Kb", partner_id: { id: 4 }, missing: "z" }), { id: false, name: "A", partner_id: 4 });
const onchangeLineFields = [{ name: "id", kind: "integer" }, { name: "name", kind: "char", readonly: true }, { name: "tags", kind: "many2many" }, { name: "data", kind: "binary" }, { name: "lines", kind: "one2many", label: "L", relationField: "p" }];
check("lineOnchangeValues new line", lineOnchangeValues(onchangeLineFields, { __key: "lo1", name: "A", tags: [], data: "12.00 Kb", lines: [], extra: "x" }), { name: "A" });
check("lineOnchangeValues stored line", lineOnchangeValues(onchangeLineFields, { id: 5, name: "A", tags: [] }), { name: "A", tags: [[6, 0, []]] });
touchNewLine("lo1", ["tags"]);
check("lineOnchangeValues touched new line", lineOnchangeValues(onchangeLineFields, { __key: "lo1", name: "A", tags: [] }).tags, [[6, 0, []]]);
clearTouchedNewLines();
check("parseOnchangeWarning undefined", parseOnchangeWarning(undefined), undefined);
check("parseOnchangeWarning minimal", parseOnchangeWarning({ message: "Hi" }), { title: "Warning", message: "Hi", type: "dialog" });
check("parseOnchangeWarning full", parseOnchangeWarning({ title: "T", message: "M", type: "notification", className: "a b", sticky: true }), { title: "T", message: "M", type: "notification", className: "a b", sticky: true });
throws("parseOnchangeWarning unknown key", () => parseOnchangeWarning({ message: "x", foo: 1 }), "server");
throws("parseOnchangeWarning sticky type", () => parseOnchangeWarning({ message: "x", sticky: 1 }), "server");
throws("parseOnchangeWarning missing message", () => parseOnchangeWarning({}), "server");
throws("parseOnchangeWarning title type", () => parseOnchangeWarning({ message: "x", title: 1 }), "server");
throws("parseOnchangeWarning type type", () => parseOnchangeWarning({ message: "x", type: 1 }), "server");
throws("parseOnchangeWarning message long", () => parseOnchangeWarning({ message: "x".repeat(8193) }), "server");
throws("parseOnchangeWarning message bytes", () => parseOnchangeWarning({ message: "é".repeat(4097) }), "server");
throws("parseOnchangeWarning title long", () => parseOnchangeWarning({ message: "x", title: "t".repeat(4097) }), "server");
throws("parseOnchangeWarning type long", () => parseOnchangeWarning({ message: "x", type: "t".repeat(257) }), "server");
throws("parseOnchangeWarning className", () => parseOnchangeWarning({ message: "x", className: "1bad" }), "server");
throws("parseOnchangeWarning non-object", () => parseOnchangeWarning("hello"), "server");
check("applyOnchangeUpdate field", applyOnchangeUpdate([{ name: "a", kind: "char" }, { name: "b", kind: "integer" }], { a: "old", b: 1 }, { a: "new" }, false), { values: { a: "new", b: 1 }, keys: ["a"] });
throws("applyOnchangeUpdate unknown field", () => applyOnchangeUpdate([{ name: "a", kind: "char" }], { a: "old" }, { zzz: 1 }, false), "server");
check("applyOnchangeUpdate first call resets relations", applyOnchangeUpdate([{ name: "a", kind: "char" }, { name: "tags", kind: "many2many" }, { name: "lines", kind: "one2many", label: "L", relationField: "p", subview: lineSub }], { a: "old", tags: [1], lines: [{ id: 1 }] }, { a: "x" }, true), { values: { a: "x", tags: [], lines: [] }, keys: ["a"] });
check("applyOnchangeUpdate many2many update", applyOnchangeUpdate([{ name: "tags", kind: "many2many" }], { tags: [1, 2] }, { tags: [[6, 0, [5, 6]]] }, false), { values: { tags: [5, 6] }, keys: ["tags"] });
check("applyOnchangeUpdate one2many update", applyOnchangeUpdate([{ name: "lines", kind: "one2many", label: "L", relationField: "p", subview: lineSub }], { lines: [{ id: 1, name: "A" }] }, { lines: [[1, 1, { name: "B" }]] }, false), { values: { lines: [{ id: 1, name: "B" }] }, keys: ["lines"] });
check("relationDiff replace", relationDiff([1, 2], [[6, 0, [3, 4]]]), [3, 4]);
check("relationDiff clear", relationDiff([1, 2], [[5, 0, 0]]), []);
check("relationDiff add defaults", relationDiff([1], [[4, 2, 0]], true), [1, 2]);
check("relationDiff add object", relationDiff([1], [[4, 2, { name: "X" }]]), [1, { name: "X", id: 2 }]);
check("relationDiff add existing", relationDiff([1, { id: 2 }], [[4, 2, { name: "X" }]]), [1, { id: 2 }]);
check("relationDiff delete", [relationDiff([1, 2, 3], [[2, 2, 0]]), relationDiff([1, 2, 3], [[3, 2, 0]])], [[1, 3], [1, 3]]);
check("relationDiff update existing", relationDiff([{ id: 1, name: "A", x: 1 }], [[1, 1, { name: "B" }]]), [{ id: 1, name: "B", x: 1 }]);
check("relationDiff update primitive", relationDiff([1], [[1, 1, { name: "B" }]]), [{ id: 1, name: "B" }]);
check("relationDiff from undefined", relationDiff(undefined, [[4, 9, { name: "N" }]]), [{ name: "N", id: 9 }]);
throws("relationDiff unknown update", () => relationDiff([1], [[1, 99, {}]]), "server");
throws("relationDiff create unsupported", () => relationDiff([], [[0, 0, {}]]), "unsupported");
throws("relationDiff command length", () => relationDiff([], [[6, 0]]), "server");
throws("relationDiff bad command", () => relationDiff([], [{}]), "server");
throws("relationDiff bad code", () => relationDiff([], [[9, 1, 0]]), "unsupported");
throws("relationDiff previous type", () => relationDiff(5, []), "server");
throws("relationDiff linked record bad", () => relationDiff([], [[4, 2, 0]]), "server");
check("fail direct", (() => { try { fail("bad"); return null; } catch (e) { return [e.code, e.admission, e.offset]; } })(), ["validation", false, 0]);
check("failAdmission direct", (() => { try { failAdmission("bad"); return null; } catch (e) { return [e.code, e.admission, e.offset]; } })(), ["validation", true, 0]);
check("codecFailure admission", codecFailure("src", new AuthoringError("bad", 4, true)), { status: "invalid", source: "src", error: { kind: "validation", message: "bad", offset: 4, admission: true } });
check("codecFailure unsupported", codecFailure("src", new AuthoringError("no", 2, false, "unsupported")), { status: "unsupported", source: "src", error: { kind: "unsupported", message: "no", offset: 2 } });
throws("codecFailure rethrows plain", () => codecFailure("src", new Error("plain")));
const wireDict = (entries) => {
    const nodes = [];
    const items = entries.map(([key, value]) => {
        const k = nodes.push(literal({ kind: "str", value: key })) - 1;
        const v = nodes.push(literal({ kind: "str", value })) - 1;
        return [k, v];
    });
    nodes.push({ kind: "dict", items });
    return { schema: 1, nodes };
};
check("viewRefs", viewRefs({ relation: "x", options: { context: wireDict([["list_view_ref", "L"], ["form_view_ref", "F"], ["other", "O"]]) } }), { list_view_ref: "L", form_view_ref: "F" });
check("viewRefs none", viewRefs({ relation: "x", options: { context: wireDict([["other", "O"]]) } }), undefined);
check("viewRefs no context", viewRefs({ relation: "x" }), undefined);
check("rowIdentity", [rowIdentity({ __key: "abc", id: 5 }, 0), rowIdentity({ id: 5 }, 1), rowIdentity({ __key: "", id: 5 }, 1), rowIdentity({ id: "5" }, 2), rowIdentity({}, 3), rowIdentity({ id: 1.5 }, 4)], ["k:abc", "i:5", "i:5", "n:2", "n:3", "n:4"]);
const editView = {};
check("inline edit initial", getInlineEdit(editView, "f"), undefined);
setInlineEdit(editView, "f", { rowKey: "r1" });
setInlineEdit(editView, "g", { rowKey: "r2" });
check("inline edit get", [getInlineEdit(editView, "f"), getInlineEdit(editView, "g"), getInlineEdit({}, "f")], [{ rowKey: "r1" }, { rowKey: "r2" }, undefined]);
clearInlineEdit(editView, "f");
check("inline edit clear", [getInlineEdit(editView, "f"), getInlineEdit(editView, "g")], [undefined, { rowKey: "r2" }]);
clearInlineEdit(null, "f");
check("inline editable kinds", ["char", "text", "integer", "float", "monetary", "selection", "boolean", "date", "datetime"].map((kind) => isInlineEditableColumn({ kind }, {})), new Array(9).fill(true));
check("inline editable many", [isInlineEditableColumn({ kind: "many2one" }, {}), isInlineEditableColumn({ kind: "many2one" }, { messages: {} }), isInlineEditableColumn({ kind: "many2many" }, { messages: {} })], [false, true, true]);
check("inline editable new kinds", [isInlineEditableColumn({ kind: "reference" }, {}), isInlineEditableColumn({ kind: "json" }, {}), isInlineEditableColumn({ kind: "properties" }, {})], [true, false, false]);
check("inline editable refused", [isInlineEditableColumn({ kind: "one2many" }, { messages: {} }), isInlineEditableColumn({ kind: "binary" }, {}), isInlineEditableColumn({ kind: "char", options: { password: true } }, {}), isInlineEditableColumn({ kind: "char", widget: "html" }, {}), isInlineEditableColumn({ kind: "many2many", widget: "many2many_tags_avatar" }, { messages: {} })], [false, false, false, false, false]);
check("lineList", [lineList(undefined), lineList(false), lineList([{ id: 1 }])], [[], [], [{ id: 1 }]]);
throws("lineList type", () => lineList("x"), "server");
throws("lineList item", () => lineList([1]), "server");
check("lineLabel", [lineLabel({ display_name: "Nice" }, { list: [] }), lineLabel({ title: "T", id: 5 }, { list: [{ name: "title", kind: "char" }] }), lineLabel({ id: 5 }, { list: [] }), lineLabel({}, undefined), lineLabel({ id: 0 }, { list: [] })], ["Nice", "T", "#5", "New line", "#0"]);
check("lineDefault non m2m", lineDefault({ kind: "char" }, "x"), "x");
check("lineDefault m2m", [lineDefault({ kind: "many2many" }, undefined), lineDefault({ kind: "many2many" }, false), lineDefault({ kind: "many2many" }, [1, 2]), lineDefault({ kind: "many2many" }, [[6, 0, [1, 2]], [4, 3]]), lineDefault({ kind: "many2many" }, [[4, 1], [5], [4, 2]]), lineDefault({ kind: "many2many" }, [[4, 5]])], [[], [], [1, 2], [1, 2, 3], [2], [5]]);
throws("lineDefault unsupported command", () => lineDefault({ kind: "many2many" }, [[2, 3, 0]]), "unsupported");
throws("lineDefault bad value", () => lineDefault({ kind: "many2many" }, "x"), "server");
check("normalizeLineDefaults", normalizeLineDefaults({ name: "A", tags: [[6, 0, [3, 4]]], extra: 9 }, [{ name: "name", kind: "char" }, { name: "tags", kind: "many2many" }, { name: "missing", kind: "char" }]), { name: "A", tags: [3, 4] });
check("normalizeLineDefaults required numeric zero", normalizeLineDefaults({ qty: 2 }, [
    { name: "qty", kind: "float", required: true },
    { name: "price_unit", kind: "float", required: true, readonly: false },
    { name: "count", kind: "integer", required: true, readonly: false },
    { name: "hidden", kind: "float", required: true, readonly: false, invisible: true },
    { name: "modifier", kind: "float", required: true, readonly: false, modifiers: {} },
    { name: "optional", kind: "float", required: false },
]), { qty: 2, price_unit: 0, count: 0 });
const missingSub = { list: [{ name: "parent_id", kind: "many2one", required: true }, { name: "name", kind: "char", required: true, label: "Name" }, { name: "qty", kind: "float", required: true, label: "Qty" }, { name: "flag", kind: "boolean", required: true }, { name: "ro", kind: "char", required: true, readonly: true }, { name: "inv", kind: "char", required: true, invisible: true }] };
check("missingLineField", [missingLineField(missingSub, "parent_id", {}).name, missingLineField(missingSub, "parent_id", { name: "X" }).name, missingLineField(missingSub, "parent_id", { name: "X", qty: 0 }), missingLineField(missingSub, "parent_id", { name: "X", qty: false }).name, missingLineField(missingSub, "parent_id", { name: "X", qty: [] }).name], ["name", "qty", undefined, "qty", "qty"]);
check("nativeLineScalars", ["char", "text", "integer", "float", "monetary"].map((kind) => nativeLineScalars.has(kind)), [true, true, true, true, true]);
check("lineDependency", [lineDependency(null, "x"), lineDependency({ name: "x" }, "x"), lineDependency({ name: "x" }, "y"), lineDependency({ nodes: [{ kind: "name", name: "x" }] }, "x"), lineDependency({ nodes: [{ kind: "literal" }] }, "x"), lineDependency({ nodes: [] }, "x")], [false, true, false, true, false, false]);
const plainFieldNode = { kind: "field", widget: "char", field: { kind: "char", name: "a" } };
check("presentationReads plain", presentationReads([plainFieldNode], "dep"), false);
check("presentationReads tags", presentationReads([{ kind: "field", widget: "many2many_tags", field: { kind: "many2many", name: "tags" } }], "dep"), false);
check("presentationReads widget mismatch", presentationReads([{ kind: "field", widget: "selection", field: { kind: "char", name: "a" } }], "dep"), true);
check("presentationReads modifier", [presentationReads([{ kind: "field", widget: "char", field: { kind: "char", name: "a", modifiers: { readonly: doc(nameRef("dep")) } } }], "dep"), presentationReads([{ kind: "field", widget: "char", field: { kind: "char", name: "a", modifiers: { readonly: doc(nameRef("other")) } } }], "dep")], [true, false]);
check("presentationReads option", presentationReads([{ kind: "field", widget: "char", field: { kind: "char", name: "a", options: { domain: doc(nameRef("dep")) } } }], "dep"), true);
check("presentationReads widget node", presentationReads([{ kind: "widget" }], "dep"), true);
check("presentationReads page", [presentationReads([{ kind: "page", invisible: doc(nameRef("dep")), children: [] }], "dep"), presentationReads([{ kind: "page", invisible: doc(nameRef("other")), children: [plainFieldNode] }], "dep"), presentationReads([{ kind: "ribbon", invisible: doc(nameRef("dep")) }], "dep"), presentationReads([{ kind: "group", children: [{ kind: "field", widget: "selection", field: { kind: "char" } }] }], "dep")], [true, false, true, true]);
check("presentationReads container invisible", presentationReads([{ kind: "group", invisible: doc(nameRef("dep")), children: [] }], "dep"), true);
const live = [{ __key: "fresh1", name: "A" }, { __key: "other", name: "B" }];
const freshState = startFreshInlineEdit(editView, "lines", "fresh1", "name", live, 1, "sig");
check("startFreshInlineEdit state", [freshState.rowKey, freshState.fresh, freshState.focusColumn, freshState.latestItems === live, freshState.latestChange, freshState.signal], ["k:fresh1", true, "name", true, 1, "sig"]);
check("startFreshInlineEdit stored", getInlineEdit(editView, "lines"), freshState);
const began = beginInlineEditRow(editView, "lines", "k:other", "qty", live, 2, "s2");
check("beginInlineEditRow replaces fresh", [began.replacedFresh, began.liveItems.length, began.liveItems[0].__key], [true, 1, "other"]);
check("beginInlineEditRow new state", (() => { const s = getInlineEdit(editView, "lines"); return [s.rowKey, s.focusColumn, s.latestItems === began.liveItems, s.latestChange, s.signal]; })(), ["k:other", "qty", true, 2, "s2"]);
const dropped = dropFreshInlineEdit(editView, "lines", live);
check("dropFreshInlineEdit non-fresh", [dropped.dropped, dropped.liveItems === live, getInlineEdit(editView, "lines")], [false, true, undefined]);
check("dropFreshInlineEdit no state", dropFreshInlineEdit(editView, "lines", live), { liveItems: live, dropped: false });
startFreshInlineEdit(editView, "freshcol", "fresh2", undefined, live, 3, "s3");
check("startFreshInlineEdit no focus key", "focusColumn" in getInlineEdit(editView, "freshcol"), false);
const freshLive = [{ __key: "fresh2", name: "C" }, { __key: "keep", name: "D" }];
const droppedFresh = dropFreshInlineEdit(editView, "freshcol", freshLive);
check("dropFreshInlineEdit drops fresh", [droppedFresh.dropped, droppedFresh.liveItems.map((l) => l.__key), getInlineEdit(editView, "freshcol")], [true, ["keep"], undefined]);
startFreshInlineEdit(editView, "freshcol", "fresh3", undefined, live, 3, "s3");
const droppedWithId = dropFreshInlineEdit(editView, "freshcol", [{ __key: "fresh3", id: 9 }]);
check("dropFreshInlineEdit keeps identified", [droppedWithId.dropped, droppedWithId.liveItems.length], [false, 1]);
const storedDraft = updateInlineCellDraft({ id: 5, name: "A", qty: 1, __changed: ["name"] }, "qty", 2);
check("updateInlineCellDraft stored", storedDraft, { id: 5, name: "A", qty: 2, __changed: ["name", "qty"] });
check("updateInlineCellDraft dedup", updateInlineCellDraft({ id: 5, __changed: ["name"] }, "name", "B").__changed, ["name"]);
const newDraft = updateInlineCellDraft({ __key: "draft1" }, "tags", []);
check("updateInlineCellDraft new line touches", [newDraft.tags, lineOnchangeValues([{ name: "tags", kind: "many2many" }], newDraft)], [[], { tags: [[6, 0, []]] }]);
check("updateInlineCellDraft no key", updateInlineCellDraft({ name: "A" }, "name", "B"), { name: "B" });
check("mergeInlineOnchange clean", mergeInlineOnchange({ id: 1, name: "Old", qty: 2, note: "local" }, { id: 1, name: "Old", qty: 2, note: "sent" }, { changedKeys: ["name", "qty"], values: { name: "New", qty: 5 } }), { merged: { id: 1, name: "New", qty: 5, note: "local", __changed: ["name", "qty"] }, appliedKeys: ["name", "qty"] });
check("mergeInlineOnchange local wins", mergeInlineOnchange({ id: 1, name: "Local", qty: 2, __changed: [] }, { id: 1, name: "Old", qty: 2 }, { changedKeys: ["name", "qty"], values: { name: "Server", qty: 5 } }), { merged: { id: 1, name: "Local", qty: 5, __changed: ["qty"] }, appliedKeys: ["qty"] });
check("mergeInlineOnchange no change", mergeInlineOnchange({ id: 1, name: "Old" }, { id: 1, name: "Old" }, { changedKeys: ["name"], values: { name: "Old" } }), { merged: { id: 1, name: "Old" }, appliedKeys: [] });
const mergedNew = mergeInlineOnchange({ __key: "mergekey" }, { __key: "mergekey" }, { changedKeys: ["tags"], values: { tags: [] } });
check("mergeInlineOnchange new line touches", [mergedNew.appliedKeys, lineOnchangeValues([{ name: "tags", kind: "many2many" }], mergedNew.merged)], [["tags"], { tags: [[6, 0, []]] }]);
const sourceKeyed = new SourceKeyed();
const origin = {}, wrapper = {};
sourceKeyed.origin.set(wrapper, origin);
sourceKeyed.set(wrapper, "value");
check("SourceKeyed mapped", [sourceKeyed.source(wrapper) === origin, sourceKeyed.source(origin) === origin, sourceKeyed.get(wrapper), sourceKeyed.has(wrapper), sourceKeyed.get(origin)], [true, true, "value", true, "value"]);
check("SourceKeyed delete", [sourceKeyed.delete(wrapper), sourceKeyed.has(origin)], [true, false]);
check("NON_TITLE_CHARS", [NON_TITLE_CHARS.size, ["note", "reason", "communication", "memo", "payment_ref", "ref", "description"].every((x) => NON_TITLE_CHARS.has(x))], [7, true]);
check("declaredTitle", [declaredTitle([{ kind: "title" }]), declaredTitle([{ kind: "root", children: [{ kind: "title" }] }]), declaredTitle([{ kind: "sheet", children: [{ kind: "title" }] }]), declaredTitle([{ kind: "group", children: [{ kind: "title" }] }]), declaredTitle([])], [true, true, true, false, false]);
const titleView = { nodes: [], fields: [{ name: "name", kind: "char" }, { name: "x", kind: "char" }] };
check("fallbackTitleField name", fallbackTitleField(titleView).name, "name");
check("fallbackTitleField declared", fallbackTitleField({ nodes: [{ kind: "title" }], fields: [{ name: "name", kind: "char" }] }), undefined);
check("fallbackTitleField declared nested", fallbackTitleField({ nodes: [{ kind: "root", children: [{ kind: "title" }] }], fields: [{ name: "name", kind: "char" }] }), undefined);
check("fallbackTitleField skips non-title", fallbackTitleField({ nodes: [], fields: [{ name: "note", kind: "char" }, { name: "code", kind: "char" }] }).name, "code");
check("fallbackTitleField footer", [fallbackTitleField({ nodes: [], fields: [{ name: "code", kind: "char" }] }, true), fallbackTitleField({ nodes: [], fields: [{ name: "name", kind: "char" }] }, true).name, fallbackTitleField({ nodes: [], fields: [{ name: "note", kind: "char" }] })], [undefined, "name", undefined]);
const readonlyNodes = [{ kind: "field", field: { name: "a", readonly: false } }, { kind: "group", children: [{ kind: "field", field: { name: "b", readonly: false } }] }];
const marked = markReadonlyNodes(readonlyNodes);
check("markReadonlyNodes", [marked[0].field.readonly, marked[1].children[0].field.readonly, readonlyNodes[0].field.readonly, readonlyNodes[1].children[0].field.readonly], [true, true, false, false]);
check("normalizeDraftValue", [null, undefined, "", false, 0, "x", []].map(normalizeDraftValue), [false, false, false, false, 0, "x", []]);
check("draftValuesEqual", [draftValuesEqual(null, ""), draftValuesEqual(undefined, false), draftValuesEqual(null, 0), draftValuesEqual(0, false), draftValuesEqual("a", "a"), draftValuesEqual(null, undefined)], [true, true, false, false, true, true]);
check("evaluateFieldEmptiness", [evaluateFieldEmptiness({ kind: "boolean" }, false), evaluateFieldEmptiness({ kind: "boolean" }, undefined), evaluateFieldEmptiness({ kind: "char" }, ""), evaluateFieldEmptiness({ kind: "char" }, undefined), evaluateFieldEmptiness({ kind: "char" }, null), evaluateFieldEmptiness({ kind: "char" }, []), evaluateFieldEmptiness({ kind: "char" }, 0), evaluateFieldEmptiness({ kind: "many2many" }, []), evaluateFieldEmptiness({ kind: "char" }, "x")], [false, false, true, true, true, true, false, true, false]);
check("evaluateFieldEmptiness hook", evaluateFieldEmptiness({ kind: "char" }, 5, { isEmpty: (v) => v === 5 }), true);
throws("evaluateFieldEmptiness hook type", () => evaluateFieldEmptiness({ kind: "char" }, "x", { isEmpty: () => "yes" }), "validation");
const validField = { kind: "char", required: true, readonly: false, invisible: false };
check("evaluateFieldValidity", [evaluateFieldValidity(validField, ""), evaluateFieldValidity(validField, "", { isEmpty: () => true }), evaluateFieldValidity({ ...validField, readonly: true }, "", { isEmpty: () => true }), evaluateFieldValidity({ ...validField, invisible: true }, "", { isEmpty: () => true }), evaluateFieldValidity({ ...validField, required: false }, "", { isEmpty: () => true }), evaluateFieldValidity({ ...validField, required: false }, "x", { isValid: () => false }), evaluateFieldValidity(validField, "", { isEmpty: () => true, isValid: () => false })], ["ok", "missing", "ok", "ok", "ok", "invalid", "missing"]);
throws("evaluateFieldValidity hook type", () => evaluateFieldValidity(validField, "x", { isValid: () => 1 }), "validation");

// ---- RecordState ---------------------------------------------------------------------
const rpcStub = (handlers) => {
    const calls = [];
    return {
        calls,
        async call(model, method, args, options) {
            calls.push({ model, method, args, options });
            const handler = handlers[method];
            if (!handler) throw new Error(`unexpected rpc ${method}`);
            return typeof handler === "function" ? handler(args, options) : structuredClone(handler);
        },
    };
};
const stateFields = [
    { name: "id", kind: "integer", label: "ID" },
    { name: "name", kind: "char", label: "Name" },
    { name: "ro", kind: "char", label: "RO", readonly: true },
    { name: "fs", kind: "char", label: "FS", readonly: true, forceSave: true },
    { name: "tags", kind: "many2many", relation: "res.partner", label: "Tags" },
    { name: "data", kind: "binary", label: "Data" },
    { name: "lines", kind: "one2many", label: "Lines", subview: { list: [{ name: "name", kind: "char" }] }, relationField: "parent_id" },
];
const loadRpc = rpcStub({ web_read: [{ id: 3, name: "A", ro: "R", fs: "F", tags: [1], data: "12.00 Kb", lines: [{ id: 2, name: "L" }] }] });
const state = new RecordState(loadRpc, "demo.model", stateFields, { lang: "en_US" });
check("RecordState initial", [state.id, state.dirty, state.busy, state.writeUncertain, state.effectiveFields === stateFields, state.draftVersion, state.editorOwner], [undefined, false, false, false, true, 0, undefined]);
await state.load(3);
check("RecordState load", [state.id, state.values.name, state.values.tags, state.dirty, state.draftVersion, state.writeUncertain], [3, "A", [1], false, 1, false]);
check("RecordState load call", [loadRpc.calls[0].model, loadRpc.calls[0].method, loadRpc.calls[0].args.ids, loadRpc.calls[0].args.context.bin_size, loadRpc.calls[0].args.specification.tags], ["demo.model", "web_read", [3], true, { fields: { display_name: {} } }]);
state.change("name", "B");
check("RecordState change", [state.dirty, state.isChanged("name"), state.values.name, state.initial.name], [true, true, "B", "A"]);
check("RecordState vals changed", state.vals(false), { name: "B" });
check("RecordState vals all", state.vals(true), { name: "B", fs: "F", tags: [[6, 0, [1]]], lines: [] });
check("RecordState vals with readonly", state.vals(true, true), { name: "B", ro: "R", fs: "F", tags: [[6, 0, [1]]], lines: [] });
state.change("name", "A");
check("RecordState change back clears dirty", [state.dirty, state.isChanged("name")], [false, false]);
state.change("name", "B");
const saveRpc = rpcStub({ web_save: [{ id: 3, name: "B", ro: "R", fs: "F", tags: [1], data: "12.00 Kb", lines: [{ id: 2, name: "L" }] }] });
saveRpc.calls.push(...loadRpc.calls);
const state2Calls = [];
const saveState = new RecordState({ call: async (...args) => { state2Calls.push(args); return saveRpc.call(...args); } }, "demo.model", stateFields, { lang: "en_US" });
saveState.id = 3;
saveState.values = { id: 3, name: "A", ro: "R", fs: "F", tags: [1], data: "12.00 Kb", lines: [{ id: 2, name: "L" }] };
saveState.initial = structuredClone(saveState.values);
saveState.change("name", "B");
await saveState.save();
check("RecordState save result", [saveState.id, saveState.values.name, saveState.dirty, saveState.busy, state2Calls.at(-1)[1], state2Calls.at(-1)[2].vals, state2Calls.at(-1)[3]], [3, "B", false, false, "web_save", { name: "B" }, { write: true }]);
const ownerSaveRpc = rpcStub({ web_save: [{ id: 1 }] });
const ownerSaveState = new RecordState(ownerSaveRpc, "m", [{ name: "name", kind: "char" }], {});
let saveOwnerResets = 0;
const saveOwner = { reset() { saveOwnerResets++; }, beforeSave() {}, admit() {}, setSaving() {} };
ownerSaveState.values = { name: "A" };
ownerSaveState.initial = { name: "A" };
ownerSaveState.change("name", "B");
ownerSaveState.bindEditorOwner(saveOwner);
await ownerSaveState.save();
check("RecordState save owner reset", [ownerSaveState.values, ownerSaveState.id, ownerSaveState.editorOwner === saveOwner, saveOwnerResets], [{ id: 1 }, 1, true, 1]);
await rejects("RecordState save password refused", () => {
    const s = new RecordState(rpcStub({}), "res.users.identitycheck", stateFields, {});
    return s.save();
}, "validation");
const blockedSave = new RecordState(rpcStub({}), "m", stateFields, {});
const policyError = new ClientError("validation", "policy failed");
blockedSave.updatePolicy(stateFields, policyError);
await rejects("RecordState save policy failure", () => blockedSave.save(), "validation");
throws("RecordState updatePolicy unknown", () => blockedSave.updatePolicy([{ name: "ghost" }], undefined), "server");
const reqState = new RecordState(rpcStub({}), "m", [{ name: "name", kind: "char", label: "Name", required: true }], {});
reqState.initial = { name: "A" }; reqState.values = { name: "" }; reqState.changes = new Set(["name"]);
await rejects("RecordState save required", () => reqState.save(), "validation");
const uncertainRpc = rpcStub({ web_save: () => { throw new ClientError("server", "boom", 500); } });
const uncertainState = new RecordState(uncertainRpc, "m", [{ name: "name", kind: "char" }], {});
uncertainState.id = 5; uncertainState.values = { name: "A" }; uncertainState.initial = { name: "A" }; uncertainState.change("name", "B");
await rejects("RecordState save server error", () => uncertainState.save(), "server");
check("RecordState unknownWrite set", uncertainState.writeUncertain, true);
await rejects("RecordState save after unknownWrite", () => uncertainState.save(), "ambiguous");
await rejects("RecordState load other after unknownWrite", () => uncertainState.load(6), "ambiguous");
uncertainRpc.calls.length = 0;
await rejects("RecordState load same after unknownWrite clears?", async () => {
    const rpc = rpcStub({ web_read: () => { throw new ClientError("validation", "gone"); } });
    const s = new RecordState(rpc, "m", [{ name: "name", kind: "char" }], {});
    s.id = 5; s.values = { name: "B" }; s.initial = { name: "A" }; s.changes = new Set(["name"]); s.unknownWrite = true;
    try { await s.load(5); } finally {
        check("RecordState failed reload rolls back", [s.id, s.values.name, s.initial.name, s.dirty, s.writeUncertain], [5, "B", "A", true, true]);
    }
}, "validation");
const rollbackRpc = rpcStub({ web_read: [] });
const rollbackState = new RecordState(rollbackRpc, "m", [{ name: "name", kind: "char" }], {});
rollbackState.id = 4; rollbackState.values = { name: "K" }; rollbackState.initial = { name: "K" }; rollbackState.changes = new Set();
await rejects("RecordState load missing record", () => rollbackState.load(4), "validation");
check("RecordState load missing keeps state", [rollbackState.id, rollbackState.values.name, rollbackState.draftVersion], [4, "K", 0]);
const countRpc = rpcStub({});
countRpc.call = async (model, method, args) => {
    countRpc.calls.push({ model, method, args });
    if (method === "default_get") return { name: "Def", tags: [[6, 0, [5, 6]]] };
    if (method === "onchange") return { value: {} };
    throw new Error(`unexpected ${method}`);
};
const defaultState = new RecordState(countRpc, "m", [{ name: "name", kind: "char" }, { name: "tags", kind: "many2many" }], {});
await defaultState.load(undefined);
check("RecordState defaults", [defaultState.id, defaultState.values, countRpc.calls.map((c) => c.method), countRpc.calls[0].args.fields, countRpc.calls[1].args.field_names], [undefined, { name: "Def", tags: [] }, ["default_get", "onchange"], ["name", "tags"], []]);
const onchangeRpc = rpcStub({
    web_read: [{ id: 2, name: "A" }],
    onchange: { value: { name: "New" }, warning: { title: "Heads", message: "Watch", type: "notification", className: "a b" } },
});
const ocState = new RecordState(onchangeRpc, "m", [{ name: "name", kind: "char" }], {});
await ocState.load(2);
await ocState.onchange("name");
check("RecordState onchange", [ocState.values.name, ocState.changes.has("name"), ocState.warning, ocState.warningDetails.className, onchangeRpc.calls.at(-1).args.field_names], ["New", true, "Watch", "a b", ["name"]]);
onchangeRpc.calls.length = 0;
const pwState = new RecordState(onchangeRpc, "change.password.own", [{ name: "name", kind: "char" }], {});
await pwState.onchange("name");
check("RecordState onchange password skipped", onchangeRpc.calls.length, 0);
let releaseFirstOnchange;
const raceOnchangeCalls = [];
const raceRpc = rpcStub({
    onchange: (args) => {
        raceOnchangeCalls.push(args);
        if (raceOnchangeCalls.length === 1) return new Promise((resolve) => { releaseFirstOnchange = resolve; });
        return { value: { name: "Second" } };
    },
});
const raceState = new RecordState(raceRpc, "m", [{ name: "name", kind: "char" }], {});
raceState.id = 3; raceState.values = { name: "A" }; raceState.initial = { name: "A" };
raceState.change("name", "B");
const firstOnchange = raceState.onchange("name");
check("RecordState onchange pending is not operation busy", [raceState.busy, raceState.operationBusy, Boolean(raceState.pendingOnchange)], [true, false, true]);
raceState.discard();
check("RecordState discard clears pending onchange", [raceState.values.name, raceState.dirty, raceState.busy, raceState.operationBusy, raceState.pendingOnchange, raceState.draftVersion], ["A", false, false, false, undefined, 1]);
raceState.change("name", "C");
await raceState.onchange("name");
check("RecordState onchange after discard", [raceState.values.name, raceState.dirty, raceState.busy], ["Second", true, false]);
releaseFirstOnchange({ value: { name: "Late" } });
let firstOnchangeError = null;
try { await firstOnchange; } catch (error) { firstOnchangeError = error; }
check("RecordState stale onchange stays superseded", [firstOnchangeError && firstOnchangeError.kind, raceState.values.name, raceState.dirty, raceState.busy, raceState.pendingOnchange], ["validation", "Second", true, false, undefined]);
const busyState = new RecordState(rpcStub({}), "m", stateFields, {});
busyState.pending = true;
check("RecordState busy is operation busy without onchange", busyState.operationBusy, true);
await rejects("RecordState load while pending", () => busyState.load(1), "validation");
throws("RecordState change while pending", () => busyState.change("name", "X"), "validation");
await rejects("RecordState onchange while pending", () => busyState.onchange("name"), "validation");
busyState.pending = false;
throws("RecordState changeMany empty", () => busyState.changeMany({}), "validation");
throws("RecordState changeMany readonly", () => busyState.changeMany({ ro: "X" }), "validation");
throws("RecordState changeMany id", () => busyState.changeMany({ id: 9 }), "validation");
throws("RecordState changeMany unknown", () => busyState.changeMany({ ghost: 1 }), "validation");
busyState.initial = { name: "A" }; busyState.values = { name: "A" }; busyState.changes = new Set();
busyState.change("name", "B");
busyState.discard();
check("RecordState discard", [busyState.values.name, busyState.dirty, busyState.draftVersion], ["A", false, 1]);
const ownerState = new RecordState(rpcStub({}), "m", stateFields, {});
const ownerA = { reset() {}, beforeSave() {}, admit() {}, setSaving() {} };
const ownerB = { reset() {}, beforeSave() {}, admit() {}, setSaving() {} };
const disposeA = ownerState.bindEditorOwner(ownerA);
throws("RecordState second owner", () => ownerState.bindEditorOwner(ownerB), "validation");
disposeA();
check("RecordState dispose owner", ownerState.editorOwner, undefined);
ownerState.bindEditorOwner(ownerB);
disposeA();
check("RecordState stale disposer", ownerState.editorOwner === ownerB, true);

// ---- async workspace, attachSubviews, inline editor --------------------------------
const wsCalls = [];
const wsRpc = { call: async (...args) => { wsCalls.push(args); return { records: [{ id: 1 }, { id: 2 }], length: 2 }; } };
const signal = { aborted: false };
const wsPage = await workspacePage(wsRpc, { model: "m", fields: ["name", "x"], domain: [], context: { a: 1 }, limit: 10, offset: 0, order: "id", signal });
check("workspacePage result", wsPage, { records: [{ id: 1 }, { id: 2 }], total: 2 });
check("workspacePage call", [wsCalls[0][0], wsCalls[0][1], wsCalls[0][2], wsCalls[0][3]], ["m", "web_search_read", { domain: [], context: { a: 1 }, limit: 10, offset: 0, order: "id", specification: { name: {}, x: {} } }, { signal }]);
await rejects("workspacePage invalid rows", () => workspacePage({ call: async () => ({ records: [{ id: 0 }], length: 1 }) }, { model: "m", fields: [], limit: 10 }), undefined);
await rejects("workspacePage invalid length", () => workspacePage({ call: async () => ({ records: [], length: 1.5 }) }, { model: "m", fields: [], limit: 10 }), undefined);
await rejects("workspacePage too many rows", () => workspacePage({ call: async () => ({ records: [{ id: 1 }, { id: 2 }], length: 2 }) }, { model: "m", fields: [], limit: 1 }), undefined);
check("relatedId", [relatedId(5), relatedId([5]), relatedId(["5"]), relatedId({ id: 6 }), relatedId({ id: 0 }), relatedId({ id: -1 }), relatedId({ id: 1.5 }), relatedId("5"), relatedId(null)], [5, 5, undefined, 6, undefined, undefined, undefined, undefined, undefined]);
check("SUBVIEW_DEPTH", SUBVIEW_DEPTH, 3);
const subField = { name: "line_ids", kind: "one2many", relation: "child", relationField: "parent_id" };
const subView = { fields: [subField], nodes: [{ kind: "field", field: subField }] };
const subLoadCalls = [];
const childTarget = {
    fields: [{ name: "id", kind: "integer" }, { name: "parent_id", kind: "many2one", relation: "parent" }, { name: "name", kind: "char" }],
    views: new Map([
        ["list", { fields: [{ name: "id", kind: "integer" }, { name: "parent_id", kind: "many2one", relation: "parent" }, { name: "name", kind: "char" }] }],
        ["form", { mode: "record", fields: [{ name: "id", kind: "integer" }, { name: "name", kind: "char" }] }],
    ]),
};
await attachSubviews({ model: "parent" }, subView, (relation, refs) => { subLoadCalls.push([relation, refs]); return Promise.resolve(childTarget); });
check("attachSubviews subview", [subField.subview.model, subField.subview.list.map((f) => f.name), subField.subview.form.mode, subField.subview.fields.length, subField.subviewError, subLoadCalls], ["child", ["id", "name"], "record", 3, undefined, [["child", undefined]]]);
const failedField = { name: "line_ids", kind: "one2many", relation: "child", relationField: "parent_id" };
const failedView = { fields: [failedField], nodes: [{ kind: "field", field: failedField }] };
await attachSubviews({ model: "parent" }, failedView, () => Promise.reject(new Error("boom")));
check("attachSubviews failure", [failedField.subview, failedField.subviewError], [undefined, "boom"]);

check("columnVisible", [
    columnVisible({}),
    columnVisible({ modifiers: { columnInvisible: doc(literal({ kind: "bool", value: false })) } }),
    columnVisible({ modifiers: { columnInvisible: doc(literal({ kind: "bool", value: true })) } }),
    columnVisible({ modifiers: { columnInvisible: doc(nameRef("context")) } }, [], {}, { context: { invoice: true } }),
    columnVisible({ modifiers: { columnInvisible: doc(nameRef("context")) } }, [], {}, { context: {} }),
], [true, true, false, false, true]);
const decorationFields = [
    { name: "state", kind: "selection" },
    { name: "amount", kind: "monetary" },
];
check("fieldDecorations", [
    fieldDecorations({}, decorationFields, {}),
    fieldDecorations({ decorations: {
        danger: doc(literal({ kind: "bool", value: false })),
        bf: doc(literal({ kind: "bool", value: true })),
    } }, decorationFields, { amount: -5 }),
    fieldDecorations({ decorations: { muted: doc(nameRef("state")) } }, decorationFields, { state: false }),
    fieldDecorations({ decorations: { unknown: doc(literal({ kind: "bool", value: true })) } }, decorationFields, {}),
    fieldDecorations({ decorations: { warning: doc(nameRef("ghost")) } }, decorationFields, {}),
], [[], ["bf"], [], [], []]);
check("fieldDecorations names", fieldDecorations({ decorations: {
    danger: doc(literal({ kind: "bool", value: true })),
    bf: doc(literal({ kind: "bool", value: true })),
    unknown: doc(literal({ kind: "bool", value: true })),
} }, decorationFields, {}).sort(), ["bf", "danger"]);
const switchOn = { kind: "switch", branches: [{ condition: doc(literal({ kind: "bool", value: true })), node: boolNode("a") }] };
const switchOff = { kind: "switch", branches: [{ condition: doc(literal({ kind: "bool", value: false })), node: boolNode("a") }, { node: boolNode("b") }] };
check("effectiveNodes switch", [
    effectiveNodes([switchOn], [{ name: "a", kind: "boolean" }, { name: "b", kind: "boolean" }], {}).map((node) => node.field.name),
    effectiveNodes([switchOff], [{ name: "a", kind: "boolean" }, { name: "b", kind: "boolean" }], {}).map((node) => node.field.name),
], [["a"], ["b"]]);
check("titleContent container/widget", [
    titleContent([{ kind: "container", children: [{ kind: "heading", children: [boolNode("a")] }] }]),
    titleContent([{ kind: "widget", children: [{ kind: "text", text: "hello" }] }]),
    titleContent([{ kind: "container", children: [] }]),
], [true, true, false]);
throws("titleContent container separator", () => titleContent([{ kind: "container", children: [{ kind: "separator" }] }]));
check("app display label/logo", appDisplay({
    name: "general_settings", string: "General Settings", "data-string": "Ignored",
    logo: "/base/static/description/settings.png",
}), { name: "general_settings", label: "General Settings", logo: "/base/static/description/settings.png", hidden: false });
check("app display data-string fallback", appDisplay({ name: "sale", "data-string": "Sales" }), {
    name: "sale", label: "Sales", logo: "/sale/static/description/icon.png", hidden: false,
});
check("app display notApp and hostile input", [
    appDisplay({ name: "general_settings", notApp: "1" }).hidden,
    appDisplay({ name: "general_settings", notApp: "0" }).hidden,
    appDisplay({ name: "../evil", logo: "javascript:alert(1)" }),
    appDisplay({ name: "base", logo: "//evil.example/x.png" }),
    appDisplay(null),
], [true, false,
    { name: "../evil", label: "", logo: "", hidden: false },
    { name: "base", label: "", logo: "/base/static/description/icon.png", hidden: false },
    { name: "", label: "", logo: "", hidden: false }]);
check("block display title/name", blockDisplay({ title: "Operations", name: "operations_setting_container", id: "ignored" }), { name: "operations_setting_container", title: "Operations" });
check("block display fallback and hostile", [
    blockDisplay({ id: "warehouse", string: "Warehouse" }),
    blockDisplay(null),
    blockDisplay({ title: 7, name: "../x" }),
], [{ name: "warehouse", title: "Warehouse" }, { name: "", title: "" }, { name: "../x", title: "" }]);
const navNodes = [
    { kind: "app", key: "a1", name: "general_settings", label: "General Settings", logo: "/general_settings/static/description/icon.png" },
    { kind: "field", key: "f1" },
    { kind: "app", key: "a2", name: "stock", label: "Inventory", logo: "/stock/static/description/icon.png" },
    { kind: "app", key: "a3", name: "hidden", label: "Hidden", hidden: true },
];
const navEntries = settingsAppNav(navNodes);
check("settings app nav entries", navEntries.map((entry) => [entry.key, entry.name, entry.label]), [["a1", "general_settings", "General Settings"], ["a2", "stock", "Inventory"]]);
check("settings app nav hostile", settingsAppNav(null), []);
check("settings active app by key/name/default", [
    settingsActiveApp(navEntries, "a2").name,
    settingsActiveApp(navEntries, "stock").name,
    settingsActiveApp(navEntries, "missing").name,
    settingsActiveApp([], "x"),
], ["stock", "stock", "general_settings", null]);

// ---- polymorphic field widget resolution ------------------------------------------------
check("field view contexts", FIELD_VIEW_CONTEXTS, ["form", "list", "card"]);
check("code field modes", [...CODE_FIELD_MODES], ["text", "javascript", "xml", "qweb", "scss", "python", "json", "bash", "lua"]);
check("codeFieldMode inputs", [
    codeFieldMode({ kind: "text", options: {} }),
    codeFieldMode({ kind: "text", options: { mode: "xml" } }),
    codeFieldMode({ kind: "text", options: { mode: "python" } }),
    codeFieldMode({ kind: "text", options: { mode: "bogus" } }),
    codeFieldMode(null),
], ["qweb", "qweb", "python", "text", "qweb"]);
check("fieldKind defaults", [fieldKind(null), fieldKind({}), fieldKind({ kind: "  " }), fieldKind({ kind: "monetary" })], ["char", "char", "char", "monetary"]);
check("fieldRequestedWidget", [
    fieldRequestedWidget({ kind: "char", widget: "badge" }),
    fieldRequestedWidget({ kind: "char", widget: "  " }),
    fieldRequestedWidget({ kind: "selection" }),
    fieldRequestedWidget({ kind: "float", widget: 7 }),
], ["badge", "char", "selection", "float"]);
const scalarWidget = { kinds: ["char", "text"] };
const genericWidget = { render: () => null };
check("widgetAcceptsKind", [
    widgetAcceptsKind(scalarWidget, "char"),
    widgetAcceptsKind(scalarWidget, "monetary"),
    widgetAcceptsKind(genericWidget, "many2one"),
    widgetAcceptsKind({ kinds: [] }, "integer"),
    widgetAcceptsKind({ kinds: "char" }, "char"),
    widgetAcceptsKind(null, "char"),
], [true, false, true, true, true, false]);
check("fieldWidgetKeyCandidates same field per view", [
    fieldWidgetKeyCandidates({ kind: "selection", widget: "selection" }, "form"),
    fieldWidgetKeyCandidates({ kind: "selection", widget: "selection" }, "list"),
    fieldWidgetKeyCandidates({ kind: "selection", widget: "selection" }, "card"),
], [
    ["form.selection", "selection", "form.char", "char"],
    ["list.selection", "selection", "list.char", "char"],
    ["card.selection", "selection", "card.char", "char"],
]);
check("fieldWidgetKeyCandidates explicit widget and jsClass", [
    fieldWidgetKeyCandidates({ kind: "many2one", widget: "badge" }, "list", "sale"),
    fieldWidgetKeyCandidates({ kind: "text", widget: "unknown" }, "list"),
    fieldWidgetKeyCandidates(null, ""),
    fieldWidgetKeyCandidates({ kind: "char" }, 42),
], [
    ["sale.badge", "list.badge", "badge", "sale.many2one", "list.many2one", "many2one", "sale.char", "list.char", "char"],
    ["list.unknown", "unknown", "list.text", "text", "list.char", "char"],
    ["form.char", "char"],
    ["form.char", "char"],
]);
const widgetTable = new Map([
    ["char", { kinds: ["char", "text"], name: "scalar" }],
    ["list.char", { kinds: ["char", "text"], name: "list-scalar" }],
    ["card.char", { kinds: ["char", "text"], name: "card-scalar" }],
    ["selection", { kinds: ["selection"], name: "select" }],
    ["list.selection", { kinds: ["selection"], name: "list-select" }],
    ["card.selection", { kinds: ["selection"], name: "card-select" }],
    ["integer", { kinds: ["integer"], name: "integer" }],
    ["list.integer", { kinds: ["integer"], name: "list-integer" }],
    ["badge", { kinds: ["selection", "char", "many2one"], name: "badge" }],
    ["list.badge", { kinds: ["selection", "char", "many2one"], name: "list-badge" }],
    ["progressbar", { kinds: ["integer", "float"], name: "progress" }],
    ["generic", { name: "generic" }],
]);
const lookup = (key) => widgetTable.get(key);
const resolveKey = (field, view, jsClass) => resolveFieldWidgetEntry(field, view, lookup, jsClass).key;
check("resolveFieldWidgetEntry view-specific defaults", [
    resolveKey({ kind: "selection" }, "form"),
    resolveKey({ kind: "selection" }, "list"),
    resolveKey({ kind: "selection" }, "card"),
    resolveKey({ kind: "char" }, "form"),
    resolveKey({ kind: "char" }, "list"),
], ["selection", "list.selection", "card.selection", "char", "list.char"]);
check("resolveFieldWidgetEntry explicit compatible widget", [
    resolveKey({ kind: "selection", widget: "badge" }, "list"),
    resolveKey({ kind: "selection", widget: "badge" }, "form"),
    resolveKey({ kind: "integer", widget: "progressbar" }, "list"),
    resolveKey({ kind: "char", widget: "generic" }, "card"),
    resolveKey({ kind: "char", widget: "generic" }, "form", "custom"),
], ["list.badge", "badge", "progressbar", "generic", "generic"]);
check("resolveFieldWidgetEntry type wins over incompatible widget", [
    resolveKey({ kind: "integer", widget: "badge" }, "form"),
    resolveKey({ kind: "integer", widget: "badge" }, "list"),
    resolveKey({ kind: "selection", widget: "progressbar" }, "card"),
    resolveKey({ kind: "char", widget: "progressbar" }, "form"),
], ["integer", "list.integer", "card.selection", "char"]);
check("resolveFieldWidgetEntry unknown widget falls back to type", [
    resolveKey({ kind: "integer", widget: "missing" }, "list"),
    resolveKey({ kind: "selection", widget: "missing" }, "form"),
    resolveKey({ kind: "char", widget: "missing" }, "form"),
], ["list.integer", "selection", "char"]);
const resolvedSelection = resolveFieldWidgetEntry({ kind: "selection", widget: "badge" }, "form", lookup);
check("resolveFieldWidgetEntry descriptor shape", [resolvedSelection.key, resolvedSelection.kind, resolvedSelection.requested, resolvedSelection.widget.name],
    ["badge", "selection", "badge", "badge"]);
throws("resolveFieldWidgetEntry missing lookup", () => resolveFieldWidgetEntry({ kind: "char" }, "form", null), "validation");
throws("resolveFieldWidgetEntry unserialisable widget", () => resolveFieldWidgetEntry({ kind: "integer", widget: "progressbar" }, "form", () => ({ kinds: ["char"] })), "unsupported");
check("resolveFieldWidgetEntry hostile field", resolveKey(null, "list"), "list.char");

// ---- html and image field admission -----------------------------------------------------
check("sanitizeHtmlField keeps allowed markup", sanitizeHtmlField(`<p>Hello <strong>bold</strong> <a href="https://example.com">link</a></p>`),
    `<p>Hello <strong>bold</strong> <a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a></p>`);
check("sanitizeHtmlField strips script with content", sanitizeHtmlField(`a<script>window.__xss = 1</script>b`), "ab");
check("sanitizeHtmlField strips iframe with content", sanitizeHtmlField(`a<iframe src="https://x.test"></iframe>b`), "ab");
check("sanitizeHtmlField strips comment and doctype", sanitizeHtmlField(`a<!-- x --><!DOCTYPE html>b`), "ab");
check("sanitizeHtmlField strips event handlers and ids", sanitizeHtmlField(`<img src="/web/logo.png" onerror="window.__xss=2" id="bad" width="120">`),
    `<img src="/web/logo.png" width="120">`);
check("sanitizeHtmlField drops image without valid source", sanitizeHtmlField(`<img src="x" onerror="window.__xss=2"><img src="javascript:alert(1)">`), "");
check("sanitizeHtmlField filters unsafe styles", sanitizeHtmlField(`<span style="color: red; background: url(javascript:alert(1)); behavior: boom; padding: 2px">x</span>`),
    `<span style="color: red; padding: 2px">x</span>`);
check("sanitizeHtmlField rejects obfuscated javascript href", sanitizeHtmlField(`<a href="java&#115;cript:alert(1)">x</a>`), "<a>x</a>");
check("sanitizeHtmlField rejects protocol-relative href", sanitizeHtmlField(`<a href="//evil.test">x</a>`), "<a>x</a>");
check("sanitizeHtmlField accepts safe href schemes", [
    sanitizeHtmlField(`<a href="mailto:a@b.test">m</a>`),
    sanitizeHtmlField(`<a href="tel:+123">t</a>`),
    sanitizeHtmlField(`<a href="#top">h</a>`),
    sanitizeHtmlField(`<a href="/web/content/1">r</a>`),
], [
    `<a href="mailto:a@b.test" target="_blank" rel="noopener noreferrer">m</a>`,
    `<a href="tel:+123" target="_blank" rel="noopener noreferrer">t</a>`,
    `<a href="#top" target="_blank" rel="noopener noreferrer">h</a>`,
    `<a href="/web/content/1" target="_blank" rel="noopener noreferrer">r</a>`,
]);
check("sanitizeHtmlField keeps table attributes", sanitizeHtmlField(`<table><tr><td colspan="2" rowspan="3">c</td></tr></table>`),
    `<table><tr><td colspan="2" rowspan="3">c</td></tr></table>`);
check("sanitizeHtmlField keeps image data uri", sanitizeHtmlField(`<img src="data:image/png;base64,AAAA" alt="pic">`), `<img src="data:image/png;base64,AAAA" alt="pic">`);
check("sanitizeHtmlField self-closing div does not nest", sanitizeHtmlField(`<div/>hi`), `<div>hi</div>`);
check("sanitizeHtmlField closes open tags", sanitizeHtmlField(`<p><strong>bold`), `<p><strong>bold</strong></p>`);
check("sanitizeHtmlField bounds html length", sanitizeHtmlField(`<p>${"a".repeat(40)}</p>`, { ...HTML_FIELD_LIMITS, html: 8 }), "<p>aaaaa</p>");
check("sanitizeHtmlField hostile input", [sanitizeHtmlField(null), sanitizeHtmlField(42), sanitizeHtmlField("")], ["", "", ""]);
check("readFieldOptions height", readFieldOptions({ height: 240 }, "m", new Set(), "r").height, 240);
throws("readFieldOptions height negative", () => readFieldOptions({ height: -1 }, "m", new Set(), "r"), "server");
throws("readFieldOptions height high", () => readFieldOptions({ height: 4097 }, "m", new Set(), "r"), "server");
throws("readFieldOptions height float", () => readFieldOptions({ height: 1.5 }, "m", new Set(), "r"), "server");
const pngOne = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
check("imageFieldSource raw base64 png", imageFieldSource(pngOne), `data:image/png;base64,${pngOne}`);
check("imageFieldSource raw base64 jpeg", imageFieldSource("/9j/4AAQ"), "data:image/jpeg;base64,/9j/4AAQ");
check("imageFieldSource data uri", imageFieldSource("data:IMAGE/PNG;base64,AAAA"), "data:image/png;base64,AAAA");
check("imageFieldSource http url", imageFieldSource("https://example.com/a.png"), "https://example.com/a.png");
check("imageFieldSource same-origin path", imageFieldSource("/web/image/res.partner/6/avatar_128"), "/web/image/res.partner/6/avatar_128");
check("imageFieldSource rejects hostile values", [
    imageFieldSource("javascript:alert(1)"),
    imageFieldSource("//evil.test/a.png"),
    imageFieldSource("data:text/html;base64,AAAA"),
    imageFieldSource("AAAA"),
    imageFieldSource(null),
    imageFieldSource(false),
], ["", "", "", "", "", ""]);
check("imageFieldSource generic base64 fallback", imageFieldSource("AAAAAAAAAAAA"), "data:image/png;base64,AAAAAAAAAAAA");
const imageResource = { model: "product.template", id: 1, field: "image_1920" };
check("imageFieldSource web metadata route", imageFieldSource({ size: 70, checksum: "b2bbe763c7e1828c750d53f78550709a6fea19be" }, imageResource),
    "/web/image/product.template/1/image_1920?unique=b2bbe763c7e1828c750d53f78550709a6fea19be");
check("imageFieldSource metadata content wins", imageFieldSource({ content: pngOne, size: 70, checksum: "abc" }, imageResource), `data:image/png;base64,${pngOne}`);
check("imageFieldSource metadata rejected without route", imageFieldSource({ size: 70, checksum: "abc" }), "");
check("imageFieldSource metadata hostile resource", [
    imageFieldSource({ size: 70, checksum: "abc" }, { model: "../x", id: 1, field: "image_1920" }),
    imageFieldSource({ size: 70, checksum: "abc" }, { model: "product.template", id: 0, field: "image_1920" }),
    imageFieldSource({ size: 70, checksum: "abc" }, { model: "product.template", id: 1, field: "image/1920" }),
    imageFieldSource({ size: 70, checksum: "a/b" }, imageResource),
    imageFieldSource({ size: 70, checksum: "abc", filename: "x" }, imageResource),
], ["", "", "", "", "/web/image/product.template/1/image_1920?unique=abc"]);
check("imageDataFromDataUrl admits image", imageDataFromDataUrl("data:image/png;base64,AAAA"), { mime: "image/png", base64: "AAAA", bytes: 3 });
check("imageDataFromDataUrl strips line breaks", imageDataFromDataUrl("data:image/png;base64,AA\r\nAA"), { mime: "image/png", base64: "AAAA", bytes: 3 });
check("imageDataFromDataUrl rejects bad input", [
    imageDataFromDataUrl("data:text/html;base64,AAAA"),
    imageDataFromDataUrl("data:image/png;base64,AAA"),
    imageDataFromDataUrl("data:image/png;base64,AAAA", 2),
    imageDataFromDataUrl("data:image/png;base64,AAAA", 0),
    imageDataFromDataUrl(null),
], [null, null, null, null, null]);

// ---- view <widget> pure helpers --------------------------------------------------------
const widgetInfo = viewWidgetInfo({
    name: "documentation_link",
    attrs: {
        path: "/applications/general/users.html", label: "Users", icon: "help",
        invisible: "1", "t-if": "x", "bad key": "drop", width: 12, flag: true, skip: null,
    },
    options: { placement: "top", nested: { list: [false, "x", null] }, deep: { a: { b: { c: { d: 1 } } } } },
    className: "o_doc_link d-inline",
});
check("viewWidgetInfo normalized", widgetInfo, {
    name: "documentation_link",
    attrs: { path: "/applications/general/users.html", label: "Users", icon: "help", width: "12", flag: "1" },
    options: { placement: "top", nested: { list: [false, "x", null] }, deep: { a: { b: { c: { d: 1 } } } } },
    className: "o_doc_link d-inline",
});
check("viewWidgetInfo hostile", [
    viewWidgetInfo(null),
    viewWidgetInfo({ name: "bad name!", attrs: [] }),
    viewWidgetInfo({ name: "x".repeat(200) }).name,
    viewWidgetInfo({ name: "w", attrs: { long: "a".repeat(2000) } }).attrs.long.length,
    viewWidgetInfo({ name: "w", options: [1, 2] }).options,
    VIEW_WIDGET_LIMITS.name,
], [
    { name: "", attrs: {}, options: {}, className: "" },
    { name: "", attrs: {}, options: {}, className: "" },
    "",
    1024,
    {},
    128,
]);
check("viewWidgetDependencies builtins", [
    viewWidgetDependencies({ name: "week_days" }).map((d) => d.name),
    viewWidgetDependencies({ name: "calendar_week_days" }),
    viewWidgetDependencies({ name: "account_file_uploader" }),
    viewWidgetDependencies({ name: "signature", attrs: { full_name: "partner_name" } }),
    viewWidgetDependencies({ name: "signature", attrs: { full_name: "bad name" } }),
    viewWidgetDependencies({ name: "web_ribbon" }),
], [
    ["sun", "mon", "tue", "wed", "thu", "fri", "sat"],
    [],
    [],
    [{ name: "partner_name", kind: "char", type: "char", readonly: true }],
    [],
    [],
]);
const widgetDepFields = new Map([
    ["mon", { name: "mon", kind: "boolean", type: "boolean", readonly: true }],
    ["id", { name: "id", kind: "integer", type: "integer", readonly: false }],
    ["partner_name", { name: "partner_name", kind: "char", type: "char", readonly: false }],
]);
check("viewWidgetDependencyFields", [
    viewWidgetDependencyFields({ name: "week_days" }, widgetDepFields),
    viewWidgetDependencyFields({ name: "calendar_week_days" }, widgetDepFields),
    viewWidgetDependencyFields({ name: "signature", attrs: { full_name: "partner_name" } }, widgetDepFields).map((f) => [f.name, f.readonly]),
    viewWidgetDependencyFields({ name: "unknown" }, widgetDepFields),
], [
    [{ name: "mon", kind: "boolean", type: "boolean", readonly: false, invisible: true, forceSave: false }],
    [],
    [["partner_name", true]],
    [],
]);
check("widgetNodeVisible", [
    widgetNodeVisible({ hidden: true }, [], {}),
    widgetNodeVisible({ invisible: doc(nameRef("active")) }, [{ name: "active", kind: "boolean" }], { active: true }),
    widgetNodeVisible({ invisible: doc(nameRef("active")) }, [{ name: "active", kind: "boolean" }], { active: false }),
    widgetNodeVisible({ invisible: { schema: 1, nodes: [{ kind: "broken" }] } }, [], {}),
], [false, false, true, true]);
const widgetEffectiveHidden = effectiveNodes([{ kind: "widget", widget: "x", invisible: doc(nameRef("hide")), readonly: doc(nameRef("hide")), children: [boolNode("a")] }], pageFields, { hide: true, a: false })[0];
const widgetEffectiveShown = effectiveNodes([{ kind: "widget", widget: "x", invisible: doc(nameRef("hide")), readonly: doc(nameRef("hide")), children: [boolNode("a")] }], pageFields, { hide: false, a: false })[0];
check("effectiveNodes widget hidden/readonly", [
    widgetEffectiveHidden.hidden, widgetEffectiveHidden.readonly, widgetEffectiveHidden.children[0].field.invisible,
    widgetEffectiveShown.hidden, widgetEffectiveShown.readonly, widgetEffectiveShown.children[0].field.invisible,
    effectiveNodes([{ kind: "widget", widget: "x", children: [boolNode("a")] }], pageFields, { a: false }, true)[0].hidden,
], [true, true, true, false, false, false, true]);
check("widget layout content", [
    asideContent([{ kind: "widget", widget: "week_days" }]),
    asideContent([{ kind: "widget", widget: "week_days", hidden: true }]),
    titleContent([{ kind: "widget", widget: "notification_alert" }]),
    titleContent([{ kind: "widget", widget: "", hidden: true, children: [{ kind: "text", text: "x" }] }]),
], [true, false, true, false]);
check("documentationLinkUrl", [
    documentationLinkUrl("/applications/general/users.html", "20.0"),
    documentationLinkUrl("/developer/reference/backend/orm.html", "20.0-20261102"),
    documentationLinkUrl("https://www.odoo.com/documentation/20.0/x.html", "20.0"),
    documentationLinkUrl("//evil.test/x.html", "20.0"),
    documentationLinkUrl("javascript:alert(1)", "20.0"),
    documentationLinkUrl("", "20.0"),
    documentationLinkUrl("/ok", "bad version"),
    documentationLinkUrl("/" + "a".repeat(600), "20.0"),
], [
    "https://www.odoo.com/documentation/20.0/applications/general/users.html",
    "https://www.odoo.com/documentation/20.0-20261102/developer/reference/backend/orm.html",
    "https://www.odoo.com/documentation/20.0/x.html",
    "", "", "",
    "https://www.odoo.com/documentation/20.0/ok",
    "",
]);
check("viewWidgetClasses", [
    viewWidgetClassTokens("o_doc_link d-inline bad<script> o_doc_link", 8),
    viewWidgetClassTokens(["a", 1, "a", "b"], 4),
    viewWidgetClassNames({ name: "documentation_link", className: "o_doc_link d-inline" }, ["extra", "o_widget"]),
    viewWidgetClassNames({ name: "bad name", className: "ok" }),
    viewWidgetClassNames(null),
], [
    ["o_doc_link", "d-inline"],
    ["a", "b"],
    "o_widget o_widget_documentation_link o_doc_link d-inline extra",
    "o_widget ok",
    "o_widget",
]);
check("viewWidgetRibbon", [
    viewWidgetRibbon({ name: "web_ribbon", attrs: { title: "Archived", tooltip: "Archived record", bg_color: "text-bg-danger" } }),
    viewWidgetRibbon({ name: "web_ribbon", attrs: {} }),
    viewWidgetRibbon({ name: "web_ribbon", attrs: { text: "Very long ribbon label", bg_color: "bad class" } }),
    viewWidgetRibbon({ name: "web_ribbon", attrs: { title: "Sent", bg_color: "gray_ribbon" } }).classes,
], [
    { text: "Archived", title: "Archived record", classes: "text-bg-danger" },
    { text: "", title: "", classes: "text-bg-success" },
    { text: "Very long ribbon label", title: "", classes: "text-bg-success o_small" },
    "gray_ribbon",
]);
check("parseUploadAttachments", [
    parseUploadAttachments('[{"id":5},{"id":7},{"error":"too big"},{"id":0},{"id":"8"}]'),
    parseUploadAttachments([{ id: 3 }, { error: "denied" }]),
    parseUploadAttachments("not json"),
    parseUploadAttachments('{"id":1}'),
    parseUploadAttachments(null),
    parseUploadAttachments(new Array(70).fill({ id: 1 })).ids.length,
], [
    { ids: [5, 7], errors: ["too big"] },
    { ids: [3], errors: ["denied"] },
    { ids: [], errors: ["Invalid upload response."] },
    { ids: [], errors: [] },
    { ids: [], errors: [] },
    64,
]);

// ---- view edit / read mode decisions --------------------------------------------------
check("falsyContextValue", [
    falsyContextValue(false), falsyContextValue(0), falsyContextValue("false"),
    falsyContextValue(" 0 "), falsyContextValue("False"), falsyContextValue(true),
    falsyContextValue(1), falsyContextValue("edit"), falsyContextValue(""), falsyContextValue(undefined),
], [true, true, true, true, true, false, false, false, false, false]);
check("FORM_EDIT_MODES", FORM_EDIT_MODES, ["read", "edit"]);
check("formEditMode values", [
    formEditMode({}), formEditMode({ edit_mode: "read" }), formEditMode({ edit_mode: "edit" }),
], [undefined, "read", "edit"]);
throws("formEditMode rejects unknown", () => formEditMode({ edit_mode: "view" }), "server");
throws("formEditMode rejects empty", () => formEditMode({ edit_mode: "" }), "server");
throws("formEditMode read locked view", () => formEditMode({ edit_mode: "read" }, { canEdit: false }), "server");
throws("formEditMode read service mode", () => formEditMode({ edit_mode: "read" }, { mode: "service" }), "server");
check("formEditMode edit locked view allowed", formEditMode({ edit_mode: "edit" }, { canEdit: false }), "edit");
check("viewReadonlyForced", [
    viewReadonlyForced({ readonly: true }, {}), viewReadonlyForced({}, { mode: "readonly" }),
    viewReadonlyForced({}, { mode: "read" }), viewReadonlyForced({}, { readonly: true }),
    viewReadonlyForced({}, { readOnly: true }), viewReadonlyForced({ readonly: false }, { mode: "edit" }),
], [true, true, true, true, true, false]);
check("formCanEdit permissions", [
    formCanEdit({}, {}), formCanEdit({ canEdit: false }, {}),
    formCanEdit({}, { context: { edit: false } }), formCanEdit({}, { context: { edit: "0" } }),
    formCanEdit({}, { context: { edit: "false" } }), formCanEdit({}, { context: { edit: 1 } }),
    formCanEdit({ canEdit: false }, { context: { edit: true } }),
    formCanEdit({}, { props: { readonly: true } }), formCanEdit({}, { params: { mode: "read" } }),
], [true, false, false, false, false, true, false, false, false]);
check("formReadFirst", [
    formReadFirst({ editMode: "read" }, {}), formReadFirst({ editMode: "edit" }, {}),
    formReadFirst({ editMode: "read" }, { params: { mode: "edit" } }),
    formReadFirst({ editMode: "read", canEdit: false }, {}),
    formReadFirst({ editMode: "read" }, { context: { edit: false } }),
], [true, false, false, false, false]);
check("formInitialReadonly saved vs new", [
    formInitialReadonly({}, { saved: false }), formInitialReadonly({}, { saved: true }),
    formInitialReadonly({ editMode: "read" }, { saved: false }),
    formInitialReadonly({ editMode: "read" }, { saved: true }),
    formInitialReadonly({ editMode: "read" }, { saved: true, params: { mode: "edit" } }),
    formInitialReadonly({ editMode: "edit" }, { saved: true }),
    formInitialReadonly({ canEdit: false }, { saved: true }),
    formInitialReadonly({ canEdit: false }, { saved: false }),
    formInitialReadonly({}, { saved: true, props: { readonly: true } }),
    formInitialReadonly({}, { saved: false, props: { readonly: true } }),
    formInitialReadonly({}, { saved: false, context: { edit: false } }),
    formInitialReadonly({}, { saved: true, context: { edit: false } }),
], [false, false, false, true, false, false, true, false, true, true, false, true]);
check("formReadonlyAfterSave", [
    formReadonlyAfterSave({ editMode: "read" }, {}), formReadonlyAfterSave({ editMode: "edit" }, {}),
    formReadonlyAfterSave({}, {}), formReadonlyAfterSave({}, { context: { edit: false } }),
    formReadonlyAfterSave({ editMode: "read" }, { params: { mode: "edit" } }),
    formReadonlyAfterSave({}, { props: { readonly: true } }),
], [true, false, false, true, false, true]);
check("formCanSwitchToEdit", [
    formCanSwitchToEdit({}, { recordId: 7 }), formCanSwitchToEdit({}, { recordId: undefined }),
    formCanSwitchToEdit({}, { recordId: 0 }), formCanSwitchToEdit({}, { recordId: 7, context: { edit: false } }),
    formCanSwitchToEdit({ canEdit: false }, { recordId: 7 }),
    formCanSwitchToEdit({ editMode: "read" }, { recordId: 7 }),
    formCanSwitchToEdit({}, { recordId: 7, props: { readonly: true } }),
], [true, false, false, false, false, true, false]);

const failed = checks.filter((entry) => !entry.ok);
console.log(`web forms pure replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exit(1);
