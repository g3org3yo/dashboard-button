"""Webapp Button (package id: dashboard-button) — backend routes.

Mounted by the Hermes server at ``/api/plugins/dashboard-button/`` and called
from ``desktop/plugin.js`` via ``ctx.rest(...)``.

Routes
------
GET /status -> {ok, up, state, mode, url, reason}
GET /link   -> {ok, mode, url, private, expires_in_seconds, sign_in}
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import APIRouter

router = APIRouter()


def _launch_home() -> Path:
    """Return the gateway launch profile home where the private control socket lives."""
    try:
        from hermes_cli.config import get_process_hermes_home
        return Path(get_process_hermes_home())
    except Exception:
        from hermes_constants import get_hermes_home
        return Path(get_hermes_home())


def _active_profile_name(requested: Optional[str] = None) -> Optional[str]:
    if requested:
        return requested
    try:
        from hermes_constants import get_hermes_home, hermes_home_key
        launch = _launch_home()
        current = Path(get_hermes_home())
        if hermes_home_key(current) != hermes_home_key(launch):
            from hermes_cli.profiles import get_active_profile_name
            return get_active_profile_name()
    except Exception:
        pass
    return None


def _control_query(verb: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    from hermes_cli.gateway_client import private_control_query

    payload = json.dumps({
        "protocol": 1,
        "id": 1,
        "verb": verb,
        "params": params or {},
    }).encode("utf-8") + b"\n"
    raw = private_control_query(_launch_home(), payload)
    data = json.loads(raw.decode("utf-8"))
    if not data.get("ok"):
        raise RuntimeError(data.get("error") or f"control verb {verb!r} failed")
    result = data.get("result")
    return result if isinstance(result, dict) else {}


def _standalone_dashboard_record():
    """Fallback probe for standalone ``hermes dashboard`` when gateway webapp is off."""
    from gateway import host_rendezvous as hr
    from hermes_cli.url_utils import format_url_host

    for role in ("dashboard", "webapp"):
        record = hr.read_record(role)
        if record is None:
            continue
        identity = hr.probe_owner(record)
        if identity and identity.get("servesSpa"):
            origin = f"http://{format_url_host(hr.dial_host(record))}:{record.port}"
            return record, origin
    return None, None


@router.get("/status")
def status() -> Dict[str, Any]:
    try:
        res = _control_query("webapp-status")
        state = str(res.get("state") or "unknown")
        url = res.get("url") or ""
        reason = res.get("reason") or ""
        if state != "off":
            return {
                "ok": True,
                "up": state == "serving",
                "state": state,
                "mode": "webapp",
                "url": url,
                "reason": reason,
            }
    except Exception as exc:
        gw_err = str(exc)
    else:
        gw_err = ""

    record, origin = _standalone_dashboard_record()
    if record is not None and origin:
        return {
            "ok": True,
            "up": True,
            "state": "serving",
            "mode": "dashboard",
            "url": origin,
            "reason": "",
        }

    return {
        "ok": True,
        "up": False,
        "state": "off",
        "mode": "webapp",
        "url": "",
        "reason": gw_err or "Webapp is disabled or stopped.",
    }


@router.get("/link")
def link(profile: Optional[str] = None) -> Dict[str, Any]:
    prof = _active_profile_name(profile)
    params = {"profile": prof} if prof else {}
    try:
        res = _control_query("webapp-launch", params)
        url = res.get("url")
        if url:
            return {
                "ok": True,
                "mode": "webapp",
                "url": url,
                "private": res.get("private"),
                "expires_in_seconds": res.get("expires_in_seconds"),
                "sign_in": bool(res.get("sign_in", False)),
            }
    except Exception as exc:
        gw_err = str(exc)
    else:
        gw_err = "webapp-launch returned no URL"

    # Fallback: standalone `hermes dashboard` rendezvous window ticket
    try:
        record, origin = _standalone_dashboard_record()
        if record is not None and origin:
            import httpx
            from gateway import host_rendezvous as hr
            from hermes_cli.web_routers.webapp import WINDOW_TICKET_TTL_SECONDS, launch_link

            token = hr.read_token(record.role)
            if token:
                ans = httpx.post(
                    f"{origin}/api/webapp/window-ticket",
                    headers={"X-Hermes-Session-Token": token},
                    timeout=5.0,
                    trust_env=False,
                )
                if ans.status_code == 200:
                    ticket = ans.json()["ticket"]
                    query = f"?profile={prof}" if prof else ""
                    return {
                        "ok": True,
                        "mode": "dashboard",
                        "url": launch_link(origin, ticket, query),
                        "private": False,
                        "expires_in_seconds": WINDOW_TICKET_TTL_SECONDS,
                        "sign_in": False,
                    }
    except Exception as exc:
        return {"ok": False, "error": f"{gw_err}; standalone fallback failed: {exc}"}

    return {"ok": False, "error": gw_err}
