import { useMemo, useState } from "react";
import { useAppQuery } from "apps/react";
import type { RepoListItem } from "../schemas.js";
import {
  addRepo,
  disableRepo,
  enableRepo,
  errorMessage,
  formatRelativeTime,
  formatShortDate,
  refreshRepos,
  removeRepo,
  reposListAtom,
} from "./client.js";

type StatusFilter = "all" | "enabled" | "disabled" | "errors";

interface Props {
  onOpenRepoSkills: (repo: string) => void;
}

export function ReposView({ onOpenRepoSkills }: Props) {
  const { data, pending, error } = useAppQuery(reposListAtom);

  const [repoInput, setRepoInput] = useState("");
  const [refInput, setRefInput] = useState("");
  const [pathInput, setPathInput] = useState("");
  const [adding, setAdding] = useState(false);

  const [searchFilter, setSearchFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [refreshingAll, setRefreshingAll] = useState(false);
  const [busyRepoId, setBusyRepoId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const repos = data?.repos ?? [];
  const summary = useMemo(() => {
    let enabled = 0;
    let disabled = 0;
    let skills = 0;
    let withErrors = 0;
    for (const r of repos) {
      if (r.enabled) enabled += 1;
      else disabled += 1;
      if (r.skillCount !== undefined) skills += r.skillCount;
      if (r.lastError) withErrors += 1;
    }
    return { total: repos.length, enabled, disabled, skills, withErrors };
  }, [repos]);

  const filteredRepos = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return repos.filter((r) => {
      if (statusFilter === "enabled" && !r.enabled) return false;
      if (statusFilter === "disabled" && r.enabled) return false;
      if (statusFilter === "errors" && !r.lastError) return false;
      if (!q) return true;
      return (
        r.repo.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.ref.toLowerCase().includes(q) ||
        r.path.toLowerCase().includes(q) ||
        (r.lastError?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [repos, searchFilter, statusFilter]);

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    const repo = repoInput.trim();
    if (!repo || adding) return;
    setAdding(true);
    setNotice(null);
    try {
      const res = await addRepo({
        repo,
        ...(refInput.trim() ? { ref: refInput.trim() } : {}),
        ...(pathInput.trim() ? { path: pathInput.trim() } : {}),
      });
      setRepoInput("");
      setRefInput("");
      setPathInput("");
      setNotice({
        kind: "ok",
        text: `${res.repo.repo} (${res.repo.ref}) — ${res.note} ${res.skillCount} skill${res.skillCount === 1 ? "" : "s"} indexed at ${res.commit.slice(0, 7)}.`,
      });
    } catch (err) {
      setNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setAdding(false);
    }
  }

  async function handleRefreshAll() {
    if (refreshingAll) return;
    setRefreshingAll(true);
    setNotice(null);
    try {
      const res = await refreshRepos({ force: true });
      const failed = res.repositories.filter((r) => r.error);
      const totalSkills = res.repositories.reduce((sum, r) => sum + r.skillCount, 0);
      if (failed.length > 0) {
        setNotice({
          kind: "err",
          text: `Refreshed ${res.repositories.length} enabled repos (${totalSkills} skills); ${failed.length} failed (${failed.map((f) => f.repo).slice(0, 3).join(", ")}${failed.length > 3 ? "…" : ""}).`,
        });
      } else {
        setNotice({
          kind: "ok",
          text: `Refreshed ${res.repositories.length} enabled repositories (${totalSkills} skills indexed${res.skippedDisabled.length ? `, ${res.skippedDisabled.length} disabled skipped` : ""}).`,
        });
      }
    } catch (err) {
      setNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setRefreshingAll(false);
    }
  }

  async function handleRefreshOne(r: RepoListItem) {
    if (busyRepoId) return;
    setBusyRepoId(r.id);
    setNotice(null);
    try {
      const res = await refreshRepos({ repo: r.id, force: true });
      const item = res.repositories[0];
      if (item?.error) {
        setNotice({ kind: "err", text: `${r.repo}: ${item.error}` });
      } else if (res.skippedDisabled.length > 0) {
        setNotice({ kind: "ok", text: `${r.repo} is disabled and was skipped.` });
      } else {
        setNotice({
          kind: "ok",
          text: `Refreshed ${r.repo}: ${item?.skillCount ?? 0} skills at ${item?.commit.slice(0, 7) ?? "HEAD"}.`,
        });
      }
    } catch (err) {
      setNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setBusyRepoId(null);
    }
  }

  async function handleToggleEnabled(r: RepoListItem) {
    if (busyRepoId) return;
    setBusyRepoId(r.id);
    setNotice(null);
    try {
      const res = r.enabled ? await disableRepo(r.id) : await enableRepo(r.id);
      setNotice({ kind: "ok", text: `${r.repo}: ${res.note}` });
    } catch (err) {
      setNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setBusyRepoId(null);
    }
  }

  async function handleRemove(r: RepoListItem) {
    if (busyRepoId) return;
    setBusyRepoId(r.id);
    setConfirmRemoveId(null);
    setNotice(null);
    try {
      const res = await removeRepo(r.id);
      setNotice({
        kind: "ok",
        text: `Removed ${res.removed.map((x) => x.repo).join(", ") || r.repo}.`,
      });
    } catch (err) {
      setNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setBusyRepoId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section aria-label="Repository summary" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-[#e2e2db] bg-white px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#6e746f]">Repositories</div>
          <div className="mt-1 text-2xl font-semibold text-[#1f2421]">{summary.total}</div>
        </div>
        <div className="rounded-xl border border-[#e2e2db] bg-white px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#6e746f]">Enabled</div>
          <div className="mt-1 text-2xl font-semibold text-[#2d6a4f]">{summary.enabled}</div>
        </div>
        <div className="rounded-xl border border-[#e2e2db] bg-white px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#6e746f]">Disabled</div>
          <div className="mt-1 text-2xl font-semibold text-[#6e746f]">{summary.disabled}</div>
        </div>
        <div className="rounded-xl border border-[#e2e2db] bg-white px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#6e746f]">Indexed skills</div>
          <div className="mt-1 text-2xl font-semibold text-[#1f2421]">{summary.skills}</div>
        </div>
        <div className="col-span-2 rounded-xl border border-[#e2e2db] bg-white px-4 py-3 sm:col-span-1">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#6e746f]">GitHub links</div>
          <div className="mt-1 text-2xl font-semibold text-[#1f2421]">{data?.githubAccountsConnected ?? 0}</div>
        </div>
      </section>

      <section className="rounded-xl border border-[#e2e2db] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#1f2421]">Add repository</h2>
            <p className="mt-0.5 text-xs text-[#6e746f]">
              Accepts <code className="rounded bg-[#f1f1ec] px-1 py-0.5">owner/repo</code>, GitHub URLs, or{" "}
              <code className="rounded bg-[#f1f1ec] px-1 py-0.5">/tree/branch/folder</code> links.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={refreshingAll || summary.enabled === 0}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#d6d8d0] bg-[#f7f7f4] px-3.5 py-2 text-xs font-medium text-[#1f2421] transition hover:bg-[#ecece6] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {refreshingAll ? "Refreshing enabled repos…" : `Refresh all enabled (${summary.enabled})`}
          </button>
        </div>

        <form onSubmit={handleAdd} className="mt-4 grid gap-3 sm:grid-cols-12">
          <div className="sm:col-span-6">
            <label htmlFor="add-repo-input" className="mb-1 block text-xs font-medium text-[#434a45]">
              Repository or URL
            </label>
            <input
              id="add-repo-input"
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="owner/repo or https://github.com/owner/repo"
              autoComplete="off"
              required
              className="w-full rounded-lg border border-[#d8d9d2] bg-[#fafaf7] px-3 py-2 text-sm text-[#1f2421] placeholder:text-[#989d97] focus:border-[#4f775d] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="add-ref-input" className="mb-1 block text-xs font-medium text-[#434a45]">
              Ref (optional)
            </label>
            <input
              id="add-ref-input"
              type="text"
              value={refInput}
              onChange={(e) => setRefInput(e.target.value)}
              placeholder="main"
              autoComplete="off"
              className="w-full rounded-lg border border-[#d8d9d2] bg-[#fafaf7] px-3 py-2 text-sm text-[#1f2421] placeholder:text-[#989d97] focus:border-[#4f775d] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="add-path-input" className="mb-1 block text-xs font-medium text-[#434a45]">
              Path (optional)
            </label>
            <input
              id="add-path-input"
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="skills"
              autoComplete="off"
              className="w-full rounded-lg border border-[#d8d9d2] bg-[#fafaf7] px-3 py-2 text-sm text-[#1f2421] placeholder:text-[#989d97] focus:border-[#4f775d] focus:outline-none"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={adding || !repoInput.trim()}
              className="w-full cursor-pointer rounded-lg bg-[#24382c] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#1b2b21] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {adding ? "Adding…" : "Add repo"}
            </button>
          </div>
        </form>
      </section>

      {notice && (
        <div
          role={notice.kind === "err" ? "alert" : "status"}
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            notice.kind === "err"
              ? "border-[#e6c3bd] bg-[#fdf4f2] text-[#8f3022]"
              : "border-[#c4dbc9] bg-[#f2f8f3] text-[#225438]"
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
            className="cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-[#e6c3bd] bg-[#fdf4f2] px-4 py-3 text-sm text-[#8f3022]">
          Could not refresh repository list: {error}
        </div>
      )}

      <section className="rounded-xl border border-[#e2e2db] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ecece5] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter repositories">
            {(
              [
                ["all", `All (${summary.total})`],
                ["enabled", `Enabled (${summary.enabled})`],
                ["disabled", `Disabled (${summary.disabled})`],
                ["errors", `Errors (${summary.withErrors})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  statusFilter === key
                    ? "bg-[#24382c] text-white"
                    : "bg-[#f3f3ee] text-[#4e5550] hover:bg-[#e7e7e0]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="w-full sm:w-64">
            <label htmlFor="filter-repos-input" className="sr-only">
              Filter repositories
            </label>
            <input
              id="filter-repos-input"
              type="search"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter by repo, ref, path, id…"
              className="w-full rounded-lg border border-[#d8d9d2] bg-[#fafaf7] px-3 py-1.5 text-xs text-[#1f2421] placeholder:text-[#989d97] focus:border-[#4f775d] focus:outline-none"
            />
          </div>
        </div>

        {pending && !data ? (
          <div className="px-5 py-12 text-center text-sm text-[#6e746f]">Loading repositories…</div>
        ) : filteredRepos.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-medium text-[#434a45]">
              {repos.length === 0 ? "No repositories configured yet." : "No repositories match your filter."}
            </p>
            <p className="mt-1 text-xs text-[#7c827d]">
              {repos.length === 0
                ? "Add a GitHub repository above to start indexing skills."
                : "Try clearing the filter or switching status tabs."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#ecece5]">
            {filteredRepos.map((r) => {
              const busy = busyRepoId === r.id;
              const confirmingRemove = confirmRemoveId === r.id;
              return (
                <li key={r.id} className="px-5 py-4 transition hover:bg-[#fafaf7]">
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenRepoSkills(r.id)}
                          className="cursor-pointer truncate text-left text-sm font-semibold text-[#1f2421] underline decoration-[#cbd2cc] underline-offset-2 hover:text-[#2d6a4f]"
                        >
                          {r.repo}
                        </button>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            r.enabled ? "bg-[#e7f3ea] text-[#225438]" : "bg-[#ecece6] text-[#5e635f]"
                          }`}
                        >
                          {r.enabled ? "Enabled" : "Disabled"}
                        </span>
                        <span className="rounded bg-[#f1f1ec] px-2 py-0.5 font-mono text-[11px] text-[#4e5550]">
                          {r.ref}
                        </span>
                        {r.path && (
                          <span className="rounded bg-[#f1f1ec] px-2 py-0.5 font-mono text-[11px] text-[#4e5550]">
                            /{r.path}
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-[#8a908b]">{r.id}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#646b65]">
                        <span>
                          Skills:{" "}
                          <strong className="font-medium text-[#1f2421]">
                            {r.skillCount !== undefined ? r.skillCount : "Not synced yet"}
                          </strong>
                          {r.disabledSkillCount > 0 && (
                            <span className="ml-1 text-[#8f5b22]">({r.disabledSkillCount} disabled)</span>
                          )}
                        </span>
                        {r.commit && (
                          <span>
                            Commit:{" "}
                            <code className="rounded bg-[#f1f1ec] px-1.5 py-0.5 font-mono text-[11px] text-[#353b37]">
                              {r.commit.slice(0, 7)}
                            </code>
                          </span>
                        )}
                        <span title={r.lastSyncedAt ? formatShortDate(r.lastSyncedAt) : undefined}>
                          Synced: <strong className="font-normal text-[#353b37]">{formatRelativeTime(r.lastSyncedAt)}</strong>
                        </span>
                        {r.lastCheckedAt && r.lastCheckedAt !== r.lastSyncedAt && (
                          <span title={formatShortDate(r.lastCheckedAt)}>
                            Checked: {formatRelativeTime(r.lastCheckedAt)}
                          </span>
                        )}
                        <span title={r.addedAt}>Added: {formatShortDate(r.addedAt)}</span>
                      </div>

                      {r.lastError && (
                        <div className="rounded-lg border border-[#e6c3bd] bg-[#fdf4f2] px-3 py-1.5 text-xs text-[#8f3022]">
                          Last sync error: {r.lastError}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenRepoSkills(r.id)}
                        className="cursor-pointer rounded-lg border border-[#d8d9d2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee]"
                      >
                        Skills
                      </button>
                      <button
                        type="button"
                        disabled={busy || !r.enabled}
                        onClick={() => handleRefreshOne(r)}
                        title={r.enabled ? "Re-resolve ref and reload skills" : "Enable repository before refreshing"}
                        className="cursor-pointer rounded-lg border border-[#d8d9d2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {busy ? "Working…" : "Refresh"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleEnabled(r)}
                        className="cursor-pointer rounded-lg border border-[#d8d9d2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {r.enabled ? "Disable" : "Enable"}
                      </button>

                      {confirmingRemove ? (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6c3bd] bg-[#fdf4f2] px-2 py-1">
                          <span className="text-[11px] font-medium text-[#8f3022]">Remove?</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRemove(r)}
                            className="cursor-pointer rounded bg-[#a73828] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#8d2c1e]"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmRemoveId(null)}
                            className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-[#5e635f] hover:bg-[#ecece6]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmRemoveId(r.id)}
                          className="cursor-pointer rounded-lg border border-[#ebd0cb] bg-white px-2.5 py-1.5 text-xs font-medium text-[#9e3324] hover:bg-[#fdf4f2] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
