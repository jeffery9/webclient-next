/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Bounded QWeb-like template renderer for kanban arch <templates> (pure, no @odoo imports).
// Sources (read-only): Odoo's card/kanban template conventions (`t-name`, `t-if`/`t-elif`/
// `t-else`, `t-foreach`/`t-as`/`t-key`, `t-set`/`t-value`, `t-out`/`t-esc`, `t-call`,
// `t-att-*`, `t-attf-*`, `t-att`) and kanban record scope (`record.<field>.raw_value` /
// `.value`, `widget.editable`, `selection_mode`, object/action buttons).
// The arch is hostile input: expressions are parsed by a small JS-like grammar and
// evaluated without eval/new Function, tags/attributes are allowlisted, and every
// length/depth/node budget is bounded. Nothing here throws or touches the DOM.

const MAX_EXPRESSION_LENGTH = 2048;
const MAX_EXPRESSION_TOKENS = 512;
const MAX_EXPRESSION_NODES = 512;
const MAX_EXPRESSION_DEPTH = 48;
const MAX_EVAL_STEPS = 4000;
const MAX_TEMPLATE_DEPTH = 32;
const MAX_TEMPLATE_NODES = 4096;
const MAX_FOREACH_ITEMS = 200;
const MAX_CALL_DEPTH = 12;
const MAX_CALLS = 128;
const MAX_TEXT_LENGTH = 4096;
const MAX_ATTRIBUTE_LENGTH = 2048;
const MAX_CLASS_LENGTH = 1024;
const MAX_STYLE_LENGTH = 1024;
const MAX_URL_LENGTH = 1024;
const MAX_OBJECT_ENTRIES = 64;

const EXPRESSION_CACHE = new Map();
const EXPRESSION_CACHE_LIMIT = 1024;

