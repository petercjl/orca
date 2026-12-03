#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { compareVersions, resolveRelease } from '../lib/release.mjs'
import { desktopStatus, installDesktop, launcherEnvironment } from '../lib/desktop.mjs'
import { inspectSkill, installSkill, source } from '../lib/skill.mjs'

const [group, ...rest] = process.argv.slice(2)
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const output = (value) => console.log(JSON.stringify(value))
const textHelp =
  'orca-cli version | capabilities | doctor | app status/check/install/update | skill source/status/install/update | orca <args> | lumyne'

function options(args, valid) {
  return parseArgs({
    args,
    options: Object.fromEntries(
      valid.map((key) => [key, { type: ['json', 'yes'].includes(key) ? 'boolean' : 'string' }])
    )
  }).values
}

async function forward(args) {
  const customPath = args[0] === '--app-path' && args[2] === '--' ? args[1] : undefined
  const upstreamArgs = customPath ? args.slice(3) : args
  const installed = await desktopStatus(customPath)
  if (!installed.installed) {
    throw new Error('Install Lumyne Orca before running its original CLI')
  }
  const child = spawn(installed.launcher, upstreamArgs, {
    env: launcherEnvironment(),
    stdio: 'inherit'
  })
  process.exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (signal) {
        process.kill(process.pid, signal)
      } else {
        resolve(code ?? 1)
      }
    })
  })
}

async function main() {
  switch (group) {
    case undefined:
    case 'help':
    case '--help':
      console.log(textHelp)
      return
    case 'version':
    case '--version': {
      const flags = options(rest, ['json'])
      if (flags.json) {
        output({ name: pkg.name, version: pkg.version })
      } else {
        console.log(pkg.version)
      }
      return
    }
    case 'capabilities':
      options(rest, ['json'])
      output(JSON.parse(await readFile(new URL('../capabilities.json', import.meta.url), 'utf8')))
      return
    case 'doctor': {
      const flags = options(rest, ['json', 'app-path'])
      output({
        version: pkg.version,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        desktop: await desktopStatus(flags['app-path'])
      })
      return
    }
    case 'orca':
      await forward(rest)
      return
    case 'lumyne':
      if (rest.length && rest[0] !== '--help') {
        throw new Error('Unknown Lumyne operation')
      }
      console.log('Lumyne command namespace. Use app for desktop lifecycle operations.')
      return
    case 'skill': {
      const [action, ...args] = rest
      const flags = options(args, ['json', 'target'])
      switch (action) {
        case 'source':
          output({
            schemaVersion: 1,
            name: 'lumyne-orca',
            package: pkg.name,
            version: pkg.version,
            source
          })
          return
        case 'status':
          output(await inspectSkill(flags.target, pkg.version))
          return
        case 'install':
        case 'update':
          output(await installSkill(flags.target, pkg.version, { update: action === 'update' }))
          return
        default:
          throw new Error('Unknown Skill operation')
      }
    }
    case 'app': {
      const [action, ...args] = rest
      const flags = options(args, ['json', 'yes', 'manifest', 'channel', 'version', 'app-path'])
      const app = flags['app-path']
      if (!['status', 'check', 'install', 'update'].includes(action)) {
        throw new Error('Unknown desktop operation')
      }
      const current = await desktopStatus(app)
      if (action === 'status') {
        output(current)
        return
      }
      if (action === 'install' && current.installed) {
        output({ ...current, result: 'already-installed' })
        return
      }
      if (action !== 'check' && !flags.yes) {
        throw new Error('Install or update requires --yes')
      }
      const release = await resolveRelease(flags)
      if (action === 'check') {
        output({
          ...current,
          availableVersion: release.version,
          updateAvailable:
            current.installed && compareVersions(release.version, current.version) > 0
        })
        return
      }
      if (compareVersions(pkg.version, release.minCliVersion) < 0) {
        throw new Error('This release requires a newer management CLI')
      }
      if (action === 'update' && !flags.manifest) {
        throw new Error('Stable desktop update requires the native update integration')
      }
      output(
        await installDesktop(release, {
          app,
          update: action === 'update',
          local: Boolean(flags.manifest)
        })
      )
      return
    }
    default:
      throw new Error(`Unknown command: ${group}`)
  }
}

try {
  await main()
} catch (error) {
  if (process.argv.includes('--json')) {
    output({ ok: false, error: error.message })
  } else {
    console.error(error.message)
  }
  process.exitCode = 1
}
