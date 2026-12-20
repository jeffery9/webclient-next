# SPDX-License-Identifier: MIT OR Apache-2.0
{
    "name": "WebClient Next",
    "summary": "OWL 3 webclient: client app/bootstrap, view types, search/navigation, form/fields and session/realtime",
    "version": "20.0.1.0.0",
    "category": "Tools",
    "author": "WebClient Next",
    "license": "LGPL-3",
    # This webclient is a self-contained front-end framework. This addon
    # reuses Odoo 20's OWL 3 webclient instead of shipping the Elang runtime /
    # QWeb-to-IR compiler / JSON-2 wire. ``bus`` backs live invalidation (not mail).
    "depends": ["base", "web", "bus"],
    "data": [
        "security/ir.access.csv",
        "views/webclient_bootstrap.xml",
        "views/webclient_actions.xml",
    ],
    "assets": {
        # Publishing channel for custom OWL components. Declared empty here;
        # other addons append their own JS/XML/CSS/templates to this bundle in
        # their manifests. Keeping it separate from web.assets_backend lets
        # custom code depend on the shell bundle order only, not on the order
        # of Odoo's native backend bundle.
        "webclient_next.assets_custom": [],
        # Replacement shell bundle: Odoo's backend modules and the restored
        # client's assets, without web/static/src/main.js/start.js (which would
        # mount Odoo's own WebClient on the same page). The custom channel is
        # included after the backend templates and before the boot entry, so
        # registrations and t-inherit extensions are in place before boot().
        "webclient_next.assets_web": [
            # Section/note inheritance stubs must exist before the account/sale
            # component templates that `t-inherit` them (pulled in by the
            # `web.assets_backend` include below). Kept as `web.*` names to
            # match the removed native parents and never mounted by the shell.
            "webclient_next/static/src/xml/web_list_renderer_stubs.xml",
            # Native `web.*` template parents for business t-inherit extensions.
            # Must precede the backend include so inheritance resolves.
            "webclient_next/static/src/xml/web_native_template_stubs.xml",
            ("include", "web.assets_backend"),
            # Shell presentation is loaded only by the replacement shell
            # bundle: its base resets (body/button/input/table) must never
            # leak into Odoo's own backend bundles such as the web test
            # bundle (web.assets_unit_tests_setup includes web.assets_backend).
            "webclient_next/static/src/css/web.css",
            # Disable Odoo's own WebClient root template: even if its component
            # module is loaded as a dependency, it can no longer be mounted.
            ("remove", "web/static/src/webclient/**/*"),
            ("remove", "web/static/src/views/**/*"),
            ("remove", "web/static/src/search/**/*"),
            # Surviving SCSS still references variables from those removed
            # trees; restore the closed variable contract before any consumer.
            ("after", "web/static/src/scss/secondary_variables.scss",
             "webclient_next/static/src/scss/variables.scss"),
            ("include", "webclient_next.assets_custom"),
            # Native web/views is removed above; restore the file upload
            # contract used by native mail components in this shell bundle only
            # (web.assets_backend keeps Odoo's own file_handler module).
            "webclient_next/static/src/js/web_file_handler.js",
            "webclient_next/static/src/xml/web_file_handler.xml",
            "webclient_next/static/src/js/web_relational_utils.js",
            "webclient_next/static/src/xml/web_relational_utils.xml",
            "webclient_next/static/src/js/web_formatters.js",
            # Native web/views and web/search are removed above; restore the
            # base module contracts business modules import to register their
            # view descriptors (`js_class`) and field widgets in this shell
            # bundle only (web.assets_backend keeps Odoo's own modules).
            "webclient_next/static/src/js/web_standard_field_props.js",
            # Bounded behavioral helpers (parsers, M2O props, descriptor
            # factories) must load before the import-compatible aliases that
            # consume them. Framework-free and offline-testable.
            "webclient_next/static/src/js/web_native_compat_pure.js",
            "webclient_next/static/src/js/web_native_view_contracts.js",
            "webclient_next/static/src/js/web_start.js",
        ],
        "web.assets_backend": [
            "webclient_next/static/src/js/web_pure.js",
            "webclient_next/static/src/js/web_action_container_pure.js",
            "webclient_next/static/src/js/web_views_pure.js",
            "webclient_next/static/src/js/web_qweb_pure.js",
            "webclient_next/static/src/js/web_forms_pure.js",
            "webclient_next/static/src/js/web_form_meta.js",
            "webclient_next/static/src/js/web_search_pure.js",
            "webclient_next/static/src/js/web_session_pure.js",
            "webclient_next/static/src/js/web_client_pure.js",
            "webclient_next/static/src/js/web_extensions_pure.js",
            "webclient_next/static/src/js/web_replacement_pure.js",
            "webclient_next/static/src/js/web_field_kernel.js",
            "webclient_next/static/src/js/web_session.js",
            "webclient_next/static/src/js/web_search.js",
            "webclient_next/static/src/js/web_view_widget.js",
            "webclient_next/static/src/js/web_view_layout.js",
            "webclient_next/static/src/js/web_view_form.js",
            "webclient_next/static/src/js/web_view_base.js",
            "webclient_next/static/src/js/web_view_pivot.js",
            "webclient_next/static/src/js/web_view_graph.js",
            "webclient_next/static/src/js/web_view_gantt.js",
            "webclient_next/static/src/js/web_view_calendar.js",
            "webclient_next/static/src/js/web_view_kanban.js",
            "webclient_next/static/src/js/web_view_misc.js",
            "webclient_next/static/src/js/web_view_list.js",
            "webclient_next/static/src/js/web_views.js",
            "webclient_next/static/src/js/web_app.js",
            "webclient_next/static/src/js/web_action_container.js",
            "webclient_next/static/src/xml/web_fields.xml",
            "webclient_next/static/src/xml/web_view_layout.xml",
            "webclient_next/static/src/xml/web_views.xml",
            "webclient_next/static/src/xml/web_widgets.xml",
            "webclient_next/static/src/xml/web_search.xml",
            "webclient_next/static/src/xml/web_app.xml",
        ],
        # Browser tests run by Odoo's Hoot harness (/web/tests). The setup
        # bundle includes web.assets_backend, so the same addon modules and
        # templates are exercised in the real OWL 3 test environment.
        "web.assets_unit_tests": [
            "webclient_next/static/tests/**/*",
        ],
    },
    "installable": True,
}
