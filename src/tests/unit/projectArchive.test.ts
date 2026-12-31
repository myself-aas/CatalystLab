import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportProjectArchive, importProjectArchive, validateArchiveReferenceUrl, validateArchiveEntries } from '@/pages/projectArchive';
import type { WorkspaceProject } from '@/pages/workspaceTypes';

const project: WorkspaceProject = {
  id: 'project-1', name: 'Test portfolio', framework: 'react-vite', revision: 3,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z',
  files: { '/App.js': 'export default function App(){return <h1>Hello</h1>}', '/styles.css': 'h1 { color: navy; }' },
};
function pngFixture(size = 24, width = 1, height = 1): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (size >= 24) {
    bytes.set([0x49, 0x48, 0x44, 0x52], 12);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, width, false);
    view.setUint32(20, height, false);
  }
  return bytes;
}
function archive(entries: Record<string, string | Uint8Array>, options?: Parameters<typeof zipSync>[1]): File {
  const bytes = Object.fromEntries(Object.entries(entries).map(([path, contents]) => [path, typeof contents === 'string' ? strToU8(contents) : contents]));
  return new File([zipSync(bytes, options)], 'project.zip', { type: 'application/zip' });
}

describe('project archive safety and portability', () => {
  it('exports a project and imports a portable round-trip', async () => {
    const exported = await exportProjectArchive(project);
    const file = new File([await exported.arrayBuffer()], 'test.zip', { type: 'application/zip' });
    const imported = await importProjectArchive(file);
    expect(imported).toEqual({ name: project.name, framework: 'react-vite', files: project.files });
  });
  it('rejects a project file that collides with the reserved archive manifest', async () => {
    await expect(exportProjectArchive({ ...project, files: { ...project.files, '/catalystlab.json': '{"user":"content"}' } }))
      .rejects.toThrow(/reserved archive manifest/i);
  });
  it('rejects traversal, symlink, duplicate, and oversized archive entries', () => {
    expect(() => validateArchiveEntries([
      { name: '../escape.js', size: 1, originalSize: 1, attrs: 0 },
    ])).toThrow(/path/i);
    expect(() => validateArchiveEntries([
      { name: 'link.js', size: 1, originalSize: 1, attrs: 0o120777 << 16 },
    ])).toThrow(/symbolic link/i);
    expect(() => validateArchiveEntries([
      { name: 'App.js', size: 1, originalSize: 1, attrs: 0 },
      { name: 'App.js', size: 1, originalSize: 1, attrs: 0 },
    ])).toThrow(/duplicate/i);
    expect(() => validateArchiveEntries([
      { name: 'App.js', size: 10, originalSize: 40_001, attrs: 0 },
    ])).toThrow(/size/i);
    expect(() => validateArchiveEntries([
      { name: 'App.js', size: 1, originalSize: 20_000, attrs: 0 },
    ])).toThrow(/compression ratio/i);
  });
  it('rejects invalid extensions, huge images, and image bytes that do not match the extension', async () => {
    await expect(importProjectArchive(archive({ 'secret.pem': 'key' }))).rejects.toThrow(/extension/i);
    const symlinkZip = new File([zipSync({ 'link.js': [strToU8('target.js'), { os: 3, attrs: 0o120777 << 16 }] })], 'symlink.zip', { type: 'application/zip' });
    await expect(importProjectArchive(symlinkZip)).rejects.toThrow(/symbolic link/i);
    const hugeImage = pngFixture(25_001);
    await expect(importProjectArchive(archive({ 'hero.png': hugeImage }))).rejects.toThrow(/image.*size/i);
    await expect(importProjectArchive(archive({ 'hero.png': 'not a png' }))).rejects.toThrow(/image.*format/i);
  });
  it('rejects SVG script and remote-reference payloads', async () => {
    await expect(importProjectArchive(archive({ 'icon.svg': '<svg><script>alert(1)</script></svg>' }))).rejects.toThrow(/active content/i);
    await expect(importProjectArchive(archive({ 'icon.svg': '<svg><image href="https://tracker.example/pixel" /></svg>' }))).rejects.toThrow(/active content/i);
  });
  it('rejects website-reference URLs targeting local, private, or non-HTTPS addresses', () => {
    for (const url of ['http://localhost', 'https://127.0.0.1', 'https://10.2.3.4', 'https://169.254.169.254/latest', 'https://[::1]', 'https://user:pass@example.com', 'file:///etc/passwd']) {
      expect(() => validateArchiveReferenceUrl(url)).toThrow();
    }
    expect(validateArchiveReferenceUrl('https://example.com/design')).toBe('https://example.com/design');
  });
  it('accepts an allowed raster image and preserves it safely as a portable data asset', async () => {
    const png = pngFixture();
    const imported = await importProjectArchive(archive({ 'App.js': 'const image = "/assets/hero.png";', 'assets/hero.png': png }));
    expect(imported.files['/public/assets/hero.png']).toMatch(/^data:image\/png;base64,/);
    expect(imported.files['/App.js']).toContain('data:image/png;base64,');
    const exported = await exportProjectArchive({ ...project, files: imported.files });
    const roundTrip = await importProjectArchive(new File([await exported.arrayBuffer()], 'image-project.zip', { type: 'application/zip' }));
    expect(roundTrip.files).toEqual(imported.files);
  });
});
