import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  decodeText,
  downloadSnapshot,
  parseRefs,
  parseTar,
  RepoError,
  resolveCommit,
  resolveTreeRef,
} from "../github.js";
import { matchRepoRows, parseRepoInput, stripRepoUrl } from "../index.js";
import { blockGlobalFetch, buildInfoRefs, buildPaxRecord, buildTar, buildTarGzResponse } from "./helpers.js";

let restoreFetch: () => void;
beforeAll(() => {
  restoreFetch = blockGlobalFetch();
});
afterAll(() => {
  restoreFetch();
});

const SHA_MAIN = "1111111111111111111111111111111111111111";
const SHA_FEAT = "2222222222222222222222222222222222222222";
const SHA_TAG = "3333333333333333333333333333333333333333";

describe("URL parsing and repo matching", () => {
  test("stripRepoUrl normalizes HTTPS, www, ssh, .git, query and trailing slashes", () => {
    expect(stripRepoUrl("https://github.com/Acme/Skills.git?tab=readme#top")).toBe("Acme/Skills");
    expect(stripRepoUrl("http://www.github.com/Acme/Skills/")).toBe("Acme/Skills");
    expect(stripRepoUrl("git@github.com:Acme/Skills.git")).toBe("Acme/Skills");
    expect(stripRepoUrl("  /Acme/Skills/  ")).toBe("Acme/Skills");
  });

  test("parseRepoInput handles owner/repo, tree URLs, lowercasing, and rejects traversal", () => {
    expect(parseRepoInput({ repo: "https://github.com/Acme/My-Repo" })).toEqual({
      owner: "acme",
      name: "my-repo",
      ref: "",
      path: "",
    });
    expect(parseRepoInput({ repo: "Acme/My-Repo/tree/feat/nested/skills" })).toEqual({
      owner: "acme",
      name: "my-repo",
      ref: "feat",
      path: "nested/skills",
      treeParts: ["feat", "nested", "skills"],
    });
    expect(() => parseRepoInput({ repo: "just-one-segment" })).toThrow();
    expect(() => parseRepoInput({ repo: "acme/repo", path: "../secret" })).toThrow();
    expect(() => parseRepoInput({ repo: "acme/repo/tree/main/../etc" })).toThrow();
    expect(() => parseRepoInput({ repo: "acme/repo", ref: "a".repeat(201) })).toThrow();
  });

  test("matchRepoRows matches by id, case-insensitive owner/name, and disambiguates tree tail", () => {
    const rows = [
      { id: "r1", owner: "acme", name: "skills", ref: "main", path: "a", added_at: 1, enabled: 1 },
      { id: "r2", owner: "acme", name: "skills", ref: "feat/x", path: "b", added_at: 2, enabled: 1 },
    ];
    expect(matchRepoRows(rows, "R1").map((r) => r.id)).toEqual(["r1"]);
    expect(matchRepoRows(rows, "ACME/SKILLS").map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(matchRepoRows(rows, "https://github.com/Acme/Skills/tree/feat/x/b").map((r) => r.id)).toEqual(["r2"]);
  });
});

describe("git smart-HTTP ref resolution", () => {
  test("parseRefs, resolveCommit, and resolveTreeRef handle HEAD, branches with slashes, and peeled tags", async () => {
    const body = buildInfoRefs({
      HEAD: SHA_MAIN,
      "refs/heads/main": SHA_MAIN,
      "refs/heads/feat/sub": SHA_FEAT,
      "refs/tags/v1.0": "4444444444444444444444444444444444444444",
      "refs/tags/v1.0^{}": SHA_TAG,
    });
    const parsed = parseRefs(body);
    expect(parsed.get("HEAD")).toBe(SHA_MAIN);
    expect(parsed.get("refs/heads/feat/sub")).toBe(SHA_FEAT);

    const mockFetch = async () => new Response(body, { status: 200 });
    expect((await resolveCommit(mockFetch, "acme", "skills", "", [])).commit).toBe(SHA_MAIN);
    expect((await resolveCommit(mockFetch, "acme", "skills", "v1.0", [])).commit).toBe(SHA_TAG);
    expect(await resolveTreeRef(mockFetch, "acme", "skills", ["feat", "sub", "dir"], [])).toEqual({
      ref: "feat/sub",
      path: "dir",
      commit: SHA_FEAT,
      credential: null,
    });
    await expect(resolveCommit(mockFetch, "acme", "skills", "missing-ref", [])).rejects.toBeInstanceOf(RepoError);
  });

  test("rejects redirects to non-GitHub hosts and maps /login redirect to auth_required", async () => {
    const evilRedirectFetch = async () =>
      new Response(null, { status: 302, headers: { location: "https://evil.example/repo.git/info/refs" } });
    await expect(resolveCommit(evilRedirectFetch, "acme", "skills", "main", [])).rejects.toMatchObject({
      code: "upstream",
    });

    const loginRedirectFetch = async () =>
      new Response(null, { status: 302, headers: { location: "https://github.com/login?return_to=/" } });
    await expect(resolveCommit(loginRedirectFetch, "acme", "private-repo", "main", [])).rejects.toMatchObject({
      code: "auth_required",
    });
  });

  test("falls back to provided credential with Basic auth header on 401/404", async () => {
    const seenAuth: (string | null)[] = [];
    const body = buildInfoRefs({ HEAD: SHA_MAIN, "refs/heads/main": SHA_MAIN });
    const mockFetch = async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const auth = headers.get("authorization");
      seenAuth.push(auth);
      if (!auth) return new Response(null, { status: 404 });
      return new Response(body, { status: 200 });
    };
    const resolved = await resolveCommit(mockFetch, "acme", "priv", "main", [{ id: "acc1", token: "tok_test" }]);
    expect(resolved.commit).toBe(SHA_MAIN);
    expect(resolved.credential).toEqual({ id: "acc1", token: "tok_test" });
    expect(seenAuth[0]).toBeNull();
    expect(seenAuth[1]).toBe("Basic " + btoa("x-access-token:tok_test"));
  });
});

