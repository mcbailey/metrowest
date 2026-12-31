import { TOOLS_DESCRIPTION, TOOLS_TITLE } from "../seoText";
import { usePageSeo } from "../seo";

const HOOPSCHEMES = "https://hoopschemes.com";

/** Real plays and screens from HoopSchemes, in public/hoopschemes. */
const PLAYS = [
  { file: "backdoor-cut", name: "Backdoor cut" },
  { file: "red-stack-inbounds", name: "Stack inbounds" },
];
const SCREENS = [
  { file: "playbook", width: 600, height: 1200, alt: "A team's playbook on a phone, with plays grouped by type", caption: "One link opens the whole playbook" },
  { file: "viewer-3d", width: 600, height: 1200, alt: "A pick and roll in 3D on a phone, seen from over the ball handler's shoulder", caption: "Follow any player in 3D (experimental)" },
  { file: "library", width: 600, height: 1200, alt: "The library of ready-made plays and drills on a phone", caption: "Start from a ready-made play" },
  { file: "print", width: 927, height: 1200, alt: "A printed page with four numbered diagrams of one play", caption: "Print the playbook for your players" },
];

/** Free tools for coaches. Keep the wording in step with toolsBody in scripts/postbuild-seo.mjs. */
export function ToolsPage() {
  usePageSeo({ title: TOOLS_TITLE, description: TOOLS_DESCRIPTION, canonicalPath: "/tools" });

  return (
    <div className="stack">
      <section className="panel tool">
        <div className="tool-head">
          <h1>For coaches</h1>
          <p>HoopSchemes was made for youth coaches, as a free alternative to paid play-drawing apps.</p>
        </div>
        <a className="tool-picture" href={HOOPSCHEMES} target="_blank" rel="noreferrer" data-track="tool_open" data-track-tool="hoopschemes" data-track-source="play">
          <PlayPicture file="fist-pick-and-roll" name="Pick and roll" />
        </a>
        <a className="tool-button" href={HOOPSCHEMES} target="_blank" rel="noreferrer" data-track="tool_open" data-track-tool="hoopschemes" data-track-source="button">
          Try it, no signup needed
        </a>
        <div className="tool-more">
          <p>Draw plays in seconds, watch them move, and send your team one link. It works on your phone.</p>
          <ul>
            <li>Draw plays and drills on a half or full court</li>
            <li>Start from a library of ready-made plays, inbounds sets, defenses and drills</li>
            <li>Sign in with Google only when you want to save or share</li>
            <li>Players and parents just open the link, with no account needed</li>
            <li>Save a play as an animated GIF, or print the whole playbook</li>
          </ul>
        </div>
      </section>

      <section className="panel">
        <h2>More plays that move</h2>
        <div className="tool-plays">
          {PLAYS.map(({ file, name }) => (
            <figure key={file}>
              <PlayPicture file={file} name={name} lazy />
              <figcaption>{name}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>A look inside</h2>
        <figure className="tool-editor">
          <img src="/hoopschemes/editor.jpg" alt="The play editor, with players on a court, drawing tools and the steps of the play" width={1400} height={942} loading="lazy" />
          <figcaption>Drag players and draw cuts, passes and screens</figcaption>
        </figure>
        <div className="tool-screens">
          {SCREENS.map(({ file, width, height, alt, caption }) => (
            <figure key={file}>
              <img src={`/hoopschemes/${file}.jpg`} alt={alt} width={width} height={height} loading="lazy" />
              <figcaption>{caption}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="panel glossary-grid">
        <article className="glossary-item">
          <h3>Entirely free</h3>
          <p>No ads, no paid version and no trial.</p>
        </article>
        <article className="glossary-item">
          <h3>Your data stays yours</h3>
          <p>
            We don't sell it, share it or use it for anything else. Coaches sign in with Google only to save plays, and
            your name and email are used only for that sign-in.{" "}
            <a href={`${HOOPSCHEMES}/privacy`} target="_blank" rel="noreferrer">Privacy</a>
          </p>
        </article>
        <article className="glossary-item">
          <h3>Delete any time</h3>
          <p>Coaches can delete a play, a playbook, or their whole account and everything in it, whenever they like.</p>
        </article>
      </section>
    </div>
  );
}

/** A moving play, or a still one for people who have motion turned off. */
function PlayPicture({ file, name, lazy }: { file: string; name: string; lazy?: boolean }) {
  return (
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={`/hoopschemes/${file}-still.jpg`} />
      <img src={`/hoopschemes/${file}.gif`} alt={`${name}, animated on a half court`} width={480} height={566} loading={lazy ? "lazy" : undefined} />
    </picture>
  );
}
