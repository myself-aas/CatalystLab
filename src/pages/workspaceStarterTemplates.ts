import { REACT_STARTER_FILES, type ProjectFiles } from './workspaceTemplates';

export const WORKSPACE_STARTER_TEMPLATES = [
  {
    id: 'designer-portfolio',
    title: 'Independent designer portfolio',
    brief: 'A personal portfolio for an independent designer',
    description: 'A polished portfolio with a strong hero, selected work and contact link.',
  },
  {
    id: 'team-dashboard',
    title: 'Calm team analytics dashboard',
    brief: 'A calm analytics dashboard for a small team',
    description: 'A responsive dashboard with summary metrics, a weekly chart and recent activity.',
  },
  {
    id: 'coffee-launch',
    title: 'Sustainable coffee launch page',
    brief: 'A launch page for a new sustainable coffee brand',
    description: 'An editorial launch page with product details, sourcing notes and a clear CTA.',
  },
] as const;

export type WorkspaceStarterTemplateId = (typeof WORKSPACE_STARTER_TEMPLATES)[number]['id'];

const INSPECTOR_HOOK = `
const INSPECTOR_CHANNEL = 'catalystlab-inspector';
const SELECTABLE_NODES = new Set(['hero', 'feature-card', 'call-to-action']);

function useLabInspector() {
  const [selecting, setSelecting] = useState(false);

  useEffect(() => {
    let hostOrigin = '';
    try {
      hostOrigin = document.referrer ? new URL(document.referrer).origin : '';
    } catch {
      return undefined;
    }
    if (!hostOrigin) return undefined;

    const onMessage = (event) => {
      if (event.source !== window.parent || event.origin !== hostOrigin) return;
      if (event.data?.channel === INSPECTOR_CHANNEL && event.data?.type === 'select-mode') {
        setSelecting(Boolean(event.data.enabled));
      }
    };
    const onClick = (event) => {
      if (!selecting) return;
      const node = event.target.closest('[data-workspace-node]');
      const id = node?.dataset.workspaceNode;
      if (!id || !SELECTABLE_NODES.has(id)) return;
      event.preventDefault();
      event.stopPropagation();
      window.parent.postMessage({ channel: INSPECTOR_CHANNEL, type: 'selection', id }, hostOrigin);
    };
    const onPointerOver = (event) => {
      if (!selecting) return;
      const node = event.target.closest('[data-workspace-node]');
      document.querySelectorAll('[data-workspace-hover]').forEach((element) => element.removeAttribute('data-workspace-hover'));
      if (node && SELECTABLE_NODES.has(node.dataset.workspaceNode)) node.setAttribute('data-workspace-hover', 'true');
    };

    window.addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerover', onPointerOver, true);
    document.body.dataset.workspaceSelecting = String(selecting);
    return () => {
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointerover', onPointerOver, true);
      delete document.body.dataset.workspaceSelecting;
    };
  }, [selecting]);

  return selecting;
}
`;

