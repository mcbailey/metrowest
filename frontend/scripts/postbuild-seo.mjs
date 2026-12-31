// Post-build: pre-render a static HTML page for every route so search engines (and link previews) see real
// titles, descriptions, canonical URLs and content. React replaces the static markup when the app loads.
// Also writes sitemap.xml, robots.txt, 404.html (SPA fallback) and redirect stubs for old URLs: /team/<id>,
// team URLs ending in the division code, town spellings, and gym slugs merged into one gym.
//
// URL helpers here mirror src/paths.ts; keep the two in sync.

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { defaultCardSvg, loadCardAssets, renderPng, teamCardSvg } from "./season-cards.mjs";
import {
  HOME_DESCRIPTION,
  HOME_HEADING,
  HOME_INTRO,
  HOME_TITLE,
  TOOLS_DESCRIPTION,
  TOOLS_TITLE,
  TOWN_ALIASES,
  WEEK_DESCRIPTION,
  WEEK_HEADING,
  WEEK_TITLE,
  gymDescription,
  gymTitle,
  officialTownName,
  playoffsTitle,
  rankingsHeading,
  rankingsTitle,
  teamDisplayName,
  teamTitle,
  townDescription,
  townTitle,
} from "../src/seoText.js";

const SITE_URL = process.env.SITE_URL || "https://mwstats.com";
const SITE_NAME = "MWStats | Metrowest Youth Basketball Rankings";
const DIST_DIR = path.resolve("dist");
const DATA_DIR = path.join(DIST_DIR, "data");

// ---- URL helpers (mirror src/paths.ts) ----
const slugify = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const seasonSlug = (yr) => `${Number(yr) - 1}-${String(yr).slice(-2)}`;
const genderSlug = (g) => (g === "F" ? "girls" : "boys");
const ordinal = (n) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] ?? "th"}`;
const genderLabel = (g) => (g === "F" ? "Girls" : "Boys");
const rankingsPath = (yr, g, grade, seg) =>
  `/${seasonSlug(yr)}/${genderSlug(g)}/${ordinal(grade)}${seg ? `/${seg}` : ""}`;
const teamPath = (yr, teamno, name) => {
  const nameSlug = slugify(String(name ?? "").replace(/^[A-Za-z0-9/]+-/, ""));
  return `/${seasonSlug(yr)}/team/${teamno}${nameSlug ? `-${nameSlug}` : ""}`;
};
const playoffsPath = (yr, g, grade) => `/${seasonSlug(yr)}/playoffs/${genderSlug(g)}/${ordinal(grade)}`;

// ---- HTML helpers ----
const esc = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
// Pages live at "<path>/"; without the slash GitHub Pages answers with a redirect.
const link = (href, text) => `<a href="${esc(href.endsWith("/") ? href : `${href}/`)}">${esc(text)}</a>`;
// Season -> team number -> page address, for every team that has a page.
const teamPages = new Map();
/** A team's name, linked to its page if it has one (out-of-league opponents and bracket placeholders don't). */
const teamLink = (yr, teamno, text) => {
  const target = teamPages.get(yr)?.get(String(teamno));
  return target ? link(target, text) : esc(text);
};
const record = (t) => `${t.wins}-${t.losses}${t.ties ? `-${t.ties}` : ""}`;
const canonicalUrl = (p) => `${SITE_URL}${p === "/" ? "/" : `${p}/`}`;

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf-8"));
}

async function readJsonIfExists(file) {
  try {
    return await readJson(file);
  } catch {
    return null;
  }
}

let template = "";

const DEFAULT_IMAGE = "/cards/default.png";

function renderPage({ urlPath, title, description, body, image }) {
  const imageUrl = `${SITE_URL}${image ?? DEFAULT_IMAGE}`;
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<link rel="canonical" href="${esc(canonicalUrl(urlPath))}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${esc(canonicalUrl(urlPath))}" />`,
    `<meta property="og:image" content="${esc(imageUrl)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:image" content="${esc(imageUrl)}" />`,
  ].join("\n    ");
  return template
    .replace(/<title>[\s\S]*?<\/title>/, head)
    .replace('<div id="root"></div>', `<div id="root"><div class="prerender">${body}</div></div>`);
}

const pages = [];
function addPage(page) {
  pages.push(page);
}

// Sitemap <lastmod>: the date of the newest games behind each page, so finished seasons keep a fixed date and
// only pages with new results look changed. Set per season in main().
const seasonDates = new Map();
let latestDate = null;

