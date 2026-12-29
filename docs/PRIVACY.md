# Privacy & Local-First Data Handling

Most CI cost analytics tools require installing a GitHub App with broad OAuth permissions over your private repositories and streaming your workflow history to a third-party cloud. **ActionsDiet takes the opposite approach.**

## Core Privacy Commitments

1. **100% Local Execution**: Every parser, rule check, cost calculation, patch generator, and simulator runs entirely inside your local Node.js process or local Docker container.
2. **Zero Telemetry & Zero Analytics**: ActionsDiet sends **zero** pings, crash reports, usage metrics, license checks, or update checks.
3. **Zero External Web Assets**: The Web workbench loads zero third-party CDNs, fonts, icon packs, or external scripts. It works completely offline on an air-gapped machine.
4. **Loopback-Only Network Binding**:
   - The HTTP server defaults to `HOST=127.0.0.1` and `PORT=8793`.
   - `docker-compose.yml` publishes `127.0.0.1:8793:8793` so your local billing database is never accidentally exposed on a shared Wi-Fi or corporate LAN.

## Network Activity Inventory

| Mode / Feature | Outbound Network Calls | Data Sent |
| :--- | :--- | :--- |
| Workflow YAML upload / paste / `actionsdiet lint` | **None (0 requests)** | None |
| Billing CSV import / `actionsdiet analyze` | **None (0 requests)** | None |
| Job Runs JSON import / Demo datasets | **None (0 requests)** | None |
| Runner Cost Simulator & Exports | **None (0 requests)** | None |
| Optional `POST /api/github/fetch` or `actionsdiet fetch` | **Read-only HTTPS `GET` to `https://api.github.com` only** | Target `owner/repo` and optional ephemeral `Authorization: Bearer <token>` header |

## Ephemeral Token Policy

If you choose to sync a private repository via `actionsdiet fetch owner/repo --token ...` or the Web UI GitHub sync panel:

- Only read-only scopes (`actions:read` / `contents:read` on fine-grained PATs, or `repo` read access) are needed.
- Your token is **never written to SQLite**, **never logged**, **never echoed back in API responses**, and **never included in `backup.json` exports**.
- For public repositories, no token is required at all.

## Local Data Ownership & Deletion

All persisted audit data lives in a single SQLite file (`./data/actionsdiet.sqlite` by default, or the path configured in `ACTIONSDIET_DB_PATH`).

- **Export everything**: Download a complete JSON backup via the Web UI or `GET /api/export/backup.json`.
- **Wipe everything**: Click **Reset Data** in the Web UI (`POST /api/demo/reset`), or simply delete `./data/actionsdiet.sqlite` and `./exports/*`.
