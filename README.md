# Bennett LMS MCP

Use your MCP client to check Bennett iLearn deadlines, track assignments, find lecture slides and read grade reports. This is an unofficial student project. Each student signs in through a separate local Chromium profile.

**17 tools · 2 resources · 2 prompts** · [Release notes](CHANGELOG.md)

## Plan your week

> Show the next seven days of coursework. Separate submitted work, drafts and anything I need to verify.

> Export my next 14 days of deadlines for Calculus to a local calendar file.

The planner reads the visible Moodle calendar and dashboard. It sorts explicit times in India time, keeps earlier events from today marked as past, and moves confirmed submissions to a separate list. Dates without a reliable day and time appear under `review`, outside the dated agenda. The planner checks up to 20 distinct linked assignments per request. A failed lookup stays unknown. Other activities such as quizzes have no submission check.

The optional calendar export writes a new `.ics` file in the downloads folder. Import it into your calendar app to see deadlines as point-in-time events. The file includes course and event titles, times and identifiers, and omits LMS links, grades and submission details. Keep it private. Future items with unknown status are included. Past, submitted and ambiguous items are skipped. Export is a snapshot and does not update earlier imports or send anything to a calendar service.

## Quick start

1. Install [Node.js with npm](https://nodejs.org/). We recommend Node 24.15+ in the 24.x line. Node 22.22.2+ in the 22.x line and Node 26+ also work.
2. [Download the v3 desktop ZIP](https://github.com/abhi-9-av/Bennett-lms-mcp/releases/download/v3.0.0/bennett-lms-mcp-3.0.0-desktop.zip). Extract the entire folder to a permanent location. Use the desktop asset for a prebuilt installation.
3. On Windows open **Setup.cmd**. On macOS open **Setup.command**. On Linux, or to start from a terminal on any platform, run the command below inside the extracted folder.

```sh
npm run setup
```

The first setup needs internet access. It installs runtime dependencies and Playwright Chromium, checks that the browser opens with a temporary profile, then verifies the connection to all 17 tools. A configured browser override skips the Chromium download. The source checkout also builds TypeScript during setup.

**Choose your client** in the menu. Press Enter to print settings. Writing a personal JSON file requires a path and confirmation. For unattended setup use `npm run setup -- json`, `npm run setup -- vscode` or `npm run setup -- codex`. To reopen the menu without reinstalling, run `node dist/src/index.js --wizard`.

### Connect your client

Use one connection per browser profile. Running two servers with the same profile can cause a lock.

- **Standard JSON or VS Code** — Add the printed entry under `mcpServers` or, for VS Code, `servers`. If the wizard already wrote your settings, just restart the client.
- **Codex** — Merge the printed TOML into your personal `config.toml` and restart the client. Keep generated paths private.
- **Local Agent Plugin** — Load the prepared folder containing `plugin.json` in a client that supports [Agent Plugins 1.0 stdio](https://agent-plugins.org/specification). Keep Node on the client PATH. The plugin includes the [weekly study skill](skills/weekly-study/SKILL.md). If the client copies the folder without its dependencies, use the client configuration instead.

Ask the assistant to run `lms_open_login`. Sign in directly in the browser window, including any MFA checks. After the window closes, ask for `lms_check_session` and then `lms_list_courses`.

### Client formats

From the prepared folder, print only the settings you need. These commands work even if your editor cannot find Node on its PATH. Keep generated paths out of shared project settings.

| Client | Command | Destination |
|---|---|---|
| [Codex](https://developers.openai.com/codex/mcp/) | `npm run --silent config -- codex` | Add the TOML block to your personal Codex `config.toml`, replacing an existing Bennett block if present. |
| [VS Code](https://code.visualstudio.com/docs/agent-customization/mcp-servers) | `npm run --silent config -- vscode` | Open the user MCP configuration and merge the entry under `servers`. |
| Other JSON clients | `npm run --silent config -- json` | Use the client’s personal configuration under `mcpServers`. |

### Upgrade or remove a JSON connection

To manage a personal settings file explicitly, close the client first. In your prepared folder, replace the quoted path below with your own file. For VS Code, use `vscode` instead of `json`.

```sh
node dist/src/index.js --connect "path/to/settings.json" json
```

Run the same command from the new version to upgrade. Substitute `--disconnect` to remove the entry or `--rollback` to undo the last change. Keep the previous folder for rollback. Only strict JSON is supported. The command reformats the file and refuses manually edited Bennett entries. It keeps one prior Bennett entry under `~/.bennett-lms-mcp/registrations`. Other servers, downloads and saved login state stay in place. For Codex, manage the printed TOML block manually.

### Troubleshooting

| Symptom | What to do |
|---|---|
| Need the JSON again | Run `npm run --silent config` in the prepared folder. |
| Moved the folder or changed Node installations | Regenerate the JSON and update the client. |
| Browser launch fails | Run `npm run doctor`. Check any browser override or run `npx playwright install chromium` and retry. |
| PowerShell blocks npm.ps1 | Run `npm.cmd run setup` instead. |
| Folder or profile is locked | Close other instances of this server before retrying. |
| Client cannot find the plugin command | Use the generated JSON, which contains the full Node and server paths. |

### Try it

- “Check my deadlines and show which assignments are still drafts. Flag anything you couldn't verify.”
- “Find slides on recursion across my courses. Show the file names before downloading.”
- “Show my grades with each item's contribution in a separate column.”

## Privacy and limits

- Only use an account you are authorized to access. Never paste login credentials, cookies or MFA codes into chat. Keep the browser profile, session state and downloaded files private.
- The server runs locally. Your MCP client receives tool outputs, which can include grades, names, forum content, file paths and assignment details. Check your client's data settings before connecting. This project has no analytics or hosted account service.
- Use `lms_logout` to clear saved session cookies and the state file. Downloads remain on disk. Local logout does not revoke an identity provider's active sessions.
- Treat LMS text and files as untrusted. Review downloads before opening. The server has no submission or posting tool. Visiting a page can still record activity on Moodle.
- Course scans reflect the current Moodle view. Supported next-page controls are followed for up to 20 pages. Filters, collapsed sections, custom themes and dynamic loading may hide content. Check important dates and submissions in iLearn. Timestamp fallback uses India Standard Time.
- Batch downloads accept up to ten LMS resource or direct file links. File size limits apply per file and Playwright can buffer the response before the size check.
- Report issues with synthetic examples. Remove names, roll numbers, signed links and personal paths. Never attach browser data, raw LMS pages or private logs.

## Capabilities

### Tools (17)
- `lms_study_plan` — Read the agenda, confirmed submissions, dates needing review and coverage warnings. Optional `days` from 1 to 31 defaults to 7 including today. Optional `course` filters by displayed course name.
- `lms_export_calendar` — Save a fresh local iCalendar snapshot with the same filters. Reports the filename and skip counts. Writes nothing when there are no eligible events.
- `lms_track_assignments` — Checks visible assignments by numeric course ID. Follow `nextOffset` for more pages. Unknown states require manual verification.
- `lms_download_files` — Saves up to ten selected file or resource URLs. Skips duplicate URLs and reports failures in input order.
- `lms_check_session` — Checks if the saved session is authenticated to Bennett LMS.
- `lms_open_login` — Opens a visible browser window at `/login/index.php` for manual sign-in (supports SSO/MFA), returning immediately and saving session cookies automatically upon login.
- `lms_logout` — Clears saved session cookies and storage state (`storage-state.json`).
- `lms_list_courses` — Lists enrolled courses (supports optional `query` filter).
- `lms_get_course_content` — Extracts sections, materials, assignments, quizzes, and forums for a course (`sectionFilter`, `typeFilter`, `includeEmptySections`).
- `lms_search_courses` — Searches activities and resources across all enrolled courses by keyword and/or activity type.
- `lms_get_upcoming_deadlines` — Fetches upcoming calendar and dashboard timeline deadlines.
- `lms_get_grades` — Fetches overall course grades or detailed grade items for a course.
- `lms_get_assignment` — Extracts structured assignment instructions, due dates, submission/grading status, feedback, and attachment URLs.
- `lms_get_forum` — Lists forum discussions or reads all posts inside a discussion thread.
- `lms_read_page` — Reads clean text, links, and embedded file/external URLs from any `lms.bennett.edu.in` page.
- `lms_download_file` — Downloads course files (automatically unwrapping `/mod/resource/view.php` pages to underlying `pluginfile.php` files) into `~/.bennett-lms-mcp/downloads`.
- `lms_list_downloads` — Lists downloaded files in `~/.bennett-lms-mcp/downloads`.

### Resources (2) & Prompts (2)
- Resources: `bennett-lms://status`, `bennett-lms://downloads`
- Prompts: `weekly-study-briefing`, `course-deep-dive`

## Updating from v1 or v2

Keep the old folder while you set up the new version. Close the old server before testing v3. For a manually configured client replace just the old Bennett entry with the new output. To revert, point it back to the previous folder. Session files and downloads remain in the same location. For wizard-managed entries see [upgrade or removal](#upgrade-or-remove-a-json-connection).

## Release verification

Each desktop release includes `SHA256SUMS`. Compare the ZIP's hash with the corresponding line before extraction using `shasum -a 256` on macOS, `sha256sum` on Linux, or `Get-FileHash` in PowerShell. The accompanying npm tarball is for local installation with npm. It requires a compatible browser. The source development commands below apply to a full repository checkout.

## Development

On macOS or Linux with the zip utility, run `npm run release:files` in a clean checkout after installing dependencies. The command produces a desktop ZIP, npm tarball and checksums in an isolated directory under `.release`.

`npm run desktop` creates an isolated distribution folder under `.release`. It includes prebuilt JavaScript, the plugin, launchers and a lockfile. Run `npm run test:desktop` after building to install and test a fresh copy. The portable folder needs Node and network access on first setup, but no TypeScript installation.

Run `npm run verify` from a checkout after setup. It builds the server, runs unit and MCP tests using a local Moodle mock, checks package contents, queries npm advisories and tests Chromium startup. No university account is needed. To build a local installable archive use `npm pack`. The package includes compiled server files, plugin metadata, the skill and documentation.

## Environment Variables (Optional)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `LMS_BASE_URL` | `https://lms.bennett.edu.in` | Target Moodle origin |
| `LMS_PROFILE_DIR` | `~/.bennett-lms-mcp/profile` | Persistent Chromium profile directory |
| `LMS_STATE_FILE` | `~/.bennett-lms-mcp/storage-state.json` | Saved Playwright session cookies/storage state |
| `LMS_DOWNLOADS_DIR` | `~/.bennett-lms-mcp/downloads` | Destination folder for `lms_download_file` |
| `LMS_HEADLESS` | `true` | Set `false` to run regular tool calls visibly |
| `LMS_BROWSER_CHANNEL` | *(unset)* | Playwright channel override (e.g. `chrome`) |
| `LMS_EXECUTABLE_PATH` | *(unset)* | Custom browser binary path |
| `LMS_TIMEOUT_MS` | `30000` | Navigation/request timeout in milliseconds |
| `LMS_MAX_DOWNLOAD_MB` | `100` | Maximum download file size in MiB |