async function writePage(page) {
  const dir = page.urlPath === "/" ? DIST_DIR : path.join(DIST_DIR, ...page.urlPath.split("/").filter(Boolean));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "index.html"), renderPage(page), "utf-8");
}

function rankingsTable(teams, yr) {
  const rows = teams
    .map(
      (t) =>
        `<tr><td>${t.rank}</td><td>${teamLink(yr, t.teamno, t.name)}</td><td>${record(t)}</td><td>${Number(
          t.power
        ).toFixed(1)}</td></tr>`
    )
    .join("");
  return `<table><thead><tr><th>Rank</th><th>Team</th><th>Record</th><th>Power</th></tr></thead><tbody>${rows}</tbody></table>`;
}

const cards = [];

async function buildSeasonPages(index, season) {
  const yr = season.yrseason;
  const divisionSizes = new Map();
  const label = season.label;
  const status = season.status === "final" ? "final standings" : "current rankings";

  for (const gender of season.genders) {
    for (const grade of season.grades) {
      const groupDir = path.join(DATA_DIR, yr, gender, String(grade));
      const divisionsPayload = await readJsonIfExists(path.join(groupDir, "divisions.json"));
      if (!divisionsPayload) continue;
      const group = `${ordinal(grade)} ${genderLabel(gender)}`;

      const datasets = [];
      for (const d of divisionsPayload.divisions) {
        const ds = await readJsonIfExists(path.join(groupDir, `division-${d.divisionno}.json`));
        if (ds) {
          datasets.push(ds);
          divisionSizes.set(ds.divisionno, ds.rankings.length);
        }
      }

      const aggregate = (list) =>
        list
          .flatMap((ds) => ds.rankings)
          .sort((a, b) => b.power - a.power)
          .map((t, i) => ({ ...t, rank: i + 1 }));

      const divisionLinks = datasets
        .map((ds) => link(rankingsPath(yr, gender, grade, ds.tag ? slugify(ds.tag) : ds.divisionno), ds.tag ?? ds.division_name))
        .join(" · ");

      // All divisions
      const all = aggregate(datasets);
      addPage({
        urlPath: rankingsPath(yr, gender, grade),
        title: rankingsTitle({ grade, gender, label }),
        description: `${group} youth basketball ${status} for ${label}: ${all.length} teams ranked by power rating and strength of schedule.`,
        body: `<h1>${esc(rankingsHeading({ grade, gender }))}, ${esc(label)}</h1><p>Divisions: ${divisionLinks}</p>${
          season.groups?.find((g) => g.gender === gender && g.grade === grade)?.playoffs
            ? `<p>${link(playoffsPath(yr, gender, grade), "Playoff brackets")}</p>`
            : ""
        }${rankingsTable(all, yr)}`,
      });

      // Division tiers
      const tiers = [...new Set(datasets.map((ds) => ds.divisiontier).filter(Boolean))];
      for (const tier of tiers) {
        const teams = aggregate(datasets.filter((ds) => ds.divisiontier === tier));
        addPage({
          urlPath: rankingsPath(yr, gender, grade, `division-${tier}`),
          title: rankingsTitle({ grade, gender, label, tier }),
          description: `${group} Division ${tier} youth basketball ${status} for ${label}: ${teams.length} teams.`,
          body: `<h1>${esc(rankingsHeading({ grade, gender, tier }))}, ${esc(label)}</h1>${rankingsTable(teams, yr)}`,
        });
      }

      // Single divisions
      for (const ds of datasets) {
        const name = `${ds.division_name}${ds.tag ? ` (${ds.tag})` : ""}`;
        addPage({
          urlPath: rankingsPath(yr, gender, grade, ds.tag ? slugify(ds.tag) : ds.divisionno),
          title: rankingsTitle({ grade, gender, label, tier: ds.divisiontier, tag: ds.tag }),
          description: `${name} ${status} for ${label}: ${ds.rankings.length} teams with records, power rating and strength of schedule.`,
          body: `<h1>${esc(name)}, ${esc(label)}</h1>${rankingsTable(ds.rankings, yr)}`,
        });
      }

      // Playoffs
      const playoffs = await readJsonIfExists(path.join(DATA_DIR, yr, "playoffs", gender, `${grade}.json`));
      if (playoffs) {
        const sections = playoffs.groups
          .map((g) => {
            const games = g.games
              .map((x) => {
                const [a, b] = x.teams;
                const side = (t) =>
                  `${t.seed ? `(${t.seed}) ` : ""}${teamLink(yr, t.teamno, t.name ?? "TBD")}${
                    t.score !== null && t.score !== undefined ? ` ${t.score}` : ""
                  }`;
                return `<li>Round ${x.round}: ${side(a)} vs ${side(b)}</li>`;
              })
              .join("");
            return `<h2>${esc(g.name)}</h2><ul>${games}</ul>`;
          })
          .join("");
        addPage({
          urlPath: playoffsPath(yr, gender, grade),
          title: playoffsTitle(grade, gender, label),
          description: `${group} playoff brackets for ${label}: seeds, scores and results for ${playoffs.groups.length} groups.`,
          body: `<h1>${esc(group)} playoffs, ${esc(label)}</h1>${sections}`,
        });
      }
    }
  }

  // Teams
  const files = await readdir(path.join(DATA_DIR, yr));
  for (const file of files) {
    if (!file.startsWith("team-") || !file.endsWith(".json")) continue;
    const team = await readJson(path.join(DATA_DIR, yr, file));
    const s = team.summary;
    const group = s.grade ? `${ordinal(s.grade)} ${genderLabel(s.gender)}` : "";
    const games = team.past_games
      .map(
        (g) =>
          `<tr><td>${esc(g.date ?? "TBD")}</td><td>${teamLink(yr, g.opponent_teamno, g.opponent_name)}</td><td>${g.team_score ?? ""}-${g.opponent_score ?? ""}</td></tr>`
      )
      .join("");
    const playoffs = (team.playoffs ?? []).map((p) => `<li>${esc(p.result)}, ${esc(p.group_name)}</li>`).join("");
    const urlPath = teamPath(yr, team.teamno, team.team_name);
    let image;
    if (season.is_current) {
      image = `/cards/${yr}/${team.teamno}.png`;
      const top = (team.playoffs ?? []).find((p) => p.result === "Champion") ?? (team.playoffs ?? [])[0];
      const svg = teamCardSvg({
        name: team.team_name.replace(/\s+/g, " "),
        group,
        division: s.division_tag ? `Division ${s.division_tag.replace(/^D(\d+).*/, "$1")} (${s.division_tag})` : s.division_name,
        town: team.town,
        season: label,
        record: record(s),
        rank: s.rank,
        divisionSize: divisionSizes.get(s.divisionno),
        playoff: top ? `${top.result.toUpperCase()}  ·  ${top.group_name}` : null,
      });
      cards.push([path.join(DIST_DIR, "cards", yr, `${team.teamno}.png`), svg]);
    }
    addPage({
      image,
      urlPath,
      title: teamTitle(team.team_name, s.grade, s.gender, label),
      description: `${team.team_name}: ${record(s)} in ${s.division_name ?? "their division"}, ranked #${s.rank ?? "-"}, ${label}. Results, schedule, power rating and program history.`,
      body: `<h1>${esc(team.team_name)}</h1><p>${esc(group)} · ${esc(s.division_name ?? "")} · ${esc(label)}${
        team.town_slug ? ` · ${link(`/towns/${team.town_slug}`, team.town)}` : ""
      }</p><p>Rank ${esc(s.rank ?? "-")} · Record ${record(s)} · Power ${Number(s.power).toFixed(1)}</p>${
        playoffs ? `<h2>Playoffs</h2><ul>${playoffs}</ul>` : ""
      }<h2>Results</h2><table><tbody>${games}</tbody></table>`,
    });
    legacyTeams.set(team.teamno, urlPath);
    // Team URLs once ended in the division code (".../44157-holliston-wing-white-d5q"); a bare team number
    // should also find the team.
    redirects.set(teamPath(yr, team.teamno, null), urlPath);
    const tag = s.division_tag ? `-${slugify(s.division_tag)}` : "";
    if (tag) redirects.set(`${urlPath}${tag}`, urlPath);
    // Combined programs were once listed under one town ("sudbury-blue" for "lincoln-sudbury-blue"), and teams
    // get renamed during the season.
    const formerNames = [...(team.former_names ?? []), ...(EARLIER_NAMES[team.teamno] ?? [])];
    const oldPaths = formerNames.map((name) => teamPath(yr, team.teamno, name));
    const nameSlug = urlPath.slice(teamPath(yr, team.teamno, null).length + 1);
    for (const [alias, town] of Object.entries(TOWN_ALIASES)) {
      if (town.includes(`-${alias}`) && (nameSlug === town || nameSlug.startsWith(`${town}-`))) {
        oldPaths.push(`${teamPath(yr, team.teamno, null)}-${alias}${nameSlug.slice(town.length)}`);
      }
    }
    for (const old of oldPaths) {
      redirects.set(old, urlPath);
      if (tag) redirects.set(`${old}${tag}`, urlPath);
    }
  }
}

