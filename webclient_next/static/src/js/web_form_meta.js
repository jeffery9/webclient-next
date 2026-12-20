/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Odoo 20 form/list metadata -> WebClient Next view description (pure, no @odoo imports).
// Sources (read-only): Odoo 20 native web client view metadata.
// (Field/View/Node shapes, describeViews) and Odoo 20
// odoo/addons/base/models/ir_ui_view.py get_views (arch + fields_get).
// The module only translates the wire shapes: every behavioural decision stays
// in web_forms_pure.js (effectiveField/effectiveNodes, RecordState, options).
import {
    ClientError,
    appDisplay,
    blockDisplay,
    combineFields,
    decodeExpressionAst,
    formEditMode,
    occurrenceFields,
    readFieldOptions,
    viewWidgetDependencyFields,
    viewWidgetInfo,
} from "./web_forms_pure.js";
import { viewActiveActions } from "./web_views_pure.js";
import { readSectionsPanel } from "./web_search_pure.js";

const FIELD_KINDS = new Set([
    "char", "text", "html", "boolean", "integer", "float", "monetary", "date",
    "datetime", "selection", "many2one", "one2many", "many2many", "binary",
    "json", "properties", "properties_definition", "reference", "many2one_reference",
]);
const SUBVIEW_TAGS = new Set(["list", "tree", "kanban", "form", "graph", "calendar"]);
const MAX_RELATED_MODELS = 128;
const MAX_VIEWS = 64;
const MAX_MODEL_FIELDS = 4096;
const MAX_DESCRIPTOR_DEPTH = 6;
const MAX_DESCRIPTOR_NODES = 8192;

const xmlFail = (message) => { throw new ClientError("server", `Invalid view architecture: ${message}`); };

function boundedClone(value, depth = 0, budget = { nodes: 0 }) {
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
    if (typeof value === "string") return value.length > 8192 ? value.slice(0, 8192) : value;
    if (depth >= MAX_DESCRIPTOR_DEPTH || ++budget.nodes > MAX_DESCRIPTOR_NODES) return undefined;
    if (Array.isArray(value)) {
        if (value.length > 1024) return undefined;
        const out = [];
        for (const item of value) {
            const cloned = boundedClone(item, depth + 1, budget);
            if (cloned !== undefined) out.push(cloned);
        }
        return out;
    }
    if (typeof value === "object") {
        const entries = Object.entries(value);
        if (entries.length > 256) return undefined;
        const out = {};
        for (const [key, item] of entries) {
            if (key.length > 128) continue;
            const cloned = boundedClone(item, depth + 1, budget);
            if (cloned !== undefined) out[key] = cloned;
        }
        return out;
    }
    return undefined;
}

function fieldFlags(field) {
    return {
        name: field.name,
        kind: field.kind,
        label: field.label,
        required: Boolean(field.required),
        readonly: Boolean(field.readonly),
        invisible: false,
        forceSave: false,
        selection: field.selection ?? null,
        relation: field.relation ?? null,
        relationField: field.relationField ?? null,
        ...(field.descriptor ? { descriptor: field.descriptor } : {}),
    };
}

/** Normalize Odoo fields_get selection (`[[key, label], ...]`) to WebClient Next pairs. */
export function normalizeSelection(raw) {
    if (raw === null || raw === undefined) return null;
    if (!Array.isArray(raw)) throw new ClientError("server", "Invalid field selection.");
    return raw.map((item) => {
        if (Array.isArray(item) && item.length >= 2) {
            return [String(item[0]), String(item[1] ?? item[0])];
        }
        if (item && typeof item === "object" && "value" in item) {
            return [String(item.value), String(item.label ?? item.value)];
        }
        throw new ClientError("server", "Invalid field selection choice.");
    });
}

const OPTION_TEXT_KEYS = [
    "help", "placeholder", "autocomplete", "icon", "icon_class", "alt", "img_class",
    "accepted_file_extensions", "min_date", "max_date", "min_precision", "max_precision",
    "warn", "type", "text", "mode",
];
const OPTION_FLAG_KEYS = [
    "password", "no_open", "no_create", "no_quick_create", "no_create_edit",
    "no_symbol", "enable_formatting", "hide_trailing_zeros", "field_digits",
    "show_time", "show_seconds", "always_range", "numeric", "create", "can_open",
    "horizontal", "nolabel", "zoom", "reload", "convert_to_webp",
];
const OPTION_INT_KEYS = ["rows", "max_length", "badge_limit", "tag_limit", "search_threshold", "rounding", "zoom_delay", "height"];
const OPTION_LIST_KEYS = ["whitelisted_values", "blacklisted_values", "tone_success", "tone_info", "tone_warning", "tone_danger", "tone_muted"];

/** Build the wire AST document of a plain JSON value (list/object domain). */
function literalExpressionDocument(value) {
    const nodes = [];
    const budget = { nodes: 0 };
    const build = (item, depth = 0) => {
        if (++budget.nodes > 2048 || depth > 32) throw parseError("Literal too large.");
        if (item === null || item === undefined) { nodes.push({ kind: "literal", value: { kind: "none" } }); return nodes.length - 1; }
        if (typeof item === "boolean") { nodes.push({ kind: "literal", value: { kind: "bool", value: item } }); return nodes.length - 1; }
        if (typeof item === "string") {
            if (item.length > 4096) throw parseError("String literal too long.");
            nodes.push({ kind: "literal", value: { kind: "str", value: item } });
            return nodes.length - 1;
        }
        if (typeof item === "number") {
            if (!Number.isFinite(item)) throw parseError("Nonfinite number literal.");
            nodes.push({ kind: "literal", value: Number.isSafeInteger(item)
                ? { kind: "int", value: String(item) }
                : { kind: "float", value: encodeFloatBits(item) } });
            return nodes.length - 1;
        }
        if (Array.isArray(item)) {
            if (item.length > 512) throw parseError("Array literal too large.");
            const items = item.map((entry) => build(entry, depth + 1));
            nodes.push({ kind: "list", items });
            return nodes.length - 1;
        }
        if (typeof item === "object") {
            const entries = Object.entries(item);
            if (entries.length > 256) throw parseError("Object literal too large.");
            const items = entries.map(([key, entry]) => {
                if (key.length > 128) throw parseError("Object key too long.");
                nodes.push({ kind: "literal", value: { kind: "str", value: key } });
                const keyIndex = nodes.length - 1;
                const valueIndex = build(entry, depth + 1);
                return [keyIndex, valueIndex];
            });
            nodes.push({ kind: "dict", items });
            return nodes.length - 1;
        }
        throw parseError("Unsupported literal.");
    };
    try {
        const root = build(value);
        if (root !== nodes.length - 1) return null;
        const document = { schema: 1, nodes };
        decodeExpressionAst(document);
        return document;
    } catch {
        return null;
    }
}

/** Odoo field domain/context metadata is a Python expression or a plain list/dict. */
function optionExpressionDocument(raw) {
    if (typeof raw === "string") return raw.trim() ? parseExpressionDocument(raw) : null;
    if (Array.isArray(raw) || (raw && typeof raw === "object")) return literalExpressionDocument(raw);
    return null;
}

/** Admit field options one key at a time so one unsupported option never hides the rest. */
function admitFieldOptions(raw, model, fields, relation) {
    try { return readFieldOptions(raw, model, fields, relation); } catch { /* validate per key */ }
    const safe = {};
    for (const key of Object.keys(raw)) {
        try {
            readFieldOptions({ [key]: raw[key] }, model, fields, relation);
            safe[key] = raw[key];
        } catch { /* unsupported or invalid option is hidden */ }
    }
    return safe;
}

/** Build WebClient Next Field metadata from an Odoo fields_get payload. */
export function parseFieldMetadata(model, rawFields) {
    const fields = new Map();
    if (!rawFields || typeof rawFields !== "object" || Array.isArray(rawFields)) throw new ClientError("server", "Missing model fields.");
    const entries = Object.entries(rawFields);
    if (entries.length > MAX_MODEL_FIELDS) throw new ClientError("server", "Too many model fields.");
    for (const [name, raw] of entries) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const rawType = typeof raw.type === "string" && raw.type ? raw.type : "char";
        const kind = FIELD_KINDS.has(rawType) ? rawType : "char";
        fields.set(name, fieldFlags({
            name,
            kind,
            label: typeof raw.string === "string" && raw.string ? raw.string : name,
            required: raw.required === true,
            readonly: raw.readonly === true,
            selection: kind === "selection" ? normalizeSelection(raw.selection ?? []) : null,
            relation: typeof raw.relation === "string" ? raw.relation : null,
            relationField: typeof raw.relation_field === "string" ? raw.relation_field : null,
            descriptor: boundedClone(raw) || {},
        }));
    }
    if (!fields.has("id")) {
        fields.set("id", fieldFlags({ name: "id", kind: "integer", label: "ID", readonly: true }));
    }
    for (const [name, field] of fields) {
        const raw = rawFields[name];
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const options = {};
        if (typeof raw.help === "string" && raw.help) {
            options.help = raw.help.length > 4096 ? raw.help.slice(0, 4096) : raw.help;
        }
        if (Array.isArray(raw.digits) && raw.digits.length === 2
            && raw.digits.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 20)
            && raw.digits[1] <= raw.digits[0]) {
            options.digits = [raw.digits[0], raw.digits[1]];
        }
        if (typeof raw.currency_field === "string" && fields.has(raw.currency_field)) {
            options.currency_field = { model, name: raw.currency_field };
        }
        for (const key of ["domain", "context"]) {
            const document = optionExpressionDocument(raw[key]);
            if (document) options[key] = document;
        }
        if (Object.keys(options).length) {
            const admitted = admitFieldOptions(options, model, fields, field.relation);
            if (Object.keys(admitted).length) field.options = admitted;
        }
    }
    return fields;
}

// ---- bounded Python/OWL expression -> WebClient Next expression AST -------------------------
function parseError(message) {
    const error = new Error(message);
    error.expression = true;
    return error;
}

function tokenizeExpression(source) {
    const tokens = [];
    let index = 0;
    const length = source.length;
    while (index < length) {
        const character = source[index];
        if (/\s/.test(character)) { index++; continue; }
        if (character === "#") break;
        if (character === "'" || character === '"') {
            const quote = character;
            let value = "";
            index++;
            let closed = false;
            while (index < length) {
                const current = source[index++];
                if (current === quote) { closed = true; break; }
                if (current === "\\") {
                    if (index >= length) throw parseError("Unterminated escape.");
                    const escape = source[index++];
                    const simple = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', "0": "\0" };
                    if (Object.hasOwn(simple, escape)) value += simple[escape];
                    else if (escape === "x") {
                        const hex = source.slice(index, index + 2);
                        if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw parseError("Invalid hex escape.");
                        value += String.fromCharCode(parseInt(hex, 16));
                        index += 2;
                    } else value += escape;
                    continue;
                }
                if (current === "\n" || current === "\r") throw parseError("Newline in string.");
                value += current;
            }
            if (!closed) throw parseError("Unterminated string.");
            tokens.push({ type: "str", value });
            continue;
        }
        const number = /^(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(index));
        if (number) {
            tokens.push({ type: "number", value: number[0] });
            index += number[0].length;
            continue;
        }
        const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index));
        if (name) {
            tokens.push({ type: "name", value: name[0] });
            index += name[0].length;
            continue;
        }
        const two = source.slice(index, index + 2);
        if (["==", "!=", "<=", ">="].includes(two)) {
            tokens.push({ type: "op", value: two });
            index += 2;
            continue;
        }
        if ("<>()[],.+-{}:".includes(character)) {
            tokens.push({ type: "op", value: character });
            index++;
            continue;
        }
        throw parseError(`Unsupported character ${JSON.stringify(character)}.`);
    }
    return tokens;
}

function encodeFloatBits(value) {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setFloat64(0, value, false);
    return view.getBigUint64(0).toString(16).padStart(16, "0");
}

function intLiteral(text) {
    let value;
    try { value = BigInt(text); } catch { throw parseError("Invalid integer literal."); }
    if (value < -9223372036854775808n || value > 9223372036854775807n) throw parseError("Integer literal out of range.");
    return { kind: "literal", value: { kind: "int", value: value.toString() } };
}

