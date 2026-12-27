# @hyzyn/dsh-search

[中文](README.md) | English

> The DSH sidebar “Global Search” entry (**⌘ / Ctrl + K** also opens it): a command-palette-style search that finds past sessions, Prompts, MCP tools, and settings in one place.

## Features

- **Local cache renders first**: no request, zero latency — the cache paints results first, then remote results fill in.
- **Four target classes in one palette**: past sessions, Prompts, MCP tools and settings panels, shown in groups.
- **Keyboard first**: open it with ⌘/Ctrl+K; a row = icon + title (with an optional subtitle) + metadata on the right + a shortcut chip.
- **Results jump directly**: hit a result and go, without first working out "which settings page does this live on".

![Global Search plugin](https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-search.png)
![Global Search results (recent sessions / past sessions / Prompts / MCP tools / settings groups)](https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-search-query.png)

## Panel behavior

**Content on open** (no request, zero latency):

- **Recent**: the recent sessions in the browser-side `ctx.sessions.list` snapshot (empty sessions and subagent sessions are filtered out), with a relative time on the right; up to 8 rows (`RECENT_SESSION_LIMIT`), the same limit for the empty query and for searching, with `⌥/Alt + digit` shortcuts on the first 8;
- **Quick actions**: new session / open folder / open settings / hide (show) the sidebar entry — the row does not appear when the target is missing (for example, when the directory picker plugin is not installed);
- **Settings**: the top-level settings categories are taken **live** from the `settings.section` slot of the client slots registry — categories registered by third-party plugins such as Skins / Pets / Sidebar cards / Web plugins / Creative workshop / Usage stats / Session archive management also appear, in the same order as the settings window navigation; the in-row keywords and descriptions are filled in by the host's `/api/dsh-search/catalog` directory. When the host does not have that route (the host itself is an older build), or the slots service is unavailable, it falls back to the directory, and then to the client-side fallback list of the four built-in official categories.

**After a keyword is typed**: local candidates (recent session titles, quick actions, the settings directory) are filtered and redrawn instantly, while `/api/dsh-search/query` is requested asynchronously to fill in the host's full-text hits:

- **Past sessions**: searches the messages you sent and assistant replies, not injected context, reasoning, tool arguments or tool results. Opening a result targets the matching event first. If that fails, Search scrolls up through earlier messages, looking for all terms in a single message and keeping quoted phrases together. It prefers a match that includes the excerpt. If it cannot locate a match within the time limit, it tries to restore the scroll position and shows a notice. A title-only match in Recent simply opens the session;
- **Prompts**: reads the managed block of `~/.dsh/prompts.yml`; clicking jumps to the “Prompt Management” settings card (when it cannot jump there, it falls back to copying the snippet);
- **MCP tools**: tools with the `mcp__` prefix, showing the owning server on the right; clicking jumps to the “MCP Server Configuration” card;
- **Settings**: matched locally by title / keyword / description (including plugin cards).

**How a jump finds the settings window** (two host generations; pinned by `packages/search/test/settings-entry.test.ts`):

| Host | The settings entry at the sidebar foot | The route this plugin takes |
| --- | --- | --- |
| ≤0.2.0 | `button[aria-haspopup="dialog"]`, one click opens the window | Click it |
| ≥0.2.1 | The account menu (`aria-haspopup="menu"`, accessible name “账号菜单”), with **the settings window as its first item** | Open the menu → click “Settings” |
| any | The host provides a `shortcuts` service (with `settings.open`) | `invoke` the command directly, independent of DOM shape |

When the settings window is already open, `settings.open` is not invoked again — with `modal === "settings"` that command means “close the topmost modal”, so repeating it would close the window the user just opened. The window itself is identified by `data-shortcut-modal="settings"`, not by “any `role="dialog"` on the page” (approval prompts and attachment previews are dialogs too).

## Sidebar entry

