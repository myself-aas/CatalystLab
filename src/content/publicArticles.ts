export interface ArticleSection {
  title: string;
  paragraphs: string[];
  items?: string[];
  code?: string;
}

export interface PublicArticle {
  slug: string;
  title: string;
  description: string;
  category: string;
  date: string;
  minutes: number;
  intro: string;
  sections: ArticleSection[];
  related: string[];
}

export const PUBLIC_ARTICLES: PublicArticle[] = [
  {
    slug: 'first-react-project',
    title: 'Build your first React project in CatalystLab',
    description: 'A practical walkthrough of choosing a starter, writing a brief, editing React source and checking the live preview in CatalystLab.',
    category: 'Getting started',
    date: '2026-12-24',
    minutes: 5,
    intro: 'A first prototype should be small enough to finish and clear enough to show someone else. CatalystLab gives you a React starter, an editor and an isolated live preview. This guide walks through making a simple version of an idea and deciding what to change next; it does not assume that you already know a build tool.',
    sections: [
      {
        title: 'Start with a useful brief, not a feature list',
        paragraphs: [
          'On the home page, describe who the project is for and what that person should be able to do. A useful brief might be: “A portfolio for a neighborhood photographer, with a short introduction, three selected projects and a contact link.” That tells you what belongs on the first screen and what can wait.',
          'The description is saved in the project README as a brief. It is not automatically generated into code. If you do not have a brief yet, choose a starter; its initial description is available as a starting point. The workspace does not invent a site from a prompt or connect to an AI model.',
        ],
      },
      {
        title: 'Choose the closest starter',
        paragraphs: [
          'The designer portfolio is a useful starting point for a personal page. The team dashboard demonstrates a layout with summary metrics, a chart and recent activity. The coffee launch page demonstrates an editorial layout with product details and a call to action. The dashboard figures and launch content are examples, not a connected data source or a working store.',
          'Pick the starter whose structure is closest to your goal. It is easier to replace a sample heading than to rearrange an entire layout. Choose a project name that describes the work: “Neighborhood photographer” is more useful when you return than “Untitled React app.”',
        ],
      },
      {
        title: 'Make one change in the editor',
        paragraphs: [
          'Open App.js and find the text you want to replace. In the default React starter, the main content is in the App component. Change a heading or a short paragraph first, then look at the live preview. Keeping the first change small gives you an easy way to tell whether the editor and preview are responding as expected.',
          'If the preview is empty after an edit, look for an unclosed JSX tag or a missing quote in the file you just changed. Undo the last change if you are unsure; then try it again. The editor is for real source files, so the normal rules of React and JavaScript still apply.',
        ],
      },
      {
        title: 'Check the preview before moving on',
        paragraphs: [
          'Use the preview controls to inspect the page at different widths when available. Check the heading, primary action and the area that contains the most text. A layout that looks balanced at a desktop width can wrap unexpectedly on a phone; inspect the preview rather than assuming a responsive starter handles every change.',
          'The current preview runs React through CodeSandbox Sandpack’s React runtime. The host application uses Vite, but that does not mean the preview is a Vite project. Next.js and Angular adapters are planned, not runnable. Do not assume that server routes, a database or a production deployment are provided by a preview.',
        ],
      },
      {
        title: 'Save deliberately and keep a next step',
        paragraphs: [
          'An account is required to store projects. The workspace autosaves changes when it can; check the visible save status before closing a tab. If a save fails or a revision conflict appears, follow the recovery choices instead of repeatedly refreshing the page.',
          'When the first screen works, write down just one next step: add a real contact address, replace a sample image, or improve the narrow-screen layout. A short next step is more useful than a large list of unrelated features. The project remains private to your account unless a sharing feature is explicitly provided.',
        ],
      },
    ],
    related: ['visual-inspector', 'autosave-and-project-privacy'],
  },
  {
    slug: 'visual-inspector',
    title: 'Edit React styles visually without losing your CSS',
    description: 'Learn what the CatalystLab visual inspector can select, how style edits reach your CSS, and when to use the source editor instead.',
    category: 'Editing',
    date: '2026-12-24',
    minutes: 5,
    intro: 'Visual editing can be a fast way to test spacing, color and shape without leaving the preview. In CatalystLab it changes project source rather than creating a separate hidden design. That means you can inspect the result in the editor and keep working with ordinary CSS.',
    sections: [
      {
        title: 'Select an element that is marked for editing',
        paragraphs: [
          'Turn on selection in the workspace and click a marked element in the preview. The supplied starters identify a hero, a feature card and a call to action. The inspector is intentionally limited to these known areas; it is not a general-purpose selector for every element on a page.',
          'If nothing is selected, check that selection mode is enabled and that you clicked a marked area. The labels in the inspector are for the marked nodes, not every child inside them. For other elements, edit App.js or styles.css directly instead of assuming the inspector can reach them.',
        ],
      },
      {
        title: 'Understand what the controls actually change',
        paragraphs: [
          'The inspector exposes supported style values such as surface color, padding and corner radius. It updates CSS variables in the project; it does not replace React markup or move content around. For example, a starter can define these variables on the root element:',
        ],
        code: ':root {\n  --workspace-hero-surface: transparent;\n  --workspace-hero-padding: 0px;\n  --workspace-hero-radius: 0px;\n}',
      },
      {
        title: 'Read the CSS when a value seems wrong',
        paragraphs: [
          'The starter rules connect the variables to actual selectors. If an inspector change is not visible, inspect that connection in styles.css and check for a competing rule. A rule that appears later, a more specific selector or a media query can change what you see in the preview.',
          'For example, the starter may use a minimum padding value at a narrow width. That is intentional: a large desktop inset can make mobile content too cramped. Check the narrow preview after a change instead of increasing padding until it looks right only on a wide screen.',
        ],
      },
      {
        title: 'Keep visual and source edits in the same workflow',
        paragraphs: [
          'Use the inspector to compare a few variations quickly, then open styles.css to see what changed. Use source editing for typography, layout structure, accessibility attributes and anything that requires new markup. The inspector is not a replacement for understanding what a style does.',
          'Try the following order when refining a starter: choose a clear heading, make the main action distinct, leave space around dense content, and check that the page remains readable at a narrow width. If a color is too subtle, compare it with the text or icon it sits behind; a visually attractive color still needs enough contrast to be useful. Keep a note of the original value before experimenting so that you can return to it if the new version is harder to read.',
        ],
      },
      {
        title: 'Know where the boundary is',
        paragraphs: [
          'The visual bridge is part of the starter project. Arbitrary project markup does not automatically become selectable just because it is visible in the preview. If you build a custom component, use the source editor or deliberately integrate the starter’s selection bridge; do not expect a general drag-and-drop page builder.',
          'Inspector edits are source edits and participate in the same save workflow as typing. Check the save indicator after making changes, and do not add secrets to a project just to test a style. The preview runs in an isolated third-party runtime, not inside the CatalystLab origin.',
        ],
      },
    ],
    related: ['first-react-project', 'autosave-and-project-privacy'],
  },
  {
    slug: 'autosave-and-project-privacy',
    title: 'How CatalystLab autosave and project privacy work',
    description: 'Understand account-scoped projects, revision conflicts, local draft recovery and what is sent to the Sandpack preview runtime.',
    category: 'Workspace',
    date: '2026-12-24',
    minutes: 5,
    intro: 'A coding workspace needs to be clear about what is saved, where it is saved and what happens when something goes wrong. CatalystLab separates private project storage from preview execution. Here is how to interpret save feedback and avoid putting sensitive material in the wrong place.',
    sections: [
      {
        title: 'Projects are scoped to your account',
        paragraphs: [
          'CatalystLab uses Supabase Authentication to sign in. The workspace sends a Supabase access token when it requests a private project. The server verifies that token and scopes project reads, updates and deletion to the signed-in owner. Project names and source are not public blog posts or a public gallery.',
          'If you cannot open a project, confirm that you are signed in with the same account that created it. Signing in with a different account does not grant access to another account’s projects. The workspace does not treat an unverified token as an authenticated owner.',
        ],
      },
      {
        title: 'Autosave is revision-based',
        paragraphs: [
          'The workspace tracks a project revision. An edit can be queued while another save is in flight; later edits are saved as a newer revision rather than being silently thrown away. The visible status distinguishes a pending change, a save in progress, a saved project and a failure.',
          'If two tabs edit the same project, the server can report a conflict rather than overwrite a newer revision. Read the choices shown in the workspace. Reloading the server version is appropriate when you want to abandon a conflicting local edit; keeping or discarding a recovered draft should be a deliberate choice, not an accidental refresh.',
        ],
      },
      {
        title: 'What local draft recovery can and cannot do',
        paragraphs: [
          'When a save does not complete, the browser may keep an unsaved project name and source in local storage. The draft is scoped to the account and project, so switching accounts does not display another account’s draft. The workspace removes a draft after a successful save, when you discard it or when you delete the project.',
          'Local recovery is not a backup service. It can disappear if you clear site data, switch browsers or use a different device. Do not rely on an unsaved browser copy as the only copy of important work. Check the save indicator before closing the tab, and keep a separate copy of work you cannot afford to lose.',
        ],
      },
      {
        title: 'The preview is a separate runtime',
        paragraphs: [
          'When you open a live React preview, source needed to render the project is sent to CodeSandbox Sandpack’s isolated preview runtime. The project code is not evaluated by the CatalystLab origin or Express server. The separation reduces the impact of project code on the host, but it does not make third-party processing private to CatalystLab.',
          'Do not put passwords, API keys, personal data you are not authorized to share or other secrets in project files. The preview is for interface development, not for storing credentials. If you are unsure whether a sample contains sensitive material, remove it before opening the preview.',
        ],
      },
      {
        title: 'What to do when a save fails',
        paragraphs: [
          'First, keep the tab open and read the message. A network failure is different from a revision conflict or an unavailable account service. Use the available retry action for a temporary failure; if there is a recovered draft, inspect it before choosing to discard it.',
          'For questions about account or project data, use the contact page and avoid sending passwords or project secrets. The privacy policy explains account data, browser storage and preview processing. If you need to report a problem, include the browser and a description of the action you took, not credentials or private source code.',
        ],
      },
    ],
    related: ['first-react-project', 'visual-inspector'],
  },
];

export function articleForSlug(slug: string | undefined): PublicArticle | undefined {
  return PUBLIC_ARTICLES.find((article) => article.slug === slug);
}
