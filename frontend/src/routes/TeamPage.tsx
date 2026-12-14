import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { teamParams, track } from "../analytics";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { loadJson } from "../data";
import { ProgramHistory } from "../components/ProgramHistory";
import { StarButton } from "../components/StarButton";
import { StatGrid } from "../components/StatGrid";
import { TeamName } from "../components/TeamName";
import { GameRows, NextGame, upcomingGames } from "../components/TeamSchedule";
import { calendarUrl, gymPath, parseSeasonSlug, parseTeamSlug, playoffsPath, rankingsPath, teamPath, townPath } from "../paths";
import { findSeason, gradeLabel, shortDay } from "../season";
import { SEO_SITE_NAME, SEO_SITE_URL, usePageSeo } from "../seo";
import { officialTownName, teamTitle } from "../seoText";
import { DivisionRankingData, DivisionsData, IndexData, RankingTeam, TeamData, TeamGame } from "../types";

type FinalGame = {
  game: TeamGame;
  teamScore: number;
  oppScore: number;
  ts: number;
};

type RankedContext = {
  team: RankingTeam;
  divisionno: string;
  divisionTier: number | null;
  divisionBaseline: number | null;
};

type TeamInsights = {
  offenseDelta: number;
  defenseDelta: number;
  divisionAvgPfPerGame: number;
  divisionAvgPaPerGame: number;
  qualityWins: number;
  upsetLosses: number;
  gameOutcomeTags: Record<string, "Quality Win" | "Upset Loss">;
  seasonMarginAvg: number;
  last3MarginAvg: number;
  trendDelta: number;
  trendLabel: string;
  volatility: number;
  /** False until the team (and enough of its division) has played VOLATILITY_MIN_GAMES games. */
  volatilityKnown: boolean;
  divisionMedianVolatility: number;
  divisionMedianPower: number;
  quadrantLabel: string;
  quadrantMeaning: string;
  powerMin: number;
  powerMax: number;
  volatilityMin: number;
  volatilityMax: number;
  divisionFit: DivisionFit | null;
};

type DivisionFit = {
  verdict: string;
  explainer: string;
  targetDivisionTier: number;
  targetBaseline: number;
};

type CompareDivisionOption = {
  tier: string;
  label: string;
  divisionNos: string[];
};

type CompareTeamOption = {
  teamno: string;
  name: string;
  rank: number;
};

type ComparisonWinner = "left" | "right" | "tie";

type ComparisonRow = {
  metric: string;
  leftDisplay: string;
  rightDisplay: string;
  winner: ComparisonWinner;
};

type ConnectionTeamOption = {
  teamno: string;
  name: string;
};

type ConnectionEdge = {
  fromTeamno: string;
  toTeamno: string;
  game: TeamGame;
};

function gamesPlayed(team: TeamData): number {
  return team.summary.wins + team.summary.losses + team.summary.ties;
}

function rankingGamesPlayed(team: RankingTeam): number {
  return team.wins + team.losses + team.ties;
}

function avg(value: number, games: number): string {
  return games > 0 ? (value / games).toFixed(1) : "0.0";
}

function signed(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}`;
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function stdDev(values: number[]): number {
  if (!values.length) return 0;
  const m = mean(values);
  const variance = values.reduce((sum, v) => sum + (v - m) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(0, Math.min(100, value));
}

function topDivisionTier(division: { name: string; divisiontier?: string | null }): number | null {
  const fromField = Number.parseInt(String(division.divisiontier ?? ""), 10);
  if (Number.isFinite(fromField) && fromField > 0) {
    return fromField;
  }

  const name = division.name ?? "";
  const namePatterns = [
    /\bDivision\s*([0-9]+)\b/i,
    /\bDiv(?:ision)?\s*([0-9]+)\b/i,
    /\bD([0-9]+)[A-Z]?\b/i,
  ];

  for (const pattern of namePatterns) {
    const match = name.match(pattern);
    if (!match) continue;
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return null;
}

function teamAndOpponentScores(g: TeamGame): { team: number | null; opp: number | null } {
  if (g.team_score !== undefined && g.opponent_score !== undefined) {
    return { team: g.team_score ?? null, opp: g.opponent_score ?? null };
  }

  if (g.home_score === null || g.away_score === null) {
    return { team: null, opp: null };
  }

  if (g.is_home === true) {
    return { team: g.home_score, opp: g.away_score };
  }
  if (g.is_home === false) {
    return { team: g.away_score, opp: g.home_score };
  }
  return { team: null, opp: null };
}

function finalGames(games: TeamGame[]): FinalGame[] {
  return games
    .map((game) => {
      const scores = teamAndOpponentScores(game);
      if (scores.team === null || scores.opp === null) {
        return null;
      }
      const ts = game.date ? Date.parse(game.date) : 0;
      return {
        game,
        teamScore: scores.team,
        oppScore: scores.opp,
        ts: Number.isNaN(ts) ? 0 : ts,
      };
    })
    .filter((g): g is FinalGame => g !== null);
}

function outcome(teamScore: number | null, oppScore: number | null): string {
  if (teamScore === null || oppScore === null) return "-";
  if (teamScore > oppScore) return "W";
  if (teamScore < oppScore) return "L";
  return "T";
}

/** "D5Y" -> "5" */
function divisionTier(tag: string): string {
  return /^D(\d+)/.exec(tag)?.[1] ?? tag;
}

function genderLabel(gender: "M" | "F" | null): string {
  if (gender === "M") return "Boys";
  if (gender === "F") return "Girls";
  return "-";
}

function trendLabel(delta: number): string {
  if (delta >= 4) return "Heating up";
  if (delta <= -4) return "Cooling off";
  return "Steady";
}

/** Power points between two teams before one counts as the clear favorite (about 60/40 on the rating scale). */
const CLEAR_POWER_GAP = 75;

/** Game-to-game swings mean nothing over one or two games: one game has no spread at all. */
const VOLATILITY_MIN_GAMES = 3;

function quadrant(highPower: boolean, highVolatility: boolean): { label: string; meaning: string } {
  if (highPower && !highVolatility) {
    return { label: "Contender", meaning: "High power and consistently steady." };
  }
  if (highPower && highVolatility) {
    return { label: "Wildcard", meaning: "High ceiling, but less predictable game to game." };
  }
  if (!highPower && !highVolatility) {
    return { label: "Floor-Raiser", meaning: "Usually performs to expectation with fewer swings." };
  }
  return { label: "Underdog", meaning: "Lower current power with wide outcomes possible." };
}

function winPct(team: TeamData): number {
  const gp = gamesPlayed(team);
  if (gp <= 0) return 0;
  return (team.summary.wins + team.summary.ties * 0.5) / gp;
}

function compareHigher(left: number, right: number): ComparisonWinner {
  if (Math.abs(left - right) < 1e-9) return "tie";
  return left > right ? "left" : "right";
}

function compareLower(left: number, right: number): ComparisonWinner {
  if (Math.abs(left - right) < 1e-9) return "tie";
  return left < right ? "left" : "right";
}

function compareRank(left: number | null, right: number | null): ComparisonWinner {
  if (left === null && right === null) return "tie";
  if (left === null) return "right";
  if (right === null) return "left";
  if (left === right) return "tie";
  return left < right ? "left" : "right";
}

function buildComparisonRows(left: TeamData, right: TeamData): ComparisonRow[] {
  const leftGp = gamesPlayed(left);
  const rightGp = gamesPlayed(right);

  const leftPf = leftGp > 0 ? left.summary.pf / leftGp : 0;
  const rightPf = rightGp > 0 ? right.summary.pf / rightGp : 0;

  const leftPa = leftGp > 0 ? left.summary.pa / leftGp : 0;
  const rightPa = rightGp > 0 ? right.summary.pa / rightGp : 0;

  const leftWp = winPct(left);
  const rightWp = winPct(right);

  return [
    {
      metric: "Avg Points For",
      leftDisplay: leftPf.toFixed(1),
      rightDisplay: rightPf.toFixed(1),
      winner: compareHigher(leftPf, rightPf),
    },
    {
      metric: "Avg Points Against",
      leftDisplay: leftPa.toFixed(1),
      rightDisplay: rightPa.toFixed(1),
      winner: compareLower(leftPa, rightPa),
    },
    {
      metric: "Win %",
      leftDisplay: `${(leftWp * 100).toFixed(1)}%`,
      rightDisplay: `${(rightWp * 100).toFixed(1)}%`,
      winner: compareHigher(leftWp, rightWp),
    },
    {
      metric: "Division Rank",
      leftDisplay: left.summary.rank === null ? "-" : `#${left.summary.rank}`,
      rightDisplay: right.summary.rank === null ? "-" : `#${right.summary.rank}`,
      winner: compareRank(left.summary.rank, right.summary.rank),
    },
    {
      metric: "SoS",
      leftDisplay: left.summary.sos.toFixed(1),
      rightDisplay: right.summary.sos.toFixed(1),
      winner: compareHigher(left.summary.sos, right.summary.sos),
    },
  ];
}

