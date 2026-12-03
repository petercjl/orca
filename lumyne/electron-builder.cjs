const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const upstream = require('../config/electron-builder.config.cjs')

if (
  process.platform !== 'darwin' ||
  process.arch !== 'arm64' ||
  !process.env.ORCA_LOCAL_BUILD_VERSION
) {
  throw new Error('Use the Lumyne macOS ARM64 local candidate build entry')
}

const productName = 'Lumyne Orca'
module.exports = {
  ...upstream,
  appId: 'com.lumyne.orca',
  productName,
  protocols: [{ name: productName, schemes: ['lumyne-orca'] }],
  extraMetadata: { ...upstream.extraMetadata, productName },
  directories: { ...upstream.directories, output: process.env.LUMYNE_ORCA_OUTPUT },
  publish: [],
  mac: {
    ...upstream.mac,
    identity: '-',
    target: [{ target: 'dmg', arch: ['arm64'] }]
  },
  dmg: { ...upstream.dmg, artifactName: 'lumyne-orca-macos-arm64.dmg' },
  async afterPack(context) {
    await upstream.afterPack(context)
    const resources = join(context.appOutDir, `${productName}.app`, 'Contents', 'Resources')
    const launcher = join(resources, 'bin', 'orca')
    const content = readFileSync(launcher, 'utf8')
    const old = 'ELECTRON="$CONTENTS/MacOS/Orca"'
    if (!content.includes(old)) {
      throw new Error('Upstream macOS CLI launcher layout changed')
    }
    writeFileSync(launcher, content.replace(old, 'ELECTRON="$CONTENTS/MacOS/Lumyne Orca"'))
    const marker = join(resources, 'lumyne-local-candidate')
    if (existsSync(marker)) {
      throw new Error('Duplicate Lumyne candidate marker')
    }
    writeFileSync(marker, 'Local macOS build\n', { flag: 'wx' })
  }
}
