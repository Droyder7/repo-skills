import { createAppClient, mutationReference, queryReference } from "apps/client";
import type {
  refreshSkills,
  reposAdd,
  reposDisable,
  reposEnable,
  reposList,
  reposRemove,
  skillsDisable,
  skillsEnable,
  skillsGet,
  skillsListDisabled,
  skillsReadFile,
  skillsSearch,
} from "../index.js";
import {
  ReposAddOut,
  ReposListOut,
  ReposRemoveOut,
  ReposToggleOut,
  SkillsGetOut,
  SkillsListDisabledOut,
  SkillsReadFileOut,
  SkillsRefreshOut,
  SkillsSearchOut,
  SkillsToggleOut,
} from "../schemas.js";

export const appClient = createAppClient();

export const reposListRef = queryReference<typeof reposList>("repos.list");
export const reposAddRef = mutationReference<typeof reposAdd>("repos.add");
export const reposRemoveRef = mutationReference<typeof reposRemove>("repos.remove");
export const reposDisableRef = mutationReference<typeof reposDisable>("repos.disable");
export const reposEnableRef = mutationReference<typeof reposEnable>("repos.enable");

export const skillsSearchRef = queryReference<typeof skillsSearch>("skills.search");
export const skillsGetRef = queryReference<typeof skillsGet>("skills.get");
export const skillsReadFileRef = queryReference<typeof skillsReadFile>("skills.read_file");
export const skillsRefreshRef = mutationReference<typeof refreshSkills>("skills.refresh");
export const skillsDisableRef = mutationReference<typeof skillsDisable>("skills.disable");
export const skillsEnableRef = mutationReference<typeof skillsEnable>("skills.enable");
export const skillsListDisabledRef = queryReference<typeof skillsListDisabled>("skills.list_disabled");

export const reposListAtom = appClient.queryAtom(reposListRef, { includeDisabled: false }, ReposListOut);
export const skillsListDisabledAtom = appClient.queryAtom(skillsListDisabledRef, {}, SkillsListDisabledOut);

export function addRepo(input: { repo: string; ref?: string; path?: string }) {
  return appClient.mutate(reposAddRef, input, ReposAddOut);
}

export function removeRepo(repo: string) {
  return appClient.mutate(reposRemoveRef, { repo }, ReposRemoveOut);
}

export function disableRepo(repo: string) {
  return appClient.mutate(reposDisableRef, { repo }, ReposToggleOut);
}

export function enableRepo(repo: string) {
  return appClient.mutate(reposEnableRef, { repo }, ReposToggleOut);
}

export function refreshRepos(input: { repo?: string; force?: boolean }) {
  return appClient.mutate(skillsRefreshRef, input, SkillsRefreshOut);
}

export function disableSkill(id: string, reason?: string) {
  return appClient.mutate(skillsDisableRef, { id, ...(reason?.trim() ? { reason: reason.trim() } : {}) }, SkillsToggleOut);
}

export function enableSkill(id: string) {
  return appClient.mutate(skillsEnableRef, { id }, SkillsToggleOut);
}

export function readSkillFile(input: { id: string; path: string; offset?: number; maxChars?: number }) {
  return appClient.query(skillsReadFileRef, input, SkillsReadFileOut);
}

export { SkillsGetOut, SkillsSearchOut };

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return "Request failed. Please try again.";
}

export function formatShortDate(iso?: string): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return "Never synced";
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso;
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (diffSec < 60) return diffSec <= 5 ? "just now" : `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay}d ago`;
}
