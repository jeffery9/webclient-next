# SPDX-License-Identifier: MIT OR Apache-2.0
"""Favorites contract for the restored webclient search bar.

``ir.filters`` keeps the saved searches of a list (``sale.order``, ...). The
restored client's search bar ports the WebClient Next favorites model, whose
store calls ``app_get_favorites`` and ``create_or_replace`` and expects plain
JSON values: a saved domain as a list, a grouping as a list of ``field`` or
``field:interval`` specs and a flag pair telling whether a favorite is the
caller's own and/or shared.

These two methods sit beside the base ``get_filters``/``create_filter`` API and
reuse the same records, access rules and action scoping; no core model is
replaced. Malformed stored text never raises: the favorite is returned with a
``problem`` text the client shows instead of applying it.
"""
import json

from odoo import api, models
from odoo.exceptions import ValidationError
from odoo.tools.safe_eval import safe_eval

FAVORITE_NAME_CHARS = 256
FAVORITE_DOMAIN_TOKENS = 256
FAVORITE_GROUP_BY = 32
FAVORITE_SPEC_CHARS = 128
FAVORITE_SORT = 32
FAVORITE_SORT_CHARS = 256
FAVORITE_DOMAIN_DEPTH = 8


def _plain(value, depth=0):
    """Tuples become lists so the RPC answer is plain JSON."""
    if depth > FAVORITE_DOMAIN_DEPTH:
        raise ValueError("domain too deep")
    if isinstance(value, (list, tuple)):
        return [_plain(item, depth + 1) for item in value]
    if isinstance(value, dict):
        if len(value) > FAVORITE_DOMAIN_TOKENS:
            raise ValueError("domain too large")
        return {str(key)[:FAVORITE_SPEC_CHARS]: _plain(item, depth + 1) for key, item in value.items()}
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    raise ValueError("unsupported domain value")


def _read_domain(text, uid, env_context):
    value = safe_eval(text or "[]", {"uid": uid, "context": dict(env_context)})
    if not isinstance(value, (list, tuple)):
        raise ValueError("not a list")
    return _plain(value)


def _read_group_by(text, uid, env_context):
    value = safe_eval(text or "{}", {"uid": uid, "context": dict(env_context)})
    if not isinstance(value, dict):
        raise ValueError("not a mapping")
    raw = value.get("group_by", [])
    if isinstance(raw, str):
        raw = [raw]
    if raw in (None, False):
        raw = []
    if not isinstance(raw, (list, tuple)):
        raise ValueError("grouping is not a list")
    specs = []
    for item in raw:
        if not isinstance(item, str) or not item or len(item) > FAVORITE_SPEC_CHARS:
            raise ValueError("invalid grouping spec")
        specs.append(item)
        if len(specs) >= FAVORITE_GROUP_BY:
            break
    return specs


def _read_sort(text):
    value = json.loads(text or "[]")
    if not isinstance(value, list):
        raise ValueError("not a list")
    sort = []
    for item in value[:FAVORITE_SORT]:
        if not isinstance(item, str) or not item or len(item) > FAVORITE_SORT_CHARS:
            raise ValueError("invalid sort term")
        sort.append(item)
    return sort


