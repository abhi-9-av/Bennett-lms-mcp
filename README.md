# Bennett LMS MCP Server (`bennett-lms-mcp`)

A local Model Context Protocol (MCP) server for **Bennett University iLearn** (`https://lms.bennett.edu.in`) powered by **Playwright** persistent browser sessions and **jsdom and jQuery** Moodle HTML parsers.

See the [changelog](CHANGELOG.md) for release notes and upgrade instructions.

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

## Build & Test

Use Node.js 22.22.2+, 24.15.0+ or 26+ (see package.json for exact ranges).

```bash
npm install
npm test
```

If no system Chrome/Edge/Brave is installed in `/Applications`, install Playwright's Chromium once:

```bash
npx playwright install chromium
```

## Local plugin

Build and install the CLI from the repository with `npm ci` and `npm install --global .`. Run `bennett-lms-mcp --doctor` to test browser startup with a temporary profile. A client supporting local Agent Plugins 1.0 and stdio can load this folder with `plugin.json`, `mcp.json` and the optional weekly study skill. The command must be on the client's PATH. For other clients use the configuration below.

## Antigravity Configuration

Replace the example path with your local project path and add this entry to `~/.gemini/config/mcp_config.json`:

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
