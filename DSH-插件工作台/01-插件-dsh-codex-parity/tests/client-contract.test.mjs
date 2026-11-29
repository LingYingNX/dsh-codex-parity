/**
 * Client-half contract test.
 *
 * The client bundle is a browser artifact, so this harness supplies a small DOM,
 * React and Cordis surface and then drives the plugin's real seam — the markup
 * builders and mount functions on `plugin.__test` — instead of grepping the
 * bundle's source text. Assertions here execute behaviour: a mounted menu, a
 * clicked row, a reopened dialog.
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

async function checkAsync(label, fn) {
  try {
    await fn()
    passed += 1
    console.log(`  PASS  ${label}`)
  } catch (error) {
    failed += 1
    console.log(`  FAIL  ${label}\n        ${error.message}`)
  }
}

//#region minimal DOM / React / Cordis

const VOID_TAGS = new Set(['INPUT', 'BR', 'HR', 'IMG'])

/**
 * Parse one markup string into flat nodes. Flat is enough: the plugin only ever
 * looks elements up by attribute, never by structure.
 */
function parseMarkup(html) {
  const nodes = []
  const tag = /<([a-zA-Z][\w-]*)((?:\s+[^<>]*?)?)\s*\/?>/g
  let match
  while ((match = tag.exec(html)) !== null) {
    const node = makeElement(match[1])
    const attrs = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*"([^"]*)")?/g
    let attr
    while ((attr = attrs.exec(match[2] || '')) !== null) {
      if (attr[1] === '') continue
      node.attributes[attr[1]] = attr[2] === undefined ? '' : attr[2]
      if (attr[1] === 'class') node.className = attr[2] === undefined ? '' : attr[2]
      if (attr[1] === 'disabled') node.disabled = true
    }
    if (!VOID_TAGS.has(node.tagName)) {
      node.textContent = html.slice(tag.lastIndex).split('<')[0].trim()
    }
    nodes.push(node)
  }
  return nodes
}

/** One compound selector: tag, .class, [attr], [attr="value"] — no combinators. */
function matchesSimple(node, part) {
  const tag = part.match(/^([a-zA-Z][\w-]*)/)
  if (tag !== null && node.tagName !== tag[1].toUpperCase()) return false
  const cls = part.match(/\.([\w-]+)/)
  if (cls !== null && !String(node.className).split(/\s+/).includes(cls[1])) return false
  for (const attr of part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
    if (!Object.prototype.hasOwnProperty.call(node.attributes, attr[1])) return false
    if (attr[2] !== undefined && node.attributes[attr[1]] !== attr[2]) return false
  }
  return true
}

/**
 * Selector matching for the fake DOM: comma lists and descendant combinators.
 * The plugin finds its anchor through the header (`[data-conversation-header] button`),
 * so those two are all the fidelity this seam needs.
 */
function matchesSelector(node, selector) {
  return String(selector).split(',').some((one) => {
    const parts = one.trim().split(/\s+/).filter(Boolean)
    if (parts.length === 0) return false
    if (!matchesSimple(node, parts[parts.length - 1])) return false
    let parent = node.parentNode
    for (let index = parts.length - 2; index >= 0; index -= 1) {
      while (parent !== null && !matchesSimple(parent, parts[index])) parent = parent.parentNode
      if (parent === null) return false
      parent = parent.parentNode
    }
    return true
  })
}

function descendants(node, out = []) {
  for (const child of node.children) {
    out.push(child)
    descendants(child, out)
  }
  return out
}

function makeElement(tag) {
  const node = {
    tagName: String(tag).toUpperCase(),
    children: [],
    attributes: {},
    style: {},
    className: '',
    textContent: '',
    value: '',
    disabled: false,
    focused: false,
    parentNode: null,
    __html: '',
    __listeners: {},
    get innerHTML() {
      return node.__html
    },
    set innerHTML(value) {
      node.__html = String(value)
      node.children = parseMarkup(node.__html)
      node.children.forEach((child) => { child.parentNode = node })
    },
    appendChild(child) {
      child.parentNode = node
      node.children.push(child)
      return child
    },
    insertBefore(newNode, reference) {
      if (newNode.parentNode !== null) {
        const previous = newNode.parentNode.children.indexOf(newNode)
        if (previous !== -1) newNode.parentNode.children.splice(previous, 1)
      }
      const index = node.children.indexOf(reference)
      newNode.parentNode = node
      if (index === -1) node.children.push(newNode)
      else node.children.splice(index, 0, newNode)
      return newNode
    },
    removeChild(child) {
      const index = node.children.indexOf(child)
      if (index !== -1) node.children.splice(index, 1)
      const tagIndex = styleTags.indexOf(child)
      if (tagIndex !== -1) styleTags.splice(tagIndex, 1)
      child.parentNode = null
      if (globalThis.document?.activeElement !== null &&
          (child === globalThis.document?.activeElement || descendants(child).includes(globalThis.document?.activeElement))) {
        globalThis.document.activeElement = globalThis.document.body
      }
      return child
    },
    remove() {
      if (node.parentNode !== null) node.parentNode.removeChild(node)
    },
    get nextSibling() {
      if (node.parentNode === null) return null
      const index = node.parentNode.children.indexOf(node)
      return index === -1 ? null : node.parentNode.children[index + 1] || null
    },
    get isConnected() {
      let root = node
      while (root.parentNode !== null) root = root.parentNode
      return root === globalThis.document?.body
    },
    setAttribute(name, value) {
      node.attributes[name] = String(value)
    },
    getAttribute(name) {
      if (name === 'class') return node.className
      return Object.prototype.hasOwnProperty.call(node.attributes, name) ? node.attributes[name] : null
    },
    removeAttribute(name) {
      delete node.attributes[name]
    },
    addEventListener(type, handler) {
      ;(node.__listeners[type] = node.__listeners[type] || []).push(handler)
    },
    removeEventListener() {},
    querySelector(selector) {
      return descendants(node).find((child) => matchesSelector(child, selector)) || null
    },
    querySelectorAll(selector) {
      return descendants(node).filter((child) => matchesSelector(child, selector))
    },
    closest(selector) {
      let current = node
      while (current !== null) {
        if (matchesSelector(current, selector)) return current
        current = current.parentNode
      }
      return null
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: 120, bottom: 24, width: 120, height: 24 }
    },
    getClientRects() {
      return node.isConnected ? [node.getBoundingClientRect()] : []
    },
    focus() {
      if (globalThis.document?.activeElement) globalThis.document.activeElement.focused = false
      node.focused = true
      if (globalThis.document) globalThis.document.activeElement = node
    },
    /** Run the listeners for one event type, the way a browser would. */
    fire(type, extra = {}) {
      const event = Object.assign({ target: node, key: undefined }, extra, {
        stopPropagation() {},
        preventDefault() {}
      })
      for (const handler of node.__listeners[type] || []) handler(event)
    },
    click() {
      node.fire('click')
    }
  }
  // Real DOM reflects `dataset.plugin = x` into the `data-plugin` attribute; the
  // plugin relies on that when it marks and looks up its stylesheet.
  node.dataset = new Proxy({}, {
    set(_target, key, value) {
      node.attributes['data-' + String(key).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())] = String(value)
      return true
    },
    get(_target, key) {
      return node.attributes['data-' + String(key).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())]
    },
    has(_target, key) {
      return ('data-' + String(key).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())) in node.attributes
    },
    deleteProperty(_target, key) {
      delete node.attributes['data-' + String(key).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())]
      return true
    }
  })
  return node
}

const styleTags = []

globalThis.document = {
  head: makeElement('head'),
  body: makeElement('body'),
  activeElement: null,
  createElement: makeElement,
  querySelector(selector) {
    const match = selector.match(/^style\[(data-plugin-css|data-plugin)="([^"]+)"\]$/)
    if (match !== null) {
      const attribute = match[1]
      return styleTags.find((tag) => tag.attributes[attribute] === match[2]) || null
    }
    return globalThis.document.body.querySelector(selector)
  },
  querySelectorAll(selector) {
    return globalThis.document.body.querySelectorAll(selector)
  },
  addEventListener() {},
  removeEventListener() {}
}
const headAppendChild = globalThis.document.head.appendChild.bind(globalThis.document.head)
globalThis.document.head.appendChild = function (child) {
  if (child.tagName === 'STYLE') styleTags.push(child)
  return headAppendChild(child)
}