/** Parse an Odoo arch expression into the wire AST document `{ schema: 1, nodes }`. */
function parseExpressionDocument(source) {
    if (typeof source !== "string" || source.length > 8192) return null;
    let tokens;
    try { tokens = tokenizeExpression(source); } catch { return null; }
    if (!tokens.length) return null;
    let position = 0;
    const nodes = [];
    const push = (node) => { nodes.push(node); return nodes.length - 1; };
    const peek = () => tokens[position];
    const literal = (value) => push({ kind: "literal", value });
    const atom = () => {
        const token = peek();
        if (!token) throw parseError("Unexpected end of expression.");
        if (token.type === "str") { position++; return literal({ kind: "str", value: token.value }); }
        if (token.type === "number") {
            position++;
            if (/[.eE]/.test(token.value)) {
                const value = Number(token.value);
                if (!Number.isFinite(value)) throw parseError("Invalid float literal.");
                return literal({ kind: "float", value: encodeFloatBits(value) });
            }
            const index = push(intLiteral(token.value));
            return index;
        }
        if (token.type === "name") {
            position++;
            const lower = token.value.toLowerCase();
            if (lower === "true") return literal({ kind: "bool", value: true });
            if (lower === "false") return literal({ kind: "bool", value: false });
            if (lower === "none") return literal({ kind: "none" });
            if (["and", "or", "not", "in", "is", "if", "else", "lambda"].includes(token.value)) throw parseError("Unexpected keyword.");
            let current = push({ kind: "name", name: token.value });
            for (;;) {
                if (peek() && peek().type === "op" && peek().value === ".") {
                    position++;
                    const attr = peek();
                    if (!attr || attr.type !== "name") throw parseError("Expected attribute name.");
                    position++;
                    current = push({ kind: "attribute", value: current, attr: attr.value });
                    continue;
                }
                if (peek() && peek().type === "op" && peek().value === "(") {
                    const callee = nodes[current];
                    const calleeTarget = callee && callee.kind === "attribute" ? nodes[callee.value] : null;
                    const contextGet = callee && callee.kind === "attribute" && callee.attr === "get"
                        && calleeTarget && calleeTarget.kind === "name" && calleeTarget.name === "context";
                    const builtinCall = callee && callee.kind === "name"
                        && ["bool", "int", "float", "str", "len", "abs", "min", "max"].includes(callee.name);
                    if (!contextGet && !builtinCall) throw parseError("Unsupported call in modifiers.");
                    position++;
                    const args = [];
                    if (peek() && peek().type === "op" && peek().value === ")") {
                        position++;
                    } else {
                        for (;;) {
                            args.push(parseConditional());
                            if (peek() && peek().type === "op" && peek().value === ",") {
                                position++;
                                if (peek() && peek().type === "op" && peek().value === ")") { position++; break; }
                                continue;
                            }
                            if (peek() && peek().type === "op" && peek().value === ")") { position++; break; }
                            throw parseError("Expected comma or closing parenthesis.");
                        }
                    }
                    current = push({ kind: "call", func: current, args, keywords: [] });
                    continue;
                }
                break;
            }
            return current;
        }
        if (token.type === "op" && token.value === "-") {
            position++;
            const inner = peek();
            if (!inner || inner.type !== "number") throw parseError("Expected number after minus.");
            position++;
            if (/[.eE]/.test(inner.value)) {
                const value = -Number(inner.value);
                if (!Number.isFinite(value)) throw parseError("Invalid float literal.");
                return literal({ kind: "float", value: encodeFloatBits(value) });
            }
            return push(intLiteral(`-${inner.value}`));
        }
        if (token.type === "op" && token.value === "[") {
            position++;
            const items = [];
            while (peek() && !(peek().type === "op" && peek().value === "]")) {
                items.push(parseConditional());
                if (peek() && peek().type === "op" && peek().value === ",") { position++; continue; }
                if (!(peek() && peek().type === "op" && peek().value === "]")) throw parseError("Expected comma or bracket.");
            }
            if (!peek()) throw parseError("Unterminated list.");
            position++;
            return push({ kind: "list", items });
        }
        if (token.type === "op" && token.value === "{") {
            position++;
            const items = [];
            while (peek() && !(peek().type === "op" && peek().value === "}")) {
                const key = parseConditional();
                if (!peek() || peek().type !== "op" || peek().value !== ":") throw parseError("Expected colon.");
                position++;
                const value = parseConditional();
                items.push([key, value]);
                if (peek() && peek().type === "op" && peek().value === ",") { position++; continue; }
                if (!(peek() && peek().type === "op" && peek().value === "}")) throw parseError("Expected comma or brace.");
            }
            if (!peek()) throw parseError("Unterminated dict.");
            position++;
            return push({ kind: "dict", items });
        }
        if (token.type === "op" && token.value === "(") {
            position++;
            if (peek() && peek().type === "op" && peek().value === ")") { position++; return push({ kind: "tuple", items: [] }); }
            const items = [parseConditional()];
            let tuple = false;
            while (peek() && peek().type === "op" && peek().value === ",") {
                tuple = true;
                position++;
                if (peek() && peek().type === "op" && peek().value === ")") break;
                items.push(parseConditional());
            }
            if (!peek() || peek().type !== "op" || peek().value !== ")") throw parseError("Unterminated tuple.");
            position++;
            return tuple ? push({ kind: "tuple", items }) : items[0];
        }
        throw parseError("Unexpected token.");
    };
    const comparison = () => {
        const left = atom();
        const ops = [];
        const comparators = [];
        for (;;) {
            const token = peek();
            if (!token) break;
            let op = null;
            if (token.type === "op" && ["==", "!=", "<", "<=", ">", ">="].includes(token.value)) {
                position++;
                op = { "==": "eq", "!=": "not_eq", "<": "lt", "<=": "lt_e", ">": "gt", ">=": "gt_e" }[token.value];
            } else if (token.type === "name" && token.value === "in") {
                position++; op = "in";
            } else if (token.type === "name" && token.value === "not") {
                const next = tokens[position + 1];
                if (next && next.type === "name" && next.value === "in") { position += 2; op = "not_in"; }
                else break;
            } else if (token.type === "name" && token.value === "is") {
                position++;
                if (peek() && peek().type === "name" && peek().value === "not") { position++; op = "is_not"; }
                else op = "is";
            } else break;
            const right = atom();
            ops.push(op);
            comparators.push(right);
        }
        return ops.length ? push({ kind: "compare", left, ops, comparators }) : left;
    };
    const parseNot = () => {
        if (peek() && peek().type === "name" && peek().value === "not") {
            position++;
            return push({ kind: "unary", op: "not", operand: parseNot() });
        }
        return comparison();
    };
    const parseAnd = () => {
        const first = parseNot();
        const values = [first];
        while (peek() && peek().type === "name" && peek().value === "and") { position++; values.push(parseNot()); }
        return values.length === 1 ? first : push({ kind: "bool_op", op: "and", values });
    };
    function parseOr() {
        const first = parseAnd();
        const values = [first];
        while (peek() && peek().type === "name" && peek().value === "or") { position++; values.push(parseAnd()); }
        return values.length === 1 ? first : push({ kind: "bool_op", op: "or", values });
    }
    function parseConditional() {
        const body = parseOr();
        if (peek() && peek().type === "name" && peek().value === "if") {
            position++;
            const test = parseOr();
            if (!(peek() && peek().type === "name" && peek().value === "else")) throw parseError("Expected else.");
            position++;
            const orelse = parseConditional();
            return push({ kind: "if_exp", test, body, orelse });
        }
        return body;
    }
    try {
        const root = parseConditional();
        if (position !== tokens.length) throw parseError("Trailing tokens.");
        if (root !== nodes.length - 1) throw parseError("Invalid expression root.");
        const document = { schema: 1, nodes };
        decodeExpressionAst(document);
        return document;
    } catch {
        return null;
    }
}

/** Parse an Odoo arch modifier expression into the compact AST effectiveField evaluates. */
export function parseExpressionAst(source) {
    const document = parseExpressionDocument(source);
    if (!document) return null;
    try { return decodeExpressionAst(document); }
    catch { return null; }
}

/** Parse an arch `options` Python literal (dict/list/tuple/scalars) without eval. */
export function parsePythonLiteral(source) {
    if (typeof source !== "string") return undefined;
    let tokens;
    try { tokens = tokenizeExpression(source); } catch { return undefined; }
    let position = 0;
    const peek = () => tokens[position];
    const expect = (value) => {
        const token = peek();
        if (!token || token.type !== "op" || token.value !== value) throw parseError("Unexpected token.");
        position++;
    };
    const value = () => {
        const token = peek();
        if (!token) throw parseError("Unexpected end.");
        if (token.type === "str") { position++; return token.value; }
        if (token.type === "number") {
            position++;
            const number = Number(token.value);
            if (!Number.isFinite(number)) throw parseError("Invalid number.");
            return number;
        }
        if (token.type === "name") {
            position++;
            if (token.value === "True" || token.value === "true") return true;
            if (token.value === "False" || token.value === "false") return false;
            if (token.value === "None" || token.value === "null") return null;
            throw parseError("Unknown name.");
        }
        if (token.type === "op" && token.value === "-") {
            position++;
            const next = peek();
            if (!next || next.type !== "number") throw parseError("Expected number.");
            position++;
            return -Number(next.value);
        }
        if (token.type === "op" && token.value === "[") {
            position++;
            const items = [];
            while (peek() && !(peek().type === "op" && peek().value === "]")) {
                items.push(value());
                if (peek() && peek().type === "op" && peek().value === ",") { position++; continue; }
                if (!(peek() && peek().type === "op" && peek().value === "]")) throw parseError("Expected comma.");
            }
            expect("]");
            return items;
        }
        if (token.type === "op" && token.value === "(") {
            position++;
            const items = [];
            while (peek() && !(peek().type === "op" && peek().value === ")")) {
                items.push(value());
                if (peek() && peek().type === "op" && peek().value === ",") { position++; continue; }
                if (!(peek() && peek().type === "op" && peek().value === ")")) throw parseError("Expected comma.");
            }
            expect(")");
            return items;
        }
        if (token.type === "op" && token.value === "{") {
            position++;
            const result = {};
            while (peek() && !(peek().type === "op" && peek().value === "}")) {
                const key = value();
                if (!["string", "number"].includes(typeof key)) throw parseError("Invalid dict key.");
                expect(":");
                result[key] = value();
                if (peek() && peek().type === "op" && peek().value === ",") { position++; continue; }
                if (!(peek() && peek().type === "op" && peek().value === "}")) throw parseError("Expected comma.");
            }
            expect("}");
            return result;
        }
        throw parseError("Unexpected token.");
    };
    try {
        const result = value();
        if (position !== tokens.length) return undefined;
        return result;
    } catch {
        return undefined;
    }
}

// ---- XML arch parser (no DOM dependency so it replays in Node) -------------------------
function decodeEntities(text) {
    return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, body) => {
        if (body === "amp") return "&";
        if (body === "lt") return "<";
        if (body === "gt") return ">";
        if (body === "quot") return '"';
        if (body === "apos") return "'";
        if (body.startsWith("#x")) return String.fromCodePoint(parseInt(body.slice(2), 16));
        if (body.startsWith("#")) return String.fromCodePoint(parseInt(body.slice(1), 10));
        return match;
    });
}

/** Bounded XML element parser for Odoo view architectures. */
export function parseXml(source) {
    if (typeof source !== "string") xmlFail("architecture is not text.");
    if (source.length > 2_000_000) xmlFail("architecture is too large.");
    let index = 0;
    const length = source.length;
    let count = 0;
    const decode = (raw) => decodeEntities(raw);
    const skipUntil = (marker, start) => {
        const at = source.indexOf(marker, start);
        if (at < 0) xmlFail(`unterminated ${marker}.`);
        return at + marker.length;
    };
    const parseAttributes = (raw) => {
        const attrs = {};
        let cursor = 0;
        while (cursor < raw.length) {
            while (cursor < raw.length && /\s/.test(raw[cursor])) cursor++;
            if (cursor >= raw.length) break;
            const nameMatch = /^[^\s=/>]+/.exec(raw.slice(cursor));
            if (!nameMatch) xmlFail("invalid attribute.");
            const name = nameMatch[0];
            cursor += name.length;
            while (cursor < raw.length && /\s/.test(raw[cursor])) cursor++;
            if (raw[cursor] !== "=") xmlFail(`attribute ${name} has no value.`);
            cursor++;
            while (cursor < raw.length && /\s/.test(raw[cursor])) cursor++;
            const quote = raw[cursor];
            if (quote !== '"' && quote !== "'") xmlFail(`attribute ${name} is not quoted.`);
            cursor++;
            const end = raw.indexOf(quote, cursor);
            if (end < 0) xmlFail(`attribute ${name} is unterminated.`);
            if (Object.hasOwn(attrs, name)) xmlFail(`duplicate attribute ${name}.`);
            attrs[name] = decode(raw.slice(cursor, end));
            cursor = end + 1;
        }
        return attrs;
    };
    const parseElement = (depth) => {
        if (depth > 128) xmlFail("nesting limit exceeded.");
        if (++count > 50000) xmlFail("node limit exceeded.");
        if (source[index] !== "<") xmlFail("expected an element.");
        let openEnd = -1;
        let openQuote = "";
        for (let cursor = index + 1; cursor < source.length; cursor++) {
            const character = source[cursor];
            if (openQuote) {
                if (character === openQuote) openQuote = "";
            } else if (character === '"' || character === "'") {
                openQuote = character;
            } else if (character === ">") {
                openEnd = cursor;
                break;
            }
        }
        if (openEnd < 0) xmlFail("unterminated tag.");
        let head = source.slice(index + 1, openEnd);
        index = openEnd + 1;
        const selfClosing = head.endsWith("/");
        if (selfClosing) head = head.slice(0, -1);
        const nameMatch = /^[A-Za-z_][\w:.-]*/.exec(head);
        if (!nameMatch) xmlFail("invalid tag name.");
        const tag = nameMatch[0];
        const attrs = parseAttributes(head.slice(tag.length));
        const element = { tag, attrs, children: [] };
        if (selfClosing) return element;
        for (;;) {
            if (index >= length) xmlFail(`unclosed <${tag}>.`);
            if (source.startsWith("<!--", index)) { index = skipUntil("-->", index + 4); continue; }
            if (source.startsWith("<?", index)) { index = skipUntil("?>", index + 2); continue; }
            if (source.startsWith("<![CDATA[", index)) {
                const end = skipUntil("]]>", index + 9);
                const text = source.slice(index + 9, end - 3);
                if (text) element.children.push({ tag: "#text", text });
                index = end;
                continue;
            }
            if (source[index] === "<" && source[index + 1] === "/") {
                const closeEnd = source.indexOf(">", index);
                if (closeEnd < 0) xmlFail(`unclosed </${tag}>.`);
                const closeName = source.slice(index + 2, closeEnd).trim();
                if (closeName !== tag) xmlFail(`mismatched </${closeName}> for <${tag}>.`);
                index = closeEnd + 1;
                return element;
            }
            if (source[index] === "<") {
                element.children.push(parseElement(depth + 1));
                continue;
            }
            const next = source.indexOf("<", index);
            const end = next < 0 ? length : next;
            const text = decode(source.slice(index, end));
            if (text) element.children.push({ tag: "#text", text });
            index = end;
        }
    };
    // Prologue: XML declaration, doctype, comments.
    for (;;) {
        while (index < length && /\s/.test(source[index])) index++;
        if (source.startsWith("<?", index)) { index = skipUntil("?>", index + 2); continue; }
        if (source.startsWith("<!--", index)) { index = skipUntil("-->", index + 4); continue; }
        if (source.startsWith("<!DOCTYPE", index)) { index = skipUntil(">", index + 9); continue; }
        break;
    }
    if (index >= length || source[index] !== "<") xmlFail("missing root element.");
    const root = parseElement(0);
    for (;;) {
        while (index < length && /\s/.test(source[index])) index++;
        if (source.startsWith("<!--", index)) { index = skipUntil("-->", index + 4); continue; }
        if (source.startsWith("<?", index)) { index = skipUntil("?>", index + 2); continue; }
        break;
    }
    if (index < length) xmlFail("trailing content after root element.");
    return root;
}

function textContent(element) {
    let text = "";
    for (const child of element.children ?? []) {
        if (child.tag === "#text") text += child.text;
        else text += textContent(child);
    }
    return text;
}

const boolAttr = (value) => value === true || value === 1 || value === "1" || value === "true" || value === "True";

function utf8Length(value) {
    let bytes = 0;
    for (const char of value) {
        const code = char.codePointAt(0);
        bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
    }
    return bytes;
}

function panelObject(raw, label) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new ClientError("server", `Invalid ${label}.`);
    return raw;
}

function panelClosed(raw, keys, label) {
    for (const key of Object.keys(raw)) if (!keys.includes(key)) throw new ClientError("unsupported", `Unknown ${label} member: ${key}.`);
    for (const key of keys) if (!Object.hasOwn(raw, key)) throw new ClientError("server", `Missing ${label} member: ${key}.`);
}

function panelText(raw, label) {
    if (typeof raw !== "string") throw new ClientError("server", `Invalid ${label}.`);
    return raw;
}

function panelFlag(raw, label) {
    if (typeof raw !== "boolean") throw new ClientError("server", `Invalid ${label}.`);
    return raw;
}

/** list-tabs.ts validateSelectionTabField: the single-selection search panel subset. */
function validateSelectionTabField(field) {
    if (field.kind !== "selection" || !Array.isArray(field.selection) || field.selection.length < 1 || field.selection.length > 32) {
        throw new ClientError("validation", "List tabs require 1–32 declared selection choices.");
    }
    const keys = new Set();
    for (const [key, label] of field.selection) {
        if (!key.trim() || !label.trim() || utf8Length(key) > 256 || utf8Length(label) > 256 || keys.has(key)) {
            throw new ClientError("validation", "List tab choices require distinct nonempty keys and nonempty labels of at most 256 bytes.");
        }
        keys.add(key);
    }
}

/**
 * Admit a view-document `search_panel` (metadata.ts): sections (typed v1), selection
 * (single declared selection field) or unsupported (message only).
 */
