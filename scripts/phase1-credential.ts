import { cloudflare, liveList } from './phase1-routing';

export const PHASE1_ACCOUNT_ID = '74d241df16b8aaa80914e3dbb6e16758';
export const PHASE1_REFERENCE_RUN = { id: '52110077347', startedAt: '2026-12-27T12:41:24Z', completedAt: '2026-12-27T12:42:32Z' } as const;
export const LEGACY_TOKEN_ID = 'ff2422c5443d66ab0d0c68e4ed3d25c7';
export const EXPECTED_CI_TOKEN_NAME = 'clab-ops';
export const INTENDED_PERMISSIONS = ['Zone → Workers Routes → Edit', 'Zone → DNS → Edit', 'Account → Workers Scripts → Edit', 'Zone → Zone → Read', 'Zone → SSL and Certificates → Read'] as const;

export interface CredentialPermission { id: string; name?: string; scope?: string }
export interface CredentialPolicy { effect?: string; permissionGroups: CredentialPermission[]; resources?: unknown }
export interface CredentialToken { id: string; name?: string; status?: string; issuedOn?: string; lastUsedOn?: string; expiryState: 'none' | 'explicit'; expiryField: 'absent' | 'null' | 'present'; expiresOn?: string; policies?: CredentialPolicy[] }
export interface CredentialAudit {
  status: 'passed' | 'open' | 'blocked';
  accountId: string;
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
  scopeComparison?: { intended: readonly string[]; actual: string[]; missing: string[]; extra: string[] };
  mutation: { requested: boolean; writeTokenAvailable: boolean; selfWriteAvailable: boolean; actions: string[]; errors: string[] };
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
        return { id: text(parsed.id) ?? '', ...(text(parsed.name) ? { name: text(parsed.name) } : {}), ...(text(meta.scopes) ? { scope: text(meta.scopes) } : {}) };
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

function mergeToken(base: CredentialToken, detail: CredentialToken): CredentialToken {
  return { ...base, ...detail, ...(detail.policies === undefined && base.policies !== undefined ? { policies: base.policies } : {}) };
}

function inReferenceWindow(value?: string): boolean {
  if (!value) return false;
  const time = new Date(value).valueOf();
  return time >= new Date(PHASE1_REFERENCE_RUN.startedAt).valueOf() && time <= new Date(PHASE1_REFERENCE_RUN.completedAt).valueOf();
}

function normalizedPermission(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').replace(/\bwrite\b/g, 'edit').trim();
}

const intended = new Set(['workers routes edit', 'dns edit', 'workers scripts edit', 'zone read', 'ssl and certificates read']);

function scopeComparison(value: CredentialToken): NonNullable<CredentialAudit['scopeComparison']> {
  const actual = [...new Set((value.policies ?? []).flatMap((policy) => policy.permissionGroups.map((group) => `${group.name ?? group.id}${policy.effect === 'deny' ? ' (deny)' : ''}`)))].sort();
  const normalized = new Set((value.policies ?? []).filter((policy) => policy.effect === 'allow' || policy.effect === undefined).flatMap((policy) => policy.permissionGroups.map((group) => normalizedPermission(group.name ?? group.id))));
  return {
    intended: INTENDED_PERMISSIONS,
    actual,
    missing: INTENDED_PERMISSIONS.filter((permission) => !normalized.has(normalizedPermission(permission.split(' → ').slice(1).join(' ')))),
    extra: actual.filter((permission) => !intended.has(normalizedPermission(permission))),
  };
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

async function selfDetail(id: string, token: string, fetchImpl: typeof fetch): Promise<Record<string, unknown>> {
  const errors: string[] = [];
  for (const endpoint of [`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${id}`, `/user/tokens/${id}`]) {
    try {
      const result = record((await cloudflare(endpoint, token, fetchImpl)).result);
      if (text(result.id) !== id) throw new Error(`${endpoint} returned a different or missing token ID.`);
      return result;
    } catch (error) { errors.push(message(error)); }
  }
  throw new Error(errors.join('; '));
}

async function permissionNames(readToken: string, fetchImpl: typeof fetch): Promise<Map<string, string>> {
  const response = await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/permission_groups`, readToken, fetchImpl);
  const rows = Array.isArray(response.result) ? response.result : [];
  return new Map(rows.flatMap((row) => {
    const item = record(row);
    const id = text(item.id);
    const name = text(item.name);
    return id && name ? [[id, name] as const] : [];
  }));
}

export async function auditCredential(options: { token: string; readToken?: string; writeToken?: string; confirmation?: string; runId?: string; now?: Date; fetchImpl?: typeof fetch }): Promise<CredentialAudit> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const readToken = options.readToken?.trim();
  const audit: CredentialAudit = { status: 'blocked', accountId: PHASE1_ACCOUNT_ID, referenceRun: PHASE1_REFERENCE_RUN, tokens: [], referenceMatches: [], verification: { errors: [] }, readTokenAvailable: Boolean(readToken && readToken !== options.token), listing: { attempted: false, status: 'not-attempted' }, throwaway: { attempted: false, created: false, revoked: false }, identity: { possibleUserApiKey: false }, mutation: { requested: options.confirmation === 'APPLY', writeTokenAvailable: Boolean(options.writeToken?.trim()), selfWriteAvailable: false, actions: [], errors: [] }, warnings: [], issues: [] };
  if (!options.token.trim()) { audit.issues.push('CLOUDFLARE_API_TOKEN is unavailable; the CI credential cannot be identified.'); return audit; }
  if (options.confirmation && options.confirmation !== 'APPLY') { audit.issues.push('Credential mutation confirmation must be exactly APPLY; nothing was changed.'); return audit; }
  let listed: Array<Record<string, unknown>> = [];
  if (!readToken || readToken === options.token) audit.listing.reason = 'A separate CLOUDFLARE_TOKEN_READ_API_TOKEN with Account API Tokens Read is required for listing; the routing token was not used for listing.';
  else {
    audit.listing.attempted = true;
    try {
      listed = await liveList(`/accounts/${PHASE1_ACCOUNT_ID}/tokens?per_page=50`, readToken, fetchImpl);
      audit.tokens = listed.map(token);
      audit.listing.status = 'passed';
    } catch (error) { audit.listing = { attempted: true, status: 'failed', reason: `Account token listing failed: ${message(error)}. Use a separate Account API Tokens Read credential.` }; }
  }
  audit.verification = await verify(options.token, fetchImpl);
  const raw = new Map<string, Record<string, unknown>>();
  for (const item of listed) { const id = text(item.id); if (id) raw.set(id, item); }
  if (audit.verification.id) audit.identity = { method: 'verify', id: audit.verification.id, possibleUserApiKey: false };
  if (audit.verification.id && (audit.listing.status !== 'passed' || !audit.tokens.some((item) => item.id === audit.verification.id))) {
    try {
      const detail = await selfDetail(audit.verification.id, options.token, fetchImpl);
      raw.set(audit.verification.id, detail);
      const own = token(detail);
      audit.ci = own;
      audit.identity.name = own.name;
      if (own.id === LEGACY_TOKEN_ID) audit.legacy = own;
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
    if (audit.referenceMatches.length && !audit.referenceMatches.some((item) => item.id === verified.id)) {
      audit.identity.conflict = `Verified CI token ${verified.id} differs from reference-run last_used_on matches; refusing legacy-token revocation until resolved.`;
      audit.issues.push(audit.identity.conflict);
    }
  } else if (audit.referenceMatches.length === 1 && !audit.verification.id) {
    const match = audit.referenceMatches[0];
    audit.identity = { method: 'last-used', id: match.id, ...(match.name ? { name: match.name } : {}), possibleUserApiKey: false };
  } else if (audit.referenceMatches.length > 1 && !audit.verification.id) {
    audit.issues.push(`Multiple account tokens matched reference run ${PHASE1_REFERENCE_RUN.id}; CI identity is ambiguous.`);
  } else if (!audit.verification.id && audit.listing.status === 'passed') {
    audit.identity.possibleUserApiKey = true;
    audit.issues.push(`No account token had last_used_on inside reference run ${PHASE1_REFERENCE_RUN.id}; the CI secret may be a User API Key or user-owned token.`);
  }

  const detailToken = readToken && readToken !== options.token ? readToken : options.token;
  const legacyListed = audit.tokens.find((item) => item.id === LEGACY_TOKEN_ID);
  if (legacyListed) audit.legacy = legacyListed;
  if (audit.identity.id && !audit.ci) {
    const listed = audit.tokens.find((item) => item.id === audit.identity.id);
    if (listed) {
      try {
        const detail = record((await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${listed.id}`, detailToken, fetchImpl)).result);
        raw.set(listed.id, detail);
        audit.ci = mergeToken(listed, token(detail));
      } catch (error) { audit.ci = listed; audit.issues.push(`CI token detail failed: ${message(error)}`); }
    }
  }
  if (legacyListed && legacyListed.id !== audit.identity.id) {
    try {
      const detail = record((await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${legacyListed.id}`, detailToken, fetchImpl)).result);
      raw.set(legacyListed.id, detail);
      audit.legacy = mergeToken(legacyListed, token(detail));
    } catch (error) { audit.issues.push(`Legacy token detail failed: ${message(error)}`); }
  }
  if (audit.ci?.policies?.some((policy) => policy.permissionGroups.some((group) => !group.name))) {
    try {
      const names = await permissionNames(detailToken, fetchImpl);
      audit.ci.policies = audit.ci.policies.map((policy) => ({ ...policy, permissionGroups: policy.permissionGroups.map((group) => ({ ...group, ...(names.has(group.id) ? { name: names.get(group.id) } : {}) })) }));
    } catch (error) { audit.issues.push(`Permission-group names could not be resolved: ${message(error)}`); }
  }
  if (audit.ci) {
    if (!audit.ci.name) audit.issues.push('The CI token name is unavailable.');
    if (audit.ci.status && audit.ci.status !== 'active') audit.issues.push(`The CI token status is ${audit.ci.status}; expected active.`);
    if (!audit.ci.policies?.length || !audit.ci.policies.some((policy) => policy.permissionGroups.length)) audit.issues.push('The CI token permission set could not be enumerated.');
    else {
      const comparison = scopeComparison(audit.ci);
      audit.scopeComparison = comparison;
      if (comparison.missing.length || comparison.extra.length) audit.warnings.push(`CI token permissions differ from the intended five: ${comparison.missing.length} missing; ${comparison.extra.length} extra. The actual permission set is enumerated in evidence; no scopes were changed.`);
    }
    if (audit.ci.expiryState === 'none') audit.issues.push('The CI token has no expiry set; set an explicit 30- or 90-day expiry.');
    if (audit.ci.expiresOn && new Date(audit.ci.expiresOn).valueOf() <= (options.now ?? new Date()).valueOf()) audit.issues.push('The CI token expiry is not in the future.');
  }
  if (audit.legacy && audit.identity.id && audit.identity.id !== audit.legacy.id) audit.issues.push(`Legacy token ${audit.legacy.name ?? audit.legacy.id} is not the CI token and remains present; revoke it.`);

  if (audit.ci && audit.identity.method === 'verify' && audit.ci.id === audit.verification.id) audit.mutation.selfWriteAvailable = hasAccountTokenWrite(audit.ci);
  const separateWrite = options.writeToken?.trim() && options.writeToken.trim() !== options.token ? options.writeToken.trim() : undefined;
  const writeToken = separateWrite ?? (audit.mutation.selfWriteAvailable ? options.token : undefined);
  if (audit.mutation.requested && audit.listing.status !== 'passed' && audit.identity.method === 'verify' && audit.ci && writeToken) {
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
        if (audit.ci.id === LEGACY_TOKEN_ID) audit.legacy = audit.ci;
        else if (audit.tokens.some((item) => item.id === LEGACY_TOKEN_ID)) audit.legacy = audit.tokens.find((item) => item.id === LEGACY_TOKEN_ID);
        if (audit.referenceMatches.length && !audit.referenceMatches.some((item) => item.id === audit.ci?.id)) audit.warnings.push(`Verified CI token ${audit.ci.id} differs from reference-run last_used_on matches; direct self-verification remains the identity evidence.`);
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
    if (!writeToken) audit.mutation.errors.push('A separate CLOUDFLARE_TOKEN_WRITE_API_TOKEN with Account API Tokens Write is required; the verified CI token does not have that existing permission. Nothing was changed.');
    else {
      if (audit.ci.expiryState === 'none') {
        try {
          const detail = raw.get(audit.ci.id) ?? {};
          const expiresOn = new Date((options.now ?? new Date()).valueOf() + 90 * 24 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
          const body = { name: audit.ci.name, policies: updatePolicies(detail.policies), ...(text(detail.status) ? { status: text(detail.status) } : {}), ...(detail.condition !== undefined ? { condition: detail.condition } : {}), ...(text(detail.not_before) ? { not_before: text(detail.not_before) } : {}), expires_on: expiresOn };
          if (!body.name) throw new Error('CI token name was unavailable; refusing to update expiry.');
          await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.ci.id}`, writeToken, fetchImpl, { method: 'PUT', body, includeErrorMessage: true });
          const refreshed = token((await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.ci.id}`, detailToken, fetchImpl)).result);
          if (refreshed.expiryState !== 'explicit' || !refreshed.expiresOn || new Date(refreshed.expiresOn).valueOf() !== new Date(expiresOn).valueOf()) throw new Error('Cloudflare did not confirm the requested expiry after update.');
          audit.ci = mergeToken(audit.ci, refreshed);
          audit.mutation.actions.push(`Set CI token ${audit.ci.name ?? audit.ci.id} expiry to ${expiresOn} (90 days${separateWrite ? '' : '; used its existing verified Account API Tokens Write permission without changing scopes'}).`);
        } catch (error) { audit.mutation.errors.push(`Expiry update failed: ${message(error)}`); }
      }
      if (audit.legacy && audit.legacy.id !== audit.ci.id && audit.ci.expiryState === 'explicit' && audit.ci.expiresOn && new Date(audit.ci.expiresOn).valueOf() > (options.now ?? new Date()).valueOf() && (!audit.ci.status || audit.ci.status === 'active') && !audit.identity.conflict && (audit.identity.method === 'verify' || audit.ci.name === EXPECTED_CI_TOKEN_NAME)) {
        try {
          if (!separateWrite) throw new Error('A separate Account API Tokens Write credential is required for revoking an unrelated token.');
          await cloudflare(`/accounts/${PHASE1_ACCOUNT_ID}/tokens/${audit.legacy.id}`, separateWrite, fetchImpl, { method: 'DELETE' });
          if (!readToken || readToken === options.token) throw new Error('Cannot verify legacy-token revocation without a separate Account API Tokens Read credential.');
          const remaining = (await liveList(`/accounts/${PHASE1_ACCOUNT_ID}/tokens?per_page=50`, readToken, fetchImpl)).map(token);
          if (remaining.some((item) => item.id === LEGACY_TOKEN_ID)) throw new Error('Cloudflare still lists the legacy token after deletion.');
          audit.mutation.actions.push(`Revoked legacy token ${audit.legacy.name ?? audit.legacy.id}.`);
          audit.legacy = undefined;
        } catch (error) { audit.mutation.errors.push(`Legacy token revocation failed: ${message(error)}`); }
      }
    }
  }
  if (audit.mutation.requested && !audit.identity.id) audit.issues.push('No credential mutation was attempted because CI identity is not established.');
  if (audit.mutation.errors.length) audit.issues.push(...audit.mutation.errors);
  if (audit.ci?.expiryState === 'explicit' && audit.ci.expiresOn && new Date(audit.ci.expiresOn).valueOf() > (options.now ?? new Date()).valueOf()) audit.issues = audit.issues.filter((issue) => !issue.startsWith('The CI token has no expiry set'));
  if (!audit.legacy) audit.issues = audit.issues.filter((issue) => !issue.startsWith('Legacy token '));
  audit.status = audit.issues.length ? 'open' : audit.ci ? 'passed' : 'blocked';
  return audit;
}

export function credentialHygienePassed(value: unknown, now = new Date()): boolean {
  const audit = record(value);
  const ci = record(audit.ci);
  const expiry = iso(ci.expiresOn);
  const comparison = record(audit.scopeComparison);
  const identity = record(audit.identity);
  const legacy = audit.legacy ? record(audit.legacy) : undefined;
  return audit.status === 'passed' && audit.accountId === PHASE1_ACCOUNT_ID && record(audit.referenceRun).id === PHASE1_REFERENCE_RUN.id && typeof ci.id === 'string' && typeof ci.name === 'string' && identity.id === ci.id && (identity.method === 'verify' || identity.method === 'last-used') && (ci.status === undefined || ci.status === 'active') && Array.isArray(ci.policies) && ci.policies.length > 0 && Array.isArray(comparison.actual) && comparison.actual.length > 0 && Array.isArray(comparison.missing) && Array.isArray(comparison.extra) && ci.expiryState === 'explicit' && Boolean(expiry && new Date(expiry).valueOf() > now.valueOf()) && (!legacy || legacy.id === ci.id) && Array.isArray(audit.issues) && audit.issues.length === 0;
}
