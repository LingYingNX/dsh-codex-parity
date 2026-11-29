/**
 * dsh-codex-parity — host half.
 *
 * One feature: the Git menu. It exposes the git RPCs the header button uses —
 * state, commit, push, branch switch, branch create and init — on DSH's public
 * surfaces only.
 *
 * Deliberate invariants:
 *   1. Never parse or rewrite `session.vN.jsonl.zstd`; the session log is only
 *      read to recover the working directory a session recorded.
 *   2. Git runs as a real subprocess in that directory; nothing is mocked.
 */

import { execFile } from 'node:child_process'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'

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
const VERSION = '0.2.1'
const MAX_ID_LENGTH = 300
const MAX_REF_INPUT_LENGTH = 300
const SHA_INPUT_PATTERN = /^[0-9a-f]{4,64}$/i

//#region shared helpers

/** An id we are willing to look up, never a path segment. */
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
 * The durable header for a session id, preferring the persistence half.
 * Only `cwd` is read from it.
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

//#endregion

//#region git

const GIT_READ_TIMEOUT_MS = 15000
const GIT_MUTATION_TIMEOUT_MS = 120000
const UNTRACKED_ADD_BATCH = 200

/** Run one git command; never throws, callers read `ok`. */
function gitExec(cwd, args, env, timeout = GIT_READ_TIMEOUT_MS) {
  return new Promise((resolve) => {
    execFile('git', args, {
      cwd,
      env: env === undefined ? process.env : { ...process.env, ...env },
      windowsHide: true,
      timeout,
      maxBuffer: 8 * 1024 * 1024
    }, (error, stdout, stderr) => {
      resolve({
        ok: error === null,
        code: error === null ? null : (error.code ?? null),
        stdout: typeof stdout === 'string' ? stdout : String(stdout ?? ''),
        stderr: typeof stderr === 'string' ? stderr : String(stderr ?? '')
      })
    })
  })
}

async function gitCwd(ctx, sessionId) {
  const header = await findHeader(ctx, sessionId)
  const cwd = typeof header?.cwd === 'string' && header.cwd !== '' ? header.cwd : undefined
  if (cwd === undefined) throw new RpcError('unavailable', `session "${sessionId}" records no working directory`)
  return cwd
}

/** The session's working directory, or a coded error when it is not a repo. */
async function requireRepo(ctx, sessionId) {
  const cwd = await gitCwd(ctx, sessionId)
  if (!await inspectRepo(cwd)) throw new RpcError('not-a-repo', `"${cwd}" is not a git work tree`)
  return cwd
}

/**
 * Distinguish a plain directory from a directory that Git could not inspect at
 * all (missing, no permission, Git not installed). Only a real "not a git
 * repository" answer may drive the menu's no-repo state.
 */
async function inspectRepo(cwd) {
  const info = await stat(cwd).catch(() => null)
  if (info === null || !info.isDirectory()) {
    throw new RpcError('unavailable', `"${cwd}" does not exist or is not a directory`)
  }
  const probe = await gitExec(cwd, ['rev-parse', '--is-inside-work-tree'])
  if (probe.ok) return probe.stdout.trim() === 'true'
  if (probe.code === 'ENOENT') throw new RpcError('git-unavailable', 'Git 未安装或不在 PATH')
  if (/not a git repository/i.test(probe.stderr)) return false
  throw new RpcError('git-failed', probe.stderr.trim() || 'git rev-parse --is-inside-work-tree failed')
}

/**
 * Parse porcelain records without letting filenames with spaces, quotes, tabs
 * or newlines corrupt the path mapping.
 */
