import { cloudflare, CloudflareApiError, liveList } from './phase1-routing';

export const PHASE1_ACCOUNT_ID = '74d241df16b8aaa80914e3dbb6e16758';
export const PHASE1_ZONE_ID = 'b7891f7284db0f965348db77264f43de';
export const PHASE1_ZONE_NAME = 'catalystlab.tech';
export const PHASE1_ACCOUNT_NAME = 'Ashif Ahmed Shuvo';
export const PHASE1_REFERENCE_RUN = { id: '52110077347', startedAt: '2026-12-27T12:41:24Z', completedAt: '2026-12-27T12:42:32Z' } as const;
export const LEGACY_TOKEN_ID = 'ff2422c5443d66ab0d0c68e4ed3d25c7';
export const REJECTED_TOKEN_ID = 'd21afde8d5a60491142f3307a1db1b25';
export const OLD_TOKEN_IDS = [LEGACY_TOKEN_ID, REJECTED_TOKEN_ID] as const;
export const EXPECTED_CI_TOKEN_NAME = 'clab-ops-ci-v2';
export const EXPECTED_CI_TOKEN_EXPIRY = '2027-03-27T00:00:00Z';
/**
 * Exact replacement scopes. D1 Edit is ACCOUNT-scoped in Cloudflare: there is no per-database selector, so it
 * reaches every D1 database in the account. It sits in the account policy with Workers Scripts Edit.
 */
export const INTENDED_PERMISSIONS = ['Zone → Workers Routes → Edit', 'Zone → DNS → Edit', 'Account → Workers Scripts → Edit', 'Account → D1 → Edit', 'Zone → Zone → Read', 'Zone → SSL and Certificates → Read'] as const;
/** Derived, never a literal: adding or removing a scope must change the count everywhere it is checked. */
export const EXPECTED_GRANT_COUNT = INTENDED_PERMISSIONS.length;
const DAY = 24 * 60 * 60 * 1000;
const ACCOUNT_RESOURCE = `com.cloudflare.api.account.${PHASE1_ACCOUNT_ID}`;
const ZONE_RESOURCE = `com.cloudflare.api.account.zone.${PHASE1_ZONE_ID}`;

export interface CredentialPermission { id: string; name?: string; scope?: string; scopes?: string[] }
export interface CredentialPolicy { effect?: string; permissionGroups: CredentialPermission[]; resources?: unknown }
export interface CredentialToken { id: string; name?: string; status?: string; issuedOn?: string; lastUsedOn?: string; expiryState: 'none' | 'explicit'; expiryField: 'absent' | 'null' | 'present'; expiresOn?: string; policies?: CredentialPolicy[] }
export interface RotationProof { run: unknown; credential: unknown; acceptance: unknown }
export interface ReplacementState { name: boolean; policies: boolean; scopes: boolean; resources: boolean; expiry: boolean; ready: boolean }
export interface TokenDetailInspection {
  status: 'passed' | 'blocked';
  tokenId?: string;
  endpoint?: string;
  credential?: 'separate-read' | 'ci-self';
  attempts: Array<{ credential: 'separate-read' | 'ci-self'; status: 'passed' | 'blocked'; issue?: string }>;
  token?: {
    id: string; name?: string; status?: string; issuedOn?: string; expiryField: 'absent' | 'null' | 'present' | 'invalid'; expiresOn?: string;
    policyCount: number; groupCount: number; uniqueGroupIdCount: number; uniqueGroupNameCount: number;
    policies: Array<{ effect?: string; groupCount: number; groups: Array<{ id?: string; name?: string; scopes?: string[] }>; resourcesType: 'absent' | 'null' | 'json-string' | 'string' | 'object' | 'array' | 'invalid'; resources?: unknown }>;
  };
  catalog?: { endpoint: string; status: 'passed' | 'blocked'; groupCount?: number; namesResolved?: number; issue?: string };
  replacement?: ReplacementState & { issues: string[] };
  issues: string[];
}
export interface CredentialAudit {
  status: 'passed' | 'open' | 'blocked';
  accountId: string;
  runId?: string;
  referenceRun: typeof PHASE1_REFERENCE_RUN;
  tokens: CredentialToken[];
  referenceMatches: Array<{ id: string; name?: string; lastUsedOn: string }>;
  verification: { id?: string; status?: string; endpoint?: string; errors: string[] };
  readTokenAvailable: boolean;
  listing: { attempted: boolean; status: 'not-attempted' | 'passed' | 'failed'; reason?: string };
  throwaway: { attempted: boolean; created: boolean; revoked: boolean; id?: string; name?: string };
  identity: { method?: 'verify' | 'last-used'; id?: string; name?: string; possibleUserApiKey: boolean; conflict?: string };
  ci?: CredentialToken;
  legacy?: CredentialToken;
  rejected?: CredentialToken;
  oldTokens: CredentialToken[];
  detail?: { endpoint: string; credential: 'separate-read' | 'ci-self'; policyCount?: number; groupCount?: number; uniqueGroupIdCount?: number; uniqueGroupNameCount?: number; catalogUsed: boolean };
  scopeComparison?: { intended: readonly string[]; actual: string[]; missing: string[]; extra: string[] };
  replacement?: ReplacementState;
  mutation: { requested: boolean; writeTokenAvailable: boolean; selfWriteAvailable: boolean; routingRunId?: string; revocationVerified: boolean; actions: string[]; errors: string[] };
  warnings: string[];
  issues: string[];
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function iso(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return undefined;
  const calendar = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) || Number.isNaN(calendar.valueOf()) || calendar.toISOString().slice(0, 10) !== value.slice(0, 10) ? undefined : date.toISOString();
}

function policies(value: unknown): CredentialPolicy[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((item) => {
    const policy = record(item);
    const groups = Array.isArray(policy.permission_groups) ? policy.permission_groups : [];
    return {
      ...(text(policy.effect) ? { effect: text(policy.effect) } : {}),
      permissionGroups: groups.map((group) => {
        const parsed = record(group);
        const meta = record(parsed.meta);
        const scopes = parsed.scopes ?? meta.scopes;
        return { id: text(parsed.id) ?? '', ...(text(parsed.name) ? { name: text(parsed.name) } : {}), ...(text(scopes) ? { scope: text(scopes) } : {}), ...(Array.isArray(scopes) ? { scopes: scopes.filter((scope): scope is string => typeof scope === 'string') } : {}) };
      }).filter((group) => group.id),
      ...(policy.resources !== undefined ? { resources: policy.resources } : {}),
    };
  });
}

function token(value: unknown): CredentialToken {
  const raw = record(value);
  const id = text(raw.id);
  if (!id) throw new Error('Cloudflare returned an account token without an ID.');
  const expiry = raw.expires_on;
  if (expiry !== undefined && expiry !== null && !iso(expiry)) throw new Error(`Cloudflare returned invalid expires_on for token ${id}.`);
  const expiresOn = iso(expiry);
  return {
    id,
    ...(text(raw.name) ? { name: text(raw.name) } : {}),
    ...(text(raw.status) ? { status: text(raw.status) } : {}),
    ...(iso(raw.issued_on) ? { issuedOn: iso(raw.issued_on) } : {}),
    ...(iso(raw.last_used_on) ? { lastUsedOn: iso(raw.last_used_on) } : {}),
    expiryState: expiresOn ? 'explicit' : 'none',
    expiryField: expiresOn ? 'present' : expiry === null ? 'null' : 'absent',
    ...(expiresOn ? { expiresOn } : {}),
    ...(policies(raw.policies) ? { policies: policies(raw.policies) } : {}),
  };
}

