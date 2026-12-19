# SPDX-License-Identifier: MIT OR Apache-2.0
"""Odoo 20 menu adapter for the restored WebClient Next webclient.

``ir.ui.menu.app_load_web_menus`` exposes Odoo's native menu visibility
(``ir.ui.menu.load_menus``: group visibility, action existence, model read
access, visible ancestors and ``web_icon``) in the WebClient Next MenuTree wire
shape admitted by the restored ``App.loadNavigation()``. The oldest
``ir.model.data`` module namespace per menu is read with sudo (provenance
only, never a permission grant). ``res.users.settings`` gains the
``homemenu_config`` field so the client's saved home-menu order round-trips
on Odoo; ``get_res_users_settings``/``set_res_users_settings`` accept both
Odoo's native call shape and the restored client's single-object call shape.
"""
from odoo import api, fields, models
from odoo.exceptions import ValidationError

from .web_menu_pure import menu_tree, parse_homemenu_config


class IrUiMenu(models.Model):
    _inherit = "ir.ui.menu"

    @api.model
    def app_registry_version(self):
        """Registry generation stamped into the menu payload and bootstrap."""
        return str(self.env.registry.registry_sequence)

    def _app_menu_modules(self, menu_ids):
        """Oldest external-ID module namespace per menu id (sudo, read only)."""
        ids = [menu_id for menu_id in menu_ids if isinstance(menu_id, int) and menu_id > 0]
        if not ids:
            return {}
        rows = self.env["ir.model.data"].sudo().search_fetch(
            [("model", "=", "ir.ui.menu"), ("res_id", "in", ids)],
            ["res_id", "module"],
            order="id",
        )
        modules = {}
        for row in rows:
            res_id = row.res_id
            if res_id in modules:
                continue
            module = row.module
            modules[res_id] = module if isinstance(module, str) and module else None
        return modules

    @api.model
    def app_load_web_menus(self, payload=None, **kwargs):
        """Return the visible Odoo menu forest as an WebClient Next MenuTree."""
        debug = bool(self.env.context.get("debug"))
        if isinstance(payload, dict):
            context = payload.get("context")
            if isinstance(context, dict):
                debug = debug or bool(context.get("debug"))
            debug = debug or bool(payload.get("debug"))
        debug = debug or bool(kwargs.get("debug"))
        menus = self.load_menus(debug)
        menu_ids = [key for key in menus.keys() if key != "root" and isinstance(key, int)]
        modules = self._app_menu_modules(menu_ids)
        try:
            return menu_tree(menus, modules, self.app_registry_version())
        except ValueError as error:
            raise ValidationError(str(error)) from error


class ResUsersSettings(models.Model):
    _inherit = "res.users.settings"

    homemenu_config = fields.Char(
        string="Home Menu Configuration",
        size=4096,
        help="Ordered JSON list of the user's root application menu IDs.",
    )

    @api.constrains("homemenu_config")
    def _check_homemenu_config(self):
        for settings in self:
            try:
                parse_homemenu_config(settings.homemenu_config or False)
            except ValueError as error:
                raise ValidationError(str(error)) from error

    def _app_own_settings(self):
        """The caller's settings row, without creating one on read."""
        return self.env.user.sudo().res_users_settings_ids

    @api.model
    def get_res_users_settings(self, payload=None, **kwargs):
        """Read the caller's saved home-menu order (client loadNavigation)."""
        settings = self._app_own_settings()[:1]
        if not settings:
            return {"homemenu_config": False}
        return {"homemenu_config": settings.homemenu_config or False}

    @api.model
    def set_res_users_settings(self, *args, **kwargs):
        """Update user settings for Odoo's native JS and the restored client.

        Native Odoo passes ``ids`` positionally and ``new_settings`` as a
        keyword; the restored client passes a single ``{"new_settings": {...}}``
        object and calls without ids (the caller's own row is used).
        """
        new_settings = kwargs.get("new_settings")
        if isinstance(new_settings, dict) and args and isinstance(args[0], (list, tuple)):
            records = self.browse(args[0])
        elif len(args) == 1 and isinstance(args[0], dict) and set(args[0]) == {"new_settings"}:
            payload = args[0]["new_settings"]
            if not isinstance(payload, dict):
                raise ValidationError("new_settings must be an object.")
            new_settings = payload
            records = self if self.ids else self._app_own_settings()
        elif len(args) == 1 and isinstance(args[0], dict):
            new_settings = args[0]
            records = self
        else:
            records = self
        if not isinstance(new_settings, dict):
            raise ValidationError("new_settings must be an object.")
        if not records:
            records = self._app_own_settings()
        if not records:
            records = self.sudo().create({"user_id": self.env.user.id})
        if "homemenu_config" in new_settings:
            value = new_settings["homemenu_config"]
            if value is not False and value is not None and not isinstance(value, str):
                raise ValidationError("homemenu_config must be a string or False")
            try:
                parse_homemenu_config(value)
            except ValueError as error:
                raise ValidationError(str(error)) from error
        return super(ResUsersSettings, records).set_res_users_settings(new_settings)