function parseStatusEntries(porcelain) {
  const entries = []
  if (porcelain.includes('\0')) {
    const parts = porcelain.split('\0')
    for (let index = 0; index < parts.length; index += 1) {
      const record = parts[index]
      if (record === '' || record.startsWith('## ')) continue
      if (record.length < 4) continue
      const status = record.slice(0, 2)
      const entry = { status, path: record.slice(3), oldPath: null }
      if (status[0] === 'R' || status[0] === 'C' || status[1] === 'R' || status[1] === 'C') {
        entry.oldPath = parts[index + 1] ?? null
        index += 1
      }
      entries.push(entry)
    }
    return entries
  }
  for (const line of porcelain.split(/\r?\n/)) {
    if (line === '' || line.startsWith('## ')) continue
    const status = line.slice(0, 2)
    let path = line.slice(3)
    let oldPath = null
    const arrow = path.lastIndexOf(' -> ')
    if (status[0] === 'R' || status[0] === 'C' || status[1] === 'R' || status[1] === 'C') {
      oldPath = arrow < 0 ? null : path.slice(0, arrow)
      path = arrow < 0 ? path : path.slice(arrow + 4)
    }
    entries.push({ status, path, oldPath })
  }
  return entries
}

/** Parse `--numstat -z` records and also accept the older newline form used by tests. */
function parseNumstatRecords(numstat) {
  const records = []
  if (numstat.includes('\0')) {
    const parts = numstat.split('\0')
    for (let index = 0; index < parts.length; index += 1) {
      const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(parts[index])
      if (match === null) continue
      const paths = []
      if (match[3] === '') {
        const oldPath = parts[index + 1]
        const newPath = parts[index + 2]
        if (oldPath === undefined || newPath === undefined) break
        index += 2
        paths.push(newPath, oldPath)
      } else {
        paths.push(match[3])
      }
      records.push({
        paths,
        stat: {
          add: match[1] === '-' ? 0 : Number(match[1]) || 0,
          del: match[2] === '-' ? 0 : Number(match[2]) || 0,
          binary: match[1] === '-' || match[2] === '-'
        }
      })
    }
    return records
  }
  for (const line of numstat.split(/\r?\n/)) {
    if (line === '') continue
    const first = line.indexOf('\t')
    const second = first < 0 ? -1 : line.indexOf('\t', first + 1)
    if (first < 0 || second < 0) continue
    let path = line.slice(second + 1)
    const arrow = path.lastIndexOf(' -> ')
    if (arrow >= 0) path = path.slice(arrow + 4)
    records.push({
      paths: [path],
      stat: {
        add: line.slice(0, first) === '-' ? 0 : Number(line.slice(0, first)) || 0,
        del: line.slice(first + 1, second) === '-' ? 0 : Number(line.slice(first + 1, second)) || 0,
        binary: line.slice(0, first) === '-' || line.slice(first + 1, second) === '-'
      }
    })
  }
  return records
}

/**
 * Fold status entries onto numstat records. Untracked additions are supplied
 * separately because `git diff` cannot see them without changing the index.
 */
function parseStatus(porcelain, numstat, untrackedStats = new Map()) {
  const counts = new Map()
  for (const record of parseNumstatRecords(numstat)) {
    for (const path of record.paths) counts.set(path, record.stat)
  }
  return parseStatusEntries(porcelain).map((entry) => {
    const stat = entry.status === '??'
      ? untrackedStats.get(entry.path) ?? { add: 0, del: 0 }
      : counts.get(entry.path) ?? (entry.oldPath === null ? undefined : counts.get(entry.oldPath)) ?? { add: 0, del: 0 }
    return { add: stat.add, del: stat.del }
  })
}

const WINDOWS_DEVICE_COMPONENT = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

/** Git rejects these paths on Windows, but status can still report them. */
function isUnindexableWindowsPath(path) {
  return process.platform === 'win32' && path.split('/').some((component) =>
    WINDOWS_DEVICE_COMPONENT.test(component.replace(/[ .]+$/, ''))
  )
}

/**
 * Count untracked paths with an isolated index. This is display-only metadata:
 * an index Git cannot write must not take down branch, status and the menu.
 */