The entry is a **standard host panel row** (`sidebar.panellist`): by default it sits in the panel navigation right below the “Plugins” row (the same slot as “Today's digest / Terminal / Containers”), and **clicking it opens the command palette overlay** — the same view as ⌘/Ctrl + K. The host renders that row, so **unpin / move to More / ordering are all the host's job**; third-party sidebar managers that recognise panel rows pick it up as well (issue #33).

- One id (`dsh-search`) registers both the sidebar row and the keyed `main` page — the host dispatches by id, and a mismatch shows up as “clickable, but nothing happens”;
- The `main` page is just a **launcher**: the moment it is selected, the palette opens and the panel selection is handed back to the conversation (a host panel row only has “select a main page”, with no hook for “run an action on click”). The session view is remounted once as a result — drafts and focus are unaffected in practice;
- Registered with `order: 4`: right after the fixed “Plugins” panel (order 0) and before the official panels; the kit family order is Today's Worth Reading 2 → Global search 4 → Terminal 6 → Containers 8;
- **Fallback for older hosts**: on a host without the `slots` service (or without these two slots) the entry falls back to the plugin-drawn row that opens the same palette — the entry never disappears because a slot is missing (the wait window is 1.5s; a late slot swaps the drawn row for the host row instead of showing two);
- **Putting it away**: palette → **Hide sidebar entry** under “Quick actions” (the same row then reads **Show sidebar entry**). Hiding **unregisters the host row** and removes only that row: the shortcut, the palette and the routes all keep working;
- The preference is **per browser**: `localStorage` key `dsh-search:sidebar-entry` (values `shown` / `hidden`), applied immediately without a page reload or host restart. The Web build and the desktop build on the same machine each keep their own copy, and it does not follow you to another browser; it is a **UI preference**, not plugin configuration;
- When storage is unavailable (private mode / quota exhausted) the toggle still applies and reports “could not be saved”, returning to the previous state after a reload;
- Reading only accepts `hidden`: a missing value, a junk value or a read failure all mean “shown”, so the entry never disappears because one read failed;
- Other open tabs follow along through the `storage` event.

## Keyboard

| Key | Action |
| --- | --- |
| ⌘/Ctrl+K | Open (focuses the input when already open) |
| ↑ / ↓ | Move the highlight through all candidates (the first item is selected by default) |
| ↵ | Open the highlighted item |
| esc | Close |
| ⌥/Alt + 1…8 | Open the Nth "Recent" session (capped at 8, see `RECENT_SESSION_LIMIT`) |
| ⌥/Alt + N / O / , | New session / open folder / open settings |

Moving the mouse brings the highlight to the row under the pointer; the keyboard and the mouse share a single selection state.

## Routes

Loopback requests keep the local loopback + same-origin fence (the host auth check is not consulted). Every other request (behind a reverse proxy, or a `--trusted-host` name) goes through `kit.admitRoute`: only an **owner** identity admitted by the host is accepted — the plugin route handler receives the host's admitted `peer` as its third argument, and when no `peer` is passed, kit asks `connection.admit` (the same Host/Origin fence plus browser session). Missing sign-in gets 401, an untrusted Host 403, a restricted identity (for example a session issued by the remote-access plugin) 403, and an unavailable host authentication service 503. Older hosts without `admit` fall back to `connection.requestRejection`; when neither exists (a stripped-down host) the loopback fence's 403 still applies:

- `GET /api/dsh-search/query?q=<keyword>` — returns `{ sessions, prompts, tools, panels }`. With history search enabled, nonempty queries also return `sessionStatus`: `complete`, `indexing`, `partial`, `failed` or `unavailable`. Session hits may include an event sequence `seq`, a message `field` and UTF-16 highlight ranges `highlights` within the snippet
- `GET /api/dsh-search/catalog` — returns `{ panels }`: the currently available settings panel directory (with `titles` / `keywords` / `description`), used by the browser half for "content on open" and instant filtering

**When adding a plugin card, remember to update `PANEL_DIRECTORY`** (`src/index.ts`): that directory is
**hard-coded**, and plugin cards are shown or hidden by the `registryName` gate according to whether
their settings namespace is registered. Miss one line and the result is "the plugin is installed and
its card is in Settings, but global search cannot find it" — `docker` was missed once (caught on a
real machine); `packages/search/test/panel-catalog.test.ts` now pins the presence of the plugin cards.

## Installation

```bash
pnpm --filter @hyzyn/dsh-search build
dsh plugin --profile web add link:$(pwd)/packages/search
```

The plugin's own row is mounted by `insert: { id: global-search, name: '@hyzyn/dsh-search' }` in `cordis.patch.yml`; the browser half adds the Global Search entry below "New Session" in the sidebar.

## Configuration

```ts
interface Config {
  /** Disable the whole plugin (no routes registered, no GUI injected). Defaults to true. */
  enabled?: boolean
  /** Maximum number of results per category. Defaults to 8. */
  maxResults?: number
  /** Whether to search past sessions. Defaults to true. */
  includeSessions?: boolean
  /** Whether to search Prompts. Defaults to true. */
  includePrompts?: boolean
  /** Whether to search MCP tools. Defaults to true. */
  includeMcpTools?: boolean
  /** Whether to search settings panels. Defaults to true. */
  includePanels?: boolean
  /** Whether to inject the plugin capability announcement to the agent. Defaults to true. */
  announceToAgent?: boolean
  /** Maximum number of sessions for the fallback session scan: when the host FTS is unavailable, sessions are truncated to this many, most recent first, cap 500. Defaults to 80. */
  maxScanSessions?: number
}
```

## Visual preview

`scripts/preview.mjs` loads `client.js` into a pure static fixture page (`scripts/preview/harness.html`, which contains a fake host: module loader / fetch / sessions service), then renders scene-by-scene screenshots with headless Chrome — useful for walking through changes when tweaking styles:

```bash
pnpm --filter @hyzyn/dsh-search preview                          # all scenes (dark) → .preview/shots/
pnpm --filter @hyzyn/dsh-search preview -- --theme=light --out=shots-light
pnpm --filter @hyzyn/dsh-search preview -- --list                # list scenes
```

Scenes: `empty` (content on open), `query` (mixed results after a keyword is typed), `loading` (full-text search in progress). After the screenshot, the `empty` scene also runs a set of keyboard-contract self-checks (default selection / ↑↓ / ↵ / ⌥number / esc), and failures are printed with `⚠`. Chrome/Chromium is required on the machine (by default it looks for the playwright-cached Chrome for Testing; `CHROME_PATH` can be used to point at another one).

## Notes

- The browser half depends on the core client `sessions` service (to read recent sessions and to open a session on click); by default the sidebar entry is **registered into the host's panel list** (`sidebar.panellist` + keyed `main`, see the “Sidebar entry” section), and on older hosts without those slots it falls back to the plugin-drawn row (in the panel navigation, right below “Plugins”, shaped like its neighbours); either way a click opens the same palette;
- "Click a session to open it" is **view navigation**: DSH 0.1.6 moved it to `uiWorkspace.openSession(id)` (the session domain's `sessions.open()` left the contract), while older hosts still go through `sessions.open()`. An implementation that only knows the legacy call turns a click into "cannot open a session in this environment" on a new host — indistinguishable from "nothing happened";
- Closing the panel restores focus, but **skips elements inside the sidebar entry** (the entry's `focusin` is the open path, so restoring focus there would mean "closed it only for it to pop straight back"), and blocks the entry's focusin within 250ms as a fallback;
- "New session" calls the GUI's own `uiWorkspace.startSession()` first (reuse the current workspace's empty session → create → select, all in one step); when that service is unavailable it falls back to clicking the sidebar "New Session" button, and only as a last resort does it call `sessions.create()` + `sessions.open()` itself — create without open shows up as "clicked but nothing happened";
- "Open folder" is located by the aria-label of the sidebar "Add workspace" button; when the directory picker plugin is absent the button does not exist, and the row is hidden automatically;
- The settings directory is built into the host half: the panels that are always present officially (General Settings, Models, Plugins, Agent presets, Plugin marketplace, Terminal, Agent loop, Web search) are always searchable; plugin cards are filtered by the plugins currently loaded in the host;
- On the 0.4.0 line (since `0.4.0-alpha.2`), Search prefers the standalone `sessionSearch` index. The palette shows available results and indicates incomplete history coverage. Automatic retries are limited and run only while the host confirms indexing is in progress. The selected item stays selected if it is still in the refreshed list. Changing the query or closing the palette cancels retries. Once retries stop, re-enter the query to try again. Other categories still work when history search is unavailable;
- If the standalone index is unavailable, search falls back to `sessionQuery`. Its full-text index supplies candidates only. Search matches the current message text from `readSurface` and builds fresh snippets, excluding superseded messages. If the older index is also unavailable (for example, `openAt: "never"`), search scans only the most recent visible sessions (`maxScanSessions`) and shows hits in reverse chronological order. It never shows flattened text it cannot verify against structured messages;
- Each request checks visibility anew. Archived sessions do not count against the history limit. The plugin does not cache session text, results or visibility lists across requests, so repeated fallback scans reread the messages. Prompt parsing still uses a file fingerprint cache.