globalThis.window = globalThis
globalThis.innerWidth = 1440
globalThis.innerHeight = 900

// The button is a slot occupant now, so the plugin schedules no interval of its own.
// Stub it anyway: a reintroduced re-anchoring timer should fail loudly, not hang tests.
globalThis.setInterval = () => 0
globalThis.clearInterval = () => {}

/**
 * Timers are captured, not scheduled: a test drives the clock by hand, so the RPC
 * deadline can be exercised without waiting for it.
 */
const timers = new Map()
let nextTimerId = 1
globalThis.setTimeout = (fn, delay) => {
  const id = nextTimerId
  nextTimerId += 1
  timers.set(id, { fn, delay: delay || 0 })
  return id
}
globalThis.clearTimeout = (id) => {
  timers.delete(id)
}
function flushTimers() {
  const pending = [...timers.values()]
  timers.clear()
  for (const timer of pending) timer.fn()
}

const react = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useRef: (initial) => ({ current: initial }),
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

function makeCtx(connection) {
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
  const services = {
    slots,
    connection: connection || { rpc: { call: async () => ({ ok: true, value: { version: '0.2.1' } }) } }
  }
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
check('exposes the same kind of test seam as the host half', () => {
  const seam = plugin.__test
  assert.ok(seam, 'the plugin must expose __test')
  for (const name of ['gitMenuMarkup', 'gitBranchPopMarkup', 'gitDialogMarkup', 'mountGitMenu', 'mountGitBranchPop', 'mountGitDialog', 'deps']) {
    assert.equal(typeof seam[name], 'function', `__test.${name} must be a function`)
  }
})

console.log('\n== deployment ==')
check('apply() does not throw with the slots + connection services present', () => {
  plugin.apply(makeCtx())
})
check('registers the toast overlay and the header button slot', () => {
  assert.deepEqual(registrations.map((r) => r.options.name),
    ['shell.overlay', 'conversation.session.header.utilities'])
})
check('injects the two slots it renders into', () => {
  assert.deepEqual(injected, ['shell.overlay', 'conversation.session.header.utilities'])
})
check('the header button registers ahead of the shell workspace pill', () => {
  const header = registrations.find((r) => r.options.name === 'conversation.session.header.utilities')
  assert.ok(header, 'the header slot must be registered')
  assert.equal(header.options.id, 'codex-parity-git')
  assert.ok(header.options.order < -10,
    'the shell workspace pill occupies order -10, so a smaller order is what puts Git to its left')
})
check('registers a teardown effect', () => {
  assert.equal(effects.length, 1)
  assert.equal(typeof effects[0](), 'function')
})
check('keeps the toast live regions mounted while idle', () => {
  const toast = registrations.find((r) => r.options.id === 'codex-parity-toast').component
  const vnode = toast()
  assert.equal(vnode.props.className, 'dcp-toast-live')
  const polite = vnode.children[0]
  const assertive = vnode.children[1]
  assert.equal(polite.props.role, 'status')
  assert.equal(polite.props['aria-live'], 'polite')
  assert.equal(assertive.props.role, 'alert')
  assert.equal(assertive.props['aria-live'], 'assertive')
  assert.equal(polite.children[0], null, 'idle polite region carries no toast')
  assert.equal(assertive.children[0], null, 'idle alert region carries no toast')
})

console.log('\n== styles ==')
check('injects a single style tag keyed by plugin id and stylesheet', () => {
  assert.ok(styleTags.length >= 1, 'expected at least one <style> tag')
  assert.equal(styleTags[0].attributes['data-plugin'], 'dsh-codex-parity')
  assert.equal(styleTags[0].attributes['data-plugin-css'], 'dsh-codex-parity/client.css',
    'the shipped packages dedupe on data-plugin-css; matching them keeps one tag per stylesheet')
  assert.ok(styleTags[0].textContent.includes('.dcp-git-menu{'))
  assert.ok(styleTags[0].textContent.includes('.dcp-git-btn{'))
  assert.ok(styleTags[0].textContent.includes('.dcp-toast-live{position:fixed'),
    'the live-region wrapper must stay out of the overlay layout')
})
check('uses Source Han Sans at light weight, scaled 1.2x', () => {
  const css = styleTags[0].textContent
  assert.ok(css.includes('思源黑体 Light'), 'the plugin should prefer the installed light family')
  assert.ok(css.includes('"思源黑体"'), 'the base family is the fallback')
  assert.ok(css.includes('font-weight:300'), 'text renders at light weight')
  assert.ok(css.includes('font-size:13.2px'), 'menu rows keep the 1.2x body size')
  assert.ok(css.includes('.dcp-git-menu{position:fixed;z-index:2147483004;width:168px;'), 'the menu frame is 0.75x wide')
  assert.ok(css.includes('.dcp-git-pop{position:fixed;z-index:2147483004;width:168px;'), 'the branch pop frame is 0.75x wide')
  assert.ok(css.includes('.dcp-git-dialog{width:300px;'), 'the dialog frame is 0.75x wide')
  assert.ok(!/width:(224|400)px/.test(css), 'the pre-scale frame sizes must be gone')
  const sizes = [...css.matchAll(/font-size:([0-9.]+)px/g)].map((m) => Number(m[1]))
  // The type scale: 12px UI body, 13.2px rows, and the small/xs end used by hints
  // and notes. Anything outside this set means a stray, un-reviewed size slipped in.
  const tiers = new Set([10.8, 11.4, 12, 12.6, 13.2, 13.8, 15.6])
  const stray = sizes.filter((size) => !tiers.has(size))
  assert.deepEqual(stray, [], `unscaled font sizes remain: ${stray.join(', ')}`)
  assert.ok(!/Outfit|JetBrains Mono/.test(css), 'previous display/mono fonts must be gone')
})

console.log('\n== git menu behaviour ==')

const seam = plugin.__test
const anchor = makeElement('button')

/** A gitState the menu/pop can render. */
function gitState(over = {}) {
  return Object.assign({
    isRepo: true,
    branch: 'main',
    mainBranch: 'main',
    hasRemote: false,
    hasUpstream: false,
    ahead: 0,
    detachedSha: '',
    totals: { n: 0, add: 3, del: 1 },
    branches: [
      { name: 'main', current: true },
      { name: 'topic/login', current: false }
    ],
    blockedBranches: []
  }, over)
}

/** Mount a surface with the real deps, overriding only what the test watches. */
function mount(kind, state, overrides = {}) {
  const deps = Object.assign(seam.deps(), overrides)
  const surface = kind === 'menu' ? seam.mountGitMenu(anchor, state, deps) : seam.mountGitBranchPop(anchor, state, deps)
  return { surface, deps }
}

const actCalls = []
function recordingDeps(over = {}) {
  return Object.assign(seam.deps(), {
    // Records the call and then runs `after`, the way the real gitAct does once its
    // RPC settles — that is what makes the "commit, then switch" chain testable.
    act: (method, payload, message, target, after) => {
      actCalls.push({ method, payload, message, target })
      if (typeof after === 'function') after()
    }
  }, over)
}

check('1. the commit row reports how many files are uncommitted', () => {
  const markup = seam.gitMenuMarkup(gitState({ totals: { n: 5, add: 31, del: 39 } }))
  assert.ok(markup.includes('未提交 5 个'), 'the dirty count must render on the commit row')
  assert.ok(markup.includes('+31') && markup.includes('-39'), 'the totals must stay visible')
})
check('the project summary and actions share one compact panel without file paths', () => {
  const markup = seam.gitMenuMarkup(gitState({ files: [{ path: 'private/file.txt' }], totals: { n: 1, add: 3, del: 1 } }))
  assert.equal((markup.match(/class="dcp-git-changes"/g) || []).length, 1)
  assert.ok(markup.indexOf('data-git-changes') < markup.indexOf('data-git-actions'))
  assert.ok(!markup.includes('private/file.txt'))
  assert.ok(styleTags[0].textContent.includes('width:min(200px,calc(100vw - 20px))'))
})
check('surfaces use a full border, no container padding, and theme-aware motion', () => {
  const css = styleTags[0].textContent
  assert.ok(css.includes('padding:0;border:1px solid var(--dsw-alias-border-l2,#42454c);border-radius:12px;background:var(--dsw-alias-bg-elevated,#24272d)'))
  assert.ok(
    css.includes('.dcp-git-item,.dcp-git-brow,.dcp-git-create{box-sizing:border-box}'),
    'row padding must stay inside the menu width'
  )
  assert.ok(
    css.includes('.dcp-git-list{margin:0;padding:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}'),
    'the branch list must scroll vertically without clipping the selected row horizontally'
  )
  assert.ok(css.includes('.dcp-git-search{width:calc(100% - 16px);margin:8px 8px 0;'),
    'search, title, list and create action share one vertical rhythm')
  assert.ok(css.includes('.dcp-git-menu-title{padding:8px 10px}'),
    'the branch title uses the same 8px vertical rhythm')
  assert.ok(css.includes('@keyframes dcp-menu-in'))
  assert.ok(css.includes('@keyframes dcp-pop-in'))
  assert.ok(css.includes('@media(prefers-reduced-motion:reduce)'))
  assert.ok(css.includes('.dcp-git-item,.dcp-git-brow,.dcp-git-search,.dcp-git-create{transition:none}'),
    'reduced motion must also stop hover transitions')
  assert.ok(css.includes('.dcp-git-add{color:var(--dsw-alias-label-secondary'),
    'diff counts must stay readable on both themes')
  assert.ok(css.includes('.dcp-git-del{color:var(--dsw-alias-label-secondary'),
    'diff counts must stay readable on both themes')
  assert.ok(css.includes('gap:8px;width:calc(100% - 16px);margin:8px;padding:8px 10px'),
    'the create action must stay inset on both sides instead of overflowing or shrinking')
  const popup = seam.gitBranchPopMarkup()
  assert.ok(popup.includes('dcp-git-create-icon'), 'create branch uses the updated themed control')
  assert.ok(!popup.includes('#3F6212'), 'the old green create action is gone')
})
check('dialog follows the host theme and keeps focus visible', () => {
  const css = styleTags[0].textContent
  assert.ok(css.includes('.dcp-git-dialog{background:var(--dsw-alias-bg-elevated'),
    'dialog surface must follow the host theme')
  assert.ok(css.includes('.dcp-git-field input:focus-visible'),
    'dialog fields need a visible focus indicator')
  assert.ok(css.includes('overflow:auto;overscroll-behavior:contain'),
    'the modal must own its scroll instead of scrolling the conversation behind it')
})
check('the 切换分支 row carries its own glyph', () => {
  const markup = seam.gitMenuMarkup(gitState())
  const row = markup.slice(markup.indexOf('data-act="switch"'), markup.indexOf('data-act="init"'))
  assert.ok(row.includes('dcp-git-icon'), 'the switch row needs the list glyph')
  assert.ok(row.includes('width="17"') && row.includes('height="17"'), 'the glyph is scaled 1.2x with the rows')
  assert.ok(row.includes('viewBox="0 0 1024 1024"'), 'the glyph is a 1024-grid icon, not the 24-grid stroke set')
  assert.ok(!row.includes('stroke="currentColor"'), 'a filled glyph must not inherit the stroke wrapper')
})
check('2. outside a repo only init is available', () => {
  actCalls.length = 0
  const { surface } = mount('menu', gitState({ isRepo: false, branch: null }), recordingDeps())
  assert.equal(surface.node.querySelector('[data-act="init"]').disabled, false)
  for (const act of ['commit', 'push', 'switch']) {
    assert.equal(surface.node.querySelector(`[data-act="${act}"]`).disabled, true, `${act} must be disabled`)
  }
  surface.node.querySelector('[data-act="init"]').click()
  assert.equal(actCalls.length, 1)
  assert.equal(actCalls[0].method, 'gitInit')
  surface.close()
})
check('3. inside a repo init is disabled', () => {
  const { surface } = mount('menu', gitState())
  assert.equal(surface.node.querySelector('[data-act="init"]').disabled, true)
  assert.equal(surface.node.querySelector('[data-act="commit"]').disabled, true, 'a clean tree cannot commit')
  surface.close()
  const dirty = mount('menu', gitState({ totals: { n: 1, add: 1, del: 0 } }))
  assert.equal(dirty.surface.node.querySelector('[data-act="commit"]').disabled, false, 'uncommitted work enables commit')
  dirty.surface.close()
})
check('3b. 推送 stays greyed out until an upstream has commits to receive', () => {
  const noRemote = mount('menu', gitState({ hasRemote: false }))
  assert.equal(noRemote.surface.node.querySelector('[data-act="push"]').disabled, true, 'no remote → 推送 disabled')
  noRemote.surface.close()
  const noUpstream = mount('menu', gitState({ hasRemote: true }))
  assert.equal(noUpstream.surface.node.querySelector('[data-act="push"]').disabled, true, 'no upstream → 推送 disabled')
  noUpstream.surface.close()
  const alreadyPushed = mount('menu', gitState({ hasRemote: true, hasUpstream: true, ahead: 0 }))
  assert.equal(alreadyPushed.surface.node.querySelector('[data-act="push"]').disabled, true, 'nothing ahead → 推送 disabled')
  alreadyPushed.surface.close()
  const ahead = mount('menu', gitState({ hasRemote: true, hasUpstream: true, ahead: 1 }))
  assert.equal(ahead.surface.node.querySelector('[data-act="push"]').disabled, false, 'an upstream plus an unpushed commit → 推送 enabled')
  ahead.surface.close()
})
check('4. the commit row opens a dialog whose confirm needs a message', () => {
  actCalls.length = 0
  document.body.children.length = 0
  const { surface } = mount('menu', gitState({ totals: { n: 1, add: 1, del: 0 } }), recordingDeps())
  surface.node.querySelector('[data-act="commit"]').click()
  const confirm = document.body.querySelector('[data-git-confirm]')
  assert.ok(confirm, 'clicking 提交 has to open the dialog')
  assert.equal(confirm.disabled, true, 'an empty message must disable confirm')
  const input = document.body.querySelector('[data-git-input]')
  input.value = 'fix the thing'
  input.fire('input')
  assert.equal(confirm.disabled, false, 'a message must enable confirm')
  confirm.click()
  assert.equal(actCalls[actCalls.length - 1].method, 'gitCommit')
  assert.deepEqual(actCalls[actCalls.length - 1].payload, { message: 'fix the thing' })
  surface.close()
})
check('5. clicking 初始化 calls gitInit', () => {
  actCalls.length = 0
  const { surface } = mount('menu', gitState(), recordingDeps())
  surface.node.querySelector('[data-act="init"]').disabled = false
  surface.node.querySelector('[data-act="init"]').click()
  assert.deepEqual(actCalls.map((c) => c.method), ['gitInit'])
  surface.close()
})
check('6. clicking a branch row switches to that branch', () => {
  actCalls.length = 0
  const { surface } = mount('branchPop', gitState(), recordingDeps())
  surface.node.querySelector('[data-branch="topic/login"]').click()
  assert.equal(actCalls.length, 1)
  assert.equal(actCalls[0].method, 'gitBranchSwitch')
  assert.deepEqual(actCalls[0].payload, { branch: 'topic/login' })
  surface.close()
})
check('6b. a clean tree switches without asking', () => {
  actCalls.length = 0
  document.body.children.length = 0
  const { surface } = mount('branchPop', gitState({ totals: { n: 0, add: 0, del: 0 } }), recordingDeps())
  surface.node.querySelector('[data-branch="topic/login"]').click()
  assert.deepEqual(actCalls.map((c) => c.method), ['gitBranchSwitch'])
  assert.equal(document.body.querySelector('[data-git-choice]'), null, 'a clean tree must not open the warning')
  surface.close()
})
check('6c. uncommitted files warn before switching, and 直接切换 still switches', () => {
  actCalls.length = 0
  document.body.children.length = 0
  const { surface } = mount('branchPop', gitState({ totals: { n: 96, add: 31, del: 39 } }), recordingDeps())
  surface.node.querySelector('[data-branch="topic/login"]').click()
  assert.equal(actCalls.length, 0, 'a dirty tree must not switch before the user chooses')
  const body = document.body.querySelector('.dcp-git-ask')
  assert.ok(body, 'the warning dialog has to open')
  assert.ok(body.textContent.includes('96'), 'the warning states how many files are uncommitted')
  document.body.querySelector('[data-git-choice="switch"]').click()
  assert.deepEqual(actCalls.map((c) => c.method), ['gitBranchSwitch'])
  assert.deepEqual(actCalls[0].payload, { branch: 'topic/login' })
  surface.close()
})
check('6d. 提交后切换 opens the commit dialog and switches only after the commit', () => {
  actCalls.length = 0
  document.body.children.length = 0
  const { surface } = mount('branchPop', gitState({ totals: { n: 4, add: 1, del: 1 } }), recordingDeps())
  surface.node.querySelector('[data-branch="topic/login"]').click()
  document.body.querySelector('[data-git-choice="commit"]').click()
  const input = document.body.querySelector('[data-git-input]')
  assert.ok(input, 'the commit dialog has to open')
  assert.equal(actCalls.length, 0, 'nothing is committed or switched before the message is confirmed')
  input.value = 'fix the thing'
  input.fire('input')
  document.body.querySelector('[data-git-confirm]').click()
  assert.deepEqual(actCalls.map((c) => c.method), ['gitCommit', 'gitBranchSwitch'], 'commit first, then switch')
  assert.deepEqual(actCalls[0].payload, { message: 'fix the thing' })
  assert.deepEqual(actCalls[1].payload, { branch: 'topic/login' })
  surface.close()
})
check('7. 创建并切换 opens the naming dialog', () => {
  document.body.children.length = 0
  const { surface } = mount('branchPop', gitState(), recordingDeps())
  surface.node.querySelector('[data-git-create]').click()
  const input = document.body.querySelector('[data-git-input]')
  assert.ok(input, 'the create button has to open a naming dialog')
  const backdrop = document.body.children[document.body.children.length - 1]
  assert.ok(backdrop.innerHTML.includes('新建分支'), 'the dialog must be the branch one')
  surface.close()
})
check('dialog inputs carry names and branch names disable spellcheck', () => {
  const commit = seam.gitDialogMarkup({
    title: '提交',
    label: '提交信息',
    placeholder: '填写提交信息…',
    inputName: 'commit-message',
    confirmLabel: '提交'
  })
  assert.ok(commit.includes('name="commit-message"'), 'commit input needs a name')
  assert.ok(!commit.includes('spellcheck="false"'), 'commit prose keeps spellcheck')
  const branch = seam.gitDialogMarkup({
    title: '新建分支',
    label: '分支名',
    placeholder: '例如 feature/login',
    inputName: 'branch-name',
    spellcheck: false,
    confirmLabel: '创建并切换'
  })
  assert.ok(branch.includes('name="branch-name"'), 'branch input needs a name')
  assert.ok(branch.includes('spellcheck="false"'), 'branch names are code-like')
})
check('8. every local branch renders, slashed names included', () => {
  const { surface } = mount('branchPop', gitState())
  const names = surface.node.querySelectorAll('[data-branch]').map((node) => node.getAttribute('data-branch'))
  assert.deepEqual(names.sort(), ['main', 'topic/login'])
  assert.ok(!names.some((name) => name.startsWith('origin/')), 'no remote alias may render')
  assert.ok(surface.node.querySelectorAll('[data-branch]').every((node) => node.getAttribute('role') === 'menuitem'),
    'menu rows need menuitem roles inside role=menu')
  surface.close()
})
check('branch popup is a dialog containing a menu list', () => {
  const { surface } = mount('branchPop', gitState())
  assert.equal(surface.node.getAttribute('role'), 'dialog')
  assert.equal(surface.node.getAttribute('aria-label'), '切换分支')
  assert.equal(surface.node.querySelector('[data-git-branches]').getAttribute('role'), 'menu')
  assert.ok(surface.node.querySelectorAll('[data-branch]').every((node) => node.getAttribute('role') === 'menuitem'),
    'menu rows need menuitem roles inside the menu list')
  surface.close()
})
check('9. a blocked branch is rendered as disabled', () => {
  actCalls.length = 0
  const state = gitState({ blockedBranches: [{ branch: 'topic/login', path: 'E:/elsewhere' }] })
  const { surface } = mount('branchPop', state, recordingDeps())
  const row = surface.node.querySelector('[data-branch="topic/login"]')
  assert.equal(row.getAttribute('data-disabled'), '1')
  assert.equal(row.getAttribute('aria-disabled'), 'true')
  row.click()
  assert.equal(actCalls.length, 0, 'a blocked branch must not switch')
  surface.close()
})
check('the branch popup sits left of its menu, flips at the edge, and stays in view', () => {
  document.body.children.length = 0
  document.activeElement = null
  const trigger = makeElement('button')
  const menu = makeElement('div')
  menu.className = 'dcp-git-menu'
  menu.getBoundingClientRect = () => ({ left: 600, top: 100, right: 720, bottom: 124, width: 120, height: 24 })
  trigger.getBoundingClientRect = () => ({ left: 600, top: 100, right: 720, bottom: 124, width: 120, height: 24 })

  const left = seam.mountGitBranchPop(trigger, gitState(), seam.deps(), { menu, trigger, focus: false })
  assert.equal(left.node.style.left, '478px', 'a normal menu opens the branch list tightly on its left')
  assert.equal(left.node.style.top, '100px')
  left.close()

  menu.getBoundingClientRect = () => ({ left: 80, top: 100, right: 200, bottom: 124, width: 120, height: 24 })
  trigger.getBoundingClientRect = () => ({ left: 80, top: 100, right: 200, bottom: 124, width: 120, height: 24 })
  const right = seam.mountGitBranchPop(trigger, gitState(), seam.deps(), { menu, trigger, focus: false })
  assert.equal(right.node.style.left, '202px', 'missing room on the left flips the list tightly to the right')
  right.close()

  const originalWidth = globalThis.innerWidth
  globalThis.innerWidth = 250
  menu.getBoundingClientRect = () => ({ left: 1, top: 100, right: 121, bottom: 124, width: 120, height: 24 })
  trigger.getBoundingClientRect = () => ({ left: 1, top: 100, right: 121, bottom: 124, width: 120, height: 24 })
  try {
    const clamped = seam.mountGitBranchPop(trigger, gitState(), seam.deps(), { menu, trigger, focus: false })
    assert.equal(clamped.node.style.left, '120px', 'the flipped list must remain inside the viewport')
    clamped.close()
  } finally {
    globalThis.innerWidth = originalWidth
  }
  document.activeElement = null
})
check('surface updates replace rows without losing their focused action or branch', () => {
  document.body.children.length = 0
  document.activeElement = null
  const menuSurface = seam.mountGitMenu(anchor, gitState(), seam.deps())
  const switchButton = menuSurface.node.querySelector('[data-act="switch"]')
  switchButton.focus()
  menuSurface.update(gitState({ hasRemote: true, totals: { n: 2, add: 5, del: 2 } }))
  assert.equal(menuSurface.node.querySelector('[data-act="switch"]'), document.activeElement,
    'a refreshed action row must keep focus')

  const popSurface = seam.mountGitBranchPop(anchor, gitState(), seam.deps(), { focus: false })
  const branchButton = popSurface.node.querySelector('[data-branch="topic/login"]')
  branchButton.focus()
  popSurface.update(gitState({ branch: 'topic/login', totals: { n: 1, add: 4, del: 1 } }))
  assert.equal(popSurface.node.querySelector('[data-branch="topic/login"]'), document.activeElement,
    'a refreshed branch row must keep focus')
  popSurface.close()
  menuSurface.close()
  document.activeElement = null
})

console.log('\n== wiring that behaviour cannot express ==')
check('the header button is an ordinary slot occupant, not injected DOM', () => {
  assert.ok(source.includes("'conversation.session.header.utilities'"), 'the button registers into the header utilities slot')
  assert.ok(source.includes("id: 'codex-parity-git'"), 'the registration carries the plugin-owned id')
  assert.ok(source.includes('order: HEADER_ORDER'), 'its order is what places it left of the shell pill')
  assert.ok(!source.includes('installGitButton'), 'the DOM-injection installer must be gone')
  assert.ok(!source.includes('data-open-target'), 'the split-control anchor hack must be gone')
  assert.ok(!source.includes('setInterval'), 'the re-anchoring timer must be gone')
})
check('the header button keeps the Git glyph and the plugin class', () => {
  const button = source.slice(source.indexOf('function gitButtonHtml()'), source.indexOf('function installDismissal'))
  assert.ok(button.includes("gitGlyph('git'"), 'the header button swaps to the Git glyph')
  assert.ok(!button.includes("gitIcon('branch'"), 'the branch stroke icon is not the button glyph')
  assert.ok(source.includes('dcp-git-icon'), 'the glyph wrapper class must exist')
  assert.ok(button.includes("className: 'dcp-git-btn'"), 'the button keeps the class its stylesheet targets')
})
check('the removed features leave no trace', () => {
  for (const gone of ['dcp-msg-actions', 'dcp-selbar', 'dcp-editor', 'dcp-ask', 'DeleteSession', 'installSidebarContextMenu', 'AskTab', 'trashSession', 'forkAt', 'promptSession']) {
    assert.ok(!source.includes(gone), `removed feature still present: ${gone}`)
  }
})

console.log('\n== host damage recovery ==')

/**
 * The header the desktop shell renders, so the button has a session to act for and
 * the surfaces have something to position against.
 */
function installHeader() {
  const session = makeElement('div')
  session.setAttribute('data-conversation-session', 'session-4fe7bbef')
  const header = makeElement('header')
  header.setAttribute('data-conversation-header', '')
  const folder = makeElement('button')
  folder.setAttribute('aria-label', '在文件资源管理器中显示')
  header.appendChild(folder)
  session.appendChild(header)
  globalThis.document.body.appendChild(session)
  return { folder }
}
const header = installHeader()
plugin.apply(makeCtx())

/** What `removeOwnedStyles('dsh-codex-parity')` in dsh-client-modules does. */
function removePluginStyles() {
  const tag = document.querySelector('style[data-plugin-css="dsh-codex-parity/client.css"]')
  assert.ok(tag, 'the stylesheet has to be present before it can be removed')
  tag.remove()
  assert.equal(document.querySelector('style[data-plugin-css="dsh-codex-parity/client.css"]'), null,
    'the host removal must have taken effect')
}

check('opening a surface restores a stylesheet the host removed', () => {
  const frame = (open) => {
    removePluginStyles()
    const surface = open()
    const healed = document.querySelector('style[data-plugin-css="dsh-codex-parity/client.css"]')
    assert.ok(healed, 'the surface must re-assert the stylesheet, or it mounts without its fixed positioning')
    assert.ok(healed.textContent.includes('.dcp-git-menu{position:fixed'), 'including the fixed-position surface frames')
    return surface
  }
  const menu = frame(() => seam.mountGitMenu(anchor, gitState(), seam.deps()))
  assert.equal(menu.node.style.position, 'fixed', 'the frame has to stay anchored without the stylesheet')
  menu.close()
  frame(() => seam.mountGitBranchPop(anchor, gitState(), seam.deps())).close()
  frame(() => seam.mountGitDialog({ title: '提交', label: 'Commit message', confirmLabel: '提交', onCancel() {}, onConfirm() {} })).close()
})

check('repeated mounts keep exactly one stylesheet', () => {
  for (let i = 0; i < 3; i += 1) {
    seam.mountGitMenu(anchor, gitState(), seam.deps()).close()
  }
  assert.equal(styleTags.filter((tag) => tag.attributes['data-plugin-css'] === 'dsh-codex-parity/client.css').length, 1,
    'the data-plugin-css guard has to keep the tag count at one')
})

await checkAsync('opening the menu responds before a slow Git state request completes', async () => {
  document.body.children.length = 0
  let finish
  plugin.apply(makeCtx({ rpc: { call: () => new Promise((resolve) => { finish = resolve }) } }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'slow-session' })
  try {
    vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
    assert.ok(document.body.querySelector('.dcp-git-menu'), 'the menu must appear while Git is still loading')
  } finally {
    if (finish) finish({ ok: true, value: gitState() })
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
    vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
    button.remove()
  }
})

await checkAsync('reopening the menu renders the last Git state before the refresh returns', async () => {
  document.body.children.length = 0
  document.activeElement = null
  let calls = 0
  let finishRefresh = null
  plugin.apply(makeCtx({ rpc: { call: (_channel, method) => {
    if (method !== 'gitState') return Promise.resolve({ ok: true, value: {} })
    calls += 1
    if (calls === 1) {
      return Promise.resolve({ ok: true, value: gitState({ totals: { n: 2, add: 7, del: 3 } }) })
    }
    return new Promise((resolve) => { finishRefresh = resolve })
  } } }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'cached-session' })
  const click = () => vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  try {
    click()
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
    assert.ok(document.body.querySelector('[data-git-changes]').innerHTML.includes('未提交的文件 · 2'))
    click()
    assert.equal(document.body.querySelector('.dcp-git-menu'), null, 'setup: the second click must close the menu')
    click()
    const menu = document.body.querySelector('.dcp-git-menu')
    assert.ok(!menu.innerHTML.includes('正在读取'),
      'a reopened menu must show the cached state instead of going back to the loading line')
    assert.ok(menu.innerHTML.includes('未提交的文件 · 2'),
      'the cached totals must stay visible while the refresh is still running')
  } finally {
    if (finishRefresh) finishRefresh({ ok: true, value: gitState() })
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
    if (document.body.querySelector('.dcp-git-menu')) click()
    button.remove()
  }
})

check('the entry button hands the surface its own node as the anchor', () => {
  assert.ok(source.includes('toggleGitMenu(event.currentTarget, sessionRef)'),
    'the slot-rendered button must anchor off the node the host gave it')
})

await checkAsync('the header slot sessionId works without session DOM attributes', async () => {
  const calls = []
  plugin.apply(makeCtx({ rpc: { call: async (_channel, method, payload) => {
    calls.push({ method, payload })
    return { ok: true, value: gitState() }
  } } }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'slot-session' })
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls[0].payload.sessionId, 'slot-session')
  assert.ok(document.body.querySelector('.dcp-git-menu'))
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  button.remove()
})

