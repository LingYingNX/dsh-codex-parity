/**
 * dsh-codex-parity — host half.
 *
 * Codex-desktop parity features for DeepSeek Harness, implemented on DSH's public
 * surfaces only:
 *
 *   - forkAt      : `session/fork` at an exact event boundary (for "add to a new
 *                   conversation" and "edit then resend after branching").
 *   - trashSession: real deletion. DSH ships NO `session/delete` RPC, so this
 *                   follows the design every working DSH session-delete plugin
 *                   converged on: archive first (so the row leaves the sidebar
 *                   without the Host re-publishing it), then move the session
 *                   directory into a recoverable trash directory.
 *
 * Deliberate invariants (kept from the ecosystem's hard-won lessons):
 *   1. Never parse or rewrite `session.vN.jsonl.zstd` — all session mutation goes
 *      through RPC; this file only ever moves a directory.
 *   2. Never touch `$DSH_HOME/attachments` or `$DSH_HOME/cache`: they are shared,
 *      content-addressed, and deleting them corrupts surviving sessions.
 *   3. Refuse to touch a path that is not inside `$DSH_HOME/sessions`, and refuse
 *      ids that could traverse (`..`, separators).
 *   4. "Running" is judged by real in-flight work, never by "an Agent object is
 *      registered" — DSH keeps agents registered until process exit.
 */

import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { homedir } from 'node:os'

export const name = 'dsh-codex-parity'

/**
 * Deliberately empty.
 *
 * Putting `connection` here looks natural but is a trap: it is provided by the
 * web app layer, not by `dsh-base`. In a profile that composes base without the
 * web app the loader reports the plugin as `pending (waiting for service:
 * connection)` and `apply()` is never called — the plugin is silently inert with
 * no error anywhere. Resolving services inside `apply` and wiring the routes the
 * moment `connection` appears keeps the failure visible instead.
 */
export const inject = []

const LOG = '[dsh-codex-parity]'
const TRASH_DIRNAME = 'codex-parity-trash'
const VERSION = '0.1.0'
const SESSION_FILE_RE = /^session(?:\.v(\d+))?\.jsonl(?:\.zstd)?$/i
const MAX_ID_LENGTH = 300

//#region shared helpers

/** An id we are willing to turn into a path segment. */
function assertSafeId(value, field = 'sessionId') {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RpcError('invalid-request', `${field} must be a non-empty string`)
  }
  const id = value.trim()
  if (id.length > MAX_ID_LENGTH) throw new RpcError('invalid-request', `${field} is too long`)
  if (id === '.' || id === '..') throw new RpcError('invalid-request', `${field} is not a valid id`)
  if (id.includes('/') || id.includes('\\') || id.includes('\0')) {
    throw new RpcError('invalid-request', `${field} must not contain path separators`)
  }
  return id
}

class RpcError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'CodexParityError'
    this.code = code
  }
}

/** Reject anything that is not a plain absolute file inside `root`. */
function assertInside(root, target, what) {
  const absRoot = resolve(root)
  const absTarget = resolve(target)
  if (absTarget === absRoot) throw new RpcError('unsafe-path', `${what} resolves to the sessions root`)
  if (!absTarget.startsWith(absRoot + sep)) {
    throw new RpcError('unsafe-path', `${what} escapes the sessions root: ${absTarget}`)
  }
  return absTarget
}

/**
 * `$DSH_HOME` as implied by a concrete session-log path such as
 * `<home>/sessions/<projectKey>/<idSegment>/session.v4.jsonl.zstd`.
 * Returns null when the path does not carry a `sessions` segment.
 */
function dshHomeFromLogPath(logPath) {
  const parts = resolve(logPath).split(sep)
  const marker = parts.lastIndexOf('sessions')
  if (marker <= 0) return null
  return parts.slice(0, marker).join(sep)
}

function defaultDshHome() {
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return resolve(fromEnv.trim())
  return join(homedir(), '.dsh')
}

/**
 * The `$DSH_HOME` this deployment actually uses.
 *
 * `process.env.DSH_HOME` and `~/.dsh` are only guesses: a profile can point DSH
 * at a completely different home. Every trash operation therefore prefers the
 * home implied by a real session log, because trash written under a guessed home
 * would be invisible to the next `listTrash` call.
 */