async function collectUntrackedStats(cwd, hasHead, paths) {
  const totals = new Map(paths.map((path) => [path, { add: 0, del: 0, binary: false }]))
  const indexablePaths = paths.filter((path) => !isUnindexableWindowsPath(path))
  if (indexablePaths.length === 0) return totals
  const indexDir = await mkdtemp(join(tmpdir(), 'dsh-codex-parity-index-'))
  const env = { GIT_INDEX_FILE: join(indexDir, 'index') }
  try {
    if (hasHead) {
      const read = await gitExec(cwd, ['read-tree', 'HEAD'], env)
      if (!read.ok) return totals
    }
    const root = await gitExec(cwd, ['rev-parse', '--show-toplevel'], env)
    if (!root.ok || root.stdout.trim() === '') return totals
    // Windows caps a command line near 32K. One oversized `git add` used to
    // fail every untracked path at once, so the menu showed +0 -0 for large
    // untracked trees. Batches share the temporary index and keep going if one
    // unusual path is rejected.
    for (let start = 0; start < indexablePaths.length; start += UNTRACKED_ADD_BATCH) {
      const batch = indexablePaths.slice(start, start + UNTRACKED_ADD_BATCH)
      await gitExec(root.stdout.trim(), [
        '--literal-pathspecs',
        'add',
        '--intent-to-add',
        '--',
        ...batch
      ], env, GIT_MUTATION_TIMEOUT_MS)
    }
    const diff = await gitExec(cwd, ['diff', '--numstat', '-z', '--find-renames'], env)
    if (!diff.ok) return totals
    const originalPaths = new Map(paths.map((path) => [path.endsWith('/') ? path.slice(0, -1) : path, path]))
    for (const record of parseNumstatRecords(diff.stdout)) {
      const path = record.paths
        .map((item) => originalPaths.get(item.endsWith('/') ? item.slice(0, -1) : item))
        .find((item) => item !== undefined)
      if (path === undefined) continue
      const total = totals.get(path)
      total.add += record.stat.add
      total.del += record.stat.del
      total.binary ||= record.stat.binary
    }
    return totals
  } catch {
    return totals
  } finally {
    await rm(indexDir, { recursive: true, force: true }).catch(() => {})
  }
}

/** Fold porcelain entries and their numstat into the one summary the menu uses. */
function summarizeStatus(entries, numstat, untrackedStats) {
  const counts = new Map()
  for (const record of parseNumstatRecords(numstat)) {
    for (const path of record.paths) counts.set(path, record.stat)
  }
  const totals = { n: 0, add: 0, del: 0 }
  for (const entry of entries) {
    const stat = entry.status === '??'
      ? untrackedStats.get(entry.path)
      : counts.get(entry.path) ?? (entry.oldPath === null ? undefined : counts.get(entry.oldPath))
    const count = stat ?? { add: 0, del: 0, binary: false }
    totals.n += 1
    totals.add += count.add
    totals.del += count.del
  }
  return totals
}

function slashPath(path) {
  return path.replace(/\\/g, '/')
}

function projectState(cwd, root) {
  const base = root === null ? cwd : root
  const relativeCwd = root === null ? '' : relative(root, cwd)
  return {
    name: basename(base) || slashPath(base),
    root: root === null ? null : slashPath(root),
    cwd: slashPath(cwd),
    relativeCwd: slashPath(relativeCwd)
  }
}

