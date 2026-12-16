# Pulse

Pulse is a desktop app for checking hardware usage, switching Windows power plans and configuring game launches. I built it to keep the settings I use before starting a game in one place.

The interface is available in English and Turkish. Pulse stores settings locally and requires no account.

## Run on Windows

1. Open **Releases** and download `Pulse-2.1.0-Windows-x64.zip`. GitHub's automatic source archives contain the code only.
2. Extract the ZIP and open `Pulse-2.1.0-x64.exe` as a standard user. The portable build is unsigned.
3. In **Overview**, select **Check modules** to see which hardware readings and settings are available.

Use administrator mode only for settings that require it. Return to standard user mode to launch games, edit game files or use Pulse Master.

## Power plans

The **PC engine status** panel shows the active Windows plan. The percentages below are processor state limits. Actual CPU usage and clock speed depend on workload and hardware.

| Mode | Plugged in | On battery | CPU boost |
| --- | --- | --- | --- |
| Performance | 100% | 50–100% | Enabled |
| Normal | Windows Balanced settings | Windows Balanced settings | Plan default |
| Power saver | 5–75% | 5–60% | Disabled |

Only installed plans are selectable. **Normal** switches to Balanced. Use **Restore previous plan** to return to your recorded settings, including a custom plan. Performance mode can increase heat and power consumption.

## Pulse Master

Open **Overview → Pulse Master → Review apps**. Uncheck anything you want to keep open. Save your work before choosing **Close selected apps**.

Pulse sends a normal close request to supported applications in your session. It skips protected apps and system services. Some apps may prompt you to save changes or continue running in the system tray. Pulse lists any closures it could not confirm. The reported memory change includes other system activity.

## Game profiles

Add the game's executable under **Game Presets**, review the settings and enable **Apply on launch**. Pulse tracks the process it starts. If you select a launcher that exits before the game does, session controls may end early.

The 12 built-in profiles estimate memory budgets and worker counts from available hardware data. Some profiles provide recommendations and session controls only. DXVK settings require a compatible DXVK installation. Results vary by game, hardware and driver.

## Restoring settings

Pulse saves supported changes in `.pulse.bak` files. Use **Restore** beside a setting or **Revert all system tweaks** to restore recorded changes. Some changes require a restart. Externally modified values may need manual review.

Cache deletion and TRIM cannot be undone. Reopen closed apps manually.

## Development

Use Node.js 24 and npm. From the repository root, run the following commands.

```sh
npm ci
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm run check` | Check TypeScript types |
| `npm test` | Run the test suite |
| `npm run schema` | Regenerate profile schemas |
| `npm run build` | Compile the app |
| `npm run dist` | Package the app in `release/` |

Windows x64 is the primary target. Linux support is experimental. The Windows power panel and Pulse Master are unavailable on Linux. Privileged operations have not been tested across all configurations.

[Release notes](docs/v2.1.0.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Architecture](ARCHITECTURE.md) · [MIT license](LICENSE)
