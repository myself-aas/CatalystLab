import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, lte } from 'drizzle-orm';
import type { AgentDb } from './db';
import type { Outcome } from './repository';
import { redactDetail } from './observability';
import { backoffMs } from './deploymentWorkers';
import { validateOutboundUrl, OutboundUrlError } from './outboundUrl';
import {
  alertNotificationDeliveries, alertNotificationRoutes, alertOccurrences, auditEvents, memberships,
  type AlertNotificationChannel, type AlertNotificationEvent, type AlertSeverity, type Role,
} from '../db/agentSchema';

export type { AlertNotificationChannel, AlertNotificationEvent, AlertSeverity };

/**
 * Alert notification routing — D13 (Plan 09 deferral).
 *
 * evaluateAlerts writes occurrences (013); routes say where they go.
 * Delivery rows are created transactionally with the occurrence
 * transition (see observability.ts) and delivered here with the same
 * at-least-once discipline as the deployment outbox (D8): attempts +
 * exponential backoff via next_attempt_at, dead-letter after the
 * budget. Channels: 'audit' records the notification in the audit
 * ledger; 'webhook' POSTs the redacted payload to the destination
 * through the SSRF-guarded outbound URL policy. Payloads carry the
 * delivery id so receivers can dedupe at-least-once delivery.
 */

export type AlertNotificationFetch = (
  url: URL,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ status: number }>;

export interface AlertNotificationDeps {
  now?: () => Date;
  /** Per-channel handler overrides (tests, custom transports). */
  handlers?: Partial<Record<AlertNotificationChannel, AlertNotificationHandler>>;
  fetchFn?: AlertNotificationFetch;
  /** Test-only SSRF allowance passthrough (never set in production wiring). */
  allowMockHost?: (url: URL) => boolean;
  maxAttempts?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  batchSize?: number;
  onError?: (where: string, error: unknown) => void;
}

export interface AlertDeliveryView {
  deliveryId: string;
  workspaceId: string;
  event: AlertNotificationEvent;
  channel: AlertNotificationChannel;
  destination: string;
  routeLabel: string;
  occurrence: {
    id: string;
    agentId: string;
    ruleId: string;
    severity: AlertSeverity;
    state: string;
    value: number;
    threshold: number;
    evidence: Record<string, unknown>;
  };
  attempt: number;
}

export type AlertNotificationHandler = (
  delivery: AlertDeliveryView,
  ctx: { db: AgentDb },
) => Promise<void>;

export interface AlertRouteSummary {
  id: string;
  workspaceId: string;
  label: string;
  channel: AlertNotificationChannel;
  destination: string;
  minSeverity: AlertSeverity;
  enabled: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AlertDeliveryReport {
  claimed: number;
  delivered: number;
  retried: number;
  dead: number;
}

async function findWorkspaceRole(db: AgentDb, userId: string, workspaceId: string): Promise<Role | null> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)))
    .limit(1);
  return row?.role ?? null;
}

async function auditRoute(
  db: AgentDb,
  workspaceId: string,
  actorId: string,
  action: string,
  routeId: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId,
    actorId,
    action,
    targetType: 'alert_notification_route',
    targetId: routeId,
    detail,
  });
}

function toRouteSummary(row: typeof alertNotificationRoutes.$inferSelect): AlertRouteSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    label: row.label,
    channel: row.channel,
    destination: row.destination,
    minSeverity: row.minSeverity,
    enabled: row.enabled,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface CreateAlertRouteInput {
  label: string;
  channel: AlertNotificationChannel;
  destination?: string;
  minSeverity?: AlertSeverity;
  enabled?: boolean;
}

