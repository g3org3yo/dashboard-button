/**
 * Hermes desktop plugin: "Webapp Button" (package id: dashboard-button).
 *
 * One-click access to the Hermes Webapp (or standalone Dashboard) from the
 * Hermes Desktop app:
 *   - Statusbar chip "Webapp" with a live status dot: mints a fresh one-use
 *     sign-in launch link via `/api/plugins/dashboard-button/link` (`ctx.rest`)
 *     and opens it in your default browser already signed in to the Webapp menu.
 *   - Sidebar row "Webapp" (`/webapp`): shows live Webapp status, URL,
 *     one-click "Open Webapp in Browser" and "Copy sign-in link" actions, plus
 *     an optional auto-open toggle (since Hermes 1.0.7+ Webapp enforces
 *     `Content-Security-Policy: frame-ancestors 'none'` and single-use launch
 *     tickets, it cannot be embedded in an iframe).
 *
 * Plain ESM, loaded uncompiled — UI is jsx() calls, not JSX syntax.
 * Only these imports resolve: @hermes/plugin-sdk, react, react/jsx-runtime.
 */
import { cn, haptic, host, ROUTES_AREA, SIDEBAR_NAV_AREA, STATUSBAR_AREAS } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'
import { useCallback, useEffect, useRef, useState } from 'react'

const ID = 'dashboard-button'
const ROUTE_PATH = '/webapp'
const POLL_MS = 5000
const CHIP_POLL_MS = 10000
const START_WAIT_TRIES = 40 // ~2 min max wait while Webapp is starting

let os = null
let rest = null
let storage = null

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isMountError(err) {
  const msg = String((err && err.message) || err || '')
  return msg.includes('404') || msg.toLowerCase().includes('not found')
}

async function apiGet(path) {
  if (typeof rest !== 'function') {
    throw new Error('Plugin REST bridge is unavailable in this host.')
  }
  return rest(path)
}

async function fetchStatus() {
  return apiGet('/status')
}

async function fetchLaunchLink() {
  const res = await apiGet('/link')
  if (!res || !res.ok || !res.url) {
    throw new Error((res && res.error) || 'Could not obtain a Webapp launch link.')
  }
  return res
}

async function openUrlExternal(url) {
  if (os && typeof os.openExternal === 'function') {
    const ok = await os.openExternal(url)
    if (ok !== false) return true
  }
  // Inside a browser Webapp tab, Electron os.openExternal returns false; fall back to window.open.
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    const win = window.open(url, '_blank', 'noopener')
    if (win) return true
  }
  return false
}

async function openInBrowser() {
  haptic('tap')
  try {
    let st = await fetchStatus()
    if (!st.up && st.state === 'starting') {
      host.notify({
        kind: 'info',
        message: 'Hermes Webapp is starting — it will open automatically once ready.'
      })
      for (let i = 0; i < START_WAIT_TRIES; i++) {
        await sleep(3000)
        st = await fetchStatus()
        if (st.up || st.state === 'off') break
      }
    }
    if (!st.up) {
      host.notify({
        kind: 'error',
        message:
          st.reason ||
          'Hermes Webapp is not running. Enable `webapp.enabled: true` in config.yaml and restart the gateway.'
      })
      return false
    }
    const link = await fetchLaunchLink()
    const opened = await openUrlExternal(link.url)
    if (!opened) {
      host.notify({ kind: 'error', message: 'Could not open the browser automatically.' })
      return false
    }
    return true
  } catch (err) {
    if (isMountError(err)) {
      host.notify({
        kind: 'error',
        message:
          'Webapp Button backend is not loaded yet. Enable `dashboard-button` in Settings -> Plugins and restart the backend.'
      })
    } else {
      host.notify({ kind: 'error', message: String((err && err.message) || err) })
    }
    return false
  }
}

/** {state: 'checking'|'up'|'starting'|'down'|'nomount', data, error, refresh} */
function useWebappStatus(pollMs) {
  const [state, setState] = useState('checking')
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tick, setTick] = useState(0)

  const refresh = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    let alive = true
    let timer = null

    const probe = async () => {
      try {
        const res = await fetchStatus()
        if (!alive) return
        setData(res)
        setError(null)
        if (res && res.up) {
          setState('up')
        } else if (res && res.state === 'starting') {
          setState('starting')
        } else {
          setState('down')
        }
      } catch (err) {
        if (!alive) return
        setError(String((err && err.message) || err))
        setState(isMountError(err) ? 'nomount' : 'down')
      }
      if (alive) timer = setTimeout(probe, pollMs)
    }

    probe()
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
    }
  }, [pollMs, tick])

  return { state, data, error, refresh }
}

