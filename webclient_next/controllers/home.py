# SPDX-License-Identifier: MIT OR Apache-2.0
"""Replacement web-client shell for the restored WebClient Next client.

Odoo's controllers keep ownership of databases, sessions, authentication and
the lazy QWeb response. These overrides only change the rendered template and
inject the bounded JSON that ``boot()`` / ``readBootPage`` admit. All wire
decisions live in the Odoo-free ``models/web_bootstrap_pure.py``.
"""
from markupsafe import Markup

from odoo.http import request, route
from odoo.addons.web.controllers import home as web_home

from ..models import web_bootstrap_pure as wire

SHELL_TEMPLATE = "webclient_next.webclient_shell"
DEFAULT_REDIRECT = "/web"


def _locale():
    env = request.env
    code = env.context.get("lang") or "en_US"
    lang = env["res.lang"]._lang_get(code) or env["res.lang"]._lang_get("en_US")
    return {
        "lang": code,
        "tz": env.context.get("tz") or env.user.tz or "UTC",
        "direction": lang.direction or "ltr",
        "date_format": lang.date_format or "%m/%d/%Y",
        "time_format": lang.time_format or "%H:%M:%S",
        "decimal_point": lang.decimal_point if isinstance(lang.decimal_point, str) else ".",
        "thousands_sep": lang.thousands_sep if isinstance(lang.thousands_sep, str) else "",
        "grouping": lang.grouping if isinstance(lang.grouping, str) else "[3,0]",
    }


def _company_rows(session_info):
    allowed = (session_info.get("user_companies") or {}).get("allowed_companies") or {}
    rows = [
        {"id": row.get("id"), "name": row.get("name"), "parent_id": row.get("parent_id") or None}
        for row in allowed.values()
    ]
    if not rows:
        rows = [
            {"id": company.id, "name": company.name, "parent_id": company.parent_id.id or None}
            for company in request.env.user.company_ids
        ]
    rows.sort(key=lambda row: row["id"] if isinstance(row["id"], int) else 0)
    return rows


def _bootstrap_payload(session_info, portal=False):
    env = request.env
    user = env.user
    active = list(env.context.get("allowed_company_ids") or [])
    current = (session_info.get("user_companies") or {}).get("current_company") or user.company_id.id
    rows, current, allowed, active = wire.company_ids(_company_rows(session_info), active, current)
    actions = None
    if portal:
        actions = [
            {"id": action.id, "name": action.name, "tag": action.tag}
            for action in env["ir.actions.client"].search(
                [("tag", "=like", "webclient_next.%")], limit=wire.MAX_ACTIONS, order="id"
            )
        ]
    return wire.bootstrap_payload(
        registry_version=str(env.registry.registry_sequence),
        asset_version=str(session_info.get("registry_hash") or env.registry.registry_sequence),
        uid=session_info.get("uid") or user.id,
        name=session_info.get("name") or user.name,
        internal=not portal,
        companies=rows,
        current_company_id=current,
        allowed_company_ids=allowed,
        active_company_ids=active,
        locale=_locale(),
        csrf=request.csrf_token(),
        portal_actions=actions,
    )


def _frontend_session_info():
    try:
        return request.env["ir.http"].get_frontend_session_info()
    except Exception:
        return {}


def _shell(response, login=False, portal=False, redirect=None):
    """Swap Odoo's rendered page for the restored client's shell."""
    if not getattr(response, "is_qweb", False):
        return response
    qcontext = response.qcontext or {}
    response.qcontext = qcontext
    session_info = qcontext.get("session_info") or (_frontend_session_info() if login else {})
    try:
        if login:
            payload = wire.login_payload(
                csrf=request.csrf_token(),
                redirect=wire.safe_redirect(redirect) or DEFAULT_REDIRECT,
                error=qcontext.get("error") if isinstance(qcontext.get("error"), str) else None,
            )
            bootstrap_json, login_json = None, Markup(wire.encode_payload(payload))
        else:
            bootstrap_json = Markup(wire.encode_payload(_bootstrap_payload(session_info, portal=portal)))
            login_json = None
    except ValueError:
        # A refused payload degrades to a client-visible status page, never to
        # malformed JSON or an unhandled server error.
        bootstrap_json, login_json = Markup('{"wire_major":0}'), None
    qcontext.update({
        "shell_login": login if login_json else False,
        "bootstrap_json": bootstrap_json,
        "login_json": login_json,
        "session_info": session_info,
        "color_scheme": qcontext.get("color_scheme") or "light",
    })
    response.template = SHELL_TEMPLATE
    qcontext["response_template"] = SHELL_TEMPLATE
    for header, value in wire.shell_headers().items():
        response.headers[header] = value
    return response


class Home(web_home.Home):

    @route()
    def web_client(self, s_action=None, **kw):
        return _shell(super().web_client(s_action, **kw))

    @route()
    def web_login(self, redirect=None, **kw):
        """Odoo keeps the credential/captcha/signup flow; only the page is ours."""
        return _shell(super().web_login(redirect=redirect, **kw), login=True, redirect=redirect)

    @route()
    def login_successful_external_user(self, **kwargs):
        """Portal users land on the portal branch of the replacement shell."""
        qcontext = {"session_info": request.env["ir.http"].session_info()}
        return _shell(request.render(SHELL_TEMPLATE, qcontext), portal=True)