const DASHBOARD_APP = `import { useEffect, useState } from 'react';
${INSPECTOR_HOOK}

const metrics = [
  { label: 'Active projects', value: '24', change: '+12%', tone: 'blue' },
  { label: 'Team capacity', value: '82%', change: '+4%', tone: 'mint' },
  { label: 'Open tasks', value: '18', change: '6 due soon', tone: 'amber' },
];
const bars = [38, 55, 43, 68, 51, 79, 62, 90, 72, 84, 65, 96];

export default function App() {
  const selecting = useLabInspector();
  return (
    <div className="dashboard-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview"><span className="brand-mark">N</span><span>northstar<span className="brand-sub">TEAM SPACE</span></span></a>
        <nav aria-label="Workspace"><a className="nav-link nav-link-active" href="#overview">Overview</a><a className="nav-link" href="#projects">Projects</a><a className="nav-link" href="#activity">Activity</a></nav>
        <div className="sidebar-foot"><span className="avatar">AM</span><span>Alex Morgan<small>Design lead</small></span><span className="status-dot" /></div>
      </aside>
      <main className="dashboard-main">
        <header className="topbar"><span className="breadcrumb">Workspace <b>/</b> Overview</span><button className="icon-button" aria-label="Notifications">◎</button></header>
        <section className="dashboard-content" id="overview">
          <section className="welcome" data-workspace-node="hero">
            <div><p className="eyebrow">MONDAY, OCTOBER 21</p><h1>Good morning, Alex <span>✳</span></h1><p>Here’s a clear view of what your team is moving forward.</p></div>
            <a className="primary-button" data-workspace-node="call-to-action" href="#projects">View projects <span>↗</span></a>
          </section>
          <section className="metric-grid" aria-label="Team summary">
            {metrics.map((metric, index) => <article className={"metric-card metric-" + metric.tone} data-workspace-node={index === 0 ? 'feature-card' : undefined} key={metric.label}><span className="metric-label">{metric.label}</span><strong>{metric.value}</strong><span className="metric-change">{metric.change}</span></article>)}
          </section>
          <section className="content-grid">
            <article className="panel chart-panel"><div className="panel-heading"><div><p className="eyebrow">TEAM PULSE</p><h2>Progress this week</h2></div><button className="filter-button">This week⌄</button></div><div className="chart" role="img" aria-label="Team progress chart"><div className="chart-lines"><i /><i /><i /><i /></div><div className="chart-bars">{bars.map((height, index) => <span key={index} style={{ height: height + '%' }} />)}</div></div><div className="chart-days"><span>MON</span><span>TUE</span><span>WED</span><span>THU</span><span>FRI</span><span>SAT</span><span>SUN</span></div></article>
            <article className="panel activity-panel" id="activity"><div className="panel-heading"><div><p className="eyebrow">UP NEXT</p><h2>Team activity</h2></div><a className="text-link" href="#activity">See all</a></div><ul className="activity-list"><li><span className="activity-avatar activity-violet">JL</span><span><strong>Jordan Lee</strong><small>Shared a new prototype</small></span><time>12m</time></li><li><span className="activity-avatar activity-coral">SK</span><span><strong>Sam Kim</strong><small>Closed 3 design tasks</small></span><time>1h</time></li><li><span className="activity-avatar activity-green">AR</span><span><strong>Alex Rivera</strong><small>Updated the roadmap</small></span><time>3h</time></li></ul></article>
          </section>
        </section>
      </main>
    </div>
  );
}
`;

