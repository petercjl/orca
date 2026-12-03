import { createHash } from 'node:crypto'
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const packageRoot = fileURLToPath(new URL('..', import.meta.url))
const skillName = 'lumyne-orca'
export const source = join(packageRoot, 'skills', skillName)
const receiptName = '.lumyne-orca-managed.json'
const runtimeDirectories = ['bin', 'lib', 'skills']
const runtimeDocuments = ['capabilities.json', 'package.json']
const runtimeFiles = [...runtimeDirectories, ...runtimeDocuments]

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

async function inventory(root) {
  const files = {}
  async function visit(relative) {
    for (const entry of (await readdir(join(root, relative), { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name)
    )) {
      const key = relative ? `${relative}/${entry.name}` : entry.name
      if (key === receiptName) {
        continue
      }
      if (entry.isDirectory()) {
        await visit(key)
      } else if (entry.isFile()) {
        files[key] = digest(await readFile(join(root, key)))
      } else {
        throw new Error(`Unexpected linked or special file in managed Skill: ${key}`)
      }
    }
  }
  await visit('')
  return files
}

async function canonicalInventory() {
  const files = await inventory(source)
  for (const directory of runtimeDirectories) {
    const runtime = await inventory(join(packageRoot, directory))
    for (const [name, hash] of Object.entries(runtime)) {
      files[`.runtime/${directory}/${name}`] = hash
    }
  }
  for (const name of runtimeDocuments) {
    files[`.runtime/${name}`] = digest(await readFile(join(packageRoot, name)))
  }
  return files
}

function skillTarget(target) {
  if (!target || !isAbsolute(target) || basename(resolve(target)) !== skillName) {
    throw new Error(`Use an absolute Skill directory ending in ${skillName}`)
  }
  return resolve(target)
}

export async function inspectSkill(target, version) {
  target = skillTarget(target)
  const info = await lstat(target).catch((error) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return null
  })
  if (!info) {
    return { target, installed: false, managed: false, current: false }
  }
  if (!info.isDirectory() || info.isSymbolicLink()) {
    return { target, installed: true, managed: false, current: false }
  }
  const receiptPath = join(target, receiptName)
  const receiptInfo = await lstat(receiptPath).catch((error) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return null
  })
  if (!receiptInfo?.isFile()) {
    return { target, installed: true, managed: false, current: false }
  }
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'))
  const managed =
    receipt?.schemaVersion === 1 &&
    receipt.package === '@lumyne/orca-cli' &&
    receipt.files &&
    typeof receipt.files === 'object' &&
    !Array.isArray(receipt.files)
  if (!managed) {
    return { target, installed: true, managed: false, current: false }
  }
  const observed = await inventory(target)
  const expected = await canonicalInventory()
  const edited = Object.entries(observed).some(([name, hash]) => receipt.files[name] !== hash)
  const current =
    !edited &&
    receipt.version === version &&
    Object.keys(observed).length === Object.keys(expected).length &&
    Object.entries(expected).every(([name, hash]) => observed[name] === hash)
  return {
    target,
    installed: true,
    managed: true,
    edited,
    current,
    version: receipt.version,
    runtimeEntry: join(target, '.runtime', 'bin', 'orca-cli.mjs')
  }
}

export async function installSkill(target, version, { update = false } = {}) {
  target = skillTarget(target)
  const before = await inspectSkill(target, version)
  if (before.current) {
    return { ...before, result: 'up-to-date' }
  }
  if (before.installed && (!update || !before.managed || before.edited)) {
    throw new Error(
      'The destination contains an unmanaged, edited, or existing Skill. Inspect it before replacement.'
    )
  }
  const parent = dirname(target)
  await mkdir(parent, { recursive: true })
  const lock = `${target}.installing`
  await mkdir(lock, { mode: 0o700 })
  const staging = join(lock, 'skill')
  const previous = join(lock, 'previous')
  let keep = false
  try {
    await cp(source, staging, { recursive: true, errorOnExist: true, force: false })
    const runtime = join(staging, '.runtime')
    await mkdir(runtime)
    for (const file of runtimeFiles) {
      await cp(join(packageRoot, file), join(runtime, file), {
        recursive: true,
        errorOnExist: true,
        force: false
      })
    }
    const files = await inventory(staging)
    await writeFile(
      join(staging, receiptName),
      `${JSON.stringify({
        schemaVersion: 1,
        package: '@lumyne/orca-cli',
        version,
        files
      })}\n`,
      { flag: 'wx', mode: 0o600 }
    )
    const current = await inspectSkill(target, version)
    if (JSON.stringify(current) !== JSON.stringify(before)) {
      throw new Error('The Skill changed during staging')
    }
    if (before.installed) {
      await rename(target, previous)
    }
    let activated = false
    try {
      await rename(staging, target)
      activated = true
      const installed = await inspectSkill(target, version)
      if (!installed.current) {
        throw new Error('Could not verify the activated Skill')
      }
      let backup
      if (before.installed) {
        const backupDir = await mkdtemp(join(dirname(parent), '.lumyne-orca-skill-backup-'))
        backup = join(backupDir, skillName)
        await rename(previous, backup)
      }
      return { ...installed, backup, result: before.installed ? 'updated' : 'installed' }
    } catch (error) {
      try {
        if (activated) {
          await rename(target, staging)
        }
        if (before.installed) {
          await rename(previous, target)
        }
      } catch (rollback) {
        keep = true
        throw new Error(`Skill recovery needs inspection at ${lock}`, { cause: rollback })
      }
      throw error
    }
  } finally {
    if (!keep) {
      await rm(lock, { recursive: true, force: true })
    }
  }
}