async function resolveHome(ctx) {
  const persistence = service(ctx, 'sessionPersistence')
  if (persistence?.list !== undefined && persistence?.locate !== undefined) {
    try {
      const rows = await persistence.list()
      for (const row of rows) {
        const header = row?.header ?? row
        const location = persistence.locate(header)
        if (location?.path === undefined) continue
        const implied = dshHomeFromLogPath(location.path)
        if (implied !== null) return implied
      }
    } catch (error) {
      console.warn(`${LOG} could not infer $DSH_HOME from session logs: ${String(error)}`)
    }
  }
  return defaultDshHome()
}

function entryStamp(now = new Date()) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
}

function humanSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`
}

//#endregion

//#region services

/** Resolve a lazily-read host service, or undefined when this deployment lacks it. */
function service(ctx, key) {
  try {
    return ctx.get(key)
  } catch {
    return undefined
  }
}

/**
 * The single durable header for a session id, preferring the persistence half
 * (it sees archived rows the live registry may have dropped).
 */
async function findHeader(ctx, sessionId) {
  const persistence = service(ctx, 'sessionPersistence')
  if (persistence?.list !== undefined) {
    const rows = await persistence.list()
    const hit = rows.find((row) => (row?.id ?? row?.header?.id) === sessionId)
    if (hit !== undefined) return hit?.header ?? hit
  }
  const query = service(ctx, 'sessionQuery')
  if (query?.listSessions !== undefined) {
    const rows = await query.listSessions()
    const hit = rows.find((row) => (row?.header?.id ?? row?.id) === sessionId)
    if (hit !== undefined) return hit?.header ?? hit
  }
  return null
}

/**
 * Whether a session has real in-flight work. A registered-but-idle Agent is NOT
 * running work: DSH normalizes "no active turn" to `running === false`.
 */
function isRunning(ctx, sessionId) {
  const agents = service(ctx, 'agents') ?? service(ctx, 'agentRegistry')
  let agent
  try {
    agent = agents?.get?.(sessionId)
  } catch {
    agent = undefined
  }
  if (agent === undefined) return false
  for (const value of [agent.running, agent.isRunning, agent.session?.running, agent.state?.running]) {
    if (value === true) return true
  }
  return false
}

/** Recursive byte size, used only for the trash manifest. */
async function directorySize(target) {
  let total = 0
  let entries
  try {
    entries = await readdir(target, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    const child = join(target, entry.name)
    if (entry.isDirectory()) total += await directorySize(child)
    else {
      try {
        total += (await stat(child)).size
      } catch {
        /* a file that vanished mid-walk contributes nothing */
      }
    }
  }
  return total
}

/** The session log inside a session directory, newest format generation first. */
async function findSessionLog(sessionDir) {
  let entries
  try {
    entries = await readdir(sessionDir, { withFileTypes: true })
  } catch {
    return null
  }
  const generations = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const match = SESSION_FILE_RE.exec(entry.name)
    if (match === null) continue
    generations.push({ name: entry.name, version: match[1] === undefined ? 0 : Number(match[1]) })
  }
  if (generations.length === 0) return null
  generations.sort((left, right) => right.version - left.version)
  return join(sessionDir, generations[0].name)
}

//#endregion

//#region handlers

/**
 * Resolve an inclusive fork boundary from a Turn identity.
 *
 * The client reads the Turn identity straight off the rendered message row
 * (`data-chat-turn`), which is the same value the log stores in
 * `turn/start`/`turn/end` event data. Resolving here means the client never has
 * to guess an event sequence number.
 *
 *   mode "after"  → the Turn's own `turn/end` seq (history through this message)
 *   mode "before" → the seq immediately before the Turn's `turn/start`
 *
 * Returns null when the requested cut would be "from the very beginning", which
 * the caller serves by creating a fresh Session instead of forking.
 */
async function resolveTurnBoundary(ctx, sessionId, turn, mode) {
  const query = service(ctx, 'sessionQuery')
  if (query?.observeSession === undefined) {
    throw new RpcError('unavailable', 'sessionQuery.observeSession is unavailable for turn resolution')
  }
  const observed = await query.observeSession(sessionId)
  const events = observed?.events
  if (!Array.isArray(events)) throw new RpcError('not-found', `cannot read events for session "${sessionId}"`)

  const wanted = String(turn)
  let startSeq = -1
  let endSeq = -1
  for (const event of events) {
    if (event?.type !== 'turn/start' && event?.type !== 'turn/end') continue
    if (String(event?.data?.turn) !== wanted) continue
    if (event.type === 'turn/start' && startSeq < 0) startSeq = event.seq
    if (event.type === 'turn/end') endSeq = event.seq
  }
  if (startSeq < 0) {
    throw new RpcError('turn-not-found', `session "${sessionId}" has no turn "${wanted}" in its log`)
  }
  if (mode === 'before') return startSeq === 0 ? null : startSeq - 1
  if (endSeq < 0) {
    throw new RpcError('turn-open', `turn "${wanted}" has not completed yet; wait for it to finish before branching`)
  }
  return endSeq
}

/**
 * `forkAt` — create a child Session from an exact inclusive event boundary.
 * Accepts either an explicit `atSeq` or a `turn` + `mode` pair.
 */
async function forkAt(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const controller = service(ctx, 'sessionController')
  if (controller?.fork === undefined) {
    throw new RpcError('unavailable', 'this deployment exposes no session controller')
  }

  let atSeq = payload?.atSeq
  if (atSeq !== undefined && atSeq !== null && !Number.isSafeInteger(atSeq)) {
    throw new RpcError('invalid-request', 'atSeq must be a non-negative safe integer')
  }
  if ((atSeq === undefined || atSeq === null) && payload?.turn !== undefined && payload?.turn !== null) {
    const mode = payload?.mode === 'before' ? 'before' : 'after'
    atSeq = await resolveTurnBoundary(ctx, sessionId, payload.turn, mode)
  }

  const title = typeof payload?.title === 'string' ? payload.title.trim() : ''
  let childId

  if (atSeq === undefined || atSeq === null) {
    // "Cut before the first turn" has no prefix to inherit: a fresh Session with
    // the source's working directory is the honest equivalent.
    if (controller.create === undefined) {
      throw new RpcError('unavailable', 'cannot start a fresh session: sessionController.create is unavailable')
    }
    const header = await findHeader(ctx, sessionId)
    const cwd = typeof header?.cwd === 'string' && header.cwd !== '' ? header.cwd : undefined
    const created = await controller.create(cwd === undefined ? {} : { cwd })
    childId = created?.sessionId ?? created?.value?.sessionId
    if (typeof childId !== 'string' || childId === '') {
      throw new RpcError('fork-failed', `create returned no session id: ${JSON.stringify(created)}`)
    }
    if (title !== '' && controller.rename !== undefined) {
      try {
        await controller.rename({ sessionId: childId, title: title.slice(0, 120) })
      } catch (error) {
        console.warn(`${LOG} create succeeded but rename failed: ${String(error)}`)
      }
    }
    return { sessionId: childId, parentSessionId: null, atSeq: null, mode: 'fresh' }
  }

  const result = await controller.fork({ sessionId, atSeq })
  childId = result?.sessionId ?? result?.value?.sessionId
  if (typeof childId !== 'string' || childId === '') {
    throw new RpcError('fork-failed', `fork returned no child session id: ${JSON.stringify(result)}`)
  }
  if (title !== '' && controller.rename !== undefined) {
    try {
      await controller.rename({ sessionId: childId, title: title.slice(0, 120) })
    } catch (error) {
      console.warn(`${LOG} fork succeeded but rename failed: ${String(error)}`)
    }
  }
  return { sessionId: childId, parentSessionId: sessionId, atSeq, mode: 'fork' }
}

/**
 * `promptSession` — admit one user turn into an existing session.
 * Used by "edit then resend": the edited text is submitted to the freshly forked
 * child rather than ever rewriting the parent's log.
 */
async function promptSession(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const text = typeof payload?.text === 'string' ? payload.text : ''
  if (text.trim() === '') throw new RpcError('invalid-request', 'text must contain non-whitespace content')
  const controller = service(ctx, 'sessionController')
  if (controller?.prompt === undefined) {
    throw new RpcError('unavailable', 'this deployment exposes no session controller prompt')
  }
  const requestId = typeof payload?.requestId === 'string' && payload.requestId.trim() !== ''
    ? payload.requestId.trim()
    : `codex-parity-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const content = [{ type: 'text', text }]
  await controller.prompt({
    requestId,
    sessionId,
    mode: 'queue',
    content
  })
  return { sessionId, requestId, accepted: true }
}

