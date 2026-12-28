import { teamParams, track } from "../analytics";
import { calendarUrl } from "../paths";
import type { TeamData } from "../types";
import { finishSavePrompt } from "../visits";

/** Links that subscribe to a team's calendar. `source` says which part of the page they are in, for analytics. */
export function CalendarLinks({ season, team, source }: { season: string; team: TeamData; source: "card" | "prompt" }) {
  const path = calendarUrl(season, team.teamno);
  const webcal = `webcal://${window.location.host}${path}`;
  const params = { ...teamParams(team.teamno, team.team_name, team.summary), season, source };
  const subscribed = (method: string) => {
    track("calendar_subscribe", { ...params, method });
    finishSavePrompt(team.teamno);
  };
  return (
    <>
      <a className="chip" href={webcal} rel="nofollow" onClick={() => subscribed("apple_outlook")}>
        Apple / Outlook
      </a>
      <a
        className="chip"
        href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`}
        target="_blank"
        rel="noreferrer nofollow"
        onClick={() => subscribed("google")}
      >
        Google Calendar
      </a>
      {source === "card" ? (
        <a
          className="chip"
          href={path}
          rel="nofollow"
          download={`team-${team.teamno}.ics`}
          onClick={() => track("calendar_download", params)}
        >
          Download .ics
        </a>
      ) : null}
    </>
  );
}
