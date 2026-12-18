// GitHub access without the REST API: refs are resolved through the git smart-HTTP
// advertisement and snapshots are downloaded as codeload tarballs. Both work
// anonymously for public repositories and with a token for private ones.

export type Credential = { id: string; token: string } | null;

export class RepoError extends Error {
  constructor(
    readonly code:
      | "not_found"
      | "auth_required"
      | "ref_not_found"
      | "too_large"
      | "upstream",
    message: string,
  ) {
    super(message);
    this.name = "RepoError";
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024; // compressed download
const MAX_UNPACKED_BYTES = 1024 * 1024 * 1024; // unpacked bytes streamed through
const MAX_RETAINED_BYTES = 40 * 1024 * 1024; // file contents kept (files over 1.5 MB are never kept)
const MAX_TEXT_FILE_BYTES = 1_500_000;

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin);
}

function authHeaders(cred: Credential): Record<string, string> {
  if (!cred) return {};
  return { Authorization: "Basic " + toBase64Utf8("x-access-token:" + cred.token) };
}

export type ResolvedRef = { commit: string; credential: Credential };

const MAX_REDIRECTS = 5;

function isAllowedGitHubRedirect(url: URL): boolean {
  return url.protocol === "https:" && (url.hostname === "github.com" || url.hostname.endsWith(".github.com"));
}

async function fetchInfoRefs(
  fetcher: FetchLike,
  owner: string,
  name: string,
  cred: Credential,
  signal?: AbortSignal,
): Promise<Response> {
  let currentUrl = "https://github.com/" + owner + "/" + name + ".git/info/refs?service=git-upload-pack";
  for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
    const res = await fetcher(currentUrl, {
      headers: { ...authHeaders(cred), Accept: "*/*" },
      redirect: "manual",
      signal,
    });
    if (res.status < 300 || res.status >= 400) return res;
    const loc = res.headers.get("location");
    await res.body?.cancel();
    if (!loc) return res;
    let nextUrl: URL;
    try {
      nextUrl = new URL(loc, currentUrl);
    } catch {
      return res;
    }
    if (nextUrl.pathname === "/login" || nextUrl.pathname.startsWith("/login/") || nextUrl.pathname === "/session") {
      return new Response(null, { status: 401 });
    }
    if (!isAllowedGitHubRedirect(nextUrl)) {
      throw new RepoError("upstream", "GitHub redirected to an unexpected location while resolving " + owner + "/" + name + ".");
    }
    currentUrl = nextUrl.toString();
  }
  throw new RepoError("upstream", "Too many redirects from GitHub while resolving " + owner + "/" + name + ".");
}

async function resolveRefs(
  fetcher: FetchLike,
  owner: string,
  name: string,
  credentials: Credential[],
  signal?: AbortSignal,
): Promise<{ refs: Map<string, string>; credential: Credential }> {
  let sawAuth = false;
  for (const cred of [null, ...credentials]) {
    const res = await fetchInfoRefs(fetcher, owner, name, cred, signal);
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      await res.body?.cancel();
      sawAuth = true;
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new RepoError("upstream", "GitHub answered " + res.status + " while resolving " + owner + "/" + name + ".");
    }
    const text = await res.text();
    return { refs: parseRefs(text), credential: cred };
  }
  throw new RepoError(
    sawAuth ? "auth_required" : "not_found",
    "Repository " + owner + "/" + name + " was not found or is private. For a private repository, connect a GitHub token to this app.",
  );
}

/** Resolve a branch, tag, commit or HEAD to a full commit SHA. */
export async function resolveCommit(
  fetcher: FetchLike,
  owner: string,
  name: string,
  ref: string,
  credentials: Credential[],
  signal?: AbortSignal,
): Promise<ResolvedRef> {
  const { refs, credential } = await resolveRefs(fetcher, owner, name, credentials, signal);
  const wanted = ref.trim() || "HEAD";
  const commit = pickRef(refs, wanted);
  if (!commit) throw new RepoError("ref_not_found", "Ref \"" + wanted + "\" was not found in " + owner + "/" + name + ".");
  return { commit, credential };
}

