# Contributing to repo-skills

Thanks for contributing! This repository is a source mirror of the **repo-skills** Executor app.

## Local Setup

Requirements: [Bun](https://bun.sh/) (CI currently uses Bun `1.4.4`).

```bash
bun install
bun test
```

The test suite runs completely offline using `bun:test` and `bun:sqlite` with mocked GitHub responses (no live network requests or Executor credentials required).

## Project Layout

- `index.ts` — App entrypoint defining the 12 tool operations (`repos.*`, `skills.*`) and the 15-minute `sync` schedule.
- `schemas.ts` — Shared input/output schemas used by both server tools and the UI client.
- `provider.ts` — User-scope GitHub personal access token provider (`github.com` and `codeload.github.com`).
- `github.ts` — Smart-HTTP ref resolution, redirect validation, streaming gzip/tar parser, and size limits.
- `skills.ts` — YAML frontmatter parser (`parseFrontmatter`) and `SKILL.md` folder discovery (`discoverSkills`).
- `migrations/` — Ordered SQLite schema migrations (`0001_repos.sql` through `0004_persisted_catalog.sql`).
- `ui/` — React 19 + Tailwind CSS v4 management SPA compiled by the Executor host.
- `tests/` — Offline unit and integration tests (`bun test`).
- `.github/workflows/ci.yml` — GitHub Actions CI running `bun install --frozen-lockfile` and `bun test`.

## How Changes Flow to Executor

This GitHub repository does **not** auto-deploy to Executor. Changes merged to `main` are source-only until they are copied into the live Executor app and deployed through Executor.

## Database Migrations

- Migrations must be **additive only**.
- Never edit or reorder existing migration files (`0001_repos.sql`–`0004_persisted_catalog.sql`).
- Add new changes as the next sequentially numbered `.sql` file in `migrations/` and verify that all migrations apply cleanly in order in `tests/catalog.test.ts`.

## Code, UI, and Pull Requests

- Keep `apps` pinned to the version targeted by the Executor host (`0.0.1-beta.155`) unless intentionally upgrading the host app as well.
- The UI in `ui/` uses React 19 and Tailwind CSS v4 (`ui/style.css` is compiled by the Executor host) and renders skill contents as plain text — avoid injecting raw HTML from repository data.
- Keep pull requests focused and include or update offline tests in `tests/` for behavior changes.
- Ensure `bun test` passes before opening a PR.
- Never commit tokens, personal access tokens, `.env` files, private repository data, or personal local paths. For security issues, see [SECURITY.md](SECURITY.md).
