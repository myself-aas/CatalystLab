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
      default:
        throw new Error(`Unknown mock tool "${toolId}".`);
    }
  },
};
