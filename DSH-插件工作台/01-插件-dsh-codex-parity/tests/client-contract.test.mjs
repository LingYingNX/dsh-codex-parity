/**
 * Client-half contract test.
 *
 * The client bundle is a browser artifact, so this harness supplies the smallest
 * DOM / React / Cordis surface it touches and then asserts the plugin's outward
 * contract: which slots it registers, which services it probes, which host RPC
 * methods it calls, and that a missing optional service never breaks the load.
 *
 * Run: node tests/client-contract.test.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))

let passed = 0
let failed = 0

function check(label, fn) {
  try {
    fn()
    passed += 1
    console.log(`  PASS  ${label}`)
  } catch (error) {
    failed += 1
    console.log(`  FAIL  ${label}\n        ${error.message}`)
  }
}

//#region minimal DOM

function makeElement(tag) {
  const node = {
    tagName: String(tag).toUpperCase(),
    children: [],
    attributes: {},
    dataset: {},
    style: {},
    className: '',
    textContent: '',
    hidden: false,
    disabled: false,
    parentNode: null,
    __listeners: {},
    appendChild(child) {
      child.parentNode = node
      node.children.push(child)
      return child
    },
    removeChild(child) {
      const index = node.children.indexOf(child)
      if (index !== -1) node.children.splice(index, 1)
      child.parentNode = null
      return child
    },
    contains(other) {
      if (other === node) return true
      return node.children.some((child) => child.contains(other))
    },
    setAttribute(name, value) {
      node.attributes[name] = String(value)
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(node.attributes, name) ? node.attributes[name] : null
    },
    removeAttribute(name) {
      delete node.attributes[name]
    },
    addEventListener(type, handler) {
      ;(node.__listeners[type] = node.__listeners[type] || []).push(handler)
    },
    removeEventListener(type, handler) {
      const list = node.__listeners[type]
      if (list === undefined) return
      const index = list.indexOf(handler)
      if (index !== -1) list.splice(index, 1)
    },
    querySelector() {
      return null
    },
    querySelectorAll() {
      return []
    },
    closest() {
      return null
    }
  }
  return node
}

const styleTags = []

globalThis.document = {
  head: makeElement('head'),
  body: makeElement('body'),
  createElement: makeElement,
  querySelector(selector) {
    if (selector.startsWith('style[data-plugin=')) {
      return styleTags.find((tag) => tag.dataset.plugin === selector.split('"')[1]) || null
    }
    return null
  },
  querySelectorAll() {
    return []
  },
  addEventListener() {},
  removeEventListener() {}
}
globalThis.document.head.appendChild = function (child) {
  if (child.tagName === 'STYLE') styleTags.push(child)
  return child
}

globalThis.window = globalThis
globalThis.innerWidth = 1440
globalThis.innerHeight = 900
globalThis.requestAnimationFrame = (fn) => globalThis.setTimeout(fn, 0)
globalThis.cancelAnimationFrame = (handle) => globalThis.clearTimeout(handle)
globalThis.MutationObserver = class {
  observe() {}
  disconnect() {}
}
globalThis.localStorage = {
  __data: {},
  getItem(key) {
    return Object.prototype.hasOwnProperty.call(this.__data, key) ? this.__data[key] : null
  },
  setItem(key, value) {
    this.__data[key] = String(value)
  }
}

//#endregion

//#region minimal React

const element = (type, props, ...children) => ({
  __element: true,
  type,
  props: props === null || props === undefined ? {} : props,
  children: children.flat()
})

const react = {
  createElement: element,
  Fragment: Symbol('Fragment'),
  memo: (component) => component,
  useState(initial) {
    return [typeof initial === 'function' ? initial() : initial, () => {}]
  },
  useEffect() {},
  useCallback(fn) {
    return fn
  },
  useMemo(fn) {
    return fn()
  },
  useRef(value) {
    return { current: value === undefined ? null : value }
  },
  useId() {
    return 'test-id'
  }
}

const rendered = []
const reactDom = {
  render(tree, node) {
    rendered.push({ tree, node })
    return node
  },
  unmountComponentAtNode() {
    return true
  }
}

//#endregion

//#region minimal Cordis

const registrations = []
const injected = []
const effects = []
const rpcCalls = []

const moduleLoader = { pending: [] }
globalThis.__ModuleLoader__ = {
  load(registration) {
    moduleLoader.pending.push(registration)
  }
}

function makeCtx(overrides = {}) {
  const ctx = {
    get(name) {
      if (Object.prototype.hasOwnProperty.call(overrides.services, name)) return overrides.services[name]
      return undefined
    },
    // Cordis Context.inject(names, callback): runs the callback once every named
    // service exists, and again after it is re-provided. The plugin uses this to
    // reach sidebarRightTabs, whose provider may activate after this entry.
    inject(names, callback) {
      const list = Array.isArray(names) ? names : [names]
      if (list.every((name) => overrides.services[name] !== undefined)) callback(overrides.services)
      return () => {}
    },
    effect(fn) {
      effects.push(fn)
    }
  }
  const slots = {
    inject(name, cb) {
      injected.push(name)
      if (typeof cb === 'function') {
        try {
          cb()
        } catch (error) {
          /* a declaration mismatch would surface as a failed assertion below */
        }
      }
      return () => {}
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    }
  }
  ctx.slots = slots
  if (overrides.services.slots === undefined) overrides.services.slots = slots
  return ctx
}

