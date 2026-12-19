# SPDX-License-Identifier: MIT OR Apache-2.0
"""Statement-free bootstrap wire builder for the replacement web client.

The controller reads Odoo's own session/company/locale data and hands plain
values to this module; the output is the bounded JSON payload that
`#app-bootstrap` / `#app-login` carry for `boot()` / `readBootPage`.
No Odoo import: the whole page contract replays offline.
"""
import json

BOOTSTRAP_WIRE_MAJOR = 1
MAX_JSON_BYTES = 65536
MAX_COMPANIES = 64
MAX_ACTIONS = 64
MAX_NAME_BYTES = 256
MAX_TOKEN_BYTES = 512
MAX_VERSION_BYTES = 128
MAX_REDIRECT_BYTES = 2048
LOCALE_KEYS = (
    "lang", "tz", "direction", "date_format", "time_format",
    "decimal_point", "thousands_sep", "grouping",
)
# Odoo's native web client routes (addons/web/controllers/home.py) and the
# controller methods that render its pages. A complete replacement owns all of
# them: the shell overrides each method with @route(). No separate route
# prefix is declared. These are declaration contracts, not routing logic.
NATIVE_WEBCLIENT_ROUTES = (
    "/web", "/odoo", "/odoo/<path:subpath>", "/scoped_app/<path:subpath>",
    "/web/login", "/web/login_successful",
)
NATIVE_WEBCLIENT_METHODS = ("web_client", "web_login", "login_successful_external_user")
SHELL_HEADERS = {"X-Frame-Options": "DENY", "Cache-Control": "no-store"}


def _bytes(value):
    return len(value.encode("utf-8"))


def _text(value, field, limit=MAX_NAME_BYTES):
    if not isinstance(value, str) or not value.strip() or _bytes(value) > limit:
        raise ValueError("Invalid %s." % field)
    return value


def _optional_text(value, field, limit=MAX_NAME_BYTES):
    if value is None:
        return None
    return _text(value, field, limit)


def _positive(value, field):
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0 or value >= 2 ** 63:
        raise ValueError("Invalid %s." % field)
    return value


def _ids(value, field, limit=MAX_COMPANIES):
    if not isinstance(value, (list, tuple)) or not value or len(value) > limit:
        raise ValueError("Invalid %s." % field)
    ids = [_positive(item, field) for item in value]
    if len(set(ids)) != len(ids):
        raise ValueError("Duplicate %s." % field)
    return list(ids)


def parse_grouping(raw):
    """Accept a bounded int list or Odoo's ``res.lang.grouping`` selection string."""
    if isinstance(raw, str):
        if not (raw.startswith("[") and raw.endswith("]")) or _bytes(raw) > 64:
            raise ValueError("Invalid locale grouping.")
        body = raw[1:-1].strip()
        parts = [] if not body else body.split(",")
        if any(not part.strip().isdigit() for part in parts):
            raise ValueError("Invalid locale grouping.")
        raw = [int(part.strip()) for part in parts]
    if not isinstance(raw, (list, tuple)) or len(raw) > 8 or any(
        isinstance(item, bool) or not isinstance(item, int) or item < 0 or item > 1000
        for item in raw
    ):
        raise ValueError("Invalid locale grouping.")
    return list(raw)


def _separator(value, field):
    # Odoo's decimal/thousands separators may legitimately be blank or a space.
    if not isinstance(value, str) or _bytes(value) > 16:
        raise ValueError("Invalid locale %s." % field)
    return value


def company_ids(companies, active, current):
    """Return the closed company context for the bootstrap payload.

    ``companies`` are the user's allowed company rows, ``active`` the current
    allowed_company_ids and ``current`` the default company id. Truncation,
    de-duplication, parent pruning and current-company membership are decided
    here so the controller only forwards plain values.
    """
    rows = _companies(companies)
    ids = [row["id"] for row in rows]
    current_id = current if not isinstance(current, bool) and current in ids else ids[0]
    active_ids = []
    for item in active if isinstance(active, (list, tuple)) else []:
        if not isinstance(item, bool) and item in ids and item not in active_ids and len(active_ids) < MAX_COMPANIES:
            active_ids.append(item)
    if current_id not in active_ids:
        active_ids.insert(0, current_id)
    active_ids = active_ids[:MAX_COMPANIES]
    for row in rows:
        if row["parent_id"] not in ids:
            row["parent_id"] = None
    return rows, current_id, ids, active_ids


def _locale(value):
    if not isinstance(value, dict):
        raise ValueError("Invalid bootstrap locale.")
    result = {}
    for key in ("lang", "tz", "date_format", "time_format"):
        result[key] = _text(value.get(key), "locale " + key, 128)
    result["decimal_point"] = _separator(value.get("decimal_point"), "decimal_point")
    result["thousands_sep"] = _separator(value.get("thousands_sep"), "thousands_sep")
    direction = value.get("direction")
    if direction not in ("ltr", "rtl"):
        raise ValueError("Invalid locale direction.")
    result["direction"] = direction
    result["grouping"] = parse_grouping(value.get("grouping"))
    return result


def _companies(value) -> list[dict[str, int | str | None]]:
    if not isinstance(value, (list, tuple)) or not value or len(value) > MAX_COMPANIES:
        raise ValueError("Invalid bootstrap companies.")
    result: list[dict[str, int | str | None]] = []
    for row in value:
        if not isinstance(row, dict):
            raise ValueError("Invalid bootstrap company.")
        parent = row.get("parent_id")
        result.append({
            "id": _positive(row.get("id"), "company id"),
            "name": _text(row.get("name"), "company name"),
            "parent_id": None if parent in (None, False) else _positive(parent, "parent company id"),
        })
    if len({row["id"] for row in result}) != len(result):
        raise ValueError("Duplicate company id.")
    return result


