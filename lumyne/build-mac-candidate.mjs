import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  desktopPackage,
  identifier,
  measureAsset,
  validateRelease
} from './orca-cli/lib/release.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const [version, outputPath] = process.argv.slice(2)
if (
  process.platform !== 'darwin' ||
  process.arch !== 'arm64' ||
  !/^\d+\.\d+\.\d+-local\.\d+$/.test(version ?? '') ||
  !outputPath
) {
  throw new Error(
    'Usage on Apple Silicon: node lumyne/build-mac-candidate.mjs X.Y.Z-local.N NEW_OUTPUT_DIR'
  )
}
const output = resolve(outputPath)
const env = {
  ...process.env,
  ORCA_LOCAL_BUILD_VERSION: version,
  LUMYNE_ORCA_OUTPUT: output,
  CSC_IDENTITY_AUTO_DISCOVERY: 'false'
}
for (const key of [
  'ORCA_MAC_RELEASE',
  'ORCA_MAC_HOURLY',
  'ORCA_MAC_ADHOC',
  'CSC_LINK',
  'CSC_NAME'
]) {
  delete env[key]
}
await mkdir(output, { mode: 0o700 })
const run = (args) => execFileSync('pnpm', args, { cwd: root, stdio: 'inherit', env })
run(['run', 'build:release'])
run(['run', 'ensure:electron-runtime'])
run([
  'exec',
  'electron-builder',
  '--config',
  'lumyne/electron-builder.cjs',
  '--mac',
  '--arm64',
  '--publish',
  'never'
])
const file = join(output, 'lumyne-orca-macos-arm64.dmg')
const upstreamCommit = execFileSync('git', ['merge-base', 'HEAD', 'upstream/main'], {
  cwd: root,
  encoding: 'utf8'
}).trim()
const release = validateRelease(
  {
    schemaVersion: 1,
    package: desktopPackage,
    bundleId: identifier,
    version,
    minCliVersion: '0.1.0-dev.0',
    upstreamCommit,
    tag: `v${version}`,
    installers: { 'darwin-arm64': { file, ...(await measureAsset(file)) } }
  },
  { local: true }
)
const manifest = join(output, 'release.json')
await writeFile(manifest, `${JSON.stringify(release, null, 2)}\n`, { flag: 'wx' })
console.log(manifest)