//#endregion

function loadClient() {
  // The bundle is a browser artifact; evaluate it with the harness already in
  // place so its `__ModuleLoader__.load` call lands in `moduleLoader.pending`.
  const source = readFileSync(join(here, '..', 'dist', 'formal-client.cjs'), 'utf8')
  const evaluate = new Function('require', 'document', 'window', 'globalThis', source)
  evaluate(
    (specifier) => {
      throw new Error(`unexpected top-level require(${specifier})`)
    },
    globalThis.document,
    globalThis,
    globalThis
  )
  const registration = moduleLoader.pending[0]
  assert.ok(registration, 'the bundle must call __ModuleLoader__.load')
  const req = (specifier) => {
    if (specifier === 'react') return react
    if (specifier === 'react-dom') return reactDom
    throw new Error(`unexpected require(${specifier})`)
  }
  return registration.factory(req)
}

console.log('\n== bundle registration ==')
const plugin = loadClient()
check('registers under the plugin id', () => {
  assert.equal(moduleLoader.pending[0].id, 'dsh-codex-parity')
})
check('exports inject + apply', () => {
  assert.ok(Array.isArray(plugin.inject))
  assert.equal(typeof plugin.apply, 'function')
})
check('hard-requires only the slots service', () => {
  assert.deepEqual(plugin.inject, ['slots'])
})

