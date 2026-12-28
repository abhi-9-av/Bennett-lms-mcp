# Changelog

## v3.0.0

Plan the week from calendar and dashboard deadlines, check assignment submission states, and export a local iCalendar file. The planner flags missing sources and ambiguous dates. All 15 earlier tools are still available.

## v2.0.0

The desktop ZIP includes prebuilt JavaScript, platform launchers and a guided setup for JSON clients, VS Code, Codex and local plugins. Setup installs runtime dependencies and Chromium. Existing MCP tools remain compatible.

## v1.5.0

Produce a portable desktop folder from the same checked files as the npm tarball, with Windows and Unix launchers and locked runtime dependencies.

## v1.4.0

Interactive setup now offers a client menu, verifies the MCP connection and asks before a JSON file is changed. Noninteractive setup still prints JSON.

## v1.3.0

Add opt-in connect, disconnect and rollback commands for strict JSON files. Preserve unrelated client settings and refuse to replace unmanaged entries.

## v1.2.0

Generate JSON for standard MCP clients or VS Code and TOML for Codex. Configuration is printed locally without editing client settings.

## v1.1.0

Added one-command setup, generated desktop client JSON, local plugin launching without a global npm install, and a Windows, macOS and Linux test workflow.

## v1.0.0

First stable local release with 15 MCP tools, two resources and two prompts. Added pre-release package checks, student setup guidance, and filtering of sensitive URL parameters in tool results.

## v0.6.0

Course lists and searches now follow supported Moodle pagination controls and warn about incomplete scans. Page requests distinguish HTTP failures from empty results.

## v0.5.0

Added an installable CLI with offline browser checks, a package file allowlist, local plugin manifests and an optional weekly study skill.

## v0.4.0

Added course assignment tracking with explicit unknown statuses, and batch downloads with per-file results and no overwrites.

## v0.3.0

Updated the HTML parser and validation dependencies. Improved browser session privacy, batch requests and download handling. Requires a supported Node.js version listed in package.json.

## v0.2.0

- Grade reports keep the grade and the contribution to the course total in separate fields.
- Dashboard deadlines use India Standard Time when Moodle provides a Unix timestamp without a date heading.
- Calendar and dashboard results keep separate deadlines when dates, courses or event types differ. Exact duplicates still merge.
- File downloads validate each redirect against the configured LMS origin and stop after ten redirects. External file hosts are unsupported.

The 13 tools, two resources and two prompts keep their existing interfaces. To update a local checkout, run `git pull --ff-only`, `npm ci` and `npm run build`, then restart the MCP client.

## v0.1.0

Initial release of the local Bennett iLearn MCP server.