/** Resolve an ambiguous /tree/<segments...> path against the repository's refs (handling branches with slashes). */
export async function resolveTreeRef(
  fetcher: FetchLike,
  owner: string,
  name: string,
  treeParts: string[],
  credentials: Credential[],
  signal?: AbortSignal,
): Promise<{ ref: string; path: string; commit: string; credential: Credential }> {
  const { refs, credential } = await resolveRefs(fetcher, owner, name, credentials, signal);
  for (let k = treeParts.length; k >= 1; k--) {
    const candidateRef = treeParts.slice(0, k).join("/");
    const commit = pickRef(refs, candidateRef);
    if (commit) {
      return {
        ref: candidateRef,
        path: treeParts.slice(k).join("/"),
        commit,
        credential,
      };
    }
  }
  throw new RepoError("ref_not_found", "Ref \"" + treeParts.join("/") + "\" was not found in " + owner + "/" + name + ".");
}

export function parseRefs(text: string): Map<string, string> {
  const refs = new Map<string, string>();
  let pos = 0;
  while (pos + 4 <= text.length) {
    const len = parseInt(text.slice(pos, pos + 4), 16);
    if (!Number.isFinite(len)) break;
    if (len === 0) {
      pos += 4;
      continue;
    }
    let line = text.slice(pos + 4, pos + len);
    pos += len;
    line = line.replace(/\n$/, "");
    if (line.startsWith("#")) continue;
    const nul = line.indexOf("\0");
    const head = nul >= 0 ? line.slice(0, nul) : line;
    const caps = nul >= 0 ? line.slice(nul + 1) : "";
    const sp = head.indexOf(" ");
    if (sp < 0) continue;
    const sha = head.slice(0, sp);
    const refName = head.slice(sp + 1);
    if (!/^[0-9a-f]{40}$/.test(sha)) continue;
    refs.set(refName, sha);
    const peeled = /(?:^| )peeled:([0-9a-f]{40})/.exec(line);
    void peeled;
    void caps;
  }
  return refs;
}

function pickRef(refs: Map<string, string>, wanted: string): string | undefined {
  if (wanted === "HEAD") return refs.get("HEAD");
  if (/^[0-9a-f]{40}$/.test(wanted)) return wanted;
  return (
    refs.get(wanted) ??
    refs.get("refs/heads/" + wanted) ??
    refs.get("refs/tags/" + wanted + "^{}") ??
    refs.get("refs/tags/" + wanted)
  );
}

export type RepoFile = { path: string; bytes: Uint8Array; tooLarge?: boolean; binary?: boolean };

export type Snapshot = { commit: string | null; files: RepoFile[]; credential: Credential };

/** Download a repository snapshot at a commit and unpack its regular files. */
export async function downloadSnapshot(
  fetcher: FetchLike,
  owner: string,
  name: string,
  commit: string,
  credential: Credential,
  signal?: AbortSignal,
  maxArchiveBytes = MAX_ARCHIVE_BYTES,
): Promise<Snapshot> {
  const url = "https://codeload.github.com/" + owner + "/" + name + "/tar.gz/" + commit;
  const res = await fetcher(url, { headers: authHeaders(credential), redirect: "follow", signal });
  if (res.status === 404 || res.status === 401 || res.status === 403) {
    await res.body?.cancel();
    throw new RepoError("not_found", "Could not download " + owner + "/" + name + " at " + commit + " (HTTP " + res.status + ").");
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw new RepoError("upstream", "GitHub answered " + res.status + " while downloading " + owner + "/" + name + ".");
  }
  const contentLength = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > maxArchiveBytes) {
    await res.body.cancel();
    throw new RepoError("too_large", "Repository archive exceeds compressed limit (" + maxArchiveBytes + " bytes).");
  }
  let archiveError: RepoError | null = null;
  let compressedBytes = 0;
  const limitedBody = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        compressedBytes += chunk.byteLength;
        if (compressedBytes > maxArchiveBytes) {
          archiveError = new RepoError("too_large", "Repository archive exceeds compressed limit (" + maxArchiveBytes + " bytes).");
          controller.error(archiveError);
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
  try {
    const parsed = await streamTar(limitedBody);
    return { commit: parsed.commit, files: parsed.files, credential };
  } catch (e) {
    if (archiveError) throw archiveError;
    throw e;
  }
}

/** Stream-decompress a gzip tarball and parse it incrementally, keeping only small files. */
async function streamTar(body: ReadableStream<Uint8Array>): Promise<{ commit: string | null; files: RepoFile[] }> {
  const reader = body.pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const parser = new TarStreamParser();
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_UNPACKED_BYTES) {
      await reader.cancel();
      throw new RepoError("too_large", "Repository archive unpacks to more than 1 GB.");
    }
    parser.push(value);
  }
  return parser.finish();
}

