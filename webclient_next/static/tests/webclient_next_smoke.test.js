/** @odoo-module **/
// SPDX-License-Identifier: MIT OR Apache-2.0
// Hoot browser tests for the WebClient Next replacement client. They run
// inside Odoo's own web test bundle (/web/tests) so the addon is exercised
// with the real OWL 3, template, registry and mock-server infrastructure
// instead of only the offline Node vectors.
import { describe, expect, test } from "@odoo/hoot";
import { registry } from "@web/core/registry";
import { getTemplate } from "@web/core/templates";
import * as appModule from "@webclient_next/js/web_app";
import * as formModule from "@webclient_next/js/web_form";
import * as searchModule from "@webclient_next/js/web_search";
import * as viewsModule from "@webclient_next/js/web_views";
import { App } from "@webclient_next/js/web_app";
import { RecordForm } from "@webclient_next/js/web_form";
import { RecordListView } from "@webclient_next/js/web_views";

describe.current.tags("desktop");

test("addon modules and QWeb templates load in the web test bundle", () => {
    const actions = registry.category("actions");
    expect(actions.get("webclient_next.app")).toBe(App);
    expect(actions.get("webclient_next.form")).toBe(RecordForm);
    expect(typeof actions.get("webclient_next.pivot")).toBe("function");
    expect(typeof actions.get("webclient_next.kanban")).toBe("function");
    expect(typeof actions.get("webclient_next.command_palette")).toBe("function");
    expect(actions.get("webclient_next.qweb")).toBe(viewsModule.QWebTemplateView);
    expect(typeof registry.category("view_widgets").get("webclient_next_archive_filter")).toBe("function");
    expect(typeof registry.category("view_widgets").get("webclient_next_inline_x2many")).toBe("function");
    expect(RecordListView.template).toBe("webclient_next.RecordListView");
    const templates = new Set();
    for (const module of [appModule, formModule, searchModule, viewsModule]) {
        for (const value of Object.values(module)) {
            if (typeof value !== "function") {
                continue;
            }
            let template;
            try {
                template = value.template;
            } catch {
                template = undefined;
            }
            if (typeof template === "string" && template.startsWith("webclient_next.")) {
                templates.add(template);
            }
        }
    }
    expect(templates.size).toBeGreaterThan(79);
    const missing = [...templates].filter((name) => !getTemplate(name));
    expect(missing).toEqual([]);
});
