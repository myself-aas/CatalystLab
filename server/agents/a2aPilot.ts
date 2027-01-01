import { and, count, eq, gte, like } from 'drizzle-orm';
import type { AgentManifest } from '../../src/agents/manifest';
import { executionRuns } from '../db/agentSchema';
import type { AgentDb } from './db';

/**
 * D16: A2A pilot (mock-first, behind the A2A_PILOT flag).
 *
 * Scope is deliberately the smallest honest pilot: an allowlisted
 * Agent Card for published agents, and `message/send` mapped onto the
 * existing run machinery (single-text-input trigger agents only).
 * Delegated budget: at most A2A_MAX_RUNS_PER_HOUR A2A-originated runs
 * per workspace per hour, counted from the run ledger. Trace context
 * (`metadata.traceparent`, W3C-style) is recorded in the audit ledger
 * alongside the run. No live peers, no streaming, no push
 * notifications — see docs/architecture/a2a-pilot-decision.md.
 */

export const A2A_MAX_RUNS_PER_HOUR = 10;

const MAX_PARTS = 8;
const MAX_PART_CHARS = 4000;
const MAX_TOTAL_CHARS = 16000;
const TRACEPARENT_PATTERN = /^[0-9a-fA-F-]{8,128}$/;

export function a2aPilotEnabled(): boolean {
  return process.env.A2A_PILOT === '1';
}

export interface A2AAgentCardSkill {
  id: string;
  name: string;
  description: string;
}

export interface A2AAgentCard {
  name: string;
  description: string;
  url: string;
  version: string;
  protocolVersion: string;
  capabilities: { streaming: false; pushNotifications: false };
  defaultInputModes: string[];
  defaultOutputModes: string[];
  skills: A2AAgentCardSkill[];
  supportsAuthenticatedExtendedCard: false;
}

/**
 * Allowlisted card fields only: display name/description, the message
 * endpoint, the published version, and tool ids as skills. Drafts,
 * configs, grants, digests, and secrets never appear.
 */
export function buildAgentCard(input: {
  agentId: string;
  name: string;
  latestVersion: number;
  manifest: AgentManifest;
}): A2AAgentCard {
  return {
    name: input.name,
    description: input.manifest.description,
    url: `/api/agents/${encodeURIComponent(input.agentId)}/a2a/messages`,
    version: String(input.latestVersion),
    protocolVersion: '0.3.0',
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: input.manifest.tools.map((tool) => ({
      id: tool.toolId,
      name: tool.toolId,
      description: `Tool ${tool.toolId} (scopes: ${tool.scopes.join(', ') || 'none'})`,
    })),
    supportsAuthenticatedExtendedCard: false,
  };
}

export interface A2AMessageInput {
  text: string;
  traceparent: string | null;
  messageId: string | null;
}

export type A2AMessageParse =
  | { kind: 'ok'; value: A2AMessageInput }
  | { kind: 'invalid'; message: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Validates a JSON-RPC `message/send` payload down to pilot-supported parts. */
export function parseA2AMessageSend(body: unknown): A2AMessageParse {
  const root = asRecord(body);
  if (!root || root.jsonrpc !== '2.0') {
    return { kind: 'invalid', message: 'Expected a JSON-RPC 2.0 envelope.' };
  }
  if (root.method !== 'message/send') {
    return { kind: 'invalid', message: 'Only message/send is supported by the A2A pilot.' };
  }
  const params = asRecord(root.params);
  const message = params ? asRecord(params.message) : null;
  if (!message) {
    return { kind: 'invalid', message: 'params.message is required.' };
  }
  const parts = message.parts;
  if (!Array.isArray(parts) || parts.length === 0 || parts.length > MAX_PARTS) {
    return { kind: 'invalid', message: `params.message.parts must contain 1–${MAX_PARTS} parts.` };
  }
  const texts: string[] = [];
  let total = 0;
  for (const part of parts) {
    const record = asRecord(part);
    if (!record || record.kind !== 'text' || typeof record.text !== 'string') {
      return { kind: 'invalid', message: 'Only text parts are supported by the A2A pilot.' };
    }
    if (record.text.length > MAX_PART_CHARS) {
      return { kind: 'invalid', message: `Text parts are limited to ${MAX_PART_CHARS} characters.` };
    }
    total += record.text.length;
    if (total > MAX_TOTAL_CHARS) {
      return { kind: 'invalid', message: `Message text is limited to ${MAX_TOTAL_CHARS} characters in total.` };
    }
    texts.push(record.text);
  }
  const text = texts.filter((entry) => entry.trim() !== '').join('\n');
  if (!text.trim()) {
    return { kind: 'invalid', message: 'Message text must not be empty.' };
  }

  const metadata = asRecord(params?.metadata);
  let traceparent: string | null = null;
  const rawTraceparent = metadata?.traceparent;
  if (typeof rawTraceparent === 'string' && rawTraceparent.trim() !== '') {
    const candidate = rawTraceparent.trim();
    if (candidate.length > 128 || !TRACEPARENT_PATTERN.test(candidate)) {
      return { kind: 'invalid', message: 'metadata.traceparent is malformed.' };
    }
    traceparent = candidate;
  }
  const rawMessageId = typeof message.messageId === 'string' ? message.messageId.trim() : '';
  const messageId = rawMessageId && rawMessageId.length <= 128 ? rawMessageId : null;

  return { kind: 'ok', value: { text, traceparent, messageId } };
}

/** A2A-originated runs in the workspace within the trailing hour. */
export async function countA2ARunsLastHour(
  db: AgentDb, workspaceId: string, now: Date,
): Promise<number> {
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const [row] = await db.select({ value: count() })
    .from(executionRuns)
    .where(and(
      eq(executionRuns.workspaceId, workspaceId),
      like(executionRuns.startedBy, 'a2a:%'),
      gte(executionRuns.startedAt, hourAgo),
    ));
  return row?.value ?? 0;
}
