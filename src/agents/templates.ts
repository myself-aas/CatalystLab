import type { AgentManifest } from './manifest';

export interface AgentTemplate {
  id: string;
  title: string;
  category: string;
  summary: string;
  manifest: AgentManifest;
  sampleInput: Record<string, string>;
}

function base(overrides: Partial<AgentManifest>): AgentManifest {
  return {
    schemaVersion: 1,
    name: '',
    description: '',
    instructions: '',
    model: { provider: 'stub', modelId: 'stub-1', maxOutputTokens: 1024 },
    tools: [],
    workflow: { nodes: [], edges: [] },
    memory: { mode: 'none' },
    knowledge: { sourceIds: [] },
    channels: ['studio'],
    evaluation: { minPassRate: null },
    deploymentTargets: [],
    permissions: { approverRoles: ['owner', 'editor'] },
    limits: { maxSteps: 20, maxTokens: 10000 },
    ...overrides,
  };
}

const supportTriage: AgentTemplate = {
  id: 'support-triage',
  title: 'Support triage',
  category: 'Customer support',
  summary: 'Searches the knowledge base, drafts a reply, waits for approval, then creates a ticket. Rejection creates nothing.',
  sampleInput: { question: 'How do I reset my password?' },
  manifest: base({
    name: 'Support triage',
    description: 'Drafts a support reply from the knowledge base and creates a ticket only after approval.',
    instructions: 'Use the knowledge-base result to draft a concise, helpful reply. Never invent account details.',
    tools: [
      { toolId: 'kb.search', scopes: ['kb:read'] },
      { toolId: 'ticket.create', scopes: ['ticket:write'] },
    ],
    workflow: {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Support question', position: { x: 0, y: 160 }, config: { inputKeys: ['question'] } },
        { id: 'search', kind: 'tool', label: 'Search knowledge base', position: { x: 220, y: 160 }, config: { toolId: 'kb.search', input: { query: '{{question}}' }, outputKey: 'knowledge' } },
        { id: 'draft', kind: 'llm', label: 'Draft reply', position: { x: 440, y: 160 }, config: { prompt: 'Draft a support reply.\n\nKnowledge: {{knowledge}}\nQuestion: {{question}}', outputKey: 'draft' } },
        { id: 'approve', kind: 'approval', label: 'Approve ticket', position: { x: 660, y: 160 }, config: { message: 'Approve creating a ticket from this draft?' } },
        { id: 'ticket', kind: 'tool', label: 'Create ticket', position: { x: 880, y: 80 }, config: { toolId: 'ticket.create', input: { subject: '{{question}}', body: '{{draft}}' }, outputKey: 'ticket' } },
        { id: 'done', kind: 'output', label: 'Ticket created', position: { x: 1100, y: 80 }, config: { text: 'Ticket created: {{ticket}}' } },
        { id: 'no-ticket', kind: 'output', label: 'No ticket', position: { x: 880, y: 260 }, config: { text: 'No ticket was created.' } },
      ],
      edges: [
        { id: 'e-start-search', from: 'start', fromPort: 'next', to: 'search' },
        { id: 'e-search-draft', from: 'search', fromPort: 'next', to: 'draft' },
        { id: 'e-draft-approve', from: 'draft', fromPort: 'next', to: 'approve' },
        { id: 'e-approve-ticket', from: 'approve', fromPort: 'approved', to: 'ticket' },
        { id: 'e-ticket-done', from: 'ticket', fromPort: 'next', to: 'done' },
        { id: 'e-approve-rejected', from: 'approve', fromPort: 'rejected', to: 'no-ticket' },
      ],
    },
  }),
};

