/**
 * Tool execution for simulation runs. Every Plan 01 tool is a mock with
 * fixed, deterministic output; the runtime enforces approval and idempotency
 * around these calls, never the tools themselves.
 */
export class RetryableToolError extends Error {
  constructor(message = 'Retryable tool failure.') {
    super(message);
    this.name = 'RetryableToolError';
  }
}

export interface ToolRuntime {
  call(
    toolId: string,
    input: Record<string, string>,
    ctx: { idempotencyKey: string },
  ): Promise<string>;
}

export const mockTools: ToolRuntime = {
  async call(toolId, input) {
    switch (toolId) {
      case 'kb.search':
        return 'Password resets happen in account settings under Security.';
      case 'ticket.create':
        return 'TICKET-1001';
      case 'hotel.search':
        return 'hotel-001';
      case 'hotel.book':
        return 'BOOKING-1001';
      case 'device.telemetry':
        return (input.deviceId ?? '').endsWith('-alert') ? 'alert' : 'ok';
      case 'calendar.list':
        return `Events on ${input.date ?? 'today'}: standup 09:00, design review 14:00.`;
      case 'crm.lookup':
        return `Customer ${input.customerId ?? 'unknown'}: account active, tier standard.`;
      case 'inventory.check':
        return (input.sku ?? '').toLowerCase().includes('low')
          ? `Low stock for ${input.sku} — reorder suggested.`
          : `In stock: ${input.sku}.`;
      case 'weather.lookup': {
        const city = input.city ?? 'unknown';
        const seed = [...city].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
        const conditions = ['clear', 'light rain', 'cloudy', 'sunny'];
        return `Weather in ${city}: ${conditions[seed % conditions.length]}, ${8 + (seed % 15)}C.`;
      }
      case 'translate.text':
        return `[${input.targetLanguage ?? 'target'}] ${input.text ?? ''}`;
      case 'docs.create': {
        const title = input.title ?? 'Untitled';
        const seed = [...title].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
        return `DOC-${1000 + (seed % 900)}: ${title}`;
      }
      default:
        throw new Error(`Unknown mock tool "${toolId}".`);
    }
  },
};
