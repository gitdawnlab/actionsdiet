# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `1.x` | Yes |

## Security Design Guarantees

ActionsDiet is designed to inspect sensitive CI workflows and billing CSVs safely on your own machine:

- **Loopback-Only Binding by Default**: Both the local Node.js server (`HOST=127.0.0.1`, `PORT=8793`) and `docker-compose.yml` (`127.0.0.1:8793:8793`) bind strictly to localhost unless you explicitly override `HOST`.
- **Zero Persistent Token Storage**: When using the optional `fetch` feature for private GitHub repositories, the read-only `GH_TOKEN` is held strictly in memory for the single HTTPS call to `https://api.github.com` and is never written to SQLite, logs, or exported backups.
- **Zero External Runtime Assets**: No third-party npm packages, no external CDN scripts or stylesheets, and zero outbound telemetry.
- **Container Hardening**: The official `Dockerfile` runs as the non-root `node` user on `node:24-alpine`, and `docker-compose.yml` enables `no-new-privileges:true`.

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub Issues or Discussions.

Instead, report vulnerabilities privately through GitHub Security Advisories:

- **Private Security Advisory**: https://github.com/gitdawnlab/actionsdiet/security/advisories/new

Please include:
1. A clear description of the vulnerability and potential impact (e.g., XSS in workflow rendering, SQL injection, path traversal in export endpoints, YAML parser DoS).
2. Minimal reproduction steps or proof-of-concept payload.
3. Affected ActionsDiet version and Node.js runtime version.

We aim to acknowledge reports within 72 hours and publish a coordinated fix and advisory as quickly as possible.
