import { TOOLS_DESCRIPTION, TOOLS_TITLE } from "../seoText";
import { usePageSeo } from "../seo";

const HOOPSCHEMES = "https://hoopschemes.com";

/** Free tools for coaches. Keep the wording in step with toolsBody in scripts/postbuild-seo.mjs. */
export function ToolsPage() {
  usePageSeo({ title: TOOLS_TITLE, description: TOOLS_DESCRIPTION, canonicalPath: "/tools" });

  return (
    <div className="stack">
      <section className="panel">
        <h1>Tools for coaches</h1>
        <p className="meta">Free extras to go with the rankings and schedules.</p>
      </section>

      <section className="panel tool">
        <a className="tool-picture" href={HOOPSCHEMES} target="_blank" rel="noreferrer" data-track="tool_open" data-track-tool="hoopschemes" tabIndex={-1} aria-hidden="true">
          <img src="/hoopschemes.jpg" alt="" width={1000} height={525} />
        </a>
        <div>
          <h2>HoopSchemes</h2>
          <p>Draw plays in seconds, watch them move, and send your team one link. It works on your phone.</p>
          <ul>
            <li>Draw plays and drills on a half or full court</li>
            <li>Start from a library of ready-made plays, inbounds sets, defenses and drills</li>
            <li>Players and parents just open the link, with no account needed</li>
            <li>Save any play as an animated GIF or a PDF to print</li>
          </ul>
          <a className="tool-button" href={HOOPSCHEMES} target="_blank" rel="noreferrer" data-track="tool_open" data-track-tool="hoopschemes">Open HoopSchemes</a>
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
