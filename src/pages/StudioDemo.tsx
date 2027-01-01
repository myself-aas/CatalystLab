import { Link } from 'react-router-dom';
import { AppIcon } from '../components/AppIcon';

/**
 * Public Agent Studio demo surface (checklist item 158, §7 sizing:
 * max 1400px wide, 620–760px tall on desktop). A static preview of the
 * real studio layout — outline, canvas, inspector/run — so visitors can
 * recognize the product before signing in. It is not interactive and
 * makes no live claims; the working studio lives behind sign-in.
 */
const OUTLINE_NODES = [
  { kind: 'Trigger', name: 'New support ticket' },
  { kind: 'Model step', name: 'Classify intent' },
  { kind: 'Model step', name: 'Draft reply' },
  { kind: 'Approval', name: 'Human review' },
  { kind: 'Action', name: 'Send reply' },
] as const;

export function StudioDemo() {
  return (
    <section className="studio-demo-section" aria-labelledby="studio-demo-title">
      <div className="workspace-section-heading">
        <p className="workspace-landing-eyebrow">Agent Studio</p>
        <h2 id="studio-demo-title">Design the agent before it runs.</h2>
        <p className="studio-demo-lede">
          Sketch the workflow as nodes, tune each step in the inspector, then run a
          simulation before anything goes live. This is a preview of the studio —
          <Link to="/studio"> open Agent Studio</Link> to build a real one.
        </p>
      </div>

      <div className="studio-demo-window" aria-hidden="true">
        <div className="studio-demo-topbar">
          <span className="workspace-preview-dots"><i /><i /><i /></span>
          <span>Agent Studio <b>·</b> Support triage <b>·</b> Draft</span>
          <span className="studio-demo-mode"><i />Simulation mode</span>
        </div>

        <div className="studio-demo-body">
          <div className="studio-demo-outline">
            <p className="studio-demo-pane-title">Outline</p>
            {OUTLINE_NODES.map((node, index) => (
              <div
                key={node.name}
                className={`studio-demo-outline-row${index === 1 ? ' is-selected' : ''}`}
              >
                <span>{node.kind}</span>
                <strong>{node.name}</strong>
              </div>
            ))}
          </div>

          <div className="studio-demo-canvas">
            <p className="studio-demo-pane-title">Canvas</p>
            {OUTLINE_NODES.map((node) => (
              <div key={node.name} className="studio-demo-node-wrap">
                <span className="studio-demo-node">{node.name}</span>
              </div>
            ))}
          </div>

          <div className="studio-demo-inspector">
            <p className="studio-demo-pane-title">Inspector</p>
            <strong className="studio-demo-inspector-name">Classify intent</strong>
            <dl>
              <div><dt>Kind</dt><dd>Model step</dd></div>
              <div><dt>Tools</dt><dd>None granted</dd></div>
              <div><dt>Next</dt><dd>Draft reply</dd></div>
            </dl>
            <p className="studio-demo-pane-title">Last run</p>
            <p className="studio-demo-run-line"><i />Finished · 3 steps · simulation</p>
            <p className="studio-demo-run-line is-muted">No live calls were made.</p>
          </div>
        </div>

        <div className="studio-demo-caption">
          <span><AppIcon name="hub" /> Support triage · version 2</span>
          <span>Preview — the real studio needs sign-in</span>
        </div>
      </div>
    </section>
  );
}