def bootstrap_payload(
    registry_version, asset_version, uid, name, internal, companies,
    current_company_id, allowed_company_ids, active_company_ids, locale,
    csrf, thread_reconnect_ms=None, portal_actions=None,
):
    """Build the exact `#app-bootstrap` payload admitted by readBootstrap."""
    if not isinstance(internal, bool):
        raise ValueError("Invalid bootstrap identity.")
    registry = _text(registry_version, "registry version", MAX_VERSION_BYTES)
    asset = _text(asset_version, "asset version", MAX_VERSION_BYTES)
    identity = {
        "uid": _positive(uid, "user id"),
        "name": _text(name, "user name"),
        "internal": internal,
    }
    company_rows = _companies(companies)
    current = _positive(current_company_id, "current company id")
    allowed = _ids(allowed_company_ids, "allowed companies")
    active = _ids(active_company_ids, "active companies")
    locale_values = _locale(locale)
    payload = {
        "wire_major": BOOTSTRAP_WIRE_MAJOR,
        "registry_version": registry,
        "asset_version": asset,
        "identity": identity,
        "companies": company_rows,
        "current_company_id": current,
        "allowed_company_ids": allowed,
        "active_company_ids": active,
        "locale": locale_values,
        "csrf": {"logout": _text(csrf, "session token", MAX_TOKEN_BYTES)},
    }
    ids = {row["id"] for row in company_rows}
    if current not in ids or current not in allowed or current not in active:
        raise ValueError("Invalid company context.")
    if any(item not in allowed for item in active):
        raise ValueError("Invalid company context.")
    if thread_reconnect_ms is not None:
        if not isinstance(thread_reconnect_ms, (list, tuple)) or len(thread_reconnect_ms) != 2:
            raise ValueError("Invalid thread reconnect policy.")
        low, high = (_positive(item, "thread reconnect delay") for item in thread_reconnect_ms)
        if high < low:
            raise ValueError("Invalid thread reconnect policy.")
        payload["thread_reconnect_ms"] = [low, high]
    if internal and portal_actions is not None:
        raise ValueError("An internal bootstrap cannot carry portal actions.")
    if not internal:
        if not isinstance(portal_actions, (list, tuple)) or not portal_actions or len(portal_actions) > MAX_ACTIONS:
            raise ValueError("Invalid portal actions.")
        actions = []
        for row in portal_actions:
            if not isinstance(row, dict):
                raise ValueError("Invalid portal action.")
            actions.append({
                "id": _positive(row.get("id"), "portal action id"),
                "name": _text(row.get("name"), "portal action name"),
                "tag": _text(row.get("tag"), "portal action tag", 64),
            })
        if len({row["id"] for row in actions}) != len(actions):
            raise ValueError("Duplicate portal action id.")
        payload["portal_actions"] = actions
    return payload


def login_payload(csrf, redirect, error=None, external_label=None, can_link_external=None):
    """Build the exact `#app-login` payload admitted by readLoginPage."""
    target = safe_redirect(redirect)
    if target is None:
        raise ValueError("Invalid sign-in redirect.")
    payload: dict[str, object] = {
        "csrf": _text(csrf, "CSRF token", MAX_TOKEN_BYTES),
        "redirect": target,
        "error": _optional_text(error, "login error", 1024),
    }
    label = _optional_text(external_label, "external sign-in provider", 256)
    if label is not None:
        payload["external_label"] = label
    if can_link_external is not None:
        if not isinstance(can_link_external, bool) or label is None:
            raise ValueError("Invalid external sign-in policy.")
        payload["can_link_external"] = can_link_external
    return payload


def safe_redirect(raw):
    """Local, bounded, same-site redirect target or None (no scheme/host)."""
    if not isinstance(raw, str) or not raw.startswith("/") or raw.startswith("//"):
        return None
    if _bytes(raw) > MAX_REDIRECT_BYTES or any(char in raw for char in ("\\", "\r", "\n", "\x00")):
        return None
    if ".." in raw.split("/"):
        return None
    return raw


def shell_path(raw):
    """True when a native SPA subpath can safely reuse the shell page."""
    if raw is None:
        return True
    if not isinstance(raw, str) or _bytes(raw) > MAX_REDIRECT_BYTES:
        return False
    if any(char in raw for char in ("\\", "\r", "\n", "\x00")) or "//" in raw:
        return False
    return ".." not in raw.split("/")


def replacement_route_coverage(methods):
    """Native webclient rendering methods not overridden by the shell."""
    if not isinstance(methods, (list, tuple, set, frozenset)):
        return list(NATIVE_WEBCLIENT_METHODS)
    covered = {name for name in methods if isinstance(name, str)}
    return [name for name in NATIVE_WEBCLIENT_METHODS if name not in covered]


def shell_headers():
    """Security headers Odoo's web_client puts on the webclient page."""
    return dict(SHELL_HEADERS)


def encode_payload(payload):
    """Serialize a payload for a `Markup`-rendered JSON script element."""
    try:
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    except (TypeError, ValueError) as error:
        raise ValueError("Bootstrap payload is not serializable.") from error
    text = text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    text = text.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    if _bytes(text) > MAX_JSON_BYTES:
        raise ValueError("Bootstrap payload is too large.")
    return text
