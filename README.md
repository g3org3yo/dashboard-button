# Webapp Button — Hermes desktop plugin

[![release](https://img.shields.io/github/v/release/g3org3yo/dashboard-button?label=download)](https://github.com/g3org3yo/dashboard-button/releases/latest)

One-click access to the **Hermes Webapp** (or standalone Dashboard) from the Hermes Desktop app — opens a freshly signed-in browser tab directly in the workspace menu.

> Package slug remains `dashboard-button` for seamless `hermes plugins update dashboard-button` and catalog compatibility; the plugin and UI labels are **Webapp Button** / **Webapp**.

**[Install in Hermes](hermes://plugin/install?repo=g3org3yo/dashboard-button)** — or paste the link below into a chat / browser address bar on the machine running Hermes Desktop:

```
hermes://plugin/install?repo=g3org3yo/dashboard-button
```

## What it gives you

- **Statusbar chip "Webapp"** — live status dot (green: online · amber: starting · red: offline). Clicking it mints a one-use sign-in launch ticket via `ctx.rest('/link')` and opens the Hermes Webapp directly in your default browser, already signed in.
- **Sidebar row "Webapp"** (`/webapp`) — displays live Webapp status, mode (`webapp` or standalone `dashboard`), bound address, **Open Webapp in Browser**, **Copy sign-in link**, and an optional auto-open toggle.
- **No hardcoded ports, no unauthenticated sign-in gate** — queries the running gateway's `webapp-status` / `webapp-launch` control verbs (with automatic fallback to standalone `hermes dashboard` via `host_rendezvous` window tickets).

## Requirements

- Hermes **desktop** `>= 0.21.2` (earlier 0.20.x builds fail to load *any* on-disk desktop plugin; see the note below).
- Either:
  - Hermes **Webapp** enabled on the gateway (`webapp.enabled: true` in `config.yaml`, standard in Hermes `v1.0.7+`), or
  - standalone `hermes dashboard` running (for example via the optional watchdog).

### Why 0.21.2 and not 0.20.x

On 0.20.x the app captured the plugin-SDK namespaces at module scope, before the module defining them had run, so the app's **own** plugin loader threw `Cannot convert undefined or null to object` and every desktop plugin showed `failed` — before any plugin code ran. That is fixed upstream (commit `6c3d4a4af70`, *resolve plugin SDK namespaces lazily*), first shipped in **0.21.2**, so this plugin simply requires that version instead of shipping a workaround.

### Why Webapp opens in the browser instead of an iframe

Hermes Webapp (`v1.0.7+`) enforces `Content-Security-Policy: frame-ancestors 'none'` and single-use launch tickets (`/webapp/launch#ticket=...`), so browsers and Electron refuse to embed it in an `<iframe>`. Webapp Button handles the ticket exchange automatically via its authenticated `dashboard/plugin_api.py` routes and opens the signed-in session in your browser.

## Install

1. Click the install link above (opens Hermes Desktop with a confirmation dialog), or in the app: **Settings → Plugins → Install from Git** and paste `g3org3yo/dashboard-button` — or from a terminal:

   ```bash
   hermes plugins install g3org3yo/dashboard-button --enable
   ```
2. **Turn the desktop half on**: **Settings → Plugins → Desktop plugins** → enable *dashboard-button* (**Webapp Button**).
3. The **Webapp** sidebar row and **Webapp** statusbar chip appear immediately.

To replace an existing install: `hermes://plugin/install?repo=g3org3yo/dashboard-button&force=1`.

## Layout

```
plugin.yaml              manifest (id: dashboard-button, version, requires_hermes, tags)
__init__.py              agent half — intentionally empty, registers nothing
dashboard/manifest.json  hidden dashboard manifest mounting plugin_api.py
dashboard/plugin_api.py  authenticated routes: GET /status and GET /link
desktop/plugin.js        desktop half: "Webapp" sidebar launcher + "Webapp" statusbar chip
companion/               optional Windows auto-start watchdog for standalone `hermes dashboard`
```

The repo is a **single package for both halves**: `plugin.yaml` + `__init__.py` + `dashboard/` provide the gateway-mounted `/api/plugins/dashboard-button/` endpoints, and `desktop/plugin.js` provides the Desktop UI. `hermes plugins validate .` runs the same gates the catalog uses (manifest, capability probe, security scan, desktop surface) and passes.

## Auto-start watchdog (optional, Windows, standalone `hermes dashboard`)

If you run standalone `hermes dashboard` instead of gateway `webapp.enabled: true`, [`companion/dashboard_watchdog.py`](companion/dashboard_watchdog.py) starts `hermes dashboard` whenever the port is down and stays silent when everything is fine. It uses an atomic `O_EXCL` lockfile so concurrent scheduler ticks never double-boot.

## Development

The desktop half is a single plain-ESM file ([`desktop/plugin.js`](desktop/plugin.js)) using `@hermes/plugin-sdk` (`ctx.rest`, `ctx.os`, `ctx.storage`).

## License

MIT — see [LICENSE](LICENSE).
