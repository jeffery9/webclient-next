# SPDX-License-Identifier: MIT OR Apache-2.0
"""Server-side declaration boundary for the restored webclient.

WebClient Next declares client action tags as a closed set in the SDK
(``crates/erp-sdk/src/native/client_actions.rs``). Odoo keeps
``ir.actions.client.tag`` as an arbitrary string; this model restores the
declaration-side gate so the client action registry the OWL components consume
is checked with the ERP semantics. The pure gate lives in ``web_action_gate``.
"""
from odoo import api, fields, models
from odoo.exceptions import MissingError, ValidationError

from .web_action_gate import (
    MAX_PORTAL_TAGS,
    MAX_TAG_BYTES,
    action_descriptor,
    check_registry,
    client_action_result,
    parse_client_action_request,
    check_tag,
    parse_action_request,
    portal_tags,
    unknown,
)


class WebAction(models.Model):
    _name = "web.webclient_next.action"
    _description = "WebClient Next client-action declaration"

    name = fields.Char(required=True)
    tag = fields.Char(required=True, index=True)
    label = fields.Char(required=True)
    portal = fields.Boolean(default=False)

    _tag_unique = models.Constraint(
        "UNIQUE(tag)",
        "Client action tags must be unique.",
    )

    @api.model
    def check_action_tag(self, tag):
        """Classify a tag under the ERP closed-set gate (no write)."""
        return check_tag(tag)

    @api.model
    def unknown_tag_message(self, tag):
        """Return the refusal text for a tag no installed addon declares."""
        return unknown(tag)

    @api.model
    def portal_action_tags(self, addon):
        """Return the declared portal-capable tags of ``addon`` in tag order."""
        rows = self.search([("tag", "=like", addon + ".%"), ("portal", "=", True)])
        return portal_tags([{"tag": row.tag, "label": row.label, "portal": row.portal} for row in rows])

    @api.model
    def declare_actions(self, addon, declarations):
        """Validate ``{tag, label, portal}`` declarations of ``addon``.

        Returns ``(ok, code)``. The gate is pure and never writes.
        """
        code = check_registry(declarations, addon)
        if code:
            return False, code
        return True, None

    @api.model
    def register_actions(self, addon, declarations):
        """Validate then upsert declarations and their ``ir.actions.client`` rows.

        Refuses with ``(False, code)`` before any write when the gate rejects
        the declarations. Existing tags are updated, new tags are created.
        """
        ok, code = self.declare_actions(addon, declarations)
        if not ok:
            return False, code
        ClientAction = self.env["ir.actions.client"]
        for decl in declarations:
            vals = {"name": decl["label"], "tag": decl["tag"]}
            row = self.search([("tag", "=", decl["tag"])], limit=1)
            if row:
                row.write({"name": decl["label"], "label": decl["label"], "portal": bool(decl.get("portal"))})
            else:
                self.create({
                    "name": decl["label"],
                    "tag": decl["tag"],
                    "label": decl["label"],
                    "portal": bool(decl.get("portal")),
                })
            existing = ClientAction.search([("tag", "=", decl["tag"])], limit=1)
            if existing:
                existing.write(vals)
            else:
                ClientAction.create(vals)
        return True, None

    @api.model
    def tags_snapshot(self):
        """Return the installed declaration shape used by the webclient."""
        return {
            "max_tag_bytes": MAX_TAG_BYTES,
            "max_portal_tags": MAX_PORTAL_TAGS,
            "declarations": [
                {"tag": row.tag, "label": row.label, "portal": row.portal}
                for row in self.search([])
            ],
        }


class IrActionsActions(models.Model):
    _inherit = "ir.actions.actions"

    @api.model
    def app_load_web_action(self, payload=None, **kwargs):
        """Expose Odoo's own safe action read in the restored client's wire.

        The concrete action record provides '_get_action_dict' (the same
        readable-field boundary Odoo's web client uses); the pure projection
        bounds it before the OWL client admits it. Only reads, no writes.
        """
        try:
            kind, value = parse_action_request(payload if isinstance(payload, dict) else kwargs)
        except ValueError as error:
            raise ValidationError(str(error)) from error
        if kind == "xmlid":
            action = self.env.ref(value, raise_if_not_found=False)
            if not action or not action._name.startswith("ir.actions."):
                raise MissingError("The action does not exist.")
        else:
            action = self.browse(value).exists()
            if not action:
                raise MissingError("The action does not exist.")
        concrete = self.env[action.type].sudo().browse(action.id)
        try:
            return action_descriptor(concrete._get_action_dict(), str(self.env.registry.registry_sequence))
        except ValueError as error:
            raise ValidationError(str(error)) from error


class IrActionsClient(models.Model):
    _inherit = "ir.actions.client"

    @api.model
    def app_load_web_client_action(self, payload=None, **kwargs):
        """Return one declared client action in the portal's actionResult wire.

        The request and the response are both bounded by the pure gate; the
        component admits the tag against its own action registry afterwards.
        """
        try:
            action_id = parse_client_action_request(payload if isinstance(payload, dict) else kwargs)
        except ValueError as error:
            raise ValidationError(str(error)) from error
        action = self.browse(action_id).exists()
        if not action:
            raise MissingError("The action does not exist.")
        try:
            return client_action_result({
                "name": action.name,
                "tag": action.tag,
                "params": action.params,
            }, action_id)
        except ValueError as error:
            raise ValidationError(str(error)) from error
