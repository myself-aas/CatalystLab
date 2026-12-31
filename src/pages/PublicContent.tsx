import { Link } from 'react-router-dom';
import { PUBLIC_ARTICLES, type PublicArticle } from '../content/publicArticles';
import { ENTITY_NAME, LEGAL_MAILBOX, PROJECT_AUTHOR, PROJECT_REPOSITORY, SUPPORT_MAILBOX } from '../config/site';

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('en', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
}

function Breadcrumb({ current }: { current?: string }) {
  return (
    <nav className="workspace-public-breadcrumb" aria-label="Breadcrumb">
      <Link to="/">Home</Link><span aria-hidden="true">/</span>
      {current ? <><Link to="/blog">Guides</Link><span aria-hidden="true">/</span><span aria-current="page">{current}</span></> : <span aria-current="page">Guides</span>}
    </nav>
  );
}

export function BlogIndex() {
  return (
    <div className="workspace-public-page">
      <Breadcrumb />
      <header className="workspace-public-intro">
        <p className="kicker kicker--amber">Agent Platform / Guides</p>
        <h1 className="type-heading-1">Make the next version better.</h1>
        <p className="lede">Practical guides for the CatalystLab coding workspace: start a React project, make visual changes that stay in your source, and understand what happens when you save.</p>
        <p>These guides describe the current product, not a roadmap promise. React is runnable through Sandpack; Next.js and Angular are not available yet. The articles are written for people who want to understand how the tools behave, not just which buttons to click.</p>
      </header>
      <section aria-labelledby="guides-list-title" className="workspace-public-section">
        <h2 id="guides-list-title" className="type-heading-2">Start with a guide</h2>
        <div className="workspace-public-grid">
          {PUBLIC_ARTICLES.map((article) => (
            <article className="workspace-public-card" key={article.slug}>
              <p className="kicker">{article.category} · {article.minutes} min read</p>
              <h3><Link to={`/blog/${article.slug}`}>{article.title}</Link></h3>
              <p>{article.description}</p>
              <Link to={`/blog/${article.slug}`} className="workspace-public-action">Read the guide <span aria-hidden="true">→</span></Link>
            </article>
          ))}
        </div>
      </section>
      <section className="workspace-public-section workspace-public-note" aria-labelledby="guides-help-title">
        <h2 id="guides-help-title" className="type-heading-2">Looking for something else?</h2>
        <p>For product information, see <Link to="/about">About CatalystLab</Link>. If the workspace is not behaving as described, <Link to="/contact">contact us</Link> with the browser and action that caused the problem. Do not include passwords or project secrets.</p>
      </section>
    </div>
  );
}

