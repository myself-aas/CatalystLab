/** Browser-safe tool metadata. Every tool in Plan 01 is a mock; no live integration exists yet. */
export interface ToolMeta {
  id: string;
  title: string;
  description: string;
  scopes: readonly string[];
  consequential: boolean;
  mode: 'mock';
  inputKeys: readonly string[];
}

export const TOOL_CATALOG: readonly ToolMeta[] = [
  {
    id: 'kb.search',
    title: 'Search knowledge base',
    description: 'Searches the mock knowledge base and returns a one-sentence article.',
    scopes: ['kb:read'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['query'],
  },
  {
    id: 'ticket.create',
    title: 'Create support ticket',
    description: 'Creates a mock support ticket from a subject and body.',
    scopes: ['ticket:write'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['subject', 'body'],
  },
  {
    id: 'hotel.search',
    title: 'Search hotels',
    description: 'Searches mock hotels for a city and check-in date.',
    scopes: ['hotel:read'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['city', 'checkIn'],
  },
  {
    id: 'hotel.book',
    title: 'Book hotel',
    description: 'Books a mock hotel for a guest. Consequential: the runtime requires approval first.',
    scopes: ['hotel:book'],
    consequential: true,
    mode: 'mock',
    inputKeys: ['hotelId', 'guest'],
  },
  {
    id: 'device.telemetry',
    title: 'Read device telemetry',
    description: 'Reads mock telemetry for a device. Read-only.',
    scopes: ['device:read'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['deviceId'],
  },
  {
    id: 'calendar.list',
    title: 'List calendar events',
    description: 'Lists mock calendar events for a date. Read-only.',
    scopes: ['calendar:read'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['date'],
  },
  {
    id: 'crm.lookup',
    title: 'Look up customer',
    description: 'Looks up a mock CRM customer record. Read-only.',
    scopes: ['crm:read'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['customerId'],
  },
  {
    id: 'inventory.check',
    title: 'Check inventory',
    description: 'Checks mock stock levels for a SKU. Read-only.',
    scopes: ['inventory:read'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['sku'],
  },
  {
    id: 'weather.lookup',
    title: 'Look up weather',
    description: 'Returns a deterministic mock forecast for a city. Read-only.',
    scopes: ['weather:read'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['city'],
  },
  {
    id: 'translate.text',
    title: 'Translate text',
    description: 'Marks mock text with a target language (no real translation).',
    scopes: ['translate:use'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['text', 'targetLanguage'],
  },
  {
    id: 'docs.create',
    title: 'Create document',
    description: 'Creates a mock internal document. Internal write, no external send.',
    scopes: ['docs:write'],
    consequential: false,
    mode: 'mock',
    inputKeys: ['title'],
  },
];

const byId = new Map(TOOL_CATALOG.map((tool) => [tool.id, tool]));

export function toolMeta(id: string): ToolMeta | undefined {
  return byId.get(id);
}
