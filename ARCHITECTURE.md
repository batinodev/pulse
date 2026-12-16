# Pulse architecture

The sandboxed renderer uses a context-isolated preload. The main process rejects foreign frames, serializes requests and validates arguments in electron/core/routes.ts. Responses carry success, a message identifier and a state snapshot. The renderer translates identifiers when rendering. Native diagnostic text is retained for troubleshooting.

Startup and manual health checks validate request schemas, inventory hardware and read setting values. These checks do not launch games, force elevation, change OS settings or delete files. A successful read does not establish write permission.

## Modules

- engine records power plan and processor policy changes in engine.pulse.bak. It verifies the active GUID and reads AC and DC policy values back from Windows.
- master filters supported windows by session, owner, protection state and process identity. It requests a normal window close and checks which processes still exist.

- hardware and system collect inventory, samples, game discovery and cache maintenance.
- calibration validates data-only profiles in profiles/presets. tests/schema.ts generates both profile schemas.
- tuning builds platform-specific settings and journals original and applied values in system.pulse.bak in the Electron user data folder. Restore rejects unexpected external changes. Unreachable devices or inactive power plans may need to be reconnected or reactivated first.
- memory manages Windows pagefile configuration. standby handles a one-shot memory maintenance request.
- files preserves the original dxvk.conf bytes next to the target, checks the applied digest on restore and refuses to overwrite an existing backup.
- session uses a same-user application allowlist and checks process identity before suspending an app. A child process holds a Windows process handle or a Linux pidfd and releases on standard input closure. The Windows affinity helper uses the same lifetime. timer manages the timer helper.
- Session power overrides and temporary files are cleaned up on normal session exit. A forced shutdown can leave these behind. Persistent rollback checks are per setting and do not constitute an atomic system transaction.

## Tests

Run npm test for live sampling, profile validation, calibration limits, IPC input contracts, localization pairs, isolated file operations and journal recovery. OS mutations and third-party game behavior require separate platform integration testing.
