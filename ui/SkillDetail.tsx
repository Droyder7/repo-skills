import { useEffect, useMemo, useState } from "react";
import { useAppQuery } from "apps/react";
import type { SkillsReadFileResult } from "../schemas.js";
import {
  SkillsGetOut,
  appClient,
  disableSkill,
  enableRepo,
  enableSkill,
  errorMessage,
  readSkillFile,
  skillsGetRef,
} from "./client.js";

interface Props {
  skillId: string;
  onBack: () => void;
}

const CHUNK_CHARS = 20000;

export function SkillDetail({ skillId, onBack }: Props) {
  const [skillOffset, setSkillOffset] = useState(0);
  const [selectedFile, setSelectedFile] = useState<string>("SKILL.md");
  const [fileState, setFileState] = useState<{
    loading: boolean;
    error?: string;
    data?: SkillsReadFileResult;
  }>({ loading: false });

  const [reasonInput, setReasonInput] = useState("");
  const [toggling, setToggling] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    setSkillOffset(0);
    setSelectedFile("SKILL.md");
    setFileState({ loading: false });
    setActionNotice(null);
    setReasonInput("");
  }, [skillId]);

  const getInput = useMemo(
    () => ({ id: skillId, offset: skillOffset, maxChars: CHUNK_CHARS }),
    [skillId, skillOffset],
  );
  const getAtom = useMemo(() => appClient.queryAtom(skillsGetRef, getInput, SkillsGetOut), [getInput]);
  const { data, pending, error } = useAppQuery(getAtom);

  async function openCompanionFile(path: string, offset = 0) {
    setSelectedFile(path);
    if (path === "SKILL.md") {
      setFileState({ loading: false });
      return;
    }
    setFileState({ loading: true });
    try {
      const res = await readSkillFile({ id: skillId, path, offset, maxChars: CHUNK_CHARS });
      setFileState({ loading: false, data: res });
    } catch (err) {
      setFileState({ loading: false, error: errorMessage(err) });
    }
  }

  async function handleDisableSkill() {
    if (toggling) return;
    setToggling(true);
    setActionNotice(null);
    try {
      const res = await disableSkill(skillId, reasonInput);
      setActionNotice({ kind: "ok", text: res.note });
    } catch (err) {
      setActionNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setToggling(false);
    }
  }

  async function handleEnableSkill() {
    if (toggling) return;
    setToggling(true);
    setActionNotice(null);
    try {
      const res = await enableSkill(skillId);
      setActionNotice({ kind: "ok", text: res.note });
    } catch (err) {
      setActionNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setToggling(false);
    }
  }

  async function handleEnableRepo() {
    if (toggling) return;
    const colon = skillId.indexOf(":");
    const repoId = colon >= 0 ? skillId.slice(0, colon) : skillId;
    setToggling(true);
    setActionNotice(null);
    try {
      const res = await enableRepo(repoId);
      setActionNotice({ kind: "ok", text: res.note });
    } catch (err) {
      setActionNotice({ kind: "err", text: errorMessage(err) });
    } finally {
      setToggling(false);
    }
  }

  const isRepoDisabledError = error?.includes("is disabled. Re-enable it with repos.enable") ?? false;
  const isSkillDisabledError = error?.includes("Re-enable it with skills.enable") ?? false;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="cursor-pointer rounded-lg border border-[#d8d9d2] bg-white px-3 py-1.5 text-xs font-medium text-[#353b37] hover:bg-[#f3f3ee]"
        >
          &larr; Back to Skills
        </button>
        <span className="font-mono text-xs text-[#7c827d]">{skillId}</span>
      </div>

      {actionNotice && (
        <div
          role={actionNotice.kind === "err" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            actionNotice.kind === "err"
              ? "border-[#e6c3bd] bg-[#fdf4f2] text-[#8f3022]"
              : "border-[#c4dbc9] bg-[#f2f8f3] text-[#225438]"
          }`}
        >
          {actionNotice.text}
        </div>
      )}

      {error && (
        <div role="alert" className="space-y-3 rounded-xl border border-[#e6c3bd] bg-[#fdf4f2] p-5 text-sm text-[#8f3022]">
          <p className="font-medium">{error}</p>
          <div className="flex flex-wrap gap-2">
            {isSkillDisabledError && (
              <button
                type="button"
                disabled={toggling}
                onClick={handleEnableSkill}
                className="cursor-pointer rounded-lg border border-[#c4dbc9] bg-white px-3 py-1.5 text-xs font-medium text-[#225438] hover:bg-[#f2f8f3] disabled:opacity-50"
              >
                {toggling ? "Enabling…" : "Re-enable skill"}
              </button>
            )}
            {isRepoDisabledError && (
              <button
                type="button"
                disabled={toggling}
                onClick={handleEnableRepo}
                className="cursor-pointer rounded-lg border border-[#c4dbc9] bg-white px-3 py-1.5 text-xs font-medium text-[#225438] hover:bg-[#f2f8f3] disabled:opacity-50"
              >
                {toggling ? "Enabling…" : "Re-enable repository"}
              </button>
            )}
          </div>
        </div>
      )}

      {pending && !data ? (
        <div className="rounded-xl border border-[#e2e2db] bg-white px-5 py-14 text-center text-sm text-[#6e746f]">
          Loading skill contents…
        </div>
      ) : data && !error ? (
        <>
          <section className="rounded-xl border border-[#e2e2db] bg-white p-5">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-[#1f2421]">{data.name}</h2>
                  <span className="rounded bg-[#f1f1ec] px-2 py-0.5 text-xs font-medium text-[#353b37]">
                    {data.repo}
                  </span>
                  <span className="rounded bg-[#f1f1ec] px-2 py-0.5 font-mono text-xs text-[#5e6460]">
                    {data.ref}
                  </span>
                  {data.commit && (
                    <span className="rounded bg-[#f1f1ec] px-2 py-0.5 font-mono text-xs text-[#5e6460]">
                      {data.commit.slice(0, 7)}
                    </span>
                  )}
                </div>
                <p className="text-sm text-[#4e5550]">{data.description || "No description provided."}</p>
                <p className="font-mono text-xs text-[#7c827d]">Path: {data.path || "."}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                <input
                  type="text"
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="Optional disable reason…"
                  aria-label="Optional disable reason"
                  className="rounded-lg border border-[#d8d9d2] bg-[#fafaf7] px-2.5 py-1.5 text-xs text-[#1f2421] placeholder:text-[#989d97] focus:border-[#4f775d] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={toggling}
                  onClick={handleDisableSkill}
                  className="cursor-pointer rounded-lg border border-[#ebd0cb] bg-white px-3 py-1.5 text-xs font-medium text-[#9e3324] hover:bg-[#fdf4f2] disabled:opacity-50"
                >
                  {toggling ? "Saving…" : "Disable skill"}
                </button>
              </div>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-12">
            <aside className="space-y-4 lg:col-span-4">
              <div className="rounded-xl border border-[#e2e2db] bg-white">
                <div className="border-b border-[#ecece5] px-4 py-3 text-xs font-semibold text-[#1f2421]">
                  Files ({1 + data.files.length})
                </div>
                <ul className="max-h-96 divide-y divide-[#f2f2ec] overflow-y-auto">
                  <li>
                    <button
                      type="button"
                      onClick={() => openCompanionFile("SKILL.md")}
                      className={`w-full cursor-pointer px-4 py-2.5 text-left font-mono text-xs transition ${
                        selectedFile === "SKILL.md"
                          ? "bg-[#eef4ef] font-semibold text-[#225438]"
                          : "text-[#353b37] hover:bg-[#fafaf7]"
                      }`}
                    >
                      SKILL.md
                    </button>
                  </li>
                  {data.files.map((f) => (
                    <li key={f}>
                      <button
                        type="button"
                        onClick={() => openCompanionFile(f, 0)}
                        className={`w-full cursor-pointer break-all px-4 py-2.5 text-left font-mono text-xs transition ${
                          selectedFile === f
                            ? "bg-[#eef4ef] font-semibold text-[#225438]"
                            : "text-[#353b37] hover:bg-[#fafaf7]"
                        }`}
                      >
                        {f}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              {data.skippedFiles.length > 0 && (
                <div className="rounded-xl border border-[#e2e2db] bg-white">
                  <div className="border-b border-[#ecece5] px-4 py-3 text-xs font-semibold text-[#646b65]">
                    Skipped files ({data.skippedFiles.length})
                  </div>
                  <ul className="max-h-56 divide-y divide-[#f2f2ec] overflow-y-auto">
                    {data.skippedFiles.map((sk) => (
                      <li key={sk.path} className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-[#7c827d]">
                        <span className="break-all font-mono">{sk.path}</span>
                        <span className="shrink-0 rounded bg-[#f1f1ec] px-1.5 py-0.5 text-[10px] uppercase">
                          {sk.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>

            <section className="rounded-xl border border-[#e2e2db] bg-white lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ecece5] px-4 py-3">
                <div className="font-mono text-xs font-semibold text-[#1f2421]">{selectedFile}</div>

                {selectedFile === "SKILL.md" ? (
                  <div className="flex items-center gap-2 text-xs text-[#646b65]">
                    <span>
                      Chars {data.offset}–{data.offset + data.skillMd.length} of {data.totalChars}
                    </span>
                    {data.offset > 0 && (
                      <button
                        type="button"
                        onClick={() => setSkillOffset((o) => Math.max(0, o - CHUNK_CHARS))}
                        className="cursor-pointer rounded border border-[#d8d9d2] bg-white px-2 py-0.5 text-xs hover:bg-[#f3f3ee]"
                      >
                        Prev chunk
                      </button>
                    )}
                    {data.nextOffset !== undefined && (
                      <button
                        type="button"
                        onClick={() => setSkillOffset(data.nextOffset!)}
                        className="cursor-pointer rounded border border-[#d8d9d2] bg-white px-2 py-0.5 text-xs hover:bg-[#f3f3ee]"
                      >
                        Next chunk
                      </button>
                    )}
                  </div>
                ) : (
                  fileState.data && (
                    <div className="flex items-center gap-2 text-xs text-[#646b65]">
                      <span>
                        Chars {fileState.data.offset}–{fileState.data.offset + fileState.data.content.length} of{" "}
                        {fileState.data.totalChars}
                      </span>
                      {fileState.data.offset > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openCompanionFile(selectedFile, Math.max(0, fileState.data!.offset - CHUNK_CHARS))
                          }
                          className="cursor-pointer rounded border border-[#d8d9d2] bg-white px-2 py-0.5 text-xs hover:bg-[#f3f3ee]"
                        >
                          Prev chunk
                        </button>
                      )}
                      {fileState.data.nextOffset !== undefined && (
                        <button
                          type="button"
                          onClick={() => openCompanionFile(selectedFile, fileState.data!.nextOffset!)}
                          className="cursor-pointer rounded border border-[#d8d9d2] bg-white px-2 py-0.5 text-xs hover:bg-[#f3f3ee]"
                        >
                          Next chunk
                        </button>
                      )}
                    </div>
                  )
                )}
              </div>

              {selectedFile === "SKILL.md" ? (
                <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed text-[#252b27]">
                  {data.skillMd}
                </pre>
              ) : fileState.loading ? (
                <div className="px-4 py-12 text-center text-sm text-[#6e746f]">Loading {selectedFile}…</div>
              ) : fileState.error ? (
                <div role="alert" className="p-4 text-sm text-[#8f3022]">
                  {fileState.error}
                </div>
              ) : (
                <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed text-[#252b27]">
                  {fileState.data?.content ?? ""}
                </pre>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