describe("tar parsing, path safety, and snapshot limits", () => {
  test("parseTar extracts commit from PAX global header, strips root folder, and drops path traversal entries", () => {
    const tar = buildTar([
      { name: "pax_global_header", type: "g", content: buildPaxRecord("comment", SHA_MAIN) },
      { name: "repo-sha/skills/ok/SKILL.md", content: "# OK" },
      { name: "repo-sha/../escape.txt", content: "bad" },
      { name: "repo-sha/skills/../../evil.txt", content: "bad" },
      { name: "repo-sha/dir/", type: "5", content: "" },
    ]);
    const parsed = parseTar(tar);
    expect(parsed.commit).toBe(SHA_MAIN);
    expect(parsed.files.map((f) => f.path)).toEqual(["skills/ok/SKILL.md"]);
  });

  test("downloadSnapshot streams gzip tarballs, skips traversal, and enforces maxArchiveBytes", async () => {
    const mockFetch = async () =>
      buildTarGzResponse(
        "acme-skills-" + SHA_MAIN.slice(0, 7),
        SHA_MAIN,
        { "ok/SKILL.md": "# Ok" },
        [{ name: "acme-skills-" + SHA_MAIN.slice(0, 7) + "/../evil.txt", content: "nope" }],
      );
    const snap = await downloadSnapshot(mockFetch, "acme", "skills", SHA_MAIN, null);
    expect(snap.commit).toBe(SHA_MAIN);
    expect(snap.files.map((f) => f.path)).toEqual(["ok/SKILL.md"]);

    const tooBigFetch = async () =>
      new Response(new Uint8Array(64), {
        status: 200,
        headers: { "content-length": "1000" },
      });
    await expect(
      downloadSnapshot(tooBigFetch, "acme", "skills", SHA_MAIN, null, undefined, 100),
    ).rejects.toMatchObject({ code: "too_large" });
  });

  test("decodeText detects binary (NUL and invalid UTF-8) and too_large", () => {
    expect(decodeText(new TextEncoder().encode("hello"))).toEqual({ text: "hello" });
    expect(decodeText(new Uint8Array([65, 0, 66]))).toEqual({ skipped: "binary" });
    expect(decodeText(new Uint8Array([0xff, 0xfe]))).toEqual({ skipped: "binary" });
    expect(decodeText(new Uint8Array(10), true)).toEqual({ skipped: "too_large" });
    expect(decodeText(new Uint8Array(10), false, true)).toEqual({ skipped: "binary" });
  });
});