const VALID_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BLOCKED_NAMES = new Set([
    "__proto__", "constructor", "prototype", "__defineGetter__", "__defineSetter__",
    "__lookupGetter__", "__lookupSetter__", "valueOf", "toString", "toLocaleString",
    "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "call", "apply", "bind",
]);
const MATH_NS = Object.freeze({ __qwebNamespace: "Math" });
const JSON_NS = Object.freeze({ __qwebNamespace: "JSON" });
const ARRAY_CTOR = Object.freeze({ __qwebCtor: "Array" });

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function isPlainObject(value) {
    if (!isRecord(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

// ---- expression tokenizer / parser ------------------------------------------------------
const TWO_CHAR_OPS = new Set(["==", "!=", "<=", ">=", "&&", "||", "**"]);
const THREE_CHAR_OPS = new Set(["===", "!==", "..."]);
const SINGLE_CHAR_OPS = new Set(["+", "-", "*", "/", "%", "<", ">", "!", "?", ":", ".", ",", "(", ")", "[", "]", "{", "}"]);

function tokenizeQwebExpression(source) {
    const tokens = [];
    let index = 0;
    const length = source.length;
    while (index < length) {
        const character = source[index];
        if (/\s/.test(character)) { index++; continue; }
        if (character === "'" || character === '"') {
            const quote = character;
            let value = "";
            index++;
            let closed = false;
            while (index < length) {
                const current = source[index++];
                if (current === quote) { closed = true; break; }
                if (current === "\\") {
                    if (index >= length) throw new Error("Unterminated escape.");
                    const escape = source[index++];
                    const simple = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', "0": "\0" };
                    if (Object.hasOwn(simple, escape)) value += simple[escape];
                    else if (escape === "x") {
                        const hex = source.slice(index, index + 2);
                        if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error("Invalid hex escape.");
                        value += String.fromCharCode(parseInt(hex, 16));
                        index += 2;
                    } else value += escape;
                    continue;
                }
                if (current === "\n" || current === "\r") throw new Error("Newline in string.");
                value += current;
                if (value.length > MAX_EXPRESSION_LENGTH) throw new Error("String literal too long.");
            }
            if (!closed) throw new Error("Unterminated string.");
            tokens.push({ type: "str", value });
            if (tokens.length > MAX_EXPRESSION_TOKENS) throw new Error("Too many tokens.");
            continue;
        }
        const number = /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)/.exec(source.slice(index));
        if (number) {
            tokens.push({ type: "number", value: number[0] });
            index += number[0].length;
            if (tokens.length > MAX_EXPRESSION_TOKENS) throw new Error("Too many tokens.");
            continue;
        }
        const name = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(source.slice(index));
        if (name) {
            tokens.push({ type: "name", value: name[0] });
            index += name[0].length;
            if (tokens.length > MAX_EXPRESSION_TOKENS) throw new Error("Too many tokens.");
            continue;
        }
        const three = source.slice(index, index + 3);
        if (THREE_CHAR_OPS.has(three)) {
            tokens.push({ type: "op", value: three });
            index += 3;
            if (tokens.length > MAX_EXPRESSION_TOKENS) throw new Error("Too many tokens.");
            continue;
        }
        const two = source.slice(index, index + 2);
        if (TWO_CHAR_OPS.has(two)) {
            tokens.push({ type: "op", value: two });
            index += 2;
            if (tokens.length > MAX_EXPRESSION_TOKENS) throw new Error("Too many tokens.");
            continue;
        }
        if (SINGLE_CHAR_OPS.has(character)) {
            tokens.push({ type: "op", value: character });
            index++;
            if (tokens.length > MAX_EXPRESSION_TOKENS) throw new Error("Too many tokens.");
            continue;
        }
        throw new Error(`Unsupported character ${JSON.stringify(character)}.`);
    }
    return tokens;
}

function parseQwebExpressionAst(source) {
    if (typeof source !== "string" || !source.trim() || source.length > MAX_EXPRESSION_LENGTH) return null;
    let tokens;
    try { tokens = tokenizeQwebExpression(source); } catch { return null; }
    if (!tokens.length) return null;
    let position = 0;
    let nodeCount = 0;
    const next = () => tokens[position];
    const isOp = (value) => {
        const token = next();
        return Boolean(token && token.type === "op" && token.value === value);
    };
    const isName = (value) => {
        const token = next();
        return Boolean(token && token.type === "name" && token.value === value);
    };
    const acceptOp = (value) => { if (isOp(value)) { position++; return true; } return false; };
    const acceptName = (value) => { if (isName(value)) { position++; return true; } return false; };
    const build = (node) => {
        if (++nodeCount > MAX_EXPRESSION_NODES) throw new Error("Expression too complex.");
        return node;
    };
    const parseExpression = (depth) => {
        if (depth > MAX_EXPRESSION_DEPTH) throw new Error("Expression too deep.");
        return parseConditional(depth + 1);
    };
    const parseArguments = (depth) => {
        const args = [];
        if (acceptOp(")")) return args;
        for (;;) {
            if (args.length >= 32) throw new Error("Too many arguments.");
            if (acceptOp("...")) args.push(build({ type: "spread", value: parseExpression(depth) }));
            else args.push(parseExpression(depth));
            if (acceptOp(",")) {
                if (acceptOp(")")) return args;
                continue;
            }
            if (acceptOp(")")) return args;
            throw new Error("Expected comma or closing parenthesis.");
        }
    };
    const parsePostfix = (base, depth) => {
        let node = base;
        for (;;) {
            if (acceptOp(".")) {
                const token = next();
                if (!token || token.type !== "name") throw new Error("Expected attribute name.");
                position++;
                node = build({ type: "member", object: node, property: token.value });
                continue;
            }
            if (acceptOp("[")) {
                const property = parseExpression(depth);
                if (!acceptOp("]")) throw new Error("Expected closing bracket.");
                node = build({ type: "member", object: node, computed: property });
                continue;
            }
            if (acceptOp("(")) {
                const args = parseArguments(depth);
                node = build({ type: "call", callee: node, args });
                continue;
            }
            return node;
        }
    };
    const parsePrimary = (depth) => {
        if (depth > MAX_EXPRESSION_DEPTH) throw new Error("Expression too deep.");
        const token = next();
        if (!token) throw new Error("Unexpected end of expression.");
        if (token.type === "str") { position++; return build({ type: "literal", value: token.value }); }
        if (token.type === "number") {
            position++;
            const value = Number(token.value);
            if (!Number.isFinite(value)) throw new Error("Invalid number.");
            return build({ type: "literal", value });
        }
        if (token.type === "name") {
            position++;
            const name = token.value;
            if (name === "true") return build({ type: "literal", value: true });
            if (name === "false") return build({ type: "literal", value: false });
            if (name === "null" || name === "None") return build({ type: "literal", value: null });
            if (name === "undefined") return build({ type: "literal", value: undefined });
            if (name === "True") return build({ type: "literal", value: true });
            if (name === "False") return build({ type: "literal", value: false });
            return build({ type: "ident", name });
        }
        if (token.type === "op" && token.value === "[") {
            position++;
            const items = [];
            while (!acceptOp("]")) {
                if (!next()) throw new Error("Unterminated list.");
                if (items.length >= 64) throw new Error("List too long.");
                if (acceptOp("...")) items.push(build({ type: "spread", value: parseExpression(depth) }));
                else items.push(parseExpression(depth));
                if (acceptOp(",")) continue;
                if (acceptOp("]")) break;
                throw new Error("Expected comma or bracket.");
            }
            return build({ type: "array", items });
        }
        if (token.type === "op" && token.value === "{") {
            position++;
            const entries = [];
            while (!acceptOp("}")) {
                if (!next()) throw new Error("Unterminated dict.");
                if (entries.length >= MAX_OBJECT_ENTRIES) throw new Error("Object too large.");
                let key;
                const keyToken = next();
                if (keyToken && keyToken.type === "str") { position++; key = { type: "literal", value: keyToken.value }; }
                else if (keyToken && keyToken.type === "number") { position++; key = { type: "literal", value: Number(keyToken.value) }; }
                else if (keyToken && keyToken.type === "name") { position++; key = { type: "literal", value: keyToken.value }; }
                else if (acceptOp("[")) {
                    key = parseExpression(depth);
                    if (!acceptOp("]")) throw new Error("Expected closing bracket.");
                } else throw new Error("Invalid object key.");
                if (!acceptOp(":")) throw new Error("Expected colon.");
                const value = parseExpression(depth);
                entries.push([key, value]);
                if (acceptOp(",")) continue;
                if (acceptOp("}")) break;
                throw new Error("Expected comma or brace.");
            }
            return build({ type: "object", entries });
        }
        if (token.type === "op" && token.value === "(") {
            position++;
            if (acceptOp(")")) return build({ type: "literal", value: undefined });
            const first = parseExpression(depth);
            if (!acceptOp(")")) throw new Error("Expected closing parenthesis.");
            return first;
        }
        throw new Error("Unexpected token.");
    };
    const parseUnary = (depth) => {
        if (depth > MAX_EXPRESSION_DEPTH) throw new Error("Expression too deep.");
        const token = next();
        if (token && token.type === "op" && (token.value === "!" || token.value === "-" || token.value === "+")) {
            position++;
            return build({ type: "unary", op: token.value, argument: parseUnary(depth + 1) });
        }
        if (token && token.type === "name" && (token.value === "not" || token.value === "typeof")) {
            position++;
            return build({
                type: "unary",
                op: token.value === "not" ? "!" : "typeof",
                argument: parseUnary(depth + 1),
            });
        }
        if (token && token.type === "name" && token.value === "new") {
            position++;
            const callee = parsePostfix(parsePrimary(depth + 1), depth + 1);
            const args = callee.type === "call" ? callee.args : [];
            const target = callee.type === "call" ? callee.callee : callee;
            return parsePostfix(build({ type: "new", callee: target, args }), depth + 1);
        }
        return parsePostfix(parsePrimary(depth + 1), depth + 1);
    };
    const parseMultiplicative = (depth) => {
        let left = parseUnary(depth);
        for (;;) {
            const token = next();
            if (!token || token.type !== "op" || !["*", "/", "%"].includes(token.value)) return left;
            position++;
            left = build({ type: "binary", op: token.value, left, right: parseUnary(depth) });
        }
    };
    const parseAdditive = (depth) => {
        let left = parseMultiplicative(depth);
        for (;;) {
            const token = next();
            if (!token || token.type !== "op" || !["+", "-"].includes(token.value)) return left;
            position++;
            left = build({ type: "binary", op: token.value, left, right: parseMultiplicative(depth) });
        }
    };
    const parseComparison = (depth) => {
        let left = parseAdditive(depth);
        for (;;) {
            const token = next();
            if (!token) return left;
            let op = null;
            if (token.type === "op" && ["==", "!=", "===", "!==", "<", "<=", ">", ">="].includes(token.value)) {
                position++;
                op = token.value;
            } else if (token.type === "name" && token.value === "in") {
                position++;
                op = "in";
            } else if (token.type === "name" && token.value === "not") {
                const following = tokens[position + 1];
                if (following && following.type === "name" && following.value === "in") { position += 2; op = "not_in"; }
                else return left;
            } else if (token.type === "name" && token.value === "is") {
                position++;
                if (acceptName("not")) op = "!==";
                else op = "===";
            } else return left;
            left = build({ type: "binary", op, left, right: parseAdditive(depth) });
        }
    };
    const parseAnd = (depth) => {
        let left = parseComparison(depth);
        for (;;) {
            const token = next();
            if (token && token.type === "op" && token.value === "&&") position++;
            else if (token && token.type === "name" && token.value === "and") position++;
            else return left;
            left = build({ type: "binary", op: "&&", left, right: parseComparison(depth) });
        }
    };
    const parseOr = (depth) => {
        let left = parseAnd(depth);
        for (;;) {
            const token = next();
            if (token && token.type === "op" && token.value === "||") position++;
            else if (token && token.type === "name" && token.value === "or") position++;
            else return left;
            left = build({ type: "binary", op: "||", left, right: parseAnd(depth) });
        }
    };
    const parseConditional = (depth) => {
        if (depth > MAX_EXPRESSION_DEPTH) throw new Error("Expression too deep.");
        const test = parseOr(depth);
        if (!acceptOp("?")) return test;
        const consequent = parseExpression(depth);
        if (!acceptOp(":")) throw new Error("Expected colon.");
        const alternate = parseExpression(depth);
        return build({ type: "ternary", test, consequent, alternate });
    };
    try {
        const ast = parseConditional(0);
        if (position !== tokens.length) return null;
        return ast;
    } catch {
        return null;
    }
}

function cachedExpressionAst(source) {
    if (typeof source !== "string" || source.length > MAX_EXPRESSION_LENGTH) return null;
    if (EXPRESSION_CACHE.has(source)) return EXPRESSION_CACHE.get(source);
    const ast = parseQwebExpressionAst(source);
    if (EXPRESSION_CACHE.size >= EXPRESSION_CACHE_LIMIT) {
        const oldest = EXPRESSION_CACHE.keys().next();
        if (!oldest.done) EXPRESSION_CACHE.delete(oldest.value);
    }
    EXPRESSION_CACHE.set(source, ast);
    return ast;
}

// ---- expression evaluation ---------------------------------------------------------------
const isRange = (value) => isRecord(value) && Number.isSafeInteger(value.__qwebRange);

function toNumber(value) {
    if (typeof value === "number") return value;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (value === null) return 0;
    if (value === undefined) return NaN;
    if (typeof value === "string") return value.trim() === "" ? 0 : Number(value);
    return NaN;
}

export function qwebText(value) {
    if (value === null || value === undefined || value === false) return "";
    if (typeof value === "string") return value.length > MAX_TEXT_LENGTH ? value.slice(0, MAX_TEXT_LENGTH) : value;
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
        const text = String(value);
        return text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) : text;
    }
    if (Array.isArray(value)) {
        const parts = [];
        for (const item of value.slice(0, 128)) {
            const text = qwebText(item);
            if (text) parts.push(text);
        }
        const joined = parts.join(",");
        return joined.length > MAX_TEXT_LENGTH ? joined.slice(0, MAX_TEXT_LENGTH) : joined;
    }
    if (typeof value === "object") {
        if (value.__qwebNamespace || value.__qwebCtor) return "";
        if (isRange(value)) return String(value.__qwebRange);
        try {
            const text = JSON.stringify(value);
            return typeof text === "string" ? text.slice(0, MAX_TEXT_LENGTH) : "";
        } catch { return ""; }
    }
    return "";
}

