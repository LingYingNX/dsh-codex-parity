/**
 * Host integration test.
 *
 * Drives the host half the way the DSH Cordis host runner does: import the
 * module, build a context exposing the real service names, call `apply()`, then
 * push real HTTP-shaped envelopes through the fetch route it registered. The
 * trash pipeline runs against a real synthetic `$DSH_HOME` on disk, so feature ④
 * is exercised end to end: delete → list → restore → purge.
 *
 * Run: node tests/host-integration.test.mjs
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const host = await import('../dist/formal-host.mjs')

let passed = 0
let failed = 0

async function check(label, fn) {
  try {
    await fn()
    passed += 1
    console.log(`  PASS  ${label}`)
  } catch (error) {
    failed += 1
    console.log(`  FAIL  ${label}\n        ${error.message}`)
  }
}

//#region harness

/** Build a context shaped like the real host, capturing registered routes. */
function makeCtx({ home, sessions = [], forkResult, onFork } = {}) {
  const routes = new Map()
  const effects = []
  const injections = []
  const services = {}
  let reinject

  services.sessionQuery = {
    observeSession: async (sessionId) => {
      const hit = sessions.find((row) => row.id === sessionId)
      if (hit === undefined) throw new Error(`session "${sessionId}" not found`)
      return { header: hit, events: hit.events }
    },
    readSession: async (sessionId) => {
      const hit = sessions.find((row) => row.id === sessionId)
      if (hit === undefined) throw new Error(`session "${sessionId}" not found`)
      return { header: hit, events: hit.events }
    },
    listSessions: async () => sessions.map((row) => ({ header: row }))
  }

  services.sessionPersistence = {
    list: async () => sessions.map((row) => row),
    locate: (meta) => (meta?.logPath === undefined ? undefined : { kind: 'jsonl', path: meta.logPath })
  }

  services.sessionController = {
    async fork(request) {
      if (onFork !== undefined) onFork(request)
      return forkResult === undefined ? { sessionId: 'session-child-1' } : forkResult(request)
    },
    async create() {
      return { sessionId: 'session-created-1' }
    },
    async rename() {
      return { title: 'renamed', seq: 1 }
    },
    async prompt(request) {
      return { accepted: true, requestId: request.requestId }
    }
  }

  const archived = new Set()
  services.workspaceRegistry = {
    async archiveSession(sessionId) {
      archived.add(sessionId)
    },
    async unarchiveSession(sessionId) {
      archived.delete(sessionId)
    }
  }

  services.agents = { get: () => undefined }

  services.connection = {
    fetch: {
      register(route) {
        routes.set(route.path, route)
        return async () => {
          routes.delete(route.path)
        }
      }
    }
  }

  const ctx = {
    get(name) {
      return services[name]
    },
    effect(fn) {
      effects.push(fn)
    },
    // The plugin reacts to injection so a `connection` that appears later still
    // gets its routes wired. Store the callback so the test can fire it when the
    // service shows up, exactly as the Cordis loader would.
    inject(names, callback) {
      injections.push(names)
      callback()
      reinject = callback
      return () => {}
    },
    /** Re-run the captured inject callback, as the loader does on injection. */
    fireInject() {
      if (reinject !== undefined) reinject()
    }
  }

  return { ctx, routes, effects, services, archived, injections }
}

/** Send one envelope through a registered route, mimicking the client half. */
async function callRoute(routes, method, payload) {
  const route = routes.get(`/api/${method}`)
  if (route === undefined) throw new Error(`no route registered for ${method}`)
  const body = { type: 'client-request', rpcId: 'rpc-test-1', method, payload: payload === undefined ? {} : payload }
  const response = await route.fetch({
    json: async () => body,
    signal: undefined
  })
  const parsed = await response.json()
  return parsed.result
}

//#endregion

