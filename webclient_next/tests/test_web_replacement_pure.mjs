// SPDX-License-Identifier: MIT OR Apache-2.0
// Offline replay of the complete-replacement boot / asset contract.
import { isDeepStrictEqual } from "node:util";
import {
    NATIVE_CLIENT_ENTRYPOINTS, REPLACEMENT_ROUTES, BOOT_INFO_KEYS, BOOT_BODY_CLASSES,
    bootInfo, bootGlobals, readyGlobals, bootBodyClasses, admitShellBundle, ownsReplacementRoute,
    NATIVE_WEBCLIENT_DISABLED_ASSETS, NATIVE_WEBCLIENT_DRIVER_KEYS, nativeWebclientDisabled, admitDisabledAssets,
} from "../static/src/js/web_replacement_pure.js";

const checks = [];
const check = (name, got, want) => {
    const ok = isDeepStrictEqual(got, want);
    checks.push({ name, ok });
    if (!ok) console.error(`  FAIL ${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

check("native entrypoints", NATIVE_CLIENT_ENTRYPOINTS.length, 5);
check("native entrypoints frozen", Object.isFrozen(NATIVE_CLIENT_ENTRYPOINTS), true);
check("replacement routes", REPLACEMENT_ROUTES.length, 6);
check("boot info keys", BOOT_INFO_KEYS, ["db", "server_version", "server_version_info", "isEnterprise"]);
check("boot body classes", BOOT_BODY_CLASSES, ["o_rtl", "o_is_superuser", "o_debug", "o_touch_device"]);

const session = {
    db: "app", server_version: "20.0", server_version_info: [20, 0, 0, "final", 0, "e"],
};
check("boot info", bootInfo(session), {
    db: "app", server_version: "20.0", server_version_info: [20, 0, 0, "final", 0, "e"], isEnterprise: true,
});
check("boot info community", bootInfo({ ...session, server_version_info: [20, 0, 0, "final", 0, ""] }).isEnterprise, false);
check("boot info no version", bootInfo({ db: "app" }), { db: "app", server_version: "", server_version_info: [], isEnterprise: false });
check("boot info bounded text", bootInfo({ db: "x".repeat(300) }).db, "");
check("boot info version part bound", bootInfo({ server_version_info: Array(30).fill(1) }).server_version_info.length, 16);
check("boot info bad version part", bootInfo({ server_version_info: [20, null] }).server_version_info, []);
check("boot info hostile", [bootInfo(null), bootInfo(7), bootInfo([])], Array(3).fill(null));
check("boot globals", bootGlobals(session), { info: bootInfo(session), isReady: false });
check("boot globals hostile", bootGlobals(null), null);
check("ready globals", readyGlobals(), { isReady: true });

check("body classes empty", bootBodyClasses(), []);
check("body classes all", bootBodyClasses({ direction: "rtl", userId: 1, debug: "assets", hasTouch: true }),
    ["o_rtl", "o_is_superuser", "o_debug", "o_touch_device"]);
check("body classes partial", bootBodyClasses({ direction: "ltr", userId: 2, debug: false, hasTouch: false }), []);
check("body classes hostile", bootBodyClasses(null), []);

const bundle = [
    '("include", "web.assets_backend")',
    "webclient_next/static/src/js/web_start.js",
    '("include", "web.assets_backend")',
    "web/static/src/main.js",
    't-call-assets="web.assets_web"',
    "startWebClient(WebClient)",
    null, 7, "",
];
const admitted = admitShellBundle(bundle);
check("bundle admitted", admitted.admitted, ['("include", "web.assets_backend")', "webclient_next/static/src/js/web_start.js"]);
check("bundle native", admitted.native, ["web/static/src/main.js", 't-call-assets="web.assets_web"', "startWebClient(WebClient)"]);
check("bundle hostile", [admitShellBundle(null), admitShellBundle(7)], Array(2).fill({ admitted: [], native: [] }));
check("bundle bound", admitShellBundle(["web/static/src/main.js", ...Array(80).fill("web/static/src/main.js")]).native.length, 64);
check("bundle long path", admitShellBundle(["x".repeat(300)]).admitted, []);
check("bundle clean", admitShellBundle(["webclient_next/static/src/js/web_app.js"]).native, []);

check("owns native routes", [ownsReplacementRoute("/web"), ownsReplacementRoute("/odoo/<path:subpath>"), ownsReplacementRoute("/scoped_app/<path:subpath>")], Array(3).fill(true));
check("owns shell routes", [ownsReplacementRoute("/web"), ownsReplacementRoute("/web/login")], Array(2).fill(true));
check("owns hostile", [ownsReplacementRoute("/web/become"), ownsReplacementRoute(null), ownsReplacementRoute(7)], Array(3).fill(false));

check("disabled assets", NATIVE_WEBCLIENT_DISABLED_ASSETS, [
    "web/static/src/main.js", "web/static/src/start.js", "web/static/src/webclient/webclient.xml",
]);
check("driver keys", NATIVE_WEBCLIENT_DRIVER_KEYS, [
    "nativeBootBundle", "nativeWebClientRoot", "nativeWebClientTemplate",
    "nativeActionPlugin", "nativeActionService", "nativeActionContainer",
    "nativeRouterState", "nativeRouteInterceptor",
]);
const disabled = Object.fromEntries(NATIVE_WEBCLIENT_DRIVER_KEYS.map((key) => [key, false]));
check("disabled evidence", nativeWebclientDisabled(disabled), true);
check("disabled evidence hostile", [nativeWebclientDisabled(null), nativeWebclientDisabled({}), nativeWebclientDisabled(7)], Array(3).fill(false));
for (const key of NATIVE_WEBCLIENT_DRIVER_KEYS) {
    check("disabled evidence rejects " + key, nativeWebclientDisabled({ ...disabled, [key]: true }), false);
}
check("disabled evidence unknown key", nativeWebclientDisabled({ ...disabled, extra: false }), true);
check("disabled asset split", admitDisabledAssets([
    "webclient_next/static/src/js/web_start.js", "web/static/src/main.js",
    "web/static/src/start.js", "web/static/src/webclient/webclient.xml", 7,
]), {
    admitted: ["webclient_next/static/src/js/web_start.js"],
    disabled: ["web/static/src/main.js", "web/static/src/start.js", "web/static/src/webclient/webclient.xml"],
});
check("disabled asset hostile", admitDisabledAssets(null), { admitted: [], disabled: [] });

const failed = checks.filter((c) => !c.ok);
console.log(`complete replacement pure vector replay: ${checks.length - failed.length}/${checks.length} checks PASS`);
if (failed.length) process.exit(1);