// Renames from before the scraper recorded former names, for addresses Google still has.
const EARLIER_NAMES = {
  48497: ["Somerville Velez"],
  48506: ["Somerville TBD"],
  49373: ["Ashland"],
};

const legacyTeams = new Map();
// Old or alternate URL path -> the page's current path; each gets a redirect stub.
const redirects = new Map();

async function buildGymPages() {
  const gyms = await readJsonIfExists(path.join(DATA_DIR, "gyms.json"));
  if (!gyms) return;
  addPage({
    urlPath: "/gyms",
    title: `Gyms | ${SITE_NAME}`,
    description: "Every gym used for Metrowest youth basketball games, with addresses and game schedules.",
    body: `<h1>Metrowest basketball gyms</h1><ul>${gyms.gyms
      .map((g) => `<li>${link(`/gyms/${g.slug}`, g.name)}${g.address ? `, ${esc(g.address)}` : ""}</li>`)
      .join("")}</ul>`,
  });
  for (const g of gyms.gyms) {
    const seasons = Object.entries(g.seasons)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([yr, n]) => `<li>${esc(seasonSlug(yr))}: ${n} games</li>`)
      .join("");
    const latestGymSeason = Object.keys(g.seasons).sort().pop();
    addPage({
      lastmod: seasonDates.get(latestGymSeason),
      urlPath: `/gyms/${g.slug}`,
      title: gymTitle(g.name, g.address),
      description: gymDescription(g.name, g.address),
      body: `<h1>${esc(g.name)}</h1>${g.address ? `<p>${esc(g.address)}</p>` : ""}<ul>${seasons}</ul>`,
    });
    for (const alias of g.aliases ?? []) redirects.set(`/gyms/${alias}`, `/gyms/${g.slug}`);
  }
}