function stringOf(value) {
    if (value === null) return "null";
    if (value === undefined) return "undefined";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (Array.isArray(value)) {
        return value.slice(0, 128).map((item) => stringOf(item)).join(",").slice(0, MAX_TEXT_LENGTH);
    }
    if (typeof value === "object") {
        if (value.__qwebNamespace || value.__qwebCtor || isRange(value)) return "";
        return qwebText(value);
    }
    return "";
}

function looseEqual(left, right) {
    if (left === right) return true;
    if ((left === null || left === undefined) && (right === null || right === undefined)) return true;
    if (typeof left === "boolean" || typeof right === "boolean") return toNumber(left) === toNumber(right);
    if (typeof left === "number" && typeof right === "string") return left === toNumber(right);
    if (typeof left === "string" && typeof right === "number") return toNumber(left) === right;
    return false;
}

function arrayIncludes(array, item) {
    for (const entry of array) {
        if (entry === item) return true;
        if (typeof entry === "number" && typeof item === "number" && Number.isNaN(entry) && Number.isNaN(item)) return true;
        if (typeof entry === "string" && typeof item === "string" && entry === item) return true;
    }
    return false;
}

function rangeEntries(count) {
    const size = Math.max(0, Math.min(Math.trunc(count), MAX_FOREACH_ITEMS));
    const result = [];
    for (let index = 0; index < size; index++) result.push(index);
    return result;
}

function callMethod(target, method, args) {
    if (target === null || target === undefined) return undefined;
    if (isRange(target)) {
        if (method === "keys") return rangeEntries(target.__qwebRange);
        if (method === "length") return target.__qwebRange;
        return undefined;
    }
    if (typeof target === "string") {
        const argument = (index) => (args[index] === undefined || args[index] === null ? "" : stringOf(args[index]));
        switch (method) {
            case "includes": return args.length > 0 ? target.includes(argument(0)) : false;
            case "startsWith": return args.length > 0 ? target.startsWith(argument(0)) : false;
            case "endsWith": return args.length > 0 ? target.endsWith(argument(0)) : false;
            case "toLowerCase": return target.toLowerCase();
            case "toUpperCase": return target.toUpperCase();
            case "trim": return target.trim();
            case "trimStart": return target.trimStart();
            case "trimEnd": return target.trimEnd();
            case "slice": return target.slice(toNumber(args[0]) || 0, args[1] === undefined ? undefined : toNumber(args[1]) || 0);
            case "substring": return target.substring(toNumber(args[0]) || 0, args[1] === undefined ? undefined : toNumber(args[1]) || 0);
            case "indexOf": return target.indexOf(argument(0));
            case "lastIndexOf": return target.lastIndexOf(argument(0));
            case "charAt": return target.charAt(toNumber(args[0]) || 0);
            case "split": {
                const separator = args[0] === undefined ? undefined : stringOf(args[0]);
                const pieces = separator === undefined ? [target] : target.split(separator);
                return pieces.slice(0, MAX_FOREACH_ITEMS);
            }
            case "toString": return target;
            case "concat": return args.slice(0, 16).map((item) => stringOf(item)).reduce((text, item) => text + item, target).slice(0, MAX_TEXT_LENGTH);
            default: return undefined;
        }
    }
    if (Array.isArray(target)) {
        switch (method) {
            case "includes": return args.length > 0 ? arrayIncludes(target, args[0]) : false;
            case "indexOf": return target.indexOf(args[0]);
            case "join": {
                const separator = args[0] === undefined ? "," : stringOf(args[0]);
                return target.slice(0, 128).map((item) => stringOf(item)).join(separator).slice(0, MAX_TEXT_LENGTH);
            }
            case "slice": return target.slice(toNumber(args[0]) || 0, args[1] === undefined ? undefined : toNumber(args[1]) || 0);
            case "concat": {
                const result = target.slice(0, 128);
                for (const item of args.slice(0, 16)) {
                    if (Array.isArray(item)) result.push(...item.slice(0, 64));
                    else result.push(item);
                }
                return result.slice(0, MAX_FOREACH_ITEMS);
            }
            case "toString": return stringOf(target);
            case "at": {
                const index = toNumber(args[0]) || 0;
                return index < 0 ? target[target.length + index] : target[index];
            }
            default: return undefined;
        }
    }
    if (typeof target === "number") {
        switch (method) {
            case "toFixed": {
                const digits = Math.max(0, Math.min(10, Math.trunc(toNumber(args[0]) || 0)));
                return Number.isFinite(target) ? target.toFixed(digits) : "NaN";
            }
            case "toString": return String(target);
            default: return undefined;
        }
    }
    if (typeof target === "boolean") {
        return method === "toString" ? String(target) : undefined;
    }
    return undefined;
}

function callMath(method, args) {
    const numbers = args.slice(0, 32).map((item) => toNumber(item));
    switch (method) {
        case "round": return Math.round(numbers[0]);
        case "floor": return Math.floor(numbers[0]);
        case "ceil": return Math.ceil(numbers[0]);
        case "trunc": return Math.trunc(numbers[0]);
        case "abs": return Math.abs(numbers[0]);
        case "min": return Math.min(...numbers);
        case "max": return Math.max(...numbers);
        case "pow": return Math.pow(numbers[0], numbers[1]);
        case "sqrt": return Math.sqrt(numbers[0]);
        default: return undefined;
    }
}

function callJsonParse(raw) {
    if (typeof raw !== "string" || raw.length > 8192) return undefined;
    try { return JSON.parse(raw); } catch { return undefined; }
}

