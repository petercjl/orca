# Lumyne Orca on macOS

The current milestone targets Apple Silicon. Use the pinned upstream Node,
pnpm and Bun versions in the [development guide](../docs/development.md).

## Dev

Install the upstream dependencies, including the mobile workspace, then run
`node lumyne/dev.mjs`. Electron Vite reloads the development UI and uses the
`lumyne-orca-dev` profile.

## Packaged candidates

From the fork, run `node lumyne/build-mac-candidate.mjs 1.4.214-local.1 <new-output-dir>`.
The candidate bundles the upstream CLI and produces a manifest and ad-hoc-signed
DMG. Install and upgrade with `node lumyne/orca-cli/bin/orca-cli.mjs app install`
and `app update`, passing `--manifest <release.json> --app-path <test.app> --yes --json`.
Use an isolated app path for verification and a higher local version for the
second build. The packaged candidate has its own application identity and data
directory, and public update checks are disabled in this build mode.

Production release preparation requires signed and notarized assets and native
updater integration. The package metadata is private during development.