async function buildTownPages() {
  const towns = await readJsonIfExists(path.join(DATA_DIR, "towns.json"));
  if (!towns) return;
  addPage({
    urlPath: "/towns",
    title: `Towns | ${SITE_NAME}`,
    description: "Every town in Metrowest youth basketball, with each town's teams, rankings, and history by season.",
    body: `<h1>Metrowest basketball towns</h1><ul>${towns.towns.map((t) => `<li>${link(`/towns/${t.slug}`, t.name)}</li>`).join("")}</ul>`,
  });
  const slugs = new Set(towns.towns.map((t) => t.slug));
  for (const [alias, target] of Object.entries(TOWN_ALIASES)) {
    if (slugs.has(target) && !slugs.has(alias)) redirects.set(`/towns/${alias}`, `/towns/${target}`);
  }
  for (const t of towns.towns) {
    const town = await readJson(path.join(DATA_DIR, "towns", `${t.slug}.json`));
    const latest = town.teams.filter((x) => x.yrseason === town.seasons[0]);
    const rows = latest
      .map(
        (x) =>
          `<tr><td>${ordinal(x.grade)} ${genderLabel(x.gender)}</td><td>${teamLink(x.yrseason, x.teamno, x.name)}</td><td>${esc(
            x.division_tag ?? ""
          )}</td><td>${x.rank}</td><td>${record(x)}</td></tr>`
      )
      .join("");
    addPage({
      lastmod: seasonDates.get(town.seasons[0]),
      urlPath: `/towns/${town.slug}`,
      title: townTitle(town.name),
      description: townDescription(town.name),
      body: `<h1>${esc(officialTownName(town.name))} youth basketball</h1><p>${town.teams.length} teams across ${town.seasons.length} seasons.</p><h2>${esc(
        seasonSlug(town.seasons[0])
      )}</h2><table><tbody>${rows}</tbody></table>`,
    });
  }
}

/**
 * The week /week opens on (mirrors WeekPage.tsx): this Monday-Sunday week if it has games, else the next one that
 * does, else the season's last. "Today" is in the league's time zone, since builds run in UTC.
 */
