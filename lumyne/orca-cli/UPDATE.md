# Updates

Send the current Agent: “Use `@lumyne/orca-cli` to check and update Lumyne Orca.”

Use `orca-cli app check --json` to inspect the desktop update. After approval,
use `orca-cli app update --yes --json` and read back the installed version.
For CLI changes, resolve the current Agent's existing managed target before
getting the new package and reconcile that target using `skill update`.
Refresh Skill discovery and verify the new target-owned executable and receipts.