function scheduleGames(team: TeamData): TeamGame[] {
  return [...team.past_games, ...team.future_games].filter((game) => {
    const scores = teamAndOpponentScores(game);
    return scores.team !== null && scores.opp !== null;
  });
}

function buildConnectionGraph(teams: TeamData[], allowedTeamNos: Set<string>): Record<string, ConnectionEdge[]> {
  const graph: Record<string, ConnectionEdge[]> = {};
  const seen = new Set<string>();

  for (const team of teams) {
    const fromTeamno = team.teamno;
    for (const game of scheduleGames(team)) {
      const toTeamno = game.opponent_teamno;
      if (!toTeamno || !allowedTeamNos.has(toTeamno) || toTeamno === fromTeamno) continue;

      const key = fromTeamno + "|" + toTeamno + "|" + game.gameno;
      if (seen.has(key)) continue;
      seen.add(key);

      if (!graph[fromTeamno]) graph[fromTeamno] = [];
      graph[fromTeamno].push({
        fromTeamno,
        toTeamno,
        game,
      });
    }
  }

  return graph;
}

function findConnectionPath(
  graph: Record<string, ConnectionEdge[]>,
  startTeamno: string,
  targetTeamno: string,
  maxDepth: number
): ConnectionEdge[] | null {
  if (startTeamno === targetTeamno) return [];

  const queue: Array<{ teamno: string; path: ConnectionEdge[] }> = [{
    teamno: startTeamno,
    path: [],
  }];
  const bestDepth = new Map<string, number>();
  bestDepth.set(startTeamno, 0);

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;

    if (current.path.length >= maxDepth) continue;

    const edges = graph[current.teamno] ?? [];
    for (const edge of edges) {
      const nextPath = [...current.path, edge];
      const nextDepth = nextPath.length;
      const nextTeam = edge.toTeamno;

      if (nextTeam === targetTeamno) {
        return nextPath;
      }

      const prevBest = bestDepth.get(nextTeam);
      if (prevBest !== undefined && prevBest <= nextDepth) continue;

      bestDepth.set(nextTeam, nextDepth);
      queue.push({ teamno: nextTeam, path: nextPath });
    }
  }

  return null;
}