const DASHBOARD_CSS = `@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@500;600;700;800&display=swap');
:root{font-family:'DM Sans',sans-serif;color:#202b3c;background:#f5f7fb;font-synthesis:none}*{box-sizing:border-box}body{margin:0}.dashboard-shell{min-height:100vh;display:flex}.sidebar{width:240px;background:#fff;border-right:1px solid #e9edf3;padding:28px 18px 18px;display:flex;flex-direction:column}.brand{display:flex;align-items:center;gap:10px;color:#26344a;text-decoration:none;font:800 16px Manrope,sans-serif}.brand-mark{display:grid;place-items:center;width:34px;height:34px;background:#4059dc;color:white;border-radius:11px}.brand-sub{display:block;color:#9aa4b5;font:700 8px 'DM Sans',sans-serif;letter-spacing:.13em;margin-top:2px}.sidebar nav{display:grid;gap:6px;margin-top:54px}.nav-link{padding:12px 14px;color:#7d8797;text-decoration:none;border-radius:10px;font-size:13px}.nav-link-active{background:#eef1ff;color:#4059dc;font-weight:700}.sidebar-foot{display:flex;align-items:center;gap:10px;margin-top:auto;padding:14px 7px 0;border-top:1px solid #edf0f4;font-size:12px;font-weight:700}.sidebar-foot small{display:block;color:#929baa;font-size:10px;font-weight:500;margin-top:3px}.avatar,.activity-avatar{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#f9dfd6;color:#a64e36;font-size:10px;font-weight:700}.status-dot{width:7px;height:7px;margin-left:auto;border-radius:50%;background:#54bb8a}.dashboard-main{min-width:0;flex:1}.topbar{height:69px;padding:0 5%;display:flex;align-items:center;justify-content:space-between;background:#fff;border-bottom:1px solid #e9edf3}.breadcrumb{color:#9aa4b5;font-size:12px}.breadcrumb b{padding:0 8px;color:#c4cad3}.icon-button,.filter-button{border:1px solid #e8ecf3;background:#fff;color:#697588;border-radius:9px;padding:9px 12px}.dashboard-content{max-width:1120px;margin:auto;padding:38px 5% 60px}.welcome{display:flex;justify-content:space-between;align-items:end;gap:20px;margin-bottom:28px}.eyebrow{margin:0 0 9px;color:#9ba5b5;font-size:9px;font-weight:700;letter-spacing:.14em}.welcome h1,.panel h2{font-family:Manrope,sans-serif;letter-spacing:-.04em}.welcome h1{margin:0;font-size:clamp(24px,3vw,34px)}.welcome h1 span{color:#f1b849}.welcome p:last-child{color:#8a94a5;font-size:12px;margin:9px 0 0}.primary-button{display:flex;align-items:center;gap:18px;padding:12px 16px;border-radius:10px;background:#4059dc;color:#fff;text-decoration:none;font-size:11px;font-weight:700;white-space:nowrap}.metric-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:15px}.metric-card,.panel{background:#fff;border:1px solid #e9edf3;border-radius:15px}.metric-card{padding:19px}.metric-label{display:block;color:#8590a1;font-size:11px}.metric-card strong{display:block;margin:14px 0 8px;font:800 29px Manrope,sans-serif}.metric-change{font-size:10px;color:#47a77a}.metric-amber .metric-change{color:#c28d35}.content-grid{display:grid;grid-template-columns:1.35fr 1fr;gap:15px;margin-top:16px}.panel{padding:20px}.panel-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.panel h2{margin:0;font-size:17px}.text-link{font-size:10px;color:#4059dc;text-decoration:none}.chart{height:190px;position:relative;margin:25px 0 4px}.chart-lines{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between}.chart-lines i{border-top:1px dashed #e7ebf1}.chart-bars{position:absolute;inset:0;display:flex;align-items:end;justify-content:space-around;padding:0 7px}.chart-bars span{width:5%;min-height:12px;border-radius:5px 5px 1px 1px;background:linear-gradient(#7588f5,#435ddd)}.chart-bars span:nth-child(3n){background:linear-gradient(#a9b5fb,#7588f5)}.chart-days{display:flex;justify-content:space-between;color:#a0a9b7;font-size:8px}.activity-list{list-style:none;padding:0;margin:19px 0 0}.activity-list li{display:flex;align-items:center;gap:10px;padding:13px 0;border-top:1px solid #f0f2f5}.activity-list li>span:nth-child(2){flex:1}.activity-list strong{display:block;font-size:10px}.activity-list small{display:block;margin-top:4px;color:#919aaa;font-size:9px}.activity-list time{color:#a7afbc;font-size:9px}.activity-avatar{width:30px;height:30px;font-size:8px}.activity-violet{background:#eee8ff;color:#7656bc}.activity-coral{background:#ffe9e1;color:#c26b50}.activity-green{background:#e1f5ea;color:#408c62}body[data-workspace-selecting='true'] [data-workspace-node]{cursor:crosshair}body[data-workspace-selecting='true'] [data-workspace-hover='true']{outline:2px solid #f1b849;outline-offset:4px}@media(max-width:760px){.sidebar{width:64px;padding:18px 10px}.brand>span:not(.brand-mark),.sidebar nav,.sidebar-foot>span:not(.avatar){display:none}.sidebar-foot{justify-content:center;padding-inline:0}.status-dot{display:none}.dashboard-content{padding:26px 18px}.content-grid{grid-template-columns:1fr}.metric-grid{gap:8px}.metric-card{padding:13px}.metric-card strong{font-size:22px}.welcome{align-items:start;flex-direction:column}.primary-button{align-self:flex-start}}`;

