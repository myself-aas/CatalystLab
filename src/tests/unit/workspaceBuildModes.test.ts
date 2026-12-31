import { describe, expect, it } from 'vitest';

type PromptContext = {
  prompt: string;
  selectedPaths: string[];
  files: Record<string, string>;
  attachments: File[];
};

async function loadCreatePromptContext() {
  const modules = import.meta.glob<{ createPromptContext: (input: PromptContext) => Promise<PromptContext> }>(
    '../../pages/workspaceBuildModes.ts',
    { eager: true },
  );
  const module = Object.values(modules)[0];
  expect(module?.createPromptContext).toBeTypeOf('function');
  return module!.createPromptContext;
}

describe('createPromptContext', () => {
  it('includes only explicitly selected project files', async () => {
    const createPromptContext = await loadCreatePromptContext();
    const context = await createPromptContext({
      prompt: 'Adjust the header spacing',
      selectedPaths: ['/App.tsx'],
      files: {
        '/App.tsx': 'export default function App() { return <header />; }',
        '/styles.css': 'body { color: black; }',
      },
      attachments: [],
    });

    expect(context.prompt).toBe('Adjust the header spacing');
    expect(context.files).toEqual({ '/App.tsx': 'export default function App() { return <header />; }' });
  });

  it('rejects more attachments than the supported count', async () => {
    const createPromptContext = await loadCreatePromptContext();
    const attachments = Array.from({ length: 6 }, (_, index) => new File([`note ${index}`], `note-${index}.txt`, { type: 'text/plain' }));

    await expect(createPromptContext({ prompt: 'Review these notes', selectedPaths: [], files: {}, attachments }))
      .rejects.toThrow(/up to 5 (files|attachments)/i);
  });

  it('rejects unsupported attachment types before they enter prompt context', async () => {
    const createPromptContext = await loadCreatePromptContext();
    const attachment = new File(['binary'], 'installer.exe', { type: 'application/octet-stream' });

    await expect(createPromptContext({ prompt: 'Review this', selectedPaths: [], files: {}, attachments: [attachment] }))
      .rejects.toThrow(/unsupported attachment type/i);
  });

  it('rejects an attachment larger than the per-file limit', async () => {
    const createPromptContext = await loadCreatePromptContext();
    const attachment = new File([new Uint8Array(1_048_577)], 'reference.txt', { type: 'text/plain' });

    await expect(createPromptContext({ prompt: 'Review this', selectedPaths: [], files: {}, attachments: [attachment] }))
      .rejects.toThrow(/1 MB/i);
  });
});
