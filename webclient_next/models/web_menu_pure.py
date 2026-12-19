# SPDX-License-Identifier: MIT OR Apache-2.0
"""Statement-free menu translation for the WebClient Next webclient on Odoo.

Translates Odoo 20 ``ir.ui.menu.load_menus()`` records into the WebClient Next
``wire::MenuTree`` shape the restored ``App.loadNavigation()`` admits:
``wire_major`` 1, ``registry_version``, ordered ``roots`` and ``nodes`` with
``id/parent_id/children/label/icon/action_id/action_kind/module/xmlid``.
The additive ``xmlid`` key carries Odoo's external id so the Odoo EE home
menu order (``homemenu_config`` stores xmlid strings) round-trips. Action
kinds mirror WebClient Next (``ir.actions.act_window`` -> ``window``,
``ir.actions.client`` -> ``client``); other Odoo action models are not
advertised (the action is cleared and a branch without any actionable node is
pruned, like WebClient Next's ancestor pruning). ``module`` is the oldest
``ir.model.data`` module namespace per menu, falling back to the ``xmlid``
prefix when no mapping is supplied. Also validates the
``res.users.settings.homemenu_config`` string (WebClient Next
``addons/base/src/res_users_settings.rs``). No Odoo import: replayable offline.
"""
import json

WIRE_MAJOR = 1
MAX_MENU_NODES = 4096
MAX_MENU_DEPTH = 32
MAX_LABEL_BYTES = 4096
MAX_ICON_BYTES = 2048
MAX_ACTION_REF_BYTES = 256
MAX_MODULE_BYTES = 4096
MAX_XMLID_BYTES = 512
MAX_HOMEMENU_CONFIG_BYTES = 4096
MAX_HOMEMENU_APPS = 256
MAX_IDENTIFIER_BYTES = 128

ACTION_KINDS = {
    "ir.actions.act_window": "window",
    "ir.actions.client": "client",
}


def action_kind(action_model):
    """Map an Odoo action model name to the WebClient Next wire kind, or ``None``."""
    if not isinstance(action_model, str) or not action_model:
        return None
    return ACTION_KINDS.get(action_model)


def parse_action_ref(reference):
    """Parse Odoo's ``model,id`` reference into ``(model, id)`` or ``None``."""
    if reference is None or reference is False or reference == "":
        return None
    if not isinstance(reference, str):
        raise ValueError("Malformed menu action reference.")
    if len(reference.encode("utf-8")) > MAX_ACTION_REF_BYTES:
        raise ValueError("Menu action reference exceeds the 256-byte limit.")
    model, separator, raw_id = reference.partition(",")
    if not separator or not model or not raw_id:
        raise ValueError("Malformed menu action reference.")
    if any(character < "0" or character > "9" for character in raw_id):
        raise ValueError("Malformed menu action reference.")
    identifier = int(raw_id)
    if identifier <= 0 or identifier > (1 << 63) - 1:
        raise ValueError("Menu action identity is outside the supported range.")
    return model, identifier


def _positive_id(value, message):
    if value is None or value is False:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(message)
    if value <= 0:
        raise ValueError(message)
    return value


def _record_id(key):
    if isinstance(key, bool):
        raise ValueError("Invalid menu identity.")
    if isinstance(key, int):
        if key <= 0:
            raise ValueError("Invalid menu identity.")
        return key
    if isinstance(key, str) and key and all("0" <= character <= "9" for character in key):
        identifier = int(key)
        if identifier > 0:
            return identifier
    raise ValueError("Invalid menu identity.")


def _label(record):
    name = record.get("name")
    if name is None or name is False:
        return ""
    if not isinstance(name, str):
        raise ValueError("Invalid menu label.")
    if len(name.encode("utf-8")) > MAX_LABEL_BYTES:
        raise ValueError("Menu label exceeds the 4096-byte limit.")
    return name


def _icon(record):
    icon = record.get("web_icon")
    if icon is None or icon is False or icon == "":
        return None
    if not isinstance(icon, str):
        raise ValueError("Invalid menu icon reference.")
    if len(icon.encode("utf-8")) > MAX_ICON_BYTES:
        raise ValueError("Menu icon reference exceeds the 2048-byte limit.")
    return icon


def _action(record):
    if "action_model" in record or "action_id" in record:
        kind = action_kind(record.get("action_model"))
        raw_id = record.get("action_id")
        if raw_id is None or raw_id is False or raw_id == 0:
            return None, None
        action_id = _positive_id(raw_id, "Invalid menu action.")
    else:
        parsed = parse_action_ref(record.get("action"))
        if parsed is None:
            return None, None
        kind = action_kind(parsed[0])
        action_id = parsed[1]
    if kind is None:
        return None, None
    return action_id, kind


def _module_value(value):
    if value is None or value is False:
        return None
    if not isinstance(value, str):
        raise ValueError("Invalid menu module.")
    if not value:
        return None
    if len(value.encode("utf-8")) > MAX_MODULE_BYTES:
        raise ValueError("Menu module exceeds the 4096-byte limit.")
    return value


def _module(menu_id, record, modules):
    if modules is not None:
        if menu_id in modules:
            return _module_value(modules[menu_id])
        text_key = str(menu_id)
        if text_key in modules:
            return _module_value(modules[text_key])
    xmlid = record.get("xmlid")
    if isinstance(xmlid, str) and "." in xmlid:
        prefix = xmlid.split(".", 1)[0]
        if prefix:
            return _module_value(prefix)
    return None