const COFFEE_APP = `import { useEffect, useState } from 'react';
${INSPECTOR_HOOK}

export default function App() {
  const selecting = useLabInspector();
  return (
    <main className="coffee-page">
      <div className="announcement">A slower morning starts here · Free shipping on your first bag</div>
      <header className="coffee-nav"><a className="coffee-brand" href="#top"><span className="coffee-sun">☼</span> COMMON GROUND</a><nav aria-label="Main navigation"><a href="#coffee">Our coffee</a><a href="#sourcing">Our sourcing</a><a href="#story">Our story</a></nav><a className="bag-link" href="#coffee">Shop the first roast <span>↗</span></a></header>
      <section className="coffee-hero" id="top" data-workspace-node="hero"><div className="coffee-hero-copy"><p className="eyebrow">GOOD COFFEE, GROWN WITH CARE</p><h1>Make room<br />for <em>better</em><br />mornings.</h1><p>Thoughtful coffee from farms building a gentler future. Roasted fresh, shipped with care.</p><a className="coffee-cta" data-workspace-node="call-to-action" href="#coffee">Meet the first roast <span>↗</span></a><span className="hero-note">ONE ORIGIN · SMALL BATCH · ALWAYS TRACEABLE</span></div><div className="coffee-art" aria-label="Illustrated bag of Common Ground coffee"><div className="sun-disc"/><div className="coffee-bag"><span>COMMON<br/>GROUND</span><i>NO. 01<br/>SIERRA NEVADA</i><b>FRESH<br/>ROASTED</b></div><span className="art-leaf leaf-one"/><span className="art-leaf leaf-two"/><span className="art-caption">COLOMBIA · 1,800M</span></div></section>
      <section className="coffee-note" id="sourcing"><p>Grown with respect.<br/><strong>Roasted for everyday.</strong></p><span>We partner directly with small farms and pay for quality, care and a future worth sharing.</span><span className="note-index">01 / 03</span></section>
      <section className="product-section" id="coffee"><div className="product-heading"><div><p className="eyebrow">THE FIRST POUR</p><h2>Meet your new<br/>daily ritual.</h2></div><p>Sweet citrus, soft cocoa, and a finish that stays kind. A balanced, easygoing cup for wherever the day takes you.</p></div><article className="product-card" data-workspace-node="feature-card"><div className="product-art"><span className="product-bag">CG<br/><small>NO. 01</small></span></div><div className="product-copy"><p className="eyebrow">COLOMBIA · WASHED · MEDIUM ROAST</p><h3>First Light</h3><p>Notes of orange blossom, panela and milk chocolate. Grown by the smallholder families of Sierra Nevada.</p><div className="product-meta"><span>12 oz / 340 g</span><strong>$19</strong></div><a className="coffee-cta" href="#coffee">Get the first bag <span>↗</span></a></div></article></section>
      <footer className="coffee-footer" id="story"><a className="coffee-brand" href="#top"><span className="coffee-sun">☼</span> COMMON GROUND</a><span>GOOD THINGS TAKE ROOT.</span><span>© COMMON GROUND COFFEE</span></footer>
    </main>
  );
}
`;