function WebappChip() {
  const { state, data } = useWebappStatus(CHIP_POLL_MS)
  const dot =
    state === 'up'
      ? 'bg-(--ui-success)'
      : state === 'starting'
        ? 'bg-amber-400'
        : state === 'down' || state === 'nomount'
          ? 'bg-(--ui-danger,#f87171)'
          : 'bg-(--ui-text-quaternary)'

  const title =
    state === 'up'
      ? `Open Hermes Webapp (${(data && data.url) || 'signed in'}) in browser`
      : state === 'nomount'
        ? 'Webapp Button backend not loaded (click for details)'
        : 'Hermes Webapp is offline (click to check)'

  return jsx('button', {
    type: 'button',
    title,
    className: cn(
      'inline-flex h-full items-center gap-1.5 px-1.5 text-[0.6875rem] transition-colors',
      'text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-foreground'
    ),
    onClick: openInBrowser,
    children: [
      jsx('span', { className: cn('inline-block h-1.5 w-1.5 rounded-full', dot) }),
      'Webapp'
    ]
  })
}

function readAutoOpen() {
  try {
    if (storage && typeof storage.get === 'function') {
      return Boolean(storage.get('autoOpen'))
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem('hermes.plugin.dashboard-button.autoOpen') === '1'
    }
  } catch {}
  return false
}

function writeAutoOpen(val) {
  try {
    if (storage && typeof storage.set === 'function') {
      storage.set('autoOpen', Boolean(val))
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('hermes.plugin.dashboard-button.autoOpen', val ? '1' : '0')
    }
  } catch {}
}

