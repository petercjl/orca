import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareVersions, validateRelease } from '../lib/release.mjs'

const release = {
  schemaVersion: 1,
  package: '@lumyne/orca',
  bundleId: 'com.lumyne.orca',
  version: '1.2.3',
  minCliVersion: '0.1.0',
  upstreamCommit: 'a'.repeat(40),
  tag: 'v1.2.3',
  installers: {
    'darwin-arm64': {
      url: 'https://github.com/petercjl/orca/releases/download/v1.2.3/lumyne-orca.dmg',
      sha256: 'b'.repeat(64),
      bytes: 100,
      teamId: '0123456789'
    }
  }
}

test('allows an exact official release and rejects a mismatched download tag', () => {
  assert.equal(validateRelease(release), release)
  const changed = structuredClone(release)
  changed.installers['darwin-arm64'].url = changed.installers['darwin-arm64'].url.replace(
    'v1.2.3',
    'v1.2.4'
  )
  assert.throws(() => validateRelease(changed), /Invalid signed macOS release asset/)
})

test('orders candidate build counters numerically before the stable build', () => {
  assert.equal(compareVersions('1.2.3-local.9', '1.2.3-local.10'), -1)
  assert.equal(compareVersions('1.2.3-local.10', '1.2.3'), -1)
  assert.equal(compareVersions('1.2.3', '1.2.3-local.10'), 1)
})
