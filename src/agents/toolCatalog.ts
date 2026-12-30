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
];

const byId = new Map(TOOL_CATALOG.map((tool) => [tool.id, tool]));

export function toolMeta(id: string): ToolMeta | undefined {
  return byId.get(id);
}