/** Best-effort plain text out of a message's content blocks. */
function flattenContent(content) {
  if (content === null || content === undefined) return ''
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    if (typeof block.text === 'string') parts.push(block.text)
    else if (Array.isArray(block.blocks)) parts.push(flattenContent(block.blocks))
  }
  return parts.join('\n')
}

/**
 * `readTail` — recent conversation turns of one session, oldest first.
 * Powers the sidebar Q&A panel, which reads through RPC rather than embedding a
 * second native conversation renderer.
 */
async function readTail(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const limit = Number.isSafeInteger(payload?.limit) && payload.limit > 0 ? Math.min(payload.limit, 100) : 30
  const query = service(ctx, 'sessionQuery')
  if (query?.readSession === undefined) {
    throw new RpcError('unavailable', 'sessionQuery.readSession is unavailable')
  }
  const observed = await query.readSession(sessionId)
  const events = observed?.events
  if (!Array.isArray(events)) throw new RpcError('not-found', `cannot read session "${sessionId}"`)

  const turns = []
  for (const event of events) {
    if (event?.type !== 'user/message' && event?.type !== 'assistant/message') continue
    const role = event.type === 'user/message' ? 'user' : 'assistant'
    const text = flattenContent(event?.data?.content ?? event?.data?.blocks)
    if (text.trim() === '') continue
    turns.push({ seq: event.seq, role, text: text.length > 8000 ? `${text.slice(0, 8000)}…` : text })
  }
  return {
    sessionId,
    running: isRunning(ctx, sessionId),
    turns: turns.slice(-limit)
  }
}

