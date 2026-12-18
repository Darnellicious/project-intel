import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { CircleHelp, Radar, RefreshCw } from "lucide-react";
import { useHostDarkMode } from "../lib/theme";
import { useOverview, useRefresh } from "../lib/api";
import { useToast } from "../components/Toast";
import { plural, relTime } from "../lib/format";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
});

const NAV = [
  { to: "/", label: "Focus", exact: true },
  { to: "/backlog", label: "Backlog", exact: false },
  { to: "/settings", label: "Settings", exact: false },
] as const;

const GUIDE_URL = "https://github.com/darnellicious/project-intel/blob/main/docs/USER-GUIDE.md";

function RootLayout() {
  useHostDarkMode();
  const { data } = useOverview();
  const refresh = useRefresh();
  const toast = useToast();
  const projects = data?.projects ?? [];
  const refreshingCount = projects.filter((p) => p.refreshing).length;
  const busy = refresh.isPending || refreshingCount > 0;
  const last = projects.map((p) => p.lastRefreshed).filter(Boolean).sort().at(-1);
  // The freshest refresh alone can hide projects that haven't updated in days.
  const stale = projects.filter((p) => !p.lastRefreshed || (p.staleDays ?? 0) >= 3).length;

  return (
    <div className="app-bg text-fg flex h-screen flex-col overflow-hidden">
      <a href="#main" className="skip-link">Skip to main content</a>
      <header className="app-header z-30 flex shrink-0 flex-wrap items-center gap-4 px-4 py-3">
        <Link to="/" className="flex items-center gap-2.5 rounded-lg">
          <span className="flex size-8 items-center justify-center rounded-lg bg-white/15">
            <Radar aria-hidden="true" className="size-5" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-lg font-bold tracking-tight">Project Intel</span>
            <span className="mt-0.5 text-xs text-white/85">what needs you, first</span>
          </span>
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1">
          {NAV.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              activeOptions={{ exact: n.exact }}
              className="header-link rounded-md px-3 py-1.5 text-sm"
              activeProps={{ className: "is-active", "aria-current": "page" }}
            >
              {n.label}
            </Link>
          ))}
          <a href={GUIDE_URL} target="_blank" rel="noreferrer" className="header-link flex items-center gap-1 rounded-md px-3 py-1.5 text-sm">
            <CircleHelp aria-hidden="true" className="size-4" /> Help<span className="sr-only"> (opens the user guide in a new tab)</span>
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-3 text-xs text-white/85">
          <span role="status">
            {busy
              ? <span className="pulse-ring">{refreshingCount > 0 ? `Refreshing ${plural(refreshingCount, "project")}…` : "Refreshing…"}</span>
              : <>
                {last ? `Last update ${relTime(last)}` : "Not refreshed yet"}
                {last && stale > 0 && <> · {stale} stale</>}
              </>}
          </span>
          <button
            type="button"
            className="btn btn-header"
            disabled={busy}
            onClick={() =>
              refresh.mutate(undefined, {
                onSuccess: (r) => toast(`Refreshing ${plural(r.projectIds.length, "project")}`),
                onError: (e) => toast(e.message, "err"),
              })
            }
          >
            <RefreshCw aria-hidden="true" className={busy ? "spin" : ""} />
            Refresh all
          </button>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
