import './workspace-capabilities.css';

const CAPABILITIES = [
  {
    id: 'build',
    eyebrow: '01 · CREATE',
    title: 'Plan, then build',
    description: 'Turn a brief into reviewable code changes. Keep each edit visible, reversible, and yours to approve.',
    status: 'Planned',
    tone: 'amber',
  },
  {
    id: 'providers',
    eyebrow: '02 · CHOOSE',
    title: 'AI on your terms',
    description: 'Use the no-card default when available, or optionally bring a provider key. BYOK may incur provider charges and will never be a silent fallback.',
    status: 'Optional · planned',
    tone: 'violet',
  },
  {
    id: 'backend',
    eyebrow: '03 · CONNECT',
    title: 'Bring your backend',
    description: 'Connect your own Supabase project, GitHub repositories, and approved tools with clear permissions and revocable access.',
    status: 'Planned',
    tone: 'teal',
  },
  {
    id: 'preview',
    eyebrow: '04 · SHIP',
    title: 'Preview with confidence',
    description: 'Edit and preview React + Vite today. Additional runtimes, checks, and deployment are gated on support and your approval.',
    status: 'Preview available',
    tone: 'blue',
  },
] as const;

export function CapabilityOverview() {
  return (
    <section className="workspace-capabilities" aria-labelledby="workspace-capabilities-title">
      <div className="workspace-capabilities-heading">
        <div>
          <p className="kicker">One connected workbench</p>
          <h2 id="workspace-capabilities-title" className="type-heading-2">From first idea to a careful launch.</h2>
        </div>
        <p>Clear stages, clear costs, and no changes behind your back.</p>
      </div>
      <div className="workspace-capability-grid">
        {CAPABILITIES.map((capability) => (
          <article className={`workspace-capability-card workspace-capability-card--${capability.tone}`} key={capability.id}>
            <div className="workspace-capability-meta">
              <span className="workspace-capability-eyebrow">{capability.eyebrow}</span>
              <span className={`workspace-capability-status workspace-capability-status--${capability.id === 'preview' ? 'available' : 'planned'}`}>
                <span aria-hidden="true" />{capability.status}
              </span>
            </div>
            <h3>{capability.title}</h3>
            <p>{capability.description}</p>
          </article>
        ))}
      </div>
      <p className="workspace-capabilities-footnote">Provider quotas and third-party prices can change. Optional services are never enabled by default.</p>
    </section>
  );
}
