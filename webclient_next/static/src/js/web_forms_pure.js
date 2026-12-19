/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Statement-free OWL 3 port of the pure decision logic of the WebClient Next form/field group.
// Sources (current HEAD, read-only): addons/web/static/src/client/condition-tree.ts,
// condition-literals.ts, domain-editor-codec.ts, expression-editor-codec.ts,
// expression-editor.ts (pure codec admission), field-options.ts, field-shell.ts,
// field-modifiers.ts, form-layout.ts, datetime-values.ts, numeric-values.ts, fields.ts,
// field-currency.ts, field-relations.ts, field-scalars.ts, record.ts, record-form.ts,
// record-workspace.ts, x2many.ts. No @odoo / @web imports: every helper is replayable in
// plain Node. DOM-bound widgets, dialogs, layout rendering and form owners stay in OWL.

// ---- errors & metadata admission ------------------------------------------------------
export class ClientError extends Error {
    constructor(kind, message, status = 0, fields = []) {
        super(message);
        this.name = "ClientError";
        this.kind = kind;
        this.code = kind; // web_pure.js names the failure kind `code`; both stay in sync.
        this.status = status;
        this.fields = fields;
    }
}
const encoder = new TextEncoder();
const byteLength = (value) => encoder.encode(value).length;
const byteLengthEnc = (value) => encoder.encode(value).length;

export function object(value, label = "response") {
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new ClientError("server", `Invalid ${label}.`);
    return value;
}
export function array(value, label) {
    if (!Array.isArray(value)) throw new ClientError("server", `Invalid ${label}.`);
    return value;
}
export function text(value, label) {
    if (typeof value !== "string") throw new ClientError("server", `Invalid ${label}.`);
    return value;
}
export function integer(value, label) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new ClientError("server", `Invalid ${label}.`);
    return value;
}
/** The combined record policy for repeated field occurrences in one view. */
export function combineFields(fields) {
    const combined = new Map();
    for (const field of fields) {
        const previous = combined.get(field.name);
        combined.set(field.name, previous ? {
            ...(previous.invisible && !field.invisible ? field : previous),
            readonly: previous.readonly && field.readonly,
            required: previous.required || field.required,
            invisible: Boolean(previous.invisible && field.invisible),
            forceSave: Boolean(previous.forceSave || field.forceSave),
        } : { ...field });
    }
    return [...combined.values()];
}

// ========================================================================================
// GROUP: authoring -- condition-tree.ts / condition-literals.ts / domain & expression codecs
// ========================================================================================
/** Hard safety ceilings; callers may only lower them. */
export const AUTHORING_LIMITS = Object.freeze({ sourceBytes: 65536, outputBytes: 65536, nodes: 1024, depth: 32 });

function fail(message) { throw new AuthoringError(message); }
function failAdmission(message) { throw new AuthoringError(message, 0, true); }
export { fail, failAdmission };

export class AuthoringError extends ClientError {
    constructor(message, offset = 0, admission = false, kind = "validation") {
        super(kind, message);
        this.offset = offset;
        this.admission = admission;
    }
}

