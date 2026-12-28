import { teamParams, track, type TeamGrade } from "../analytics";
import { useFavorites } from "../favorites";

/** Adds or removes a team from "My teams". */
export function StarButton({
  season,
  teamno,
  name,
  level,
  source = "header",
}: {
  season: string;
  teamno: string;
  name: string;
  level?: TeamGrade;
  /** Which part of the page the button is in, for analytics. */
  source?: "header" | "prompt";
}) {
  const { isFavorite, toggle } = useFavorites();
  const on = isFavorite(teamno);
  return (
    <button
      type="button"
      className={`star-btn ${on ? "star-on" : ""}`}
      aria-pressed={on}
      onClick={() => {
        track(on ? "favorite_remove" : "favorite_add", { ...teamParams(teamno, name, level), season, source });
        toggle({ season, teamno, name });
      }}
    >
      {on ? "★ In My teams" : "☆ Add to My teams"}
    </button>
  );
}
