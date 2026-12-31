import { describe, expect, it } from 'vitest';
import { parseManifest } from '../../agents/manifest';
import { checkManifest } from '../../agents/checkManifest';
import { toolMeta } from '../../agents/toolCatalog';
import { AGENT_TEMPLATES } from '../../agents/templates';

describe('agent templates', () => {
  it('ships the 20-template WS-04 registry, original three first', () => {
    expect(AGENT_TEMPLATES.map((t) => t.id)).toEqual([
      'support-triage', 'hotel-booking', 'device-telemetry',
      'meeting-brief', 'customer-360', 'stock-watch', 'trip-brief', 'doc-drafter',
      'translator', 'faq-answerer', 'device-inspector', 'customer-enrichment',
      'calendar-slot-finder', 'weather-alert', 'reorder-planner', 'stay-shortlist',
      'escalation-summary', 'daily-standup', 'field-report', 'knowledge-briefing',
    ]);
  });

  for (const template of AGENT_TEMPLATES) {
    it(`${template.id}: parses, has no check issues, and sampleInput matches the trigger keys`, () => {
      const parsed = parseManifest(template.manifest);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error('unreachable');
      expect(checkManifest(parsed.manifest)).toEqual([]);
      const trigger = parsed.manifest.workflow.nodes.find((n) => n.kind === 'trigger');
      expect(trigger?.kind).toBe('trigger');
      if (trigger?.kind === 'trigger') {
        expect(Object.keys(template.sampleInput).sort()).toEqual([...trigger.config.inputKeys].sort());
      }
    });
  }

  it('only hotel-booking uses a consequential tool', () => {
    for (const template of AGENT_TEMPLATES) {
      const usesConsequential = template.manifest.workflow.nodes.some(
        (n) => n.kind === 'tool' && (toolMeta(n.config.toolId)?.consequential ?? false),
      );
      expect(usesConsequential, template.id).toBe(template.id === 'hotel-booking');
    }
  });

  it('support-triage routes rejection to the no-ticket output and hotel-booking has no approval node', () => {
    const support = AGENT_TEMPLATES.find((t) => t.id === 'support-triage');
    const rejected = support?.manifest.workflow.edges.find((e) => e.fromPort === 'rejected');
    const target = support?.manifest.workflow.nodes.find((n) => n.id === rejected?.to);
    expect(target?.kind).toBe('output');
    if (target?.kind === 'output') expect(target.config.text).toBe('No ticket was created.');

    const hotel = AGENT_TEMPLATES.find((t) => t.id === 'hotel-booking');
    expect(hotel?.manifest.workflow.nodes.some((n) => n.kind === 'approval')).toBe(false);
  });
});