function callGlobal(name, args) {
    switch (name) {
        case "Number": {
            if (args.length > 0 && typeof args[0] === "object" && args[0] !== null) return NaN;
            return args.length ? Number(args[0]) : 0;
        }
        case "parseInt": return Number.parseInt(stringOf(args[0]), Math.trunc(toNumber(args[1])) || 10);
        case "parseFloat": return Number.parseFloat(stringOf(args[0]));
        case "String": return args.length ? stringOf(args[0]) : "";
        case "Boolean": return Boolean(args[0]);
        case "Array": {
            if (args.length === 1 && typeof args[0] === "number" && Number.isFinite(args[0])) {
                return { __qwebRange: Math.max(0, Math.min(Math.trunc(args[0]), MAX_FOREACH_ITEMS)) };
            }
            return args.slice(0, MAX_FOREACH_ITEMS);
        }
        case "bool": return Boolean(args[0]);
        case "int": return Math.trunc(toNumber(args[0]));
        case "float": return toNumber(args[0]);
        case "str": return stringOf(args[0]);
        case "len": {
            const value = args[0];
            if (typeof value === "string" || Array.isArray(value)) return value.length;
            if (isRecord(value)) return isRange(value) ? value.__qwebRange : Object.keys(value).length;
            return 0;
        }
        case "abs": return Math.abs(toNumber(args[0]));
        case "min": return Math.min(...args.map((item) => toNumber(item)));
        case "max": return Math.max(...args.map((item) => toNumber(item)));
        case "round": return Math.round(toNumber(args[0]));
        default: return undefined;
    }
}

function evalQwebNode(node, scope, state, depth) {
    if (!node || typeof node !== "object" || depth > MAX_EXPRESSION_DEPTH) return undefined;
    if (++state.steps > MAX_EVAL_STEPS) return undefined;
    switch (node.type) {
        case "literal": return node.value;
        case "ident": {
            const name = node.name;
            if (name === "Math") return MATH_NS;
            if (name === "JSON") return JSON_NS;
            if (name === "Array") return ARRAY_CTOR;
            if (BLOCKED_NAMES.has(name)) return undefined;
            return scope && Object.hasOwn(scope, name) ? scope[name] : undefined;
        }
        case "array": {
            const result = [];
            for (const item of node.items.slice(0, 128)) {
                if (item.type === "spread") {
                    const spread = evalQwebNode(item.value, scope, state, depth + 1);
                    if (Array.isArray(spread)) {
                        for (const entry of spread.slice(0, MAX_FOREACH_ITEMS)) if (result.length < MAX_FOREACH_ITEMS) result.push(entry);
                    } else if (isRange(spread)) {
                        for (const entry of rangeEntries(spread.__qwebRange)) if (result.length < MAX_FOREACH_ITEMS) result.push(entry);
                    } else if (typeof spread === "string") {
                        for (const entry of [...spread.slice(0, MAX_FOREACH_ITEMS)]) if (result.length < MAX_FOREACH_ITEMS) result.push(entry);
                    }
                } else if (result.length < MAX_FOREACH_ITEMS) {
                    result.push(evalQwebNode(item, scope, state, depth + 1));
                }
            }
            return result;
        }
        case "object": {
            const result = {};
            for (const [keyNode, valueNode] of node.entries.slice(0, MAX_OBJECT_ENTRIES)) {
                const key = evalQwebNode(keyNode, scope, state, depth + 1);
                const name = typeof key === "string" || typeof key === "number" ? String(key) : "";
                if (!name || BLOCKED_NAMES.has(name)) continue;
                result[name] = evalQwebNode(valueNode, scope, state, depth + 1);
            }
            return result;
        }
        case "member": {
            const target = evalQwebNode(node.object, scope, state, depth + 1);
            const property = node.computed !== undefined ? evalQwebNode(node.computed, scope, state, depth + 1) : node.property;
            if (typeof property !== "string" && typeof property !== "number") return undefined;
            const key = String(property);
            if (!key || BLOCKED_NAMES.has(key)) return undefined;
            if (target === null || target === undefined) return undefined;
            if (target === MATH_NS || target === JSON_NS || target === ARRAY_CTOR) return undefined;
            if (Array.isArray(target)) {
                if (key === "length") return target.length;
                if (/^(?:0|[1-9]\d*)$/.test(key)) return target[Number(key)];
                return undefined;
            }
            if (typeof target === "string") {
                if (key === "length") return target.length;
                if (/^(?:0|[1-9]\d*)$/.test(key)) return target[Number(key)];
                return undefined;
            }
            if (isRange(target)) return key === "length" ? target.__qwebRange : undefined;
            if (isPlainObject(target)) return Object.hasOwn(target, key) ? target[key] : undefined;
            return undefined;
        }
        case "call": {
            const args = [];
            for (const argNode of node.args.slice(0, 32)) {
                if (argNode.type === "spread") {
                    const spread = evalQwebNode(argNode.value, scope, state, depth + 1);
                    if (Array.isArray(spread)) args.push(...spread.slice(0, 32));
                } else {
                    args.push(evalQwebNode(argNode, scope, state, depth + 1));
                }
            }
            if (node.callee.type === "member") {
                const property = node.callee.computed !== undefined
                    ? evalQwebNode(node.callee.computed, scope, state, depth + 1)
                    : node.callee.property;
                if (typeof property !== "string" || BLOCKED_NAMES.has(property)) return undefined;
                const owner = node.callee.object;
                if (owner && owner.type === "ident") {
                    if (owner.name === "Math") return callMath(property, args);
                    if (owner.name === "JSON") {
                        if (property === "parse") return callJsonParse(args[0]);
                        if (property === "stringify") {
                            if (args.length === 0 || typeof args[0] === "object" && args[0] !== null && typeof args[0]?.toJSON === "function") return undefined;
                            try { const text = JSON.stringify(args[0]); return typeof text === "string" ? text.slice(0, MAX_TEXT_LENGTH) : undefined; }
                            catch { return undefined; }
                        }
                        return undefined;
                    }
                    if (owner.name === "Array" && property === "isArray") return Array.isArray(args[0]);
                }
                const target = evalQwebNode(owner, scope, state, depth + 1);
                return callMethod(target, property, args);
            }
            if (node.callee.type === "ident") return callGlobal(node.callee.name, args);
            return undefined;
        }
        case "unary": {
            const value = evalQwebNode(node.argument, scope, state, depth + 1);
            if (node.op === "!") return !Boolean(value);
            if (node.op === "-") return -toNumber(value);
            if (node.op === "+") return toNumber(value);
            if (node.op === "typeof") {
                if (value === null) return "object";
                if (Array.isArray(value)) return "object";
                return typeof value;
            }
            return undefined;
        }
        case "binary": {
            if (node.op === "&&") {
                const left = evalQwebNode(node.left, scope, state, depth + 1);
                return Boolean(left) ? evalQwebNode(node.right, scope, state, depth + 1) : left;
            }
            if (node.op === "||") {
                const left = evalQwebNode(node.left, scope, state, depth + 1);
                return Boolean(left) ? left : evalQwebNode(node.right, scope, state, depth + 1);
            }
            const left = evalQwebNode(node.left, scope, state, depth + 1);
            const right = evalQwebNode(node.right, scope, state, depth + 1);
            switch (node.op) {
                case "+": {
                    if (typeof left === "string" || typeof right === "string" || Array.isArray(left) || Array.isArray(right)) {
                        return stringOf(left).concat(stringOf(right)).slice(0, MAX_TEXT_LENGTH);
                    }
                    return toNumber(left) + toNumber(right);
                }
                case "-": return toNumber(left) - toNumber(right);
                case "*": return toNumber(left) * toNumber(right);
                case "/": return toNumber(left) / toNumber(right);
                case "%": return toNumber(left) % toNumber(right);
                case "**": return Math.pow(toNumber(left), toNumber(right));
                case "===": return left === right || (typeof left === "number" && typeof right === "number" && Number.isNaN(left) && Number.isNaN(right));
                case "!==": return !(left === right || (typeof left === "number" && typeof right === "number" && Number.isNaN(left) && Number.isNaN(right)));
                case "==": return looseEqual(left, right);
                case "!=": return !looseEqual(left, right);
                case "<": case "<=": case ">": case ">=": {
                    if (typeof left === "string" && typeof right === "string") {
                        if (node.op === "<") return left < right;
                        if (node.op === "<=") return left <= right;
                        if (node.op === ">") return left > right;
                        return left >= right;
                    }
                    const a = toNumber(left), b = toNumber(right);
                    if (Number.isNaN(a) || Number.isNaN(b)) return false;
                    if (node.op === "<") return a < b;
                    if (node.op === "<=") return a <= b;
                    if (node.op === ">") return a > b;
                    return a >= b;
                }
                case "in": case "not_in": {
                    let present = false;
                    if (typeof right === "string") present = typeof left === "string" || typeof left === "number" ? right.includes(String(left)) : false;
                    else if (Array.isArray(right)) present = arrayIncludes(right, left);
                    else if (isPlainObject(right)) {
                        const key = stringOf(left);
                        present = !BLOCKED_NAMES.has(key) && Object.hasOwn(right, key);
                    }
                    return node.op === "in" ? present : !present;
                }
                default: return undefined;
            }
        }
        case "ternary":
            return Boolean(evalQwebNode(node.test, scope, state, depth + 1))
                ? evalQwebNode(node.consequent, scope, state, depth + 1)
                : evalQwebNode(node.alternate, scope, state, depth + 1);
        case "new": return undefined;
        default: return undefined;
    }
}

