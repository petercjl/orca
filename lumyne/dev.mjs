import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('..', import.meta.url))
if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error('The Lumyne development milestone targets Apple Silicon macOS')
}

const profile = join(homedir(), 'Library', 'Application Support', 'lumyne-orca-dev')
const child = spawn('pnpm', ['run', 'dev', ...process.argv.slice(2)], {
  cwd,
  env: { ...process.env, LUMYNE_ORCA_DEV: '1', ORCA_DEV_USER_DATA_PATH: profile },
  stdio: 'inherit'
})
child.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
