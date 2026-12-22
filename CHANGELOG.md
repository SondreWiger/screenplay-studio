# Changelog

## Unreleased (4.0)

### Only what is true
- Home, about, referral and legal pages say where and when Screenplay Studio was really made: Larvik, an idea from 2025, built in 2026. Unproven numbers and an invented history are gone
- Terms: prices match the Pro page, and plans bought with PayPal are described as they work (paid once, no automatic renewal)
- Kill switch: the terms and policy no longer promise an automatic 60-day timer, a legal executor or an escrow, because none of them exist
- Pro support: an answer within a few days, not 24 hours
- Legal pages have proper headings, lists and spacing again (the typography styles they were written for were never installed)
- Home: small print is readable now, and Final Draft prices are current

### Desktop apps in Rust
- New desktop apps for Screenplay Studio, Cinderra and Graphite on Windows, macOS and Linux (`desktop/`, Tauri 2 + Rust), replacing the Electron build over time. A fraction of the download size, native notifications and dock badges, and work that keeps going offline
- Flow between the three apps: send or drag a scene, character, note or image from one app to another and it lands in that app's own shape, instantly, or when the other app next opens
- Desktop Pro: `GET /api/desktop/entitlement` signs a 30-day Ed25519 entitlement for Pro accounts. Set `NORTHEM_ENTITLEMENT_KEY` (32-byte seed, base64) and build the apps with the matching public key in `NORTHEM_ENTITLEMENT_PUBLIC_KEY` (hex)
- Sync fix on every device: inserting next to two lines that got the same position on two offline devices no longer fails
- The desktop core is open source under AGPL-3.0 with closed Pro tools, a CLA, a contributor programme (lifetime Pro at 25 points) and add-ons (`desktop/OPEN-CORE.md`, `CONTRIBUTING.md`, `ADDONS.md`)
### Faster sign-in, smoother questions
- Opening Screenplay Studio from the Northem portal syncs your company and signs you in side by side, instead of one after the other
- Pages check your session token locally against the project's signing keys instead of asking Supabase Auth on every page load (needs the new JWT signing keys in Supabase; on the legacy secret it behaves as before)
- Your profile loads alongside the session check when the app opens, one round trip less before the dashboard shows
- "Are you sure?" questions (deleting, removing, restoring, replacing) use the studio's own dialog instead of the browser's grey popup, with a red button that says what it does

- Public roadmap page at `/roadmap`: web 4.0 on 16 March 2027, iPhone, iPad and Android apps on 14 April 2027.
- Public trust page at `/trust`: the five promises of 4.0 and where each stands, the bar 4.0 must clear before it ships, and plain facts about your work (yours, never used for AI training, never sold, export any time). Linked from the footer and the roadmap, plus `/.well-known/security.txt`
- Northem Development links now go to dev.northem.group

### Production lock fixes
- Locking a script for production no longer freezes the writing. Scene numbers and pages freeze; edits go on and come out as the next coloured pages, as intended. Freezing edits (read-only for everyone) is its own padlock in the editor again. Run `supabase db push` (migration `20261215130000_production_lock_keeps_writing.sql`), which also unfreezes scripts that were frozen only by the lock
- The editor shows a production-locked script: a bar with the open revision colour ("changes go into the Blue pages"), A-numbers for new scenes (12A) as they will print, and no manual colour picker
- Revisions page: an Unlock button (with a second click to confirm), and a clear "part of Pro" note with a link instead of an error when the project isn't Pro
- The Pro page lists the production layer: lock and coloured revisions, sides, one Pro on every device

### Pages you can trust
- The web editor's page breaks and page numbers now come from the same Final Draft-rules pager the server prints with (screenplays; stage plays, audio dramas and comics keep their own layout). What you see while writing is what the PDF, the iPad and the schedule say
- In a production-locked script the editor shows the locked page labels (34, 34A, 35-36), so you can see where A-pages will fall before you issue them
- The pager runs a beat behind typing, so long scripts never slow the keyboard down
- iPhone and iPad editor: a production-locked script says so in the top bar, with the colour edits go into ("Locked · Blue")

### One Pro on every device
- Pro bought in the App Store or on Google Play is the same Pro as on the web. The server checks every purchase with Apple or Google itself, and a purchase belongs to one account. See `docs/store.md`
- iPhone and iPad: Settings → Pro, with monthly and yearly plans, restore, and a link to manage the plan where it was bought
- Run `supabase db push` (migration `20261215120000_store_purchases.sql`)