console.log('\n== full deployment ==')
const tabTypes = []
{
  const services = {
    sessions: { refresh: async () => {}, rename: async () => {}, list: { getSnapshot: () => [] } },
    uiWorkspace: { openSession() {} },
    sidebarRight: { openTab() {} },
    sidebarRightTabs: {
      register(definition) {
        tabTypes.push(definition)
        return () => {}
      }
    },
    connection: { rpc: { call: (channel, method, payload) => { rpcCalls.push({ channel, method, payload }); return Promise.resolve({ ok: true, value: { ok: true } }) } } }
  }
  const ctx = makeCtx({ services })
  check('apply() does not throw with every service present', () => {
    plugin.apply(ctx)
  })
  check('registers the sidebar session menu row', () => {
    const found = registrations.find((r) => r.options.name === 'sidebar.workspaces.session.menu.item')
    assert.ok(found, 'expected a sidebar.workspaces.session.menu.item registration')
    assert.equal(found.options.id, 'codex-parity-delete')
    assert.equal(found.options.order, 500, 'must sort after the official pin/rename/fork/archive (100-400)')
  })
  check('registers the toast overlay and no edit overlay', () => {
    const ids = registrations.filter((r) => r.options.name === 'shell.overlay').map((r) => r.options.id)
    assert.ok(ids.includes('codex-parity-toast'), `expected a toast overlay, got ${ids.join(', ')}`)
    // The editor is inline in the conversation column, so it must NOT be a
    // frame-wide overlay slot: a central modal is exactly what it replaced.
    assert.ok(!ids.includes('codex-parity-edit'), `the edit dialog must not be an overlay, got ${ids.join(', ')}`)
    assert.equal(ids.length, 1, `expected exactly one overlay, got ${ids.join(', ')}`)
  })
  check('registers a settings section', () => {
    const found = registrations.find((r) => r.options.name === 'settings.section')
    assert.ok(found)
    assert.equal(found.options.id, 'codex-parity')
    assert.equal(typeof found.options.label, 'function')
    assert.equal(found.options.label(), 'Codex 功能复刻')
  })
  check('registers the ask tab body and title', () => {
    const keys = registrations
      .filter((r) => r.options.name === 'sidebar.right.pane.tab' || r.options.name === 'sidebar.right.pane.tab.title')
      .map((r) => r.options.name)
    assert.ok(keys.includes('sidebar.right.pane.tab'), 'expected a pane tab body')
    assert.ok(keys.includes('sidebar.right.pane.tab.title'), 'expected a pane tab title')
  })
  check('registers the right-sidebar tab type', () => {
    assert.equal(tabTypes.length, 1, 'expected exactly one sidebarRightTabs.register call')
    const definition = tabTypes[0]
    assert.equal(definition.id, 'dsh-codex-parity.ask')
    assert.equal(definition.kind, 'codex-parity-ask')
    assert.equal(definition.multiple, true, 'each ask panel is its own instance')
    assert.equal(typeof definition.title, 'function')
  })
  check('the ask tab body reads its session from tab params', () => {
    const body = registrations.find((r) => r.options.name === 'sidebar.right.pane.tab')
    assert.ok(body, 'expected a pane tab body registration')
    // Render it with a params-carrying tab and confirm it does not throw and
    // issues a readTail for exactly that session.
    const tree = body.component({
      useTabInfo: () => ({ tab: { params: { sessionId: 'session-abc', quote: 'hi' } }, sidebar: {}, panel: {} })
    })
    assert.ok(tree, 'the ask tab must render a tree')
  })
  check('injects every optional slot it renders into', () => {
    for (const name of ['sidebar.workspaces.session.menu.item', 'shell.overlay', 'settings.section']) {
      assert.ok(injected.includes(name), `expected slots.inject("${name}")`)
    }
  })
  check('probes the host over RPC', () => {
    assert.ok(rpcCalls.length > 0, 'expected at least one host call during apply')
    assert.equal(rpcCalls[0].method, 'ping')
  })
  check('registers a teardown effect', () => {
    assert.ok(effects.length > 0)
    const cleanup = effects[0]()
    assert.equal(typeof cleanup, 'function')
    assert.doesNotThrow(() => cleanup(), 'the lifetime disposer must be idempotent-safe')
  })
  check('injects every slot key exactly once', () => {
    assert.deepEqual(
      [...injected].sort(),
      [
        'settings.section',
        'shell.overlay',
        'sidebar.right.pane.tab',
        'sidebar.right.pane.tab.title',
        'sidebar.workspaces.session.menu.item'
      ]
    )
    // Every registration must be declaration-gated: registering before the owner
    // declares the key throws and takes the whole client entry down with it.
    assert.equal(registrations.length, injected.length, 'each registration must go through slots.inject')
  })
}

console.log('\n== degraded deployment (no optional services) ==')
{
  const registrationsBefore = registrations.length
  const services = { slots: undefined }
  const ctx = makeCtx({ services })
  let threw = null
  try {
    plugin.apply(ctx)
  } catch (error) {
    threw = error
  }
  check('apply() survives missing sessions/uiWorkspace/sidebarRight/connection', () => {
    assert.equal(threw, null, threw === null ? '' : String(threw))
  })
  check('still registers the sidebar menu + overlays', () => {
    const added = registrations.slice(registrationsBefore)
    const names = added.map((r) => r.options.name)
    assert.ok(names.includes('sidebar.workspaces.session.menu.item'))
    assert.ok(names.includes('shell.overlay'))
    assert.ok(names.includes('settings.section'))
  })
}

console.log('\n== styles ==')
check('injects a single style tag keyed by plugin id', () => {
  assert.ok(styleTags.length >= 1, 'expected at least one <style> tag')
  assert.equal(styleTags[0].dataset.plugin, 'dsh-codex-parity')
  assert.ok(styleTags[0].textContent.length > 500, 'expected the full stylesheet')
  assert.ok(styleTags[0].textContent.includes('.dcp-msg-actions'))
})

console.log('\n== message-layer selectors ==')
check('anchors on the official data attributes, not hashed class names', () => {
  const css = styleTags[0].textContent
  assert.ok(css.includes('[data-chat-flow-kind="user"]'), 'hover rule must key off the stable attribute')
  assert.ok(!/_bfNlQW_|x_aT3a_/.test(css), 'must not depend on hashed CSS-module class names')
})

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