await checkAsync('the changes panel refreshes while open and stops after close', async () => {
  let calls = 0
  plugin.apply(makeCtx({ rpc: { call: async () => {
    calls += 1
    return { ok: true, value: gitState({ project: { name: '项目' }, totals: { n: 1, add: calls, del: 0 }, files: [{ path: 'a.txt', status: 'modified', add: calls, del: 0 }] }) }
  } } }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'live-session' })
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const changes = document.body.querySelector('[data-git-changes]')
  assert.ok(changes.innerHTML.includes('未提交的文件 · 1'))
  assert.ok(!changes.innerHTML.includes('a.txt'), 'individual paths must not be displayed')
  const refresh = [...timers.entries()].find(([, timer]) => timer.delay === 10000)
  assert.ok(refresh, 'open panel schedules a refresh')
  timers.delete(refresh[0])
  refresh[1].fn()
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls, 2)
  assert.ok(changes.innerHTML.includes('+2'))
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  assert.equal([...timers.values()].some((timer) => timer.delay === 10000), false)
  button.remove()
})

await checkAsync('a mutation uses the state it returned instead of fetching it again', async () => {
  document.body.children.length = 0
  document.activeElement = null
  const calls = []
  plugin.apply(makeCtx({
    rpc: {
      call: async (_channel, method) => {
        calls.push(method)
        if (method === 'gitState') {
          return { ok: true, value: gitState({ isRepo: false, branch: null, totals: { n: 0, add: 0, del: 0 } }) }
        }
        if (method === 'gitInit') {
          return { ok: true, value: gitState({ totals: { n: 0, add: 1, del: 0 } }) }
        }
        return { ok: true, value: { pushed: true } }
      }
    }
  }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'action-state-session' })
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
  document.body.querySelector('[data-act="init"]').click()
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls, ['gitState', 'gitInit'],
    'the returned state must feed the menu without a second gitState request')
  button.remove()
})

