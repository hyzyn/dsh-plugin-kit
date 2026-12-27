# @hyzyn/dsh-env

[中文](README.md) | English

> DSH's “Environment Variables / Secrets” card: manage `~/.dsh/env.yml` graphically (overridable with `DSH_ENV_FILE`); **secret plaintext goes into the official credential store by default**, so the env file never holds plaintext.

## Features

- **Secret values never enter the env file**: secret values are written into the official credential store (the refs of `~/.dsh/.credentials.yaml`) and the env file keeps only the manifest; the API never returns plaintext (`value: null`), the GUI renders a password field, and saving with an empty field keeps the stored value.
- **`js:` expressions are evaluated late by the host**: expressions such as `js:process.env.API_KEY` stay in the file and are evaluated by the host (the YAML `!!js` dialect, the same as dsh patch files), so secrets need not be hard-coded.
- **Saving writes into the current process**: the resolved values are written into the current process’s `process.env`, so the host and subsequently started child processes can use them at once — no restart needed.
- **Synchronous pre-injection at startup**: on a cold start, secrets held in the credential store (ref-managed) are already written into `process.env` before `apply()` returns, in time for other plugin entries to evaluate — MCP auth headers are written as `js:process.env.XXX`, and waiting for the asynchronous credential seam loses that race (symptoms: a card showing “not connected” / `ValidationError` plus “1 entry did not activate”).
- **The `dshEnvReady` service**: after the synchronous injection, `ctx.provide('dshEnvReady', { enabled, keys, at })` (keys only, never values); when the plugin is disabled it still provides `{ enabled: false }`. Consumers (e.g. codegraph's per-agent MCP mount) `ctx.inject` on it instead of relying on plugin load order. **Note**: it only guarantees that injection happens before consumers act; a hot-reload does not make an **already mounted** consumer (e.g. an already spawned MCP child process) re-sync its environment — that sync happens once, at startup — contract: [architecture.md § 5](../../docs/architecture.md#5-跨插件协作数据级复用不是代码依赖).
- **Storage fallback is all-or-nothing**: when the host has no credential seam or `secretsInCredentials` is turned off, the plugin falls back to “env-file-only storage” and never writes a half-migrated state.
- **Fences and file permissions are explicit constraints**: route admission = the local loopback fence ∪ an owner host session for non-loopback requests (a reverse proxy / `--trusted-host` requires a signed-in owner identity on the host); the env file is always 0600, and the docs explicitly warn against exposing the GUI port to untrusted networks through tunnels.

![Environment variables / secrets card](https://cdn.jsdelivr.net/gh/hyzyn/dsh-plugin-kit@main/docs/dsh-plugin-kit-env.png)

## Routes

Loopback requests keep the local loopback + same-origin fence (the host auth check is not consulted). Every other request (behind a reverse proxy, or a `--trusted-host` name) goes through `kit.admitRoute`: only an **owner** identity admitted by the host is accepted — the plugin route handler receives the host's admitted `peer` as its third argument, and when no `peer` is passed, kit asks `connection.admit` (the same Host/Origin fence plus browser session). Missing sign-in gets 401, an untrusted Host 403, a restricted identity (for example a session issued by the remote-access plugin) 403, and an unavailable host authentication service 503. Older hosts without `admit` fall back to `connection.requestRejection`; when neither exists (a stripped-down host) the loopback fence's 403 still applies:

- `GET /api/dsh-env/list` — lists all environment variables (secret entries have a null value and never return plaintext; `storage: refs` means the value lives in the official credential store, `file` means it stays in the env file)
- `POST /api/dsh-env/save` — saves the whole set (validates key names, de-duplicates, then writes back; an entry whose value is null keeps its stored value; secret values are automatically written into the credential store, and on write failure they stay in the file and `warnings` are returned)

## Installation

```bash
pnpm --filter @hyzyn/dsh-env build
dsh plugin --profile web add link:$(pwd)/packages/env
```

The plugin’s own line is mounted by `insert: { id: env-manager, name: '@hyzyn/dsh-env' }` in `cordis.patch.yml`; saving environment variables writes them into `process.env` immediately, with no host process restart.

## Configuration

Where the settings surface lives changes with the DSH version, but it is **always the same form** — the
per-generation landing spots and the four registration contracts live in
[conventions.md § client settings surface](../../docs/conventions.md#客户端设置面内联优先).

```ts
interface Config {
  /** Disable the whole plugin. Default false. */
  enabled?: boolean
  /** Whether to inject the plugin capability announcement to the agent. Default true. */
  announceToAgent?: boolean
  /** Whether to write resolved values into process.env on save/startup. Default true. */
  applyToProcessEnv?: boolean
  /** Whether secret values are stored in the official credential store (.credentials.yaml refs). Default true; when disabled, everything stays in the env file. */
  secretsInCredentials?: boolean
}
```

## Note

- The managed block is marked with `# --- dsh-env-manager managed ...`; the plugin rewrites only that block and leaves everything else exactly as it is. **Saving is refused when the end marker is missing**: a begin marker without its end marker means the block boundary is undefined and the write range cannot be determined; the card asks you to add `# --- end dsh-env-manager managed ---`, and not a single byte of the file is touched (the read side also reports `fileError`, so a save can no longer silently delete everything after the marker).
- **Credential-store migration**: on startup, secret entries that carry plaintext values are automatically migrated into the official credential store; it is idempotent and non-destructive — values are removed from the env file only for entries written successfully. Three kinds of entries stay in the env file: `js:` references, empty values (the official store rejects empty strings), and keys shadowed by the startup environment or already present in refs (**values the user stored through the official UI are not overwritten**).
- **Synchronous pre-injection at startup**: an entry with `secret: true` and no inline `value` keeps its value in the `refs` of `.credentials.yaml`. On startup the plugin reads that document **synchronously** (`$DSH_HOME/.credentials.yaml`, overridable with `DSH_ENV_CREDENTIALS_FILE`) and **writes** the values into `process.env`, so **they are in place when `apply()` returns** — that is the only reason `!!js process.env.X` MCP auth headers resolve on a cold start. **Precedence follows the host's seam**: when the same key exists both in the store and in the launch environment, the **stored** value is written (DSH `0.2.1-alpha.3` and later rank `$DSH_HOME/.credentials.yaml > inherited env > cwd/.env > $DSH_HOME/.env`; `0.2.1-alpha.2` was the reverse — the flip landed in alpha.3), so that `ctx.credentials.resolve()` and `!!js process.env.X` give the same answer — disagreeing is exactly the “card says configured, MCP returns 401” failure. The cost: an explicitly exported launch value (`KEY=… dsh`, a CI secret) no longer overrides a stored key of the same name; to keep the override, do not store that key in DSH. On older tiers (alpha.2 and earlier) the divergence is **bounded and self-healing**: the host reads its launch snapshot rather than the live `process.env`, so the subsequent asynchronous seam reconcile puts the inherited value back. **Deletion semantics** belong to that asynchronous reconcile, but it re-reads the `refs` file before deleting: when the file still holds a value it writes that value back and never deletes (otherwise a seam that momentarily answers nothing would wipe what pre-injection just wrote — exactly the “why did it get lost again” symptom), and only deletes once the file no longer has the key either. A missing or corrupt credential document merely skips pre-injection for that boot without blocking the plugin. That is why the aggregate layer mounts it **first** (see [`@hyzyn/dsh-all`](../all/README.md)).
- When the host provides no credential seam, or `secretsInCredentials: false` is configured, the plugin falls back entirely to env-file-only storage mode (**and then does no startup pre-injection either**: in that mode the credential store is not the source of truth).
- Key names must match `[A-Za-z_][A-Za-z0-9_]*` and must not repeat.
- `js:` expressions are evaluated inside the host (the same trust model as the loader); only expressions this machine can resolve should be stored.
- The env file is always written to disk with 0600 (it carries the manifest and a small amount of legacy plaintext, and does not inherit pre-existing permissive permissions).
- Upgrade note: after migration the secret values live in `.credentials.yaml`, so rolling back to an older, pre-migration version of the plugin against the same `~/.dsh` is not recommended.
- Security note: **loopback requests are still unauthenticated** — any process or tunnel that can reach the port with local loopback identity (such as an `ssh -L` port forward, or a local reverse proxy that rewrites Host to localhost) can read values that have not been migrated into the credential store; `js:` prefixed values are executed inside the host process, which is equivalent to local code execution. Non-loopback requests (reverse proxy / `--trusted-host`) must pass the host session (401 without one), but exposing the GUI port to untrusted networks through tunnels / proxies still widens the exposure surface unless authentication is added on top.