/** `trashSession` — archive then move the session directory into the trash. */
async function trashSession(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const force = payload?.force === true
  const persistence = service(ctx, 'sessionPersistence')
  const registry = service(ctx, 'workspaceRegistry')

  const header = await findHeader(ctx, sessionId)
  let logPath = null
  let locationPath = null
  if (persistence?.locate !== undefined && header !== null) {
    try {
      const location = persistence.locate(header)
      if (location?.kind === 'jsonl' && typeof location.path === 'string' && isAbsolute(location.path)) {
        locationPath = location.path
      }
    } catch (error) {
      console.warn(`${LOG} locate() failed for ${sessionId}: ${String(error)}`)
    }
  }

  if (locationPath === null) {
    // No resolvable artifact: the session never persisted (blank session) or was
    // already removed. Report it so the caller can refresh instead of erroring.
    if (header === null) return { status: 'gone', sessionId }
    throw new RpcError('no-artifact', `session "${sessionId}" has no persisted JSONL log to remove`)
  }

  const sessionDir = dirname(locationPath)
  logPath = await findSessionLog(sessionDir)
  if (logPath === null) {
    const candidates = await readdir(sessionDir).catch(() => [])
    if (candidates.length === 0) return { status: 'gone', sessionId }
    throw new RpcError('no-artifact', `no session log found in ${sessionDir}`)
  }

  const home = dshHomeFromLogPath(locationPath) ?? defaultDshHome()
  const sessionsRoot = join(home, 'sessions')
  assertInside(sessionsRoot, sessionDir, 'session directory')

  // The directory must belong to this id, not merely sit under the sessions root.
  const idToken = sessionId.replace(/^.*?(session-[0-9a-f-]+)$/i, '$1')
  const leaf = basename(sessionDir)
  if (leaf !== sessionId && leaf !== idToken && !leaf.includes(idToken)) {
    throw new RpcError('unsafe-path', `session directory "${leaf}" does not match id "${sessionId}"`)
  }

  const running = isRunning(ctx, sessionId)
  if (running && !force) {
    return { status: 'running', sessionId, needsConfirmation: true }
  }

  // 1. Archive FIRST. This is what removes the row from the sidebar with the Host
  //    agreeing, and it stops running work when asked. Doing it after the move
  //    leaves the client store holding a resurrectable ghost row.
  if (registry?.archiveSession !== undefined) {
    try {
      await registry.archiveSession(sessionId, running ? { stopActivity: true } : {})
    } catch (error) {
      if (running && !force) throw error
      console.warn(`${LOG} archive before trash failed (continuing): ${String(error)}`)
    }
  }

  // 2. Move the directory aside. rename() is atomic within a volume and never
  //    rewrites session bytes.
  const trashRoot = join(home, TRASH_DIRNAME)
  const entryId = `${entryStamp()}-${basename(sessionDir)}`
  const entryDir = join(trashRoot, entryId)
  const dataDir = join(entryDir, 'data')
  const sizeBytes = await directorySize(sessionDir)
  await mkdir(trashRoot, { recursive: true })
  await mkdir(entryDir, { recursive: true })
  try {
    await rename(sessionDir, dataDir)
  } catch (error) {
    if (error?.code === 'EXDEV') {
      throw new RpcError('cross-device', `cannot move ${sessionDir} into ${trashRoot}: different volumes`)
    }
    throw error
  }

  // 3. Manifest + audit line. Both are best-effort: the data move already happened
  //    and a missing manifest must not turn a success into a failure.
  const manifest = {
    entryId,
    sessionId,
    title: typeof header?.title === 'string' ? header.title : '',
    cwd: typeof header?.cwd === 'string' ? header.cwd : '',
    createdAt: typeof header?.createdAt === 'number' ? header.createdAt : null,
    parentSession: header?.parentSession ?? null,
    trashedAt: Date.now(),
    sizeBytes,
    originalPath: sessionDir,
    logFile: basename(logPath)
  }
  try {
    await writeFile(join(entryDir, 'meta.json'), JSON.stringify(manifest, null, 2), 'utf8')
    await writeFile(
      join(trashRoot, 'audit.log'),
      `${JSON.stringify({ at: manifest.trashedAt, action: 'trash', ...manifest })}\n`,
      { encoding: 'utf8', flag: 'a' }
    )
  } catch (error) {
    console.warn(`${LOG} trash manifest write failed: ${String(error)}`)
  }

  // 4. Drop the now-empty project folder when nothing else lives there.
  try {
    const projectDir = dirname(sessionDir)
    const rest = await readdir(projectDir)
    if (rest.length === 0) await rm(projectDir, { recursive: true, force: true })
  } catch {
    /* not empty, or not removable: fine */
  }

  return {
    status: 'trashed',
    sessionId,
    entryId,
    sizeBytes,
    sizeText: humanSize(sizeBytes),
    trashRoot
  }
}

