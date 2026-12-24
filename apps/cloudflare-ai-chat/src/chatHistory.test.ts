import { describe, expect, it } from 'vitest';
import { CHAT_LIMITS, chatRequestMessages, type ChatMessage } from './chatHistory';

function alternating(length: number): ChatMessage[] {
  return Array.from({ length }, (_, index) => ({ role: index % 2 === 0 ? 'user' : 'assistant', content: `message ${index}` }));
}

describe('chat request history', () => {
  it('keeps the latest user message and valid turns within the Worker cap', () => {
    const messages = alternating(25);
    const selected = chatRequestMessages(messages);
    expect(selected).toHaveLength(19);
    expect(selected[0]).toEqual(messages[6]);
    expect(selected.at(-1)).toEqual(messages[24]);
    expect(selected.every((message, index) => message.role === (index % 2 === 0 ? 'user' : 'assistant'))).toBe(true);
  });

  it('drops empty placeholders and consecutive roles while retaining the newest message', () => {
    const selected = chatRequestMessages([
      { role: 'user', content: 'first' }, { role: 'assistant', content: '' },
      { role: 'user', content: 'retry' }, { role: 'assistant', content: 'answer' }, { role: 'user', content: 'latest' },
    ]);
    expect(selected.map((message) => message.content)).toEqual(['retry', 'answer', 'latest']);
  });

  it('bounds total and individual message lengths without dropping the latest prompt', () => {
    const selected = chatRequestMessages([
      { role: 'user', content: 'x'.repeat(4_000) }, { role: 'assistant', content: 'y'.repeat(4_100) },
      { role: 'user', content: 'z'.repeat(4_000) }, { role: 'assistant', content: 'w'.repeat(4_000) },
      { role: 'user', content: 'latest' },
    ]);
    expect(selected.at(-1)?.content).toBe('latest');
    expect(selected[0].role).toBe('user');
    expect(selected.every((message) => message.content.length <= CHAT_LIMITS.messageLength)).toBe(true);
    expect(selected.reduce((total, message) => total + message.content.length, 0)).toBeLessThanOrEqual(CHAT_LIMITS.totalLength);
  });
});