export function parseSearchPanel(raw, model, fields, viewType = "list") {
    const map = fields instanceof Map ? fields : new Map(Object.entries(fields || {}));
    const panel = panelObject(raw, "search panel");
    if (panel["kind"] === "sections") {
        const admitted = readSectionsPanel(panel, model, map, decodeExpressionAst);
        if (viewType === "list" && !admitted.viewTypes.includes("list")) throw new ClientError("server", "Search panel does not apply to this view.");
        return admitted;
    }
    if (panel["kind"] === "unsupported") {
        panelClosed(panel, ["kind", "message"], "search panel");
        const message = panelText(panel["message"], "search panel message");
        if (!message.trim() || message.length > 4096) throw new ClientError("server", "Invalid search panel message.");
        return { kind: "unsupported", message };
    }
    if (panel["kind"] === "selection") {
        panelClosed(panel, ["kind", "field", "label", "enable_counters", "expand", "default_value", "notice"], "search panel");
        const reference = panelObject(panel["field"], "search panel field");
        panelClosed(reference, ["model", "name"], "search panel field");
        const name = panelText(reference["name"], "search panel field name");
        const field = map.get(name);
        if (!field || reference["model"] !== model) throw new ClientError("server", `Unknown search panel field: ${name}.`);
        validateSelectionTabField(field);
        const label = panelText(panel["label"], "search panel label");
        if (!label.trim() || utf8Length(label) > 256) throw new ClientError("server", "Invalid search panel label.");
        const defaultValue = panel["default_value"] === null ? null : panelText(panel["default_value"], "search panel default");
        if (defaultValue !== null && !field.selection.some(([key]) => key === defaultValue)) {
            throw new ClientError("server", "Invalid search panel default selection.");
        }
        const notice = panel["notice"] === null ? null : panelText(panel["notice"], "search panel notice");
        if (notice !== null && (!notice.trim() || notice.length > 4096)) throw new ClientError("server", "Invalid search panel notice.");
        return {
            kind: "selection", field, label,
            enableCounters: panelFlag(panel["enable_counters"], "search panel counters"),
            expand: panelFlag(panel["expand"], "search panel expand"),
            defaultValue, notice,
        };
    }
    throw new ClientError("unsupported", "Unknown search panel presentation.");
}

/** Odoo `<search><searchpanel/></search>` arch -> admitted WebClient Next sections panel (null when absent). */
export function searchPanelFromArch(arch, model, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const root = parseXml(arch);
    if (root.tag !== "search") throw new ClientError("server", `The ${model} search view architecture is not a <search>.`);
    const searchpanel = (root.children ?? []).find((child) => child.tag === "searchpanel");
    if (!searchpanel) return null;
    const attrs = searchpanel.attrs;
    const archBool = (value, label) => {
        if (value === true || value === "1" || value === "true" || value === "True") return true;
        if (value === false || value === "0" || value === "false" || value === "False" || value === "") return false;
        throw new ClientError("server", `Invalid search panel ${label}.`);
    };
    const viewTypes = Array.isArray(options.viewTypes)
        ? [...options.viewTypes]
        : attrs.view_types ? attrs.view_types.split(",").map((key) => key.trim()).filter(Boolean)
        : ["list", "kanban", "hierarchy", "pivot", "graph"];
    const fieldElements = (searchpanel.children ?? []).filter((child) => child.tag === "field");
    const sections = fieldElements.map((element, index) => {
        const fieldAttrs = element.attrs;
        const name = fieldAttrs.name;
        if (typeof name !== "string" || !fields.has(name)) throw new ClientError("server", `Unknown search panel field: ${name ?? ""}.`);
        const base = fields.get(name);
        const select = fieldAttrs.select === undefined ? "one" : fieldAttrs.select;
        if (select !== "one" && select !== "multi") throw new ClientError("server", "Invalid search panel selection mode.");
        const kind = select === "multi" ? "filter" : "category";
        const label = fieldAttrs.string !== undefined ? fieldAttrs.string : base.label;
        if (typeof label !== "string" || !label.trim() || utf8Length(label) > 256) throw new ClientError("server", "Invalid search panel label.");
        const rawLimit = fieldAttrs.limit === undefined ? "" : String(fieldAttrs.limit).trim();
        const limit = rawLimit === "" ? 200 : rawLimit.toLowerCase() === "false" ? 0 : Number(rawLimit);
        if (!Number.isSafeInteger(limit) || limit < 0) throw new ClientError("server", "Invalid search panel display limit.");
        const common = {
            id: index + 1,
            field: { model, name },
            label,
            icon: fieldAttrs.icon ? fieldAttrs.icon : null,
            enable_counters: fieldAttrs.enable_counters === undefined ? false : archBool(fieldAttrs.enable_counters, "counters"),
            expand: fieldAttrs.expand === undefined ? false : archBool(fieldAttrs.expand, "expand"),
            limit,
            default_values: [],
        };
        if (kind === "category") {
            return { kind, ...common, hierarchize: fieldAttrs.hierarchize === undefined ? true : archBool(fieldAttrs.hierarchize, "hierarchize") };
        }
        let ast = null;
        if (fieldAttrs.domain !== undefined && String(fieldAttrs.domain).trim() !== "") {
            ast = parseExpressionDocument(fieldAttrs.domain);
            if (!ast) throw new ClientError("server", "Invalid search panel domain.");
        }
        const groupBy = fieldAttrs.groupby ? { model: base.relation || "", name: fieldAttrs.groupby } : null;
        return {
            kind, ...common,
            domain: ast ? { model: base.relation || "", ast } : null,
            group_by: groupBy,
        };
    });
    const notice = attrs.notice ? attrs.notice : null;
    const wire = { kind: "sections", version: 1, view_types: viewTypes, sections, notice };
    const viewType = options.viewType ?? (viewTypes.includes("list") ? "list" : viewTypes[0]);
    return parseSearchPanel(wire, model, fields, viewType);
}

const SUPPORTED_OPTION_KEYS = new Set([
    ...OPTION_TEXT_KEYS, ...OPTION_FLAG_KEYS, ...OPTION_INT_KEYS, ...OPTION_LIST_KEYS,
]);

/** Extract field options from arch attributes, the `options` literal and field metadata. */
export function parseArchOptions(attrs, rawField, model, fields) {
    const raw = {};
    if (attrs.options) {
        const parsed = parsePythonLiteral(attrs.options);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            for (const [key, value] of Object.entries(parsed)) {
                if (SUPPORTED_OPTION_KEYS.has(key)) raw[key] = value;
            }
        }
    }
    for (const key of ["placeholder", "autocomplete", "help", "text", "alt", "icon"]) {
        if (attrs[key] !== undefined && typeof attrs[key] === "string") raw[key] = attrs[key];
    }
    for (const key of ["domain", "context"]) {
        if (attrs[key] !== undefined && typeof attrs[key] === "string" && attrs[key].trim()) {
            const document = parseExpressionDocument(attrs[key]);
            if (document) raw[key] = document;
        }
    }
    for (const key of ["nolabel", "no_open", "no_create", "no_quick_create", "no_create_edit", "password", "show_time", "show_seconds"]) {
        if (attrs[key] !== undefined) raw[key] = boolAttr(attrs[key]);
    }
    for (const key of ["rows", "max_length", "badge_limit", "tag_limit", "rounding"]) {
        if (attrs[key] !== undefined && /^\d+$/.test(String(attrs[key]))) raw[key] = Number(attrs[key]);
    }
    if (rawField && typeof rawField.help === "string" && rawField.help && raw.help === undefined) {
        raw.help = rawField.help.length > 4096 ? rawField.help.slice(0, 4096) : rawField.help;
    }
    if (rawField && Array.isArray(rawField.digits) && rawField.digits.length === 2
        && rawField.digits.every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 20)
        && rawField.digits[1] <= rawField.digits[0] && raw.digits === undefined) {
        raw.digits = [rawField.digits[0], rawField.digits[1]];
    }
    if (rawField && typeof rawField.currency_field === "string" && fields?.has(rawField.currency_field) && raw.currency_field === undefined) {
        raw.currency_field = { model, name: rawField.currency_field };
    }
    if (typeof raw.placeholder_field === "string" && fields?.has(raw.placeholder_field)) {
        raw.placeholder_field = { model, name: raw.placeholder_field };
    }
    if (!Object.keys(raw).length) return {};
    try {
        return readFieldOptions(raw, model, fields ?? new Map(), rawField?.relation ?? null);
    } catch {
        const fallback = {};
        for (const key of ["help", "placeholder", "nolabel", "no_open", "no_create"]) {
            if (raw[key] !== undefined) fallback[key] = raw[key];
        }
        try { return readFieldOptions(fallback, model, fields ?? new Map(), rawField?.relation ?? null); }
        catch { return {}; }
    }
}

function dependencyFields(document, fields, into) {
    if (!document || !Array.isArray(document.nodes)) return;
    for (const node of document.nodes) {
        if (node && node.kind === "name" && fields.has(node.name) && !into.has(node.name)) {
            into.set(node.name, { ...fields.get(node.name), readonly: true, invisible: true, forceSave: false });
        }
    }
}

function parseDecorations(attrs, ctx) {
    const decorations = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (!key.startsWith("decoration-")) continue;
        const name = key.slice("decoration-".length);
        const document = parseExpressionAst(value);
        if (document) {
            decorations[name] = document;
            dependencyFields(document, ctx.fields, ctx.dependencies);
        } else ctx.warnings.push(`Unsupported ${key} expression on ${ctx.model}.`);
    }
    return decorations;
}

function computeViewMode(attrs, views, mobile) {
    const raw = attrs.mode;
    if (raw) {
        if (raw.split(",").length !== 1) return mobile ? "kanban" : "list";
        return raw.trim();
    }
    const hasList = Boolean(views.list), hasKanban = Boolean(views.kanban);
    if (hasList && !hasKanban) return "list";
    if (!hasList && hasKanban) return "kanban";
    if (hasList && hasKanban) return mobile ? "kanban" : "list";
    return undefined;
}

function boundedAttrs(source) {
    const attrs = {};
    for (const [key, value] of Object.entries(source || {})) {
        if (key.length <= 64 && typeof value === "string" && value.length <= 4096) attrs[key] = value;
    }
    return attrs;
}

function parseViewRootAttrs(element) {
    return boundedAttrs(element.attrs);
}

function buildFieldNode(element, ctx, labelOverride) {
    const attrs = element.attrs;
    const name = attrs.name;
    const base = name ? ctx.fields.get(name) : undefined;
    if (!base) {
        ctx.warnings.push(`Field ${name || "?"} is not in the model metadata and was skipped.`);
        return null;
    }
    const rawField = ctx.rawFields?.[name];
    const metadataOptions = base.options || {};
    const options = { ...metadataOptions, ...parseArchOptions(attrs, rawField, ctx.model, ctx.fields) };
    optionDependencyFields(options, ctx.fields, ctx.dependencies);
    const widget = attrs.widget || base.kind;
    const modifiers = {};
    for (const key of ["readonly", "required", "invisible"]) {
        if (attrs[key] === undefined) continue;
        const document = parseExpressionAst(attrs[key]);
        if (document) modifiers[key] = document;
        else ctx.warnings.push(`Unsupported ${key} expression on ${name}: ${attrs[key]}`);
    }
    const rawLabel = attrs.string || labelOverride || base.label;
    const label = rawLabel;
    const explicitNolabel = attrs.nolabel !== undefined && boolAttr(attrs.nolabel);
    const hideLabel = Boolean(ctx.hideLabels) || (explicitNolabel && !labelOverride) || (options.nolabel === true && !labelOverride);
    const decorations = parseDecorations(attrs, ctx);
    const onChangeAttr = attrs.on_change !== undefined ? attrs.on_change : attrs.onChange;
    const field = {
        ...base,
        label,
        widget,
        options,
        // Native field descriptors (e.g. account sectionAndNoteFieldOne2Many.extractProps)
        // read arch attributes from `staticInfo.attrs`; carry a bounded copy so
        // module component bodies can run unchanged.
        attrs: boundedAttrs(attrs),
        ...(attrs.class ? { className: attrs.class } : {}),
        nolabel: hideLabel,
        required: attrs.required !== undefined && boolAttr(attrs.required) ? true : base.required,
        readonly: base.readonly || (attrs.readonly !== undefined && boolAttr(attrs.readonly)),
        invisible: Boolean(base.invisible) || (attrs.invisible !== undefined && boolAttr(attrs.invisible)),
        forceSave: attrs.force_save !== undefined ? boolAttr(attrs.force_save) : false,
        ...(Object.keys(modifiers).length ? { modifiers } : {}),
        ...(Object.keys(decorations).length ? { decorations } : {}),
        ...(onChangeAttr !== undefined ? { onChange: boolAttr(onChangeAttr) } : {}),
        ...(attrs.statusbar_visible ? { statusbarVisible: attrs.statusbar_visible.split(",").map((s) => s.trim()).filter(Boolean) } : {}),
    };
    if (base.kind === "one2many" || base.kind === "many2many" || base.kind === "many2one" || base.kind === "many2one_reference" || base.kind === "reference") {
        const embeddedViews = {};
        const comodelFields = base.relation
            ? (base.relation === ctx.model ? ctx.fields : ctx.relatedModels?.get(base.relation))
            : null;
        const mobile = Boolean(ctx.options?.mobile);
        if (comodelFields && Array.isArray(element.children)) {
            for (const child of element.children) {
                if (!child || child.tag === "#text" || !SUBVIEW_TAGS.has(child.tag)) continue;
                const type = child.tag === "tree" ? "list" : child.tag;
                if (embeddedViews[type]) continue;
                const built = buildEmbeddedView(base.relation, type, child, comodelFields, ctx);
                if (built) embeddedViews[type] = built;
            }
        }
        if (Object.keys(embeddedViews).length) {
            if ((base.kind === "many2one" || base.kind === "many2one_reference" || base.kind === "reference") && embeddedViews.form) {
                embeddedViews.default = embeddedViews.form;
            }
            field.views = embeddedViews;
            field.relatedFields = comodelFields;
            if (base.kind === "one2many" || base.kind === "many2many") {
                const mode = computeViewMode(attrs, embeddedViews, mobile);
                if (mode) field.viewMode = mode;
                if (embeddedViews.list) {
                    if (embeddedViews.list.limit !== undefined) field.limit = embeddedViews.list.limit;
                    if (embeddedViews.list.defaultOrder) field.defaultOrder = embeddedViews.list.defaultOrder;
                }
                if (base.kind === "one2many" && (embeddedViews.list || embeddedViews.form)) {
                    const formView = embeddedViews.form;
                    const inverse = (candidate) => candidate.name === field.relationField;
                    const listSource = embeddedViews.list?.columns ?? embeddedViews.list?.fields ?? formView?.fields ?? [];
                    field.subview = {
                        model: base.relation,
                        list: listSource.filter((candidate) => !inverse(candidate)),
                        form: formView?.mode === "record" ? formView : undefined,
                        fields: comodelFields,
                        views: embeddedViews,
                    };
                }
            }
        } else if (base.kind === "one2many" || base.kind === "many2many") {
            const mode = computeViewMode(attrs, {}, mobile);
            field.viewMode = mode ?? "list";
            if (attrs.mode && attrs.mode.split(",").length === 1) field.viewMode = attrs.mode.trim();
        }
    }
    const node = {
        kind: "field",
        key: ctx.nextKey(),
        field,
        widget,
        label: field.label,
        nolabel: field.nolabel,
        ...(field.viewMode ? { viewMode: field.viewMode } : {}),
    };
    for (const document of Object.values(modifiers)) dependencyFields(document, ctx.fields, ctx.dependencies);
    return node;
}

function buildButtonNode(element, ctx, stat) {
    const attrs = element.attrs;
    const invisible = attrs.invisible !== undefined ? parseExpressionAst(attrs.invisible) : null;
    if (attrs.invisible !== undefined && !invisible) ctx.warnings.push(`Unsupported invisible expression on button ${attrs.name || ""}.`);
    if (invisible) dependencyFields(invisible, ctx.fields, ctx.dependencies);
    return {
        kind: "button",
        key: ctx.nextKey(),
        name: attrs.name || "",
        buttonType: attrs.type || "object",
        special: attrs.special || "",
        close: archBoolean(attrs, "close", false),
        context: attrs.context || null,
        label: attrs.string || attrs.title || (attrs.special === "cancel" ? "" : attrs.name || ""),
        className: attrs.class || "",
        confirm: attrs.confirm || null,
        stat: Boolean(stat),
        invisible,
        children: [],
    };
}

function parseNodeCondition(source, ctx) {
    if (source === undefined || source === null) return null;
    const document = parseExpressionAst(String(source));
    if (!document) {
        ctx.warnings.push(`Unsupported condition expression: ${source}`);
        return null;
    }
    dependencyFields(document, ctx.fields, ctx.dependencies);
    return document;
}

