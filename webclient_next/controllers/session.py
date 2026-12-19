# SPDX-License-Identifier: MIT OR Apache-2.0
"""Session controller inheritance without replacement-only route aliases.

Odoo's native /web/session/logout invalidates the session and is used by the
replacement shell's sign-out forms; no separate route prefix is declared.
"""
from odoo.addons.web.controllers import session as web_session


class Session(web_session.Session):
    pass