export async function createAlertNotificationRoute(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  input: CreateAlertRouteInput,
  deps: { allowMockHost?: (url: URL) => boolean } = {},
): Promise<Outcome<AlertRouteSummary>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  let destination = input.destination ?? '';
  if (input.channel === 'webhook') {
    if (!destination) {
      return {
        kind: 'invalid',
        issues: [{ code: 'alert_route', message: 'Webhook routes require a destination URL.' }],
      } as unknown as Outcome<AlertRouteSummary>;
    }
    try {
      destination = validateOutboundUrl(destination, { allowMockHost: deps.allowMockHost }).href;
    } catch (error) {
      if (error instanceof OutboundUrlError) {
        return {
          kind: 'invalid',
          issues: [{ code: 'alert_route', message: error.message }],
        } as unknown as Outcome<AlertRouteSummary>;
      }
      throw error;
    }
  }
  const id = randomUUID();
  const [row] = await db.insert(alertNotificationRoutes).values({
    id,
    workspaceId,
    label: input.label,
    channel: input.channel,
    destination,
    minSeverity: input.minSeverity ?? 'warning',
    enabled: input.enabled ?? true,
    createdBy: userId,
  }).returning();
  await auditRoute(db, workspaceId, userId, 'observability.alert_route.created', id, {
    label: input.label, channel: input.channel, minSeverity: row.minSeverity,
  });
  return { kind: 'ok', value: toRouteSummary(row) };
}

export async function listAlertNotificationRoutes(
  db: AgentDb,
  userId: string,
  workspaceId: string,
): Promise<Outcome<AlertRouteSummary[]>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  const rows = await db
    .select()
    .from(alertNotificationRoutes)
    .where(and(
      eq(alertNotificationRoutes.workspaceId, workspaceId),
      isNull(alertNotificationRoutes.deletedAt),
    ))
    .orderBy(asc(alertNotificationRoutes.createdAt));
  return { kind: 'ok', value: rows.map(toRouteSummary) };
}

export async function deleteAlertNotificationRoute(
  db: AgentDb,
  userId: string,
  workspaceId: string,
  routeId: string,
): Promise<Outcome<null>> {
  const role = await findWorkspaceRole(db, userId, workspaceId);
  if (!role) return { kind: 'missing' };
  if (role === 'viewer') return { kind: 'forbidden' };
  const [row] = await db
    .select({ id: alertNotificationRoutes.id })
    .from(alertNotificationRoutes)
    .where(and(
      eq(alertNotificationRoutes.id, routeId),
      eq(alertNotificationRoutes.workspaceId, workspaceId),
      isNull(alertNotificationRoutes.deletedAt),
    ))
    .limit(1);
  if (!row) return { kind: 'missing' };
  await db.update(alertNotificationRoutes)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(alertNotificationRoutes.id, routeId));
  await auditRoute(db, workspaceId, userId, 'observability.alert_route.deleted', routeId, {});
  return { kind: 'ok', value: null };
}

const auditChannelHandler: AlertNotificationHandler = async (delivery, ctx) => {
  await ctx.db.insert(auditEvents).values({
    id: randomUUID(),
    workspaceId: delivery.workspaceId,
    actorId: 'system:maintenance-worker',
    action: 'observability.alert_notified',
    targetType: 'alert_occurrence',
    targetId: delivery.occurrence.id,
    detail: {
      deliveryId: delivery.deliveryId,
      event: delivery.event,
      channel: delivery.channel,
      ruleId: delivery.occurrence.ruleId,
      severity: delivery.occurrence.severity,
      attempt: delivery.attempt,
    },
  });
};

function webhookPayload(delivery: AlertDeliveryView): Record<string, unknown> {
  return {
    deliveryId: delivery.deliveryId,
    event: delivery.event,
    route: { id: delivery.routeLabel, channel: delivery.channel },
    occurrence: {
      id: delivery.occurrence.id,
      agentId: delivery.occurrence.agentId,
      ruleId: delivery.occurrence.ruleId,
      severity: delivery.occurrence.severity,
      state: delivery.occurrence.state,
      value: delivery.occurrence.value,
      threshold: delivery.occurrence.threshold,
      evidence: redactDetail(delivery.occurrence.evidence),
    },
    attempt: delivery.attempt,
  };
}

/**
 * Deliver due notification rows. Sequential within the batch (the
 * maintenance worker also guards against overlapping runs); handler
 * failures back off exponentially and dead-letter after the budget.
 * Deliveries whose route was deleted/disabled dead-letter immediately.
 */
