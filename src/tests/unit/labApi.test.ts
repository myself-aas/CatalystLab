import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/supabase', () => ({ getSupabaseAccessToken: vi.fn() }));
import { getSupabaseAccessToken } from '../../lib/supabase';
import { labFetcher, labMutation } from '../../pages/labApi';

const token = vi.mocked(getSupabaseAccessToken);
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
  vi.stubGlobal('fetch', fetchMock);
  token.mockReset();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('workspace Supabase bearer headers', () => {
  it('attaches the access token to same-origin reads and writes', async () => {
    token.mockResolvedValue('access-token');
    await labFetcher('/api/workspace/projects');
    await labMutation('/api/workspace/projects', 'POST', { name: 'Project' });
    expect(fetchMock.mock.calls[0]).toEqual(['/api/workspace/projects', { credentials: 'same-origin', headers: { Authorization: 'Bearer access-token' } }]);
    expect(fetchMock.mock.calls[1]).toEqual(['/api/workspace/projects', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer access-token' }, body: '{"name":"Project"}' }]);
  });

  it('does not attach an owner or token when signed out', async () => {
    token.mockResolvedValue(null);
    await labFetcher('/api/workspace/projects');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({});
  });

  it('does not load Supabase when public configuration is absent', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    await labFetcher('/api/workspace/projects');
    expect(token).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][1].headers).toEqual({});
  });
});
