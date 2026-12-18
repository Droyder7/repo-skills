import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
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
import type {
  ReposAddResult,
  ReposListResult,
  SkillsGetResult,
  SkillsListDisabledResult,
  SkillsReadFileResult,
  SkillsRefreshResult,
  SkillsSearchResult,
} from "../schemas.js";
import {
  blockGlobalFetch,
  buildInfoRefs,
  buildTarGzResponse,
  createTestContext,
  createTestDb,
  MIGRATION_FILES,
  runOp,
} from "./helpers.js";

let restoreFetch: () => void;
beforeAll(() => {
  restoreFetch = blockGlobalFetch();
});
afterAll(() => {
  restoreFetch();
});

const SHA_1 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SHA_2 = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function createFakeGitHub(state: {
  repos: Record<string, { commit: string; files: Record<string, string>; failInfoRefs?: number }>;
}) {
  let infoRefCalls = 0;
  let tarballCalls = 0;
  const fetch = async (url: string) => {
    const infoMatch = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\.git\/info\/refs/.exec(url);
    if (infoMatch) {
      infoRefCalls++;
      const key = `${infoMatch[1]}/${infoMatch[2]}`.toLowerCase();
      const repo = state.repos[key];
      if (!repo) return new Response(null, { status: 404 });
      if (repo.failInfoRefs) return new Response(null, { status: repo.failInfoRefs });
      return new Response(buildInfoRefs({ HEAD: repo.commit, "refs/heads/main": repo.commit }), { status: 200 });
    }
    const tarMatch = /^https:\/\/codeload\.github\.com\/([^/]+)\/([^/]+)\/tar\.gz\/([0-9a-f]{40})$/.exec(url);
    if (tarMatch) {
      tarballCalls++;
      const key = `${tarMatch[1]}/${tarMatch[2]}`.toLowerCase();
      const repo = state.repos[key];
      if (!repo) return new Response(null, { status: 404 });
      return buildTarGzResponse(`${tarMatch[1]}-${tarMatch[2]}-${repo.commit.slice(0, 7)}`, repo.commit, repo.files);
    }
    throw new Error(`Unexpected URL in fake GitHub: ${url}`);
  };
  return {
    fetch,
    get infoRefCalls() {
      return infoRefCalls;
    },
    get tarballCalls() {
      return tarballCalls;
    },
    resetCounts() {
      infoRefCalls = 0;
      tarballCalls = 0;
    },
  };
}

describe("SQLite migrations (0001-0004)", () => {
  test("0001-0004 apply cleanly and normalize repo names case-insensitively", () => {
    const db = createTestDb(MIGRATION_FILES.slice(0, 2));
    db.exec("INSERT INTO repos (id, owner, name, ref, path, added_at) VALUES ('r1', 'Acme', 'Skills', '', '', 100)");
    // Apply 0003 and 0004 over populated 0001+0002 database.
    db.exec(readFileSync(join(import.meta.dir, "..", "migrations", "0003_case_insensitive_repos.sql"), "utf8"));
    db.exec(readFileSync(join(import.meta.dir, "..", "migrations", "0004_persisted_catalog.sql"), "utf8"));

    const row = db.query("SELECT owner, name FROM repos WHERE id = 'r1'").get() as { owner: string; name: string };
    expect(row).toEqual({ owner: "acme", name: "skills" });
    expect(() =>
      db.exec("INSERT INTO repos (id, owner, name, ref, path, added_at) VALUES ('r2', 'ACME', 'skills', '', '', 200)"),
    ).toThrow();

    const tables = db
      .query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as { name: string }[];
    expect(tables.map((t) => t.name)).toEqual(["disabled_skills", "repo_sync", "repos", "skills"]);
    const indexes = db
      .query("SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('repos_identity', 'skills_repo') ORDER BY name")
      .all() as { name: string }[];
    expect(indexes.map((i) => i.name)).toEqual(["repos_identity", "skills_repo"]);
  });
});

