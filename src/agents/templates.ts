import type { AgentManifest, AgentNode } from './manifest';
import { toolMeta } from './toolCatalog';

export interface TemplateIntegrationNeed {
  /** Tool id the template needs (catalogue-stable). */
  toolId: string;
  /** Human label for the required integration. */
  label: string;
  /** Whether the integration is configured in this environment now. */
  available: boolean;
  /** Why it is unavailable (shown when `available` is false). */
  reason?: string;
}

export interface AgentTemplate {
  id: string;
  title: string;
  category: string;
  summary: string;
  manifest: AgentManifest;
  sampleInput: Record<string, string>;
  integrationNeeds: TemplateIntegrationNeed[];
}

/** Mock tools need no live integration; everything is available in-simulation. */
function mockNeed(toolId: string, label: string): TemplateIntegrationNeed {
  return { toolId, label, available: true };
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
  integrationNeeds: [mockNeed('kb.search', 'Knowledge base (mock)'), mockNeed('ticket.create', 'Ticketing (mock)')],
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
  integrationNeeds: [mockNeed('hotel.search', 'Hotel inventory (mock)'), mockNeed('hotel.book', 'Hotel booking (mock)')],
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
  integrationNeeds: [mockNeed('device.telemetry', 'Device telemetry (mock)')],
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

type StepSpec =
  | { kind: 'tool'; id: string; label: string; toolId: string; input: Record<string, string>; outputKey: string }
  | { kind: 'llm'; id: string; label: string; prompt: string; outputKey: string };

/**
 * Builds a linear seeded template (trigger → steps → output). Grants and
 * integration needs are derived from the tool catalog so a seeded template
 * can never drift from the catalog scopes. The three shipped templates above
 * stay hand-written because their graphs branch (approval / condition).
 */
function seeded(spec: {
  id: string;
  title: string;
  category: string;
  summary: string;
  description: string;
  instructions: string;
  triggerLabel: string;
  inputKeys: string[];
  sampleInput: Record<string, string>;
  toolIds: string[];
  steps: StepSpec[];
  outputText: string;
}): AgentTemplate {
  const nodes: AgentNode[] = [
    {
      id: 'start',
      kind: 'trigger',
      label: spec.triggerLabel,
      position: { x: 0, y: 160 },
      config: { inputKeys: spec.inputKeys },
    },
  ];
  spec.steps.forEach((step, index) => {
    const position = { x: 220 * (index + 1), y: 160 };
    if (step.kind === 'tool') {
      nodes.push({
        id: step.id,
        kind: 'tool',
        label: step.label,
        position,
        config: { toolId: step.toolId, input: step.input, outputKey: step.outputKey },
      });
    } else {
      nodes.push({
        id: step.id,
        kind: 'llm',
        label: step.label,
        position,
        config: { prompt: step.prompt, outputKey: step.outputKey },
      });
    }
  });
  nodes.push({
    id: 'done',
    kind: 'output',
    label: 'Result',
    position: { x: 220 * (spec.steps.length + 1), y: 160 },
    config: { text: spec.outputText },
  });
  const chain = ['start', ...spec.steps.map((step) => step.id), 'done'];
  const edges = chain.slice(0, -1).map((from, index) => {
    const to = chain[index + 1] ?? '';
    return { id: `e-${from}-${to}`, from, fromPort: 'next', to };
  });
  return {
    id: spec.id,
    title: spec.title,
    category: spec.category,
    summary: spec.summary,
    sampleInput: spec.sampleInput,
    integrationNeeds: spec.toolIds.map((toolId) =>
      mockNeed(toolId, `${toolMeta(toolId)?.title ?? toolId} (mock)`),
    ),
    manifest: base({
      name: spec.title,
      description: spec.description,
      instructions: spec.instructions,
      tools: spec.toolIds.map((toolId) => ({ toolId, scopes: [...(toolMeta(toolId)?.scopes ?? [])] })),
      workflow: { nodes, edges },
    }),
  };
}

const meetingBrief = seeded({
  id: 'meeting-brief',
  title: 'Meeting brief',
  category: 'Scheduling',
  summary: 'Reads the calendar for a date and summarizes the agenda for a topic into a short brief.',
  description: 'Summarizes the calendar agenda for a date into a meeting brief.',
  instructions: 'Summarize the events for the topic into a concise agenda brief. Stick to the events listed.',
  triggerLabel: 'Brief request',
  inputKeys: ['date', 'topic'],
  sampleInput: { date: '2027-01-15', topic: 'Design review' },
  toolIds: ['calendar.list'],
  steps: [
    { kind: 'tool', id: 'events', label: 'List events', toolId: 'calendar.list', input: { date: '{{date}}' }, outputKey: 'events' },
    { kind: 'llm', id: 'summarize', label: 'Summarize agenda', prompt: 'Write a short brief for {{topic}} on {{date}} from these events:\n\n{{events}}', outputKey: 'brief' },
  ],
  outputText: 'Brief: {{brief}}',
});

const customer360 = seeded({
  id: 'customer-360',
  title: 'Customer 360',
  category: 'Sales',
  summary: 'Builds a 360-degree view of a customer from the CRM record and the knowledge base.',
  description: 'Combines a CRM lookup with knowledge-base history into an account overview.',
  instructions: 'Write a concise account overview from the customer record and history. Do not invent details.',
  triggerLabel: 'Customer',
  inputKeys: ['customerId'],
  sampleInput: { customerId: 'cust-1001' },
  toolIds: ['crm.lookup', 'kb.search'],
  steps: [
    { kind: 'tool', id: 'lookup', label: 'Look up customer', toolId: 'crm.lookup', input: { customerId: '{{customerId}}' }, outputKey: 'customer' },
    { kind: 'tool', id: 'history', label: 'Search history', toolId: 'kb.search', input: { query: '{{customerId}}' }, outputKey: 'history' },
    { kind: 'llm', id: 'overview', label: 'Write overview', prompt: 'Write an account overview for this customer:\n\nCustomer: {{customer}}\nHistory: {{history}}', outputKey: 'overview' },
  ],
  outputText: 'Overview: {{overview}}',
});

const stockWatch = seeded({
  id: 'stock-watch',
  title: 'Stock watch',
  category: 'Inventory',
  summary: 'Checks stock for a SKU and assesses whether a reorder is needed.',
  description: 'Checks inventory for a SKU and assesses reorder need.',
  instructions: 'Assess the stock result and say whether a reorder is needed, briefly.',
  triggerLabel: 'SKU check',
  inputKeys: ['sku'],
  sampleInput: { sku: 'widget-42' },
  toolIds: ['inventory.check'],
  steps: [
    { kind: 'tool', id: 'check', label: 'Check inventory', toolId: 'inventory.check', input: { sku: '{{sku}}' }, outputKey: 'stock' },
    { kind: 'llm', id: 'assess', label: 'Assess stock', prompt: 'Assess this stock result for {{sku}}:\n\n{{stock}}', outputKey: 'assessment' },
  ],
  outputText: 'Assessment: {{assessment}}',
});

const tripBrief = seeded({
  id: 'trip-brief',
  title: 'Trip brief',
  category: 'Travel',
  summary: 'Looks up the forecast for a city and writes a planning brief for the trip dates.',
  description: 'Uses the weather forecast for a city to write a trip planning brief.',
  instructions: 'Write a short packing and planning brief from the forecast. Mention the dates given.',
  triggerLabel: 'Trip',
  inputKeys: ['city', 'checkIn'],
  sampleInput: { city: 'Kyoto', checkIn: '2027-01-15' },
  toolIds: ['weather.lookup'],
  steps: [
    { kind: 'tool', id: 'forecast', label: 'Look up weather', toolId: 'weather.lookup', input: { city: '{{city}}' }, outputKey: 'forecast' },
    { kind: 'llm', id: 'plan', label: 'Write trip brief', prompt: 'Write a trip brief for {{city}} starting {{checkIn}} from this forecast:\n\n{{forecast}}', outputKey: 'plan' },
  ],
  outputText: 'Trip brief: {{plan}}',
});

const docDrafter = seeded({
  id: 'doc-drafter',
  title: 'Doc drafter',
  category: 'Content',
  summary: 'Drafts a document from notes and stores the result as a new internal document.',
  description: 'Turns notes into a structured internal document.',
  instructions: 'Structure the notes into a clear internal document with headings.',
  triggerLabel: 'Document request',
  inputKeys: ['title', 'notes'],
  sampleInput: { title: 'Launch notes', notes: 'Ship the beta, then announce pricing.' },
  toolIds: ['docs.create'],
  steps: [
    { kind: 'llm', id: 'draft', label: 'Draft document', prompt: 'Draft a document titled {{title}} from these notes:\n\n{{notes}}', outputKey: 'draft' },
    { kind: 'tool', id: 'save', label: 'Create document', toolId: 'docs.create', input: { title: '{{title}}' }, outputKey: 'doc' },
  ],
  outputText: 'Document: {{doc}}\n\n{{draft}}',
});

const translator = seeded({
  id: 'translator',
  title: 'Translator',
  category: 'Communication',
  summary: 'Translates text into a target language and polishes the wording.',
  description: 'Translates a piece of text into the requested target language.',
  instructions: 'Keep the meaning faithful and the wording natural in the target language.',
  triggerLabel: 'Text to translate',
  inputKeys: ['text', 'targetLanguage'],
  sampleInput: { text: 'See you tomorrow morning.', targetLanguage: 'Spanish' },
  toolIds: ['translate.text'],
  steps: [
    { kind: 'tool', id: 'translate', label: 'Translate text', toolId: 'translate.text', input: { text: '{{text}}', targetLanguage: '{{targetLanguage}}' }, outputKey: 'translation' },
    { kind: 'llm', id: 'polish', label: 'Polish translation', prompt: 'Polish this {{targetLanguage}} translation for natural wording:\n\n{{translation}}', outputKey: 'polished' },
  ],
  outputText: 'Translation: {{polished}}',
});

const faqAnswerer = seeded({
  id: 'faq-answerer',
  title: 'FAQ answerer',
  category: 'Customer support',
  summary: 'Answers a question from the knowledge base.',
  description: 'Answers a question using only the knowledge base.',
  instructions: 'Answer the question from the knowledge-base result. If it is not covered, say so.',
  triggerLabel: 'Question',
  inputKeys: ['question'],
  sampleInput: { question: 'How do I change my plan?' },
  toolIds: ['kb.search'],
  steps: [
    { kind: 'tool', id: 'search', label: 'Search knowledge base', toolId: 'kb.search', input: { query: '{{question}}' }, outputKey: 'knowledge' },
    { kind: 'llm', id: 'answer', label: 'Answer question', prompt: 'Answer this question using the knowledge-base result:\n\nQuestion: {{question}}\nKnowledge: {{knowledge}}', outputKey: 'answer' },
  ],
  outputText: 'Answer: {{answer}}',
});

const deviceInspector = seeded({
  id: 'device-inspector',
  title: 'Device inspector',
  category: 'IoT',
  summary: 'Reads a device reading and writes a short inspection note.',
  description: 'Writes a short inspection note from a device reading.',
  instructions: 'Write a brief inspection note describing the reading and anything unusual.',
  triggerLabel: 'Device',
  inputKeys: ['deviceId'],
  sampleInput: { deviceId: 'pump-002' },
  toolIds: ['device.telemetry'],
  steps: [
    { kind: 'tool', id: 'reading', label: 'Read device telemetry', toolId: 'device.telemetry', input: { deviceId: '{{deviceId}}' }, outputKey: 'status' },
    { kind: 'llm', id: 'inspect', label: 'Inspect reading', prompt: 'Write a brief inspection note for this device reading:\n\n{{status}}', outputKey: 'inspection' },
  ],
  outputText: 'Inspection: {{inspection}}',
});

const customerEnrichment = seeded({
  id: 'customer-enrichment',
  title: 'Customer enrichment',
  category: 'Sales',
  summary: 'Enriches a customer record into a brief stored as a document.',
  description: 'Turns a CRM record into an enriched customer brief document.',
  instructions: 'Write an enriched brief from the customer record. Keep facts from the record only.',
  triggerLabel: 'Customer',
  inputKeys: ['customerId'],
  sampleInput: { customerId: 'cust-2002' },
  toolIds: ['crm.lookup', 'docs.create'],
  steps: [
    { kind: 'tool', id: 'lookup', label: 'Look up customer', toolId: 'crm.lookup', input: { customerId: '{{customerId}}' }, outputKey: 'customer' },
    { kind: 'llm', id: 'enrich', label: 'Enrich profile', prompt: 'Write an enriched customer brief from this record:\n\n{{customer}}', outputKey: 'profile' },
    { kind: 'tool', id: 'save', label: 'Create document', toolId: 'docs.create', input: { title: 'Customer brief {{customerId}}' }, outputKey: 'doc' },
  ],
  outputText: 'Document: {{doc}}\n\n{{profile}}',
});

const calendarSlotFinder = seeded({
  id: 'calendar-slot-finder',
  title: 'Calendar slot finder',
  category: 'Scheduling',
  summary: 'Finds a free slot for a topic on a given date from the calendar.',
  description: 'Scans a day calendar and proposes a free slot for a topic.',
  instructions: 'Propose a free time slot for the topic based only on the listed events.',
  triggerLabel: 'Slot request',
  inputKeys: ['date', 'topic'],
  sampleInput: { date: '2027-01-16', topic: 'Sprint planning' },
  toolIds: ['calendar.list'],
  steps: [
    { kind: 'tool', id: 'events', label: 'List events', toolId: 'calendar.list', input: { date: '{{date}}' }, outputKey: 'events' },
    { kind: 'llm', id: 'find', label: 'Find a slot', prompt: 'Find a free slot for {{topic}} on {{date}} from these events:\n\n{{events}}', outputKey: 'slot' },
  ],
  outputText: 'Suggested slot: {{slot}}',
});

const weatherAlert = seeded({
  id: 'weather-alert',
  title: 'Weather alert',
  category: 'Operations',
  summary: 'Writes a weather alert for a city from the forecast.',
  description: 'Turns a city forecast into a short weather alert.',
  instructions: 'Write a clear weather alert from the forecast, naming the city and conditions.',
  triggerLabel: 'City',
  inputKeys: ['city'],
  sampleInput: { city: 'Dhaka' },
  toolIds: ['weather.lookup'],
  steps: [
    { kind: 'tool', id: 'forecast', label: 'Look up weather', toolId: 'weather.lookup', input: { city: '{{city}}' }, outputKey: 'forecast' },
    { kind: 'llm', id: 'alert', label: 'Write alert', prompt: 'Write a weather alert for {{city}} from this forecast:\n\n{{forecast}}', outputKey: 'alert' },
  ],
  outputText: 'Weather alert: {{alert}}',
});

const reorderPlanner = seeded({
  id: 'reorder-planner',
  title: 'Reorder planner',
  category: 'Inventory',
  summary: 'Plans a reorder for a SKU and stores the plan as a document.',
  description: 'Assesses stock for a SKU and stores a reorder plan as a document.',
  instructions: 'Write a reorder plan from the stock result, including the SKU.',
  triggerLabel: 'SKU',
  inputKeys: ['sku'],
  sampleInput: { sku: 'widget-low' },
  toolIds: ['inventory.check', 'docs.create'],
  steps: [
    { kind: 'tool', id: 'check', label: 'Check inventory', toolId: 'inventory.check', input: { sku: '{{sku}}' }, outputKey: 'stock' },
    { kind: 'llm', id: 'plan', label: 'Plan reorder', prompt: 'Write a reorder plan for {{sku}} from this stock result:\n\n{{stock}}', outputKey: 'plan' },
    { kind: 'tool', id: 'save', label: 'Create document', toolId: 'docs.create', input: { title: 'Reorder plan {{sku}}' }, outputKey: 'doc' },
  ],
  outputText: 'Document: {{doc}}\n\n{{plan}}',
});

const stayShortlist = seeded({
  id: 'stay-shortlist',
  title: 'Stay shortlist',
  category: 'Travel',
  summary: 'Shortlists places to stay for a city and check-in date.',
  description: 'Compares stay options for a city and check-in date into a shortlist.',
  instructions: 'Shortlist the best-fitting options from the results. Do not invent places.',
  triggerLabel: 'Stay request',
  inputKeys: ['city', 'checkIn'],
  sampleInput: { city: 'Kyoto', checkIn: '2027-01-15' },
  toolIds: ['hotel.search'],
  steps: [
    { kind: 'tool', id: 'options', label: 'Search stays', toolId: 'hotel.search', input: { city: '{{city}}', checkIn: '{{checkIn}}' }, outputKey: 'options' },
    { kind: 'llm', id: 'shortlist', label: 'Shortlist stays', prompt: 'Shortlist the best options to stay in {{city}} from {{checkIn}}:\n\n{{options}}', outputKey: 'shortlist' },
  ],
  outputText: 'Shortlist: {{shortlist}}',
});

const escalationSummary = seeded({
  id: 'escalation-summary',
  title: 'Escalation summary',
  category: 'Customer support',
  summary: 'Summarizes a support question and its knowledge-base context into a stored document.',
  description: 'Writes an escalation summary document from a question and knowledge-base context.',
  instructions: 'Summarize the question and the relevant knowledge-base context into a clear document.',
  triggerLabel: 'Question',
  inputKeys: ['question'],
  sampleInput: { question: 'The export button does nothing' },
  toolIds: ['kb.search', 'docs.create'],
  steps: [
    { kind: 'tool', id: 'search', label: 'Search knowledge base', toolId: 'kb.search', input: { query: '{{question}}' }, outputKey: 'knowledge' },
    { kind: 'llm', id: 'summarize', label: 'Summarize escalation', prompt: 'Summarize this support question with its context:\n\nQuestion: {{question}}\nKnowledge: {{knowledge}}', outputKey: 'summary' },
    { kind: 'tool', id: 'save', label: 'Create document', toolId: 'docs.create', input: { title: 'Escalation summary' }, outputKey: 'doc' },
  ],
  outputText: 'Document: {{doc}}\n\n{{summary}}',
});

const dailyStandup = seeded({
  id: 'daily-standup',
  title: 'Daily standup',
  category: 'Scheduling',
  summary: "Turns a day's calendar into standup notes stored as a document.",
  description: 'Converts calendar events into standup notes saved as a document.',
  instructions: 'Write brief standup notes from the listed events, grouped by person when possible.',
  triggerLabel: 'Date',
  inputKeys: ['date'],
  sampleInput: { date: '2027-01-15' },
  toolIds: ['calendar.list', 'docs.create'],
  steps: [
    { kind: 'tool', id: 'events', label: 'List events', toolId: 'calendar.list', input: { date: '{{date}}' }, outputKey: 'events' },
    { kind: 'llm', id: 'notes', label: 'Write standup notes', prompt: 'Write standup notes for {{date}} from these events:\n\n{{events}}', outputKey: 'notes' },
    { kind: 'tool', id: 'save', label: 'Create document', toolId: 'docs.create', input: { title: 'Standup {{date}}' }, outputKey: 'doc' },
  ],
  outputText: 'Document: {{doc}}\n\n{{notes}}',
});

const fieldReport = seeded({
  id: 'field-report',
  title: 'Field report',
  category: 'Operations',
  summary: 'Combines a device reading with local weather into a field report.',
  description: 'Joins a device reading and the local forecast into one field report.',
  instructions: 'Write a field report combining the device reading and the weather. Keep it factual.',
  triggerLabel: 'Field visit',
  inputKeys: ['deviceId', 'city'],
  sampleInput: { deviceId: 'pump-007', city: 'Sylhet' },
  toolIds: ['device.telemetry', 'weather.lookup'],
  steps: [
    { kind: 'tool', id: 'reading', label: 'Read device telemetry', toolId: 'device.telemetry', input: { deviceId: '{{deviceId}}' }, outputKey: 'status' },
    { kind: 'tool', id: 'forecast', label: 'Look up weather', toolId: 'weather.lookup', input: { city: '{{city}}' }, outputKey: 'forecast' },
    { kind: 'llm', id: 'report', label: 'Write field report', prompt: 'Write a field report for this reading and forecast:\n\nReading: {{status}}\nWeather: {{forecast}}', outputKey: 'report' },
  ],
  outputText: 'Field report: {{report}}',
});

const knowledgeBriefing = seeded({
  id: 'knowledge-briefing',
  title: 'Knowledge briefing',
  category: 'Content',
  summary: 'Writes a briefing document from knowledge-base results for a query.',
  description: 'Turns knowledge-base results into a briefing document.',
  instructions: 'Write a briefing from the knowledge-base results. Cite the key points, invent nothing.',
  triggerLabel: 'Query',
  inputKeys: ['query'],
  sampleInput: { query: 'onboarding process' },
  toolIds: ['kb.search', 'docs.create'],
  steps: [
    { kind: 'tool', id: 'search', label: 'Search knowledge base', toolId: 'kb.search', input: { query: '{{query}}' }, outputKey: 'knowledge' },
    { kind: 'llm', id: 'briefing', label: 'Write briefing', prompt: 'Write a briefing for {{query}} from these results:\n\n{{knowledge}}', outputKey: 'briefing' },
    { kind: 'tool', id: 'save', label: 'Create document', toolId: 'docs.create', input: { title: 'Briefing: {{query}}' }, outputKey: 'doc' },
  ],
  outputText: 'Document: {{doc}}\n\n{{briefing}}',
});

export const AGENT_TEMPLATES: readonly AgentTemplate[] = [
  supportTriage,
  hotelBooking,
  deviceTelemetry,
  meetingBrief,
  customer360,
  stockWatch,
  tripBrief,
  docDrafter,
  translator,
  faqAnswerer,
  deviceInspector,
  customerEnrichment,
  calendarSlotFinder,
  weatherAlert,
  reorderPlanner,
  stayShortlist,
  escalationSummary,
  dailyStandup,
  fieldReport,
  knowledgeBriefing,
];
