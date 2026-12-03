---
name: lumyne-orca
description: Install, inspect, or update Lumyne Orca desktop and use the matching Orca CLI when asked.
---

Resolve the actual installed Skill and use its `.runtime/bin/orca-cli.mjs`
through Node 22 or newer. Use `capabilities --json` to discover operations and
use `doctor --json` to diagnose unavailable desktop or runtime components.

For installation or updates, establish the requested channel and authorization,
check the installed path and version, then use the matching management action.
Read back the version and report pending restart, ownership conflicts, or
verification failures using the actual status. Keep unmanaged installations
and active sessions intact.

For an original Orca command, use `orca-cli orca` followed by its arguments and
consult the bundled launcher help. Lumyne operations use the `lumyne` group.
