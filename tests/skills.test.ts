import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { discoverSkills, parseFrontmatter } from "../skills.js";
import type { RepoFile } from "../github.js";
import { blockGlobalFetch } from "./helpers.js";

let restoreFetch: () => void;
beforeAll(() => {
  restoreFetch = blockGlobalFetch();
});
afterAll(() => {
  restoreFetch();
});

const enc = (text: string) => new TextEncoder().encode(text);

describe("parseFrontmatter", () => {
  test("parses plain, quoted, BOM-prefixed, and commented scalars", () => {
    const md = [
      "\uFEFF---",
      "name: my-skill # trailing comment",
      'description: "Handles \\"quoted\\" text\\nand lines"',
      "single: 'it''s valid' # comment",
      "empty:",
      "  nested: ignored",
      "---",
      "# Body",
    ].join("\n");

    expect(parseFrontmatter(md)).toEqual({
      name: "my-skill",
      description: 'Handles "quoted" text\nand lines',
      single: "it's valid",
    });
  });

  test("parses folded (>) and literal (|) block scalars", () => {
    const md = [
      "---",
      "name: block-skill",
      "description: >-",
      "  First line",
      "  second line",
      "notes: |",
      "  Line one",
      "  Line two",
      "---",
      "Body text",
    ].join("\n");

    expect(parseFrontmatter(md)).toEqual({
      name: "block-skill",
      description: "First line second line",
      notes: "Line one\nLine two",
    });
  });

  test("returns empty object when frontmatter fences are missing", () => {
    expect(parseFrontmatter("# Just a heading\nNo frontmatter here.")).toEqual({});
  });
});

describe("discoverSkills", () => {
  test("discovers skills under optional subfolder and excludes .git and node_modules", () => {
    const files: RepoFile[] = [
      { path: "README.md", bytes: enc("root readme") },
      { path: "skills/alpha/SKILL.md", bytes: enc("---\nname: Alpha\ndescription: First\n---\n# Alpha") },
      { path: "skills/alpha/guide.md", bytes: enc("Alpha guide") },
      { path: "skills/alpha/img.bin", bytes: new Uint8Array([0, 1, 2, 3]), binary: true },
      { path: "skills/alpha/huge.txt", bytes: new Uint8Array(0), tooLarge: true },
      { path: "skills/alpha/nested/SKILL.md", bytes: enc("---\nname: Nested\n---\n# Nested") },
      { path: "skills/alpha/nested/ref.md", bytes: enc("Nested ref") },
      { path: "skills/.git/SKILL.md", bytes: enc("---\nname: IgnoredGit\n---") },
      { path: "skills/node_modules/pkg/SKILL.md", bytes: enc("---\nname: IgnoredNM\n---") },
      { path: "other/SKILL.md", bytes: enc("---\nname: Outside\n---") },
    ];

    const { entries, docs } = discoverSkills("r1", files, "/skills/");

    expect(entries.map((e) => e.id)).toEqual(["r1:skills/alpha", "r1:skills/alpha/nested"]);
    const alpha = entries[0]!;
    expect(alpha.name).toBe("Alpha");
    expect(alpha.description).toBe("First");
    expect(alpha.files).toEqual(["guide.md"]);
    expect(alpha.skipped).toEqual([
      { path: "huge.txt", reason: "too_large" },
      { path: "img.bin", reason: "binary" },
    ]);
    expect(docs.get("r1:skills/alpha")?.files).toEqual({ "guide.md": "Alpha guide" });
    expect(docs.get("r1:skills/alpha/nested")?.files).toEqual({ "ref.md": "Nested ref" });
  });

  test("handles root-level SKILL.md and falls back to 'root' name", () => {
    const files: RepoFile[] = [
      { path: "SKILL.md", bytes: enc("# No frontmatter") },
      { path: "helper.txt", bytes: enc("helper") },
    ];

    const { entries, docs } = discoverSkills("rroot", files, "");
    expect(entries).toEqual([
      {
        id: "rroot:",
        name: "root",
        description: "",
        dir: "",
        files: ["helper.txt"],
        skipped: [],
      },
    ]);
    expect(docs.get("rroot:")?.skill).toBe("# No frontmatter");
  });
});
