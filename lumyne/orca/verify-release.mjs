import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { validateRelease } from '../orca-cli/lib/release.mjs'

const readJson = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'))
const pkg = await readJson('package.json')
const release = validateRelease(await readJson('release.json'))
if (
  pkg.name !== release.package ||
  pkg.version !== release.version ||
  !isDeepStrictEqual(pkg.lumyneRelease, release)
) {
  throw new Error('Package and signed production release metadata must agree before packing')
}