describe("persisted catalog, sync, and tools", () => {
  test("repos.add persists catalog, skills.search serves locally without network, and repos.list reports metadata", async () => {
    const gh = createFakeGitHub({
      repos: {
        "acme/skills": {
          commit: SHA_1,
          files: {
            "alpha/SKILL.md": "---\nname: alpha\ndescription: Alpha skill\n---\n# Alpha body",
            "alpha/ref.md": "Alpha reference doc",
            "beta/SKILL.md": "---\nname: beta\ndescription: Mentions alpha workflow\n---\n# Beta body",
          },
        },
      },
    });
    const { db, ctx } = createTestContext({ fetch: gh.fetch });

    const added = await runOp<unknown, ReposAddResult>(reposAdd, ctx, { repo: "Acme/Skills" });
    expect(added.added).toBe(true);
    expect(added.repo.repo).toBe("acme/skills");
    expect(added.commit).toBe(SHA_1);
    expect(added.skillCount).toBe(2);

    // Duplicate add with different casing reuses the existing row.
    const dup = await runOp<unknown, ReposAddResult>(reposAdd, ctx, { repo: "ACME/skills" });
    expect(dup.added).toBe(false);
    expect(dup.repo.id).toBe(added.repo.id);
    expect(dup.note).toBe("Already configured.");

    // Search must serve from SQLite with zero network calls.
    gh.resetCounts();
    const searchRes = await runOp<unknown, SkillsSearchResult>(skillsSearch, ctx, { query: "alpha" });
    expect(gh.infoRefCalls).toBe(0);
    expect(gh.tarballCalls).toBe(0);
    expect(searchRes.total).toBe(2);
    // Exact name match (score 5) ranks ahead of description match (score 1).
    expect(searchRes.skills.map((s) => s.name)).toEqual(["alpha", "beta"]);
    expect(searchRes.repositories[0]?.skillCount).toBe(2);

    // repos.list exposes persisted sync metadata.
    const listRes = await runOp<unknown, ReposListResult>(reposList, ctx, {});
    expect(listRes.repos).toHaveLength(1);
    expect(listRes.repos[0]?.skillCount).toBe(2);
    expect(listRes.repos[0]?.commit).toBe(SHA_1);
    expect(listRes.repos[0]?.lastSyncedAt).toBeDefined();
    expect(listRes.repos[0]?.lastCheckedAt).toBeDefined();
    expect(listRes.repos[0]?.lastError).toBeUndefined();

    // skills.get and skills.read_file serve from cache cleanly.
    const skillId = added.repo.id + ":alpha";
    const got = await runOp<unknown, SkillsGetResult>(skillsGet, ctx, { id: skillId });
    expect(got.skillMd).toContain("# Alpha body");
    expect(got.files).toEqual(["ref.md"]);
    const read = await runOp<unknown, SkillsReadFileResult>(skillsReadFile, ctx, { id: skillId, path: "ref.md" });
    expect(read.content).toBe("Alpha reference doc");

    // Ensure rows exist in SQLite tables.
    expect((db.query("SELECT COUNT(*) AS n FROM skills").get() as { n: number }).n).toBe(2);
    expect((db.query("SELECT COUNT(*) AS n FROM repo_sync").get() as { n: number }).n).toBe(1);
  });

  test("sync skips tarball when commit is unchanged (force: false) and replaces rows on new commit", async () => {
    const state = {
      repos: {
        "acme/skills": {
          commit: SHA_1,
          files: {
            "one/SKILL.md": "---\nname: one\ndescription: First\n---\n# One",
            "two/SKILL.md": "---\nname: two\ndescription: Second\n---\n# Two",
          },
        },
      },
    };
    const gh = createFakeGitHub(state);
    const { db, ctx } = createTestContext({ fetch: gh.fetch });

    await runOp<unknown, ReposAddResult>(reposAdd, ctx, { repo: "acme/skills" });
    const beforeSync = db.query("SELECT synced_at, checked_at FROM repo_sync").get() as {
      synced_at: number;
      checked_at: number;
    };

    // Unchanged commit with force: false skips tarball download.
    gh.resetCounts();
    const skipped = await runOp<unknown, SkillsRefreshResult>(refreshSkills, ctx, { force: false });
    expect(gh.infoRefCalls).toBe(1);
    expect(gh.tarballCalls).toBe(0);
    expect(skipped.repositories[0]?.commit).toBe(SHA_1);
    expect(skipped.repositories[0]?.skillCount).toBe(2);
    expect(skipped.repositories[0]?.error).toBeUndefined();
    const afterSkip = db.query("SELECT synced_at, checked_at FROM repo_sync").get() as {
      synced_at: number;
      checked_at: number;
    };
    expect(afterSkip.synced_at).toBe(beforeSync.synced_at);
    expect(afterSkip.checked_at).toBeGreaterThanOrEqual(beforeSync.checked_at);

    // Advance commit and remove one skill: refresh replaces persisted skills rows.
    state.repos["acme/skills"] = {
      commit: SHA_2,
      files: {
        "three/SKILL.md": "---\nname: three\ndescription: Replacement\n---\n# Three",
      },
    };
    gh.resetCounts();
    const updated = await runOp<unknown, SkillsRefreshResult>(refreshSkills, ctx, { force: false });
    expect(gh.infoRefCalls).toBe(1);
    expect(gh.tarballCalls).toBe(1);
    expect(updated.repositories[0]?.commit).toBe(SHA_2);
    expect(updated.repositories[0]?.skillCount).toBe(1);

    const searchAfter = await runOp<unknown, SkillsSearchResult>(skillsSearch, ctx, {});
    expect(searchAfter.skills.map((s) => s.name)).toEqual(["three"]);
    expect(searchAfter.skills[0]?.commit).toBe(SHA_2);
  });

  test("refresh error preserves last-good skills and commit_sha while recording checked_at and last_error", async () => {
    const state: { repos: Record<string, { commit: string; files: Record<string, string>; failInfoRefs?: number }> } = {
      repos: {
        "acme/skills": {
          commit: SHA_1,
          files: {
            "stable/SKILL.md": "---\nname: stable\ndescription: Still searchable\n---\n# Stable",
          },
        },
      },
    };
    const gh = createFakeGitHub(state);
    const { db, ctx } = createTestContext({ fetch: gh.fetch });

    await runOp<unknown, ReposAddResult>(reposAdd, ctx, { repo: "acme/skills" });
    state.repos["acme/skills"]!.failInfoRefs = 500;

    const failed = await runOp<unknown, SkillsRefreshResult>(refreshSkills, ctx, { force: true });
    expect(failed.repositories[0]?.commit).toBe(SHA_1);
    expect(failed.repositories[0]?.skillCount).toBe(1);
    expect(failed.repositories[0]?.error).toContain("500");

    const syncRow = db.query("SELECT commit_sha, synced_at, checked_at, last_error FROM repo_sync").get() as {
      commit_sha: string;
      synced_at: number | null;
      checked_at: number | null;
      last_error: string | null;
    };
    expect(syncRow.commit_sha).toBe(SHA_1);
    expect(syncRow.synced_at).not.toBeNull();
    expect(syncRow.checked_at).not.toBeNull();
    expect(syncRow.last_error).toContain("500");

    const search = await runOp<unknown, SkillsSearchResult>(skillsSearch, ctx, {});
    expect(search.skills.map((s) => s.name)).toEqual(["stable"]);
    expect(search.repositories[0]?.error).toContain("500");

    const list = await runOp<unknown, ReposListResult>(reposList, ctx, {});
    expect(list.repos[0]?.lastError).toContain("500");
    expect(list.repos[0]?.skillCount).toBe(1);
    expect(list.repos[0]?.commit).toBe(SHA_1);
  });

  test("skills.search scoring and alphabetical tie-break ordering", async () => {
    const gh = createFakeGitHub({
      repos: {
        "acme/skills": {
          commit: SHA_1,
          files: {
            "a/SKILL.md": "---\nname: z-tool\ndescription: Helps with lint checks\n---",
            "b/SKILL.md": "---\nname: a-tool\ndescription: Helps with lint checks\n---",
            "c/SKILL.md": "---\nname: linter\ndescription: Runs checks\n---",
            "d/SKILL.md": "---\nname: lint\ndescription: Exact match\n---",
          },
        },
      },
    });
    const { ctx } = createTestContext({ fetch: gh.fetch });
    await runOp<unknown, ReposAddResult>(reposAdd, ctx, { repo: "acme/skills" });

    const res = await runOp<unknown, SkillsSearchResult>(skillsSearch, ctx, { query: "lint" });
    // Exact name "lint" (5), partial name "linter" (3), description matches tied (1) sorted alphabetically.
    expect(res.skills.map((s) => s.name)).toEqual(["lint", "linter", "a-tool", "z-tool"]);
  });

  test("unsynced repository (synced_at IS NULL) falls back to live catalog loading", async () => {
    const gh = createFakeGitHub({
      repos: {
        "acme/live": {
          commit: SHA_1,
          files: {
            "live-one/SKILL.md": "---\nname: live-one\ndescription: Loaded live\n---\n# Live",
          },
        },
      },
    });
    const { db, ctx } = createTestContext({ fetch: gh.fetch });

    db.exec("INSERT INTO repos (id, owner, name, ref, path, added_at, enabled) VALUES ('rlive', 'acme', 'live', '', '', 100, 1)");
    db.exec("INSERT INTO repo_sync (repo_id, commit_sha, authenticated, synced_at, checked_at, last_error) VALUES ('rlive', '', 0, NULL, 200, 'temp')");

    const res = await runOp<unknown, SkillsSearchResult>(skillsSearch, ctx, {});
    expect(gh.infoRefCalls).toBe(1);
    expect(gh.tarballCalls).toBe(1);
    expect(res.skills.map((s) => s.name)).toEqual(["live-one"]);
    expect(res.skills[0]?.commit).toBe(SHA_1);

    const list = await runOp<unknown, ReposListResult>(reposList, ctx, {});
    expect(list.repos[0]?.skillCount).toBeUndefined();
    expect(list.repos[0]?.lastError).toBe("temp");
  });

  test("disabled repo and disabled skill filtering across search, get, refresh, and list_disabled", async () => {
    const gh = createFakeGitHub({
      repos: {
        "acme/one": {
          commit: SHA_1,
          files: {
            "keep/SKILL.md": "---\nname: keep\ndescription: Enabled\n---\n# Keep",
            "off/SKILL.md": "---\nname: off\ndescription: Turned off\n---\n# Off",
          },
        },
        "acme/two": {
          commit: SHA_2,
          files: {
            "hidden/SKILL.md": "---\nname: hidden\ndescription: In disabled repo\n---\n# Hidden",
          },
        },
      },
    });
    const { ctx } = createTestContext({ fetch: gh.fetch });
    const r1 = await runOp<unknown, ReposAddResult>(reposAdd, ctx, { repo: "acme/one" });
    const r2 = await runOp<unknown, ReposAddResult>(reposAdd, ctx, { repo: "acme/two" });

    await runOp(skillsDisable, ctx, { id: r1.repo.id + ":off", reason: "deprecated" });
    await runOp(reposDisable, ctx, { repo: "ACME/TWO" });

    const defaultSearch = await runOp<unknown, SkillsSearchResult>(skillsSearch, ctx, {});
    expect(defaultSearch.skills.map((s) => s.name)).toEqual(["keep"]);
    expect(defaultSearch.repositories.find((r) => r.id === r1.repo.id)?.skillCount).toBe(1);

    const allSearch = await runOp<unknown, SkillsSearchResult>(skillsSearch, ctx, { includeDisabled: true });
    expect(allSearch.skills.map((s) => [s.name, s.enabled, s.disabledBy])).toEqual([
      ["hidden", false, "repo"],
      ["keep", true, undefined],
      ["off", false, "skill"],
    ]);

    await expect(runOp(skillsGet, ctx, { id: r1.repo.id + ":off" })).rejects.toThrow("disabled");
    await expect(runOp(skillsGet, ctx, { id: r2.repo.id + ":hidden" })).rejects.toThrow("disabled");

    gh.resetCounts();
    const refreshed = await runOp<unknown, SkillsRefreshResult>(refreshSkills, ctx, { force: false });
    expect(refreshed.skippedDisabled).toEqual(["acme/two"]);
    expect(refreshed.repositories.map((r) => r.repo)).toEqual(["acme/one"]);
    expect(gh.infoRefCalls).toBe(1);

    const disabledList = await runOp<unknown, SkillsListDisabledResult>(skillsListDisabled, ctx, {});
    expect(disabledList.disabledRepos.map((r) => r.repo)).toEqual(["acme/two"]);
    expect(disabledList.disabledSkills).toHaveLength(1);
    expect(disabledList.disabledSkills[0]?.reason).toBe("deprecated");

    await runOp(skillsEnable, ctx, { id: r1.repo.id + ":off" });
    await runOp(reposEnable, ctx, { repo: r2.repo.id });
    const reenabledSearch = await runOp<unknown, SkillsSearchResult>(skillsSearch, ctx, {});
    expect(reenabledSearch.skills.map((s) => s.name)).toEqual(["hidden", "keep", "off"]);
  });

  test("repos.remove cleans up repos, disabled_skills, repo_sync, and skills tables", async () => {
    const gh = createFakeGitHub({
      repos: {
        "acme/remove-me": {
          commit: SHA_1,
          files: {
            "s1/SKILL.md": "---\nname: s1\ndescription: Temp\n---\n# Temp",
          },
        },
      },
    });
    const { db, ctx } = createTestContext({ fetch: gh.fetch });
    const added = await runOp<unknown, ReposAddResult>(reposAdd, ctx, { repo: "acme/remove-me" });
    await runOp(skillsDisable, ctx, { id: added.repo.id + ":s1", reason: "temp" });

    expect((db.query("SELECT COUNT(*) AS n FROM repos").get() as { n: number }).n).toBe(1);
    expect((db.query("SELECT COUNT(*) AS n FROM disabled_skills").get() as { n: number }).n).toBe(1);
    expect((db.query("SELECT COUNT(*) AS n FROM repo_sync").get() as { n: number }).n).toBe(1);
    expect((db.query("SELECT COUNT(*) AS n FROM skills").get() as { n: number }).n).toBe(1);

    await runOp(reposRemove, ctx, { repo: "ACME/REMOVE-ME" });

    expect((db.query("SELECT COUNT(*) AS n FROM repos").get() as { n: number }).n).toBe(0);
    expect((db.query("SELECT COUNT(*) AS n FROM disabled_skills").get() as { n: number }).n).toBe(0);
    expect((db.query("SELECT COUNT(*) AS n FROM repo_sync").get() as { n: number }).n).toBe(0);
    expect((db.query("SELECT COUNT(*) AS n FROM skills").get() as { n: number }).n).toBe(0);
  });
});