function mergePermission(group: CredentialPermission, known?: CredentialPermission): CredentialPermission {
  const scope = group.scope ?? known?.scope;
  const scopes = group.scopes?.length ? group.scopes : known?.scopes;
  return { ...known, ...group, ...(group.name ? {} : known?.name ? { name: known.name } : {}), ...(scope ? { scope } : {}), ...(scopes?.length ? { scopes } : {}) };
}

function mergeToken(base: CredentialToken, detail: CredentialToken): CredentialToken {
  const known = new Map((base.policies ?? []).flatMap((policy) => policy.permissionGroups.map((group) => [group.id, group] as const)));
  const policies = detail.policies === undefined ? base.policies : detail.policies.length ? detail.policies.map((policy, index) => ({
    ...policy,
    permissionGroups: policy.permissionGroups.map((group) => mergePermission(group, known.get(group.id))),
    ...(policy.resources === undefined && base.policies?.[index]?.resources !== undefined ? { resources: base.policies[index].resources } : {}),
  })) : detail.policies;
  return { ...base, ...detail, ...(policies !== undefined ? { policies } : {}), ...(detail.expiryField === 'absent' && base.expiryField !== 'absent' ? { expiryState: base.expiryState, expiryField: base.expiryField, ...(base.expiresOn ? { expiresOn: base.expiresOn } : {}) } : {}) };
}

function inReferenceWindow(value?: string): boolean {
  if (!value) return false;
  const time = new Date(value).valueOf();
  return time >= new Date(PHASE1_REFERENCE_RUN.startedAt).valueOf() && time <= new Date(PHASE1_REFERENCE_RUN.completedAt).valueOf();
}

function oldToken(value: CredentialToken): boolean { return OLD_TOKEN_IDS.some((id) => id === value.id); }

function syncOldTokens(audit: CredentialAudit, values: CredentialToken[], replace = false): void {
  if (replace) audit.oldTokens = [];
  for (const value of values) if (oldToken(value)) audit.oldTokens = [...audit.oldTokens.filter((item) => item.id !== value.id), value];
  audit.oldTokens.sort((left, right) => OLD_TOKEN_IDS.indexOf(left.id as typeof OLD_TOKEN_IDS[number]) - OLD_TOKEN_IDS.indexOf(right.id as typeof OLD_TOKEN_IDS[number]));
  audit.legacy = audit.oldTokens.find((item) => item.id === LEGACY_TOKEN_ID);
  audit.rejected = audit.oldTokens.find((item) => item.id === REJECTED_TOKEN_ID);
}

function oldTokenWarning(value: CredentialToken): string {
  const state = value.status && value.status !== 'active' ? 'is still listed' : 'remains active';
  return `${value.id === LEGACY_TOKEN_ID ? 'Legacy token' : 'Rejected dashboard token'} ${value.name ?? value.id} ${state} during zero-downtime rotation (${value.id}); do not revoke it until the replacement passes credential verification and Phase 1 routing 7/7.`;
}

function normalizedPermission(name: string): string {
  return name.toLowerCase().replace(/[→:]/g, ' ').replace(/\s+/g, ' ').replace(/\bwrite\b/g, 'edit').trim();
}

function intendedPermission(group: CredentialPermission): string | undefined {
  const name = group.name ?? group.id;
  const prefix = name.match(/^(account|zone)\s*[→:]\s*(.+)$/i);
  const base = prefix ? prefix[2] : name;
  const scope = prefix?.[1].toLowerCase();
  const metadata = [group.scope, ...(group.scopes ?? [])].filter((value): value is string => typeof value === 'string');
  return INTENDED_PERMISSIONS.find((permission) => {
    const [expectedScope, ...parts] = permission.split(' → ');
    if (scope && scope !== expectedScope.toLowerCase()) return false;
    if (metadata.length && !metadata.some((item) => item === (expectedScope === 'Account' ? 'com.cloudflare.api.account' : 'com.cloudflare.api.account.zone') || item.toLowerCase() === expectedScope.toLowerCase())) return false;
    return normalizedPermission(base) === normalizedPermission(parts.join(' '));
  });
}

function scopeComparison(value: CredentialToken): NonNullable<CredentialAudit['scopeComparison']> {
  const groups = (value.policies ?? []).flatMap((policy) => policy.permissionGroups.map((group) => ({ group, effect: policy.effect })));
  const actual = [...new Set(groups.map(({ group, effect }) => `${group.name ?? group.id}${effect === 'deny' ? ' (deny)' : ''}`))].sort();
  return {
    intended: INTENDED_PERMISSIONS,
    actual,
    missing: INTENDED_PERMISSIONS.filter((permission) => !groups.some(({ group, effect }) => (effect === 'allow' || effect === undefined) && intendedPermission(group) === permission)),
    extra: actual.filter((name) => !groups.some(({ group, effect }) => (effect === 'allow' || effect === undefined) && `${group.name ?? group.id}` === name && intendedPermission(group))),
  };
}

function resourceObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') { try { value = JSON.parse(value) as unknown; } catch { return undefined; } }
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function resourceSelectors(value: unknown): { account: boolean; zone: boolean; invalid: boolean } {
  const resources = resourceObject(value);
  if (!resources || !Object.keys(resources).length) return { account: false, zone: false, invalid: true };
  let account = false;
  let zone = false;
  let invalid = false;
  for (const [key, selector] of Object.entries(resources)) {
    if (key === ACCOUNT_RESOURCE && selector === '*') account = true;
    else if (key === ZONE_RESOURCE && selector === '*') zone = true;
    else if (key === ACCOUNT_RESOURCE && selector && typeof selector === 'object' && !Array.isArray(selector)) {
      const nested = Object.entries(selector);
      if (!nested.length) invalid = true;
      for (const [nestedKey, nestedSelector] of nested) {
        if (nestedKey === ZONE_RESOURCE && nestedSelector === '*') zone = true;
        else invalid = true;
      }
    } else invalid = true;
  }
  return { account, zone, invalid };
}

