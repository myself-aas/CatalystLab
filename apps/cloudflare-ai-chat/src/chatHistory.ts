export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export const CHAT_LIMITS = { messages: 20, messageLength: 4_000, totalLength: 16_000 } as const;

/** Keep the visible transcript intact; send only the newest valid context to Workers AI. */
export function chatRequestMessages(messages: readonly ChatMessage[]): ChatMessage[] {
  const normalized: ChatMessage[] = [];
  for (const message of messages) {
    const content = message.content.trim();
    if (!content) continue;
    const bounded = content.length > CHAT_LIMITS.messageLength
      ? message.role === 'assistant' ? content.slice(0, CHAT_LIMITS.messageLength) : content.slice(-CHAT_LIMITS.messageLength)
      : content;
    if (normalized.at(-1)?.role === message.role) normalized.pop();
    normalized.push({ role: message.role, content: bounded });
  }
  if (normalized.at(-1)?.role !== 'user') return [];

  const selected: ChatMessage[] = [];
  let total = 0;
  for (let index = normalized.length - 1; index >= 0; index -= 1) {
    const message = normalized[index];
    if (selected.length >= CHAT_LIMITS.messages || total + message.content.length > CHAT_LIMITS.totalLength) break;
    selected.unshift(message);
    total += message.content.length;
  }
  if (selected[0]?.role === 'assistant') selected.shift();
  return selected;
}
