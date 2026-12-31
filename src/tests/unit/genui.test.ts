import { describe, expect, it } from 'vitest';
import {
  GENUI_COMPONENT_TYPES,
  GENUI_REFERENCE_SCENARIOS,
  generateReferenceUi,
  migrateGenUiDocument,
  parseGenUiDocument,
  type GenUiDocument,
  type GenUiNode,
} from '../../agents/genui';

function doc(components: unknown, overrides: Record<string, unknown> = {}): unknown {
  return { schemaVersion: 1, id: 'test-doc', components, ...overrides };
}

const MINIMAL_NODES: Record<string, unknown> = {
  text: { type: 'text', key: 'n-text', props: { text: 'Hello' } },
  heading: { type: 'heading', key: 'n-heading', props: { text: 'Title', level: 3 } },
  card: { type: 'card', key: 'n-card', props: { title: 'Card' }, children: [{ type: 'text', key: 'n-card-text', props: { text: 'Inside' } }] },
  metric: { type: 'metric', key: 'n-metric', props: { label: 'Latency', value: 42, unit: 'ms' } },
  form: { type: 'form', key: 'n-form', props: { formId: 'survey' }, children: [{ type: 'input', key: 'n-form-name', props: { name: 'name', label: 'Name' } }] },
  input: { type: 'input', key: 'n-input', props: { name: 'email', label: 'Email', inputType: 'email', required: true } },
  select: { type: 'select', key: 'n-select', props: { name: 'city', label: 'City', options: [{ value: 'kyoto', label: 'Kyoto' }] } },
  table: { type: 'table', key: 'n-table', props: { columns: ['City', 'Price'], rows: [['Kyoto', 120]] } },
  list: { type: 'list', key: 'n-list', props: { items: ['one', 'two'] } },
  tabs: { type: 'tabs', key: 'n-tabs', children: [{ type: 'card', key: 'n-tab-a', props: { title: 'A' }, children: [] }] },
  accordion: { type: 'accordion', key: 'n-accordion', children: [{ type: 'card', key: 'n-acc-a', props: { title: 'A' }, children: [] }] },
  stepper: { type: 'stepper', key: 'n-stepper', props: { steps: ['Start', 'Done'], current: 1 } },
  timeline: { type: 'timeline', key: 'n-timeline', props: { events: [{ title: 'Deployed', at: '2026-12-31' }] } },
  status: { type: 'status', key: 'n-status', props: { label: 'All healthy', tone: 'ok' } },
  chart: { type: 'chart', key: 'n-chart', props: { chartType: 'bar', labels: ['Jan'], values: [3] } },
  approval: { type: 'approval', key: 'n-approval', props: { approvalId: 'book-1', title: 'Book it?', summary: 'Charge the card.' } },
};

describe('genui schema: registry coverage', () => {
  it('the registry is exactly the 16 spec component types', () => {
    expect([...GENUI_COMPONENT_TYPES].sort()).toEqual([
      'accordion', 'approval', 'card', 'chart', 'form', 'heading', 'input', 'list',
      'metric', 'select', 'status', 'stepper', 'table', 'tabs', 'text', 'timeline',
    ]);
  });

  it.each(GENUI_COMPONENT_TYPES)('accepts a minimal valid %s node', (type) => {
    const result = parseGenUiDocument(doc([MINIMAL_NODES[type]]));
    expect(result.ok).toBe(true);
  });
});

