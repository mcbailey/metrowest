import { useEffect, useMemo, useRef, useState } from "react";
import { track } from "../analytics";
import { Link, useSearchParams } from "react-router-dom";
import { CompactSelect } from "../components/Filters";
import { GameList } from "../components/GameList";
import { TeamName } from "../components/TeamName";
import { useFavorites } from "../favorites";
import { useSeasonTeams } from "../components/useSeasonTeams";
import { loadJsonCached } from "../data";
import { teamPath } from "../paths";
import { currentSeason, findSeason, genderLabel, gradeLabel, todayIso } from "../season";
import { officialTownName, WEEK_DESCRIPTION, WEEK_HEADING, WEEK_TITLE } from "../seoText";
import { SEO_SITE_URL, usePageSeo } from "../seo";
import type { IndexData, ScheduleGame, SearchTeam, WeekendData, WeekendsIndex } from "../types";

/** Saturday of the Monday-Sunday week that `day` belongs to (week files are keyed by their Saturday). */
function saturdayOf(day: Date): string {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
  const dow = d.getDay(); // 0 Sun ... 6 Sat
  if (dow === 0) d.setDate(d.getDate() - 1);
  else d.setDate(d.getDate() + (6 - dow));
  return d.toISOString().slice(0, 10);
}

/** "Feb 2" for the week whose Saturday is `saturday`. */
function weekStart(saturday: string): string {
  const d = new Date(`${saturday}T12:00:00`);
  d.setDate(d.getDate() - 5);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** The seven dates, Monday to Sunday, of the week whose Saturday is `saturday`. */
function daysOfWeek(saturday: string): string[] {
  return [-5, -4, -3, -2, -1, 0, 1].map((offset) => {
    const d = new Date(`${saturday}T12:00:00`);
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
}

function weekday(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
}

function shortDate(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function winChance(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

export function WeekPage() {
  const [params, setParams] = useSearchParams();
  const [index, setIndex] = useState<IndexData | null>(null);
  const [weekends, setWeekends] = useState<WeekendsIndex | null>(null);
  const [weekend, setWeekend] = useState<WeekendData | null>(null);
  const [missing, setMissing] = useState(false);
  const [gender, setGender] = useState<"ALL" | "M" | "F">("ALL");
  const [grade, setGrade] = useState<number | "ALL">("ALL");
  const { favorites } = useFavorites();
  // "" = every town, "mine" = starred teams, otherwise a town slug.
  const town = params.get("town") ?? "";

  useEffect(() => {
    loadJsonCached<IndexData>("data/index.json").then(setIndex).catch(() => undefined);
  }, []);

  const season = index ? (findSeason(index, params.get("season")) ?? currentSeason(index)) : undefined;
  const yrseason = season?.yrseason ?? null;
  const teams = useSeasonTeams(yrseason);

  useEffect(() => {
    if (!yrseason) return;
    loadJsonCached<WeekendsIndex>(`data/${yrseason}/weekends.json`).then(setWeekends).catch(() => setWeekends(null));
  }, [yrseason]);

  // Weeks worth browsing (skip stray one-off dates the source sometimes has).
  const list = (weekends?.weekends ?? []).filter((w) => w.games >= 10);
  // Without a chosen week: this week if it has games, else the next week that does, else the season's last week.
  const thisWeek = saturdayOf(new Date());
  const defaultWeek =
    list.find((w) => w.saturday === thisWeek)?.saturday ??
    list.find((w) => w.saturday > todayIso())?.saturday ??
    list[list.length - 1]?.saturday ??
    thisWeek;
  const saturday = params.get("date") ?? (weekends ? defaultWeek : null);

  useEffect(() => {
    if (!yrseason || !saturday) return;
    let active = true;
    setWeekend(null);
    setMissing(false);
    loadJsonCached<WeekendData>(`data/${yrseason}/weekends/${saturday}.json`)
      .then((d) => {
        if (active) setWeekend(d);
      })
      .catch(() => {
        if (active) setMissing(true);
      });
    return () => {
      active = false;
    };
  }, [yrseason, saturday]);

  usePageSeo({
    title: WEEK_TITLE,
    description: WEEK_DESCRIPTION,
    canonicalPath: "/week",
    jsonLd: { "@context": "https://schema.org", "@type": "WebPage", name: WEEK_HEADING, url: `${SEO_SITE_URL}/week` },
  });

  const mine = useMemo(() => new Set(favorites.filter((f) => f.season === yrseason).map((f) => f.teamno)), [favorites, yrseason]);
  const games = useMemo(() => {
    const inTown = (teamno: string | null) =>
      Boolean(teamno) && (town === "mine" ? mine.has(teamno!) : teams?.get(teamno!)?.town_slug === town);
    return (weekend?.games ?? []).filter(
      (g) =>
        (gender === "ALL" || g.gender === gender) &&
        (grade === "ALL" || g.grade === grade) &&
        (!town || inTown(g.home) || inTown(g.away))
    );
  }, [weekend, gender, grade, town, teams, mine]);
  // Towns with games this week, for the town picker.
  const townOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const g of weekend?.games ?? []) {
      for (const t of [g.home, g.away]) {
        const team = t ? teams?.get(t) : undefined;
        if (team?.town_slug && team.town) names.set(team.town_slug, officialTownName(team.town));
      }
    }
    return [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [weekend, teams]);

  // The day shown: the one in the URL, else today (or the week's next day with games) in the current week, else
  // the whole week.
  const today = todayIso();
  const weekDays = useMemo(() => (saturday ? daysOfWeek(saturday) : []), [saturday]);
  const gameDays = weekDays.filter((d) => weekend?.games.some((g) => g.date === d));
  const dayParam = params.get("day");
  const day =
    dayParam === "all" || (dayParam && gameDays.includes(dayParam))
      ? dayParam
      : weekDays.includes(today)
        ? (gameDays.find((d) => d >= today) ?? gameDays[gameDays.length - 1] ?? "all")
        : "all";
  const dayGames = day === "all" ? games : games.filter((g) => g.date === day);
  const countOn = (d: string) => games.filter((g) => g.date === d).length;
  const setDay = (value: string) => {
    track("week_filter", { filter: "day", day: value === "all" ? "all" : weekday(value) });
    const nextParams = new URLSearchParams(params);
    nextParams.set("day", value);
    setParams(nextParams, { replace: true });
  };
  // The day buttons scroll sideways on phones: bring the selected one (Sunday is far right) into view.
  const dayChips = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const row = dayChips.current;
    const active = row?.querySelector<HTMLElement>(".chip-active");
    if (row && active) row.scrollLeft = active.offsetLeft - row.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
  }, [weekend, day]);
  const setTown = (value: string) => {
    track("week_filter", { filter: value === "mine" ? "my_teams" : value ? "town" : "all", town: value && value !== "mine" ? value : undefined });
    const nextParams = new URLSearchParams(params);
    if (value) nextParams.set("town", value);
    else nextParams.delete("town");
    setParams(nextParams, { replace: true });
  };

  const pos = list.findIndex((w) => w.saturday === saturday);
  const prev = pos > 0 ? list[pos - 1] : [...list].reverse().find((w) => saturday && w.saturday < saturday);
  const next = pos >= 0 ? list[pos + 1] : list.find((w) => saturday && w.saturday > saturday);
  const go = (sat: string) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set("date", sat);
    nextParams.delete("day");
    if (yrseason) nextParams.set("season", yrseason);
    setParams(nextParams);
  };

  if (!index || !season || !yrseason || !saturday) return <p>Loading…</p>;

  const weekLabel = `Week of ${shortDate(weekDays[0])} – ${shortDate(weekDays[6])}, ${weekDays[6].slice(0, 4)}`;
  const genderOptions = [
    { value: "ALL", label: "Boys & Girls" },
    { value: "M", label: "Boys" },
    { value: "F", label: "Girls" },
  ];
  const gradeOptions = [
    { value: "ALL", label: "All grades" },
    ...season.grades.map((g) => ({ value: String(g), label: gradeLabel(g) })),
  ];
  const pickGrade = (value: string) => setGrade(value === "ALL" ? "ALL" : Number(value));

  return (
    <div className="stack">
      <section className="panel page-head">
        <h1>{WEEK_HEADING}</h1>
        <p className="meta">
          {weekLabel}
          {weekend ? ` · ${weekend.games.length} games` : ""}
        </p>
        <div className="week-nav">
          <button
            type="button"
            className="chip"
            disabled={!prev}
            aria-label={prev ? `Previous: week of ${weekStart(prev.saturday)}` : "No earlier week"}
            onClick={() => prev && go(prev.saturday)}
          >
            ←
          </button>
          <select
            className="compact-select"
            aria-label="Week"
            value={pos >= 0 ? saturday : ""}
            onChange={(e) => e.target.value && go(e.target.value)}
          >
            {pos < 0 ? <option value="">Pick a week…</option> : null}
            {list.map((w) => (
              <option key={w.saturday} value={w.saturday}>
                {weekStart(w.saturday)} ({w.games} games)
              </option>
            ))}
          </select>
          <button
            type="button"
            className="chip"
            disabled={!next}
            aria-label={next ? `Next: week of ${weekStart(next.saturday)}` : "No later week"}
            onClick={() => next && go(next.saturday)}
          >
            →
          </button>
        </div>
        <div className="filters">
          <CompactSelect
            label="Town"
            value={town}
            options={[
              { value: "", label: "All towns" },
              ...(mine.size ? [{ value: "mine", label: "★ My teams" }] : []),
              ...townOptions.map(([slug, name]) => ({ value: slug, label: name })),
            ]}
            onChange={setTown}
          />
          <CompactSelect
            className="phone-only"
            label="Gender"
            value={gender}
            options={genderOptions}
            onChange={(v) => setGender(v as typeof gender)}
          />
          <CompactSelect className="phone-only" label="Grade" value={String(grade)} options={gradeOptions} onChange={pickGrade} />
          <div className="chip-group wide-only" role="group" aria-label="Gender">
            {genderOptions.map((o) => (
              <button
                type="button"
                key={o.value}
                className={`chip ${gender === o.value ? "chip-active" : ""}`}
                aria-pressed={gender === o.value}
                onClick={() => setGender(o.value as typeof gender)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <div className="chip-group wide-only" role="group" aria-label="Grade">
            {gradeOptions.map((o) => (
              <button
                type="button"
                key={o.value}
                className={`chip ${String(grade) === o.value ? "chip-active" : ""}`}
                aria-pressed={String(grade) === o.value}
                onClick={() => pickGrade(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        {weekend ? (
          <div className="chip-group day-chips" role="group" aria-label="Day" ref={dayChips}>
            {weekDays
              .filter((d) => weekend.games.some((g) => g.date === d))
              .map((d) => (
                <button
                  type="button"
                  key={d}
                  className={`chip ${day === d ? "chip-active" : ""}`}
                  aria-pressed={day === d}
                  onClick={() => setDay(d)}
                >
                  {d === today ? "Today" : weekday(d)} <span className="chip-count">{countOn(d)}</span>
                </button>
              ))}
            <button
              type="button"
              className={`chip ${day === "all" ? "chip-active" : ""}`}
              aria-pressed={day === "all"}
              onClick={() => setDay("all")}
            >
              All week <span className="chip-count">{games.length}</span>
            </button>
          </div>
        ) : null}
      </section>

      {missing ? (
        <section className="panel">
          <p className="meta">
            No games on the schedule this week.
            {season.status === "final" ? ` The ${season.label} season is complete.` : ""}
            {list.length ? " Pick a week above to browse the season." : ""}
          </p>
        </section>
      ) : null}

      {weekend && teams ? (
        <>
          {town ? null : <Highlights key={`${saturday}-${day}`} games={dayGames} teams={teams} season={yrseason} />}
          <section className="panel">
            {dayGames.length ? (
              <GameList games={dayGames} season={yrseason} teams={teams} gymNames={weekend.gyms} />
            ) : games.length ? (
              <p className="meta">
                No games match these filters on {weekday(day)}.{" "}
                <button type="button" className="link-button" onClick={() => setDay("all")}>
                  Show all {games.length} this week
                </button>
              </p>
            ) : (
              <p className="meta">No games match these filters this week.</p>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

/** Upcoming: the most evenly matched games. Already played: the closest finishes. */
function Highlights({ games, teams, season }: { games: ScheduleGame[]; teams: Map<string, SearchTeam>; season: string }) {
  const today = todayIso();
  const upcoming = games.filter((g) => !g.final && g.home && g.away && g.date !== null && g.date >= today);
  const played = games.filter((g) => g.final && g.home_score !== null && g.away_score !== null);

  const close = upcoming
    .map((g) => {
      const h = teams.get(g.home!);
      const a = teams.get(g.away!);
      if (h?.power === undefined || a?.power === undefined) return null;
      return { g, h, a, p: winChance(h.power, a.power) };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null && Math.abs(x.p - 0.5) < 0.1)
    .sort((x, y) => Math.abs(x.p - 0.5) - Math.abs(y.p - 0.5))
    .slice(0, 8);

  const tight = played
    .map((g) => ({ g, margin: Math.abs((g.home_score ?? 0) - (g.away_score ?? 0)) }))
    .filter((x) => x.margin <= 3)
    .sort((x, y) => x.margin - y.margin)
    .slice(0, 8);

  if (!close.length && !tight.length) return null;
  const name = (teamno: string | null, fallback: string | null) => {
    const t = teamno ? teams.get(teamno) : undefined;
    return t ? (
      <Link className="team-link" to={teamPath(season, t.teamno, t.name)}>
        <TeamName name={t.name} />
      </Link>
    ) : (
      (fallback ?? "TBD")
    );
  };

  // Closed on phones so the games come first.
  return (
    <section className="panel">
      <details open={window.innerWidth > 800}>
        <summary>{[close.length ? "Close matchups" : "", tight.length ? "closest finishes" : ""].filter(Boolean).join(" and ").replace(/^c/, "C")}</summary>
        {close.length ? (
          <>
            <h3>Close matchups to watch</h3>
            <p className="meta compact">Games between evenly matched teams, based on the current power ratings.</p>
            <ul className="plain-list">
              {close.map(({ g }) => (
                <li key={g.id}>
                  {gradeLabel(g.grade)} {genderLabel(g.gender)}: {name(g.away, g.away_name)} at {name(g.home, g.home_name)}
                  <span className="metric-note">
                    {" "}
                    · {g.date ? new Date(`${g.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }) : ""}{" "}
                    {g.time ?? ""}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {tight.length ? (
          <>
            <h3>Closest finishes</h3>
            <ul className="plain-list">
              {tight.map(({ g, margin }) => (
                <li key={g.id}>
                  {gradeLabel(g.grade)} {genderLabel(g.gender)}: {name(g.away, g.away_name)} {g.away_score}, {name(g.home, g.home_name)}{" "}
                  {g.home_score}
                  <span className="metric-note"> · {margin === 0 ? "tie" : `${margin}-point game`}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </details>
    </section>
  );
}
