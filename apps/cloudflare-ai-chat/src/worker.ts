import { CHAT_LIMITS, type ChatMessage } from './chatHistory';
import { isModelId, type ModelId } from './models';

export type { ChatMessage } from './chatHistory';

interface ChatInput {
  model: ModelId;
  messages: ChatMessage[];
}

export interface WorkerBindings {
  AI: {
    run(
      model: string,
      input: { messages: ChatMessage[]; stream: true; max_tokens: number },
    ): Promise<ReadableStream<Uint8Array>>;
  };
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

const MAX_BODY_BYTES = 24 * 1024;
const MAX_MESSAGES = CHAT_LIMITS.messages;
const MAX_MESSAGE_LENGTH = CHAT_LIMITS.messageLength;
const MAX_TOTAL_LENGTH = CHAT_LIMITS.totalLength;
const MAX_OUTPUT_TOKENS = 1_024;

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

class BodyTooLargeError extends Error {}

async function readLimitedBody(request: Request): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return '';

  const chunks: Uint8Array[] = [];
  let byteLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    byteLength += value.byteLength;
    if (byteLength > MAX_BODY_BYTES) {
      void reader.cancel();
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }

  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

function parseChatInput(value: unknown): ChatInput | null {
  if (!value || typeof value !== 'object') return null;

  const input = value as Record<string, unknown>;
  if (!isModelId(input.model) || !Array.isArray(input.messages)) return null;
  if (input.messages.length === 0 || input.messages.length > MAX_MESSAGES) return null;

  let totalLength = 0;
  const messages: ChatMessage[] = [];
  for (const message of input.messages) {
    if (!message || typeof message !== 'object') return null;

    const candidate = message as Record<string, unknown>;
    if (candidate.role !== 'user' && candidate.role !== 'assistant') return null;
    if (typeof candidate.content !== 'string' || candidate.content.trim().length === 0) return null;
    if (candidate.content.length > MAX_MESSAGE_LENGTH) return null;

    totalLength += candidate.content.length;
    if (totalLength > MAX_TOTAL_LENGTH) return null;
    messages.push({ role: candidate.role, content: candidate.content });
  }

  if (messages[messages.length - 1]?.role !== 'user') return null;
  return { model: input.model, messages };
}

async function handleChatRequest(request: Request, env: WorkerBindings): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(null, {
      status: 405,
      headers: { Allow: 'POST' },
    });
  }

  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return jsonError('Send a JSON request body.', 415);
  }

  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonError('The request is too large.', 413);
  }

  let rawBody: string;
  try {
    rawBody = await readLimitedBody(request);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return jsonError('The request is too large.', 413);
    throw error;
  }

  let value: unknown;
  try {
    value = JSON.parse(rawBody);
  } catch {
    return jsonError('The request body must be valid JSON.', 400);
  }

  const input = parseChatInput(value);
  if (!input) {
    return jsonError('Choose a supported model and provide a valid conversation.', 400);
  }

  try {
    const stream = await env.AI.run(input.model, {
      messages: input.messages,
      stream: true,
      max_tokens: MAX_OUTPUT_TOKENS,
    });

    return new Response(stream, {
      headers: {
        'Cache-Control': 'no-cache, no-transform',
        'Content-Type': 'text/event-stream; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    console.error('Workers AI failed to start the response stream.');
    return jsonError('The model is temporarily unavailable. Please try again.', 502);
  }
}

const worker = {
  fetch(request: Request, env: WorkerBindings): Promise<Response> {
    if (new URL(request.url).pathname === '/api/chat') {
      return handleChatRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};

export default worker;