class IrFilters(models.Model):
    _inherit = "ir.filters"

    @api.model
    def app_get_favorites(self, model, action_id=None, **kwargs):
        """Favorites of ``model`` under ``action_id`` for the caller, as plain JSON items."""
        if not isinstance(model, str) or not model or len(model) > 128:
            return []
        if isinstance(action_id, bool) or not isinstance(action_id, int) or action_id <= 0:
            action_id = False
        rows = self.get_filters(model, action_id=action_id)
        uid = self.env.uid
        items = []
        for row in rows[:256]:
            problem = None
            try:
                domain = _read_domain(row.get("domain"), uid, self.env.context)
            except Exception:
                domain = []
                problem = "its saved domain cannot be read"
            try:
                group_by = _read_group_by(row.get("context"), uid, self.env.context)
            except Exception:
                group_by = []
                problem = problem or "its saved grouping cannot be read"
            try:
                sort = _read_sort(row.get("sort"))
            except Exception:
                sort = []
                problem = problem or "its saved order cannot be read"
            user_ids = [item for item in (row.get("user_ids") or []) if isinstance(item, int)]
            own = uid in user_ids
            shared = (not own) or any(item != uid for item in user_ids)
            item = {
                "id": row["id"],
                "name": row.get("name") or "",
                "is_default": bool(row.get("is_default")),
                "shared": bool(shared),
                "own": bool(own),
                "domain": domain,
                "group_by": group_by,
                "sort": sort,
            }
            if problem:
                item["problem"] = problem
            items.append(item)
        return items

    @api.model
    def create_or_replace(self, vals=None, **kwargs):
        """Create or update the caller's own favorite with the same name, model and action."""
        if isinstance(vals, dict):
            kwargs = {**vals, **kwargs}
        elif vals is not None:
            raise ValidationError("A favorite must be a mapping.")
        vals = kwargs
        name = vals.get("name")
        model = vals.get("model")
        if not isinstance(name, str) or not name.strip() or len(name) > FAVORITE_NAME_CHARS:
            raise ValidationError("A favorite name is required.")
        name = name.strip()
        if not isinstance(model, str) or not model or len(model) > 128:
            raise ValidationError("A favorite model is required.")
        raw_domain = vals.get("domain")
        if not isinstance(raw_domain, (list, tuple)):
            raise ValidationError("A favorite domain must be a list.")
        try:
            domain = _plain(list(raw_domain)[:FAVORITE_DOMAIN_TOKENS])
        except Exception as error:
            raise ValidationError("The favorite domain is not valid.") from error
        raw_group_by = vals.get("group_by") or []
        if isinstance(raw_group_by, str):
            raw_group_by = [raw_group_by]
        if not isinstance(raw_group_by, (list, tuple)):
            raise ValidationError("A favorite grouping must be a list.")
        group_by = []
        for spec in raw_group_by:
            if not isinstance(spec, str) or not spec or len(spec) > FAVORITE_SPEC_CHARS:
                raise ValidationError("The favorite grouping is not valid.")
            group_by.append(spec)
            if len(group_by) >= FAVORITE_GROUP_BY:
                break
        is_default = bool(vals.get("is_default"))
        shared = bool(vals.get("shared"))
        action_id = vals.get("action_id")
        if isinstance(action_id, bool) or not isinstance(action_id, int) or action_id <= 0:
            action_id = False
        uid = self.env.uid
        user_ids = [] if shared else [uid]
        existing = self.search([
            ("model_id", "=", model),
            ("name", "=", name),
            ("action_id", "=", action_id),
            ("user_ids", "in", [uid]),
            ("embedded_action_id", "=", False),
        ], limit=1)
        values = {
            "name": name,
            "model_id": model,
            "action_id": action_id or False,
            "domain": repr(domain),
            "context": repr({"group_by": group_by}),
            "is_default": is_default,
            "sort": "[]",
            "user_ids": [(6, 0, user_ids)],
        }
        if existing:
            existing.write(values)
            record = existing
        else:
            record = self.create(values)
        if is_default:
            others = self.search([
                ("model_id", "=", model),
                ("action_id", "=", action_id),
                ("user_ids", "in", [uid]),
                ("embedded_action_id", "=", False),
                ("id", "!=", record.id),
                ("is_default", "=", True),
            ])
            if others:
                others.write({"is_default": False})
        for item in self.app_get_favorites(model, action_id):
            if item.get("id") == record.id:
                return item
        return {
            "id": record.id,
            "name": record.name,
            "is_default": bool(record.is_default),
            "shared": shared,
            "own": not shared,
            "domain": domain,
            "group_by": group_by,
            "sort": [],
        }