const hotelBooking: AgentTemplate = {
  id: 'hotel-booking',
  title: 'Hotel booking',
  category: 'Travel',
  summary: 'Searches mock hotels for a city and date, then books one. Booking is consequential: the runtime pauses for approval even though the graph has no approval node.',
  sampleInput: { city: 'Kyoto', checkIn: '2027-01-15', guest: 'Ashif Ahmed' },
  manifest: base({
    name: 'Hotel booking',
    description: 'Searches for a hotel and books it after runtime approval.',
    instructions: 'Search using the city and check-in date given, then book the first result for the guest.',
    tools: [
      { toolId: 'hotel.search', scopes: ['hotel:read'] },
      { toolId: 'hotel.book', scopes: ['hotel:book'] },
    ],
    workflow: {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Trip details', position: { x: 0, y: 160 }, config: { inputKeys: ['city', 'checkIn', 'guest'] } },
        { id: 'search', kind: 'tool', label: 'Search hotels', position: { x: 220, y: 160 }, config: { toolId: 'hotel.search', input: { city: '{{city}}', checkIn: '{{checkIn}}' }, outputKey: 'hotel' } },
        { id: 'book', kind: 'tool', label: 'Book hotel', position: { x: 440, y: 160 }, config: { toolId: 'hotel.book', input: { hotelId: '{{hotel}}', guest: '{{guest}}' }, outputKey: 'booking' } },
        { id: 'done', kind: 'output', label: 'Booking confirmed', position: { x: 660, y: 160 }, config: { text: 'Booked: {{booking}}' } },
      ],
      edges: [
        { id: 'e-start-search', from: 'start', fromPort: 'next', to: 'search' },
        { id: 'e-search-book', from: 'search', fromPort: 'next', to: 'book' },
        { id: 'e-book-done', from: 'book', fromPort: 'next', to: 'done' },
      ],
    },
  }),
};

const deviceTelemetry: AgentTemplate = {
  id: 'device-telemetry',
  title: 'Device telemetry',
  category: 'IoT',
  summary: 'Reads mock device telemetry; on an alert status it drafts advice, otherwise it reports the device is operating normally. Read-only.',
  sampleInput: { deviceId: 'pump-001' },
  manifest: base({
    name: 'Device telemetry',
    description: 'Checks mock device telemetry and drafts advice only on an alert.',
    instructions: 'Read the device telemetry. Only advise when the status is an alert; otherwise report normal operation.',
    tools: [{ toolId: 'device.telemetry', scopes: ['device:read'] }],
    workflow: {
      nodes: [
        { id: 'start', kind: 'trigger', label: 'Device', position: { x: 0, y: 160 }, config: { inputKeys: ['deviceId'] } },
        { id: 'telemetry', kind: 'tool', label: 'Read telemetry', position: { x: 220, y: 160 }, config: { toolId: 'device.telemetry', input: { deviceId: '{{deviceId}}' }, outputKey: 'status' } },
        { id: 'check', kind: 'condition', label: 'Status is alert?', position: { x: 440, y: 160 }, config: { left: 'status', op: 'equals', right: 'alert' } },
        { id: 'advice', kind: 'llm', label: 'Draft advice', position: { x: 660, y: 80 }, config: { prompt: 'Give short maintenance advice for this device status: {{status}}', outputKey: 'advice' } },
        { id: 'done-alert', kind: 'output', label: 'Alert advice', position: { x: 880, y: 80 }, config: { text: 'Alert advice: {{advice}}' } },
        { id: 'done-ok', kind: 'output', label: 'Operating normally', position: { x: 660, y: 260 }, config: { text: 'Device is operating normally: {{status}}' } },
      ],
      edges: [
        { id: 'e-start-telemetry', from: 'start', fromPort: 'next', to: 'telemetry' },
        { id: 'e-telemetry-check', from: 'telemetry', fromPort: 'next', to: 'check' },
        { id: 'e-check-true', from: 'check', fromPort: 'true', to: 'advice' },
        { id: 'e-advice-done', from: 'advice', fromPort: 'next', to: 'done-alert' },
        { id: 'e-check-false', from: 'check', fromPort: 'false', to: 'done-ok' },
      ],
    },
  }),
};

export const AGENT_TEMPLATES: readonly AgentTemplate[] = [supportTriage, hotelBooking, deviceTelemetry];
