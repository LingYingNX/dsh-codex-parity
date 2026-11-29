/**
 * Client-half contract test.
 *
 * The client bundle is a browser artifact, so this harness supplies the smallest
 * DOM / React / Cordis surface it touches and then asserts the plugin's outward
 * contract: which slots it registers, that it injects exactly the stylesheet it
 * promises, that the styling stays inside the reasoning scope, that the single
 * spacing scale is the only numeric rhythm, and that switching the feature off
 * leaves no rules behind.
 *
 * Run: node tests/client-contract.test.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const pluginId = 'dsh-codex-typography'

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
    dataset: {},
    style: {},
    className: '',
    textContent: '',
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
    addEventListener(type, handler) {
      ;(node.__listeners[type] = node.__listeners[type] || []).push(handler)
    },
    removeEventListener() {}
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
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useRef: (value) => ({ current: value === undefined ? null : value }),
  useId: () => 'test-id'
}

//#endregion

//#region minimal Cordis

const registrations = []
const moduleLoader = { pending: [] }
globalThis.__ModuleLoader__ = {
  load(registration) {
    moduleLoader.pending.push(registration)
  }
}

function makeCtx({ slots = true } = {}) {
  return {
    get(name) {
      if (name === 'slots' && slots) {
        return {
          inject(names, callback) {
            callback()
            return () => {}
          },
          register(options, component) {
            registrations.push({ options, component })
            return () => {}
          }
        }
      }
      return undefined
    },
    effect(fn) {
      fn()
      return () => {}
    }
  }
}

function loadClient() {
  const source = readFileSync(join(here, '..', 'dist', 'formal-client.cjs'), 'utf8')
  const evaluate = new Function('require', 'document', 'window', 'globalThis', source)
  evaluate(
    (specifier) => {
      if (specifier === 'react') return react
      throw new Error(`unexpected require(${specifier})`)
    },
    globalThis.document,
    globalThis,
    globalThis
  )
  const registration = moduleLoader.pending[moduleLoader.pending.length - 1]
  assert.ok(registration, 'the bundle must call __ModuleLoader__.load')
  return registration.factory((specifier) => {
    if (specifier === 'react') return react
    throw new Error(`unexpected require(${specifier})`)
  })
}

//#endregion

console.log('\n== bundle registration ==')
const plugin = loadClient()
check('registers under its own plugin id', () => {
  assert.equal(moduleLoader.pending[0].id, pluginId)
})
check('exports inject + apply', () => {
  assert.ok(Array.isArray(plugin.inject))
  assert.equal(typeof plugin.apply, 'function')
})
check('hard-requires only the slots service', () => {
  assert.deepEqual(plugin.inject, ['slots'], 'an optional service here would leave apply() never called')
})
check('apply() does not throw without any service', () => {
  assert.doesNotThrow(() => loadClient().apply(makeCtx({ slots: false })))
})

console.log('\n== stylesheet ==')
plugin.apply(makeCtx())
const css = styleTags[0].textContent
check('injects a single style tag keyed by its plugin id', () => {
  assert.equal(styleTags.length, 1, 'exactly one style tag')
  assert.equal(styleTags[0].dataset.plugin, pluginId)
})
check('lifts the reasoning body to the secondary tier', () => {
  assert.ok(
    css.includes('[data-variant="think"] [data-markdown-variant="compact"]{color:var(--dsw-alias-label-secondary)}'),
    'the host puts the body on the lowest contrast tier; this plugin lifts it one step'
  )
})
check('restores h1-h6, only inside the reasoning scope', () => {
  const scope = '[data-variant="think"] [data-markdown-variant="compact"]'
  for (const tag of ['h1', 'h2', 'h3', 'h4']) {
    assert.ok(css.includes(`${scope} ${tag}{font-size:`), `missing a font-size rule for ${tag}`)
  }
  assert.ok(css.includes(`${scope} :is(h5,h6){font-size:`), 'missing the h5/h6 rule')
  const offenders = [...css.matchAll(/([^{}]*?)h([1-6])\{font-size:/g)]
    .map((match) => match[1].trim())
    .filter((selector) => !selector.includes(scope))
  assert.deepEqual(offenders, [], `heading rules leaked outside the reasoning scope: ${offenders.join(' | ')}`)
})
check('declares the spacing scale exactly once', () => {
  assert.equal((css.match(/--dct-type-gap:\s*[^;}]+/g) || []).length, 1, 'one numeric rhythm only')
})
check('every reasoning block margin derives from that scale', () => {
  const rules = (css.match(/[^{}]*\{[^{}]*margin[^{}]*\}/g) || [])
    .filter((rule) => rule.includes('[data-markdown-variant="compact"]'))
  assert.ok(rules.length >= 2, 'expected block-rhythm rules in the reasoning scope')
  for (const rule of rules) {
    const values = [...rule.matchAll(/margin(?:-(?:top|bottom|left|right))?:\s*([^;}]+)/g)].map((m) => m[1].trim())
    for (const value of values) {
      const derived = value === '0' || value === '0!important'
        || value.startsWith('var(--dct-type-gap')
        || value.startsWith('calc(var(--dct-type-gap')
      assert.ok(derived, `block rhythm must derive from the single scale, got: ${value}`)
    }
  }
})
check('pins the fenced-code margin against the host tie', () => {
  // The host's .markdown.compact .md-code-block is also (0,3,0), so a tie broken by
  // stylesheet order cannot be relied on.
  assert.ok(css.includes('.md-code-block{margin:var(--dct-type-gap) 0!important}'))
})
check('pins the conversation flow gap against the host tie', () => {
  assert.ok(
    css.includes('[data-chat-flow],[data-step-process-body]{--dsh-chat-flow-gap:var(--dct-type-gap)!important}'),
    'the host writes the same variable on .column and the process body with equal specificity'
  )
  assert.ok(css.includes('[data-chat-flow] [data-chat-group-part="response"],'))
  assert.ok(css.includes('[data-chat-flow] [data-turn-process-answer]{--dsh-chat-flow-gap:var(--dct-type-gap)!important}'))
})
check('anchors on host data attributes, not hashed class names', () => {
  assert.ok(css.includes('[data-variant="think"]'))
  assert.ok(css.includes('[data-step-process-body]'))
  assert.ok(!/_bfNlQW_|x_aT3a_/.test(css), 'must not depend on CSS-module hashes')
})

console.log('\n== enablement ==')
check('registers its settings section', () => {
  const found = registrations.find((entry) => entry.options.name === 'settings.section')
  assert.ok(found, 'expected a settings.section registration')
  assert.equal(found.options.id, 'codex-typography')
  assert.equal(typeof found.component, 'function')
})
check('settings switch is a labelled checkbox', () => {
  const found = registrations.find((entry) => entry.options.name === 'settings.section')
  const vnode = found.component()
  const row = vnode.children.find((child) => child.props.className === 'dct-settings-row')
  assert.equal(row.type, 'div')
  const label = row.children[0].children.find((child) => child.type === 'label')
  assert.equal(label.props.htmlFor, 'dct-settings-enabled', 'the label must target the checkbox')
  const input = row.children.find((child) => child.type === 'input')
  assert.equal(input.props.type, 'checkbox')
  assert.equal(input.props.id, 'dct-settings-enabled')
  assert.equal(input.props.name, 'dct-codex-typography-enabled')
})
check('switching it off leaves no rules behind', () => {
  const tag = styleTags[0]
  assert.ok(tag.textContent.includes('--dct-type-gap'), 'baseline: rules are present')
  const key = 'dsh-codex-typography.preferences.v1'
  globalThis.localStorage.setItem(key, JSON.stringify({ enabled: false }))
  try {
    loadClient().apply(makeCtx())
    assert.equal(tag.textContent, '', 'a disabled sheet must carry no styling')
  } finally {
    delete globalThis.localStorage.__data[key]
    loadClient().apply(makeCtx())
  }
  assert.ok(tag.textContent.includes('--dct-type-gap'), 're-enabling restores the rules')
})

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
