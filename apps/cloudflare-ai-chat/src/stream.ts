interface StreamEvent {
  text: string;
  done: boolean;
}

function parseData(data: string): StreamEvent {
  const value = data.trim();
  if (value === '[DONE]') return { text: '', done: true };

  let event: unknown;
  try {
    event = JSON.parse(value);
  } catch {
    throw new Error('The model returned an invalid stream event.');
  }

  if (!event || typeof event !== 'object') {
    throw new Error('The model returned an invalid stream event.');
  }

  if ('error' in event) {
    throw new Error('The model could not complete this response.');
  }

  const text = 'response' in event && typeof event.response === 'string' ? event.response : '';
  return { text, done: false };
}

function parseBlock(block: string): StreamEvent {
  const data = block
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');

  return data ? parseData(data) : { text: '', done: false };
}

export async function* readWorkersAiStream(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });

      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const event = parseBlock(block);
        if (event.done) return;
        if (event.text) yield event.text;
      }

      if (done) break;
    }

    if (buffer.trim()) {
      const event = parseBlock(buffer);
      if (!event.done && event.text) yield event.text;
    }
  } finally {
    reader.releaseLock();
  }
}
