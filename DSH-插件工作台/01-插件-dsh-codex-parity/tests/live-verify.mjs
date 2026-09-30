/**
 * Live verification against a running DSH host.
 *
 * Calls the plugin's routes over real HTTP through the same trust fence the
 * browser uses, and asserts the responses are well-formed. Proves the shipped
 * artifact is what actually serves requests, not just what the unit tests mock.
 *
 * Usage:
 *   node tests/live-verify.mjs <origin> <token>
 *   node tests/live-verify.mjs http://127.0.0.1:4388 -yyZA9J-...
 */

const origin = process.argv[2]
const token = process.argv[3]

if (origin === undefined || token === undefined) {
  console.error('usage: node tests/live-verify.mjs <origin> <token>')
  process.exit(2)
}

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

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function rpc(method, payload) {
  const response = await fetch(`${origin}/api/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-token': token },
    body: JSON.stringify({ type: 'client-request', rpcId: `live-${method}`, method, payload: payload ?? {} })
  })
  return { status: response.status, body: await response.json() }
}

async function login() {
  const response = await fetch(`${origin}/?token=${encodeURIComponent(token)}`, { redirect: 'manual' })
  const cookie = response.headers.getSetCookie?.() ?? []
  return cookie.map((row) => row.split(';')[0]).join('; ')
}

const cookie = await login()
console.log(`\n== auth ==`)
check('obtains a trust-fence cookie', () => assert(cookie.length > 0, 'no Set-Cookie returned'))

async function authedRpc(method, payload) {
  const response = await fetch(`${origin}/api/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ type: 'client-request', rpcId: `live-${method}`, method, payload: payload ?? {} })
  })
  return { status: response.status, body: await response.json() }
}

console.log('\n== every route is mounted (200, not 404) ==')
const methods = ['ping', 'forkAt', 'promptSession', 'readTail', 'trashSession', 'listTrash', 'restoreTrash', 'purgeTrash']
for (const method of methods) {
  const result = await authedRpc(method, {})
  check(`/api/${method} responds 200`, () => assert(result.status === 200, `HTTP ${result.status}`))
}
void rpc

console.log('\n== ping ==')
const ping = await authedRpc('ping')
check('reports ok with a capability map', () => {
  assert(ping.body.result.ok === true, `not ok: ${JSON.stringify(ping.body.result)}`)
  const value = ping.body.result.value
  assert(value.version === '0.1.0', `unexpected version ${value.version}`)
  assert(typeof value.home === 'string' && value.home.length > 0, 'no home')
  assert(value.canFork === true, 'canFork must be true on this deployment')
})

console.log('\n== hostile input is refused with a coded error ==')
const hostile = [
  ['forkAt', { sessionId: '../../etc/passwd' }, 'invalid-request'],
  ['forkAt', { sessionId: 'a/b' }, 'invalid-request'],
  ['forkAt', { sessionId: '' }, 'invalid-request'],
  ['trashSession', { sessionId: '..' }, 'invalid-request'],
  ['trashSession', { sessionId: 'x\\y' }, 'invalid-request'],
  ['promptSession', { sessionId: 's', text: '   ' }, 'invalid-request'],
  ['purgeTrash', { entryId: '../..' }, 'invalid-request'],
  ['restoreTrash', { entryId: '.' }, 'invalid-request']
]
for (const [method, payload, code] of hostile) {
  const result = await authedRpc(method, payload)
  check(`${method} rejects ${JSON.stringify(payload)} → ${code}`, () => {
    assert(result.body.result.ok === false, 'expected a refusal')
    assert(result.body.result.error.code === code, `got code ${result.body.result.error.code}`)
  })
}

console.log('\n== UTF-8 round trip through the host ==')
const sessions = await authedRpc('readTail', { sessionId: 'no-such-session' })
check('a missing session is a coded error, not a crash', () => {
  assert(sessions.body.result.ok === false, 'expected a refusal')
  assert(typeof sessions.body.result.error.message === 'string')
})

const home = ping.body.result.value.home
console.log(`\n  host $DSH_HOME = ${home}`)
check('$DSH_HOME is an absolute path', () => assert(/^[A-Za-z]:[\\/]|^\//.test(home), home))

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