const COFFEE_CSS = `@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500;1,600&display=swap');
:root{font-family:'DM Sans',sans-serif;color:#33291f;background:#f5f0e5;font-synthesis:none}*{box-sizing:border-box}body{margin:0}.coffee-page{max-width:1280px;margin:auto;background:#f8f4eb}.announcement{padding:9px;text-align:center;background:#24463d;color:#f6edda;font-size:9px;letter-spacing:.08em}.coffee-nav{height:75px;padding:0 5%;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e5dece}.coffee-brand{display:flex;align-items:center;gap:9px;color:#29483f;text-decoration:none;font-size:11px;font-weight:700;letter-spacing:.14em}.coffee-sun{font-size:25px;color:#cc754b}.coffee-nav nav{display:flex;gap:27px}.coffee-nav nav a,.bag-link{color:#6d6254;text-decoration:none;font-size:10px}.bag-link{padding:10px 13px;border:1px solid #b7ae9d;border-radius:3px}.bag-link span{margin-left:10px;color:#c66f45}.coffee-hero{min-height:520px;padding:70px 9%;display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:30px;background:#e9e5d6;overflow:hidden}.coffee-hero-copy{max-width:440px}.eyebrow{margin:0 0 13px;color:#a65d3f;font-size:9px;font-weight:700;letter-spacing:.16em}.coffee-hero h1,.product-heading h2{font:600 clamp(50px,7vw,84px)/.95 'Playfair Display',serif;letter-spacing:-.055em;margin:0}.coffee-hero h1 em{color:#bd6845}.coffee-hero-copy>p:not(.eyebrow){max-width:340px;margin:22px 0;color:#746956;font-size:13px;line-height:1.8}.coffee-cta{display:inline-flex;gap:22px;align-items:center;padding:14px 17px;background:#bd6845;color:#fff6e9;text-decoration:none;font-size:10px;font-weight:700}.hero-note{display:block;margin-top:30px;color:#8a806e;font-size:8px;letter-spacing:.12em}.coffee-art{position:relative;min-height:360px;display:grid;place-items:center}.sun-disc{position:absolute;width:250px;height:250px;border-radius:50%;background:#d8a36b;top:22px;right:8%;opacity:.8}.coffee-bag{z-index:1;width:185px;height:270px;padding:38px 22px 20px;display:flex;flex-direction:column;justify-content:space-between;align-items:center;background:linear-gradient(100deg,#406456,#29483c);color:#f2e5c8;box-shadow:22px 28px 40px #493a2b35;transform:rotate(4deg);text-align:center;clip-path:polygon(4% 0,96% 0,100% 100%,0 100%)}.coffee-bag span{font:700 20px/1.05 'Playfair Display',serif;letter-spacing:.1em}.coffee-bag i{font:normal 8px/1.7 'DM Sans',sans-serif;letter-spacing:.15em}.coffee-bag b{font-size:7px;letter-spacing:.18em}.art-leaf{position:absolute;z-index:2;width:60px;height:105px;border-radius:100% 0 100% 0;background:#8b9b62;transform:rotate(-45deg)}.leaf-one{bottom:50px;left:12%}.leaf-two{top:65px;right:5%;width:43px;height:76px;transform:rotate(35deg);background:#a6ad77}.art-caption{position:absolute;bottom:12px;right:4%;font-size:8px;letter-spacing:.16em;color:#827966}.coffee-note{position:relative;display:grid;grid-template-columns:1.2fr 1fr 80px;align-items:center;gap:30px;padding:45px 9%;border-bottom:1px solid #e4dccb}.coffee-note p{font:500 22px/1.35 'Playfair Display',serif;margin:0}.coffee-note strong{color:#a65d3f}.coffee-note>span:nth-child(2){max-width:360px;color:#817665;font-size:11px;line-height:1.7}.note-index{justify-self:end;color:#a29a88;font-size:9px;letter-spacing:.1em}.product-section{padding:85px 9%}.product-heading{display:flex;align-items:end;justify-content:space-between;gap:30px;margin-bottom:30px}.product-heading h2{font-size:48px}.product-heading>p{max-width:310px;margin:0 0 4px;color:#817665;font-size:11px;line-height:1.7}.product-card{display:grid;grid-template-columns:1fr 1fr;background:#eee8d9}.product-art{min-height:360px;display:grid;place-items:center;background:radial-gradient(ellipse,#d1a86b,#e2d7bd 65%)}.product-bag{width:125px;height:185px;padding:38px 16px;background:#395c4c;color:#f5e7c8;text-align:center;font:700 31px 'Playfair Display',serif;box-shadow:12px 18px 25px #493a2b2e;transform:rotate(-5deg)}.product-bag small{font:8px 'DM Sans',sans-serif;letter-spacing:.2em}.product-copy{padding:42px;align-self:center}.product-copy h3{margin:0 0 13px;font:600 34px 'Playfair Display',serif}.product-copy>p:not(.eyebrow){max-width:350px;color:#817665;font-size:11px;line-height:1.8}.product-meta{display:flex;justify-content:space-between;margin:24px 0 18px;padding-top:15px;border-top:1px solid #d9d0bd;color:#736957;font-size:10px}.product-meta strong{color:#33291f;font-size:14px}.coffee-footer{display:flex;justify-content:space-between;align-items:center;padding:25px 9%;border-top:1px solid #e5dece;color:#938a78;font-size:8px;letter-spacing:.13em}.coffee-footer .coffee-brand{font-size:9px}body[data-workspace-selecting='true'] [data-workspace-node]{cursor:crosshair}body[data-workspace-selecting='true'] [data-workspace-hover='true']{outline:2px solid #cf794f;outline-offset:4px}@media(max-width:700px){.coffee-nav{padding:0 18px}.coffee-nav nav{display:none}.coffee-hero{padding:55px 25px 30px;grid-template-columns:1fr}.coffee-art{min-height:270px}.sun-disc{width:190px;height:190px}.coffee-bag{width:145px;height:215px;padding:30px 15px 16px}.coffee-note{grid-template-columns:1fr;gap:12px;padding:28px 25px}.note-index{justify-self:start}.product-section{padding:55px 20px}.product-heading{align-items:start;flex-direction:column}.product-heading h2{font-size:40px}.product-card{grid-template-columns:1fr}.product-art{min-height:260px}.product-copy{padding:28px}.coffee-footer{padding:22px 18px;gap:12px;flex-wrap:wrap}.bag-link{font-size:0}.bag-link span{font-size:10px;margin:0}}`;