function resourceIssues(value: CredentialToken): string[] {
  if (!value.policies?.length) return ['CI token resources could not be verified: policies were unavailable.'];
  const issues: string[] = [];
  let account = false;
  let zone = false;
  for (const policy of value.policies) {
    if (!policy.permissionGroups.length) { issues.push('CI token contains a policy with no permission groups.'); continue; }
    if (policy.effect && policy.effect !== 'allow') { issues.push(`CI token contains an unexpected ${policy.effect} policy.`); continue; }
    const resources = resourceObject(policy.resources);
    if (!resources || !Object.keys(resources).length) { issues.push('CI token resources could not be verified: a policy has no resource selectors.'); continue; }
    const selectors = resourceSelectors(resources);
    if (selectors.invalid) issues.push(`CI token resources are not restricted to account ${PHASE1_ACCOUNT_ID} and zone ${PHASE1_ZONE_NAME} (${PHASE1_ZONE_ID}) only.`);
    const accountGroups = policy.permissionGroups.filter((group) => intendedPermission(group)?.startsWith('Account →'));
    const zoneGroups = policy.permissionGroups.filter((group) => intendedPermission(group)?.startsWith('Zone →'));
    if (accountGroups.length && zoneGroups.length) issues.push('Workers Scripts Edit and zone permissions must use separate policies.');
    if (accountGroups.length) {
      account = true;
      if (!selectors.account || selectors.zone) issues.push(`Workers Scripts Edit must target only account ${PHASE1_ACCOUNT_ID}; it cannot be zone-scoped in Cloudflare. D1 Edit is account-scoped in the same way and must not be zone-scoped either.`);
    }
    if (zoneGroups.length) {
      zone = true;
      if (!selectors.zone || selectors.account) for (const group of zoneGroups) issues.push(`${group.name ?? group.id} must target only zone ${PHASE1_ZONE_NAME} (${PHASE1_ZONE_ID}).`);
    }
  }
  if (!account) issues.push('Workers Scripts Edit is missing its exact account resource.');
  if (!zone) issues.push(`Zone permissions are missing the exact ${PHASE1_ZONE_NAME} resource.`);
  return [...new Set(issues)];
}

function expiryMatches(value: CredentialToken): boolean {
  if (value.expiryState !== 'explicit' || !value.expiresOn) return false;
  const expires = new Date(value.expiresOn).valueOf();
  if (!Number.isFinite(expires)) return false;
  if (value.name === EXPECTED_CI_TOKEN_NAME) return expires === new Date(EXPECTED_CI_TOKEN_EXPIRY).valueOf();
  if (OLD_TOKEN_IDS.some((id) => id === value.id)) return true;
  if (!value.issuedOn) return false;
  const issued = new Date(value.issuedOn).valueOf();
  return Number.isFinite(issued) && Math.abs(expires - issued - 90 * DAY) <= DAY;
}

function policyCountMatches(value: CredentialToken): boolean { return value.policies?.length === 2; }

function exactScopes(value: CredentialToken): boolean {
  const groups = (value.policies ?? []).flatMap((policy) => policy.permissionGroups);
  const comparison = scopeComparison(value);
  return groups.length === EXPECTED_GRANT_COUNT && new Set(groups.map((group) => group.id)).size === EXPECTED_GRANT_COUNT && comparison.actual.length === EXPECTED_GRANT_COUNT && !comparison.missing.length && !comparison.extra.length;
}

function grantCountIssue(count: number): string {
  return `Cloudflare API returned ${count} permission groups for ${EXPECTED_CI_TOKEN_NAME}; expected exactly ${EXPECTED_GRANT_COUNT}. This is an upstream token-grant failure, not a scoped token. The separate catalog is not a grant source.`;
}

function replacementIssues(value: CredentialToken): string[] {
  const issues: string[] = [];
  if (value.id === LEGACY_TOKEN_ID) issues.push(`The CI secret still uses legacy token ${LEGACY_TOKEN_ID}; it must be replaced, not edited in place.`);
  if (value.id === REJECTED_TOKEN_ID) issues.push(`The CI secret still uses rejected dashboard token ${REJECTED_TOKEN_ID} (clab-ops-ci); it must be replaced, not edited in place.`);
  if (value.name !== EXPECTED_CI_TOKEN_NAME) issues.push(`CI token name must be ${EXPECTED_CI_TOKEN_NAME}; found ${value.name ?? 'unavailable'}.`);
  if (value.status && value.status !== 'active') issues.push(`The CI token status is ${value.status}; expected active.`);
  if (!value.policies?.length || !value.policies.some((policy) => policy.permissionGroups.length)) issues.push('The CI token permission set could not be enumerated.');
  else {
    const comparison = scopeComparison(value);
    const count = value.policies.flatMap((policy) => policy.permissionGroups).length;
    if (count !== EXPECTED_GRANT_COUNT) issues.push(value.name === EXPECTED_CI_TOKEN_NAME ? grantCountIssue(count) : `CI token must have exactly ${EXPECTED_GRANT_COUNT} permission groups; found ${count}.`);
    if (comparison.missing.length || comparison.extra.length) issues.push(`CI token must have exactly the ${EXPECTED_GRANT_COUNT} intended permissions; ${comparison.missing.length} missing, ${comparison.extra.length} extra.`);
    if (count === EXPECTED_GRANT_COUNT && !exactScopes(value)) issues.push(`CI token permission IDs must be distinct and match exactly the ${EXPECTED_GRANT_COUNT} intended permissions.`);
  }
  if (value.policies !== undefined && !policyCountMatches(value)) issues.push(`CI token must have exactly two policies (account and zone); found ${value.policies.length}.`);
  issues.push(...resourceIssues(value));
  if (value.name === EXPECTED_CI_TOKEN_NAME) {
    if (value.expiryState === 'none') issues.push(`The CI token has no expiry set; the operator must provide expires_on ${EXPECTED_CI_TOKEN_EXPIRY} in the API POST and verify it before installation; no in-place repair is attempted.`);
    else if (!expiryMatches(value)) issues.push(`The CI token must have explicit expires_on ${EXPECTED_CI_TOKEN_EXPIRY} from the API POST; found ${value.expiresOn ?? 'unavailable'}.`);
  } else if (value.expiryState === 'none') issues.push(value.id === REJECTED_TOKEN_ID ? 'The rejected dashboard token has no expiry; replace it with API-created v2, not an in-place repair.' : 'The CI token has no expiry set; set an explicit 90-day expiry.');
  else if (!expiryMatches(value)) issues.push('The CI token must have an explicit 90-day expiry from issuance (within one day for dashboard date precision); Cloudflare metadata could not confirm it.');
  return [...new Set(issues)];
}

function replacementState(value: CredentialToken): ReplacementState {
  const name = value.name === EXPECTED_CI_TOKEN_NAME && !OLD_TOKEN_IDS.some((id) => id === value.id);
  const policies = policyCountMatches(value);
  const scopes = exactScopes(value);
  const resources = !resourceIssues(value).length;
  const expiry = expiryMatches(value);
  return { name, policies, scopes, resources, expiry, ready: name && policies && scopes && resources && expiry && (!value.status || value.status === 'active') };
}

function permissionGroupId(value: CredentialToken, name: string): string | undefined {
  return (value.policies ?? []).filter((policy) => policy.effect === 'allow' || policy.effect === undefined).flatMap((policy) => policy.permissionGroups).find((group) => normalizedPermission(group.name ?? '') === normalizedPermission(name))?.id;
}

function hasAccountTokenWrite(value: CredentialToken): boolean {
  return Boolean(permissionGroupId(value, 'Account API Tokens Write'));
}

