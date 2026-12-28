import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { MyTeams } from "../components/MyTeams";
import { TeamSearch } from "../components/TeamSearch";
import { loadJsonCached } from "../data";
import {
  currentSeason,
  findSeason,
  genderLabel,
  gradeLabel,
  loadLastView,
  seasonStatusText,
} from "../season";
import { rankingsPath } from "../paths";
import { SEO_SITE_NAME, SEO_SITE_URL, usePageSeo } from "../seo";
import { HOME_DESCRIPTION, HOME_HEADING, HOME_INTRO, HOME_TITLE } from "../seoText";
import type { IndexData } from "../types";

export function HomePage() {
  const [index, setIndex] = useState<IndexData | null>(null);
  const [season, setSeason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastView = useMemo(() => loadLastView(), []);

  useEffect(() => {
    loadJsonCached<IndexData>("data/index.json")
      .then((data) => {
        setIndex(data);
        setSeason(currentSeason(data)?.yrseason ?? null);
      })
      .catch((err) => setError(String(err)));
  }, []);

  usePageSeo({
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    canonicalPath: "/",
    jsonLd: { "@context": "https://schema.org", "@type": "WebSite", name: SEO_SITE_NAME, url: SEO_SITE_URL },
  });

  if (error) return <p className="error">{error}</p>;
  if (!index || !season) return <p>Loading data...</p>;

  const entry = findSeason(index, season);
  const groups = entry?.groups ?? [];
  const lastSeason = lastView ? findSeason(index, lastView.season) : undefined;

  return (
    <div className="stack">
      {entry?.is_current ? <MyTeams /> : null}

      <section className="panel home-hero">
        <div className="home-hero-head">
          <div>
            <h1>{HOME_HEADING}</h1>
            <p className="meta">{seasonStatusText(entry)}</p>
          </div>
          <label className="season-picker">
            Season
            <select value={season} onChange={(e) => setSeason(e.target.value)}>
              {index.seasons.map((s) => (
                <option key={s.yrseason} value={s.yrseason}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <TeamSearch season={season} seasonLabel={entry?.label} />
        <p className="meta compact link-row">
          <Link className="method-link" to="/week">
            This week's schedule and scores →
          </Link>
        </p>
        {lastView && lastSeason ? (
          <p className="meta compact">
            Pick up where you left off:{" "}
            <Link to={rankingsPath(lastView.season, lastView.gender, lastView.grade)}>
              {gradeLabel(lastView.grade)} {genderLabel(lastView.gender)}, {lastSeason.label}
            </Link>
          </p>
        ) : null}
      </section>

      {(["M", "F"] as const).map((gender) => {
        const row = groups.filter((g) => g.gender === gender);
        if (!row.length) return null;
        return (
          <section className="panel" key={gender}>
            <h3>{genderLabel(gender)}</h3>
            <div className="grade-grid">
              {row.map((g) => (
                <Link key={g.grade} className="grade-card" to={rankingsPath(season, gender, g.grade)}>
                  <span className="grade-card-title">{gradeLabel(g.grade)}</span>
                  <span className="grade-card-meta">
                    {g.teams} teams · {g.divisions} {g.divisions === 1 ? "division" : "divisions"}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}

      <p className="meta">{HOME_INTRO}</p>
    </div>
  );
}