async function computeInsights(team: TeamData, season: string): Promise<TeamInsights | null> {
  const grade = team.summary.grade;
  const gender = team.summary.gender;
  const divisionno = team.summary.divisionno;
  if (grade === null || gender === null || divisionno === null) {
    return null;
  }

  let divisions: DivisionsData;
  try {
    divisions = await loadJson<DivisionsData>(`data/${season}/${gender}/${grade}/divisions.json`);
  } catch {
    return null;
  }

  const divisionTierByNo = new Map<string, number>();
  for (const d of divisions.divisions) {
    const tier = Number(d.divisiontier ?? "");
    if (Number.isFinite(tier)) {
      divisionTierByNo.set(d.divisionno, tier);
    }
  }

  const divisionNos = divisions.divisions.map((d) => d.divisionno);
  const divisionResults = await Promise.allSettled(
    divisionNos.map((dno) => loadJson<DivisionRankingData>(`data/${season}/${gender}/${grade}/division-${dno}.json`))
  );

  const divisionDatasets = divisionResults
    .filter((r): r is PromiseFulfilledResult<DivisionRankingData> => r.status === "fulfilled")
    .map((r) => r.value);

  if (!divisionDatasets.length) {
    return null;
  }

  const divisionBaselineByNo = new Map<string, number>();
  for (const ds of divisionDatasets) {
    const values = ds.rankings.map((t) => t.power).filter((v) => Number.isFinite(v));
    if (values.length) {
      divisionBaselineByNo.set(ds.divisionno, median(values));
    }
  }

  const rankedWithDivision: RankedContext[] = divisionDatasets.flatMap((d) =>
    d.rankings.map((t) => ({
      team: t,
      divisionno: d.divisionno,
      divisionTier: divisionTierByNo.get(d.divisionno) ?? null,
      divisionBaseline: divisionBaselineByNo.get(d.divisionno) ?? null,
    }))
  );

  const rankedByTeamNo = new Map<string, RankedContext>();
  for (const rc of rankedWithDivision) {
    rankedByTeamNo.set(rc.team.teamno, rc);
  }

  const inDivision = divisionDatasets.find((d) => d.divisionno === divisionno);
  if (!inDivision || !inDivision.rankings.length) {
    return null;
  }


  const top15ByTier = new Set<string>();
  const bottom15ByTier = new Set<string>();
  const teamsByTier = new Map<number, RankingTeam[]>();
  for (const rc of rankedWithDivision) {
    if (rc.divisionTier === null) continue;
    const arr = teamsByTier.get(rc.divisionTier) ?? [];
    arr.push(rc.team);
    teamsByTier.set(rc.divisionTier, arr);
  }
  for (const teams of teamsByTier.values()) {
    const sorted = [...teams].sort((a, b) => b.power - a.power);
    const n = Math.max(1, Math.ceil(sorted.length * 0.15));
    for (const t of sorted.slice(0, n)) top15ByTier.add(t.teamno);
    for (const t of sorted.slice(-n)) bottom15ByTier.add(t.teamno);
  }

  const currentDivisionTier = divisionTierByNo.get(divisionno) ?? null;
  // Typical (median) Power per division level. Power is one scale across the grade, so a team can be compared
  // with the levels above and below it. Levels can skip numbers (4th grade has no Division 3).
  const tierBaselineByTier = new Map<number, number>();
  for (const [tier, teams] of teamsByTier.entries()) {
    const powers = teams.map((t) => t.power).filter((v) => Number.isFinite(v));
    if (powers.length) tierBaselineByTier.set(tier, median(powers));
  }

  // Level names as the league writes them ("1", or "1/2" where two divisions are combined).
  const levelName = new Map<number, string>();
  for (const d of divisions.divisions) {
    const tier = Number(d.divisiontier ?? "");
    const m = /^D(\d+(?:\/\d+)?)/.exec(d.tag ?? "");
    if (Number.isFinite(tier) && m && !levelName.has(tier)) levelName.set(tier, m[1]);
  }
  const nameOf = (tier: number) => levelName.get(tier) ?? String(tier);

  let divisionFit: DivisionFit | null = null;
  const levels = [...tierBaselineByTier.keys()].sort((a, b) => a - b);
  const levelIndex = currentDivisionTier === null ? -1 : levels.indexOf(currentDivisionTier);
  if (levelIndex >= 0 && levels.length > 1) {
    const power = team.summary.power;
    const own = tierBaselineByTier.get(levels[levelIndex])!;
    const higherTier = levelIndex > 0 ? levels[levelIndex - 1] : null;
    const lowerTier = levelIndex < levels.length - 1 ? levels[levelIndex + 1] : null;
    const higher = higherTier !== null ? tierBaselineByTier.get(higherTier)! : null;
    const lower = lowerTier !== null ? tierBaselineByTier.get(lowerTier)! : null;
    // Within 10% of the gap to a neighboring level's typical team counts as playing at that level.
    const nearHigher = higher !== null && power >= higher - 0.1 * Math.abs(higher - own);
    const nearLower = lower !== null && power <= lower + 0.1 * Math.abs(own - lower);

    if (nearHigher && higherTier !== null && higher !== null) {
      divisionFit = {
        verdict: `Playing like a Division ${nameOf(higherTier)} team`,
        targetDivisionTier: higherTier,
        targetBaseline: higher,
        explainer: `Results so far line up with a typical Division ${nameOf(higherTier)} team.`,
      };
    } else if (nearLower && lowerTier !== null && lower !== null) {
      divisionFit = {
        verdict: `Playing like a Division ${nameOf(lowerTier)} team`,
        targetDivisionTier: lowerTier,
        targetBaseline: lower,
        explainer: `Results so far line up more with a typical Division ${nameOf(lowerTier)} team.`,
      };
    } else {
      divisionFit = {
        verdict: `Right at home in Division ${nameOf(levels[levelIndex])}`,
        targetDivisionTier: levels[levelIndex],
        targetBaseline: own,
        explainer: `Results so far line up with a typical Division ${nameOf(levels[levelIndex])} team.`,
      };
    }
  }

  const overallTop25 = new Set<string>();
  {
    const sortedAll = [...rankedWithDivision].sort((a, b) => b.team.power - a.team.power);
    const n = Math.max(1, Math.ceil(sortedAll.length * 0.25));
    for (const rc of sortedAll.slice(0, n)) overallTop25.add(rc.team.teamno);
  }

  const divisionPfPerGame = inDivision.rankings
    .map((t) => {
      const gp = rankingGamesPlayed(t);
      return gp > 0 ? t.pf / gp : 0;
    })
    .filter((v) => Number.isFinite(v));

  const divisionPaPerGame = inDivision.rankings
    .map((t) => {
      const gp = rankingGamesPlayed(t);
      return gp > 0 ? t.pa / gp : 0;
    })
    .filter((v) => Number.isFinite(v));

  const teamGp = gamesPlayed(team);
  const teamPfPerGame = teamGp > 0 ? team.summary.pf / teamGp : 0;
  const teamPaPerGame = teamGp > 0 ? team.summary.pa / teamGp : 0;

  const divisionAvgPfPerGame = mean(divisionPfPerGame);
  const divisionAvgPaPerGame = mean(divisionPaPerGame);
  const offenseDelta = teamPfPerGame - divisionAvgPfPerGame;
  const defenseDelta = divisionAvgPaPerGame - teamPaPerGame;

  const finals = finalGames(team.past_games);
  let qualityWins = 0;
  let upsetLosses = 0;
  const gameOutcomeTags: Record<string, "Quality Win" | "Upset Loss"> = {};

  for (const g of finals) {
    const opponentTeamNo = g.game.opponent_teamno;
    if (!opponentTeamNo) continue;

    const opponent = rankedByTeamNo.get(opponentTeamNo);
    const opponentPower = opponent?.team.power ?? 1500;
    const powerGap = opponentPower - team.summary.power;

    // Division 1 is the strongest level, so a lower number means a stronger level.
    // Groups within one level (D6J, D6K) are the same level: early-season rating gaps between them are noise.
    const opponentTier = opponent?.divisionTier ?? null;
    const bothTiers = opponentTier !== null && currentDivisionTier !== null;
    const giantKiller = bothTiers && opponentTier < currentDivisionTier;
    const dropLoss = bothTiers && opponentTier > currentDivisionTier;

    // Top/bottom of a division level only matters against a level at least as strong (for wins) or
    // no stronger (for losses) than the team's own: beating the best Division 5 team is no feat for Division 3.
    const sameOrHigherLevel = opponentTier !== null && currentDivisionTier !== null && opponentTier <= currentDivisionTier;
    const sameOrLowerLevel = opponentTier !== null && currentDivisionTier !== null && opponentTier >= currentDivisionTier;
    const apex = sameOrHigherLevel && top15ByTier.has(opponentTeamNo);
    const floor = sameOrLowerLevel && bottom15ByTier.has(opponentTeamNo);

    // Only a clear rating gap counts: a few power points apart is a coin flip, not an upset.
    const outperformer = powerGap >= CLEAR_POWER_GAP;
    const stumble = powerGap <= -CLEAR_POWER_GAP;

    if (g.teamScore > g.oppScore && (giantKiller || apex || outperformer)) {
      qualityWins += 1;
      gameOutcomeTags[g.game.gameno] = "Quality Win";
    }

    const upsetLossCandidate = g.teamScore < g.oppScore && (dropLoss || floor || stumble);
    const closeLoss = g.teamScore < g.oppScore && g.oppScore - g.teamScore <= 5;
    const lostToTop25 = g.teamScore < g.oppScore && overallTop25.has(opponentTeamNo);

    if (upsetLossCandidate && !closeLoss && !lostToTop25) {
      upsetLosses += 1;
      gameOutcomeTags[g.game.gameno] = "Upset Loss";
    }
  }

  const margins = finals.map((g) => g.teamScore - g.oppScore);
  const seasonMarginAvg = mean(margins);
  const recent3 = [...finals].sort((a, b) => b.ts - a.ts).slice(0, 3);
  const last3MarginAvg = mean(recent3.map((g) => g.teamScore - g.oppScore));
  const trendDelta = last3MarginAvg - seasonMarginAvg;
  const volatility = stdDev(margins);

  const peerVolatilityResults = await Promise.allSettled(
    inDivision.rankings.map((t) => loadJson<TeamData>(`data/${season}/team-${t.teamno}.json`))
  );
  const peerVolatility = peerVolatilityResults
    .filter((r): r is PromiseFulfilledResult<TeamData> => r.status === "fulfilled")
    .map((r) => finalGames(r.value.past_games).map((g) => g.teamScore - g.oppScore))
    .filter((m) => m.length >= VOLATILITY_MIN_GAMES)
    .map(stdDev)
    .filter((v) => Number.isFinite(v));
  // Compare only against peers with enough games, and only once at least two of them qualify.
  const volatilityKnown = margins.length >= VOLATILITY_MIN_GAMES && peerVolatility.length >= 2;

  const powerValues = inDivision.rankings.map((t) => t.power).filter((v) => Number.isFinite(v));
  const volatilityValues = peerVolatility.length ? peerVolatility : [volatility];

  const divisionMedianPower = median(powerValues);
  const divisionMedianVolatility = median(volatilityValues);
  const powerMin = powerValues.length ? Math.min(...powerValues) : team.summary.power;
  const powerMax = powerValues.length ? Math.max(...powerValues) : team.summary.power;
  const volatilityMin = volatilityValues.length ? Math.min(...volatilityValues) : volatility;
  const volatilityMax = volatilityValues.length ? Math.max(...volatilityValues) : volatility;

  const highPower = team.summary.power >= divisionMedianPower;
  const q = volatilityKnown
    ? quadrant(highPower, volatility > divisionMedianVolatility)
    : {
        label: "Too early to tell",
        meaning: `needs ${VOLATILITY_MIN_GAMES}+ games to judge consistency; power so far is ${
          highPower ? "above" : "below"
        } the division middle`,
      };

  return {
    offenseDelta,
    defenseDelta,
    divisionAvgPfPerGame,
    divisionAvgPaPerGame,
    qualityWins,
    upsetLosses,
    gameOutcomeTags,
    seasonMarginAvg,
    last3MarginAvg,
    trendDelta,
    trendLabel: trendLabel(trendDelta),
    volatility,
    volatilityKnown,
    divisionMedianVolatility,
    divisionMedianPower,
    quadrantLabel: q.label,
    quadrantMeaning: q.meaning,
    powerMin,
    powerMax,
    volatilityMin,
    volatilityMax,
    divisionFit,
  };
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "games", label: "Games" },
  { id: "insights", label: "Insights" },
  { id: "compare", label: "Compare" },
  { id: "history", label: "History" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function TeamPage() {
  const params = useParams<{ season?: string; teamSlug?: string; teamno?: string }>();
  // New URLs: /2025-26/team/44192-parkway-red. Old URLs: /team/44192?season=2026 (redirected once resolved).
  const teamno = parseTeamSlug(params.teamSlug) ?? params.teamno ?? null;
  const location = useLocation();
  const navigate = useNavigate();
  const tab: TabId = (TABS.find((t) => `#${t.id}` === location.hash)?.id ?? "overview") as TabId;

  const [team, setTeam] = useState<TeamData | null>(null);
  const [seasonIndex, setSeasonIndex] = useState<IndexData | null>(null);
  const [activeSeason, setActiveSeason] = useState<string | null>(null);
  const [insights, setInsights] = useState<TeamInsights | null>(null);
  const [insightsReady, setInsightsReady] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [compareDivisionOptions, setCompareDivisionOptions] = useState<CompareDivisionOption[]>([]);
  const [selectedCompareDivisionTier, setSelectedCompareDivisionTier] = useState<string>("");
  const [compareTeams, setCompareTeams] = useState<CompareTeamOption[]>([]);
  const [selectedCompareTeam, setSelectedCompareTeam] = useState<string>("");
  const [compareTeamData, setCompareTeamData] = useState<TeamData | null>(null);
  const [connectionLoading, setConnectionLoading] = useState<boolean>(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionTeamOptions, setConnectionTeamOptions] = useState<ConnectionTeamOption[]>([]);
  const [selectedConnectionTeam, setSelectedConnectionTeam] = useState<string>("");
  const [connectionGraph, setConnectionGraph] = useState<Record<string, ConnectionEdge[]>>({});
  const [connectionTeamNameByNo, setConnectionTeamNameByNo] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const seasonFromQuery = useMemo(
    () => parseSeasonSlug(params.season) ?? new URLSearchParams(location.search).get("season"),
    [params.season, location.search]
  );

  // Back to the rankings view the visitor came from (passed as link state), or else to this team's division.
  const fromState = (location.state as { from?: string } | null)?.from;
  const backTo =
    fromState ??
    (team && activeSeason && team.summary.gender && team.summary.grade !== null
      ? rankingsPath(
          activeSeason,
          team.summary.gender,
          team.summary.grade,
          team.summary.divisionno ?? undefined,
          team.summary.divisionno ? [{ divisionno: team.summary.divisionno, tag: team.summary.division_tag }] : []
        )
      : "/");
  const seasonLabelText = findSeason(seasonIndex, activeSeason)?.label;
  const canonicalPath = team && activeSeason ? teamPath(activeSeason, team.teamno, team.team_name) : location.pathname;
  const seoTitle =
    team && team.team_name
      ? teamTitle(team.team_name, team.summary.grade, team.summary.gender, seasonLabelText ?? "")
      : teamno
      ? `Team ${teamno} | MWStats`
      : SEO_SITE_NAME;
  const seoDescription =
    team && team.summary.division_name
      ? `${team.team_name}: ${team.summary.wins}-${team.summary.losses}${team.summary.ties ? `-${team.summary.ties}` : ""} in ${team.summary.division_name}. Power, SoS, results, and upcoming games.`
      : "Team profile with power ranking, SoS, game results, and upcoming schedule.";
  const seoJsonLd = useMemo(
    () =>
      team
        ? [
            {
              "@context": "https://schema.org",
              "@type": "WebPage",
              name: seoTitle,
              description: seoDescription,
              url: `${SEO_SITE_URL}${canonicalPath}`,
            },
            {
              "@context": "https://schema.org",
              "@type": "SportsTeam",
              name: team.team_name,
              sport: "Basketball",
              url: `${SEO_SITE_URL}${canonicalPath}`,
              memberOf: {
                "@type": "SportsOrganization",
                name: "Metrowest Youth Basketball",
              },
            },
          ]
        : {
            "@context": "https://schema.org",
            "@type": "WebPage",
            name: seoTitle,
            description: seoDescription,
            url: `${SEO_SITE_URL}${canonicalPath}`,
          },
    [canonicalPath, seoDescription, seoTitle, team]
  );
  usePageSeo({
    title: seoTitle,
    description: seoDescription,
    canonicalPath,
    jsonLd: seoJsonLd,
    ready: Boolean(team && team.teamno === teamno),
  });

  useEffect(() => {
    if (!teamno) return;
    // A newer team (or season) replaces this load; drop its results so they can't overwrite the new team.
    let active = true;

    async function run() {
      try {
        setError(null);
        setCompareError(null);
        setInsights(null);
        setInsightsReady(false);
        setCompareDivisionOptions([]);
        setSelectedCompareDivisionTier("");
        setCompareTeams([]);
        setSelectedCompareTeam("");
        setCompareTeamData(null);
        setConnectionLoading(false);
        setConnectionError(null);
        setConnectionTeamOptions([]);
        setSelectedConnectionTeam("");
        setConnectionGraph({});
        setConnectionTeamNameByNo({});

        const index = await loadJson<IndexData>("data/index.json");
        if (!active) return;
        setSeasonIndex(index);
        const seasonCandidates = [
          seasonFromQuery,
          index.default.yrseason,
          ...index.seasons.map((s) => s.yrseason),
        ].filter((s, idx, arr): s is string => Boolean(s) && arr.indexOf(s) === idx);

        let payload: TeamData | null = null;
        let resolvedSeason: string | null = null;
        let lastErr: unknown = null;

        for (const season of seasonCandidates) {
          try {
            payload = await loadJson<TeamData>(`data/${season}/team-${teamno}.json`);
            resolvedSeason = season;
            break;
          } catch (err) {
            lastErr = err;
          }
        }

        if (!active) return;
        if (!payload || !resolvedSeason) {
          throw lastErr ?? new Error(`Team ${teamno} not found in available seasons`);
        }

        setActiveSeason(resolvedSeason);
        setTeam(payload);

        const computed = await computeInsights(payload, resolvedSeason);
        if (!active) return;
        setInsights(computed);
        setInsightsReady(true);
      } catch (err) {
        if (active) setError(String(err));
      }
    }

    void run();
    return () => {
      active = false;
    };
  }, [teamno, seasonFromQuery]);

  useEffect(() => {
    if (!team || !activeSeason) return;
    if (team.summary.grade === null || team.summary.gender === null) return;
    const currentTeam = team;

    let active = true;

    async function loadCompareDivisions() {
      try {
        const payload = await loadJson<DivisionsData>(
          `data/${activeSeason}/${currentTeam.summary.gender}/${currentTeam.summary.grade}/divisions.json`
        );
        if (!active) return;

        const grouped = new Map<number, Set<string>>();
        for (const division of payload.divisions) {
          const tier = topDivisionTier(division);
          if (tier === null) continue;
          const bucket = grouped.get(tier) ?? new Set<string>();
          bucket.add(division.divisionno);
          grouped.set(tier, bucket);
        }

        const options = [...grouped.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([tier, divisionNos]) => ({
            tier: String(tier),
            label: `Division ${tier}`,
            divisionNos: [...divisionNos].sort((a, b) => a.localeCompare(b)),
          }));

        setCompareDivisionOptions(options);

        const ownDivision = payload.divisions.find((d) => d.divisionno === currentTeam.summary.divisionno);
        const ownTier = ownDivision ? topDivisionTier(ownDivision) : null;
        const defaultTier = ownTier !== null ? String(ownTier) : (options[0]?.tier ?? "");

        setSelectedCompareDivisionTier((prev) => {
          const exists = options.some((d) => d.tier === prev);
          return exists ? prev : defaultTier;
        });
        setCompareError(null);
      } catch (err) {
        if (!active) return;
        setCompareDivisionOptions([]);
        setSelectedCompareDivisionTier("");
        setCompareTeams([]);
        setSelectedCompareTeam("");
        setCompareTeamData(null);
        setCompareError(String(err));
      }
    }

    void loadCompareDivisions();

    return () => {
      active = false;
    };
  }, [team?.teamno, team?.summary.grade, team?.summary.gender, activeSeason]);

  useEffect(() => {
    if (!team || !activeSeason || !selectedCompareDivisionTier) return;
    if (team.summary.grade === null || team.summary.gender === null) return;
    const currentTeam = team;
    const selectedOption = compareDivisionOptions.find((option) => option.tier === selectedCompareDivisionTier);
    if (!selectedOption) {
      setCompareTeams([]);
      setSelectedCompareTeam("");
      setCompareTeamData(null);
      return;
    }

    const selectedDivisionNos = selectedOption.divisionNos;

    let active = true;

    async function loadTeamsInDivision() {
      try {
        const divisionResults = await Promise.allSettled(
          selectedDivisionNos.map((divisionNo) =>
            loadJson<DivisionRankingData>(
              `data/${activeSeason}/${currentTeam.summary.gender}/${currentTeam.summary.grade}/division-${divisionNo}.json`
            )
          )
        );
        if (!active) return;

        type CompareCandidate = CompareTeamOption & { power: number };
        const merged = new Map<string, CompareCandidate>();

        for (const result of divisionResults) {
          if (result.status !== "fulfilled") continue;
          for (const teamRow of result.value.rankings) {
            if (teamRow.teamno === currentTeam.teamno) continue;
            const existing = merged.get(teamRow.teamno);
            const candidate: CompareCandidate = {
              teamno: teamRow.teamno,
              name: teamRow.name,
              rank: teamRow.rank,
              power: teamRow.power,
            };
            if (!existing || candidate.power > existing.power) {
              merged.set(teamRow.teamno, candidate);
            }
          }
        }

        const options = [...merged.values()]
          .sort((a, b) => b.power - a.power || a.rank - b.rank || a.name.localeCompare(b.name))
          .map(({ teamno, name, rank }) => ({ teamno, name, rank }));

        setCompareTeams(options);
        setSelectedCompareTeam((prev) => {
          const exists = options.some((o) => o.teamno === prev);
          return exists ? prev : (options[0]?.teamno ?? "");
        });

        if (!options.length) {
          setCompareTeamData(null);
        }

        setCompareError(null);
      } catch (err) {
        if (!active) return;
        setCompareTeams([]);
        setSelectedCompareTeam("");
        setCompareTeamData(null);
        setCompareError(String(err));
      }
    }

    void loadTeamsInDivision();

    return () => {
      active = false;
    };
  }, [
    selectedCompareDivisionTier,
    compareDivisionOptions,
    team?.teamno,
    team?.summary.grade,
    team?.summary.gender,
    activeSeason,
  ]);

  useEffect(() => {
    if (!activeSeason || !selectedCompareTeam) {
      setCompareTeamData(null);
      return;
    }

    let active = true;

    async function loadCompareTeam() {
      try {
        const payload = await loadJson<TeamData>(`data/${activeSeason}/team-${selectedCompareTeam}.json`);
        if (!active) return;
        setCompareTeamData(payload);
        setCompareError(null);
      } catch (err) {
        if (!active) return;
        setCompareTeamData(null);
        setCompareError(String(err));
      }
    }

    void loadCompareTeam();

    return () => {
      active = false;
    };
  }, [selectedCompareTeam, activeSeason]);

  // The connection finder downloads every team in the grade, so only load it once the Compare tab is opened.
  const [connectionRequested, setConnectionRequested] = useState(false);
  useEffect(() => {
    if (tab === "compare") setConnectionRequested(true);
  }, [tab]);
  useEffect(() => {
    setConnectionRequested(false);
  }, [teamno]);

  useEffect(() => {
    if (!team || !activeSeason || !connectionRequested) return;
    if (team.summary.grade === null || team.summary.gender === null) return;

    const currentTeam = team;
    let active = true;

    async function loadConnectionData() {
      try {
        setConnectionLoading(true);
        setConnectionError(null);

        const divisionsPath =
          "data/" + activeSeason + "/" + currentTeam.summary.gender + "/" + currentTeam.summary.grade + "/divisions.json";
        const payload = await loadJson<DivisionsData>(divisionsPath);
        if (!active) return;

        const divisionResults = await Promise.allSettled(
          payload.divisions.map((division) => {
            const divisionPath =
              "data/" +
              activeSeason +
              "/" +
              currentTeam.summary.gender +
              "/" +
              currentTeam.summary.grade +
              "/division-" +
              division.divisionno +
              ".json";
            return loadJson<DivisionRankingData>(divisionPath);
          })
        );
        if (!active) return;

        const teamNameByNo = new Map<string, string>();
        teamNameByNo.set(currentTeam.teamno, currentTeam.team_name);

        for (const result of divisionResults) {
          if (result.status !== "fulfilled") continue;
          for (const row of result.value.rankings) {
            if (!teamNameByNo.has(row.teamno)) {
              teamNameByNo.set(row.teamno, row.name);
            }
          }
        }

        const teamNos = [...teamNameByNo.keys()];
        const teamDataResults = await Promise.allSettled(
          teamNos.map((tno) => loadJson<TeamData>("data/" + activeSeason + "/team-" + tno + ".json"))
        );
        if (!active) return;

        const teamPayloads = teamDataResults
          .filter((r): r is PromiseFulfilledResult<TeamData> => r.status === "fulfilled")
          .map((r) => r.value);

        for (const tp of teamPayloads) {
          if (!teamNameByNo.has(tp.teamno)) {
            teamNameByNo.set(tp.teamno, tp.team_name);
          }
        }

        const allowed = new Set(teamNos);
        const graph = buildConnectionGraph(teamPayloads, allowed);

        const options = teamNos
          .filter((tno) => tno !== currentTeam.teamno)
          .map((tno) => ({ teamno: tno, name: teamNameByNo.get(tno) ?? tno }))
          .sort((a, b) => a.name.localeCompare(b.name));

        const nameRecord: Record<string, string> = {};
        for (const [tno, name] of teamNameByNo.entries()) {
          nameRecord[tno] = name;
        }

        setConnectionGraph(graph);
        setConnectionTeamNameByNo(nameRecord);
        setConnectionTeamOptions(options);
        setSelectedConnectionTeam((prev) => {
          const exists = options.some((o) => o.teamno === prev);
          return exists ? prev : (options[0]?.teamno ?? "");
        });
      } catch (err) {
        if (!active) return;
        setConnectionGraph({});
        setConnectionTeamNameByNo({});
        setConnectionTeamOptions([]);
        setSelectedConnectionTeam("");
        setConnectionError(String(err));
      } finally {
        if (active) setConnectionLoading(false);
      }
    }

    void loadConnectionData();

    return () => {
      active = false;
    };
  }, [team?.teamno, team?.summary.grade, team?.summary.gender, activeSeason, connectionRequested]);

  const connectionPath = useMemo(() => {
    if (!team || !selectedConnectionTeam) return null;
    return findConnectionPath(connectionGraph, team.teamno, selectedConnectionTeam, 7);
  }, [connectionGraph, selectedConnectionTeam, team?.teamno]);
  if (error) return <p className="error">{error}</p>;
  // Right after a link to another team, the previous team is still loaded: wait instead of "correcting" the URL back to it.
  if (!team || !activeSeason || team.teamno !== teamno) return <p>Loading team...</p>;

  // Old /team/:teamno URLs and slugs that don't match the team's name: move to the canonical URL.
  const canonical = teamPath(activeSeason, team.teamno, team.team_name);
  if (location.pathname !== canonical) {
    return <Navigate to={`${canonical}${location.hash}`} replace state={location.state} />;
  }

  const gp = gamesPlayed(team);
  const upcoming = upcomingGames(team.future_games);

  const teamX = insights
    ? (() => {
        const med = insights.divisionMedianPower;
        const value = team.summary.power;
        if (value >= med) {
          const denom = Math.max(0.0001, insights.powerMax - med);
          return clampPercent(50 + (50 * (value - med)) / denom);
        }
        const denom = Math.max(0.0001, med - insights.powerMin);
        return clampPercent(50 - (50 * (med - value)) / denom);
      })()
    : 50;

  const teamY = insights
    ? (() => {
        const med = insights.divisionMedianVolatility;
        const value = insights.volatility;
        if (value <= med) {
          const denom = Math.max(0.0001, med - insights.volatilityMin);
          return clampPercent(50 - (50 * (med - value)) / denom);
        }
        const denom = Math.max(0.0001, insights.volatilityMax - med);
        return clampPercent(50 + (50 * (value - med)) / denom);
      })()
    : 50;

  const quadrantStyle =
    insights !== null
      ? ({
          ["--team-x" as string]: `${teamX}%`,
          ["--team-y" as string]: `${teamY}%`,
        } as CSSProperties)
      : undefined;

  const comparisonRows = compareTeamData ? buildComparisonRows(team, compareTeamData) : [];

  const selectedConnectionTeamName = selectedConnectionTeam
    ? (connectionTeamNameByNo[selectedConnectionTeam] ?? selectedConnectionTeam)
    : "";
  const southboroughContext = `${team.team_name} ${team.town ?? ""} ${team.summary.division_name ?? ""}`;
  const isSouthboroughTeam = /southboro(?:ugh)?/i.test(southboroughContext);

  const renderTeamNameLink = (targetTeamNo: string | null | undefined, label: string | null | undefined): ReactNode => {
    const cleanLabel = (label ?? "").trim();
    if (!cleanLabel) return "TBD";
    if (!targetTeamNo) return <TeamName name={cleanLabel} />;
    return (
      <Link className="team-link" to={teamPath(activeSeason, targetTeamNo, cleanLabel)}>
        <TeamName name={cleanLabel} />
      </Link>
    );
  };

  const seasonEntry = findSeason(seasonIndex, activeSeason);
  const playoffResults = team.playoffs ?? [];

  return (
    <div className={`stack ${isSouthboroughTeam ? "southborough-theme" : ""}`}>
      <p>
        <Link to={backTo} className="home-link">
          ← Back to{" "}
          {fromState
            ? "rankings"
            : `${gradeLabel(team.summary.grade)} ${genderLabel(team.summary.gender)} ${team.summary.division_tag ?? ""} standings`}
        </Link>
      </p>

      <section className="panel team-head">
        <div className="team-head-row">
          {isSouthboroughTeam ? (
            <img
              src="https://southboroughbasketball.teamsnapsites.com/wp-content/uploads/sites/590/2023/10/Main-Logo.png"
              alt=""
              className="southborough-logo"
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          ) : null}
          <div>
            <h2>
              <TeamName name={team.team_name} />
            </h2>
            <p className="meta compact">
              {gradeLabel(team.summary.grade)} Grade {genderLabel(team.summary.gender)}
              {team.summary.division_tag ? ` · Division ${divisionTier(team.summary.division_tag)} (${team.summary.division_tag})` : ""}
              {seasonLabelText ? ` · ${seasonLabelText}` : ""}
              {team.town && team.town_slug ? (
                <>
                  {" · "}
                  <Link to={townPath(team.town_slug)}>{officialTownName(team.town)}</Link>
                </>
              ) : null}
            </p>
            <p className="meta compact">
              {gp ? (
                <>
                  Record {team.summary.wins}-{team.summary.losses}
                  {team.summary.ties ? `-${team.summary.ties}` : ""}
                  {team.summary.rank ? ` · #${team.summary.rank} in division` : ""}
                </>
              ) : (
                "No games played yet"
              )}
              {upcoming.length ? ` · ${upcoming.length} ${upcoming.length === 1 ? "game" : "games"} left` : ""}
            </p>
          </div>
        </div>
        {seasonEntry?.is_current ? <StarButton season={activeSeason} teamno={team.teamno} name={team.team_name} level={team.summary} /> : null}
      </section>

      <nav className="tabs" aria-label="Team sections">
        {TABS.map((t) => (
          <button
            type="button"
            key={t.id}
            className={`tab ${tab === t.id ? "tab-active" : ""}`}
            aria-current={tab === t.id ? "page" : undefined}
            onClick={() => {
              if (t.id !== tab) track("team_tab", { ...teamParams(team.teamno, team.team_name, team.summary), tab: t.id });
              navigate({ hash: t.id === "overview" ? "" : t.id }, { replace: true, state: location.state });
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "overview" ? (
        <>
          {upcoming.length && seasonEntry?.status !== "final" ? (
            <section className="panel">
              <h3>Next game</h3>
              <NextGame game={upcoming[0]} season={activeSeason} />
              {upcoming.length > 1 ? (
                <>
                  <h4 className="day-heading">Coming up</h4>
                  <GameRows games={upcoming.slice(1, 4)} season={activeSeason} />
                </>
              ) : null}
              <p className="meta compact">
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    track("full_schedule_click", teamParams(team.teamno, team.team_name, team.summary));
                    navigate({ hash: "games" }, { replace: true, state: location.state });
                  }}
                >
                  Full schedule →
                </button>
              </p>
            </section>
          ) : null}

          {team.past_games.length ? (
            <section className="panel">
              <h3>{seasonEntry?.status === "final" ? "Results" : "Recent results"}</h3>
              <GameRows
                games={
                  seasonEntry?.status === "final"
                    ? [...team.past_games].sort((a, b) => `${a.date}`.localeCompare(`${b.date}`))
                    : [...team.past_games].sort((a, b) => `${b.date}`.localeCompare(`${a.date}`)).slice(0, 3)
                }
                season={activeSeason}
                results
              />
            </section>
          ) : null}

          {gp ? (
          <StatGrid
            stats={[
              ["Rank", String(team.summary.rank ?? "-")],
              ["W-L", `${team.summary.wins}-${team.summary.losses}${team.summary.ties ? `-${team.summary.ties}` : ""}`],
              ["SoS", team.summary.sos.toFixed(1)],
              ["Power", team.summary.power.toFixed(1)],
              ["MW Rating", team.summary.mw_rating === null || team.summary.mw_rating === undefined ? "-" : team.summary.mw_rating.toFixed(1)],
              ["MW Points", team.summary.mw_points === null || team.summary.mw_points === undefined ? "-" : String(team.summary.mw_points)],
              ["PF/G", avg(team.summary.pf, gp)],
              ["PA/G", avg(team.summary.pa, gp)],
              ["Diff", String(team.summary.diff)],
            ]}
          />
          ) : (
            <section className="panel">
              <p className="meta">
                Rankings and stats fill in once games are played
                {upcoming[0]?.date ? ` (first game ${shortDay(upcoming[0].date)})` : ""}.
              </p>
            </section>
          )}

          {seasonEntry?.is_current ? (
            <CalendarCard season={activeSeason} teamno={team.teamno} final={seasonEntry.status === "final"} />
          ) : null}

          {playoffResults.length ? (
            <section className="panel">
              <h3>Playoffs</h3>
              <ul className="plain-list">
                {playoffResults.map((r) => (
                  <li key={r.groupno}>
                    <strong>{r.result}</strong>, {r.group_name}
                    {r.seed ? <span className="metric-note"> (seed {r.seed})</span> : null}
                  </li>
                ))}
              </ul>
              {team.summary.gender && team.summary.grade !== null ? (
                <p className="meta compact">
                  <Link to={playoffsPath(activeSeason, team.summary.gender, team.summary.grade)}>See the brackets</Link>
                </p>
              ) : null}
            </section>
          ) : null}

          {insights?.divisionFit && gp >= 3 ? (
            <section className="panel">
              <h3>Division Fit</h3>
              <p className="meta compact"><strong>{insights.divisionFit.verdict}</strong></p>
              <p className="meta">
                {insights.divisionFit.explainer}
              </p>
            </section>
          ) : null}
        </>
      ) : null}

      {tab === "games" ? (
        <>
          <section className="panel">
            <h3>Past Games</h3>
            <div className="table-wrap">
              <table className="games">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Opponent</th>
                    <th>Team</th>
                    <th>Opp</th>
                    <th>W/L</th>
                    <th>Tag</th>
                    <th>Location</th>
                  </tr>
                </thead>
                <tbody>
                  {team.past_games.map((g) => {
                    const scores = teamAndOpponentScores(g);
                    const tag = insights?.gameOutcomeTags[g.gameno];
                    return (
                      <tr key={g.gameno}>
                        <td>{g.date ?? "TBD"}</td>
                        <td>{renderTeamNameLink(g.opponent_teamno, g.opponent_name)}</td>
                        <td>{scores.team ?? "-"}</td>
                        <td>{scores.opp ?? "-"}</td>
                        <td>
                          {outcome(scores.team, scores.opp)}
                          {g.forfeit ? <span className="meta"> (forfeit)</span> : null}
                        </td>
                        <td>
                          {tag ? (
                            <span className={`game-tag ${tag === "Quality Win" ? "game-tag-win" : "game-tag-loss"}`}>
                              {tag}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td>{g.venue ? <Link to={gymPath(g.venue)}>{g.location ?? "Gym"}</Link> : (g.location ?? "TBD")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h3>{seasonEntry?.status === "final" ? "Unplayed Games" : "Upcoming Games"}</h3>
            <div className="table-wrap">
              <table className="games">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Opponent</th>
                    <th>Home/Away</th>
                    <th>Location</th>
                  </tr>
                </thead>
                <tbody>
                  {team.future_games.map((g) => (
                    <tr key={g.gameno}>
                      <td>{g.date ?? "TBD"}</td>
                      <td>{g.starttime ?? "TBD"}</td>
                      <td>{renderTeamNameLink(g.opponent_teamno, g.opponent_name)}</td>
                      <td>{g.is_home === null ? "TBD" : g.is_home ? "Home" : "Away"}</td>
                      <td>{g.venue ? <Link to={gymPath(g.venue)}>{g.location ?? "Gym"}</Link> : (g.location ?? "TBD")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}

      {tab === "insights" ? (
        <>
          {insights ? (
            <section className="panel">
              <h3>Coach Insights</h3>
              <p className="meta compact">
                Quality win rules: beating a team from a stronger division level, top-15% opponent in their division tier, or beating an opponent rated at least {CLEAR_POWER_GAP} power points higher. Upset loss rules: losing to a team from a weaker division level, bottom-15% opponent in their division tier, or losing to an opponent rated at least {CLEAR_POWER_GAP} power points lower. Upset-loss tags are skipped for losses by 5 or fewer points and for losses to top-25% opponents overall.
              </p>
              <div className="summary-grid">
                <div>
                  Offense vs peers: {signed(insights.offenseDelta)} pts/g
                  <span className="metric-note"> (avg {insights.divisionAvgPfPerGame.toFixed(1)})</span>
                </div>
                <div>
                  Defense vs peers: {signed(insights.defenseDelta)} pts/g
                  <span className="metric-note"> (avg {insights.divisionAvgPaPerGame.toFixed(1)})</span>
                </div>
                <div>
                  Quality wins: {insights.qualityWins}
                  <span className="metric-note"> (weighted criteria)</span>
                </div>
                <div>
                  Upset losses: {insights.upsetLosses}
                  <span className="metric-note"> (weighted criteria)</span>
                </div>
                <div>
                  Last-3 trend: {insights.trendLabel}
                  <span className="metric-note"> ({signed(insights.trendDelta)} margin vs season avg)</span>
                </div>
                <div>
                  Volatility:{" "}
                  {insights.volatilityKnown ? (
                    <>
                      {insights.volatility.toFixed(1)}
                      <span className="metric-note"> (division median {insights.divisionMedianVolatility.toFixed(1)})</span>
                    </>
                  ) : (
                    <span className="metric-note">not enough games yet</span>
                  )}
                </div>
                <div>
                  Quadrant: {insights.quadrantLabel}
                  <span className="metric-note"> ({insights.quadrantMeaning})</span>
                </div>
                <div>
                  Last 3 margin: {signed(insights.last3MarginAvg)}
                  <span className="metric-note"> | Season margin: {signed(insights.seasonMarginAvg)}</span>
                </div>
              </div>

              <div className="quadrant-block">
                <h4>Quadrant Map</h4>
                <p className="meta compact">Right = higher power. Top = lower volatility (more predictable).</p>
                {!insights.volatilityKnown ? (
                  <p className="meta compact">
                    The map fills in once teams have played {VOLATILITY_MIN_GAMES} games. Before that, no team has a
                    track record of steady or swingy results.
                  </p>
                ) : (
                <div className="quadrant-map" style={quadrantStyle}>
                  <div className="quad-cell quad-floor">
                    <strong>Floor-Raiser</strong>
                    <span>Lower power, lower volatility</span>
                  </div>
                  <div className="quad-cell quad-contender">
                    <strong>Contender</strong>
                    <span>Higher power, lower volatility</span>
                  </div>
                  <div className="quad-cell quad-underdog">
                    <strong>Underdog</strong>
                    <span>Lower power, higher volatility</span>
                  </div>
                  <div className="quad-cell quad-wildcard">
                    <strong>Wildcard</strong>
                    <span>Higher power, higher volatility</span>
                  </div>
                  <div className="team-marker" title={`${team.team_name}: ${insights.quadrantLabel}`} />
                </div>
                )}
              </div>
            </section>
          ) : null}
          {!insights ? (
            <p className="meta">{insightsReady ? "Not enough division data for insights on this team." : "Loading insights…"}</p>
          ) : null}
        </>
      ) : null}

      {tab === "compare" ? (
        <>
          <section className="panel">
            <h3>Compare With Another Team</h3>
            <p className="meta compact">
              Compare against teams in the same season, grade, and gender only.
            </p>

            <div className="compare-controls">
              <label>
                Division
                <select
                  value={selectedCompareDivisionTier}
                  onChange={(e) => setSelectedCompareDivisionTier(e.target.value)}
                  disabled={!compareDivisionOptions.length}
                >
                  {compareDivisionOptions.map((d) => (
                    <option key={d.tier} value={d.tier}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Team
                <select
                  value={selectedCompareTeam}
                  onChange={(e) => {
                    track("compare_select", { ...teamParams(team.teamno, team.team_name, team.summary), to_team_id: e.target.value });
                    setSelectedCompareTeam(e.target.value);
                  }}
                  disabled={!compareTeams.length}
                >
                  {compareTeams.map((t) => (
                    <option key={t.teamno} value={t.teamno}>
                      #{t.rank} {t.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {compareError ? <p className="error">{compareError}</p> : null}

            {compareTeamData ? (
              <div className="table-wrap">
                <table className="games compare-table">
                  <thead>
                    <tr>
                      <th>Metric</th>
                      <th>{renderTeamNameLink(team.teamno, team.team_name)}</th>
                      <th>{renderTeamNameLink(compareTeamData.teamno, compareTeamData.team_name)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisonRows.map((row) => {
                      const leftClass =
                        row.winner === "left" ? "compare-win" : row.winner === "right" ? "compare-lose" : "";
                      const rightClass =
                        row.winner === "right" ? "compare-win" : row.winner === "left" ? "compare-lose" : "";

                      return (
                        <tr key={row.metric}>
                          <td>{row.metric}</td>
                          <td className={leftClass}>{row.leftDisplay}</td>
                          <td className={rightClass}>{row.rightDisplay}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="meta compact">Choose a division and team to compare.</p>
            )}
          </section>

          <section className="panel">
            <h3>Team Connection Finder</h3>
            <p className="meta compact">
              Select another team in the same grade and gender to find the shortest schedule connection (up to 7 games).
            </p>

            <div className="compare-controls">
              <label>
                Team
                <select
                  value={selectedConnectionTeam}
                  onChange={(e) => {
                    track("connection_select", { ...teamParams(team.teamno, team.team_name, team.summary), to_team_id: e.target.value });
                    setSelectedConnectionTeam(e.target.value);
                  }}
                  disabled={connectionLoading || !connectionTeamOptions.length}
                >
                  {connectionTeamOptions.map((opt) => (
                    <option key={opt.teamno} value={opt.teamno}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {connectionLoading ? <p className="meta compact">Loading teams and schedules...</p> : null}
            {connectionError ? <p className="error">{connectionError}</p> : null}

            {!connectionLoading && !connectionError && selectedConnectionTeam ? (
              connectionPath ? (
                connectionPath.length > 0 ? (
                  <>
                    <p className="meta compact">
                      Connection found from <strong>{renderTeamNameLink(team.teamno, team.team_name)}</strong> to <strong>{renderTeamNameLink(selectedConnectionTeam, selectedConnectionTeamName)}</strong> in {connectionPath.length} game
                      {connectionPath.length === 1 ? "" : "s"}.
                    </p>
                    <div className="table-wrap">
                      <table className="games">
                        <thead>
                          <tr>
                            <th>Step</th>
                            <th>Date</th>
                            <th>Matchup</th>
                            <th>Score</th>
                            <th>Status</th>
                            <th>Division</th>
                            <th>Location</th>
                          </tr>
                        </thead>
                        <tbody>
                          {connectionPath.map((step, idx) => {
                            const fromName = connectionTeamNameByNo[step.fromTeamno] ?? step.fromTeamno;
                            const toName = connectionTeamNameByNo[step.toTeamno] ?? step.game.opponent_name ?? step.toTeamno;
                            const scores = teamAndOpponentScores(step.game);
                            const hasScore = scores.team !== null && scores.opp !== null;
                            const scoreLabel = hasScore ? String(scores.team) + "-" + String(scores.opp) : "-";
                            const statusLabel = hasScore ? "Final" : "Scheduled";

                            return (
                              <tr key={step.fromTeamno + "-" + step.toTeamno + "-" + step.game.gameno + "-" + String(idx)}>
                                <td>{idx + 1}</td>
                                <td>{step.game.date ?? "TBD"}</td>
                                <td>{renderTeamNameLink(step.fromTeamno, fromName)} vs {renderTeamNameLink(step.toTeamno, toName)}</td>
                                <td>{scoreLabel}</td>
                                <td>{statusLabel}</td>
                                <td>{step.game.division_name ?? "-"}</td>
                                <td>{step.game.location ?? "TBD"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <p className="meta compact">Selected team is the same team.</p>
                )
              ) : (
                <p className="meta compact">No connection found within 7 games.</p>
              )
            ) : null}
          </section>
        </>
      ) : null}

      {tab === "history" ? (
        <section className="panel">
          <h3>Program History</h3>
          {team.town_slug && team.class_of && team.summary.gender ? (
            <ProgramHistory
              townSlug={team.town_slug}
              townName={team.town ?? team.town_slug}
              gender={team.summary.gender}
              classOf={team.class_of}
              currentTeamno={team.teamno}
            />
          ) : (
            <p className="meta">This team's town isn't known, so its history can't be traced.</p>
          )}
        </section>
      ) : null}
    </div>
  );
}

function CalendarCard({ season, teamno, final }: { season: string; teamno: string; final: boolean }) {
  const path = calendarUrl(season, teamno);
  const webcal = `webcal://${window.location.host}${path}`;
  return (
    <section className="panel">
      <h3>Add the schedule to your calendar</h3>
      <p className="meta compact">
        {final
          ? "This season is complete, but you can still add its games and scores to your calendar."
          : "Subscribe once and games, times, gyms and scores stay up to date on your phone, including reschedules."}
      </p>
      <div className="link-row">
        <a className="chip" href={webcal}>
          Apple / Outlook
        </a>
        <a
          className="chip"
          href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`}
          target="_blank"
          rel="noreferrer"
        >
          Google Calendar
        </a>
        <a className="chip" href={path} download={`team-${teamno}.ics`}>
          Download .ics
        </a>
      </div>
    </section>
  );
}