class TarStreamParser {
  private pending: Uint8Array[] = [];
  private pendingLen = 0;
  private files: RepoFile[] = [];
  private commit: string | null = null;
  private pax: Record<string, string> = {};
  private longName: string | null = null;
  private root: string | null = null;
  private retained = 0;
  private ended = false;
  private header: Uint8Array | null = null;
  private bodySize = 0;
  private bodyPadded = 0;
  private bodyChunks: Uint8Array[] = [];
  private bodyGot = 0;
  private keepBody = false;
  private bodyIsFile = false;
  private bodyBinary = false;
  private skillDocs: RepoFile[] = [];
  private others: RepoFile[] = [];

  push(chunk: Uint8Array) {
    if (this.ended) return;
    this.pending.push(chunk);
    this.pendingLen += chunk.byteLength;
    this.drain();
  }

  private take(n: number): Uint8Array | null {
    if (this.pendingLen < n) return null;
    const out = new Uint8Array(n);
    let off = 0;
    while (off < n) {
      const c = this.pending[0]!;
      const need = n - off;
      if (c.byteLength <= need) {
        out.set(c, off);
        off += c.byteLength;
        this.pending.shift();
      } else {
        out.set(c.subarray(0, need), off);
        this.pending[0] = c.subarray(need);
        off += need;
      }
    }
    this.pendingLen -= n;
    return out;
  }

  private drain() {
    for (;;) {
      if (this.header === null) {
        const h = this.take(512);
        if (!h) return;
        if (h.every((x) => x === 0)) {
          this.ended = true;
          return;
        }
        const size = octal(h, 124, 12);
        this.header = h;
        this.bodySize = size;
        this.bodyPadded = Math.ceil(size / 512) * 512;
        const type = String.fromCharCode(h[156] ?? 0);
        this.bodyIsFile = type === "0" || type === "\0" || type === "";
        const meta = type === "g" || type === "x" || type === "L";
        this.keepBody = meta || (this.bodyIsFile && size <= MAX_TEXT_FILE_BYTES);
        this.bodyChunks = [];
        this.bodyGot = 0;
        this.bodyBinary = false;
        if (this.bodyPadded === 0) {
          this.finishEntry(new Uint8Array(0));
          continue;
        }
      }
      const want = Math.min(this.bodyPadded - this.bodyGot, this.pendingLen);
      if (want <= 0) return;
      const part = this.take(want)!;
      if (this.keepBody) {
        const useful = Math.max(0, Math.min(part.byteLength, this.bodySize - this.bodyGot));
        if (useful > 0) {
          const piece = useful === part.byteLength ? part : part.slice(0, useful);
          if (this.bodyIsFile && !this.bodyBinary && piece.subarray(0, 8000).includes(0)) {
            this.bodyBinary = true;
            this.bodyChunks = [];
          }
          if (!this.bodyBinary) this.bodyChunks.push(piece);
        }
      }
      this.bodyGot += part.byteLength;
      if (this.bodyGot >= this.bodyPadded) {
        let body: Uint8Array;
        if (!this.keepBody) body = new Uint8Array(0);
        else if (this.bodyChunks.length === 1 && this.bodyChunks[0]!.byteLength === this.bodySize) body = this.bodyChunks[0]!;
        else {
          body = new Uint8Array(this.bodySize);
          let o = 0;
          for (const c of this.bodyChunks) {
            body.set(c, o);
            o += c.byteLength;
          }
        }
        this.finishEntry(body);
      }
    }
  }

  private finishEntry(body: Uint8Array) {
    const h = this.header!;
    this.header = null;
    const type = String.fromCharCode(h[156] ?? 0);
    if (type === "g") {
      const g = parsePax(body);
      if (g.comment && /^[0-9a-f]{40}$/.test(g.comment)) this.commit = g.comment;
      return;
    }
    if (type === "x") {
      this.pax = parsePax(body);
      return;
    }
    if (type === "L") {
      this.longName = str(body, 0, body.length);
      return;
    }
    let name = this.longName ?? this.pax.path ?? str(h, 0, 100);
    const prefix = str(h, 257, 5) === "ustar" ? str(h, 345, 155) : "";
    if (!this.pax.path && !this.longName && prefix) name = prefix + "/" + name;
    this.longName = null;
    this.pax = {};
    if (this.root === null) this.root = name.split("/")[0] ?? "";
    if (!this.bodyIsFile) return;
    if (this.root && name.startsWith(this.root + "/")) name = name.slice(this.root.length + 1);
    if (!name || name.includes("..")) return;
    if (this.bodyBinary) {
      this.others.push({ path: name, bytes: new Uint8Array(0), binary: true });
      return;
    }
    if (!this.keepBody) {
      this.others.push({ path: name, bytes: new Uint8Array(0), tooLarge: true });
      return;
    }
    const isSkillDoc = name === "SKILL.md" || name.endsWith("/SKILL.md");
    if (isSkillDoc) {
      this.skillDocs.push({ path: name, bytes: body });
      return;
    }
    this.others.push({ path: name, bytes: body });
  }

