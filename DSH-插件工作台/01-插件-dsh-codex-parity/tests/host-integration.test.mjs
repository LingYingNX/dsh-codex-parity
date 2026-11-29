/**
 * Host integration test.
 *
 * Drives the host half the way the DSH Cordis host runner does: import the
 * module, build a context exposing the real service names, call `apply()`, then
 * push real HTTP-shaped envelopes through the fetch routes it registered. The
 * Git feature runs against real repositories on disk.
 *
 * Run: node tests/host-integration.test.mjs
 */

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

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
function makeCtx({ sessions = [], withConnection = true } = {}) {
  const routes = new Map()
  const effects = []
  const services = {}
  let reinject

  services.sessionQuery = {
    listSessions: async () => sessions.map((row) => ({ header: row }))
  }
  services.sessionPersistence = {
    list: async () => sessions.map((row) => row)
  }

  if (withConnection) {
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
  }

  const ctx = {
    get(name) {
      return services[name]
    },
    effect(fn) {
      effects.push(fn)
    },
    inject(names, callback) {
      callback()
      reinject = callback
      return () => {}
    },
    fireInject() {
      if (reinject !== undefined) reinject()
    },
    provideConnection() {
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
    }
  }

  return { ctx, routes, effects, services }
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

/** A synthetic session whose recorded cwd is what the Git handlers use. */
async function makeSession(id, cwd) {
  return { id, title: `标题 ${id}`, cwd, createdAt: 1_700_000_000_000 }
}

async function gitRefOrNull(gitDir, ref) {
  try {
    return (await run('git', [`--git-dir=${gitDir}`, 'rev-parse', '--verify', ref])).stdout.trim()
  } catch {
    return null
  }
}

const sandbox = await mkdtemp(join(tmpdir(), 'codex-parity-int-'))
try {
  const repo = join(sandbox, 'git-repo')
  const gitSession = await makeSession('session-git-1', repo)
  const harness = makeCtx({ sessions: [gitSession] })
  host.apply(harness.ctx)

  console.log('\n== route registration ==')
  const expectedMethods = [
    'ping',
    'gitState',
    'gitBranchSwitch',
    'gitBranchCreate',
    'gitCommit',
    'gitPush',
    'gitInit'
  ]
  await check('registers only the Git routes under /api', async () => {
    for (const method of expectedMethods) {
      assert.ok(harness.routes.has(`/api/${method}`), `missing route /api/${method}`)
    }
    assert.equal(harness.routes.size, expectedMethods.length, 'no non-Git route should be registered')
  })
  await check('registers a teardown effect that disposes the routes', async () => {
    const disposable = makeCtx({ sessions: [gitSession] })
    host.apply(disposable.ctx)
    assert.equal(disposable.effects.length, 1)
    assert.equal(disposable.routes.size, expectedMethods.length)
    const dispose = disposable.effects[0]()
    await dispose()
    assert.equal(disposable.routes.size, 0)
  })

  console.log('\n== envelope validation ==')
  await check('rejects a non-client-request envelope with 400', async () => {
    const route = harness.routes.get('/api/ping')
    const response = await route.fetch({ json: async () => ({ type: 'other' }), signal: undefined })
    assert.equal(response.status, 400)
  })
  await check('rejects a non-JSON body with 400', async () => {
    const route = harness.routes.get('/api/ping')
    const response = await route.fetch({ json: async () => { throw new Error('bad json') }, signal: undefined })
    assert.equal(response.status, 400)
  })

  console.log('\n== ping ==')
  await check('reports the plugin version', async () => {
    const result = await callRoute(harness.routes, 'ping', {})
    assert.equal(result.ok, true)
    assert.equal(result.value.version, '0.2.0')
  })

  console.log('\n== git feature (real repo) ==')
  await run('git', ['init', '--initial-branch=main', repo])
  await run('git', ['-C', repo, 'config', 'user.email', 'test@example.com'])
  await run('git', ['-C', repo, 'config', 'user.name', 'Test'])
  await writeFile(join(repo, 'file.txt'), 'hello\n', 'utf8')
  await run('git', ['-C', repo, 'add', '-A'])
  await run('git', ['-C', repo, 'commit', '-m', 'init'])

  await check('reports the branch and a clean work tree', async () => {
    const result = await callRoute(harness.routes, 'gitState', { sessionId: 'session-git-1' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.equal(result.value.isRepo, true)
    assert.equal(result.value.branch, 'main')
    assert.equal(result.value.totals.n, 0)
    assert.equal(result.value.hasRemote, false)
    assert.equal(result.value.hasUpstream, false)
    assert.equal(result.value.ahead, 0)
    assert.equal(result.value.detailVersion, 1)
    assert.equal(typeof result.value.generatedAt, 'number')
    assert.equal(result.value.project.name, basename(repo))
    assert.equal(result.value.project.root, repo.replace(/\\/g, '/'))
    assert.equal(result.value.project.cwd, repo.replace(/\\/g, '/'))
    assert.equal(result.value.project.relativeCwd, '')
    assert.deepEqual(result.value.files, [])
    assert.equal(result.value.detail.filesIncluded, true)
    assert.equal(result.value.detail.totalFiles, 0)
  })
  await check('rejects an empty commit message', async () => {
    const result = await callRoute(harness.routes, 'gitCommit', { sessionId: 'session-git-1', message: '   ' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'invalid-request')
  })
  await check('commits every dirty file and refreshes state', async () => {
    await writeFile(join(repo, 'file.txt'), 'hello world\n', 'utf8')
    await writeFile(join(repo, 'added 中文.txt'), 'new one\nnew two\n', 'utf8')
    await run('git', ['-C', repo, 'add', '--', 'added 中文.txt'])
    const before = await callRoute(harness.routes, 'gitState', { sessionId: 'session-git-1' })
    assert.equal(before.ok, true, before.ok ? '' : before.error.message)
    assert.deepEqual(before.value.totals, { n: 2, add: 3, del: 1 })
    assert.deepEqual(before.value.counts, { total: 2, staged: 1, unstaged: 1 })
    const modified = before.value.files.find((file) => file.path === 'file.txt')
    assert.deepEqual(modified, {
      path: 'file.txt',
      oldPath: null,
      status: 'modified',
      code: ' M',
      index: ' ',
      worktree: 'M',
      staged: false,
      unstaged: true,
      add: 1,
      del: 1,
      binary: false
    })
    const added = before.value.files.find((file) => file.path === 'added 中文.txt')
    assert.equal(added.status, 'added')
    assert.equal(added.code, 'A ')
    assert.equal(added.staged, true)
    assert.equal(added.unstaged, false)
    assert.equal(added.add, 2)
    assert.equal(added.del, 0)
    assert.equal(added.binary, false)
    const result = await callRoute(harness.routes, 'gitCommit', { sessionId: 'session-git-1', message: 'update' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.equal(result.value.totals.n, 0)
  })
  await check('refuses to push without an upstream', async () => {
    const result = await callRoute(harness.routes, 'gitPush', { sessionId: 'session-git-1' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'no-upstream')
  })
  await check('lists local branches only, with slashed names included', async () => {
    await run('git', ['-C', repo, 'remote', 'add', 'origin', 'https://example.invalid/x.git'])
    await run('git', ['-C', repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD'])
    await run('git', ['-C', repo, 'branch', 'topic/login'])
    const result = await callRoute(harness.routes, 'gitState', { sessionId: 'session-git-1' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.equal(result.value.hasRemote, true, 'adding a remote has to show up as hasRemote')
    assert.equal(result.value.hasUpstream, false, 'a remote alone is not an upstream')
    assert.equal(result.value.ahead, 0)
    const names = result.value.branches.map((item) => item.name)
    assert.ok(names.includes('topic/login'), `slashed local branch must be listed, got ${names.join(', ')}`)
    assert.ok(!names.some((name) => name.startsWith('origin/')), `remote aliases must be hidden, got ${names.join(', ')}`)
    assert.ok(!('remote' in result.value.branches[0]), 'a branch carries no remote flag any more')
  })
  await check('switches branches', async () => {
    const result = await callRoute(harness.routes, 'gitBranchSwitch', { sessionId: 'session-git-1', branch: 'topic/login' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.equal(result.value.branch, 'topic/login')
  })
  await check('creates and checks out a branch', async () => {
    const result = await callRoute(harness.routes, 'gitBranchCreate', { sessionId: 'session-git-1', name: 'next', base: 'main' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.equal(result.value.branch, 'next')
  })
  await check('does not interpret a missing branch as a dirty same-named path', async () => {
    await writeFile(join(repo, 'guard'), 'indexed\n', 'utf8')
    await run('git', ['-C', repo, 'add', '-A'])
    await run('git', ['-C', repo, 'commit', '-m', 'add guard path'])
    await writeFile(join(repo, 'guard'), 'uncommitted\n', 'utf8')
    const result = await callRoute(harness.routes, 'gitBranchSwitch', { sessionId: 'session-git-1', branch: 'guard' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'git-failed')
    assert.equal(await readFile(join(repo, 'guard'), 'utf8'), 'uncommitted\n')
    const content = (await run('git', ['-C', repo, 'diff', '--', 'guard'])).stdout
    assert.match(content, /\+uncommitted/)
    await run('git', ['-C', repo, 'checkout', '--', 'guard'])
  })
  await check('accepts Unicode branch names as both new branches and bases', async () => {
    const created = await callRoute(harness.routes, 'gitBranchCreate', {
      sessionId: 'session-git-1',
      name: '功能/登录',
      base: 'main'
    })
    assert.equal(created.ok, true, created.ok ? '' : created.error.message)
    assert.equal(created.value.branch, '功能/登录')
    const nested = await callRoute(harness.routes, 'gitBranchCreate', {
      sessionId: 'session-git-1',
      name: '功能/标题',
      base: '功能/登录'
    })
    assert.equal(nested.ok, true, nested.ok ? '' : nested.error.message)
    assert.equal(nested.value.branch, '功能/标题')
    assert.ok(nested.value.branches.some((item) => item.name === '功能/登录'))
  })
  await check('accepts full and short commit ids as branch bases', async () => {
    await run('git', ['-C', repo, 'checkout', '--detach'])
    const fullSha = (await run('git', ['-C', repo, 'rev-parse', 'HEAD'])).stdout.trim()
    const shortSha = (await run('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'])).stdout.trim()
    const fromFull = await callRoute(harness.routes, 'gitBranchCreate', {
      sessionId: 'session-git-1',
      name: 'detached/full',
      base: fullSha
    })
    assert.equal(fromFull.ok, true, fromFull.ok ? '' : fromFull.error.message)
    assert.equal(fromFull.value.detachedSha, fullSha.slice(0, fromFull.value.detachedSha.length))
    const fromShort = await callRoute(harness.routes, 'gitBranchCreate', {
      sessionId: 'session-git-1',
      name: 'detached/short',
      base: shortSha
    })
    assert.equal(fromShort.ok, true, fromShort.ok ? '' : fromShort.error.message)
    assert.equal(fromShort.value.detachedSha, fullSha.slice(0, fromShort.value.detachedSha.length))
    const injected = await callRoute(harness.routes, 'gitBranchCreate', {
      sessionId: 'session-git-1',
      name: 'invalid/base',
      base: '--help'
    })
    assert.equal(injected.ok, false)
    assert.equal(injected.error.code, 'invalid-request')
  })
  await check('rejects an invalid branch name', async () => {
    const result = await callRoute(harness.routes, 'gitBranchCreate', { sessionId: 'session-git-1', name: 'bad..name', base: 'main' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'invalid-request')
  })
  await check('rejects reflog syntax instead of resolving another branch', async () => {
    const result = await callRoute(harness.routes, 'gitBranchCreate', {
      sessionId: 'session-git-1',
      name: '@{-1}',
      base: 'main'
    })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'invalid-request')
  })
  await check('does not mark the current checkout as blocked when cwd is a subdirectory', async () => {
    const sub = join(repo, 'nested')
    await mkdir(sub, { recursive: true })
    await writeFile(join(sub, 'inside.txt'), 'x\n', 'utf8')
    await run('git', ['-C', repo, 'add', '-A'])
    await run('git', ['-C', repo, 'commit', '-m', 'nested'])
    const subSession = await makeSession('session-git-sub', sub)
    const subHarness = makeCtx({ sessions: [subSession] })
    host.apply(subHarness.ctx)
    const result = await callRoute(subHarness.routes, 'gitState', { sessionId: 'session-git-sub' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    const currentBranch = result.value.branch
    assert.ok(
      !result.value.blockedBranches.some((item) => item.branch === currentBranch),
      `the branch this checkout holds must not be blocked, got ${JSON.stringify(result.value.blockedBranches)}`
    )
    assert.ok(
      result.value.branches.some((item) => item.name === currentBranch && item.note === undefined),
      'the current branch must carry no "checked out elsewhere" note'
    )
    const switched = await callRoute(subHarness.routes, 'gitBranchSwitch', {
      sessionId: 'session-git-sub',
      branch: currentBranch
    })
    assert.equal(switched.ok, true, switched.ok ? '' : switched.error.message)
    assert.equal(switched.value.branch, currentBranch)
  })

  console.log('\n== status accounting ==')
  const statsRepo = join(sandbox, 'stats-repo')
  await run('git', ['init', '--initial-branch=main', statsRepo])
  await run('git', ['-C', statsRepo, 'config', 'user.email', 'test@example.com'])
  await run('git', ['-C', statsRepo, 'config', 'user.name', 'Test'])
  const originalLines = Array.from({ length: 10 }, (_, index) => `line ${index}\n`).join('')
  await writeFile(join(statsRepo, '重命名 前.txt'), originalLines, 'utf8')
  await run('git', ['-C', statsRepo, 'add', '-A'])
  await run('git', ['-C', statsRepo, 'commit', '-m', 'rename source'])
  const statsHarness = makeCtx({ sessions: [await makeSession('session-stats', statsRepo)] })
  host.apply(statsHarness.ctx)
  await check('maps a modified staged rename to its new path and exact line counts', async () => {
    await run('git', ['-C', statsRepo, 'mv', '重命名 前.txt', '重命名 后.txt'])
    await writeFile(join(statsRepo, '重命名 后.txt'), `${originalLines}line 10\n`, 'utf8')
    await run('git', ['-C', statsRepo, 'add', '-A'])
    const result = await callRoute(statsHarness.routes, 'gitState', { sessionId: 'session-stats' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.deepEqual(result.value.totals, { n: 1, add: 1, del: 0 })
    assert.equal(result.value.files.length, 1)
    assert.deepEqual(result.value.files[0], {
      path: '重命名 后.txt',
      oldPath: '重命名 前.txt',
      status: 'renamed',
      code: 'R ',
      index: 'R',
      worktree: ' ',
      staged: true,
      unstaged: false,
      add: 1,
      del: 0,
      binary: false
    })
  })
  await check('marks binary additions without inventing line counts', async () => {
    await writeFile(join(statsRepo, 'binary.dat'), Buffer.from([0, 1, 2, 3]))
    await run('git', ['-C', statsRepo, 'add', '--', 'binary.dat'])
    const result = await callRoute(statsHarness.routes, 'gitState', { sessionId: 'session-stats' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.deepEqual(result.value.totals, { n: 2, add: 1, del: 0 })
    const binary = result.value.files.find((file) => file.path === 'binary.dat')
    assert.equal(binary.status, 'added')
    assert.equal(binary.binary, true)
    assert.equal(binary.add, 0)
    assert.equal(binary.del, 0)
  })
  await check('reports a failed git status instead of showing a clean tree', async () => {
    const previousIndex = process.env.GIT_INDEX_FILE
    process.env.GIT_INDEX_FILE = statsRepo
    let result
    try {
      result = await callRoute(statsHarness.routes, 'gitState', { sessionId: 'session-stats' })
    } finally {
      if (previousIndex === undefined) delete process.env.GIT_INDEX_FILE
      else process.env.GIT_INDEX_FILE = previousIndex
    }
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'git-failed')
    assert.match(result.error.message, /index/i)
  })

  const reservedRepo = join(sandbox, 'reserved-path-repo')
  await run('git', ['init', '--initial-branch=main', reservedRepo])
  await run('git', ['-C', reservedRepo, 'config', 'user.email', 'test@example.com'])
  await run('git', ['-C', reservedRepo, 'config', 'user.name', 'Test'])
  await writeFile(join(reservedRepo, 'tracked.txt'), 'base\n', 'utf8')
  await run('git', ['-C', reservedRepo, 'add', '-A'])
  await run('git', ['-C', reservedRepo, 'commit', '-m', 'base'])
  await writeFile(join(reservedRepo, 'normal-untracked.txt'), 'one\ntwo\n', 'utf8')
  const reservedPath = `\\\\?\\${join(reservedRepo, 'nul')}`
  if (process.platform === 'win32') await writeFile(reservedPath, 'reserved\n', 'utf8')
  const reservedHarness = makeCtx({
    sessions: [await makeSession('session-reserved-path', reservedRepo)]
  })
  host.apply(reservedHarness.ctx)
  await check('keeps state readable when an untracked Windows device name cannot be indexed', async () => {
    if (process.platform !== 'win32') return
    try {
      const result = await callRoute(reservedHarness.routes, 'gitState', {
        sessionId: 'session-reserved-path'
      })
      assert.equal(result.ok, true, result.ok ? '' : result.error.message)
      assert.equal(result.value.branch, 'main')
      assert.deepEqual(result.value.totals, { n: 2, add: 2, del: 0 })
      const normal = result.value.files.find((file) => file.path === 'normal-untracked.txt')
      assert.equal(normal.add, 2)
      const reserved = result.value.files.find((file) => file.path === 'nul')
      assert.deepEqual(
        { add: reserved.add, del: reserved.del, status: reserved.status },
        { add: 0, del: 0, status: 'untracked' }
      )
    } finally {
      await unlink(reservedPath)
    }
  })

  const cwdRepo = join(sandbox, 'cwd-stats-repo')
  await run('git', ['init', '--initial-branch=main', cwdRepo])
  await run('git', ['-C', cwdRepo, 'config', 'user.email', 'test@example.com'])
  await run('git', ['-C', cwdRepo, 'config', 'user.name', 'Test'])
  await run('git', ['-C', cwdRepo, 'config', 'status.relativePaths', 'true'])
  await mkdir(join(cwdRepo, 'nested'))
  await writeFile(join(cwdRepo, 'root tracked.txt'), 'tracked\n', 'utf8')
  await run('git', ['-C', cwdRepo, 'add', '-A'])
  await run('git', ['-C', cwdRepo, 'commit', '-m', 'tracked root'])
  await writeFile(join(cwdRepo, 'root untracked.txt'), 'root\n', 'utf8')
  await writeFile(join(cwdRepo, 'nested', 'sub untracked.txt'), 'one\ntwo\n', 'utf8')
  const cwdHarness = makeCtx({ sessions: [await makeSession('session-cwd-stats', join(cwdRepo, 'nested'))] })
  host.apply(cwdHarness.ctx)
  await check('counts untracked paths from both cwd and repository root when cwd is nested', async () => {
    const result = await callRoute(cwdHarness.routes, 'gitState', { sessionId: 'session-cwd-stats' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.deepEqual(result.value.totals, { n: 2, add: 3, del: 0 })
    assert.equal(result.value.project.name, basename(cwdRepo))
    assert.equal(result.value.project.root, cwdRepo.replace(/\\/g, '/'))
    assert.equal(result.value.project.relativeCwd, 'nested')
    assert.deepEqual(
      result.value.files
        .map((file) => [file.path, file.status, file.add])
        .sort((left, right) => left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0),
      [
        ['nested/sub untracked.txt', 'untracked', 2],
        ['root untracked.txt', 'untracked', 1]
      ]
    )
  })

  const manyRepo = join(sandbox, 'many-untracked-repo')
  await run('git', ['init', '--initial-branch=main', manyRepo])
  await run('git', ['-C', manyRepo, 'config', 'user.email', 'test@example.com'])
  await run('git', ['-C', manyRepo, 'config', 'user.name', 'Test'])
  await writeFile(join(manyRepo, 'tracked.txt'), 'base\n', 'utf8')
  await run('git', ['-C', manyRepo, 'add', '-A'])
  await run('git', ['-C', manyRepo, 'commit', '-m', 'base'])
  for (let index = 0; index < 32; index += 1) {
    await writeFile(join(manyRepo, `new ${index}.txt`), 'one\ntwo\n', 'utf8')
  }
  const manyHarness = makeCtx({ sessions: [await makeSession('session-many-untracked', manyRepo)] })
  host.apply(manyHarness.ctx)
  await check('counts a multi-file untracked set in one state request', async () => {
    const summary = await callRoute(manyHarness.routes, 'gitState', {
      sessionId: 'session-many-untracked',
      includeFiles: false,
      fileLimit: 5
    })
    assert.equal(summary.ok, true, summary.ok ? '' : summary.error.message)
    assert.deepEqual(summary.value.totals, { n: 32, add: 64, del: 0 })
    assert.deepEqual(summary.value.files, [])
    assert.deepEqual(summary.value.detail, {
      filesIncluded: false,
      fileLimit: 5,
      totalFiles: 32,
      returnedFiles: 0,
      truncated: false,
      omittedFiles: 32
    })
    const result = await callRoute(manyHarness.routes, 'gitState', {
      sessionId: 'session-many-untracked',
      fileLimit: 5
    })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.deepEqual(result.value.totals, { n: 32, add: 64, del: 0 })
    assert.equal(result.value.files.length, 5)
    assert.deepEqual(result.value.detail, {
      filesIncluded: true,
      fileLimit: 5,
      totalFiles: 32,
      returnedFiles: 5,
      truncated: true,
      omittedFiles: 27
    })
  })

  const unbornRepo = join(sandbox, 'unborn-repo')
  await run('git', ['init', '--initial-branch=main', unbornRepo])
  await run('git', ['-C', unbornRepo, 'config', 'user.email', 'test@example.com'])
  await run('git', ['-C', unbornRepo, 'config', 'user.name', 'Test'])
  await writeFile(join(unbornRepo, 'staged.txt'), 'one\ntwo\nthree\nfour\n', 'utf8')
  await run('git', ['-C', unbornRepo, 'add', 'staged.txt'])
  await writeFile(join(unbornRepo, 'untracked.txt'), 'one\ntwo\nthree\n', 'utf8')
  const unbornHarness = makeCtx({ sessions: [await makeSession('session-unborn-stats', unbornRepo)] })
  host.apply(unbornHarness.ctx)
  await check('counts staged and untracked additions before the first commit', async () => {
    const result = await callRoute(unbornHarness.routes, 'gitState', { sessionId: 'session-unborn-stats' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.deepEqual(result.value.totals, { n: 2, add: 7, del: 0 })
    assert.deepEqual(result.value.counts, { total: 2, staged: 1, unstaged: 1 })
    assert.deepEqual(
      result.value.files.map((file) => [file.path, file.status, file.staged, file.add]),
      [
        ['staged.txt', 'added', true, 4],
        ['untracked.txt', 'untracked', false, 3]
      ]
    )
  })

  console.log('\n== explicit upstream push ==')
  const pushRepo = join(sandbox, 'push-repo')
  const pushOrigin = join(sandbox, 'push-origin.git')
  const pushDecoy = join(sandbox, 'push-decoy.git')
  await run('git', ['init', '--bare', pushOrigin])
  await run('git', ['init', '--bare', pushDecoy])
  await run('git', ['init', '--initial-branch=main', pushRepo])
  await run('git', ['-C', pushRepo, 'config', 'user.email', 'test@example.com'])
  await run('git', ['-C', pushRepo, 'config', 'user.name', 'Test'])
  await writeFile(join(pushRepo, 'base.txt'), 'base\n', 'utf8')
  await run('git', ['-C', pushRepo, 'add', '-A'])
  await run('git', ['-C', pushRepo, 'commit', '-m', 'base'])
  await run('git', ['-C', pushRepo, 'remote', 'add', 'origin', pushOrigin])
  await run('git', ['-C', pushRepo, 'remote', 'add', 'decoy', pushDecoy])
  await run('git', ['-C', pushRepo, 'push', 'origin', 'main:main'])
  await run('git', ['-C', pushRepo, 'branch', '--set-upstream-to=origin/main', 'main'])
  await run('git', ['-C', pushRepo, 'branch', 'other'])
  await run('git', ['-C', pushRepo, 'push', 'origin', 'other:other'])
  const initialOther = await gitRefOrNull(pushOrigin, 'refs/heads/other')
  await run('git', ['-C', pushRepo, 'switch', 'other'])
  await writeFile(join(pushRepo, 'other.txt'), 'other update\n', 'utf8')
  await run('git', ['-C', pushRepo, 'add', '-A'])
  await run('git', ['-C', pushRepo, 'commit', '-m', 'other update'])
  await run('git', ['-C', pushRepo, 'switch', 'main'])
  await writeFile(join(pushRepo, 'main.txt'), 'main update\n', 'utf8')
  await run('git', ['-C', pushRepo, 'add', '-A'])
  await run('git', ['-C', pushRepo, 'commit', '-m', 'main update'])
  await run('git', ['-C', pushRepo, 'tag', 'pushed-tag'])
  await run('git', ['-C', pushRepo, 'config', 'push.default', 'matching'])
  await run('git', ['-C', pushRepo, 'config', 'push.followTags', 'true'])
  await run('git', ['-C', pushRepo, 'config', 'remote.pushDefault', 'decoy'])
  const pushHarness = makeCtx({ sessions: [await makeSession('session-push', pushRepo)] })
  host.apply(pushHarness.ctx)
  await check('pushes only the current branch to its configured upstream', async () => {
    const localMain = (await run('git', ['-C', pushRepo, 'rev-parse', 'HEAD'])).stdout.trim()
    const before = await callRoute(pushHarness.routes, 'gitState', { sessionId: 'session-push' })
    assert.equal(before.ok, true, before.ok ? '' : before.error.message)
    assert.equal(before.value.hasRemote, true)
    assert.equal(before.value.hasUpstream, true)
    assert.equal(before.value.ahead, 1)
    const result = await callRoute(pushHarness.routes, 'gitPush', { sessionId: 'session-push' })
    assert.equal(result.ok, true, result.ok ? '' : result.error.message)
    assert.equal(await gitRefOrNull(pushOrigin, 'refs/heads/main'), localMain)
    assert.equal(await gitRefOrNull(pushOrigin, 'refs/heads/other'), initialOther)
    assert.equal(await gitRefOrNull(pushOrigin, 'refs/tags/pushed-tag'), null)
    assert.equal(await gitRefOrNull(pushDecoy, 'refs/heads/main'), null)
    assert.equal(await gitRefOrNull(pushDecoy, 'refs/tags/pushed-tag'), null)
    assert.equal((await run('git', ['-C', pushRepo, 'config', '--get', 'push.default'])).stdout.trim(), 'matching')
    assert.equal((await run('git', ['-C', pushRepo, 'config', '--get', 'push.followTags'])).stdout.trim(), 'true')
    assert.equal((await run('git', ['-C', pushRepo, 'config', '--get', 'remote.pushDefault'])).stdout.trim(), 'decoy')
    const after = await callRoute(pushHarness.routes, 'gitState', { sessionId: 'session-push' })
    assert.equal(after.ok, true, after.ok ? '' : after.error.message)
    assert.equal(after.value.ahead, 0)
  })

  console.log('\n== git init (plain directory) ==')
  const plainDir = join(sandbox, 'plain-project')
  await mkdir(plainDir, { recursive: true })
  const plainHarness = makeCtx({ sessions: [await makeSession('session-plain-1', plainDir)] })
  host.apply(plainHarness.ctx)
  await check('reports a plain directory as no-repo and initializes it on demand', async () => {
    const before = await callRoute(plainHarness.routes, 'gitState', { sessionId: 'session-plain-1' })
    assert.equal(before.ok, true, before.ok ? '' : before.error.message)
    assert.equal(before.value.isRepo, false)
    assert.equal(before.value.state, 'no-repo')
    assert.equal(before.value.project.name, basename(plainDir))
    assert.equal(before.value.project.root, null)
    assert.equal(before.value.project.relativeCwd, '')
    assert.equal(before.value.hasUpstream, false)
    assert.equal(before.value.ahead, 0)
    assert.deepEqual(before.value.files, [])
    assert.equal(before.value.detail.totalFiles, 0)
    const init = await callRoute(plainHarness.routes, 'gitInit', { sessionId: 'session-plain-1' })
    assert.equal(init.ok, true, init.ok ? '' : init.error.message)
    assert.equal(init.value.isRepo, true)
    // A fresh repo has no commits yet: the branch exists only as a symbolic ref,
    // so the panel must still name it instead of showing HEAD with an empty list.
    const expected = (await run('git', ['-C', plainDir, 'symbolic-ref', '--short', 'HEAD'])).stdout.trim()
    assert.equal(init.value.branch, expected, 'a commitless repo still reports its branch name')
    assert.notEqual(init.value.branch, null, 'an unborn branch must not be reported as detached')
    assert.deepEqual(init.value.branches.map((item) => item.name), [expected], 'the unborn branch is listed')
    assert.equal(init.value.branches[0].current, true)
    const created = await callRoute(plainHarness.routes, 'gitBranchCreate', {
      sessionId: 'session-plain-1',
      name: 'topic/first',
      base: expected
    })
    assert.equal(created.ok, true, created.ok ? '' : created.error.message)
    assert.equal(created.value.branch, 'topic/first', 'a commitless repo can still create and switch')
    const again = await callRoute(plainHarness.routes, 'gitInit', { sessionId: 'session-plain-1' })
    assert.equal(again.ok, false)
    assert.equal(again.error.code, 'already-repo')
  })

  console.log('\n== activation without a connection service ==')
  await check('apply() never throws when connection is absent at load time', async () => {
    const late = makeCtx({ sessions: [gitSession], withConnection: false })
    let threw = null
    try {
      host.apply(late.ctx)
    } catch (error) {
      threw = error
    }
    assert.equal(threw, null, threw === null ? '' : String(threw))
    assert.equal(late.routes.size, 0)
  })
  await check('wires its routes once the connection service appears', async () => {
    const late = makeCtx({ sessions: [gitSession], withConnection: false })
    host.apply(late.ctx)
    late.ctx.provideConnection()
    late.ctx.fireInject()
    assert.equal(late.routes.size, expectedMethods.length)
  })

  console.log('\n== refusal paths ==')
  await check('an unregistered non-Git method has no route at all', async () => {
    assert.equal(harness.routes.has('/api/trashSession'), false)
    assert.equal(harness.routes.has('/api/forkAt'), false)
  })
  await check('validates detailed-state options before reading the repository', async () => {
    const badBoolean = await callRoute(harness.routes, 'gitState', {
      sessionId: 'session-git-1',
      includeFiles: 'yes'
    })
    assert.equal(badBoolean.ok, false)
    assert.equal(badBoolean.error.code, 'invalid-request')
    const badLimit = await callRoute(harness.routes, 'gitState', {
      sessionId: 'session-git-1',
      fileLimit: 501
    })
    assert.equal(badLimit.ok, false)
    assert.equal(badLimit.error.code, 'invalid-request')
  })
  await check('a registered route never throws, it returns a coded envelope', async () => {
    const result = await callRoute(harness.routes, 'gitState', { sessionId: '../evil' })
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'invalid-request')
  })
} finally {
  await rm(sandbox, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
