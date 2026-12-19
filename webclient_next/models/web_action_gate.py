# SPDX-License-Identifier: MIT OR Apache-2.0
"""Statement-free client-action declaration gate for the WebClient Next webclient.

Faithful port of ``crates/erp-sdk/src/native/client_actions.rs`` (current HEAD):
``ClientActionDecl::new`` validates a tag as ``<addon>.<name>`` at most 64 bytes
where the addon segment is non-empty [a-z0-9_]* and the name is [a-z][a-z0-9_]*,
and requires a non-empty label; ``registry_of`` rejects tags outside the
declaring addon's namespace and duplicates; ``check_portal_tags`` caps
portal-capable tags at 32. Portal is a declaration flag, not a suffix of the
tag; ``unknown`` formats the refusal for an undeclared tag. No Odoo import:
replayable offline.
"""
MAX_TAG_BYTES = 64
MAX_PORTAL_TAGS = 32

_ADDON_CHARS = set("abcdefghijklmnopqrstuvwxyz0123456789_")
_NAME_CHARS = set("abcdefghijklmnopqrstuvwxyz0123456789_")


def check_tag(tag):
    """Return the SDK refusal code for ``tag`` or ``None`` when admitted.

    Codes: ``size`` for over-long tags, ``shape`` for a malformed
    ``<addon>.<name>``. Mirrors ``ClientActionDecl::new``.
    """
    if not isinstance(tag, str):
        return "shape"
    if len(tag.encode("utf-8")) > MAX_TAG_BYTES:
        return "size"
    if "." not in tag:
        return "shape"
    addon, name = tag.split(".", 1)
    if not addon or any(c not in _ADDON_CHARS for c in addon):
        return "shape"
    if not name or name[0] not in "abcdefghijklmnopqrstuvwxyz" or any(c not in _NAME_CHARS for c in name):
        return "shape"
    return None


def check_label(label):
    """Return ``"label"`` when ``label`` is not a non-blank string, else ``None``.

    ``ClientActionDecl::new`` refuses an empty or whitespace-only label.
    """
    if not isinstance(label, str) or not label.strip():
        return "label"
    return None


def unknown(tag):
    """Refusal message for a tag no installed addon declares (``unknown``)."""
    text = tag if isinstance(tag, str) else ""
    return "Client action tag '%s' is not declared by an installed addon." % text[:MAX_TAG_BYTES]


def portal_tags(declarations):
    """Declared portal-capable tags in tag order (``ClientActionRegistry::portal_tags``)."""
    tags = []
    for decl in declarations:
        tag = decl.get("tag")
        if decl.get("portal") and isinstance(tag, str) and check_tag(tag) is None:
            tags.append(tag)
    return sorted(set(tags))


def check_registry(declarations, addon):
    """Validate a batch of declarations for one installed addon.

    Each declaration is ``{"tag": str, "label": str, "portal": bool}``. Returns
    the first refusal code or ``None``. Codes: ``shape`` / ``size`` (from
    ``check_tag``), ``label`` (empty label), ``namespace`` (tag addon !=
    ``addon``), ``duplicate``, ``portal_limit``. Portal is a declaration flag
    (``ClientActionDecl::portal()``), so the cap is counted from the flags, not
    from any suffix of the tag.
    """
    seen = set()
    portals = 0
    for decl in declarations:
        tag = decl.get("tag")
        code = check_tag(tag)
        if code:
            return code
        code = check_label(decl.get("label"))
        if code:
            return code
        if tag.split(".", 1)[0] != addon:
            return "namespace"
        if tag in seen:
            return "duplicate"
        seen.add(tag)
        if decl.get("portal"):
            portals += 1
    if portals > MAX_PORTAL_TAGS:
        return "portal_limit"
    return None

# ---------------------------------------------------------------------------------------
# Odoo action descriptor projection (built-in action dispatch wire)
# ---------------------------------------------------------------------------------------
# Odoo's action service reads a bounded set of action fields; this pure projection
# mirrors that boundary for 'ir.actions.actions.app_load_web_action'. It never
# imports Odoo and only admits primitive, bounded values so the restored client's
# 'admitOdooAction' can replay the result offline.

