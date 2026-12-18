import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";

export const MIGRATIONS_DIR = join(import.meta.dir, "..", "migrations");

export const MIGRATION_FILES = [
  "0001_repos.sql",
  "0002_disable.sql",
  "0003_case_insensitive_repos.sql",
  "0004_persisted_catalog.sql",
] as const;

export function createTestDb(migrations: readonly string[] = MIGRATION_FILES): Database {
  const db = new Database(":memory:");
  for (const file of migrations) {
    db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
  }
  return db;
}

export function createSqlAdapter(db: Database) {
  const adapter = {
    exec<T = Record<string, unknown>>(query: string, ...params: unknown[]) {
      const stmt = db.query(query);
      const isRead = /^\s*(SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(query);
      if (isRead) {
        const rows = stmt.all(...(params as never[])) as T[];
        return { toArray: () => rows };
      }
      stmt.run(...(params as never[]));
      return { toArray: () => [] as T[] };
    },
    transaction<T>(fn: (tx: typeof adapter) => T): T {
      return db.transaction(() => fn(adapter))();
    },
  };
  return adapter;
}

export function createMemoryCache() {
  const store = new Map<string, unknown>();
  const keyOf = (key: readonly string[]) => JSON.stringify(key);
  return {
    store,
    async read(key: readonly string[]) {
      const val = store.get(keyOf(key));
      return val === undefined ? undefined : structuredClone(val);
    },
    async write(entries: readonly { key: readonly string[]; value: unknown }[]) {
      for (const entry of entries) {
        store.set(keyOf(entry.key), structuredClone(entry.value));
      }
    },
  };
}

export type MockAccount = { id: string; fields: { token: string } };

export function createTestContext(options: {
  db?: Database;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  githubAccounts?: MockAccount[];
  cache?: ReturnType<typeof createMemoryCache>;
} = {}) {
  const db = options.db ?? createTestDb();
  const cache = options.cache ?? createMemoryCache();
  const sql = createSqlAdapter(db);
  const fetchFn =
    options.fetch ??
    (async (url: string) => {
      throw new Error(`Unexpected network fetch attempted in offline test: ${url}`);
    });
  const ctx = {
    sql,
    cache,
    fetch: fetchFn,
    signal: new AbortController().signal,
    ...(options.githubAccounts ? { user: { accounts: { github: options.githubAccounts } } } : {}),
  };
  return { db, cache, sql, ctx };
}

/** Invoke an exported `apps` query/mutation operation directly against a mock context. */
export async function runOp<Input, Output>(
  operation: object,
  ctx: unknown,
  input: Input,
): Promise<Output> {
  const sym = Reflect.ownKeys(operation).find(
    (k): k is symbol => typeof k === "symbol" && k.description === "apps.Operation",
  );
  if (!sym) throw new Error("Object is not an apps OperationDeclaration.");
  const op = (operation as Record<symbol, { run: (c: unknown, i: Input) => Effect.Effect<Output, unknown> }>)[sym];
  return Effect.runPromise(op.run(ctx, input));
}

/** Format a single git smart-HTTP pkt-line. */
export function pktLine(payload: string): string {
  const len = (payload.length + 4).toString(16).padStart(4, "0");
  return len + payload;
}

/** Build a minimal git smart-HTTP info/refs response body. */
export function buildInfoRefs(refs: Record<string, string>): string {
  let out = pktLine("# service=git-upload-pack\n") + "0000";
  let first = true;
  for (const [name, sha] of Object.entries(refs)) {
    const line = first ? `${sha} ${name}\0multi_ack thin-pack\n` : `${sha} ${name}\n`;
    first = false;
    out += pktLine(line);
  }
  out += "0000";
  return out;
}

export type TarEntryInput = {
  name: string;
  content?: string | Uint8Array;
  type?: "0" | "5" | "g" | "x" | "L";
  prefix?: string;
};

function writeAscii(buf: Uint8Array, offset: number, length: number, value: string) {
  const bytes = new TextEncoder().encode(value);
  buf.set(bytes.subarray(0, length), offset);
}

function writeOctal(buf: Uint8Array, offset: number, length: number, value: number) {
  const str = value.toString(8).padStart(length - 1, "0") + "\0";
  writeAscii(buf, offset, length, str);
}

/** Build an uncompressed ustar tar archive buffer from entries. */
export function buildTar(entries: TarEntryInput[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const enc = new TextEncoder();
  for (const entry of entries) {
    const content =
      entry.content === undefined
        ? new Uint8Array(0)
        : typeof entry.content === "string"
          ? enc.encode(entry.content)
          : entry.content;
    const header = new Uint8Array(512);
    writeAscii(header, 0, 100, entry.name);
    writeOctal(header, 100, 8, 0o644);
    writeOctal(header, 108, 8, 0);
    writeOctal(header, 116, 8, 0);
    writeOctal(header, 124, 12, content.byteLength);
    writeOctal(header, 136, 12, 0);
    header.fill(0x20, 148, 156); // checksum field spaces during calculation
    header[156] = (entry.type ?? "0").charCodeAt(0);
    writeAscii(header, 257, 6, "ustar\0");
    writeAscii(header, 263, 2, "00");
    if (entry.prefix) writeAscii(header, 345, 155, entry.prefix);
    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i]!;
    writeAscii(header, 148, 8, checksum.toString(8).padStart(6, "0") + "\0 ");
    chunks.push(header);
    if (content.byteLength > 0) {
      chunks.push(content);
      const pad = (512 - (content.byteLength % 512)) % 512;
      if (pad > 0) chunks.push(new Uint8Array(pad));
    }
  }
  chunks.push(new Uint8Array(1024)); // two zero EOF blocks
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** Build a PAX record payload (`<len> <key>=<value>\n`). */
export function buildPaxRecord(key: string, value: string): Uint8Array {
  const enc = new TextEncoder();
  const body = `${key}=${value}\n`;
  let len = body.length + 2;
  for (;;) {
    const rec = `${len} ${body}`;
    const byteLen = enc.encode(rec).byteLength;
    if (byteLen === len) return enc.encode(rec);
    len = byteLen;
  }
}

/** Build a gzip-compressed codeload-style tarball Response. */
export function buildTarGzResponse(
  root: string,
  commit: string,
  files: Record<string, string | Uint8Array>,
  extraEntries: TarEntryInput[] = [],
): Response {
  const entries: TarEntryInput[] = [
    { name: "pax_global_header", type: "g", content: buildPaxRecord("comment", commit) },
    ...Object.entries(files).map(([path, content]) => ({
      name: `${root}/${path}`,
      content,
    })),
    ...extraEntries,
  ];
  const gz = Bun.gzipSync(buildTar(entries));
  return new Response(gz, {
    status: 200,
    headers: { "content-type": "application/x-gzip" },
  });
}

/** Block any accidental global fetch calls during a test suite. */
export function blockGlobalFetch() {
  const orig = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    throw new Error(`Live network fetch is forbidden in offline tests: ${String(input)}`);
  }) as typeof fetch;
  return () => {
    globalThis.fetch = orig;
  };
}
