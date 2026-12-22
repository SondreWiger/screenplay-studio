import Link from 'next/link';

export const metadata = {
  title: 'Open-Source Kill Switch | Screenplay Studio',
  description: 'What happens to Screenplay Studio if the project can no longer be maintained: releasing the code, self-hosting and your data.',
};

export default function OpensourceKillswitchPage() {
  return (
    <div>
      <div className="max-w-4xl">
        <div className="mb-10">
          <p className="text-xs font-medium text-red-400 uppercase tracking-[0.04em] mb-3">Project Continuity</p>
          <h1 className="text-3xl font-bold text-white tracking-tight">Open-Source Kill Switch</h1>
          <p className="text-sm text-surface-500 mt-2">Effective: June 24, 2026. Last updated: December 22, 2026</p>
        </div>

        {/* Table of Contents */}
        <nav className="mb-12 rounded-lg bg-surface-900/50 border border-surface-800/60 p-6">
          <h2 className="text-sm font-semibold text-surface-300 uppercase tracking-[0.04em] mb-4">Table of Contents</h2>
          <ol className="list-decimal list-inside space-y-1.5 text-surface-400 text-[13px] columns-1 sm:columns-2 gap-8">
            <li><a href="#what" className="hover:text-red-400 transition-colors">What the kill switch is</a></li>
            <li><a href="#why" className="hover:text-red-400 transition-colors">Why It Exists</a></li>
            <li><a href="#trigger" className="hover:text-red-400 transition-colors">When it is used</a></li>
            <li><a href="#code-release" className="hover:text-red-400 transition-colors">Codebase Release</a></li>
            <li><a href="#self-hosting" className="hover:text-red-400 transition-colors">Self-Hosting</a></li>
            <li><a href="#data" className="hover:text-red-400 transition-colors">What Happens to Your Data</a></li>
            <li><a href="#continuity" className="hover:text-red-400 transition-colors">Community Continuity</a></li>
            <li><a href="#contact" className="hover:text-red-400 transition-colors">Contact</a></li>
          </ol>
        </nav>

        <article className="prose prose-invert max-w-none prose-headings:text-white prose-headings:font-semibold prose-headings:tracking-tight prose-p:text-surface-300 prose-p:leading-relaxed prose-li:text-surface-300 prose-a:text-red-400 prose-a:no-underline hover:prose-a:text-red-300 prose-strong:text-white prose-headings:border-b prose-headings:border-surface-800/60 prose-headings:pb-3 prose-headings:mb-5">
          {/* 1. What Is the Open-Source Kill Switch */}
          <h2 id="what" className="scroll-mt-24">1. What the kill switch is</h2>
          <p>
            Screenplay Studio is developed and maintained by Northem Development, currently by one
            developer. If the project can no longer be maintained, the plan is to release the full
            codebase publicly, so that people can keep running the software on their own.
          </p>
          <p>
            This is a commitment, started by hand. It is not an automatic system: there is no inactivity
            timer, no legal executor and no escrow. An earlier version of this page said there was, and
            that was wrong.
          </p>

          {/* 2. Why It Exists */}
          <h2 id="why" className="scroll-mt-24">2. Why It Exists</h2>
          <p>
            A project with one maintainer carries a real risk: what happens when that person can no longer
            work on it? This is what the kill switch is for:
          </p>
          <ul>
            <li>
              <strong className="text-white">Project survival:</strong> Your screenplays, scripts, and
              production data should not become inaccessible because one person can no longer work on the
              project.
            </li>
            <li>
              <strong className="text-white">User trust:</strong> You are investing time and creative work
              into this platform. You should know what the plan is if we have to stop.
            </li>
            <li>
              <strong className="text-white">Community empowerment:</strong> The open-source community can
              fork, improve, and maintain the project independently if the original maintainer steps away.
            </li>
            <li>
              <strong className="text-white">No vendor lock-in:</strong> You can export your work in open formats at any time, whatever happens to
              the project.
            </li>
          </ul>

          {/* 3. When It Activates */}
          <h2 id="trigger" className="scroll-mt-24">3. When it is used</h2>
          <p>
            The kill switch is used if Northem Development decides, or is forced, to stop running Screenplay Studio.
          </p>
          <ul>
            <li>The developer starts it by hand, with a key that only they hold.</li>
            <li>Every registered user gets an email with how to export their work and how to run the software themselves.</li>
            <li>For a planned shutdown, that email comes at least 30 days before the service closes.</li>
          </ul>
          <p>
            If something sudden happens to the developer, nothing starts by itself and we cannot promise a
            warning. Export work you cannot afford to lose, or keep it as local files in the desktop app.
          </p>

          {/* 4. Codebase Release */}
          <h2 id="code-release" className="scroll-mt-24">4. Codebase Release</h2>
          <p>
            When the switch is used, the complete source code of Screenplay Studio will be
            made publicly available under an <strong className="text-white">open-source license</strong>.
            This includes:
          </p>
          <ul>
            <li>The full application source code (frontend, backend, and all supporting services).</li>
            <li>Database schemas and migration files.</li>
            <li>Configuration files and deployment guides.</li>
            <li>Documentation for self-hosting and setup.</li>
          </ul>
          <p>
            The code will be published on GitHub. The license will permit free use, modification, and distribution, so
            that others can maintain and improve the software independently.
          </p>

          {/* 5. Self-Hosting */}
          <h2 id="self-hosting" className="scroll-mt-24">5. Self-Hosting</h2>
          <p>
            Screenplay Studio is designed to be self-hostable. After the kill switch activates, users
            with the technical capability to do so can:
          </p>
          <ul>
            <li>Deploy their own instance of the platform on their own infrastructure.</li>
            <li>Maintain their own data and user accounts independently.</li>
            <li>Modify and customise the software to suit their needs.</li>
            <li>Contribute improvements back to the community fork.</li>
          </ul>
          <p>
            Self-hosting requires technical knowledge including Node.js, PostgreSQL, and Supabase
            (or a compatible alternative). The release will include documentation to assist with setup,
            but self-hosted instances are not supported by Northem Development after the project
            transitions to community maintenance.
          </p>
          <p>
            Projects saved as local files in the desktop app are on your own computer and are not affected.
          </p>

          {/* 6. What Happens to Your Data */}
          <h2 id="data" className="scroll-mt-24">6. What Happens to Your Data</h2>
          <p>
            Your data remains yours. Here is exactly what happens:
          </p>
          <ul>
            <li>
              <strong className="text-white">Local Desktop Files:</strong> All files saved locally on your computer via the desktop app will remain fully accessible, even if the online service goes down.
            </li>
            <li>
              <strong className="text-white">At shutdown:</strong> The hosted platform at
              screenplaystudio.fun will cease operation. All data remaining on the hosted platform after
              the shutdown date will be permanently deleted in accordance with our data retention policies
              and <Link href="/legal/privacy" className="text-red-400 hover:text-red-300 transition-colors">Privacy Policy</Link>.
            </li>
            <li>
              <strong className="text-white">Self-hosted instances:</strong> Users who deploy their own
              instance before shutdown retain full control of their data on their own infrastructure.
              The codebase release enables this transition.
            </li>
            <li>
              <strong className="text-white">No data selling:</strong> In the event of project shutdown,
              user data will never be sold, transferred to a third party for commercial purposes, or
              used for any purpose other than facilitating the transition to community maintenance.
            </li>
          </ul>

          {/* 7. Community Continuity */}
          <h2 id="continuity" className="scroll-mt-24">7. Community Continuity</h2>
          <p>
            Once the code is out, others can take it further:
          </p>
          <ul>
            <li>
              <strong className="text-white">Fork and maintain:</strong> Any community member or
              organisation can fork the released codebase and continue maintaining it as a separate project.
            </li>
            <li>
              <strong className="text-white">Community governance:</strong> The community is free to
              establish its own governance model, contribution guidelines, and release processes for the
              forked project.
            </li>
            <li>
              <strong className="text-white">No orphaned users:</strong> With the code
              released, the software can live on without us.
            </li>
            <li>
              <strong className="text-white">Existing contributions:</strong> All community contributions
              made to the project remain available under the open-source license, ensuring no work is lost.
            </li>
          </ul>

          {/* 8. Contact */}
          <h2 id="contact" className="scroll-mt-24">8. Contact</h2>
          <p>
            If you have questions about the kill switch, the project&apos;s continuity plans,
            or how to prepare for self-hosting, please contact us:
          </p>
          <div className="rounded-lg bg-surface-900 border border-surface-800 p-4 not-prose text-surface-300">
            <p><strong className="text-white">Northem Development</strong></p>
            <p className="mt-1 text-surface-400 text-sm">Operator of Screenplay Studio</p>
            <p className="mt-2">Legal Department</p>
            <p>Email: <a href="mailto:legal@screenplaystudio.fun" className="text-red-400 hover:text-red-300 transition-colors">legal@screenplaystudio.fun</a></p>
            <p className="mt-2">
              <a href="https://dev.northem.group/" target="_blank" rel="noopener noreferrer" className="text-red-400 hover:text-red-300 transition-colors">dev.northem.group</a>
            </p>
          </div>

          {/* Related Policies */}
          <section className="mt-12 rounded-lg bg-surface-900 border border-surface-800 p-6">
            <h3 className="text-lg font-semibold text-white mb-3">Related Policies</h3>
            <ul className="text-surface-300 space-y-2 list-none pl-0">
              <li>
                <Link href="/legal/terms" className="text-red-400 hover:text-red-300">Terms of Service</Link>
              </li>
              <li>
                <Link href="/legal/privacy" className="text-red-400 hover:text-red-300">Privacy Policy</Link>
              </li>
              <li>
                <Link href="/legal/copyright" className="text-red-400 hover:text-red-300">Copyright Policy</Link>
              </li>
              <li>
                <Link href="/legal/data-processing" className="text-red-400 hover:text-red-300">Data Processing</Link>
              </li>
            </ul>
          </section>
        </article>
      </div>
    </div>
  );
}