export async function deliverAlertNotifications(
  db: AgentDb,
  deps: AlertNotificationDeps = {},
): Promise<AlertDeliveryReport> {
  const now = deps.now?.() ?? new Date();
  const maxAttempts = deps.maxAttempts ?? 5;
  const baseBackoffMs = deps.baseBackoffMs ?? 1000;
  const maxBackoffMs = deps.maxBackoffMs ?? 60_000;
  const report: AlertDeliveryReport = { claimed: 0, delivered: 0, retried: 0, dead: 0 };

  const due = await db
    .select()
    .from(alertNotificationDeliveries)
    .where(and(
      inArray(alertNotificationDeliveries.status, ['pending', 'failed']),
      lte(alertNotificationDeliveries.nextAttemptAt, now),
    ))
    .orderBy(asc(alertNotificationDeliveries.createdAt))
    .limit(deps.batchSize ?? 25);
  report.claimed = due.length;
  if (due.length === 0) return report;

  const routeIds = [...new Set(due.map((row) => row.routeId))];
  const routes = await db
    .select()
    .from(alertNotificationRoutes)
    .where(inArray(alertNotificationRoutes.id, routeIds));
  const routeById = new Map(routes.map((route) => [route.id, route]));
  const occurrenceIds = [...new Set(due.map((row) => row.occurrenceId))];
  const occurrences = await db
    .select()
    .from(alertOccurrences)
    .where(inArray(alertOccurrences.id, occurrenceIds));
  const occurrenceById = new Map(occurrences.map((row) => [row.id, row]));

  const markDead = async (rowId: string, attempts: number, message: string): Promise<void> => {
    await db.update(alertNotificationDeliveries)
      .set({ status: 'dead', attempts, lastError: message, updatedAt: now })
      .where(eq(alertNotificationDeliveries.id, rowId));
    report.dead += 1;
  };

  for (const row of due) {
    const route = routeById.get(row.routeId);
    const occurrence = occurrenceById.get(row.occurrenceId);
    if (!route || route.deletedAt || !route.enabled || !occurrence) {
      await markDead(row.id, row.attempts, 'route unavailable');
      continue;
    }
    const attempt = row.attempts + 1;
    const delivery: AlertDeliveryView = {
      deliveryId: row.id,
      workspaceId: row.workspaceId,
      event: row.event,
      channel: route.channel,
      destination: route.destination,
      routeLabel: route.label,
      occurrence: {
        id: occurrence.id,
        agentId: occurrence.agentId,
        ruleId: occurrence.ruleId,
        severity: occurrence.severity,
        state: occurrence.state,
        value: Number(occurrence.value),
        threshold: Number(occurrence.threshold),
        evidence: occurrence.evidence,
      },
      attempt,
    };
    try {
      const handler = deps.handlers?.[route.channel]
        ?? (route.channel === 'webhook' ? undefined : auditChannelHandler);
      if (handler) {
        await handler(delivery, { db });
      } else {
        const url = validateOutboundUrl(route.destination, { allowMockHost: deps.allowMockHost });
        const fetchFn = deps.fetchFn ?? (async (u: URL, init: RequestInit) => fetch(u, init as RequestInit));
        const response = await fetchFn(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(webhookPayload(delivery)),
          signal: AbortSignal.timeout(5000),
        });
        if (response.status < 200 || response.status >= 300) {
          throw new Error(`webhook responded ${response.status}`);
        }
      }
      await db.update(alertNotificationDeliveries)
        .set({ status: 'delivered', deliveredAt: now, lastError: null, updatedAt: now })
        .where(eq(alertNotificationDeliveries.id, row.id));
      report.delivered += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      deps.onError?.(`alert notification ${row.id}`, error);
      if (attempt >= maxAttempts) {
        await markDead(row.id, attempt, message);
      } else {
        const delay = backoffMs(attempt, { baseBackoffMs, maxBackoffMs });
        await db.update(alertNotificationDeliveries)
          .set({
            status: 'failed',
            attempts: attempt,
            lastError: message,
            nextAttemptAt: new Date(now.getTime() + delay),
            updatedAt: now,
          })
          .where(eq(alertNotificationDeliveries.id, row.id));
        report.retried += 1;
      }
    }
  }
  return report;
}
