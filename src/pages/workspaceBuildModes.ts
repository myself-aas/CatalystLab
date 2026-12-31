import type { ProjectFiles } from './workspaceTemplates';

export type BuildMode = 'plan' | 'build';

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 3 * 1024 * 1024;
const ALLOWED_ATTACHMENT_TYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/css',
  'text/html',
  'text/javascript',
  'application/javascript',
  'application/json',
  'application/xml',
]);

export async function createPromptContext(input: {
  prompt: string;
  selectedPaths: string[];
  files: ProjectFiles;
  attachments: File[];
}): Promise<{ prompt: string; files: ProjectFiles; attachments: File[] }> {
  if (input.attachments.length > MAX_ATTACHMENTS) {
    throw new Error(`Attach up to ${MAX_ATTACHMENTS} files at a time.`);
  }

  let totalBytes = 0;
  for (const attachment of input.attachments) {
    if (!ALLOWED_ATTACHMENT_TYPES.has(attachment.type)) {
      throw new Error(`Unsupported attachment type: ${attachment.name}. Choose a text, code, or JSON file.`);
    }
    if (attachment.size > MAX_ATTACHMENT_BYTES) {
      throw new Error(`Each attachment must be 1 MB or smaller: ${attachment.name}.`);
    }
    totalBytes += attachment.size;
  }
  if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
    throw new Error('Attachments must total 3 MB or less.');
  }

  const selected = new Set(input.selectedPaths);
  const files = Object.fromEntries(
    Object.entries(input.files).filter(([path]) => selected.has(path)),
  ) as ProjectFiles;

  return {
    prompt: input.prompt,
    files,
    attachments: [...input.attachments],
  };
}