async function loadWeek(yr) {
  const weekends = await readJsonIfExists(path.join(DATA_DIR, yr, "weekends.json"));
  const list = (weekends?.weekends ?? []).filter((w) => w.games >= 10);
  if (!list.length) return null;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const d = new Date(`${today}T12:00:00Z`);
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? -1 : 6 - dow));
  const thisWeek = d.toISOString().slice(0, 10);
  const { saturday } =
    list.find((w) => w.saturday === thisWeek) ?? list.find((w) => w.saturday > today) ?? list[list.length - 1];
  const weekend = await readJsonIfExists(path.join(DATA_DIR, yr, "weekends", `${saturday}.json`));
  const search = await readJsonIfExists(path.join(DATA_DIR, yr, "search.json"));
  if (!weekend || !search) return null;
  const byDay = new Map();
  for (const g of weekend.games) {
    if (g.date) byDay.set(g.date, [...(byDay.get(g.date) ?? []), g]);
  }
  return {
    yr,
    gyms: weekend.gyms,
    teams: new Map(search.teams.map((t) => [t.teamno, t])),
    days: [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])),
  };
}

const longDate = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

function weekBody(week) {
  const heading = `<h1>${esc(WEEK_HEADING)}</h1><p>${esc(WEEK_DESCRIPTION)}</p>`;
  if (!week) return heading;
  const side = (g, key) => {
    const team = week.teams.get(g[key]);
    const name = team
      ? teamLink(week.yr, team.teamno, teamDisplayName(team.name))
      : esc(teamDisplayName(g[`${key}_name`]) || "TBD");
    const score = g[`${key}_score`];
    return g.final && score !== null ? `${name} ${score}` : name;
  };
  const days = week.days.map(([date, games]) => {
    const groups = new Map();
    for (const g of games) {
      const key = `${g.grade}${g.gender}`;
      groups.set(key, [...(groups.get(key) ?? []), g]);
    }
    const lists = [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([, list]) => {
        const { grade, gender } = list[0];
        const items = list
          .map((g) => {
            const gym = week.gyms[g.venue] ?? g.court;
            return `<li>${esc(g.time ?? "TBD")}: ${side(g, "away")} at ${side(g, "home")}${gym ? `, ${esc(gym)}` : ""}</li>`;
          })
          .join("");
        return `<h3>${link(rankingsPath(week.yr, gender, grade), `${ordinal(grade)} ${genderLabel(gender)}`)}</h3><ul>${items}</ul>`;
      })
      .join("");
    return `<h2>${esc(longDate(date))}: ${games.length} ${games.length === 1 ? "game" : "games"}</h2>${lists}`;
  });
  return heading + days.join("");
}

function homeBody(season, week) {
  const grades = ["M", "F"]
    .map((gender) => {
      const items = (season?.groups ?? [])
        .filter((g) => g.gender === gender)
        .map(
          (g) =>
            `<li>${link(rankingsPath(season.yrseason, gender, g.grade), `${ordinal(g.grade)} grade ${genderLabel(gender).toLowerCase()} standings`)}: ${
              g.teams
            } teams in ${g.divisions} ${g.divisions === 1 ? "division" : "divisions"}</li>`
        )
        .join("");
      return items ? `<h2>${genderLabel(gender)}, ${esc(season.label)}</h2><ul>${items}</ul>` : "";
    })
    .join("");
  const schedule = week
    ? `<h2>${link("/week", "This week's schedule and scores")}</h2><ul>${week.days
        .map(([date, games]) => `<li>${esc(longDate(date))}: ${games.length} ${games.length === 1 ? "game" : "games"}</li>`)
        .join("")}</ul>`
    : `<p>${link("/week", "Schedule and scores")}</p>`;
  return `<h1>${esc(HOME_HEADING)}</h1><p>${esc(HOME_INTRO)}</p>${grades}${schedule}<p>${link("/towns", "Towns")} · ${link(
    "/gyms",
    "Gyms"
  )} · ${link("/tools", "For coaches")} · ${link("/glossary", "Glossary")}</p>`;
}

/** Mirrors ToolsPage.tsx. */
function toolsBody() {
  return `<h1>For coaches</h1><p>HoopSchemes was made for youth coaches, as a free alternative to paid play-drawing apps.</p><h2><a href="https://hoopschemes.com">HoopSchemes</a></h2><p>${esc(TOOLS_DESCRIPTION)}</p><ul><li>Entirely free: no ads, no paid version and no trial.</li><li>We don't sell your data, share it or use it for anything else.</li><li>Coaches can delete a play, a playbook or their whole account any time.</li></ul>`;
}

