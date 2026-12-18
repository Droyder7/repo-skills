import { decodeText, type RepoFile } from "./github.js";

export type SkillEntry = {
  /** Stable id: "<repoId>:<skill directory>" (directory "" means the repository root). */
  id: string;
  name: string;
  description: string;
  /** Skill directory relative to the repository root. */
  dir: string;
  /** Other text files in the skill directory, relative to the skill directory. */
  files: string[];
  skipped: { path: string; reason: string }[];
};

export type SkillDoc = { skill: string; files: Record<string, string> };

const MAX_SKILLS_PER_REPO = 500;

function unescapeDoubleQuoted(inner: string): string {
  let out = "";
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (ch === "\\" && i + 1 < inner.length) {
      const next = inner[++i]!;
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === '"' || next === "\\" || next === "/") out += next;
      else out += "\\" + next;
    } else {
      out += ch;
    }
  }
  return out;
}

function parseQuotedScalar(v: string): { complete: boolean; value: string } {
  const quote = v[0];
  if (quote === '"') {
    for (let i = 1; i < v.length; i++) {
      if (v[i] === "\\") {
        i++;
        continue;
      }
      if (v[i] === '"') {
        const rest = v.slice(i + 1).trim();
        if (rest === "" || rest.startsWith("#")) {
          return { complete: true, value: unescapeDoubleQuoted(v.slice(1, i)) };
        }
        return { complete: false, value: v };
      }
    }
    return { complete: false, value: v };
  }
  if (quote === "'") {
    for (let i = 1; i < v.length; i++) {
      if (v[i] === "'") {
        if (v[i + 1] === "'") {
          i++;
          continue;
        }
        const rest = v.slice(i + 1).trim();
        if (rest === "" || rest.startsWith("#")) {
          return { complete: true, value: v.slice(1, i).replace(/''/g, "'") };
        }
        return { complete: false, value: v };
      }
    }
    return { complete: false, value: v };
  }
  return { complete: false, value: v };
}

function stripUnquotedComment(v: string): string {
  return v.replace(/(?:^|[ \t]+)#.*$/, "").trim();
}

function unquote(v: string): string {
  v = v.trim();
  if (v.startsWith('"') || v.startsWith("'")) {
    const parsed = parseQuotedScalar(v);
    if (parsed.complete) return parsed.value;
  }
  return stripUnquotedComment(v);
}

/** Minimal YAML frontmatter reader for top-level scalar keys (plain, quoted, folded and literal blocks). */
export function parseFrontmatter(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const src = text.replace(/^\uFEFF/, "");
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(src);
  if (!m) return out;
  const lines = (m[1] ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const km = /^([A-Za-z0-9_-]+):(?:[ \t]+(.*))?$/.exec(line);
    if (!km) continue;
    const key = km[1] ?? "";
    let value = (km[2] ?? "").trim();
    const blockMatch = /^([|>])[-+]?(?:[ \t]+#.*)?$/.exec(value);
    if (blockMatch) {
      const folded = blockMatch[1] === ">";
      const block: string[] = [];
      while (i + 1 < lines.length && ((lines[i + 1] ?? "") === "" || /^[ \t]/.test(lines[i + 1] ?? ""))) {
        block.push((lines[++i] ?? "").trim());
      }
      value = folded ? block.join(" ").replace(/  +/g, " ").trim() : block.join("\n").trim();
      out[key] = value;
      continue;
    }
    if (value === "" || value.startsWith("#")) {
      // Possibly a nested mapping, list, or comment-only value; skip nested lines.
      continue;
    }
    if (value.startsWith('"') || value.startsWith("'")) {
      let parsed = parseQuotedScalar(value);
      while (!parsed.complete && i + 1 < lines.length && /^[ \t]/.test(lines[i + 1] ?? "")) {
        value += " " + (lines[++i] ?? "").trim();
        parsed = parseQuotedScalar(value);
      }
      out[key] = parsed.complete ? parsed.value : stripUnquotedComment(value);
      continue;
    }
    out[key] = unquote(value);
  }
  return out;
}

const dirname = (p: string) => {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
};
const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

function within(path: string, sub: string): boolean {
  if (!sub) return true;
  return path === sub || path.startsWith(sub + "/");
}

/** Find skill folders (containing SKILL.md) under an optional subfolder, and collect their text files. */
export function discoverSkills(
  repoId: string,
  allFiles: RepoFile[],
  subPath: string,
): { entries: SkillEntry[]; docs: Map<string, SkillDoc> } {
  const sub = subPath.replace(/^\/+|\/+$/g, "");
  const textFiles = new Map<string, string>();
  const skippedFiles = new Map<string, string>();
  for (const f of allFiles) {
    if (!within(f.path, sub)) continue;
    if (f.path.split("/").some((seg) => seg === ".git" || seg === "node_modules")) continue;
    const d = decodeText(f.bytes, f.tooLarge, f.binary);
    if ("text" in d) textFiles.set(f.path, d.text);
    else skippedFiles.set(f.path, d.skipped);
  }
  const skillDirs: string[] = [];
  for (const p of textFiles.keys()) {
    if (basename(p) === "SKILL.md") skillDirs.push(dirname(p));
  }
  skillDirs.sort();
  const entries: SkillEntry[] = [];
  const docs = new Map<string, SkillDoc>();
  for (const dir of skillDirs.slice(0, MAX_SKILLS_PER_REPO)) {
    const skillMd = textFiles.get(dir ? dir + "/SKILL.md" : "SKILL.md") ?? "";
    const fm = parseFrontmatter(skillMd);
    const nested = skillDirs.filter((d) => d !== dir && (dir === "" ? d !== "" : d.startsWith(dir + "/")));
    const files: string[] = [];
    const skipped: { path: string; reason: string }[] = [];
    const contents: Record<string, string> = {};
    const prefix = dir ? dir + "/" : "";
    for (const [p, t] of textFiles) {
      if (!p.startsWith(prefix) || p === prefix + "SKILL.md") continue;
      if (nested.some((n) => p.startsWith(n + "/"))) continue;
      const rel = p.slice(prefix.length);
      files.push(rel);
      contents[rel] = t;
    }
    for (const [p, reason] of skippedFiles) {
      if (!p.startsWith(prefix)) continue;
      if (nested.some((n) => p.startsWith(n + "/"))) continue;
      skipped.push({ path: p.slice(prefix.length), reason });
    }
    files.sort();
    skipped.sort((a, b) => a.path.localeCompare(b.path));
    const id = repoId + ":" + dir;
    entries.push({
      id,
      name: (fm.name || basename(dir) || "root").slice(0, 200),
      description: (fm.description || "").slice(0, 2000),
      dir,
      files,
      skipped,
    });
    docs.set(id, { skill: skillMd, files: contents });
  }
  return { entries, docs };
}
