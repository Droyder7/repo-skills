# repo-skills

An Executor app that indexes and serves agent skills (`SKILL.md` directories and companion text files) from GitHub repositories you configure, with a persisted SQLite catalog, a 15-minute background refresh schedule, and a React management UI.

## Features

- **Persisted SQLite catalog & fast search**: Repository definitions, disabled toggles, sync metadata (`repo_sync`), and indexed skill metadata (`skills`) live in SQLite (`migrations/`), so `skills.search` serves locally without waiting on network calls once repositories are synced. Unsynced repositories fall back cleanly to live loading.
- **Incremental background sync**: An `appInterval` schedule (`sync`, every 15 minutes) resolves repository heads and only downloads repository archives when the commit SHA changes. If a refresh fails, the last-good skill rows remain intact and `last_error` is recorded.
- **GitHub smart-HTTP + tarball streaming (`github.ts`)**: Resolves refs via Git smart-HTTP `info/refs` and streams `codeload.github.com` tarballs incrementally with size limits (`250 MiB` compressed, `1 GiB` unpacked, `40 MiB` retained text, `1.5 MB` per file) and safe `github.com` redirect handling. Supports `owner/repo`, GitHub URLs, `git@github.com:owner/repo`, and `/tree/<branch>/<folder>` URLs including branches containing slashes.
- **12 agent tools**:
  - `repos.list`, `repos.add`, `repos.remove`, `repos.disable`, `repos.enable`
  - `skills.search`, `skills.get`, `skills.read_file`, `skills.refresh`, `skills.disable`, `skills.enable`, `skills.list_disabled`
- **Management UI (`ui/`)**: React 19 SPA with Tailwind CSS v4 (compiled by the Executor host) featuring:
  - **Repos** (`/repos`): repository summary counts, add-repo form (repo/URL, optional ref and subfolder path), status/text filters, sync status & error display, per-repo or bulk refresh, enable/disable, and inline removal confirmation.
  - **Skills** (`/skills`): search by name/description/path, filter by repository and disabled status, pagination, a dedicated Disabled view (`skills.list_disabled`) with one-click re-enable, and a plain-text `<pre>` detail inspector for `SKILL.md` and companion files (`skills.read_file`) with chunked paging.

## Authentication & Scope

- **Public repositories** work without any GitHub token or linked account.
- **Private repositories** can be accessed by linking one or more user-scoped GitHub personal access tokens (`github.many()` in `provider.ts`), which are only sent to `github.com` and `codeload.github.com`.
- Because scheduled `appInterval` runs execute at `"app"` scope without a caller (`ctx.user` is absent), public repositories refresh automatically in the background while private repositories require an authenticated manual `skills.refresh` call (existing persisted skills remain searchable if a background check fails auth).
- No tokens, private accounts, or live database contents are included in this repository.

## Project Structure

```text
.
├── package.json                               # Dependencies: apps (0.0.1-beta.155), react, react-dom
├── index.ts                                   # App entrypoint: 12 tools router + 15m sync schedule
├── schemas.ts                                 # Shared Apps input/output schemas (server + browser)
├── provider.ts                                # User-scope GitHub PAT provider (github.com / codeload.github.com)
├── github.ts                                  # Smart-HTTP ref resolution & streaming tar.gz reader
├── skills.ts                                  # YAML frontmatter parser & SKILL.md folder discovery
├── migrations/
│   ├── 0001_repos.sql                         # repos table + identity index
│   ├── 0002_disable.sql                       # enabled flag + disabled_skills table
│   ├── 0003_case_insensitive_repos.sql        # NOCASE owner/name normalization & index
│   └── 0004_persisted_catalog.sql             # repo_sync and skills tables
└── ui/
    ├── index.html                             # SPA HTML entry
    ├── main.tsx                               # Root router (/repos, /skills) and header
    ├── client.ts                              # Browser createAppClient + typed query/mutation refs
    ├── ReposView.tsx                          # Repository management screen
    ├── SkillsView.tsx                         # Skill search, filtering, and disabled items screen
    ├── SkillDetail.tsx                        # SKILL.md & companion file text viewer
    ├── style.css                              # Tailwind v4 stylesheet (@import "tailwindcss";)
    ├── icon.svg                               # App icon
    └── assets.d.ts                            # CSS module type declaration
```

## Deploying with Executor

1. Create or open a custom Executor app targeting `apps` `0.0.1-beta.155`.
2. Commit and deploy these files to your Executor organization (the host compiles both the server tools/migrations and the React/Tailwind UI automatically).
3. Enable the `sync` schedule (app scope) if you want automatic 15-minute background refreshes for public repositories, or run `skills.refresh` manually.
4. Optionally link a GitHub personal access token on the app if you want to index private repositories.

## Development & Testing

Install dependencies and run the offline test suite with [Bun](https://bun.sh/):

```bash
bun install
bun test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for project layout, migration rules, and how changes flow to Executor, and [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

This project is released under the MIT License — see [LICENSE](LICENSE) for details. Copyright (c) 2026 Dipangshu Roy.