export function ArticleContent({ article }: { article: PublicArticle }) {
  return (
    <article className="workspace-public-page workspace-public-article">
      <Breadcrumb current={article.title} />
      <header className="workspace-public-intro">
        <p className="kicker kicker--amber">{article.category} / CatalystLab guides</p>
        <h1 className="type-heading-1">{article.title}</h1>
        <p className="lede">{article.intro}</p>
        <p className="workspace-public-byline">By <Link to="/about">CatalystLab</Link> · <time dateTime={article.date}>{dateLabel(article.date)}</time> · {article.minutes} min read</p>
      </header>
      {article.sections.map((section) => (
        <section className="workspace-public-section" key={section.title}>
          <h2 className="type-heading-2">{section.title}</h2>
          {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          {section.code && <pre><code>{section.code}</code></pre>}
          {section.items && <ul>{section.items.map((item) => <li key={item}>{item}</li>)}</ul>}
        </section>
      ))}
      <section className="workspace-public-section workspace-public-note" aria-labelledby="related-guides-title">
        <h2 id="related-guides-title" className="type-heading-2">Keep going</h2>
        <ul>
          {article.related.map((slug) => {
            const related = PUBLIC_ARTICLES.find((item) => item.slug === slug);
            return related && <li key={slug}><Link to={`/blog/${slug}`}>{related.title}</Link></li>;
          })}
          <li><Link to="/blog">All CatalystLab guides</Link></li>
        </ul>
      </section>
      <p className="workspace-public-byline">Product guidance is maintained by CatalystLab. For general React concepts, see the <a href="https://react.dev/learn">React documentation</a>; for the isolated preview runtime, see <a href="https://sandpack.codesandbox.io/docs">Sandpack documentation</a>.</p>
    </article>
  );
}

export function AboutContent() {
  return (
    <div className="workspace-public-page">
      <header className="workspace-public-intro">
        <p className="kicker kicker--amber">About / CatalystLab</p>
        <h1 className="type-heading-1">A small workspace for ideas in progress.</h1>
        <p className="lede">CatalystLab is an AI agent builder and live deployment platform with a private coding workspace for building and refining React interfaces. It combines editable source, an isolated live preview and visual styling controls for marked starter elements, and an agent studio for creating, testing and deploying agents.</p>
      </header>
      <section className="workspace-public-section"><h2 className="type-heading-2">What it is for</h2><p>The workspace is intended for people who want to make a first working version of an interface and keep improving it. You can start from a designer portfolio, a team dashboard or a coffee launch page, or use the default React starter. The project brief is saved as a README; it is not automatically converted into code.</p><p>Projects are associated with a signed-in account. The editor, preview and save status are there to help you work with real source. The public guides explain the current tools and their limitations without presenting a planned feature as available.</p></section>
      <section className="workspace-public-section"><h2 className="type-heading-2">Who maintains it</h2><p>{PROJECT_AUTHOR} is listed as the project author in the repository. {ENTITY_NAME} maintains this workspace and its public product guides. The project is published at <a href={PROJECT_REPOSITORY}>github.com/myself-aas/CatalystLab</a>. For questions or corrections, use the <Link to="/contact">contact page</Link>.</p></section>
      <section className="workspace-public-section"><h2 className="type-heading-2">What it does not do</h2><p>React is currently runnable through CodeSandbox Sandpack. Next.js and Angular are planned and are not runnable. There is no public project gallery, no automatic AI site generation and no production hosting provided by the preview. The separate conversation demo on the site uses local echo replies; it is not connected to a model.</p><p>CatalystLab is not affiliated with or endorsed by Google or CodeSandbox. References to Supabase, Google and Sandpack describe the services used by the workspace.</p></section>
      <section className="workspace-public-section workspace-public-note"><h2 className="type-heading-2">Read before you build</h2><p>See the <Link to="/blog">workspace guides</Link>, <Link to="/privacy">privacy policy</Link> and <Link to="/terms">terms of use</Link>. Never put passwords, API keys or private personal data in project source; the preview processes source through a third-party runtime.</p></section>
    </div>
  );
}

export function ContactContent() {
  return (
    <div className="workspace-public-page">
      <header className="workspace-public-intro"><p className="kicker kicker--amber">Contact / CatalystLab</p><h1 className="type-heading-1">Get in touch.</h1><p className="lede">Use the address that matches your question. Please do not send passwords, API keys, project secrets or sensitive personal data.</p></header>
      <section className="workspace-public-section"><h2 className="type-heading-2">Workspace support and feedback</h2><p><a href={`mailto:${SUPPORT_MAILBOX}`}>{SUPPORT_MAILBOX}</a></p><p>For account access, an error in the workspace, a correction to a guide or general feedback, include what you were trying to do, which browser you used and the visible error message. Do not include credentials or private source code.</p></section>
      <section className="workspace-public-section"><h2 className="type-heading-2">Privacy and data requests</h2><p><a href={`mailto:${LEGAL_MAILBOX}`}>{LEGAL_MAILBOX}</a></p><p>Use this address for privacy questions or requests to access, correct, export or delete account data where applicable. See the <Link to="/privacy">privacy policy</Link> for information about account records, browser storage and preview processing.</p></section>
      <section className="workspace-public-section workspace-public-note"><h2 className="type-heading-2">Before you write</h2><p>The <Link to="/blog">workspace guides</Link> explain starter projects, visual editing and recovery from save failures. The <Link to="/about">About page</Link> identifies the project maintainer and explains which features are currently available.</p></section>
    </div>
  );
}