import json
import math
import re

ACTION_WIRE_MAJOR = 1
MAX_ACTION_BYTES = 32768
MAX_ACTION_MEMBERS = 64
MAX_LITERAL_BYTES = 8192
ODOO_ACTION_TYPES = frozenset({
    "ir.actions.act_window",
    "ir.actions.client",
    "ir.actions.act_url",
    "ir.actions.report",
    "ir.actions.server",
    "ir.actions.act_window_close",
})
ODOO_VIEW_TYPES = frozenset({
    "list", "form", "pivot", "calendar", "gantt", "graph", "kanban",
    "hierarchy", "activity", "map", "grid", "qweb",
})
ODOO_WINDOW_TARGETS = frozenset({"current", "new", "fullscreen", "inline", "dialog", "main"})
ODOO_CLIENT_TARGETS = frozenset({"current", "new", "fullscreen", "main"})
ODOO_URL_TARGETS = frozenset({"new", "self", "download"})
ACTION_FIELDS = {
    "ir.actions.act_window": (
        "type", "id", "name", "xml_id", "path", "res_model", "res_id", "views",
        "view_mode", "view_id", "domain", "context", "target", "limit",
        "search_view_id", "filter", "close_on_report_download",
    ),
    "ir.actions.client": (
        "type", "id", "name", "xml_id", "path", "tag", "params", "context",
        "res_model", "target",
    ),
    "ir.actions.act_url": ("type", "id", "name", "xml_id", "path", "url", "target", "close"),
    "ir.actions.report": (
        "type", "id", "name", "xml_id", "path", "report_name", "report_type",
        "report_file", "model", "context",
    ),
    "ir.actions.server": ("type", "id", "name", "xml_id", "path"),
    "ir.actions.act_window_close": ("type", "infos", "effect"),
}
_STRING_LIMITS = {
    "type": 64, "name": 256, "display_name": 256, "xml_id": 128, "path": 128,
    "res_model": 128, "view_mode": 128, "tag": 64, "url": 2048,
    "report_name": 128, "report_type": 32, "report_file": 256, "model": 128,
    "context": MAX_LITERAL_BYTES, "domain": MAX_LITERAL_BYTES,
}
_INT_FIELDS = frozenset({"id", "res_id", "view_id", "limit", "search_view_id"})
_BOOL_FIELDS = frozenset({"filter", "close", "close_on_report_download"})
_LITERAL_FIELDS = frozenset({"context", "domain", "params", "infos", "effect"})
_MODEL_RE = re.compile(r"^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$")
_XMLID_RE = re.compile(r"^[a-z0-9_]+\.[a-z0-9_.-]+$")
_PATH_RE = re.compile(r"^[a-z][a-z0-9_-]*$")
_TAG_RE = re.compile(r"^[a-z0-9_]+\.[a-z][a-z0-9_]*$")
_REPORT_NAME_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
_REPORT_TYPE_RE = re.compile(r"^[a-z0-9_-]+$")
_UNSAFE_URL_RE = re.compile(r"^(javascript|data|vbscript|file):", re.I)


def _byte_len(value):
    return len(value.encode("utf-8"))


def _bounded_string(value, field):
    if not isinstance(value, str):
        raise ValueError("Invalid Odoo action %s." % field)
    limit = _STRING_LIMITS.get(field, 256)
    if _byte_len(value) > limit:
        raise ValueError("Invalid Odoo action %s: too long." % field)
    return value


def _positive_int(value, field):
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0 or value >= 2 ** 63:
        raise ValueError("Invalid Odoo action %s." % field)
    return value