function updatePolicies(raw: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(raw) || !raw.length) throw new Error('CI token policies were unavailable; refusing to update expiry without preserving permissions.');
  return raw.map((item) => {
    const policy = record(item);
    if (!text(policy.effect) || !Array.isArray(policy.permission_groups) || !policy.permission_groups.length || policy.resources === undefined) throw new Error('CI token policy details were incomplete; refusing to update expiry.');
    const groups = policy.permission_groups.map((group) => {
      const id = text(record(group).id);
      if (!id) throw new Error('CI token permission group ID was missing; refusing to update expiry.');
      return { id };
    });
    const resources = typeof policy.resources === 'string' ? JSON.parse(policy.resources) as unknown : policy.resources;
    if (!resources || typeof resources !== 'object' || Array.isArray(resources)) throw new Error('CI token policy resources were invalid; refusing to update expiry.');
    return { effect: text(policy.effect), permission_groups: groups, resources };
  });
}

async function verify(token: string, fetchImpl: typeof fetch): Promise<CredentialAudit['verification']> {
  const errors: string[] = [];
  for (const endpoint of [`/accounts/${PHASE1_ACCOUNT_ID}/tokens/verify`, '/user/tokens/verify']) {
    try {
      const result = record((await cloudflare(endpoint, token, fetchImpl)).result);
      const id = text(result.id);
      if (id) return { id, ...(text(result.status) ? { status: text(result.status) } : {}), endpoint, errors };
      errors.push(`${endpoint} did not return a token ID.`);
    } catch (error) { errors.push(message(error)); }
  }
  return { errors };
}

async function selfDetail(id: string, token: string, fetchImpl: typeof fetch): Promise<{ endpoint: string; raw: Record<string, unknown> }> {
  const errors: string[] = [];
  for (const endpoint of [`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${id}`, `/user/tokens/${id}`]) {
    try {
      const result = record((await cloudflare(endpoint, token, fetchImpl)).result);
      if (text(result.id) !== id) throw new Error(`${endpoint} returned a different or missing token ID.`);
      return { endpoint, raw: result };
    } catch (error) { errors.push(message(error)); }
  }
  throw new Error(errors.join('; '));
}

function catalogPermissions(rows: unknown[]): Map<string, CredentialPermission> {
  return new Map(rows.flatMap((row) => {
    const item = record(row);
    const id = text(item.id);
    const name = text(item.name);
    const scopes = item.scopes ?? record(item.meta).scopes;
    return id && name ? [[id, { id, name, ...(text(scopes) ? { scope: text(scopes) } : {}), ...(Array.isArray(scopes) ? { scopes: scopes.filter((scope): scope is string => typeof scope === 'string') } : {}) }] as const] : [];
  }));
}

const PERMISSION_CATALOG_ENDPOINT = `/accounts/${PHASE1_ACCOUNT_ID}/tokens/permission_groups?per_page=1000`;

async function permissionNames(readToken: string, fetchImpl: typeof fetch): Promise<Map<string, CredentialPermission>> {
  const response = await cloudflare(PERMISSION_CATALOG_ENDPOINT, readToken, fetchImpl);
  return catalogPermissions(Array.isArray(response.result) ? response.result : []);
}

function detailResources(value: unknown, secrets: string[]): { type: 'absent' | 'null' | 'json-string' | 'string' | 'object' | 'array' | 'invalid'; value?: unknown } {
  const sanitize = (item: unknown, depth = 0): unknown => {
    if (depth > 8) return '[TRUNCATED]';
    if (typeof item === 'string') return secrets.includes(item) ? '[REDACTED]' : item.length <= 500 ? item : '[TRUNCATED]';
    if (item === null || typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item))) return item;
    if (Array.isArray(item)) return item.slice(0, 100).map((entry) => sanitize(entry, depth + 1));
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).slice(0, 100).map(([key, entry]) => [secrets.includes(key) ? '[REDACTED]' : key.slice(0, 200), sanitize(entry, depth + 1)]));
    return '[UNSUPPORTED]';
  };
  if (value === undefined) return { type: 'absent' };
  if (value === null) return { type: 'null', value: null };
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value) as unknown; if (parsed && typeof parsed === 'object') return { type: 'json-string', value: sanitize(parsed) }; } catch { /* preserve non-JSON strings below */ }
    return { type: 'string', value: sanitize(value) };
  }
  if (Array.isArray(value)) return { type: 'array', value: sanitize(value) };
  if (value && typeof value === 'object') return { type: 'object', value: sanitize(value) };
  return { type: 'invalid', value: sanitize(value) };
}

