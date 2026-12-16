# Contributing to Pulse

When reporting a bug, include your Pulse version, operating system and the steps that triggered the problem. Remove usernames, personal paths and network details from logs.

## Making changes

1. Fork the repository and create a branch for your change.
2. Use Node.js 24 and run `npm ci`.
3. Add interface text in both languages to `src/language.ts`. Keep system operations in `electron/core/` and validate IPC arguments in `electron/core/routes.ts`.
4. Run `npm run check`, `npm test` and `npm run build`. If you changed a profile schema, run `npm run schema` and include the generated JSON.
5. Describe your changes, the platforms you tested and any known limitations in the pull request.

Test permission errors, failed writes and rollback. Use temporary directories for file tests. Automated tests must leave real system settings and running applications untouched.

## Adding profiles

Hardware-aware presets belong in `profiles/presets/`. Use a unique ID, English and Turkish descriptions and the [preset schema](profiles/presets/schema.json).

Executable-specific profiles belong in `profiles/community/`. Use a filename and graphics options supported by the [community schema](profiles/schema.json). Keep commands, absolute paths and process lists out of profile data.

For performance comparisons, include the game version, hardware, resolution, graphics settings and measurement method.