def _xmlid(record):
    value = record.get("xmlid")
    if value is None or value is False or value == "":
        return None
    if not isinstance(value, str):
        raise ValueError("Invalid menu xmlid.")
    if len(value.encode("utf-8")) > MAX_XMLID_BYTES:
        raise ValueError("Menu xmlid exceeds the 512-byte limit.")
    return value


def _children(value):
    if value is None or value is False:
        return []
    if not isinstance(value, (list, tuple)):
        raise ValueError("Invalid menu tree.")
    children = []
    for child in value:
        child_id = _positive_id(child, "Invalid menu tree.")
        if child_id is None:
            raise ValueError("Invalid menu tree.")
        children.append(child_id)
    return children


def menu_tree(records, modules=None, registry_version=None):
    """Translate Odoo ``load_menus`` records into an WebClient Next MenuTree.

    ``records`` is the dict returned by ``ir.ui.menu.load_menus()`` (menu keys
    plus the ``"root"`` sentinel). ``modules`` maps menu ids to the oldest
    ``ir.model.data`` module namespace (``None`` values mean "no provenance");
    when omitted, the ``xmlid`` prefix is used. Unreachable records are
    dropped; cycles, shared children, dangling children and depth > 32 raise
    ``ValueError`` like the WebClient Next builder and its client admission.
    """
    if not isinstance(records, dict):
        raise ValueError("Invalid menu tree.")
    if not isinstance(registry_version, str) or not registry_version.strip():
        raise ValueError("Menu registry version is missing.")
    root = records.get("root")
    if not isinstance(root, dict):
        raise ValueError("Menu root is missing.")
    root_children = _children(root.get("children"))

    entries = {}
    for key, value in records.items():
        if key == "root":
            continue
        menu_id = _record_id(key)
        if menu_id in entries:
            raise ValueError("Invalid menu identity.")
        if not isinstance(value, dict):
            raise ValueError("Invalid menu tree.")
        declared = value.get("id")
        if declared is not None and declared is not False:
            if isinstance(declared, bool) or not isinstance(declared, int) or declared != menu_id:
                raise ValueError("Invalid menu identity.")
        entries[menu_id] = value
    if len(entries) > MAX_MENU_NODES:
        raise ValueError("Menu metadata exceeds the 4096-node limit.")

    seen = set()
    kept_children = {}
    nodes_by_id = {}

    def visit(menu_id, parent_id, depth):
        if menu_id in seen:
            raise ValueError("Invalid menu tree.")
        if depth > MAX_MENU_DEPTH:
            raise ValueError("Menu tree exceeds the 32-level limit.")
        record = entries.get(menu_id)
        if record is None:
            raise ValueError("Invalid menu tree.")
        seen.add(menu_id)
        action_id, kind = _action(record)
        raw_children = _children(record.get("children"))
        child_results = [visit(child_id, menu_id, depth + 1) for child_id in raw_children]
        retained = [result[0] for result in child_results if result[0] is not None]
        if action_id is None and not retained:
            return None, None
        kept_children[menu_id] = retained
        nodes_by_id[menu_id] = {
            "id": menu_id,
            "parent_id": parent_id,
            "children": retained,
            "label": _label(record),
            "icon": _icon(record),
            "action_id": action_id,
            "action_kind": kind,
            "module": _module(menu_id, record, modules),
            "xmlid": _xmlid(record),
        }
        return menu_id, nodes_by_id[menu_id]

    roots = []
    for child_id in root_children:
        visited_id, _node = visit(child_id, None, 1)
        if visited_id is not None:
            roots.append(visited_id)

    nodes = [nodes_by_id[menu_id] for menu_id in sorted(nodes_by_id)]
    return {
        "wire_major": WIRE_MAJOR,
        "registry_version": registry_version,
        "roots": roots,
        "nodes": nodes,
    }


def parse_homemenu_config(raw):
    """Validate a ``homemenu_config`` JSON string; return its list or ``None``.

    Accepts ``False``/``None`` as "no saved order"; otherwise a UTF-8 string of
    at most 4096 bytes decoding to a JSON array of at most 256 positive
    integer menu ids or non-empty string identifiers (<=128 bytes each), like
    WebClient Next's ``validate_homemenu_config``.
    """
    if raw is None or raw is False:
        return None
    if not isinstance(raw, str):
        raise ValueError("homemenu_config must be a string or False")
    if len(raw.encode("utf-8")) > MAX_HOMEMENU_CONFIG_BYTES:
        raise ValueError("homemenu_config exceeds the 4096-byte limit")
    try:
        parsed = json.loads(raw)
    except ValueError as error:
        raise ValueError("Invalid JSON in homemenu_config: %s" % error)
    if not isinstance(parsed, list):
        raise ValueError("homemenu_config must decode to a JSON array")
    if len(parsed) > MAX_HOMEMENU_APPS:
        raise ValueError("homemenu_config exceeds the 256-app limit")
    result = []
    for item in parsed:
        if isinstance(item, bool):
            raise ValueError("homemenu_config elements must be positive integer menu IDs or valid string identifiers")
        if isinstance(item, int):
            if item <= 0:
                raise ValueError("homemenu_config elements must be positive integer menu IDs or valid string identifiers")
            result.append(item)
        elif isinstance(item, str):
            if not item or len(item.encode("utf-8")) > MAX_IDENTIFIER_BYTES:
                raise ValueError("homemenu_config elements must be positive integer menu IDs or valid string identifiers")
            result.append(item)
        else:
            raise ValueError("homemenu_config elements must be positive integer menu IDs or valid string identifiers")
    return result