await checkAsync('the registered slot component renders the button and opens the menu', async () => {
  const ctx = makeCtx({
    rpc: {
      call: async (_channel, method) => ({
        ok: true,
        value: method === 'gitState' ? gitState() : { pushed: true }
      })
    }
  })
  plugin.apply(ctx)

  const occupied = registrations.filter((r) => r.options.name === 'conversation.session.header.utilities')
  assert.ok(occupied.length > 0, 'the header slot must have an occupant to render')
  const component = occupied[occupied.length - 1].component

  // Render it the way the host's header renderer would.
  const vnode = component({})
  assert.equal(vnode.type, 'button', 'the occupant renders a button')
  assert.equal(vnode.props.className, 'dcp-git-btn', 'and it keeps the class the stylesheet targets')
  assert.equal(vnode.props['aria-label'], 'Git 操作')
  assert.equal(vnode.props['aria-haspopup'], 'dialog')
  assert.equal(vnode.props['aria-expanded'], 'false')
  assert.ok(vnode.props.dangerouslySetInnerHTML.__html.includes('dcp-git-icon'),
    'the glyph wrapper must be in the rendered markup')

  // Click it. `currentTarget` is the node the host owns, inside the session subtree.
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: header.folder })
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve))

  const menu = document.body.querySelector('.dcp-git-menu')
  assert.ok(menu, 'clicking the slot button has to open the menu')
  assert.equal(menu.style.position, 'fixed', 'and it has to be positioned as a floating surface')
  assert.equal(menu.getAttribute('role'), 'dialog')
  assert.equal(menu.getAttribute('aria-label'), 'Git 操作')
  assert.equal(header.folder.getAttribute('aria-expanded'), 'true')
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: header.folder })
  assert.equal(document.body.querySelector('.dcp-git-menu'), null, 'a second click closes the menu')
  assert.equal(header.folder.getAttribute('aria-expanded'), 'false')
})