const DASHBOARD_INSPECTOR_CSS = `
:root{--workspace-hero-surface:transparent;--workspace-hero-padding:0px;--workspace-hero-radius:0px;--workspace-feature-card-surface:rgb(255 255 255);--workspace-feature-card-padding:19px;--workspace-feature-card-radius:15px;--workspace-call-to-action-surface:rgb(64 89 220);--workspace-call-to-action-padding:12px;--workspace-call-to-action-radius:10px}
.welcome{background:var(--workspace-hero-surface);padding:var(--workspace-hero-padding);border-radius:var(--workspace-hero-radius)}
.metric-card[data-workspace-node='feature-card']{background:var(--workspace-feature-card-surface);padding:var(--workspace-feature-card-padding);border-radius:var(--workspace-feature-card-radius)}
.primary-button{background:var(--workspace-call-to-action-surface);padding:var(--workspace-call-to-action-padding) 16px;border-radius:var(--workspace-call-to-action-radius)}
@media(max-width:760px){.metric-card[data-workspace-node='feature-card']{padding:max(0px,calc(var(--workspace-feature-card-padding) - 6px))}}
`;

const COFFEE_INSPECTOR_CSS = `
:root{--workspace-hero-surface:rgb(233 229 214);--workspace-hero-padding:70px;--workspace-hero-radius:0px;--workspace-feature-card-surface:rgb(238 232 217);--workspace-feature-card-padding:0px;--workspace-feature-card-radius:0px;--workspace-call-to-action-surface:rgb(189 104 69);--workspace-call-to-action-padding:14px;--workspace-call-to-action-radius:0px}
.coffee-hero{background:var(--workspace-hero-surface);padding:var(--workspace-hero-padding) 9%;border-radius:var(--workspace-hero-radius)}
.product-card{background:var(--workspace-feature-card-surface);padding:var(--workspace-feature-card-padding);border-radius:var(--workspace-feature-card-radius)}
.coffee-cta[data-workspace-node='call-to-action']{background:var(--workspace-call-to-action-surface);padding:var(--workspace-call-to-action-padding) 17px;border-radius:var(--workspace-call-to-action-radius)}
@media(max-width:700px){.coffee-hero{padding:max(0px,calc(var(--workspace-hero-padding) - 15px)) 25px max(0px,calc(var(--workspace-hero-padding) - 40px))}}
`;

export function starterFilesForTemplate(id: WorkspaceStarterTemplateId): ProjectFiles {
  switch (id) {
    case 'team-dashboard':
      return { ...REACT_STARTER_FILES, '/App.js': DASHBOARD_APP, '/styles.css': DASHBOARD_CSS + DASHBOARD_INSPECTOR_CSS };
    case 'coffee-launch':
      return { ...REACT_STARTER_FILES, '/App.js': COFFEE_APP, '/styles.css': COFFEE_CSS + COFFEE_INSPECTOR_CSS };
    case 'designer-portfolio':
    default:
      return { ...REACT_STARTER_FILES };
  }
}

export function isWorkspaceStarterTemplateId(value: string | null): value is WorkspaceStarterTemplateId {
  return WORKSPACE_STARTER_TEMPLATES.some((template) => template.id === value);
}
