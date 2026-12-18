import { useEffect, useMemo, useState } from "react";
import { useAppQuery } from "apps/react";
import type { SkillSummaryItem } from "../schemas.js";
import {
  SkillsSearchOut,
  appClient,
  disableSkill,
  enableRepo,
  enableSkill,
  errorMessage,
  formatShortDate,
  reposListAtom,
  skillsListDisabledAtom,
  skillsSearchRef,
} from "./client.js";

interface Props {
  initialQuery: string;
  initialRepo: string;
  initialIncludeDisabled: boolean;
  initialTab: "browse" | "disabled";
  onStateChange: (next: { q?: string; repo?: string; disabled?: boolean; tab?: "browse" | "disabled" }) => void;
  onSelectSkill: (skillId: string) => void;
}

export function SkillsView({
  initialQuery,
  initialRepo,
  initialIncludeDisabled,
  initialTab,
  onStateChange,
  onSelectSkill,
}: Props) {
  const [subTab, setSubTab] = useState<"browse" | "disabled">(initialTab);
  const [queryDraft, setQueryDraft] = useState(initialQuery);
  const [appliedQuery, setAppliedQuery] = useState(initialQuery);
  const [repoFilter, setRepoFilter] = useState(initialRepo);
  const [includeDisabled, setIncludeDisabled] = useState(initialIncludeDisabled);
  const [limit, setLimit] = useState(50);
  const [offset, setOffset] = useState(0);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    setQueryDraft(initialQuery);
    setAppliedQuery(initialQuery);
    setRepoFilter(initialRepo);
    setIncludeDisabled(initialIncludeDisabled);
    setSubTab(initialTab);
    setOffset(0);
  }, [initialQuery, initialRepo, initialIncludeDisabled, initialTab]);

  const { data: reposData } = useAppQuery(reposListAtom);
  const {
    data: disabledData,
    pending: disabledPending,
    error: disabledError,
  } = useAppQuery(skillsListDisabledAtom);

  const searchInput = useMemo(
    () => ({
      ...(appliedQuery.trim() ? { query: appliedQuery.trim() } : {}),
      ...(repoFilter.trim() ? { repo: repoFilter.trim() } : {}),
      limit,
      offset,
      includeDisabled,
    }),
    [appliedQuery, repoFilter, limit, offset, includeDisabled],
  );

  const searchAtom = useMemo(
    () => appClient.queryAtom(skillsSearchRef, searchInput, SkillsSearchOut),
    [searchInput],
  );
  const { data: searchData, pending: searchPending, error: searchError } = useAppQuery(searchAtom);

  const repoOptions = reposData?.repos ?? [];
  const repoErrors = useMemo(
    () => (searchData?.repositories ?? []).filter((r) => Boolean(r.error)),
    [searchData],
  );

  const skills = searchData?.skills ?? [];
  const total = searchData?.total ?? 0;
  const shownFrom = total === 0 ? 0 : offset + 1;
  const shownTo = Math.min(offset + skills.length, total);

  function commitUrl(overrides: { q?: string; repo?: string; disabled?: boolean; tab?: "browse" | "disabled" }) {
    onStateChange({
      q: overrides.q ?? appliedQuery,
      repo: overrides.repo ?? repoFilter,
      disabled: overrides.disabled ?? includeDisabled,
      tab: overrides.tab ?? subTab,
    });
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextQ = queryDraft.trim();
    setAppliedQuery(nextQ);
    setOffset(0);
    commitUrl({ q: nextQ });
  }

  async function handleToggleSkill(s: SkillSummaryItem) {
    if (busyId) return;
    setBusyId(s.id);
    setNotice(null);
    try {
      const res = s.enabled ? await disableSkill(s.id) : await enableSkill(s.id);
      setNotice({ kind: "ok", text: `${s.name} (${s.repo}): ${res.note}` });
    } catch (err) {
      setNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  async function handleReenableSkill(id: string, label: string) {
    if (busyId) return;
    setBusyId(id);
    setNotice(null);
    try {
      const res = await enableSkill(id);
      setNotice({ kind: "ok", text: `${label}: ${res.note}` });
    } catch (err) {
      setNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  async function handleReenableRepo(id: string, label: string) {
    if (busyId) return;
    setBusyId(id);
    setNotice(null);
    try {
      const res = await enableRepo(id);
      setNotice({ kind: "ok", text: `${label}: ${res.note}` });
    } catch (err) {
      setNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  const disabledCount =
    (disabledData?.disabledRepos.length ?? 0) + (disabledData?.disabledSkills.length ?? 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[#e2e2db] bg-white p-1" role="tablist" aria-label="Skills view mode">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "browse"}
            onClick={() => {
              setSubTab("browse");
              commitUrl({ tab: "browse" });
            }}
            className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              subTab === "browse" ? "bg-[#24382c] text-white" : "text-[#4e5550] hover:bg-[#f3f3ee]"
            }`}
          >
            Browse & Search
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "disabled"}
            onClick={() => {
              setSubTab("disabled");
              commitUrl({ tab: "disabled" });
            }}
            className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              subTab === "disabled" ? "bg-[#24382c] text-white" : "text-[#4e5550] hover:bg-[#f3f3ee]"
            }`}
          >
            Disabled ({disabledCount})
          </button>
        </div>
      </div>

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
            className="cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {subTab === "browse" ? (
        <>
          <section className="rounded-xl border border-[#e2e2db] bg-white p-4 sm:p-5">
            <form onSubmit={handleSearchSubmit} className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label htmlFor="skills-search-input" className="mb-1 block text-xs font-medium text-[#434a45]">
                  Search skills
                </label>
                <input
                  id="skills-search-input"
                  type="search"
                  value={queryDraft}
                  onChange={(e) => setQueryDraft(e.target.value)}
                  placeholder="Match name, description, or path…"
                  className="w-full rounded-lg border border-[#d8d9d2] bg-[#fafaf7] px-3 py-2 text-sm text-[#1f2421] placeholder:text-[#989d97] focus:border-[#4f775d] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="skills-repo-select" className="mb-1 block text-xs font-medium text-[#434a45]">
                  Repository
                </label>
                <select
                  id="skills-repo-select"
                  value={repoFilter}
                  onChange={(e) => {
                    const nextRepo = e.target.value;
                    setRepoFilter(nextRepo);
                    setOffset(0);
                    commitUrl({ repo: nextRepo });
                  }}
                  className="w-full rounded-lg border border-[#d8d9d2] bg-[#fafaf7] px-3 py-2 text-sm text-[#1f2421] focus:border-[#4f775d] focus:outline-none"
                >
                  <option value="">All repositories ({repoOptions.length})</option>
                  {repoOptions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.repo}
                      {r.path ? ` /${r.path}` : ""}
                      {!r.enabled ? " (disabled)" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end gap-2 sm:col-span-3">
                <button
                  type="submit"
                  className="flex-1 cursor-pointer rounded-lg bg-[#24382c] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#1b2b21]"
                >
                  Search
                </button>
                {(appliedQuery || repoFilter || includeDisabled) && (
                  <button
                    type="button"
                    onClick={() => {
                      setQueryDraft("");
                      setAppliedQuery("");
                      setRepoFilter("");
                      setIncludeDisabled(false);
                      setOffset(0);
                      commitUrl({ q: "", repo: "", disabled: false });
                    }}
                    className="cursor-pointer rounded-lg border border-[#d8d9d2] bg-white px-3 py-2 text-xs font-medium text-[#434a45] hover:bg-[#f3f3ee]"
                  >
                    Reset
                  </button>
                )}
              </div>
            </form>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#f0f0ea] pt-3 text-xs text-[#5e6460]">
              <label className="inline-flex cursor-pointer items-center gap-2 select-none">
                <input
                  type="checkbox"
                  checked={includeDisabled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeDisabled(checked);
                    setOffset(0);
                    commitUrl({ disabled: checked });
                  }}
                  className="h-4 w-4 rounded border-[#c7c9c2] accent-[#24382c]"
                />
                <span>Include disabled skills &amp; disabled repositories</span>
              </label>

              <div className="flex items-center gap-3">
                <label htmlFor="skills-page-size" className="text-xs text-[#6e746f]">
                  Per page:
                </label>
                <select
                  id="skills-page-size"
                  value={limit}
                  onChange={(e) => {
                    setLimit(Number(e.target.value));
                    setOffset(0);
                  }}
                  className="rounded border border-[#d8d9d2] bg-[#fafaf7] px-2 py-1 text-xs text-[#1f2421]"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                </select>
              </div>
            </div>
          </section>

          {searchError && (
            <div role="alert" className="rounded-xl border border-[#e6c3bd] bg-[#fdf4f2] px-4 py-3 text-sm text-[#8f3022]">
              Search failed: {searchError}
            </div>
          )}

          {repoErrors.length > 0 && (
            <details className="rounded-xl border border-[#ead6b8] bg-[#fdf9f0] px-4 py-3 text-xs text-[#7c5318]">
              <summary className="cursor-pointer font-medium">
                {repoErrors.length} repositor{repoErrors.length === 1 ? "y" : "ies"} reported sync errors
              </summary>
              <ul className="mt-2 space-y-1 pl-4">
                {repoErrors.map((r) => (
                  <li key={r.id}>
                    <strong>{r.repo}</strong>: {r.error}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <section className="rounded-xl border border-[#e2e2db] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ecece5] px-5 py-3 text-xs text-[#5e6460]">
              <span>
                {searchPending && !searchData
                  ? "Searching skills…"
                  : total === 0
                    ? "0 matching skills"
                    : `Showing ${shownFrom}–${shownTo} of ${total} matching skill${total === 1 ? "" : "s"}`}
                {searchPending && searchData ? " (updating…)" : ""}
              </span>
              {total > limit && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={offset === 0}
                    onClick={() => setOffset((o) => Math.max(0, o - limit))}
                    className="cursor-pointer rounded border border-[#d8d9d2] bg-white px-2.5 py-1 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={searchData?.nextOffset === undefined}
                    onClick={() => {
                      if (searchData?.nextOffset !== undefined) setOffset(searchData.nextOffset);
                    }}
                    className="cursor-pointer rounded border border-[#d8d9d2] bg-white px-2.5 py-1 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>

            {searchPending && !searchData ? (
              <div className="px-5 py-12 text-center text-sm text-[#6e746f]">Loading skills…</div>
            ) : skills.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-sm font-medium text-[#434a45]">No skills found.</p>
                <p className="mt-1 text-xs text-[#7c827d]">
                  Try broadening your search query, choosing All repositories, or enabling disabled items.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#ecece5]">
                {skills.map((s) => {
                  const busy = busyId === s.id;
                  const disabledByRepo = !s.enabled && s.disabledBy === "repo";
                  return (
                    <li key={s.id} className="px-5 py-4 transition hover:bg-[#fafaf7]">
                      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectSkill(s.id)}
                              className="cursor-pointer text-left text-sm font-semibold text-[#1f2421] underline decoration-[#cbd2cc] underline-offset-2 hover:text-[#2d6a4f]"
                            >
                              {s.name}
                            </button>
                            {!s.enabled && (
                              <span className="rounded-full bg-[#f4e9e6] px-2 py-0.5 text-[11px] font-medium text-[#8f3022]">
                                Disabled ({s.disabledBy ?? "skill"})
                              </span>
                            )}
                            <span className="rounded bg-[#f1f1ec] px-2 py-0.5 text-[11px] font-medium text-[#353b37]">
                              {s.repo}
                            </span>
                            <span className="rounded bg-[#f1f1ec] px-2 py-0.5 font-mono text-[11px] text-[#5e6460]">
                              {s.ref}
                            </span>
                          </div>

                          <p className="text-xs leading-relaxed text-[#4e5550]">
                            {s.description || <span className="italic text-[#8a908b]">No description</span>}
                          </p>

                          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#7c827d]">
                            <span>{s.path || "."}</span>
                            {s.commit && <span>@{s.commit.slice(0, 7)}</span>}
                            <span>{s.id}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 sm:shrink-0">
                          <button
                            type="button"
                            onClick={() => onSelectSkill(s.id)}
                            className="cursor-pointer rounded-lg border border-[#d8d9d2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee]"
                          >
                            Inspect
                          </button>
                          <button
                            type="button"
                            disabled={busy || disabledByRepo}
                            title={
                              disabledByRepo
                                ? "Re-enable the repository on the Repos tab first"
                                : s.enabled
                                  ? "Disable this skill"
                                  : "Re-enable this skill"
                            }
                            onClick={() => handleToggleSkill(s)}
                            className="cursor-pointer rounded-lg border border-[#d8d9d2] bg-white px-2.5 py-1.5 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee] disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {busy ? "Saving…" : s.enabled ? "Disable" : "Enable"}
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {total > limit && (
              <div className="flex items-center justify-between border-t border-[#ecece5] px-5 py-3 text-xs text-[#5e6460]">
                <span>
                  Page {Math.floor(offset / limit) + 1} of {Math.max(1, Math.ceil(total / limit))}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={offset === 0}
                    onClick={() => setOffset((o) => Math.max(0, o - limit))}
                    className="cursor-pointer rounded border border-[#d8d9d2] bg-white px-2.5 py-1 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={searchData?.nextOffset === undefined}
                    onClick={() => {
                      if (searchData?.nextOffset !== undefined) setOffset(searchData.nextOffset);
                    }}
                    className="cursor-pointer rounded border border-[#d8d9d2] bg-white px-2.5 py-1 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="space-y-6">
          {disabledError && (
            <div role="alert" className="rounded-xl border border-[#e6c3bd] bg-[#fdf4f2] px-4 py-3 text-sm text-[#8f3022]">
              Could not load disabled items: {disabledError}
            </div>
          )}

          <div className="rounded-xl border border-[#e2e2db] bg-white">
            <div className="border-b border-[#ecece5] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#1f2421]">
                Disabled repositories ({disabledData?.disabledRepos.length ?? 0})
              </h2>
            </div>
            {disabledPending && !disabledData ? (
              <div className="px-5 py-8 text-center text-sm text-[#6e746f]">Loading…</div>
            ) : (disabledData?.disabledRepos.length ?? 0) === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[#7c827d]">No disabled repositories.</div>
            ) : (
              <ul className="divide-y divide-[#ecece5]">
                {disabledData?.disabledRepos.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <div className="text-sm font-medium text-[#1f2421]">
                        {r.repo}{" "}
                        <span className="ml-1 rounded bg-[#f1f1ec] px-1.5 py-0.5 font-mono text-[11px] text-[#5e6460]">
                          {r.ref}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#7c827d]">
                        {r.id} · added {formatShortDate(r.addedAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => handleReenableRepo(r.id, r.repo)}
                      className="cursor-pointer rounded-lg border border-[#c4dbc9] bg-[#f2f8f3] px-3 py-1.5 text-xs font-medium text-[#225438] hover:bg-[#e5f2e7] disabled:opacity-50"
                    >
                      {busyId === r.id ? "Enabling…" : "Re-enable repo"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-[#e2e2db] bg-white">
            <div className="border-b border-[#ecece5] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#1f2421]">
                Individually disabled skills ({disabledData?.disabledSkills.length ?? 0})
              </h2>
            </div>
            {disabledPending && !disabledData ? (
              <div className="px-5 py-8 text-center text-sm text-[#6e746f]">Loading…</div>
            ) : (disabledData?.disabledSkills.length ?? 0) === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[#7c827d]">No individually disabled skills.</div>
            ) : (
              <ul className="divide-y divide-[#ecece5]">
                {disabledData?.disabledSkills.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-[#1f2421]">
                        <span>{d.path || "(root)"}</span>
                        <span className="rounded bg-[#f1f1ec] px-2 py-0.5 text-[11px] font-normal text-[#4e5550]">
                          {d.repo}
                        </span>
                        {!d.repoEnabled && (
                          <span className="rounded bg-[#f4e9e6] px-2 py-0.5 text-[11px] font-normal text-[#8f3022]">
                            Repo disabled
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#646b65]">
                        {d.reason ? `Reason: ${d.reason} · ` : ""}
                        Disabled {formatShortDate(d.disabledAt)} · <span className="font-mono text-[11px]">{d.id}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => handleReenableSkill(d.id, `${d.repo}:${d.path}`)}
                      className="cursor-pointer rounded-lg border border-[#c4dbc9] bg-[#f2f8f3] px-3 py-1.5 text-xs font-medium text-[#225438] hover:bg-[#e5f2e7] disabled:opacity-50"
                    >
                      {busyId === d.id ? "Enabling…" : "Re-enable skill"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