await checkAsync('hover, click, and arrow keys open the branch menu while the parent stays visible', async () => {
  document.body.children.length = 0
  document.activeElement = null
  plugin.apply(makeCtx({
    rpc: { call: async (_channel, method) => ({ ok: true, value: method === 'gitState' ? gitState() : {} }) }
  }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'menu-interaction-session' })
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))

  const menu = document.body.querySelector('.dcp-git-menu')
  const trigger = menu.querySelector('[data-act="switch"]')
  menu.getBoundingClientRect = () => ({ left: 600, top: 100, right: 720, bottom: 124, width: 120, height: 24 })
  trigger.getBoundingClientRect = () => ({ left: 600, top: 100, right: 720, bottom: 124, width: 120, height: 24 })
  trigger.focus()
  trigger.fire('mouseenter')

  let pop = document.body.querySelector('.dcp-git-pop')
  assert.ok(pop, 'hovering 切换分支 opens its submenu')
  assert.ok(document.body.querySelector('.dcp-git-menu'), 'the submenu must not unmount its parent menu')
  assert.equal(pop.style.left, '478px', 'the submenu opens tightly on the menu left')
  assert.equal(document.activeElement, trigger, 'hover must not steal focus from the parent action')
  assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog')
  assert.equal(trigger.getAttribute('aria-expanded'), 'true')

  trigger.click()
  let search = pop.querySelector('[data-git-search]')
  assert.equal(document.activeElement, search, 'clicking the already-hovered row focuses branch search')
  pop.fire('keydown', { key: 'ArrowLeft' })
  assert.equal(document.body.querySelector('.dcp-git-pop'), null, 'ArrowLeft closes only the branch popup')
  assert.ok(document.body.querySelector('.dcp-git-menu'), 'ArrowLeft returns to the still-open parent menu')
  assert.equal(document.activeElement, trigger, 'ArrowLeft restores the parent row focus')
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')

  trigger.fire('keydown', { key: 'ArrowRight' })
  let focusTimer = [...timers.entries()].filter(([, timer]) => timer.delay === 40).at(-1)
  assert.ok(focusTimer, 'keyboard opening schedules search focus')
  timers.delete(focusTimer[0])
  focusTimer[1].fn()
  pop = document.body.querySelector('.dcp-git-pop')
  search = pop.querySelector('[data-git-search]')
  assert.equal(document.activeElement, search, 'ArrowRight focuses branch search')
  pop.fire('keydown', { key: 'ArrowLeft' })

  trigger.fire('keydown', { key: 'ArrowDown' })
  focusTimer = [...timers.entries()].filter(([, timer]) => timer.delay === 40).at(-1)
  assert.ok(focusTimer, 'ArrowDown opening schedules search focus')
  timers.delete(focusTimer[0])
  focusTimer[1].fn()
  pop = document.body.querySelector('.dcp-git-pop')
  assert.ok(pop, 'ArrowDown opens the same branch submenu')
  assert.equal(document.activeElement, pop.querySelector('[data-git-search]'))
  pop.fire('keydown', { key: 'ArrowLeft' })

  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  assert.equal(document.body.querySelector('.dcp-git-menu'), null)
  assert.equal(document.activeElement, button, 'closing from a focused menu row returns focus to the Git button')
  button.remove()
})