### Pictures on the Ideas board
- Add a picture to any idea: choose a file, drop it, paste it (Cmd/Ctrl+V), or use a link. Works in the Capture Idea dialog and from the picture button on each card
- Drop a picture straight onto a card to give it that picture, or onto a column to make a new idea from each picture. Paste a picture anywhere on the board to capture it as a new Spark
- JPG, PNG, WebP, GIF, AVIF, SVG, BMP, and HEIC where the browser can open it. Big photos are shrunk in the browser (max 2400 px, about 2 MB) and location data is stripped before upload; small GIFs stay animated
- No database change: pictures go to the existing `project-covers` bucket under `<project>/ideas/`
### Broadcast moved to TVOS
- The 17 broadcast tools (Wire Desk, Editorial Board, Stories, Contacts, Prompter, Graphics/CG, Rundown, Vision Mixer, Master Control, Sources, Stream Ingest, Output, Multiviewer, As-Run Log, Comms, MOS Devices, and the TV pre-show checklist) are gone. TVOS does live broadcast now
- New projects can no longer be TV Production projects. Existing ones keep their script, schedule, documents and team, and get a "Moved to TVOS" page with a one-click export of all their broadcast data. Old links to the tools land there
- The RTMP media server (`server/media-server.ts`, `Dockerfile.media-server`) is removed. The broadcast tables stay until 90 days after launch

### Sides
- New Sides tab under Shoot Day: preview the pages a shoot day needs (from Day Pack, or any scene numbers), with every other scene on those pages struck through and the page numbers of the script
- Send sides to everyone on the project (Pro, owner or admin). Sent sides always print from the current script, with the current revision colour
- iPhone, iPad and Android: a Sides tool (On Set on iOS, the project hub on Android) lists sent sides with today's first; each PDF is kept on the device once opened, so it opens on set without signal
- Run `supabase db push` (migration `20261212140000_sides.sql`)

### Fewer, bigger tools
- Tools that look at the same thing are now tabs of one page: Structure (Beat Sheet, Arcs, Corkboard, One-liner, Mind Map), Shoot Day (On Set, War Room, Day Pack, Camera Reports, Continuity), Reports, Cast, Revisions, Export, Team, Ideas, Breakdown, Share, Pitch, Submissions, and Branding inside Settings. A film project's sidebar goes from 58 entries to 36. Every old link still works
- Retired: Script Analysis (AI), Invoice and Set Quotes. Old links redirect

### Foundations (not visible yet)
- Every change to a script is now also recorded in an operation log, the base of offline sync on web, iPad, iPhone and Android. Run the migration `20261212120000_script_op_log.sql`
- The web editor can save through the operation log, script by script (`sync_mode`), so offline edits from several devices merge instead of overwriting
- One pager with Final Draft's rules (sentence splits, (MORE)/(CONT'D), eighths) runs on the server, with a test harness for Final Draft exports
- Production lock on the Revisions page: lock the script, issue Blue, Pink, Yellow… pages, and download only the changed pages as one PDF, with the revision header, scene numbers and asterisks (Pro). Frozen scene numbers and pages, A-scenes, A-pages. Run the migration `20261212130000_production_lock.sql`

## [3.1.0] - 2026-10-16
### Desktop app (Mac, Windows, Linux)
- Your local projects now survive restarting the app. The bundled server used a new random port on every launch, and browser storage is per-port, so characters, ideas, shots and everything else saved in local mode started empty each time. It now keeps one port
- Choosing "Use without an account" on first launch no longer bounces you to the sign-in page
- Starts reliably on slower machines: the app waits up to a minute for its local server (it gave up after 5 seconds), shows a proper launch screen, and if something does go wrong offers Try Again, the log, and a way to report it. A crashed or frozen window can be reloaded in place, and the server restarts itself if it stops
- A native window on macOS: the traffic lights sit in the sidebar like Mail or Notes, and the top of every page drags the window
- A right-click menu everywhere: spelling suggestions and Learn Word, cut / copy / paste, links and images, Look Up on Mac
- A full menu bar: New Window (⌘⇧N), Open… for Screenplay Studio, Fountain and Final Draft files, Open Recent, Back / Forward (⌘[ ⌘]), a Go menu for the open project's tools, Toggle Sidebar (⌘\), persistent zoom, spell-check toggle, Check for Updates, and Help › Troubleshooting
- Double-click a .screenplay, .fountain or .fdx file to open it as a project; recent files appear in the Dock / Jump List
- Multiple windows, and in-app "open in new window" links open real windows
- Swipe or mouse back/forward buttons to go back and forward
- Updates download quietly and a small banner offers to restart — no more interrupting dialog
- New Settings › Desktop App: where projects live, window appearance, text size, what opens at launch, spelling, updates, the projects folder, and a shortcut reference
- The sidebar shows only what you work with; the website's pages live in the Help menu. In local mode, account-only items are hidden
- Reopens where you left off (or at your projects — your choice)
- A redesigned first-run screen and a macOS icon that sits properly in the Dock
- The file system bridge is only available to the app's own pages

