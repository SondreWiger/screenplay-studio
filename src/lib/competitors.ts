/**
 * Facts for the /compare pages. Prices were read from each vendor's own pricing
 * page in December 2026; re-check them before changing copy that quotes them.
 */
export type Competitor = {
  slug: string;
  name: string;
  price: string;
  tagline: string;
  /** Where the other tool is genuinely better. Saying so is what makes the rest believable. */
  pros: string[];
  cons: string[];
  /** One line on their free plan, or why there is none. */
  freePlan: string;
  /** How to bring a script across, in order. */
  switchSteps: string[];
  checked: string;
};

export const COMPETITORS: Competitor[] = [
  {
    slug: 'final-draft',
    name: 'Final Draft',
    price: '$249.99 one-time (often on sale), or a yearly Suite subscription',
    tagline: 'The industry standard file format, but expensive and stops at the script.',
    pros: [
      'The .fdx file that studios and agencies ask for',
      'Mature Mac and Windows desktop apps',
      'Beat Board and Navigator for story structure',
      'Decades of page-accurate pagination',
    ],
    cons: [
      'No free version: $250 to start',
      'Collaboration needs a hosted session, not a shared link',
      'No shot lists, storyboards, scheduling or budgets',
      'Upgrades between major versions are paid',
    ],
    freePlan: 'None. There is a free trial, then a one-time licence or a subscription.',
    switchSteps: [
      'Export your script from Final Draft as .fdx (File → Save As).',
      'Create a free Screenplay Studio account and choose Import on a new project.',
      'Drop in the .fdx. Scenes and characters come across.',
      'Need .fdx back for a producer? Export it again any time, free.',
    ],
    checked: 'December 2026',
  },
  {
    slug: 'writerduet',
    name: 'WriterDuet',
    price: 'Free (3 projects) · Plus $9.99/mo · Pro $11.99/mo · Premium $13.99/mo',
    tagline: 'Great live co-writing, thin on everything after the script.',
    pros: [
      'Years of real-time co-writing behind it',
      'Web, desktop and mobile apps',
      'Strong revision and production-lock tools on Pro',
    ],
    cons: [
      'Free plan: 3 projects, one document each',
      'Free collaborators are read-only',
      'No scene breakdown, scheduling or budgets',
      'No shot list or storyboard',
    ],
    freePlan: 'Three projects with one document each; collaborators can only read.',
    switchSteps: [
      'In WriterDuet, export your script as Final Draft (.fdx) or Fountain.',
      'Create a free Screenplay Studio account and import the file into a new project.',
      'Invite your co-writer with a link. Both of you can edit, free.',
    ],
    checked: 'December 2026',
  },
  {
    slug: 'arc-studio',
    name: 'Arc Studio',
    price: 'Free (2 scripts) · Essentials $69/yr · Pro $99/yr',
    tagline: 'A clean writing room, but the free plan is a demo.',
    pros: [
      'A calm, polished writing interface',
      'Good outlining and storyline views on Pro',
      'Native desktop, iPhone and iPad apps on paid plans',
    ],
    cons: [
      'Free plan: 2 scripts and watermarked PDFs',
      'Inviting collaborators needs Pro',
      'No scheduling, budgets or shot lists',
      'Apps are paid-plan only',
    ],
    freePlan: 'Two scripts, watermarked PDF export, no collaborators and no apps.',
    switchSteps: [
      'Export from Arc Studio as Final Draft (.fdx) or Fountain. Both work on the free plan.',
      'Create a free Screenplay Studio account and import the file.',
      'Export clean PDFs with no watermark, as many as you like.',
    ],
    checked: 'December 2026',
  },
  {
    slug: 'celtx',
    name: 'Celtx',
    price: 'Free (1 project) · paid plans per seat, quoted on their site',
    tagline: 'Script to schedule, but the production tools sit behind a team plan.',
    pros: [
      'Long history in film schools',
      'Breakdown, scheduling and budgets on the Team plan',
      'Built for whole production teams',
    ],
    cons: [
      'Free plan: 1 project',
      'Production planning needs the Team plan (5 seats minimum)',
      'Story tools need Writer Pro',
    ],
    freePlan: 'One project with basic screenplay editing.',
    switchSteps: [
      'Export your script from Celtx as PDF or Final Draft.',
      'Create a free Screenplay Studio account and import it into a new project.',
      'Tag your breakdown and build the schedule in the same project, free.',
    ],
    checked: 'December 2026',
  },
];

export function competitor(slug: string) {
  return COMPETITORS.find((c) => c.slug === slug);
}
