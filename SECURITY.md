# Security Policy

## Supported Versions

Only the latest commit on the `main` branch is actively supported with fixes.

| Version | Supported |
| --- | --- |
| `main` (latest) | Yes |
| Older commits | No |

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through GitHub Security Advisories:

1. Open the repository's **Security** tab on GitHub.
2. Select **Report a vulnerability** (GitHub Security Advisories).
3. Include a clear description, reproduction steps, and potential impact.

If you do not have access to private vulnerability reporting on the repository, please contact the repository maintainer privately through GitHub without posting exploit details or secrets publicly.

## Credentials and Sensitive Data

- Never paste GitHub personal access tokens (PATs), secrets, or private repository data into issues, pull requests, or vulnerability reports.
- In production, GitHub tokens are managed exclusively by Executor user accounts (`provider.ts`) and are never committed to source control or stored in this repository.

## Scope

Security reports are especially welcome for:

- **Token and auth handling**: credential scoping, `github.com` / `codeload.github.com` redirect enforcement, or unintended token exposure.
- **Tarball parsing and path safety**: archive extraction, path traversal handling (`..` filtering), PAX/long-name parsing, and `SKILL.md` / companion file lookup.
- **Resource limits and denial of service**: compressed/unpacked/retained size limits, large-file handling, or unbounded concurrency.
- **UI rendering and XSS**: unsafe rendering of repository metadata, `SKILL.md` content, or companion files in `ui/`.
