/** How often this browser has come back to each team page. Kept in this browser only; nothing is sent anywhere. */
type Visit = { n: number; last: number; done?: boolean };

const KEY = "mwstats:team-visits";
/** Reloads and back-and-forth within this time count as the same visit. */
const SAME_VISIT_MS = 30 * 60 * 1000;
const MAX_TEAMS = 50;

function read(): Record<string, Visit> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Visit>;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function write(visits: Record<string, Visit>): void {
  const newest = Object.entries(visits)
    .sort((a, b) => b[1].last - a[1].last)
    .slice(0, MAX_TEAMS);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    // Storage can be unavailable (private mode); the save prompt then never shows.
  }
}

/** Counts this visit to a team page. True from the second visit on, until the prompt is dismissed or acted on. */
export function recordTeamVisit(teamno: string): boolean {
  const visits = read();
  const now = Date.now();
  const v = visits[teamno] ?? { n: 0, last: 0 };
  const n = now - v.last > SAME_VISIT_MS ? v.n + 1 : v.n;
  visits[teamno] = { ...v, n, last: now };
  write(visits);
  return n >= 2 && !v.done;
}

/** Stop prompting for this team. */
export function finishSavePrompt(teamno: string): void {
  const visits = read();
  visits[teamno] = { n: visits[teamno]?.n ?? 1, last: Date.now(), done: true };
  write(visits);
}