await checkAsync('crossing the menu gap cancels the delayed close in either direction', async () => {
  document.body.children.length = 0
  document.activeElement = null
  plugin.apply(makeCtx({
    rpc: { call: async (_channel, method) => ({ ok: true, value: method === 'gitState' ? gitState() : {} }) }
  }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'menu-gap-session' })
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))

  const menu = document.body.querySelector('.dcp-git-menu')
  const trigger = menu.querySelector('[data-act="switch"]')
  trigger.focus()
  trigger.fire('mouseenter')
  const pop = document.body.querySelector('.dcp-git-pop')

  menu.fire('mouseleave')
  let closeTimer = [...timers.entries()].find(([, timer]) => timer.delay === 140)
  assert.ok(closeTimer, 'leaving the parent starts a short close delay')
  pop.fire('mouseenter')
  assert.equal(timers.has(closeTimer[0]), false, 'entering the submenu across the gap cancels the parent close')
  assert.ok(document.body.querySelector('.dcp-git-pop'))

  pop.fire('mouseleave')
  closeTimer = [...timers.entries()].find(([, timer]) => timer.delay === 140)
  assert.ok(closeTimer, 'leaving the submenu starts the same move-to-parent grace period')
  menu.fire('mouseenter')
  assert.equal(timers.has(closeTimer[0]), false, 'returning from the submenu cancels the close')

  menu.fire('mouseleave')
  closeTimer = [...timers.entries()].find(([, timer]) => timer.delay === 140)
  assert.ok(closeTimer)
  button.focus()
  timers.delete(closeTimer[0])
  closeTimer[1].fn()
  assert.equal(document.body.querySelector('.dcp-git-menu'), null, 'expiry closes the parent menu')
  assert.equal(document.body.querySelector('.dcp-git-pop'), null, 'expiry closes the branch popup too')
  assert.equal(document.activeElement, button, 'delayed close restores focus outside the floating surfaces')
  button.remove()
})

