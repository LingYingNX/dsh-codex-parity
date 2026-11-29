/**
 * dsh-codex-parity — client half.
 *
 * One feature: the Git menu. A Git button sits immediately left of the
 * conversation header's workspace pill and opens a lightweight menu:
 * commit / push / switch branch / init repo, plus a create-and-switch dialog.
 *
 * Loaded as a Cordis client plugin through `window.__ModuleLoader__.load`, so
 * the whole body is an IIFE whose factory receives `require`. Only `react` and
 * `react-dom` are required, and only for the operation toast.
 */
;(function () {
  var pluginId = 'dsh-codex-parity'

  var factory = function (require) {
    var React = require('react')
    var ReactDOM = require('react-dom')

    var RPC_CHANNEL = '/codex-parity'
    var LOG = '[dsh-codex-parity]'
    var SESSION_SCOPE = '[data-conversation-session],[data-session-id]'
    // The header's right-aligned session utilities, ordered ascending. The shell's
    // own workspace pill (open-in-app) sits at -10, so a smaller order puts the Git
    // button immediately to its left.
    var HEADER_SLOT = 'conversation.session.header.utilities'
    var HEADER_ORDER = -20

    //#region styles

    var CSS = [
      '.dcp-toast-live{position:fixed;left:0;top:0;width:0;height:0;overflow:visible}',
      '.dcp-toast{position:fixed;left:50%;bottom:28px;z-index:2147483000;transform:translateX(-50%);',
      'display:flex;align-items:center;gap:12px;max-width:min(600px,calc(100vw - 32px));',
      'padding:10px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;',
      'background:var(--dsw-alias-bg-elevated,var(--dsw-alias-bg-base));',
      'color:var(--dsw-alias-label-primary);font-family:"思源黑体 Light","思源黑体","Source Han Sans SC","Source Han Sans Medium","Noto Sans SC","Microsoft YaHei",sans-serif;font-weight:300;font-size:15.6px;line-height:1.5;',
      'box-shadow:0 8px 30px rgba(0,0,0,.22)}',
      '.dcp-toast[data-tone="error"]{border-color:var(--dsw-alias-state-error-primary,var(--dsw-alias-border-l2))}',
      '.dcp-git-btn{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 8px;margin-right:8px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-sm,6px);background:none;color:var(--dsw-alias-label-primary);font-family:"思源黑体 Light","思源黑体","Source Han Sans SC","Source Han Sans Medium","Noto Sans SC","Microsoft YaHei",sans-serif;font-weight:300;font-size:13.2px;line-height:16px;cursor:pointer}',
      '.dcp-git-btn:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l1,var(--dsw-alias-border-l2))}',
      '.dcp-git-branch{font-weight:400;overflow:hidden;text-overflow:ellipsis}',
      '.dcp-git-counts{display:flex;align-items:baseline;gap:5px;margin-left:auto;font-size:12px}',
      '.dcp-git-add{color:var(--dsw-alias-label-secondary,inherit)}',
      '.dcp-git-del{color:var(--dsw-alias-label-secondary,inherit)}',
      // Width must stay in step with GIT_PANEL_WIDTH: the CSS sizes the panel,
      // the constant keeps it inside the viewport when it is placed.
      '.dcp-git-menu{position:fixed;z-index:2147483004;width:168px;padding:4px;border:1px solid #E3E6E4;border-radius:12px;background:#FFFFFF;',
      'box-shadow:0 1px 2px rgba(16,24,20,.04),0 18px 36px -16px rgba(16,24,20,.18);font-family:"思源黑体 Light","思源黑体","Source Han Sans SC","Source Han Sans Medium","Noto Sans SC","Microsoft YaHei",sans-serif;font-weight:300}',
      '.dcp-git-menu-title{padding:6px 8px 2px;font-size:12px;line-height:1.2;color:#8A9094;font-family:inherit}',
      '.dcp-git-item{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:5px 8px;border:0;border-radius:6px;background:transparent;font:inherit;font-size:13.2px;line-height:1.25;color:#15181A;cursor:pointer;text-align:left}',
      '.dcp-git-item:hover:not(:disabled){background:#F1F4F1}',
      '.dcp-git-item:disabled{color:rgba(118,126,129,.55);cursor:not-allowed}',
      '.dcp-git-hint{flex:none;font-size:10.8px;color:#8A9094}',
      '.dcp-git-item:disabled .dcp-git-hint{color:rgba(118,126,129,.55)}',
      '.dcp-git-icon{flex:none;display:block;opacity:.75}',
      '.dcp-git-btext{min-width:0;flex:1}',
      '.dcp-git-check{flex:none;display:flex;color:#3F6212}',
      '.dcp-git-brow[data-disabled="1"] .dcp-git-check{color:#9AA0A3}',
      '.dcp-git-pop{position:fixed;z-index:2147483004;width:168px;padding:4px;border:1px solid #E3E6E4;border-radius:12px;background:#FFFFFF;',
      'box-shadow:0 1px 2px rgba(16,24,20,.04),0 18px 36px -16px rgba(16,24,20,.18);font-family:"思源黑体 Light","思源黑体","Source Han Sans SC","Source Han Sans Medium","Noto Sans SC","Microsoft YaHei",sans-serif;font-weight:300}',
      '.dcp-git-search{box-sizing:border-box;display:block;width:100%;padding:4px 8px;border:1px solid #E9ECEA;border-radius:6px;background:#F6F8F6;font-family:inherit;font-size:12.6px;line-height:1.35;color:#15181A;outline:none}',
      '.dcp-git-search::placeholder{color:#9AA0A3}',
      '.dcp-git-search:focus{border-color:#C9D0CB;background:#FFFFFF}',
      '.dcp-git-create{display:block;width:100%;margin-top:6px;padding:4px 8px;border:1px solid #E1E7DC;border-radius:6px;background:#FBFDF8;font:inherit;font-size:12.6px;line-height:1.35;color:#3F6212;cursor:pointer;text-align:left}',
      '.dcp-git-create:hover{background:rgba(184,224,99,.14);border-color:#CDDCC0}',
      '.dcp-git-list{margin-top:2px;max-height:200px;overflow:auto}',
      '.dcp-git-brow{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:5px 8px;border:0;border-radius:6px;background:transparent;font:inherit;cursor:pointer;text-align:left}',
      '.dcp-git-brow:hover{background:#F1F4F1}',
      '.dcp-git-brow[data-disabled="1"]{cursor:not-allowed;color:#767E81}',
      '.dcp-git-bname{display:block;font-family:inherit;font-size:13.2px;color:#15181A;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dcp-git-brow[data-on="1"] .dcp-git-bname{color:#3F6212;font-weight:300}',
      '.dcp-git-bnote{display:block;font-size:10.8px;color:#8A9094;margin-top:1px;line-height:1.3}',
      '.dcp-git-empty{padding:8px;text-align:center;font-size:12.6px;color:#8A9094}',
      '.dcp-git-backdrop{position:fixed;inset:0;z-index:2147483005;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);overflow:auto;overscroll-behavior:contain}',
      '.dcp-git-dialog{width:300px;border:1px solid #E3E6E4;border-radius:12px;background:#FFFFFF;overflow:hidden;box-shadow:0 1px 2px rgba(16,24,20,.04),0 24px 44px -18px rgba(16,24,20,.24);font-family:"思源黑体 Light","思源黑体","Source Han Sans SC","Source Han Sans Medium","Noto Sans SC","Microsoft YaHei",sans-serif;font-weight:300}',
      '.dcp-git-dhead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-bottom:1px solid #EFF1EF;font-size:13.8px;line-height:1.3;font-weight:400}',
      '.dcp-git-dbody{padding:12px;display:flex;flex-direction:column;gap:10px}',
      '.dcp-git-field{display:flex;flex-direction:column;gap:6px}',
      '.dcp-git-field label{font-size:11.4px;color:#8A9094}',
      '.dcp-git-field input,.dcp-git-field select{padding:6px 9px;border:1px solid #E9ECEA;border-radius:6px;background:#F6F8F6;font-family:inherit;font-size:12.6px;line-height:1.35;color:#15181A;outline:none}',
      '.dcp-git-field input:focus,.dcp-git-field select:focus{border-color:#C9D0CB;background:#FFFFFF}',
      '.dcp-git-warn{padding:7px 9px;border:1px solid #E9ECEA;border-radius:6px;background:#F6F8F6;font-size:11.4px;line-height:1.45;color:#8A9094}',
      '.dcp-git-ask{margin:0;font-size:12.6px;line-height:1.55;color:#15181A}',
      '.dcp-git-dfoot{display:flex;justify-content:flex-end;gap:6px;padding:10px 12px;border-top:1px solid #EFF1EF;background:#FAFBFA}',
      '.dcp-git-btn2{padding:5px 12px;border:1px solid #E3E6E4;border-radius:6px;background:#FFFFFF;font:inherit;font-size:12.6px;line-height:1.35;color:#4F575A;cursor:pointer}',
      '.dcp-git-btn2:hover{background:#F1F4F1}',
      '.dcp-git-btn2[data-primary="1"]{border-color:transparent;background:#B8E063;color:#152309;font-weight:400}',
      '.dcp-git-btn2[data-primary="1"]:hover{background:#A5CE4E}',
      '.dcp-git-x{width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:#8A9094;font-size:12.6px;line-height:1;cursor:pointer}',
      '.dcp-git-x:hover{background:#E8ECE9;color:#15181A}',
      '.dcp-git-brow[data-disabled="1"] .dcp-git-bname{color:#9AA0A3}',
      '.dcp-git-menu{box-sizing:border-box;display:block;width:min(200px,calc(100vw - 20px));padding:0;border:0;background:transparent;box-shadow:none;color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-actions,.dcp-git-changes,.dcp-git-pop{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,#42454c);border-radius:14px;background:var(--dsw-alias-bg-elevated,#24272d);box-shadow:0 12px 32px #0003;color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-actions{padding:6px 0 0;border:0;border-top:1px solid var(--dsw-alias-border-l2,#42454c);border-radius:0;box-shadow:none;background:transparent}',
      '.dcp-git-changes{min-width:0;padding:10px;max-height:min(65vh,480px);overflow:auto}',
      '.dcp-git-project{display:flex;gap:8px;align-items:center;padding:7px;border-radius:6px;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15));font-size:13.2px}',
      '.dcp-git-project-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dcp-git-files-title{margin:16px 6px 7px;color:var(--dsw-alias-label-secondary,#a7a8ae);font-size:12px}',
      '.dcp-git-file-status{flex:none;color:var(--dsw-alias-label-secondary,#aaa)}',
      '.dcp-git-item,.dcp-git-bname{color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-item:hover:not(:disabled),.dcp-git-brow:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}',
      '.dcp-git-pop{width:min(290px,calc(100vw - 20px));padding:8px}',
      '@media(max-width:480px){.dcp-git-changes{max-height:60vh}}',
      '.dcp-git-search{background:transparent;color:inherit;border-color:var(--dsw-alias-border-l2,#42454c)}',
      '.dcp-git-search:focus{background:transparent;outline:2px solid var(--dsw-alias-label-secondary,#aaa)}',
      '.dcp-git-create{margin-top:10px;border:0;border-top:1px solid var(--dsw-alias-border-l2,#42454c);border-radius:0;background:transparent;color:inherit}',
      '.dcp-git-brow[data-on="1"] .dcp-git-bname,.dcp-git-check{color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-item,.dcp-git-brow,.dcp-git-create{box-sizing:border-box}',
      '.dcp-git-menu button:focus-visible,.dcp-git-pop button:focus-visible{outline:2px solid var(--dsw-alias-label-secondary,#aaa);outline-offset:-2px}',
      '.dcp-git-menu,.dcp-git-pop{box-sizing:border-box;width:min(200px,calc(100vw - 20px));padding:0;border:1px solid var(--dsw-alias-border-l2,#42454c);border-radius:12px;background:var(--dsw-alias-bg-elevated,#24272d);box-shadow:0 12px 32px #0003;font-family:inherit;font-size:13.2px;font-weight:400;overflow:hidden}',
      '.dcp-git-menu{animation:dcp-menu-in .14s cubic-bezier(.2,.8,.2,1) both}',
      '.dcp-git-pop{animation:dcp-pop-in .16s cubic-bezier(.2,.8,.2,1) both}',
      '@keyframes dcp-menu-in{from{opacity:0;transform:translateY(-3px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}',
      '@keyframes dcp-pop-in{from{opacity:0;transform:translateX(5px) scale(.985)}to{opacity:1;transform:translateX(0) scale(1)}}',
      // Reduced-motion overrides live at the end so they also cover the transitions below.
      '.dcp-git-changes{padding:0;border:0;border-radius:0;background:transparent;box-shadow:none}',
      '.dcp-git-actions{padding:0}',
      '.dcp-git-project{border-radius:0;padding:9px 10px}',
      '.dcp-git-files-title{margin:0;padding:8px 10px 7px;border-top:1px solid var(--dsw-alias-border-l2,#42454c)}',
      '.dcp-git-item{border-radius:0;padding:8px 10px;transition:background-color .12s ease,color .12s ease}',
      '.dcp-git-brow{padding:8px 10px;border-radius:0;transition:background-color .12s ease,color .12s ease}',
      '.dcp-git-search{width:calc(100% - 16px);margin:8px 8px 0;padding:7px 9px;transition:border-color .12s ease,box-shadow .12s ease,background-color .12s ease}',
      '.dcp-git-search:focus{box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-label-secondary,#aaa) 22%,transparent)}',
      '.dcp-git-menu-title{padding:8px 10px}',
      '.dcp-git-list{margin:0;padding:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}',
      '.dcp-git-create{display:flex;align-items:center;justify-content:center;gap:8px;width:calc(100% - 16px);margin:8px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,#42454c);border-radius:8px;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,#eee);font-size:13.2px;font-weight:400;transition:background-color .14s ease,border-color .14s ease,transform .14s ease}',
      '.dcp-git-create:hover{background:var(--dsw-alias-bg-elevated,#2c2f36);border-color:var(--dsw-alias-label-secondary,#aaa)}',
      '.dcp-git-create:active{transform:scale(.985)}',
      '.dcp-git-create-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:6px;background:var(--dsw-alias-bg-base,#1c1e23);color:var(--dsw-alias-label-primary,#eee);font-size:15.6px;line-height:1}',
      '.dcp-git-item:active:not(:disabled),.dcp-git-brow:active:not(:disabled){opacity:.82}',
      '.dcp-git-item,.dcp-git-bname,.dcp-git-search,.dcp-git-create,.dcp-git-project{font-size:13.2px;font-weight:400}',
      '.dcp-git-hint,.dcp-git-bnote,.dcp-git-files-title,.dcp-git-menu-title,.dcp-git-counts{font-size:12px}',
      '.dcp-git-dialog{box-sizing:border-box;width:min(300px,calc(100vw - 20px));font-family:inherit;font-weight:400}',
      '.dcp-git-dialog{background:var(--dsw-alias-bg-elevated,#24272d);border-color:var(--dsw-alias-border-l2,#42454c);color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-dhead,.dcp-git-dfoot{border-color:var(--dsw-alias-border-l2,#42454c)}',
      '.dcp-git-dfoot{background:var(--dsw-alias-bg-base,#1c1e23)}',
      '.dcp-git-field label{color:var(--dsw-alias-label-secondary,#a7a8ae)}',
      '.dcp-git-field input,.dcp-git-field select{background:var(--dsw-alias-bg-base,#1c1e23);border-color:var(--dsw-alias-border-l2,#42454c);color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-field input:focus,.dcp-git-field select:focus{border-color:var(--dsw-alias-label-secondary,#aaa)}',
      '.dcp-git-field input:focus-visible,.dcp-git-field select:focus-visible{outline:2px solid var(--dsw-alias-label-secondary,#aaa);outline-offset:1px}',
      '.dcp-git-warn{background:var(--dsw-alias-bg-base,#1c1e23);border-color:var(--dsw-alias-border-l2,#42454c);color:var(--dsw-alias-label-secondary,#a7a8ae)}',
      '.dcp-git-ask{color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-btn2{background:transparent;border-color:var(--dsw-alias-border-l2,#42454c);color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-btn2:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}',
      '.dcp-git-x{color:var(--dsw-alias-label-secondary,#aaa)}',
      '.dcp-git-x:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15));color:var(--dsw-alias-label-primary,#eee)}',
      '.dcp-git-dialog button:focus-visible{outline:2px solid var(--dsw-alias-label-secondary,#aaa);outline-offset:2px}',
      '@media(prefers-reduced-motion:reduce){.dcp-git-menu,.dcp-git-pop{animation:none}.dcp-git-item,.dcp-git-brow,.dcp-git-search,.dcp-git-create{transition:none}.dcp-git-create:active{transform:none}}',
      '.dcp-git-error{color:var(--dsw-alias-state-error-primary,#d33);font-size:12px;overflow-wrap:anywhere}'
    ].join('')

    // The stylesheet's identity, in the two attributes the host ecosystem uses:
    // `data-plugin` marks the owning package (the host's module manager matches on
    // it when it reclaims a plugin's styles), `data-plugin-css` is the per-stylesheet
    // key the shipped packages dedupe on.
    var STYLE_ID = pluginId + '/client.css'

    /**
     * Deliberately re-asserted on every mount, not just at `apply()`.
     *
     * The host's client-modules drops `style[data-plugin="<id>"]` whenever it
     * replaces or prunes a module entry, and it only re-runs `apply()` for entries
     * it manages. A plugin loaded through `__ModuleLoader__.load` therefore loses
     * its CSS for good, and with it the fixed positioning of every surface. Re-inserting
     * here means the next click repairs the damage instead of needing a restart.
     */
    function insertStyles() {
      if (typeof document === 'undefined') return
      var tag = document.querySelector('style[data-plugin-css="' + STYLE_ID + '"]')
      // Called from every mount, so the healthy case has to be free of work.
      if (tag !== null && tag.textContent === CSS) return
      if (tag === null) {
        tag = document.createElement('style')
        tag.dataset.plugin = pluginId
        tag.dataset.pluginCss = STYLE_ID
        document.head.appendChild(tag)
      }
      tag.textContent = CSS
    }

    //#endregion

    //#region state

    var state = {
      connection: null,
      toast: null
    }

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

    /** Shared snapshot hook so the toast re-renders from one store. */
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

    //#region rpc

    /** How long one host call may take before it is treated as lost. */
    var RPC_DEADLINE_MS = 30000
    var GIT_ACTION_DEADLINE_MS = 150000
    var GIT_REFRESH_INTERVAL_MS = 10000

    /**
     * Race a host call against a deadline.
     *
     * A desktop connection that has gone half-open leaves `connection.rpc.call`
     * pending forever, and the menu only opens once `gitState` resolves — so a lost
     * call used to present as a dead button, with every later action dropped by the
     * `gitBusy` guard. Failing on a deadline turns both back into a visible error.
     */
    function withDeadline(promise, method, deadlineMs) {
      var timeout = deadlineMs === undefined ? RPC_DEADLINE_MS : deadlineMs
      return new Promise(function (resolve, reject) {
        var timer = globalThis.setTimeout(function () {
          reject(new Error('宿主无响应（' + method + '）'))
        }, timeout)
        promise.then(function (value) {
          globalThis.clearTimeout(timer)
          resolve(value)
        }, function (error) {
          globalThis.clearTimeout(timer)
          reject(error)
        })
      })
    }

    function rpcCall(method, payload, deadlineMs) {
      var connection = state.connection
      if (connection === null || connection.rpc === undefined) {
        return Promise.reject(new Error('连接尚未就绪'))
      }
      var body = payload === undefined ? {} : payload
      var invoke = function (channel) {
        return connection.rpc.call(channel, method, body)
      }
      return withDeadline(invoke('/api').catch(function (error) {
        var message = error instanceof Error ? error.message : String(error)
        if (!/HTTP (404|405)/.test(message)) throw error
        return invoke(RPC_CHANNEL)
      }).then(function (result) {
        if (result !== null && typeof result === 'object') {
          if (result.ok === true && 'value' in result) return result.value
          if (result.ok === false) {
            var failure = new Error((result.error && result.error.message) || 'Host 调用失败')
            failure.code = (result.error && result.error.code) || 'error'
            throw failure
          }
          if (result.__error !== undefined) {
            var legacy = new Error(result.__error.message || 'Host 调用失败')
            legacy.code = result.__error.code || 'error'
            throw legacy
          }
        }
        return result
      }), method, deadlineMs)
    }

    //#endregion

    //#region toast

    var TOAST_MS = 7000

    function showToast(message, options) {
      var settings = options || {}
      var token = {
        message: message,
        tone: settings.tone || 'info'
      }
      state.toast = token
      emit()
      globalThis.setTimeout(function () {
        if (state.toast === token) {
          state.toast = null
          emit()
        }
      }, TOAST_MS)
    }

    function ToastHost() {
      var current = useSnapshot(function (snapshot) {
        return snapshot.toast
      })
      var toast = current === null ? null : React.createElement('div', {
        className: 'dcp-toast',
        'data-tone': current.tone
      }, React.createElement('span', null, current.message))
      return React.createElement('div', { className: 'dcp-toast-live' },
        React.createElement('div', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
          current !== null && current.tone !== 'error' ? toast : null),
        React.createElement('div', { role: 'alert', 'aria-live': 'assertive', 'aria-atomic': 'true' },
          current !== null && current.tone === 'error' ? toast : null)
      )
    }

    //#endregion

    //#region helpers

    function unmountNode(node) {
      try {
        ReactDOM.unmountComponentAtNode(node)
      } catch (error) {
        /* nothing was mounted here */
      }
      if (node.parentNode !== null) node.parentNode.removeChild(node)
    }

    //#endregion

    //#region git menu

    /**
     * Git menu — the button sits left of the workspace pill and opens a
     * lightweight menu: commit / push / switch branch / init repo. Everything
     * goes through the host's git RPCs.
     */
    var gitMenu = null
    var gitMenuSurface = null
    var gitPop = null
    var gitDialog = null
    var gitStateData = null
    var gitStateCache = null
    var gitRefreshFailures = 0
    var gitBusy = false
    var gitBinding = null
    var gitRequestId = 0
    var gitRefreshTimer = null
    var GIT_PANEL_WIDTH = 168

    /**
     * The session the Git button belongs to, read only from the header's own
     * conversation container. Desktop builds expose the id as
     * `data-conversation-session`; older ones used `data-session-id` on the frame.
     * A global fallback is deliberately absent: after navigation it can select a
     * different conversation for a command bound to the old button.
     */
    function gitSessionBinding(anchor, sessionRef) {
      if (typeof document === 'undefined' || anchor === null || anchor === undefined) return null
      if (anchor.isConnected === false) return null
      if (sessionRef && typeof sessionRef.current === 'string' && sessionRef.current !== '') {
        return { anchor: anchor, sessionRef: sessionRef, sessionId: sessionRef.current }
      }
      var scoped = anchor.closest ? anchor.closest(SESSION_SCOPE) : null
      if (scoped === null) return null
      var id = scoped.getAttribute('data-conversation-session') || scoped.getAttribute('data-session-id')
      if (typeof id !== 'string' || id === '') return null
      return { anchor: anchor, scope: scoped, sessionId: id }
    }

    /**
     * A bind stays valid only while its trigger is still attached to the same
     * session subtree and has layout. Commands use the captured session id, so a
     * newly visible conversation can never be picked up by a late fallback query.
     */
    function gitBindingActive(binding) {
      if (binding === null || binding.anchor.isConnected === false) return false
      if (binding.sessionRef) {
        if (binding.sessionRef.current !== binding.sessionId) return false
        return typeof binding.anchor.getClientRects !== 'function' || binding.anchor.getClientRects().length > 0
      }
      if (binding.anchor.closest && binding.anchor.closest(SESSION_SCOPE) !== binding.scope) return false
      var currentId = binding.scope.getAttribute('data-conversation-session') || binding.scope.getAttribute('data-session-id')
      if (currentId !== binding.sessionId) return false
      if (typeof binding.anchor.getClientRects === 'function' && binding.anchor.getClientRects().length === 0) return false
      return true
    }

    var GIT_ICONS = {
      check: '<polyline points="20 6 9 17 4 12"></polyline>'
    }

    function gitIcon(name, size) {
      var box = size || 14
        return '<svg width="' + box + '" height="' + box + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (GIT_ICONS[name] || '') + '</svg>'
    }

    /**
     * Filled glyphs on the 1024 grid the host shell ships its own icons on. They need
     * their own wrapper: `gitIcon` above is a 24-grid stroke icon and would render
     * these paths far too small. `fill="currentColor"` keeps the glyph in step with
     * the row's text colour, greying out with it when the row is disabled.
     */
    var GIT_GLYPHS = {
      list: '<path d="M216 768 128 768 128 682.666666 216 682.666666 216 768 216 768 216 768ZM312 768 896 768 896 682.666666 312 682.666666 312 768 312 768 312 768ZM216 554.666666 128 554.666666 128 469.333334 216 469.333334 216 554.666666 216 554.666666 216 554.666666ZM312 554.666666 896 554.666666 896 469.333334 312 469.333334 312 554.666666 312 554.666666 312 554.666666ZM216 341.333334 128 341.333334 128 256 216 256 216 341.333334 216 341.333334 216 341.333334ZM312 341.333334 896 341.333334 896 256 312 256 312 341.333334 312 341.333334 312 341.333334Z" fill="currentColor"></path>',
      git: '<path d="M1004.72704 466.4L557.62304 19.328a65.952 65.952 0 0 0-93.28 0L360.47104 123.2l78.176 78.176a96 96 0 0 1 128 128l127.968 127.968a96 96 0 1 1-45.248 45.248l-127.968-127.968a88.832 88.832 0 0 1-9.376 3.872v266.976a96 96 0 1 1-64 0v-266.976a96 96 0 0 1-54.624-131.904L315.22304 168.416 19.31904 464.288a65.952 65.952 0 0 0 0 93.28l447.136 447.072a65.952 65.952 0 0 0 93.28 0l444.992-444.992a65.952 65.952 0 0 0 0-93.28z" fill="currentColor"></path>'
    }

    function gitGlyph(name, size) {
      var box = size || 14
      return '<svg class="dcp-git-icon" width="' + box + '" height="' + box + '" viewBox="0 0 1024 1024" fill="none" aria-hidden="true">' + (GIT_GLYPHS[name] || '') + '</svg>'
    }

    function gitEscape(value) {
      return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (char) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
      })
    }

      /** Keep the header trigger's open state and the dialog it controls in sync. */
      function setGitTriggerExpanded(anchor, expanded) {
        if (!anchor || typeof anchor.setAttribute !== 'function') return
        anchor.setAttribute('aria-expanded', expanded ? 'true' : 'false')
        if (expanded) anchor.setAttribute('aria-controls', 'dcp-git-menu')
        else if (typeof anchor.removeAttribute === 'function') anchor.removeAttribute('aria-controls')
      }

    function closeGitSurface() {
      gitRequestId += 1
      gitRefreshFailures = 0
      if (gitRefreshTimer !== null) { globalThis.clearTimeout(gitRefreshTimer); gitRefreshTimer = null }
      var active = typeof document !== 'undefined' ? document.activeElement : null
      var restoreFocus = active && active.closest ? active.closest('.dcp-git-menu,.dcp-git-pop,.dcp-git-backdrop') : null
      var restoreAnchor = gitMenu && gitMenu.__dcpAnchor ? gitMenu.__dcpAnchor : (gitBinding && gitBinding.anchor)
      if (gitMenu !== null && gitMenu.__dcpCloseTimer) {
        globalThis.clearTimeout(gitMenu.__dcpCloseTimer)
        gitMenu.__dcpCloseTimer = null
      }
      if (gitPop !== null && gitPop.__dcpCloseTimer) {
        globalThis.clearTimeout(gitPop.__dcpCloseTimer)
        gitPop.__dcpCloseTimer = null
      }
      if (gitPop !== null && gitPop.__dcpFocusTimer) {
        globalThis.clearTimeout(gitPop.__dcpFocusTimer)
        gitPop.__dcpFocusTimer = null
      }
      if (gitMenu !== null) {
        unmountNode(gitMenu)
        gitMenu = null
        gitMenuSurface = null
      }
      if (gitPop !== null) {
        unmountNode(gitPop)
        gitPop = null
      }
      if (gitDialog !== null) {
        unmountNode(gitDialog)
        gitDialog = null
      }
        if (restoreAnchor) setGitTriggerExpanded(restoreAnchor, false)
      if (restoreFocus && restoreAnchor && restoreAnchor.isConnected !== false && typeof restoreAnchor.focus === 'function') {
        restoreAnchor.focus()
      }
    }

    function gitRefresh(binding) {
      if (!gitBindingActive(binding)) return Promise.resolve(null)
      return rpcCall('gitState', { sessionId: binding.sessionId }).then(function (state) {
        if (gitBinding === binding && gitBindingActive(binding)) {
          gitRefreshFailures = 0
          gitStateData = state
          gitStateCache = { sessionId: binding.sessionId, state: state }
        }
        return state
      }).catch(function (error) {
        if (gitBindingActive(binding)) {
          gitRefreshFailures += 1
          if (gitRefreshFailures === 1) showToast('Git 菜单：' + error.message, { tone: 'error' })
        }
        return null
      })
    }

    /** Use the state returned by a mutation instead of issuing a second full read. */
    function applyGitState(binding, state) {
      if (state === null || state === undefined) return
      if (gitBinding !== binding || !gitBindingActive(binding)) return
      gitStateData = state
      gitStateCache = { sessionId: binding.sessionId, state: state }
      if (gitMenuSurface !== null) gitMenuSurface.update(state)
      if (gitPop !== null && gitPop.isConnected !== false && typeof gitPop.__dcpUpdate === 'function') {
        gitPop.__dcpUpdate(state)
      }
    }

    /**
     * Host call that mutates the repo, then a refresh + toast. `after` runs once
     * the mutation and its refresh have settled — used to chain "commit, then
     * switch" without tripping the single-flight `gitBusy` guard.
     */
    function gitAct(method, payload, message, anchor, after, onError) {
      if (gitBusy) {
        showToast('Git 操作进行中，请稍候')
        if (onError) onError('Git 操作进行中，请稍候')
        return false
      }
      var binding = gitBinding
      if (binding === null || binding.anchor !== anchor || !gitBindingActive(binding)) {
        showToast('当前会话已切换，请重新打开 Git 菜单', { tone: 'error' })
        if (onError) onError('当前会话已切换，请重新打开 Git 菜单')
        return false
      }
      gitBusy = true
      var body = Object.assign({ sessionId: binding.sessionId }, payload)
      rpcCall(method, body, GIT_ACTION_DEADLINE_MS).then(function (result) {
        gitBusy = false
        if (!gitBindingActive(binding)) return null
        showToast(message)
        var nextState = result && typeof result.isRepo === 'boolean' && result.totals ? result : null
        if (nextState !== null) applyGitState(binding, nextState)
        if (typeof after === 'function') after()
        return nextState === null ? gitRefresh(binding) : nextState
      }).catch(function (error) {
        gitBusy = false
        if (gitBindingActive(binding)) {
          if (onError) onError(error.message)
          else showToast('Git 操作失败：' + error.message, { tone: 'error' })
        }
      })
      return true
    }

    /**
     * Anchor one floating surface under the button.
     *
     * `position:fixed` is written inline rather than left to the stylesheet: that
     * rule is the difference between a visible menu and one appended to the end of
     * `<body>`, out of view, and the stylesheet can be removed under us.
     */
    function gitPlace(node, anchor) {
      var rect = anchor.getBoundingClientRect()
      var box = node.getBoundingClientRect()
      var width = node.offsetWidth || box.width || GIT_PANEL_WIDTH
      var height = node.offsetHeight || box.height
      var left = Math.max(10, Math.min(rect.right - width, globalThis.innerWidth - width - 10))
      var top = rect.bottom + 6
      if (top + height > globalThis.innerHeight - 10) top = Math.max(10, rect.top - height - 6)
      node.style.position = 'fixed'
      node.style.left = left + 'px'
      node.style.top = top + 'px'
    }

    /**
     * Markup builders, split out of the mount functions so a test can assert what
     * a given gitState renders without a DOM. Everything user-supplied is escaped
     * here, at the one place the markup is produced.
     */
    function gitActionsMarkup(state) {
      var isRepo = state && state.isRepo !== false
      var dirtyFiles = isRepo && state.totals ? Number(state.totals.n) || 0 : 0
      var dirtyCount = dirtyFiles > 0 ? '<span class="dcp-git-hint">未提交 ' + dirtyFiles + ' 个</span>' : ''
      var canCommit = dirtyFiles > 0
      var canPush = isRepo && state.hasRemote === true && state.hasUpstream === true && Number(state.ahead) > 0
      return '<div class="dcp-git-actions">' +
        '<button type="button" class="dcp-git-item" data-act="commit"' + (canCommit ? '' : ' disabled') + '><span>提交</span>' + dirtyCount + '</button>' +
        '<button type="button" class="dcp-git-item" data-act="push"' + (canPush ? '' : ' disabled') + '><span>推送</span></button>' +
        '<button type="button" class="dcp-git-item" data-act="switch"' + (isRepo ? '' : ' disabled') + '><span>切换分支</span>' + gitGlyph('list', 17) + '</button>' +
        '<button type="button" class="dcp-git-item" data-act="init"' + (!state || isRepo ? ' disabled' : '') + '><span>初始化 Git</span></button></div>'
    }

    function gitMenuMarkup(state) {
      return '<div class="dcp-git-changes"><div data-git-changes>' +
        (state ? gitChangesMarkup(state) : '<div class="dcp-git-file-status" role="status">正在读取 Git 状态…</div>') +
        '</div><div data-git-actions>' + gitActionsMarkup(state) + '</div></div>'
    }

    function gitChangesMarkup(state) {
      var project = state.project && state.project.name ? state.project.name : '当前项目'
      var label = state.isRepo === false ? '未初始化 Git 仓库' : (state.branch || state.detachedSha || 'HEAD')
      return '<div class="dcp-git-project" title="' + gitEscape(state.project && state.project.root || project) + '">' +
        '<span class="dcp-git-project-name">' + gitEscape(project) + ' · ' + gitEscape(label) + '</span><span class="dcp-git-counts"><span class="dcp-git-add">+' + state.totals.add + '</span><span class="dcp-git-del">-' + state.totals.del + '</span></span></div>' +
        '<div class="dcp-git-files-title">未提交的文件 · ' + state.totals.n + '</div>'
    }

    function gitBranchPopMarkup() {
      return '<input type="search" class="dcp-git-search" aria-label="搜索分支" name="branch-search" autocomplete="off" spellcheck="false" placeholder="搜索分支…" data-git-search>' +
        '<div class="dcp-git-menu-title">分支</div><div class="dcp-git-list" role="menu" aria-label="本地分支" data-git-branches></div>' +
        '<button type="button" class="dcp-git-create" data-git-create><span class="dcp-git-create-icon" aria-hidden="true">＋</span><span>创建并检出新分支…</span></button>'
    }

    /** One text-input dialog shared by the branch-create and commit flows. */
    function gitDialogMarkup(spec) {
      var inputName = spec.inputName === undefined ? 'git-input' : spec.inputName
      var spellcheck = spec.spellcheck === false ? ' spellcheck="false"' : ''
      var body = spec.choices === undefined
        ? '<div class="dcp-git-field"><label for="dcp-git-input">' + gitEscape(spec.label) + '</label>' +
              '<input id="dcp-git-input" name="' + gitEscape(inputName) + '" data-git-input autocomplete="off"' + spellcheck + ' placeholder="' + gitEscape(spec.placeholder) + '"><div class="dcp-git-error" data-git-error role="alert"></div></div>'
        : '<p class="dcp-git-ask">' + gitEscape(spec.body) + '</p>'
      var foot = spec.choices === undefined
        ? '<button type="button" class="dcp-git-btn2" data-git-cancel>取消</button>' +
          '<button type="button" class="dcp-git-btn2" data-primary="1" data-git-confirm disabled>' + gitEscape(spec.confirmLabel) + '</button>'
        : spec.choices.map(function (choice) {
            return '<button type="button" class="dcp-git-btn2"' + (choice.primary === true ? ' data-primary="1"' : '') + ' data-git-choice="' + gitEscape(choice.value) + '">' + gitEscape(choice.label) + '</button>'
          }).join('')
      return '<div class="dcp-git-dialog" role="dialog" aria-modal="true" aria-labelledby="dcp-git-dialog-title">' +
        '<div class="dcp-git-dhead"><span id="dcp-git-dialog-title">' + gitEscape(spec.title) + '</span>' +
        '<button type="button" class="dcp-git-x" aria-label="关闭对话框" data-git-cancel>✕</button></div>' +
        '<div class="dcp-git-dbody">' + body +
          (spec.warn === undefined ? '' : '<div class="dcp-git-warn"><span>' + gitEscape(spec.warn) + '</span></div>') +
        '</div>' +
        '<div class="dcp-git-dfoot">' + foot + '</div>' +
      '</div>'
    }

    /**
     * Mount the menu. `deps` carries the data boundary (`act`) and the two
     * neighbouring surfaces, so a caller — or a test — can stand in for any of
     * them. Returns the node and its closer; ownership of "what is open" stays
     * with the caller (`closeGitSurface`).
     */
    function mountGitMenu(anchor, state, deps) {
      insertStyles()
      var menu = document.createElement('div')
      menu.className = 'dcp-git-menu'
      menu.setAttribute('id', 'dcp-git-menu')
      menu.setAttribute('role', 'dialog')
      menu.setAttribute('aria-label', 'Git 操作')
      menu.innerHTML = gitMenuMarkup(state)
      document.body.appendChild(menu)
      gitPlace(menu, anchor)
      menu.__dcpAnchor = anchor
      menu.__dcpState = state
      menu.__dcpActionsMarkup = gitActionsMarkup(state)
      menu.__dcpCloseTimer = null

      function cancelClose() {
        if (menu.__dcpCloseTimer) {
          globalThis.clearTimeout(menu.__dcpCloseTimer)
          menu.__dcpCloseTimer = null
        }
      }

      function scheduleClose() {
        cancelClose()
        menu.__dcpCloseTimer = globalThis.setTimeout(function () {
          menu.__dcpCloseTimer = null
          var active = document.activeElement
          if (active && active.closest && active.closest('.dcp-git-menu,.dcp-git-pop')) return
          deps.close()
        }, 140)
      }

      function closeBranch() {
        if (gitPop !== null && gitPop.__dcpMenu === menu) {
          var oldTrigger = gitPop.__dcpTrigger
          unmountNode(gitPop)
          gitPop = null
          if (oldTrigger && oldTrigger.isConnected !== false) oldTrigger.setAttribute('aria-expanded', 'false')
        }
      }

      function switchTrigger() {
        return menu.querySelector('[data-act="switch"]')
      }

      menu.__dcpCancelClose = cancelClose
      menu.__dcpScheduleClose = scheduleClose
      menu.__dcpCloseBranch = closeBranch
      menu.__dcpSwitchTrigger = switchTrigger
      menu.addEventListener('mouseenter', cancelClose)
      menu.addEventListener('mouseleave', scheduleClose)

      function update(next) {
        var active = typeof document !== 'undefined' ? document.activeElement : null
        var focusedInMenu = active && active.closest && active.closest('.dcp-git-menu') === menu
        var focusedNode = focusedInMenu && active.closest ? active.closest('[data-act]') : null
        var focusedAct = focusedNode ? focusedNode.getAttribute('data-act') : null
        var popOpen = gitPop !== null && gitPop.__dcpMenu === menu && gitPop.isConnected !== false
        var changes = menu.querySelector('[data-git-changes]')
        var actions = menu.querySelector('[data-git-actions]')
        menu.__dcpState = next
        changes.innerHTML = next ? gitChangesMarkup(next) : '<div class="dcp-git-file-status" role="status">Git 状态读取失败</div>'
        var nextActions = gitActionsMarkup(next)
        if (nextActions !== menu.__dcpActionsMarkup) {
          actions.innerHTML = nextActions
          menu.__dcpActionsMarkup = nextActions
          wireActions(next)
        }
        if (popOpen) {
          var trigger = switchTrigger()
          if (trigger) {
            gitPop.__dcpTrigger = trigger
            trigger.setAttribute('aria-expanded', 'true')
          }
        }
        if (focusedAct !== null) {
          var replacement = menu.querySelector('[data-act="' + focusedAct + '"]')
          if (replacement && !replacement.disabled) replacement.focus()
        }
      }

      function wireActions(current) {
        Array.prototype.forEach.call(menu.querySelectorAll('[data-act]'), function (node) {
          var act = node.getAttribute('data-act')
          if (act === 'switch') {
            node.setAttribute('aria-haspopup', 'dialog')
            node.setAttribute('aria-expanded',
              gitPop !== null && gitPop.__dcpMenu === menu && gitPop.__dcpTrigger === node && gitPop.isConnected !== false ? 'true' : 'false')
          }
          node.addEventListener('mouseenter', function () {
            cancelClose()
            if (act === 'switch') {
              if (menu.__dcpState === null || menu.__dcpState.isRepo === false || node.disabled === true) return
              menu.__dcpOpenRequest = { state: menu.__dcpState, trigger: node, focus: false, menu: menu }
              deps.openBranchPop(anchor, menu.__dcpState)
            } else {
              closeBranch()
            }
          })
          node.addEventListener('click', function (event) {
            event.stopPropagation()
            if (node.disabled === true) return
            if (act === 'switch') {
              menu.__dcpOpenRequest = { state: menu.__dcpState, trigger: node, focus: true, menu: menu }
              deps.openBranchPop(anchor, menu.__dcpState)
              return
            }
            deps.close()
            if (act === 'init') deps.act('gitInit', {}, '已初始化 Git 仓库', anchor)
            else if (act === 'commit') deps.openCommitDialog(anchor)
            else if (act === 'push') deps.act('gitPush', {}, '已推送', anchor)
          })
          node.addEventListener('keydown', function (event) {
            if (act !== 'switch' || (event.key !== 'ArrowRight' && event.key !== 'ArrowDown')) return
            if (node.disabled === true || menu.__dcpState === null) return
            event.preventDefault()
            event.stopPropagation()
            menu.__dcpOpenRequest = { state: menu.__dcpState, trigger: node, focus: true, menu: menu }
            deps.openBranchPop(anchor, menu.__dcpState)
          })
        })
      }
      wireActions(state)
      return {
        node: menu,
        update: update,
        close: function () {
          cancelClose()
          unmountNode(menu)
        }
      }
    }

    /** The branch list, its search box and the create-and-switch flow. */
    function mountGitBranchPop(anchor, state, deps, options) {
      options = options || {}
      insertStyles()
      var pop = document.createElement('div')
      pop.className = 'dcp-git-pop'
      pop.innerHTML = gitBranchPopMarkup()
        pop.setAttribute('role', 'dialog')
        pop.setAttribute('aria-label', '切换分支')
      document.body.appendChild(pop)
      var menu = options.menu || null
      var trigger = options.trigger || anchor
      pop.__dcpMenu = menu
      pop.__dcpTrigger = trigger
      pop.__dcpCloseTimer = null
      var rect = anchor.getBoundingClientRect()
      var box = pop.getBoundingClientRect()
      var menuRect = menu && menu.getBoundingClientRect ? menu.getBoundingClientRect() : rect
      var boxWidth = pop.offsetWidth || box.width
      var boxHeight = pop.offsetHeight || box.height
      var left = menuRect.left - boxWidth - 2
      if (left < 10) left = menuRect.right + 2
      left = Math.max(10, Math.min(left, globalThis.innerWidth - boxWidth - 10))
      var top = Math.max(10, Math.min(menuRect.top, globalThis.innerHeight - boxHeight - 10))
      pop.style.position = 'fixed'
      pop.style.left = left + 'px'
      pop.style.top = top + 'px'

      var currentState = state
      var searchInput = pop.querySelector('[data-git-search]')
      var createButton = pop.querySelector('[data-git-create]')
      var branchList = pop.querySelector('[data-git-branches]')
      pop.__dcpFocusTimer = null

      function cancelHoverClose() {
        if (pop.__dcpCloseTimer) {
          globalThis.clearTimeout(pop.__dcpCloseTimer)
          pop.__dcpCloseTimer = null
        }
        if (menu && typeof menu.__dcpCancelClose === 'function') menu.__dcpCancelClose()
      }

      function scheduleHoverClose() {
        cancelHoverClose()
        if (menu && typeof menu.__dcpScheduleClose === 'function') {
          menu.__dcpScheduleClose()
          return
        }
        pop.__dcpCloseTimer = globalThis.setTimeout(function () {
          pop.__dcpCloseTimer = null
          unmountNode(pop)
        }, 140)
      }

      pop.addEventListener('mouseenter', cancelHoverClose)
      pop.addEventListener('mouseleave', scheduleHoverClose)

      function returnToMenu() {
        var returnTo = pop.__dcpTrigger
        if (typeof options.onClose === 'function') options.onClose()
        else {
          unmountNode(pop)
          if (returnTo && returnTo.isConnected !== false) returnTo.focus()
        }
      }

      pop.addEventListener('keydown', function (event) {
        if (event.key !== 'ArrowLeft' && event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        returnToMenu()
      })

      function draw(keyword) {
        var list = pop.querySelector('[data-git-branches]')
        var active = typeof document !== 'undefined' ? document.activeElement : null
        var activeRow = active && active.closest ? active.closest('[data-branch]') : null
        var activeBranch = activeRow ? activeRow.getAttribute('data-branch') : null
        var blockedNames = {}
        ;(currentState.blockedBranches || []).forEach(function (item) { blockedNames[item.branch] = item.path })
        var query = (keyword || '').trim().toLowerCase()
        var rows = (currentState.branches || []).filter(function (item) { return item.name.toLowerCase().indexOf(query) >= 0 })
        if (rows.length === 0) { list.innerHTML = '<div class="dcp-git-empty">没有匹配的分支</div>'; return }
        list.innerHTML = rows.map(function (item) {
          var on = item.current === true
          var disabled = blockedNames[item.name] !== undefined
          var dirtyNote = on && currentState.totals.n > 0 ? '<span class="dcp-git-bnote">未提交: ' + currentState.totals.n + ' 个文件</span>' : ''
          return '<button type="button" role="menuitem" class="dcp-git-brow" data-branch="' + gitEscape(item.name) + '"' + (disabled ? ' data-disabled="1" aria-disabled="true" disabled' : '') + (on ? ' data-on="1" aria-current="true"' : '') + '>' +
            '<span class="dcp-git-btext"><span class="dcp-git-bname">' + gitEscape(item.name) + '</span>' +
            (dirtyNote || (item.note ? '<span class="dcp-git-bnote">' + gitEscape(item.note) + '</span>' : '')) + '</span>' +
            (on ? '<span class="dcp-git-check">' + gitIcon('check', 14) + '</span>' : '') + '</button>'
        }).join('')
        Array.prototype.forEach.call(list.querySelectorAll('[data-branch]'), function (node) {
          node.addEventListener('click', function () {
            if (node.getAttribute('data-disabled') === '1') return
            var branch = node.getAttribute('data-branch')
            deps.close()
            // Uncommitted work rides along on a checkout, so the user decides whether
            // to commit it first. A clean tree switches straight away.
            if (currentState.totals.n > 0) deps.askDirtySwitch(anchor, currentState, branch)
            else deps.switchBranch(branch, anchor)
          })
        })
        if (activeBranch !== null) {
          var replacement = Array.prototype.find.call(list.querySelectorAll('[data-branch]'), function (node) {
            return node.getAttribute('data-branch') === activeBranch
          })
          if (replacement && !replacement.disabled) replacement.focus()
        }
      }
      draw('')
      branchList.addEventListener('keydown', function (event) {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        var rows = Array.prototype.filter.call(branchList.querySelectorAll('[data-branch]'), function (node) { return !node.disabled })
        if (rows.length === 0) return
        var row = event.target && event.target.closest ? event.target.closest('[data-branch]') : null
        var index = rows.indexOf(row)
        if (index < 0) index = event.key === 'ArrowDown' ? -1 : 0
        index = (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
        event.preventDefault()
        rows[index].focus()
      })
      searchInput.addEventListener('input', function (event) {
        draw(event.target.value)
      })
      searchInput.addEventListener('keydown', function (event) {
        if (event.key !== 'ArrowDown') return
        var first = Array.prototype.find.call(branchList.querySelectorAll('[data-branch]'), function (node) {
          return node.getAttribute('data-disabled') !== '1'
        })
        if (first) {
          event.preventDefault()
          first.focus()
        }
      })
      createButton.addEventListener('click', function () { deps.openCreateDialog(anchor, currentState) })
      if (options.focus !== false) {
        pop.__dcpFocusTimer = globalThis.setTimeout(function () {
          pop.__dcpFocusTimer = null
          if (pop.isConnected !== false) searchInput.focus()
        }, 40)
      }
      function update(next) {
        currentState = next
        draw(searchInput.value)
      }
      return {
        node: pop,
        update: update,
        focusSearch: function () {
          cancelHoverClose()
          if (pop.__dcpFocusTimer) {
            globalThis.clearTimeout(pop.__dcpFocusTimer)
            pop.__dcpFocusTimer = null
          }
          searchInput.focus()
        },
        close: function () {
          cancelHoverClose()
          if (pop.__dcpFocusTimer) {
            globalThis.clearTimeout(pop.__dcpFocusTimer)
            pop.__dcpFocusTimer = null
          }
          unmountNode(pop)
        }
      }
    }

    /** The shared naming/message dialog. */
    function mountGitDialog(spec) {
      insertStyles()
      var dialog = document.createElement('div')
      dialog.className = 'dcp-git-backdrop'
      dialog.innerHTML = gitDialogMarkup(spec)
      document.body.appendChild(dialog)
      var cancel = function () { spec.onCancel() }
      dialog.addEventListener('mousedown', function (event) { if (event.target === dialog) cancel() })
      Array.prototype.forEach.call(dialog.querySelectorAll('[data-git-cancel]'), function (node) {
        node.addEventListener('click', cancel)
      })
      var input = dialog.querySelector('[data-git-input]')
      var confirm = dialog.querySelector('[data-git-confirm]')
      var errorText = dialog.querySelector('[data-git-error]')
      var controls = dialog.querySelectorAll('button, input')
      dialog.addEventListener('keydown', function (event) {
        if (event.key !== 'Tab') return
        var enabled = Array.prototype.filter.call(controls, function (node) { return !node.disabled })
        if (enabled.length === 0) return
        var index = enabled.indexOf(document.activeElement)
        if (event.shiftKey && index <= 0) { event.preventDefault(); enabled[enabled.length - 1].focus() }
        else if (!event.shiftKey && index === enabled.length - 1) { event.preventDefault(); enabled[0].focus() }
      })
      if (spec.choices !== undefined) {
        Array.prototype.forEach.call(dialog.querySelectorAll('[data-git-choice]'), function (node) {
          node.addEventListener('click', function () { spec.onChoice(node.getAttribute('data-git-choice')) })
        })
        globalThis.setTimeout(function () { var first = dialog.querySelector('[data-git-choice]'); if (first) first.focus() }, 40)
        return { node: dialog, close: function () { unmountNode(dialog) } }
      }
      var submit = function () {
        var value = input.value.trim()
        if (value === '') return
        if (confirm.disabled) return
        confirm.disabled = true
        input.disabled = true
        errorText.textContent = ''
        spec.onConfirm(value, function (message) {
          input.disabled = false
          confirm.disabled = false
          errorText.textContent = message
          input.focus()
        })
      }
      input.addEventListener('input', function () {
        confirm.disabled = input.value.trim() === ''
      })
      input.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return
        event.preventDefault()
        submit()
      })
      confirm.addEventListener('click', submit)
      globalThis.setTimeout(function () { input.focus() }, 40)
      return { node: dialog, close: function () { unmountNode(dialog) } }
    }

    /**
     * The real deps every surface mounts with outside of a test: the RPC action, the
     * toast, the closer and the neighbouring surfaces. Each neighbour reads this same
     * object, so overriding one entry in a test reaches the whole chain.
     */
    function gitSurfaceDeps(overrides) {
      var deps = {
        act: gitAct,
        toast: showToast,
        close: closeGitSurface,
        openBranchPop: null,
        openCommitDialog: null,
        openCreateDialog: null,
        switchBranch: null,
        askDirtySwitch: null
      }
      deps.openBranchPop = function (anchor) { openGitBranchPop(anchor, deps) }
      deps.openCommitDialog = function (anchor) { openGitCommitDialog(anchor, deps) }
      deps.openCreateDialog = function (anchor, state) { openGitBranchCreateDialog(anchor, state, deps) }
      deps.switchBranch = function (branch, anchor) {
        return deps.act('gitBranchSwitch', { branch: branch }, '已切换到分支 ' + branch, anchor)
      }
      deps.askDirtySwitch = function (anchor, state, branch) { openGitDirtySwitchDialog(anchor, state, branch, deps) }
      return Object.assign(deps, overrides || {})
    }

    /** Thin wrappers: fetch, mount, and record which surface is open. */
    function toggleGitMenu(anchor, sessionRef) {
      insertStyles()
      if (gitMenu !== null && gitBinding && gitBinding.anchor === anchor && gitBindingActive(gitBinding)) {
        gitRequestId += 1
        closeGitSurface()
        return
      }
      var binding = gitSessionBinding(anchor, sessionRef)
      if (binding === null || !gitBindingActive(binding)) {
        showToast('无法识别当前会话', { tone: 'error' })
        return
      }
      if (gitBusy) {
        showToast('Git 操作进行中，请稍候')
        return
      }
      gitBinding = binding
      closeGitSurface()
      var requestId = ++gitRequestId
      var cached = gitStateCache !== null && gitStateCache.sessionId === binding.sessionId ? gitStateCache.state : null
      gitStateData = cached
      gitMenuSurface = mountGitMenu(anchor, cached, gitSurfaceDeps())
      gitMenu = gitMenuSurface.node
      setGitTriggerExpanded(anchor, true)
      var surface = gitMenuSurface
      function focusFirst() {
        var first = surface.node.querySelector('[data-act]:not(:disabled)')
        if (first) first.focus()
      }
      if (cached !== null) focusFirst()
      gitRefresh(binding).then(function (state) {
        if (requestId !== gitRequestId || binding !== gitBinding) return
        if (!gitBindingActive(binding)) {
          if (gitMenuSurface === surface) closeGitSurface()
          return
        }
        if (gitMenuSurface !== surface) return
        if (state !== null || cached === null) surface.update(state)
          if (cached === null) focusFirst()
        scheduleGitRefresh(binding, surface)
      })
    }

    function scheduleGitRefresh(binding, surface) {
      gitRefreshTimer = globalThis.setTimeout(function () {
        gitRefreshTimer = null
        if (gitMenuSurface !== surface || gitBinding !== binding) return
        if (!gitBindingActive(binding)) { closeGitSurface(); return }
        if (document.hidden || gitBusy) { scheduleGitRefresh(binding, surface); return }
        gitRefresh(binding).then(function (state) {
          if (gitMenuSurface !== surface || gitBinding !== binding) return
          if (!gitBindingActive(binding)) { closeGitSurface(); return }
          if (state !== null) {
            surface.update(state)
            if (gitPop !== null && gitPop.isConnected !== false && typeof gitPop.__dcpUpdate === 'function') {
              gitPop.__dcpUpdate(state)
            }
          }
          scheduleGitRefresh(binding, surface)
        })
      }, GIT_REFRESH_INTERVAL_MS)
    }

    function openGitBranchPop(anchor, deps) {
      var menu = gitMenu
      var request = menu && menu.__dcpOpenRequest ? menu.__dcpOpenRequest : null
      var state = request && request.state ? request.state : gitStateData
      if (state === null) return
      var trigger = request && request.trigger ? request.trigger : anchor
      if (gitPop !== null && gitPop.isConnected !== false && gitPop.__dcpMenu === menu && gitPop.__dcpTrigger === trigger) {
        if (typeof gitPop.__dcpUpdate === 'function') gitPop.__dcpUpdate(state)
        trigger.setAttribute('aria-expanded', 'true')
        if (request && request.focus === true && typeof gitPop.__dcpFocusSearch === 'function') gitPop.__dcpFocusSearch()
        return
      }
      if (gitPop !== null) {
        var oldTrigger = gitPop.__dcpTrigger
        var oldSurface = gitPop
        unmountNode(oldSurface)
        if (oldTrigger && oldTrigger.isConnected !== false) oldTrigger.setAttribute('aria-expanded', 'false')
      }
      var closeBranchPop = function (returnFocus) {
        var returnTo = gitPop && gitPop.__dcpTrigger
        if (gitPop !== null) unmountNode(gitPop)
        gitPop = null
        if (returnTo && returnTo.isConnected !== false) {
          returnTo.setAttribute('aria-expanded', 'false')
          if (returnFocus && typeof returnTo.focus === 'function') returnTo.focus()
        }
      }
      var surface = mountGitBranchPop(anchor, state, deps, {
        menu: menu,
        trigger: trigger,
        focus: !request || request.focus !== false,
        onClose: function () { closeBranchPop(true) }
      })
      gitPop = surface.node
      gitPop.__dcpUpdate = surface.update
      gitPop.__dcpFocusSearch = surface.focusSearch
      trigger.setAttribute('aria-expanded', 'true')
    }

    function openGitCommitDialog(anchor, deps, thenSwitchTo) {
      deps.close()
      gitDialog = mountGitDialog({
        title: '提交',
          label: '提交信息',
          placeholder: '填写提交信息…',
          inputName: 'commit-message',
        confirmLabel: '提交',
        warn: '将暂存全部未提交文件（git add -A）',
        onCancel: deps.close,
        onConfirm: function (message, onError) {
          var accepted = deps.act('gitCommit', { message: message }, '已提交', anchor, function () {
            deps.close()
            if (thenSwitchTo !== undefined) deps.switchBranch(thenSwitchTo, anchor)
          }, onError)
          if (accepted === false) onError('操作未开始，请重试')
        }
      }).node
    }

    function openGitBranchCreateDialog(anchor, state, deps) {
      deps.close()
      gitDialog = mountGitDialog({
        title: '新建分支',
        label: '分支名',
        placeholder: '例如 feature/login',
          inputName: 'branch-name',
          spellcheck: false,
        confirmLabel: '创建并切换',
        onCancel: deps.close,
        onConfirm: function (branch, onError) {
          var base = state.branch || state.detachedSha || state.mainBranch || ''
          if (base === '') {
            onError('无法确定基点分支')
            return
          }
          var accepted = deps.act('gitBranchCreate', { name: branch, base: base }, '已创建并切换到分支 ' + branch, anchor, function () { deps.close() }, onError)
          if (accepted === false) onError('操作未开始，请重试')
        }
      }).node
    }

    /**
     * Switching away with uncommitted work: say how much is at stake and let the
     * user either commit it first or ride the changes over to the other branch.
     */
    function openGitDirtySwitchDialog(anchor, state, branch, deps) {
      deps.close()
      gitDialog = mountGitDialog({
        title: '切换分支',
        body: '当前分支「' + (state.branch || 'HEAD') + '」有 ' + state.totals.n + ' 个未提交文件。先提交再切换，还是直接把改动带过去？',
        choices: [
          { value: 'commit', label: '提交后切换', primary: true },
          { value: 'switch', label: '直接切换' }
        ],
        onCancel: deps.close,
        onChoice: function (choice) {
          if (choice === 'commit') openGitCommitDialog(anchor, deps, branch)
          else {
            var accepted = deps.switchBranch(branch, anchor)
            if (accepted !== false) deps.close()
          }
        }
      }).node
    }

    /** The button's inner markup: the Git glyph plus its label. */
    function gitButtonHtml() {
      return gitGlyph('git', 14) + '<span>Git</span>'
    }

    /**
     * The header entry button, as a slot occupant.
     *
     * The host's header renderer creates and owns this node, so it is re-created with
     * the header instead of being chased back into place by a timer — and it inherits
     * the host's theme variables, hover state and drag-region handling for free. The
     * handler passes the node itself as the anchor the floating surfaces position off.
     */
    function GitButton(props) {
      var sessionRef = React.useRef(null)
      sessionRef.current = props && props.sessionId
      return React.createElement('button', {
        type: 'button',
        className: 'dcp-git-btn',
        'aria-label': 'Git 操作',
        'aria-haspopup': 'dialog',
        'aria-expanded': 'false',
        onMouseDown: function (event) { event.preventDefault() },
        onClick: function (event) {
          event.preventDefault()
          event.stopPropagation()
          toggleGitMenu(event.currentTarget, sessionRef)
        },
        dangerouslySetInnerHTML: { __html: gitButtonHtml() }
      })
    }

    /**
     * Dismiss the floating surfaces on an outside click or Escape.
     *
     * The button belongs to the slot system, which owns mounting and cleanup, so only
     * these document-level listeners live here.
     */
    function installDismissal() {
      if (typeof document === 'undefined') return function () {}
      var onDown = function (event) {
        if (gitMenu === null && gitPop === null && gitDialog === null) return
        if (event.target.closest && (event.target.closest('.dcp-git-btn') !== null ||
          event.target.closest('.dcp-git-menu, .dcp-git-pop, .dcp-git-backdrop') !== null)) return
        closeGitSurface()
      }
      var onKey = function (event) { if (event.key === 'Escape') closeGitSurface() }
      document.addEventListener('mousedown', onDown, true)
      document.addEventListener('keydown', onKey, true)
      return function () {
        document.removeEventListener('mousedown', onDown, true)
        document.removeEventListener('keydown', onKey, true)
        closeGitSurface()
      }
    }

    //#endregion

    //#region plugin body

    return {
      // Only `slots` is hard-required, and only for the operation toast.
      inject: ['slots'],
      // The seam a test drives: the markup builders, the mount functions and the
      // real deps. Mirrors the host half's `export const __test`.
      __test: {
        gitMenuMarkup: gitMenuMarkup,
        gitBranchPopMarkup: gitBranchPopMarkup,
        gitDialogMarkup: gitDialogMarkup,
        mountGitMenu: mountGitMenu,
        mountGitBranchPop: mountGitBranchPop,
        mountGitDialog: mountGitDialog,
        GitButton: GitButton,
        rpcCall: rpcCall,
        HEADER_SLOT: HEADER_SLOT,
        HEADER_ORDER: HEADER_ORDER,
        deps: gitSurfaceDeps
      },
      apply: function (ctx) {
        state.connection = ctx.get('connection') || null

        // `connection` belongs to a sibling entry that may activate after this
        // one, so re-sample it when it arrives. Reading it once left the menu
        // unable to reach the host in the desktop build.
        ctx.inject(['connection'], function (scope) {
          state.connection = scope.connection || null
          emit()
        })

        insertStyles()

        var releaseDismissal = installDismissal()

        var slots = ctx.get('slots')
        slots.inject('shell.overlay', function () {
          return slots.register({ name: 'shell.overlay', id: 'codex-parity-toast' }, ToastHost)
        })

        // The Git entry button is an ordinary slot occupant, exactly like the shell's
        // own workspace pill and open-in-app actions. Registering here means the host
        // renders and owns the node: no DOM injection, no re-anchoring timer, and the
        // stylesheet-removal failure that came with them cannot reach the button.
        slots.inject(HEADER_SLOT, function () {
          return slots.register({ name: HEADER_SLOT, id: 'codex-parity-git', order: HEADER_ORDER }, GitButton)
        })

        ctx.effect(function () {
          return function () {
            releaseDismissal()
            listeners.clear()
          }
        }, 'dsh-codex-parity: client lifetime')

        console.log(LOG + ' client ready')
      }
    }
  }

  globalThis.__ModuleLoader__.load({ id: pluginId, factory: factory })
})()
