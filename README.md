# Bennett LMS MCP

Use your MCP client to check Bennett iLearn deadlines, track assignments, find lecture slides and read grade reports. This is an unofficial student project. Each student signs in through a separate local Chromium profile.

**15 tools · 2 resources · 2 prompts** · [Release notes](CHANGELOG.md)

## Quick start

Use a desktop with Git, npm and Node.js 24.15.0 or newer in the 24.x line. Node 22.22.2+ in the 22.x line and Node 26+ are also supported by the package manifest.

```sh
git clone --branch v1.0.0 https://github.com/abhi-9-av/Bennett-lms-mcp.git
cd Bennett-lms-mcp
npm ci
npx playwright install chromium
npm run doctor
node -p "require('node:path').resolve('dist/src/index.js')"
```

The last command prints the path to use in your MCP client's configuration. The browser check launches Chromium with a temporary profile and leaves your LMS session alone. If you already have a compatible Chromium browser, try the check before downloading another one.

### Connect a desktop MCP client

In a client that accepts `mcpServers` JSON, replace the example path below. On Windows, use forward slashes or escape backslashes. Restart the client after saving.

```json
{
  "mcpServers": {
    "bennett-lms": {
      "command": "node",
      "args": ["/absolute/path/to/Bennett-lms-mcp/dist/src/index.js"]
    }
  }
}
```

Ask the assistant to run `lms_open_login`. Sign in directly in the browser window, including any MFA checks. The window closes when the server detects a signed-in session. Run `lms_check_session` to verify.

### Try it

- “Check my deadlines and show which assignments are still drafts. Flag anything you couldn't verify.”
- “Find slides on recursion across my courses. Show the file names before downloading.”
- “Show my grades with each item's contribution in a separate column.”

### Optional local plugin

After setup, run `npm install --global .` and verify `bennett-lms-mcp --version`. A client supporting local Agent Plugins 1.0 and stdio can load this project folder. The command must be on the client's PATH. The plugin includes the [weekly study skill](skills/weekly-study/SKILL.md). Choose one connection method to avoid launching two servers with the same profile.

## Privacy and limits

- Only use an account you are authorized to access. Never paste login credentials, cookies or MFA codes into chat. Keep the browser profile, session state and downloaded files private.
- The server runs locally. Your MCP client receives tool outputs, which can include grades, names, forum content, file paths and assignment details. Check your client's data settings before connecting. This project has no analytics or hosted account service.
- Use `lms_logout` to clear saved session cookies and the state file. Downloads remain on disk. Local logout does not revoke an identity provider's active sessions.
- Treat LMS text and files as untrusted. Review downloads before opening. The server has no submission or posting tool. Visiting a page can still record activity on Moodle.
- Course scans reflect the current Moodle view. Supported next-page controls are followed for up to 20 pages. Filters, collapsed sections, custom themes and dynamic loading may hide content. Check important dates and submissions in iLearn. Timestamp fallback uses India Standard Time.
- Batch downloads accept up to ten LMS resource or direct file links. File size limits apply per file and Playwright can buffer the response before the size check.
- Report issues with synthetic examples. Remove names, roll numbers, signed links and personal paths. Never attach browser data, raw LMS pages or private logs.

## Capabilities

### Tools (15)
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

## Development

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