/** `gitState` — the summary line and branch list the menu needs. */
async function gitState(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const cwd = await gitCwd(ctx, sessionId)
  if (!await inspectRepo(cwd)) {
    return {
      isRepo: false,
      project: projectState(cwd, null),
      branch: null,
      detachedSha: '',
      branches: [],
      blockedBranches: [],
      hasRemote: false,
      hasUpstream: false,
      ahead: 0,
      totals: { n: 0, add: 0, del: 0 }
    }
  }
  const [branchOut, symOut, shaOut, refsOut, statusOut, numstatOut, wtOut, remoteOut] = await Promise.all([
    gitExec(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']),
    // `rev-parse` cannot name a branch that has no commit yet, but the symbolic
    // ref still can: a fresh `git init` knows it is on `master`/`main` already.
    gitExec(cwd, ['symbolic-ref', '--short', 'HEAD']),
    gitExec(cwd, ['rev-parse', '--short', 'HEAD']),
    gitExec(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']),
    gitExec(cwd, ['-c', 'status.relativePaths=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all']),
    gitExec(cwd, ['diff', '--numstat', '-z', 'HEAD', '--find-renames']),
    gitExec(cwd, ['worktree', 'list', '--porcelain']),
    // Whether any remote is configured at all; the client greys out 推送 without one.
    gitExec(cwd, ['remote'])
  ])
  if (!statusOut.ok) throw new RpcError('git-failed', statusOut.stderr.trim() || 'git status failed')
  let numstat = numstatOut.stdout
  if (shaOut.ok) {
    if (!numstatOut.ok) throw new RpcError('git-failed', numstatOut.stderr.trim() || 'git diff --numstat failed')
  } else {
    const emptyTree = await gitExec(cwd, ['hash-object', '-t', 'tree', '/dev/null'])
    if (!emptyTree.ok || emptyTree.stdout.trim() === '') {
      throw new RpcError('git-failed', emptyTree.stderr.trim() || 'git hash-object failed')
    }
    const unbornDiff = await gitExec(cwd, ['diff', '--numstat', '-z', emptyTree.stdout.trim(), '--find-renames'])
    if (!unbornDiff.ok) throw new RpcError('git-failed', unbornDiff.stderr.trim() || 'git diff --numstat failed')
    numstat = unbornDiff.stdout
  }
  const worktrees = parseWorktrees(wtOut.stdout)
  const entries = parseStatusEntries(statusOut.stdout)
  const untrackedPaths = entries.filter((entry) => entry.status === '??').map((entry) => entry.path)
  const untrackedStats = await collectUntrackedStats(cwd, shaOut.ok, untrackedPaths)
  const totals = summarizeStatus(entries, numstat, untrackedStats)
  // `rev-parse` fails on a branch with no commit yet (a fresh `git init`), so fall
  // back to the symbolic ref, which still knows which branch HEAD points at.
  const unbornBranch = !branchOut.ok && symOut.ok ? symOut.stdout.trim() : ''
  const headRef = branchOut.ok ? branchOut.stdout.trim() : (unbornBranch === '' ? 'HEAD' : unbornBranch)
  const sha = shaOut.ok ? shaOut.stdout.trim() : ''
  const detached = headRef === 'HEAD'
  // Worktrees other than this checkout; their branches cannot be switched to here.
  // Compare against the repository top level: `cwd` may be a subdirectory while
  // `git worktree list` always reports the checkout root.
  const rootOut = await gitExec(cwd, ['rev-parse', '--show-toplevel'])
  if (!rootOut.ok || rootOut.stdout.trim() === '') {
    throw new RpcError('git-failed', rootOut.stderr.trim() || 'git rev-parse --show-toplevel failed')
  }
  const aheadOut = await gitExec(cwd, ['rev-list', '--count', '@{u}..HEAD'])
  const hasUpstream = aheadOut.ok
  const ahead = hasUpstream ? Number.parseInt(aheadOut.stdout.trim(), 10) || 0 : 0
  const root = rootOut.stdout.trim()
  const elsewhere = worktrees.filter((item) => item.branch !== null && resolve(item.path) !== resolve(root))
  const branches = []
  for (const name of refsOut.stdout.split('\n')) {
    const trimmed = name.trim()
    if (trimmed === '') continue
    const holder = elsewhere.find((item) => item.branch === trimmed)
    branches.push({
      name: trimmed,
      current: trimmed === headRef,
      note: holder === undefined ? undefined : `已检出在 ${basename(holder.path)}`
    })
  }
  // A branch with no commits has no ref for `for-each-ref` to list, so the
  // symbolic ref above is the only evidence it exists; show it as the current one.
  if (unbornBranch !== '') branches.push({ name: unbornBranch, current: true, note: '还没有提交' })
  return {
    isRepo: true,
    project: projectState(cwd, root),
    branch: detached ? null : headRef,
    mainBranch: worktrees.length > 0 && worktrees[0].branch !== null ? worktrees[0].branch : headRef,
    detachedSha: sha,
    branches,
    blockedBranches: elsewhere.map((item) => ({ branch: item.branch, path: item.path })),
    hasRemote: remoteOut.ok && remoteOut.stdout.trim() !== '',
    hasUpstream,
    ahead,
    totals
  }
}

/** The worktree list, reduced to the checkout path and branch it holds. */
function parseWorktrees(text) {
  const rows = []
  let current = null
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    if (line === '') {
      if (current !== null) rows.push(current)
      current = null
      continue
    }
    if (line.startsWith('worktree ')) {
      current = { path: line.slice(9), branch: null }
      continue
    }
    if (current === null) continue
    if (line.startsWith('branch refs/heads/')) current.branch = line.slice(18)
  }
  if (current !== null) rows.push(current)
  return rows
}

/** `gitInit` — turn a plain project directory into a Git repository. */
async function gitInit(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const cwd = await gitCwd(ctx, sessionId)
  if (await inspectRepo(cwd)) throw new RpcError('already-repo', '该目录已经是 Git 仓库')
  const out = await gitExec(cwd, ['init'], undefined, GIT_MUTATION_TIMEOUT_MS)
  if (!out.ok) throw new RpcError('git-failed', out.stderr.trim() || 'git init failed')
  return gitState(ctx, { sessionId })
}

function assertRefInput(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RpcError('invalid-request', `${field} must be a non-empty string`)
  }
  const ref = value.trim()
  if (ref.length > MAX_REF_INPUT_LENGTH || ref.includes('\0') || ref.startsWith('-')) {
    throw new RpcError('invalid-request', `${field} is not a valid ref`)
  }
  return ref
}