export async function inspectTokenDetail(options: { token: string; readToken?: string; tokenId?: string; includeCatalog?: boolean; fetchImpl?: typeof fetch }): Promise<TokenDetailInspection> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const ciToken = options.token.trim();
  const reader = options.readToken?.trim();
  const separate = reader && reader !== ciToken ? reader : undefined;
  const safeMessage = (error: unknown) => [ciToken, separate].filter((value): value is string => Boolean(value)).reduce((value, secret) => value.replaceAll(secret, '[REDACTED]'), message(error));
  const result: TokenDetailInspection = { status: 'blocked', attempts: [], issues: [] };
  const requested = options.tokenId?.trim();
  if (requested && !/^[A-Za-z0-9_-]{1,128}$/.test(requested)) { result.issues.push('The requested Cloudflare token ID contains invalid characters.'); return result; }
  const tokenId = requested || (ciToken ? (await verify(ciToken, fetchImpl)).id : undefined);
  if (!tokenId) { result.issues.push('The CI credential could not be verified and no explicit token ID was supplied.'); return result; }
  const endpoint = `/accounts/${PHASE1_ACCOUNT_ID}/tokens/${tokenId}`;
  result.tokenId = tokenId;
  result.endpoint = endpoint;
  let raw: Record<string, unknown> | undefined;
  let bearer: string | undefined;
  for (const [credential, value] of (separate ? [['separate-read', separate], ...(ciToken ? [['ci-self', ciToken]] : [])] : ciToken ? [['ci-self', ciToken]] : []) as Array<['separate-read' | 'ci-self', string]>) {
    try {
      const response = record((await cloudflare(endpoint, value, fetchImpl)).result);
      if (text(response.id) !== tokenId) throw new Error(`Cloudflare token detail returned a different or missing ID for ${tokenId}.`);
      raw = response;
      bearer = value;
      result.credential = credential;
      result.attempts.push({ credential, status: 'passed' });
      break;
    } catch (error) { result.attempts.push({ credential, status: 'blocked', issue: safeMessage(error) }); }
  }
  if (!raw || !bearer) { result.issues.push('Exact account token detail could not be read; grant counts and expiry are unverified.'); return result; }
  const rawPolicies = Array.isArray(raw.policies) ? raw.policies : undefined;
  const policies = (rawPolicies ?? []).map((value) => {
    const policy = record(value);
    const rawGroups = Array.isArray(policy.permission_groups) ? policy.permission_groups : [];
    const groups = rawGroups.map((value) => {
      const group = record(value);
      const scopes = group.scopes ?? record(group.meta).scopes;
      return { ...(text(group.id) ? { id: text(group.id) } : {}), ...(text(group.name) ? { name: text(group.name) } : {}), ...(typeof scopes === 'string' && text(scopes) ? { scopes: [text(scopes)!] } : Array.isArray(scopes) && scopes.some((scope) => typeof scope === 'string' && scope.trim()) ? { scopes: scopes.filter((scope): scope is string => typeof scope === 'string' && Boolean(scope.trim())) } : {}) };
    });
    const resources = detailResources(policy.resources, [ciToken, separate].filter((value): value is string => Boolean(value)));
    return { ...(text(policy.effect) ? { effect: text(policy.effect) } : {}), groupCount: rawGroups.length, groups, resourcesType: resources.type, ...(resources.type === 'absent' ? {} : { resources: resources.value }) };
  });
  const expiry = raw.expires_on;
  const expiryField = expiry === undefined ? 'absent' : expiry === null ? 'null' : iso(expiry) ? 'present' : 'invalid';
  const groups = policies.flatMap((policy) => policy.groups);
  result.token = { id: tokenId, ...(text(raw.name) ? { name: text(raw.name) } : {}), ...(text(raw.status) ? { status: text(raw.status) } : {}), ...(iso(raw.issued_on) ? { issuedOn: iso(raw.issued_on) } : {}), expiryField, ...(iso(expiry) ? { expiresOn: iso(expiry) } : {}), policyCount: rawPolicies?.length ?? 0, groupCount: policies.reduce((total, policy) => total + policy.groupCount, 0), uniqueGroupIdCount: new Set(groups.map((group) => group.id).filter((id): id is string => Boolean(id))).size, uniqueGroupNameCount: new Set(groups.map((group) => group.name).filter((name): name is string => Boolean(name))).size, policies };
  if (!rawPolicies) result.issues.push('Cloudflare token detail did not include a policies array; grants cannot be assessed.');
  if (expiryField === 'invalid') result.issues.push('Cloudflare token detail returned an invalid expires_on value.');
  let names = new Map<string, CredentialPermission>();
  if (options.includeCatalog) {
    try {
      const response = await cloudflare(PERMISSION_CATALOG_ENDPOINT, bearer, fetchImpl);
      if (!Array.isArray(response.result)) throw new Error('Cloudflare permission catalog did not return an array.');
      names = catalogPermissions(response.result);
      result.catalog = { endpoint: PERMISSION_CATALOG_ENDPOINT, status: 'passed', groupCount: response.result.length, namesResolved: groups.filter((group) => group.id && !group.name && names.has(group.id)).length };
    } catch (error) { result.catalog = { endpoint: PERMISSION_CATALOG_ENDPOINT, status: 'blocked', issue: safeMessage(error) }; }
  }
  const parsed = token(expiryField === 'invalid' ? { ...raw, expires_on: undefined } : raw);
  if (parsed.policies) parsed.policies = parsed.policies.map((policy) => ({ ...policy, permissionGroups: policy.permissionGroups.map((group) => mergePermission(group, names.get(group.id))) }));
  const replacementIssuesFound = replacementIssues(parsed);
  result.replacement = { ...replacementState(parsed), issues: replacementIssuesFound };
  if (parsed.name === EXPECTED_CI_TOKEN_NAME) {
    if (result.token.groupCount !== EXPECTED_GRANT_COUNT) result.issues.push(grantCountIssue(result.token.groupCount));
    result.issues.push(...replacementIssuesFound);
  }
  result.issues = [...new Set(result.issues)];
  result.status = result.issues.length ? 'blocked' : 'passed';
  return result;
}

export function routingProofIssues(proof: RotationProof | undefined, ciId: string, runId: string, now = new Date()): string[] {
  if (!/^\d+$/.test(runId)) return ['Old-token revocation requires a numeric Phase 1 routing run ID.'];
  if (!proof) return ['Old-token revocation requires downloaded evidence from a successful Phase 1 routing run.'];
  const run = record(proof.run);
  const credential = record(proof.credential);
  const ci = record(credential.ci);
  const acceptance = record(proof.acceptance);
  const issues: string[] = [];
  if (OLD_TOKEN_IDS.some((id) => id === ciId)) issues.push('The current CI token is a known old token; it cannot be the replacement in routing proof.');
  if (String(run.id ?? '') !== runId || run.status !== 'completed' || run.conclusion !== 'success' || run.event !== 'workflow_dispatch' || run.path !== '.github/workflows/phase1-live.yml') issues.push('The supplied run is not a successful manual Phase 1 live routing run.');
  if (credential.runId !== runId || ci.id !== ciId || !credentialHygienePassed(proof.credential, now)) issues.push('The routing run did not use the exact replacement CI credential or its hygiene evidence did not pass.');
  if (acceptance.status !== 'passed' || acceptance.accountId !== PHASE1_ACCOUNT_ID || acceptance.zoneId !== PHASE1_ZONE_ID || acceptance.dnsRecords !== 12 || acceptance.workerRoutes !== 4) issues.push('The routing run did not pass the live DNS and route criteria (12 records and four routes).');
  const health = Array.isArray(acceptance.health) ? acceptance.health.map(record) : [];
  const expected = new Set(['deploy-api', 'webhook-in', 'oauth-callback', 'tenant-router']);
  if (health.length !== 4 || !health.every((item) => item.status === 200 && typeof item.worker === 'string' && expected.has(item.worker)) || new Set(health.map((item) => item.worker)).size !== 4) issues.push('The routing run did not pass all four health owners.');
  const certificates = record(acceptance.certificates);
  if (Object.keys(certificates).length !== 4 || !Object.values(certificates).every((value) => { const certificate = record(value); return certificate.authorized === true && typeof certificate.subjectAltName === 'string' && certificate.subjectAltName.split(',').some((name) => name.trim().replace(/^DNS:/i, '') === `*.${PHASE1_ZONE_NAME}`); })) issues.push('The routing run did not pass first-level TLS for all four hosts.');
  const marketing = record(acceptance.marketing);
  if (record(marketing[PHASE1_ZONE_NAME]).status !== 200 || record(marketing[`www.${PHASE1_ZONE_NAME}`]).status !== 200) issues.push('The routing run did not preserve apex/www marketing responses.');
  if (record(acceptance.deeper).http !== '000') issues.push('The routing run did not confirm deeper curl 000.');
  return issues;
}

