import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useAppQuery } from "apps/react";
import { ReposView } from "./ReposView.js";
import { SkillDetail } from "./SkillDetail.js";
import { SkillsView } from "./SkillsView.js";
import { reposListAtom } from "./client.js";
import "./style.css";

interface RouteState {
  page: "repos" | "skills";
  skillId: string | null;
  q: string;
  repo: string;
  includeDisabled: boolean;
  skillsTab: "browse" | "disabled";
}

function parseRoute(): RouteState {
  const path = window.location.pathname.replace(/\/+$/, "") || "/repos";
  const params = new URLSearchParams(window.location.search);
  const page = path === "/skills" ? "skills" : "repos";
  const skillId = params.get("skill");
  return {
    page,
    skillId: skillId && skillId.trim() ? skillId : null,
    q: params.get("q") ?? "",
    repo: params.get("repo") ?? "",
    includeDisabled: params.get("disabled") === "1",
    skillsTab: params.get("tab") === "disabled" ? "disabled" : "browse",
  };
}

function buildUrl(next: Partial<RouteState> & { page: "repos" | "skills" }): string {
  const basePath = next.page === "skills" ? "/skills" : "/repos";
  if (next.page === "repos") return basePath;
  const params = new URLSearchParams();
  if (next.skillId) params.set("skill", next.skillId);
  if (next.q) params.set("q", next.q);
  if (next.repo) params.set("repo", next.repo);
  if (next.includeDisabled) params.set("disabled", "1");
  if (next.skillsTab === "disabled") params.set("tab", "disabled");
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

function App() {
  const [route, setRoute] = useState<RouteState>(() => parseRoute());
  const { data: reposData, pending, error } = useAppQuery(reposListAtom);

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function navigate(next: RouteState, replace = false) {
    const url = buildUrl(next);
    if (replace) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
    setRoute(next);
  }

  const repoCount = reposData?.repos.length;

  return (
    <div className="flex min-h-dvh flex-col bg-[#f7f7f4] text-[#1f2421]">
      <header className="border-b border-[#e2e2db] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <span
              className="grid h-8 w-8 place-items-center rounded-lg bg-[#17201b] text-xs font-semibold text-[#8cb89b]"
              aria-hidden="true"
            >
              RS
            </span>
            <div>
              <h1 className="text-base font-semibold leading-tight text-[#1f2421]">Repo Skills</h1>
              <p className="text-[11px] text-[#6e746f]">
                GitHub SKILL.md catalog &middot; 15m public background sync
              </p>
            </div>
          </div>

          <nav aria-label="Primary sections" className="flex items-center gap-1 rounded-xl bg-[#f3f3ee] p-1">
            <button
              type="button"
              onClick={() =>
                navigate({
                  page: "repos",
                  skillId: null,
                  q: "",
                  repo: "",
                  includeDisabled: false,
                  skillsTab: "browse",
                })
              }
              className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                route.page === "repos"
                  ? "bg-white text-[#1f2421] shadow-xs"
                  : "text-[#575d59] hover:text-[#1f2421]"
              }`}
            >
              Repos{repoCount !== undefined ? ` (${repoCount})` : ""}
            </button>
            <button
              type="button"
              onClick={() =>
                navigate({
                  page: "skills",
                  skillId: null,
                  q: route.q,
                  repo: route.repo,
                  includeDisabled: route.includeDisabled,
                  skillsTab: route.skillsTab,
                })
              }
              className={`cursor-pointer rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                route.page === "skills"
                  ? "bg-white text-[#1f2421] shadow-xs"
                  : "text-[#575d59] hover:text-[#1f2421]"
              }`}
            >
              Skills
            </button>
          </nav>

          <div className="flex items-center gap-1.5 text-xs text-[#55645b]">
            <span
              className={`h-2 w-2 rounded-full ${
                error ? "bg-[#b44332]" : pending ? "bg-[#b8923a]" : "bg-[#4f8f67]"
              }`}
              aria-hidden="true"
            />
            <span>{error ? "Error" : pending && !reposData ? "Connecting…" : "Ready"}</span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
        {route.page === "repos" ? (
          <ReposView
            onOpenRepoSkills={(repo) =>
              navigate({
                page: "skills",
                skillId: null,
                q: "",
                repo,
                includeDisabled: false,
                skillsTab: "browse",
              })
            }
          />
        ) : route.skillId ? (
          <SkillDetail
            skillId={route.skillId}
            onBack={() =>
              navigate({
                ...route,
                page: "skills",
                skillId: null,
              })
            }
          />
        ) : (
          <SkillsView
            initialQuery={route.q}
            initialRepo={route.repo}
            initialIncludeDisabled={route.includeDisabled}
            initialTab={route.skillsTab}
            onStateChange={(next) =>
              navigate(
                {
                  page: "skills",
                  skillId: null,
                  q: next.q ?? "",
                  repo: next.repo ?? "",
                  includeDisabled: Boolean(next.disabled),
                  skillsTab: next.tab ?? "browse",
                },
                true,
              )
            }
            onSelectSkill={(skillId) =>
              navigate({
                ...route,
                page: "skills",
                skillId,
              })
            }
          />
        )}
      </main>
    </div>
  );
}

const rootEl = document.getElementById("root");
if (rootEl === null) throw new Error("Missing #root element");

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
