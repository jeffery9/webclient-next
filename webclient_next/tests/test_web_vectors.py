"""Offline vector replay for the webclient declaration gate and menu adapter.

Vectors load the real ``web_action_gate.py`` and ``web_menu_pure.py``; no
decision logic is duplicated. No Odoo runtime is required.
"""
import importlib.util
import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_module(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / "models" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


gate = load_module("web_action_gate_under_test", "web_action_gate.py")
menu = load_module("web_menu_pure_under_test", "web_menu_pure.py")

CHECKS = []
MENU_CHECKS = []


def check(label, actual, expected):
    CHECKS.append(label)
    if actual != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {actual!r}")


def run():
    # check_tag (client_actions.rs ClientActionDecl::new).
    check("tag ok", gate.check_tag("webclient_next.pivot"), None)
    check("tag addon digit start", gate.check_tag("1web.pivot"), None)  # addon segment allows digits
    check("tag no dot", gate.check_tag("pivot"), "shape")
    check("tag upper name", gate.check_tag("web.Pivot"), "shape")
    check("tag digit name start", gate.check_tag("web.1pivot"), "shape")
    check("tag empty name", gate.check_tag("web."), "shape")
    check("tag empty addon", gate.check_tag(".pivot"), "shape")
    check("tag two dots", gate.check_tag("web.a.b"), "shape")
    check("tag dash", gate.check_tag("web-a.pivot"), "shape")
    check("tag non str", gate.check_tag(42), "shape")
    check("tag 64 bytes", gate.check_tag("a" * 62 + ".b"), None)
    check("tag 65 bytes", gate.check_tag("a" * 63 + ".b"), "size")

    # check_registry (registry_of + check_portal_tags).
    decls = lambda *tags: [{"tag": t, "label": t, "portal": False} for t in tags]
    check("registry empty", gate.check_registry([], "webclient_next"), None)
    check("registry ok", gate.check_registry(decls("webclient_next.a", "webclient_next.b"), "webclient_next"), None)
    check("registry duplicate", gate.check_registry(decls("webclient_next.a", "webclient_next.a"), "webclient_next"), "duplicate")
    check("registry namespace", gate.check_registry(decls("other.a"), "webclient_next"), "namespace")
    check("registry bad tag", gate.check_registry(decls("webclient_next.BAD"), "webclient_next"), "shape")
    check("label empty", gate.check_label(""), "label")
    check("label blank", gate.check_label("   "), "label")
    check("label non str", gate.check_label(None), "label")
    check("label ok", gate.check_label("Board"), None)
    check("registry missing label", gate.check_registry([{"tag": "webclient_next.a", "portal": False}], "webclient_next"), "label")
    portals = [{"tag": f"webclient_next.p{i}", "label": f"P{i}", "portal": True} for i in range(32)]
    check("registry portal 32 ok", gate.check_registry(portals, "webclient_next"), None)
    check("registry portal 33 over", gate.check_registry(portals + [{"tag": "webclient_next.px", "label": "Px", "portal": True}], "webclient_next"), "portal_limit")
    # Portal is a flag: a name ending in "portal" is still just a normal tag.
    check("registry name portal is not flag", gate.check_registry(decls(*[f"webclient_next.portal{i}" for i in range(33)]), "webclient_next"), None)
    check("unknown message", gate.unknown("other.x"), "Client action tag 'other.x' is not declared by an installed addon.")
    long_tag = "a" * 80 + ".b"
    check("unknown truncated", gate.unknown(long_tag), "Client action tag '%s' is not declared by an installed addon." % long_tag[:64])
    mixed = [
        {"tag": "webclient_next.zeta", "label": "Zeta", "portal": True},
        {"tag": "webclient_next.board", "label": "Board", "portal": False},
        {"tag": "webclient_next.alpha", "label": "Alpha", "portal": True},
    ]
    check("portal tags sorted", gate.portal_tags(mixed), ["webclient_next.alpha", "webclient_next.zeta"])
    check("portal tags empty", gate.portal_tags([]), [])


def mcheck(label, actual, expected):
    MENU_CHECKS.append(label)
    if actual != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {actual!r}")


def mthrows(label, fn, fragment):
    MENU_CHECKS.append(label)
    try:
        fn()
    except ValueError as error:
        if fragment not in str(error):
            raise AssertionError(f"{label}: expected error containing {fragment!r}, got {error}")
        return
    raise AssertionError(f"{label}: expected ValueError containing {fragment!r}")


def run_menu():
    # Action model mapping and Odoo action references.
    mcheck("kind window", menu.action_kind("ir.actions.act_window"), "window")
    mcheck("kind client", menu.action_kind("ir.actions.client"), "client")
    mcheck("kind report unsupported", menu.action_kind("ir.actions.report"), None)
    mcheck("kind empty", menu.action_kind(False), None)
    mcheck("kind non str", menu.action_kind(42), None)
    mcheck("ref none", menu.parse_action_ref(None), None)
    mcheck("ref false", menu.parse_action_ref(False), None)
    mcheck("ref empty", menu.parse_action_ref(""), None)
    mcheck("ref window", menu.parse_action_ref("ir.actions.act_window,42"), ("ir.actions.act_window", 42))
    mcheck("ref client", menu.parse_action_ref("ir.actions.client,7"), ("ir.actions.client", 7))
    mthrows("ref missing comma", lambda: menu.parse_action_ref("ir.actions.act_window"), "Malformed menu action reference.")
    mthrows("ref empty id", lambda: menu.parse_action_ref("ir.actions.act_window,"), "Malformed menu action reference.")
    mthrows("ref non digit", lambda: menu.parse_action_ref("ir.actions.client,7x"), "Malformed menu action reference.")
    mthrows("ref zero", lambda: menu.parse_action_ref("ir.actions.client,0"), "outside the supported range")
    mthrows("ref huge", lambda: menu.parse_action_ref("ir.actions.client," + "9" * 30), "outside the supported range")
    mthrows("ref too long", lambda: menu.parse_action_ref("a" * 260 + ",1"), "256-byte limit")
    mthrows("ref non str", lambda: menu.parse_action_ref(7), "Malformed menu action reference.")

    # Odoo load_menus dict -> WebClient Next wire MenuTree.
    load = {
        "root": {"id": False, "name": "root", "children": [10, 20, 30, 40]},
        10: {"id": 10, "name": "Sales", "children": [11, 12], "action_model": False, "action_id": False,
             "web_icon": "sale,static/description/icon.png", "xmlid": "sale.sale_menu_root"},
        11: {"id": 11, "name": "Orders", "children": [], "action_model": "ir.actions.act_window", "action_id": 501,
             "web_icon": False, "xmlid": "sale.sale_order_menu"},
        12: {"id": 12, "name": "Reporting", "children": [], "action_model": False, "action_id": False,
             "web_icon": False, "xmlid": "sale.report_menu"},
        20: {"id": 20, "name": "Settings", "children": [21], "action_model": False, "action_id": False,
             "web_icon": "lucide:settings", "xmlid": "base.menu_settings"},
        21: {"id": 21, "name": "Client screen", "children": [], "action_model": "ir.actions.client", "action_id": 601,
             "web_icon": None, "xmlid": False},
        30: {"id": 30, "name": "Empty", "children": [], "action_model": False, "action_id": False,
             "web_icon": False, "xmlid": ""},
        40: {"id": 40, "name": "Stock", "children": [41], "action_model": False, "action_id": False,
             "web_icon": False, "xmlid": "stock.menu_stock_root"},
        41: {"id": 41, "name": "Pickings", "children": [], "action_model": "ir.actions.act_window", "action_id": 701,
             "web_icon": False, "xmlid": "stock.menu_picking"},
    }
    modules = {10: "sale", 11: "sale", 20: "base", 21: None, 30: None}
    tree = menu.menu_tree(load, modules, "7")
    mcheck("tree wire major", tree["wire_major"], 1)
    mcheck("tree registry", tree["registry_version"], "7")
    mcheck("tree roots pruned order", tree["roots"], [10, 20, 40])
    mcheck("tree nodes sorted", [node["id"] for node in tree["nodes"]], [10, 11, 20, 21, 40, 41])
    by_id = {node["id"]: node for node in tree["nodes"]}
    mcheck("tree node keys", sorted(by_id[10]), ["action_id", "action_kind", "children", "icon", "id", "label", "module", "parent_id", "xmlid"])
    mcheck("tree folder", by_id[10], {
        "id": 10, "parent_id": None, "children": [11], "label": "Sales",
        "icon": "sale,static/description/icon.png", "action_id": None, "action_kind": None, "module": "sale",
        "xmlid": "sale.sale_menu_root",
    })
    mcheck("tree window leaf", by_id[11], {
        "id": 11, "parent_id": 10, "children": [], "label": "Orders",
        "icon": None, "action_id": 501, "action_kind": "window", "module": "sale",
        "xmlid": "sale.sale_order_menu",
    })
    mcheck("tree client leaf", by_id[21], {
        "id": 21, "parent_id": 20, "children": [], "label": "Client screen",
        "icon": None, "action_id": 601, "action_kind": "client", "module": None,
        "xmlid": None,
    })
    mcheck("tree xmlid value", by_id[11]["xmlid"], "sale.sale_order_menu")
    mcheck("tree xmlid empty normalized", by_id[21]["xmlid"], None)
    mcheck("tree xmlid module fallback", by_id[41]["module"], "stock")
    mcheck("tree empty branch pruned", 12 in by_id or 30 in by_id, False)
    mcheck("tree json round trip", json.loads(json.dumps(tree)), tree)

    # Provenance precedence: the supplied oldest-module mapping wins over xmlid.
    mapped = menu.menu_tree(load, {41: None}, "8")
    mcheck("tree modules win", {node["id"]: node["module"] for node in mapped["nodes"]}[41], None)
    mcheck("tree no modules uses xmlid", {node["id"]: node["module"] for node in menu.menu_tree(load, None, "8")["nodes"]}[41], "stock")
    mcheck("tree modules str keys", {node["id"]: node["module"] for node in menu.menu_tree(load, {"41": "stock"}, "8")["nodes"]}[41], "stock")
    mcheck("tree json str keys", menu.menu_tree(json.loads(json.dumps(load)), {"41": "stock"}, "8")["roots"], [10, 20, 40])

    # Unsupported action models lose their action; branches without actions prune.
    unsupported = {
        "root": {"children": [1, 2]},
        1: {"id": 1, "name": "Report", "children": [], "action_model": "ir.actions.report", "action_id": 9},
        2: {"id": 2, "name": "Folder", "children": [3]},
        3: {"id": 3, "name": "URL", "children": [], "action_model": "ir.actions.act_url", "action_id": 10},
    }
    mcheck("tree unsupported pruned", menu.menu_tree(unsupported, {}, "1"), {
        "wire_major": 1, "registry_version": "1", "roots": [], "nodes": [],
    })
    action_ref = {
        "root": {"children": [5, 6]},
        5: {"id": 5, "name": "Server", "children": [], "action": "ir.actions.server,12"},
        6: {"id": 6, "name": "Window ref", "children": [7]},
        7: {"id": 7, "name": "Orders", "children": [], "action": "ir.actions.act_window,15"},
    }
    ref_tree = menu.menu_tree(action_ref, None, "2")
    mcheck("tree action ref parsed", [(n["id"], n["action_id"], n["action_kind"]) for n in ref_tree["nodes"]], [(6, None, None), (7, 15, "window")])
    mcheck("tree action ref folder", ref_tree["roots"], [6])
    mcheck("tree action ref server pruned", [n["id"] for n in ref_tree["nodes"]], [6, 7])
    orphan = menu.menu_tree({"root": {"children": []}, 5: {"id": 5, "name": "Orphan", "children": [], "action": "ir.actions.client,3"}}, None, "2")
    mcheck("tree unreachable dropped", orphan, {"wire_major": 1, "registry_version": "2", "roots": [], "nodes": []})
    missing = {
        "root": {"children": [1]},
        1: {"id": 1, "name": "Detached", "children": [2]},
        2: {"id": 2, "name": "Leaf", "children": [], "action_model": "ir.actions.act_window", "action_id": None},
    }
    mcheck("tree missing action id cleared", menu.menu_tree(missing, None, "3")["nodes"], [])

    mthrows("tree missing root", lambda: menu.menu_tree({1: {"id": 1, "name": "X", "children": []}}, None, "1"), "Menu root is missing.")
    mthrows("tree missing registry", lambda: menu.menu_tree(load, None, ""), "Menu registry version is missing.")
    mthrows("tree bad record", lambda: menu.menu_tree({"root": {"children": [1]}, 1: "x"}, None, "1"), "Invalid menu tree.")
    mthrows("tree bad key", lambda: menu.menu_tree({"root": {"children": []}, "x": {}}, None, "1"), "Invalid menu identity.")
    mthrows("tree declared mismatch", lambda: menu.menu_tree({"root": {"children": []}, 1: {"id": 2, "name": "X"}}, None, "1"), "Invalid menu identity.")
    mthrows("tree dangling child", lambda: menu.menu_tree({"root": {"children": [1]}, 1: {"id": 1, "name": "X", "children": [2]}}, None, "1"), "Invalid menu tree.")
    cycle = {"root": {"children": [1]}, 1: {"id": 1, "name": "A", "children": [2]}, 2: {"id": 2, "name": "B", "children": [1]}}
    mthrows("tree cycle", lambda: menu.menu_tree(cycle, None, "1"), "Invalid menu tree.")
    shared = {"root": {"children": [1, 2]}, 1: {"id": 1, "name": "A", "children": [3]}, 2: {"id": 2, "name": "B", "children": [3]}, 3: {"id": 3, "name": "C", "children": []}}
    mthrows("tree shared child", lambda: menu.menu_tree(shared, None, "1"), "Invalid menu tree.")
    deep = {"root": {"children": [1]}}
    for index in range(1, 34):
        deep[index] = {"id": index, "name": f"N{index}", "children": [index + 1] if index < 33 else [],
                       "action_model": "ir.actions.act_window" if index == 33 else False, "action_id": 1 if index == 33 else False}
    mthrows("tree depth limit", lambda: menu.menu_tree(deep, None, "1"), "32-level limit")
    mthrows("tree node limit", lambda: menu.menu_tree({"root": {"children": []}, **{index: {"id": index, "name": "N"} for index in range(1, 4098)}}, None, "1"), "4096-node limit")
    mthrows("tree bad label", lambda: menu.menu_tree({"root": {"children": [1]}, 1: {"id": 1, "name": 42, "children": [], "action_model": "ir.actions.client", "action_id": 1}}, None, "1"), "Invalid menu label.")
    mthrows("tree bad icon", lambda: menu.menu_tree({"root": {"children": [1]}, 1: {"id": 1, "name": "X", "children": [], "web_icon": 5, "action_model": "ir.actions.client", "action_id": 1}}, None, "1"), "Invalid menu icon reference.")
    mthrows("tree bad action id", lambda: menu.menu_tree({"root": {"children": [1]}, 1: {"id": 1, "name": "X", "children": [], "action_model": "ir.actions.client", "action_id": -1}}, None, "1"), "Invalid menu action.")
    mthrows("tree bad module", lambda: menu.menu_tree({"root": {"children": [1]}, 1: {"id": 1, "name": "M", "children": [], "action_model": "ir.actions.client", "action_id": 1}}, {1: 4}, "1"), "Invalid menu module.")
    mthrows("tree long module", lambda: menu.menu_tree({"root": {"children": [1]}, 1: {"id": 1, "name": "M", "children": [], "action_model": "ir.actions.client", "action_id": 1}}, {1: "m" * 4097}, "1"), "4096-byte limit")
    mthrows("tree bad xmlid", lambda: menu.menu_tree({"root": {"children": [1]}, 1: {"id": 1, "name": "X", "children": [], "xmlid": 5, "action_model": "ir.actions.client", "action_id": 1}}, None, "1"), "Invalid menu xmlid.")
    mthrows("tree long xmlid", lambda: menu.menu_tree({"root": {"children": [1]}, 1: {"id": 1, "name": "X", "children": [], "xmlid": "x" * 513, "action_model": "ir.actions.client", "action_id": 1}}, None, "1"), "512-byte limit")

    # res.users.settings homemenu_config validation.
    mcheck("homemenu false", menu.parse_homemenu_config(False), None)
    mcheck("homemenu none", menu.parse_homemenu_config(None), None)
    mcheck("homemenu ids", menu.parse_homemenu_config("[10, 20, 30]"), [10, 20, 30])
    mcheck("homemenu symbols", menu.parse_homemenu_config('["base.menu_root", "mail.menu_root"]'), ["base.menu_root", "mail.menu_root"])
    mcheck("homemenu empty list", menu.parse_homemenu_config("[]"), [])
    mthrows("homemenu bad json", lambda: menu.parse_homemenu_config("[10, 20,"), "Invalid JSON in homemenu_config")
    mthrows("homemenu not array", lambda: menu.parse_homemenu_config('{"app": 10}'), "JSON array")
    mthrows("homemenu scalar", lambda: menu.parse_homemenu_config("10"), "JSON array")
    mthrows("homemenu zero", lambda: menu.parse_homemenu_config("[0]"), "positive integer")
    mthrows("homemenu negative", lambda: menu.parse_homemenu_config("[-5]"), "positive integer")
    mthrows("homemenu bool", lambda: menu.parse_homemenu_config("[true]"), "positive integer")
    mthrows("homemenu float", lambda: menu.parse_homemenu_config("[1.5]"), "positive integer")
    mthrows("homemenu empty symbol", lambda: menu.parse_homemenu_config('[""]'), "positive integer")
    mthrows("homemenu long symbol", lambda: menu.parse_homemenu_config('["' + "x" * 129 + '"]'), "positive integer")
    mthrows("homemenu non str", lambda: menu.parse_homemenu_config(12), "string or False")
    mthrows("homemenu over bytes", lambda: menu.parse_homemenu_config("[" + ",".join(["1"] * 2100) + "]"), "4096-byte limit")
    mthrows("homemenu over apps", lambda: menu.parse_homemenu_config("[" + ",".join(["1"] * 257) + "]"), "256-app limit")



ACTION_CHECKS = []


def acheck(label, actual, expected):
    ACTION_CHECKS.append(label)
    if actual != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {actual!r}")


def athrows(label, fn, fragment):
    ACTION_CHECKS.append(label)
    try:
        fn()
    except ValueError as error:
        if fragment not in str(error):
            raise AssertionError(f"{label}: expected error containing {fragment!r}, got {error}")
        return
    raise AssertionError(f"{label}: expected ValueError containing {fragment!r}")


def run_action():
    window = {
        "type": "ir.actions.act_window", "id": 501, "name": "Orders",
        "res_model": "sale.order", "res_id": False,
        "views": [[False, "list"], [12, "form"]], "view_mode": "list,form",
        "domain": "[('state','=','draft')]", "context": "{}", "target": "current",
        "limit": 80, "xml_id": "sale.action_orders", "path": "orders",
        "irrelevant": {"nested": [1, 2]},
    }
    # Bounded projection of Odoo's readable action fields.
    out = gate.action_descriptor(window, "reg-1")
    acheck("action wire major", out["wire_major"], 1)
    acheck("action registry version", out["registry_version"], "reg-1")
    acheck("action result type", out["result"]["type"], "ir.actions.act_window")
    acheck("action result id", out["result"]["id"], 501)
    acheck("action result name", out["result"]["name"], "Orders")
    acheck("action result model", out["result"]["res_model"], "sale.order")
    acheck("action result views", out["result"]["views"], [[None, "list"], [12, "form"]])
    acheck("action result view mode", out["result"]["view_mode"], "list,form")
    acheck("action result target", out["result"]["target"], "current")
    acheck("action result limit", out["result"]["limit"], 80)
    acheck("action result xmlid", out["result"]["xml_id"], "sale.action_orders")
    acheck("action result path", out["result"]["path"], "orders")
    acheck("action result context", out["result"]["context"], "{}")
    acheck("action result domain", out["result"]["domain"], "[('state','=','draft')]")
    acheck("action projection drops false", "res_id" in out["result"], False)
    acheck("action projection drops unknown", "irrelevant" in out["result"], False)
    acheck("action envelope keys", sorted(out), ["registry_version", "result", "wire_major"])
    acheck("action window minimal", gate.action_descriptor({"type": "ir.actions.act_window", "res_model": "sale.order"}, "1")["result"], {"type": "ir.actions.act_window", "res_model": "sale.order"})
    acheck("action literal context", gate.action_descriptor({**window, "context": {"search_default_my": True, "active_ids": [1, 2]}}, "1")["result"]["context"], {"search_default_my": True, "active_ids": [1, 2]})
    acheck("action literal domain", gate.action_descriptor({**window, "domain": [["state", "=", "draft"]]}, "1")["result"]["domain"], [["state", "=", "draft"]])
    acheck("action tuple views", gate.action_descriptor({**window, "views": ((False, "kanban"),)}, "1")["result"]["views"], [[None, "kanban"]])
    acheck("action qweb view", gate.action_descriptor({**window, "views": [[91, "qweb"]]}, "1")["result"]["views"], [[91, "qweb"]])
    acheck("action qweb view mode", gate.action_descriptor({**window, "views": [[91, "qweb"]], "view_mode": "qweb"}, "1")["result"]["view_mode"], "qweb")
    acheck("action fullscreen target", gate.action_descriptor({**window, "target": "fullscreen"}, "1")["result"]["target"], "fullscreen")
    acheck("action dialog target", gate.action_descriptor({**window, "target": "dialog"}, "1")["result"]["target"], "dialog")
    acheck("action search view", gate.action_descriptor({**window, "search_view_id": 9}, "1")["result"]["search_view_id"], 9)
    acheck("action filter flag", gate.action_descriptor({**window, "filter": True}, "1")["result"]["filter"], True)
    acheck("action close report flag", gate.action_descriptor({**window, "close_on_report_download": True}, "1")["result"]["close_on_report_download"], True)
    acheck("action types constant", len(gate.ODOO_ACTION_TYPES), 6)
    acheck("action fields constant", sorted(gate.ACTION_FIELDS), sorted(gate.ODOO_ACTION_TYPES))
    # Client, url, report, server and close descriptors.
    acheck("action client", gate.action_descriptor({"type": "ir.actions.client", "id": 3, "tag": "webclient_next.form", "params": {"x": 1}, "target": "main"}, "1")["result"], {"type": "ir.actions.client", "id": 3, "tag": "webclient_next.form", "params": {"x": 1}, "target": "main"})
    acheck("action client res model", gate.action_descriptor({"type": "ir.actions.client", "tag": "webclient_next.app", "res_model": "sale.order"}, "1")["result"]["res_model"], "sale.order")
    acheck("action url", gate.action_descriptor({"type": "ir.actions.act_url", "id": 5, "url": "https://example.org/x", "target": "self"}, "1")["result"], {"type": "ir.actions.act_url", "id": 5, "url": "https://example.org/x", "target": "self"})
    acheck("action url relative", gate.action_descriptor({"type": "ir.actions.act_url", "url": "/web"}, "1")["result"]["url"], "/web")
    acheck("action report", gate.action_descriptor({"type": "ir.actions.report", "id": 9, "report_name": "sale.report_saleorder", "report_type": "qweb-pdf", "model": "sale.order", "report_file": "sale.report"}, "1")["result"]["report_type"], "qweb-pdf")
    acheck("action server", gate.action_descriptor({"type": "ir.actions.server", "id": 12, "name": "Reorder", "code": "x = 1"}, "1")["result"], {"type": "ir.actions.server", "id": 12, "name": "Reorder"})
    acheck("action close", gate.action_descriptor({"type": "ir.actions.act_window_close", "infos": {"special": True}}, "1")["result"], {"type": "ir.actions.act_window_close", "infos": {"special": True}})
    acheck("action close effect", gate.action_descriptor({"type": "ir.actions.act_window_close", "effect": {"message": "Done"}}, "1")["result"]["effect"], {"message": "Done"})
    # Refusals stay ValueError with bounded messages, no Odoo runtime needed.
    athrows("action unknown type", lambda: gate.action_descriptor({"type": "ir.actions.unknown"}, "1"), "Unsupported Odoo action type")
    athrows("action non dict", lambda: gate.action_descriptor([], "1"), "Invalid Odoo action response")
    athrows("action too many fields", lambda: gate.action_descriptor({**window, **{f"k{i}": 1 for i in range(64)}}, "1"), "too many members")
    athrows("action bad registry version", lambda: gate.action_descriptor(window, ""), "Invalid action registry version")
    athrows("action long registry version", lambda: gate.action_descriptor(window, "x" * 129), "Invalid action registry version")
    athrows("action bad id", lambda: gate.action_descriptor({**window, "id": 0}, "1"), "Invalid Odoo action id")
    athrows("action bool id", lambda: gate.action_descriptor({**window, "id": True}, "1"), "Invalid Odoo action id")
    athrows("action bad model", lambda: gate.action_descriptor({**window, "res_model": "Sale.Order"}, "1"), "Invalid Odoo action model")
    athrows("action bad views", lambda: gate.action_descriptor({**window, "views": "list"}, "1"), "Invalid Odoo action views")
    athrows("action bad view pair", lambda: gate.action_descriptor({**window, "views": [["list"]]}, "1"), "Invalid Odoo action view pair")
    athrows("action bad view type", lambda: gate.action_descriptor({**window, "views": [[False, "sheet"]]}, "1"), "Unsupported Odoo action view type")
    athrows("action too many views", lambda: gate.action_descriptor({**window, "views": [[False, "form"]] * 17}, "1"), "Invalid Odoo action views")
    athrows("action bad view mode", lambda: gate.action_descriptor({**window, "view_mode": "tree,form"}, "1"), "Invalid Odoo action view mode")
    athrows("action bad target", lambda: gate.action_descriptor({**window, "target": "popup"}, "1"), "Unsupported Odoo action target")
    athrows("action bad xmlid", lambda: gate.action_descriptor({**window, "xml_id": "sale"}, "1"), "Invalid Odoo action xmlid")
    athrows("action bad path", lambda: gate.action_descriptor({**window, "path": "Orders"}, "1"), "Invalid Odoo action path")
    athrows("action bad tag", lambda: gate.action_descriptor({"type": "ir.actions.client", "tag": "web.Form"}, "1"), "Invalid Odoo action tag")
    athrows("action bad client target", lambda: gate.action_descriptor({"type": "ir.actions.client", "tag": "web.form", "target": "dialog"}, "1"), "Unsupported Odoo action target")
    athrows("action unsafe url", lambda: gate.action_descriptor({"type": "ir.actions.act_url", "url": "javascript:alert(1)"}, "1"), "Invalid Odoo action url")
    athrows("action bad url target", lambda: gate.action_descriptor({"type": "ir.actions.act_url", "url": "/web", "target": "current"}, "1"), "Unsupported Odoo action target")
    athrows("action bad report name", lambda: gate.action_descriptor({"type": "ir.actions.report", "report_name": "a b", "report_type": "qweb-pdf"}, "1"), "Invalid Odoo action report name")
    athrows("action bad report type", lambda: gate.action_descriptor({"type": "ir.actions.report", "report_name": "a.b", "report_type": "QWEB PDF"}, "1"), "Invalid Odoo action report type")
    athrows("action deep literal", lambda: gate.action_descriptor({**window, "context": {"a": {"b": {"c": {"d": {"e": {"f": {"g": 1}}}}}}}}, "1"), "deeply nested")
    athrows("action long literal string", lambda: gate.action_descriptor({**window, "context": {"a": "x" * 8193}}, "1"), "string is too long")
    athrows("action too large", lambda: gate.action_descriptor({**window, "name": "x" * 33000}, "1"), "too long")
    # app_load_web_action request admission.
    acheck("request id", gate.parse_action_request({"action_id": 501}), ("id", 501))
    acheck("request numeric string", gate.parse_action_request({"action_id": "501", "wire_major": 1}), ("id", 501))
    acheck("request context", gate.parse_action_request({"action_id": 7, "wire_major": 1, "context": {"lang": "en_US"}}), ("id", 7))
    acheck("request xmlid", gate.parse_action_request({"xmlid": "sale.action_orders"}), ("xmlid", "sale.action_orders"))
    athrows("request non dict", lambda: gate.parse_action_request(None), "Malformed action request")
    athrows("request unknown member", lambda: gate.parse_action_request({"action_id": 1, "extra": 1}), "Unknown action request member")
    athrows("request bad wire", lambda: gate.parse_action_request({"action_id": 1, "wire_major": 2}), "Unsupported action wire version")
    athrows("request both", lambda: gate.parse_action_request({"action_id": 1, "xmlid": "a.b"}), "Malformed action request")
    athrows("request neither", lambda: gate.parse_action_request({}), "Malformed action request")
    athrows("request zero", lambda: gate.parse_action_request({"action_id": 0}), "outside the supported range")
    athrows("request bool", lambda: gate.parse_action_request({"action_id": True}), "outside the supported range")
    athrows("request huge", lambda: gate.parse_action_request({"action_id": 2 ** 63}), "outside the supported range")
    athrows("request bad numeric", lambda: gate.parse_action_request({"action_id": "50x"}), "outside the supported range")
    athrows("request bad xmlid", lambda: gate.parse_action_request({"xmlid": "sale"}), "Malformed action xmlid")
    athrows("request long xmlid", lambda: gate.parse_action_request({"xmlid": "sale." + "x" * 129}), "Malformed action xmlid")



# =========================================================================================
# Replacement-shell bootstrap wire (web_bootstrap_pure.py)
# =========================================================================================
boot = load_module("web_bootstrap_pure_under_test", "web_bootstrap_pure.py")

BOOTSTRAP_CHECKS = []


def bcheck(label, actual, expected):
    BOOTSTRAP_CHECKS.append(label)
    if actual != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {actual!r}")


def bthrows(label, fn, fragment):
    BOOTSTRAP_CHECKS.append(label)
    try:
        fn()
    except ValueError as error:
        if fragment not in str(error):
            raise AssertionError(f"{label}: expected error containing {fragment!r}, got {error}")
    else:
        raise AssertionError(f"{label}: expected ValueError containing {fragment!r}")


COMPANIES = [
    {"id": 1, "name": "Main", "parent_id": None},
    {"id": 2, "name": "Branch", "parent_id": 1},
]
LOCALE = {
    "lang": "en_US", "tz": "UTC", "direction": "ltr",
    "date_format": "%m/%d/%Y", "time_format": "%H:%M:%S",
    "decimal_point": ".", "thousands_sep": ",", "grouping": "[3,0]",
}


def bp(**kw):
    args = {
        "registry_version": "reg-1", "asset_version": "asset-1",
        "uid": 2, "name": "User", "internal": True,
        "companies": COMPANIES, "current_company_id": 1,
        "allowed_company_ids": [1, 2], "active_company_ids": [1],
        "locale": LOCALE, "csrf": "token",
    }
    args.update(kw)
    return boot.bootstrap_payload(**args)


def run_bootstrap():
    internal = bp()
    bcheck("wire major", internal["wire_major"], 1)
    bcheck("registry version", internal["registry_version"], "reg-1")
    bcheck("asset version", internal["asset_version"], "asset-1")
    bcheck("identity", internal["identity"], {"uid": 2, "name": "User", "internal": True})
    bcheck("companies", internal["companies"], COMPANIES)
    bcheck("current company", internal["current_company_id"], 1)
    bcheck("allowed companies", internal["allowed_company_ids"], [1, 2])
    bcheck("active companies", internal["active_company_ids"], [1])
    bcheck("locale grouping", internal["locale"]["grouping"], [3, 0])
    bcheck("locale direction", internal["locale"]["direction"], "ltr")
    bcheck("csrf logout", internal["csrf"], {"logout": "token"})
    bcheck("no portal actions", "portal_actions" in internal, False)
    bcheck("no thread policy", "thread_reconnect_ms" in internal, False)
    bcheck("thread policy", bp(thread_reconnect_ms=(500, 2000))["thread_reconnect_ms"], [500, 2000])
    bthrows("thread policy bool", lambda: bp(thread_reconnect_ms=(True, 2000)), "thread reconnect")
    bthrows("thread policy reversed", lambda: bp(thread_reconnect_ms=(2000, 500)), "thread reconnect")
    bthrows("thread policy length", lambda: bp(thread_reconnect_ms=(500,)), "thread reconnect")
    bthrows("thread policy zero", lambda: bp(thread_reconnect_ms=(0, 2000)), "thread reconnect")
    actions = [{"id": 7, "name": "Home", "tag": "webclient_next.app"}]
    portal = bp(internal=False, portal_actions=actions)
    bcheck("portal identity", portal["identity"]["internal"], False)
    bcheck("portal actions", portal["portal_actions"], actions)
    bthrows("internal with portal actions", lambda: bp(portal_actions=actions), "cannot carry portal actions")
    bthrows("portal without actions", lambda: bp(internal=False), "Invalid portal actions")
    bthrows("portal duplicate action", lambda: bp(internal=False, portal_actions=actions + actions), "Duplicate portal action")
    bthrows("portal bad action tag", lambda: bp(internal=False, portal_actions=[{"id": 7, "name": "Home", "tag": "x" * 65}]), "portal action tag")
    bthrows("internal bool", lambda: bp(internal=1), "Invalid bootstrap identity")
    bthrows("registry version empty", lambda: bp(registry_version=""), "registry version")
    bthrows("asset version long", lambda: bp(asset_version="x" * 129), "asset version")
    bthrows("uid zero", lambda: bp(uid=0), "user id")
    bthrows("uid bool", lambda: bp(uid=True), "user id")
    bthrows("name blank", lambda: bp(name="   "), "user name")
    bthrows("no companies", lambda: bp(companies=[]), "companies")
    bthrows("duplicate companies", lambda: bp(companies=COMPANIES + COMPANIES), "Duplicate company id")
    bcheck("parent false is null", bp(companies=[{"id": 1, "name": "Main", "parent_id": False}, {"id": 2, "name": "Branch", "parent_id": 1}])["companies"][0]["parent_id"], None)
    bthrows("current outside companies", lambda: bp(current_company_id=9), "Invalid company context")
    bthrows("current outside allowed", lambda: bp(allowed_company_ids=[2], active_company_ids=[2]), "Invalid company context")
    bthrows("current outside active", lambda: bp(active_company_ids=[2], allowed_company_ids=[1, 2]), "Invalid company context")
    bthrows("active outside allowed", lambda: bp(active_company_ids=[1, 3], allowed_company_ids=[1, 2]), "Invalid company context")
    bthrows("duplicate allowed", lambda: bp(allowed_company_ids=[1, 1]), "Duplicate allowed companies")
    bthrows("locale missing", lambda: bp(locale={}), "locale lang")
    bthrows("locale direction", lambda: bp(locale={**LOCALE, "direction": "auto"}), "locale direction")
    bthrows("locale separator type", lambda: bp(locale={**LOCALE, "decimal_point": None}), "decimal_point")
    bcheck("locale blank separator", bp(locale={**LOCALE, "decimal_point": " ", "thousands_sep": ""})["locale"]["decimal_point"], " ")
    bthrows("csrf token long", lambda: bp(csrf="x" * 513), "session token")

    # parse_grouping accepts both Odoo selection strings and plain int lists.
    bcheck("grouping selection", boot.parse_grouping("[3,2,0]"), [3, 2, 0])
    bcheck("grouping empty string", boot.parse_grouping("[]"), [])
    bcheck("grouping spaced string", boot.parse_grouping("[3, 0]"), [3, 0])
    bcheck("grouping list", boot.parse_grouping((3, 0)), [3, 0])
    bthrows("grouping no brackets", lambda: boot.parse_grouping("3,0"), "grouping")
    bthrows("grouping word", lambda: boot.parse_grouping("[3,x]"), "grouping")
    bthrows("grouping negative", lambda: boot.parse_grouping("[-3]"), "grouping")
    bthrows("grouping bool item", lambda: boot.parse_grouping([True]), "grouping")
    bthrows("grouping huge", lambda: boot.parse_grouping([1001]), "grouping")
    bthrows("grouping too many", lambda: boot.parse_grouping([1] * 9), "grouping")
    bthrows("grouping long string", lambda: boot.parse_grouping("[" + "1," * 40 + "1]"), "grouping")

    # company_ids: truncation, de-duplication, current membership, parent pruning.
    rows, current, allowed, active = boot.company_ids(COMPANIES, [2, 2, 99, True], 9)
    bcheck("company ids current fallback", current, 1)
    bcheck("company ids allowed", allowed, [1, 2])
    bcheck("company ids active", active, [1, 2])
    bcheck("company ids parent kept", rows[1]["parent_id"], 1)
    bcheck("company ids active given", boot.company_ids(COMPANIES, [2], 2)[3], [2])
    bcheck("company ids prune parent", boot.company_ids([{"id": 5, "name": "Leaf", "parent_id": 99}], [], 5)[0][0]["parent_id"], None)
    many = [{"id": i, "name": "C%d" % i, "parent_id": None} for i in range(1, 65)]
    bcheck("company ids cap", len(boot.company_ids(many, [], 1)[2]), 64)
    bthrows("company ids over cap", lambda: boot.company_ids(many + [{"id": 99, "name": "X", "parent_id": None}], [], 1), "companies")
    bthrows("company ids no rows", lambda: boot.company_ids([], [], 1), "companies")

    # Login payload and redirect admission.
    bcheck("login minimal", boot.login_payload("csrf", "/web"), {"csrf": "csrf", "redirect": "/web", "error": None})
    full = boot.login_payload("csrf", "/odoo/action-1?cids=1", "Wrong login/password", "Provider", True)
    bcheck("login error", full["error"], "Wrong login/password")
    bcheck("login external label", full["external_label"], "Provider")
    bcheck("login link policy", full["can_link_external"], True)
    bthrows("login unsafe redirect", lambda: boot.login_payload("csrf", "//evil.test"), "sign-in redirect")
    bthrows("login bad csrf", lambda: boot.login_payload("", "/web"), "CSRF token")
    bthrows("login policy without label", lambda: boot.login_payload("csrf", "/web", can_link_external=True), "external sign-in policy")
    bcheck("redirect local", boot.safe_redirect("/odoo/action-1?debug=1"), "/odoo/action-1?debug=1")
    bcheck("redirect network path", boot.safe_redirect("//evil.test/x"), None)
    bcheck("redirect absolute", boot.safe_redirect("https://evil.test/x"), None)
    bcheck("redirect relative", boot.safe_redirect("app"), None)
    bcheck("redirect backslash", boot.safe_redirect("/web\\x"), None)
    bcheck("redirect newline", boot.safe_redirect("/web\nx"), None)
    bcheck("redirect dot segment", boot.safe_redirect("/web/../web"), None)
    bcheck("redirect too long", boot.safe_redirect("/x" * 1100), None)
    bcheck("redirect non str", boot.safe_redirect(None), None)
    bcheck("shell path none", boot.shell_path(None), True)
    bcheck("shell path action", boot.shell_path("action-7"), True)
    bcheck("shell path query", boot.shell_path("action-7?cids=1"), True)
    bcheck("shell path dot", boot.shell_path("../web"), False)
    bcheck("shell path double slash", boot.shell_path("a//b"), False)
    bcheck("shell path control", boot.shell_path("a\x00b"), False)
    bcheck("shell path too long", boot.shell_path("x" * 2050), False)
    bcheck("shell path non str", boot.shell_path(7), False)

    # Complete replacement: native webclient route/header contracts.
    bcheck("native webclient routes", boot.NATIVE_WEBCLIENT_ROUTES,
           ("/web", "/odoo", "/odoo/<path:subpath>", "/scoped_app/<path:subpath>",
            "/web/login", "/web/login_successful"))
    bcheck("native webclient methods", boot.NATIVE_WEBCLIENT_METHODS,
           ("web_client", "web_login", "login_successful_external_user"))
    bcheck("replacement coverage complete",
           boot.replacement_route_coverage(list(boot.NATIVE_WEBCLIENT_METHODS)), [])
    bcheck("replacement coverage missing", boot.replacement_route_coverage(["web_client"]),
           ["web_login", "login_successful_external_user"])
    bcheck("replacement coverage hostile", boot.replacement_route_coverage(None),
           list(boot.NATIVE_WEBCLIENT_METHODS))
    bcheck("shell headers", boot.shell_headers(),
           {"X-Frame-Options": "DENY", "Cache-Control": "no-store"})
    copied = boot.shell_headers()
    copied["X-Frame-Options"] = "SAMEORIGIN"
    bcheck("shell headers are a copy", boot.shell_headers()["X-Frame-Options"], "DENY")

    # Encoding: compact/sorted, scriptsafe escapes, bounded bytes.
    encoded = boot.encode_payload(internal)
    bcheck("encode compact", ", " in encoded, False)
    bcheck("encode sorted", encoded.index('"asset_version"') < encoded.index('"wire_major"'), True)
    bcheck("encode round trip", json.loads(encoded), internal)
    bcheck("encode escapes", boot.encode_payload({"a": "<x>&\u2028"}), '{"a":"\\u003cx\\u003e\\u0026\\u2028"}')
    bthrows("encode too large", lambda: boot.encode_payload({"a": "x" * 70000}), "too large")
    bthrows("encode non serializable", lambda: boot.encode_payload({"a": object()}), "not serializable")



def run_client_result():
    # Portal actionResult wire: request admission and bounded client projection.
    acheck("client request id", gate.parse_client_action_request({"ids": [7], "wire_major": 1}), 7)
    acheck("client request context", gate.parse_client_action_request({"ids": [3], "context": {"lang": "en_US"}}), 3)
    athrows("client request non dict", lambda: gate.parse_client_action_request(None), "Malformed client action request")
    athrows("client request unknown", lambda: gate.parse_client_action_request({"ids": [7], "extra": 1}), "Malformed client action request")
    athrows("client request wire", lambda: gate.parse_client_action_request({"ids": [7], "wire_major": 2}), "Unsupported action wire version")
    athrows("client request no ids", lambda: gate.parse_client_action_request({"wire_major": 1}), "Malformed client action request")
    athrows("client request two ids", lambda: gate.parse_client_action_request({"ids": [7, 8]}), "Malformed client action request")
    athrows("client request zero", lambda: gate.parse_client_action_request({"ids": [0]}), "Invalid Odoo action id")
    athrows("client request bool", lambda: gate.parse_client_action_request({"ids": [True]}), "Invalid Odoo action id")
    row = {"name": "Home", "tag": "webclient_next.app", "params": {"x": 1, "nested": [True, None]}}
    out = gate.client_action_result(row, 7)
    acheck("client result wire", out["wire_major"], 1)
    acheck("client result kind", out["result"]["kind"], "client")
    acheck("client result id", out["result"]["id"], 7)
    acheck("client result name", out["result"]["name"], "Home")
    acheck("client result tag", out["result"]["tag"], "webclient_next.app")
    acheck("client result params", out["result"]["params"], {"x": 1, "nested": [True, None]})
    acheck("client result empty params", gate.client_action_result({"name": "Home", "tag": "webclient_next.app"}, 7)["result"]["params"], {})
    acheck("client result false params", gate.client_action_result({**row, "params": False}, 7)["result"]["params"], {})
    athrows("client result non dict", lambda: gate.client_action_result([], 7), "Invalid client action response")
    athrows("client result blank name", lambda: gate.client_action_result({**row, "name": "  "}, 7), "Invalid client action name")
    athrows("client result bad tag", lambda: gate.client_action_result({**row, "tag": "web.App"}, 7), "Invalid client action tag")
    athrows("client result long tag", lambda: gate.client_action_result({**row, "tag": "a" * 65 + ".b"}, 7), "too long")
    athrows("client result params type", lambda: gate.client_action_result({**row, "params": [1]}, 7), "Invalid client action params")
    athrows("client result deep params", lambda: gate.client_action_result({**row, "params": {"a": {"b": {"c": {"d": {"e": {"f": {"g": 1}}}}}}}}, 7), "deeply nested")
    athrows("client result long literal", lambda: gate.client_action_result({**row, "params": {"a": "x" * 8193}}, 7), "string is too long")
    athrows("client result bad id", lambda: gate.client_action_result(row, 0), "Invalid Odoo action id")
    athrows("client result bool id", lambda: gate.client_action_result(row, True), "Invalid Odoo action id")



# =========================================================================================
# Replacement-shell wiring contract (static replay, no Odoo runtime)
# =========================================================================================
SHELL_CHECKS = []


def scheck(label, actual, expected):
    SHELL_CHECKS.append(label)
    if actual != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {actual!r}")


def read(relative):
    return (ROOT / relative).read_text(encoding="utf-8")


def run_shell():
    xml = read("views/webclient_bootstrap.xml")
    shell = read("controllers/home.py")
    session = read("controllers/session.py")
    entry = read("static/src/js/web_start.js")
    app = read("static/src/js/web_app.js")
    pure = read("static/src/js/web_client_pure.js")
    manifest = read("__manifest__.py")
    # The view layer was split by type into web_view_*.js modules, with
    # web_views.js kept as the ownViewInfo container. Assertions that check
    # "views provides capability X" now read the combined view surface.
    view_files = [
        "static/src/js/web_view_base.js",
        "static/src/js/web_view_pivot.js",
        "static/src/js/web_view_graph.js",
        "static/src/js/web_view_gantt.js",
        "static/src/js/web_view_calendar.js",
        "static/src/js/web_view_kanban.js",
        "static/src/js/web_view_misc.js",
        "static/src/js/web_view_list.js",
        "static/src/js/web_views.js",
    ]
    views = "\n".join(read(f) for f in view_files)
    kernel = read("static/src/js/web_field_kernel.js")
    widget = read("static/src/js/web_view_widget.js")
    layout = read("static/src/js/web_view_layout.js")
    # The shared field-control kernel, arch view-widget set and form layout
    # blocks were extracted from web_view_form.js. Vector assertions that check
    # "form provides capability X" now read the combined form + kernel + widget
    # + layout surface, preserving their original intent.
    form = read("static/src/js/web_view_form.js") + "\n" + kernel + "\n" + widget + "\n" + layout
    app_xml = read("static/src/xml/web_app.xml")
    views_xml = read("static/src/xml/web_views.xml")
    widgets_xml = read("static/src/xml/web_widgets.xml")
    fields_xml = read("static/src/xml/web_fields.xml")
    layout_xml = read("static/src/xml/web_view_layout.xml")
    # Content assertions below check that a template/mark exists in the view
    # layer as a whole; after the fields/layout split that layer spans three
    # files. Ownership assertions use the individual files to keep the split
    # boundaries verifiable.
    views_xml_all = views_xml + fields_xml + layout_xml
    # web_form.xml was split in two passes: the 11 ViewWidget series went to
    # web_widgets.xml; the remaining 75 templates were then split by JS host:
    # kernel field controls -> web_fields.xml (28), layout blocks ->
    # web_view_layout.xml (26), form/view controllers -> web_views.xml (21).
    # Assert ownership is disjoint and the manifest registers every file.
    view_widget_names = (
        "ViewWidget", "ViewWidgetFallback", "ViewWidgetRibbon",
        "ViewWidgetDocumentationLink", "ViewWidgetNotificationAlert",
        "ViewWidgetWeekDays", "ViewWidgetSignature", "ViewWidgetAttachDocument",
        "ViewWidgetResConfigEdition", "ViewWidgetResConfigDevTool",
        "ViewWidgetResConfigInviteUsers",
    )
    field_control_names = (
        "ScalarControl", "HtmlControl", "CodeControl", "Many2OneControl",
        "FieldShell", "WidgetHost", "ArchiveFilter", "BinaryControl",
    )
    layout_block_names = (
        "FormLayout", "SettingsLayout", "ChatterSlot", "AppBlock",
        "LayoutBlock", "NotebookBlock", "DisplayWidget",
    )
    view_controller_names = (
        "FormView", "RecordFormToolbar", "RecordFormAlerts", "RecordField",
        "One2ManyControl", "X2ManyRow", "X2ManyLineDialog", "ListView",
        "PivotView", "GraphView", "KanbanView", "CalendarView",
    )
    scheck("widgets xml owns view widget series", all(
        f't-name="webclient_next.{name}"' in widgets_xml for name in view_widget_names
    ), True)
    scheck("fields xml owns field controls", all(
        f't-name="webclient_next.{name}"' in fields_xml for name in field_control_names
    ), True)
    scheck("layout xml owns layout blocks", all(
        f't-name="webclient_next.{name}"' in layout_xml for name in layout_block_names
    ), True)
    scheck("views xml owns form and view controllers", all(
        f't-name="webclient_next.{name}"' in views_xml for name in view_controller_names
    ), True)
    # Every concrete view component in OWN_VIEW_COMPONENTS follows the naming
    # convention of a `View` suffix. RecordForm -> FormView and
    # RecordListView -> ListView removed the last `Record`-prefixed / non-
    # conforming entries; parse the table so a future non-conforming entry
    # (or a missing rename) fails here.
    own_map = re.search(r"const OWN_VIEW_COMPONENTS = Object\.freeze\(\{(.*?)\}\);",
                        read("static/src/js/web_views.js"), re.S)
    own_members = re.findall(r":\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*,", own_map.group(1)) if own_map else []
    non_view_suffix = [m for m in own_members if not m.endswith("View")]
    scheck("view components all use View suffix", non_view_suffix, [])
    # The `View` suffix check alone cannot catch RecordListView -> ListView
    # reverting to RecordListView (both end in `View`), so forbid the removed
    # `Record`-prefixed names explicitly.
    record_prefixed = [m for m in own_members if m.startswith("Record")]
    scheck("view components have no Record prefix", record_prefixed, [])
    scheck("view component table has all own views", len(own_members), 12)
    scheck("view widget series absent from view xml set", all(
        f't-name="webclient_next.{name}"' not in views_xml_all for name in view_widget_names
    ), True)
    scheck("field controls absent from views and layout xml", all(
        f't-name="webclient_next.{name}"' not in views_xml and f't-name="webclient_next.{name}"' not in layout_xml
        for name in field_control_names
    ), True)
    scheck("layout blocks absent from views and fields xml", all(
        f't-name="webclient_next.{name}"' not in views_xml and f't-name="webclient_next.{name}"' not in fields_xml
        for name in layout_block_names
    ), True)
    scheck("form and field templates absent from widgets xml", all(
        mark not in widgets_xml for mark in (
            't-name="webclient_next.FormView"',
            't-name="webclient_next.ScalarControl"',
            't-name="webclient_next.ChatterSlot"',
        )
    ), True)
    scheck("fields xml manifest asset", '"webclient_next/static/src/xml/web_fields.xml"' in manifest, True)
    scheck("view layout xml manifest asset", '"webclient_next/static/src/xml/web_view_layout.xml"' in manifest, True)
    scheck("widgets xml manifest asset", '"webclient_next/static/src/xml/web_widgets.xml"' in manifest, True)
    scheck("old form xml asset removed", '"webclient_next/static/src/xml/web_form.xml"' not in manifest, True)
    extensions = read("static/src/js/web_extensions_pure.js")
    replacement = read("static/src/js/web_replacement_pure.js")
    scheck("shell template id", 'id="webclient_shell"' in xml, True)
    scheck("shell layout", 't-call="web.layout"' in xml, True)
    scheck("shell mount point", 'id="app-root"' in xml, True)
    scheck("shell login script", 'id="app-login"' in xml, True)
    scheck("shell bootstrap script", 'id="app-bootstrap"' in xml, True)
    scheck("shell exclusive scripts", 't-if="shell_login"' in xml and 't-else=""' in xml, True)
    scheck("shell product name", 'name="application-name"' in xml, True)
    scheck("shell theme attribute", "'data-theme': color_scheme" in xml, True)
    scheck("shell session script", 'odoo.__session_info__' in xml, True)
    scheck("shell js assets", xml.count('t-call-assets="webclient_next.assets_web"'), 2)
    scheck("shell js assets only", 't-css="false"' in xml, True)
    scheck("shell css assets only", 't-js="false"' in xml, True)
    scheck("shell no odoo bundle", 't-call-assets="web.assets_web"' in xml, False)
    scheck("controller extends home", "class Home(web_home.Home):" in shell, True)
    scheck("controller swaps template", "response.template = SHELL_TEMPLATE" in shell, True)
    scheck("controller uses pure wire", "web_bootstrap_pure as wire" in shell, True)
    for name in ("web_client", "web_login", "login_successful_external_user"):
        scheck("controller route override " + name, ("@route()\n    def " + name) in shell, True)
    scheck("controller native default redirect", 'DEFAULT_REDIRECT = "/web"' in shell, True)
    scheck("controller no replacement prefix", '"/app' not in shell and '"/app' not in session, True)
    scheck("controller portal branch", "portal=True" in shell, True)
    scheck("controller no spa aliases", "app_shell" not in shell and "app_login" not in shell, True)
    scheck("logout uses native endpoint", '"/web/session/logout"' in app_xml and "class Session(web_session.Session):" in session, True)
    scheck("boot entry", 'import { boot } from "./web_app.js";' in entry, True)
    scheck("boot entry waits", "whenReady()" in entry and "boot(document)" in entry, True)
    scheck("boot entry no odoo webclient", "startWebClient" in entry, False)
    scheck("anonymous pages keep localization only",
           'from "@web/core/l10n/localization_plugin"' in app
           and "plugins: [LocalizationPlugin]" in app
           and app.count(", ANONYMOUS_PLUGINS)") == 4, True)
    scheck("root props nested for createRoot",
           "mountComponent(component, host, { props, ...config })" in app
           and app.count("mountPage(") == 6, True)
    scheck("public components named hosts",
           "admitPublicComponents(categoryEntries(this.PublicComponents), APP_PUBLIC_COMPONENTS)" in app
           and 'categoryEntries(categoryFor("public_components")),\n        LOGIN_PUBLIC_COMPONENTS' in app
           and "async function mountLoginPublicComponents" in app
           and "void mountLoginPublicComponents(" in app
           and all(mark in app_xml for mark in (
               'class="oe_login_form"', 'id="login" name="login"',
               'id="password" name="password"', 'class="form-label" for="login"',
               'class="login-public-components"', 't-foreach="this.publicComponents()"',
           )), True)
    scheck("manifest bundle", '"webclient_next.assets_web": [' in manifest, True)
    scheck("manifest bundle includes backend", '("include", "web.assets_backend")' in manifest, True)
    scheck("manifest custom bundle", '"webclient_next.assets_custom": []' in manifest, True)
    scheck("manifest custom included", '("include", "webclient_next.assets_custom")' in manifest, True)
    scheck(
        "manifest custom in shell bundle",
        manifest.index('"webclient_next.assets_web": [')
        < manifest.index('("include", "webclient_next.assets_custom")')
        < manifest.index('"web.assets_backend": ['),
        True,
    )
    scheck(
        "manifest custom after backend",
        manifest.index('("include", "web.assets_backend")')
        < manifest.index('("include", "webclient_next.assets_custom")'),
        True,
    )
    scheck(
        "manifest custom before boot",
        manifest.index('("include", "webclient_next.assets_custom")')
        < manifest.index('"webclient_next/static/src/js/web_start.js"'),
        True,
    )
    scheck("shell no separate custom bundle", 't-call-assets="webclient_next.assets_custom"' in xml, False)
    scheck("manifest boot entry", '"webclient_next/static/src/js/web_start.js"' in manifest, True)
    scheck("manifest shell template", '"views/webclient_bootstrap.xml"' in manifest, True)
    scheck("native registry hook", 'from "@web/core/registry_hook"' in app, True)
    scheck("native main components host", 'useRegistry(registry.category("main_components"))' in app, True)
    scheck("native systray host", 'useRegistry(registry.category("systray"))' in app, True)
    scheck("native user menu host", 'useRegistry(registry.category("user_menuitems"))' in app, True)
    scheck("native client action host", "nativeActionScreen(this.actionRegistry, plan.tag)" in app, True)
    scheck("native ready event", 'WEB_CLIENT_READY' in app, True)
    scheck("native admission pure", "export function admitNativeSystray" in pure and "export function nativeActionScreen" in pure, True)
    # Odoo-style client action / view extension interfaces (v5.275).
    scheck("extension pure asset", '"webclient_next/static/src/js/web_extensions_pure.js"' in manifest, True)
    scheck(
        "extension pure asset order",
        manifest.index('"webclient_next/static/src/js/web_client_pure.js"')
        < manifest.index('"webclient_next/static/src/js/web_extensions_pure.js"')
        < manifest.index('"webclient_next/static/src/js/web_session.js"'),
        True,
    )
    scheck("extension pure has no framework imports", '"@odoo/' in extensions or '"@web/' in extensions, False)
    for name in (
        "clientActionContract", "admitActionHandlers", "admitReportHandlers", "viewSubType",
        "admitViewDescriptor", "fieldRegistryKeys", "admitFieldComponent", "admitViewWidget",
        "admitViewExtensions", "admitComponentOverrides", "mergeComponentTable",
    ):
        scheck("extension pure export " + name, f"export function {name}" in extensions, True)
    scheck(
        "extension pure offline replay",
        "extension interface pure vector replay" in read("tests/test_web_extensions_pure.mjs"),
        True,
    )
    scheck("app imports extension pure", 'from "./web_extensions_pure.js"' in app, True)
    scheck("app override registry", 'useRegistry(registry.category("webclient_next.component_overrides"))' in app, True)
    scheck("app view extension registry", 'useRegistry(registry.category("webclient_next.view_extensions"))' in app, True)
    scheck("app action handler registry", 'registry.category("action_handlers")' in app, True)
    scheck(
        "app report handlers",
        'registry.category("ir.actions.report handlers")' in app
        and "admitReportHandlers(entries)" in app and "this.reportHandlerEntries()" in app,
        True,
    )
    scheck(
        "app action handler front load",
        "async executeOdooAction(action, depth = 0) {\n        const handlers = this.actionHandlerEntries(action);" in app,
        True,
    )
    scheck("app client action contract", "clientActionContract(entry, this.props.action, Component)" in app, True)
    scheck("app view extension admission", "admitViewExtensions(this.ViewExtensions.entries" in app and "viewScope() {" in app, True)
    scheck("app merged component table", "mergeComponentTable(clientComponents, this.Overrides.entries)" in app, True)
    scheck("app view extension slots class", "export class ViewExtensionSlots" in app, True)
    scheck("app view extension template", 't-name="webclient_next.ViewExtensionSlots"' in app_xml, True)
    scheck(
        "app view extension mount",
        't-component="this.components.ViewExtensionSlots" t-props="this.viewExtensionProps()"' in app_xml,
        True,
    )
    scheck("views imports extension pure", 'from "./web_extensions_pure.js"' in views, True)
    scheck("views override host", 'useRegistry(registry.category("webclient_next.component_overrides"))' in views, True)
    scheck("views merged component table", "mergeComponentTable(viewComponents, this.Overrides.entries)" in views, True)
    scheck("views native view descriptor", 'registry.category("views")' in views and "admitViewDescriptor(descriptor)" in views, True)
    scheck(
        "views js_class priority",
        "viewSubType(this.viewArchAttrs(), { jsClass: this.props.jsClass, type: this.props.type || this.viewType() })" in views
        and "return viewJsClass(this.viewMeta?.view?.rootAttrs, { jsClass: this.props.jsClass }) || \"\";" in views
        and "get jsClass()" in views,
        True,
    )
    scheck("views native field lookup", 'admitFieldComponent(registry.category("fields"), keys)' in views, True)
    scheck("views native widget lookup", 'admitViewWidget(registry.category("view_widgets"), name)' in views, True)
    scheck("form imports extension pure", 'from "./web_extensions_pure.js"' in form, True)
    scheck("form override host", 'useRegistry(registry.category("webclient_next.component_overrides"))' in form, True)
    scheck("form merged component table", "mergeComponentTable(formComponents, this.Overrides.entries)" in form, True)
    scheck("form native field component", 'admitFieldEntry(registry.category("fields"), keys)' in form, True)
    scheck(
        "form native control host",
        't-if="this.nativeComponent" t-component="this.nativeComponent" t-props="this.nativeProps()"' in views_xml_all,
        True,
    )
    # Complete replacement of the native web client boot chain (v5.276).
    scheck("replacement pure asset", '"webclient_next/static/src/js/web_replacement_pure.js"' in manifest, True)
    scheck(
        "replacement pure asset order",
        manifest.index('"webclient_next/static/src/js/web_extensions_pure.js"')
        < manifest.index('"webclient_next/static/src/js/web_replacement_pure.js"')
        < manifest.index('"webclient_next/static/src/js/web_session.js"'),
        True,
    )
    scheck("replacement pure has no framework imports", '"@odoo/' in replacement or '"@web/' in replacement, False)
    scheck("replacement pure contract",
           "NATIVE_CLIENT_ENTRYPOINTS" in replacement and "admitShellBundle" in replacement
           and "bootGlobals" in replacement and "bootBodyClasses" in replacement, True)
    scheck("boot entry installs globals",
           "odoo.info = globals.info" in entry and "odoo.isReady = globals.isReady" in entry
           and "Object.assign(odoo, readyGlobals())" in entry, True)
    scheck("boot entry start.js parity",
           'from "@web/session"' in entry and "rpc.setCache(" in entry
           and 'document.createElement("meta")' in entry and "bootBodyClasses(" in entry
           and entry.index("await boot(document)") < entry.index("bootBodyClasses("), True)
    scheck("manifest no native boot assets",
           '"web/static/src/main.js"' in manifest or '"web/static/src/start.js"' in manifest, False)
    scheck("shell no native bootstrap",
           't-call-assets="web.assets_web"' in xml or "web.webclient_bootstrap" in xml, False)
    scheck("controller header parity", "wire.shell_headers()" in shell, True)
    scheck("native orm shape for home action",
           'await this.rpc.call("res.users", "web_read", [[this.boot.userId]], {' in app
           and "specification: { action_id: {} }" in app, True)
    scheck("native service worker registration", '"/web/service-worker.js"' in app and '{ scope: "/odoo"' in app, True)
    covered = [name for name in boot.NATIVE_WEBCLIENT_METHODS if ("@route()\n    def " + name) in shell]
    scheck("replacement route coverage", boot.replacement_route_coverage(covered), [])
    # Extension-contract specification and its consumers (K01-K21).
    # The former doc/odoo-webclient-extension-spec.md was folded into
    # runtime-spec §11 (grading/contracts/acceptance/gates) and native-spec §13.1
    # (full-module extension inventory); the old path no longer exists.
    spec = read("doc/odoo-webclient-runtime-spec.md")
    inventory = read("doc/odoo-webclient-native-spec.md")
    scheck("extension spec sections",
           all(f"### 11.{n} " in spec for n in range(1, 10)), True)
    scheck("extension spec levels",
           all(level in spec for level in ("L1", "L2", "L3")), True)
    scheck("extension spec modules",
           "account" in inventory and "mail" in inventory, True)
    scheck("extension inventory sections",
           all(f"#### 13.1.{n} " in inventory for n in range(1, 6)), True)
    scheck("extension contract table", "export const EXTENSION_CONTRACTS" in extensions, True)
    for name in (
        "contractById", "contractsForCategory", "contractsByLevel", "admitActionManagerUpdate",
        "standardFieldProps", "fieldExtractProps", "lazyViewBundle", "shellStyleBundles",
        "admitErrorHandlers", "runErrorHandlers", "admitErrorDialogs", "errorDialogFor",
        "admitShareTargetItems", "admitGroupConfigItems", "admitKanbanExamples",
        "admitSampleServer", "admitLazyComponents", "admitPublicComponents",
        "admitFormatters", "formatWithFormatter", "viewDescriptorProps", "admitBusEvents",
        "admitClearUncommittedCallbacks", "clientActionFromState",
    ):
        scheck("extension contract export " + name, f"export function {name}" in extensions, True)
    scheck("extension contract K22-K39", all(f'"K{n}"' in extensions for n in range(22, 40)), True)
    scheck("extension contract decisions",
           all(f'{{ id: "K{n}", category:' in extensions for n in (32, 33, 34, 36)), True)
    scheck("full-module app hosts", all(mark in app for mark in (
        "this.ErrorHandlers = categoryFor", "this.ErrorDialogs = categoryFor",
        "this.ShareTargetItems = categoryFor", "this.GroupConfigItems = categoryFor",
        "this.Formatters = categoryFor", "this.PublicComponents = categoryFor",
        "admitBusEvents(", "clientActionFromState(this.actionRegistry, state)",
        "admitErrorHandlers(categoryEntries(this.ErrorHandlers))",
        "admitFormatters(categoryEntries(this.Formatters))",
        "if (this.handleError(error)) return;", "errorDialog() {", "dismissError() {",
        "shareItemProps(item) {", "runGroupItem(item) {", "noticeText() {",
    )) and all(mark in app_xml for mark in (
        'data-client-surfaces=""', 't-component="this.errorDialog()"',
        't-foreach="this.shareTargetItems()"', 't-foreach="this.groupConfigItems()"',
        't-foreach="this.publicComponents()"', 't-out="this.noticeText()"',
    )), True)
    scheck("full-module view hosts", all(mark in views for mark in (
        "admitKanbanExamples(", "admitSampleServer(", "admitLazyComponents(",
        "viewDescriptorProps(viewProps, this.nativeViewDescriptor(), config)",
        "async loadSample()",
    )) and all(mark in views_xml_all for mark in (
        't-foreach="this.kanbanExamples()"', 't-on-click="() => this.loadSample()"',
    )), True)
    scheck("app clear uncommitted host", all(mark in app for mark in (
        "async clearUncommittedChanges() {", "runClearUncommittedCallbacks(pending)",
        "if (!(await this.clearUncommittedChanges())) return undefined;",
    )), True)
    scheck("app client action url host", all(mark in app for mark in (
        "clientActionStateUrl(state = {}, action = null) {", "clientActionStateUrlPure(path",
        "clientAction: { ...urlState.params, action: urlState.key }",
        "if (restored && await this.runOdooAction(restored",
    )), True)
    scheck("app own address restore host", all(mark in app for mark in (
        "await this.actionService.loadState()", "this.state.nativeAction = null",
        "if (pending) void Promise.resolve().then(pending)",
    )) and "export function nativeActionAddress" in read("static/src/js/web_pure.js"), True)
    scheck("app formatter hosts", "formattedText(value) {" in app and "errorText() {" in app
           and 't-out="this.errorText()"' in app_xml, True)
    scheck("views controller contract host", all(mark in views for mark in (
        "viewControllerContract as boundedViewControllerContract", "viewControllerContract() {",
        "controllerConfigScope() {", "viewControllerHostProps() {",
        "export class ViewControllerHost extends Component {",
    )), True)
    scheck("views controller mount",
           't-if="this.controller" t-component="this.controller" t-props="this.controllerProps()"' in views_xml_all
           and views_xml.count('t-component="this.components.ViewControllerHost" t-props="this.viewControllerHostProps()"') == 10
           and "ViewControllerHost," in views, True)
    scheck("extension host exports", all(f"export {kind} {name}" in extensions for kind, name in (
        ("const", "STANDARD_VIEW_PROPS"), ("function", "viewArchInfo"),
        ("function", "standardViewProps"), ("function", "controllerConfig"),
        ("function", "viewControllerContract"), ("async function", "runClearUncommittedCallbacks"),
        ("function", "clientActionStateUrl"),
    )), True)
    scheck("extension host levels",
           '"K32", category: "view props chain", level: "L1"' in extensions
           and '"K36", category: "client action URL roundtrip", level: "L2"' in extensions, True)
    # L0/L1: the replacement owns the action manager, the action stack and the
    # controller container. Native webclient drivers may not drive the UI.
    manager = read("static/src/js/web_action_container.js")
    manager_pure = read("static/src/js/web_action_container_pure.js")
    # The action service module and class were renamed manager -> container.
    # The suffix `ActionManager` survives only in `admitActionManagerUpdate`
    # (native ACTION_MANAGER:UPDATE contract), never as a class or file name.
    scheck("action container rename",
           "export class ActionContainer {" in manager
           and "return new ActionContainer(env, deps);" in manager
           and 'constructor?.name !== "ActionContainer"' in manager
           and "export class ActionManager" not in manager
           and "web_action_manager" not in manifest
           and "web_action_manager" not in app
           and "web_action_manager" not in entry, True)
    scheck("action manager assets",
           '"webclient_next/static/src/js/web_action_container.js"' in manifest
           and '"webclient_next/static/src/js/web_action_container_pure.js"' in manifest, True)
    scheck("action manager boot registration",
           'import { disableNativeWebclient, publishDisableEvidence } from "./web_action_container.js";' in entry
           and 'import { AppActionContainer } from "./web_action_container.js";' in app, True)
    scheck("action manager replacement channel",
           'services.items()' in manager
           and 'services.delete(plugin)' in manager
           and 'plugin?.name === "ActionPlugin"' in manager
           and 'registry.category("services").add("action", actionService, { force: true })' in manager
           and 'dependencies: ["notification", "orm"]' in manager
           and "export function pruneUnstartableServices()" in manager
           and "odoo.__WCN_PRUNED_SERVICES__" in manager, True)
    # Hard-disable boundary: no validation of webclient_next is meaningful while
    # Odoo's own webclient can still boot, own the routes or mount a container.
    replacement = read("static/src/js/web_replacement_pure.js")
    scheck("native webclient disabled assets",
           all(f"export const {name}" in replacement for name in (
               "NATIVE_WEBCLIENT_DISABLED_ASSETS", "NATIVE_WEBCLIENT_DRIVER_KEYS",
           )) and all(f"export function {name}" in replacement for name in (
               "nativeWebclientDisabled", "admitDisabledAssets",
           )), True)
    scheck("native webclient asset trees removed",
           all(f'("remove", "{tree}")' in manifest for tree in (
               "web/static/src/webclient/**/*", "web/static/src/views/**/*",
               "web/static/src/search/**/*",
           )), True)
    # Surviving SCSS keeps consuming variables, a mixin and one @extend target
    # from the three removed trees. Restore that closed contract with an own
    # file injected before any consumer instead of reintroducing native assets.
    bridge = read("static/src/scss/variables.scss")
    scheck("scss contract injected before consumers",
           '("after", "web/static/src/scss/secondary_variables.scss",' in manifest
           and '"webclient_next/static/src/scss/variables.scss"' in manifest
           and manifest.index('("after", "web/static/src/scss/secondary_variables.scss",')
           < manifest.index('("include", "webclient_next.assets_custom")'), True)
    scheck("scss contract closed set",
           all(f"${name}:" in bridge for name in (
               "o-control-panel-background-color", "o-control-panel-border-bottom",
               "o-sheet-vpadding",
               "o-navbar-height", "o-navbar-background", "o-kanban-inside-hgutter",
               "o-kanban-inside-vgutter", "o-kanban-record-margin",
               "o-kanban-group-padding", "o-kanban-dashboard-hpadding",
               "o-kanban-dashboard-vpadding",
               "o-kanban-dashboard-dropdown-complex-gap", "o-kanban-background",
               "ms-font-family", "oi-font-family", "oi-fw-ratio", "icon-sizes",
           )) and "@mixin material-icon-base" in bridge, True)
    scheck("scss kanban filter mixin",
           all(mark in bridge for mark in (
               "@mixin o-kanban-css-filter($class, $accent-color)",
               "&.o_kanban_group_show_#{$class}",
               "order: 1;", "order: 2;", "order: 3;",
           )), True)
    scheck("scss extension target",
           all(mark in bridge for mark in (
               ".o_field_statusbar {", "display: flex;", "align-items: center;",
           )), True)
    scheck("replacement sources import no removed trees",
           all(mark not in source for source in (
               entry, app, manager, views, form, read("static/src/js/web_search.js"),
           ) for mark in ('from "@web/webclient/', 'from "@web/views/', 'from "@web/search/')), True)
    scheck("own view container",
           "export function ownViewInfo(" in views
           and "export class ListView" in views
           and "ownViewInfo(controller, this.viewProps(controller))" in manager
           and 'from "./web_views.js"' in manager
           and 't-name="webclient_next.ListView"' in views_xml_all, True)
    scheck("own prop schemas",
           "export function ownActionServiceProps(t)" in extensions
           and "export function ownWidgetProps(t)" in extensions
           and "...ownActionServiceProps(t)" in views
           and "...ownWidgetProps(t)" in form, True)
    scheck("field kernel is a standalone module",
           "/** @odoo-module **/" in kernel
           and "export class Registry" in kernel
           and "export const fieldWidgets" in kernel
           and "export class FieldWidgetComponent" in kernel
           and "export class WidgetHost" in kernel
           and "export function makeRecordRpc" in kernel, True)
    scheck("views depend on kernel for shared infrastructure",
           'from "./web_field_kernel.js"' in views
           and "resolveFieldWidgetFor" in views
           and "makeRecordRpc" in views, True)
    scheck("form re-exports kernel for compatibility",
           'from "./web_field_kernel.js"' in read("static/src/js/web_view_form.js")
           and "export {" in read("static/src/js/web_view_form.js"), True)
    scheck("kernel registered before consumers in manifest",
           manifest.index("web_field_kernel.js") < manifest.index("web_views.js")
           and manifest.index("web_field_kernel.js") < manifest.index("web_view_form.js"), True)
    scheck("view layer split by type into modules",
           all('/** @odoo-module **/' in read(f) for f in view_files[:-1])
           and "export class AppView" in read("static/src/js/web_view_base.js")
           and "export class PivotView" in read("static/src/js/web_view_pivot.js")
           and "export class GraphView" in read("static/src/js/web_view_graph.js")
           and "export class GanttView" in read("static/src/js/web_view_gantt.js")
           and "export class CalendarView" in read("static/src/js/web_view_calendar.js")
           and "export class KanbanView" in read("static/src/js/web_view_kanban.js")
           and "export class ListView" in read("static/src/js/web_view_list.js"), True)
    scheck("view modules depend on base not on aggregate",
           all('from "./web_view_base.js"' in read(f) for f in (
               "static/src/js/web_view_pivot.js", "static/src/js/web_view_graph.js",
               "static/src/js/web_view_gantt.js", "static/src/js/web_view_calendar.js",
               "static/src/js/web_view_kanban.js", "static/src/js/web_view_misc.js",
               "static/src/js/web_view_list.js"))
           and all('from "./web_views.js"' not in read(f) for f in view_files[:-1]), True)
    scheck("aggregate keeps ownViewInfo and re-exports views",
           "export function ownViewInfo" in read("static/src/js/web_views.js")
           and "OWN_VIEW_COMPONENTS" in read("static/src/js/web_views.js")
           and 'export {' in read("static/src/js/web_views.js"), True)
    scheck("view modules registered before aggregate in manifest",
           manifest.index("web_view_base.js") < manifest.index("web_views.js")
           and manifest.index("web_view_list.js") < manifest.index("web_views.js"), True)
    scheck("arch view widgets extracted into web_view_widget.js",
           "/** @odoo-module **/" in widget
           and "export class ViewWidget extends Component {" in widget
           and "const VIEW_WIDGET_BUILTINS = Object.freeze({" in widget
           and "export const viewWidgetComponents = Object.freeze({" in widget
           and "this.components = viewWidgetComponents;" in widget
           and "this.components = formComponents;" not in widget, True)
    scheck("form re-exports view widgets and registers them in formComponents",
           'from "./web_view_widget.js"' in read("static/src/js/web_view_form.js")
           and "ViewWidgetResConfigInviteUsers," in read("static/src/js/web_view_form.js")
           and "ViewWidget," in read("static/src/js/web_view_form.js"), True)
    scheck("base depends on widget module directly, not through form",
           'import { ViewWidget } from "./web_view_widget.js";' in read("static/src/js/web_view_base.js")
           and 'import { formComponents } from "./web_view_form.js";' in read("static/src/js/web_view_base.js"), True)
    scheck("widget module has no dependency on form or base (no cycle)",
           'from "./web_view_form.js"' not in widget
           and 'from "./web_view_base.js"' not in widget
           and 'from "./web_views.js"' not in widget, True)
    scheck("widget module registered before form and base in manifest",
           manifest.index("web_view_widget.js") < manifest.index("web_view_form.js")
           and manifest.index("web_view_widget.js") < manifest.index("web_view_base.js"), True)
    scheck("form layout blocks extracted into web_view_layout.js",
           "/** @odoo-module **/" in layout
           and "export class LayoutBlock extends LayoutBlockComponent {" in layout
           and "export class FormLayout extends Component {" in layout
           and "export class SettingsLayout extends LayoutChildren" in layout
           and "case \"field\": return \"RecordField\";" in layout
           and "export class FormView extends Component {" not in layout, True)
    scheck("layout module has no dependency on form or widget or base (leaf)",
           'from "./web_view_form.js"' not in layout
           and 'from "./web_view_widget.js"' not in layout
           and 'from "./web_view_base.js"' not in layout
           and 'from "./web_views.js"' not in layout, True)
    scheck("form re-exports layout blocks for compatibility",
           'from "./web_view_layout.js"' in read("static/src/js/web_view_form.js")
           and "FormLayout," in read("static/src/js/web_view_form.js")
           and "LayoutBlock," in read("static/src/js/web_view_form.js"), True)
    scheck("layout module registered before form in manifest",
           manifest.index("web_view_layout.js") < manifest.index("web_view_form.js"), True)
    scheck("bounded native systray admission",
           "export const NATIVE_SERVICE_DEPENDENT_SYSTRAY" in pure
           and "availableServices" in pure
           and "new Set(Object.keys(this.env.services || {}))" in app
           and "admitNativeSystray(this.SystrayItems.entries, this.env, NATIVE_REGISTRY_LIMIT, available)" in app, True)
    scheck("hard disable switch",
           'import { disableNativeWebclient, publishDisableEvidence } from "./web_action_container.js";' in entry
           and "disableNativeWebclient();" in entry
           and "export function disableNativeWebclient()" in manager
           and "installOwnRouter();" in manager, True)
    scheck("own route interceptor",
           all(mark in manager for mark in (
               "nativeRouterTarget(", 'browser.addEventListener("click"',
               'browser.addEventListener("popstate"', "event.preventDefault()",
               "manager.loadState()", "ownRouterInstalled",
           )), True)
    scheck("disable evidence published",
           "publishDisableEvidence();" in entry
           and entry.index("await boot(document)") < entry.index("publishDisableEvidence();")
           and "export function nativeWebclientEvidence()" in manager
           and "nativeWebclientDisabled(evidence)" in manager
           and 'odoo.__WCN_NATIVE_DISABLED__' in manager, True)
    scheck("action manager native wrappers",
           all(mark in manager for mark in (
               'from "@web/core/browser/browser"', 'from "@web/core/network/rpc"',
               'from "@web/core/registry"', 'from "@web/core/services"',
               'from "./web_views.js"', 'rpc("/web/action/load"', 'rpc("/web/action/run"',
           )), True)
    scheck("action manager own stack",
           all(mark in manager for mark in (
               "this.stack = []", "_push(controller", "_pop()", "_writeAddress(",
               "async loadState(", "async switchView(", "async doAction(", "containerInfo(",
               "viewProps(controller", "wcnActionStack",
           )), True)
    scheck("action manager pure contract",
           all(f"export function {name}" in manager_pure for name in (
               "viewTypeFor", "admitController", "controllerForAction", "pushController",
               "popController", "currentController", "breadcrumbsFor", "controllerState",
               "admitControllerState", "admitActionStackState", "actionServiceContract",
               "driverMarkers",
           )), True)
    scheck("action manager pure has no framework imports",
           'from "@odoo/' in manager_pure or 'from "@web/' in manager_pure, False)
    scheck("action container class", "export class AppActionContainer" in manager, True)
    scheck("action container reads own stack",
           'this.manager = useService("action")' in manager
           and "this.manager.containerInfo(this.manager.state.current)" in manager, True)
    scheck("action container template", 't-name="webclient_next.AppActionContainer"' in app_xml, True)
    scheck("action container mount",
           't-component="this.components.ActionContainer"' in app_xml
           and "ActionContainer: AppActionContainer" in app, True)
    scheck("no native action drivers",
           all(mark not in text for text in (app, manager, entry)
               for mark in ("ACTION_MANAGER:UPDATE", "ACTION_MANAGER_UPDATE",
                            "@web/core/browser/router",
                            "@web/webclient/actions/action_container",
                            "nextState.actionStack")), True)
    scheck("no native loadState delegation",
           "deferNativeAction(async () => {" in app
           or "nativeActionAddress(url)" in app, False)
    scheck("own loadState restores deep links",
           "await this.actionService.loadState();" in app
           and "nativeActionAddress(url)" in manager, True)
    scheck("standard field props host",
           "standardFieldProps(record" in form and "fieldExtractProps(extractSource, staticInfo, dynamicInfo)" in form
           and 'useRegistry(registry.category("formatters"))' in form
           and "formatWithFormatter(admitFormatters(entries)" in form
           and "readText() {" in form and 't-out="this.readText()"' in views_xml_all, True)
    scheck("lazy view bundle host",
           'from "@web/core/assets"' in views and "loadBundle(lazyViewBundle(scheme))" in views
           and "async loadLazyViewBundle()" in views and "await this.loadLazyViewBundle()" in views, True)
    scheck("shell print bundle",
           't-call-assets="web.assets_web_print" media="print" t-js="false"' in xml, True)
    scheck("shell dark bundle",
           "color_scheme == 'dark'" in xml
           and 't-call-assets="web.assets_web_dark" media="screen" t-js="false"' in xml, True)
    scheck("shell light css fallback",
           xml.count('t-call-assets="webclient_next.assets_web" media="screen" t-js="false"'), 1)
    scheck("shell never runs native js",
           't-call-assets="web.assets_web"' in xml
           or 't-call-assets="web.assets_web_dark" t-css="false"' in xml, False)

    # Complete webclient specification shipped with the addon.
    full_spec = read("doc/webclient-next-spec.md")
    scheck("webclient spec sections",
           all(f"## {n}." in full_spec for n in range(1, 16)), True)
    scheck("webclient spec contract ids",
           all(f"C{n}" in full_spec for n in range(1, 11)), True)
    scheck("webclient spec extension ids",
           all(mark in full_spec for mark in ("K01", "K21", "L1", "L2", "L3")), True)
    scheck("webclient spec gates",
           all(mark in full_spec for mark in ("3120", "154/154", "184/184",
                                              "web_action_container.js", "NATIVE_ACTION_DRIVERS")), True)
    scheck("webclient spec boundaries",
           all(mark in full_spec for mark in ("form_compilers", "patch()", "controllerStack",
                                             "### 14.5", "逐项处置台账", "K38 已实现未声明差异逐条登记")), True)
    scheck("accepted bounded loss baseline",
           all(mark in full_spec for mark in (
               "### 13.5", "严格物理移除的验收决定（已同意）", "有界损失基线",
               "$o-control-panel-background-color", "odoo.__WCN_PRUNED_SERVICES__",
               "NATIVE_SERVICE_DEPENDENT_SYSTRAY", "discuss.CallMenu",
               "webclient_next/static/src/scss/variables.scss", ".o_field_statusbar",
               "css_error_message` 为 0",
           )), True)

    # Contract document shipped with the addon.
    contract = read("doc/odoo-webclient-contract.md")
    scheck("contract doc sections",
           all(f"## {n}." in contract for n in range(1, 11)), True)
    scheck("contract ids",
           all(f"| C{n} |" in contract for n in range(1, 11)), True)
    # Odoo's own Hoot web tests (/web/tests) run the addon tests from the
    # unit-test asset bundle; the shell bundle removal list stays untouched.
    scheck("unit test asset bundle",
           '"web.assets_unit_tests": [' in manifest
           and '"webclient_next/static/tests/**/*"' in manifest, True)
    smoke = read("static/tests/webclient_next_smoke.test.js")
    views_test = read("static/tests/webclient_next_views.test.js")
    scheck("hoot tests registered",
           all(mark in smoke for mark in (
               "/** @odoo-module **/", 'from "@odoo/hoot"', '@webclient_next/js/web_views',
               'describe.current.tags("desktop")',
           )) and all(mark in views_test for mark in (
               "/** @odoo-module **/", 'from "@odoo/hoot"',
               '@web/../tests/web_test_helpers', "mountWithCleanup", "MockServer",
               'describe.current.tags("desktop")',
           )), True)
    scheck("native field fallback guard",
           "export function nativeFieldRecordCompatible(record)" in extensions
           and "export function nativeRecordContract(source, enabled = true)" in extensions
           and "export function admitNativeWidgetKey(key, allowlist)" in extensions
           and "nativeRecordContract, admitNativeWidgetKey" in form
           and "if (nativeFieldRecordCompatible(this.form)) return this.form;" in form
           and "if (!field || !this.nativeRecord()) return null;" in form
           and "if (!hit || !admitNativeWidgetKey(hit.key, this.nativeWidgetAllowlist())) return null;" in form
           and "nativeFieldEntry()" in form, True)
    # The shell stylesheet has global base rules (body/button/input/table), so
    # it must load only from the replacement shell bundle and never from
    # web.assets_backend (which Odoo's own web tests include).
    shell_bundle = manifest.split('"webclient_next.assets_web": [')[1].split('"web.assets_backend": [')[0]
    backend_bundle = manifest.split('"web.assets_backend": [')[1].split('"web.assets_unit_tests": [')[0]
    scheck("shell css isolated from backend bundle",
           '"webclient_next/static/src/css/web.css"' in shell_bundle
           and '"webclient_next/static/src/css/web.css"' not in backend_bundle, True)
    scheck("addon loads controllers", "from . import controllers" in read("__init__.py"), True)
    qweb_model = read("models/web_qweb.py")
    scheck("qweb template server projection", all(mark in qweb_model for mark in (
        '_inherit = "ir.ui.view"', "def app_qweb_template(self, view_id=None, key=None)",
        "def app_qweb_preview(self, view_id=None, key=None)",
        'record.check_access("read")', 'record.type != "qweb"',
        'self.env["ir.qweb"]._render(record.id, {})',
    )) and "from . import web_qweb" in read("models/__init__.py"), True)
    scheck("qweb template view component", all(mark in views for mark in (
        "export class QWebTemplateView extends Component",
        'static template = "webclient_next.QWebTemplateView"',
        'registry.category("actions").add("webclient_next.qweb", QWebTemplateView)',
        "qweb: QWebTemplateView,",
        'this.orm.call("ir.ui.view", "app_qweb_template"',
        'this.orm.call("ir.ui.view", "app_qweb_preview"',
    )) and all(mark in views_xml_all for mark in (
        't-name="webclient_next.QWebTemplateView"', 'sandbox=""',
        't-att-srcdoc="this.previewHtml()"',
    )) and ">webclient_next.qweb</field>" in read("views/webclient_actions.xml"), True)
    scheck("qweb view type admitted", all(mark in read("static/src/js/web_pure.js") for mark in (
        '"grid", "qweb"]',
    )) and '"qweb"' in read("static/src/js/web_form_meta.js")
           and "qweb: buildQwebView" in read("static/src/js/web_form_meta.js"), True)
    scheck("code field widget", all(mark in form for mark in (
        "export class CodeControl extends ScalarControl",
        'defineFieldWidget("code", ["text", "html"], CodeControl)',
        'defineFieldWidget("code_ir_ui_view", ["text", "html"], CodeControl)',
        'defineFieldWidget("ace", ["text", "html"], CodeControl)',
        "codeFieldMode(this.field)",
    )) and 't-name="webclient_next.CodeControl"' in views_xml_all, True)
    scheck("controller package", "from . import home" in read("controllers/__init__.py") and "from . import session" in read("controllers/__init__.py"), True)
    # Native web/views is physically removed from the shell bundle; mail/discuss
    # imports three removed-tree modules and must receive own implementations
    # loaded only by webclient_next.assets_web (not web.assets_backend).
    native_stubs = read("static/src/js/web_native_stubs.js")
    file_handler_xml = read("static/src/xml/web_file_handler.xml")
    relational_utils_xml = read("static/src/xml/web_relational_utils.xml")
    native_contract_assets = (
        '"webclient_next/static/src/xml/web_file_handler.xml"',
        '"webclient_next/static/src/xml/web_relational_utils.xml"',
        '"webclient_next/static/src/js/web_native_stubs.js"',
    )
    retired_stub_assets = (
        "web_file_handler.js", "web_relational_utils.js", "web_formatters.js",
        "web_standard_field_props.js", "web_native_view_contracts.js",
    )
    scheck(
        "native contract assets shell only",
        all(asset in shell_bundle for asset in native_contract_assets)
        and all(asset not in backend_bundle for asset in native_contract_assets)
        and all(
            manifest.index('("include", "webclient_next.assets_custom")')
            < manifest.index(asset)
            < manifest.index('"webclient_next/static/src/js/web_start.js"')
            for asset in native_contract_assets
        ),
        True,
    )
    scheck("native JS stubs consolidated", manifest.count('"webclient_next/static/src/js/web_native_stubs.js"') == 1
           and all(asset not in manifest for asset in retired_stub_assets)
           and all(f'defineContract("@web/views/fields/{name}"' in native_stubs for name in (
               "standard_field_props", "file_handler", "formatters", "relational_utils",
           )), True)
    scheck("native file handler contract", all(mark in native_stubs for mark in (
        'defineContract("@web/views/fields/file_handler", [], () => ({ FileUploader }));',
        "class FileUploader extends Component",
        'static template = "web.FileUploader"',
        "onUploaded: t.function()",
        "fileInputRef = signal.ref()",
        "this.fileInputRef()?.click()",
    )) and all(mark in file_handler_xml for mark in (
        '<t t-name="web.FileUploader">', 't-call-slot="toggler"', 't-call-slot="default"',
        'type="file"', 't-ref="this.fileInputRef"', "this.onFileChange",
    )), True)
    scheck("native relational utils contract", all(mark in native_stubs for mark in (
        'defineContract("@web/views/fields/relational_utils", [], () => ({',
        "function useSelectCreate", "function useActiveActions",
        "function useSpecialData", "const many2XAutocompleteProps",
        "class Many2XAutocomplete", "function useOpenMany2XRecord",
        "const x2ManyFieldDialogProps", "class X2ManyFieldDialog",
        "function useAddInlineRecord", "function useOpenX2ManyRecord",
        "function useX2ManyCrud",
    )) and all(f'<t t-name="webclient_next.{name}">' in relational_utils_xml for name in (
        "SelectCreateDialog", "Many2XAutocomplete", "OpenRecordDialog", "X2ManyFieldDialog",
    )), True)
    scheck("native formatters contract", all(mark in native_stubs for mark in (
        'defineContract("@web/views/fields/formatters", [], () => ({',
        'const formatters = registry.category("formatters")',
        "formatters.contains(name)",
    )) and all(f"function {name}" in native_stubs for name in (
        "formatBinary", "formatBoolean", "formatChar", "formatDate", "formatDateTime",
        "formatFloat", "formatFloatFactor", "formatDuration", "formatFloatTime",
        "formatInteger", "formatMany2one", "formatX2many", "formatMonetary",
        "formatPercentage", "formatReference", "formatMany2oneReference",
        "formatSelection", "formatText", "formatHtml", "formatJson",
    )) and native_stubs.count("formatProperties") >= 3, True)
    scheck("native client action layout contract", all(mark in manager for mark in (
        "nativeClientAction: true",
        "_attachControllerProps(controller)",
        "const updateActionState = (target, patchState) => {",
        'typeof controller.props.updateActionState !== "function"',
        'if (!("action" in controller.props)) controller.props.action = controller.action;',
        "updateActionState: (patchState) => controllerProps.updateActionState(controller, patchState)",
    )) and "this.info.nativeClientAction ? ' o_native_client_action' : ''" in app_xml
           and all(mark in read("static/src/css/web.css") for mark in (
               ".app-action-container.o_native_client_action",
               ".app-native-action",
               "min-height: 0;",
           )), True)
    scheck("debug root props and native updateActionState prop", all(mark in app for mark in (
        "action: t.object().optional(),",
        "host: t.object().optional(),",
        "controller.props?.updateActionState?.(controller, patchState)",
    )) and "export class App extends Component" in app
           and "...ownActionServiceProps(t)" not in app, True)
    search_pure_js = read("static/src/js/web_search_pure.js")
    search_js = read("static/src/js/web_search.js")
    scheck("cog menu per-entry display guard", all(mark in search_pure_js for mark in (
        "export async function cogRegistryDisplayed(entries, environment)",
        "flags.push(Boolean(await entry.isDisplayed(environment)));",
        "flags.push(false);",
    )) and all(mark in search_js for mark in (
        "const flags = await cogRegistryDisplayed(entries, this.env);",
        "admitCogRegistry(entries, flags)",
    )) and "Promise.all(entries.map" not in search_js, True)
    scheck("settings app block support", all(mark in read("static/src/js/web_forms_pure.js") for mark in (
        "export function appDisplay(attrs)",
        'source["data-string"]',
        "notApp",
        "/static/description/icon.png",
    )) and all(mark in read("static/src/js/web_form_meta.js") for mark in (
        'if (tag === "app")',
        'kind: "app"',
        "appDisplay(attrs)",
    )) and all(mark in form for mark in (
        "export class AppBlock extends LayoutBlockComponent",
        'case "app": return "AppBlock";',
        "AppBlock,",
    )) and all(mark in views_xml_all for mark in (
        't-name="webclient_next.AppBlock"',
        'class="appweb-app"',
        'class="appweb-app-logo"',
        'class="appweb-app-title"',
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".appweb-app {", ".appweb-app-header {", ".appweb-app-title {",
    )), True)
    scheck("settings app navigation and block sections", all(mark in read("static/src/js/web_forms_pure.js") for mark in (
        "export function blockDisplay(attrs)",
        "export function settingsAppNav(nodes)",
        "export function settingsActiveApp(entries, selected)",
    )) and all(mark in read("static/src/js/web_form_meta.js") for mark in (
        'if (tag === "block")',
        'kind: "block"',
        "blockDisplay(attrs)",
    )) and all(mark in form for mark in (
        "export class SettingsBlock extends LayoutBlockComponent",
        'case "block": return "SettingsBlock";',
        "SettingsBlock,",
        "get appEntries()",
        "selectApp(entry)",
        "export class SettingsLayout extends LayoutChildren",
        "return this.rootApps.length ? \"SettingsLayout\" : \"LayoutChildren\"",
        "this.state = proxy({ activeApp: requested })",
    )) and all(mark in views_xml_all for mark in (
        't-name="webclient_next.SettingsLayout"',
        't-name="webclient_next.SettingsBlock"',
        'class="appweb-settings"',
        'class="appweb-settings-nav"',
        'role="tab"',
        'class="appweb-setting-block"',
        't-on-click="() => this.selectApp(entry)"',
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".appweb-settings {", ".appweb-settings-nav-item {", ".appweb-setting-block {", ".appweb-setting-block-title {",
    )), True)
    scheck("js_class resolved from arch root and root classes", all(mark in views for mark in (
        "viewArchAttrs() {",
        "get jsClass() {",
        "viewRootClass(base = \"\") {",
        "viewRootClasses(this.viewMeta?.view?.rootAttrs, this.viewType(), base, this.jsClass,",
        "archAttrs: t.object().optional(),",
        "jsClass: t.string().optional(),",
    )) and all(mark in form for mark in (
        "viewJsClass(this.meta?.view?.rootAttrs, { jsClass: this.props?.jsClass }) || \"\"",
        "viewRootClasses(this.meta?.view?.rootAttrs, \"form\", base, this.jsClass,",
    )) and all(mark in views_xml_all for mark in (
        "this.viewModeClass('appweb-view appweb-kanban')",
        "this.viewModeClass('appweb-view appweb-record-list')",
        "t-att-data-js-class=\"this.jsClass || null\"",
        "t-att-data-mode=\"this.viewMode()\"",
    )) and "this.viewRootClass('appweb-view appweb-form record-form' + (this.isReadonly() ? ' record-form-read' : ''))" in views_xml_all, True)
    scheck("js_class prefixes field widget resolution", all(mark in views for mark in (
        'resolveFieldWidgetFor(field, "card", this.jsClass)',
        'resolveFieldWidgetFor(column, "list", this.jsClass)',
        "jsClass: this.jsClass,",
    )) and all(mark in form for mark in (
        "get jsClass() {",
        "resolveFieldWidgetFor(this.field, this.viewContext, this.jsClass)",
        'fieldRegistryKeys(field.kind || "", field.widget || "", this.viewContext, this.jsClass)',
        "jsClass: this.jsClass,",
    )), True)
    scheck("js_class kanban descriptor binding", all(mark in views for mark in (
        "descriptorViewProps(descriptor) {",
        "kanbanDescriptorProps() {",
        'if (!descriptor || descriptor.type !== "kanban") return null;',
        "this.descriptorViewProps(descriptor)",
        "hasViewClass(name) {",
        "(name) => this.hasViewClass(name)",
        "kanbanProgressConfig(this.viewConfig?.root || null, this.kanbanArchInfo())",
        "kanbanProgressBars(config, records)",
        "kanbanButtonTemplate() {",
        "kanbanArchInfo() {",
    )) and all(mark in views_xml_all for mark in (
        "this.kanbanProgress(column.records)",
        "this.kanbanProgress(this.state.records)",
        't-att-data-button-template="this.kanbanButtonTemplate() || null"',
        'class="appweb-kanban-progress"',
        "appweb-kanban-board-progress",
    )) and all(mark in read("static/src/js/web_views_pure.js") for mark in (
        "export function kanbanProgressColors(raw)",
        "export function kanbanProgressConfig(root, archInfo)",
        "export function kanbanProgressBars(config, records)",
    )) and all(mark in read("static/src/js/web_extensions_pure.js") for mark in (
        "export function viewRootClasses(archAttrs, viewType, base = \"\", jsClass = \"\", hasView = null)",
        "for (const part of [widget, fieldType])",
        "export function admitFieldEntry(registry, keys)",
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".appweb-kanban-progress {",
        ".appweb-kanban-progress-segment {",
        ".appweb-kanban-progress-success {",
        ".appweb-kanban-progress-muted {",
    )) and all(mark in native_stubs for mark in (
        "class KanbanArchParser {",
        "parseProgressBar(progressBar, fields = {}) {",
        "function kanbanViewProps(genericProps, view) {",
        'defineContract("@web/views/kanban/kanban_view", [], () => ({ kanbanView }));',
        'defineContract("@web/views/fields/standard_field_props", [], () => ({ standardFieldProps }));',
    )) and all(mark in manifest for mark in (
        '"webclient_next/static/src/js/web_native_stubs.js"',
    )) and '"web_journal_dashboard_graph_field.js"' not in manifest and "webclient_next.JournalDashboardGraphField" not in views_xml_all, True)
    scheck("js_class kanban vectors", all(mark in read("tests/test_web_views_pure.mjs") for mark in (
        "kanbanProgressConfig archInfo",
        "kanbanProgressConfig meta fallback",
        "kanbanProgressBars counts",
        "kanbanProgressBars sums",
    )) and all(mark in read("tests/test_web_extensions_pure.mjs") for mark in (
        "view root classes registry membership",
        "field keys",
        "field entry object",
    )), True)
    # account/sale section-and-note field chain compatibility: these business
    # components extend the removed native list/x2many modules and templates.
    # Their import contracts and inheritance stubs must be present, otherwise
    # the factories land in odoo.loader.failed and the `fields` registry never
    # receives `section_and_note_one2many` / `sol_o2m` (the sol notes feature).
    native_contracts = read("static/src/js/web_native_stubs.js")
    # All native inheritance stubs live in one XML asset. The list/x2many
    # parents are the first section, followed by the field/view/search parents.
    native_tpl_stubs = read("static/src/xml/web_native_template_stubs.xml")
    scheck("section and note native module contracts", all(mark in native_contracts for mark in (
        'defineContract("@web/views/fields/x2many/x2many_field", [], () => ({',
        'defineContract("@web/views/list/list_renderer", [], () => ({',
        "class ListRenderer extends Component {",
        "class X2ManyField extends Component {",
        "const x2ManyFieldProps = {",
        "const listRendererProps = {",
    )), True)
    scheck("section and note inheritance stubs", all(mark in native_tpl_stubs for mark in (
        't-name="web.ListRenderer"',
        't-name="web.ListRenderer.RecordRow"',
        "<table",
        "o_list_record_remove",
        't-set="isInvisible"',
    )) and native_tpl_stubs.index('t-name="web.ListRenderer"') < native_tpl_stubs.index('t-name="web.ListRenderer.RecordRow"'), True)
    scheck("native stub XML consolidated", '"webclient_next/static/src/xml/web_list_renderer_stubs.xml"' not in manifest
           and manifest.count('"webclient_next/static/src/xml/web_native_template_stubs.xml"') == 1
           and native_tpl_stubs.index('t-name="web.ListRenderer"') < native_tpl_stubs.index('t-name="web.CharField"'), True)
    scheck("native stub XML registered before backend include", '"webclient_next/static/src/xml/web_native_template_stubs.xml"' in manifest
           and manifest.index("web_native_template_stubs.xml") < manifest.index('("include", "web.assets_backend")'), True)
    # Extended target-module compatibility: the declared target set (account,
    # sale, purchase, stock, project, hr, product, procurement, mrp) imports 82
    # removed-namespace `@web/*` paths. Every one must have an alias, and every
    # inherited native `web.*` template parent must exist before the include.
    compat_pure = read("static/src/js/web_native_compat_pure.js")
    target_aliases = (
        "@web/search/layout", "@web/search/search_bar/search_bar",
        "@web/views/calendar/calendar_view",
        "@web/views/fields/char/char_field", "@web/views/fields/float/float_field",
        "@web/views/fields/integer/integer_field", "@web/views/fields/selection/selection_field",
        "@web/views/fields/parsers", "@web/views/fields/formatters",
        "@web/views/fields/many2one/many2one", "@web/views/fields/relational_utils",
        "@web/views/form/form_view", "@web/views/list/list_view",
        "@web/views/pivot/pivot_view", "@web/views/graph/graph_view", "@web/views/view",
        "@web/webclient/actions/action_plugin", "@web/webclient/share_target/share_target_item",
    )
    scheck("target module import aliases present", all(f'defineContract("{a}"' in native_contracts for a in target_aliases), True)
    scheck("bounded compat helpers present", all(mark in compat_pure for mark in (
        "export function parseFloat(", "export function parseFloatTime(",
        "export function parseInteger(", "export function parsePercentage(",
        "export function extractData(", "export function computeM2OProps(",
        "export function fieldDescriptor(", "export function viewDescriptor(",
    )), True)
    scheck("compat pure loaded before aliases",
           manifest.index("web_native_compat_pure.js") < manifest.index("web_native_stubs.js"), True)
    scheck("bounded native empty field projection",
           "export function nativeEmptyFieldValue" in extensions
           and '["sale-extra-totals", () => []]' in extensions
           and '["account-tax-totals-field", () => null]' in extensions
           and "nativeEmptyFieldValue(field)" in form, True)
    native_parents = (
        "web.CharField", "web.IntegerField", "web.FloatField", "web.BooleanField",
        "web.SelectionField", "web.StateSelectionField", "web.StatusBarField",
        "web.StatusBarField.Dropdown", "web.Many2One", "web.Many2ManyTagsField",
        "web.BaseBadgesField", "web.RelativeDateField",
        "web.ControlPanel", "web.ListRenderer.CreateRow", "web.ListView", "web.ListView.Buttons",
        "web.FormView.Buttons",
        "web.KanbanView", "web.KanbanView.Buttons", "web.KanbanRenderer", "web.KanbanHeader",
        "web.CalendarCommonPopover.DefaultFooterButtons", "web.CalendarCommonRenderer.event",
        "web.CalendarFilterSection.filter", "web.SearchPanel", "web.SearchPanel.Regular",
        "web.SearchPanelContent", "web.ShareTargetItem", "web.ActionHelper", "web.ActionMenus",
        "web.ImageField", "web.TextField", "web.ReferenceField", "web.Many2ManyTagsAvatarField",
        "web.Many2ManyTagsAvatarField.option", "web.BinaryField", "web.PropertyValue",
        "web.PropertyDefinition", "web.ActionDialog.header", "web.BurgerMenu", "web.UserMenu",
        "web.NavBar", "web.FormView", "web.FormView.DialogButtons",
        "web.FormViewDialog.ToMany.buttons", "web.FormViewDialog.ToOne.buttons",
        "web.ColumnProgress", "web.PercentPieField", "web.X2ManyFieldDialog",
        "web.Many2XAutocomplete", "web.AdditionalIdentifiersList", "web.CalendarController",
        "web.CalendarFilterSection", "web.CalendarSidePanel", "web.CalendarYearPopover.body",
        "web.CalendarYearPopover.record", "web.CalendarCommonRendererHeader",
    )
    scheck("native template parents present", all(f't-name="{p}"' in native_tpl_stubs for p in native_parents), True)
    # These two parents live under web/static/src/core/** and survive the
    # manifest removals. Redefining them aborts the whole XML bundle, so their
    # absence from the stub file is the invariant.
    core_parents = ("web.Notebook", "web.AutoComplete")
    scheck("core-native template parents not duplicated",
           all(f't-name="{p}"' not in native_tpl_stubs for p in core_parents), True)
    # The lazy backend bundle defines these graph parents itself. A duplicate
    # in the stub file aborts web.assets_backend_lazy.bundle.xml on first view
    # switch, so they must stay out of the stub set.
    lazy_parents = ("web.GraphView.Buttons", "web.GraphRenderer")
    scheck("lazy-native template parents not duplicated",
           all(f't-name="{p}"' not in native_tpl_stubs for p in lazy_parents), True)
    # Rendering-layer + extension-layer compatibility (native field components
    # mounted through the Record contract; section/note semantic equivalence on
    # the shell's own x2many control). Negative verification: each mark is a
    # structural invariant; reintroducing the old form fails the check.
    scheck("rendering layer record contract", all(mark in extensions for mark in (
        "export function nativeRecordContract(source, enabled = true)",
        "nativeFieldRecordCompatible(contract) ? contract : null",
        "export function admitNativeWidgetKey(key, allowlist)",
        "const modelListeners = new Map()",
        "onRecordDiscarded: () => undefined",
    )) and all(mark in form for mark in (
        "nativeRecordContract, admitNativeWidgetKey",
        "get nativeComponent()", "if (!field || !this.nativeRecord()) return null;",
        "nativeProps()", "let record = this.nativeRecord() || this.form;",
        "standardFieldProps(record", "x2manyRecordContract(record, field)",
        "x2manyNativeProps(field, standard)",
    )), True)
    # Business-module component bodies (account section/note, sale sol_o2m)
    # must be mounted and receive their own registry descriptor. The shell
    # supplies only the removed native module boundary, never section semantics.
    native_contracts = read("static/src/js/web_native_stubs.js")
    second_wave_aliases = (
        "@web/views/fields/html/html_field", "@web/views/fields/translation/translation",
        "@web/views/fields/properties/property_value", "@web/webclient/actions/action_dialog",
        "@web/views/fields/many2many_binary/many2many_binary_field",
        "@web/views/fields/many2x_binary/many2x_binary", "@web/views/form/form_arch_parser",
        "@web/views/calendar/calendar_year/calendar_year_popover",
        "@web/views/fields/reference/reference_field", "@web/webclient/webclient",
        "@web/webclient/burger_menu/burger_menu", "@web/webclient/user_menu/user_menu",
        "@web/views/view_button/view_button_hook", "@web/views/view_button/view_button",
        "@web/views/view_components/multi_selection_buttons",
        "@web/views/fields/copy_clipboard/copy_clipboard_field",
        "@web/views/calendar/hooks/calendar_popover_hook", "@web/views/calendar/utils",
        "@web/views/widgets/week_days/week_days", "@web/views/form/form_cog_menu/form_cog_menu",
        "@web/views/widgets/documentation_link/documentation_link",
        "@web/views/fields/phone/phone_field", "@web/views/fields/percent_pie/percent_pie_field",
        "@web/webclient/navbar/navbar",
        "@web/views/fields/additional_identifiers/additional_identifiers",
        "@web/views/fields/binary/binary_field",
    )
    scheck("dependency-closure import aliases present",
           all(f'defineContract("{a}"' in native_contracts for a in second_wave_aliases), True)
    scheck("avatar user field superclasses exported",
           all(mark in native_contracts for mark in (
               "ListMany2ManyTagsAvatarField: stubComponent",
               "CardMany2ManyTagsAvatarField: stubComponent",
               "Many2ManyTagsAvatarField, many2ManyTagsAvatarField, many2ManyTagsAvatarFieldProps",
           )), True)
    lazy_aliases = (
        "@web/search/utils/misc", "@web/views/standard_view_props",
        "@web/search/search_bar/search_bar_toggler", "@web/search/cog_menu/cog_menu",
        "@web/views/widgets/widget", "@web/views/view_compiler", "@web/views/utils",
        "@web/search/pager_hook",
    )
    scheck("lazy-bundle import aliases present",
           all(f'defineContract("{a}"' in native_contracts for a in lazy_aliases), True)
    scheck("view compiler whitelist contract",
           "ViewCompiler.OWL_DIRECTIVE_WHITELIST = []" in native_contracts, True)
    form_meta = read("static/src/js/web_form_meta.js")
    scheck("module descriptor extractProps host", all(mark in form for mark in (
        "admitFieldEntry, fieldExtractProps", "nativeFieldEntry()",
        "const extractSource = hit ? (hit.entry || hit.Component) : null;",
        "fieldExtractProps(extractSource, staticInfo, dynamicInfo)",
    )) and "export function fieldExtractProps(entry, props, dynamicInfo)" in extensions, True)
    scheck("module descriptor static info", all(mark in form for mark in (
        "attrs: field?.attrs || {}", "options: field?.options || {}",
        "string: field?.label || field?.string || field?.name || \"\"",
        "widget: field?.widget || \"\"", "const dynamicInfo = {",
    )) and "attrs: boundedAttrs(attrs)," in form_meta, True)
    scheck("x2many module host contract", all(mark in extensions for mark in (
        "export function x2manyListModel(source = {}, options = {})",
        "const listeners = new Map();", "addEventListener(type, listener)",
        "const model = { bus, resModel, records, count: rows.length };",
        "model,",
    )) and all(mark in form for mark in (
        "const groupNames = [\"product_template_id\", \"product_id\", \"label\", \"name\"];",
        "type: \"column_group\"",
    )), True)
    scheck("native child component stubs", all(mark in native_contracts for mark in (
        "function stubComponent(name, template = \"webclient_next.NativeStubComponent\")",
        "props = useProps({", "static components = { ListRenderer };",
        "Dropdown, DropdownItem,", "getVisibleColumnGroupFields(column, record)",
    )) and all(mark in native_tpl_stubs for mark in (
        't-name="webclient_next.NativeStubDropdown"', 't-call-slot="content"',
        't-call="{{ this.constructor.recordRowTemplate }}"',
        't-call="{{ this.constructor.rowsTemplate }}"',
        '<ListRenderer t-if="this.props.viewMode === \'list\'"',
    )), True)
    scheck("view arch widget descriptors and parsing", all(mark in read("static/src/js/web_forms_pure.js") for mark in (
        "export const VIEW_WIDGET_LIMITS",
        "export function viewWidgetInfo(raw)",
        "export function viewWidgetDependencies(info)",
        "export function viewWidgetDependencyFields(info, fields)",
        "export function widgetNodeVisible(node, fields = [], values = {}, scope = {})",
        "export function documentationLinkUrl(path, version = \"20.0\")",
        "export function viewWidgetClassTokens(value, limit = 16)",
        "export function viewWidgetClassNames(info, additional = [])",
        "export function viewWidgetRibbon(info)",
        "export function parseUploadAttachments(raw)",
    )) and all(mark in read("static/src/js/web_form_meta.js") for mark in (
        "function widgetInfoFromElement(element, ctx)",
        "function addWidgetDependencies(info, ctx)",
        "function parseWidgetOptions(attrs, ctx)",
        "function buildListWidgetColumn(element, ctx, inheritedColumnInvisible = [])",
        'if (tag === "widget")',
        'kind: "widget",',
        "isWidget: true,",
    )) and all(mark in read("static/src/js/web_extensions_pure.js") for mark in (
        "export function admitViewWidget(registry, name)",
        "typeof value.component === \"function\"",
        "export function viewWidgetEntryExtractProps(entry, widgetInfo, readonly = false)",
        "export function viewWidgetEntryClasses(entry)",
    )), True)
    scheck("view arch widget rendering and registry", all(mark in form for mark in (
        "const VIEW_WIDGET_BUILTINS = Object.freeze({",
        "export const viewWidgetProps = {",
        "export class ViewWidget extends Component {",
        'static template = "webclient_next.ViewWidget";',
        'registry.category("view_widgets")',
        "viewWidgetEntryExtractProps(entry, widgetInfo, this.readonly)",
        "viewWidgetClassNames(this.info, extra)",
        "widgetNodeVisible(node, this.fieldsList(), this.values(), this.scope())",
        "export class ViewWidgetFallback extends Component {",
        "export class ViewWidgetRibbon extends Component {",
        "export class ViewWidgetDocumentationLink extends Component {",
        "export class ViewWidgetWeekDays extends Component {",
        "export class ViewWidgetSignature extends Component {",
        "export class ViewWidgetAttachDocument extends Component {",
        "export class ViewWidgetResConfigInviteUsers extends Component {",
        'parseUploadAttachments(',
        "parseUploadAttachments,",
    )) and all(mark in views for mark in (
        'resolveFieldWidgetFor(column, "list", this.jsClass)',
        "viewWidgetHost(record, viewContext = \"list\")",
        "cardWidgetNodes() {",
        "cardViewWidgetProps(record, node) {",
        "cellViewWidgetProps(record, column) {",
        "field.isWidget ? (field.label || \"\") : (field.label || field.name)",
        "if (!column.isWidget) names.add(column.name)",
    )) and all(mark in widgets_xml for mark in (
        't-name="webclient_next.ViewWidget"',
        't-name="webclient_next.ViewWidgetFallback"',
        't-name="webclient_next.ViewWidgetRibbon"',
        't-name="webclient_next.ViewWidgetDocumentationLink"',
        't-name="webclient_next.ViewWidgetNotificationAlert"',
        't-name="webclient_next.ViewWidgetWeekDays"',
        't-name="webclient_next.ViewWidgetSignature"',
        't-name="webclient_next.ViewWidgetAttachDocument"',
        't-name="webclient_next.ViewWidgetResConfigEdition"',
        't-name="webclient_next.ViewWidgetResConfigDevTool"',
        't-name="webclient_next.ViewWidgetResConfigInviteUsers"',
    )) and all(mark in views_xml_all for mark in (
        't-if="this.widgetName" t-component="this.components.ViewWidget"',
        't-component="this.components.ViewWidget" t-props="this.cellViewWidgetProps(column)"',
        't-component="this.components.ViewWidget" t-props="this.cellViewWidgetProps(row.record, column)"',
        't-component="this.components.ViewWidget" t-props="this.cardViewWidgetProps(record, widgetNode)"',
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".o_widget {", ".o_widget .ribbon-top-right {", ".o_widget .ribbon > span {",
        ".o_widget_documentation_link a.o_doc_link {", ".o_widget_week_days .o_recurrent_weekdays {",
        ".o_widget_cell .o_widget {",
    )), True)
    scheck("view arch widget builtins stay web-core only", all(mark in form for mark in (
        'web_ribbon: "ViewWidgetRibbon"',
        'documentation_link: "ViewWidgetDocumentationLink"',
        'notification_alert: "ViewWidgetNotificationAlert"',
        'week_days: "ViewWidgetWeekDays"',
        'signature: "ViewWidgetSignature"',
        'attach_document: "ViewWidgetAttachDocument"',
        'res_config_edition: "ViewWidgetResConfigEdition"',
        'res_config_dev_tool: "ViewWidgetResConfigDevTool"',
        'res_config_invite_users: "ViewWidgetResConfigInviteUsers"',
    )) and all(mark not in read("static/src/js/web_forms_pure.js") for mark in (
        "account_file_uploader", "calendar_week_days",
    )) and all(mark not in form for mark in (
        "account_file_uploader", "calendar_week_days", "ViewWidgetAccountFileUploader",
    )) and all(mark not in views_xml_all and mark not in widgets_xml for mark in (
        "ViewWidgetAccountFileUploader", "o_account_file_uploader",
    )) and "o_widget_account_file_uploader" not in read("static/src/css/web.css"), True)
    scheck("html field safe rendering and editor", all(mark in read("static/src/js/web_forms_pure.js") for mark in (
        "export const HTML_FIELD_LIMITS",
        "export function sanitizeHtmlField(value, limits = HTML_FIELD_LIMITS)",
        'const HTML_DROP_CONTENT_TAGS = new Set(["script", "style", "iframe"',
        'if (name.startsWith("on") || name === "srcdoc"',
        'push("rel", "noopener noreferrer")',
    )) and all(mark in form for mark in (
        "export class HtmlControl extends FieldWidgetComponent",
        'static template = "webclient_next.HtmlControl";',
        "this.lastEditorMarkup = markup(safe);",
        "resetEditorMarkup() {",
        "onEditorInput(ev) {",
        "commitSource(ev) {",
        "toggleSource() {",
        'defineFieldWidget("html", ["html"], HtmlControl)',
        '["html", ["html"], HtmlControl],',
        "HtmlControl,",
    )) and all(mark in views_xml_all for mark in (
        't-name="webclient_next.HtmlControl"',
        "field-html-readonly appweb-html-field",
        'class="field-html-surface" contenteditable="true"',
        'class="field-html-textarea"',
        'class="field-html-toolbar" role="toolbar"',
        't-on-mousedown="(ev) => ev.preventDefault()"',
        't-out="this.readonlyMarkup"',
        't-out="this.editorMarkup"',
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".appweb-html-field {", ".field-html-editor {", ".field-html-toolbar {", ".field-html-surface:empty::before {",
    )), True)
    scheck("image field preview upload and clear", all(mark in read("static/src/js/web_forms_pure.js") for mark in (
        "export function imageFieldSource(value, resource = null)",
        "export function imageDataFromDataUrl(dataUrl, maxBytes = HTML_FIELD_LIMITS.uploadBytes)",
        'return `data:${magic};base64,${clean}`',
        "/web/image/${model}/${id}/${field}?unique=${checksum}",
        'if (keys.some((key) => !["size", "checksum", "filename"].includes(key))) return false;',
    )) and all(mark in form for mark in (
        '["image", "contact_image", "background_image", "attachment_image", "image_with_media_dialog", "image_url"].includes(this.widget)',
        'for (const key of ["contact_image", "background_image", "attachment_image", "image_with_media_dialog"]) defineFieldWidget(key, ["binary"], BinaryControl)',
        "onFile(ev) {",
        "clearImage() {",
        "commitImageUrl(ev) {",
        "get imageResource() {",
        "get imageSrc() {",
        "imageFieldSource(value, this.imageResource)",
    )) and all(mark in views_xml_all for mark in (
        't-att-data-image-state="this.imageSrc ? \'set\' : \'empty\'"',
        "this.isImageUrl ? 'field-image field-image-url' : 'field-image'",
        't-att-class="this.previewClass"',
        'class="field-image-placeholder"',
        'class="field-image-upload"',
        'class="field-image-input"',
        'class="field-image-clear"',
        'class="field-image-url-input"',
        't-on-change="(ev) => this.onFile(ev)"',
        't-on-click="() => this.clearImage()"',
        't-on-change="(ev) => this.commitImageUrl(ev)"',
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".field-image {", ".field-image-preview {", ".field-image-placeholder {", ".field-image-upload {", ".field-image-url-input {",
    )), True)

    scheck("view edit and read-only modes form", all(mark in read("static/src/js/web_forms_pure.js") for mark in (
        "export const FORM_EDIT_MODES",
        "export function formEditMode(attrs, options = {})",
        "export function formInitialReadonly(view, options = {})",
        "export function formReadonlyAfterSave(view, options = {})",
        "export function formCanSwitchToEdit(view, options = {})",
        "Invalid form edit mode.",
        "Read mode requires an editable record form.",
    )) and all(mark in read("static/src/js/web_form_meta.js") for mark in (
        'const editMode = formEditMode(attrs, { canEdit, mode: "record" });',
        "activeActions: viewActiveActions(attrs)",
        "activeActions: viewActiveActions(rootAttrs)",
    )) and all(mark in form for mark in (
        "forcedReadonly() { return viewReadonlyForced(this.props, this.params); }",
        "initialReadonly(saved = false) {",
        "mode() { return this.isReadonly() ? \"read\" : \"edit\"; }",
        "enableEdit() {",
        "subscribeRecordEvent(listener) {",
        "emitRecordEvent(event) {",
        'this.emitRecordEvent({ type: "saved", id });',
        'this.emitRecordEvent({ type: "modeChanged", mode: "read" });',
        'this.emitRecordEvent({ type: "modeChanged", mode: "edit" });',
        'this.emitRecordEvent({ type: "saveFailed" });',
        'this.emitRecordEvent({ type: "discarded" });',
        'const mode = readonly ? "read" : "edit";',
        "handleFormKeydown(ev) {",
        "focusFirstControl() {",
        "if (tries < 16) {",
        "onRecordEvent: (listener) => {",
        "this.params = this.props.action?.params || this.props.params || {};",
        "readonly: t.boolean().optional(),",
        "params: t.object().optional(),",
    )) and all(mark in views_xml_all for mark in (
        't-ref="this.rootRef"',
        "record-form-read",
        't-att-data-mode="this.mode()"',
        't-if="!this.props.form.isReadonly()" type="button" class="btn btn-primary"',
        't-if="this.props.form.isReadonly() and this.props.form.canEdit()" type="button" class="btn btn-secondary" title="Edit (E)"',
        "(this.viewContext === 'list' or this.viewContext === 'card') and this.readonly",
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".appweb-view-editable .appweb-list-table tbody tr.appweb-list-row-editing {",
        ".record-form-read .field-shell input,",
    )), True)
    scheck("kanban ungrouped grid layout", all(mark in read("static/src/js/web_views_pure.js") for mark in (
        "export function kanbanGroupField(view, options = {})",
        "export function kanbanGrouped(view, options = {})",
        "Kanban grouping field from action params or arch default_group_by",
    )) and all(mark in views for mark in (
        "hasModelField(name) {",
        "return kanbanGroupField(this.viewMeta?.view || null, {",
        "return Boolean(this.groupSpec());",
        "const field = this.groupSpec();\n        if (!field) return [];",
    )) and all(mark in views_xml_all for mark in (
        't-if="this.isGrouped()" class="appweb-kanban-columns"',
        'class="appweb-kanban-grid" role="list"',
        '<div t-foreach="this.state.records" t-as="record" t-key="record.id"',
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".appweb-kanban-grid {",
        "grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));",
        "grid-template-columns: 1fr;",
    )), True)

    scheck("view edit and read-only modes list and views", all(mark in read("static/src/js/web_views_pure.js") for mark in (
        "export function viewActiveActions(attrs)",
        "export function viewReadonly(options = {})",
        "export function listEditableMode(view, options = {})",
        "export function listCanCreate(view, options = {})",
        "export function listCanDelete(view, options = {})",
        "export function listColumnEditable(column)",
        "export function listDraftWriteValues(columns, initial, draft, options = {})",
    )) and all(mark in views for mark in (
        "modeOptions() {",
        'viewModeClass(base = "") {',
        "editableMode() {",
        "isRowEditing(record) {",
        "beginRowEdit(record) {",
        "saveRow() {",
        "discardRow() {",
        "addNewRow() {",
        "deleteRow(record) {",
        "rowKey(record) {",
        "cellEditable(record, column) {",
        "listDraftWriteValues(columns, initial, draft, { isNew })",
        'mode: readonly ? "read" : "edit",',
        "async openNewRecord() {",
        "if (this.isReadonly()) return;",
        "viewId: t.number().optional(),",
        "const actionViewId = Number.isSafeInteger(this.props.viewId) && this.props.viewId > 0 ? this.props.viewId : false;",
        "if (ARCH_VIEW_TYPES.has(type)) views.push([actionViewId || this.params.view_id || false, type]);",
    )) and all(mark in views_xml_all for mark in (
        't-if="this.showNewButton()"',
        't-if="this.showRowActions()"',
        't-foreach="this.displayRows()" t-as="row" t-key="row.key"',
        'class="btn btn-link appweb-list-row-delete"',
        'class="btn btn-link appweb-list-row-open"',
        't-att-data-mode="this.viewMode()"',
        't-if="!this.isReadonly()" class="form-control"',
    )) and all(mark in read("static/src/js/web_action_container.js") for mark in (
        "const actionParams = plain(action.params) ? action.params : {};",
        "const readonly = actionParams.readonly === true",
        "params: actionParams,",
        "readonly,",
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".appweb-col-actions {",
        ".appweb-list-row-delete {",
        ".appweb-tree-read {",
    )), True)

    qweb_pure = read("static/src/js/web_qweb_pure.js")
    scheck("kanban embedded qweb templates", all(mark in read("static/src/js/web_form_meta.js") for mark in (
        "function collectKanbanTemplates(rootElement, resolver)",
        "function buildKanbanTemplateTree(element, resolver, state, depth)",
        "function collectKanbanRecordReferences(templates, resolver)",
        "templates.length ? { templates } : {}",
        "highlight_color",
    )) and all(mark in qweb_pure for mark in (
        "export function evaluateQwebExpression(source, scope)",
        "export function qwebInterpolate(template, scope)",
        "export function qwebKanbanScope(record, fields = [], options = {})",
        "export function renderQwebTemplate(templates, name, scope, options = {})",
        "const DROPPED_TAGS = new Set([",
        "const ALLOWED_TAGS = new Set([",
    )) and all(mark in views for mark in (
        'from "./web_qweb_pure.js"',
        "class KanbanTemplateNode extends Component",
        "kanbanCardTemplateName() {",
        "hasQwebCard() {",
        "kanbanCardTree(record) {",
        "kanbanMenuTree(record) {",
        "kanbanAction(record, action) {",
        "kanbanTemplateHost() {",
        "kanbanScopeFields() {",
    )) and all(mark in views_xml_all for mark in (
        't-name="webclient_next.KanbanTemplateNode"',
        't-tag="this.tag"',
        't-att="this.attrs"',
        't-on-click="(ev) => this.onClick(ev)"',
        'class="appweb-kanban-menu"',
        'this.kanbanCardTree(record)',
        'this.kanbanMenuTree(record)',
    )) and all(mark in manifest for mark in (
        '"webclient_next/static/src/js/web_qweb_pure.js"',
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".appweb-kanban-card-qweb {",
        ".appweb-qweb-field {",
        ".appweb-kanban-menu {",
        ".appweb-kanban-menu-body {",
    )) and all(mark in read("tests/test_web_views_pure.mjs") for mark in (
        "qweb expression evaluator operators",
        "qweb kanban render card flow",
        "qweb kanban render button action",
        "qweb kanban render elif else",
        "qweb kanban render hostile markup",
    )) and all(mark in read("tests/test_web_form_meta.mjs") for mark in (
        "kanban templates metadata names",
        "kanban card template keeps markup and expressions",
        "kanban template fields enter view fields",
    )), True)


    scheck("search favorites and grouping state contract", all(mark in search_pure_js for mark in (
        "export function decodeListState(raw)",
        "export function decodeFavorite(raw)",
        "export function favoriteStore(rpc, model, actionId, context)",
        "app_get_favorites",
        "create_or_replace",
        "export class SearchState",
        "setListState(state) { this.listState = decodeListState(state); }",
        "getListState() {",
        "clearListState() {",
        "getGroupAggregates() {",
        "declareFavorites(store) {",
        "async loadFavorites() {",
        "defaultFavorite() {",
        "async saveFavorite(name, isDefault, isShared) {",
        "async deleteFavorite(id) {",
        "loadFromUrlParams(params) {",
        "serializeToUrlParams(params) {",
    )), True)
    scheck("search favorites model contract", all(mark in read("models/ir_filters.py") for mark in (
        '_inherit = "ir.filters"',
        "def app_get_favorites(self, model, action_id=None, **kwargs):",
        "def create_or_replace(self, vals=None, **kwargs):",
        '"is_default": bool(row.get("is_default"))',
        '"shared": bool(shared)',
        '"own": bool(own)',
    )) and "from . import ir_filters" in read("models/__init__.py")
           and "from . import models" in read("__init__.py"), True)
    scheck("search bar defers first emit until mounted", all(mark in search_js for mark in (
        'import { Component, onMounted, onWillStart, onWillUnmount, proxy, t, useProps } from "@odoo/owl";',
        "this._mounted = false;",
        "this._pendingEmit = false;",
        "onMounted(() => {",
        "this._mounted = true;",
        "if (!this._pendingEmit) return;",
        "this._pendingEmit = false;",
        "this.emit();",
        "emit() {",
        "if (!this._mounted) {",
        "this._pendingEmit = true;",
        'if (typeof this.props.onChange === "function") this.props.onChange(domain, info);',
    )) and search_js.index("if (!this._mounted) {") < search_js.index('if (typeof this.props.onChange === "function")'), True)
    set_query_body = manager.split("setSearchQuery(query) {", 1)[1].split("\n    }", 1)[0]
    scheck("search query write avoids reactive current", all(mark in set_query_body for mark in (
        "const current = this.stack.at(-1) || null;",
        "const admitted = admitSearchQuery(query);",
        "if (admitted) current.query = admitted;",
        "else delete current.query;",
        "this._writeAddress(current);",
    )) and "this.state.current" not in set_query_body, True)
    scheck("view search state restores from address", all(mark in views for mark in (
        "searchQuery: t.object().optional(),",
        "initialSearchQuery() {",
        "const raw = this.props.searchQuery;",
        "onSearchChange(domain, info) {",
        "writeSearchAddress(query) {",
        "try { this.action.setSearchQuery(query); }",
        "syncSearchAddressFromModel() {",
        "searchBridge: this.searchBridge,",
        "initialQuery: this.initialSearchQuery(),",
        "onChange: (domain, info) => this.onSearchChange(domain, info),",
    )) and all(mark in manager for mark in (
        "searchQuery: controller.query ? { ...controller.query } : {},",
        "searchQueryFromUrl(url)",
        "setSearchQuery(query) {",
    )) and all(mark in search_js for mark in (
        "favoriteStore(this.ormAdapter(), model, actionId, this.contextValue())",
        "this.props.searchBridge.model = this._state;",
        "search_default_",
        "model.loadFavorites()",
        "model.defaultFavorite()",
    )), True)
    scheck("search view context dependencies use a map", all(mark in read("static/src/js/web_form_meta.js") for mark in (
        "const contextFields = new Map();",
        "dependencyFields(filterDomain, fields, contextFields);",
        "const groupByNodes = [];",
        "groupByNodes.push({",
        "groupByNodes,",
    )), True)
    scheck("form discard is not blocked by pending onchange", all(mark in read("static/src/js/web_forms_pure.js") for mark in (
        "get operationBusy() { return Boolean(this.pending && !this.pendingOnchange); }",
        "// The in-flight onchange belongs to the abandoned draft; its reset identity",
        "if (this.pendingOnchange === job) {\n                this.pendingOnchange = undefined;\n                this.pending = false;\n            }",
    )) and all(mark in form for mark in (
        "return Boolean(this.state.saving || this.state.readonly || (this.record && this.record.operationBusy));",
        "if (this.record.draftVersion === version) this.state.error = errorText(error);",
        "await this.settleOnchange();",
    )), True)
    scheck("mail chatter mechanism mounts native component", all(mark in read("static/src/js/web_form_meta.js") for mark in (
        'reloadOnPost: archBoolean(attrs, "reload_on_post"),',
        'reloadOnActivity: archBoolean(attrs, "reload_on_activity"),',
        'reloadOnFollower: archBoolean(attrs, "reload_on_follower"),',
        'reloadOnAttachment: archBoolean(attrs, "reload_on_attachment"),',
        'openAttachments: archBoolean(attrs, "open_attachments"),',
        "function responseModelHasActivities(response, model)",
        "hasActivities: Boolean(options.hasActivities),",
        "hasActivities: responseModelHasActivities(response, model),",
    )) and all(mark in form for mark in (
        "function resolveNativeChatter(env)",
        'const NATIVE_CHATTER_MODULE = "@mail/chatter/web_portal_project/chatter";',
        'const NATIVE_CHATTER_PATCH_MODULE = "@mail/chatter/web/chatter_patch";',
        'if (!services || !services["mail.store"]) return null;',
        "this.nativeChatter = resolveNativeChatter(this.env);",
        'template = getTemplate("mail.Chatter");',
        "threadId: this.threadId,",
        "threadModel: this.threadModel,",
        "has_activities: this.hasActivities,",
        "saveRecord: () => (typeof form.chatterSaveRecord === \"function\" ? form.chatterSaveRecord() : Promise.resolve(false)),",
        "hasActivities() { return Boolean(this.meta?.view?.hasActivities); }",
        "async chatterSaveRecord() {",
    )) and 'from "@mail/' not in form and all(mark in views_xml_all for mark in (
        "this.usesNativeChatter ? 'form-chatter-slot o-mail-ChatterContainer o-mail-Form-chatter' : 'form-chatter-slot'",
        '<t t-component="this.chatterComponent" t-props="this.chatterProps"/>',
        '<div t-else="" class="appweb-chatter" role="note">Chatter</div>',
    )) and all(mark in read("static/src/css/web.css") for mark in (
        ".form-chatter-slot.o-mail-Form-chatter {",
        "max-width: 1180px;",
    )), True)


    # target="new" actions open over the current controller through the native
    # Dialog service; the main stack and address stay untouched.
    scheck("action dialog mechanism (target new)", all(mark in manager_pure for mark in (
        "export const DIALOG_SIZES = Object.freeze({",
        "export function actionDialogInfo(action, additionalContext) {",
        'bodyClass: action.type === "ir.actions.act_window" ? "o_act_window" : "",',
    )) and all(mark in manager for mark in (
        'import { Dialog } from "@web/core/dialog/dialog";',
        "export class ActionDialog extends Component",
        'static template = "webclient_next.ActionDialog";',
        "if (action.target === \"new\") return this._openActionDialog(controller, action, options);",
        "_openActionDialog(controller, action, options = {}) {",
        "dialogService.add(ActionDialog, {",
        "actionDialogInfo(action, options.additionalContext)",
        "_closeAction(onClose, infos) {",
        "return this._closeAction(options.onClose, action.infos);",
        "if (this.dialog === entry) this.dialog = null;",
        'loadActionMenus: action.target !== "new" && action.res_model !== "res.config.settings",',
    )) and all(mark in app_xml for mark in (
        't-name="webclient_next.ActionDialog"',
        '<Dialog t-props="this.dialogProps()">',
        't-component="this.props.ActionComponent" t-props="this.props.actionProps"',
    )) and all(mark in read("static/src/js/web_form_meta.js") for mark in (
        'close: archBoolean(attrs, "close", false),',
        "context: attrs.context || null,",
    )) and all(mark in form for mark in (
        "inDialog() { return Boolean(this.env && this.env.inDialog); }",
        "async closeDialog(params) {",
        "const close = this.env?.dialogData?.close;",
        "async saveAndClose() {",
        "hasFooterActions() {",
        "evaluateExpr(String(button.context), this.evalScope())",
        "/web/dataset/call_button/",
        "if (dialog) { await this.saveAndClose(); return; }",
        "await this.closeDialog();",
    )) and all(mark in views_xml_all for mark in (
        't-if="!this.inDialog()" t-component="this.components.RecordFormToolbar"',
        'this.inDialog() and !this.state.loading and !this.hasFooterActions()',
        't-on-click="() => this.saveAndClose()"',
    )), True)

    # The user menu "My Preferences" opens res.users.action_get in the dialog;
    # special="cancel" takes priority over the default object type; native
    # client tags such as reload_context are admitted.
    scheck("user preferences action dialog", all(mark in app for mark in (
        "async openPreferences() {",
        'const action = await this.rpc.call("res.users", "action_get", []);',
        "const description = { ...action, res_id: this.boot.userId };",
        "return await this.actionService.doAction(description, {});",
        "onPreferences: () => this.openPreferences(),",
    )) and all(mark in manager for mark in (
        'if (action.type === "ir.actions.client" && action.tag === "reload_context" && this._reloadPage()) {',
        "_reloadPage() {",
        "browser.location.reload();",
    )) and all(mark in form for mark in (
        'if (button.special === "cancel") { await this.discard(); return; }',
    )) and all(mark in read("static/src/js/web_form_meta.js") for mark in (
        'label: attrs.string || attrs.title || (attrs.special === "cancel" ? "" : attrs.name || ""),',
    )) and all(mark in pure for mark in (
        "const CLIENT_TAG_RE = /^(?:[a-z0-9_]+\\.)*[a-z][a-z0-9_]*$/;",
    )) and form.index('if (button.special === "cancel")') < form.index('if (button.buttonType === "object" && button.name) {'), True)

    # Local import/export graph integrity: every named symbol imported from a
    # sibling JS module must be exported by that module. This guards the
    # view/kernel split against a moved symbol silently becoming undefined.
    js_dir = ROOT / "static" / "src" / "js"
    js_files = list(js_dir.glob("*.js"))
    exports_map = {}
    for jf in js_files:
        jt = jf.read_text()
        ex = set(re.findall(r"^export\s+(?:async\s+)?(?:class|function|const|let)\s+(\w+)", jt, re.M))
        for em in re.finditer(r"export\s*\{([^}]*)\}\s*(?:from\s*\"[^\"]+\")?\s*;", jt, re.S):
            for x in em.group(1).split(","):
                if x.strip():
                    ex.add(x.strip().split(" as ")[-1].strip())
        exports_map[jf.name] = ex
    graph_errors = []
    for jf in js_files:
        jt = jf.read_text()
        for im in re.finditer(r"import\s*\{([^}]*)\}\s*from\s*\"\./([^\"]+)\";", jt, re.S):
            target = im.group(2)
            for x in im.group(1).split(","):
                if not x.strip():
                    continue
                orig = x.strip().split(" as ")[0].strip()
                if target not in exports_map:
                    graph_errors.append(f"{jf.name}: missing module {target}")
                elif orig not in exports_map[target]:
                    graph_errors.append(f"{jf.name}: '{orig}' not exported by {target}")
    scheck("js local import/export graph resolves", graph_errors, [])

    # Component tables use bare identifiers, so a class moved out of the file
    # without being imported silently becomes undefined at runtime. The graph
    # check above only verifies that imported symbols exist; this one verifies
    # that every symbol used in formComponents is imported or declared locally.
    form_js = read("static/src/js/web_view_form.js")
    fc_match = re.search(r"export const formComponents = Object\.freeze\(\{(.*?)\n\}\);", form_js, re.S)
    fc_entries = []
    if fc_match:
        fc_body = re.sub(r"//[^\n]*", "", fc_match.group(1))
        fc_entries = [x.strip() for x in fc_body.split(",") if x.strip()]
    fc_imported = set()
    for fc_im in re.finditer(r"import\s*\{([^}]*)\}\s*from\s*\"[^\"]+\";", form_js, re.S):
        for x in fc_im.group(1).split(","):
            if x.strip():
                fc_imported.add(x.strip().split(" as ")[-1].strip())
    fc_declared = set(re.findall(r"^export\s+(?:class|function|const|let)\s+(\w+)", form_js, re.M))
    fc_unresolved = [e for e in fc_entries if e not in fc_imported and e not in fc_declared]
    scheck("formComponents entries all imported or declared", fc_unresolved, [])

    # ESM syntax parse of every JS asset. The text/graph assertions above are
    # regex-based and cannot see a brace moved out of a class body. Parsing each
    # file as an ES module catches that exact defect class: `node --check` on a
    # .js path defaults to CommonJS and skips import/export syntax, so stdin with
    # --input-type=module is required. Skip cleanly if node is unavailable.
    node = shutil.which("node")
    if node:
        parse_errors = []
        for jf in js_files:
            proc = subprocess.run(
                [node, "--input-type=module", "--check"],
                input=jf.read_bytes(),
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            if proc.returncode != 0:
                parse_errors.append(f"{jf.name}: {proc.stderr.decode('utf-8', 'replace').splitlines()[0]}")
        scheck("js all files parse as ES modules", parse_errors, [])

    # Dead imports are a reliable smell of an incomplete extraction: a symbol
    # imported but neither referenced in the body nor re-exported. The three
    # kernel/widget/layout passes left 49 such imports behind (45 in form, 3 in
    # session, 1 in app); ESM tolerates them, but they hide the real dependency
    # surface. Re-exported symbols (both `export { X } from` and `export { X }`)
    # are intentionally excluded, as are side-effect imports. Checking every
    # JS asset keeps future extractions honest.
    dead_imports = []
    for jf in js_files:
        src = jf.read_text(encoding="utf-8")
        reexported = set()
        for m in re.finditer(r"export\s*\{([^}]*)\}\s*from\s*\"[^\"]+\";", src, re.S):
            for x in m.group(1).split(","):
                if x.strip():
                    reexported.add(x.strip().split(" as ")[-1].strip())
        for m in re.finditer(r"export\s*\{([^}]*)\}\s*;", src, re.S):
            for x in m.group(1).split(","):
                if x.strip():
                    reexported.add(x.strip().split(" as ")[-1].strip())
        body = re.sub(r"import\s*\{[^}]*\}\s*from\s*\"[^\"]+\";", "", src, flags=re.S)
        body = re.sub(r"export\s*\{[^}]*\}\s*from\s*\"[^\"]+\";", "", body, flags=re.S)
        for im in re.finditer(r"import\s*\{([^}]*)\}\s*from\s*\"([^\"]+)\";", src, re.S):
            for x in im.group(1).split(","):
                x = x.strip()
                if not x:
                    continue
                alias = x.split(" as ")[-1].strip()
                if alias in reexported:
                    continue
                if not re.search(r"\b" + re.escape(alias) + r"\b", body):
                    dead_imports.append(f"{jf.name}: {alias} <- {im.group(2)}")
    scheck("js no dead imports", dead_imports, [])


if __name__ == "__main__":
    run()
    print(f"webclient declaration gate replay: {len(CHECKS)} checks PASS")
    run_menu()
    print(f"webclient menu translation replay: {len(MENU_CHECKS)} checks PASS")
    run_action()
    run_client_result()
    print(f"webclient action translation replay: {len(ACTION_CHECKS)} checks PASS")
    run_bootstrap()
    print(f"webclient bootstrap wire replay: {len(BOOTSTRAP_CHECKS)} checks PASS")
    run_shell()
    print(f"webclient shell wiring replay: {len(SHELL_CHECKS)} checks PASS")