def _check_literal(value, depth=0):
    if depth > 6:
        raise ValueError("Odoo action literal is too deeply nested.")
    if value is None or isinstance(value, (bool, str, int, float)):
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError("Odoo action literal is not finite.")
        if isinstance(value, str) and _byte_len(value) > MAX_LITERAL_BYTES:
            raise ValueError("Odoo action literal string is too long.")
        if isinstance(value, int) and not isinstance(value, bool) and abs(value) >= 2 ** 63:
            raise ValueError("Odoo action literal integer is too large.")
        return
    if isinstance(value, (list, tuple)):
        if len(value) > MAX_ACTION_MEMBERS:
            raise ValueError("Odoo action literal has too many entries.")
        for item in value:
            _check_literal(item, depth + 1)
        return
    if isinstance(value, dict):
        if len(value) > MAX_ACTION_MEMBERS:
            raise ValueError("Odoo action literal has too many keys.")
        for key, item in value.items():
            if not isinstance(key, str) or _byte_len(key) > 128:
                raise ValueError("Odoo action literal key is invalid.")
            _check_literal(item, depth + 1)
        return
    raise ValueError("Odoo action literal is not a JSON value.")


def _project_field(field, value, action_type):
    if field == "type":
        return _bounded_string(value, field)
    if field in _INT_FIELDS:
        return _positive_int(value, field)
    if field in _BOOL_FIELDS:
        if not isinstance(value, bool):
            raise ValueError("Invalid Odoo action %s." % field)
        return value
    if field in _LITERAL_FIELDS:
        if isinstance(value, str):
            return _bounded_string(value, field)
        if isinstance(value, (dict, list, tuple)):
            _check_literal(value)
            return json.loads(json.dumps(value, ensure_ascii=False))
        if value is None or value is False:
            return None
        raise ValueError("Invalid Odoo action %s." % field)
    if field == "views":
        if not isinstance(value, (list, tuple)) or len(value) > 16:
            raise ValueError("Invalid Odoo action views.")
        result = []
        for pair in value:
            if not isinstance(pair, (list, tuple)) or len(pair) != 2:
                raise ValueError("Invalid Odoo action view pair.")
            view_id = None if pair[0] is None or pair[0] is False else _positive_int(pair[0], "view id")
            view_type = _bounded_string(pair[1], "view type")
            if view_type not in ODOO_VIEW_TYPES:
                raise ValueError("Unsupported Odoo action view type.")
            result.append([view_id, view_type])
        return result
    if field == "view_mode":
        modes = _bounded_string(value, field).split(",")
        if len(modes) > 8 or any(mode not in ODOO_VIEW_TYPES for mode in modes):
            raise ValueError("Invalid Odoo action view mode.")
        return ",".join(modes)
    if field == "target":
        allowed = {
            "ir.actions.act_window": ODOO_WINDOW_TARGETS,
            "ir.actions.client": ODOO_CLIENT_TARGETS,
            "ir.actions.act_url": ODOO_URL_TARGETS,
        }.get(action_type)
        target = _bounded_string(value, field)
        if allowed is not None and target not in allowed:
            raise ValueError("Unsupported Odoo action target.")
        return target
    text = _bounded_string(value, field)
    if field == "xml_id" and not _XMLID_RE.match(text):
        raise ValueError("Invalid Odoo action xmlid.")
    if field == "path" and not _PATH_RE.match(text):
        raise ValueError("Invalid Odoo action path.")
    if field in ("res_model", "model") and not _MODEL_RE.match(text):
        raise ValueError("Invalid Odoo action model.")
    if field == "tag" and not _TAG_RE.match(text):
        raise ValueError("Invalid Odoo action tag.")
    if field == "url" and (not text.strip() or _UNSAFE_URL_RE.match(text.strip())):
        raise ValueError("Invalid Odoo action url.")
    if field == "report_name" and not _REPORT_NAME_RE.match(text):
        raise ValueError("Invalid Odoo action report name.")
    if field == "report_type" and not _REPORT_TYPE_RE.match(text):
        raise ValueError("Invalid Odoo action report type.")
    return text


