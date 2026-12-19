/** @odoo-module alias=@web/views/fields/formatters default=false **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Field formatters used by native business components (mail message tracking,
// duration fields, attachments) and by the WebClient Next field display chain.
// Native `web/static/src/views/**/*` is removed from the replacement shell
// bundle; this module restores the formatter registry contract on top of
// Odoo's core l10n, numbers, currency and binary helpers.
import { markup } from "@odoo/owl";
import { formatCurrency } from "@web/core/currency";
import {
    formatDate as formatDateValue,
    formatDateTime as formatDateTimeValue,
    toLocaleDateString,
    toLocaleDateTimeString,
} from "@web/core/l10n/dates";
import { localization as l10n } from "@web/core/l10n/localization";
import { normalizeTimeStr } from "@web/core/l10n/time";
import { _t } from "@web/core/l10n/translation";
import { registry } from "@web/core/registry";
import { humanSize } from "@web/core/utils/binary";
import {
    formatFloat as formatFloatNumber,
    humanNumber,
    insertThousandsSep,
} from "@web/core/utils/numbers";
import { exprToBoolean } from "@web/core/utils/strings";

export function formatBinary(value) {
    if (!value) {
        return "";
    }
    if (value.filename) {
        return value.filename;
    }
    if (value.size) {
        return humanSize(value.size);
    }
    return "(file)";
}

export function formatBoolean(value) {
    return markup`<div class="o-checkbox d-inline-block me-2"><input type="checkbox" class="form-check-input" disabled ${value ? "checked" : ""}/></div>`;
}

export function formatChar(value, options) {
    if (options && options.isPassword) {
        return "*".repeat(value ? String(value).length : 0);
    }
    return value || "";
}
formatChar.extractOptions = ({ attrs = {} } = {}) => ({
    isPassword: exprToBoolean(attrs.password),
});

export function formatDate(value, options = {}) {
    return options.numeric ? formatDateValue(value, options) : toLocaleDateString(value);
}
formatDate.extractOptions = ({ options = {} } = {}) => ({
    numeric: options.numeric ?? false,
});

export function formatDateTime(value, options = {}) {
    const { numeric, showSeconds, showTime } = options;
    if (numeric && showTime && !showSeconds) {
        options = { ...options, format: String(l10n.dateTimeFormat || "").replace(/:ss/, "") };
    }
    if (options.numeric) {
        if (options.showTime === false) {
            return formatDateValue(value, options);
        }
        return formatDateTimeValue(value, options);
    }
    return toLocaleDateTimeString(value, options);
}
formatDateTime.extractOptions = ({ attrs = {}, options = {} } = {}) => ({
    ...formatDate.extractOptions({ attrs, options }),
    showSeconds: options.show_seconds ?? false,
    showTime: options.show_time ?? true,
});

export function formatFloat(value, options = {}) {
    if (value === false) {
        return "";
    }
    const opts = { ...options };
    if (!opts.digits && opts.field) {
        opts.digits = opts.field.digits;
    }
    if (!opts.minDigits && opts.field) {
        opts.minDigits = opts.field.min_display_digits;
    }
    return formatFloatNumber(value, opts);
}
formatFloat.extractOptions = ({ attrs = {}, options = {} } = {}) => {
    let digits;
    if (attrs.digits) {
        try {
            digits = JSON.parse(attrs.digits);
        } catch {
            digits = undefined;
        }
    } else if (options.digits) {
        digits = options.digits;
    }
    return {
        decimals: options.decimals || 0,
        digits,
        minDigits: options.minDigits,
        humanReadable: Boolean(options.human_readable),
        trailingZeros: !options.hide_trailing_zeros,
    };
};

export function formatFloatFactor(value, options = {}) {
    if (value === false) {
        return "";
    }
    const factor = options.factor || 1;
    const opts = { ...options };
    if (!opts.digits && opts.field) {
        opts.digits = opts.field.digits;
    }
    return formatFloatNumber(value * factor, opts);
}
formatFloatFactor.extractOptions = ({ attrs = {}, options = {} } = {}) => ({
    ...formatFloat.extractOptions({ attrs, options }),
    factor: options.factor,
});

export function formatDuration(value, options = {}) {
    if (value === false) {
        return "";
    }
    const showSeconds = Boolean(options.showSeconds || options.unit === "seconds");
    const unit = options.unit || "hours";
    let seconds =
        (value.hours || 0) * 3600 + (value.minutes || 0) * 60 + (value.seconds || 0);
    const negative = seconds < 0;
    seconds = Math.abs(seconds);
    let hours = Math.floor(seconds / 3600);
    let minutes = showSeconds
        ? Math.floor((seconds % 3600) / 60)
        : Math.round((seconds % 3600) / 60);
    let secs = showSeconds ? Math.round(seconds % 60) : 0;
    if (secs >= 60) {
        minutes += 1;
        secs = 0;
    }
    if (minutes >= 60) {
        hours += 1;
        minutes = 0;
    }
    if (typeof Intl !== "undefined" && typeof Intl.DurationFormat === "function") {
        try {
            const parts = new Intl.DurationFormat(l10n.locale, {
                style: options.numeric ? "digital" : "narrow",
                hoursDisplay: unit === "hours" || options.numeric ? "always" : "auto",
                minutesDisplay: "always",
                secondsDisplay: showSeconds ? "always" : "auto",
            })
                .formatToParts({ hours, minutes, seconds: secs })
                .filter((part) => part.type !== "literal");
            let text;
            if (options.numeric) {
                text = parts
                    .filter((part) => part.type === "integer")
                    .map((part) => normalizeTimeStr(part.value))
                    .join(":");
            } else {
                let shown = parts;
                if (
                    minutes === 0 &&
                    unit !== "minutes" &&
                    (!shown.some((part) => part.unit === "hour") ||
                        !shown.some((part) => part.unit === "second"))
                ) {
                    shown = shown.filter((part) => part.unit !== "minute");
                }
                text = shown
                    .map((part) => (part.type === "unit" ? `${part.value} ` : part.value))
                    .join("")
                    .trim();
            }
            return `${negative ? "-" : ""}${text}`;
        } catch {
            // Fall back to a locale independent rendering below.
        }
    }
    const pad = (number) => String(number).padStart(2, "0");
    const text = options.numeric
        ? `${hours}:${pad(minutes)}${showSeconds ? `:${pad(secs)}` : ""}`
        : `${hours ? `${hours}h ` : ""}${minutes} min${showSeconds ? ` ${secs}s` : ""}`;
    return `${negative ? "-" : ""}${text}`;
}

export function formatFloatTime(value, options = {}) {
    if (value === false) {
        return "";
    }
    const unit = options.unit || "hours";
    return formatDuration({ [unit]: value }, { ...options, unit });
}
formatFloatTime.extractOptions = ({ options = {} } = {}) => ({
    showSeconds: Boolean(options.show_seconds),
    numeric: Boolean(options.numeric),
    unit: options.unit,
});

export function formatInteger(value, options = {}) {
    if (value === false || value === null || value === undefined) {
        return "";
    }
    if (options.isPassword) {
        return "*".repeat(String(value).length);
    }
    if (options.humanReadable) {
        return humanNumber(value, options);
    }
    const grouping = options.grouping || l10n.grouping;
    const thousandsSep =
        "thousandsSep" in options ? options.thousandsSep : l10n.thousandsSep;
    return insertThousandsSep(Number(value).toFixed(0), thousandsSep, grouping);
}
formatInteger.extractOptions = ({ attrs = {}, options = {} } = {}) => ({
    decimals: options.decimals || 0,
    humanReadable: Boolean(options.human_readable),
    isPassword: exprToBoolean(attrs.password),
});

export function formatMany2one(value, options) {
    let name;
    if (!value) {
        name = "";
    } else if ("display_name" in value ? value.display_name : value[1]) {
        name = "display_name" in value ? value.display_name : value[1];
    } else {
        name = String(_t("Unnamed"));
    }
    if (options && options.escape) {
        name = encodeURIComponent(name);
    }
    return name;
}

export function formatX2many(value) {
    const count = Array.isArray(value) ? value.length : value?.currentIds?.length || 0;
    if (count === 0) {
        return _t("No records");
    }
    if (count === 1) {
        return _t("1 record");
    }
    return _t("%s records", count);
}

export function formatMonetary(value, options = {}) {
    if (value === false) {
        return "";
    }
    let currencyId = options.currencyId;
    if (!currencyId && options.data) {
        const currencyField =
            options.currencyField ||
            (options.field && options.field.currency_field) ||
            "currency_id";
        const dataValue = options.data[currencyField];
        currencyId = dataValue?.id ?? dataValue;
    }
    return formatCurrency(value, currencyId, options);
}
formatMonetary.extractOptions = ({ options = {} } = {}) => ({
    noSymbol: options.no_symbol,
    currencyField: options.currency_field,
    trailingZeros: !options.hide_trailing_zeros,
});

export function formatPercentage(value, options = {}) {
    value = value || 0;
    const opts = { trailingZeros: false, thousandsSep: "", ...options };
    if (!opts.digits && opts.field) {
        opts.digits = opts.field.digits;
    }
    const formatted = formatFloatNumber(value * 100, opts);
    return `${formatted}${opts.noSymbol ? "" : "%"}`;
}
formatPercentage.extractOptions = ({ attrs = {}, options = {} } = {}) => ({
    ...formatFloat.extractOptions({ attrs, options }),
    noSymbol: options.no_symbol,
    trailingZeros: !(options.hide_trailing_zeros ?? true),
});

function formatProperties(value) {
    if (!value || !value.length) {
        return "";
    }
    return value.map((property) => property.string).join(", ");
}

export function formatReference(value, options) {
    return formatMany2one(
        value ? { id: value.resId, display_name: value.displayName } : false,
        options
    );
}

export function formatMany2oneReference(value) {
    return value
        ? formatMany2one({ id: value.resId, display_name: value.displayName })
        : "";
}

export function formatSelection(value, options = {}) {
    const selection = options.selection || (options.field && options.field.selection) || [];
    const option = selection.find(([key]) => key === value);
    return option ? option[1] : value || "";
}

export function formatText(value) {
    return value ? value.toString() : "";
}

export function formatHtml(value) {
    return value || "";
}

export function formatJson(value) {
    return (value && JSON.stringify(value)) || "";
}

const formatters = registry.category("formatters");
const registered = {
    binary: formatBinary,
    boolean: formatBoolean,
    char: formatChar,
    date: formatDate,
    datetime: formatDateTime,
    float: formatFloat,
    float_factor: formatFloatFactor,
    float_time: formatFloatTime,
    html: formatHtml,
    integer: formatInteger,
    json: formatJson,
    many2one: formatMany2one,
    many2one_reference: formatMany2oneReference,
    one2many: formatX2many,
    many2many: formatX2many,
    monetary: formatMonetary,
    percentage: formatPercentage,
    properties: formatProperties,
    properties_definition: formatProperties,
    reference: formatReference,
    selection: formatSelection,
    text: formatText,
};
for (const [name, formatter] of Object.entries(registered)) {
    if (!formatters.contains(name)) {
        formatters.add(name, formatter);
    }
}
