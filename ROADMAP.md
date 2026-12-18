# repo-skills Roadmap

This repository is the public GitHub source for the **repo-skills** Executor app. The near-term focus is adding an explicit, one-way deploy pipeline from GitHub to Executor without relying on manual dual-pushes.

## Next up: One-way GitHub Actions → Executor deploy sync

**Status:** Planned — not implemented

### Goal

Automatically test and deploy changes merged to `main` in this repository into the live **repo-skills** Executor app, keeping GitHub `main` as the editing surface while Executor runs the app.

### Why

- Executor has no built-in external Git remote or GitHub sync. Each Executor app maintains its own private Git repository on `main`, and pushing to `main` updates working source only — it does not deploy automatically.
- Executor does document explicit [deploy from CI](https://executor.sh/docs/api-keys#deploy-from-ci) using an organization-scoped personal access token and the Executor CLI 2.0 beta (`executor apps deploy`).
- Today, the GitHub repo and live Executor app are synced manually. A one-way workflow eliminates drift from forgetting to mirror changes while keeping Executor's deploy and rollback model intact.

### Proposed design

- **Triggers & concurrency**
  - Trigger on `push` to `main` and `workflow_dispatch` (manual runs).
  - Never deploy on `pull_request` events (and never expose secrets to fork PRs).
  - Use a workflow `concurrency` group with `cancel-in-progress: false` so overlapping deploys serialize cleanly rather than interrupting an in-flight activation.
- **Permissions & secrets**
  - Set `permissions: { contents: read }`.
  - Store the Executor PAT only in the GitHub Actions secret `EXECUTOR_ACCESS_TOKEN` (never committed, echoed, or logged).
  - Pass non-secret targeting values via GitHub Actions repository variables (or non-secret config): `EXECUTOR_ORGANIZATION` (org ID or slug), `EXECUTOR_APP_ID` (app ID), and optional `EXECUTOR_HOST` (defaults to `https://api.executor.sh`).
- **Workflow steps**
  1. Checkout the repository.
  2. Set up Bun (pinned version matching the test suite).
  3. Install dependencies with `bun install --frozen-lockfile`.
  4. Run `bun test` as a mandatory gate (currently 22 offline tests).
  5. Stage **only** the 19-file app allowlist into a clean temporary directory (failing immediately if any required file is missing).
  6. Normalize the staged `package.json` to strip the repo-only `"scripts": { "test": "bun test" }` entry so the deployed manifest matches the live app (unless verified harmless).
  7. Install a pinned version of the Executor CLI 2.0 beta.
  8. Deploy the staged snapshot using the documented CI command:
     ```bash
     executor apps deploy \
       --host "${EXECUTOR_HOST:-https://api.executor.sh}" \
       --organization "${EXECUTOR_ORGANIZATION:?}" \
       --app "${EXECUTOR_APP_ID:?}" \
       --files ./staged-app \
       --message "Deploy from GitHub ${GITHUB_SHA::7}"
     ```
- **Staged allowlist (19 app files)**
  - Root: `package.json`, `provider.ts`, `index.ts`, `schemas.ts`, `github.ts`, `skills.ts`
  - Migrations: `migrations/0001_repos.sql`, `migrations/0002_disable.sql`, `migrations/0003_case_insensitive_repos.sql`, `migrations/0004_persisted_catalog.sql`
  - UI: `ui/assets.d.ts`, `ui/client.ts`, `ui/icon.svg`, `ui/index.html`, `ui/main.tsx`, `ui/ReposView.tsx`, `ui/SkillDetail.tsx`, `ui/SkillsView.tsx`, `ui/style.css`
- **Excluded repo-only paths**
  - `tests/`, `.github/`, `LICENSE`, `README.md`, `ROADMAP.md`, `SECURITY.md`, `CONTRIBUTING.md`, `.gitignore`, `bun.lock`
- **Safety & operational guards**
  - `bun test` must pass before staging or deploying.
  - Optional path filter / diff check over the 19-file allowlist so docs-only or test-only commits skip deploying.
  - `--files` replaces the app's working source with the full staged snapshot before building and activating (omitted files are removed), so the allowlist must stay complete whenever app files are added or removed.
  - A failed build leaves the new commit on Executor's `main` while keeping the previously active version running.
  - Roll back by redeploying a previous Executor commit via `executor apps deploy` or the **Versions** tab in the Executor dashboard.
  - Include the GitHub short SHA (and optionally actor) in `--message` so Executor's **Source → History** traces back to GitHub.

### Reference docs

- [API keys — Deploy from CI](https://executor.sh/docs/api-keys#deploy-from-ci)
- [Executor CLI — `apps` reference](https://executor.sh/docs/reference/cli/apps)

## Prerequisites before enabling

- [ ] Create an organization-scoped Executor personal access token (**Account settings → Tokens**, scoped to the target organization) with an expiry and rotation plan.
- [ ] Add `EXECUTOR_ACCESS_TOKEN` as a GitHub Actions repository secret.
- [ ] Configure `EXECUTOR_ORGANIZATION` and `EXECUTOR_APP_ID` (and `EXECUTOR_HOST` if non-default) as repository variables.
- [ ] Add the workflow file under `.github/workflows/` via the GitHub web editor or a token with the `workflow` scope (the CLI token currently lacks `workflow`).
- [ ] Verify the Executor CLI 2.0 beta install method and pin a specific version.
- [ ] Decide whether to keep stripping `"scripts": { "test": "bun test" }` during staging or leave it in the deployed `package.json`.
- [ ] Confirm who can push to `main` and manage the `EXECUTOR_ACCESS_TOKEN` secret.

## Open questions

- **Source of truth:** Should GitHub `main` be the sole surface for source edits? Any edits made directly in Executor's UI or over its Git remote would be overwritten on the next GitHub deploy.
- **Token lifecycle:** What expiry interval and rotation cadence should `EXECUTOR_ACCESS_TOKEN` use?
- **Docs-only / test-only pushes:** Skip deploys automatically with a path filter over the allowlist, or allow skipping via commit check?
- **Workflow gating:** Wait for Executor's build/activation status inside the Actions job (default behavior of `executor apps deploy`) and notify on failure?
- **Future reverse sync:** Should we ever add an explicit manual or scheduled export from Executor back to GitHub? (Explicitly out of scope for this item; Executor emits no webhook when app source changes.)

## Out of scope for this item

- Implementing or adding any workflow file under `.github/` right now.
- Two-way sync between GitHub and Executor.
- Automatic reverse sync (Executor → GitHub export; Executor has no built-in webhook for app source changes).
- Pull request preview deployments.
- Modifying the live Executor app or publishing to Explore until approved.

## Acceptance criteria (when implemented)

- Pushing a change to an allowlisted app file on `main` runs `bun test`, stages exactly the 19 app files, deploys cleanly to Executor, updates the active deployment, and records the GitHub commit reference in **Source → History**.
- Pushing only repo-only files (docs, tests, lockfile, roadmap) skips deploying.
- A failing test or failed Executor build leaves the previously active version untouched.
- No tokens or secrets appear in source files or Actions logs.
- Manual `workflow_dispatch` runs succeed and deploy cleanly.

## Later / ideas

- Add UI screenshots and GitHub repository description/topics.
- Prepare metadata if publishing to Executor Explore is ever desired.
