import { execFile } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { lstat, mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { compareVersions, identifier, measureAsset } from './release.mjs'

const exec = promisify(execFile)
const plist = '/usr/libexec/PlistBuddy'
export const defaultApp = join(homedir(), 'Applications', 'Lumyne Orca.app')

async function property(app, key) {
  const result = await exec(plist, ['-c', `Print :${key}`, join(app, 'Contents', 'Info.plist')])
  return result.stdout.trim()
}

export async function desktopStatus(app = defaultApp) {
  if (process.platform !== 'darwin') {
    throw new Error('Desktop maintenance currently supports macOS only')
  }
  if (!app.endsWith('.app')) {
    throw new Error('Expected a macOS .app path')
  }
  app = resolve(app)
  const item = await lstat(app).catch((error) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return null
  })
  if (!item) {
    return { app, installed: false }
  }
  if (
    !item.isDirectory() ||
    item.isSymbolicLink() ||
    (await property(app, 'CFBundleIdentifier')) !== identifier
  ) {
    throw new Error('The selected path contains an unmanaged application')
  }
  const executable = await property(app, 'CFBundleExecutable')
  if (!executable || basename(executable) !== executable) {
    throw new Error('Invalid bundle executable')
  }
  return {
    app,
    installed: true,
    version: await property(app, 'CFBundleShortVersionString'),
    executable: join(app, 'Contents', 'MacOS', executable),
    launcher: join(app, 'Contents', 'Resources', 'bin', 'orca')
  }
}

async function verifySigning(app, teamId) {
  await exec('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  if (teamId) {
    await exec('/usr/bin/codesign', [
      '--verify',
      '-R',
      `anchor apple generic and certificate leaf[subject.OU] = "${teamId}"`,
      app
    ])
    await exec('/usr/sbin/spctl', ['--assess', '--type', 'execute', app])
  }
}

async function ensureClosed(status) {
  if (!status.installed) {
    return
  }
  const { stdout } = await exec('/bin/ps', ['-ax', '-o', 'comm='])
  if (stdout.split('\n').some((command) => command.trim() === status.executable)) {
    throw new Error(
      'Lumyne Orca is running. Save your work and quit it before installer-based maintenance.'
    )
  }
}

async function downloadInstaller(asset, target) {
  let url = new URL(asset.url)
  for (let hop = 0; hop < 5; hop += 1) {
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      ![
        'github.com',
        'release-assets.githubusercontent.com',
        'objects.githubusercontent.com'
      ].includes(url.hostname)
    ) {
      throw new Error('Unexpected release download origin')
    }
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(300_000) })
    if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
      url = new URL(response.headers.get('location'), url)
      await response.body?.cancel()
      continue
    }
    if (!response.ok || !response.body) {
      throw new Error('Cannot download the desktop installer')
    }
    let bytes = 0
    const limiter = new Transform({
      transform(block, _encoding, callback) {
        bytes += block.length
        callback(
          bytes > asset.bytes ? new Error('Installer exceeds its declared size') : null,
          block
        )
      }
    })
    await pipeline(response.body, limiter, createWriteStream(target, { flags: 'wx', mode: 0o600 }))
    return target
  }
  throw new Error('Too many redirects resolving the desktop installer')
}

export async function installDesktop(release, { app, update = false, local = false } = {}) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('This candidate supports Apple Silicon macOS')
  }
  const before = await desktopStatus(app)
  if (before.installed && !update) {
    return { ...before, result: 'already-installed' }
  }
  if (update && !before.installed) {
    throw new Error('Install Lumyne Orca before updating')
  }
  if (before.installed && compareVersions(release.version, before.version) <= 0) {
    return { ...before, result: 'up-to-date' }
  }
  await ensureClosed(before)
  const parent = dirname(before.app)
  await mkdir(parent, { recursive: true })
  const lock = `${before.app}.installing`
  await mkdir(lock, { mode: 0o700 }).catch((error) => {
    if (error.code === 'EEXIST') {
      throw new Error(`An install is active or interrupted. Inspect ${lock}`)
    }
    throw error
  })
  const asset = release.installers['darwin-arm64']
  const mount = join(lock, 'mount')
  const candidate = join(lock, 'candidate.app')
  let mounted = false
  let backup
  let preserveLock = false
  try {
    const source = local ? asset.file : await downloadInstaller(asset, join(lock, 'release.dmg'))
    const measured = await measureAsset(source)
    if (measured.bytes !== asset.bytes || measured.sha256 !== asset.sha256) {
      throw new Error('Desktop installer hash or size mismatch')
    }
    const sourceApp = join(mount, 'Lumyne Orca.app')
    await mkdir(mount)
    await exec('/usr/bin/hdiutil', [
      'attach',
      source,
      '-readonly',
      '-nobrowse',
      '-mountpoint',
      mount
    ])
    mounted = true
    await exec('/usr/bin/ditto', [sourceApp, candidate])
    await verifySigning(candidate, local ? undefined : asset.teamId)
    const staged = await desktopStatus(candidate)
    if (staged.version !== release.version) {
      throw new Error('Staged app version differs from the manifest')
    }
    const current = await desktopStatus(before.app)
    if (current.version !== before.version) {
      throw new Error('Installation changed during the download')
    }
    await ensureClosed(current)
    if (before.installed) {
      const backupDir = await mkdtemp(join(parent, '.lumyne-orca-backup-'))
      backup = join(backupDir, 'Lumyne Orca.app')
      await rename(before.app, backup)
    }
    let activated = false
    try {
      await rename(candidate, before.app)
      activated = true
      const final = await desktopStatus(before.app)
      const original = await exec(final.launcher, ['--version'], { env: launcherEnvironment() })
      if (original.stdout.trim() !== final.version) {
        throw new Error('The original CLI does not match the installed desktop')
      }
      return {
        ...final,
        originalCliVersion: original.stdout.trim(),
        backup,
        result: before.installed ? 'updated' : 'installed'
      }
    } catch (error) {
      try {
        if (activated) {
          await rename(before.app, candidate)
        }
        if (backup) {
          await rename(backup, before.app)
        }
      } catch (rollbackError) {
        preserveLock = true
        throw new Error(`Installation recovery needs inspection. Backup: ${backup}`, {
          cause: rollbackError
        })
      }
      throw error
    }
  } finally {
    if (mounted) {
      await exec('/usr/bin/hdiutil', ['detach', mount]).catch(() => {
        preserveLock = true
      })
    }
    if (!preserveLock) {
      await rm(lock, { recursive: true, force: true })
    }
  }
}

export function launcherEnvironment(extra = {}) {
  const environment = { ...process.env, ...extra }
  for (const key of [
    'ORCA_CLI_COMMAND',
    'ORCA_USER_DATA_PATH',
    'ORCA_DEV_USER_DATA_PATH',
    'ORCA_DEV_CLI_INVOCATION',
    'ORCA_PAIRING_CODE',
    'ORCA_REMOTE_PAIRING',
    'ORCA_ENVIRONMENT',
    'ORCA_TERMINAL_HANDLE'
  ]) {
    delete environment[key]
  }
  environment.ORCA_USER_DATA_PATH = join(homedir(), 'Library', 'Application Support', 'Lumyne Orca')
  return environment
}