def action_descriptor(row, registry_version):
    """Project Odoo's safe action read onto the restored client's wire envelope."""
    if not isinstance(row, dict):
        raise ValueError("Invalid Odoo action response.")
    if len(row) > MAX_ACTION_MEMBERS:
        raise ValueError("Odoo action has too many members.")
    action_type = row.get("type")
    if not isinstance(action_type, str) or action_type not in ODOO_ACTION_TYPES:
        raise ValueError("Unsupported Odoo action type.")
    if not isinstance(registry_version, str) or not registry_version or _byte_len(registry_version) > 128:
        raise ValueError("Invalid action registry version.")
    result = {}
    for field in ACTION_FIELDS[action_type]:
        if field not in row or row[field] is None or row[field] is False:
            continue
        result[field] = _project_field(field, row[field], action_type)
    try:
        size = _byte_len(json.dumps(result, ensure_ascii=False))
    except (TypeError, ValueError) as error:
        raise ValueError("Odoo action is not serializable.") from error
    if size > MAX_ACTION_BYTES:
        raise ValueError("Odoo action is too large.")
    return {
        "wire_major": ACTION_WIRE_MAJOR,
        "registry_version": registry_version,
        "result": result,
    }


def parse_action_request(payload):
    """Validate app_load_web_action input; return ('id'|'xmlid', value)."""
    if not isinstance(payload, dict):
        raise ValueError("Malformed action request.")
    if any(key not in {"action_id", "xmlid", "wire_major", "context"} for key in payload):
        raise ValueError("Unknown action request member.")
    if "wire_major" in payload and payload["wire_major"] != ACTION_WIRE_MAJOR:
        raise ValueError("Unsupported action wire version.")
    has_id = "action_id" in payload
    has_xmlid = "xmlid" in payload
    if has_id == has_xmlid:
        raise ValueError("Malformed action request.")
    if has_id:
        value = payload["action_id"]
        if isinstance(value, str) and value.isdigit():
            value = int(value)
        if isinstance(value, bool) or not isinstance(value, int) or value <= 0 or value >= 2 ** 63:
            raise ValueError("Action id is outside the supported range.")
        return "id", value
    value = payload["xmlid"]
    if not isinstance(value, str) or _byte_len(value) > 128 or not _XMLID_RE.match(value):
        raise ValueError("Malformed action xmlid.")
    return "xmlid", value


# -----------------------------------------------------------------------------
# Portal client-action result (actions.ts app_load_web_client_action)
# -----------------------------------------------------------------------------
CLIENT_REQUEST_FIELDS = frozenset({"ids", "wire_major", "context"})
MAX_CLIENT_RESULT_BYTES = 16384


def parse_client_action_request(payload):
    """Validate the portal screen request; return the single action id."""
    if not isinstance(payload, dict) or any(key not in CLIENT_REQUEST_FIELDS for key in payload):
        raise ValueError("Malformed client action request.")
    if payload.get("wire_major", ACTION_WIRE_MAJOR) != ACTION_WIRE_MAJOR:
        raise ValueError("Unsupported action wire version.")
    ids = payload.get("ids")
    if not isinstance(ids, (list, tuple)) or len(ids) != 1:
        raise ValueError("Malformed client action request.")
    return _positive_int(ids[0], "id")


def client_action_result(row, action_id):
    """Project one ir.actions.client row onto the bounded actionResult wire."""
    if not isinstance(row, dict):
        raise ValueError("Invalid client action response.")
    name = _bounded_string(row.get("name"), "name")
    if not name.strip():
        raise ValueError("Invalid client action name.")
    tag = _bounded_string(row.get("tag"), "tag")
    if check_tag(tag) is not None:
        raise ValueError("Invalid client action tag.")
    params = row.get("params")
    if params is None or params is False:
        params = {}
    if not isinstance(params, dict):
        raise ValueError("Invalid client action params.")
    _check_literal(params)
    result = {
        "kind": "client",
        "id": _positive_int(action_id, "id"),
        "name": name,
        "tag": tag,
        "params": params,
    }
    try:
        size = _byte_len(json.dumps(result, ensure_ascii=False))
    except (TypeError, ValueError) as error:
        raise ValueError("Client action is not serializable.") from error
    if size > MAX_CLIENT_RESULT_BYTES:
        raise ValueError("Client action result is too large.")
    return {"wire_major": ACTION_WIRE_MAJOR, "result": result}