async function assertBranchName(cwd, value, field = 'branch') {
  const name = assertRefInput(value, field)
  if (name.startsWith('refs/')) throw new RpcError('invalid-request', `${field} is not a valid branch name`)
  const [literal, switchable] = await Promise.all([
    gitExec(cwd, ['check-ref-format', `refs/heads/${name}`]),
    gitExec(cwd, ['check-ref-format', '--branch', name])
  ])
  if (!literal.ok || !switchable.ok) throw new RpcError('invalid-request', `${field} is not a valid branch name`)
  return name
}

/** Resolve a local branch or commit id to one full commit id before switching. */
async function resolveBaseCommit(cwd, value) {
  const base = assertRefInput(value, 'base')
  if (base === 'HEAD') {
    const out = await gitExec(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])
    if (out.ok) return out.stdout.trim()
    throw new RpcError('invalid-request', 'base does not resolve to a commit')
  }
  const branchSyntax = await gitExec(cwd, ['check-ref-format', '--branch', base])
  if (branchSyntax.ok) {
    const out = await gitExec(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${base}^{commit}`])
    if (out.ok) return out.stdout.trim()
  }
  if (SHA_INPUT_PATTERN.test(base)) {
    const out = await gitExec(cwd, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`])
    if (out.ok) return out.stdout.trim()
  }
  throw new RpcError('invalid-request', 'base must name a local branch or commit')
}