await checkAsync('periodic refresh preserves the menu, branch popup, and focused row', async () => {
  document.body.children.length = 0
  document.activeElement = null
  let calls = 0
  plugin.apply(makeCtx({
    rpc: {
      call: async (_channel, method) => {
        if (method !== 'gitState') return { ok: true, value: {} }
        calls += 1
        return {
          ok: true,
          value: gitState({
            totals: { n: calls - 1, add: calls, del: 0 },
            hasRemote: calls > 1,
            branches: [
              { name: 'main', current: true },
              { name: 'topic/login', current: false },
              { name: 'topic/next', current: false }
            ]
          })
        }
      }
    }
  }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'refresh-parent-session' })
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))

  const menu = document.body.querySelector('.dcp-git-menu')
  let trigger = menu.querySelector('[data-act="switch"]')
  trigger.focus()
  trigger.fire('mouseenter')
  const pop = document.body.querySelector('.dcp-git-pop')
  assert.ok(pop)

  let refresh = [...timers.entries()].filter(([, timer]) => timer.delay === 10000).at(-1)
  assert.ok(refresh, 'the open surface owns its periodic refresh')
  timers.delete(refresh[0])
  refresh[1].fn()
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))

  assert.equal(document.body.querySelector('.dcp-git-menu'), menu, 'refresh keeps the same parent node')
  assert.equal(document.body.querySelector('.dcp-git-pop'), pop, 'refresh keeps the same branch node')
  trigger = menu.querySelector('[data-act="switch"]')
  assert.ok(trigger, 'refresh recreates the switch row')
  assert.equal(document.activeElement, trigger, 'refresh restores focus on the same action')
  assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'refresh keeps the branch row expanded')
  assert.ok(pop.querySelector('[data-branch="topic/login"]'), 'refresh keeps branch rows available')

  const branch = pop.querySelector('[data-branch="topic/login"]')
  branch.focus()
  refresh = [...timers.entries()].filter(([, timer]) => timer.delay === 10000).at(-1)
  assert.ok(refresh)
  timers.delete(refresh[0])
  refresh[1].fn()
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const refreshedBranch = pop.querySelector('[data-branch="topic/login"]')
  assert.equal(document.activeElement, refreshedBranch, 'refresh restores focus on the same branch row')
  for (const act of ['commit', 'push', 'switch', 'init']) {
    assert.ok(menu.querySelector(`[data-act="${act}"]`), `refresh keeps the ${act} action`)
  }
  assert.equal(pop.querySelectorAll('[data-branch]').length, 3, 'refresh keeps all branch rows')

  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  assert.equal(document.body.querySelector('.dcp-git-menu'), null)
  assert.equal(document.body.querySelector('.dcp-git-pop'), null)
  assert.equal(document.activeElement, button, 'global close from the branch popup restores the Git button')
  button.remove()
})

await checkAsync('a hung RPC fails on its deadline instead of staying pending', async () => {
  // A half-open desktop connection: the call never settles at all.
  plugin.apply(makeCtx({ rpc: { call: () => new Promise(() => {}) } }))
  const pending = plugin.__test.rpcCall('gitState', { sessionId: 'session-4fe7bbef' })
  const deadline = [...timers.entries()].filter(([, timer]) => timer.delay === 30000).at(-1)
  assert.ok(deadline, 'the pending RPC must install a deadline timer')
  timers.delete(deadline[0])
  deadline[1].fn()
  const verdict = await Promise.race([
    pending.then(() => 'resolved', (error) => `rejected:${error.message}`),
    new Promise((resolve) => setImmediate(() => resolve('still-pending')))
  ])
  assert.match(verdict, /^rejected:/, 'the call has to fail rather than hang forever')
  assert.match(verdict, /无响应/, 'the failure has to say the host never answered')
  assert.match(verdict, /gitState/, 'and name the method that was lost')
})

await checkAsync('a timed-out action releases the single-flight guard', async () => {
  document.body.children.length = 0
  document.activeElement = null
  let attempts = 0
  plugin.apply(makeCtx({
    rpc: {
      call: (_channel, method) => {
        if (method === 'gitState') {
          return Promise.resolve({ ok: true, value: gitState({ hasRemote: true, hasUpstream: true, ahead: 1 }) })
        }
        attempts += 1
        return new Promise(() => {})
      }
    }
  }))
  const session = makeElement('div')
  session.setAttribute('data-conversation-session', 'timed-action-session')
  const sessionHeader = makeElement('header')
  const trigger = makeElement('button')
  sessionHeader.appendChild(trigger)
  session.appendChild(sessionHeader)
  document.body.appendChild(session)
  const vnode = seam.GitButton({})
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: trigger })
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const periodic = [...timers.entries()].filter(([, timer]) => timer.delay === 10000).at(-1)
  if (periodic) {
    timers.delete(periodic[0])
  }

  const deps = seam.deps()
  deps.act('gitPush', {}, '已推送', trigger)
  assert.equal(attempts, 1, 'the action has to reach the host once')
  const firstTimeout = [...timers.entries()].filter(([, timer]) => timer.delay === 150000).at(-1)
  assert.ok(firstTimeout, 'the hung action must have a deadline timer')
  timers.delete(firstTimeout[0])
  firstTimeout[1].fn()
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  deps.act('gitPush', {}, '已推送', trigger)
  assert.equal(attempts, 2, 'gitBusy must not stay latched, or every later action is silently dropped')
  const secondTimeout = [...timers.entries()].filter(([, timer]) => timer.delay === 150000).at(-1)
  assert.ok(secondTimeout)
  timers.delete(secondTimeout[0])
  secondTimeout[1].fn()
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: trigger })
  session.remove()
  document.activeElement = null
})

await checkAsync('a stale session response cannot replace the newly selected session', async () => {
  document.body.children.length = 0
  const stateWaiters = new Map()
  const calls = []
  const ctx = makeCtx({
    rpc: {
      call: (_channel, method, body) => {
        calls.push({ method, body })
        if (method === 'gitState') {
          return new Promise((resolve) => stateWaiters.set(body.sessionId, resolve))
        }
        return Promise.resolve({ ok: true, value: { pushed: true } })
      }
    }
  })
  plugin.apply(ctx)

  const makeSession = (id, attribute = 'data-conversation-session') => {
    const session = makeElement('div')
    session.setAttribute(attribute, id)
    const sessionHeader = makeElement('header')
    const trigger = makeElement('button')
    sessionHeader.appendChild(trigger)
    session.appendChild(sessionHeader)
    document.body.appendChild(session)
    return { session, trigger }
  }

  const oldSession = makeSession('session-old')
  const component = registrations.filter((r) => r.options.name === 'conversation.session.header.utilities').at(-1).component
  const vnode = component({})

  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: oldSession.trigger })
  oldSession.session.remove()
  const currentSession = makeSession('session-current', 'data-session-id')
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: currentSession.trigger })

  stateWaiters.get('session-old')({ ok: true, value: gitState({ branch: 'old-branch' }) })
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  const loadingMenu = document.body.querySelector('.dcp-git-menu')
  assert.ok(loadingMenu, 'the new session menu must already be visible')
  assert.ok(!loadingMenu.querySelector('[data-git-changes]').innerHTML.includes('old-branch'),
    'the response for the removed session must be discarded')

  stateWaiters.get('session-current')({
    ok: true,
    value: gitState({ branch: 'current-branch', hasRemote: true, hasUpstream: true, ahead: 1 })
  })
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const menu = document.body.querySelector('.dcp-git-menu')
  assert.ok(menu.querySelector('[data-git-changes]').innerHTML.includes('current-branch'), 'only the current session state may render')

  const push = menu.querySelector('[data-act="push"]')
  push.click()
  await new Promise((resolve) => setImmediate(resolve))
  const pushCall = calls.find((call) => call.method === 'gitPush')
  assert.equal(pushCall.body.sessionId, 'session-current',
    'an action stays bound to the session captured when the menu opened')
})

