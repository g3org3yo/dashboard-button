"""Webapp Button (package id: dashboard-button) — the agent half of the plugin.

The plugin's active logic lives in two halves:
* ``dashboard/plugin_api.py`` — backend routes mounted at ``/api/plugins/dashboard-button/``
  to query Webapp / Dashboard status and mint one-use sign-in launch links.
* ``desktop/plugin.js`` — desktop UI half (``Webapp`` statusbar chip + sidebar launcher).
"""

__version__ = "1.2.0"


def register(ctx) -> None:  # noqa: ARG001 - loader contract, nothing to register
    """No tools, no hooks: the plugin's surface is the dashboard + desktop half."""
    return None