export async function auditCredential(options: { token: string; readToken?: string; writeToken?: string; confirmation?: string; runId?: string; routingRunId?: string; routingProof?: RotationProof; now?: Date; fetchImpl?: typeof fetch }): Promise<CredentialAudit> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const ciToken = options.token.trim();
  const readToken = options.readToken?.trim();
  const audit: CredentialAudit = { status: 'blocked', accountId: PHASE1_ACCOUNT_ID, ...(options.runId ? { runId: options.runId } : {}), referenceRun: PHASE1_REFERENCE_RUN, tokens: [], oldTokens: [], referenceMatches: [], verification: { errors: [] }, readTokenAvailable: Boolean(readToken && readToken !== ciToken), listing: { attempted: false, status: 'not-attempted' }, throwaway: { attempted: false, created: false, revoked: false }, identity: { possibleUserApiKey: false }, mutation: { requested: options.confirmation === 'APPLY', writeTokenAvailable: Boolean(options.writeToken?.trim() && options.writeToken.trim() !== ciToken), selfWriteAvailable: false, ...(options.routingRunId ? { routingRunId: options.routingRunId } : {}), revocationVerified: false, actions: [], errors: [] }, warnings: [], issues: [] };
  if (!ciToken) { audit.issues.push('CLOUDFLARE_API_TOKEN is unavailable; the CI credential cannot be identified.'); return audit; }
  if (options.confirmation && options.confirmation !== 'APPLY') { audit.issues.push('Credential mutation confirmation must be exactly APPLY; nothing was changed.'); return audit; }
  let listed: Array<Record<string, unknown>> = [];
  if (!readToken || readToken === ciToken) audit.listing.reason = 'A separate CLOUDFLARE_TOKEN_READ_API_TOKEN with Account API Tokens Read is required for listing; the routing token was not used for listing.';
  else {
    audit.listing.attempted = true;
    try {
      listed = await liveList(`/accounts/${PHASE1_ACCOUNT_ID}/tokens?per_page=50`, readToken, fetchImpl);
      audit.tokens = listed.map(token);
      syncOldTokens(audit, audit.tokens);
      audit.listing.status = 'passed';
    } catch (error) { audit.listing = { attempted: true, status: 'failed', reason: `Account token listing failed: ${message(error)}. Use a separate Account API Tokens Read credential.` }; }
  }
  audit.verification = await verify(ciToken, fetchImpl);
  const raw = new Map<string, Record<string, unknown>>();
  for (const item of listed) { const id = text(item.id); if (id) raw.set(id, item); }
  if (audit.verification.id) audit.identity = { method: 'verify', id: audit.verification.id, possibleUserApiKey: false };
  if (audit.verification.id && (audit.listing.status !== 'passed' || !audit.tokens.some((item) => item.id === audit.verification.id))) {
    try {
      const detail = await selfDetail(audit.verification.id, ciToken, fetchImpl);
      raw.set(audit.verification.id, detail.raw);
      const own = token(detail.raw);
      audit.detail = { endpoint: detail.endpoint, credential: 'ci-self', catalogUsed: false };
      audit.ci = own;
      audit.identity.name = own.name;
      syncOldTokens(audit, [own]);
      if (inReferenceWindow(own.lastUsedOn)) audit.referenceMatches.push({ id: own.id, ...(own.name ? { name: own.name } : {}), lastUsedOn: own.lastUsedOn! });
    } catch (error) { audit.issues.push(`CI token self-detail failed: ${message(error)}; its name and scopes still require Account API Tokens Read.`); }
  }
  if (audit.listing.status !== 'passed' && !audit.ci) {
    if (audit.listing.reason) audit.issues.push(audit.listing.reason);
    if (audit.verification.id) audit.issues.push(`CI credential verification returned token ID ${audit.verification.id}; its name and scopes still require Account API Tokens Read.`);
    return audit;
  }
  if (audit.listing.status === 'passed') audit.referenceMatches = audit.tokens.filter((item) => inReferenceWindow(item.lastUsedOn)).map((item) => ({ id: item.id, ...(item.name ? { name: item.name } : {}), lastUsedOn: item.lastUsedOn! }));
  const verified = audit.verification.id ? audit.tokens.find((item) => item.id === audit.verification.id) : undefined;
  if (audit.verification.id && audit.listing.status === 'passed' && !verified && !audit.ci) audit.issues.push(`CI credential verified as ${audit.verification.id}, but it is not in the account token list; it may be user-owned.`);
  if (verified) {
    audit.identity = { method: 'verify', id: verified.id, ...(verified.name ? { name: verified.name } : {}), possibleUserApiKey: false };
    if (audit.referenceMatches.length && !audit.referenceMatches.some((item) => item.id === verified.id)) audit.warnings.push(`Verified CI token ${verified.id} differs from historical reference-run last_used_on matches; direct self-verification remains the identity evidence and is not a revocation conflict.`);
  } else if (audit.referenceMatches.length === 1 && !audit.verification.id) {
    const match = audit.referenceMatches[0];
    audit.identity = { method: 'last-used', id: match.id, ...(match.name ? { name: match.name } : {}), possibleUserApiKey: false };
  } else if (audit.referenceMatches.length > 1 && !audit.verification.id) {
    audit.issues.push(`Multiple account tokens matched reference run ${PHASE1_REFERENCE_RUN.id}; CI identity is ambiguous.`);
  } else if (!audit.verification.id && audit.listing.status === 'passed') {
    audit.identity.possibleUserApiKey = true;
    audit.issues.push(`No account token had last_used_on inside reference run ${PHASE1_REFERENCE_RUN.id}; the CI secret may be a User API Key or user-owned token.`);
  }

  const detailToken = readToken && readToken !== ciToken ? readToken : ciToken;
  if (audit.identity.id && !audit.ci) {
    const listed = audit.tokens.find((item) => item.id === audit.identity.id);
    if (listed) {
      try {
        const endpoint = `/accounts/${PHASE1_ACCOUNT_ID}/tokens/${listed.id}`;
        const detail = record((await cloudflare(endpoint, detailToken, fetchImpl)).result);
        if (text(detail.id) !== listed.id) throw new Error(`Cloudflare token detail returned a different or missing ID for ${listed.id}.`);
        raw.set(listed.id, detail);
        audit.ci = mergeToken(listed, token(detail));
        audit.detail = { endpoint, credential: readToken && readToken !== ciToken ? 'separate-read' : 'ci-self', catalogUsed: false };
      } catch (error) { audit.ci = listed; audit.issues.push(`CI token detail failed: ${message(error)}`); }
    }
  }
  for (const listedOld of audit.oldTokens.filter((item) => item.id !== audit.identity.id)) {
    try {
      const detail = record((await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${listedOld.id}`, detailToken, fetchImpl)).result);
      if (text(detail.id) !== listedOld.id) throw new Error(`Cloudflare token detail returned a different or missing ID for ${listedOld.id}.`);
      raw.set(listedOld.id, detail);
      syncOldTokens(audit, [mergeToken(listedOld, token(detail))]);
    } catch (error) { audit.warnings.push(`${listedOld.id === LEGACY_TOKEN_ID ? 'Legacy' : 'Rejected dashboard'} token detail failed: ${message(error)}; the account listing still identifies it.`); }
  }
  if (audit.ci?.policies?.some((policy) => policy.permissionGroups.some((group) => !group.name))) {
    try {
      const names = await permissionNames(detailToken, fetchImpl);
      if (audit.detail) audit.detail.catalogUsed = true;
      audit.ci.policies = audit.ci.policies.map((policy) => ({ ...policy, permissionGroups: policy.permissionGroups.map((group) => mergePermission(group, names.get(group.id))) }));
    } catch (error) { audit.issues.push(`Permission-group names could not be resolved: ${message(error)}`); }
  }
  if (audit.ci) {
    if (audit.detail) {
      const groups = (audit.ci.policies ?? []).flatMap((policy) => policy.permissionGroups);
      audit.detail.policyCount = audit.ci.policies?.length ?? 0;
      audit.detail.groupCount = groups.length;
      audit.detail.uniqueGroupIdCount = new Set(groups.map((group) => group.id)).size;
      audit.detail.uniqueGroupNameCount = new Set(groups.map((group) => group.name).filter((name): name is string => Boolean(name))).size;
    }
    if (audit.ci.policies?.some((policy) => policy.permissionGroups.length)) {
      const comparison = scopeComparison(audit.ci);
      audit.scopeComparison = comparison;
      if (comparison.missing.length || comparison.extra.length) audit.warnings.push(`CI token permissions differ from the intended ${EXPECTED_GRANT_COUNT}: ${comparison.missing.length} missing; ${comparison.extra.length} extra. The actual permission set is enumerated in evidence; no scopes were changed.`);
    }
    audit.replacement = replacementState(audit.ci);
    if (audit.ci.expiresOn && new Date(audit.ci.expiresOn).valueOf() <= (options.now ?? new Date()).valueOf()) audit.issues.push('The CI token expiry is not in the future.');
  }
  if (audit.ci && oldToken(audit.ci)) syncOldTokens(audit, [audit.ci]);
  if (audit.ci && audit.identity.method === 'verify' && audit.ci.id === audit.verification.id) audit.mutation.selfWriteAvailable = hasAccountTokenWrite(audit.ci);
  const separateWrite = options.writeToken?.trim() && options.writeToken.trim() !== ciToken ? options.writeToken.trim() : undefined;
  const writeToken = separateWrite ?? (audit.mutation.selfWriteAvailable ? ciToken : undefined);
  if (audit.mutation.requested && audit.listing.status !== 'passed' && audit.identity.method === 'verify' && audit.ci?.id === LEGACY_TOKEN_ID && writeToken) {
    const permissionId = permissionGroupId(audit.ci, 'Account API Tokens Read');
    if (permissionId) {
      audit.throwaway.attempted = true;
      audit.throwaway.name = `clab-phase1-read-${options.runId ?? 'manual'}`;
      let temporaryValue: string | undefined;
      try {
        const expires = new Date((options.now ?? new Date()).valueOf() + 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
        const created = record((await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens`, writeToken, fetchImpl, { method: 'POST', body: { name: audit.throwaway.name, policies: [{ effect: 'allow', permission_groups: [{ id: permissionId }], resources: { [`com.cloudflare.api.account.${PHASE1_ACCOUNT_ID}`]: '*' } }], expires_on: expires }, includeErrorMessage: true })).result);
        audit.throwaway.id = text(created.id);
        temporaryValue = text(created.value);
        if (!audit.throwaway.id || !temporaryValue) throw new Error('Cloudflare did not return the temporary token ID and value; no value was logged.');
        audit.throwaway.created = true;
        const temporaryTokens = await liveList(`/accounts/${PHASE1_ACCOUNT_ID}/tokens?per_page=50`, temporaryValue, fetchImpl);
        audit.tokens = temporaryTokens.map(token);
        audit.listing = { attempted: true, status: 'passed' };
        for (const item of temporaryTokens) { const id = text(item.id); if (id && !raw.has(id)) raw.set(id, item); }
        audit.referenceMatches = audit.tokens.filter((item) => inReferenceWindow(item.lastUsedOn)).map((item) => ({ id: item.id, ...(item.name ? { name: item.name } : {}), lastUsedOn: item.lastUsedOn! }));
        const listedCi = audit.tokens.find((item) => item.id === audit.ci?.id);
        if (listedCi?.lastUsedOn) audit.ci.lastUsedOn = listedCi.lastUsedOn;
        syncOldTokens(audit, [...audit.tokens, audit.ci]);
        if (audit.referenceMatches.length && !audit.referenceMatches.some((item) => item.id === audit.ci?.id)) audit.warnings.push(`Verified CI token ${audit.ci.id} differs from historical reference-run last_used_on matches; direct self-verification remains the identity evidence and is not a revocation conflict.`);
      } catch (error) { audit.issues.push(`Temporary Account API Tokens Read listing failed: ${message(error)}`); }
      finally {
        if (audit.throwaway.id) {
          try { await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.throwaway.id}`, writeToken, fetchImpl, { method: 'DELETE', includeErrorMessage: true }); audit.throwaway.revoked = true; }
          catch (error) { audit.issues.push(`Temporary token ${audit.throwaway.id} could not be revoked: ${message(error)}`); }
        }
      }
    } else audit.warnings.push('The verified CI token does not expose the Account API Tokens Read permission-group ID; temporary listing was not attempted.');
  }
  if (audit.mutation.requested && audit.identity.id && audit.ci) {
    const expiryRepairAllowed = audit.ci.id === LEGACY_TOKEN_ID;
    if (!writeToken && ((expiryRepairAllowed && audit.ci.expiryState === 'none') || (options.routingRunId && audit.oldTokens.length))) audit.mutation.errors.push('A separate CLOUDFLARE_TOKEN_WRITE_API_TOKEN with Account API Tokens Write is required for the requested mutation; the verified CI token does not have that existing permission. Nothing was changed.');
    if (expiryRepairAllowed && audit.ci.expiryState === 'none' && writeToken) {
      try {
        const detail = raw.get(audit.ci.id) ?? {};
        const expiresOn = new Date((options.now ?? new Date()).valueOf() + 90 * 24 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
        const body = { name: audit.ci.name, policies: updatePolicies(detail.policies), ...(text(detail.status) ? { status: text(detail.status) } : {}), ...(detail.condition !== undefined ? { condition: detail.condition } : {}), ...(text(detail.not_before) ? { not_before: text(detail.not_before) } : {}), expires_on: expiresOn };
        if (!body.name) throw new Error('CI token name was unavailable; refusing to update expiry.');
        await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.ci.id}`, writeToken, fetchImpl, { method: 'PUT', body, includeErrorMessage: true });
        const refreshed = token((await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.ci.id}`, detailToken, fetchImpl)).result);
        if (refreshed.expiryState !== 'explicit' || !refreshed.expiresOn || new Date(refreshed.expiresOn).valueOf() !== new Date(expiresOn).valueOf()) throw new Error('Cloudflare did not confirm the requested expiry after update.');
        audit.ci = mergeToken(audit.ci, refreshed);
        syncOldTokens(audit, [audit.ci]);
        audit.mutation.actions.push(`Set historical CI token ${audit.ci.name ?? audit.ci.id} expiry to ${expiresOn} (90 days${separateWrite ? '' : '; used its existing verified Account API Tokens Write permission without changing scopes'}).`);
      } catch (error) { audit.mutation.errors.push(`Expiry update failed: ${message(error)}`); }
    }
    if (options.routingRunId) {
      const proofIssues = routingProofIssues(options.routingProof, audit.ci.id, options.routingRunId, options.now ?? new Date());
      if (audit.identity.method !== 'verify' || audit.verification.id !== audit.ci.id || !replacementState(audit.ci).ready || audit.identity.conflict) proofIssues.push('The current CI token is not directly verified as the exact replacement; old-token revocation is refused.');
      if (audit.ci.expiresOn && new Date(audit.ci.expiresOn).valueOf() <= (options.now ?? new Date()).valueOf()) proofIssues.push('The replacement token has expired; old-token revocation is refused.');
      if (audit.listing.status !== 'passed' || !readToken || readToken === ciToken) proofIssues.push('A separate Account API Tokens Read credential and a successful account listing are required to verify revocation of both old tokens.');
      else if (!audit.tokens.some((item) => item.id === audit.ci?.id)) proofIssues.push('The separate account listing did not include the directly verified v2 ID; it cannot verify revocation of both old tokens.');
      if (audit.oldTokens.length && !separateWrite) proofIssues.push('A separate Account API Tokens Write credential is required for revoking the old tokens.');
      if (proofIssues.length) audit.mutation.errors.push(`Old-token revocation refused: ${proofIssues.join(' ')}`);
      else {
        try {
          for (const old of audit.oldTokens) {
            try {
              await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${old.id}`, separateWrite!, fetchImpl, { method: 'DELETE' });
              audit.mutation.actions.push(`Revoked ${old.id === LEGACY_TOKEN_ID ? 'legacy' : 'rejected dashboard'} token ${old.name ?? old.id} (${old.id}) after Phase 1 routing run ${options.routingRunId} passed 7/7 with the replacement.`);
            } catch (error) { if (!(error instanceof CloudflareApiError && error.status === 404)) audit.mutation.errors.push(`Old token ${old.id} revocation failed: ${message(error)}`); }
          }
          const remaining = (await liveList(`/accounts/${PHASE1_ACCOUNT_ID}/tokens?per_page=50`, readToken!, fetchImpl)).map(token);
          audit.tokens = remaining;
          syncOldTokens(audit, remaining, true);
          if (!remaining.some((item) => item.id === audit.ci?.id)) throw new Error('The separate account listing did not include the directly verified v2 ID after revocation.');
          if (audit.oldTokens.length) throw new Error(`Cloudflare still lists old token IDs after revocation: ${audit.oldTokens.map((item) => item.id).join(', ')}.`);
          audit.mutation.revocationVerified = true;
        } catch (error) { audit.mutation.errors.push(`Old-token revocation verification failed: ${message(error)}`); }
      }
    }
  }
  if (audit.mutation.requested && !audit.identity.id) audit.issues.push('No credential mutation was attempted because CI identity is not established.');
  if (audit.mutation.errors.length) audit.issues.push(...audit.mutation.errors);
  if (audit.ci) {
    audit.replacement = replacementState(audit.ci);
    audit.issues.push(...replacementIssues(audit.ci));
    if (audit.ci.name === EXPECTED_CI_TOKEN_NAME && audit.identity.method !== 'verify') audit.issues.push('The v2 CI token must be directly verified; historical last_used_on is not replacement identity evidence.');
    if (audit.ci.name === EXPECTED_CI_TOKEN_NAME && audit.detail?.endpoint !== `/accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.ci.id}`) audit.issues.push(`The v2 CI token requires exact account token detail at /accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.ci.id}; user-token detail is insufficient.`);
    if (audit.ci.name === EXPECTED_CI_TOKEN_NAME && audit.detail?.endpoint === `/accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.ci.id}`) {
      const exact = raw.get(audit.ci.id);
      if (text(exact?.name) !== EXPECTED_CI_TOKEN_NAME) audit.issues.push('Exact account token detail did not confirm the v2 name; listing metadata is insufficient.');
      if (!Array.isArray(exact?.policies)) audit.issues.push('Exact account token detail did not return policies; listing metadata is insufficient.');
      if (!iso(exact?.expires_on)) audit.issues.push('Exact account token detail did not return populated expires_on; listing metadata is insufficient.');
    }
  }
  for (const old of audit.oldTokens) if (audit.identity.id !== old.id && !audit.warnings.includes(oldTokenWarning(old))) audit.warnings.push(oldTokenWarning(old));
  audit.status = audit.issues.length ? 'open' : audit.ci ? 'passed' : 'blocked';
  return audit;
}