function parseWidgetOptions(attrs, ctx) {
    if (attrs.options === undefined || attrs.options === null || String(attrs.options).trim() === "") return {};
    const parsed = parsePythonLiteral(String(attrs.options));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    ctx.warnings.push(`Unsupported widget options: ${String(attrs.options).slice(0, 80)}`);
    return {};
}

/** Add the static field dependencies a view widget declares (hidden, readable fields). */
function addWidgetDependencies(info, ctx) {
    let fields = [];
    try { fields = viewWidgetDependencyFields(info, ctx.fields); } catch { fields = []; }
    for (const field of fields) {
        if (!field || typeof field.name !== "string" || !ctx.fields.has(field.name)) continue;
        if (ctx.dependencies.has(field.name)) continue;
        ctx.dependencies.set(field.name, { ...ctx.fields.get(field.name), readonly: field.readonly === true, invisible: true, forceSave: false });
    }
}

/** Bounded descriptor of one `<widget name="..."/>` arch node, or null when unnamed/invalid. */
function widgetInfoFromElement(element, ctx) {
    const attrs = element.attrs || {};
    const info = viewWidgetInfo({
        name: attrs.name,
        attrs,
        options: parseWidgetOptions(attrs, ctx),
        className: attrs.class || "",
    });
    if (!info.name) {
        ctx.warnings.push(`Widget ${String(attrs.name || "?")} has an invalid name and was skipped.`);
        return null;
    }
    addWidgetDependencies(info, ctx);
    return info;
}

function wrapNodes(nodes, ctx) {
    if (!Array.isArray(nodes) || !nodes.length) return null;
    return nodes.length === 1 ? nodes[0] : { kind: "container", key: ctx.nextKey(), tag: "div", className: "", style: "", role: "", inline: false, children: nodes };
}

function buildNodes(parent, ctx, inheritedOverrides) {
    const overrides = new Map(inheritedOverrides || []);
    for (const child of parent.children ?? []) {
        if (child.tag === "label" && child.attrs.for && !overrides.has(child.attrs.for)) {
            const text = child.attrs.string || textContent(child).trim();
            if (text) overrides.set(child.attrs.for, text);
        }
    }
    const result = [];
    let pendingSwitch = null;
    const closeSwitch = () => { pendingSwitch = null; };
    for (const child of parent.children ?? []) {
        if (child.tag === "#text") {
            closeSwitch();
            const text = child.text.trim();
            if (text) result.push({ kind: "text", key: ctx.nextKey(), text });
            continue;
        }
        const attrs = child.attrs || {};
        if (attrs["t-if"] !== undefined) {
            pendingSwitch = { kind: "switch", key: ctx.nextKey(), branches: [] };
            result.push(pendingSwitch);
            const condition = parseNodeCondition(attrs["t-if"], ctx);
            const converted = convertElement(child, ctx, overrides);
            pendingSwitch.branches.push({ condition: condition || { schema: 1, nodes: [{ kind: "literal", value: { kind: "bool", value: false } }] }, node: wrapNodes(converted, ctx) });
            continue;
        }
        if (attrs["t-elif"] !== undefined && pendingSwitch) {
            const condition = parseNodeCondition(attrs["t-elif"], ctx);
            const converted = convertElement(child, ctx, overrides);
            pendingSwitch.branches.push({ condition, node: wrapNodes(converted, ctx) });
            continue;
        }
        if (attrs["t-else"] !== undefined && pendingSwitch) {
            const converted = convertElement(child, ctx, overrides);
            pendingSwitch.branches.push({ condition: null, node: wrapNodes(converted, ctx) });
            closeSwitch();
            continue;
        }
        closeSwitch();
        const converted = convertElement(child, ctx, overrides);
        if (Array.isArray(converted)) result.push(...converted);
        else if (converted) result.push(converted);
    }
    return result;
}

function convertElement(element, ctx, overrides) {
    const attrs = element.attrs;
    const tag = element.tag;
    if (tag === "label") return [];
    if (tag === "field") {
        const node = buildFieldNode(element, ctx, overrides.get(attrs.name));
        return node ? [node] : [];
    }
    if (tag === "group") {
        const rawColumns = attrs.col || attrs.columns || attrs.cols || "2";
        let columns = Number(rawColumns);
        if (!Number.isSafeInteger(columns) || columns < 2 || columns > 12 || columns % 2 !== 0) columns = 2;
        let colspan = attrs.colspan !== undefined ? Number(attrs.colspan) : columns;
        if (!Number.isSafeInteger(colspan) || colspan < 2 || colspan > 12 || colspan % 2 !== 0) colspan = columns;
        return {
            kind: "group",
            key: ctx.nextKey(),
            label: attrs.string || "",
            columns,
            colspan,
            className: attrs.class || "",
            style: attrs.style || "",
            invisible: parseNodeCondition(attrs.invisible, ctx),
            children: buildNodes(element, ctx),
        };
    }
    if (tag === "setting") {
        const first = (element.children ?? []).find((child) => child && child.tag !== "#text");
        const firstIsField = Boolean(first && first.tag === "field");
        const children = buildNodes(element, ctx);
        const fieldNode = firstIsField
            ? children.find((node) => node.kind === "field" && node.field.name === first.attrs.name) || null
            : null;
        const label = attrs.string || (firstIsField ? first.attrs.string || (fieldNode ? fieldNode.field.label : "") : "");
        const firstNolabel = Boolean(first && first.attrs.nolabel !== undefined && boolAttr(first.attrs.nolabel));
        if (fieldNode) {
            fieldNode.field.nolabel = true;
            fieldNode.nolabel = true;
        }
        return {
            kind: "setting",
            key: ctx.nextKey(),
            id: attrs.id || "",
            label,
            help: attrs.help || "",
            documentation: attrs.documentation || "",
            title: attrs.title || "",
            fieldKey: fieldNode ? fieldNode.key : "",
            booleanField: Boolean(fieldNode && fieldNode.field.kind === "boolean"),
            showLabel: !firstNolabel && Boolean(label),
            invisible: parseNodeCondition(attrs.invisible, ctx),
            children,
        };
    }
    if (tag === "app") {
        const app = appDisplay(attrs);
        if (app.hidden) return [];
        return {
            kind: "app",
            key: ctx.nextKey(),
            name: app.name,
            label: app.label,
            logo: app.logo,
            invisible: parseNodeCondition(attrs.invisible, ctx),
            children: buildNodes(element, ctx),
        };
    }
    if (tag === "block") {
        const block = blockDisplay(attrs);
        return {
            kind: "block",
            key: ctx.nextKey(),
            name: block.name,
            label: block.title,
            invisible: parseNodeCondition(attrs.invisible, ctx),
            children: buildNodes(element, ctx),
        };
    }
    if (tag === "notebook") {
        const pages = [];
        for (const child of element.children) {
            if (child.tag !== "page") continue;
            let invisible = null;
            if (child.attrs.invisible !== undefined) {
                invisible = parseExpressionAst(child.attrs.invisible);
                if (!invisible) ctx.warnings.push(`Unsupported invisible expression on page ${child.attrs.string || ""}.`);
                else dependencyFields(invisible, ctx.fields, ctx.dependencies);
            }
            const name = child.attrs.name || `page_${pages.length + 1}`;
            pages.push({
                kind: "page",
                key: ctx.nextKey(),
                name,
                label: child.attrs.string || name,
                invisible,
                children: buildNodes(child, ctx),
            });
        }
        return { kind: "notebook", key: ctx.nextKey(), children: pages };
    }
    if (tag === "separator") {
        return { kind: "separator", key: ctx.nextKey(), label: attrs.string || "" };
    }
    if (tag === "header" || tag === "footer" || tag === "sheet") {
        return { kind: tag, key: ctx.nextKey(), invisible: parseNodeCondition(attrs.invisible, ctx), children: buildNodes(element, ctx) };
    }
    if (tag === "button") {
        const node = buildButtonNode(element, ctx, ctx.statDepth > 0);
        if (element.children && element.children.length) node.children = buildNodes(element, ctx);
        return node;
    }
    if (tag === "h1" || tag === "h2") {
        ctx.hideLabels = (ctx.hideLabels || 0) + 1;
        const children = buildNodes(element, ctx);
        ctx.hideLabels -= 1;
        return { kind: "heading", key: ctx.nextKey(), level: tag === "h1" ? 1 : 2, children };
    }
    if (tag === "widget") {
        const invisible = parseNodeCondition(attrs.invisible, ctx);
        if (attrs.name === "web_ribbon") {
            return {
                kind: "ribbon",
                key: ctx.nextKey(),
                text: attrs.text || attrs.title || "",
                title: attrs.title || "",
                background: attrs.bg_color || "",
                tooltip: attrs.tooltip || attrs.title || "",
                invisible,
                children: [],
            };
        }
        const widgetInfo = widgetInfoFromElement(element, ctx);
        if (!widgetInfo) return [];
        const readonly = parseNodeCondition(attrs.readonly, ctx);
        ctx.hideLabels = (ctx.hideLabels || 0) + 1;
        const children = buildNodes(element, ctx);
        ctx.hideLabels -= 1;
        return {
            kind: "widget",
            key: ctx.nextKey(),
            widget: widgetInfo.name,
            widgetInfo,
            label: attrs.string || widgetInfo.name,
            invisible,
            ...(readonly ? { readonly } : {}),
            children,
        };
    }
    if (tag === "chatter" || (attrs.class || "").split(/\s+/).includes("oe_chatter")) {
        return {
            kind: "chatter",
            key: ctx.nextKey(),
            reloadOnPost: archBoolean(attrs, "reload_on_post"),
            reloadOnActivity: archBoolean(attrs, "reload_on_activity"),
            reloadOnFollower: archBoolean(attrs, "reload_on_follower"),
            reloadOnAttachment: archBoolean(attrs, "reload_on_attachment"),
            openAttachments: archBoolean(attrs, "open_attachments"),
        };
    }
    if (tag === "div" || tag === "span" || tag === "section" || tag === "main" || tag === "aside" || tag === "center" || tag === "p") {
        const classes = (attrs.class || "").split(/\s+/);
        if (attrs.name === "button_box" || classes.includes("oe_button_box")) {
            ctx.statDepth += 1;
            const node = { kind: "button_box", key: ctx.nextKey(), invisible: parseNodeCondition(attrs.invisible, ctx), children: buildNodes(element, ctx) };
            ctx.statDepth -= 1;
            return node;
        }
        if (attrs.name === "title" || classes.includes("oe_title")) {
            ctx.hideLabels = (ctx.hideLabels || 0) + 1;
            const children = buildNodes(element, ctx);
            ctx.hideLabels -= 1;
            return { kind: "title", key: ctx.nextKey(), invisible: parseNodeCondition(attrs.invisible, ctx), children };
        }
        if (tag === "aside") return { kind: "aside", key: ctx.nextKey(), invisible: parseNodeCondition(attrs.invisible, ctx), children: buildNodes(element, ctx) };
        return containerNode(element, ctx, tag === "span" || tag === "p", overrides);
    }
    if (tag === "form") {
        return buildNodes(element, ctx);
    }
    if (INLINE_TAGS.has(tag)) return containerNode(element, ctx, true, overrides);
    if (BLOCK_TAGS.has(tag)) return containerNode(element, ctx, false, overrides);
    // Unknown wrapper tags keep their children visible instead of dropping fields.
    return buildNodes(element, ctx);
}

const INLINE_TAGS = new Set(["a", "b", "bold", "strong", "em", "i", "u", "small", "code", "mark", "sub", "sup"]);
const BLOCK_TAGS = new Set(["article", "header", "footer", "ul", "ol", "li", "dl", "dt", "dd", "pre", "blockquote", "table", "thead", "tbody", "tr", "td", "th", "fieldset", "figure", "figcaption", "nav"]);

function containerNode(element, ctx, inline, overrides) {
    const attrs = element.attrs || {};
    const invisible = parseNodeCondition(attrs.invisible, ctx);
    return {
        kind: "container",
        key: ctx.nextKey(),
        tag: element.tag,
        className: attrs.class || "",
        style: attrs.style || "",
        role: attrs.role || "",
        href: attrs.href || "",
        icon: attrs["data-icon"] || "",
        title: attrs.title || "",
        inline: Boolean(inline),
        invisible,
        children: buildNodes(element, ctx, overrides),
    };
}

function createContext(model, fields, rawFields, statDepth = 0, relatedModels = null, options = {}) {
    let counter = 0;
    const ctx = {
        model, fields, rawFields, warnings: options.warnings ?? [], dependencies: new Map(), statDepth,
        relatedModels, options,
        nextKey() { return `n${++counter}`; },
    };
    return ctx;
}

function withDependencies(ctx) {
    const extra = [];
    for (const [name, field] of ctx.dependencies) {
        if (!field) continue;
        extra.push({ ...ctx.fields.get(name), ...field });
    }
    return extra;
}

function optionDependencyFields(options, fields, dependencies) {
    for (const key of ["domain", "context"]) {
        if (options[key]) dependencyFields(options[key], fields, dependencies);
    }
    for (const key of ["placeholder_field", "currency_field", "start_date_field", "end_date_field"]) {
        const reference = options[key];
        if (!reference || typeof reference !== "object" || typeof reference.name !== "string") continue;
        if (reference.model !== fields?.model && fields instanceof Map && !fields.has(reference.name)) continue;
        const field = fields instanceof Map ? fields.get(reference.name) : fields?.[reference.name];
        if (field && !dependencies.has(reference.name)) {
            dependencies.set(reference.name, { ...field, readonly: true, invisible: true, forceSave: false });
        }
    }
}

function buildListField(element, ctx, inheritedColumnInvisible = []) {
    const attrs = element.attrs;
    const name = attrs.name;
    const base = name ? ctx.fields.get(name) : undefined;
    if (!base) {
        ctx.warnings.push(`Field ${name || "?"} is not in the model metadata and was skipped.`);
        return null;
    }
    const rawField = ctx.rawFields?.[name];
    const metadataOptions = base.options || {};
    const options = { ...metadataOptions, ...parseArchOptions(attrs, rawField, ctx.model, ctx.fields) };
    optionDependencyFields(options, ctx.fields, ctx.dependencies);
    const modifiers = {};
    for (const key of ["readonly", "required", "invisible"]) {
        if (attrs[key] === undefined) continue;
        const document = parseExpressionAst(attrs[key]);
        if (!document) { ctx.warnings.push(`Unsupported ${key} expression on ${name}: ${attrs[key]}`); continue; }
        modifiers[key] = document;
        dependencyFields(document, ctx.fields, ctx.dependencies);
    }
    const columnInvisibleSources = [
        ...inheritedColumnInvisible,
        ...(attrs.column_invisible !== undefined ? [String(attrs.column_invisible)] : []),
    ].filter((source) => String(source).trim() !== "");
    if (columnInvisibleSources.length) {
        const combined = columnInvisibleSources.map((source) => `(${source})`).join(" or ");
        const document = parseExpressionAst(combined);
        if (!document) { ctx.warnings.push(`Unsupported column_invisible expression on ${name}: ${combined}`); }
        else {
            modifiers.columnInvisible = document;
            dependencyFields(document, ctx.fields, ctx.dependencies);
        }
    }
    const staticallyHidden = (attrs.column_invisible !== undefined && boolAttr(attrs.column_invisible))
        || inheritedColumnInvisible.some((source) => boolAttr(source))
        || (attrs.invisible !== undefined && boolAttr(attrs.invisible));
    const label = attrs.string || base.label;
    const onChangeAttr = attrs.on_change !== undefined ? attrs.on_change : attrs.onChange;
    const field = {
        ...base,
        label,
        widget: attrs.widget || base.kind,
        options,
        ...(attrs.class ? { className: attrs.class } : {}),
        required: attrs.required !== undefined && boolAttr(attrs.required) ? true : base.required,
        readonly: base.readonly || (attrs.readonly !== undefined && boolAttr(attrs.readonly)),
        invisible: Boolean(base.invisible) || staticallyHidden,
        forceSave: attrs.force_save !== undefined ? boolAttr(attrs.force_save) : false,
        ...(Object.keys(modifiers).length ? { modifiers } : {}),
        ...(onChangeAttr !== undefined ? { onChange: boolAttr(onChangeAttr) } : {}),
        ...(attrs.optional !== undefined ? { optional: attrs.optional } : {}),
        ...(attrs.sum !== undefined && String(attrs.sum).trim() ? { sum: String(attrs.sum).trim().slice(0, 128) } : {}),
        ...(attrs.width !== undefined && String(attrs.width).trim() ? { width: String(attrs.width).trim().slice(0, 32) } : {}),
    };
    const decorations = parseDecorations(attrs, ctx);
    if (Object.keys(decorations).length) field.decorations = decorations;
    return field;
}

