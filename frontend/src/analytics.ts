/**
 * Click and interaction events sent to Google Analytics (the gtag in index.html).
 * Only public facts about teams/pages are sent: never search text or anything a visitor types.
 */
import { genderLabel, gradeLabel } from "./season";
import { teamDisplayName } from "./seoText";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

type Params = Record<string, string | number | null | undefined>;

export function track(event: string, params: Params = {}): void {
  const clean = Object.fromEntries(
    Object.entries({ page_type: pageType(window.location.pathname), ...params }).filter(
      ([, v]) => v !== undefined && v !== null && v !== ""
    )
  );
  try {
    // Local dev events are flagged debug_mode so they show up in GA's DebugView (Admin → DebugView).
    window.gtag?.("event", event, import.meta.env.DEV ? { ...clean, debug_mode: true } : clean);
  } catch {
    // Analytics must never break the page.
  }
  if (import.meta.env.DEV) console.debug("[track]", event, clean);
}

/** The grade a team plays in, if known: grade number and gender ("M"/"F"). */
export type TeamGrade = { grade?: number | null; gender?: "M" | "F" | null } | null | undefined;

/** Team fields shared by every team event: id, display name, division code ("D5Y"), grade ("6th Girls"). */
export function teamParams(teamno: string | null | undefined, name: string | null | undefined, level?: TeamGrade): Params {
  return {
    team_id: teamno ?? undefined,
    team_name: name ? teamDisplayName(name) : undefined,
    division: name ? /^([A-Za-z0-9/]+)-/.exec(name)?.[1] : undefined,
    grade: level?.grade && level.gender ? `${gradeLabel(level.grade)} ${genderLabel(level.gender)}` : undefined,
  };
}

/** Which kind of page a path is, for "where did the click happen". */
export function pageType(pathname: string): string {
  if (pathname === "/" || pathname === "") return "home";
  if (pathname.startsWith("/week")) return "week";
  if (pathname.startsWith("/towns/")) return "town";
  if (pathname === "/towns") return "towns";
  if (pathname.startsWith("/gyms/")) return "gym";
  if (pathname === "/gyms") return "gyms";
  if (pathname.startsWith("/glossary")) return "glossary";
  if (pathname.startsWith("/tools")) return "tools";
  if (/\/team\//.test(pathname)) return "team";
  if (/\/playoffs\//.test(pathname)) return "playoffs";
  if (/\/division-/.test(pathname)) return "division";
  return "rankings";
}

function teamFromPath(path: string): string | undefined {
  return /\/team\/(\d+)/.exec(path)?.[1];
}

/**
 * One listener for every link click, so links don't each need wiring:
 *  - team links  → team_link_click (or the link's data-track name, e.g. search_select, my_teams_open)
 *  - gym links   → gym_click
 * Runs in the capture phase, before React Router changes the URL, so "from" is the page clicked on.
 */
export function installClickTracking(): void {
  document.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      const named = a.dataset.track;
      const from = window.location.pathname;
      const common: Params = {
        from_team_id: teamFromPath(from),
        link_text: linkText(a),
      };
      const toTeam = teamFromPath(href);
      if (named) {
        track(named, { ...common, to_team_id: toTeam, ...extraParams(a) });
      } else if (toTeam) {
        track("team_link_click", { ...common, to_team_id: toTeam });
      } else if (href.startsWith("/gyms/")) {
        track("gym_click", { ...common, gym: href.slice("/gyms/".length) });
      }
    },
    { capture: true }
  );
}

/** data-track-foo="bar" on a link becomes foo: "bar". */
function extraParams(a: HTMLElement): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(a.dataset)) {
    if (k.startsWith("track") && k !== "track" && v) {
      const key = k.slice("track".length).replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`).replace(/^_/, "");
      out[key] = v;
    }
  }
  return out;
}

/** The visible name on a link, without the division chip or search-result details. */
function linkText(a: HTMLElement): string {
  const copy = a.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(".code-tag, .result-meta").forEach((el) => el.remove());
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
}
