/**
 * dsh-codex-parity — client half.
 *
 * Loaded as a Cordis client plugin through `window.__ModuleLoader__.load`, so the
 * whole body is an IIFE whose factory receives `require`. Only `react` and
 * `react-dom` are required; every other dependency arrives through `ctx`.
 *
 * Four Codex-desktop parity features:
 *   ① message → add to a new conversation   (fork at the message's turn, open child)
 *   ② message → ask in the sidebar          (right-sidebar tab type; asks against the session)
 *   ③ message → edit and resend             (newest user turn only; fork before, resend in child)
 *   ④ session row menu / right-click → delete conversation (trash-backed, undoable)
 *
 * Why the message actions are a DOM layer: `conversation.chat.node` is a *keyed*
 * slot and `dsh-client-ui-chat` already owns the `user` cell, so re-registering
 * that key — at any priority — throws at load. Anchoring on the stable
 * `[data-chat-flow-kind="user"]` / `[data-chat-turn]` attributes instead keeps the
 * native bubble, its Markdown projection and its copy button untouched, and works
 * for every message rather than only the last one.
 */
;(function () {
  var pluginId = 'dsh-codex-parity'

  var factory = function (require) {
    var React = require('react')
    var ReactDOM = require('react-dom')

    var RPC_CHANNEL = '/codex-parity'
    var PREF_KEY = 'dsh-codex-parity.preferences.v1'
    var MENU_ID = 'codex-parity-delete'
    var TAB_ID = 'dsh-codex-parity.ask'
    var TAB_KIND = 'codex-parity-ask'
    var ROW_CLASS = 'dcp-msg-actions'
    var LOG = '[dsh-codex-parity]'

    //#region styles

    var CSS = [
      '.dcp-msg-actions{display:flex;align-items:center;gap:2px;height:26px;opacity:0;transition:opacity 90ms}',
      '.dcp-msg-actions[data-visible="1"]{opacity:1}',
      '[data-chat-flow-kind="user"]:hover .dcp-msg-actions,',
      '[data-chat-flow-kind="user"]:focus-within .dcp-msg-actions,',
      '.dcp-msg-actions:focus-within{opacity:1}',
      '@media (hover:none){.dcp-msg-actions{opacity:1}}',
      '.dcp-act{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;',
      'padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);',
      'cursor:pointer;transition:background-color .12s,color .12s}',
      '.dcp-act:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);',
      'color:var(--dsw-alias-label-primary)}',
      '.dcp-act:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      '.dcp-act:disabled{opacity:.35;cursor:default}',
      '.dcp-act svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.6;',
      'stroke-linecap:round;stroke-linejoin:round}',
      '.dcp-toast{position:fixed;left:50%;bottom:28px;z-index:2147483000;transform:translateX(-50%);',
      'display:flex;align-items:center;gap:12px;max-width:min(600px,calc(100vw - 32px));',
      'padding:10px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;',
      'background:var(--dsw-alias-bg-elevated,var(--dsw-alias-bg-base));',
      'color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.5;',
      'box-shadow:0 8px 30px rgba(0,0,0,.22)}',
      '.dcp-toast button{padding:3px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;',
      'background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}',
      '.dcp-toast button:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.dcp-toast[data-tone="error"]{border-color:var(--dsw-alias-error,var(--dsw-alias-border-l2))}',
      '.dcp-editor{box-sizing:border-box;width:100%;margin-top:8px;padding:12px 14px;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:14px;',
      'background:var(--dsw-alias-bg-elevated,var(--dsw-alias-bg-base));',
      'color:var(--dsw-alias-label-primary);box-shadow:0 6px 24px rgba(0,0,0,.14)}',
      '.dcp-editor-field{box-sizing:border-box;display:block;width:100%;min-height:46px;max-height:40vh;',
      'padding:0;border:0;outline:none;background:transparent;color:inherit;',
      'font:inherit;font-size:14px;line-height:1.6;resize:none;overflow:auto}',
      '.dcp-editor-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}',
      '.dcp-editor-error{margin:8px 0 0;color:var(--dsw-alias-error,var(--dsw-alias-label-secondary));font-size:12px;line-height:1.5}',
      '.dcp-btn{height:32px;padding:0 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;',
      'background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}',
      '.dcp-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dcp-btn:disabled{opacity:.45;cursor:default}',
      '.dcp-btn-primary{border:0;background:var(--dsw-alias-state-business-primary);color:#fff}',
      '.dcp-field{box-sizing:border-box;width:100%;min-height:96px;margin-top:12px;padding:9px 11px;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);',
      'color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.6;resize:vertical}',
      '.dcp-field:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-1px}',
      '.dcp-ask{display:flex;flex-direction:column;height:100%;min-height:0;',
      'background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}',
      '.dcp-ask-head{flex:none;padding:12px 14px 10px;border-bottom:1px solid var(--dsw-alias-border-l2)}',
      '.dcp-ask-title{font-size:13px;font-weight:600}',
      '.dcp-ask-quote{margin-top:8px;padding:8px 10px;border-left:2px solid var(--dsw-alias-border-l3);',
      'border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);',
      'color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.55;',
      'white-space:pre-wrap;word-break:break-word;max-height:110px;overflow:auto}',
      '.dcp-ask-meta{margin-top:6px;color:var(--dsw-alias-label-tertiary);font-size:11px}',
      '.dcp-ask-log{flex:1;min-height:0;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:14px}',
      '.dcp-turn{display:flex;flex-direction:column;gap:3px}',
      '.dcp-turn-role{color:var(--dsw-alias-label-tertiary);font-size:11px}',
      '.dcp-turn-text{margin:0;white-space:pre-wrap;word-break:break-word;font:inherit;',
      'font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary)}',
      '.dcp-turn[data-role="user"] .dcp-turn-text{color:var(--dsw-alias-label-secondary)}',
      '.dcp-ask-compose{flex:none;display:flex;gap:8px;padding:10px 14px 14px;align-items:flex-end}',
      '.dcp-ask-input{flex:1;min-height:38px;max-height:160px;box-sizing:border-box;padding:9px 11px;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);',
      'color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;resize:vertical}',
      '.dcp-ask-input:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-1px}',
      '.dcp-ask-empty{padding:22px 16px;color:var(--dsw-alias-label-tertiary);font-size:12px;text-align:center}',
      '.dcp-trash-dialog{margin:8px 0;max-height:min(46vh,360px);overflow:auto;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:8px}',
      '.dcp-trash-row{display:flex;align-items:center;gap:10px;padding:9px 12px;font-size:13px}',
      '.dcp-trash-row+.dcp-trash-row{border-top:1px solid var(--dsw-alias-border-l2)}',
      '.dcp-trash-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dcp-trash-size{flex:none;color:var(--dsw-alias-label-tertiary);font-size:12px}',
      '.dcp-menu-item{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border:0;',
      'border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);',
      'font:inherit;font-size:13px;text-align:left;cursor:pointer}',
      '.dcp-menu-item:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dcp-menu-item:disabled{opacity:.45;cursor:default}',
      '.dcp-menu-item[data-danger="1"]{color:var(--dsw-alias-error,var(--dsw-alias-label-primary))}',
      '.dcp-menu-item .dcp-act{width:18px;height:18px;pointer-events:none}',
      '.dcp-settings-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;',
      'gap:24px;min-height:64px;border-bottom:1px solid var(--dsw-alias-border-l2)}',
      '.dcp-settings-label{font-size:14px}',
      '.dcp-settings-desc{margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}'
    ].join('')

    function insertStyles() {
      if (typeof document === 'undefined') return
      var tag = document.querySelector('style[data-plugin="' + pluginId + '"]')
      if (tag === null) {
        tag = document.createElement('style')
        tag.dataset.plugin = pluginId
        document.head.appendChild(tag)
      }
      tag.textContent = CSS
    }

    //#endregion

    //#region icons

    function svg(children) {
      return React.createElement('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, children)
    }

    function IconFork() {
      return svg([
        React.createElement('circle', { key: 'a', cx: '4.5', cy: '3.5', r: '1.9' }),
        React.createElement('circle', { key: 'b', cx: '4.5', cy: '12.5', r: '1.9' }),
        React.createElement('circle', { key: 'c', cx: '11.5', cy: '8', r: '1.9' }),
        React.createElement('path', { key: 'd', d: 'M4.5 5.4v5.2' }),
        React.createElement('path', { key: 'e', d: 'M4.5 8h3.4a2.1 2.1 0 0 0 2.1-2.1V6' })
      ])
    }

    function IconSideAsk() {
      return svg([
        React.createElement('rect', { key: 'a', x: '1.8', y: '2.6', width: '12.4', height: '10.8', rx: '2' }),
        React.createElement('path', { key: 'b', d: 'M9.7 2.6v10.8' })
      ])
    }

    function IconEdit() {
      return svg([
        React.createElement('path', { key: 'a', d: 'M8.6 3l4.4 4.4' }),
        React.createElement('path', { key: 'b', d: 'M2.5 13.5l1-3.6L11 2.4l3.6 3.6-7.5 7.5z' })
      ])
    }

    function IconTrash() {
      return svg([
        React.createElement('path', { key: 'a', d: 'M2.6 4.2h10.8' }),
        React.createElement('path', { key: 'b', d: 'M6.4 4.2V2.8h3.2v1.4' }),
        React.createElement('path', { key: 'c', d: 'M4.2 4.2l.6 9h6.4l.6-9' })
      ])
    }

    //#endregion

    //#region state

    var preferences = { showMessageActions: true, confirmDelete: true, sidebarAsk: true }

    function loadPreferences() {
      try {
        var raw = globalThis.localStorage ? globalThis.localStorage.getItem(PREF_KEY) : null
        var parsed = raw === null ? null : JSON.parse(raw)
        if (parsed !== null && typeof parsed === 'object') {
          if (typeof parsed.showMessageActions === 'boolean') preferences.showMessageActions = parsed.showMessageActions
          if (typeof parsed.confirmDelete === 'boolean') preferences.confirmDelete = parsed.confirmDelete
          if (typeof parsed.sidebarAsk === 'boolean') preferences.sidebarAsk = parsed.sidebarAsk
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

    var state = {
      connected: false,
      capabilities: { canFork: false, canPrompt: false, canTrash: false, canArchive: false, home: '' },
      services: { sessions: null, uiWorkspace: null, sidebarRight: null, connection: null },
      toast: null,
      trashOpen: false,
      trashEntries: [],
      trashLoading: false,
      preferences: preferences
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

    /** Shared snapshot hook so every slotted component re-renders from one store. */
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

    function rpcCall(method, payload) {
      var connection = state.services.connection
      if (connection === null || connection.rpc === undefined) {
        return Promise.reject(new Error('连接尚未就绪'))
      }
      var body = payload === undefined ? {} : payload
      var invoke = function (channel) {
        return connection.rpc.call(channel, method, body)
      }
      return invoke('/api').catch(function (error) {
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
      })
    }

    //#endregion

    //#region toast

    function showToast(message, options) {
      var settings = options || {}
      var token = {
        message: message,
        tone: settings.tone || 'info',
        action: settings.action || null,
        actionLabel: settings.actionLabel || '',
        durationMs: settings.durationMs || 7000
      }
      state.toast = token
      emit()
      globalThis.setTimeout(function () {
        if (state.toast === token) {
          state.toast = null
          emit()
        }
      }, token.durationMs)
    }

    function ToastHost() {
      var current = useSnapshot(function (snapshot) {
        return snapshot.toast
      })
      if (current === null) return null
      var children = [React.createElement('span', { key: 'text' }, current.message)]
      if (current.action !== null) {
        children.push(React.createElement('button', {
          key: 'action',
          type: 'button',
          onClick: function () {
            state.toast = null
            emit()
            try {
              current.action()
            } catch (error) {
              console.warn(LOG + ' toast action failed:', error)
            }
          }
        }, current.actionLabel))
      }
      return React.createElement('div', {
        className: 'dcp-toast',
        'data-tone': current.tone,
        role: current.tone === 'error' ? 'alert' : 'status'
      }, children)
    }

    //#endregion

    //#region helpers

    function activeSessionId() {
      var node = typeof document === 'undefined' ? null : document.querySelector('[data-session-id]')
      if (node !== null) return node.getAttribute('data-session-id')
      var sessions = state.services.sessions
      try {
        if (sessions && typeof sessions.active === 'function') return sessions.active()
      } catch (error) {
        /* no active session accessor in this build */
      }
      return null
    }

    function bubbleText(row) {
      var bubble = row.querySelector('[class*="_bubble"]')
      var target = bubble === null ? row : bubble
      return (target.textContent || '').trim()
    }

    function sessionTitle(sessionId) {
      var sessions = state.services.sessions
      try {
        var list = sessions && sessions.list
        var rows = list && typeof list.getSnapshot === 'function' ? list.getSnapshot() : null
        if (Array.isArray(rows)) {
          for (var index = 0; index < rows.length; index += 1) {
            var row = rows[index]
            if (row && (row.sessionId === sessionId || row.id === sessionId)) {
              var value = row.displayTitle || row.title
              if (typeof value === 'string' && value.trim() !== '') return value.trim()
            }
          }
        }
      } catch (error) {
        /* a missing title list is never fatal */
      }
      return ''
    }

    function derivedTitle(sessionId, suffix) {
      var head = sessionTitle(sessionId)
      if (head === '') return suffix
      var trimmed = head.length > 90 ? head.slice(0, 90) : head
      return trimmed + suffix
    }

    function openSession(sessionId) {
      var uiWorkspace = state.services.uiWorkspace
      try {
        if (uiWorkspace && typeof uiWorkspace.openSession === 'function') {
          uiWorkspace.openSession(sessionId)
          return true
        }
      } catch (error) {
        console.warn(LOG + ' openSession failed:', error)
      }
      return false
    }

    function refreshSessionList() {
      var sessions = state.services.sessions
      try {
        if (sessions && typeof sessions.refresh === 'function') return Promise.resolve(sessions.refresh())
      } catch (error) {
        /* a refresh failure only delays the row disappearing */
      }
      return Promise.resolve()
    }

    //#endregion

    //#region feature actions

    /** ① Fork after this message's turn and open the child. */
    function forkFromTurn(sessionId, turn, label) {
      var payload = { sessionId: sessionId, title: derivedTitle(sessionId, ' · 新对话') }
      if (turn !== undefined && turn !== null && turn !== '') payload.turn = turn
      return rpcCall('forkAt', payload).then(function (result) {
        showToast('已在新对话中打开：' + (label || '该消息'))
        openSession(result.sessionId)
        return result
      }).catch(function (error) {
        showToast('创建新对话失败：' + error.message, { tone: 'error' })
        throw error
      })
    }

    /** ② Open the sidebar ask tab bound to this message. */
    function askInSidebar(sessionId, turn, quote) {
      var sidebarRight = state.services.sidebarRight
      if (sidebarRight === null || sidebarRight === undefined || typeof sidebarRight.openTab !== 'function') {
        showToast('右侧栏不可用：当前构建没有注册 sidebarRight 服务', { tone: 'error' })
        return
      }
      try {
        sidebarRight.openTab(TAB_KIND, {
          params: { sessionId: sessionId, turn: turn, quote: quote }
        })
      } catch (error) {
        showToast('打开侧边提问失败：' + error.message, { tone: 'error' })
      }
    }

    /** ③ Fork before this turn, then resend the edited text into the child. */
    function editAndResend(sessionId, turn, nextText) {
      return rpcCall('forkAt', {
        sessionId: sessionId,
        turn: turn,
        mode: 'before',
        title: derivedTitle(sessionId, ' · 编辑')
      }).then(function (result) {
        return rpcCall('promptSession', { sessionId: result.sessionId, text: nextText }).then(function () {
          showToast('已在分支中重发修改后的消息')
          openSession(result.sessionId)
          return result
        })
      }).catch(function (error) {
        showToast('编辑重发失败：' + error.message, { tone: 'error' })
        throw error
      })
    }

    //#endregion

    //#region inline message editor

    /**
     * One inline editor at a time, anchored inside the conversation area rather
     * than in a centered modal: the pencil on a user message opens a box right
     * below that message, in the same column, so the edit happens in place.
     *
     * The host owns the draft in a DOM node (not React state) because the anchor
     * element is re-rendered by the conversation view on every projection tick;
     * keeping the draft outside React means a repaint cannot discard it.
     */
    var editState = null
    var editListeners = new Set()

    function publishEdit() {
      editListeners.forEach(function (listener) {
        listener()
      })
    }

    function openEditor(payload) {
      editState = {
        sessionId: payload.sessionId,
        turn: payload.turn,
        text: payload.text,
        anchor: payload.anchor || null,
        draft: payload.text,
        busy: false,
        error: ''
      }
      publishEdit()
    }

    function closeEditor() {
      if (editState === null) return
      editState = null
      publishEdit()
    }

    function updateEditor(patch) {
      if (editState === null) return
      editState = Object.assign({}, editState, patch)
      publishEdit()
    }

    function useEditState() {
      var pair = React.useState(0)
      var bump = pair[1]
      React.useEffect(function () {
        var listener = function () {
          bump(function (n) {
            return n + 1
          })
        }
        editListeners.add(listener)
        return function () {
          editListeners.delete(listener)
        }
      }, [])
      return editState
    }

    function InlineMessageEditor() {
      var request = useEditState()
      var fieldRef = React.useRef(null)

      // Focus once per opened editor; refocusing on every render would fight the
      // user's caret while they type.
      React.useEffect(function () {
        if (request === null || fieldRef.current === null) return
        var node = fieldRef.current
        node.focus()
        try {
          node.setSelectionRange(node.value.length, node.value.length)
        } catch (error) {
          /* setSelectionRange is unavailable on some input types */
        }
      }, [request === null ? null : request.sessionId + ':' + String(request.turn)])

      if (request === null) return null

      var submit = function () {
        var text = request.draft.trim()
        if (text === '' || request.busy) return
        updateEditor({ busy: true, error: '' })
        editAndResend(request.sessionId, request.turn, text).then(function () {
          closeEditor()
        }, function (error) {
          // Keep the box open with the draft so nothing typed is lost; the toast
          // already reported the cause.
          updateEditor({ busy: false, error: (error && error.message) || '重发失败' })
        })
      }

      return React.createElement('div', {
        className: 'dcp-editor',
        role: 'group',
        'aria-label': '编辑消息并重发',
        'data-editor-turn': request.turn === null ? '' : String(request.turn)
      }, [
        React.createElement('textarea', {
          key: 'field',
          ref: fieldRef,
          className: 'dcp-editor-field',
          value: request.draft,
          disabled: request.busy,
          rows: 2,
          spellCheck: false,
          onChange: function (event) {
            updateEditor({ draft: event.target.value, error: '' })
          },
          onKeyDown: function (event) {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
              event.preventDefault()
              submit()
            } else if (event.key === 'Escape' && !request.busy) {
              event.preventDefault()
              closeEditor()
            }
          }
        }),
        request.error === '' ? null : React.createElement('p', { key: 'err', className: 'dcp-editor-error' }, request.error),
        React.createElement('div', { key: 'actions', className: 'dcp-editor-actions' }, [
          React.createElement('button', {
            key: 'cancel',
            type: 'button',
            className: 'dcp-btn',
            disabled: request.busy,
            onClick: closeEditor
          }, '取消'),
          React.createElement('button', {
            key: 'submit',
            type: 'button',
            className: 'dcp-btn dcp-btn-primary',
            disabled: request.busy || request.draft.trim() === '',
            onClick: submit
          }, request.busy ? '发送中…' : '发送')
        ])
      ])
    }

    //#endregion
    //#region message action layer

    /**
     * Group rendered user rows by their conversation container so a second
     * conversation on screen (the side-by-side shell another plugin may add)
     * computes its own "latest turn" instead of borrowing the other's.
     */
    function collectConversations() {
      if (typeof document === 'undefined') return []
      var rows = document.querySelectorAll('[data-chat-flow-kind="user"][data-chat-turn]')
      var groups = []
      for (var index = 0; index < rows.length; index += 1) {
        var row = rows[index]
        var container = row.closest('[data-conversation-content]') || row.ownerDocument.body
        var group = null
        for (var scan = 0; scan < groups.length; scan += 1) {
          if (groups[scan].container === container) {
            group = groups[scan]
            break
          }
        }
        if (group === null) {
          group = { container: container, rows: [], turns: [] }
          groups.push(group)
        }
        group.rows.push(row)
        var turn = row.getAttribute('data-chat-turn')
        if (group.turns.indexOf(turn) === -1) group.turns.push(turn)
      }
      return groups
    }

    function unmountNode(node) {
      try {
        ReactDOM.unmountComponentAtNode(node)
      } catch (error) {
        /* nothing was mounted here */
      }
      if (node.parentNode !== null) node.parentNode.removeChild(node)
    }

    function removeMessageLayer() {
      if (typeof document === 'undefined') return
      var bars = document.querySelectorAll('.' + ROW_CLASS)
      for (var index = 0; index < bars.length; index += 1) unmountNode(bars[index])
      var editors = document.querySelectorAll('.' + EDITOR_HOST_CLASS)
      for (var scan = 0; scan < editors.length; scan += 1) unmountNode(editors[scan])
    }

    function actionButton(label, Icon, onRun) {
      var button = document.createElement('button')
      button.type = 'button'
      button.className = 'dcp-act'
      button.title = label
      button.setAttribute('aria-label', label)
      var mount = document.createElement('span')
      mount.style.display = 'inline-flex'
      ReactDOM.render(React.createElement(Icon), mount)
      button.appendChild(mount)
      button.addEventListener('click', function (event) {
        event.stopPropagation()
        event.preventDefault()
        if (button.disabled) return
        try {
          onRun()
        } catch (error) {
          showToast('操作失败：' + (error && error.message ? error.message : String(error)), { tone: 'error' })
        }
      })
      return button
    }

    /**
     * The only action a user message carries: a pencil. Everything else the
     * plugin does (session menus, settings, trash) lives on its own surface.
     */
    function buildRowActions(row, sessionId) {
      var container = row.querySelector('[class*="_userRow"]')
      if (container === null) return null
      var turn = row.getAttribute('data-chat-turn')

      var bar = document.createElement('div')
      bar.className = ROW_CLASS
      bar.setAttribute('data-turn', turn === null ? '' : turn)

      var edit = actionButton('编辑并重发', IconEdit, function () {
        openEditor({
          sessionId: sessionId,
          turn: turn,
          text: bubbleText(row),
          anchor: row
        })
      })
      edit.setAttribute('data-action', 'edit')
      bar.appendChild(edit)

      container.appendChild(bar)
      return bar
    }

    /** Where the inline editor is mounted inside the conversation row. */
    var EDITOR_HOST_CLASS = 'dcp-edit-host'

    function findRow(turn) {
      if (typeof document === 'undefined' || turn === null || turn === undefined) return null
      var rows = document.querySelectorAll('[data-chat-flow-kind="user"][data-chat-turn]')
      for (var index = 0; index < rows.length; index += 1) {
        if (rows[index].getAttribute('data-chat-turn') === String(turn)) return rows[index]
      }
      return null
    }

    /**
     * Keep the inline editor mounted inside the conversation row it belongs to,
     * directly under that message. The editor is re-mounted when the row is
     * rebuilt by a projection tick, because the host node goes with it.
     */
    function reconcileEditor() {
      if (typeof document === 'undefined') return
      var hosts = document.querySelectorAll('.' + EDITOR_HOST_CLASS)
      for (var index = 0; index < hosts.length; index += 1) {
        var node = hosts[index]
        if (editState === null || node.getAttribute('data-host-turn') !== String(editState.turn)) unmountNode(node)
      }
      if (editState === null) return
      var row = findRow(editState.turn)
      if (row === null) return
      var container = row.querySelector('[class*="_userRow"]')
      if (container === null) return
      var host = container.querySelector(':scope > .' + EDITOR_HOST_CLASS)
      if (host === null) {
        host = document.createElement('div')
        host.className = EDITOR_HOST_CLASS
        host.setAttribute('data-host-turn', String(editState.turn))
        container.appendChild(host)
        ReactDOM.render(React.createElement(InlineMessageEditor), host)
      }
    }

    function reconcileMessageLayer() {
      if (typeof document === 'undefined') return
      if (preferences.showMessageActions === false) {
        removeMessageLayer()
        return
      }
      var sessionId = activeSessionId()
      var groups = collectConversations()
      var live = []

      groups.forEach(function (group) {
        var latest = group.turns.length === 0 ? null : group.turns[group.turns.length - 1]
        group.rows.forEach(function (row) {
          var host = row.querySelector('[class*="_userRow"]')
          if (host === null) return
          var turn = row.getAttribute('data-chat-turn')
          var bar = host.querySelector(':scope > .' + ROW_CLASS)
          if (bar !== null && bar.getAttribute('data-turn') !== turn) {
            unmountNode(bar)
            bar = null
          }
          if (bar === null) bar = buildRowActions(row, sessionId)
          if (bar === null) return
          live.push(bar)

          var edit = bar.querySelector('[data-action="edit"]')
          if (edit !== null) {
            var editable = turn === latest
            edit.disabled = !editable
            edit.title = editable ? '编辑并重发' : '只能编辑最新一条消息'
          }
        })
      })

      var all = document.querySelectorAll('.' + ROW_CLASS)
      for (var index = 0; index < all.length; index += 1) {
        if (live.indexOf(all[index]) === -1) unmountNode(all[index])
      }

      reconcileEditor()
    }

    function installMessageLayer() {
      if (typeof document === 'undefined') return function () {}
      var pending = null
      var schedule = function () {
        if (pending !== null) return
        pending = globalThis.requestAnimationFrame(function () {
          pending = null
          try {
            reconcileMessageLayer()
          } catch (error) {
            console.warn(LOG + ' reconcile failed:', error)
          }
        })
      }
      var observer = new MutationObserver(schedule)
      observer.observe(document.body, { childList: true, subtree: true })
      var timer = globalThis.setInterval(schedule, 1500)
      schedule()
      return function () {
        observer.disconnect()
        globalThis.clearInterval(timer)
        if (pending !== null) globalThis.cancelAnimationFrame(pending)
        removeMessageLayer()
      }
    }

    //#endregion
    //#region sidebar ask tab

    function AskTab(props) {
      var info = typeof props.useTabInfo === 'function' ? props.useTabInfo() : null
      var tab = info && info.tab ? info.tab : null
      var params = (tab && tab.params) || {}
      var sessionId = typeof params.sessionId === 'string' ? params.sessionId : null
      var quote = typeof params.quote === 'string' ? params.quote : ''

      var logPair = React.useState({ turns: [], running: false, loading: true, error: '' })
      var log = logPair[0]
      var setLog = logPair[1]
      var draftPair = React.useState('')
      var draft = draftPair[0]
      var setDraft = draftPair[1]
      var busyPair = React.useState(false)
      var busy = busyPair[0]
      var setBusy = busyPair[1]

      var refresh = React.useCallback(function () {
        if (sessionId === null) {
          setLog({ turns: [], running: false, loading: false, error: '' })
          return
        }
        rpcCall('readTail', { sessionId: sessionId, limit: 40 }).then(function (result) {
          setLog({ turns: result.turns || [], running: result.running === true, loading: false, error: '' })
        }).catch(function (error) {
          setLog({ turns: [], running: false, loading: false, error: error.message })
        })
      }, [sessionId])

      React.useEffect(function () {
        refresh()
      }, [refresh])

      React.useEffect(function () {
        if (log.running !== true) return undefined
        var timer = globalThis.setInterval(refresh, 2000)
        return function () {
          globalThis.clearInterval(timer)
        }
      }, [log.running, refresh])

      var send = function () {
        var text = draft.trim()
        if (text === '' || busy || sessionId === null) return
        setBusy(true)
        rpcCall('promptSession', { sessionId: sessionId, text: text }).then(function () {
          setDraft('')
          setLog(function (previous) {
            return Object.assign({}, previous, { running: true })
          })
          globalThis.setTimeout(refresh, 400)
        }).catch(function (error) {
          showToast('提问失败：' + error.message, { tone: 'error' })
        }).finally(function () {
          setBusy(false)
        })
      }

      var header = React.createElement('div', { className: 'dcp-ask-head', key: 'head' }, [
        React.createElement('div', { className: 'dcp-ask-title', key: 't' }, '侧边提问'),
        React.createElement('div', { className: 'dcp-ask-quote', key: 'q' }, quote || '（未附带消息文本）'),
        React.createElement('div', { className: 'dcp-ask-meta', key: 'm' },
          sessionId === null ? '未绑定会话' : (log.running ? '正在回答…' : '就这条消息继续追问'))
      ])

      var body
      if (sessionId === null) {
        body = React.createElement('div', { className: 'dcp-ask-empty', key: 'body' },
          '请从某条消息的「在侧边栏提问」入口打开这个面板。')
      } else if (log.loading) {
        body = React.createElement('div', { className: 'dcp-ask-empty', key: 'body' }, '正在读取对话…')
      } else if (log.turns.length === 0) {
        body = React.createElement('div', { className: 'dcp-ask-empty', key: 'body' },
          log.error ? '读取失败：' + log.error : '还没有内容，直接在下面提问即可。')
      } else {
        body = React.createElement('div', { className: 'dcp-ask-log', key: 'body' },
          log.turns.map(function (turn, index) {
            return React.createElement('div', {
              className: 'dcp-turn',
              key: String(turn.seq) + ':' + index,
              'data-role': turn.role
            }, [
              React.createElement('span', { className: 'dcp-turn-role', key: 'r' },
                turn.role === 'user' ? '你' : '助手'),
              React.createElement('pre', { className: 'dcp-turn-text', key: 'x' }, turn.text)
            ])
          }))
      }

      var compose = React.createElement('div', { className: 'dcp-ask-compose', key: 'compose' }, [
        React.createElement('textarea', {
          key: 'input',
          className: 'dcp-ask-input',
          placeholder: '就这条消息继续追问…（Enter 发送，Shift+Enter 换行）',
          value: draft,
          disabled: sessionId === null || busy,
          onChange: function (event) {
            setDraft(event.target.value)
          },
          onKeyDown: function (event) {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              send()
            }
          }
        }),
        React.createElement('button', {
          key: 'send',
          type: 'button',
          className: 'dcp-btn dcp-btn-primary',
          disabled: busy || draft.trim() === '' || sessionId === null,
          onClick: send
        }, busy ? '发送中' : '提问')
      ])

      return React.createElement('div', { className: 'dcp-ask' }, [header, body, compose])
    }

    function AskTabTitle() {
      return React.createElement('span', null, '侧边提问')
    }

    function registerAskTab(ctx) {
      var disposers = []
      // sidebarRightTabs is provided by dsh-client-ui-sidebar-right, which may
      // activate after this entry — sample it through ctx.inject so the tab type
      // is contributed whenever the provider arrives, not only when it wins the race.
      ctx.inject(['sidebarRightTabs'], function (scope) {
        var tabs = scope.sidebarRightTabs
        if (tabs === undefined || typeof tabs.register !== 'function') {
          console.warn(LOG + ' sidebarRightTabs is unavailable; the ask tab is disabled')
          return
        }
        disposers.push(tabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          multiple: true,
          title: function () {
            return '侧边提问'
          }
        }))
      })
      var slots = ctx.get('slots')
      if (slots !== undefined) {
        // The sidebar-right owner declares these two slots in its own apply(), and
        // sibling entries may activate after this one — so wait for the declaration
        // instead of registering eagerly, which throws 'slot ... is not declared'
        // and fails this whole client entry (the boot audit then blocks the app).
        disposers.push(slots.inject('sidebar.right.pane.tab', function () {
          return slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID }, AskTab)
        }))
        disposers.push(slots.inject('sidebar.right.pane.tab.title', function () {
          return slots.register({ name: 'sidebar.right.pane.tab.title', key: TAB_ID }, AskTabTitle)
        }))
      }
      return function () {
        disposers.forEach(function (dispose) {
          try {
            dispose()
          } catch (error) {
            /* the slot may already be gone */
          }
        })
      }
    }

    //#endregion

    //#region ④ sidebar delete

    function MenuItem(props) {
      return React.createElement('button', {
        type: 'button',
        role: 'menuitem',
        className: 'dcp-menu-item',
        disabled: props.disabled === true,
        'data-danger': props.danger === true ? '1' : undefined,
        onClick: props.disabled === true ? undefined : props.onSelect
      }, [
        React.createElement('span', { key: 'i', className: 'dcp-act' }, React.createElement(props.icon)),
        React.createElement('span', { key: 'l', style: { flex: 1 } }, props.label)
      ])
    }

    function closeMenuFrom(props) {
      if (typeof props.useMenuOpenState !== 'function') return
      try {
        var pair = props.useMenuOpenState()
        if (pair && typeof pair[1] === 'function') pair[1](false)
      } catch (error) {
        /* the menu closes on pointer-leave regardless */
      }
    }

    function DeleteSessionMenuItem(props) {
      var ready = useSnapshot(function (snapshot) {
        return snapshot.connected && snapshot.capabilities.canTrash
      })
      return React.createElement(MenuItem, {
        icon: IconTrash,
        label: '删除会话',
        danger: true,
        disabled: !ready,
        onSelect: function () {
          closeMenuFrom(props)
          beginDelete(props.sessionId, props.displayTitle)
        }
      })
    }

    var contextMenuNode = null
    var contextMenuDismiss = null

    /** The requested right-click menu on a session row. */
    function installSidebarContextMenu() {
      if (typeof document === 'undefined') return function () {}
      var onContextMenu = function (event) {
        var row = event.target && event.target.closest
          ? event.target.closest('[data-row-key^="session:"]')
          : null
        if (row === null) return
        event.preventDefault()
        event.stopPropagation()
        var sessionId = row.getAttribute('data-row-key').slice('session:'.length)
        var titleNode = row.querySelector('[class*="_title"]')
        var title = titleNode === null ? '' : (titleNode.textContent || '').trim()
        openContextMenu(event.clientX, event.clientY, sessionId, title)
      }
      document.addEventListener('contextmenu', onContextMenu, true)
      return function () {
        document.removeEventListener('contextmenu', onContextMenu, true)
        closeContextMenu()
      }
    }

    function openContextMenu(x, y, sessionId, title) {
      closeContextMenu()
      var host = document.createElement('div')
      host.className = 'dcp-modal'
      host.setAttribute('role', 'menu')
      host.style.position = 'fixed'
      host.style.zIndex = '2147483000'
      host.style.padding = '4px'
      host.style.width = '208px'
      host.style.left = Math.max(8, Math.min(x, globalThis.innerWidth - 224)) + 'px'
      host.style.top = Math.max(8, Math.min(y, globalThis.innerHeight - 132)) + 'px'
      document.body.appendChild(host)

      ReactDOM.render(React.createElement('div', null, [
        React.createElement(MenuItem, {
          key: 'rename',
          icon: IconEdit,
          label: '重命名',
          onSelect: function () {
            closeContextMenu()
            renameSession(sessionId, title)
          }
        }),
        React.createElement(MenuItem, {
          key: 'fork',
          icon: IconFork,
          label: '复制为新对话',
          onSelect: function () {
            closeContextMenu()
            forkFromTurn(sessionId, undefined, title)
          }
        }),
        React.createElement(MenuItem, {
          key: 'delete',
          icon: IconTrash,
          label: '删除会话',
          danger: true,
          disabled: !(state.connected && state.capabilities.canTrash),
          onSelect: function () {
            closeContextMenu()
            beginDelete(sessionId, title)
          }
        })
      ]), host)

      contextMenuNode = host
      contextMenuDismiss = function (event) {
        if (host.contains(event.target)) return
        closeContextMenu()
      }
      globalThis.setTimeout(function () {
        if (contextMenuNode === host) document.addEventListener('pointerdown', contextMenuDismiss, true)
      }, 0)
    }

    function closeContextMenu() {
      if (contextMenuNode === null) return
      if (contextMenuDismiss !== null) {
        document.removeEventListener('pointerdown', contextMenuDismiss, true)
        contextMenuDismiss = null
      }
      var node = contextMenuNode
      contextMenuNode = null
      unmountNode(node)
    }

    function renameSession(sessionId, currentTitle) {
      var next = globalThis.prompt('重命名会话', currentTitle || '')
      if (next === null) return
      var title = next.trim()
      if (title === '' || title === currentTitle) return
      var sessions = state.services.sessions
      var call = sessions !== null && typeof sessions.rename === 'function'
        ? sessions.rename(sessionId, title)
        : rpcCall('renameSession', { sessionId: sessionId, title: title })
      Promise.resolve(call).then(function () {
        showToast('已重命名')
        return refreshSessionList()
      }).catch(function (error) {
        showToast('重命名失败：' + error.message, { tone: 'error' })
      })
    }

    function beginDelete(sessionId, title) {
      if (preferences.confirmDelete === false) {
        performDelete(sessionId)
        return
      }
      if (globalThis.confirm(
        '删除会话「' + (title || sessionId) + '」？\n\n' +
        '会话会先移入回收站，可以随时还原；确认不再需要后再永久删除。\n' +
        '（共用缓存与附件不会被删除）'
      )) performDelete(sessionId)
    }

    function performDelete(sessionId, force) {
      rpcCall('trashSession', { sessionId: sessionId, force: force === true }).then(function (result) {
        if (result.status === 'running') {
          if (globalThis.confirm('该会话仍在运行中。停止它的工作并删除吗？')) performDelete(sessionId, true)
          return
        }
        if (result.status === 'gone') {
          showToast('该会话已经不存在')
          return refreshSessionList()
        }
        return refreshSessionList().then(function () {
          var entryId = result.entryId
          showToast('已删除并移入回收站' + (result.sizeText ? '（' + result.sizeText + '）' : ''), {
            actionLabel: '撤销',
            durationMs: 15000,
            action: function () {
              rpcCall('restoreTrash', { entryId: entryId }).then(function () {
                showToast('已还原会话')
                return refreshSessionList()
              }).catch(function (error) {
                showToast('还原失败：' + error.message, { tone: 'error' })
              })
            }
          })
        })
      }).catch(function (error) {
        showToast('删除失败：' + error.message, { tone: 'error' })
      })
    }

    //#endregion

    //#region settings

    function SettingsSection() {
      var connected = useSnapshot(function (snapshot) {
        return snapshot.connected
      })
      var entries = useSnapshot(function (snapshot) {
        return snapshot.trashEntries
      })
      var open = useSnapshot(function (snapshot) {
        return snapshot.trashOpen
      })
      var loading = useSnapshot(function (snapshot) {
        return snapshot.trashLoading
      })
      var caps = useSnapshot(function (snapshot) {
        return snapshot.capabilities
      })

      var setPreference = function (key, value) {
        preferences[key] = value
        savePreferences()
        emit()
      }

      var switchRow = function (key, label, description) {
        return React.createElement('div', { key: key, className: 'dcp-settings-row' }, [
          React.createElement('div', { key: 't' }, [
            React.createElement('div', { key: 'l', className: 'dcp-settings-label' }, label),
            React.createElement('div', { key: 'd', className: 'dcp-settings-desc' }, description)
          ]),
          React.createElement('input', {
            key: 'c',
            type: 'checkbox',
            checked: preferences[key],
            onChange: function (event) {
              setPreference(key, event.target.checked)
            }
          })
        ])
      }

      var loadTrash = function () {
        state.trashLoading = true
        emit()
        rpcCall('listTrash', {}).then(function (result) {
          state.trashEntries = result.entries || []
          state.trashLoading = false
          emit()
        }).catch(function (error) {
          state.trashLoading = false
          emit()
          showToast('读取回收站失败：' + error.message, { tone: 'error' })
        })
      }

      var trashRow = function (entry) {
        return React.createElement('div', { key: entry.entryId, className: 'dcp-trash-row' }, [
          React.createElement('span', { key: 'n', className: 'dcp-trash-name', title: entry.entryId },
            (entry.title || entry.sessionId || entry.entryId) +
            (entry.trashedAt ? '  ·  ' + new Date(entry.trashedAt).toLocaleString() : '')),
          React.createElement('span', { key: 's', className: 'dcp-trash-size' }, entry.sizeText || ''),
          React.createElement('button', {
            key: 'r',
            type: 'button',
            className: 'dcp-btn',
            style: { height: '28px', padding: '0 10px' },
            onClick: function () {
              rpcCall('restoreTrash', { entryId: entry.entryId }).then(function () {
                showToast('已还原会话')
                loadTrash()
                return refreshSessionList()
              }).catch(function (error) {
                showToast('还原失败：' + error.message, { tone: 'error' })
              })
            }
          }, '还原'),
          React.createElement('button', {
            key: 'p',
            type: 'button',
            className: 'dcp-btn',
            style: { height: '28px', padding: '0 10px' },
            onClick: function () {
              if (!globalThis.confirm('永久删除这一条？此操作不可恢复。')) return
              rpcCall('purgeTrash', { entryId: entry.entryId }).then(function () {
                loadTrash()
              }).catch(function (error) {
                showToast('删除失败：' + error.message, { tone: 'error' })
              })
            }
          }, '永久删除')
        ])
      }

      return React.createElement('div', { style: { width: 'min(760px,100%)', padding: '8px 0 40px' } }, [
        React.createElement('h2', {
          key: 'h',
          style: { margin: '0 0 4px', fontSize: '20px', fontWeight: 600 }
        }, 'Codex 功能复刻'),
        React.createElement('p', {
          key: 'p',
          style: { margin: '0 0 12px', color: 'var(--dsw-alias-label-secondary)', fontSize: '13px', lineHeight: 1.6 }
        }, connected
          ? '消息分叉、侧边提问、编辑重发与会话删除均已就绪。' +
            (caps.canFork === false ? '（本部署不支持 fork：分叉类功能会不可用）' : '')
          : '正在连接 Host 端…'),
        switchRow('showMessageActions', '在消息上显示操作条',
          '鼠标悬停用户消息时显示「添加到新对话 / 在侧边栏提问 / 编辑并重发」。'),
        switchRow('sidebarAsk', '启用侧边栏提问',
          '在消息操作条中保留「在侧边栏提问」入口（需要右侧栏可用）。'),
        switchRow('confirmDelete', '删除前二次确认',
          '关闭后点击删除会直接移入回收站（仍然可以撤销）。'),
        React.createElement('div', { key: 'trash', className: 'dcp-settings-row' }, [
          React.createElement('div', { key: 't' }, [
            React.createElement('div', { key: 'l', className: 'dcp-settings-label' }, '回收站'),
            React.createElement('div', { key: 'd', className: 'dcp-settings-desc' },
              caps.trashRoot ? caps.trashRoot : '删除的会话会保留在这里，可还原或永久删除。')
          ]),
          React.createElement('button', {
            key: 'b',
            type: 'button',
            className: 'dcp-btn',
            onClick: function () {
              state.trashOpen = !state.trashOpen
              emit()
              if (state.trashOpen) loadTrash()
            }
          }, open ? '收起' : '打开')
        ]),
        open
          ? React.createElement('div', { key: 'list', className: 'dcp-trash-dialog' },
              loading
                ? React.createElement('div', { className: 'dcp-ask-empty' }, '正在读取…')
                : entries.length === 0
                  ? React.createElement('div', { className: 'dcp-ask-empty' }, '回收站是空的。')
                  : entries.map(trashRow))
          : null,
        open && entries.length > 1
          ? React.createElement('button', {
              key: 'purge-all',
              type: 'button',
              className: 'dcp-btn',
              style: { marginTop: '10px' },
              onClick: function () {
                if (!globalThis.confirm('清空回收站？所有条目将被永久删除。')) return
                rpcCall('purgeTrash', {}).then(function () {
                  loadTrash()
                }).catch(function (error) {
                  showToast('清空失败：' + error.message, { tone: 'error' })
                })
              }
            }, '清空回收站')
          : null
      ])
    }

    //#endregion

    //#region plugin body

    return {
      // Only `slots` is hard-required: every other service is probed with ctx.get()
      // so a deployment missing one degrades that single feature instead of
      // silently never calling apply() — the hardest failure to diagnose here.
      inject: ['slots'],
      apply: function (ctx) {
        loadPreferences()
        state.services.sessions = ctx.get('sessions') || null
        state.services.uiWorkspace = ctx.get('uiWorkspace') || null
        state.services.sidebarRight = ctx.get('sidebarRight') || null
        state.services.connection = ctx.get('connection') || null

        insertStyles()

        rpcCall('ping', {}).then(function (info) {
          state.connected = true
          state.capabilities = info
          emit()
        }, function (error) {
          console.warn(LOG + ' host ping failed:', error)
          emit()
        })

        var releaseMessageLayer = installMessageLayer()

        // The inline editor is a DOM component, not a slotted one: it has to sit
        // inside the conversation column under the message it edits, while
        // `shell.overlay` is a frame-wide layer. Re-running the reconcile on every
        // store change keeps the box mounted while the draft lives outside React.
        var releaseEditorBridge = subscribe(function () {
          try {
            reconcileEditor()
          } catch (error) {
            console.warn(LOG + ' editor reconcile failed:', error)
          }
        })
        var releaseContextMenu = installSidebarContextMenu()
        var releaseAskTab = registerAskTab(ctx)

        var slots = ctx.get('slots')
        slots.inject('sidebar.workspaces.session.menu.item', function () {
          return slots.register({
            name: 'sidebar.workspaces.session.menu.item',
            id: MENU_ID,
            order: 500
          }, DeleteSessionMenuItem)
        })
        slots.inject('shell.overlay', function () {
          return slots.register({ name: 'shell.overlay', id: 'codex-parity-toast' }, ToastHost)
        })
        slots.inject('settings.section', function () {
          return slots.register({
            name: 'settings.section',
            id: 'codex-parity',
            order: 70,
            label: function () {
              return 'Codex 功能复刻'
            }
          }, SettingsSection)
        })

        ctx.effect(function () {
          return function () {
            releaseMessageLayer()
            releaseEditorBridge()
            releaseContextMenu()
            releaseAskTab()
            closeContextMenu()
            listeners.clear()
            editListeners.clear()
          }
        }, 'dsh-codex-parity: client lifetime')

        console.log(LOG + ' client ready')
      }
    }
  }

  globalThis.__ModuleLoader__.load({ id: pluginId, factory: factory })
})()
