import { describe, expect, it, vi } from 'vitest';
import { WORKSPACE_GALLERY, createRemixSnapshot, remixProject } from '@/pages/workspaceGallery';

describe('starter gallery and remix', () => {
  it('provides metadata for the available starters', () => {
    expect(WORKSPACE_GALLERY.map(({ id }) => id)).toEqual(['designer-portfolio', 'team-dashboard', 'coffee-launch']);
    expect(WORKSPACE_GALLERY.every((item) => item.title && item.description)).toBe(true);
  });
  it('remixes through authenticated owner-scoped project APIs', async () => {
    const source = { id: 'source-1', name: 'Source', framework: 'react-vite', revision: 4, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', files: { '/App.js': 'source' } };
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ project: source }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ project: { ...source, id: 'copy-1', name: 'Remix of Source', revision: 1 } }), { status: 201, headers: { 'Content-Type': 'application/json' } }));
    const result = await remixProject('source-1');
    expect(result.id).toBe('copy-1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/workspace/projects/source-1');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/workspace/projects');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({ name: 'Remix of Source', files: source.files });
    fetchMock.mockRestore();
  });
  it('creates a private copy with independent files and a fresh revision identity', () => {
    const source = { id: 'original', name: 'Original', framework: 'react-vite' as const, revision: 8, updatedAt: '2026-01-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', files: { '/App.js': 'source' } };
    const remix = createRemixSnapshot(source, 'remix-id');
    expect(remix).toMatchObject({ id: 'remix-id', name: 'Remix of Original', revision: 1, framework: 'react-vite' });
    remix.files['/App.js'] = 'changed';
    expect(source.files['/App.js']).toBe('source');
  });
});