/** `listTrash` — manifests of every recoverable entry, newest first. */
async function listTrash(ctx, payload) {
  const home = typeof payload?.home === 'string' && payload.home.trim() !== ''
    ? resolve(payload.home.trim())
    : await resolveHome(ctx)
  const trashRoot = join(home, TRASH_DIRNAME)
  let entries
  try {
    entries = await readdir(trashRoot, { withFileTypes: true })
  } catch {
    return { trashRoot, entries: [] }
  }
  const out = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    try {
      const raw = await readFile(join(trashRoot, entry.name, 'meta.json'), 'utf8')
      const meta = JSON.parse(raw)
      out.push({
        entryId: entry.name,
        sessionId: typeof meta.sessionId === 'string' ? meta.sessionId : '',
        title: typeof meta.title === 'string' ? meta.title : '',
        cwd: typeof meta.cwd === 'string' ? meta.cwd : '',
        trashedAt: typeof meta.trashedAt === 'number' ? meta.trashedAt : 0,
        sizeBytes: typeof meta.sizeBytes === 'number' ? meta.sizeBytes : 0,
        sizeText: humanSize(meta.sizeBytes)
      })
    } catch {
      out.push({ entryId: entry.name, sessionId: '', title: '', cwd: '', trashedAt: 0, sizeBytes: 0, sizeText: '' })
    }
  }
  out.sort((left, right) => right.trashedAt - left.trashedAt)
  return { trashRoot, entries: out }
}

