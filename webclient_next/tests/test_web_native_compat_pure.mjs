// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the bounded native-compatibility helpers used by the
// extended target-module stub aliases. No OWL / Odoo runtime is required.
import { isDeepStrictEqual } from "node:util";
import {
    InvalidNumberError, DurationParseError,
    parseFloat, parseFloatTime, parseInteger, parsePercentage,
    extractData, computeM2OProps, buildM2OFieldDescription,
    fieldDescriptor, viewDescriptor, nativeFieldTypes,
} from "../static/src/js/web_native_compat_pure.js";

const checks = [];
const check = (name, got, want) => {
    const ok = isDeepStrictEqual(got, want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const throws = (name, fn, Type) => {
    let ok = false;
    try { fn(); } catch (e) { ok = e instanceof Type; }
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: expected ${Type.name}`);
};

// --- bounded numeric parsers ------------------------------------------------
check("parseFloat plain", [parseFloat("1.25"), parseFloat("1,25"), parseFloat("-3.5")], [1.25, 1.25, -3.5]);
check("parseFloat grouping noise", [parseFloat("1 234.5"), parseFloat("1.234,56")], [1234.5, 1234.56]);
check("parseFloat blank", parseFloat(""), 0);
check("parseFloat digits zero decimal", parseFloat("1.234", { digits: [16, 0] }), 1234);
throws("parseFloat throws typed", () => parseFloat("abc"), InvalidNumberError);

check("parseInteger plain", [parseInteger("42"), parseInteger("-7")], [42, -7]);
check("parseInteger integer mode strips dot", parseInteger("1.5"), 15);
throws("parseInteger rejects garbage", () => parseInteger("abc"), InvalidNumberError);
throws("parseInteger out of bounds", () => parseInteger("2147483648"), InvalidNumberError);

check("parsePercentage", parsePercentage("25"), 0.25);

check("parseFloatTime plain", [parseFloatTime("1.5"), parseFloatTime("90", "minutes")], [1.5, 90]);
check("parseFloatTime colon", parseFloatTime("01:30:00"), 1.5);
check("parseFloatTime units", parseFloatTime("1h 30m"), 1.5);
throws("parseFloatTime garbage", () => parseFloatTime("garbage"), DurationParseError);

// --- many2one helpers -------------------------------------------------------
check("extractData record", extractData({ id: 7, name: "SO", data: { name: "SO", amount: 10 } }),
    { id: 7, display_name: "SO" });
check("extractData display_name", extractData({ id: 8, display_name: "INV" }),
    { id: 8, display_name: "INV" });
check("extractData hostile", [extractData(null), extractData("bad")],
    [{ id: undefined, display_name: undefined }, { id: undefined, display_name: undefined }]);

const m2oProps = computeM2OProps({ name: "partner_id", record: { data: { partner_id: [3, "Acme"] } } });
check("computeM2OProps array value", [m2oProps.id, m2oProps.displayName], [3, "Acme"]);
check("computeM2OProps neutral hooks", [typeof m2oProps.openTarget, m2oProps.quickCreate], ["function", false]);

const desc = buildM2OFieldDescription(class X {});
check("buildM2OFieldDescription", [desc.supportedTypes, desc.extractProps({ attrs: { relation: "res.partner" } }).relation],
    [["many2one"], "res.partner"]);

// --- descriptor factories ---------------------------------------------------
class Dummy {}
const fd = fieldDescriptor(Dummy, ["char", "text"], { displayName: "X" });
check("fieldDescriptor shape", [fd.component === Dummy, fd.supportedTypes, fd.displayName, typeof fd.extractProps],
    [true, ["char", "text"], "X", "function"]);
check("fieldDescriptor hostile", fieldDescriptor(Dummy, "bad").supportedTypes, []);
const vd = viewDescriptor("list", { buttonTemplate: "web.ListView.Buttons" });
check("viewDescriptor shape", [vd.type, vd.buttonTemplate, typeof vd.props], ["list", "web.ListView.Buttons", "function"]);
check("viewDescriptor props total", vd.props(null), {});
check("nativeFieldTypes frozen", [Object.isFrozen(nativeFieldTypes), nativeFieldTypes.char], [true, ["char", "text"]]);

const failed = checks.filter((c) => !c.ok);
console.log(`native compatibility pure replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exit(1);