async function gitBranchSwitch(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const cwd = await requireRepo(ctx, sessionId)
  const branch = await assertBranchName(cwd, payload?.branch)
  const localRef = await gitExec(cwd, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
  if (!localRef.ok) throw new RpcError('git-failed', `branch ${branch} does not exist`)
  const out = await gitExec(cwd, ['switch', '--no-guess', branch], undefined, GIT_MUTATION_TIMEOUT_MS)
  if (!out.ok) throw new RpcError('git-failed', out.stderr.trim() || `switch ${branch} failed`)
  return gitState(ctx, { sessionId })
}

async function gitBranchCreate(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const cwd = await requireRepo(ctx, sessionId)
  const name = await assertBranchName(cwd, payload?.name, 'name')
  const requestedBase = assertRefInput(payload?.base, 'base')
  // A repo with no commits yet has no ref for `<base>` to resolve, but creating a
  // branch off the unborn HEAD works when no base is named.
  const head = await gitExec(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'])
  const base = head.ok ? await resolveBaseCommit(cwd, requestedBase) : null
  const out = await gitExec(cwd, base === null ? ['switch', '-c', name] : ['switch', '-c', name, base], undefined, GIT_MUTATION_TIMEOUT_MS)
  if (!out.ok) throw new RpcError('git-failed', out.stderr.trim() || `create ${name} failed`)
  return gitState(ctx, { sessionId })
}

/** `gitCommit` — stage everything, then commit with a required message. */
async function gitCommit(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const message = typeof payload?.message === 'string' ? payload.message.trim() : ''
  if (message === '') throw new RpcError('invalid-request', 'message must contain non-whitespace content')
  const cwd = await requireRepo(ctx, sessionId)
  const add = await gitExec(cwd, ['add', '-A'], undefined, GIT_MUTATION_TIMEOUT_MS)
  if (!add.ok) throw new RpcError('git-failed', add.stderr.trim() || 'git add -A failed')
  const commit = await gitExec(cwd, ['commit', '-m', message], undefined, GIT_MUTATION_TIMEOUT_MS)
  if (!commit.ok) throw new RpcError('git-failed', commit.stderr.trim() || 'git commit failed')
  return gitState(ctx, { sessionId })
}

/** `gitPush` — push the current branch; refuses to guess an upstream. */
async function gitPush(ctx, payload) {
  const sessionId = assertSafeId(payload?.sessionId, 'sessionId')
  const cwd = await requireRepo(ctx, sessionId)
  const branchOut = await gitExec(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])
  const branch = branchOut.ok ? branchOut.stdout.trim() : ''
  if (branch === '' || branch === 'HEAD') {
    throw new RpcError('no-upstream', '当前分支没有 upstream；请先手动执行 git push -u <remote> <branch>')
  }
  const upstream = await gitExec(cwd, [
    'for-each-ref',
    '--format=%(upstream:remotename)%00%(upstream:remoteref)',
    `refs/heads/${branch}`
  ])
  const fields = upstream.ok ? upstream.stdout.split('\0') : []
  const remote = fields[0] ?? ''
  const remoteRef = (fields[1] ?? '').replace(/\r?\n$/, '')
  if (remote === '' || !remoteRef.startsWith('refs/heads/')) {
    throw new RpcError('no-upstream', '当前分支没有 upstream；请先手动执行 git push -u <remote> <branch>')
  }
  const out = await gitExec(cwd, [
    'push',
    '--no-follow-tags',
    '--recurse-submodules=no',
    '--',
    remote,
    `refs/heads/${branch}:${remoteRef}`
  ], undefined, GIT_MUTATION_TIMEOUT_MS)
  if (!out.ok) throw new RpcError('git-failed', out.stderr.trim() || 'git push failed')
  return { pushed: true }
}

//#endregion

export function apply(ctx) {
  const handlers = new Map([
    ['ping', ping],
    ['gitState', gitState],
    ['gitBranchSwitch', gitBranchSwitch],
    ['gitBranchCreate', gitBranchCreate],
    ['gitCommit', gitCommit],
    ['gitPush', gitPush],
    ['gitInit', gitInit]
  ])

  const methods = [...handlers.keys()]

  const failure = (code, message) => ({ ok: false, error: { code, message, details: {} } })

  const invoke = async (method, payload) => {
    const handler = handlers.get(method)
    if (handler === undefined) {
      return failure('unknown-method', `unknown method: ${method}`)
    }
    try {
      return { ok: true, value: await handler(ctx, payload) }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const code = error instanceof RpcError ? error.code : 'internal'
      if (code === 'internal') console.warn(`${LOG} ${method} failed: ${message}`)
      return failure(code, message)
    }
  }

  /**
   * Register the routes on a connection that has appeared.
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
    return Promise.resolve(release()).catch((error) => {
      console.warn(`${LOG} route dispose failed: ${String(error)}`)
    })
  }, 'dsh-codex-parity: connection routes')

  if (releaseRoutes === null) {
    console.log(`${LOG} loaded; waiting for the connection service before serving RPC`)
  }
}

/** `ping` — the client probes this to learn the host is alive. */
function ping() {
  return { ok: true, version: VERSION }
}

export const __test = {
  assertSafeId,
  parseWorktrees,
  parseStatus,
  gitState,
  VERSION
}