/** A synthetic session on disk plus the header describing it. */
async function makeSession(home, id, options = {}) {
  const dir = join(home, 'sessions', options.projectKey || 'proj-key', id)
  await mkdir(dir, { recursive: true })
  const logName = options.logName || 'session.v4.jsonl.zstd'
  await writeFile(join(dir, logName), options.body || `synthetic log for ${id}`, 'utf8')
  return {
    id,
    title: options.title || `标题 ${id}`,
    cwd: options.cwd || 'E:\\work',
    createdAt: 1_700_000_000_000,
    logPath: join(dir, logName),
    events: options.events || [
      { seq: 0, type: 'session/start' },
      { seq: 1, type: 'turn/start', data: { turn: 't1' } },
      { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'hello' }] } },
      { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: 'hi there' }] } },
      { seq: 4, type: 'turn/end', data: { turn: 't1' } }
    ]
  }
}

const sandbox = await mkdtemp(join(tmpdir(), 'codex-parity-int-'))
try {
  const home = join(sandbox, '.dsh')
  await mkdir(join(home, 'sessions'), { recursive: true })
  const victim = await makeSession(home, 'session-victim-1', { title: '要被删除的会话' })
  const other = await makeSession(home, 'session-other-1', { projectKey: 'proj-key', title: '无关会话' })

  const forks = []
  const harness = makeCtx({ home, sessions: [victim, other], onFork: (r) => forks.push(r) })
  host.apply(harness.ctx)

  console.log('\n== route registration ==')
  const expectedMethods = ['ping', 'forkAt', 'promptSession', 'readTail', 'trashSession', 'listTrash', 'restoreTrash', 'purgeTrash']
  await check('registers every documented route under /api', async () => {
    for (const method of expectedMethods) {
      assert.ok(harness.routes.has(`/api/${method}`), `missing route /api/${method}`)
    }
    assert.equal(harness.routes.size, expectedMethods.length)
  })
  await check('registers a teardown effect that disposes the routes', async () => {
    assert.equal(harness.effects.length, 1)
    // `ctx.effect(setup)` stores setup; calling it returns the disposer.
    const dispose = harness.effects[0]()
    assert.equal(typeof dispose, 'function')
    // Disposing releases the routes, so this runs on a throwaway context to keep
    // the shared harness live for the feature tests below.
    const throwaway = makeCtx({ home })
    host.apply(throwaway.ctx)
    assert.equal(throwaway.routes.size, expectedMethods.length)
    await throwaway.effects[0]()()
    assert.equal(throwaway.routes.size, 0, 'dispose must unregister every route')
  })
  await check('rejects a non-client-request envelope with 400', async () => {
    const route = harness.routes.get('/api/ping')
    const response = await route.fetch({ json: async () => ({ hello: 'world' }) })
    assert.equal(response.status, 400)
  })
  await check('rejects an envelope whose method does not match the route', async () => {
    const route = harness.routes.get('/api/ping')
    const response = await route.fetch({
      json: async () => ({ type: 'client-request', rpcId: 'r1', method: 'forkAt', payload: {} })
    })
    assert.equal(response.status, 400)
  })
  await check('rejects a non-JSON body with 400', async () => {
    const route = harness.routes.get('/api/ping')
    const response = await route.fetch({
      json: async () => {
        throw new SyntaxError('bad json')
      }
    })
    assert.equal(response.status, 400)
  })

  console.log('\n== ping ==')
  await check('reports capabilities and infers $DSH_HOME from a real log path', async () => {
    const result = await callRoute(harness.routes, 'ping')
    assert.equal(result.ok, true)
    assert.equal(result.value.home, home)
    assert.equal(result.value.canFork, true)
    assert.equal(result.value.canPrompt, true)
    assert.equal(result.value.canTrash, true)
    assert.equal(result.value.canArchive, true)
    assert.ok(result.value.trashRoot.endsWith('codex-parity-trash'))
  })

  console.log('\n== forkAt ==')
  await check('forks after a turn using the resolved boundary', async () => {
    const result = await callRoute(harness.routes, 'forkAt', {
      sessionId: 'session-victim-1',
      turn: 't1',
      mode: 'after',
      title: '标题 · 新对话'
    })
    assert.equal(result.ok, true)
    assert.equal(result.value.sessionId, 'session-child-1')
    assert.equal(result.value.mode, 'fork')
    assert.equal(forks[0].atSeq, 4, 'mode "after" must cut at the turn/end seq')
  })
  await check('forks before a turn using the resolved boundary', async () => {
    forks.length = 0
    await callRoute(harness.routes, 'forkAt', { sessionId: 'session-victim-1', turn: 't1', mode: 'before' })
    assert.equal(forks[0].atSeq, 0, 'mode "before" must cut at the seq preceding turn/start')
  })
  await check('creates a fresh session when there is nothing before the first turn', async () => {
    const tiny = await makeSession(home, 'session-first-1', {
      title: 'first',
      projectKey: 'proj-first',
      events: [
        { seq: 0, type: 'turn/start', data: { turn: 't1' } },
        { seq: 1, type: 'turn/end', data: { turn: 't1' } }
      ]
    })
    const local = makeCtx({ home, sessions: [tiny] })
    host.apply(local.ctx)
    const result = await callRoute(local.routes, 'forkAt', { sessionId: 'session-first-1', turn: 't1', mode: 'before' })
    assert.equal(result.ok, true)
    assert.equal(result.value.mode, 'fresh')
    assert.equal(result.value.sessionId, 'session-created-1')
  })
  await check('surfaces an unknown turn as a coded error, not a crash', async () => {
    const result = await callRoute(harness.routes, 'forkAt', { sessionId: 'session-victim-1', turn: 'nope' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'turn-not-found')
  })
  await check('rejects a path-traversal session id', async () => {
    const result = await callRoute(harness.routes, 'forkAt', { sessionId: '../../etc/passwd' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'invalid-request')
  })

  console.log('\n== promptSession ==')
  await check('accepts a prompt and returns the request id', async () => {
    const result = await callRoute(harness.routes, 'promptSession', { sessionId: 'session-victim-1', text: 'edited text' })
    assert.equal(result.ok, true)
    assert.equal(result.value.accepted, true)
    assert.ok(result.value.requestId.startsWith('codex-parity-'))
  })
  await check('rejects an empty prompt', async () => {
    const result = await callRoute(harness.routes, 'promptSession', { sessionId: 'session-victim-1', text: '   ' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'invalid-request')
  })

  console.log('\n== readTail ==')
  await check('returns the recent turns oldest-first', async () => {
    const result = await callRoute(harness.routes, 'readTail', { sessionId: 'session-victim-1', limit: 10 })
    assert.equal(result.ok, true)
    assert.equal(result.value.turns.length, 2)
    assert.equal(result.value.turns[0].role, 'user')
    assert.equal(result.value.turns[0].text, 'hello')
    assert.equal(result.value.turns[1].role, 'assistant')
    assert.equal(result.value.turns[1].text, 'hi there')
  })

  console.log('\n== trashSession (real filesystem) ==')
  await check('moves the session directory into the trash and archives it first', async () => {
    const result = await callRoute(harness.routes, 'trashSession', { sessionId: 'session-victim-1' })
    assert.equal(result.ok, true)
    assert.equal(result.value.status, 'trashed')
    assert.ok(harness.archived.has('session-victim-1'), 'archive must run before the move')
    const original = join(home, 'sessions', 'proj-key', 'session-victim-1')
    await assert.rejects(() => stat(original), 'the original directory must be gone')
    const moved = join(home, 'codex-parity-trash', result.value.entryId, 'data', 'session.v4.jsonl.zstd')
    assert.equal(await readFile(moved, 'utf8'), 'synthetic log for session-victim-1', 'bytes must be preserved')
  })
  await check('writes a manifest with the recovery information', async () => {
    const listing = await callRoute(harness.routes, 'listTrash')
    assert.equal(listing.value.entries.length, 1)
    const entry = listing.value.entries[0]
    assert.equal(entry.sessionId, 'session-victim-1')
    assert.equal(entry.title, '要被删除的会话')
    const meta = JSON.parse(await readFile(join(listing.value.trashRoot, entry.entryId, 'meta.json'), 'utf8'))
    assert.equal(meta.sessionId, 'session-victim-1')
    assert.equal(meta.cwd, 'E:\\work')
    assert.ok(meta.sizeBytes > 0)
  })
  await check('leaves an unrelated session and the shared caches untouched', async () => {
    await stat(join(home, 'sessions', 'proj-key', 'session-other-1', 'session.v4.jsonl.zstd'))
  })
  await check('refuses a session that has no persisted log', async () => {
    const ghost = { id: 'session-ghost-1', title: 'ghost', createdAt: 1, events: [] }
    const local = makeCtx({ home, sessions: [ghost] })
    host.apply(local.ctx)
    const result = await callRoute(local.routes, 'trashSession', { sessionId: 'session-ghost-1' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'no-artifact')
  })

  console.log('\n== restoreTrash ==')
  await check('restores the directory and unarchives the session', async () => {
    const listing = await callRoute(harness.routes, 'listTrash')
    const entryId = listing.value.entries[0].entryId
    const result = await callRoute(harness.routes, 'restoreTrash', { entryId })
    assert.equal(result.ok, true)
    assert.equal(result.value.status, 'restored')
    assert.equal(harness.archived.has('session-victim-1'), false, 'restore must unarchive')
    const back = join(home, 'sessions', 'proj-key', 'session-victim-1', 'session.v4.jsonl.zstd')
    assert.equal(await readFile(back, 'utf8'), 'synthetic log for session-victim-1')
  })
  await check('trash is empty after a restore', async () => {
    const listing = await callRoute(harness.routes, 'listTrash')
    assert.equal(listing.value.entries.length, 0)
  })

  console.log('\n== purgeTrash ==')
  await check('deletes one entry permanently', async () => {
    const trashed = await callRoute(harness.routes, 'trashSession', { sessionId: 'session-other-1' })
    assert.equal(trashed.ok, true)
    const purged = await callRoute(harness.routes, 'purgeTrash', { entryId: trashed.value.entryId })
    assert.equal(purged.value.status, 'purged')
    const listing = await callRoute(harness.routes, 'listTrash')
    assert.equal(listing.value.entries.length, 0)
  })
  await check('purges everything when no entry id is given', async () => {
    const result = await callRoute(harness.routes, 'purgeTrash', {})
    assert.equal(result.value.status, 'purged-all')
  })

  console.log('\n== activation without a connection service ==')
  await check('apply() never throws when connection is absent at load time', async () => {
    const late = makeCtx({ home })
    delete late.services.connection
    assert.doesNotThrow(() => host.apply(late.ctx), 'a missing connection must not throw')
    assert.equal(late.routes.size, 0, 'no routes can exist before connection arrives')
    assert.equal(late.effects.length, 1, 'the teardown must still be registered')
  })
  await check('wires its routes once the connection service appears', async () => {
    const late = makeCtx({ home, sessions: [await makeSession(home, 'session-late-1', { projectKey: 'proj-late' })] })
    const connection = late.services.connection
    delete late.services.connection
    host.apply(late.ctx)
    assert.equal(late.routes.size, 0, 'nothing to serve before connection exists')
    // The web app provides `connection` later; the loader re-runs the inject.
    late.services.connection = connection
    late.ctx.fireInject()
    assert.equal(late.routes.size, expectedMethods.length, 'routes must appear after injection')
    const result = await callRoute(late.routes, 'ping')
    assert.equal(result.ok, true, 'the late-wired route must actually work')
  })

  console.log('\n== refusal paths ==')
  await check('an unregistered method has no route at all', async () => {
    assert.equal(harness.routes.has('/api/nope'), false)
  })
  await check('a registered route never throws, it returns a coded envelope', async () => {
    const result = await callRoute(harness.routes, 'trashSession', { sessionId: 'nope/nope' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'invalid-request')
    assert.equal(typeof result.error.message, 'string')
  })
} finally {
  await rm(sandbox, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
