/**
 * WS-03 composer draft persistence + validation (master Appendix 4).
 *
 * The draft lives only in same-origin localStorage under a versioned key.
 * It never enters a URL, a log, or analytics payload, and it holds no file
 * contents — attachment entries are metadata plus the server scan verdict
 * (D5): file bytes go only to the scan endpoint for the check itself and
 * are never stored server-side or in the draft.
 */

export const COMPOSER_DRAFT_KEY = 'clab-agent-composer-draft-v1';
export const COMPOSER_PROMPT_MAX_LENGTH = 2000;
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
export const ALLOWED_ATTACHMENT_EXTENSIONS = ['.md', '.txt', '.json', '.pdf'] as const;

/** Server scan lifecycle (D5): checking → clean | rejected. Absent = legacy local-only check. */
export type ComposerAttachmentScanStatus = 'checking' | 'clean' | 'rejected';

export interface ComposerAttachmentMeta {
  name: string;
  size: number;
  type: string;
  scanStatus?: ComposerAttachmentScanStatus;
  /** SHA-256 from the server scan; only meaningful when scanStatus is 'clean'. */
  sha256?: string;
  scanIssues?: string[];
}

export interface ComposerDraft {
  version: 1;
  prompt: string;
  modelPreference: string;
  capabilities: string[];
  attachments: ComposerAttachmentMeta[];
  savedAt: number;
}

export interface ComposerDraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStorage(): ComposerDraftStorage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function isAttachmentMeta(value: unknown): value is ComposerAttachmentMeta {
  if (!value || typeof value !== 'object') return false;
  const meta = value as Partial<ComposerAttachmentMeta>;
  if (typeof meta.name !== 'string' || typeof meta.size !== 'number' || typeof meta.type !== 'string') return false;
  if (meta.scanStatus !== undefined && meta.scanStatus !== 'checking' && meta.scanStatus !== 'clean' && meta.scanStatus !== 'rejected') return false;
  if (meta.sha256 !== undefined && typeof meta.sha256 !== 'string') return false;
  if (meta.scanIssues !== undefined
    && (!Array.isArray(meta.scanIssues) || !meta.scanIssues.every((issue) => typeof issue === 'string'))) return false;
  return true;
}

function isDraft(value: unknown): value is ComposerDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Partial<ComposerDraft>;
  return draft.version === 1
    && typeof draft.prompt === 'string'
    && typeof draft.modelPreference === 'string'
    && Array.isArray(draft.capabilities)
    && draft.capabilities.every((item) => typeof item === 'string')
    && Array.isArray(draft.attachments)
    && draft.attachments.every(isAttachmentMeta)
    && typeof draft.savedAt === 'number';
}

export function loadComposerDraft(storage: ComposerDraftStorage | null = browserStorage()): ComposerDraft | null {
  if (!storage) return null;
  try {
    return parseComposerDraft(storage.getItem(COMPOSER_DRAFT_KEY));
  } catch {
    return null;
  }
}

/**
 * Parses a raw stored value (e.g. from a cross-tab `storage` event).
 * Anything malformed or wrong-version loads as nothing — never throws.
 */
