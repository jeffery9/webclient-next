/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// OWL 3 port of the WebClient Next webclient endpoint lifecycle: session-boundary
// cleanup, panel recovery, network status and resync-only live invalidation.
// Sources: session-boundary.ts, panel-recovery.ts, network-status.ts,
// chatter-realtime.ts. The pure decisions live in web_pure.js and
// web_session_pure.js; this module only wires them to Odoo 20 services
// (BusPlugin / sessionStorage). The bus payload carries no record data: a
// matching resync frame only triggers a guarded re-read.
import { onWillUnmount, proxy, usePlugin } from "@odoo/owl";
import { BusPlugin } from "@bus/services/bus_plugin";
import {
    SESSION_EVENT, SESSION_PREFIX, isProtectedSessionKey,
    PANEL_GUARD, attemptPanelRecovery, makeRecoverySafety, makeNetworkStatus,
    RESYNC_FRAME, WS_CLOSE_POLICY, isResyncFrame, subscribePayload, nextResyncBackoff,
} from "./web_pure.js";

/** Clear protected tab state when the shell ends or the sign-in screen opens,
 *  then let NavigationStore subscribers stop writing (session-boundary.ts). */
export function clearProtectedTabState() {
    window.dispatchEvent(new Event(SESSION_EVENT));
    try {
        const storage = window.sessionStorage;
        for (let i = storage.length - 1; i >= 0; i--) {
            const key = storage.key(i);
            if (isProtectedSessionKey(key)) storage.removeItem(key);
        }
    } catch (error) {
        if (!(error instanceof DOMException && error.name === "SecurityError")) throw error;
    }
}

/** A read-metadata compatibility failure reloads at most once per tab. All
 *  writes interlock recovery: an ambiguous write keeps it unsafe (panel-recovery.ts). */
export function usePanelRecovery() {
    const safety = makeRecoverySafety();
    const storage = window.sessionStorage;
    const get = (k) => { try { return storage.getItem(k); } catch { return null; } };
    const set = (k, v) => { try { storage.setItem(k, v); } catch { /* storage disabled */ } };
    const reload = () => window.location.reload();
    return {
        get safe() { return safety.safe; },
        observe(event, options) { safety.observe(event, options); },
        perhapsReload() { return attemptPanelRecovery(get, set, safety.safe, reload); },
    };
}

/** Presentation-only network banner: it counts safe reads and never claims a
 *  committed write (network-status.ts). */
export function useNetworkStatus() {
    const state = proxy({ level: "online" });
    const machine = makeNetworkStatus();
    const sync = () => { state.level = machine.state; };
    return {
        state,
        observe(event, options) {
            try { machine.observe(event, options); } catch { /* invalid sequence ignored in UI */ }
            sync();
        },
        set(level) { machine.set(level); sync(); },
    };
}

/** Subscribe a chatter/discuss thread over Odoo 20's BusPlugin. Only the fixed
 *  resync frame is honoured; anything else is ignored. The bus frame carries no
 *  record data: it triggers a re-read through the same guarded RPC a normal
 *  load uses (resync-only, matching chatter-realtime.ts). */
export function useThreadResync({ model, resId, companies, onResync, onError }) {
    const bus = usePlugin(BusPlugin);
    const channel = `webclient_next.thread.${model}.${resId}`;
    let disposed = false;
    let busy = false;
    let dirty = false;

    const resync = async () => {
        dirty = true;
        if (busy) return;
        busy = true;
        try {
            while (dirty && !disposed) {
                dirty = false;
                await onResync();
            }
        } catch (error) {
            if (!disposed && onError) onError(error);
        } finally {
            busy = false;
        }
    };

    const unsubscribe = bus.subscribe(channel, (payload) => {
        if (disposed || !payload) return;
        const text = typeof payload === "string" ? payload : JSON.stringify(payload);
        if (!isResyncFrame(text)) return;
        void resync();
    });
    Promise.resolve(bus.addChannel(channel)).catch(() => { /* realtime unavailable */ });
    Promise.resolve(bus.start()).catch(() => { /* realtime unavailable */ });

    onWillUnmount(() => {
        disposed = true;
        try { unsubscribe?.(); } catch { /* already removed */ }
        try { bus.deleteChannel?.(channel); } catch { /* worker gone */ }
    });

    return { channel, bus };
}

/** Compute the subscribe payload for a direct WS bridge when one is present.
 *  Exposed for parity testing with chatter-realtime.ts. */
export { subscribePayload, nextResyncBackoff, WS_CLOSE_POLICY };
