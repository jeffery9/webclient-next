/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Framework-free bounded compatibility helpers for the `@web/views/*` module
// paths that `webclient_next.assets_web` physically removes. Business addons
// (account/sale/purchase/stock/project/hr/product) import these paths at
// evaluation time and call a small set of behavioral helpers at render time:
// numeric parsers, many2one prop builders and field/view descriptor shapes.
//
// These are bounded ports, not copies of Odoo's native implementations. They
// deliberately exclude arithmetic formulas (`=1+2`), locale-specific decimal
// separators other than `.` and `,`, and the relational-model Operation type.
// Everything is total: hostile input returns a neutral value or throws a
// typed error, never escapes as an uncaught exception into the shell boot.

const REGISTRY_HOST_LIMIT = 64;

export class InvalidNumberError extends Error {}
export class DurationParseError extends Error {}

const DECIMAL_SEPARATORS = ".,٫";
const DECIMAL_SEPARATOR_REGEX = new RegExp(`.*([${DECIMAL_SEPARATORS}])[^${DECIMAL_SEPARATORS}]*`);

function parseNumber(value, options = {}) {
    if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
    if (typeof value !== "string") return NaN;
    value = value.trim();
    if (value === "") return 0;
    let hasUnambiguousDecimalPoint = false;
    if (!options.integer) {
        const dp = value.match(DECIMAL_SEPARATOR_REGEX)?.[1];
        if (dp) {
            const count = value.split(dp).length - 1;
            if (count === 1) {
                const cleanupRegex = new RegExp(`[^\\deE\\-${dp}]`, "g");
                value = value.replace(cleanupRegex, "").replace(dp, ".");
                hasUnambiguousDecimalPoint = true;
            }
        }
    }
    if (!hasUnambiguousDecimalPoint) value = value.replace(/[^\deE-]/g, "");
    if (/[eE]/.test(value) && !/^-?(\d+(\.\d+)?|\.\d+)[eE]-?\d+$/.test(value)) {
        value = value.replace(/[eE]/g, "");
    }
    value = value.replace(/-/g, (match, offset) => {
        const isLeadingSign = offset === 0;
        const isExponentSign = offset > 0 && /[eE]/.test(value[offset - 1]);
        return isLeadingSign || isExponentSign ? match : "";
    });
    if (value === "") return NaN;
    return Number(value);
}

export function parseFloat(value, { digits } = {}) {
    const parsed = parseNumber(value, { integer: Boolean(digits && digits[1] === 0) });
    if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
        throw new InvalidNumberError(`"${value}" is not a correct number`);
    }
    return parsed;
}

export function parseInteger(value) {
    const parsed = parseNumber(value, { truncate: true, integer: true });
    if (!Number.isInteger(parsed)) {
        throw new InvalidNumberError(`"${value}" is not a correct number`);
    }
    if (parsed < -2147483648 || parsed > 2147483647) {
        throw new InvalidNumberError(`"${value}" is out of bounds`);
    }
    return parsed;
}

export function parsePercentage(value) {
    return parseFloat(value) / 100;
}

// Bounded duration parser: accepts plain numbers, `hh:mm[:ss]` and `Nh Nm Ns`.
// Arithmetic formulas and locale unit words are intentionally out of scope.
export function parseFloatTime(value, unit = "hours") {
    if (typeof value !== "string") return 0;
    let raw = value.trim();
    let sign = 1;
    if (raw.startsWith("-")) { sign = -1; raw = raw.slice(1); }
    raw = raw.replace(/\s+/g, "");
    if (raw === "") return 0;
    const duration = { hours: 0, minutes: 0, seconds: 0 };
    if (/^[\d.,]+$/.test(raw)) {
        duration[unit] = parseFloat(raw);
    } else if (raw.includes(":")) {
        const parts = raw.split(":");
        if (parts.length > 3) throw new DurationParseError(`Couldn't parse '${value}'.`);
        const keys = ["hours", "minutes", "seconds"];
        const offset = parts.length === 3 ? 0 : 3 - parts.length;
        for (let i = 0; i < parts.length; i += 1) {
            duration[keys[i + offset]] = parseInt(parts[i], 10) || 0;
        }
    } else {
        const matched = [...raw.matchAll(/(\d+(?:[.,]\d+)?)\s*([hms])/gi)];
        if (!matched.length) throw new DurationParseError(`Couldn't parse '${value}'.`);
        for (const [, amount, label] of matched) {
            const key = label.toLowerCase() === "h" ? "hours" : label.toLowerCase() === "m" ? "minutes" : "seconds";
            duration[key] += parseFloat(amount);
        }
    }
    const total = duration.hours + duration.minutes / 60 + duration.seconds / 3600;
    if (unit === "minutes") return sign * total * 60;
    if (unit === "seconds") return sign * total * 3600;
    return sign * total;
}

/** Bounded many2one record projection. Mirrors the native return shape
 *  `{ id, display_name }` so business callers reading `display_name` work. */
export function extractData(record) {
    if (!record || typeof record !== "object") return { id: undefined, display_name: undefined };
    let name;
    if ("display_name" in record) {
        name = record.display_name;
    } else if ("name" in record) {
        const value = record.name;
        name = value && typeof value === "object" && value.id ? value.display_name : value;
    }
    return { id: record.id, display_name: name };
}

export function computeM2OProps(fieldProps = {}) {
    const record = fieldProps.record;
    const value = record && record.data && typeof record.data === "object"
        ? record.data[fieldProps.name] : undefined;
    const id = Array.isArray(value) ? value[0] : (value && value.id ? value.id : value);
    const displayName = Array.isArray(value) ? value[1] : (value && value.display_name ? value.display_name : "");
    return {
        id,
        value: id,
        displayName: displayName || "",
        openTarget: () => {},
        quickCreate: false,
        canCreate: false,
        canWrite: false,
    };
}

export function buildM2OFieldDescription(component) {
    return {
        component,
        displayName: "Many2One",
        supportedTypes: ["many2one"],
        extractProps: ({ attrs }) => ({
            relation: attrs && attrs.relation,
            options: attrs && attrs.options ? attrs.options : {},
        }),
    };
}

/** Produce a field-descriptor shape business modules can spread and register. */
export function fieldDescriptor(component, types = [], extra = {}) {
    return {
        component,
        displayName: "",
        supportedTypes: Array.isArray(types) ? types.slice(0, REGISTRY_HOST_LIMIT) : [],
        supportedOptions: [],
        extractProps: () => ({}),
        ...extra,
    };
}

/** Produce a view-descriptor shape business modules can spread and register. */
export function viewDescriptor(type, extra = {}) {
    return {
        type,
        searchMenuTypes: [],
        buttonTemplate: "",
        props: (genericProps) => (genericProps && typeof genericProps === "object" ? { ...genericProps } : {}),
        ...extra,
    };
}

export const nativeFieldTypes = Object.freeze({
    char: ["char", "text"],
    float: ["float"],
    integer: ["integer"],
    boolean: ["boolean"],
    selection: ["selection"],
    percentage: ["percentage"],
    radio: ["selection"],
    statusbar: ["selection"],
    priority: ["selection"],
    many2one: ["many2one"],
    many2many: ["many2many", "one2many"],
    monetary: ["monetary"],
    datetime: ["datetime"],
    date: ["date"],
    image: ["binary"],
    text: ["text"],
});
