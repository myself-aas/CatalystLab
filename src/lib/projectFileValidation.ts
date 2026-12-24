const MAX_FILES = 40;
const MAX_FILE_BYTES = 40_000;
const MAX_PROJECT_BYTES = 200_000;
const blockedPathParts = new Set(['.git', 'node_modules', 'dist', '.next', 'coverage']);

export function validateProjectFiles(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > MAX_FILES) return false;
  let totalBytes = 0;
  for (const [filePath, contents] of entries) {
    if (!filePath.startsWith('/') || filePath.length > 180 || filePath.includes('\\')
      || filePath.split('/').some((part) => part === '..' || blockedPathParts.has(part))
      || /(^|\/)\.env(?:\.|$)|\.(?:pem|key|p12|pfx)$/i.test(filePath)
      || typeof contents !== 'string') return false;
    const size = new TextEncoder().encode(contents).byteLength;
    if (size > MAX_FILE_BYTES) return false;
    totalBytes += size;
    if (totalBytes > MAX_PROJECT_BYTES) return false;
  }
  return true;
}