describe('genui schema: unsafe corpus is rejected', () => {
  const cases: [string, unknown, RegExp][] = [
    ['unknown component type', doc([{ type: 'script', key: 'a', props: {} }]), /invalid/i],
    ['unknown prop key', doc([{ type: 'text', key: 'a', props: { text: 'x', html: '<b>y</b>' } }]), /invalid/i],
    ['missing key', doc([{ type: 'text', props: { text: 'x' } }]), /invalid/i],
    ['non-string key', doc([{ type: 'text', key: 7, props: { text: 'x' } }]), /invalid/i],
    ['duplicate keys', doc([
      { type: 'text', key: 'dup', props: { text: 'a' } },
      { type: 'text', key: 'dup', props: { text: 'b' } },
    ]), /duplicate/i],
    ['leaf with children', doc([{ type: 'text', key: 'a', props: { text: 'x' }, children: [] }]), /invalid/i],
    ['tabs child not a card', doc([{ type: 'tabs', key: 't', children: [{ type: 'text', key: 'x', props: { text: 'no' } }] }]), /card/i],
    ['unsupported schema version', doc([], { schemaVersion: 2 }), /version/i],
    ['missing schema version', { id: 'x', components: [] }, /version/i],
    ['components not an array', doc('nope'), /invalid/i],
    ['table row width mismatch', doc([{ type: 'table', key: 't', props: { columns: ['a', 'b'], rows: [[1]] } }]), /invalid/i],
    ['chart label/value length mismatch', doc([{ type: 'chart', key: 'c', props: { chartType: 'bar', labels: ['a'], values: [1, 2] } }]), /invalid/i],
    ['stepper current out of range', doc([{ type: 'stepper', key: 's', props: { steps: ['a'], current: 5 } }]), /invalid/i],
    ['bad input name', doc([{ type: 'input', key: 'i', props: { name: '9bad name!', label: 'X' } }]), /invalid/i],
    ['status bad tone', doc([{ type: 'status', key: 's', props: { label: 'x', tone: 'rainbow' } }]), /invalid/i],
    ['text over length cap', doc([{ type: 'text', key: 't', props: { text: 'x'.repeat(1001) } }]), /invalid/i],
  ];

  it.each(cases)('rejects: %s', (_name, input, pattern) => {
    const result = parseGenUiDocument(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(pattern);
  });

  it('rejects nesting deeper than 6', () => {
    let node: unknown = { type: 'text', key: 'leaf', props: { text: 'deep' } };
    for (let i = 0; i < 7; i++) {
      node = { type: 'card', key: `wrap-${i}`, children: [node] };
    }
    const result = parseGenUiDocument(doc([node]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/depth/i);
  });

  it('rejects more than 100 nodes', () => {
    const components = Array.from({ length: 101 }, (_, i) => ({
      type: 'text', key: `t-${i}`, props: { text: 'x' },
    }));
    const result = parseGenUiDocument(doc(components));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/100|too many/i);
  });

  it('rejects oversized payloads and circular input', () => {
    const huge = doc([{ type: 'text', key: 't', props: { text: 'x'.repeat(70_000) } }]);
    expect(parseGenUiDocument(huge).ok).toBe(false);

    const circular: Record<string, unknown> = { type: 'card', key: 'c', children: [] };
    (circular.children as unknown[]).push(circular);
    const result = parseGenUiDocument(doc([circular]));
    expect(result.ok).toBe(false);
  });

  it('migration rejects future versions and passes v1 through', () => {
    expect(migrateGenUiDocument(doc([], { schemaVersion: 99 })).ok).toBe(false);
    const v1 = migrateGenUiDocument(doc([MINIMAL_NODES.text]));
    expect(v1.ok).toBe(true);
    if (v1.ok) expect(v1.document.schemaVersion).toBe(1);
  });
});

/** Test-side invariant walker: every accepted document must stay inside the allowlist + bounds. */
function assertInvariants(document: GenUiDocument): void {
  const keys = new Set<string>();
  let count = 0;
  const walk = (node: GenUiNode, depth: number): void => {
    count += 1;
    expect(GENUI_COMPONENT_TYPES).toContain(node.type);
    expect(depth).toBeLessThanOrEqual(6);
    expect(keys.has(node.key)).toBe(false);
    keys.add(node.key);
    if ('children' in node && node.children) node.children.forEach((child) => walk(child, depth + 1));
  };
  document.components.forEach((node) => walk(node, 1));
  expect(count).toBeLessThanOrEqual(100);
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('genui schema: seeded mutation fuzz', () => {
  it('200 mutations of a kitchen-sink document each reject or validate inside the allowlist', () => {
    const base = doc([
      {
        type: 'card', key: 'root-card', props: { title: 'Root', layout: 'grid' },
        children: [
          { type: 'heading', key: 'h1', props: { text: 'Availability', level: 2 } },
          {
            type: 'form', key: 'f1', props: { formId: 'booking' },
            children: [
              { type: 'input', key: 'in-checkin', props: { name: 'checkIn', label: 'Check-in', inputType: 'date' } },
              { type: 'select', key: 'sel-city', props: { name: 'city', label: 'City', options: [{ value: 'k', label: 'Kyoto' }] } },
            ],
          },
          { type: 'table', key: 'tbl', props: { columns: ['Hotel', 'Price'], rows: [['Ryokan', 120]] } },
          { type: 'status', key: 'st', props: { label: 'Ready', tone: 'ok' } },
        ],
      },
    ]);
    const rand = mulberry32(20261231);
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)] as T;

    const collectPaths = (value: unknown, path: (string | number)[] = [], out: (string | number)[][] = []): (string | number)[][] => {
      out.push(path);
      if (Array.isArray(value)) value.forEach((v, i) => collectPaths(v, [...path, i], out));
      else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => collectPaths(v, [...path, k], out));
      return out;
    };
    const setAt = (root: unknown, path: (string | number)[], value: unknown): void => {
      let cur = root as Record<string, unknown>;
      for (let i = 0; i < path.length - 1; i++) cur = cur[path[i] as string] as Record<string, unknown>;
      cur[path[path.length - 1] as string] = value;
    };
    const deleteAt = (root: unknown, path: (string | number)[]): void => {
      let cur = root as Record<string, unknown>;
      for (let i = 0; i < path.length - 1; i++) cur = cur[path[i] as string] as Record<string, unknown>;
      const last = path[path.length - 1];
      if (Array.isArray(cur)) cur.splice(last as number, 1);
      else delete cur[last as string];
    };

    const chaosValues: unknown[] = [
      null, 42, 'script', '<script>alert(1)</script>', true, [], {},
      'x'.repeat(5000), -1, 1.5, 'javascript:alert(1)', 'https://evil.example',
    ];

    let accepted = 0;
    for (let i = 0; i < 200; i++) {
      const mutated = structuredClone(base) as Record<string, unknown>;
      const paths = collectPaths(mutated).filter((p) => p.length > 0);
      const path = pick(paths);
      const op = Math.floor(rand() * 4);
      const atPath = path.reduce<unknown>((acc, seg) => (
        acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[seg as string] : undefined
      ), mutated);
      if (op === 0) setAt(mutated, path, pick(chaosValues));
      else if (op === 1) deleteAt(mutated, path);
      else if (op === 2) setAt(mutated, path, pick(['text', 'card', 'input', 'script', 'form', '']));
      else if (atPath && typeof atPath === 'object') setAt(mutated, [...path, 'injected'], pick(chaosValues));
      else setAt(mutated, path, pick(chaosValues));

      const result = parseGenUiDocument(mutated);
      if (result.ok) {
        accepted += 1;
        assertInvariants(result.document);
      }
    }
    // Sanity: the fuzzer must not reject absolutely everything (some mutations are benign).
    expect(accepted).toBeGreaterThan(0);
  });
});