function buildListWidgetColumn(element, ctx, inheritedColumnInvisible = []) {
    const attrs = element.attrs || {};
    const widgetInfo = widgetInfoFromElement(element, ctx);
    if (!widgetInfo) return null;
    const modifiers = {};
    const columnInvisibleSources = [
        ...inheritedColumnInvisible,
        ...(attrs.column_invisible !== undefined ? [String(attrs.column_invisible)] : []),
    ].filter((source) => String(source).trim() !== "");
    if (columnInvisibleSources.length) {
        const combined = columnInvisibleSources.map((source) => `(${source})`).join(" or ");
        const document = parseExpressionAst(combined);
        if (!document) ctx.warnings.push(`Unsupported column_invisible expression on widget ${widgetInfo.name}: ${combined}`);
        else { modifiers.columnInvisible = document; dependencyFields(document, ctx.fields, ctx.dependencies); }
    }
    for (const key of ["invisible", "readonly"]) {
        if (attrs[key] === undefined) continue;
        const document = parseExpressionAst(String(attrs[key]));
        if (!document) { ctx.warnings.push(`Unsupported ${key} expression on widget ${widgetInfo.name}: ${attrs[key]}`); continue; }
        modifiers[key] = document;
        dependencyFields(document, ctx.fields, ctx.dependencies);
    }
    ctx.widgetColumnCount = (ctx.widgetColumnCount || 0) + 1;
    const columnKey = `widget:${widgetInfo.name}:${ctx.widgetColumnCount}`;
    return {
        name: columnKey,
        kind: "widget",
        widget: widgetInfo.name,
        label: typeof attrs.label === "string" ? attrs.label : typeof attrs.string === "string" ? attrs.string : "",
        isWidget: true,
        widgetInfo,
        columnKey,
        options: widgetInfo.options,
        ...(attrs.class ? { className: attrs.class } : {}),
        ...(Object.keys(modifiers).length ? { modifiers } : {}),
        ...(attrs.optional !== undefined ? { optional: attrs.optional } : {}),
        ...(attrs.width !== undefined && String(attrs.width).trim() ? { width: String(attrs.width).trim().slice(0, 32) } : {}),
    };
}

function buildGenericView(model, element, type, fields, options = {}) {
    const warnings = options.warnings ?? [];
    createContext(model, fields, undefined, 0, options.relatedModels, { ...options, warnings });
    const occurrences = [];
    const visit = (node) => {
        if (node.tag === "field" && node.attrs.name) {
            const base = fields.get(node.attrs.name);
            if (base) {
                occurrences.push({
                    ...base,
                    ...(node.attrs.string ? { label: node.attrs.string } : {}),
                    widget: node.attrs.widget || base.kind,
                });
            }
        }
        for (const child of node.children ?? []) {
            if (child.tag === "#text") continue;
            if (node.tag === "field" && SUBVIEW_TAGS.has(child.tag)) continue;
            visit(child);
        }
    };
    visit(element);
    const idField = { ...fields.get("id"), readonly: true, invisible: true, forceSave: false };
    const viewFields = combineFields([...occurrences, idField].filter(Boolean));
    return {
        type,
        mode: "record",
        ...(options.id ? { id: options.id } : {}),
        rootAttrs: parseViewRootAttrs(element),
        nodes: [{ kind: "root", children: [] }],
        fields: viewFields,
    };
}

function buildEmbeddedView(model, type, element, fields, ctx) {
    const options = { relatedModels: ctx.relatedModels, mobile: ctx.options?.mobile, warnings: ctx.warnings };
    if (type === "form") return buildFormElement(model, element, fields, undefined, options).view;
    if (type === "list") return buildListElement(model, element, fields, undefined, options).view;
    try {
        if (type === "graph") return buildGraphElement(model, element, fields, options).view;
        if (type === "calendar") return buildCalendarElement(model, element, fields, options).view;
        if (type === "kanban") return buildKanbanElement(model, element, fields, options).view;
    } catch {
        // An embedded subview missing its arch defaults keeps the fields-only view.
    }
    return buildGenericView(model, element, type, fields, options);
}

function capability(value) {
    if (value === undefined) return undefined;
    return !(value === false || value === "0" || value === "false" || value === "False");
}

function buildFormElement(model, rootElement, fields, rawFields, options = {}) {
    const ctx = createContext(model, fields, rawFields, 0, options.relatedModels ?? null, options);
    const children = buildNodes(rootElement, ctx);
    const root = { kind: "root", key: ctx.nextKey(), children };
    const occurrences = occurrenceFields(children);
    const dependencies = withDependencies(ctx);
    const idField = { ...fields.get("id"), readonly: true, invisible: true, forceSave: false };
    const viewFields = combineFields([...occurrences, ...dependencies, idField].filter(Boolean));
    const attrs = rootElement.attrs || {};
    const canCreate = options.canCreate !== undefined ? options.canCreate : capability(attrs.create);
    const canEdit = options.canEdit !== undefined ? options.canEdit : capability(attrs.edit);
    const canDelete = options.canDelete !== undefined ? options.canDelete : capability(attrs.delete);
    const editMode = formEditMode(attrs, { canEdit, mode: "record" });
    const view = {
        type: "form",
        mode: "record",
        ...(options.id ? { id: options.id } : {}),
        ...(options.customViewId !== undefined && options.customViewId !== null ? { customViewId: options.customViewId } : {}),
        ...(options.actionMenus !== undefined ? { actionMenus: options.actionMenus } : {}),
        ...(options.irFilters !== undefined ? { irFilters: options.irFilters } : {}),
        rootAttrs: parseViewRootAttrs(rootElement),
        nodes: [root],
        fields: viewFields,
        canCreate,
        canEdit,
        canDelete,
        activeActions: viewActiveActions(attrs),
        hasActivities: Boolean(options.hasActivities),
        ...(editMode !== undefined ? { editMode } : {}),
    };
    return { model, fields, views: new Map([["form", view]]), view, warnings: ctx.warnings };
}

/** Build an WebClient Next form description from a get_views response. */
export function buildFormView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "form") throw new ClientError("server", `The ${model} form view architecture is not a <form>.`);
    return buildFormElement(model, rootElement, fields, rawFields instanceof Map ? undefined : rawFields, options);
}

function buildListElement(model, rootElement, fields, rawFields, options = {}) {
    const ctx = createContext(model, fields, rawFields, 0, options.relatedModels ?? null, options);
    const occurrences = [];
    const columns = [];
    const visit = (element, inheritedColumnInvisible = []) => {
        if (element.tag === "column") {
            const raw = element.attrs?.column_invisible;
            const next = raw !== undefined && String(raw).trim() !== ""
                ? [...inheritedColumnInvisible, String(raw)]
                : inheritedColumnInvisible;
            for (const child of element.children ?? []) if (child.tag !== "#text") visit(child, next);
            return;
        }
        if (element.tag === "widget") {
            const column = buildListWidgetColumn(element, ctx, inheritedColumnInvisible);
            if (column) columns.push(column);
            return;
        }
        if (element.tag === "field" && element.attrs.name) {
            const field = buildListField(element, ctx, inheritedColumnInvisible);
            if (field) {
                field.columnKey = `${field.name}#${occurrences.length}`;
                occurrences.push(field);
                if (!field.invisible) columns.push(field);
            }
            for (const child of element.children ?? []) {
                if (child.tag === "#text" || SUBVIEW_TAGS.has(child.tag)) continue;
                visit(child, inheritedColumnInvisible);
            }
            return;
        }
        for (const child of element.children ?? []) if (child.tag !== "#text") visit(child, inheritedColumnInvisible);
    };
    visit(rootElement, []);
    const idField = { ...fields.get("id"), readonly: true, invisible: true, forceSave: false };
    const rootDecorations = parseDecorations(rootElement.attrs || {}, ctx);
    const viewFields = combineFields([...occurrences, ...withDependencies(ctx), idField].filter(Boolean));
    const rootAttrs = parseViewRootAttrs(rootElement);
    const limit = rootAttrs.limit && /^\d+$/.test(rootAttrs.limit) ? Number(rootAttrs.limit) : undefined;
    const editable = rootAttrs.editable === undefined ? undefined
        : ["1", "true", "True"].includes(rootAttrs.editable) ? true : rootAttrs.editable;
    const canCreate = options.canCreate !== undefined ? options.canCreate : capability(rootAttrs.create);
    const canEdit = options.canEdit !== undefined ? options.canEdit : capability(rootAttrs.edit);
    const canDelete = options.canDelete !== undefined ? options.canDelete : capability(rootAttrs.delete);
    const view = {
        type: "list",
        mode: "record",
        ...(options.id ? { id: options.id } : {}),
        ...(options.customViewId !== undefined && options.customViewId !== null ? { customViewId: options.customViewId } : {}),
        ...(options.actionMenus !== undefined ? { actionMenus: options.actionMenus } : {}),
        ...(options.irFilters !== undefined ? { irFilters: options.irFilters } : {}),
        rootAttrs,
        nodes: [{ kind: "root", children: [] }],
        fields: viewFields,
        columns: [...columns, ...(columns.some((candidate) => candidate.name === "id") ? [] : [idField])],
        ...(Object.keys(rootDecorations).length ? { decorations: rootDecorations } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(rootAttrs.default_order ? { defaultOrder: rootAttrs.default_order } : {}),
        ...(editable !== undefined ? { editable } : {}),
        canCreate,
        canEdit,
        canDelete,
        activeActions: viewActiveActions(rootAttrs),
    };
    return { model, fields, views: new Map([["list", view]]), view, warnings: ctx.warnings };
}

/** Build a list view description (fields only) for one2many subviews. */
export function buildListView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (!["list", "tree"].includes(rootElement.tag)) throw new ClientError("server", `The ${model} list view architecture is not a <list>.`);
    const built = buildListElement(model, rootElement, fields, rawFields instanceof Map ? undefined : rawFields, options);
    const view = built.view;
    if (options.searchPanel !== undefined && options.searchPanel !== null) {
        view.searchPanel = parseSearchPanel(options.searchPanel, model, fields, "list");
    } else if (typeof options.searchArch === "string") {
        const panel = searchPanelFromArch(options.searchArch, model, fields, { viewType: "list" });
        if (panel) view.searchPanel = panel;
    }
    return built;
}

/** Convert a get_views search arch into searchable fields and declared filters.
 *  Expressions stay as ASTs; the search bar evaluates them with the user context. */
export function buildSearchView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (!["search", "tree"].includes(rootElement.tag)) throw new ClientError("server", `The ${model} search view architecture is not a <search>.`);
    const warnings = options.warnings ?? [];
    const searchFields = [];
    const seenFields = new Set();
    const filters = [];
    const seenFilters = new Set();
    const groupByNodes = [];
    let groupNumber = 1;
    let defaultField = "";
    const contextFields = new Map();
    const visit = (element) => {
        for (const child of element.children ?? []) {
            if (!child || child.tag === "#text") continue;
            const attrs = child.attrs || {};
            if (child.tag === "field" && attrs.name && fields.has(attrs.name)) {
                if (!seenFields.has(attrs.name)) {
                    seenFields.add(attrs.name);
                    const base = fields.get(attrs.name);
                    let filterDomain = null;
                    if (attrs.filter_domain !== undefined) {
                        filterDomain = parseExpressionAst(attrs.filter_domain);
                        if (!filterDomain && attrs.filter_domain) warnings.push(`Unsupported filter_domain on ${attrs.name}.`);
                    }
                    let invisible = null;
                    if (attrs.invisible !== undefined) invisible = parseExpressionAst(attrs.invisible);
                    const entry = {
                        name: attrs.name,
                        label: attrs.string || base.label || attrs.name,
                        kind: base.kind,
                        selection: base.selection ?? null,
                        relation: base.relation ?? null,
                        operator: attrs.operator || "",
                        filterDomain,
                        invisible,
                    };
                    searchFields.push(entry);
                    dependencyFields(filterDomain, fields, contextFields);
                    if (!defaultField || (filterDomain && !searchFields[0].filterDomain)) defaultField = attrs.name;
                } else if (attrs.filter_domain !== undefined) {
                    const entry = searchFields.find((item) => item.name === attrs.name);
                    if (entry && !entry.filterDomain) {
                        entry.filterDomain = parseExpressionAst(attrs.filter_domain);
                        if (entry.filterDomain && !defaultField) defaultField = attrs.name;
                    }
                }
                continue;
            }
            if (child.tag === "filter") {
                const name = attrs.name || `filter_${filters.length + 1}`;
                if (attrs.context !== undefined) {
                    const contextAst = parseExpressionAst(attrs.context);
                    if (contextAst) {
                        groupByNodes.push({
                            kind: "search_filter",
                            name: attrs.name || `groupby_${groupByNodes.length + 1}`,
                            label: attrs.string || attrs.help || attrs.name || "Group By",
                            context: contextAst,
                        });
                    } else if (attrs.domain === undefined) {
                        warnings.push(`Unsupported filter context on ${name}.`);
                    }
                }
                if (attrs.domain === undefined || seenFilters.has(name)) continue;
                const domainAst = parseExpressionAst(attrs.domain);
                if (!domainAst) { warnings.push(`Unsupported filter domain on ${name}.`); continue; }
                let invisible = null;
                if (attrs.invisible !== undefined) invisible = parseExpressionAst(attrs.invisible);
                seenFilters.add(name);
                filters.push({
                    name,
                    label: attrs.string || attrs.help || attrs.name || "Filter",
                    help: attrs.help || "",
                    domainAst,
                    invisible,
                    groupNumber: groupNumber++,
                });
                continue;
            }
            if (attrs["t-if"] !== undefined || attrs["t-elif"] !== undefined || attrs["t-else"] !== undefined) continue;
            if (child.children) visit(child);
        }
    };
    visit(rootElement);
    if (!defaultField && searchFields.length) defaultField = searchFields[0].name;
    for (const dependency of withDependencies({ fields, dependencies: new Map([...contextFields].map((name) => [name, { ...fields.get(name), readonly: true, invisible: true }] )), warnings })) {
        if (dependency && !seenFields.has(dependency.name) && fields.has(dependency.name)) {
            seenFields.add(dependency.name);
            searchFields.push({
                name: dependency.name, label: dependency.label || dependency.name, kind: dependency.kind,
                selection: dependency.selection ?? null, relation: dependency.relation ?? null,
                operator: "", filterDomain: null, invisible: null,
            });
        }
    }
    return { model, fields: searchFields, filters, defaultField, string: rootElement.attrs?.string || "", groupByNodes, warnings };
}

