# Installation

Resolve the current Agent's Skill directory and registration method. Use
`orca-cli skill source --json` and install into that Agent's resolved target
with `orca-cli skill install --target <skill-directory> --json`. Verify
`skill status` and refresh the host's discovery. CLI acquisition alone is an
incomplete Agent install. The managed Skill contains its own CLI runtime.

Use `orca-cli app install --yes --json` when authorized to install the desktop
app. Verify its path, installed version and original launcher with
`orca-cli app status --json`.
