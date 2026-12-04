import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { Radar, RefreshCw } from "lucide-react";
import { useHostDarkMode } from "../lib/theme";
import { useOverview, useRefresh } from "../lib/api";
import { useToast } from "../components/Toast";
import { relTime } from "../lib/format";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
});

const NAV = [
  { to: "/", label: "Focus", exact: true },
  { to: "/backlog", label: "Backlog", exact: false },
  { to: "/settings", label: "Projects", exact: false },
] as const;

function RootLayout() {
  useHostDarkMode();
  const { data } = useOverview();
  const refresh = useRefresh();
  const toast = useToast();
  const refreshing = data?.projects.some((p) => p.refreshing);
  const last = data?.projects.map((p) => p.lastRefreshed).filter(Boolean).sort().at(-1);

  return (
    <div className="app-bg text-fg flex h-screen flex-col overflow-hidden">
      <header className="app-header z-30 flex shrink-0 flex-wrap items-center gap-4 px-4 py-3">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-white/15">
            <Radar className="size-5" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="brand-word text-lg font-bold tracking-tight">Project Intel</span>
            <span className="text-[11px] text-white/65">what needs you, first</span>
          </span>
        </Link>
        <nav className="flex items-center gap-1">
          {NAV.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              activeOptions={{ exact: n.exact }}
              className="rounded-md px-3 py-1.5 text-sm text-white/75 hover:text-white"
              activeProps={{ className: "text-white", style: { background: "rgba(255,255,255,0.18)" } }}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-xs text-white/75">
          <span>{refreshing || refresh.isPending ? <span className="pulse-ring">Refreshing…</span> : `Updated ${relTime(last)}`}</span>
          <button
            type="button"
            className="btn btn-header"
            disabled={refresh.isPending}
            onClick={() =>
              refresh.mutate(undefined, {
                onSuccess: (r) => toast(`Refresh requested for ${r.projectIds.length} project(s)`),
                onError: (e) => toast(e.message, "err"),
              })
            }
          >
            <RefreshCw className={refresh.isPending || refreshing ? "spin" : ""} />
            Refresh all
          </button>
        </div>
      </header>
      <main className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