// ---- Odoo get_views arch -> WebClient Next typed view descriptions -------------------------
const PIVOT_VIEW_INTERVALS = ["day", "week", "month", "quarter", "year"];
const GRAPH_VIEW_MODES = ["bar", "line", "pie"];
const GRAPH_VIEW_KINDS = ["boolean", "char", "integer", "selection", "many2one", "date", "datetime"];
const CALENDAR_VIEW_SCALES = ["day", "week", "month", "year"];
const GANTT_VIEW_SCALES = ["day", "week", "month", "quarter"];
const GRID_VIEW_ROW_KINDS = ["char", "many2one", "selection"];
const CATALOGUE_GROUP_KINDS = new Set(["boolean", "char", "integer", "selection", "many2one", "date", "datetime"]);

function archBoolean(attrs, key, fallback = false) {
    if (!attrs || attrs[key] === undefined || attrs[key] === null) return fallback;
    const raw = String(attrs[key]);
    if (!raw) return fallback;
    return !/^false|0$/i.test(raw);
}

function viewFieldDescriptor(base, label, extra = {}) {
    return {
        ...base,
        label: label || base.label,
        readonly: true,
        required: false,
        invisible: false,
        forceSave: false,
        ...extra,
    };
}

function viewShell(model, rootElement, type, fields, node, occurrences, options = {}) {
    const idBase = fields.get("id")
        || { name: "id", kind: "integer", label: "ID", selection: null, relation: null, relationField: null };
    const idField = { ...idBase, readonly: true, invisible: true, forceSave: false };
    const viewFields = combineFields([...occurrences, idField].filter(Boolean));
    const view = {
        type,
        mode: "record",
        ...(options.id ? { id: options.id } : {}),
        ...(options.customViewId !== undefined && options.customViewId !== null ? { customViewId: options.customViewId } : {}),
        ...(options.actionMenus !== undefined ? { actionMenus: options.actionMenus } : {}),
        ...(options.irFilters !== undefined ? { irFilters: options.irFilters } : {}),
        rootAttrs: parseViewRootAttrs(rootElement),
        nodes: [node],
        fields: viewFields,
    };
    return { model, fields, views: new Map([[type, view]]), view, warnings: options.warnings ?? [] };
}

/** The grouping fields and sum measures of a get_views field catalogue (pivot/graph). */
export function viewFieldCatalogue(fields, model = "") {
    const map = fields instanceof Map ? fields : parseFieldMetadata(model, fields);
    const groupable = new Map();
    const measures = [];
    for (const [name, field] of map) {
        if (!field || typeof field !== "object" || name === "id") continue;
        const raw = field.descriptor || {};
        const kind = field.kind;
        if (raw.groupable !== false && CATALOGUE_GROUP_KINDS.has(kind)) {
            groupable.set(name, {
                name, label: field.label || name, kind,
                selection: field.selection ?? null, interval: null,
            });
        }
        if (raw.aggregator === "sum" && (kind === "integer" || kind === "float" || kind === "monetary")) {
            measures.push({
                id: name, label: field.label || name, spec: `${name}:sum`,
                kind: kind === "integer" ? "integer" : "float",
            });
        }
    }
    measures.sort((a, b) => a.label.localeCompare(b.label));
    return { groupable, measures };
}

// -- pivot -------------------------------------------------------------------------------
function buildPivotElement(model, rootElement, fields, options = {}) {
    const warnings = options.warnings ?? [];
    const attrs = rootElement.attrs || {};
    const children = [];
    const occurrences = [];
    const visit = (element) => {
        for (const child of element.children ?? []) {
            if (child.tag === "#text") continue;
            if (child.tag === "field") {
                const name = child.attrs?.name;
                if (!name) continue;
                const base = fields.get(name);
                if (!base) {
                    warnings.push(`Field ${name} is not in the model metadata and was skipped.`);
                    continue;
                }
                const fieldAttrs = child.attrs || {};
                if (fieldAttrs.invisible === "True" || fieldAttrs.invisible === "1") continue;
                let role = null;
                if (fieldAttrs.type === "measure" || fieldAttrs.operator !== undefined) role = "measure";
                else if (fieldAttrs.type === "col") role = "col";
                else if (fieldAttrs.type === "row") role = "row";
                if (!role) continue;
                let interval = null;
                if (fieldAttrs.interval !== undefined) {
                    if (PIVOT_VIEW_INTERVALS.includes(fieldAttrs.interval)) interval = fieldAttrs.interval;
                    else warnings.push(`Unsupported pivot interval on ${name}: ${fieldAttrs.interval}`);
                }
                const label = fieldAttrs.string || base.label;
                const field = viewFieldDescriptor(base, label);
                children.push({ kind: "pivot_field", field, label, role, interval });
                occurrences.push(field);
                continue;
            }
            visit(child);
        }
    };
    visit(rootElement);
    const node = {
        kind: "pivot",
        children,
        disableLinking: archBoolean(attrs, "disable_linking", false),
        displayQuantity: archBoolean(attrs, "display_quantity", false),
        defaultOrder: attrs.default_order ? String(attrs.default_order) : null,
    };
    return viewShell(model, rootElement, "pivot", fields, node, occurrences, options);
}

export function buildPivotView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "pivot") throw new ClientError("server", `The ${model} pivot view architecture is not a <pivot>.`);
    return buildPivotElement(model, rootElement, fields, options);
}

// -- graph -------------------------------------------------------------------------------
function buildGraphElement(model, rootElement, fields, options = {}) {
    const warnings = options.warnings ?? [];
    const attrs = rootElement.attrs || {};
    const children = [];
    const occurrences = [];
    const visit = (element) => {
        for (const child of element.children ?? []) {
            if (child.tag === "#text") continue;
            if (child.tag === "field") {
                const name = child.attrs?.name;
                if (!name || name === "id") continue;
                const base = fields.get(name);
                if (!base) {
                    warnings.push(`Field ${name} is not in the model metadata and was skipped.`);
                    continue;
                }
                const fieldAttrs = child.attrs || {};
                if (archBoolean(fieldAttrs, "invisible", false)) continue;
                const label = fieldAttrs.string || base.label;
                const field = viewFieldDescriptor(base, label);
                if (fieldAttrs.type === "measure") {
                    children.push({ kind: "graph_field", field, label, role: "measure", interval: null });
                    occurrences.push(field);
                    continue;
                }
                if (!GRAPH_VIEW_KINDS.includes(base.kind)) continue;
                let interval = null;
                if (fieldAttrs.interval !== undefined) {
                    if (PIVOT_VIEW_INTERVALS.includes(fieldAttrs.interval)) interval = fieldAttrs.interval;
                    else warnings.push(`Unsupported graph interval on ${name}: ${fieldAttrs.interval}`);
                }
                children.push({ kind: "graph_field", field, label, role: "group", interval });
                occurrences.push(field);
                continue;
            }
            visit(child);
        }
    };
    visit(rootElement);
    const mode = GRAPH_VIEW_MODES.includes(attrs.type) ? attrs.type : "bar";
    const rawOrder = attrs.order ? String(attrs.order).toLowerCase() : "";
    const order = rawOrder === "asc" || rawOrder === "desc" ? rawOrder : null;
    const node = {
        kind: "graph",
        children,
        mode,
        stacked: archBoolean(attrs, "stacked", false),
        cumulated: archBoolean(attrs, "cumulated", false),
        order,
        disableLinking: archBoolean(attrs, "disable_linking", false),
    };
    return viewShell(model, rootElement, "graph", fields, node, occurrences, options);
}

export function buildGraphView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "graph") throw new ClientError("server", `The ${model} graph view architecture is not a <graph>.`);
    return buildGraphElement(model, rootElement, fields, options);
}

// -- calendar ----------------------------------------------------------------------------
function buildCalendarElement(model, rootElement, fields, options = {}) {
    const warnings = options.warnings ?? [];
    const attrs = rootElement.attrs || {};
    const missing = (label, name) => new ClientError("server", `Invalid calendar ${label} field: ${name}.`);
    const named = (label, name, kinds, required = false) => {
        if (!name) {
            if (required) throw new ClientError("server", `Calendar view must define "date_start" attribute.`);
            return null;
        }
        const base = fields.get(name);
        if (!base) throw missing(label, name);
        if (kinds && !kinds.includes(base.kind)) throw missing(label, name);
        return viewFieldDescriptor(base, base.label, { invisible: true });
    };
    const dateStart = named("date_start", attrs.date_start, ["date", "datetime"], true);
    let dateStop = null;
    if (attrs.date_stop) {
        dateStop = named("date_stop", attrs.date_stop, [dateStart.kind]);
    }
    const allDay = named("all_day", attrs.all_day, ["boolean"]);
    const color = named("color", attrs.color, ["many2one", "integer"]);
    const scales = attrs.scales
        ? String(attrs.scales).split(",").map((scale) => scale.trim()).filter((scale) => CALENDAR_VIEW_SCALES.includes(scale))
        : [...CALENDAR_VIEW_SCALES];
    if (!scales.length) throw new ClientError("server", "Invalid calendar scales.");
    const mode = attrs.mode || (scales.includes("week") ? "week" : scales[0]);
    if (!scales.includes(mode)) throw new ClientError("server", `Calendar view cannot display mode: ${mode}`);
    let eventLimit = 5;
    if (attrs.event_limit !== undefined) {
        const parsed = Number(attrs.event_limit);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 50) eventLimit = parsed;
        else warnings.push(`Invalid calendar event limit: ${attrs.event_limit}`);
    }
    const children = [];
    const occurrences = [];
    const visit = (element) => {
        for (const child of element.children ?? []) {
            if (child.tag === "#text") continue;
            if (child.tag === "field") {
                const name = child.attrs?.name;
                if (!name) continue;
                const base = fields.get(name);
                if (!base) {
                    warnings.push(`Field ${name} is not in the model metadata and was skipped.`);
                    continue;
                }
                const fieldAttrs = child.attrs || {};
                const label = fieldAttrs.string || base.label;
                const field = viewFieldDescriptor(base, label, {
                    invisible: fieldAttrs.invisible !== undefined && boolAttr(fieldAttrs.invisible),
                });
                children.push({
                    kind: "calendar_field",
                    field,
                    label,
                    invisible: field.invisible,
                    filters: fieldAttrs.filters !== undefined && boolAttr(fieldAttrs.filters),
                });
                occurrences.push(field);
                continue;
            }
            visit(child);
        }
    };
    visit(rootElement);
    for (const field of [dateStart, dateStop, allDay, color]) {
        if (field) occurrences.push(field);
    }
    const node = {
        kind: "calendar",
        children,
        dateStart,
        dateStop,
        allDay,
        color,
        mode,
        scales,
        create: archBoolean(attrs, "create", true),
        edit: archBoolean(attrs, "edit", true),
        delete: archBoolean(attrs, "delete", true),
        quickCreate: archBoolean(attrs, "quick_create", true),
        hideDate: archBoolean(attrs, "hide_date", false),
        hideTime: archBoolean(attrs, "hide_time", false),
        monthOverflow: archBoolean(attrs, "month_overflow", true),
        eventLimit,
    };
    return viewShell(model, rootElement, "calendar", fields, node, occurrences, options);
}

export function buildCalendarView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "calendar") throw new ClientError("server", `The ${model} calendar view architecture is not a <calendar>.`);
    return buildCalendarElement(model, rootElement, fields, options);
}

// -- kanban ------------------------------------------------------------------------------
const KANBAN_TEMPLATE_LIMITS = Object.freeze({
    templates: 64, nodes: 8192, depth: 64, attrs: 48,
    nameLength: 128, attrNameLength: 64, attrValueLength: 2048, textLength: 4096,
});

function findKanbanCardTemplate(rootElement) {
    if (rootElement.tag === "card") return rootElement;
    const queue = [...(rootElement.children ?? [])];
    while (queue.length) {
        const element = queue.shift();
        if (element.tag === "#text") continue;
        if (element.attrs && element.attrs["t-name"] === "card") return element;
        if (element.tag === "card") return element;
        queue.push(...(element.children ?? []));
    }
    return null;
}

/** One shared per-field/per-widget descriptor per arch element (card layout + template tree). */
function createKanbanCardResolver(model, fields, warnings, ctx, occurrences) {
    const fieldCache = new Map();
    const widgetCache = new Map();
    const referenceCache = new Map();
    const resolveField = (element) => {
        if (fieldCache.has(element)) return fieldCache.get(element);
        const name = element.attrs?.name;
        let field = null;
        if (name) {
            const base = fields.get(name);
            if (!base) {
                warnings.push(`Field ${name} is not in the model metadata and was skipped.`);
            } else {
                const attrs = element.attrs || {};
                const widget = attrs.widget || (base.kind === "many2many" ? "many2many_tags" : base.kind);
                let parsedOptions = {};
                try { parsedOptions = parseArchOptions(attrs, base.descriptor, model, fields); } catch { parsedOptions = {}; }
                const modifiers = {};
                for (const key of ["readonly", "required", "invisible"]) {
                    if (attrs[key] === undefined) continue;
                    const document = parseExpressionAst(attrs[key]);
                    if (!document) { warnings.push(`Unsupported ${key} expression on ${name}: ${attrs[key]}`); continue; }
                    modifiers[key] = document;
                    if (ctx) dependencyFields(document, ctx.fields, ctx.dependencies);
                }
                const staticallyHidden = attrs.invisible !== undefined && boolAttr(attrs.invisible);
                const decorations = parseDecorations(attrs, ctx);
                const archAttrs = parseViewRootAttrs(element);
                field = viewFieldDescriptor(base, attrs.string || base.label, {
                    widget,
                    options: { ...(base.options || {}), ...parsedOptions },
                    ...(Object.keys(archAttrs).length ? { attrs: archAttrs } : {}),
                    ...(attrs.class ? { className: attrs.class } : {}),
                    required: attrs.required !== undefined && boolAttr(attrs.required) ? true : base.required,
                    invisible: Boolean(base.invisible) || staticallyHidden,
                    ...(Object.keys(modifiers).length ? { modifiers } : {}),
                    ...(Object.keys(decorations).length ? { decorations } : {}),
                });
                occurrences.push(field);
            }
        }
        fieldCache.set(element, field);
        return field;
    };
    const resolveWidget = (element) => {
        if (widgetCache.has(element)) return widgetCache.get(element);
        const attrs = element.attrs || {};
        const widgetInfo = widgetInfoFromElement(element, ctx);
        let node = null;
        if (widgetInfo) {
            const invisible = parseNodeCondition(attrs.invisible, ctx);
            node = {
                kind: "widget",
                key: ctx.nextKey(),
                widget: widgetInfo.name,
                widgetInfo,
                label: attrs.string || widgetInfo.name,
                invisible,
                children: [],
            };
        }
        widgetCache.set(element, node);
        return node;
    };
    const resolveReference = (name) => {
        if (typeof name !== "string" || !name) return null;
        if (referenceCache.has(name)) return referenceCache.get(name);
        const base = fields.get(name);
        let field = null;
        if (base) {
            field = viewFieldDescriptor(base, base.label, { invisible: true });
            occurrences.push(field);
        }
        referenceCache.set(name, field);
        return field;
    };
    return { resolveField, resolveWidget, resolveReference };
}

function collectKanbanCard(rootElement, model, fields, warnings, ctx, resolver) {
    const groups = { main: [], aside: [], footer: [] };
    const card = findKanbanCardTemplate(rootElement);
    if (!card) {
        for (const child of rootElement.children ?? []) {
            if (child.tag !== "field") continue;
            const field = resolver.resolveField(child);
            if (field) groups.main.push({ kind: "field", field });
        }
        return { groups };
    }
    const walk = (element, region) => {
        for (const child of element.children ?? []) {
            if (child.tag === "#text") continue;
            if (child.tag === "widget") {
                const node = resolver.resolveWidget(child);
                if (node) groups[region ?? "main"].push(node);
                continue;
            }
            if (child.tag === "field") {
                const field = resolver.resolveField(child);
                if (field) groups[region ?? "main"].push({ kind: "field", field });
                continue;
            }
            if (region === null && child.tag === "aside") { walk(child, "aside"); continue; }
            if (region === null && child.tag === "footer") { walk(child, "footer"); continue; }
            walk(child, region);
        }
    };
    walk(card, null);
    return { groups };
}

