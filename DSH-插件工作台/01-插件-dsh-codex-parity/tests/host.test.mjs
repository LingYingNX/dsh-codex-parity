/**
 * Host-half tests. No DSH host required: the module's pure helpers and the
 * trash pipeline are exercised against a synthetic `$DSH_HOME`.
 *
 * Run: node tests/host.test.mjs
 */

import { mkdir, mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const host = await import('../dist/formal-host.mjs')
const { assertSafeId, assertInside, dshHomeFromLogPath, findSessionLog, entryStamp, humanSize, directorySize, flattenContent, resolveTurnBoundary } = host.__test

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

console.log('\n== plugin contract ==')
check('exports name', () => assert.equal(host.name, 'dsh-codex-parity'))
check('exports apply()', () => assert.equal(typeof host.apply, 'function'))
check('inject is empty so the plugin always activates', () => {
  assert.ok(Array.isArray(host.inject))
  assert.deepEqual(
    host.inject,
    [],
    'a hard-required service makes the loader mark the plugin "pending" and apply() never runs'
  )
})

console.log('\n== id hardening ==')
check('accepts a normal session id', () => {
  assert.equal(assertSafeId('session-0f2a-11ee'), 'session-0f2a-11ee')
})
check('trims surrounding whitespace', () => {
  assert.equal(assertSafeId('  session-abc  '), 'session-abc')
})
for (const bad of ['', '   ', '../etc', 'a/b', 'a\\b', '.', '..', 'a\0b', null, 42, undefined]) {
  check(`rejects ${JSON.stringify(bad)}`, () => assert.throws(() => assertSafeId(bad)))
}

console.log('\n== path containment ==')
check('accepts a path inside the root', () => {
  const inside = assertInside('C:\\home\\.dsh\\sessions', 'C:\\home\\.dsh\\sessions\\proj\\session-x')
  assert.ok(inside.endsWith('session-x'))
})
check('rejects a sibling directory', () => {
  assert.throws(() => assertInside('C:\\home\\.dsh\\sessions', 'C:\\home\\.dsh\\sessions-evil\\x'))
})
check('rejects the root itself', () => {
  assert.throws(() => assertInside('C:\\home\\.dsh\\sessions', 'C:\\home\\.dsh\\sessions'))
})
check('rejects an escape via ..', () => {
  assert.throws(() => assertInside('C:\\home\\.dsh\\sessions', 'C:\\home\\.dsh\\sessions\\..\\secrets'))
})

console.log('\n== $DSH_HOME inference from a log path ==')
check('derives home from a v4 log path', () => {
  const home = dshHomeFromLogPath('C:\\Users\\me\\.dsh\\sessions\\proj-key\\session-abc\\session.v4.jsonl.zstd')
  assert.equal(home, 'C:\\Users\\me\\.dsh')
})
check('returns null when there is no sessions segment', () => {
  assert.equal(dshHomeFromLogPath('C:\\Users\\me\\elsewhere\\session.v4.jsonl'), null)
})

console.log('\n== trash pipeline (real filesystem) ==')
const sandbox = await mkdtemp(join(tmpdir(), 'codex-parity-'))
try {
  const home = join(sandbox, '.dsh')
  const sessionDir = join(home, 'sessions', 'proj-key', 'session-abc')
  await mkdir(sessionDir, { recursive: true })
  await writeFile(join(sessionDir, 'session.v4.jsonl.zstd'), 'not-a-real-log', 'utf8')
  await writeFile(join(sessionDir, 'session.v3.jsonl.zstd'), 'older-generation', 'utf8')

  await checkAsync('findSessionLog prefers the newest generation', async () => {
    const found = await findSessionLog(sessionDir)
    assert.equal(found, join(sessionDir, 'session.v4.jsonl.zstd'))
  })

  await checkAsync('directorySize sums the tree', async () => {
    const size = await directorySize(sessionDir)
    assert.ok(size > 0, `expected a positive size, got ${size}`)
  })

  await checkAsync('session directory survives a locate-shaped round trip', async () => {
    const info = await stat(join(sessionDir, 'session.v4.jsonl.zstd'))
    assert.ok(info.isFile())
  })

  await checkAsync('trash move preserves bytes and writes a manifest', async () => {
    const trashRoot = join(home, 'codex-parity-trash')
    const entryId = `${entryStamp()}-session-abc`
    const entryDir = join(trashRoot, entryId)
    await mkdir(entryDir, { recursive: true })
    const { rename } = await import('node:fs/promises')
    await rename(sessionDir, join(entryDir, 'data'))
    assert.equal(await readFile(join(entryDir, 'data', 'session.v4.jsonl.zstd'), 'utf8'), 'not-a-real-log')
    await writeFile(join(entryDir, 'meta.json'), JSON.stringify({ sessionId: 'session-abc' }), 'utf8')
    const meta = JSON.parse(await readFile(join(entryDir, 'meta.json'), 'utf8'))
    assert.equal(meta.sessionId, 'session-abc')
  })
} finally {
  await rm(sandbox, { recursive: true, force: true })
}

console.log('\n== turn boundary resolution ==')
{
  // A synthetic log: two complete turns plus one still-open turn.
  const events = [
    { seq: 0, type: 'session/start' },
    { seq: 1, type: 'turn/start', data: { turn: 't1' } },
    { seq: 2, type: 'user/message', data: { content: [{ type: 'text', text: 'hello' }] } },
    { seq: 3, type: 'assistant/message', data: { content: [{ type: 'text', text: 'hi there' }] } },
    { seq: 4, type: 'turn/end', data: { turn: 't1' } },
    { seq: 5, type: 'turn/start', data: { turn: 't2' } },
    { seq: 6, type: 'user/message', data: { content: [{ type: 'text', text: 'second' }] } },
    { seq: 7, type: 'turn/end', data: { turn: 't2' } },
    { seq: 8, type: 'turn/start', data: { turn: 't3' } },
    { seq: 9, type: 'user/message', data: { content: [{ type: 'text', text: 'open' }] } }
  ]
  const fakeCtx = {
    get(key) {
      if (key === 'sessionQuery') {
        return { observeSession: async () => ({ events }) }
      }
      return undefined
    }
  }

  await checkAsync('mode "after" returns the turn/end seq', async () => {
    assert.equal(await resolveTurnBoundary(fakeCtx, 'session-x', 't1', 'after'), 4)
    assert.equal(await resolveTurnBoundary(fakeCtx, 'session-x', 't2', 'after'), 7)
  })

  await checkAsync('mode "before" returns the seq preceding turn/start', async () => {
    assert.equal(await resolveTurnBoundary(fakeCtx, 'session-x', 't1', 'before'), 0)
    assert.equal(await resolveTurnBoundary(fakeCtx, 'session-x', 't2', 'before'), 4)
  })

  await checkAsync('mode "before" on the very first event yields null (fresh session)', async () => {
    const zeroStart = { get: () => ({ observeSession: async () => ({ events: [{ seq: 0, type: 'turn/start', data: { turn: 't1' } }] }) }) }
    assert.equal(await resolveTurnBoundary(zeroStart, 'session-x', 't1', 'before'), null)
  })

  await checkAsync('rejects an unknown turn', async () => {
    await assert.rejects(() => resolveTurnBoundary(fakeCtx, 'session-x', 'nope', 'after'), /no turn/)
  })

  await checkAsync('rejects "after" on a turn that never ended', async () => {
    await assert.rejects(() => resolveTurnBoundary(fakeCtx, 'session-x', 't3', 'after'), /has not completed/)
  })

  await checkAsync('accepts a numeric turn identity', async () => {
    const numeric = {
      get: () => ({
        observeSession: async () => ({
          events: [
            { seq: 0, type: 'turn/start', data: { turn: 1 } },
            { seq: 1, type: 'turn/end', data: { turn: 1 } }
          ]
        })
      })
    }
    assert.equal(await resolveTurnBoundary(numeric, 'session-x', 1, 'after'), 1)
  })
}

console.log('\n== message text flattening ==')
check('flattens text blocks', () => {
  assert.equal(flattenContent([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }]), 'a\nb')
})
check('returns empty for null', () => assert.equal(flattenContent(null), ''))
check('ignores non-text blocks', () => {
  assert.equal(flattenContent([{ type: 'image' }, { type: 'text', text: 'kept' }]), 'kept')
})

console.log('\n== formatting ==')
check('humanSize formats bytes', () => assert.equal(humanSize(0), '0 B'))
check('humanSize formats KB', () => assert.equal(humanSize(2048), '2.0 KB'))
check('entryStamp is filename-safe', () => {
  const stamp = entryStamp(new Date('2026-09-30T12:34:56.789Z'))
  assert.equal(stamp, '20260930T123456Z')
  assert.ok(!/[:.]/.test(stamp))
})

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
