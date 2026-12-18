import { array, boolean, number, object, string, type Infer } from "apps";

export const RepoOut = object({
  id: string(),
  repo: string(),
  ref: string(),
  path: string(),
  addedAt: string(),
  enabled: boolean(),
});

export const RepoListItemOut = object({
  id: string(),
  repo: string(),
  ref: string(),
  path: string(),
  addedAt: string(),
  enabled: boolean(),
  disabledSkillCount: number(),
  skillCount: number().optional(),
  commit: string().optional(),
  lastSyncedAt: string().optional(),
  lastCheckedAt: string().optional(),
  lastError: string().optional(),
});

export const ReposListIn = object({
  includeDisabled: boolean({ description: "Also return the list of individually disabled skills" }).optional(),
});

export const ReposListOut = object({
  repos: array(RepoListItemOut),
  disabledSkills: array(
    object({
      id: string(),
      repo: string(),
      path: string(),
      reason: string().optional(),
      disabledAt: string(),
    }),
  ).optional(),
  githubAccountsConnected: number(),
});

export const ReposAddIn = object({
  repo: string({ description: 'Repository as "owner/repo" or a GitHub URL' }),
  ref: string({ description: "Branch, tag or commit (default: the default branch)" }).optional(),
  path: string({ description: "Subfolder to search for skills (default: whole repository)" }).optional(),
});

export const ReposAddOut = object({
  added: boolean(),
  repo: RepoOut,
  commit: string(),
  skillCount: number(),
  skills: array(string()),
  note: string(),
});

export const ReposRemoveIn = object({
  repo: string({ description: 'Repository id or "owner/repo"' }),
});

export const ReposRemoveOut = object({
  removed: array(RepoOut),
});

export const ReposToggleIn = object({
  repo: string({ description: 'Repository id or "owner/repo"' }),
});

export const ReposToggleOut = object({
  repos: array(RepoOut),
  changed: boolean(),
  note: string(),
});

export const SkillSummary = object({
  id: string(),
  name: string(),
  description: string(),
  repo: string(),
  ref: string(),
  path: string(),
  commit: string(),
  enabled: boolean(),
  disabledBy: string().optional(),
});

export const SkillsRefreshIn = object({
  repo: string({ description: 'Optional repository id or "owner/repo"' }).optional(),
  force: boolean({ description: "Re-download tarballs even if commit is unchanged (default true)" }).optional(),
});

export const SkillsRefreshOut = object({
  repositories: array(
    object({
      id: string(),
      repo: string(),
      ref: string(),
      commit: string(),
      skillCount: number(),
      error: string().optional(),
    }),
  ),
  skippedDisabled: array(string()),
});

export const SkillsSearchIn = object({
  query: string({ description: "Words to match against skill name, description and path" }).optional(),
  repo: string({ description: 'Limit to one repository id or "owner/repo"' }).optional(),
  limit: number({ description: "Max results, default 50, max 200" }).optional(),
  offset: number({ description: "Skip this many results (pagination)" }).optional(),
  includeDisabled: boolean({
    description: "Also include disabled skills and skills of disabled repositories, marked enabled: false",
  }).optional(),
});

export const SkillsSearchOut = object({
  skills: array(SkillSummary),
  total: number(),
  nextOffset: number().optional(),
  repositories: array(
    object({
      id: string(),
      repo: string(),
      ref: string(),
      commit: string(),
      skillCount: number(),
      enabled: boolean(),
      error: string().optional(),
    }),
  ),
});

export const SkillsGetIn = object({
  id: string({ description: "Skill id from skills.search" }),
  offset: number().optional(),
  maxChars: number({ description: "Default 20000, max 100000" }).optional(),
});

export const SkillsGetOut = object({
  id: string(),
  name: string(),
  description: string(),
  repo: string(),
  ref: string(),
  path: string(),
  commit: string(),
  skillMd: string(),
  offset: number(),
  nextOffset: number().optional(),
  totalChars: number(),
  files: array(string()),
  skippedFiles: array(object({ path: string(), reason: string() })),
});

export const SkillsReadFileIn = object({
  id: string({ description: "Skill id from skills.search" }),
  path: string({ description: "File path relative to the skill directory, from skills.get" }),
  offset: number().optional(),
  maxChars: number({ description: "Default 20000, max 100000" }).optional(),
});

export const SkillsReadFileOut = object({
  id: string(),
  path: string(),
  commit: string(),
  content: string(),
  offset: number(),
  nextOffset: number().optional(),
  totalChars: number(),
});

export const SkillsDisableIn = object({
  id: string({ description: "Skill id from skills.search" }),
  reason: string({ description: "Optional note on why it is disabled" }).optional(),
});

export const SkillsEnableIn = object({
  id: string({ description: "Skill id" }),
});

export const SkillsToggleOut = object({
  id: string(),
  repo: string(),
  path: string(),
  enabled: boolean(),
  changed: boolean(),
  note: string(),
});

export const SkillsListDisabledIn = object({});

export const SkillsListDisabledOut = object({
  disabledRepos: array(RepoOut),
  disabledSkills: array(
    object({
      id: string(),
      repo: string(),
      path: string(),
      repoEnabled: boolean(),
      reason: string().optional(),
      disabledAt: string(),
    }),
  ),
});

export type RepoListItem = Infer<typeof RepoListItemOut>;
export type ReposListResult = Infer<typeof ReposListOut>;
export type ReposAddResult = Infer<typeof ReposAddOut>;
export type SkillsRefreshResult = Infer<typeof SkillsRefreshOut>;
export type SkillSummaryItem = Infer<typeof SkillSummary>;
export type SkillsSearchResult = Infer<typeof SkillsSearchOut>;
export type SkillsGetResult = Infer<typeof SkillsGetOut>;
export type SkillsReadFileResult = Infer<typeof SkillsReadFileOut>;
export type SkillsListDisabledResult = Infer<typeof SkillsListDisabledOut>;