### iPhone & iPad app
- Scripts on the new sync write through the same operation log as the web: offline edits on iPad, iPhone and Android merge with everyone else's line by line, and a line two people changed keeps both versions instead of one overwriting the other
- Now a universal app with a real iPad layout: a sidebar with Projects, Today, pinned and recent projects, and the project beside it. Works in every orientation, Split View and Slide Over
- On iPad the script is set on a sheet of paper at real screenplay margins
- Hardware keyboard support: Tab / ⇧Tab to change element type, ⌥⌘1–8 for a specific type, ⌘N, ⌘S, ⌘J, ⌘1 / ⌘2 / ⌘, and more
- Light mode, Dark mode or follow the system, and ten accent colours
- Writing options: line spacing, focus mode, typewriter scrolling, scene numbers, paper page, keep screen awake
- Rearrange or hide the tools on a project's home screen; pin projects to the top
- Choose what the app opens to — including straight back into your last project
- Home-screen quick actions: continue your last project, Today, New Project
- Share a script as a Fountain file from the editor
- Delete your account from Settings
- The status bar is back, and deleting a project now asks first

### Slate (iPhone & iPad)
- A timecode slate built for sound sync: on the clap the screen flashes for exactly one frame and the sync beep plays on that same frame, with the timecode frozen on the board. A test clap and a per-device offset let you check and fine-tune it
- Timecode at every common rate (23.976 to 60, drop-frame and non-drop), kept accurate through sleep. Jam it to time of day, type it in, or plug in the sound recorder's timecode and it jams to the frame; it can also send timecode out to a camera
- Mark → Cut → Circle / Good / NG, with take length, tail slates, MOS, wild and pickup takes, and undo
- Connected to the shot list and scenes: "Slate this shot" and "Slate this scene", the board fills itself in from the breakdown, takes carry on from where they left off, and "Shot done" moves to the next shot (and marks the scene shot when it's finished)
- Every take goes into the project's Camera & Sound Reports with its timecode, including when you're offline — they catch up when you reconnect
- Turn the phone sideways for a full-brightness, full-screen board; tap it to mark
- A take log by day with search, editing, swipe to circle or NG, and CSV export
- A shoot-day card on Today opens the slate in one tap

### Web
- Camera & Sound Reports show each take's timecode, and which takes came from the slate

### Printed drafts
- Every print and export gets a 5-character draft code, printed small at the foot of each page, plus a snapshot of the script at that moment
- New Printed Drafts page per project: pick a script, issue codes by hand, record who a copy went to, and see exactly what changed since it was printed
- Look up any code at /lookup — project members see everything; others only see the print date and title, and only if the project allows public lookup (Settings → Printed Drafts)

### Fixes
- PDF export from the script editor no longer prints sheets with a single stray line: pages that run long now move their last lines to the next page instead of spilling onto an extra sheet

## [3.0.0] - 2026-10-01
### Out of beta
Screenplay Studio leaves early access. This release is about reliability,
honesty and a calmer first hour.

**Reliability**
- Projects no longer bounce you back to the dashboard or reload when you switch tabs; failures show a retry screen instead
- Large scripts load completely everywhere (export, breakdown, revisions, analysis and more were cut off at 1,000 lines)
- Saving batches changes, never silently drops an edit, and the save indicator only says "Saved" once the server has it
- Restoring a revision or importing a script can no longer leave a script empty if something fails part-way
- Faster navigation, dashboard and editor, especially on long scripts

**Writing**
- Typing straight after Enter lands in the new line; character names in capitals become character cues automatically
- The title page suggests your project title and name
- A new script opens ready to type

**Accounts**
- Password reset works end to end with a new "choose a new password" page
- Signing up with an existing email says so instead of waiting for an email that never comes
- Resend the confirmation email from sign-up and sign-in

**Plans**
- Free is the whole product: version history, revisions, sharing, analytics, reports, script analysis, casting, branding and every export format are free
- Pro ($29/month or $249/year): 200 GB storage, Cinderra Pro and CastingCall Pro, API access and priority support
- Studio: the production-office tool suite (formerly "Pro Tools"), per production for $100 once or company-wide by arrangement. Existing Pro subscribers keep Studio tools

**Everything else**
- Community chat, document comments, org pitch voting, community upvotes and ⌘K script search work again
- Calmer first run: no donation prompt on day one, onboarding asks your role once, tidier sidebar defaults, fixed mobile layouts
- Early-access banner removed

## [2.7.7] - 2026-06-14
### Studio Tier — Big Production Tools
- All previous Pro features (version history, share portals, analytics, AI analysis, client review, branding, revision tracking, reports, casting, advanced export) are now **free for everyone**
- Introducing the **Studio tier** for big productions:
  - Multi-project portfolio dashboard across all productions
  - Production accounting (payroll integration, investor reports, tax docs)
  - Rights & clearance tracking (music rights, location releases, talent agreements)
  - Distribution & delivery (DCP specs, subtitle generation, QC reports, festival submissions)
  - Crew portal (crew database, availability calendar, digital call sheets)
  - Department management (per-department task tracking, dependencies, handoffs)
  - Insurance & compliance (COI management, SAG/AFTRA paperwork, safety reports)
  - API & integrations (webhooks, Zapier, Slack, Monday.com)
  - SSO & audit (SAML/SSO, role-based access, full audit trail)
  - Advanced security (IP watermarking, DRM, NDA enforcement)

## [2.7.6] - 2026-06-14
### Live Active Users Dashboard
- Admin dashboard now shows real-time counts of users active within the last 5 minutes, 15 minutes, and 1 hour

## [2.7.5] - 2026-04-12
### Poll Push Notifications
- Admins can now send push notifications to all users for published polls from the admin panel, re-engaging users with polls they may have missed

## [2.7.4] - 2026-03-19
### New Share System
- Replaced Share Portal and Client Review with a clean, token-based sharing system — create named links that grant access to specific sections with no login required
- Share links can optionally be set as invite links that prompt sign-in and auto-join the project with a chosen role
- Each share link carries its own content permissions, letting you expose only what you want the recipient to see
- View count tracking shows how many times each link has been opened
- Links can be instantly invalidated by regenerating the token or deactivating without deleting the link record

## [2.7.3] - 2026-03-18
### Push Notifications Overhaul
- Fixed push notifications that were silently failing on every event due to a missing authentication header — push is now triggered from the recipient's device using their own session token
- Browser tab title now shows an unread notification count that updates in real time
- High-priority notifications (direct messages, mentions, invitations, task assignments) play a subtle two-tone ping via the Web Audio API when the tab is not focused
- Notifications now push to all of the user's subscribed devices, so a notification on laptop also appears on your phone

## [2.7.2] - 2026-03-18
### Security Patches & SEO Fixes
- `/api/automod` now requires the `PUSH_API_SECRET` internal header — previously unauthenticated, allowing external callers to trigger database writes
- `/api/feedback/submit` enforces rate limiting of 5 anonymous submissions per IP per 15 minutes
- Sitemap now uses 30-minute revalidation caching instead of regenerating on every request
- Added 8 missing public pages (/about, /press, /testimonials, /licenses, /contribute, /feedback, /changelog, /u/) to the sitemap
- robots.txt updated with explicit allow and disallow lists for auth-gated and user-private pages

## [2.7.1] - 2026-03-18
### Security Hardening & Performance
- Expanded AI scraper blocking to cover Grok/xAI, DuckAssistBot, OAI-SearchBot, CommonCrawl, and more — blocked at middleware level and in robots.txt
- `/messages` is now enforced as a protected route in middleware with redirect to login for unauthenticated requests
- Content Security Policy hardened — `unsafe-eval` stripped in production, `form-action` whitelists PayPal, `object-src 'none'` added
- Requests with empty or suspiciously short User-Agent strings are now rejected by middleware
- Sitewide `X-Robots-Tag: noai, noimageai` header served on every page
- Bundle tree-shaking enabled for lucide-react, date-fns, and sonner — measurable JS bundle size reduction
- `console.log` and `console.debug` stripped from production builds by Next.js compiler
- Aggressive static asset caching — immutable 1-year for content-hashed assets, 7-day for optimised images, 30-day for public static files
- AVIF image format support added with fallback to WebP and original format
- Local development now uses Next.js Turbopack for faster cold-start and hot-reload times
- Privacy Policy updated to March 18, 2026 with new disclosures for @mentions and collaborator credits

## [2.7.0] - 2026-03-14
### Character Visual Profiles
- Clicking a character card now opens a read-only detail panel with full overview, description, backstory, arc, traits, and appearance — with an Edit button to open the editor
- Inspiration Board tab lets you paste image URLs to build a mood board for each character's look and aesthetic
- Actor Reference Photo tab lets you link an actor headshot, character design, or casting reference image
- Production Reference Folders give makeup, costume, and other departments a place to store versioned reference image folders (typed as Makeup, Costume, or Other)
- Character avatars now show the actor's photo when linked to a cast member record, or accept a directly pasted photo URL
