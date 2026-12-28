import { useEffect, useState } from "react";
import { teamParams, track } from "../analytics";
import { useFavorites } from "../favorites";
import type { TeamData } from "../types";
import { finishSavePrompt, recordTeamVisit } from "../visits";
import { CalendarLinks } from "./CalendarLinks";
import { StarButton } from "./StarButton";
import { TeamName } from "./TeamName";

/** From someone's second visit to a team page: offer to star the team or subscribe to its calendar. */
export function SavePrompt({ season, team }: { season: string; team: TeamData }) {
  const { isFavorite } = useFavorites();
  const [show, setShow] = useState(false);
  const saved = isFavorite(team.teamno);

  useEffect(() => {
    const returning = recordTeamVisit(team.teamno);
    if (!returning || saved) return;
    setShow(true);
    track("save_prompt_show", { ...teamParams(team.teamno, team.team_name, team.summary), season });
    // Once per page view; starring the team later only hides the prompt.
  }, [team.teamno]);

  if (!show || saved) return null;
  return (
    <section className="panel save-prompt" aria-label="Save this team">
      <button
        type="button"
        className="save-prompt-close"
        aria-label="Dismiss"
        onClick={() => {
          track("save_prompt_dismiss", { ...teamParams(team.teamno, team.team_name, team.summary), season });
          finishSavePrompt(team.teamno);
          setShow(false);
        }}
      >
        ×
      </button>
      <p>
        <strong>
          Following <TeamName name={team.team_name} tag={false} />?
        </strong>{" "}
        Star the team to see its next game on the home page, or add its schedule to your calendar.
      </p>
      <div className="link-row">
        <StarButton season={season} teamno={team.teamno} name={team.team_name} level={team.summary} source="prompt" />
        <CalendarLinks season={season} team={team} source="prompt" />
      </div>
    </section>
  );
}