export function credentialHygienePassed(value: unknown, now = new Date()): boolean {
  const audit = record(value);
  const ci = record(audit.ci);
  const expiry = iso(ci.expiresOn);
  const comparison = record(audit.scopeComparison);
  const identity = record(audit.identity);
  const detail = record(audit.detail);
  const rawPolicies = Array.isArray(ci.policies) ? ci.policies : [];
  const policies = rawPolicies.map((policy) => {
    const item = record(policy);
    return { ...(typeof item.effect === 'string' ? { effect: item.effect } : {}), permissionGroups: Array.isArray(item.permissionGroups) ? item.permissionGroups.map((group) => record(group)).filter((group) => typeof group.id === 'string').map((group) => ({ id: group.id as string, ...(typeof group.name === 'string' ? { name: group.name } : {}), ...(typeof group.scope === 'string' ? { scope: group.scope } : {}), ...(Array.isArray(group.scopes) ? { scopes: group.scopes.filter((scope): scope is string => typeof scope === 'string') } : {}) })) : [], ...(item.resources !== undefined ? { resources: item.resources } : {}) };
  });
  if (typeof ci.id !== 'string' || typeof ci.name !== 'string') return false;
  const parsed: CredentialToken = { id: ci.id, name: ci.name, ...(typeof ci.status === 'string' ? { status: ci.status } : {}), ...(typeof ci.issuedOn === 'string' ? { issuedOn: ci.issuedOn } : {}), ...(expiry ? { expiresOn: expiry } : {}), expiryState: ci.expiryState === 'explicit' ? 'explicit' : 'none', expiryField: ci.expiryField === 'present' ? 'present' : ci.expiryField === 'null' ? 'null' : 'absent', policies };
  return audit.status === 'passed' && audit.accountId === PHASE1_ACCOUNT_ID && record(audit.referenceRun).id === PHASE1_REFERENCE_RUN.id && identity.id === ci.id && identity.method === 'verify' && !identity.conflict && record(audit.verification).id === ci.id && detail.endpoint === `/accounts/${PHASE1_ACCOUNT_ID}/tokens/${ci.id}` && detail.policyCount === 2 && detail.groupCount === EXPECTED_GRANT_COUNT && detail.uniqueGroupIdCount === EXPECTED_GRANT_COUNT && (ci.status === undefined || ci.status === 'active') && Array.isArray(comparison.actual) && comparison.actual.length === EXPECTED_GRANT_COUNT && Array.isArray(comparison.missing) && comparison.missing.length === 0 && Array.isArray(comparison.extra) && comparison.extra.length === 0 && policies.length === 2 && exactScopes(parsed) && !replacementIssues(parsed).length && Boolean(expiry && new Date(expiry).valueOf() > now.valueOf()) && Array.isArray(audit.issues) && audit.issues.length === 0;
}