describe('genui reference generator (spec §23 scenarios)', () => {
  function flatten(nodes: GenUiNode[]): GenUiNode[] {
    return nodes.flatMap((node) => [
      node,
      ...('children' in node && node.children ? flatten(node.children) : []),
    ]);
  }

  it('generates five valid, deterministic reference interfaces', () => {
    expect(GENUI_REFERENCE_SCENARIOS).toHaveLength(5);
    for (const scenario of GENUI_REFERENCE_SCENARIOS) {
      const generated = generateReferenceUi(scenario);
      expect(parseGenUiDocument(generated).ok).toBe(true);
      expect(generateReferenceUi(scenario)).toEqual(generated);
    }
  });

  it('hotel availability: date form + availability table + confirmation approval', () => {
    const nodes = flatten(generateReferenceUi('hotel-availability').components);
    const form = nodes.find((n) => n.type === 'form');
    expect(form?.type === 'form' && form.props).toMatchObject({ formId: 'booking', mutating: true });
    const inputNames = nodes.filter((n) => n.type === 'input').map((n) => (n.type === 'input' ? n.props.name : ''));
    expect(inputNames).toContain('checkIn');
    expect(inputNames).toContain('checkOut');
    expect(nodes.some((n) => n.type === 'table')).toBe(true);
    const approval = nodes.find((n) => n.type === 'approval');
    expect(approval?.type === 'approval' && approval.props.approvalId).toBe('confirmBooking');
  });

  it('clinic appointment: privacy text + appointment form with select', () => {
    const nodes = flatten(generateReferenceUi('clinic-appointment').components);
    const texts = nodes.filter((n) => n.type === 'text').map((n) => (n.type === 'text' ? n.props.text : ''));
    expect(texts.join(' ')).toMatch(/privacy/i);
    expect(nodes.some((n) => n.type === 'form')).toBe(true);
    expect(nodes.some((n) => n.type === 'select')).toBe(true);
  });

  it('IoT dashboard: metrics, alerts list, timeline and chart', () => {
    const nodes = flatten(generateReferenceUi('iot-dashboard').components);
    expect(nodes.filter((n) => n.type === 'metric').length).toBeGreaterThanOrEqual(2);
    expect(nodes.some((n) => n.type === 'list')).toBe(true);
    expect(nodes.some((n) => n.type === 'timeline')).toBe(true);
    expect(nodes.some((n) => n.type === 'chart')).toBe(true);
    const texts = nodes.filter((n) => n.type === 'text').map((n) => (n.type === 'text' ? n.props.text : ''));
    expect(texts.join(' ')).toMatch(/advisor/i);
  });

  it('support ticket: structured form replaces conversation', () => {
    const nodes = flatten(generateReferenceUi('support-ticket').components);
    const form = nodes.find((n) => n.type === 'form');
    expect(form?.type === 'form' && form.props.formId).toBe('ticket');
    expect(nodes.filter((n) => n.type === 'select').length).toBeGreaterThanOrEqual(1);
  });

  it('GitHub review: summary tabs and approval before mutation', () => {
    const nodes = flatten(generateReferenceUi('github-review').components);
    expect(nodes.some((n) => n.type === 'tabs')).toBe(true);
    const approval = nodes.find((n) => n.type === 'approval');
    expect(approval?.type === 'approval' && approval.props.approvalId).toBe('approveMerge');
  });
});