function WebappPage() {
  const { state, data, error, refresh } = useWebappStatus(POLL_MS)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [autoOpen, setAutoOpen] = useState(readAutoOpen)
  const didAutoOpen = useRef(false)

  useEffect(() => {
    if (autoOpen && state === 'up' && !didAutoOpen.current) {
      didAutoOpen.current = true
      openInBrowser()
    }
  }, [autoOpen, state])

  const handleOpen = async () => {
    setBusy(true)
    try {
      await openInBrowser()
    } finally {
      setBusy(false)
    }
  }

  const handleCopyLink = async () => {
    haptic('tap')
    try {
      const link = await fetchLaunchLink()
      let ok = false
      if (os && typeof os.writeClipboard === 'function') {
        ok = (await os.writeClipboard(link.url)) !== false
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(link.url)
        ok = true
      }
      if (ok) {
        setCopied(true)
        setTimeout(() => setCopied(false), 3000)
        host.notify({
          kind: 'info',
          message: 'Copied one-use sign-in link (valid for 60 seconds).'
        })
      } else {
        host.notify({ kind: 'error', message: 'Could not write to clipboard.' })
      }
    } catch (err) {
      host.notify({ kind: 'error', message: String((err && err.message) || err) })
    }
  }

  const toggleAutoOpen = () => {
    const next = !autoOpen
    setAutoOpen(next)
    writeAutoOpen(next)
    haptic('tap')
  }

  const statusText =
    state === 'up'
      ? 'Online'
      : state === 'starting'
        ? 'Starting…'
        : state === 'nomount'
          ? 'Backend not loaded'
          : state === 'down'
            ? 'Offline'
            : 'Checking…'

  const statusTone =
    state === 'up'
      ? 'text-(--ui-success)'
      : state === 'starting'
        ? 'text-amber-400'
        : state === 'down' || state === 'nomount'
          ? 'text-(--ui-danger,#f87171)'
          : 'text-(--ui-text-tertiary)'

  return jsxs('div', {
    className: 'flex h-full w-full min-h-0 flex-col',
    children: [
      jsxs('div', {
        className:
          'flex shrink-0 items-center justify-between gap-2 border-b border-(--ui-stroke-secondary) px-4 py-2 text-xs',
        children: [
          jsxs('span', {
            className: 'flex items-center gap-2 font-medium text-(--ui-text-secondary)',
            children: [
              'Hermes Webapp',
              jsx('span', {
                'data-testid': 'dbg-status',
                className: cn('rounded bg-(--chrome-action-hover) px-1.5 py-0.5 font-normal', statusTone),
                children: statusText
              })
            ]
          }),
          jsx('button', {
            type: 'button',
            className:
              'rounded px-2 py-1 text-(--ui-text-tertiary) transition-colors hover:bg-(--chrome-action-hover) hover:text-foreground',
            onClick: refresh,
            children: 'Refresh'
          })
        ]
      }),
      jsxs('div', {
        className: 'flex flex-1 flex-col items-center justify-center p-6',
        children: [
          jsxs('div', {
            className:
              'w-full max-w-lg rounded-lg border border-(--ui-stroke-secondary) bg-(--ui-surface-secondary,transparent) p-5 text-xs',
            children: [
              jsx('div', {
                className: 'text-sm font-medium text-foreground',
                children: 'Webapp Button'
              }),
              jsx('div', {
                className: 'mt-1.5 leading-relaxed text-(--ui-text-tertiary)',
                children:
                  'Opens the Hermes Webapp in your browser with a fresh single-use sign-in ticket so you land directly in the workspace menu.'
              }),
              jsxs('div', {
                className: 'mt-4 space-y-1.5 rounded border border-(--ui-stroke-secondary) px-3 py-2.5',
                children: [
                  jsxs('div', {
                    className: 'flex items-center justify-between gap-4',
                    children: [
                      jsx('span', { className: 'text-(--ui-text-tertiary)', children: 'Status' }),
                      jsx('span', { className: cn('font-medium', statusTone), children: statusText })
                    ]
                  }),
                  jsxs('div', {
                    className: 'flex items-center justify-between gap-4',
                    children: [
                      jsx('span', { className: 'text-(--ui-text-tertiary)', children: 'Mode' }),
                      jsx('span', {
                        className: 'text-(--ui-text-secondary)',
                        children: (data && data.mode) || 'webapp'
                      })
                    ]
                  }),
                  jsxs('div', {
                    className: 'flex items-center justify-between gap-4',
                    children: [
                      jsx('span', { className: 'text-(--ui-text-tertiary)', children: 'Address' }),
                      jsx('span', {
                        className: 'font-mono text-(--ui-text-secondary)',
                        children: (data && data.url) || '—'
                      })
                    ]
                  })
                ]
              }),
              state === 'nomount'
                ? jsxs('div', {
                    className:
                      'mt-4 rounded border border-(--ui-danger,#f87171)/40 px-3 py-2.5 text-(--ui-text-secondary)',
                    children: [
                      jsx('div', {
                        className: 'font-medium',
                        children: 'Plugin backend routes are not mounted yet.'
                      }),
                      jsx('div', {
                        className: 'mt-1 text-(--ui-text-tertiary)',
                        children:
                          'Make sure `dashboard-button` (Webapp Button) is enabled in Plugins and restart the backend once so `/api/plugins/dashboard-button/` mounts.'
                      }),
                      host.restartGateway
                        ? jsx('button', {
                            type: 'button',
                            className:
                              'mt-2 rounded border border-(--ui-stroke-secondary) px-2.5 py-1 text-xs transition-colors hover:bg-(--chrome-action-hover)',
                            onClick: () => {
                              haptic('tap')
                              host.restartGateway()
                            },
                            children: 'Restart backend now'
                          })
                        : null
                    ]
                  })
                : null,
              error && state !== 'nomount'
                ? jsx('div', {
                    className: 'mt-3 text-(--ui-danger,#f87171)',
                    children: error
                  })
                : null,
              data && data.reason && !data.up
                ? jsx('div', {
                    className: 'mt-3 text-(--ui-text-tertiary)',
                    children: data.reason
                  })
                : null,
              jsxs('div', {
                className: 'mt-4 flex flex-wrap items-center gap-2',
                children: [
                  jsx('button', {
                    type: 'button',
                    disabled: busy || state === 'nomount',
                    className: cn(
                      'rounded bg-(--ui-accent,#3b82f6) px-3 py-1.5 text-xs font-medium text-white transition-opacity',
                      busy || state === 'nomount' ? 'opacity-50' : 'hover:opacity-90'
                    ),
                    onClick: handleOpen,
                    children: busy ? 'Opening…' : 'Open Webapp in Browser ↗'
                  }),
                  jsx('button', {
                    type: 'button',
                    disabled: state !== 'up',
                    className: cn(
                      'rounded border border-(--ui-stroke-secondary) px-3 py-1.5 text-xs text-(--ui-text-secondary) transition-colors',
                      state !== 'up'
                        ? 'opacity-50'
                        : 'hover:bg-(--chrome-action-hover) hover:text-foreground'
                    ),
                    onClick: handleCopyLink,
                    children: copied ? 'Copied ✓' : 'Copy sign-in link'
                  })
                ]
              }),
              jsxs('label', {
                className:
                  'mt-4 flex cursor-pointer select-none items-center gap-2 text-(--ui-text-tertiary)',
                children: [
                  jsx('input', {
                    type: 'checkbox',
                    checked: autoOpen,
                    onChange: toggleAutoOpen
                  }),
                  'Automatically open in browser when opening Webapp from the sidebar'
                ]
              }),
              jsx('div', {
                className: 'mt-3 text-[0.6875rem] leading-relaxed text-(--ui-text-quaternary)',
                children:
                  'Note: Hermes Webapp (v1.0.7+) sets `frame-ancestors \'none\'` and requires one-use launch tickets, so it opens in a full browser tab instead of an embedded iframe.'
              })
            ]
          })
        ]
      })
    ]
  })
}

export default {
  id: ID,
  name: 'Webapp Button',
  register(ctx) {
    os = ctx.os
    rest = typeof ctx.rest === 'function' ? ctx.rest : null
    storage = ctx.storage || null

    ctx.register({
      id: 'route',
      area: ROUTES_AREA,
      data: { path: ROUTE_PATH },
      render: () => jsx(WebappPage, {})
    })

    ctx.register({
      id: 'nav',
      area: SIDEBAR_NAV_AREA,
      data: { path: ROUTE_PATH, label: 'Webapp', codicon: 'globe' }
    })

    ctx.register({
      id: 'chip',
      area: (STATUSBAR_AREAS && STATUSBAR_AREAS.right) || 'statusBar.right',
      order: 200,
      render: () => jsx(WebappChip, {})
    })
  }
}
