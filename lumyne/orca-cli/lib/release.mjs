import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

export const desktopPackage = '@lumyne/orca'
export const identifier = 'com.lumyne.orca'
const semver = /^\d+\.\d+\.\d+(?:-[a-z0-9]+(?:[.-][a-z0-9]+)*)?$/i

export function compareVersions(left, right) {
  if (left === right) {
    return 0
  }
  const parts = (value) => {
    const match = value.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/)
    if (!match) {
      throw new Error(`Invalid version: ${value}`)
    }
    return [match.slice(1, 4).map(Number), match[4]?.split('.')]
  }
  const [leftCore, leftPre] = parts(left)
  const [rightCore, rightPre] = parts(right)
  for (let index = 0; index < 3; index += 1) {
    if (leftCore[index] !== rightCore[index]) {
      return Math.sign(leftCore[index] - rightCore[index])
    }
  }
  if (!leftPre || !rightPre) {
    return leftPre ? -1 : 1
  }
  for (let index = 0; index < Math.max(leftPre.length, rightPre.length); index += 1) {
    const a = leftPre[index]
    const b = rightPre[index]
    if (a === b) {
      continue
    }
    if (a === undefined || b === undefined) {
      return a === undefined ? -1 : 1
    }
    const aNumeric = /^\d+$/.test(a)
    const bNumeric = /^\d+$/.test(b)
    if (aNumeric && bNumeric) {
      return Math.sign(Number(a) - Number(b))
    }
    if (aNumeric !== bNumeric) {
      return aNumeric ? -1 : 1
    }
    return a < b ? -1 : 1
  }
  return 0
}

export function validateRelease(release, { local = false } = {}) {
  const platform = release?.installers?.['darwin-arm64']
  if (
    release?.schemaVersion !== 1 ||
    release.package !== desktopPackage ||
    release.bundleId !== identifier ||
    !semver.test(release.version) ||
    !semver.test(release.minCliVersion) ||
    !/^[a-f0-9]{40}$/.test(release.upstreamCommit) ||
    release.tag !== `v${release.version}` ||
    !platform ||
    !/^[a-f0-9]{64}$/.test(platform.sha256) ||
    !Number.isSafeInteger(platform.bytes) ||
    platform.bytes < 1 ||
    platform.bytes > 1024 ** 3
  ) {
    throw new Error('Invalid desktop release manifest')
  }
  if (local) {
    if (typeof platform.file !== 'string' || !isAbsolute(platform.file)) {
      throw new Error('Local candidate must name an absolute installer path')
    }
  } else {
    const url = new URL(platform.url)
    if (
      url.origin !== 'https://github.com' ||
      !url.pathname.startsWith(`/petercjl/orca/releases/download/${release.tag}/`) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.pathname.endsWith('.dmg') ||
      !/^[A-Z0-9]{10}$/.test(platform.teamId)
    ) {
      throw new Error('Invalid signed macOS release asset')
    }
  }
  return release
}

export async function resolveRelease({ channel = 'latest', manifest, version } = {}) {
  if (manifest) {
    if (version || channel !== 'latest') {
      throw new Error('Choose a local manifest or a registry selector')
    }
    return validateRelease(JSON.parse(await readFile(manifest, 'utf8')), { local: true })
  }
  if (!['latest', 'next'].includes(channel) || (version && !semver.test(version))) {
    throw new Error('Use latest, next, or an exact version')
  }
  const selected = version ?? channel
  const response = await fetch(
    `https://registry.npmjs.org/${encodeURIComponent(desktopPackage)}/${selected}`,
    { redirect: 'error', signal: AbortSignal.timeout(3500) }
  )
  if (!response.ok) {
    throw new Error(`Desktop release unavailable (npm HTTP ${response.status})`)
  }
  const metadata = await response.json()
  const release = validateRelease(metadata.lumyneRelease)
  if (
    metadata.name !== desktopPackage ||
    metadata.version !== release.version ||
    (version && version !== release.version) ||
    (!version && channel === 'latest' && release.version.includes('-'))
  ) {
    throw new Error('npm version and release manifest do not match')
  }
  return release
}

export async function measureAsset(path) {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const block of createReadStream(path)) {
    bytes += block.length
    hash.update(block)
  }
  return { bytes, sha256: hash.digest('hex') }
}