/** `restoreTrash` — move an entry back to its original session directory. */
async function restoreTrash(ctx, payload) {
  const entryId = assertSafeId(payload?.entryId, 'entryId')
  const home = typeof payload?.home === 'string' && payload.home.trim() !== ''
    ? resolve(payload.home.trim())
    : await resolveHome(ctx)
  const trashRoot = join(home, TRASH_DIRNAME)
  const entryDir = join(trashRoot, entryId)
  const meta = JSON.parse(await readFile(join(entryDir, 'meta.json'), 'utf8'))
  const originalPath = meta.originalPath
  if (typeof originalPath !== 'string' || !isAbsolute(originalPath)) {
    throw new RpcError('invalid-manifest', 'trash entry has no absolute originalPath')
  }
  const sessionsRoot = join(home, 'sessions')
  assertInside(sessionsRoot, originalPath, 'restore target')
  const dataDir = join(entryDir, 'data')
  try {
    await lstat(dataDir)
  } catch {
    throw new RpcError('missing-data', 'this trash entry has no data directory')
  }
  await mkdir(dirname(originalPath), { recursive: true })
  await rename(dataDir, originalPath)

  // Un-archive so the row is visible again. Best-effort: the bytes are already back.
  const registry = service(ctx, 'workspaceRegistry')
  if (registry?.unarchiveSession !== undefined && typeof meta.sessionId === 'string' && meta.sessionId !== '') {
    try {
      await registry.unarchiveSession(meta.sessionId)
    } catch (error) {
      console.warn(`${LOG} unarchive after restore failed: ${String(error)}`)
    }
  }
  await rm(entryDir, { recursive: true, force: true })
  await writeFile(
    join(trashRoot, 'audit.log'),
    `${JSON.stringify({ at: Date.now(), action: 'restore', entryId, sessionId: meta.sessionId })}\n`,
    { encoding: 'utf8', flag: 'a' }
  )
  return { status: 'restored', sessionId: meta.sessionId ?? '', originalPath }
}

/** `purgeTrash` — permanently drop one entry, or every entry. */
async function purgeTrash(ctx, payload) {
  const home = typeof payload?.home === 'string' && payload.home.trim() !== ''
    ? resolve(payload.home.trim())
    : await resolveHome(ctx)
  const trashRoot = join(home, TRASH_DIRNAME)
  if (payload?.entryId === undefined || payload?.entryId === null || payload?.entryId === '') {
    await rm(trashRoot, { recursive: true, force: true })
    return { status: 'purged-all' }
  }
  const entryId = assertSafeId(payload.entryId, 'entryId')
  await rm(join(trashRoot, entryId), { recursive: true, force: true })
  await writeFile(
    join(trashRoot, 'audit.log'),
    `${JSON.stringify({ at: Date.now(), action: 'purge', entryId })}\n`,
    { encoding: 'utf8', flag: 'a' }
  )
  return { status: 'purged', entryId }
}

/** `ping` — capability probe for the client half. */
async function ping(ctx) {
  const persistence = service(ctx, 'sessionPersistence')
  const controller = service(ctx, 'sessionController')
  const registry = service(ctx, 'workspaceRegistry')
  let home = defaultDshHome()
  if (persistence?.list !== undefined) {
    try {
      const rows = await persistence.list()
      for (const row of rows) {
        const header = row?.header ?? row
        const location = persistence.locate?.(header)
        if (location?.path !== undefined) {
          const implied = dshHomeFromLogPath(location.path)
          if (implied !== null) {
            home = implied
            break
          }
        }
      }
    } catch {
      /* fall back to the default home */
    }
  }
  return {
    version: VERSION,
    home,
    trashRoot: join(home, TRASH_DIRNAME),
    canFork: controller?.fork !== undefined,
    canPrompt: controller?.prompt !== undefined,
    canTrash: persistence?.locate !== undefined,
    canArchive: registry?.archiveSession !== undefined
  }
}