await checkAsync('a late action cannot fall back to a newly visible session', async () => {
  const callsBefore = []
  plugin.apply(makeCtx({
    rpc: {
      call: async (_channel, method, body) => {
        callsBefore.push({ method, body })
        if (method === 'gitState') {
          return {
            ok: true,
            value: gitState({ branch: 'stale-branch', hasRemote: true, hasUpstream: true, ahead: 1 })
          }
        }
        return { ok: true, value: { pushed: true } }
      }
    }
  }))

  const stale = makeElement('div')
  stale.setAttribute('data-conversation-session', 'session-stale')
  const staleHeader = makeElement('header')
  const staleTrigger = makeElement('button')
  staleHeader.appendChild(staleTrigger)
  stale.appendChild(staleHeader)
  document.body.appendChild(stale)

  const component = registrations.filter((r) => r.options.name === 'conversation.session.header.utilities').at(-1).component
  const vnode = component({})
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: staleTrigger })
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve))

  const menu = document.body.querySelector('.dcp-git-menu')
  const push = menu.querySelector('[data-act="push"]')
  stale.remove()

  const replacement = makeElement('div')
  replacement.setAttribute('data-conversation-session', 'session-replacement')
  document.body.appendChild(replacement)
  push.click()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(callsBefore.some((call) => call.method === 'gitPush'), false,
    'the removed binding must not resolve through a global selector')
})

await checkAsync('a reused session scope rejects an action after its id changes', async () => {
  document.body.children.length = 0
  const calls = []
  plugin.apply(makeCtx({
    rpc: {
      call: async (_channel, method, body) => {
        calls.push({ method, body })
        if (method === 'gitState') {
          return { ok: true, value: gitState({ hasRemote: true, hasUpstream: true, ahead: 1 }) }
        }
        return { ok: true, value: { pushed: true } }
      }
    }
  }))

  const session = makeElement('div')
  session.setAttribute('data-session-id', 'session-before')
  const sessionHeader = makeElement('header')
  const trigger = makeElement('button')
  sessionHeader.appendChild(trigger)
  session.appendChild(sessionHeader)
  document.body.appendChild(session)

  const component = registrations.filter((r) => r.options.name === 'conversation.session.header.utilities').at(-1).component
  const vnode = component({})
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: trigger })
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const push = document.body.querySelector('[data-act="push"]')

  session.setAttribute('data-session-id', 'session-after')
  push.click()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls.some((call) => call.method === 'gitPush'), false,
    'the captured id, not the surviving DOM node, owns the command')
  assert.equal(document.body.querySelector('.dcp-git-menu'), null, 'the stale menu must close')
})

await checkAsync('an old dialog cannot execute against a replacement binding', async () => {
  document.body.children.length = 0
  const calls = []
  plugin.apply(makeCtx({
    rpc: {
      call: async (_channel, method, body) => {
        calls.push({ method, body })
        if (method === 'gitState') return { ok: true, value: gitState({ totals: { n: 1, add: 1, del: 0 } }) }
        return { ok: true, value: { pushed: true } }
      }
    }
  }))

  const makeSession = (id) => {
    const session = makeElement('div')
    session.setAttribute('data-conversation-session', id)
    const sessionHeader = makeElement('header')
    const trigger = makeElement('button')
    sessionHeader.appendChild(trigger)
    session.appendChild(sessionHeader)
    document.body.appendChild(session)
    return { session, trigger }
  }
  const first = makeSession('session-first')
  const second = makeSession('session-second')
  const component = registrations.filter((r) => r.options.name === 'conversation.session.header.utilities').at(-1).component
  const vnode = component({})

  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: first.trigger })
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve))
  document.body.querySelector('[data-act="commit"]').click()
  const oldInput = document.body.querySelector('[data-git-input]')
  oldInput.value = 'old session message'
  oldInput.fire('input')
  const oldConfirm = document.body.querySelector('[data-git-confirm]')

  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: second.trigger })
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve))
  oldConfirm.click()
  await new Promise((resolve) => setImmediate(resolve))

  assert.equal(calls.some((call) => call.method === 'gitCommit'), false,
    'the detached old dialog must not submit through the replacement binding')
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: second.trigger })
})

await checkAsync('a busy action is refused without closing the commit dialog', async () => {
  document.body.children.length = 0
  let pushResolve
  const calls = []
  plugin.apply(makeCtx({
    rpc: {
      call: (_channel, method, body) => {
        calls.push({ method, body })
        if (method === 'gitState') return Promise.resolve({ ok: true, value: gitState({ totals: { n: 1, add: 1, del: 0 } }) })
        if (method === 'gitPush') return new Promise((resolve) => { pushResolve = resolve })
        return Promise.resolve({ ok: true, value: gitState() })
      }
    }
  }))

  const session = makeElement('div')
  session.setAttribute('data-conversation-session', 'session-busy')
  const sessionHeader = makeElement('header')
  const trigger = makeElement('button')
  sessionHeader.appendChild(trigger)
  session.appendChild(sessionHeader)
  document.body.appendChild(session)

  const component = registrations.filter((r) => r.options.name === 'conversation.session.header.utilities').at(-1).component
  const vnode = component({})
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: trigger })
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve))
  document.body.querySelector('[data-act="commit"]').click()

  const deps = seam.deps()
  assert.equal(deps.act('gitPush', {}, '已推送', trigger), true)
  const input = document.body.querySelector('[data-git-input]')
  input.value = 'must stay open'
  input.fire('input')
  document.body.querySelector('[data-git-confirm]').click()
  await new Promise((resolve) => setImmediate(resolve))

  assert.ok(document.body.querySelector('[data-git-input]'), 'the commit dialog must remain open while busy')
  assert.equal(calls.some((call) => call.method === 'gitCommit'), false, 'the refused commit must not be sent')
  pushResolve({ ok: true, value: { pushed: true } })
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))
})

await checkAsync('a rejected commit keeps its message for correction', async () => {
  document.body.children.length = 0
  plugin.apply(makeCtx({ rpc: { call: async (_channel, method) => method === 'gitState'
    ? { ok: true, value: gitState({ totals: { n: 1, add: 1, del: 0 } }) }
    : { ok: false, error: { message: '提交被拒绝' } } } }))
  const button = document.createElement('button')
  document.body.appendChild(button)
  const vnode = seam.GitButton({ sessionId: 'failed-commit' })
  vnode.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: button })
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
  document.body.querySelector('[data-act="commit"]').click()
  const input = document.body.querySelector('[data-git-input]')
  input.value = '保留这条提交信息'
  input.fire('input')
  document.body.querySelector('[data-git-confirm]').click()
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(input.value, '保留这条提交信息')
  assert.equal(input.disabled, false)
  assert.equal(document.body.querySelector('[data-git-error]').textContent, '提交被拒绝')
  document.body.querySelector('[data-git-cancel]').click()
  button.remove()
})

check('a detached linked-worktree creates from the detached commit', () => {
  document.body.children.length = 0
  actCalls.length = 0
  const detached = gitState({ branch: null, mainBranch: 'main', detachedSha: 'abc1234' })
  const deps = recordingDeps()
  deps.openCreateDialog(anchor, detached)
  const input = document.body.querySelector('[data-git-input]')
  input.value = 'audit/fix'
  input.fire('input')
  document.body.querySelector('[data-git-confirm]').click()
  assert.deepEqual(actCalls.find((call) => call.method === 'gitBranchCreate').payload,
    { name: 'audit/fix', base: 'abc1234' })
})

check('clicking the entry repairs styles before a failed RPC settles', () => {
  removePluginStyles()
  document.body.children.length = 0
  plugin.apply(makeCtx({ rpc: { call: () => new Promise(() => {}) } }))
  const session = makeElement('div')
  session.setAttribute('data-conversation-session', 'session-style')
  const sessionHeader = makeElement('header')
  const trigger = makeElement('button')
  sessionHeader.appendChild(trigger)
  session.appendChild(sessionHeader)
  document.body.appendChild(session)
  const component = registrations.filter((r) => r.options.name === 'conversation.session.header.utilities').at(-1).component
  component({}).props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: trigger })
  assert.ok(document.querySelector('style[data-plugin-css="dsh-codex-parity/client.css"]'),
    'the entry click must restore the stylesheet even before gitState returns')
})

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