function plain(value, keys, label) {
    if (!value || typeof value !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${label} must be a plain object.`);
    for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== "string" || !keys.includes(key)) fail(`Unknown ${label.toLowerCase()} key: ${String(key)}.`);
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) fail(`${label} must contain data properties.`);
    }
}
/** Validate all limit keys and positive lowerings before parsing or allocating a tree. */
export function resolveTreeLimits(limits = {}) {
    plain(limits, ["sourceBytes", "outputBytes", "nodes", "depth"], "Editor limits");
    const result = { ...AUTHORING_LIMITS };
    for (const key of ["sourceBytes", "outputBytes", "nodes", "depth"]) {
        const value = Object.hasOwn(limits, key) ? limits[key] : undefined;
        if (value !== undefined) {
            if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > AUTHORING_LIMITS[key]) {
                fail(`Editor ${key} limit must be an integer from 1 to ${AUTHORING_LIMITS[key]}.`);
            }
            result[key] = value;
        }
    }
    return result;
}
function textBytes(value, maximum, label) {
    if (typeof value !== "string") fail(`${label} must be text.`);
    if (value.length > maximum) failAdmission(`${label} exceeds ${maximum} UTF-8 bytes.`);
    const bytes = byteLength(value);
    if (bytes > maximum) failAdmission(`${label} exceeds ${maximum} UTF-8 bytes.`);
    return bytes;
}
/** Source and output checks are separate so raw editors can refuse admission before callbacks. */
export function checkAuthoredSource(source, limits) { textBytes(source, resolveTreeLimits(limits).sourceBytes, "Authored source"); }
export function checkAuthoredOutput(source, limits) { textBytes(source, resolveTreeLimits(limits).outputBytes, "Authored output"); }
/** Validate a technical field path using the existing selector's admission bounds. */
export function validateConditionPath(path) {
    textBytes(path, 1024, "Condition field path");
    if (typeof path !== "string" || path.split(".").length > 32 || !/^[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)*$/.test(path)) {
        fail("Condition field path must contain valid technical names.");
    }
}
function makeBudget(limits) {
    return { count: 0, bytes: 0, active: new Set(), ids: new Set(), limits: resolveTreeLimits(limits) };
}
function enter(value, depth, budget) {
    if (!value || typeof value !== "object") fail("Condition tree entries must be objects.");
    if (budget.active.has(value)) fail("Condition tree contains a cycle.");
    plain(value, ["id", "kind", "value", "path", "operator", "children", "child", "items"], "Condition tree entry");
    if (depth > budget.limits.depth) failAdmission(`Condition tree exceeds ${budget.limits.depth} levels.`);
    if (++budget.count > budget.limits.nodes) failAdmission(`Condition tree exceeds ${budget.limits.nodes} nodes.`);
    budget.active.add(value);
}
function charge(value, label, budget, maximum = 65536) {
    budget.bytes += textBytes(value, maximum, label);
    if (budget.bytes > 65536) failAdmission("Condition tree text exceeds 65536 UTF-8 bytes.");
}
function dense(value) {
    if (Object.getPrototypeOf(value) !== Array.prototype || Reflect.ownKeys(value).length !== value.length + 1) fail("Condition collections must be dense data arrays.");
    for (let index = 0; index < value.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !Object.hasOwn(descriptor, "value") || !descriptor.enumerable) fail("Condition collections must be dense data arrays.");
    }
}
function literal(value, depth, budget) {
    enter(value, depth, budget);
    switch (value["kind"]) {
        case "none":
            plain(value, ["kind"], "Condition literal");
            break;
        case "string":
            plain(value, ["kind", "value"], "Condition literal");
            charge(value["value"], "Condition string", budget);
            break;
        case "integer":
            plain(value, ["kind", "value"], "Condition literal");
            if (typeof value["value"] !== "string" || value["value"].length > 20 || !/^(?:0|-[1-9][0-9]*|[1-9][0-9]*)$/.test(value["value"])) fail("Integer literal must be canonical signed 64-bit decimal text.");
            if (BigInt(value["value"]) < -9223372036854775808n || BigInt(value["value"]) > 9223372036854775807n) fail("Integer is outside the signed 64-bit range.");
            break;
        case "float":
            plain(value, ["kind", "value"], "Condition literal");
            if (typeof value["value"] !== "number" || !Number.isFinite(value["value"])) fail("Float must be finite.");
            break;
        case "boolean":
            plain(value, ["kind", "value"], "Condition literal");
            if (typeof value["value"] !== "boolean") fail("Boolean literal must contain a boolean.");
            break;
        case "list":
        case "tuple":
            plain(value, ["kind", "items"], "Condition literal");
            if (!Array.isArray(value["items"])) fail("Collection literal items must be an array.");
            if (value["items"].length > budget.limits.nodes - budget.count) failAdmission(`Condition tree exceeds ${budget.limits.nodes} nodes.`);
            dense(value["items"]);
            for (const item of value["items"]) literal(item, depth + 1, budget);
            break;
        default:
            fail("Unknown condition literal kind.");
    }
    budget.active.delete(value);
}
/** Shared literal admission includes every nested item and refuses cycles. */
export function validateConditionLiteral(value, limits) { literal(value, 1, makeBudget(limits)); }
/** Refuse malformed caller trees before cloning, rendering or serializing them. */
export function validateConditionTree(tree, limits) {
    const budget = makeBudget(limits);
    function visit(value, depth) {
        enter(value, depth, budget);
        charge(value["id"], "Condition node ID", budget, 256);
        if (typeof value["id"] !== "string" || value["id"].length === 0) fail("Condition node ID must not be empty.");
        if (budget.ids.has(value["id"])) fail(`Condition node IDs must be unique: ${value["id"]}.`);
        budget.ids.add(value["id"]);
        switch (value["kind"]) {
            case "constant":
                plain(value, ["id", "kind", "value"], "Condition node");
                if (typeof value["value"] !== "boolean") fail("Condition constant must contain a boolean.");
                break;
            case "field":
                plain(value, ["id", "kind", "path"], "Condition node");
                validateConditionPath(value["path"]);
                charge(value["path"], "Condition field path", budget, 1024);
                break;
            case "condition":
                plain(value, ["id", "kind", "path", "operator", "value"], "Condition node");
                validateConditionPath(value["path"]);
                charge(value["path"], "Condition field path", budget, 1024);
                charge(value["operator"], "Condition operator", budget, 32);
                if (value["operator"] === "") fail("Condition operator must not be empty.");
                literal(value["value"], depth + 1, budget);
                break;
            case "not":
                plain(value, ["id", "kind", "child"], "Condition node");
                visit(value["child"], depth + 1);
                break;
            case "and":
            case "or":
                plain(value, ["id", "kind", "children"], "Condition node");
                if (!Array.isArray(value["children"])) fail("Condition group children must be an array.");
                if (value["children"].length > budget.limits.nodes - budget.count) failAdmission(`Condition tree exceeds ${budget.limits.nodes} nodes.`);
                dense(value["children"]);
                for (const child of value["children"]) visit(child, depth + 1);
                break;
            default:
                fail("Unknown condition node kind.");
        }
        budget.active.delete(value);
    }
    visit(tree, 1);
}
function transform(tree, id, update, limits) {
    validateConditionTree(tree, limits);
    let found = false;
    function walk(node, parent) {
        if (node.id === id) {
            found = true;
            return update(node, parent);
        }
        if (node.kind === "and" || node.kind === "or") {
            const children = [];
            for (const child of node.children) {
                const changed = walk(child, node);
                if (changed !== undefined) children.push(changed);
            }
            return children.length === 0 && node.children.length !== 0 ? undefined : { ...node, children };
        }
        if (node.kind === "not") {
            const child = walk(node.child, node);
            return child === undefined ? undefined : { ...node, child };
        }
        return node;
    }
    const edited = walk(tree);
    if (!found) fail(`Condition node ${id} does not exist.`);
    const result = edited ?? { id: tree.id, kind: "and", children: [] };
    validateConditionTree(result, limits);
    return result;
}
/** Replace one node atomically; failures leave the original untouched. */
export function replaceConditionNode(tree, id, replacement, limits) {
    validateConditionTree(replacement, limits);
    return transform(tree, id, () => replacement, limits);
}
/** Delete and prune empty ancestors, retaining an empty root editing container. */
export function removeConditionNode(tree, id, limits) { return transform(tree, id, () => undefined, limits); }
/** Append only to an admitted AND/OR group. */
export function appendConditionNode(tree, parentId, node, limits) {
    validateConditionTree(node, limits);
    return transform(tree, parentId, (parent) => {
        if (parent.kind !== "and" && parent.kind !== "or") fail("Conditions can only be appended to AND/OR groups.");
        return { ...parent, children: [...parent.children, node] };
    }, limits);
}
/** Wrap a node in an alternating group while preserving its identity. */
export function nestConditionNode(tree, id, newId, limits) {
    return transform(tree, id, (node, parent) => ({
        id: newId,
        kind: parent?.kind === "and" ? "or" : "and",
        children: [node],
    }), limits);
}

/** Bounded lexical reader shared by the two authoring codecs; never executes source. */
export class AuthoringReader {
    offset = 0;
    items = 0;
    constructor(source, limits, domainEnvelope = false) {
        this.source = source;
        this.domainEnvelope = domainEnvelope;
        this.limits = resolveTreeLimits(limits);
        checkAuthoredSource(source, limits);
    }
    skip() {
        while (this.offset < this.source.length) {
            const character = this.source[this.offset];
            if (/[ \t\r\n]/.test(character)) { this.offset++; continue; }
            if (/\s/.test(character)) {
                const code = character.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
                this.error(`Invalid whitespace U+${code} in authored source.`);
            }
            break;
        }
    }
    peek() { this.skip(); return this.source[this.offset] ?? ""; }
    consume(text) {
        this.skip();
        if (!this.source.startsWith(text, this.offset)) return false;
        this.offset += text.length;
        return true;
    }
    word(text) {
        this.skip();
        if (!this.source.startsWith(text, this.offset) || /[a-zA-Z0-9_]/.test(this.source[this.offset + text.length] ?? "")) return false;
        this.offset += text.length;
        return true;
    }
    error(message, kind = "validation") { throw new AuthoringError(message, this.offset, false, kind); }
    depth(depth) {
        if (depth > this.limits.depth + (this.domainEnvelope ? 1 : 0)) throw new AuthoringError(`Condition tree exceeds ${this.limits.depth} levels.`, this.offset, true);
    }
    charge() {
        if (++this.items > (this.domainEnvelope ? 5 * this.limits.nodes + 1 : this.limits.nodes)) {
            throw new AuthoringError(`Condition tree exceeds ${this.limits.nodes} nodes.`, this.offset, true);
        }
    }
    end(message) { if (this.peek() !== "") this.error(message); }
    literal(depth = 1) {
        this.depth(depth);
        const start = this.offset;
        const character = this.peek();
        if (character === "'" || character === '"') {
            this.charge();
            return { kind: "string", value: this.string() };
        }
        if (this.word("True")) { this.charge(); return { kind: "boolean", value: true }; }
        if (this.word("False")) { this.charge(); return { kind: "boolean", value: false }; }
        if (this.word("None")) { this.charge(); return { kind: "none" }; }
        if (character === "[" || character === "(") {
            if (character === "[") this.charge();
            this.offset++;
            const closing = character === "[" ? "]" : ")";
            const items = [];
            if (this.consume(closing)) {
                if (character === "(") this.charge();
                return { kind: character === "[" ? "list" : "tuple", items };
            }
            while (true) {
                items.push(this.literal(depth + 1));
                if (this.consume(closing)) break;
                if (!this.consume(",")) this.error(`Expected comma or ${closing} in literal collection.`);
                if (this.consume(closing)) break;
            }
            if (character === "(" && items.length === 1 && !this.source.slice(start, this.offset).match(/,\s*\)$/)) return items[0];
            if (character === "(") this.charge();
            return { kind: character === "[" ? "list" : "tuple", items };
        }
        if (/[+\-0-9.]/.test(character) && character !== "") {
            this.charge();
            const match = /^[+-]?(?:(?:0|[1-9][0-9]*)(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/.exec(this.source.slice(this.offset));
            if (!match) this.error("Malformed numeric literal.");
            const token = match[0];
            this.offset += token.length;
            if (/[a-zA-Z0-9_.]/.test(this.source[this.offset] ?? "")) this.error("Malformed numeric literal.");
            if (/[.eE]/.test(token)) {
                const value = Number(token);
                if (!Number.isFinite(value)) this.error("Float must be finite.");
                return { kind: "float", value };
            }
            if (token.length > 21) this.error("Integer is outside the signed 64-bit range.");
            const value = BigInt(token);
            if (value < -9223372036854775808n || value > 9223372036854775807n) this.error("Integer is outside the signed 64-bit range.");
            return { kind: "integer", value: value.toString() };
        }
        if (character === "" || character === "]" || character === ")" || character === ",") this.error("Expected a literal.");
        this.error("Dynamic operands are outside the authoring grammar.", "unsupported");
    }
    string() {
        const quote = this.source[this.offset++];
        let result = "";
        while (this.offset < this.source.length) {
            const character = this.source[this.offset++];
            if (character === quote) return result;
            if (character === "\n" || character === "\r") this.error("Unescaped newline in string literal.");
            if (character !== "\\") { result += character; continue; }
            const escape = this.source[this.offset++];
            switch (escape) {
                case "\\": case "'": case '"': result += escape; break;
                case "n": result += "\n"; break;
                case "r": result += "\r"; break;
                case "t": result += "\t"; break;
                case "b": result += "\b"; break;
                case "f": result += "\f"; break;
                case "x": case "u": case "U": {
                    const width = escape === "x" ? 2 : escape === "u" ? 4 : 8;
                    const hex = this.source.slice(this.offset, this.offset + width);
                    if (hex.length !== width || !/^[0-9a-fA-F]+$/.test(hex)) this.error("Malformed Unicode string escape.");
                    const point = Number.parseInt(hex, 16);
                    if (point > 0x10ffff) this.error("Unicode string escape is out of range.");
                    result += String.fromCodePoint(point);
                    this.offset += width;
                    break;
                }
                case undefined: this.error("Unterminated string literal.");
                default: this.error(`Unsupported string escape \\${escape}.`);
            }
        }
        this.error("Unterminated string literal.");
    }
}
/** Strict standalone literal conversion for value controls; refuses rather than defaulting. */
export function parseConditionLiteral(source, limits) {
    const reader = new AuthoringReader(source, limits);
    try {
        const value = reader.literal();
        reader.end("Unexpected text after the literal.");
        validateConditionLiteral(value, limits);
        return value;
    } catch (error) {
        if (error instanceof AuthoringError && error.kind === "unsupported") throw new AuthoringError(error.message, error.offset);
        throw error;
    }
}
/** Incremental UTF-8 output admission avoids building an oversized serialization. */
export class AuthoringWriter {
    chunks = [];
    bytes = 0;
    constructor(limits) {
        this.limits = limits;
        resolveTreeLimits(limits);
    }
    push(value) {
        const maximum = resolveTreeLimits(this.limits).outputBytes;
        if (value.length > maximum - this.bytes) throw new AuthoringError(`Authored output exceeds ${maximum} UTF-8 bytes.`, 0, true);
        this.bytes += byteLength(value);
        if (this.bytes > maximum) throw new AuthoringError(`Authored output exceeds ${maximum} UTF-8 bytes.`, 0, true);
        this.chunks.push(value);
    }
    finish() { return this.chunks.join(""); }
}
/** Write a previously admitted literal, retaining all semantic kind distinctions. */
export function writeConditionLiteral(value, writer) {
    switch (value.kind) {
        case "none": writer.push("None"); break;
        case "boolean": writer.push(value.value ? "True" : "False"); break;
        case "integer": writer.push(value.value); break;
        case "float": {
            const text = Object.is(value.value, -0) ? "-0" : String(value.value);
            writer.push(/[.eE]/.test(text) ? text : `${text}.0`);
            break;
        }
        case "string": {
            writer.push("'");
            for (const character of value.value) {
                const escaped = character === "'" ? "\\'"
                    : character === "\\" ? "\\\\"
                    : character === "\n" ? "\\n"
                    : character === "\r" ? "\\r"
                    : character === "\t" ? "\\t"
                    : character === "\b" ? "\\b"
                    : character === "\f" ? "\\f"
                    : character.charCodeAt(0) < 32 || (character.length === 1 && character.charCodeAt(0) >= 0xd800 && character.charCodeAt(0) <= 0xdfff)
                        ? `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`
                        : character;
                writer.push(escaped);
            }
            writer.push("'");
            break;
        }
        case "list":
        case "tuple":
            writer.push(value.kind === "list" ? "[" : "(");
            value.items.forEach((item, index) => {
                if (index > 0) writer.push(", ");
                writeConditionLiteral(item, writer);
            });
            if (value.kind === "tuple" && value.items.length === 1) writer.push(",");
            writer.push(value.kind === "list" ? "]" : ")");
            break;
    }
}
/** Serialize a strictly admitted literal without losing large integer precision. */
export function serializeConditionLiteral(value, limits) {
    validateConditionLiteral(value, limits);
    const writer = new AuthoringWriter(limits);
    writeConditionLiteral(value, writer);
    const source = writer.finish();
    checkAuthoredOutput(source, limits);
    return source;
}

export const DOMAIN_OPERATORS = new Set([
    "=", "!=", "=?", "<", ">", "<=", ">=", "in", "not in", "like", "not like", "ilike", "not ilike", "=like", "not =like", "=ilike", "not =ilike",
]);
/** Operator/value admission is independent of caller metadata compatibility. */
export function validateDomainCondition(operator, value) {
    if (operator === "any!" || operator === "not any!") throw new AuthoringError(`Internal domain operator ${operator} is forbidden.`);
    if (!DOMAIN_OPERATORS.has(operator)) throw new AuthoringError(`Domain operator ${operator} cannot be edited with the visual editor.`, 0, false, "unsupported");
    if ((operator === "in" || operator === "not in") && value.kind !== "list" && value.kind !== "tuple") throw new AuthoringError("Domain membership requires a list or tuple literal.");
    if (operator.includes("like") && value.kind !== "string") throw new AuthoringError("Domain text operators require a string literal.");
}
function normalizeNone(value) {
    if (value.kind === "none") return { kind: "boolean", value: false };
    if (value.kind === "list" || value.kind === "tuple") return { ...value, items: value.items.map(normalizeNone) };
    return value;
}
/** Preserve exact source for all refusals; only the supported branch contains a tree. */
export function codecFailure(source, error) {
    if (!(error instanceof ClientError)) throw error;
    const kind = error.kind === "unsupported" ? "unsupported" : "validation";
    return {
        status: kind === "unsupported" ? "unsupported" : "invalid",
        source,
        error: {
            kind,
            message: error.message,
            offset: error instanceof AuthoringError ? error.offset : 0,
            ...(error instanceof AuthoringError && error.admission ? { admission: true } : {}),
        },
    };
}
/** Parse bounded domain authoring, flattening only associative AND/OR groups. */
export function parseDomainSource(source, limits) {
    const admission = resolveTreeLimits(limits);
    if (typeof source !== "string") throw new AuthoringError("Authored source must be text.");
    try {
        const reader = new AuthoringReader(source, limits, true);
        const value = reader.literal();
        reader.end("Unexpected text after the domain.");
        let nextId = 0;
        const id = () => {
            if (nextId >= 5 * admission.nodes + 1) throw new AuthoringError(`Condition tree exceeds ${admission.nodes} nodes.`, 0, true);
            return `n${nextId++}`;
        };
        function group(kind, items) {
            const children = [];
            for (const item of items) {
                if (item.kind === kind) children.push(...item.children);
                else children.push(item);
            }
            return { id: id(), kind, children };
        }
        if (value.kind === "boolean") return { status: "supported", source, tree: { id: id(), kind: "constant", value: value.value } };
        if (value.kind !== "list") throw new AuthoringError("Domain source must be a list or boolean.");
        const stack = [];
        for (let index = value.items.length - 1; index >= 0; index--) {
            const item = value.items[index];
            if (item.kind === "string" && ["&", "|", "!"].includes(item.value)) {
                const child = stack.pop();
                if (!child) throw new AuthoringError(`Domain connector ${item.value} requires ${item.value === "!" ? "one operand" : "two operands"}.`);
                if (item.value === "!") { stack.push({ id: id(), kind: "not", child }); continue; }
                const right = stack.pop();
                if (!right) throw new AuthoringError(`Domain connector ${item.value} requires two operands.`);
                stack.push(group(item.value === "&" ? "and" : "or", [child, right]));
                continue;
            }
            if ((item.kind !== "tuple" && item.kind !== "list") || item.items.length !== 3) throw new AuthoringError("Domain conditions must contain exactly three items.");
            const [field, operator, operand] = item.items;
            if (!field || !operator || !operand || operator.kind !== "string") throw new AuthoringError("Domain condition operator must be a string.");
            if (field.kind === "integer" && operator.value === "=" && operand.kind === "integer" && operand.value === "1" && (field.value === "0" || field.value === "1")) {
                stack.push({ id: id(), kind: "constant", value: field.value === "1" });
                continue;
            }
            if (field.kind !== "string") throw new AuthoringError("Domain condition field must be a technical path.");
            validateConditionPath(field.value);
            const normalized = normalizeNone(operand);
            validateDomainCondition(operator.value, normalized);
            stack.push({ id: id(), kind: "condition", path: field.value, operator: operator.value, value: normalized });
        }
        const children = stack.reverse();
        const tree = children.length === 1 ? children[0] : group("and", children);
        validateConditionTree(tree, limits);
        return { status: "supported", source, tree };
    } catch (error) {
        return codecFailure(source, error);
    }
}
/** Serialize only admitted domain trees; an unsupported node never becomes an empty domain. */
export function serializeDomainTree(tree, limits) {
    validateConditionTree(tree, limits);
    const writer = new AuthoringWriter(limits);
    writer.push("[");
    let first = true;
    function token(write) {
        if (!first) writer.push(", ");
        first = false;
        write();
    }
    function stringToken(value) { token(() => writeConditionLiteral({ kind: "string", value }, writer)); }
    function visit(node) {
        switch (node.kind) {
            case "field":
                throw new AuthoringError("Bare field operands cannot be authored as domains.");
            case "constant":
                token(() => writer.push(node.value ? "(1, '=', 1)" : "(0, '=', 1)"));
                break;
            case "condition":
                validateDomainCondition(node.operator, node.value);
                token(() => {
                    writer.push("(");
                    writeConditionLiteral({ kind: "string", value: node.path }, writer);
                    writer.push(", ");
                    writeConditionLiteral({ kind: "string", value: node.operator }, writer);
                    writer.push(", ");
                    writeConditionLiteral(normalizeNone(node.value), writer);
                    writer.push(")");
                });
                break;
            case "not":
                stringToken("!");
                visit(node.child);
                break;
            case "and":
            case "or":
                if (node.children.length === 0) {
                    if (node.kind === "or") token(() => writer.push("(0, '=', 1)"));
                    else if (node !== tree) token(() => writer.push("(1, '=', 1)"));
                    break;
                }
                for (let index = 1; index < node.children.length; index++) stringToken(node.kind === "and" ? "&" : "|");
                node.children.forEach(visit);
                break;
        }
    }
    visit(tree);
    writer.push("]");
    return writer.finish();
}

export const RESERVED_EXPRESSION_FIELDS = new Set([
    "False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del",
    "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal",
    "not", "or", "pass", "raise", "return", "try", "while", "with", "yield", "__debug__",
]);
export function admitExpressionField(path, offset = 0) {
    if (RESERVED_EXPRESSION_FIELDS.has(path)) throw new AuthoringError(`Expression field ${path} is a reserved identifier and cannot be authored.`, offset, false, "unsupported");
}
export const EXPRESSION_OPERATORS = new Set(["==", "!=", "<", ">", "<=", ">=", "in", "not in", "is", "is not"]);
function expressionCompatible(operator, value) {
    if (!EXPRESSION_OPERATORS.has(operator)) throw new AuthoringError(`Expression operator ${operator} is outside the authoring grammar.`, 0, false, "unsupported");
    if ((operator === "in" || operator === "not in") && value.kind !== "list" && value.kind !== "tuple") throw new AuthoringError("Expression membership requires a list or tuple literal.");
    if ((operator === "is" || operator === "is not") && value.kind !== "none" && value.kind !== "boolean") {
        throw new AuthoringError("Expression identity requires None or a boolean literal.", 0, false, "unsupported");
    }
}
/** Author field/literal expressions locally; never evaluate a field or its truthiness. */
export function parseExpressionSource(source, allowedFields, limits) {
    const admission = resolveTreeLimits(limits);
    if (typeof source !== "string") throw new AuthoringError("Authored source must be text.");
    const fieldError = () => { throw new AuthoringError("Expression fields must be an array of at most 1024 technical names."); };
    if (!Array.isArray(allowedFields) || Object.getPrototypeOf(allowedFields) !== Array.prototype || allowedFields.length > 1024 || Reflect.ownKeys(allowedFields).length !== allowedFields.length + 1) fieldError();
    let fieldBytes = 0;
    for (let index = 0; index < allowedFields.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(allowedFields, String(index));
        if (!descriptor || !Object.hasOwn(descriptor, "value") || typeof descriptor.value !== "string" || descriptor.value.length > 1024) fieldError();
        fieldBytes += byteLength(descriptor.value);
        if (fieldBytes > 65536) fieldError();
    }
    try {
        const reader = new AuthoringReader(source, { ...admission, depth: 32 });
        let parentheses = 0;
        function sourceDepth(depth) {
            if (depth > 64) throw new AuthoringError("Expression source exceeds 64 recursive levels.", reader.offset, true);
        }
        const fields = new Set(allowedFields);
        let nextId = 0;
        const id = () => { reader.charge(); return `n${nextId++}`; };
        const unsupported = () => reader.error("Expression is outside the authoring grammar.", "unsupported");
        function parseOr(depth) {
            sourceDepth(depth);
            const children = [parseAnd(depth)];
            while (reader.word("or")) children.push(parseAnd(depth));
            return children.length === 1 ? children[0] : { id: id(), kind: "or", children };
        }
        function parseAnd(depth) {
            sourceDepth(depth);
            const children = [parseNot(depth)];
            while (reader.word("and")) children.push(parseNot(depth));
            return children.length === 1 ? children[0] : { id: id(), kind: "and", children };
        }
        function parseNot(depth) {
            sourceDepth(depth);
            if (reader.word("not")) return { id: id(), kind: "not", child: parseNot(depth + 1) };
            return atom(depth);
        }
        function atom(depth) {
            sourceDepth(depth);
            if (reader.consume("(")) {
                if (++parentheses > 32) throw new AuthoringError("Expression source exceeds 32 parenthesis levels.", reader.offset, true);
                const node = parseOr(depth + 1);
                if (!reader.consume(")")) reader.error("Expected closing expression parenthesis.");
                parentheses--;
                return node;
            }
            if (reader.word("True")) return { id: id(), kind: "constant", value: true };
            if (reader.word("False")) return { id: id(), kind: "constant", value: false };
            reader.skip();
            const match = /^[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)*/.exec(source.slice(reader.offset));
            if (!match) {
                if (reader.peek() === "") reader.error("Expected an expression operand.");
                return unsupported();
            }
            const path = match[0];
            reader.offset += path.length;
            if (reader.peek() === "(") unsupported();
            if (path.includes(".")) reader.error("Expression authoring does not traverse relations.", "unsupported");
            admitExpressionField(path, reader.offset - path.length);
            if (!fields.has(path)) reader.error(`Expression field ${path} is not declared for this editor.`, "unsupported");
            let operator;
            for (const candidate of ["==", "!=", "<=", ">=", "<", ">"]) {
                if (reader.consume(candidate)) { operator = candidate; break; }
            }
            if (!operator) {
                if (reader.word("in")) operator = "in";
                else if (reader.word("not")) { if (!reader.word("in")) unsupported(); operator = "not in"; }
                else if (reader.word("is")) operator = reader.word("not") ? "is not" : "is";
            }
            if (!operator) return { id: id(), kind: "field", path };
            let value;
            try { value = reader.literal(1); }
            catch (error) {
                if (error instanceof AuthoringError && error.kind === "unsupported") unsupported();
                throw error;
            }
            expressionCompatible(operator, value);
            return { id: id(), kind: "condition", path, operator, value };
        }
        const tree = parseOr(1);
        if (reader.peek() !== "") unsupported();
        validateConditionTree(tree, admission);
        return { status: "supported", source, tree };
    } catch (error) {
        return codecFailure(source, error);
    }
}
/** Serialize with precedence parentheses so bare operands and NOT retain their semantics. */
export function serializeExpressionTree(tree, limits) {
    validateConditionTree(tree, limits);
    const writer = new AuthoringWriter(limits);
    function precedence(node) { return node.kind === "or" ? 1 : node.kind === "and" ? 2 : node.kind === "not" ? 3 : 4; }
    function visit(node, outer = 0) {
        const own = precedence(node);
        if (own < outer) writer.push("(");
        switch (node.kind) {
            case "constant": writer.push(node.value ? "True" : "False"); break;
            case "field":
                if (node.path.includes(".")) throw new AuthoringError("Expression authoring does not traverse relations.", 0, false, "unsupported");
                admitExpressionField(node.path);
                writer.push(node.path);
                break;
            case "condition":
                if (node.path.includes(".")) throw new AuthoringError("Expression authoring does not traverse relations.", 0, false, "unsupported");
                admitExpressionField(node.path);
                expressionCompatible(node.operator, node.value);
                writer.push(`${node.path} ${node.operator} `);
                writeConditionLiteral(node.value, writer);
                break;
            case "not":
                writer.push("not ");
                visit(node.child, own);
                break;
            case "and":
            case "or":
                if (node.children.length === 0) writer.push(node.kind === "and" ? "True" : "False");
                node.children.forEach((child, index) => {
                    if (index > 0) writer.push(` ${node.kind} `);
                    visit(child, own);
                });
                break;
        }
        if (own < outer) writer.push(")");
    }
    visit(tree);
    return writer.finish();
}

// ---- compact expression value model & evaluator (web/packages/expr subset) -------------
const NONE_VALUE = Object.freeze({ kind: "none" });
const TRUE_VALUE = Object.freeze({ kind: "bool", value: true });
const FALSE_VALUE = Object.freeze({ kind: "bool", value: false });
export { NONE_VALUE as NONE, TRUE_VALUE as TRUE, FALSE_VALUE as FALSE };
export function boolVal(value) { return { kind: "bool", value: Boolean(value) }; }
export function intVal(value) { return { kind: "int", value: typeof value === "bigint" ? value : BigInt(value) }; }
export function floatVal(value) { return { kind: "float", value: Number(value) }; }
export function strVal(value) { return { kind: "str", value: String(value) }; }
export function listVal(items) { return { kind: "list", items: [...items] }; }
export function tupleVal(items) { return { kind: "tuple", items: [...items] }; }
export function dictVal(entries) { return { kind: "dict", entries: [...entries] }; }
export function bytesVal(value) { return { kind: "bytes", value }; }
export function callableVal(name, call, qualname) { return { kind: "callable", name, qualname: qualname ?? name, call }; }

const I64_MIN = -9223372036854775808n;
const I64_MAX = 9223372036854775807n;
export function isTruthy(value) {
    switch (value?.kind) {
        case "none": return false;
        case "bool": return value.value;
        case "int": return value.value !== 0n;
        case "float": return value.value !== 0 && !Number.isNaN(value.value);
        case "str": return value.value.length > 0;
        case "bytes": return value.value.length > 0;
        case "list":
        case "tuple": return value.items.length > 0;
        case "dict": return value.entries.length > 0;
        default: return true;
    }
}
function exprTypeName(value) {
    switch (value.kind) {
        case "none": return "NoneType";
        case "bool": return "bool";
        case "int": return "int";
        case "float": return "float";
        case "str": return "str";
        case "bytes": return "bytes";
        case "list": return "list";
        case "tuple": return "tuple";
        case "dict": return "dict";
        case "callable": return "builtin_function_or_method";
        default: return value.kind;
    }
}
function looksLikeExprValue(value) {
    return value !== null && typeof value === "object" && typeof value.kind === "string"
        && ["none", "bool", "int", "float", "str", "bytes", "list", "tuple", "dict", "callable"].includes(value.kind);
}
function coerceExprValue(value) {
    if (looksLikeExprValue(value)) return value;
    if (value === null || value === undefined) return NONE_VALUE;
    if (value === false) return FALSE_VALUE;
    if (typeof value === "boolean") return boolVal(value);
    if (typeof value === "string") return strVal(value);
    if (typeof value === "bigint") return intVal(value);
    if (typeof value === "number") return Number.isSafeInteger(value) ? intVal(value) : floatVal(value);
    if (Array.isArray(value)) return listVal(value.map(coerceExprValue));
    if (typeof value === "object") return dictVal(Object.entries(value).map(([key, item]) => [strVal(key), coerceExprValue(item)]));
    throw new ClientError("validation", "Unsupported expression value.");
}
function decodeFloatBits(hex) {
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);
    view.setBigUint64(0, BigInt("0x" + hex));
    return view.getFloat64(0);
}
function exprInt(value) {
    if (value.kind === "int") return value.value;
    if (value.kind === "bool") return value.value ? 1n : 0n;
    return null;
}
function exprNumber(value) {
    if (value.kind === "int") return Number(value.value);
    if (value.kind === "float") return value.value;
    if (value.kind === "bool") return value.value ? 1 : 0;
    return null;
}
function checkI64(value) {
    if (value < I64_MIN || value > I64_MAX) throw new Error("integer result does not fit in 64 bits");
    return value;
}
function valuesEqual(a, b) {
    if (a.kind === "bool" || b.kind === "bool") {
        const an = exprNumber(a), bn = exprNumber(b);
        if (an !== null && bn !== null) return an === bn;
    }
    if ((a.kind === "int" || a.kind === "float") && (b.kind === "int" || b.kind === "float")) return exprNumber(a) === exprNumber(b);
    if (a.kind !== b.kind) return false;
    switch (a.kind) {
        case "none": return true;
        case "bool": case "str": return a.value === b.value;
        case "int": return a.value === b.value;
        case "float": return a.value === b.value;
        case "bytes": return a.value.length === b.value.length && a.value.every((v, i) => v === b.value[i]);
        case "list": case "tuple": return a.items.length === b.items.length && a.items.every((item, i) => valuesEqual(item, b.items[i]));
        case "dict": return a.entries.length === b.entries.length && a.entries.every(([key, item]) => {
            const found = b.entries.find(([other]) => valuesEqual(key, other));
            return found !== undefined && valuesEqual(item, found[1]);
        });
        default: return a === b;
    }
}
function compareValues(a, b) {
    const an = exprNumber(a), bn = exprNumber(b);
    if (an !== null && bn !== null && (a.kind !== "str" && b.kind !== "str")) return an < bn ? -1 : an > bn ? 1 : 0;
    if (a.kind === "str" && b.kind === "str") return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
    if ((a.kind === "list" || a.kind === "tuple") && a.kind === b.kind) {
        const length = Math.min(a.items.length, b.items.length);
        for (let i = 0; i < length; i++) { const cmp = compareValues(a.items[i], b.items[i]); if (cmp) return cmp; }
        return a.items.length < b.items.length ? -1 : a.items.length > b.items.length ? 1 : 0;
    }
    throw new Error(`'<' not supported between instances of '${exprTypeName(a)}' and '${exprTypeName(b)}'`);
}
function applyCompare(op, left, right) {
    switch (op) {
        case "eq": return valuesEqual(left, right);
        case "not_eq": return !valuesEqual(left, right);
        case "lt": return compareValues(left, right) < 0;
        case "lt_e": return compareValues(left, right) <= 0;
        case "gt": return compareValues(left, right) > 0;
        case "gt_e": return compareValues(left, right) >= 0;
        case "in": return containsValue(right, left);
        case "not_in": return !containsValue(right, left);
        case "is": return isIdentical(left, right);
        case "is_not": return !isIdentical(left, right);
        default: throw new Error(`unknown comparison operator: ${op}`);
    }
}
function containsValue(container, item) {
    switch (container.kind) {
        case "list": case "tuple": return container.items.some((candidate) => valuesEqual(candidate, item));
        case "dict": return container.entries.some(([key]) => valuesEqual(key, item));
        case "str": return item.kind === "str" && container.value.includes(item.value);
        default: throw new Error(`argument of type '${exprTypeName(container)}' is not iterable`);
    }
}
function isIdentical(left, right) {
    if (left.kind === "none" || right.kind === "none") return left.kind === "none" && right.kind === "none";
    if (left.kind === "bool" && right.kind === "bool") return left.value === right.value;
    return left === right || (left.kind === "int" && right.kind === "int" && left.value === right.value && left.value >= -5n && left.value <= 256n);
}
function numericPair(left, right, opName) {
    const li = exprInt(left), ri = exprInt(right);
    if (li !== null && ri !== null) return { float: false, a: li, b: ri };
    const ln = exprNumber(left), rn = exprNumber(right);
    if (ln !== null && rn !== null) return { float: true, a: ln, b: rn };
    throw new Error(`unsupported operand type(s) for ${opName}: '${exprTypeName(left)}' and '${exprTypeName(right)}'`);
}
function applyBinary(op, left, right) {
    if (op === "add") {
        if (left.kind === "str" && right.kind === "str") return strVal(left.value + right.value);
        if (left.kind === "list" && right.kind === "list") return listVal([...left.items, ...right.items]);
        if (left.kind === "tuple" && right.kind === "tuple") return tupleVal([...left.items, ...right.items]);
    }
    if (op === "mult") {
        if (left.kind === "str" && (exprInt(right) !== null)) return strVal(left.value.repeat(Math.max(0, Number(exprInt(right)))));
        if (right.kind === "str" && (exprInt(left) !== null)) return strVal(right.value.repeat(Math.max(0, Number(exprInt(left)))));
    }
    if (["bit_and", "bit_or", "bit_xor", "l_shift", "r_shift"].includes(op)) {
        const a = exprInt(left), b = exprInt(right);
        if (a === null || b === null) throw new Error(`unsupported operand type(s) for ${op}`);
        if (op === "bit_and") return intVal(checkI64(a & b));
        if (op === "bit_or") return intVal(checkI64(a | b));
        if (op === "bit_xor") return intVal(checkI64(a ^ b));
        if (op === "l_shift") return intVal(checkI64(a << b));
        return intVal(checkI64(a >> b));
    }
    const { float, a, b } = numericPair(left, right, op);
    if (op === "add") return float ? floatVal(a + b) : intVal(checkI64(a + b));
    if (op === "sub") return float ? floatVal(a - b) : intVal(checkI64(a - b));
    if (op === "mult") return float ? floatVal(a * b) : intVal(checkI64(a * b));
    if (op === "div") {
        if (b === 0 || (typeof b === "bigint" && b === 0n)) throw new Error("division by zero");
        return floatVal(float ? a / b : Number(a) / Number(b));
    }
    if (op === "floor_div") {
        if (b === 0 || (typeof b === "bigint" && b === 0n)) throw new Error("integer division or modulo by zero");
        if (float) return floatVal(Math.floor(a / b));
        let q = a / b, r = a % b;
        if ((r > 0n && b < 0n) || (r < 0n && b > 0n)) q -= 1n;
        return intVal(checkI64(q));
    }
    if (op === "mod") {
        if (b === 0 || (typeof b === "bigint" && b === 0n)) throw new Error("integer modulo by zero");
        if (float) {
            const mod = a % b;
            return floatVal(mod !== 0 && ((mod < 0 && b > 0) || (mod > 0 && b < 0)) ? mod + b : mod);
        }
        let q = a / b, r = a % b;
        if ((r > 0n && b < 0n) || (r < 0n && b > 0n)) q -= 1n;
        return intVal(checkI64(a - q * b));
    }
    if (op === "pow") {
        if (float) return floatVal(a ** b);
        if (b < 0n) return floatVal(Number(a) ** Number(b));
        if (b > 10000n) throw new Error("exponent too large");
        return intVal(checkI64(a ** b));
    }
    throw new Error(`unknown binary operator: ${op}`);
}
function applyUnary(op, operand) {
    if (op === "not") return boolVal(!isTruthy(operand));
    if (op === "u_add") {
        const i = exprInt(operand);
        if (i !== null) return intVal(i);
        if (operand.kind === "float") return operand;
        throw new Error(`bad operand type for unary +: '${exprTypeName(operand)}'`);
    }
    if (op === "u_sub") {
        const i = exprInt(operand);
        if (i !== null) return intVal(checkI64(-i));
        if (operand.kind === "float") return floatVal(Object.is(operand.value, 0) ? -0 : -operand.value);
        throw new Error(`bad operand type for unary -: '${exprTypeName(operand)}'`);
    }
    if (op === "invert") {
        const i = exprInt(operand);
        if (i !== null) return intVal(checkI64(~i));
        throw new Error(`bad operand type for unary ~: '${exprTypeName(operand)}'`);
    }
    throw new Error(`unknown unary operator: ${op}`);
}
function strReprValue(value) {
    switch (value.kind) {
        case "none": return "None";
        case "bool": return value.value ? "True" : "False";
        case "int": return value.value.toString();
        case "float": return Object.is(value.value, -0) ? "-0.0" : String(value.value);
        case "str": return value.value;
        case "list": return `[${value.items.map(strReprValue).join(", ")}]`;
        case "tuple": return `(${value.items.map(strReprValue).join(", ")}${value.items.length === 1 ? "," : ""})`;
        case "dict": return `{${value.entries.map(([k, v]) => `${strReprValue(k)}: ${strReprValue(v)}`).join(", ")}}`;
        default: return `<${exprTypeName(value)}>`;
    }
}
function strMethod(value, attr) {
    const s = value.value;
    if (attr === "lower") return callableVal("lower", () => strVal(s.toLowerCase()));
    if (attr === "upper") return callableVal("upper", () => strVal(s.toUpperCase()));
    if (attr === "strip") return callableVal("strip", () => strVal(s.trim()));
    if (attr === "startswith") return callableVal("startswith", (args) => boolVal(args[0]?.kind === "str" && s.startsWith(args[0].value)));
    if (attr === "endswith") return callableVal("endswith", (args) => boolVal(args[0]?.kind === "str" && s.endsWith(args[0].value)));
    return null;
}
function dictAttr(value, attr) {
    if (attr === "get") {
        return callableVal("get", (args) => {
            if (args.length < 1) throw new Error("get expected at least 1 argument, got 0");
            const found = value.entries.find(([key]) => valuesEqual(key, args[0]));
            return found ? found[1] : (args[1] ?? NONE_VALUE);
        }, "dict.get");
    }
    if (attr === "keys") return callableVal("keys", () => listVal(value.entries.map(([key]) => key)), "dict.keys");
    if (attr === "values") return callableVal("values", () => listVal(value.entries.map(([, item]) => item)), "dict.values");
    if (attr === "items") return callableVal("items", () => listVal(value.entries.map(([key, item]) => tupleVal([key, item]))), "dict.items");
    return null;
}
function getAttribute(value, attr) {
    if (value.kind === "dict") {
        const method = dictAttr(value, attr);
        if (method) return method;
        const found = value.entries.find(([key]) => key.kind === "str" && key.value === attr);
        if (found) return found[1];
    }
    if ((value.kind === "list" || value.kind === "tuple" || value.kind === "str" || value.kind === "bytes") && attr === "length") {
        const length = value.kind === "str" ? Array.from(value.value).length
            : value.kind === "bytes" ? value.value.length : value.items.length;
        return intVal(BigInt(length));
    }
    if (value.kind === "str") { const method = strMethod(value, attr); if (method) return method; }
    throw new Error(`'${exprTypeName(value)}' object has no attribute '${attr}'`);
}
function sequenceItems(value) {
    if (value.kind === "list" || value.kind === "tuple") return value.items;
    if (value.kind === "str") return Array.from(value.value, (ch) => strVal(ch));
    if (value.kind === "bytes") return Array.from(value.value, (b) => intVal(BigInt(b)));
    return null;
}
function subscriptValue(value, key) {
    if (value.kind === "dict") {
        const found = value.entries.find(([k]) => valuesEqual(k, key));
        if (!found) throw new Error(`KeyError: ${strReprValue(key)}`);
        return found[1];
    }
    if (value.kind === "str" && key.kind === "int") {
        const chars = Array.from(value.value);
        let index = Number(key.value);
        if (index < 0) index += chars.length;
        if (index < 0 || index >= chars.length) throw new Error("string index out of range");
        return strVal(chars[index]);
    }
    const items = value.kind === "list" || value.kind === "tuple" ? value.items : null;
    if (items && key.kind === "int") {
        let index = Number(key.value);
        if (index < 0) index += items.length;
        if (index < 0 || index >= items.length) throw new Error("list index out of range");
        return items[index];
    }
    throw new Error(`'${exprTypeName(value)}' object is not subscriptable`);
}
function stripValue(value, start, end, step) {
    let items = sequenceItems(value);
    if (!items) throw new Error(`'${exprTypeName(value)}' object is not subscriptable`);
    const n = items.length;
    let st = step === undefined ? 1 : step;
    if (st === 0) throw new Error("slice step cannot be zero");
    let lower = start === undefined || start.kind === "none" ? null : exprInt(start);
    let upper = end === undefined || end.kind === "none" ? null : exprInt(end);
    if ((lower === null && start !== undefined && start.kind !== "none") || (upper === null && end !== undefined && end.kind !== "none")) throw new Error("slice indices must be integers or None");
    const result = [];
    if (st > 0) {
        let i = lower === null ? 0 : Number(lower);
        let stop = upper === null ? n : Number(upper);
        if (i < 0) i += n;
        if (stop < 0) stop += n;
        i = Math.max(0, i); stop = Math.min(n, stop);
        for (; i < stop; i += st) result.push(items[i]);
    } else {
        let i = lower === null ? n - 1 : Number(lower);
        let stop = upper === null ? -1 : Number(upper);
        if (i < 0) i += n;
        if (stop < 0) stop += n;
        i = Math.min(n - 1, i);
        for (; i > stop; i += st) result.push(items[i]);
    }
    if (value.kind === "str") return strVal(result.map((item) => item.value).join(""));
    if (value.kind === "tuple") return tupleVal(result);
    if (value.kind === "list") return listVal(result);
    return bytesVal(Uint8Array.from(result.map((item) => Number(item.value))));
}
function builtinCallable(name) {
    switch (name) {
        case "bool": return callableVal("bool", (args) => boolVal(args.length ? isTruthy(args[0]) : false));
        case "int": return callableVal("int", (args) => {
            if (!args.length) return intVal(0n);
            const arg = args[0];
            if (arg.kind === "int") return arg;
            if (arg.kind === "bool") return intVal(arg.value ? 1n : 0n);
            if (arg.kind === "float") return intVal(BigInt(Math.trunc(arg.value)));
            if (arg.kind === "str") {
                if (!/^[+-]?[0-9]+$/.test(arg.value.trim())) throw new Error(`invalid literal for int(): ${"'" + arg.value + "'"}`);
                return intVal(checkI64(BigInt(arg.value.trim())));
            }
            throw new Error(`int() argument must be a string or a number, not '${exprTypeName(arg)}'`);
        });
        case "float": return callableVal("float", (args) => {
            if (!args.length) return floatVal(0);
            const arg = args[0];
            if (arg.kind === "float") return arg;
            if (arg.kind === "int") return floatVal(Number(arg.value));
            if (arg.kind === "bool") return floatVal(arg.value ? 1 : 0);
            if (arg.kind === "str") {
                if (!arg.value.trim()) throw new Error("could not convert string to float: ''");
                const num = Number(arg.value.trim());
                if (Number.isNaN(num) && !/^[+-]?nan$/i.test(arg.value.trim())) throw new Error(`could not convert string to float: '${arg.value}'`);
                return floatVal(num);
            }
            throw new Error(`float() argument must be a string or a number, not '${exprTypeName(arg)}'`);
        });
        case "str": return callableVal("str", (args) => strVal(args.length ? strReprValue(args[0]) : ""));
        case "len": return callableVal("len", (args) => {
            const arg = args[0];
            if (!arg) throw new Error("len() takes exactly one argument (0 given)");
            if (arg.kind === "str") return intVal(Array.from(arg.value).length);
            if (arg.kind === "bytes") return intVal(arg.value.length);
            if (arg.kind === "list" || arg.kind === "tuple") return intVal(arg.items.length);
            if (arg.kind === "dict") return intVal(arg.entries.length);
            throw new Error(`object of type '${exprTypeName(arg)}' has no len()`);
        });
        case "abs": return callableVal("abs", (args) => {
            const arg = args[0];
            const i = exprInt(arg);
            if (i !== null) return intVal(i < 0n ? checkI64(-i) : i);
            if (arg?.kind === "float") return floatVal(Math.abs(arg.value));
            throw new Error(`bad operand type for abs(): '${exprTypeName(arg)}'`);
        });
        case "min": case "max": return callableVal(name, (args) => {
            let items = args;
            if (args.length === 1 && (args[0].kind === "list" || args[0].kind === "tuple")) items = args[0].items;
            if (!items.length) throw new Error(`${name}() arg is an empty sequence`);
            let best = items[0];
            for (const item of items.slice(1)) {
                const cmp = compareValues(item, best);
                if (name === "min" ? cmp < 0 : cmp > 0) best = item;
            }
            return best;
        });
        default: return null;
    }
}
/** Compact evaluator for the admitted wire AST subset (names, literals, ops, calls, access). */
export function evalExpressionAst(ast, context = {}) {
    if (!ast || !Array.isArray(ast.nodes) || !ast.nodes.length) throw new Error("Invalid expression AST.");
    const names = context.names && typeof context.names === "object" ? context.names : context;
    const steps = { count: 0 };
    function tick() { if (++steps.count > 200000) throw new Error("Expression evaluation exceeded its step limit."); }
    function resolveName(name) {
        if (Object.hasOwn(names, name)) return coerceExprValue(names[name]);
        if (name === "True") return TRUE_VALUE;
        if (name === "False") return FALSE_VALUE;
        if (name === "None") return NONE_VALUE;
        if (name === "today" || name === "now") {
            if (Object.hasOwn(context, name)) return coerceExprValue(context[name]);
        }
        const builtin = builtinCallable(name);
        if (builtin) return builtin;
        throw new Error(`name '${name}' is not defined`);
    }
    function evalNode(index, depth) {
        tick();
        if (depth > 128) throw new Error("Expression evaluation exceeds its depth limit.");
        if (!Number.isSafeInteger(index) || index < 0 || index >= ast.nodes.length) throw new Error("Invalid expression node reference.");
        const node = ast.nodes[index];
        switch (node.kind) {
            case "literal": {
                const literal = node.value;
                switch (literal.kind) {
                    case "none": return NONE_VALUE;
                    case "bool": return boolVal(literal.value);
                    case "int": return intVal(BigInt(literal.value));
                    case "float": return floatVal(decodeFloatBits(literal.value));
                    case "str": return strVal(literal.value);
                    case "bytes": return bytesVal(Uint8Array.from(literal.value));
                    default: throw new Error(`Unsupported literal kind: ${literal.kind}.`);
                }
            }
            case "name": return resolveName(node.name);
            case "unary": return applyUnary(node.op, evalNode(node.operand, depth + 1));
            case "binary": {
                const left = evalNode(node.left, depth + 1);
                const right = evalNode(node.right, depth + 1);
                return applyBinary(node.op, left, right);
            }
            case "bool_op": {
                if (node.op === "and") {
                    let last = TRUE_VALUE;
                    for (const index of node.values) { last = evalNode(index, depth + 1); if (!isTruthy(last)) return last; }
                    return last;
                }
                let last = FALSE_VALUE;
                for (const index of node.values) { last = evalNode(index, depth + 1); if (isTruthy(last)) return last; }
                return last;
            }
            case "compare": {
                let left = evalNode(node.left, depth + 1);
                for (let i = 0; i < node.ops.length; i++) {
                    const right = evalNode(node.comparators[i], depth + 1);
                    if (!applyCompare(node.ops[i], left, right)) return FALSE_VALUE;
                    left = right;
                }
                return TRUE_VALUE;
            }
            case "if_exp": return isTruthy(evalNode(node.test, depth + 1)) ? evalNode(node.body, depth + 1) : evalNode(node.orelse, depth + 1);
            case "attribute": return getAttribute(evalNode(node.value, depth + 1), node.attr);
            case "subscript": {
                const value = evalNode(node.value, depth + 1);
                const slice = node.slice;
                if (slice.kind === "index") return subscriptValue(value, evalNode(slice.value, depth + 1));
                if (slice.kind === "slice") {
                    const lower = slice.lower === null ? undefined : evalNode(slice.lower, depth + 1);
                    const upper = slice.upper === null ? undefined : evalNode(slice.upper, depth + 1);
                    const step = slice.step === null ? undefined : evalNode(slice.step, depth + 1);
                    return stripValue(value, lower, upper, step);
                }
                throw new Error(`Unsupported subscript kind: ${slice.kind}.`);
            }
            case "call": {
                const fn = evalNode(node.func, depth + 1);
                if (fn.kind !== "callable") throw new Error(`'${exprTypeName(fn)}' object is not callable`);
                const args = node.args.map((index) => evalNode(index, depth + 1));
                const kwargs = {};
                for (const keyword of node.keywords ?? []) kwargs[keyword.name] = evalNode(keyword.value, depth + 1);
                return fn.call(args, kwargs);
            }
            case "list": return listVal(node.items.map((index) => evalNode(index, depth + 1)));
            case "tuple": return tupleVal(node.items.map((index) => evalNode(index, depth + 1)));
            case "dict": return dictVal(node.items.map(([key, value]) => [evalNode(key, depth + 1), evalNode(value, depth + 1)]));
            default: throw new Error(`Unsupported expression node: ${node.kind}.`);
        }
    }
    return evalNode(ast.nodes.length - 1, 0);
}
/** Structural admission of the wire AST document `{ schema: 1, nodes: [...] }`. */
export function validateExpressionDocument(document) {
    const bad = (message = "Invalid expression document.") => { throw new ClientError("validation", message); };
    if (document === null || typeof document !== "object" || Array.isArray(document)) bad();
    const keys = Object.keys(document);
    if (keys.length !== 2 || !Object.hasOwn(document, "schema") || !Object.hasOwn(document, "nodes")) bad();
    if (document.schema !== 1) bad("Unsupported expression schema version.");
    const nodes = document.nodes;
    if (!Array.isArray(nodes) || nodes.length < 1 || nodes.length > 65536) bad();
    const parents = new Array(nodes.length).fill(0);
    const heights = new Array(nodes.length).fill(0);
    const unaryOps = ["u_add", "u_sub", "not", "invert"];
    const binaryOps = ["add", "sub", "mult", "div", "floor_div", "mod", "pow", "bit_and", "bit_or", "bit_xor", "l_shift", "r_shift"];
    const compareOps = ["eq", "not_eq", "lt", "lt_e", "gt", "gt_e", "in", "not_in", "is", "is_not"];
    const requireRecord = (value) => { if (value === null || typeof value !== "object" || Array.isArray(value)) bad(); return value; };
    for (let index = 0; index < nodes.length; index++) {
        const node = requireRecord(nodes[index]);
        const edge = (value) => {
            if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value >= index) bad();
            parents[value]++;
            return heights[value];
        };
        let maximum = 0;
        const edges = (list) => {
            if (!Array.isArray(list)) bad();
            for (const child of list) maximum = Math.max(maximum, edge(child));
        };
        switch (node.kind) {
            case "literal": {
                const literal = requireRecord(node.value);
                if (literal.kind === "none") { if (Object.hasOwn(literal, "value")) bad(); break; }
                if (!["bool", "int", "float", "str", "bytes"].includes(literal.kind)) bad();
                if (literal.kind === "bool" && typeof literal.value !== "boolean") bad();
                if (literal.kind === "int") {
                    if (typeof literal.value !== "string" || literal.value.length > 20 || !/^(?:0|-?[1-9][0-9]*)$/.test(literal.value)) bad();
                    const number = BigInt(literal.value);
                    if (number < I64_MIN || number > I64_MAX) bad();
                }
                if (literal.kind === "float" && (typeof literal.value !== "string" || !/^[0-9a-f]{16}$/.test(literal.value))) bad();
                if (literal.kind === "str" && typeof literal.value !== "string") bad();
                if (literal.kind === "bytes" && (!Array.isArray(literal.value) || literal.value.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255))) bad();
                break;
            }
            case "name": if (typeof node.name !== "string") bad(); break;
            case "unary": if (!unaryOps.includes(node.op)) bad(); maximum = Math.max(maximum, edge(node.operand)); break;
            case "binary": if (!binaryOps.includes(node.op)) bad(); maximum = Math.max(maximum, edge(node.left), edge(node.right)); break;
            case "bool_op": {
                if (!["and", "or"].includes(node.op)) bad();
                if (!Array.isArray(node.values) || node.values.length < 2) bad();
                edges(node.values);
                break;
            }
            case "compare": {
                if (!Array.isArray(node.ops) || !Array.isArray(node.comparators) || !node.ops.length || node.ops.length !== node.comparators.length) bad();
                if (node.ops.some((op) => !compareOps.includes(op))) bad();
                maximum = Math.max(maximum, edge(node.left));
                edges(node.comparators);
                break;
            }
            case "if_exp": maximum = Math.max(maximum, edge(node.test), edge(node.body), edge(node.orelse)); break;
            case "attribute": if (typeof node.attr !== "string") bad(); maximum = Math.max(maximum, edge(node.value)); break;
            case "subscript": {
                maximum = Math.max(maximum, edge(node.value));
                const slice = requireRecord(node.slice);
                if (slice.kind === "index") maximum = Math.max(maximum, edge(slice.value));
                else if (slice.kind === "slice") {
                    for (const key of ["lower", "upper", "step"]) if (slice[key] !== null && slice[key] !== undefined) maximum = Math.max(maximum, edge(slice[key]));
                } else bad();
                break;
            }
            case "call": {
                maximum = Math.max(maximum, edge(node.func));
                edges(node.args);
                if (!Array.isArray(node.keywords)) bad();
                for (const keyword of node.keywords) {
                    const record = requireRecord(keyword);
                    if (typeof record.name !== "string") bad();
                    maximum = Math.max(maximum, edge(record.value));
                }
                break;
            }
            case "list": case "tuple": edges(node.items); break;
            case "dict": {
                if (!Array.isArray(node.items)) bad();
                for (const item of node.items) {
                    if (!Array.isArray(item) || item.length !== 2) bad();
                    maximum = Math.max(maximum, edge(item[0]), edge(item[1]));
                }
                break;
            }
            case "walrus": if (typeof node.name !== "string") bad(); maximum = Math.max(maximum, edge(node.value)); break;
            case "starred": maximum = Math.max(maximum, edge(node.value)); break;
            default: bad();
        }
        heights[index] = 1 + maximum;
        if (heights[index] > 100) bad("Expression AST depth exceeds 100.");
    }
    for (let index = 0; index + 1 < nodes.length; index++) if (parents[index] !== 1) bad();
    return Object.freeze({ nodes, height: heights[nodes.length - 1] });
}
/** Validate a JSON-safe expression document as `parseBoundedJson` + `decodeAst` do for options. */
export function decodeExpressionAst(document) { return validateExpressionDocument(document); }

// ========================================================================================
// GROUP: fields & relations -- field-relations.ts / field-modifiers.ts / buttons.ts helper
// ========================================================================================
/** Convert plain record values to ExprValue with the relation conversion budget. */
export function expressionValue(value, depth = 0, budget = { nodes: 0, bytes: 0 }) {
    budget.nodes++;
    if (typeof value === "string") budget.bytes += byteLength(value);
    if (budget.nodes > 4096 || budget.bytes > 262144) throw new ClientError("validation", "Relation expression inputs exceed 4096 nodes or 262144 bytes.");
    if (depth > 16) throw new ClientError("validation", "Relation context nesting exceeds 16 levels.");
    if (value === null || value === undefined) return NONE_VALUE;
    if (value === false) return FALSE_VALUE;
    if (typeof value === "boolean") return boolVal(value);
    if (typeof value === "string") return strVal(value);
    if (typeof value === "number" && Number.isFinite(value)) return Number.isSafeInteger(value) ? intVal(value) : floatVal(value);
    if (Array.isArray(value) && value.length <= 4096) return listVal(value.map((item) => expressionValue(item, depth + 1, budget)));
    if (typeof value === "object" && value !== null && Object.keys(value).length <= 4096) {
        if ("id" in value && typeof value.id === "number" && Number.isSafeInteger(value.id)) return intVal(value.id);
        return dictVal(Object.entries(value).map(([key, item]) => { budget.bytes += byteLength(key); return [strVal(key), expressionValue(item, depth + 1, budget)]; }));
    }
    throw new ClientError("validation", "Unsupported relation expression value.");
}
/** Convert an evaluated ExprValue back to plain JSON data; non-finite/unsafe results refuse. */
export function jsonValue(value, depth = 0) {
    if (depth > 16) throw new ClientError("validation", "Relation expression result exceeds 16 levels.");
    switch (value.kind) {
        case "none": return null;
        case "bool": case "str": return value.value;
        case "float": if (!Number.isFinite(value.value)) throw new ClientError("validation", "Relation expression returned a nonfinite number."); return value.value;
        case "int": { const number = Number(value.value); if (!Number.isSafeInteger(number)) throw new ClientError("validation", "Relation expression returned an unsafe integer."); return number; }
        case "tuple": case "list": return value.items.map((item) => jsonValue(item, depth + 1));
        case "dict": {
            const result = Object.create(null);
            for (const [key, item] of value.entries) {
                if (key.kind !== "str") throw new ClientError("validation", "Relation context keys must be text.");
                result[key.value] = jsonValue(item, depth + 1);
            }
            return result;
        }
        default: throw new ClientError("validation", "Relation expression returned an unsupported value.");
    }
}
/** Constant context AST without free names; undefined when it reads a record value. */
export function constantRelationContext(field) {
    if (!field.relation || !field.options?.context) return undefined;
    const ast = decodeExpressionAst(field.options.context);
    if (ast.nodes.some((node) => node.kind === "name")) return undefined;
    const value = jsonValue(evalExpressionAst(ast, { names: Object.create(null) }));
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new ClientError("validation", "Relation context must evaluate to a dictionary.");
    return value;
}
/** Effective domain and context are shared by autocomplete and the existing expanded picker. */
export function relationQuery(field, values, context, fields = [], parts = "both") {
    const documents = {
        domain: parts === "both" && field.options?.domain ? decodeExpressionAst(field.options.domain) : undefined,
        context: field.options?.context ? decodeExpressionAst(field.options.context) : undefined,
    };
    const needed = new Set();
    for (const document of Object.values(documents)) for (const node of document?.nodes ?? []) if (node.kind === "name") needed.add(node.name);
    const names = Object.create(null);
    const budget = { nodes: 0, bytes: 0 };
    for (const name of needed) {
        if (name === "context") names[name] = expressionValue(context, 0, budget);
        else if (Object.hasOwn(values, name)) names[name] = expressionValue(values[name], 0, budget);
        else if (fields.some((field) => field.name === name)) names[name] = NONE_VALUE;
    }
    const evaluate = (ast) => jsonValue(evalExpressionAst(ast, { names }));
    const domain = documents.domain ? evaluate(documents.domain) : [];
    const extra = documents.context ? evaluate(documents.context) : {};
    if (!Array.isArray(domain)) throw new ClientError("validation", "Relation domain must evaluate to a list.");
    if (extra === null || typeof extra !== "object" || Array.isArray(extra)) throw new ClientError("validation", "Relation context must evaluate to a dictionary.");
    if (Object.hasOwn(extra, "group_by")) throw new ClientError("unsupported", "Relation group_by context is not supported.");
    return { domain, context: { ...context, ...extra } };
}
/** Evaluate one modifier expression on a record snapshot: the names it reads are the record's fields. */
export function recordExpressionValue(field, value) {
    if (value === undefined || value === null || value === false && field.kind !== "boolean") return FALSE_VALUE;
    if (typeof value === "boolean") return boolVal(value);
    if (typeof value === "string") return strVal(value);
    if (typeof value === "number") return field.kind === "float" || !Number.isInteger(value) ? floatVal(value) : intVal(value);
    if (field.kind === "many2one" && typeof value === "object" && !Array.isArray(value) && typeof value.id === "number") return intVal(value.id);
    if (field.kind === "many2one" && Array.isArray(value) && typeof value[0] === "number" && Number.isSafeInteger(value[0])) return intVal(value[0]);
    if ((field.kind === "one2many" || field.kind === "many2many") && Array.isArray(value)) {
        return listVal(value.map((item) => {
            if (typeof item === "number") return intVal(item);
            if (Array.isArray(item) && typeof item[0] === "number" && Number.isSafeInteger(item[0])) return intVal(item[0]);
            if (typeof item?.id === "number") return intVal(item.id);
            if (typeof item?.__key === "string") return strVal(item.__key);
            throw new ClientError("unsupported", `Field ${field.name} holds a line without an id or a client key.`);
        }));
    }
    throw new ClientError("unsupported", `Field ${field.name} cannot be used in a button expression.`);
}
function recordDictValue(values, fields = []) {
    const entries = [];
    const seen = new Set();
    for (const [key, value] of Object.entries(values || {})) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
        seen.add(key);
        let item;
        if (Array.isArray(value) && value.length === 2 && typeof value[0] === "number" && typeof value[1] === "string") {
            item = intVal(value[0]);
        } else {
            try { item = expressionValue(value, 1, { nodes: 0, bytes: 0 }); }
            catch { item = FALSE_VALUE; }
        }
        entries.push([strVal(key), item]);
    }
    for (const field of fields || []) {
        if (!field || typeof field.name !== "string" || seen.has(field.name) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(field.name)) continue;
        entries.push([strVal(field.name), FALSE_VALUE]);
    }
    return dictVal(entries);
}
function truthyModifier(expression, fields, values, scope = {}) {
    const requested = new Set(expression.nodes.filter((node) => node.kind === "name").map((node) => node.name));
    const names = Object.create(null);
    for (const item of fields) if (requested.has(item.name)) names[item.name] = recordExpressionValue(item, values[item.name]);
    if (requested.has("parent")) names.parent = recordDictValue(scope.parentValues || {}, scope.parentFields || []);
    if (requested.has("uid")) {
        const uid = scope.uid !== undefined ? scope.uid : scope.context?.uid;
        names.uid = typeof uid === "number" && Number.isSafeInteger(uid) ? intVal(uid) : NONE_VALUE;
    }
    if (requested.has("context")) {
        const context = scope.context || {};
        const merged = scope.uid !== undefined && !Object.hasOwn(context, "uid") ? { ...context, uid: scope.uid } : context;
        names.context = recordDictValue(merged);
    }
    return isTruthy(evalExpressionAst(expression, { names }));
}
/** Evaluate policy using one record snapshot. Failures block validation and are returned to the owner. */
export function effectiveField(field, fields, values, scope = {}) {
    if (!field.modifiers) return field;
    const effective = { ...field };
    for (const key of ["readonly", "required", "invisible"]) {
        const expression = field.modifiers[key];
        if (!expression) continue;
        try { effective[key] = Boolean(truthyModifier(expression, fields, values, scope)) || key === "readonly" && Boolean(field.readonly); }
        catch (error) { throw new ClientError("validation", `Cannot evaluate ${key} for ${field.label}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    if (field.name === "id") effective.readonly = true;
    return effective;
}
/** Keep occurrence presentation separate from combined record policy, including nested layout regions. */
export function effectiveNodes(nodes, fields, values, ancestorHidden = false, scope = {}) {
    return nodes.flatMap((node) => {
        if (node.kind === "field") {
            const effective = effectiveField(node.field, fields, values, scope);
            return [{ ...node, field: ancestorHidden ? { ...effective, invisible: true } : effective }];
        }
        if (node.kind === "page") {
            const hidden = ancestorHidden || pageHidden(node, fields, values, scope);
            return [{ ...node, hidden, children: effectiveNodes(node.children, fields, values, hidden, scope) }];
        }
        if (node.kind === "ribbon") {
            const hidden = ancestorHidden || (node.invisible ? ribbonHidden(node.invisible, node.text, fields, values, scope) : false);
            return [{ ...node, hidden }];
        }
        if (node.kind === "widget") {
            const hidden = ancestorHidden || (node.invisible
                ? (() => { try { return truthyModifier(node.invisible, fields, values, scope); } catch { return false; } })()
                : false);
            let readonly = false;
            if (node.readonly) {
                try { readonly = truthyModifier(node.readonly, fields, values, scope); } catch { readonly = false; }
            }
            return [{
                ...node,
                hidden,
                readonly: Boolean(readonly),
                ...("children" in node ? { children: effectiveNodes(node.children, fields, values, hidden, scope) } : {}),
            }];
        }
        if (node.kind === "switch") {
            let chosen = null;
            for (const branch of node.branches || []) {
                if (!branch.condition) { chosen = branch; break; }
                let matched = false;
                try { matched = truthyModifier(branch.condition, fields, values, scope); }
                catch (error) { throw new ClientError("validation", `Cannot evaluate condition: ${error instanceof Error ? error.message : String(error)}`); }
                if (matched) { chosen = branch; break; }
            }
            if (!chosen || !chosen.node) return [];
            const branchNodes = Array.isArray(chosen.node) ? chosen.node : [chosen.node];
            return effectiveNodes(branchNodes, fields, values, ancestorHidden, scope);
        }
        if (node.invisible) {
            let hidden = false;
            try { hidden = truthyModifier(node.invisible, fields, values, scope); }
            catch { hidden = false; }
            const nextHidden = ancestorHidden || hidden;
            return [{
                ...node,
                hidden: nextHidden,
                ...("children" in node ? { children: effectiveNodes(node.children, fields, values, nextHidden, scope) } : {}),
            }];
        }
        return ["children" in node ? { ...node, children: effectiveNodes(node.children, fields, values, ancestorHidden, scope) } : node];
    });
}
function ribbonHidden(expression, label, fields, values, scope = {}) {
    try { return truthyModifier(expression, fields, values, scope); }
    catch (error) { throw new ClientError("validation", `Cannot evaluate invisible for the ribbon ${label}: ${error instanceof Error ? error.message : String(error)}`); }
}
function pageHidden(page, fields, values, scope = {}) {
    if (!page.invisible) return false;
    try { return truthyModifier(page.invisible, fields, values, scope); }
    catch (error) { throw new ClientError("validation", `Cannot evaluate invisible for the page ${page.label}: ${error instanceof Error ? error.message : String(error)}`); }
}
/** Evaluate a list column_invisible modifier against the current view context. */
export function columnVisible(field, fields = [], values = {}, scope = {}) {
    const expression = field?.modifiers?.columnInvisible;
    if (!expression) return true;
    try { return !truthyModifier(expression, fields, values, scope); }
    catch { return true; }
}
const DECORATION_NAMES = new Set(["bf", "it", "danger", "warning", "info", "muted", "success", "primary"]);
/** Names of the closed list/kanban decorations that hold for one record. */
export function fieldDecorations(field, fields = [], values = {}, scope = {}) {
    const decorations = field?.decorations;
    if (!decorations || typeof decorations !== "object" || Array.isArray(decorations)) return [];
    const result = [];
    for (const [name, expression] of Object.entries(decorations)) {
        if (!DECORATION_NAMES.has(name) || !expression) continue;
        try { if (truthyModifier(expression, fields, values, scope)) result.push(name); }
        catch { /* a decoration never blocks rendering */ }
    }
    return result;
}
export function occurrenceFields(nodes) {
    return nodes.flatMap((node) => node.kind === "field" ? node.widget === "relation_count" ? [] : [node.field] : "children" in node ? occurrenceFields(node.children) : []);
}

// ---- polymorphic field widget resolution -------------------------------------------------
export const FIELD_VIEW_CONTEXTS = Object.freeze(["form", "list", "card"]);
/** Closed editor mode vocabulary of the `code` field widget (Odoo ace modes). */
export const CODE_FIELD_MODES = Object.freeze(["text", "javascript", "xml", "qweb", "scss", "python", "json", "bash", "lua"]);
/** Admitted code editor mode of a field occurrence; Odoo maps `xml` to `qweb` and
 *  defaults the `code` widget to `qweb`. Invalid or hostile modes fall back to `text`. */
export function codeFieldMode(field) {
    const raw = field && typeof field === "object" ? field.options?.mode : undefined;
    if (raw === undefined || raw === null) return "qweb";
    if (typeof raw !== "string" || !CODE_FIELD_MODES.includes(raw)) return "text";
    return raw === "xml" ? "qweb" : raw;
}
/** A field occurrence takes its behavior from its type when no explicit widget wins. */
export function fieldKind(field) {
    return field && typeof field.kind === "string" && field.kind.trim() ? field.kind.trim() : "char";
}
export function fieldRequestedWidget(field) {
    if (field && typeof field.widget === "string" && field.widget.trim()) return field.widget.trim();
    return fieldKind(field);
}
/** A widget declares the field types it renders through `kinds`; descriptors
 *  without a usable list are generic. Hostile descriptors never match. */
export function widgetAcceptsKind(descriptor, kind) {
    if (!descriptor || typeof descriptor !== "object") return false;
    const kinds = descriptor.kinds;
    if (!Array.isArray(kinds) || kinds.length === 0) return true;
    return kinds.includes(kind);
}
/** Ordered lookup keys for one field occurrence in one view: jsClass and view
 *  scoped bindings first, then the requested widget, then the type default,
 *  then the generic `char` fallback. Order is deterministic and deduplicated. */
export function fieldWidgetKeyCandidates(field, viewContext = "form", jsClass = "") {
    const kind = fieldKind(field);
    const requested = fieldRequestedWidget(field);
    const context = typeof viewContext === "string" && viewContext.trim() ? viewContext.trim() : "form";
    const klass = typeof jsClass === "string" && jsClass.trim() ? jsClass.trim() : "";
    const keys = [];
    const push = (key) => { if (key && !keys.includes(key)) keys.push(key); };
    if (klass) push(`${klass}.${requested}`);
    push(`${context}.${requested}`);
    push(requested);
    if (requested !== kind) {
        if (klass) push(`${klass}.${kind}`);
        push(`${context}.${kind}`);
        push(kind);
    }
    if (klass) push(`${klass}.char`);
    push(`${context}.char`);
    push("char");
    return keys;
}
/** Pick the first registered widget compatible with the field type. `lookup`
 *  returns a descriptor or a missing value; incompatible explicit widgets or
 *  unknown widget names fall back to the type default. */
export function resolveFieldWidgetEntry(field, viewContext, lookup, jsClass = "") {
    if (typeof lookup !== "function") throw new ClientError("validation", "Field widget lookup is required.");
    const kind = fieldKind(field);
    const requested = fieldRequestedWidget(field);
    for (const key of fieldWidgetKeyCandidates(field, viewContext, jsClass)) {
        const widget = lookup(key);
        if (widget === undefined || widget === null) continue;
        if (!widgetAcceptsKind(widget, kind)) continue;
        return { key, widget, kind, requested };
    }
    throw new ClientError("unsupported", `Unknown field widget: ${requested}.`);
}

// ========================================================================================
// GROUP: field options & presentation helpers -- field-options / field-shell / fields /
// field-scalars / field-currency / form-layout pure rules
// ========================================================================================
const OPTION_TEXTS = ["help", "placeholder", "autocomplete", "icon", "icon_class", "alt", "img_class", "accepted_file_extensions", "min_date", "max_date", "min_precision", "max_precision", "warn", "type", "text"];
const OPTION_FLAGS = ["password", "no_open", "no_create", "no_quick_create", "no_create_edit", "no_symbol", "enable_formatting", "hide_trailing_zeros", "field_digits", "show_time", "show_seconds", "always_range", "numeric", "create", "can_open", "horizontal", "nolabel", "zoom", "reload", "convert_to_webp"];
const OPTION_INTEGERS = ["rows", "max_length", "badge_limit", "tag_limit", "search_threshold", "rounding", "zoom_delay", "height"];
const OPTION_REFERENCES = ["placeholder_field", "currency_field", "start_date_field", "end_date_field", "whitelist_fname", "color_field", "preview_image", "filename"];
/** The colours a badge value can take; the view names the values of each (`tone_<name>`). */
export const badgeTones = Object.freeze(["success", "info", "warning", "danger", "muted"]);
/** Admit closed typed presentation options. Dependent root fields must be in authorized metadata. */
export function readFieldOptions(raw, model, fields, relation) {
    for (const [key, value] of Object.entries(raw)) {
        if (key === "mode") {
            if (typeof value !== "string" || !CODE_FIELD_MODES.includes(value)) throw new ClientError("server", "Invalid field option: mode.");
        } else if (OPTION_TEXTS.includes(key)) {
            if (typeof value !== "string" || byteLengthEnc(value) > 4096) throw new ClientError("server", `Invalid field option: ${key}.`);
        } else if (OPTION_FLAGS.includes(key)) {
            if (typeof value !== "boolean") throw new ClientError("server", `Invalid field option: ${key}.`);
        } else if (OPTION_INTEGERS.includes(key)) {
            if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 4096) throw new ClientError("server", `Invalid field option: ${key}.`);
            if (key === "rows" && (value < 1 || value > 100) || (key === "badge_limit" || key === "tag_limit") && (value < 1 || value > 256)) throw new ClientError("server", `Invalid field option: ${key}.`);
        } else if (OPTION_REFERENCES.includes(key)) {
            if (key === "whitelist_fname") throw new ClientError("unsupported", "Selection whitelist field data is not supported.");
            if (value === null || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2 || !("model" in value) || !("name" in value) || typeof value.name !== "string" || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value.name) || (value.model === model ? !fields.has(value.name) : key !== "color_field" || value.model !== relation)) {
                throw new ClientError("server", `Invalid field dependency: ${key}.`);
            }
        } else if (key === "whitelisted_values" || key === "blacklisted_values" || badgeTones.some((tone) => key === `tone_${tone}`)) {
            if (!Array.isArray(value) || value.length > 256 || value.some((item) => typeof item !== "string" || byteLengthEnc(item) > 256)) throw new ClientError("server", `Invalid field option: ${key}.`);
        } else if (key === "size") {
            if (!Array.isArray(value) || value.length !== 2 || value.some((item) => typeof item !== "number" || !Number.isSafeInteger(item) || item < 0 || item > 4096)) throw new ClientError("server", "Invalid field option: size.");
        } else if (key === "digits") {
            if (!Array.isArray(value) || value.length !== 2 || value.some((item) => typeof item !== "number" || !Number.isSafeInteger(item) || item < 0 || item > 20) || value[1] > value[0]) throw new ClientError("server", "Invalid field option: digits.");
        } else if (key === "domain" || key === "context") {
            decodeExpressionAst(value);
        } else throw new ClientError("unsupported", `Unknown field option: ${key}.`);
    }
    return raw;
}
/** An omitted default is unset only when the owner supplied an authorized text-field descriptor. */
export function absentPlaceholderInput({ name, values, fields }) {
    return values !== undefined && !Object.hasOwn(values, name) && fields?.some((field) => field.name === name && (field.kind === "char" || field.kind === "text")) === true;
}
/** Tooltip text is derived only from this authorized occurrence; debug adds no field reads. */
export function fieldTooltip(field, widget, debug) {
    const normal = field.options?.help ?? "";
    if (!debug) return normal;
    return `${normal}${normal ? "\n\n" : ""}${field.label} (${field.name})\nType: ${field.kind}\nWidget: ${widget}${field.relation ? `\nRelation: ${field.relation}` : ""}\nReadonly: ${field.readonly}\nRequired: ${field.required}`;
}
/** Relation choice admission shared by displayValue and search helpers. */
export function readRelationChoice(raw) {
    const row = object(raw, "relation choice");
    const id = integer(row["id"], "relation id");
    if (id === 0) throw new ClientError("server", "Invalid relation id.");
    const label = row["display_name"];
    return { id, display_name: label == null || label === false || label === "" ? `#${id}` : text(label, "relation name") };
}
const relationLabel = (item) => typeof item === "number" ? `#${item}` : readRelationChoice(item).display_name;
export function displayValue(field, value, locale) {
    if (value === null || value === undefined || value === false && field.kind !== "boolean") return "";
    if (field.kind === "boolean") return value ? "Yes" : "No";
    if (field.kind === "json" || field.kind === "properties" || field.kind === "properties_definition") {
        if (typeof value === "string") return value;
        try { return JSON.stringify(value); } catch { throw new Error(`Unsupported value for ${field.name}.`); }
    }
    if (field.kind === "reference" || field.kind === "many2one_reference") {
        if (typeof value === "string" || typeof value === "number") return String(value);
        if (Array.isArray(value)) return value.map(String).join(",");
        throw new Error(`Unsupported value for ${field.name}.`);
    }
    if (field.selection) return field.selection.find(([key]) => key === value)?.[1] ?? String(value);
    if (field.kind === "one2many") {
        const count = array(value, "lines").length;
        return count === 1 ? "1 record" : `${new Intl.NumberFormat(locale).format(count)} records`;
    }
    if (field.relation) return field.kind === "many2many" ? array(value, "relations").map(relationLabel).join(", ") : relationLabel(value);
    if (typeof value === "number") return new Intl.NumberFormat(locale).format(value);
    if (typeof value === "string") return value;
    throw new Error(`Unsupported value for ${field.name}.`);
}
/** Link target for a typed URL, e-mail or phone value, or null when the value has no safe link. */
export function safeLink(widget, value) {
    if (/\p{Cc}/u.test(value)) return null;
    if (widget === "email") return `mailto:${encodeURIComponent(value)}`;
    if (widget === "phone") return `tel:${encodeURIComponent(value)}`;
    const href = /^(?:(?:ftp|http)s?:\/)?\//i.test(value) ? value : `http://${value}`;
    let url;
    try { url = new URL(href); } catch { return null; }
    return ["http:", "https:", "ftp:"].includes(url.protocol) ? href : null;
}
// ---- html and image field admission -----------------------------------------------------
export const HTML_FIELD_LIMITS = Object.freeze({
    html: 200000,
    attribute: 4096,
    style: 512,
    imageAttr: 4000000,
    uploadBytes: 20 * 1024 * 1024,
});
const HTML_ALLOWED_TAGS = new Set([
    "a", "abbr", "article", "b", "blockquote", "br", "caption", "code", "dd", "del", "div", "dl",
    "dt", "em", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header",
    "hr", "i", "img", "ins", "li", "mark", "ol", "p", "pre", "s", "section", "small", "span",
    "strong", "sub", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
]);
const HTML_VOID_TAGS = new Set(["br", "hr", "img"]);
const HTML_DROP_CONTENT_TAGS = new Set(["script", "style", "iframe", "object", "embed", "template", "noscript", "svg", "math", "form", "select", "textarea", "button", "canvas", "audio", "video"]);
const HTML_GLOBAL_ATTRS = new Set(["class", "title", "dir", "lang", "style"]);
const HTML_TAG_ATTRS = Object.freeze({
    a: new Set(["href"]),
    img: new Set(["src", "alt", "width", "height", "loading"]),
    td: new Set(["colspan", "rowspan"]),
    th: new Set(["colspan", "rowspan", "scope"]),
    ol: new Set(["start", "type"]),
    li: new Set(["value"]),
});
const HTML_STYLE_PROPS = new Set([
    "color", "background", "background-color", "text-align", "font-weight", "font-style", "font-size",
    "line-height", "text-decoration", "vertical-align", "white-space", "width", "height",
    "max-width", "max-height", "min-width", "min-height", "margin", "margin-top", "margin-right",
    "margin-bottom", "margin-left", "padding", "padding-top", "padding-right", "padding-bottom",
    "padding-left", "border", "border-color", "border-width", "border-style", "border-radius",
    "border-collapse", "float", "list-style-type", "table-layout",
]);
const HTML_NAMED_ENTITIES = Object.freeze({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", colon: ":", tab: "\t", newline: "\n", nbsp: " " });
function decodeHtmlEntityText(value) {
    return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
        if (body[0] === "#") {
            const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
            return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
        }
        return Object.hasOwn(HTML_NAMED_ENTITIES, body.toLowerCase()) ? HTML_NAMED_ENTITIES[body.toLowerCase()] : match;
    });
}
function escapeHtmlAttribute(value) {
    return String(value).replace(/&(?![a-zA-Z]+;|#\d+;|#x[0-9a-f]+;)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\r\n\t]/g, "");
}
function scanHtmlTagEnd(source, start) {
    let quote = "";
    for (let i = start; i < source.length; i += 1) {
        const ch = source[i];
        if (quote) {
            if (ch === quote) quote = "";
            continue;
        }
        if (ch === "\"" || ch === "'") { quote = ch; continue; }
        if (ch === ">") return i;
    }
    return -1;
}
function skipHtmlDropContent(source, start, name) {
    const pattern = new RegExp(`</${name}\\s*>`, "i");
    const match = pattern.exec(source.slice(start));
    return match ? start + match.index + match[0].length : source.length;
}
function sanitizeHtmlStyle(raw, limits) {
    if (typeof raw !== "string") return "";
    const source = raw.trim();
    if (!source || source.length > limits.style) return "";
    const kept = [];
    for (const part of source.split(";")) {
        const colon = part.indexOf(":");
        if (colon <= 0) continue;
        const prop = part.slice(0, colon).trim().toLowerCase();
        const value = part.slice(colon + 1).trim();
        if (!HTML_STYLE_PROPS.has(prop) || !value || value.length > 80) continue;
        if (!/^[a-zA-Z0-9#%.,\s\-]+$/.test(value)) continue;
        if (/expression|javascript|url|behavior|import/i.test(value)) continue;
        kept.push(`${prop}: ${value}`);
        if (kept.join("; ").length > limits.style) return "";
    }
    return kept.join("; ");
}
function safeHtmlHref(raw) {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (!value || value.length > 2048) return null;
    if (/[\u0000-\u001f\u007f]/.test(value)) return null;
    const decoded = decodeHtmlEntityText(value).replace(/[\s\u0000-\u001f\u007f]+/g, "");
    if (!decoded || decoded.length > 2048) return null;
    if (/(?:javascript|vbscript|data):/i.test(decoded)) return null;
    if (decoded.startsWith("#") || decoded.startsWith("/")) return decoded.startsWith("//") ? null : value;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded)) {
        return /^(?:https?:\/\/|mailto:|tel:)/i.test(decoded) ? value : null;
    }
    return value;
}
function safeHtmlImageSrc(raw, limits) {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (!value || value.length > limits.imageAttr + 64) return null;
    if (/[\u0000-\u001f\u007f]/.test(value)) return null;
    const decoded = decodeHtmlEntityText(value).replace(/\s+/g, "");
    if (!decoded || decoded.length > limits.imageAttr + 64) return null;
    const data = /^data:(image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/i.exec(decoded);
    if (data) return `data:${data[1].toLowerCase()};base64,${data[2]}`;
    if (/^https?:\/\/[^\s"'<>\\\u0000-\u001f]{1,2047}$/i.test(value)) return value;
    if (/^\/(?!\/)[^\s"'<>\\\u0000-\u001f]{0,2047}$/.test(value)) return value;
    return null;
}
function sanitizeHtmlAttributes(tag, raw, limits) {
    const attrs = [];
    const seen = new Set();
    let i = 0;
    const push = (name, value) => {
        if (!name || seen.has(name)) return;
        seen.add(name);
        attrs.push([name, value]);
    };
    while (i < raw.length) {
        while (i < raw.length && /\s/.test(raw[i])) i += 1;
        if (i >= raw.length) break;
        if (raw[i] === "/") { i += 1; continue; }
        let end = i;
        while (end < raw.length && !/[\s=/>]/.test(raw[end])) end += 1;
        const name = raw.slice(i, end).toLowerCase();
        i = end;
        while (i < raw.length && /\s/.test(raw[i])) i += 1;
        let value = "";
        if (raw[i] === "=") {
            i += 1;
            while (i < raw.length && /\s/.test(raw[i])) i += 1;
            const quote = raw[i] === "\"" || raw[i] === "'" ? raw[i] : "";
            if (quote) {
                i += 1;
                const start = i;
                while (i < raw.length && raw[i] !== quote) i += 1;
                value = raw.slice(start, i);
                if (raw[i] === quote) i += 1;
            } else {
                const start = i;
                while (i < raw.length && !/[\s>]/.test(raw[i])) i += 1;
                value = raw.slice(start, i);
            }
        }
        if (!name || !/^[a-z][a-z0-9:-]{0,31}$/.test(name)) continue;
        if (name.startsWith("on") || name === "srcdoc" || name === "style" && tag === "img") continue;
        const allowed = HTML_GLOBAL_ATTRS.has(name) || Boolean(HTML_TAG_ATTRS[tag] && HTML_TAG_ATTRS[tag].has(name));
        if (!allowed) continue;
        if (name === "class") {
            const cleaned = value.trim();
            if (!cleaned || cleaned.length > 256 || !/^[A-Za-z0-9_\-\s]+$/.test(cleaned)) continue;
            push(name, cleaned);
        } else if (name === "style") {
            const cleaned = sanitizeHtmlStyle(value, limits);
            if (cleaned) push(name, cleaned);
        } else if (name === "dir") {
            if (["ltr", "rtl", "auto"].includes(value.toLowerCase())) push(name, value.toLowerCase());
        } else if (name === "lang") {
            if (/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(value)) push(name, value);
        } else if (name === "href") {
            const href = safeHtmlHref(value);
            if (href) push(name, href);
        } else if (name === "src") {
            const src = safeHtmlImageSrc(value, limits);
            if (src) push(name, src);
        } else if (name === "alt" || name === "title") {
            const bounded = value.slice(0, 512);
            if (bounded) push(name, bounded);
        } else if (name === "width" || name === "height" || name === "colspan" || name === "rowspan" || name === "start" || name === "value") {
            if (/^\d{1,4}$/.test(value.trim())) push(name, value.trim());
        } else if (name === "loading") {
            if (["lazy", "eager"].includes(value.toLowerCase())) push(name, value.toLowerCase());
        } else if (name === "scope") {
            if (["row", "col", "rowgroup", "colgroup"].includes(value.toLowerCase())) push(name, value.toLowerCase());
        } else if (name === "type" && tag === "ol") {
            if (["1", "a", "A", "i", "I"].includes(value)) push(name, value);
        }
    }
    if (tag === "a" && seen.has("href")) {
        push("target", "_blank");
        push("rel", "noopener noreferrer");
    }
    if (tag === "img" && !seen.has("src")) return null;
    return attrs.map(([name, value]) => ` ${name}="${escapeHtmlAttribute(value)}"`).join("");
}
/** Strict allowlist HTML sanitizer for `html` form fields (pure, bounded, no DOM). */
export function sanitizeHtmlField(value, limits = HTML_FIELD_LIMITS) {
    if (typeof value !== "string" || !value) return "";
    const bound = limits && typeof limits === "object" ? limits : HTML_FIELD_LIMITS;
    const source = value.length > bound.html ? value.slice(0, bound.html) : value;
    const out = [];
    const stack = [];
    let i = 0;
    while (i < source.length) {
        const lt = source.indexOf("<", i);
        if (lt < 0) { out.push(source.slice(i)); break; }
        if (lt > i) out.push(source.slice(i, lt));
        if (source.startsWith("<!--", lt)) {
            const end = source.indexOf("-->", lt + 4);
            i = end < 0 ? source.length : end + 3;
            continue;
        }
        if (source[lt + 1] === "!" || source[lt + 1] === "?") {
            const end = source.indexOf(">", lt + 2);
            i = end < 0 ? source.length : end + 1;
            continue;
        }
        const closing = source[lt + 1] === "/";
        const nameStart = lt + (closing ? 2 : 1);
        const nameMatch = /^([a-zA-Z][a-zA-Z0-9:-]{0,31})/.exec(source.slice(nameStart, nameStart + 34));
        if (!nameMatch) { out.push("&lt;"); i = lt + 1; continue; }
        const name = nameMatch[1].toLowerCase();
        const gt = scanHtmlTagEnd(source, nameStart + nameMatch[1].length);
        if (gt < 0) { out.push("&lt;"); i = lt + 1; continue; }
        const inner = source.slice(nameStart + nameMatch[1].length, gt);
        i = gt + 1;
        if (closing) {
            if (!HTML_ALLOWED_TAGS.has(name)) continue;
            const index = stack.lastIndexOf(name);
            if (index < 0) continue;
            while (stack.length > index) out.push(`</${stack.pop()}>`);
            continue;
        }
        if (HTML_DROP_CONTENT_TAGS.has(name)) {
            i = skipHtmlDropContent(source, i, name);
            continue;
        }
        if (!HTML_ALLOWED_TAGS.has(name)) continue;
        const attrs = sanitizeHtmlAttributes(name, inner, bound);
        if (attrs === null) continue;
        out.push(`<${name}${attrs}>`);
        if (HTML_VOID_TAGS.has(name)) continue;
        stack.push(name);
    }
    while (stack.length) out.push(`</${stack.pop()}>`);
    return out.join("");
}
function base64ImageMime(base64) {
    if (base64.startsWith("iVBORw0KGgo")) return "image/png";
    if (base64.startsWith("/9j/")) return "image/jpeg";
    if (base64.startsWith("R0lGOD")) return "image/gif";
    if (base64.startsWith("UklGR")) return "image/webp";
    if (base64.startsWith("Qk")) return "image/bmp";
    if (base64.startsWith("PHN2Zy") || base64.startsWith("PD94bW")) return "image/svg+xml";
    return "";
}
/** Admitted `<img src>` for an image/binary field value: data URI, http(s) URL,
 *  same-origin path, raw base64 (MIME detected from the payload) or the Odoo
 *  web binary metadata object `{size, checksum, content?}` resolved through
 *  `/web/image/<model>/<id>/<field>?unique=<checksum>` when `resource` is given. */
export function imageFieldSource(value, resource = null) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        if (typeof value.content === "string" && value.content) return imageFieldSource(value.content);
        if (!resource || typeof resource !== "object") return "";
        const model = typeof resource.model === "string" ? resource.model : "";
        const field = typeof resource.field === "string" ? resource.field : "";
        const id = resource.id;
        const checksum = value.checksum;
        if (!/^[a-zA-Z_][a-zA-Z0-9_.]{0,127}$/.test(model) || !/^[a-zA-Z_][a-zA-Z0-9_]{0,127}$/.test(field)) return "";
        if (!Number.isSafeInteger(id) || id <= 0) return "";
        if (typeof checksum !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(checksum)) return "";
        return `/web/image/${model}/${id}/${field}?unique=${checksum}`;
    }
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed) return "";
    const data = /^data:(image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
    if (data) {
        const payload = data[2].replace(/\s+/g, "");
        if (!payload || trimmed.length > HTML_FIELD_LIMITS.imageAttr + 64) return "";
        return `data:${data[1].toLowerCase()};base64,${payload}`;
    }
    if (/^https?:\/\/[^\s"'<>\\\u0000-\u001f]{1,2047}$/i.test(trimmed)) return trimmed;
    const clean = trimmed.replace(/\s+/g, "");
    const base64Ok = Boolean(clean) && clean.length <= HTML_FIELD_LIMITS.imageAttr && clean.length % 4 !== 1 && /^[A-Za-z0-9+/]+={0,2}$/.test(clean);
    const magic = base64Ok ? base64ImageMime(clean) : "";
    if (magic) return `data:${magic};base64,${clean}`;
    if (/^\/(?!\/)[^\s"'<>\\\u0000-\u001f]{0,2047}$/.test(trimmed)) return trimmed;
    if (base64Ok && clean.length >= 8) return `data:image/png;base64,${clean}`;
    return "";
}
/** Admit a FileReader data URL as an image upload; returns raw base64 for the field. */
export function imageDataFromDataUrl(dataUrl, maxBytes = HTML_FIELD_LIMITS.uploadBytes) {
    if (typeof dataUrl !== "string" || !Number.isSafeInteger(maxBytes) || maxBytes < 1) return null;
    if (dataUrl.length > Math.ceil(maxBytes * 4 / 3) + 128) return null;
    const match = /^data:(image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(dataUrl);
    if (!match) return null;
    const base64 = match[2].replace(/\s+/g, "");
    if (!base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
    const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
    const bytes = Math.floor(base64.length * 3 / 4) - padding;
    if (bytes < 1 || bytes > maxBytes) return null;
    return { mime: match[1].toLowerCase(), base64, bytes };
}

// ---- view <widget> descriptors ----------------------------------------------------------
/** Hard ceilings for one `<widget name="..."/>` arch node. */
export const VIEW_WIDGET_LIMITS = Object.freeze({
    name: 128, attrCount: 64, attrKey: 64, attrValue: 1024,
    optionCount: 64, optionString: 512, optionDepth: 5, className: 512, text: 256,
});
const VIEW_WIDGET_NAME = /^[A-Za-z0-9_.-]{1,128}$/;
const VIEW_WIDGET_ATTR_KEY = /^[A-Za-z0-9_:-]{1,64}$/;
const VIEW_WIDGET_META_ATTRS = new Set(["name", "widget", "options", "invisible", "column_invisible", "readonly"]);
function boundedWidgetOption(value, depth = 0) {
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
    if (typeof value === "string") return value.length > VIEW_WIDGET_LIMITS.optionString ? value.slice(0, VIEW_WIDGET_LIMITS.optionString) : value;
    if (depth >= VIEW_WIDGET_LIMITS.optionDepth) return undefined;
    if (Array.isArray(value)) {
        const items = [];
        for (const item of value.slice(0, VIEW_WIDGET_LIMITS.optionCount)) {
            const bounded = boundedWidgetOption(item, depth + 1);
            if (bounded !== undefined) items.push(bounded);
        }
        return items;
    }
    if (typeof value === "object") {
        const entries = Object.entries(value).slice(0, VIEW_WIDGET_LIMITS.optionCount);
        const out = {};
        for (const [key, item] of entries) {
            if (typeof key !== "string" || !key || key.length > 64) continue;
            const bounded = boundedWidgetOption(item, depth + 1);
            if (bounded !== undefined) out[key] = bounded;
        }
        return out;
    }
    return undefined;
}
/** Normalize one arch `<widget>` into the bounded descriptor handed to widgets. */
export function viewWidgetInfo(raw) {
    const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const rawName = typeof source.name === "string" ? source.name.trim() : "";
    const name = VIEW_WIDGET_NAME.test(rawName) ? rawName : "";
    const attrsSource = source.attrs && typeof source.attrs === "object" && !Array.isArray(source.attrs) ? source.attrs : {};
    const attrs = {};
    let count = 0;
    for (const [key, value] of Object.entries(attrsSource)) {
        if (count >= VIEW_WIDGET_LIMITS.attrCount) break;
        if (typeof key !== "string" || !VIEW_WIDGET_ATTR_KEY.test(key)) continue;
        if (key.startsWith("t-") || VIEW_WIDGET_META_ATTRS.has(key)) continue;
        if (typeof value === "string") attrs[key] = value.slice(0, VIEW_WIDGET_LIMITS.attrValue);
        else if (typeof value === "number" && Number.isFinite(value)) attrs[key] = String(value);
        else if (typeof value === "boolean") attrs[key] = value ? "1" : "0";
        else continue;
        count += 1;
    }
    const className = typeof source.className === "string" ? source.className.trim().slice(0, VIEW_WIDGET_LIMITS.className) : "";
    const options = boundedWidgetOption(source.options ?? {}, 0);
    return { name, attrs, options: options && typeof options === "object" && !Array.isArray(options) ? options : {}, className };
}
const VIEW_WEEKDAYS = Object.freeze(["sun", "mon", "tue", "wed", "thu", "fri", "sat"]);
const WIDGET_FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
/** Static field dependencies of the built-in view widgets. */
export function viewWidgetDependencies(info) {
    const name = info && typeof info.name === "string" ? info.name : "";
    const result = [];
    if (name === "week_days") {
        for (const day of VIEW_WEEKDAYS) result.push({ name: day, kind: "boolean", type: "boolean", readonly: false });
    } else if (name === "signature") {
        const fullName = info?.attrs?.full_name;
        if (typeof fullName === "string" && WIDGET_FIELD_NAME.test(fullName)) {
            result.push({ name: fullName, kind: "char", type: "char", readonly: true });
        }
    }
    return result;
}
/** Model field descriptors required by one widget, marked hidden but readable. */
export function viewWidgetDependencyFields(info, fields) {
    const metadata = fields instanceof Map ? fields : fields && typeof fields === "object" ? new Map(Object.entries(fields)) : new Map();
    const result = [];
    for (const dependency of viewWidgetDependencies(info)) {
        const base = metadata.get(dependency.name);
        if (!base) continue;
        result.push({ ...base, readonly: dependency.readonly === true, invisible: true, forceSave: false });
    }
    return result;
}
/** Evaluate a widget node's `invisible` expression for one record. */
export function widgetNodeVisible(node, fields = [], values = {}, scope = {}) {
    if (!node || node.hidden === true) return false;
    const source = node.invisible || node.widgetInfo?.invisible;
    if (!source) return true;
    try { return !truthyModifier(source, fields, values, scope); }
    catch { return true; }
}
/** Link target of the `documentation_link` view widget (same closed https host). */
export function documentationLinkUrl(path, version = "20.0") {
    const raw = typeof path === "string" ? path.trim() : "";
    if (!raw || raw.length > 2048) return "";
    if (/^https?:\/\/[^\s"'<>\\\u0000-\u001f]{1,2047}$/i.test(raw)) return raw;
    if (!/^\/(?!\/)[^\s"'<>\\\u0000-\u001f]{0,511}$/.test(raw)) return "";
    const ver = typeof version === "string" && /^[0-9A-Za-z._-]{1,24}$/.test(version) ? version : "20.0";
    return `https://www.odoo.com/documentation/${ver}${raw}`;
}
const WIDGET_CLASS_TOKEN = /^[A-Za-z0-9_:-]{1,64}$/;
/** Bounded, sanitized CSS class tokens declared by a widget arch node or entry. */
export function viewWidgetClassTokens(value, limit = 16) {
    const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/\s+/) : [];
    const tokens = [];
    for (const item of raw.slice(0, Math.max(0, limit))) {
        if (typeof item !== "string" || !WIDGET_CLASS_TOKEN.test(item) || tokens.includes(item)) continue;
        tokens.push(item);
    }
    return tokens;
}
/** Outer wrapper classes of one `<widget>`: `o_widget o_widget_<name>` plus declared classes. */
export function viewWidgetClassNames(info, additional = []) {
    const name = info && typeof info.name === "string" && VIEW_WIDGET_NAME.test(info.name) ? info.name : "";
    const tokens = ["o_widget"];
    if (name) tokens.push(`o_widget_${name}`);
    for (const token of [...viewWidgetClassTokens(info?.className), ...viewWidgetClassTokens(additional)]) {
        if (!tokens.includes(token)) tokens.push(token);
    }
    return tokens.join(" ");
}
/** Presentation of the `web_ribbon` widget: text, tooltip, background + size classes. */
export function viewWidgetRibbon(info) {
    const attrs = info && typeof info.attrs === "object" && info.attrs ? info.attrs : {};
    const text = String(attrs.title || attrs.text || "").slice(0, VIEW_WIDGET_LIMITS.text);
    const title = String(attrs.tooltip || "").slice(0, VIEW_WIDGET_LIMITS.text);
    const rawBg = typeof attrs.bg_color === "string" ? attrs.bg_color.trim() : "";
    const bg = /^[A-Za-z0-9_:-]{1,64}$/.test(rawBg) ? rawBg : "text-bg-success";
    const size = text.length > 15 ? " o_small" : text.length > 10 ? " o_medium" : "";
    return { text, title, classes: `${bg}${size}` };
}
/** Read the JSON array returned by `/web/binary/upload_attachment`. */
export function parseUploadAttachments(raw) {
    const empty = { ids: [], errors: [] };
    let payload = raw;
    if (typeof raw === "string") {
        if (!raw || raw.length > 65536) return { ids: [], errors: ["Invalid upload response."] };
        try { payload = JSON.parse(raw); } catch { return { ids: [], errors: ["Invalid upload response."] }; }
    }
    if (!Array.isArray(payload)) return empty;
    const ids = [];
    const errors = [];
    for (const entry of payload.slice(0, 64)) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
        if (typeof entry.error === "string" && entry.error) {
            errors.push(entry.error.slice(0, 512));
            continue;
        }
        if (Number.isSafeInteger(entry.id) && entry.id > 0 && ids.length < 64) ids.push(entry.id);
    }
    return { ids, errors };
}
/** Admit exact decimal scale using integer arithmetic; binary multiplication never decides safety. */
export function validateMonetaryAmount(value, digits) {
    if (!Number.isInteger(digits) || digits < 0 || digits > 20) throw new ClientError("server", "Invalid currency decimal places.");
    if (value === false) return;
    const unsafe = () => { throw new ClientError("unsupported", "This amount cannot round-trip safely. Lossless monetary transport is not available."); };
    if (!Number.isFinite(value)) unsafe();
    const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(Math.abs(value)));
    if (!match) return unsafe();
    const fraction = match[2] ?? "", coefficient = (match[1] + fraction).replace(/^0+/, "");
    if (!coefficient) return;
    if (coefficient.replace(/0+$/, "").length > 15) unsafe();
    const shift = digits + Number(match[3] ?? "0") - fraction.length;
    if (shift > 16 || shift < -384) unsafe();
    let scaled = BigInt(coefficient);
    if (shift >= 0) scaled *= 10n ** BigInt(shift);
    else { const divisor = 10n ** BigInt(-shift); if (scaled % divisor !== 0n) unsafe(); scaled /= divisor; }
    if (scaled > BigInt(Number.MAX_SAFE_INTEGER)) unsafe();
}

// ---- form-layout.ts pure layout rules -------------------------------------------------
/** Settings `<app>` wrapper contract: label (string, else data-string), logo URL
 *  (logo path, else /<name>/static/description/icon.png) and notApp="1" skip. */
export function appDisplay(attrs) {
    const source = attrs && typeof attrs === "object" && !Array.isArray(attrs) ? attrs : {};
    const rawName = typeof source.name === "string" ? source.name.trim() : "";
    const name = rawName.slice(0, 128);
    const string = typeof source.string === "string" ? source.string.trim() : "";
    const dataString = typeof source["data-string"] === "string" ? source["data-string"].trim() : "";
    const label = (string || dataString).slice(0, 256);
    const hidden = typeof source.notApp === "string" && source.notApp.trim() === "1";
    const rawLogo = typeof source.logo === "string" ? source.logo.trim() : "";
    const safeLogo = /^\/(?!\/)[^\s"'<>\\\u0000-\u001f]{1,511}$/.test(rawLogo);
    const iconName = /^[A-Za-z0-9_.-]{1,128}$/.test(name) ? name : "";
    const logo = safeLogo ? rawLogo : (iconName ? `/${iconName}/static/description/icon.png` : "");
    return { name, label, logo, hidden };
}
/** Settings `<block>` contract: section title (title, else string) and name (name, else id). */
export function blockDisplay(attrs) {
    const source = attrs && typeof attrs === "object" && !Array.isArray(attrs) ? attrs : {};
    const rawName = typeof source.name === "string" ? source.name.trim() : typeof source.id === "string" ? source.id.trim() : "";
    const rawTitle = typeof source.title === "string" ? source.title.trim() : typeof source.string === "string" ? source.string.trim() : "";
    return { name: rawName.slice(0, 128), title: rawTitle.slice(0, 256) };
}
/** Navigation entries for the top-level settings `<app>` nodes in arch order. */
export function settingsAppNav(nodes) {
    const entries = [];
    if (!Array.isArray(nodes)) return entries;
    for (const node of nodes) {
        if (!node || node.kind !== "app" || node.hidden === true) continue;
        const key = typeof node.key === "string" || typeof node.key === "number" ? node.key : entries.length;
        entries.push({
            key,
            name: typeof node.name === "string" ? node.name : "",
            label: typeof node.label === "string" ? node.label : "",
            logo: typeof node.logo === "string" ? node.logo : "",
        });
    }
    return entries;
}
/** Selected settings app: remembered key/name when present, else the first app. */
export function settingsActiveApp(entries, selected) {
    if (!Array.isArray(entries) || !entries.length) return null;
    const wanted = typeof selected === "string" ? selected.trim() : selected;
    return entries.find((entry) => entry.key === wanted || (typeof wanted === "string" && wanted && entry.name === wanted)) ?? entries[0];
}
export function asideContent(children) {
    return children.some((node) => {
        if (node.hidden === true) return false;
        if (node.kind === "field") return !node.field.invisible;
        if (node.kind === "group") return asideContent(node.children);
        if (node.kind === "ribbon" || node.kind === "notification_alert" || node.kind === "widget") return true;
        if (node.kind === "separator") return false;
        throw new Error(`Unexpected aside node: ${node.kind}.`);
    });
}
export function titleContent(children) {
    return children.some((node) => {
        if (!node || node.hidden === true) return false;
        if (node.kind === "field") return !node.field.invisible;
        if (node.kind === "heading" || node.kind === "container") return titleContent(node.children || []);
        if (node.kind === "widget") return Boolean(node.widget || node.widgetInfo?.name) || titleContent(node.children || []);
        if (node.kind === "text") return Boolean(node.text && String(node.text).trim());
        if (node.kind === "button" || node.kind === "stat_button") return true;
        throw new Error(`Unexpected title node: ${node.kind}.`);
    });
}
export function groupGridColumn(parentIsGroupGrid, columns, colspan) {
    return parentIsGroupGrid ? `span ${Math.min(columns, colspan / 2)}` : "1 / -1";
}
export function groupColumnCount(columns) { return String(columns / 2); }
export function notebookShownPage(remembered, pageIndexes) {
    const selected = remembered ?? 0;
    return pageIndexes.find((index) => index === selected)
        ?? [...pageIndexes].reverse().find((index) => index < selected)
        ?? pageIndexes[0];
}
export function asideInitiallyCollapsed(chosen, labelCount) {
    return chosen === undefined ? labelCount > 3 : chosen === 0;
}
export function titleRowIcon(child, hero = false) {
    if (child.kind !== "field" || child.field.invisible) return undefined;
    if (child.widget === "email") return "mail";
    if (child.widget === "phone") return "phone";
    return hero && child.widget === "many2many_tags" ? "tags" : undefined;
}
export function isDuplicateX2manyCaption(groupLabel, captionText) {
    return captionText != null && captionText.trim().toLowerCase() === groupLabel.trim().toLowerCase();
}
export function shouldOmitEmptyGroup(childrenLength, gridChildCount) { return Boolean(childrenLength) && !gridChildCount; }

// ========================================================================================
// GROUP: datetime & numeric values -- datetime-values.ts / numeric-values.ts
// ========================================================================================
export const DATETIME_INPUT_LIMIT = 256;
export const DATETIME_FORMAT_LIMIT = 128;
const DATE_WIRE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_WIRE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;
const TIME_WIRE = /^(\d{2}):(\d{2}):(\d{2})$/;
const ISO_INPUT = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/i;
const NATIVE_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const DIRECTIVES = {
    Y: "yyyy", y: "yy", m: "MM", d: "dd", H: "HH", I: "hh", M: "mm", S: "ss",
    p: "a", a: "ccc", A: "cccc", b: "LLL", B: "LLLL",
};
const pad2 = (value, width = 2) => String(value).padStart(width, "0");
const dateFail = (message) => ({ ok: false, error: new ClientError("validation", message) });
const messageFor = (kind) => kind === "date" ? "Enter a valid date." : "Enter a valid date and time.";
const language = (locale) => locale.lang.replaceAll("_", "-");
function dateKind(kind) { if (kind !== "date" && kind !== "datetime") throw new ClientError("validation", "Invalid date/time editor kind."); }
function boolOption(value) { if (value !== undefined && typeof value !== "boolean") throw new ClientError("validation", "Invalid seconds visibility option."); }
function checkedOptions(options, allowed) {
    if (options === null || typeof options !== "object" || Array.isArray(options) || Reflect.ownKeys(options).some((key) => typeof key !== "string" || !allowed.includes(key))) {
        throw new ClientError("validation", "Invalid date/time conversion options.");
    }
}
function boundedInput(input) {
    if (typeof input !== "string") return dateFail("Date/time input must be text.");
    if (input.length > DATETIME_INPUT_LIMIT) return dateFail(`Date/time input exceeds ${DATETIME_INPUT_LIMIT} characters.`);
    return undefined;
}
function formatSegments(format) {
    if (format.length > DATETIME_FORMAT_LIMIT) throw new ClientError("validation", `Date/time format exceeds ${DATETIME_FORMAT_LIMIT} characters.`);
    const segments = [];
    const literal = (value) => {
        const last = segments.at(-1);
        if (last?.kind === "literal") last.value += value;
        else segments.push({ kind: "literal", value });
    };
    for (let index = 0; index < format.length; index++) {
        const character = format[index];
        if (character !== "%") { literal(character); continue; }
        const code = format[++index];
        if (code === undefined) throw new ClientError("unsupported", "Incomplete date/time format directive.");
        if (code === "%") literal("%");
        else if (Object.hasOwn(DIRECTIVES, code)) segments.push({ kind: "directive", code });
        else throw new ClientError("unsupported", `Unsupported date/time format directive: %${code}.`);
    }
    return segments;
}
function validateFormat(segments, kind) {
    const fields = { Y: "year", y: "year", m: "month", b: "month", B: "month", d: "day", H: "hour", I: "hour", M: "minute", S: "second", p: "meridiem", a: "weekday", A: "weekday" };
    const seen = new Set();
    for (const segment of segments) {
        if (segment.kind !== "directive") continue;
        const field = fields[segment.code];
        if (seen.has(field)) throw new ClientError("unsupported", `Repeated date/time format component: ${field}.`);
        seen.add(field);
    }
    const codes = new Set(segments.flatMap((segment) => segment.kind === "directive" ? [segment.code] : []));
    const any = (values) => values.some((value) => codes.has(value));
    if (kind === "date") {
        if (!any(["Y", "y"]) || !any(["m", "b", "B"]) || !codes.has("d") || any(["H", "I", "M", "S", "p"])) {
            throw new ClientError("unsupported", "Date format must contain a year, month and day without time components.");
        }
    } else if (!any(["H", "I"]) || !codes.has("M") || any(["Y", "y", "m", "d", "a", "A", "b", "B"]) ||
        codes.has("H") && codes.has("I") || codes.has("I") !== codes.has("p") || codes.has("H") && codes.has("p")) {
        throw new ClientError("unsupported", "Time format must contain hours and minutes, with AM/PM only for a 12-hour clock.");
    }
}
/** Decode the bootstrap contract without requiring any editor capability at application startup. */
export function decodeEditorLocale(raw) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new ClientError("server", "Invalid editor locale.");
    const member = (key) => {
        const value = raw[key];
        if (typeof value !== "string" || !value.trim()) throw new ClientError("server", `Invalid editor locale ${key}.`);
        return value;
    };
    const locale = { lang: member("lang"), tz: member("tz"), date_format: member("date_format"), time_format: member("time_format") };
    if (locale.lang.length > 128 || locale.tz.length > 128) throw new ClientError("validation", "Editor language and timezone must not exceed 128 characters.");
    return Object.freeze(locale);
}
function validTimeZone(tz) {
    try { new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(0); return true; } catch { return false; }
}
/** Internal capability admission checks only the formats consumed by this control. */
export function editorLocaleFor(kind, raw) {
    if (kind !== "date" && kind !== "datetime" && kind !== "time") throw new ClientError("validation", "Invalid date/time editor kind.");
    const locale = decodeEditorLocale(raw);
    let supported;
    try { supported = Intl.DateTimeFormat.supportedLocalesOf([language(locale)]); }
    catch { throw new ClientError("unsupported", `Unsupported editor language: ${locale.lang}.`); }
    if (!supported.length) throw new ClientError("unsupported", `Unsupported editor language: ${locale.lang}.`);
    if (kind !== "time" && !validTimeZone(locale.tz)) throw new ClientError("unsupported", `Unsupported editor timezone: ${locale.tz}.`);
    if (kind !== "time") validateFormat(formatSegments(locale.date_format), "date");
    if (kind !== "date") validateFormat(formatSegments(locale.time_format), "time");
    return locale;
}
/** Strict public admission validates both date and time capabilities. */
export function editorLocale(raw) { return editorLocaleFor("datetime", raw); }

const formatterCache = new Map();
function intlFormatter(localeString, timeZone, options) {
    const key = `${localeString}|${timeZone}|${JSON.stringify(options)}`;
    let formatter = formatterCache.get(key);
    if (!formatter) {
        try { formatter = new Intl.DateTimeFormat(localeString, { ...options, timeZone, calendar: "gregory", numberingSystem: "latn" }); }
        catch { formatter = new Intl.DateTimeFormat(localeString, { ...options, timeZone }); }
        formatterCache.set(key, formatter);
    }
    return formatter;
}
function zonedParts(ms, timeZone) {
    const formatter = intlFormatter("en-US", timeZone, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    const found = {};
    for (const part of formatter.formatToParts(new Date(ms))) if (["year", "month", "day", "hour", "minute", "second"].includes(part.type)) found[part.type] = part.value;
    let hour = Number(found.hour);
    if (hour === 24) hour = 0;
    return { year: Number(found.year), month: Number(found.month), day: Number(found.day), hour, minute: Number(found.minute), second: Number(found.second) };
}
function sameParts(a, b) {
    return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute && a.second === b.second;
}
function validParts(parts) {
    return parts !== null && typeof parts === "object" &&
        [parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second].every((value) => Number.isInteger(value)) &&
        parts.year >= 1 && parts.year <= 9999 && parts.month >= 1 && parts.month <= 12 && parts.day >= 1 && parts.day <= 31 &&
        parts.hour >= 0 && parts.hour <= 23 && parts.minute >= 0 && parts.minute <= 59 && parts.second >= 0 && parts.second <= 59;
}
function utcDate(parts) {
    if (!validParts(parts)) return undefined;
    const date = new Date(0);
    date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
    date.setUTCHours(parts.hour, parts.minute, parts.second, 0);
    const got = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: date.getUTCHours(), minute: date.getUTCMinutes(), second: date.getUTCSeconds() };
    return sameParts(parts, got) ? date.getTime() : undefined;
}
function canonicalUtc(kind, value) {
    if (value === false) return null;
    const match = typeof value === "string" ? value.match(kind === "date" ? DATE_WIRE : DATETIME_WIRE) : null;
    const parts = { year: Number(match?.[1]), month: Number(match?.[2]), day: Number(match?.[3]), hour: Number(match?.[4] ?? 0), minute: Number(match?.[5] ?? 0), second: Number(match?.[6] ?? 0) };
    const parsed = match ? utcDate(parts) : undefined;
    if (parsed === undefined) throw new ClientError("server", `Invalid represented ${kind} value.`);
    return parsed;
}
function canonical(kind, value, locale) {
    const parsed = canonicalUtc(kind, value);
    return parsed;
}
function canonicalTime(value) {
    if (value === false) return null;
    const match = typeof value === "string" ? value.match(TIME_WIRE) : null;
    const parsed = match ? utcDate({ year: 2000, month: 1, day: 1, hour: Number(match[1]), minute: Number(match[2]), second: Number(match[3]) }) : undefined;
    if (parsed === undefined) throw new ClientError("server", "Invalid represented time value.");
    return parsed;
}
/** Validate represented wire values independently of recoverable locale configuration. */
export function assertEditorValue(kind, value) {
    if (kind === "time") canonicalTime(value);
    else { dateKind(kind); canonicalUtc(kind, value); }
}
function withoutSeconds(source) {
    const segments = source.map((segment) => ({ ...segment }));
    const index = segments.findIndex((segment) => segment.kind === "directive" && segment.code === "S");
    if (index < 0) return segments;
    const before = segments[index - 1], after = segments[index + 1];
    if (before?.kind === "literal" && /[:.,\s]$/.test(before.value)) before.value = before.value.slice(0, -1);
    else if (after?.kind === "literal" && /^[:.,\s]/.test(after.value)) after.value = after.value.slice(1);
    segments.splice(index, 1);
    return segments;
}
function timeFormat(locale, showSeconds) {
    const segments = formatSegments(locale.time_format);
    return showSeconds ? segments : withoutSeconds(segments);
}
function dateTimeFormat(kind, locale, showSeconds) {
    const date = formatSegments(locale.date_format);
    return kind === "date" ? date : [...date, { kind: "literal", value: " " }, ...timeFormat(locale, showSeconds)];
}
function intlName(ms, timeZone, localeString, options) {
    return intlFormatter(localeString, timeZone, options).format(new Date(ms));
}
function dayPeriod(ms, timeZone, localeString) {
    const parts = intlFormatter(localeString, timeZone, { hour: "numeric", hour12: true }).formatToParts(new Date(ms));
    return parts.find((part) => part.type === "dayPeriod")?.value ?? "";
}
function render(ms, segments, locale, timeZone) {
    const localeString = language(locale);
    const parts = zonedParts(ms, timeZone);
    return segments.map((segment) => {
        if (segment.kind === "literal") return segment.value;
        switch (segment.code) {
            case "Y": return pad2(parts.year, 4);
            case "y": return pad2(parts.year % 100, 2);
            case "m": return pad2(parts.month, 2);
            case "d": return pad2(parts.day, 2);
            case "H": return pad2(parts.hour, 2);
            case "I": return pad2(parts.hour % 12 || 12, 2);
            case "M": return pad2(parts.minute, 2);
            case "S": return pad2(parts.second, 2);
            case "p": return dayPeriod(ms, timeZone, localeString);
            case "a": return intlName(ms, timeZone, localeString, { weekday: "short" });
            case "A": return intlName(ms, timeZone, localeString, { weekday: "long" });
            case "b": return intlName(ms, timeZone, localeString, { month: "short" });
            case "B": return intlName(ms, timeZone, localeString, { month: "long" });
            default: return "";
        }
    }).join("");
}
function wireFromMs(ms, kind) {
    const parts = zonedParts(ms, "UTC");
    const date = `${pad2(parts.year, 4)}-${pad2(parts.month)}-${pad2(parts.day)}`;
    return kind === "date" ? date : `${date} ${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
}
function localCandidates(parts, timeZone) {
    const naive = utcDate(parts);
    if (naive === undefined) return [];
    const offsets = new Set();
    const probe = (t) => {
        const zoned = zonedParts(t, timeZone);
        const ms = utcDate(zoned);
        if (ms !== undefined) offsets.add(ms - t);
    };
    probe(naive);
    probe(naive - 86400000);
    probe(naive + 86400000);
    probe(naive - 172800000);
    probe(naive + 172800000);
    for (const offset of [...offsets]) {
        let candidate = naive - offset;
        for (let i = 0; i < 3; i++) {
            const zoned = zonedParts(candidate, timeZone);
            const ms = utcDate(zoned);
            if (ms === undefined) break;
            const nextOffset = ms - candidate;
            if (!offsets.has(nextOffset)) offsets.add(nextOffset);
            candidate = naive - nextOffset;
        }
    }
    const found = new Set();
    for (const offset of offsets) {
        const candidate = naive - offset;
        if (sameParts(parts, zonedParts(candidate, timeZone))) found.add(candidate);
    }
    return [...found].sort((a, b) => a - b);
}
function localValue(parts, locale, previous) {
    if (utcDate(parts) === undefined) return dateFail("Enter a valid date and time.");
    const instants = localCandidates(parts, locale.tz);
    if (instants.length === 0) return dateFail(`This local time does not exist in ${locale.tz}.`);
    if (instants.length > 1) {
        const represented = previous === undefined ? null : canonical("datetime", previous, locale);
        if (represented !== null && sameParts(parts, zonedParts(represented, locale.tz)) && instants.some((candidate) => candidate === represented)) {
            return { ok: true, value: previous };
        }
        return dateFail(`This local time occurs twice in ${locale.tz}. Enter an ISO datetime with an explicit offset.`);
    }
    const utc = zonedParts(instants[0], "UTC");
    if (utc.year < 1 || utc.year > 9999) return dateFail("Enter a valid date and time.");
    return { ok: true, value: wireFromMs(instants[0], "datetime") };
}
/** Render a canonical field value in the explicitly configured language and timezone. */
export function formatEditorValue(kind, value, locale, options = {}) {
    dateKind(kind); checkedOptions(options, ["showSeconds"]); const configured = editorLocaleFor(kind, locale); boolOption(options.showSeconds);
    const parsed = canonical(kind, value, configured);
    if (parsed === null) return "";
    return render(parsed, dateTimeFormat(kind, configured, options.showSeconds ?? true), configured, kind === "date" ? "UTC" : configured.tz);
}
export function partsFromValue(kind, value, locale) {
    dateKind(kind); const configured = editorLocaleFor(kind, locale); const parsed = canonical(kind, value, configured);
    if (parsed === null) return null;
    return kind === "date" ? zonedParts(parsed, "UTC") : zonedParts(parsed, configured.tz);
}
export function valueFromParts(kind, parts, locale, previous) {
    dateKind(kind); const configured = editorLocaleFor(kind, locale);
    if (previous !== undefined) canonical(kind, previous, configured);
    const value = utcDate(parts);
    if (value === undefined) return dateFail(messageFor(kind));
    return kind === "date" ? { ok: true, value: wireFromMs(value, "date") } : localValue(parts, configured, previous);
}
const escaped = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function nameValues(code, locale) {
    if (code === "p") return [0, 12].map((hour) => dayPeriod(Date.UTC(2000, 0, 1, hour), "UTC", language(locale)));
    if (code === "a" || code === "A") return Array.from({ length: 7 }, (_, index) => intlName(Date.UTC(2000, 0, 3 + index), "UTC", language(locale), { weekday: code === "a" ? "short" : "long" }));
    return Array.from({ length: 12 }, (_, index) => intlName(Date.UTC(2000, index, 1), "UTC", language(locale), { month: code === "b" ? "short" : "long" }));
}
function parseComponents(input, segments, locale) {
    const directives = [];
    const localeString = language(locale);
    const expression = segments.map((segment) => {
        if (segment.kind === "literal") return escaped(segment.value).replace(/\s+/g, "\\s+");
        const code = segment.code;
        const named = ["p", "a", "A", "b", "B"].includes(code);
        const names = named ? nameValues(code, locale) : undefined;
        directives.push({ code, ...(names ? { names } : {}) });
        return names ? `(${[...names].sort((a, b) => b.length - a.length).map(escaped).join("|")})` : code === "Y" ? "([0-9]{4})" : "([0-9]{1,2})";
    }).join("");
    const match = new RegExp(`^${expression}$`, "iu").exec(input);
    if (!match) return undefined;
    const parts = { year: 2000, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
    let twelve, meridiem, weekday;
    const written = new Map();
    const set = (key, value) => {
        if (written.has(key) && written.get(key) !== value) return false;
        written.set(key, value); parts[key] = value; return true;
    };
    for (let index = 0; index < directives.length; index++) {
        const { code, names } = directives[index], raw = match[index + 1];
        const number = names ? names.findIndex((name) => name.toLocaleLowerCase(localeString) === raw.toLocaleLowerCase(localeString)) : Number(raw);
        if (names && number < 0) return undefined;
        switch (code) {
            case "Y": if (!set("year", number)) return undefined; break;
            case "y": if (!set("year", number > 60 ? 1900 + number : 2000 + number)) return undefined; break;
            case "m": if (!set("month", number)) return undefined; break;
            case "b": case "B": if (!set("month", number + 1)) return undefined; break;
            case "d": if (!set("day", number)) return undefined; break;
            case "H": if (!set("hour", number)) return undefined; break;
            case "I": twelve = number; break;
            case "M": if (!set("minute", number)) return undefined; break;
            case "S": if (!set("second", number)) return undefined; break;
            case "p": meridiem = number; break;
            case "a": case "A": weekday = number + 1; break;
        }
    }
    if (twelve !== undefined) {
        if (twelve < 1 || twelve > 12 || meridiem === undefined) return undefined;
        parts.hour = twelve % 12 + meridiem * 12;
    }
    const ms = utcDate(parts);
    if (ms === undefined) return undefined;
    if (weekday !== undefined) {
        const date = new Date(ms);
        const luxonWeekday = (date.getUTCDay() + 6) % 7 + 1;
        if (luxonWeekday !== weekday) return undefined;
    }
    return { parts, seconds: directives.some((directive) => directive.code === "S") };
}
/** Parse a user draft. Conversion errors are returned; malformed owner configuration throws. */
export function parseEditorValue(kind, input, locale, options = {}) {
    dateKind(kind); checkedOptions(options, ["previous", "showSeconds"]); const configured = editorLocaleFor(kind, locale); boolOption(options.showSeconds);
    const previous = options.previous === undefined ? null : canonical(kind, options.previous, configured);
    const bounded = boundedInput(input); if (bounded) return bounded;
    const raw = input.trim(); if (!raw) return { ok: true, value: false };
    const showSeconds = options.showSeconds ?? true;
    const zone = kind === "date" ? "UTC" : configured.tz;
    if (previous !== null && raw === render(previous, dateTimeFormat(kind, configured, showSeconds), configured, zone)) return { ok: true, value: options.previous };
    if (kind === "date") {
        const iso = raw.match(DATE_WIRE);
        const parsed = iso ? { parts: { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]), hour: 0, minute: 0, second: 0 }, seconds: false } : parseComponents(raw, dateTimeFormat(kind, configured, showSeconds), configured);
        if (!parsed) return dateFail(messageFor(kind));
        return valueFromParts(kind, parsed.parts, configured, options.previous);
    }
    const iso = raw.match(ISO_INPUT);
    let parsed;
    if (iso) {
        parsed = { parts: { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]), hour: Number(iso[4]), minute: Number(iso[5]), second: Number(iso[6] ?? 0) }, seconds: iso[6] !== undefined };
        if (utcDate(parsed.parts) === undefined) return dateFail(messageFor(kind));
        if (iso[7]) {
            const offset = iso[7];
            if (offset.toUpperCase() !== "Z" && (Number(offset.slice(1, 3)) > 23 || Number(offset.slice(4, 6)) > 59)) return dateFail(messageFor(kind));
            let absolute = Date.parse(raw.replace(" ", "T"));
            if (!Number.isFinite(absolute)) return dateFail(messageFor(kind));
            const absoluteUtc = zonedParts(absolute, "UTC");
            if (absoluteUtc.year < 1 || absoluteUtc.year > 9999) return dateFail(messageFor(kind));
            if (!parsed.seconds && !showSeconds && previous !== null) {
                const previousSecond = zonedParts(previous, configured.tz).second;
                absolute += (previousSecond - new Date(absolute).getUTCSeconds()) * 1000;
            }
            return { ok: true, value: wireFromMs(absolute, "datetime") };
        }
    } else parsed = parseComponents(raw, dateTimeFormat(kind, configured, showSeconds), configured);
    if (!parsed) return dateFail(messageFor(kind));
    if (!parsed.seconds && !showSeconds && previous !== null) parsed.parts.second = zonedParts(previous, configured.tz).second;
    return localValue(parsed.parts, configured, options.previous);
}
export function formatTimeValue(value, locale, showSeconds = false) {
    const configured = editorLocaleFor("time", locale); boolOption(showSeconds); const parsed = canonicalTime(value);
    return parsed === null ? "" : render(parsed, timeFormat(configured, showSeconds), configured, "UTC");
}
function roundingOption(rounding) {
    if (!Number.isInteger(rounding) || rounding < 0 || rounding > 60) throw new ClientError("validation", "Time rounding must be an integer from 0 to 60 minutes.");
}
export function roundTimeValue(value, rounding) {
    roundingOption(rounding);
    if (typeof value !== "string") throw new ClientError("server", "Invalid represented time value.");
    const parsed = canonicalTime(value);
    if (parsed === null) throw new ClientError("server", "Invalid represented time value.");
    const date = new Date(parsed);
    const hour = date.getUTCHours(), minute = date.getUTCMinutes(), second = date.getUTCSeconds();
    const rounded = rounding <= 1 ? minute : Math.round(minute / rounding) * rounding;
    const bounded = (hour * 60 + rounded) % 1440;
    return `${pad2(Math.floor(bounded / 60))}:${pad2(bounded % 60)}:${pad2(second)}`;
}
export function parseTimeValue(input, locale, options = {}) {
    checkedOptions(options, ["previous", "showSeconds", "rounding"]);
    const configured = editorLocaleFor("time", locale); boolOption(options.showSeconds);
    if (options.rounding !== undefined) roundingOption(options.rounding);
    roundingOption(options.rounding ?? 0);
    const previous = options.previous === undefined ? null : canonicalTime(options.previous);
    const bounded = boundedInput(input); if (bounded) return bounded;
    const raw = input.trim(); if (!raw) return { ok: true, value: false };
    const native = raw.match(NATIVE_TIME);
    const showSeconds = options.showSeconds ?? false;
    const parsed = native ? { parts: { year: 2000, month: 1, day: 1, hour: Number(native[1]), minute: Number(native[2]), second: Number(native[3] ?? 0) }, seconds: native[3] !== undefined } : parseComponents(raw, timeFormat(configured, showSeconds), configured);
    if (!parsed || utcDate(parsed.parts) === undefined) return dateFail("Enter a valid time.");
    if (!parsed.seconds && !showSeconds && previous !== null) parsed.parts.second = new Date(previous).getUTCSeconds();
    const value = `${pad2(parsed.parts.hour)}:${pad2(parsed.parts.minute)}:${pad2(parsed.parts.second)}`;
    return { ok: true, value: roundTimeValue(value, options.rounding ?? 0) };
}
/** At most 240 desktop suggestions; rounding <=5 uses quarter-hour suggestions. */
export function timeSuggestions(rounding = 5) {
    roundingOption(rounding);
    const step = rounding <= 5 ? 15 : rounding, values = [];
    for (let hour = 0; hour < 24; hour++) for (let minute = 0; minute < 60; minute += step) values.push(`${pad2(hour)}:${pad2(minute)}:00`);
    return values;
}

// ========================================================================================
// GROUP: numeric values -- numeric-values.ts
// ========================================================================================
const NUMERIC_INPUT_LIMIT = 256;
const GROUPING_LIMIT = 8;
const DISPLAY_DIGITS_LIMIT = 20;
function checkedKind(kind) { if (kind !== "integer" && kind !== "float") throw new ClientError("validation", "Invalid numeric kind."); }
function checkedLocale(locale) {
    const failLocale = () => { throw new ClientError("server", "Invalid numeric locale."); };
    if (locale === null || typeof locale !== "object" || Array.isArray(locale)) failLocale();
    const keys = Reflect.ownKeys(locale);
    if (keys.length !== 3 || keys.some((key) => key !== "decimal_point" && key !== "thousands_sep" && key !== "grouping")) failLocale();
    const decimal = locale.decimal_point, separator = locale.thousands_sep;
    if (typeof decimal !== "string" || [...decimal].length !== 1 || /[\s0-9+\-eE\u0000-\u001f\u007f]/u.test(decimal)) failLocale();
    if (typeof separator !== "string" || separator !== "" && ([...separator].length !== 1 || /[0-9+\-eE\u0000-\u001f\u007f]/u.test(separator)) || decimal === separator) failLocale();
    const grouping = locale.grouping;
    if (!Array.isArray(grouping) || grouping.length > GROUPING_LIMIT) failLocale();
    for (const [index, width] of grouping.entries()) {
        if (!Number.isInteger(width) || width < 0 || width > 9 && width !== 127) failLocale();
        if ((width === 0 || width === 127) && index !== grouping.length - 1 || width === 0 && index === 0) failLocale();
    }
}
/** Applies a finite grouping program: 0 repeats the previous width, 127 stops grouping. */
function groupInteger(digits, locale) {
    if (locale.thousands_sep === "" || !locale.grouping.length || locale.grouping[0] === 127) return digits;
    const groups = [];
    let end = digits.length, index = 0, previous = 0;
    while (end > 0) {
        const instruction = locale.grouping[index];
        if (instruction === undefined || instruction === 127) break;
        const width = instruction === 0 ? previous : instruction;
        if (end <= width) break;
        groups.push(digits.slice(end - width, end));
        end -= width;
        previous = width;
        if (instruction !== 0) index++;
    }
    groups.push(digits.slice(0, end));
    return groups.reverse().join(locale.thousands_sep);
}
/** Number.toString may use an exponent; expand its bounded, finite representation without rounding. */
function decimalText(value) {
    const text = String(value);
    const exponentAt = text.indexOf("e");
    if (exponentAt === -1) return text;
    const mantissa = text.slice(0, exponentAt), exponent = Number(text.slice(exponentAt + 1));
    const dot = mantissa.indexOf(".");
    const before = dot === -1 ? mantissa.length : dot;
    const digits = mantissa.replace(".", "");
    const position = before + exponent;
    if (position <= 0) return `0.${"0".repeat(-position)}${digits}`;
    if (position >= digits.length) return digits + "0".repeat(position - digits.length);
    return `${digits.slice(0, position)}.${digits.slice(position)}`;
}
function canonicalDecimal(whole, fraction) {
    const integer = whole.replace(/^0+/, "") || "0";
    const decimal = fraction.replace(/0+$/, "");
    return decimal ? `${integer}.${decimal}` : integer;
}
function invalidInput(input, kind) {
    const message = kind === "integer"
        ? `Enter a valid integer between -9007199254740991 and 9007199254740991: ${JSON.stringify(input)}.`
        : `Enter a valid finite number: ${JSON.stringify(input)}.`;
    throw new ClientError("validation", message);
}
/** Parse a localized decimal draft into the existing JSON numeric value contract. */
export function parseNumeric(input, kind, locale) {
    checkedKind(kind); checkedLocale(locale);
    if (typeof input !== "string") throw new ClientError("validation", "Numeric input must be text.");
    if (input.length > NUMERIC_INPUT_LIMIT) throw new ClientError("validation", "Numeric input exceeds 256 characters.");
    if (input.trim() === "") return false;
    const padding = locale.thousands_sep === " " ? /^[\t\r\n]+|[\t\r\n]+$/g : /^[ \t\r\n]+|[ \t\r\n]+$/g;
    let draft = input.replace(padding, "");
    const negative = draft.startsWith("-");
    if (negative || draft.startsWith("+")) draft = draft.slice(1);
    const parts = draft.split(locale.decimal_point);
    if (parts.length > 2 || kind === "integer" && parts.length !== 1) invalidInput(input, kind);
    const localizedWhole = parts[0];
    if (localizedWhole === undefined) invalidInput(input, kind);
    const fraction = parts.length === 2 ? parts[1] : "";
    if (fraction === undefined || !/^[0-9]*$/.test(fraction)) invalidInput(input, kind);
    const separator = locale.thousands_sep;
    const whole = separator === "" ? localizedWhole : localizedWhole.split(separator).join("");
    if (!/^[0-9]*$/.test(whole) || whole === "" && fraction === "") invalidInput(input, kind);
    if (separator !== "" && localizedWhole.includes(separator) && groupInteger(whole, locale) !== localizedWhole) invalidInput(input, kind);
    const canonical = canonicalDecimal(whole, fraction);
    const value = Number(`${negative ? "-" : ""}${canonical}`);
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER || kind === "integer" && !Number.isSafeInteger(value)) invalidInput(input, kind);
    const represented = decimalText(Math.abs(value)).split(".");
    const representedWhole = represented[0];
    if (representedWhole === undefined) throw new ClientError("server", "Invalid represented numeric value.");
    if (canonical !== canonicalDecimal(representedWhole, represented[1] ?? "")) throw new ClientError("validation", `Numeric input loses precision: ${JSON.stringify(input)}.`);
    return value;
}
/** Format a represented JSON number using explicit res.lang settings. */
export function formatNumeric(value, kind, locale, digits) {
    checkedKind(kind); checkedLocale(locale);
    if (digits !== undefined && (!Number.isInteger(digits) || digits < 0 || digits > DISPLAY_DIGITS_LIMIT)) throw new ClientError("validation", "Numeric display precision must be an integer from 0 to 20.");
    if (kind === "integer" && digits !== undefined && digits !== 0) throw new ClientError("validation", "Integer fields cannot declare fractional display precision.");
    if (value === false) return "";
    if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER || kind === "integer" && !Number.isSafeInteger(value)) throw new ClientError("server", "Invalid represented numeric value.");
    const text = digits === undefined ? decimalText(Math.abs(value)) : Math.abs(value).toFixed(digits);
    const parts = text.split(".");
    const whole = parts[0];
    if (whole === undefined) throw new ClientError("server", "Invalid represented numeric value.");
    const result = `${value < 0 ? "-" : ""}${groupInteger(whole, locale)}${parts[1] === undefined ? "" : locale.decimal_point + parts[1]}`;
    if (result.length > 384) throw new ClientError("server", "Numeric display exceeds 384 characters.");
    return result;
}
/** Move the decimal point of a finite number by `places` digits through its decimal text. */
function shiftDecimal(value, places) {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new ClientError("server", "Invalid represented numeric value.");
    const [whole = "0", fraction = ""] = decimalText(Math.abs(value)).split(".");
    const digits = whole + fraction, point = whole.length + places;
    const text = point <= 0 ? `0.${"0".repeat(-point)}${digits}` : point >= digits.length ? digits + "0".repeat(point - digits.length) : `${digits.slice(0, point)}.${digits.slice(point)}`;
    const shifted = Number(`${value < 0 ? "-" : ""}${text}`);
    if (!Number.isFinite(shifted) || Math.abs(shifted) > Number.MAX_SAFE_INTEGER) throw new ClientError("validation", "Percentage is outside the supported range.");
    return shifted;
}
export function percentFromFraction(fraction) { return shiftDecimal(fraction, 2); }
export function fractionFromPercent(percent) { return shiftDecimal(percent, -2); }

// ========================================================================================
// GROUP: record state & x2many commands -- record.ts / record-workspace.ts / x2many.ts
// ========================================================================================
export const BIN_SIZE_CONTEXT = Object.freeze({ bin_size: true });
const BIN_SIZE_TEXT = /^\d+\.\d{2} (bytes|Kb|Mb|Gb|Tb)$/;
/** True for binary field values that only carry server metadata (legacy size text
 *  or Odoo 20 `{size, checksum, filename?}`) and must not be written back. */
export function isBinarySize(value) {
    if (typeof value === "string") return BIN_SIZE_TEXT.test(value);
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    if (keys.some((key) => !["size", "checksum", "filename"].includes(key))) return false;
    return Number.isSafeInteger(value.size) && value.size >= 0
        && typeof value.checksum === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value.checksum);
}
export const passwordModels = new Set(["res.users.identitycheck", "change.password.own", "change.password.wizard", "change.password.user"]);

/** Bounded addon CSS hooks; never CSS source, markup or an action identity. */
export function notificationClasses(value, owner) {
    const invalid = (reason) => { throw new ClientError(owner === "notification" ? "validation" : "server", `Invalid ${owner} className: ${reason}`); };
    if (typeof value !== "string") return invalid("expected text");
    if (value.length > 512 || byteLength(value) > 512) return invalid("exceeds 512 UTF-8 bytes");
    const tokens = value.split(" ").filter((token) => token !== "");
    if (tokens.some((token) => !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(token))) return invalid("tokens must match [A-Za-z_][A-Za-z0-9_-]* and be separated by ASCII spaces");
    if (tokens.length > 8) return invalid("expected at most 8 tokens");
    const seen = new Set();
    for (const token of tokens) {
        if (token.length > 64) return invalid("token exceeds 64 bytes");
        if (seen.has(token)) return invalid(`duplicate token '${token}'`);
        seen.add(token);
    }
    return tokens.join(" ");
}
/** Build a bounded record read specification; a one2many read includes its line views. */
export function specification(fields, seen = new Set()) {
    return Object.fromEntries(fields.map((field) => [field.name, fieldSpecification(field, seen)]));
}
function fieldSpecification(field, seen) {
    if (field.kind === "one2many" && field.subview && !seen.has(field.subview)) {
        const next = new Set(seen);
        next.add(field.subview);
        return { fields: { display_name: {}, ...specification(lineFields(field.subview), next) } };
    }
    if (!field.relation) return {};
    const context = constantRelationContext(field);
    return { fields: { display_name: {}, ...(field.options?.color_field && field.options.color_field.model === field.relation ? { [field.options.color_field.name]: {} } : {}) }, ...(context ? { context } : {}) };
}
/** The fields of a one2many line: its list columns, then the line form's fields. */
export function lineFields(subview) {
    const form = subview.form?.fields ?? [];
    const formNames = new Set(form.map((field) => field.name));
    const listed = (subview.list || []).filter((field) => field && !field.isWidget && typeof field.name === "string" && field.name);
    return combineFields([...listed.filter((field) => !formNames.has(field.name)), ...form]);
}
let nextLine = 0;
export function newLineKey() { return `line_${++nextLine}`; }
function lineArray(value, label) {
    return value === undefined || value === false ? [] : array(value, label).map((line) => object(line, "one2many line"));
}
/** Serialize one2many lines as Odoo command tuples (create/update/delete). */
export function lineCommands(field, value, initial, refs = false, scope = {}) {
    const subview = field.subview, commands = [], kept = new Set();
    const validate = !refs;
    for (const line of lineArray(value, "one2many lines")) {
        if (line["id"] === undefined) {
            if (!subview) throw new ClientError("unsupported", `${field.label}: lines cannot be created without the line views.`);
            commands.push([0, refs && typeof line["__key"] === "string" && line["__key"] ? line["__key"] : 0, lineVals(subview, field.relationField, line, null, validate, scope)]);
            continue;
        }
        const id = integer(line["id"], "line id");
        kept.add(id);
        if (line["__changed"] === undefined) continue;
        if (!subview) throw new ClientError("unsupported", `${field.label}: lines cannot be edited without the line views.`);
        const changed = array(line["__changed"], "changed line fields").map((name) => text(name, "changed line field"));
        if (changed.length) commands.push([1, id, lineVals(subview, field.relationField, line, changed, validate, scope)]);
    }
    for (const line of lineArray(initial, "stored one2many lines")) {
        if (line["id"] === undefined) continue;
        const id = integer(line["id"], "line id");
        if (!kept.has(id)) commands.push([2, id, 0]);
    }
    return commands;
}
/** Apply occurrence modifiers in the line's own value scope before validation or parent writes. */
export function linePolicy(subview, line, scope = {}) {
    if (!subview.form) return lineFields(subview);
    const occurrences = occurrenceFields(effectiveNodes(subview.form.nodes, lineFields(subview), line, false, scope));
    const present = new Set(occurrences.map((field) => field.name));
    return combineFields([...occurrences, ...lineFields(subview).filter((field) => !present.has(field.name))]);
}
const touchedNewLines = new Map();
export function touchNewLine(key, fields) {
    const touched = touchedNewLines.get(key) ?? new Set();
    for (const name of fields) touched.add(name);
    touchedNewLines.set(key, touched);
}
/** Test-isolation helper: forget which new lines were edited (not part of the source API). */
export function clearTouchedNewLines() { touchedNewLines.clear(); }
function untouchedEmptyRelation(field, line) {
    const value = line[field.name], key = line["__key"];
    return field.kind === "many2many" && (value === false || Array.isArray(value) && value.length === 0)
        && !(typeof key === "string" && touchedNewLines.get(key)?.has(field.name));
}
function lineVals(subview, inverse, line, changed, validate, scope = {}) {
    const vals = {};
    for (const field of linePolicy(subview, line, scope)) {
        if (field.name === inverse) continue;
        if (validate && field.required && !field.readonly && !field.invisible && field.kind !== "boolean" && field.descriptor?.store !== false && (line[field.name] === false || line[field.name] === null || line[field.name] === undefined || line[field.name] === "" || Array.isArray(line[field.name]) && line[field.name].length === 0)) {
            throw new ClientError("validation", `${field.label} is required.`);
        }
        if (field.name === "id" || field.readonly && !field.forceSave || field.kind === "one2many" || !Object.hasOwn(line, field.name)) continue;
        if (changed && !changed.includes(field.name)) continue;
        if (!changed && untouchedEmptyRelation(field, line)) continue;
        if (field.kind === "binary" && isBinarySize(line[field.name])) continue;
        vals[field.name] = writableValue(field, line[field.name]);
    }
    return vals;
}
/** Decode nested many2many command arrays inside a parent onchange's one2many line payload. */
export function applyLinePayload(subview, previous, patch, isNew) {
    const base = previous ? { ...previous } : {};
    const fields = subview ? lineFields(subview) : undefined;
    for (const [key, raw] of Object.entries(patch)) {
        const field = fields?.find((candidate) => candidate.name === key);
        if (field?.kind === "many2many" && Array.isArray(raw) && raw.some(Array.isArray)) base[key] = relationDiff(isNew ? undefined : base[key], raw);
        else base[key] = raw;
    }
    return base;
}
/** Apply an onchange's one2many commands to the lines the form holds. */
export function lineDiff(previous, update, subview) {
    let values = lineArray(previous, "previous lines");
    const commands = array(update, "line commands");
    let stored;
    function storedIndex(id) {
        if (commands.length === 1) return values.findIndex((line) => line["id"] === id);
        if (!stored) {
            stored = new Map();
            for (const [index, line] of values.entries()) {
                const key = line["id"];
                if (typeof key === "number" && !stored.has(key)) stored.set(key, index);
            }
        }
        return stored.get(id) ?? -1;
    }
    for (const raw of commands) {
        const command = array(raw, "line command"), code = command[0];
        if (code === 5) { values = []; stored?.clear(); continue; }
        if (code === 0) {
            const line = { ...applyLinePayload(subview, undefined, object(command[2], "new line"), true), __key: newLineKey() };
            values.push(line);
            if ("id" in line && typeof line.id === "number" && stored && !stored.has(line.id)) stored.set(line.id, values.length - 1);
            continue;
        }
        const ref = command[1];
        if (typeof ref === "string" && ref) {
            const unsaved = (line) => line["id"] === undefined && line["__key"] === ref;
            if (code === 2 || code === 3) { values = values.filter((line) => !unsaved(line)); stored = undefined; continue; }
            if (code !== 1) throw new ClientError("unsupported", "Onchange returned a line command for a line that is not stored yet.");
            const index = values.findIndex(unsaved);
            if (index < 0) throw new ClientError("server", "Onchange updated an unknown line.");
            values[index] = applyLinePayload(subview, values[index], object(command[2], "line update"), false);
            if (values[index]["id"] !== undefined) stored = undefined;
            continue;
        }
        if (typeof ref !== "number") throw new ClientError("unsupported", "Onchange returned a line command for a line that is not stored yet.");
        const id = integer(ref, "line id");
        if (id === 0) throw new ClientError("server", "Onchange returned a line command for a line it cannot name.");
        if (code === 2 || code === 3) {
            values = values.filter((line) => line["id"] !== id);
            stored = undefined;
        } else if (code === 4) {
            if (storedIndex(id) < 0) {
                values.push({ ...(command[2] && typeof command[2] === "object" ? applyLinePayload(subview, undefined, object(command[2], "linked line"), true) : {}), id });
                stored?.set(id, values.length - 1);
            }
        } else if (code === 1) {
            const index = storedIndex(id);
            if (index < 0) throw new ClientError("server", "Onchange updated an unknown line.");
            values[index] = { ...applyLinePayload(subview, values[index], object(command[2], "line update"), false), id };
        } else throw new ClientError("unsupported", "Unsupported line command.");
    }
    return values;
}
/** Serialize a record field value for RPC writes, preserving kinds and relation commands. */
export function writableValue(field, value, initial, refs = false, scope = {}) {
    if (field.kind === "one2many") return lineCommands(field, value, initial, refs, scope);
    if ((value === false || value === null || value === undefined) && field.kind !== "boolean") return field.kind === "many2many" ? [[6, 0, []]] : null;
    if (field.kind === "many2one") {
        if (Array.isArray(value)) return integer(value[0], "relation id");
        return value && typeof value === "object" ? integer(object(value, "relation value")["id"], "relation id") : value;
    }
    if (field.kind === "many2many") {
        const raw = array(value, "relation values");
        const items = raw.some(Array.isArray) ? relationDiff([], raw) : raw;
        return [[6, 0, items.map((item) => typeof item === "number" ? integer(item, "relation id") : integer(object(item, "relation value")["id"], "relation id"))]];
    }
    return value;
}
/** Serialize parent record draft fields for a one2many line's virtual inverse many2one. */
export function parentOnchangeValues(fields, values) {
    const out = { id: false };
    for (const field of fields) {
        if (field.name === "id" || field.name === "display_name" || field.kind === "one2many" || !Object.hasOwn(values, field.name)) continue;
        if (field.kind === "binary" && isBinarySize(values[field.name])) continue;
        out[field.name] = writableValue(field, values[field.name]);
    }
    return out;
}
/** Serialize a one2many line's current values (including readonly fields) for `<line_model>/onchange`. */
export function lineOnchangeValues(fields, line) {
    const out = {};
    for (const field of fields) {
        if (field.name === "id" || field.kind === "one2many" || !Object.hasOwn(line, field.name)) continue;
        if (line["id"] === undefined && untouchedEmptyRelation(field, line)) continue;
        if (field.kind === "binary" && isBinarySize(line[field.name])) continue;
        out[field.name] = writableValue(field, line[field.name]);
    }
    return out;
}
/** Validate and normalize an optional onchange warning payload. */
export function parseOnchangeWarning(raw) {
    if (raw === undefined) return undefined;
    const warning = object(raw, "onchange warning");
    for (const key of Object.keys(warning)) if (!["title", "message", "type", "className", "sticky"].includes(key)) throw new ClientError("server", `Unknown onchange warning option: ${key}.`);
    const className = Object.hasOwn(warning, "className") ? notificationClasses(warning["className"], "onchange warning") : undefined;
    if (Object.hasOwn(warning, "sticky") && typeof warning["sticky"] !== "boolean") throw new ClientError("server", "Onchange warning sticky must be boolean.");
    if (typeof warning["message"] !== "string" || warning["title"] !== undefined && typeof warning["title"] !== "string" || warning["type"] !== undefined && typeof warning["type"] !== "string") throw new ClientError("server", "Invalid onchange warning.");
    const title = warning["title"] === undefined ? "Warning" : warning["title"];
    const type = warning["type"] === undefined ? "dialog" : warning["type"];
    if (byteLength(warning["message"]) > 8192) throw new ClientError("server", "Onchange warning message must be text of at most 8192 bytes.");
    if (byteLength(title) > 4096 || type.length > 256) throw new ClientError("server", "Onchange warning exceeds its text limit.");
    return { title, message: warning["message"], type, ...(className === undefined ? {} : { className }), ...(Object.hasOwn(warning, "sticky") ? { sticky: warning["sticky"] } : {}) };
}
/** Apply an onchange `value` map onto a line or record value dictionary. */
export function applyOnchangeUpdate(fields, current, update, firstCall) {
    let values = { ...current };
    const keys = [];
    for (const [key, value] of Object.entries(update)) {
        const field = fields.find((candidate) => candidate.name === key);
        if (!field) throw new ClientError("server", "Onchange returned an unrequested field.");
        const previous = firstCall ? undefined : values[key];
        const resolved = field.kind === "many2many" ? relationDiff(previous, value) : field.kind === "one2many" ? lineDiff(previous, value, field.subview) : value;
        values = { ...values, [key]: resolved };
        keys.push(key);
    }
    if (firstCall) {
        for (const field of fields) {
            if ((field.kind === "one2many" || field.kind === "many2many") && Object.hasOwn(values, field.name) && !Object.hasOwn(update, field.name)) values = { ...values, [field.name]: [] };
        }
    }
    return { values, keys };
}
/** Apply many2many/x2many command tuples onto the held records. */
export function relationDiff(previous, update, defaults = false) {
    let values = previous === undefined || previous === false ? [] : [...array(previous, "previous relations")];
    const idOf = (value) => typeof value === "number" ? integer(value, "relation id") : integer(object(value)["id"], "relation id");
    for (const raw of array(update, "relation commands")) {
        const command = array(raw, "relation command"), code = command[0];
        if (command.length !== 3) throw new ClientError("server", "Invalid relation command.");
        if (code === 5) { values = []; continue; }
        if (code === 6) { values = array(command[2], "relation IDs").map((id) => integer(id, "relation id")); continue; }
        if (code === 0) throw new ClientError("unsupported", "Inline creation of related records requires the relational subform slice.");
        const id = integer(command[1], "relation id");
        if (code === 2 || code === 3) values = values.filter((value) => idOf(value) !== id);
        else if (code === 4) { if (!values.some((value) => idOf(value) === id)) values.push(defaults && command[2] === 0 ? id : { ...object(command[2], "linked record"), id }); }
        else if (code === 1) {
            const index = values.findIndex((value) => idOf(value) === id);
            if (index < 0) throw new ClientError("server", "Onchange updated an unknown related record.");
            const old = values[index]; values[index] = { ...(typeof old === "number" ? { id: old } : object(old)), ...object(command[2], "relation update"), id };
        } else throw new ClientError("unsupported", "Unsupported relation command.");
    }
    return values;
}

/** A single form owner flushes local drafts before any save path and resets them on authoritative changes. */
export class RecordState {
    draftVersion = 0;
    editorOwner = undefined;
    resetIdentity = {};
    values = {};
    initial = {};
    changes = new Set();
    policyFields = undefined;
    policyFailure = undefined;
    unknownWrite = false;
    pending = false;
    pendingOnchange = undefined;
    id = undefined;
    warning = "";
    warningDetails = undefined;
    constructor(rpc, model, fields, context) {
        this.rpc = rpc;
        this.model = model;
        this.fields = fields;
        this.context = context;
    }
    /** Attach the mounted form; the returned disposer cannot detach a replacement owner. */
    bindEditorOwner(owner) {
        if (this.editorOwner) throw new ClientError("validation", "This record already has an editor owner.");
        this.editorOwner = owner;
        return () => { if (this.editorOwner === owner) { this.editorOwner = undefined; this.resetIdentity = {}; } };
    }
    /** Publish effective occurrence policy atomically before a save; expression failure remains blocking. */
    updatePolicy(fields, failure) {
        if (fields.some((field) => !this.fields.some((item) => item.name === field.name))) throw new ClientError("server", "Effective policy names an unrequested field.");
        this.policyFields = fields; this.policyFailure = failure;
    }
    get effectiveFields() { return this.policyFields ?? this.fields; }
    /** Effective presentation/save policy from the last successful form evaluation. */
    get currentFields() { return this.effectiveFields; }
    get dirty() { return this.changes.size !== 0; }
    /** Whether `name` differs from the loaded or last saved value. */
    isChanged(name) { return this.changes.has(name); }
    get busy() { return this.pending; }
    /** A load or save blocks the form; a pending onchange is awaited by save and cancelled by discard. */
    get operationBusy() { return Boolean(this.pending && !this.pendingOnchange); }
    /** A sent save requires authoritative readback before another write. */
    get writeUncertain() { return this.unknownWrite; }
    args(extra) { return { ...extra, context: this.context }; }
    readArgs(extra) { return { ...extra, context: { ...this.context, ...BIN_SIZE_CONTEXT } }; }
    async load(id) {
        if (this.pending) throw new ClientError("validation", "Wait for the current operation to complete.");
        const previous = {
            id: this.id, values: this.values, initial: this.initial, changes: this.changes,
            unknownWrite: this.unknownWrite, warning: this.warning, warningDetails: this.warningDetails,
        };
        this.pending = true;
        try {
            if (this.unknownWrite && this.id !== undefined && id !== this.id) {
                throw new ClientError("ambiguous", "Reload the same record to verify the previous change before navigating away.");
            }
            if (this.unknownWrite && this.id === undefined && id === undefined) {
                object(await this.rpc.call(this.model, "default_get", this.args({ fields: this.fields.map((field) => field.name) })), "defaults");
                throw new ClientError("ambiguous", "Defaults cannot verify whether this record was created. Find it before continuing.");
            }
            if (id === undefined) {
                this.id = undefined;
                this.values = object(await this.rpc.call(this.model, "default_get", this.args({ fields: this.fields.map((field) => field.name) })), "defaults");
                for (const field of this.fields) {
                    if (field.kind === "one2many" && Object.hasOwn(this.values, field.name)) {
                        const value = this.values[field.name];
                        const items = value === false ? [] : array(value, "line defaults");
                        const normalized = items.some(Array.isArray) ? lineDiff(undefined, items, field.subview) : items.map((lineId) => ({ id: integer(lineId, "default line id") }));
                        this.values = { ...this.values, [field.name]: normalized };
                        continue;
                    }
                    if (field.kind !== "many2many" || !Object.hasOwn(this.values, field.name)) continue;
                    const value = this.values[field.name];
                    const items = value === false ? [] : array(value, "relation defaults");
                    const normalized = items.some(Array.isArray) ? relationDiff(undefined, items, true) : items.map((relationId) => integer(relationId, "default relation id"));
                    this.values = { ...this.values, [field.name]: normalized };
                }
                await this.applyOnchange("");
            } else {
                const records = array(await this.rpc.call(this.model, "web_read", this.readArgs({ ids: [id], specification: specification(this.fields) })), "records");
                if (records.length === 0) throw new ClientError("validation", "This record no longer exists, or you may no longer open it.");
                if (records.length !== 1 || object(records[0])["id"] !== id) throw new ClientError("server", "The response did not match the requested record.");
                this.id = id;
                this.values = object(records[0]);
            }
            this.editorOwner?.admit(this.values);
            this.resetIdentity = {};
            this.initial = structuredClone(this.values);
            this.changes.clear();
            this.unknownWrite = false;
            this.draftVersion += 1;
            this.editorOwner?.reset();
        } catch (error) {
            this.id = previous.id;
            this.values = previous.values;
            this.initial = previous.initial;
            this.changes = previous.changes;
            this.unknownWrite = previous.unknownWrite;
            this.warning = previous.warning;
            this.warningDetails = previous.warningDetails;
            throw error;
        } finally { this.pending = false; }
    }
    /** Stage all related endpoint changes after validating the complete set; never publish half a range. */
    changeMany(changes) {
        const entries = Object.entries(changes);
        if (!entries.length || entries.length > this.fields.length) throw new ClientError("validation", "Invalid field change set.");
        if (this.pending) throw new ClientError("validation", "Wait for the current operation to complete.");
        for (const [name] of entries) {
            const field = this.effectiveFields.find((candidate) => candidate.name === name);
            if (!field || field.readonly || name === "id") throw new ClientError("validation", "This field cannot be edited.");
        }
        const values = { ...this.values }, changed = new Set(this.changes);
        for (const [name, value] of entries) {
            values[name] = value;
            if (JSON.stringify(value) === JSON.stringify(this.initial[name])) changed.delete(name); else changed.add(name);
        }
        this.values = values; this.changes = changed;
    }
    change(name, value) { this.changeMany({ [name]: value }); }
    discard() {
        this.draftVersion += 1; this.resetIdentity = {};
        if (this.pendingOnchange) {
            // The in-flight onchange belongs to the abandoned draft; its reset identity
            // no longer matches, so it cannot apply its values after the reset.
            this.pendingOnchange = undefined;
            this.pending = false;
        }
        this.values = structuredClone(this.initial);
        this.changes.clear(); this.warning = ""; this.warningDetails = undefined; this.editorOwner?.reset();
    }
    vals(all, withReadonly = false, refs = false) {
        return Object.fromEntries(this.effectiveFields.filter((field) => field.name !== "id" && (withReadonly || !field.readonly || field.forceSave)
            && (all || this.changes.has(field.name)) && Object.hasOwn(this.values, field.name)
            && !(field.kind === "binary" && isBinarySize(this.values[field.name])))
            .map((field) => [field.name, writableValue(field, this.values[field.name], this.initial[field.name], refs, { parentValues: this.values, parentFields: this.fields, context: this.context })]));
    }
    async applyOnchange(name) {
        const identity = this.resetIdentity;
        const response = await this.rpc.call(this.model, "onchange", this.args({
            ids: this.id === undefined ? [] : [this.id], values: this.vals(true, true, true),
            field_names: typeof name === "string" ? name ? [name] : [] : [...name], fields_spec: specification(this.fields),
        }));
        if (identity !== this.resetIdentity) throw new ClientError("validation", "Onchange was superseded by a record reset.");
        const result = object(response, "onchange response");
        const update = object(result["value"], "onchange values");
        this.editorOwner?.admit({ ...this.values, ...update });
        const firstCall = name.length === 0;
        const applied = applyOnchangeUpdate(this.fields, this.values, update, firstCall);
        this.values = applied.values;
        if (!firstCall) for (const key of applied.keys) this.changes.add(key);
        this.editorOwner?.onchangeAccepted(this.values);
        if (result["warning"] !== undefined) {
            this.warning = ""; this.warningDetails = undefined;
            const details = parseOnchangeWarning(result["warning"]);
            if (details) { this.warning = details.message; this.warningDetails = details; }
        } else { this.warning = ""; this.warningDetails = undefined; }
    }
    async onchange(name) {
        if (this.pending) throw new ClientError("validation", "Wait for the current operation to complete.");
        if (passwordModels.has(this.model)) return;
        this.pending = true;
        const job = this.applyOnchange(name);
        this.pendingOnchange = job;
        try { await job; }
        finally {
            if (this.pendingOnchange === job) {
                this.pendingOnchange = undefined;
                this.pending = false;
            }
        }
    }
    async save() {
        if (passwordModels.has(this.model)) throw new ClientError("validation", "A password form is submitted with its button; it is never saved.");
        if (this.policyFailure) throw this.policyFailure;
        if (this.unknownWrite) throw new ClientError("ambiguous", "Reload the record before another write; the previous change may already be saved.");
        if (this.pending && !this.pendingOnchange) throw new ClientError("validation", "Wait for the current operation to complete.");
        const owner = this.editorOwner, identity = this.resetIdentity;
        if (this.pendingOnchange) {
            await this.pendingOnchange;
            if (this.editorOwner !== owner) throw new ClientError("validation", "The record editor owner changed before saving.");
            if (this.resetIdentity !== identity) throw new ClientError("validation", "Save was superseded by a record reset.");
        }
        if (owner) {
            const admission = owner.beforeSave();
            if (admission !== undefined) await admission;
            if (this.editorOwner !== owner) throw new ClientError("validation", "The record editor owner changed before saving.");
            if (this.resetIdentity !== identity) throw new ClientError("validation", "Save was superseded by a record reset.");
        }
        if (this.pendingOnchange) {
            await this.pendingOnchange;
            if (this.editorOwner !== owner) throw new ClientError("validation", "The record editor owner changed before saving.");
            if (this.resetIdentity !== identity) throw new ClientError("validation", "Save was superseded by a record reset.");
        }
        if (this.pending) throw new ClientError("validation", "Wait for the current operation to complete.");
        if (this.unknownWrite) throw new ClientError("ambiguous", "Reload the record before another write; the previous change may already be saved.");
        for (const field of this.effectiveFields) {
            const value = this.values[field.name];
            if (field.required && !field.readonly && !field.invisible && (value === undefined || value === null || value === "" || field.kind !== "boolean" && value === false
                || (field.kind === "one2many" || field.kind === "many2many") && Array.isArray(value) && value.length === 0)) {
                throw new ClientError("validation", `${field.label} is required.`);
            }
        }
        this.pending = true;
        let received = false;
        try {
            owner?.setSaving(true);
            const response = await this.rpc.call(this.model, "web_save", this.readArgs({
                ids: this.id === undefined ? [] : [this.id], vals: this.vals(this.id === undefined), specification: specification(this.fields),
            }), { write: true });
            received = true;
            const rows = array(response, "saved records");
            if (rows.length !== 1) { this.unknownWrite = true; throw new ClientError("ambiguous", "Unexpected save response. Check whether the record was saved before continuing."); }
            const saved = object(rows[0]), id = integer(saved["id"], "saved record id");
            if (!id || this.id !== undefined && id !== this.id) { this.unknownWrite = true; throw new ClientError("ambiguous", "Save response did not match the record. Reload before continuing."); }
            this.editorOwner?.admit(saved);
            this.id = id; this.values = saved; this.initial = structuredClone(saved); this.changes.clear(); this.editorOwner?.reset();
        } catch (error) {
            if (received || error instanceof ClientError && (error.kind === "ambiguous" || error.status >= 500)) this.unknownWrite = true;
            if (received && !(error instanceof ClientError && error.kind === "ambiguous")) throw new ClientError("ambiguous", "The save response was invalid. Reload the record before another write.");
            throw error;
        } finally { this.pending = false; owner?.setSaving(false); }
    }
}

/** Bounded projection for client actions which navigate a hierarchy or display a file collection. */
export async function workspacePage(rpc, query) {
    const { fields, signal, ...args } = query;
    const data = await rpc.call(query.model, "web_search_read", {
        domain: args.domain,
        context: args.context,
        limit: args.limit,
        offset: args.offset ?? 0,
        order: args.order,
        specification: Array.isArray(fields) ? Object.fromEntries(fields.map((name) => [name, {}])) : fields,
    }, signal ? { signal } : {});
    if (!data || typeof data !== "object" || !("records" in data) || !Array.isArray(data.records) || !("length" in data)
        || typeof data.length !== "number" || !Number.isSafeInteger(data.length) || data.records.length > query.limit
        || !data.records.every((row) => row && Number.isSafeInteger(row.id) && row.id > 0)) {
        throw new Error("Invalid record page.");
    }
    return { records: data.records, total: data.length };
}
export function relatedId(value) {
    const id = Array.isArray(value) ? value[0] : value && typeof value === "object" && "id" in value ? value.id : value;
    return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

// ---- x2many.ts pure row edit state & line helpers -------------------------------------
export const SUBVIEW_DEPTH = 3;
const subListInlineEdit = new WeakMap();
const INLINE_EDIT_KINDS = new Set(["char", "text", "integer", "float", "monetary", "selection", "boolean", "date", "datetime", "many2one", "many2many", "reference"]);
const INLINE_UNSUPPORTED_WIDGETS = new Set(["password", "html", "code", "image", "binary", "image_url", "many2many_tags_avatar", "one2many"]);
export function rowIdentity(line, index) {
    if (typeof line["__key"] === "string" && line["__key"]) return `k:${line["__key"]}`;
    if (typeof line["id"] === "number" && Number.isSafeInteger(line["id"])) return `i:${line["id"]}`;
    return `n:${index}`;
}
export function getInlineEdit(subview, fieldName) { return subview ? subListInlineEdit.get(subview)?.get(fieldName) : undefined; }
export function setInlineEdit(subview, fieldName, state) {
    let map = subListInlineEdit.get(subview);
    if (!map) { map = new Map(); subListInlineEdit.set(subview, map); }
    map.set(fieldName, state);
}
export function clearInlineEdit(subview, fieldName) { if (!subview) return; subListInlineEdit.get(subview)?.delete(fieldName); }
export function isInlineEditableColumn(column, environment) {
    if (!INLINE_EDIT_KINDS.has(column.kind)) return false;
    if (column.options?.password === true) return false;
    if (column.widget && INLINE_UNSUPPORTED_WIDGETS.has(column.widget)) return false;
    if ((column.kind === "many2one" || column.kind === "many2many") && !environment.messages) return false;
    return true;
}
/** The views a one2many names for its lines in its constant context (`list_view_ref`, `form_view_ref`). */
export function viewRefs(field) {
    const context = constantRelationContext(field), refs = {};
    for (const key of ["list_view_ref", "form_view_ref"]) { const value = context?.[key]; if (typeof value === "string" && value) refs[key] = value; }
    return Object.keys(refs).length ? refs : undefined;
}
/** Attach bounded nested one2many subviews without creating model cycles. */
export async function attachSubviews(description, view, load, chain = new Set([description.model]), byModel = new Map(), depth = 0) {
    await Promise.all(view.fields.map(async (field) => {
        if (field.kind !== "one2many" || field.relation === null) return;
        const relation = field.relation;
        if (depth > 0 && chain.has(relation)) return;
        const existing = field.subview && field.subview.model === relation && Array.isArray(field.subview.list) ? field.subview : undefined;
        const embeddedComplete = Boolean(existing && existing.list.length > 0 && existing.form);
        const inverse = (candidate) => candidate.name === field.relationField;
        let subview, error, nested = null;
        if (embeddedComplete) {
            subview = existing;
            if (depth + 1 < SUBVIEW_DEPTH && !chain.has(relation)) {
                nested = {
                    target: { model: relation, fields: existing.fields, views: new Map(Object.entries(existing.views ?? field.views ?? {})) },
                    form: existing.form,
                };
            }
        } else {
            const refs = viewRefs(field), key = refs ? `${relation} ${JSON.stringify(refs)}` : relation;
            let comodel = byModel.get(key);
            if (!comodel) { comodel = load(relation, refs); byModel.set(key, comodel); }
            try {
                const target = await comodel;
                const list = target.views.get("list"), form = target.views.get("form");
                if (!list && !form && !existing) throw new ClientError("unsupported", `${relation} has no list or form view.`);
                const listSource = existing && existing.list.length
                    ? existing.list
                    : (list?.columns ?? list?.fields ?? form?.fields ?? []);
                const formView = existing?.form ?? (form?.mode === "record" ? form : undefined);
                const comodelFields = existing?.fields ?? target.fields;
                subview = {
                    model: relation,
                    list: listSource.filter((candidate) => !inverse(candidate)),
                    form: formView,
                    fields: comodelFields,
                    ...(existing?.views ? { views: existing.views } : {}),
                };
                if (formView && depth + 1 < SUBVIEW_DEPTH && !chain.has(relation)) {
                    const nestedViews = new Map(target.views);
                    if (existing?.views) for (const [type, built] of Object.entries(existing.views)) nestedViews.set(type, built);
                    if (formView) nestedViews.set("form", formView);
                    nested = { target: { model: relation, fields: comodelFields, views: nestedViews }, form: formView };
                }
            } catch (failure) {
                if (!existing) error = failure instanceof Error ? failure.message : "The lines cannot be described.";
                else subview = existing;
            }
        }
        if (nested) await attachSubviews(nested.target, nested.form, load, new Set([...chain, relation]), byModel, depth + 1);
        const occurrences = [];
        const collect = (nodes) => { for (const node of nodes) {
            if (node.kind === "field" && node.field.name === field.name) occurrences.push(node.field);
            else if ("children" in node) collect(node.children);
        } };
        collect(view.nodes);
        for (const target of [...occurrences, ...view.fields.filter((candidate) => candidate.name === field.name)]) {
            if (!target) continue;
            if (subview) target.subview = subview;
            if (error !== undefined) target.subviewError = error;
        }
    }));
}
export function lineList(value) { return value === undefined || value === false ? [] : array(value, "one2many lines").map((line) => object(line, "one2many line")); }
export function lineLabel(line, subview) {
    if (typeof line["display_name"] === "string" && line["display_name"]) return line["display_name"];
    const first = subview?.list.find((field) => !field.isWidget && field.kind === "char");
    const name = first ? line[first.name] : undefined;
    return typeof name === "string" && name ? name : line["id"] === undefined ? "New line" : `#${String(line["id"])}`;
}
/** Normalize a line default as the line form's widgets hold values. */
export function lineDefault(field, value) {
    if (field.kind !== "many2many") return value;
    const items = value === false || value === undefined ? [] : array(value, "relation defaults");
    if (!items.some(Array.isArray)) return items.map((id) => integer(id, "default relation id"));
    let ids = [];
    for (const raw of items) {
        const command = array(raw, "relation command");
        if (command[0] === 5) ids = [];
        else if (command[0] === 6) ids = array(command[2], "relation IDs").map((id) => integer(id, "relation id"));
        else if (command[0] === 4) ids.push(integer(command[1], "relation id"));
        else throw new ClientError("unsupported", "Unsupported default for a line relation.");
    }
    return ids;
}
const NUMERIC_LINE_DEFAULTS = new Set(["integer", "float", "monetary", "percentage"]);
/** Normalize a raw line `default_get` payload to the line form's held values. */
export function normalizeLineDefaults(defaults, fields) {
    const normalized = {};
    for (const field of fields) {
        if (Object.hasOwn(defaults, field.name)) {
            normalized[field.name] = lineDefault(field, defaults[field.name]);
        } else if (field.required && !field.readonly && !field.invisible && !field.modifiers && NUMERIC_LINE_DEFAULTS.has(field.kind)) {
            normalized[field.name] = 0;
        }
    }
    return normalized;
}
export function missingLineField(subview, inverse, values, scope = {}) {
    return linePolicy(subview, values, scope).find((field) => {
        if (field.name === inverse || !field.required || field.readonly || field.invisible || field.kind === "boolean" || field.descriptor?.store === false) return false;
        const value = values[field.name];
        return value === undefined || value === null || value === false || value === "" || Array.isArray(value) && value.length === 0;
    });
}
export const nativeLineScalars = new Set(["char", "text", "integer", "float", "monetary"]);
export function lineDependency(value, name) {
    if (value === null || typeof value !== "object") return false;
    return "name" in value && value.name === name || "nodes" in value && Array.isArray(value.nodes)
        && value.nodes.some((node) => node?.kind === "name" && node.name === name);
}
/** Custom widgets and declarations that read a record value still get a fresh line presentation. */
export function presentationReads(nodes, name) {
    return nodes.some((node) => {
        if (node.kind === "field") {
            const { field, widget } = node;
            return widget !== field.kind && widget !== "many2many_tags"
                || Object.values(field.modifiers ?? {}).some((expression) => lineDependency(expression, name))
                || Object.values(field.options ?? {}).some((option) => lineDependency(option, name));
        }
        if (node.kind === "widget") return true;
        if (node.invisible && lineDependency(node.invisible, name)) return true;
        return "children" in node && presentationReads(node.children, name);
    });
}
/** Start editing a row; an untouched fresh draft row that is replaced is dropped locally. */
export function beginInlineEditRow(subview, fieldName, rowKey, focusColumn, liveItems, change, signal) {
    const previous = getInlineEdit(subview, fieldName);
    if (previous?.fresh && previous.rowKey !== rowKey) {
        const freshIndex = liveItems.findIndex((item, index) => rowIdentity(item, index) === previous.rowKey);
        if (freshIndex >= 0 && liveItems[freshIndex]["id"] === undefined) {
            const nextItems = liveItems.filter((_, index) => index !== freshIndex);
            setInlineEdit(subview, fieldName, { rowKey, ...(focusColumn ? { focusColumn } : {}), latestItems: nextItems, latestChange: change, signal });
            return { liveItems: nextItems, replacedFresh: true };
        }
    }
    setInlineEdit(subview, fieldName, { rowKey, ...(focusColumn ? { focusColumn } : {}), latestItems: liveItems, latestChange: change, signal });
    return { liveItems, replacedFresh: false };
}
/** Start a brand-new inline row; nothing is sent to the parent until the first cell edit. */
export function startFreshInlineEdit(subview, fieldName, key, focusColumn, liveItems, change, signal) {
    const state = { rowKey: `k:${key}`, ...(focusColumn ? { focusColumn } : {}), fresh: true, latestItems: liveItems, latestChange: change, signal };
    setInlineEdit(subview, fieldName, state);
    return state;
}
/** Leave the active row; an untouched fresh row is removed without a parent change RPC. */
export function dropFreshInlineEdit(subview, fieldName, liveItems) {
    const current = getInlineEdit(subview, fieldName);
    if (!current) return { liveItems, dropped: false };
    clearInlineEdit(subview, fieldName);
    if (current.fresh) {
        const index = liveItems.findIndex((line, i) => rowIdentity(line, i) === current.rowKey);
        if (index >= 0 && liveItems[index]["id"] === undefined) return { liveItems: liveItems.filter((_, i) => i !== index), dropped: true };
    }
    return { liveItems, dropped: false };
}
/** Apply one inline cell edit to the held line, marking stored lines changed and new lines touched. */
export function updateInlineCellDraft(current, columnName, next) {
    const draft = { ...current, [columnName]: next };
    if (typeof draft["__key"] === "string") touchNewLine(draft["__key"], [columnName]);
    if (draft["id"] !== undefined) {
        const previous = draft["__changed"] === undefined ? [] : array(draft["__changed"], "changed line fields");
        draft["__changed"] = [...new Set([...previous, columnName])];
    }
    return draft;
}
/** Merge a line onchange answer without overwriting fields edited locally while it travelled. */
export function mergeInlineOnchange(latest, sent, outcome) {
    const merged = { ...latest };
    const appliedKeys = [];
    for (const key of outcome.changedKeys) {
        if (Object.is(latest[key], sent[key]) && JSON.stringify(latest[key]) !== JSON.stringify(outcome.values[key])) {
            merged[key] = outcome.values[key];
            appliedKeys.push(key);
        }
    }
    if (appliedKeys.length) {
        if (typeof merged["__key"] === "string") touchNewLine(merged["__key"], appliedKeys);
        if (merged["id"] !== undefined) {
            const previous = merged["__changed"] === undefined ? [] : array(merged["__changed"], "changed line fields");
            merged["__changed"] = [...new Set([...previous, ...appliedKeys])];
        }
    }
    return { merged, appliedKeys };
}

// ---- record-form.ts pure helpers ------------------------------------------------------
/** Node-keyed state that survives re-rendering from per-render effective node copies. */
export class SourceKeyed extends Map {
    constructor() { super(); this.origin = new Map(); }
    source(key) { return this.origin.get(key) ?? key; }
    get(key) { return super.get(this.source(key)); }
    set(key, value) { return super.set(this.source(key), value); }
    has(key) { return super.has(this.source(key)); }
    delete(key) { return super.delete(this.source(key)); }
}
export const NON_TITLE_CHARS = new Set(["note", "reason", "communication", "memo", "payment_ref", "ref", "description"]);
export function declaredTitle(nodes) {
    return nodes.some((node) => node.kind === "title" || (node.kind === "root" || node.kind === "sheet") && declaredTitle(node.children));
}
/** Legacy fallback title only for views that have not declared a standard XML title region. */
export function fallbackTitleField(view, hasFooter = false) {
    if (declaredTitle(view.nodes)) return undefined;
    return view.fields.find((field) => field.name === "name" && field.kind === "char")
        ?? (hasFooter ? undefined : view.fields.find((field) => field.kind === "char" && !NON_TITLE_CHARS.has(field.name)));
}
export function markReadonlyNodes(nodes) {
    return nodes.map((node) => node.kind === "field" ? { ...node, field: { ...node.field, readonly: true } }
        : "children" in node ? { ...node, children: markReadonlyNodes(node.children) } : node);
}
/** RecordForm draft staging compares empty-ish drafts as unset (false/null/undefined/""). */
export function normalizeDraftValue(value) { return value === null || value === undefined || value === "" ? false : value; }
export function draftValuesEqual(a, b) { return Object.is(normalizeDraftValue(a), normalizeDraftValue(b)); }
/** Emptiness used by occurrence validation: widget hook first, booleans never empty. */
export function evaluateFieldEmptiness(field, value, widget = {}) {
    const result = widget.isEmpty ? widget.isEmpty(value) : field.kind === "boolean" ? false
        : value === undefined || value === null || value === false || value === "" || Array.isArray(value) && value.length === 0;
    if (typeof result !== "boolean") throw new ClientError("validation", "Field emptiness hook must return a boolean.");
    return result;
}
/** Validity result of a rendered occurrence field: "ok" | "missing" | "invalid". */
export function evaluateFieldValidity(field, value, widget = {}) {
    const currentEmpty = evaluateFieldEmptiness(field, value, widget);
    const result = widget.isValid ? widget.isValid(value) : true;
    if (typeof result !== "boolean") throw new ClientError("validation", "Field validity hook must return a boolean.");
    if (widget.isEmpty && field.required && !field.readonly && !field.invisible && currentEmpty) return "missing";
    return result ? "ok" : "invalid";
}

// ---- view edit / read mode decisions (record-form.ts + app.ts read-first) -------------
export const FORM_EDIT_MODES = Object.freeze(["read", "edit"]);

/** Context values treated as false by the view mode rules (false, 0, "false", "0"). */
export function falsyContextValue(value) {
    if (value === false || value === 0) return true;
    if (typeof value === "string") {
        const text = value.trim().toLowerCase();
        return text === "false" || text === "0";
    }
    return false;
}

/** Validate the `edit_mode` attribute of a <form> (`undefined` when absent). */
export function formEditMode(attrs, options = {}) {
    const source = attrs && typeof attrs === "object" && !Array.isArray(attrs) ? attrs : {};
    if (!Object.hasOwn(source, "edit_mode")) return undefined;
    const value = source.edit_mode;
    if (!FORM_EDIT_MODES.includes(value)) throw new ClientError("server", "Invalid form edit mode.");
    const mode = typeof options.mode === "string" ? options.mode : "record";
    if (value === "read" && (options.canEdit === false || mode === "service")) {
        throw new ClientError("server", "Read mode requires an editable record form.");
    }
    return value;
}

/** Hard read-only request from view props or action params (never switchable). */
export function viewReadonlyForced(props, params) {
    const p = props && typeof props === "object" ? props : {};
    const q = params && typeof params === "object" ? params : {};
    return p.readonly === true || q.readonly === true || q.readOnly === true
        || q.mode === "readonly" || q.mode === "read";
}

/** Whether the record may be edited: view arch `edit`, context.edit and forced read-only. */
export function formCanEdit(view, options = {}) {
    if (viewReadonlyForced(options.props, options.params)) return false;
    if (view && view.canEdit === false) return false;
    const context = options.context && typeof options.context === "object" ? options.context : {};
    return !falsyContextValue(context.edit);
}

/** A read-first form (`edit_mode="read"`) showing a saved record. */
export function formReadFirst(view, options = {}) {
    const params = options.params && typeof options.params === "object" ? options.params : {};
    if (params.mode === "edit") return false;
    return Boolean(view && view.editMode === "read" && formCanEdit(view, options));
}

/** Read-only state when a record opens (or reloads). New records open editable. */
export function formInitialReadonly(view, options = {}) {
    if (viewReadonlyForced(options.props, options.params)) return true;
    if (!options.saved) return false;
    if (!formCanEdit(view, options)) return true;
    return formReadFirst(view, options);
}

/** Read-only state after a successful save. Ordinary editable forms stay in edit. */
export function formReadonlyAfterSave(view, options = {}) {
    if (viewReadonlyForced(options.props, options.params)) return true;
    if (!formCanEdit(view, options)) return true;
    return formReadFirst(view, options);
}

/** Switch from read to edit: only a saved record the user may edit. */
export function formCanSwitchToEdit(view, options = {}) {
    const id = options.recordId;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return false;
    return formCanEdit(view, options);
}
