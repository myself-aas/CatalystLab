import { describe, expect, it } from 'vitest';
import { readWorkersAiStream } from './stream';

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      controller.close();
    },
  });
}

describe('Workers AI event stream reader', () => {
  it('joins response text across streamed events', async () => {
    const output: string[] = [];
    for await (const text of readWorkersAiStream(streamOf(
      'data: {"response":"Hello"}\n\n',
      'data: {"response":" there"}\n\n',
      'data: [DONE]\n\n',
    ))) {
      output.push(text);
    }

    expect(output.join('')).toBe('Hello there');
  });

  it('handles event boundaries split across byte chunks', async () => {
    const output: string[] = [];
    for await (const text of readWorkersAiStream(streamOf(
      'data: {"response":"split',
      ' event"}\n\n',
    ))) {
      output.push(text);
    }

    expect(output.join('')).toBe('split event');
  });

  it('surfaces provider stream errors', async () => {
    await expect(async () => {
      for await (const _text of readWorkersAiStream(streamOf('data: {"error":"unavailable"}\n\n'))) {
        // Consume the stream to trigger its error.
      }
    }).rejects.toThrow('The model could not complete this response.');
  });
});