/** Evaluate a bounded QWeb expression against a plain scope; invalid expressions yield undefined. */
export function evaluateQwebExpression(source, scope) {
    if (typeof source !== "string") return undefined;
    const ast = cachedExpressionAst(source);
    if (!ast) return undefined;
    try {
        return evalQwebNode(ast, scope && typeof scope === "object" ? scope : Object.create(null), { steps: 0 }, 0);
    } catch {
        return undefined;
    }
}

export function qwebTruthy(value) { return Boolean(value); }

// ---- interpolation (t-attf-*) ------------------------------------------------------------
function findInterpolationEnd(text, start, double) {
    let index = start;
    let depth = 0;
    while (index < text.length) {
        const character = text[index];
        if (character === "'" || character === '"') {
            const quote = character;
            index++;
            while (index < text.length && text[index] !== quote) {
                if (text[index] === "\\") index++;
                index++;
            }
            index++;
            continue;
        }
        if (character === "{") { depth++; index++; continue; }
        if (character === "}") {
            if (depth > 0) { depth--; index++; continue; }
            if (double) {
                if (text[index + 1] === "}") return { end: index, next: index + 2 };
                index++;
                continue;
            }
            return { end: index, next: index + 1 };
        }
        index++;
    }
    return null;
}

/** Replace `#{expr}` / `{{ expr }}` placeholders of a t-attf-* value. */
export function qwebInterpolate(template, scope) {
    if (typeof template !== "string" || !template) return "";
    const source = template.length > MAX_ATTRIBUTE_LENGTH * 2 ? template.slice(0, MAX_ATTRIBUTE_LENGTH * 2) : template;
    let out = "";
    let index = 0;
    let replacements = 0;
    while (index < source.length && out.length < MAX_ATTRIBUTE_LENGTH) {
        const hash = source.indexOf("#{", index);
        const braces = source.indexOf("{{", index);
        let start = -1;
        let double = false;
        if (hash >= 0 && (braces < 0 || hash < braces)) { start = hash; double = false; }
        else if (braces >= 0) { start = braces; double = true; }
        if (start < 0) { out += source.slice(index); break; }
        out += source.slice(index, start);
        if (replacements >= 32) break;
        const openLength = double ? 2 : 2;
        const closing = findInterpolationEnd(source, start + openLength, double);
        if (!closing) { out += source.slice(start); break; }
        const expression = source.slice(start + openLength, closing.end);
        replacements++;
        out += qwebText(evaluateQwebExpression(expression, scope));
        index = closing.next;
    }
    return out.length > MAX_ATTRIBUTE_LENGTH ? out.slice(0, MAX_ATTRIBUTE_LENGTH) : out;
}

// ---- record scope ------------------------------------------------------------------------
/** Display form (`.value`) of a kanban record field; `.raw_value` keeps the wire value. */
export function qwebFieldDisplay(field, raw) {
    if (raw === null || raw === undefined || raw === false) return "";
    const kind = field && typeof field.kind === "string" ? field.kind : "";
    if (kind === "many2one") {
        if (Array.isArray(raw)) return raw[1] === undefined || raw[1] === null ? "" : String(raw[1]);
        return raw && typeof raw === "object" && typeof raw.display_name === "string" ? raw.display_name : String(raw);
    }
    if (kind === "many2many" || kind === "one2many") {
        if (!Array.isArray(raw)) return "";
        return raw.slice(0, 64).map((item) => {
            if (Array.isArray(item)) return String(item[1] ?? item[0] ?? "");
            if (item && typeof item === "object") return String(item.display_name ?? item.id ?? "");
            return String(item);
        }).join(", ").slice(0, MAX_TEXT_LENGTH);
    }
    if (kind === "selection") {
        const found = field && Array.isArray(field.selection)
            ? field.selection.find((entry) => Array.isArray(entry) && String(entry[0]) === String(raw)) : null;
        return found ? String(found[1] ?? found[0]) : String(raw);
    }
    if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") return raw;
    return raw;
}

/** Scope handed to kanban `<templates>`: record.<field>.raw_value/.value, widget, context, id. */
export function qwebKanbanScope(record, fields = [], options = {}) {
    const source = record && typeof record === "object" && !Array.isArray(record) ? record : {};
    const fieldMap = new Map();
    for (const field of (Array.isArray(fields) ? fields : []).slice(0, 256)) {
        if (!field || typeof field.name !== "string" || !VALID_IDENTIFIER.test(field.name)) continue;
        if (!fieldMap.has(field.name)) fieldMap.set(field.name, field);
    }
    const names = new Set(fieldMap.keys());
    for (const key of Object.keys(source).slice(0, 256)) {
        if (VALID_IDENTIFIER.test(key) && !BLOCKED_NAMES.has(key)) names.add(key);
    }
    const recordProxy = Object.create(null);
    for (const name of names) {
        const field = fieldMap.get(name) || { name, kind: "char" };
        const raw = Object.hasOwn(source, name) ? source[name] : undefined;
        recordProxy[name] = { raw_value: raw, value: qwebFieldDisplay(field, raw) };
    }
    const scope = Object.create(null);
    scope.record = recordProxy;
    scope.id = Object.hasOwn(source, "id") ? source.id : undefined;
    scope.context = options.context && typeof options.context === "object" && !Array.isArray(options.context)
        ? options.context : Object.create(null);
    scope.selection_mode = Boolean(options.selectionMode);
    const editable = Boolean(options.editable);
    const deletable = Boolean(options.deletable);
    scope.widget = { editable, deletable, readonly: !editable };
    scope.readonly = Boolean(options.readonly);
    // Legacy kanban templates sometimes use bare field names (e.g. `context="{'id': id}"`).
    for (const [name, field] of fieldMap) {
        if (Object.hasOwn(scope, name) || BLOCKED_NAMES.has(name)) continue;
        scope[name] = Object.hasOwn(source, name) ? source[name] : false;
    }
    return scope;
}