//#endregion

export function apply(ctx) {
  const handlers = new Map([
    ['ping', ping],
    ['forkAt', forkAt],
    ['promptSession', promptSession],
    ['readTail', readTail],
    ['trashSession', trashSession],
    ['listTrash', listTrash],
    ['restoreTrash', restoreTrash],
    ['purgeTrash', purgeTrash]
  ])

  const methods = [...handlers.keys()]

  const invoke = async (method, payload) => {
    const handler = handlers.get(method)
    if (handler === undefined) {
      return { ok: false, error: { code: 'unknown-method', message: `unknown method: ${method}` } }
    }
    try {
      return { ok: true, value: await handler(ctx, payload) }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const code = error instanceof RpcError ? error.code : 'internal'
      if (code === 'internal') console.warn(`${LOG} ${method} failed: ${message}`)
      return { ok: false, error: { code, message } }
    }
  }

  /**
   * Register the six routes on a connection that has appeared.
   *
   * DSH 0.2 exposes one shared `/api` interceptor already owned by Remote, so
   * exact Fetch routes compose with it and keep Connection's auth/trust fence.
   * DSH 0.1 has no `fetch`, and falls back to its dedicated logical channel.
   */
  function wire(connection) {
    if (connection === undefined || connection === null) return undefined
    if (connection.fetch?.register === undefined && connection.rpc?.handle === undefined) return undefined

    if (connection.fetch?.register === undefined) {
      const dispose = connection.rpc.handle('/codex-parity', async (method, payload) => {
        const result = await invoke(method, payload)
        return result.ok ? result.value : { __error: result.error }
      })
      return async () => {
        await dispose()
      }
    }

    const disposers = methods.map((method) => connection.fetch.register({
      path: `/api/${method}`,
      methods: ['POST'],
      requestBody: 'buffered',
      async fetch(request) {
        let envelope
        try {
          envelope = await request.json()
        } catch {
          return new Response('body is not JSON', { status: 400 })
        }
        if (envelope?.type !== 'client-request' || typeof envelope.rpcId !== 'string' || envelope.method !== method) {
          return new Response('invalid client-request', { status: 400 })
        }
        const result = await invoke(method, envelope.payload)
        return Response.json({ type: 'server-response', rpcId: envelope.rpcId, result })
      }
    }))
    return async () => {
      await Promise.all(disposers.map((fn) => fn()))
    }
  }

  let releaseRoutes = null
  let reported = false

  const ensureRoutes = () => {
    if (releaseRoutes !== null) return
    const connection = service(ctx, 'connection')
    const release = wire(connection)
    if (release === undefined) {
      if (!reported) {
        reported = true
        console.warn(`${LOG} waiting for the connection service; routes are not registered yet`)
      }
      return
    }
    releaseRoutes = release
    reported = false
    console.log(`${LOG} host ready (v${VERSION}) with ${methods.length} methods: ${methods.join(', ')}`)
  }

  // A service can appear after this plugin loads (the desktop/web shell brings up
  // `connection` later), so react to injection instead of only sampling once.
  ctx.inject?.(['connection'], () => {
    ensureRoutes()
  })
  ensureRoutes()

  ctx.effect(() => () => {
    const release = releaseRoutes
    releaseRoutes = null
    if (release === null) return undefined
    // Returned so a caller awaiting the disposer also awaits route release; a
    // Cordis teardown may ignore it, which is why the failure stays contained.
    return Promise.resolve(release()).catch((error) => {
      console.warn(`${LOG} route dispose failed: ${String(error)}`)
    })
  }, 'dsh-codex-parity: connection routes')

  if (releaseRoutes === null) {
    console.log(`${LOG} loaded; waiting for the connection service before serving RPC`)
  }
}

export const __test = {
  assertSafeId,
  assertInside,
  dshHomeFromLogPath,
  directorySize,
  findSessionLog,
  entryStamp,
  humanSize,
  flattenContent,
  forkAt,
  resolveTurnBoundary,
  readTail,
  SESSION_FILE_RE,
  VERSION
}
