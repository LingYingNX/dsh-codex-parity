import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const tarball = join(root, 'release', `${manifest.name}-${manifest.version}.tgz`)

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

console.log('\n== manifest ==')
check('name is the plugin id', () => assert.equal(manifest.name, 'dsh-codex-typography'))
check('main points at the host half', () => assert.equal(manifest.main, './dist/formal-host.mjs'))
check('exports the client half', () => assert.equal(manifest.exports['./client'], './dist/formal-client.cjs'))
check('declares the bundle patch', () => assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml'))
check('declares the slots and settings client dependencies', () => {
  assert.deepEqual(manifest.dsh.client.inject, [
    '@deepseek-ai/dsh-client-ui-slots',
    '@deepseek-ai/dsh-client-ui-settings'
  ])
})

console.log('\n== files on disk ==')
for (const entry of ['package.json', ...manifest.files]) {
  check(`${entry} exists`, () => assert.ok(existsSync(join(root, entry)), `missing ${entry}`))
}
check('cordis.patch.yml inserts the plugin id', () => {
  const text = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  assert.match(text, /id:\s*codex-typography/)
  assert.match(text, /name:\s*dsh-codex-typography/)
})

console.log('\n== tarball ==')
check('release tarball exists', () => {
  assert.ok(existsSync(tarball), `run: node scripts/pack.mjs (expected ${tarball})`)
})

let extractDir = null
try {
  extractDir = mkdtempSync(join(tmpdir(), 'codex-typography-verify-'))
  execFileSync('tar', ['-xzf', tarball, '-C', extractDir], { stdio: 'pipe' })
  const staged = join(extractDir, 'package')

  check('extracts to a package/ root', () => assert.ok(existsSync(staged), 'no package/ directory in the archive'))
  check('ships package.json', () => assert.ok(existsSync(join(staged, 'package.json'))))
  check('archive manifest matches the workspace manifest', () => {
    assert.deepEqual(JSON.parse(readFileSync(join(staged, 'package.json'), 'utf8')), manifest)
  })
  check('ships both halves', () => {
    assert.ok(existsSync(join(staged, 'dist', 'formal-host.mjs')))
    assert.ok(existsSync(join(staged, 'dist', 'formal-client.cjs')))
  })
  check('archive file list is exactly what files[] declares', () => {
    const found = []
    const walk = (dir, prefix) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
        if (entry.isDirectory()) walk(join(dir, entry.name), relative)
        else found.push(relative)
      }
    }
    walk(staged, '')
    assert.deepEqual(found.sort(), ['package.json', ...manifest.files].sort())
  })
  for (const entry of ['dist/formal-host.mjs', 'dist/formal-client.cjs']) {
    check(`packed ${entry} matches the workspace copy`, () => {
      assert.ok(readFileSync(join(staged, entry)).equals(readFileSync(join(root, entry))),
        'the tarball is stale; re-run scripts/pack.mjs')
    })
  }
} catch (error) {
  failed += 1
  console.log(`  FAIL  tarball extraction\n        ${error.message}`)
} finally {
  if (extractDir !== null) rmSync(extractDir, { recursive: true, force: true })
}

console.log(`\n${passed} passed, ${failed} failed\n`)
process.exit(failed === 0 ? 0 : 1)