// ---- template rendering ------------------------------------------------------------------
const ALLOWED_TAGS = new Set([
    "div", "span", "a", "button", "img", "i", "strong", "em", "b", "s", "u", "small", "p",
    "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "label", "input", "table",
    "thead", "tbody", "tr", "td", "th", "br", "hr", "section", "header", "footer",
    "aside", "article", "nav", "progress", "figure", "figcaption", "code", "pre",
]);
const VOID_TAGS = new Set(["br", "hr", "img", "input"]);
const DROPPED_TAGS = new Set([
    "script", "style", "iframe", "object", "embed", "link", "meta", "base", "form",
    "textarea", "select", "svg", "math", "template", "noscript",
]);
const ACTION_TYPES = new Set([
    "object", "action", "open", "edit", "delete", "archive", "unarchive", "toggle_active", "set_cover",
]);
const BOOLEAN_ATTRIBUTES = new Set(["disabled", "checked", "selected", "readonly", "hidden", "multiple"]);
const ALLOWED_ATTRIBUTES = new Set([
    "class", "id", "title", "role", "href", "src", "alt", "target", "rel", "style",
    "disabled", "checked", "selected", "placeholder", "colspan", "rowspan", "width",
    "height", "tabindex", "for", "value", "download", "dir", "lang", "hidden", "multiple",
    "max", "min", "step", "autocomplete", "contenteditable", "spellcheck",
]);
const ATTRIBUTE_NAME = /^(?:aria|data)-[a-z0-9_-]{1,40}$/;
const CLASS_TOKEN = /^[A-Za-z0-9_:/.\-[\]]{1,64}$/;
const INPUT_TYPES = new Set([
    "text", "checkbox", "radio", "number", "hidden", "email", "tel", "url", "date",
    "datetime-local", "time", "password", "search",
]);

function classTokens(value, depth = 0, out = []) {
    if (out.length >= 64 || depth > 4) return out;
    if (value === null || value === undefined || typeof value === "boolean") return out;
    if (typeof value === "string") {
        for (const token of value.split(/\s+/)) {
            if (!token) continue;
            if (token.length <= 64 && CLASS_TOKEN.test(token) && !out.includes(token)) out.push(token);
            if (out.length >= 64) break;
        }
        return out;
    }
    if (typeof value === "number") return classTokens(String(value), depth + 1, out);
    if (Array.isArray(value)) {
        for (const item of value.slice(0, 64)) classTokens(item, depth + 1, out);
        return out;
    }
    if (isPlainObject(value)) {
        for (const [key, enabled] of Object.entries(value).slice(0, 64)) {
            if (!Boolean(enabled)) continue;
            classTokens(key, depth + 1, out);
        }
    }
    return out;
}

function sanitizeStyleText(text) {
    if (typeof text !== "string" || !text) return "";
    if (/url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding/i.test(text)) return "";
    const cleaned = text.replace(/[<>]/g, "").trim();
    return cleaned.length > MAX_STYLE_LENGTH ? cleaned.slice(0, MAX_STYLE_LENGTH) : cleaned;
}

function styleStrings(value, depth = 0, out = []) {
    if (out.length >= 32 || depth > 4) return out;
    if (typeof value === "string") { if (value) out.push(value); return out; }
    if (Array.isArray(value)) {
        for (const item of value.slice(0, 32)) styleStrings(item, depth + 1, out);
        return out;
    }
    if (isPlainObject(value)) {
        for (const [key, item] of Object.entries(value).slice(0, 32)) {
            if (item === null || item === undefined || item === false) continue;
            const name = String(key).replace(/[^A-Za-z-]/g, "");
            if (!name) continue;
            const text = typeof item === "number" ? String(item) : typeof item === "string" ? item : "";
            if (text) out.push(`${name}: ${text}`);
        }
    }
    return out;
}

function safeUrl(value, kind) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    const raw = String(value).replace(/[\u0000-\u0020]+/g, "").slice(0, MAX_URL_LENGTH);
    if (!raw) return "";
    const lower = raw.toLowerCase();
    if (lower.startsWith("javascript:") || lower.startsWith("vbscript:")) return "";
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(lower);
    if (scheme) {
        const name = scheme[1];
        if (name === "http" || name === "https") return raw;
        if (kind === "href" && (name === "mailto" || name === "tel")) return raw;
        if (kind === "src" && name === "data" && lower.startsWith("data:image/")) return raw;
        return "";
    }
    if (lower.startsWith("//")) return kind === "src" || kind === "href" ? raw : "";
    return raw;
}

function allowedAttribute(tag, name) {
    if (BOOLEAN_ATTRIBUTES.has(name)) return true;
    if (name === "type") return tag === "input";
    if (ALLOWED_ATTRIBUTES.has(name)) return true;
    return ATTRIBUTE_NAME.test(name);
}

function createAttrCollector() {
    return { classes: [], styles: [], attrs: {} };
}

function applyAttribute(collected, tag, rawName, value) {
    if (typeof rawName !== "string" || !rawName) return;
    const name = rawName.toLowerCase();
    if (name === "class") {
        for (const token of classTokens(value)) if (collected.classes.length < 64 && !collected.classes.includes(token)) collected.classes.push(token);
        return;
    }
    if (name === "style") {
        for (const text of styleStrings(value)) collected.styles.push(text);
        return;
    }
    if (!allowedAttribute(tag, name)) return;
    if (name === "href" || name === "src") {
        const url = safeUrl(value, name);
        if (url) collected.attrs[name] = url;
        return;
    }
    if (value === null || value === undefined || value === false) return;
    if (BOOLEAN_ATTRIBUTES.has(name)) {
        if (Boolean(value)) collected.attrs[name] = "";
        return;
    }
    let text;
    if (typeof value === "string") text = value;
    else if (typeof value === "number") text = String(value);
    else if (typeof value === "boolean") text = String(value);
    else if (Array.isArray(value)) text = qwebText(value);
    else text = qwebText(value);
    if (!text) return;
    if (text.length > MAX_ATTRIBUTE_LENGTH) text = text.slice(0, MAX_ATTRIBUTE_LENGTH);
    if (name === "target" && text !== "_blank" && text !== "_self") return;
    if (name === "type") {
        const type = text.toLowerCase();
        if (!INPUT_TYPES.has(type)) return;
        collected.attrs.type = type;
        return;
    }
    collected.attrs[name] = text;
}

function finalizeAttrs(collected) {
    const attrs = {};
    if (collected.classes.length) {
        const joined = collected.classes.join(" ");
        attrs.class = joined.length > MAX_CLASS_LENGTH ? joined.slice(0, MAX_CLASS_LENGTH) : joined;
    }
    if (collected.styles.length) {
        const style = sanitizeStyleText(collected.styles.join("; "));
        if (style) attrs.style = style;
    }
    let count = Object.keys(attrs).length;
    for (const [name, value] of Object.entries(collected.attrs)) {
        if (count >= 48) break;
        if (Object.hasOwn(attrs, name)) continue;
        attrs[name] = value;
        count++;
    }
    return attrs;
}

function cloneScope(scope) {
    const next = Object.create(null);
    if (!scope || typeof scope !== "object") return next;
    let count = 0;
    for (const key of Object.keys(scope)) {
        if (count++ >= 128) break;
        next[key] = scope[key];
    }
    return next;
}

