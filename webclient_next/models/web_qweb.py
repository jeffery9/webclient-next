# SPDX-License-Identifier: MIT OR Apache-2.0
"""QWeb template projection and preview for the restored webclient.

Odoo stores QWeb templates as ``ir.ui.view`` records with ``type = 'qweb'``;
they carry no model and are never data views. The restored client opens one
through ``ir.actions.client`` (``webclient_next.qweb``) or through an action
view pair whose type is ``qweb``. Both paths end on these two read-only
methods:

* ``app_qweb_template`` returns a bounded projection of the template source
  and metadata. The caller must be allowed to read the view record.
* ``app_qweb_preview`` renders the template with Odoo's own ``ir.qweb`` engine.
  Only a ``qweb`` view the caller may read can be rendered; template errors
  are returned as bounded text instead of a server error, and the rendered
  HTML is capped so a hostile or runaway template cannot flood the client.

Nothing here mutates the view or writes a record; no Odoo core model is
replaced.
"""
from odoo import api, models
from odoo.exceptions import MissingError, ValidationError

QWEB_ARCH_CHARS = 1000000
QWEB_PREVIEW_CHARS = 262144
QWEB_ERROR_CHARS = 2048
QWEB_TEXT_CHARS = 256


class IrUiView(models.Model):
    _inherit = "ir.ui.view"

    @staticmethod
    def _app_qweb_view_id(view_id):
        if view_id is None or view_id is False:
            return 0
        if isinstance(view_id, bool) or not isinstance(view_id, int) or view_id <= 0 or view_id >= 2 ** 63:
            raise ValidationError("Invalid QWeb template identifier.")
        return view_id

    @api.model
    def _app_qweb_record(self, view_id=None, key=None):
        """Return the readable ``qweb`` view named by id or template key."""
        view_id = self._app_qweb_view_id(view_id)
        record = self.browse()
        if view_id:
            record = self.browse(view_id).exists()
            if not record:
                raise MissingError("QWeb template not found.")
        elif key is not None and key is not False:
            if not isinstance(key, str) or not key.strip() or len(key) > QWEB_TEXT_CHARS:
                raise ValidationError("Invalid QWeb template key.")
            record = self.search([("type", "=", "qweb"), ("key", "=", key.strip())], limit=1)
            if not record:
                raise MissingError("QWeb template not found.")
        else:
            raise ValidationError("Invalid QWeb template identifier.")
        record.check_access("read")
        if record.type != "qweb":
            raise ValidationError("View is not a QWeb template.")
        return record

    @api.model
    def app_qweb_template(self, view_id=None, key=None):
        """Bounded projection of one QWeb template (source and metadata)."""
        record = self._app_qweb_record(view_id, key)
        arch = record.arch_base or ""
        if not isinstance(arch, str):
            arch = str(arch)
        truncated = len(arch) > QWEB_ARCH_CHARS
        inherit = record.inherit_id
        return {
            "id": record.id,
            "name": (record.name or "")[:QWEB_TEXT_CHARS],
            "key": (record.key or "")[:QWEB_TEXT_CHARS],
            "model": (record.model or "")[:QWEB_TEXT_CHARS],
            "type": record.type,
            "arch": arch[:QWEB_ARCH_CHARS],
            "truncated": truncated,
            "inherit_id": inherit.id or False,
            "inherit_key": (inherit.key or "")[:QWEB_TEXT_CHARS],
        }

    @api.model
    def app_qweb_preview(self, view_id=None, key=None):
        """Render one QWeb template with the current user's environment.

        The output is bounded and template failures are returned as data; the
        method never lets a broken template raise an HTTP 500.
        """
        record = self._app_qweb_record(view_id, key)
        try:
            rendered = self.env["ir.qweb"]._render(record.id, {})
            html = str(rendered or "")
        except Exception as error:  # noqa: BLE001 - hostile bundles: report, never 500
            message = "%s: %s" % (type(error).__name__, error)
            return {
                "ok": False,
                "error": message[:QWEB_ERROR_CHARS],
                "html": "",
                "truncated": False,
            }
        truncated = len(html) > QWEB_PREVIEW_CHARS
        return {
            "ok": True,
            "error": "",
            "html": html[:QWEB_PREVIEW_CHARS],
            "truncated": truncated,
        }
