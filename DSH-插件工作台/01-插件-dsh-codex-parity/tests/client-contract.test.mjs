/**
 * Client-half contract test.
 *
 * The client bundle is a browser artifact, so this harness supplies the smallest
 * DOM / React / Cordis surface it touches, then asserts the plugin's outward
 * contract: the Git button and menu are wired, the non-Git features are gone,
 * and only the toast overlay is registered.
 *
 * Run: node tests/client-contract.test.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'dist', 'formal-client.cjs'), 'utf8')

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

//#region minimal DOM / React / Cordis

function makeElement(tag) {
  const node = {
    tagName: String(tag).toUpperCase(),
    children: [],
    attributes: {},
    dataset: {},
    style: {},
    className: '',
    textContent: '',
    innerHTML: '',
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
    setAttribute(name, value) {
      node.attributes[name] = String(value)
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(node.attributes, name) ? node.attributes[name] : null
    },
    addEventListener(type, handler) {
      ;(node.__listeners[type] = node.__listeners[type] || []).push(handler)
    },
    removeEventListener() {},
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
globalThis.setInterval = () => 0
globalThis.clearInterval = () => {}

const react = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {}
}
const reactDom = { unmountComponentAtNode: () => true, render: () => true }

const registrations = []
const injected = []
const effects = []
const moduleLoader = { pending: [] }
globalThis.__ModuleLoader__ = {
  load(registration) {
    moduleLoader.pending.push(registration)
  }
}

function makeCtx() {
  const slots = {
    inject(name, cb) {
      injected.push(name)
      if (typeof cb === 'function') cb()
      return () => {}
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    }
  }
  const services = { slots, connection: { rpc: { call: async () => ({ ok: true, value: { version: '0.1.0' } }) } } }
  return {
    get(name) {
      return services[name]
    },
    effect(fn) {
      effects.push(fn)
    },
    inject(names, callback) {
      callback(services)
      return () => {}
    }
  }
}

//#endregion

function loadClient() {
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

console.log('\n== deployment ==')
check('apply() does not throw with the slots + connection services present', () => {
  plugin.apply(makeCtx())
})
check('registers the toast overlay and nothing else', () => {
  assert.deepEqual(registrations.map((r) => r.options.name), ['shell.overlay'])
})
check('injects only the overlay slot it renders into', () => {
  assert.deepEqual(injected, ['shell.overlay'])
})
check('registers a teardown effect', () => {
  assert.equal(effects.length, 1)
  assert.equal(typeof effects[0](), 'function')
})

console.log('\n== styles ==')
check('injects a single style tag keyed by plugin id', () => {
  assert.ok(styleTags.length >= 1, 'expected at least one <style> tag')
  assert.equal(styleTags[0].dataset.plugin, 'dsh-codex-parity')
  assert.ok(styleTags[0].textContent.includes('.dcp-git-menu{'))
  assert.ok(styleTags[0].textContent.includes('.dcp-git-btn{'))
})
check('uses Source Han Sans at medium weight throughout', () => {
  const css = styleTags[0].textContent
  assert.ok(css.includes('思源黑体 Medium'), 'the plugin should prefer the installed medium family')
  assert.ok(css.includes('"思源黑体"'), 'the base family is the fallback')
  assert.ok(css.includes('font-weight:500'), 'text renders at medium weight')
  assert.ok(!/Outfit|JetBrains Mono/.test(css), 'previous display/mono fonts must be gone')
})

console.log('\n== git feature only ==')
check('the header button is installed and anchored to the workspace pill', () => {
  assert.ok(source.includes('installGitButton()'), 'the header button has to be installed')
  assert.ok(source.includes('data-conversation-header'), 'the button anchors on the conversation header')
  assert.ok(source.includes("closest('[data-open-target]')"), 'it sits outside the workspace split control')
})
check('the menu offers commit / push / switch branch / init', () => {
  for (const act of ['commit', 'push', 'switch', 'init']) {
    assert.ok(source.includes(`data-act="${act}"`), `missing menu action ${act}`)
  }
  assert.ok(source.indexOf('data-act="init"') > source.indexOf('data-act="switch"'), 'init is the last item')
})
check('the menu reads real git state over RPC', () => {
  assert.ok(source.includes("rpcCall('gitState'"), 'the menu reads real git state')
  assert.ok(source.includes("gitAct('gitBranchSwitch'"), 'branch switching goes through the host')
  assert.ok(source.includes("gitAct('gitBranchCreate'"), 'branch creation goes through the host')
  assert.ok(source.includes("gitAct('gitCommit'"), 'commit goes through the host')
  assert.ok(source.includes("gitAct('gitPush'"), 'push goes through the host')
  assert.ok(source.includes("gitAct('gitInit'"), 'initialization goes through the host')
})
check('the create-and-switch button opens a naming dialog', () => {
  assert.ok(source.includes('function openGitBranchCreateDialog('), 'the create button has to open a dialog')
  assert.ok(source.includes('function openGitDialog('), 'both dialogs share one text-input implementation')
  assert.ok(source.includes('data-git-input'), 'the shared dialog has a text input')
  const createOption = source.indexOf('data-git-create')
  const createHandler = source.indexOf("pop.querySelector('[data-git-create]')")
  assert.ok(createOption > 0 && createHandler > createOption, 'the create button must be looked up before its handler is bound')
})
check('summaries and branch rows carry the expected detail', () => {
  assert.ok(source.includes('dcp-git-summary'), 'the summary line stays')
  assert.ok(source.includes('dcp-git-add') && source.includes('dcp-git-del'), 'totals stay visible')
  assert.ok(source.includes('未提交: '), 'a dirty current branch reports its file count')
})
check('the commit row reports the dirty file count', () => {
  assert.ok(source.includes('.dcp-git-hint{'), 'the hint needs its styling')
  assert.ok(source.includes("'<span class=\"dcp-git-hint\">未提交 ' + state.totals.n + ' 个</span>'"),
    'the commit row shows the dirty file count')
  const commitRow = source.slice(source.indexOf('data-act="commit"'), source.indexOf('data-act="push"'))
  assert.ok(commitRow.includes('dirtyCount'), 'the commit row must render the count')
})
check('remote aliases are never listed', () => {
  assert.ok(!source.includes("item.remote !== true"), 'the client no longer filters by a host guess')
  assert.ok(!/refs\/remotes/.test(source), 'the client must not enumerate remotes')
})
check('the removed features leave no trace', () => {
  for (const gone of ['dcp-msg-actions', 'dcp-selbar', 'dcp-editor', 'dcp-ask', 'DeleteSession', 'installSidebarContextMenu', 'AskTab', 'trashSession', 'forkAt', 'promptSession']) {
    assert.ok(!source.includes(gone), `removed feature still present: ${gone}`)
  }
})

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