function qwebIterate(value) {
    const entries = [];
    if (Array.isArray(value)) {
        for (let index = 0; index < value.length && index < MAX_FOREACH_ITEMS; index++) {
            entries.push({ item: value[index], value: value[index], index });
        }
        return entries;
    }
    if (typeof value === "string") {
        for (let index = 0; index < value.length && index < MAX_FOREACH_ITEMS; index++) {
            entries.push({ item: value[index], value: value[index], index });
        }
        return entries;
    }
    if (isRange(value)) {
        for (const index of rangeEntries(value.__qwebRange)) entries.push({ item: index, value: index, index });
        return entries;
    }
    if (isPlainObject(value)) {
        for (const key of Object.keys(value).slice(0, MAX_FOREACH_ITEMS)) {
            entries.push({ item: key, value: value[key], index: entries.length });
        }
    }
    return entries;
}

function appendText(out, state, text) {
    if (typeof text !== "string" || !text || state.nodes >= MAX_TEMPLATE_NODES) return;
    const clipped = text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) : text;
    const last = out[out.length - 1];
    if (last && last.kind === "text") {
        const combined = last.text + clipped;
        last.text = combined.length > MAX_TEXT_LENGTH ? combined.slice(0, MAX_TEXT_LENGTH) : combined;
        return;
    }
    out.push({ kind: "text", text: clipped, key: `k${++state.key}` });
    state.nodes++;
}

function buildTemplateMap(templates) {
    const map = new Map();
    const add = (name, node) => {
        if (map.size >= 64) return;
        if (typeof name !== "string" || !name || name.length > 128) return;
        if (!node || typeof node !== "object" || Array.isArray(node)) return;
        if (map.has(name)) return;
        map.set(name, node);
    };
    if (Array.isArray(templates)) {
        for (const entry of templates.slice(0, 64)) {
            if (entry && typeof entry === "object") add(entry.name, entry.node);
        }
    } else if (templates instanceof Map) {
        for (const [name, node] of templates) add(name, node);
    } else if (isPlainObject(templates)) {
        for (const [name, node] of Object.entries(templates)) add(name, node);
    }
    return map;
}

function renderCall(node, scope, out, state, callDepth) {
    if (callDepth >= MAX_CALL_DEPTH || state.calls >= MAX_CALLS) return;
    const attrs = node.attrs || {};
    const rawCall = String(attrs["t-call"] ?? "").trim();
    if (!rawCall) return;
    let name = "";
    if (state.templates.has(rawCall)) name = rawCall;
    else {
        const evaluated = evaluateQwebExpression(rawCall, scope);
        if (typeof evaluated === "string") name = evaluated.trim();
        else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(rawCall)) name = rawCall;
    }
    if (!name) return;
    const template = state.templates.get(name);
    if (!template) return;
    const childScope = cloneScope(scope);
    for (const child of (node.children || []).slice(0, 32)) {
        if (!child || child.kind !== "element") continue;
        const cattrs = child.attrs || {};
        if (cattrs["t-set"] === undefined) continue;
        const variable = String(cattrs["t-set"]);
        if (!VALID_IDENTIFIER.test(variable) || BLOCKED_NAMES.has(variable)) continue;
        childScope[variable] = cattrs["t-value"] !== undefined
            ? evaluateQwebExpression(cattrs["t-value"], scope) : undefined;
    }
    state.calls++;
    try {
        renderNode(template, childScope, out, state, callDepth + 1);
    } finally {
        state.calls--;
    }
}

function renderElement(node, scope, out, state, callDepth) {
    const tagName = typeof node.tag === "string" ? node.tag.toLowerCase() : "";
    const rawAttrs = node.attrs && typeof node.attrs === "object" ? node.attrs : {};
    const hasOut = rawAttrs["t-out"] !== undefined || rawAttrs["t-esc"] !== undefined;
    if (DROPPED_TAGS.has(tagName)) return;
    if (tagName === "t" || !ALLOWED_TAGS.has(tagName)) {
        if (hasOut) {
            const value = evaluateQwebExpression(rawAttrs["t-out"] !== undefined ? rawAttrs["t-out"] : rawAttrs["t-esc"], scope);
            appendText(out, state, qwebText(value));
            return;
        }
        renderChildren(node.children || [], cloneScope(scope), out, state, callDepth + 1);
        return;
    }
    if (state.nodes >= MAX_TEMPLATE_NODES) return;
    const collected = createAttrCollector();
    for (const [key, value] of Object.entries(rawAttrs).slice(0, 64)) {
        if (typeof key !== "string" || key.startsWith("t-") || key === "groups" || key === "invisible") continue;
        applyAttribute(collected, tagName, key, value);
    }
    for (const [key, value] of Object.entries(rawAttrs).slice(0, 64)) {
        if (typeof key !== "string") continue;
        if (key.startsWith("t-att-")) {
            const attrName = key.slice(6);
            if (!attrName) continue;
            applyAttribute(collected, tagName, attrName, evaluateQwebExpression(value, scope));
        } else if (key.startsWith("t-attf-")) {
            const attrName = key.slice(7);
            if (!attrName) continue;
            applyAttribute(collected, tagName, attrName, qwebInterpolate(String(value ?? ""), scope));
        }
    }
    if (rawAttrs["t-att"] !== undefined) {
        const spread = evaluateQwebExpression(rawAttrs["t-att"], scope);
        if (isPlainObject(spread)) {
            for (const [name, value] of Object.entries(spread).slice(0, 64)) {
                applyAttribute(collected, tagName, name, value);
            }
        }
    }
    const rawType = typeof rawAttrs.type === "string" ? rawAttrs.type.trim() : "";
    let action = null;
    if ((tagName === "button" || tagName === "a") && ACTION_TYPES.has(rawType)) {
        const name = typeof rawAttrs.name === "string" ? rawAttrs.name.trim().slice(0, 128) : "";
        if (rawType !== "object" && rawType !== "action" || name) {
            const contextValue = rawAttrs.context !== undefined ? evaluateQwebExpression(rawAttrs.context, scope) : undefined;
            const argsValue = rawAttrs.args !== undefined ? evaluateQwebExpression(rawAttrs.args, scope) : undefined;
            action = { type: rawType };
            if (name) action.name = name;
            if (contextValue && typeof contextValue === "object" && !Array.isArray(contextValue)) {
                const context = {};
                let count = 0;
                for (const key of Object.keys(contextValue)) {
                    if (count++ >= 32) break;
                    if (BLOCKED_NAMES.has(key)) continue;
                    context[key] = contextValue[key];
                }
                action.context = context;
            }
            if (Array.isArray(argsValue)) action.args = argsValue.slice(0, 16);
            if (typeof rawAttrs.confirm === "string" && rawAttrs.confirm) action.confirm = rawAttrs.confirm.slice(0, 256);
            if (typeof rawAttrs.special === "string" && rawAttrs.special) action.special = rawAttrs.special.slice(0, 64);
            collected.attrs["data-action-type"] = rawType;
            if (name) collected.attrs["data-action-name"] = name;
        }
    }
    if (tagName === "button") collected.attrs.type = "button";
    if (tagName === "a" && action && !collected.attrs.href) collected.attrs.href = "#";
    const attrs = finalizeAttrs(collected);
    const children = [];
    if (hasOut) {
        const value = evaluateQwebExpression(rawAttrs["t-out"] !== undefined ? rawAttrs["t-out"] : rawAttrs["t-esc"], scope);
        const text = qwebText(value);
        if (text) appendText(children, state, text);
    } else if (!VOID_TAGS.has(tagName)) {
        renderChildren(node.children || [], cloneScope(scope), children, state, callDepth + 1);
    }
    if (state.nodes >= MAX_TEMPLATE_NODES) return;
    out.push({
        kind: "element", tag: tagName, attrs, children, key: `k${++state.key}`,
        ...(action ? { action } : {}),
    });
    state.nodes++;
}