function redirectStub(target) {
  const url = canonicalUrl(target);
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>Moved</title><link rel="canonical" href="${esc(
    url
  )}" /><meta http-equiv="refresh" content="0; url=${esc(target)}/" /></head><body><a href="${esc(target)}/">This page has moved.</a></body></html>`;
}

async function main() {
  template = await readFile(path.join(DIST_DIR, "index.html"), "utf-8");
  await writeFile(path.join(DIST_DIR, "404.html"), template, "utf-8");

  const index = await readJson(path.join(DATA_DIR, "index.json"));
  const current = index.seasons.find((s) => s.yrseason === index.current) ?? index.seasons[0];

  for (const { yrseason } of index.seasons) {
    const search = await readJsonIfExists(path.join(DATA_DIR, yrseason, "search.json"));
    teamPages.set(yrseason, new Map((search?.teams ?? []).map((t) => [t.teamno, teamPath(yrseason, t.teamno, t.name)])));
  }
  const week = current ? await loadWeek(current.yrseason) : null;

  addPage({
    urlPath: "/",
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    body: homeBody(current, week),
  });
  addPage({
    urlPath: "/glossary",
    title: `Glossary | ${SITE_NAME}`,
    description: "How MWStats ranks teams: power rating, Elo, strength of schedule, and the other terms used on the site.",
    body: "<h1>Glossary of ranking terms</h1>",
  });

  for (const season of index.seasons) seasonDates.set(season.yrseason, season.snapshot_date);
  latestDate = index.generated_at;
  for (const season of index.seasons) {
    const start = pages.length;
    await buildSeasonPages(index, season);
    for (const p of pages.slice(start)) p.lastmod ??= season.snapshot_date;
  }
  await buildTownPages();
  await buildGymPages();
  addPage({
    urlPath: "/tools",
    title: TOOLS_TITLE,
    description: TOOLS_DESCRIPTION,
    body: toolsBody(),
  });
  addPage({
    urlPath: "/week",
    title: WEEK_TITLE,
    description: WEEK_DESCRIPTION,
    body: weekBody(week),
  });

  // Old /team/<id> URLs (team numbers are unique across seasons) -> their new URL.
  for (const [teamno, target] of legacyTeams) {
    const dir = path.join(DIST_DIR, "team", teamno);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "index.html"), redirectStub(target), "utf-8");
  }

  const pagePaths = new Set(pages.map((p) => p.urlPath));
  for (const [from, target] of redirects) {
    if (pagePaths.has(from)) continue;
    const dir = path.join(DIST_DIR, ...from.split("/").filter(Boolean));
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "index.html"), redirectStub(target), "utf-8");
  }

  // Season cards (link previews): one per current-season team, plus the site-wide default.
  await loadCardAssets(path.resolve("scripts/mwstatslogo.png"));
  await mkdir(path.join(DIST_DIR, "cards"), { recursive: true });
  await writeFile(path.join(DIST_DIR, DEFAULT_IMAGE), renderPng(defaultCardSvg()));
  for (const [file, svg] of cards) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, renderPng(svg));
  }

  // Write pages in parallel batches.
  for (let i = 0; i < pages.length; i += 200) {
    await Promise.all(pages.slice(i, i + 200).map(writePage));
  }

  // Home, This Week and the directory pages change with the newest data; the glossary has no data date.
  const datedByLatest = new Set(["/", "/week", "/towns", "/gyms"]);
  const lastmodFor = (p) => p.lastmod ?? (datedByLatest.has(p.urlPath) ? latestDate : null);
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages.map((p) => {
      const lastmod = lastmodFor(p);
      return `  <url><loc>${esc(canonicalUrl(p.urlPath))}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`;
    }),
    "</urlset>",
    "",
  ].join("\n");
  await writeFile(path.join(DIST_DIR, "sitemap.xml"), sitemap, "utf-8");
  await writeFile(path.join(DIST_DIR, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`, "utf-8");

  console.log(
    `Pre-rendered ${pages.length} pages, ${cards.length} season cards, ${legacyTeams.size} legacy team redirects, ${redirects.size} other redirects; wrote sitemap.xml, robots.txt, 404.html`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
