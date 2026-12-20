/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Replacement-client boot entry. The shell's asset bundle includes
// web.assets_backend but not Odoo's own boot entry, so this is the only
// component that mounts on the page and boot() chooses the page branch.
// Odoo's start.js is not loaded: the runtime globals, cache, chrome meta and
// body classes it installs are set here from the pure replacement contract.
import { whenReady } from "@odoo/owl";
import { hasTouch } from "@web/core/browser/feature_detection";
import { localization } from "@web/core/l10n/localization";
import { rpc } from "@web/core/network/rpc";
import { RPCCache } from "@web/core/network/rpc_cache";
import { user } from "@web/core/user";
import { session } from "@web/session";
import { boot } from "./web_app.js";
// Hard-disable Odoo's webclient before boot() starts the plugin stack.
import { disableNativeWebclient, publishDisableEvidence } from "./web_action_container.js";
disableNativeWebclient();
import { bootBodyClasses, bootGlobals, readyGlobals } from "./web_replacement_pure.js";

const globals = bootGlobals(session);
if (globals) {
    odoo.info = globals.info;
    odoo.isReady = globals.isReady;
}
if (window.isSecureContext && session.browser_cache_secret) {
    try {
        rpc.setCache(new RPCCache("rpc", session.registry_hash, session.browser_cache_secret));
    } catch {
        // The offline RPC cache is optional; the client boots without it.
    }
}

whenReady()
    .then(async () => {
        // Chrome iOS wraps text nodes, which breaks OWL rendering (start.js parity).
        const chromeMetaTag = document.createElement("meta");
        chromeMetaTag.setAttribute("name", "chrome");
        chromeMetaTag.setAttribute("content", "nointentdetection");
        document.head.appendChild(chromeMetaTag);
        await boot(document);
        // __WOWL_DEBUG__.root is assigned by mountComponent once boot() resolves.
        try { publishDisableEvidence(); } catch { /* evidence is optional */ }
        // Localization parameters are filled by the localization plugin started
        // inside mountComponent, so they are only readable after boot() resolves.
        for (const name of bootBodyClasses({
            direction: localization.direction,
            userId: user.userId,
            debug: odoo.debug,
            hasTouch: hasTouch(),
        })) {
            document.body.classList.add(name);
        }
        Object.assign(odoo, readyGlobals());
    })
    .catch((error) => console.warn("The web client could not start.", error));