function renderNode(node, scope, out, state, callDepth) {
    if (!node || typeof node !== "object" || state.nodes >= MAX_TEMPLATE_NODES) return;
    if (callDepth > MAX_CALL_DEPTH || state.depth > MAX_TEMPLATE_DEPTH) return;
    if (node.kind === "text") { appendText(out, state, node.text); return; }
    if (node.kind !== "element" && node.kind !== "field" && node.kind !== "widget") return;
    const attrs = node.attrs && typeof node.attrs === "object" ? node.attrs : {};
    const hasForEach = attrs["t-foreach"] !== undefined;
    if (!hasForEach) {
        const condition = attrs["t-if"] !== undefined ? attrs["t-if"] : attrs["t-elif"];
        if (condition !== undefined && !Boolean(evaluateQwebExpression(condition, scope))) return;
    }
    if (hasForEach) {
        const alias = typeof attrs["t-as"] === "string" ? attrs["t-as"] : "";
        const iterable = evaluateQwebExpression(attrs["t-foreach"], scope);
        const entries = qwebIterate(iterable);
        for (const entry of entries) {
            if (state.nodes >= MAX_TEMPLATE_NODES) break;
            const childScope = cloneScope(scope);
            if (VALID_IDENTIFIER.test(alias) && !BLOCKED_NAMES.has(alias)) {
                childScope[alias] = entry.item;
                childScope[`${alias}_value`] = entry.value;
                childScope[`${alias}_index`] = entry.index;
                childScope[`${alias}_first`] = entry.index === 0;
                childScope[`${alias}_last`] = entry.index === entries.length - 1;
                childScope[`${alias}_size`] = entries.length;
            }
            if (attrs["t-if"] !== undefined && !Boolean(evaluateQwebExpression(attrs["t-if"], childScope))) continue;
            if (node.kind === "field") pushTemplateField(node, childScope, out, state);
            else if (node.kind === "widget") pushTemplateWidget(node, childScope, out, state);
            else renderElement(node, childScope, out, state, callDepth);
        }
        return;
    }
    if (attrs["t-set"] !== undefined) {
        const variable = String(attrs["t-set"]);
        if (VALID_IDENTIFIER.test(variable) && !BLOCKED_NAMES.has(variable)) {
            if (attrs["t-value"] !== undefined) {
                scope[variable] = evaluateQwebExpression(attrs["t-value"], scope);
            } else {
                const body = [];
                renderChildren(node.children || [], cloneScope(scope), body, state, callDepth + 1);
                scope[variable] = qwebText(body.map((entry) => entry.kind === "text" ? entry.text : "").join(""));
            }
        }
        return;
    }
    if (attrs["t-call"] !== undefined) {
        renderCall(node, scope, out, state, callDepth);
        return;
    }
    if (node.kind === "field") { pushTemplateField(node, scope, out, state); return; }
    if (node.kind === "widget") { pushTemplateWidget(node, scope, out, state); return; }
    renderElement(node, scope, out, state, callDepth);
}

function presentationAttrs(rawAttrs, scope) {
    const collected = createAttrCollector();
    for (const [key, value] of Object.entries(rawAttrs && typeof rawAttrs === "object" ? rawAttrs : {}).slice(0, 64)) {
        if (typeof key !== "string" || key.startsWith("t-") || key === "groups" || key === "invisible") continue;
        if (key === "name" || key === "widget" || key === "options" || key === "context" || key === "domain" || key === "required" || key === "readonly") continue;
        applyAttribute(collected, "span", key, value);
    }
    for (const [key, value] of Object.entries(rawAttrs && typeof rawAttrs === "object" ? rawAttrs : {}).slice(0, 64)) {
        if (typeof key !== "string") continue;
        if (key.startsWith("t-att-")) {
            const name = key.slice(6);
            if (!name || ["name", "widget"].includes(name)) continue;
            applyAttribute(collected, "span", name, evaluateQwebExpression(value, scope));
        } else if (key.startsWith("t-attf-")) {
            const name = key.slice(7);
            if (!name || ["name", "widget"].includes(name)) continue;
            applyAttribute(collected, "span", name, qwebInterpolate(String(value ?? ""), scope));
        }
    }
    return finalizeAttrs(collected);
}

function pushTemplateField(node, scope, out, state) {
    if (!node.field || typeof node.field !== "object" || state.nodes >= MAX_TEMPLATE_NODES) return;
    const attrs = presentationAttrs(node.attrs, scope);
    out.push({ kind: "field", field: node.field, attrs, key: `k${++state.key}` });
    state.nodes++;
}

function pushTemplateWidget(node, scope, out, state) {
    if (!node.node || typeof node.node !== "object" || state.nodes >= MAX_TEMPLATE_NODES) return;
    const attrs = presentationAttrs(node.attrs, scope);
    out.push({ kind: "widget", node: node.node, attrs, key: `k${++state.key}` });
    state.nodes++;
}

function renderChildren(children, scope, out, state, callDepth) {
    if (!Array.isArray(children) || !children.length) return out;
    if (state.depth > MAX_TEMPLATE_DEPTH || callDepth > MAX_CALL_DEPTH) return out;
    state.depth++;
    try {
        const list = children;
        let index = 0;
        while (index < list.length && state.nodes < MAX_TEMPLATE_NODES) {
            const child = list[index];
            if (!child || typeof child !== "object") { index++; continue; }
            if (child.kind === "text") { appendText(out, state, child.text); index++; continue; }
            const attrs = child.attrs && typeof child.attrs === "object" ? child.attrs : {};
            if (attrs["t-if"] !== undefined && attrs["t-foreach"] === undefined) {
                let taken = Boolean(evaluateQwebExpression(attrs["t-if"], scope));
                if (taken) renderNode(child, scope, out, state, callDepth);
                index++;
                while (index < list.length) {
                    const sibling = list[index];
                    if (!sibling || typeof sibling !== "object") { index++; continue; }
                    if (sibling.kind === "text") {
                        if (String(sibling.text || "").trim()) break;
                        index++;
                        continue;
                    }
                    const sattrs = sibling.attrs && typeof sibling.attrs === "object" ? sibling.attrs : {};
                    const isElif = sattrs["t-elif"] !== undefined && sattrs["t-foreach"] === undefined;
                    const isElse = sattrs["t-else"] !== undefined && sattrs["t-foreach"] === undefined;
                    if (!isElif && !isElse) break;
                    if (!taken) {
                        if (isElif) taken = Boolean(evaluateQwebExpression(sattrs["t-elif"], scope));
                        else taken = true;
                        if (taken) renderNode(sibling, scope, out, state, callDepth);
                    }
                    index++;
                }
                continue;
            }
            renderNode(child, scope, out, state, callDepth);
            index++;
        }
    } finally {
        state.depth--;
    }
    return out;
}

/** Render a named QWeb template from a kanban `templates` collection to a plain node tree. */
export function renderQwebTemplate(templates, name, scope, options = {}) { // eslint-disable-line no-unused-vars
    const out = [];
    try {
        if (typeof name !== "string" || !name) return out;
        const map = buildTemplateMap(templates);
        const template = map.get(name);
        if (!template) return out;
        const state = { nodes: 0, calls: 0, depth: 0, key: 0, templates: map };
        renderNode(template, scope && typeof scope === "object" ? scope : Object.create(null), out, state, 0);
    } catch {
        // The renderer is bounded and must never throw on hostile arch content.
    }
    return out;
}

/** Names of the templates collected in a kanban node (`card`, `menu`, ...). */
export function qwebTemplateNames(templates) {
    return [...buildTemplateMap(templates).keys()];
}