/** Bounded QWeb template tree of one `<t t-name="...">` (or legacy `<card>`) element. */
function buildKanbanTemplateTree(element, resolver, state, depth) {
    if (!element || depth > KANBAN_TEMPLATE_LIMITS.depth) return null;
    if (element.tag === "#text") {
        if (typeof element.text !== "string" || !element.text) return null;
        const collapsed = element.text.replace(/\s+/g, " ");
        if (!collapsed.trim()) {
            return !/[\r\n]/.test(element.text) && element.text.length <= 4
                ? { kind: "text", text: " " } : null;
        }
        return {
            kind: "text",
            text: collapsed.length > KANBAN_TEMPLATE_LIMITS.textLength
                ? collapsed.slice(0, KANBAN_TEMPLATE_LIMITS.textLength) : collapsed,
        };
    }
    if (state.nodes >= KANBAN_TEMPLATE_LIMITS.nodes) return null;
    state.nodes++;
    const attrs = {};
    let attrCount = 0;
    for (const [key, value] of Object.entries(element.attrs || {})) {
        if (attrCount >= KANBAN_TEMPLATE_LIMITS.attrs) break;
        const name = String(key);
        if (!name || name.length > KANBAN_TEMPLATE_LIMITS.attrNameLength) continue;
        let text = typeof value === "string" ? value : String(value ?? "");
        if (text.length > KANBAN_TEMPLATE_LIMITS.attrValueLength) {
            text = text.slice(0, KANBAN_TEMPLATE_LIMITS.attrValueLength);
        }
        attrs[name] = text;
        attrCount++;
    }
    if (element.tag === "field") {
        const field = resolver.resolveField(element);
        if (!field) return null;
        return { kind: "field", attrs, field };
    }
    if (element.tag === "widget") {
        const node = resolver.resolveWidget(element);
        if (!node) return null;
        return { kind: "widget", attrs, node };
    }
    const children = [];
    for (const child of element.children ?? []) {
        if (state.nodes >= KANBAN_TEMPLATE_LIMITS.nodes) break;
        const built = buildKanbanTemplateTree(child, resolver, state, depth + 1);
        if (built) children.push(built);
    }
    return { kind: "element", tag: String(element.tag || "t").slice(0, 64), attrs, children };
}

/** Every named QWeb template embedded in the kanban arch (`card`, `menu`, ...). */
function collectKanbanTemplates(rootElement, resolver) {
    const templates = [];
    const state = { nodes: 0 };
    const names = new Set();
    const add = (rawName, element, fallbackName = "") => {
        if (templates.length >= KANBAN_TEMPLATE_LIMITS.templates) return;
        const raw = typeof rawName === "string" && rawName.trim() ? rawName.trim() : fallbackName;
        if (!raw || raw.length > KANBAN_TEMPLATE_LIMITS.nameLength || names.has(raw)) return;
        const node = buildKanbanTemplateTree(element, resolver, state, 0);
        if (!node) return;
        names.add(raw);
        templates.push({ name: raw, node });
    };
    const templatesElement = (rootElement.children ?? []).find((child) => child.tag === "templates");
    const scan = (element) => {
        for (const child of element.children ?? []) {
            if (child.tag === "#text") continue;
            if (typeof child.attrs?.["t-name"] === "string") {
                add(child.attrs["t-name"], child);
                continue;
            }
            if (templates.length >= KANBAN_TEMPLATE_LIMITS.templates) return;
            scan(child);
        }
    };
    if (templatesElement) scan(templatesElement);
    if (!templates.length) {
        const card = findKanbanCardTemplate(rootElement);
        if (card) add(card.attrs?.["t-name"], card, "card");
    }
    return templates;
}

const KANBAN_RECORD_REFERENCE = /\brecord\.([A-Za-z_][A-Za-z0-9_]*)/g;

/** Fields read only through `record.<name>` expressions still belong to view.fields. */
function collectKanbanRecordReferences(templates, resolver) {
    const seen = new Set();
    const scan = (node, depth) => {
        if (!node || typeof node !== "object" || depth > 64) return;
        if (node.attrs && typeof node.attrs === "object") {
            for (const [key, value] of Object.entries(node.attrs)) {
                if (typeof key !== "string" || !key.startsWith("t-") || typeof value !== "string") continue;
                KANBAN_RECORD_REFERENCE.lastIndex = 0;
                let match;
                let guard = 0;
                while ((match = KANBAN_RECORD_REFERENCE.exec(value)) && guard++ < 32) {
                    const name = match[1];
                    if (seen.has(name)) continue;
                    seen.add(name);
                    resolver.resolveReference(name);
                }
            }
        }
        for (const child of Array.isArray(node.children) ? node.children : []) scan(child, depth + 1);
    };
    for (const template of Array.isArray(templates) ? templates : []) scan(template && template.node, 0);
}

function buildKanbanElement(model, rootElement, fields, options = {}) {
    const warnings = options.warnings ?? [];
    const attrs = rootElement.attrs || {};
    const ctx = createContext(model, fields, undefined, 0, options.relatedModels ?? null, { ...options, warnings });
    const occurrences = [];
    const resolver = createKanbanCardResolver(model, fields, warnings, ctx, occurrences);
    const { groups } = collectKanbanCard(rootElement, model, fields, warnings, ctx, resolver);
    for (const child of rootElement.children ?? []) {
        if (child.tag === "field") resolver.resolveField(child);
    }
    const templates = collectKanbanTemplates(rootElement, resolver);
    collectKanbanRecordReferences(templates, resolver);
    const canCreate = archBoolean(attrs, "create", true);
    const canEdit = archBoolean(attrs, "edit", true);
    const canDelete = archBoolean(attrs, "delete", true);
    const children = [...groups.main];
    if (groups.aside.length) children.push({ kind: "kanban_section", region: "aside", children: groups.aside });
    if (groups.footer.length) children.push({ kind: "kanban_section", region: "footer", children: groups.footer });
    const card = { kind: "kanban_card", children };
    const kanbanChildren = [card];
    const rootChild = (rootElement.children ?? []).find((child) => child.tag === "progressbar");
    if (rootChild) {
        const barAttrs = rootChild.attrs || {};
        const base = barAttrs.field ? fields.get(barAttrs.field) : null;
        if (!base) {
            if (barAttrs.field) warnings.push(`Field ${barAttrs.field} is not in the model metadata and was skipped.`);
        } else {
            const tones = ["success", "warning", "danger", "info", "muted"];
            let rawColors = [];
            if (barAttrs.colors) {
                try { rawColors = JSON.parse(barAttrs.colors); }
                catch { warnings.push("Invalid kanban progressbar colors."); rawColors = []; }
            }
            const colors = Array.isArray(rawColors) ? rawColors.flatMap((entry) => {
                if (!entry || typeof entry !== "object") return [];
                const tone = typeof entry.tone === "string" && tones.includes(entry.tone) ? entry.tone : null;
                if (!tone) return [];
                const value = entry.value === undefined || entry.value === null ? "" : String(entry.value);
                return [{ value, tone }];
            }) : [];
            let sumField = null;
            if (barAttrs.sum_field) {
                const sumBase = fields.get(barAttrs.sum_field);
                if (sumBase) sumField = viewFieldDescriptor(sumBase, sumBase.label);
                else warnings.push(`Field ${barAttrs.sum_field} is not in the model metadata and was skipped.`);
            }
            const field = viewFieldDescriptor(base, base.label);
            occurrences.push(field);
            if (sumField) occurrences.push(sumField);
            kanbanChildren.push({
                kind: "kanban_progressbar",
                field,
                colors,
                sumField,
                help: barAttrs.help ? String(barAttrs.help) : null,
            });
        }
    }
    const referenced = (name) => {
        if (!name) return null;
        const base = fields.get(name);
        if (!base) {
            warnings.push(`Field ${name} is not in the model metadata and was skipped.`);
            return null;
        }
        const field = viewFieldDescriptor(base, base.label, { invisible: true });
        occurrences.push(field);
        return field;
    };
    const defaultGroupBy = referenced(attrs.default_group_by ? String(attrs.default_group_by).split(",")[0].trim() : "");
    const groupScope = referenced(attrs.group_scope);
    const highlightColor = referenced(attrs.highlight_color ? String(attrs.highlight_color).trim() : "");
    const limit = attrs.limit && /^\d+$/.test(String(attrs.limit).trim()) ? Number(attrs.limit) : null;
    const openActionAttr = typeof attrs.action === "string" ? attrs.action.trim() : "";
    const openActionType = typeof attrs.type === "string" ? attrs.type.trim() : "";
    const openAction = openActionAttr && openActionType
        ? { action: openActionAttr, type: openActionType } : null;
    const node = {
        kind: "kanban",
        children: kanbanChildren,
        quickCreate: canCreate && archBoolean(attrs, "quick_create", true),
        recordsDraggable: archBoolean(attrs, "records_draggable", true),
        groupsDraggable: archBoolean(attrs, "groups_draggable", true),
        archivable: archBoolean(attrs, "archivable", true),
        canOpen: archBoolean(attrs, "can_open", true),
        ...(openAction ? { openAction } : {}),
        defaultGroupBy,
        ...(groupScope ? { groupScope } : {}),
        ...(highlightColor ? { highlightColor } : {}),
        ...(templates.length ? { templates } : {}),
        create: canCreate,
        edit: canEdit,
        delete: canDelete,
        ...(limit !== null ? { pageLimit: limit } : {}),
    };
    const built = viewShell(model, rootElement, "kanban", fields, node, [...occurrences, ...withDependencies(ctx)], options);
    built.view.canCreate = canCreate;
    built.view.canEdit = canEdit;
    built.view.canDelete = canDelete;
    built.view.activeActions = viewActiveActions(attrs);
    return built;
}

export function buildKanbanView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "kanban") throw new ClientError("server", `The ${model} kanban view architecture is not a <kanban>.`);
    return buildKanbanElement(model, rootElement, fields, options);
}

// -- hierarchy / activity -----------------------------------------------------------------
function collectRootFields(rootElement, fields, warnings, occurrences, excludeTemplates = true) {
    const children = [];
    const visit = (element) => {
        for (const child of element.children ?? []) {
            if (child.tag === "#text") continue;
            if (excludeTemplates && child.tag === "templates") continue;
            if (child.tag === "field") {
                const name = child.attrs?.name;
                if (!name) continue;
                const base = fields.get(name);
                if (!base) {
                    warnings.push(`Field ${name} is not in the model metadata and was skipped.`);
                    continue;
                }
                const attrs = child.attrs || {};
                const field = viewFieldDescriptor(base, attrs.string || base.label, {
                    invisible: attrs.invisible !== undefined && boolAttr(attrs.invisible),
                });
                children.push({ kind: "field", field });
                occurrences.push(field);
                continue;
            }
            visit(child);
        }
    };
    visit(rootElement);
    return children;
}

function buildHierarchyElement(model, rootElement, fields, options = {}) {
    const warnings = options.warnings ?? [];
    const attrs = rootElement.attrs || {};
    const occurrences = [];
    const children = collectRootFields(rootElement, fields, warnings, occurrences, true);
    const parentName = attrs.parent_field || "parent_id";
    let parentBase = fields.get(parentName);
    if (!parentBase) {
        const fallback = [...fields.values()].find((field) => field.kind === "many2one" && field.relation === model && field.name !== "id");
        if (!fallback) throw new ClientError("server", `Invalid hierarchy parent field: ${parentName}.`);
        warnings.push(`Hierarchy parent field ${parentName} is not in the model metadata; using ${fallback.name}.`);
        parentBase = fallback;
    }
    const parentField = viewFieldDescriptor(parentBase, parentBase.label, { invisible: true });
    occurrences.push(parentField);
    const optionalField = (attr, label) => {
        const name = attrs[attr];
        if (!name) return null;
        const base = fields.get(name);
        if (!base) {
            warnings.push(`Hierarchy ${label} field ${name} is not in the model metadata and was skipped.`);
            return null;
        }
        const field = viewFieldDescriptor(base, base.label, { invisible: true });
        occurrences.push(field);
        return field;
    };
    const childField = optionalField("child_field", "child");
    const avatarField = optionalField("avatar_field", "avatar");
    const colorField = optionalField("color_field", "color");
    const countField = optionalField("count_field", "count");
    const node = {
        kind: "hierarchy",
        children,
        parentField,
        childField,
        avatarField,
        colorField,
        countField,
        draggable: archBoolean(attrs, "draggable", false),
        label: attrs.label ? String(attrs.label) : null,
    };
    return viewShell(model, rootElement, "hierarchy", fields, node, occurrences, options);
}

export function buildHierarchyView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "hierarchy") throw new ClientError("server", `The ${model} hierarchy view architecture is not a <hierarchy>.`);
    return buildHierarchyElement(model, rootElement, fields, options);
}

function buildActivityElement(model, rootElement, fields, options = {}) {
    const warnings = options.warnings ?? [];
    const occurrences = [];
    const children = collectRootFields(rootElement, fields, warnings, occurrences, true);
    const avatarBase = rootElement.attrs?.avatar_field ? fields.get(rootElement.attrs.avatar_field) : null;
    let avatarField = null;
    if (avatarBase) {
        avatarField = viewFieldDescriptor(avatarBase, avatarBase.label, { invisible: true });
        occurrences.push(avatarField);
    } else if (rootElement.attrs?.avatar_field) {
        warnings.push(`Activity avatar field ${rootElement.attrs.avatar_field} is not in the model metadata and was skipped.`);
    }
    const node = { kind: "activity", children, avatarField };
    return viewShell(model, rootElement, "activity", fields, node, occurrences, options);
}

export function buildActivityView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "activity") throw new ClientError("server", `The ${model} activity view architecture is not an <activity>.`);
    return buildActivityElement(model, rootElement, fields, options);
}

// -- gantt -------------------------------------------------------------------------------
function buildGanttElement(model, rootElement, fields, options = {}) {
    const warnings = options.warnings ?? [];
    const attrs = rootElement.attrs || {};
    const occurrences = [];
    const named = (label, name, kinds, required = false) => {
        if (!name) {
            if (required) throw new ClientError("server", `Gantt view must define "${label}" attribute.`);
            return null;
        }
        const base = fields.get(name);
        if (!base) {
            if (required) throw new ClientError("server", `Invalid Gantt ${label} field: ${name}.`);
            warnings.push(`Gantt ${label} field ${name} is not in the model metadata and was skipped.`);
            return null;
        }
        if (kinds && !kinds.includes(base.kind)) {
            if (required) throw new ClientError("server", `Invalid Gantt ${label} field: ${name}.`);
            warnings.push(`Invalid Gantt ${label} field: ${name}.`);
            return null;
        }
        const field = viewFieldDescriptor(base, base.label, { invisible: true });
        occurrences.push(field);
        return field;
    };
    const dateStart = named("date_start", attrs.date_start, ["date", "datetime"], true);
    const dateStop = named("date_stop", attrs.date_stop, [dateStart.kind], true);
    if (dateStart.name === dateStop.name) throw new ClientError("server", "Invalid Gantt date fields.");
    const groupBy = named("group_by", attrs.group_by, ["many2one", "selection", "char"]);
    const labelField = named("label_field", attrs.label_field, ["char", "text"]);
    const color = named("color", attrs.color, ["many2one", "selection", "char"]);
    let defaultScale = attrs.default_scale ? String(attrs.default_scale).toLowerCase() : "month";
    if (!GANTT_VIEW_SCALES.includes(defaultScale)) {
        warnings.push(`Unsupported Gantt scale: ${attrs.default_scale}`);
        defaultScale = "month";
    }
    const node = {
        kind: "gantt",
        dateStart,
        dateStop,
        groupBy,
        labelField,
        color,
        defaultScale,
        expandGroups: archBoolean(attrs, "expand_groups", false),
        label: attrs.string ? String(attrs.string) : null,
    };
    return viewShell(model, rootElement, "gantt", fields, node, occurrences, options);
}

