import { existsSync } from 'node:fs'
import { join } from 'node:path'

export function isLumyneLocalCandidate(): boolean {
  return (
    typeof process.resourcesPath === 'string' &&
    existsSync(join(process.resourcesPath, 'lumyne-local-candidate'))
  )
}
