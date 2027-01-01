import { createHash } from 'node:crypto';

/**
 * Server-side attachment scanning for the WS-03 composer (D5).
 *
 * Honest scope: this is deterministic server-side validation — extension
 * allowlist, size cap, strict base64 decode, SHA-256 digest, and content
 * sniffing per type (PDF header/EOF markers, JSON must parse, text types
 * must decode as UTF-8 without binary control noise). It is **not**
 * antivirus/malware scanning, and nothing is stored: the bytes exist only
 * for the duration of the request. The scan verdict is returned to the
 * client, which gates submission on it.
 *
 * Limits mirror the client composer (`src/pages/studio/composerDraft.ts`)
 * so both layers agree; the server copies are authoritative.
 */

export const ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
export const ATTACHMENT_ALLOWED_EXTENSIONS = ['.md', '.txt', '.json', '.pdf'] as const;

export interface AttachmentScanInput {
  name: string;
  /** Client-declared MIME type. Recorded for context; never trusted. */
  type?: string;
  /** Base64-encoded file bytes (strict, padded). */
  dataBase64: string;
}

export type AttachmentScanStatus = 'clean' | 'rejected';

export interface AttachmentScanResult {
  name: string;
  size: number;
  /** Hex SHA-256 of the decoded bytes; null when the body could not be decoded. */
  sha256: string | null;
  status: AttachmentScanStatus;
  issues: string[];
}

const BASE64_SHAPE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

/** Header may sit within the first 1024 bytes per the PDF specification. */
function sniffPdf(bytes: Uint8Array): boolean {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  if (!head.includes('%PDF-')) return false;
  const tail = Buffer.from(bytes.subarray(Math.max(0, bytes.length - 1024))).toString('latin1');
  return tail.includes('%%EOF');
}

function sniffJson(bytes: Uint8Array): boolean {
  try {
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return true;
  } catch {
    return false;
  }
}

/** Text must decode as UTF-8 and carry no NUL / binary control noise. */
function sniffText(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  let controls = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0) return false;
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) controls += 1;
  }
  return text.length === 0 || controls / text.length <= 0.01;
}

export function scanAttachment(input: AttachmentScanInput): AttachmentScanResult {
  const issues: string[] = [];
  const name = input.name;
  let bytes: Buffer | null = null;
  let sha256: string | null = null;

  if (!name || name.length > 255 || /[\u0000-\u001f\u007f/\\]/.test(name)) {
    issues.push('The file name is not valid.');
  }

  if (!BASE64_SHAPE.test(input.dataBase64)) {
    issues.push('The file could not be read. Please attach it again.');
  } else {
    bytes = Buffer.from(input.dataBase64, 'base64');
    // Round-trip guard: Node's decoder is lenient about stray characters.
    if (bytes.toString('base64') !== input.dataBase64) {
      issues.push('The file could not be read. Please attach it again.');
      bytes = null;
    } else {
      sha256 = createHash('sha256').update(bytes).digest('hex');
    }
  }

  const size = bytes?.length ?? 0;
  if (bytes && size === 0) issues.push(`"${name}" is empty.`);
  if (size > ATTACHMENT_MAX_BYTES) issues.push(`"${name}" is larger than 2 MB.`);

  const extension = extensionOf(name);
  if (!(ATTACHMENT_ALLOWED_EXTENSIONS as readonly string[]).includes(extension)) {
    issues.push(`"${name}" is not supported. Use ${ATTACHMENT_ALLOWED_EXTENSIONS.join(', ')}.`);
  } else if (bytes && size > 0 && size <= ATTACHMENT_MAX_BYTES) {
    const ok = extension === '.pdf'
      ? sniffPdf(bytes)
      : extension === '.json'
        ? sniffJson(bytes)
        : sniffText(bytes);
    if (!ok) {
      issues.push(`"${name}" does not look like a valid ${extension.slice(1).toUpperCase()} file.`);
    }
  }

  return {
    name,
    size,
    sha256,
    status: issues.length === 0 ? 'clean' : 'rejected',
    issues,
  };
}