  finish() {
    // SKILL.md files are always kept so every skill is discovered; other files fill the remaining budget.
    let retained = this.skillDocs.reduce((n, f) => n + f.bytes.byteLength, 0);
    const files = [...this.skillDocs];
    // Prefer files that live inside a skill folder when the budget is tight.
    const skillDirs = this.skillDocs.map((d) => (d.path.includes("/") ? d.path.slice(0, d.path.lastIndexOf("/") + 1) : ""));
    const inSkill = (p: string) => skillDirs.some((d) => p.startsWith(d));
    const ordered = [...this.others.filter((f) => inSkill(f.path)), ...this.others.filter((f) => !inSkill(f.path))];
    for (const f of ordered) {
      if (!f.binary && !f.tooLarge) {
        if (retained + f.bytes.byteLength > MAX_RETAINED_BYTES) {
          files.push({ path: f.path, bytes: new Uint8Array(0), tooLarge: true });
          continue;
        }
        retained += f.bytes.byteLength;
      }
      files.push(f);
    }
    return { commit: this.commit, files };
  }
}

const dec = new TextDecoder("utf-8");

function str(b: Uint8Array, start: number, len: number): string {
  const s = b.subarray(start, start + len);
  const end = s.indexOf(0);
  return dec.decode(end >= 0 ? s.subarray(0, end) : s);
}

function octal(b: Uint8Array, start: number, len: number): number {
  const s = str(b, start, len).trim();
  return s ? parseInt(s, 8) || 0 : 0;
}

function parsePax(data: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  let pos = 0;
  while (pos < data.length) {
    const sp = data.indexOf(32, pos);
    if (sp < 0) break;
    const len = parseInt(dec.decode(data.subarray(pos, sp)), 10);
    if (!len || pos + len > data.length) break;
    const rec = dec.decode(data.subarray(sp + 1, pos + len - 1));
    const eq = rec.indexOf("=");
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    pos += len;
  }
  return out;
}

export function parseTar(tar: Uint8Array): { commit: string | null; files: RepoFile[] } {
  const files: RepoFile[] = [];
  let commit: string | null = null;
  let pos = 0;
  let pax: Record<string, string> = {};
  let longName: string | null = null;
  let root: string | null = null;
  while (pos + 512 <= tar.length) {
    const h = tar.subarray(pos, pos + 512);
    if (h.every((x) => x === 0)) break;
    const size = octal(h, 124, 12);
    const type = String.fromCharCode(h[156] ?? 0);
    const body = tar.subarray(pos + 512, pos + 512 + size);
    pos += 512 + Math.ceil(size / 512) * 512;
    if (type === "g") {
      const g = parsePax(body);
      if (g.comment && /^[0-9a-f]{40}$/.test(g.comment)) commit = g.comment;
      continue;
    }
    if (type === "x") {
      pax = parsePax(body);
      continue;
    }
    if (type === "L") {
      longName = str(body, 0, body.length);
      continue;
    }
    let name = longName ?? pax.path ?? str(h, 0, 100);
    const prefix = str(h, 257, 5) === "ustar" ? str(h, 345, 155) : "";
    if (!pax.path && !longName && prefix) name = prefix + "/" + name;
    longName = null;
    pax = {};
    if (root === null) root = name.split("/")[0] ?? "";
    if (type !== "0" && type !== "\0" && type !== "") continue;
    if (root && name.startsWith(root + "/")) name = name.slice(root.length + 1);
    if (!name || name.includes("..")) continue;
    files.push({ path: name, bytes: body });
  }
  return { commit, files };
}

export type TextRead = { text: string } | { skipped: "binary" | "too_large" };

export function decodeText(bytes: Uint8Array, tooLarge = false, binary = false): TextRead {
  if (tooLarge || bytes.byteLength > MAX_TEXT_FILE_BYTES) return { skipped: "too_large" };
  if (binary) return { skipped: "binary" };
  if (bytes.subarray(0, 8000).includes(0)) return { skipped: "binary" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { skipped: "binary" };
  }
}
