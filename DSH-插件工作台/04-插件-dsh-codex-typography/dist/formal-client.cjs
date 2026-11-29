/**
 * dsh-codex-typography — client half.
 *
 * Loaded as a Cordis client plugin through `window.__ModuleLoader__.load`, so the
 * whole body is an IIFE whose factory receives `require`. Only `react` is
 * required; every other dependency arrives through `ctx`.
 *
 * One job: make DSH's reasoning transcript read like Codex's.
 *   - reasoning body  : restore the h1-h6 hierarchy the host flattens, lift the
 *                       body off the lowest contrast tier, keep block rhythm on a
 *                       single scale;
 *   - conversation flow: collapse the host's per-node-type 6/12/16px gaps into
 *                       that same scale.
 *
 * Presentation only: this half calls no RPC and never touches session data.
 *
 * Why data attributes: the host renders the reasoning body as
 * [data-markdown-variant="compact"] inside [data-variant="think"], and tags the
 * flow with [data-chat-flow] / [data-step-process-body]. Those are host-emitted
 * data attributes rather than CSS-module hashes, so they survive host rebuilds
 * far better than class names do. When the host renames one, the rules simply
 * stop matching and the native layout comes back — no error, no half-styled page.
 */
;(function () {
  var pluginId = 'dsh-codex-typography'

  var factory = function (require) {
    var React = require('react')

    var PREF_KEY = 'dsh-codex-typography.preferences.v1'
    var LOG = '[dsh-codex-typography]'

    //#region styles

    /** The one vertical rhythm every rule below derives from. */
    var TYPE_GAP = '8px'

    var CSS = [
      ':root{--dct-type-gap:' + TYPE_GAP + '}',
      // Row chrome for the settings page this plugin owns.
      '.dct-settings-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;',
      'gap:24px;min-height:64px;border-bottom:1px solid var(--dsw-alias-border-l2)}',
        '.dct-settings-label{display:block;font-size:14px;cursor:pointer}',
      '.dct-settings-desc{margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}',

      // —— reasoning body ——
      // The host drops the whole body to label-tertiary; reasoning is secondary
      // information, not the least important text on screen.
      '[data-variant="think"] [data-markdown-variant="compact"]{color:var(--dsw-alias-label-secondary)}',
      // Restore h1-h6. The host compact rule is (0,1,1); two attribute selectors
      // plus a tag here is (0,2,1), so no !important is needed.
      '[data-variant="think"] [data-markdown-variant="compact"] h1{font-size:1.45em;font-weight:600;color:var(--dsw-alias-label-primary);margin:var(--dct-type-gap) 0}',
      '[data-variant="think"] [data-markdown-variant="compact"] h2{font-size:1.3em;font-weight:600;color:var(--dsw-alias-label-primary);margin:var(--dct-type-gap) 0}',
      '[data-variant="think"] [data-markdown-variant="compact"] h3{font-size:1.15em;font-weight:600;color:var(--dsw-alias-label-primary);margin:var(--dct-type-gap) 0}',
      '[data-variant="think"] [data-markdown-variant="compact"] h4{font-size:1.05em;font-weight:600;color:var(--dsw-alias-label-primary);margin:var(--dct-type-gap) 0}',
      '[data-variant="think"] [data-markdown-variant="compact"] :is(h5,h6){font-size:1em;font-weight:600;color:var(--dsw-alias-label-primary);margin:var(--dct-type-gap) 0}',
      // The host forces fenced code to `inherit` with !important, which erases the
      // difference between code and prose; match the importance to restore it.
      '[data-variant="think"] [data-markdown-variant="compact"] pre,' +
      '[data-variant="think"] [data-markdown-variant="compact"] pre :is(code,span){color:var(--dsw-alias-label-primary)!important}',
      // Block rhythm from the single scale, replacing the host's 4/8/16 mix.
      '[data-variant="think"] [data-markdown-variant="compact"] :is(p,ul,ol,blockquote,pre,hr){margin:var(--dct-type-gap) 0}',
      // Fenced blocks carry the host's own (0,3,0) margin rule; a tie decided by
      // stylesheet order is not reliable, so pin this one.
      '[data-variant="think"] [data-markdown-variant="compact"] .md-code-block{margin:var(--dct-type-gap) 0!important}',
      // List items take half the scale so long bullet runs stay scannable.
      '[data-variant="think"] [data-markdown-variant="compact"] li:not(:first-child){margin-top:calc(var(--dct-type-gap) / 2)}',
      // Last child keeps no bottom margin, so the flow gap is not added to it.
      '[data-variant="think"] [data-markdown-variant="compact"] > :last-child{margin-bottom:0!important}',

      // —— conversation flow ——
      // The host picks a different gap per node kind (6 process / 12 response /
      // 16 turn-process) and writes the variable on both .column and the process
      // body. Equal-specificity declarations there win by stylesheet order, which
      // is not stable, so the value is pinned with !important.
      '[data-chat-flow],[data-step-process-body]{--dsh-chat-flow-gap:var(--dct-type-gap)!important}',
      '[data-chat-flow] [data-chat-group-part="response"],' +
      '[data-chat-flow] [data-chat-flow-kind="turn-process"],' +
      '[data-chat-flow] [data-turn-process-answer]{--dsh-chat-flow-gap:var(--dct-type-gap)!important}'
    ].join('')

    function insertStyles() {
      if (typeof document === 'undefined') return
      var tag = document.querySelector('style[data-plugin="' + pluginId + '"]')
      if (tag === null) {
        tag = document.createElement('style')
        tag.dataset.plugin = pluginId
        document.head.appendChild(tag)
      }
      // Switching off leaves an empty sheet rather than a rule set to override:
      // nothing of this plugin's styling survives, so the native layout returns.
      tag.textContent = preferences.enabled === false ? '' : CSS
    }

    //#endregion

    //#region state

    var preferences = { enabled: true }

    function loadPreferences() {
      try {
        var raw = globalThis.localStorage ? globalThis.localStorage.getItem(PREF_KEY) : null
        var parsed = raw === null ? null : JSON.parse(raw)
        if (parsed !== null && typeof parsed === 'object' && typeof parsed.enabled === 'boolean') {
          preferences.enabled = parsed.enabled
        }
      } catch (error) {
        console.warn(LOG + ' could not read preferences:', error)
      }
    }

    function savePreferences() {
      try {
        globalThis.localStorage.setItem(PREF_KEY, JSON.stringify(preferences))
      } catch (error) {
        /* a non-loopback browser cannot persist settings; keep them in memory */
      }
    }

    var state = { preferences: preferences }
    var listeners = new Set()

    function emit() {
      state = Object.assign({}, state)
      listeners.forEach(function (listener) {
        listener()
      })
    }

    function subscribe(listener) {
      listeners.add(listener)
      return function () {
        listeners.delete(listener)
      }
    }

    /** Shared snapshot hook so the settings row re-renders from one store. */
    function useSnapshot(select) {
      var pair = React.useState(0)
      var bump = pair[1]
      React.useEffect(function () {
        return subscribe(function () {
          bump(function (n) {
            return n + 1
          })
        })
      }, [])
      return select(state)
    }

    //#endregion

    //#region settings page

    function SettingsSection() {
      var enabled = useSnapshot(function (snapshot) {
        return snapshot.preferences.enabled
      })

      var toggle = function (event) {
        preferences.enabled = event.target.checked
        savePreferences()
        insertStyles()
        emit()
      }

      return React.createElement('div', { style: { width: 'min(760px,100%)', padding: '8px 0 40px' } }, [
        React.createElement('h2', {
          key: 'h',
          style: { margin: '0 0 4px', fontSize: '20px', fontWeight: 600 }
        }, 'Codex 排版'),
        React.createElement('p', {
          key: 'p',
          style: { margin: '0 0 12px', color: 'var(--dsw-alias-label-secondary)', fontSize: '13px', lineHeight: 1.6 }
        }, '推理正文恢复标题层级与次级强调，会话流改用统一的块间距；关闭后回到 DSH 原生排版。'),
        React.createElement('div', { key: 'row', className: 'dct-settings-row' }, [
          React.createElement('div', { key: 't' }, [
            React.createElement('label', { key: 'l', className: 'dct-settings-label', htmlFor: 'dct-settings-enabled' }, '启用 Codex 排版'),
            React.createElement('div', { key: 'd', className: 'dct-settings-desc' },
              '只改推理行内部的字号/字重/颜色，以及推理行、过程行与回复正文之间的间距；回复正文字号不动。')
          ]),
          React.createElement('input', {
            key: 'c',
            type: 'checkbox',
              id: 'dct-settings-enabled',
              name: 'dct-codex-typography-enabled',
            'aria-label': '启用 Codex 排版',
            checked: enabled,
            onChange: toggle
          })
        ])
      ])
    }

    //#endregion

    //#region plugin body

    return {
      // Only `slots` is hard-required: putting an optional service here would make
      // the loader hold the whole plugin `pending` in profiles without it, so
      // apply() would never run and nothing would style anything.
      inject: ['slots'],
      apply: function (ctx) {
        loadPreferences()
        insertStyles()

        var slots = ctx.get('slots')
        if (slots !== undefined && slots !== null) {
          slots.inject('settings.section', function () {
            return slots.register({
              name: 'settings.section',
              id: 'codex-typography',
              order: 71,
              label: function () {
                return 'Codex 排版'
              }
            }, SettingsSection)
          })
        }

        ctx.effect(function () {
          return function () {
            listeners.clear()
          }
        }, 'dsh-codex-typography: client lifetime')

        console.log(LOG + ' client ready')
      }
    }

    //#endregion
  }

  globalThis.__ModuleLoader__.load({ id: pluginId, factory: factory })
})()