export function parseComposerDraft(raw: string | null): ComposerDraft | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isDraft(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export interface ComposerFormState {
  prompt: string;
  modelPreference: string;
  capabilities: string[];
  attachments: ComposerAttachmentMeta[];
}

function attachmentsMatch(
  a: ComposerAttachmentMeta[],
  b: ComposerAttachmentMeta[],
): boolean {
  return a.length === b.length && a.every((entry, index) => {
    const other = b[index];
    return entry.name === other.name
      && entry.size === other.size
      && entry.type === other.type
      && entry.scanStatus === other.scanStatus
      && entry.sha256 === other.sha256;
  });
}

/**
 * Cross-tab convergence check (D6): true when the form already shows
 * exactly what the other tab saved, so adopting it would change nothing.
 * Scan issues are display-only and intentionally ignored.
 */
export function composerDraftMatchesForm(draft: ComposerDraft, form: ComposerFormState): boolean {
  return draft.prompt === form.prompt
    && draft.modelPreference === form.modelPreference
    && draft.capabilities.length === form.capabilities.length
    && draft.capabilities.every((capability, index) => capability === form.capabilities[index])
    && attachmentsMatch(draft.attachments, form.attachments);
}

export function saveComposerDraft(
  input: Omit<ComposerDraft, 'version' | 'savedAt'>,
  storage: ComposerDraftStorage | null = browserStorage(),
  now: number = Date.now(),
): ComposerDraft {
  const draft: ComposerDraft = { ...input, version: 1, savedAt: now };
  try {
    storage?.setItem(COMPOSER_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage can be unavailable (private mode); the in-memory draft still works.
  }
  return draft;
}

export function clearComposerDraft(storage: ComposerDraftStorage | null = browserStorage()): void {
  try {
    storage?.removeItem(COMPOSER_DRAFT_KEY);
  } catch {
    // Ignore: nothing sensitive is retained server-side either way.
  }
}

export interface PromptValidation {
  meaningful: boolean;
  issues: string[];
}

/**
 * CMP-02/CMP-03: validation trims only for checks — the user's text is
 * never rewritten. "Meaningful" means a real word token within the server
 * prompt cap (2000 chars, mirroring `compileBodySchema`).
 */
export function validateComposerPrompt(prompt: string): PromptValidation {
  const trimmed = prompt.trim();
  const issues: string[] = [];
  if (trimmed.length > COMPOSER_PROMPT_MAX_LENGTH) {
    issues.push(`Keep the description to ${COMPOSER_PROMPT_MAX_LENGTH} characters or fewer (currently ${trimmed.length}).`);
  }
  const meaningful = issues.length === 0
    && trimmed.length >= 3
    && /[\p{L}\p{N}]/u.test(trimmed);
  if (!meaningful && issues.length === 0) {
    issues.push('Describe the agent you want to create — a few words about its job.');
  }
  return { meaningful, issues };
}

export function validateAttachments(files: ComposerAttachmentMeta[]): string[] {
  const issues: string[] = [];
  if (files.length > MAX_ATTACHMENTS) {
    issues.push(`Attach at most ${MAX_ATTACHMENTS} files.`);
  }
  for (const file of files) {
    const dot = file.name.lastIndexOf('.');
    const extension = dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
    if (!(ALLOWED_ATTACHMENT_EXTENSIONS as readonly string[]).includes(extension)) {
      issues.push(`"${file.name}" is not supported. Use ${ALLOWED_ATTACHMENT_EXTENSIONS.join(', ')}.`);
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      issues.push(`"${file.name}" is larger than 2 MB.`);
    }
  }
  return issues;
}

export interface PromptSuggestion {
  id: string;
  label: string;
  prompt: string;
}

/** The ten Appendix 4 suggestion chips. Selecting one populates the composer; it never submits. */
export const PROMPT_SUGGESTIONS: readonly PromptSuggestion[] = [
  {
    id: 'customer-support',
    label: 'Customer Support',
    prompt: 'Create a multilingual customer support agent that answers questions using my documentation, checks order status, and transfers complex requests to a human.',
  },
  {
    id: 'ai-call-center',
    label: 'AI Call Center',
    prompt: 'Create an AI call center agent that answers incoming calls, looks up caller accounts, and books follow-up appointments.',
  },
  {
    id: 'flight-booking',
    label: 'Flight Booking',
    prompt: 'Create a flight booking agent that searches flights for a route and dates, then books the best option after approval.',
  },
  {
    id: 'hotel-reservations',
    label: 'Hotel Reservations',
    prompt: 'Create a hotel reservations agent that searches hotels for a city and check-in date and books one for a guest after approval.',
  },
  {
    id: 'medical-appointments',
    label: 'Medical Appointments',
    prompt: 'Create a medical appointments agent that schedules appointments, sends reminders, and escalates urgent requests to staff.',
  },
  {
    id: 'e-commerce',
    label: 'E-commerce',
    prompt: 'Create an e-commerce assistant that answers product questions, checks stock, and helps customers complete orders.',
  },
  {
    id: 'fraud-monitoring',
    label: 'Fraud Monitoring',
    prompt: 'Create a fraud monitoring agent that reviews transactions, flags suspicious payments, and opens a review ticket for analysts.',
  },
  {
    id: 'smart-home',
    label: 'Smart Home',
    prompt: 'Create a smart home agent that reads thermostat and sensor state and suggests adjustments to save energy.',
  },
  {
    id: 'iot-monitoring',
    label: 'IoT Monitoring',
    prompt: 'Create an IoT monitoring agent that reads device telemetry and warns when a device reports an alert status.',
  },
  {
    id: 'github-assistant',
    label: 'GitHub Assistant',
    prompt: 'Create a GitHub assistant that summarizes issues and pull requests and drafts triage labels for maintainers.',
  },
];

export interface ComposerModelOption {
  id: string;
  label: string;
  available: boolean;
  unavailableReason?: string;
}

/** Model selection is a preference, not a guarantee of availability (Appendix 4). */
export const COMPOSER_MODELS: readonly ComposerModelOption[] = [
  { id: 'deterministic-simulator', label: 'Deterministic simulator (built-in)', available: true },
  {
    id: 'live-model',
    label: 'Live model',
    available: false,
    unavailableReason: 'Not configured — no model provider credentials exist in this deployment.',
  },
];

export interface CapabilityOption {
  id: string;
  label: string;
  description: string;
}

/** Capability toggles explain their permission implications; recorded as preferences in the draft. */
export const CAPABILITY_OPTIONS: readonly CapabilityOption[] = [
  {
    id: 'human-approval',
    label: 'Human approval',
    description: 'Ask a person to approve consequential actions before they run.',
  },
  {
    id: 'knowledge-search',
    label: 'Knowledge search',
    description: 'Let the agent search a knowledge base you connect. Read-only.',
  },
  {
    id: 'external-tools',
    label: 'External tools',
    description: 'Let the agent call approved tools under your grants. Each tool has its own scopes.',
  },
];