export function buildGanttView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "gantt") throw new ClientError("server", `The ${model} gantt view architecture is not a <gantt>.`);
    return buildGanttElement(model, rootElement, fields, options);
}

// -- grid --------------------------------------------------------------------------------
function buildGridElement(model, rootElement, fields, options = {}) {
    const warnings = options.warnings ?? [];
    const attrs = rootElement.attrs || {};
    const occurrences = [];
    const resolve = (label, name, required = true) => {
        if (!name) {
            if (required) throw new ClientError("server", `Grid view must define a ${label} field.`);
            return null;
        }
        const base = fields.get(name);
        if (!base) {
            if (required) throw new ClientError("server", `Invalid grid ${label} field: ${name}.`);
            warnings.push(`Grid ${label} field ${name} is not in the model metadata and was skipped.`);
            return null;
        }
        return base;
    };
    const rowName = attrs.row || attrs.row_field;
    const periodName = attrs.period || attrs.period_field || "date";
    const measureName = attrs.measure || attrs.measure_field || "";
    let rowBase = resolve("row", rowName, false);
    if (!rowBase) {
        rowBase = [...fields.values()].find((field) => GRID_VIEW_ROW_KINDS.includes(field.kind) && field.name !== periodName && field.name !== measureName);
        if (!rowBase) throw new ClientError("server", "Grid view must define a row field.");
    }
    if (!GRID_VIEW_ROW_KINDS.includes(rowBase.kind)) throw new ClientError("server", `Invalid grid row field: ${rowBase.name}.`);
    const periodBase = resolve("period", periodName, true);
    if (periodBase.kind !== "date") throw new ClientError("server", `Invalid grid period field: ${periodBase.name}.`);
    const measureBase = resolve("measure", measureName, true);
    const measureKinds = measureBase.kind === "monetary" && attrs.unit ? ["integer", "float", "monetary"] : ["integer", "float"];
    if (!measureKinds.includes(measureBase.kind)) throw new ClientError("server", `Invalid grid measure field: ${measureBase.name}.`);
    const scopeBase = attrs.scope ? resolve("scope", attrs.scope, false) : null;
    const unitBase = attrs.unit ? resolve("unit", attrs.unit, false) : null;
    const editAttr = archBoolean(attrs, "edit", true);
    if (measureBase.kind === "monetary") {
        if (!unitBase || unitBase.kind !== "many2one" || unitBase.relation !== "res.currency" || editAttr && !measureBase.readonly) {
            throw new ClientError("server", "Invalid period grid monetary fields.");
        }
    }
    let availableBase = null;
    if (attrs.available) {
        availableBase = resolve("available", attrs.available, false);
        if (availableBase && availableBase.kind !== "boolean") throw new ClientError("server", `Invalid grid available field: ${availableBase.name}.`);
    }
    let lines = undefined;
    if (attrs.lines) {
        let names = [];
        try {
            const parsed = parsePythonLiteral(attrs.lines);
            names = Array.isArray(parsed) ? parsed : String(attrs.lines).split(",").map((name) => name.trim()).filter(Boolean);
        } catch {
            names = String(attrs.lines).split(",").map((name) => name.trim()).filter(Boolean);
        }
        lines = names.map((name) => resolve("line", name, false))
            .filter((field) => field && (field.kind === "integer" || field.kind === "float"));
        if (lines.length !== names.length || lines.length > 12 || new Set(lines.map((field) => field.name)).size !== lines.length
            || (lines.length && !lines.some((field) => field.name === measureBase.name))) {
            throw new ClientError("server", "Invalid grid lines.");
        }
    }
    if (attrs.interval !== undefined && attrs.interval !== "week") throw new ClientError("server", "Invalid grid interval.");
    const row = viewFieldDescriptor(rowBase, rowBase.label);
    const period = viewFieldDescriptor(periodBase, periodBase.label, { invisible: true });
    const measure = viewFieldDescriptor(measureBase, measureBase.label);
    const scope = scopeBase ? viewFieldDescriptor(scopeBase, scopeBase.label, { invisible: true }) : null;
    const unit = unitBase ? viewFieldDescriptor(unitBase, unitBase.label, { invisible: true }) : null;
    const available = availableBase ? viewFieldDescriptor(availableBase, availableBase.label, { invisible: true }) : null;
    for (const field of [row, period, measure, scope, unit, available, ...(lines || [])]) {
        if (field) occurrences.push(field);
    }
    const node = {
        kind: "grid",
        row,
        scope,
        period,
        measure,
        edit: editAttr && !measure.readonly,
        ...(unit ? { unit } : {}),
        ...(available ? { available } : {}),
        ...(lines ? { lines } : {}),
        ...(attrs.interval === "week" ? { interval: "week" } : {}),
    };
    return viewShell(model, rootElement, "grid", fields, node, occurrences, options);
}

export function buildGridView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    const rootElement = parseXml(arch);
    if (rootElement.tag !== "grid") throw new ClientError("server", `The ${model} grid view architecture is not a <grid>.`);
    return buildGridElement(model, rootElement, fields, options);
}

// -- qweb --------------------------------------------------------------------------------
const QWEB_VIEW_LIMITS = Object.freeze({ rootTag: 64, templateName: 256, directives: 64, directiveName: 64 });

/** QWeb templates are not data views: collect their bounded source metadata. */
function buildQwebElement(model, rootElement, fields, options = {}) {
    const directives = new Set();
    let elements = 0;
    let inheritSpec = false;
    const visit = (element) => {
        elements++;
        const attrs = element.attrs || {};
        if (element.tag === "xpath" || attrs.position !== undefined) inheritSpec = true;
        for (const key of Object.keys(attrs)) {
            if (key.startsWith("t-") && key.length <= QWEB_VIEW_LIMITS.directiveName
                && directives.size < QWEB_VIEW_LIMITS.directives) {
                directives.add(key);
            }
        }
        for (const child of element.children ?? []) {
            if (child.tag !== "#text") visit(child);
        }
    };
    visit(rootElement);
    if (rootElement.tag === "data" || rootElement.tag === "xpath") inheritSpec = true;
    const rawName = rootElement.attrs?.["t-name"] || rootElement.attrs?.id || "";
    const node = {
        kind: "qweb",
        rootTag: String(rootElement.tag).slice(0, QWEB_VIEW_LIMITS.rootTag),
        templateName: typeof rawName === "string" ? rawName.slice(0, QWEB_VIEW_LIMITS.templateName) : "",
        elementCount: elements,
        directives: [...directives].sort(),
        inheritSpec,
    };
    return viewShell(model, rootElement, "qweb", fields, node, [], options);
}

/** Convert a qweb get_views architecture to the template metadata description. */
export function buildQwebView(model, arch, rawFields, options = {}) {
    const fields = rawFields instanceof Map ? rawFields : parseFieldMetadata(model, rawFields);
    if (typeof arch !== "string") throw new ClientError("server", "Invalid QWeb view architecture.");
    const rootElement = parseXml(arch);
    return buildQwebElement(model, rootElement, fields, options);
}

const TYPED_VIEW_BUILDERS = Object.freeze({
    pivot: buildPivotView,
    graph: buildGraphView,
    calendar: buildCalendarView,
    kanban: buildKanbanView,
    hierarchy: buildHierarchyView,
    activity: buildActivityView,
    gantt: buildGanttView,
    grid: buildGridView,
    qweb: buildQwebView,
});

/** Convert one get_views response to the typed description of `type` (any view type). */
export function describeViewResponse(model, type, response, options = {}) {
    if (!response || typeof response !== "object" || Array.isArray(response)) {
        throw new ClientError("server", "Invalid view response.");
    }
    const relatedModels = parseResponseModels(response);
    const fields = relatedModels.get(model) || (type === "qweb" ? new Map() : null);
    if (!fields) throw new ClientError("server", `Missing fields for ${model}.`);
    const viewPayloads = collectViewPayloads(response);
    const viewsPayload = response.views && typeof response.views === "object" ? response.views : {};
    const rawView = viewsPayload[type];
    if (!rawView || typeof rawView.arch !== "string") {
        throw new ClientError("server", `No ${type} view for ${model}.`);
    }
    const builderOptions = {
        ...viewExtras(rawView),
        id: rawView.id || options.id || undefined,
        mobile: options.mobile,
        warnings: options.warnings,
        hasActivities: responseModelHasActivities(response, model),
    };
    let built;
    if (type === "form") {
        built = buildFormView(model, rawView.arch, fields, { ...builderOptions, relatedModels });
    } else if (type === "list" || type === "tree") {
        built = buildListView(model, rawView.arch, fields, { ...builderOptions, relatedModels });
    } else if (typeof TYPED_VIEW_BUILDERS[type] === "function") {
        built = TYPED_VIEW_BUILDERS[type](model, rawView.arch, fields, builderOptions);
    } else {
        throw new ClientError("unsupported", `Unknown view type: ${type}.`);
    }
    let searchPanel = null;
    if (viewsPayload.search && typeof viewsPayload.search.arch === "string") {
        try {
            searchPanel = searchPanelFromArch(viewsPayload.search.arch, model, fields, {
                viewType: type === "tree" ? "list" : type,
            });
        } catch {
            searchPanel = null;
        }
    }
    return {
        ...built,
        type,
        relatedModels,
        viewPayloads,
        ...(searchPanel ? { searchPanel } : {}),
    };
}

function parseResponseModels(response) {
    const models = new Map();
    const rawModels = response && typeof response === "object" ? response.models : null;
    if (!rawModels || typeof rawModels !== "object" || Array.isArray(rawModels)) return models;
    const entries = Object.entries(rawModels);
    if (entries.length > MAX_RELATED_MODELS) throw new ClientError("server", "Too many models in the view response.");
    for (const [name, payload] of entries) {
        if (typeof name !== "string" || !name || name.length > 256) continue;
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
        const rawFields = payload.fields;
        if (!rawFields || typeof rawFields !== "object" || Array.isArray(rawFields)) continue;
        models.set(name, parseFieldMetadata(name, rawFields));
    }
    return models;
}

// mail_thread.get_views answers `models[model].has_activities = True`; the
// native FormArchParser folds it into `archInfo.has_activities` and the
// chatter compiler passes it to the Chatter `has_activities` prop.
function responseModelHasActivities(response, model) {
    const rawModels = response && typeof response === "object" ? response.models : null;
    if (!rawModels || typeof rawModels !== "object" || Array.isArray(rawModels)) return false;
    const payload = rawModels[model];
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
    return boolAttr(payload.has_activities);
}

function collectViewPayloads(response) {
    const map = new Map();
    const viewsPayload = response && typeof response === "object" ? response.views : null;
    if (!viewsPayload || typeof viewsPayload !== "object" || Array.isArray(viewsPayload)) return map;
    const entries = Object.entries(viewsPayload);
    if (entries.length > MAX_VIEWS) throw new ClientError("server", "Too many views in the view response.");
    for (const [type, raw] of entries) {
        if (typeof type !== "string" || !type || type.length > 64) continue;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const record = { type };
        if (typeof raw.arch === "string") record.arch = raw.arch;
        if (raw.id !== undefined && raw.id !== null) record.id = boundedClone(raw.id);
        if (typeof raw.model === "string") record.model = raw.model;
        if (raw.custom_view_id !== undefined) record.customViewId = boundedClone(raw.custom_view_id);
        if (raw.toolbar !== undefined) record.actionMenus = boundedClone(raw.toolbar);
        if (raw.filters !== undefined) record.irFilters = boundedClone(raw.filters);
        if (raw.models && typeof raw.models === "object") record.models = boundedClone(raw.models);
        map.set(type, record);
    }
    return map;
}

function viewExtras(rawView) {
    const extras = {};
    if (rawView.custom_view_id !== undefined) extras.customViewId = boundedClone(rawView.custom_view_id);
    if (rawView.toolbar !== undefined) extras.actionMenus = boundedClone(rawView.toolbar);
    if (rawView.filters !== undefined) extras.irFilters = boundedClone(rawView.filters);
    return extras;
}

/** Convert one get_views response (form and/or list of a comodel) to a description. */
export function describeRelated(model, response, options = {}) {
    if (!response || typeof response !== "object" || Array.isArray(response)) throw new ClientError("server", "Invalid view response.");
    const relatedModels = parseResponseModels(response);
    const fields = relatedModels.get(model);
    if (!fields) throw new ClientError("server", `Missing fields for ${model}.`);
    const viewPayloads = collectViewPayloads(response);
    const views = new Map();
    let formView;
    let listView;
    const warnings = [];
    const viewsPayload = response.views && typeof response.views === "object" ? response.views : {};
    if (viewsPayload.form && typeof viewsPayload.form.arch === "string") {
        const built = buildFormView(model, viewsPayload.form.arch, fields, {
            id: viewsPayload.form.id || undefined,
            ...viewExtras(viewsPayload.form),
            relatedModels,
            mobile: options.mobile,
            hasActivities: responseModelHasActivities(response, model),
        });
        formView = built.view;
        views.set("form", formView);
        warnings.push(...built.warnings);
    }
    if (viewsPayload.list && typeof viewsPayload.list.arch === "string") {
        const built = buildListView(model, viewsPayload.list.arch, fields, {
            id: viewsPayload.list.id || undefined,
            ...viewExtras(viewsPayload.list),
            relatedModels,
            mobile: options.mobile,
        });
        listView = built.view;
        views.set("list", listView);
        warnings.push(...built.warnings);
    } else if (viewsPayload.tree && typeof viewsPayload.tree.arch === "string") {
        const built = buildListView(model, viewsPayload.tree.arch, fields, {
            id: viewsPayload.tree.id || undefined,
            ...viewExtras(viewsPayload.tree),
            relatedModels,
            mobile: options.mobile,
        });
        listView = built.view;
        views.set("list", listView);
        warnings.push(...built.warnings);
    }
    let searchPanel = null;
    if (viewsPayload.search && typeof viewsPayload.search.arch === "string") {
        searchPanel = searchPanelFromArch(viewsPayload.search.arch, model, fields, { viewType: "list" });
        if (searchPanel && listView) listView.searchPanel = searchPanel;
    }
    return { model, fields, views, view: formView || listView, warnings, ...(searchPanel ? { searchPanel } : {}), relatedModels, viewPayloads };
}

/** Convert the get_views response of the main form action. */
export function describeFormResponse(model, response, options = {}) {
    if (!response || typeof response !== "object" || Array.isArray(response)) throw new ClientError("server", "Invalid view response.");
    const rawView = response.views?.form;
    if (!rawView || typeof rawView.arch !== "string") throw new ClientError("server", `No form view for ${model}.`);
    const relatedModels = parseResponseModels(response);
    const fields = relatedModels.get(model);
    if (!fields) throw new ClientError("server", `Missing fields for ${model}.`);
    const viewPayloads = collectViewPayloads(response);
    return {
        ...buildFormView(model, rawView.arch, fields, {
            ...viewExtras(rawView),
            ...options,
            id: rawView.id || options.id || undefined,
            relatedModels,
            hasActivities: responseModelHasActivities(response, model),
        }),
        relatedModels,
        viewPayloads,
    };
}
