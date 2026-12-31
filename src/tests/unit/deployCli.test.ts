// @vitest-environment node
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { buildManifest } from '../../../packages/cli/src/manifest';
import { deploy } from '../../../packages/cli/src/deploy';

/** Windows without symlink privilege throws EPERM here; the directory-symlink test is then skipped, not failed. */
const canSymlink = (() => {
  const probe = mkdtempSync(path.join(os.tmpdir(), 'clab-symlink-probe-'));
  try {
    const target = path.join(probe, 'target.html');
    writeFileSync(target, '<!doctype html><html><body>ok</body></html>');
    symlinkSync(target, path.join(probe, 'link.html'));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return false;
    throw error;
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
})();

const temporary: string[] = [];
async function temp() { const directory = await mkdtemp(path.join(os.tmpdir(), 'clab-cli-')); temporary.push(directory); return directory; }
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const html = '<!doctype html><html><body>ok</body></html>';
const js = 'console.log("hello");'.repeat(20);
const asset = `app.${hash(js).slice(0, 12)}.js`;
function tar(entries: Record<string, string>, type = '0'): Uint8Array<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  for (const [name, value] of Object.entries(entries)) {
    const header = new Uint8Array(512); const bytes = new TextEncoder().encode(value); const write = (offset: number, text: string) => header.set(new TextEncoder().encode(text), offset);
    write(0, name); write(100, '0000644\0'); write(108, '0000000\0'); write(116, '0000000\0'); write(124, `${bytes.length.toString(8).padStart(11, '0')}\0`); write(136, '00000000000\0'); header.fill(32, 148, 156); write(156, type); write(257, 'ustar\0'); write(263, '00');
    const checksum = header.reduce((sum, byte) => sum + byte, 0); write(148, `${checksum.toString(8).padStart(6, '0')}\0 `);
    chunks.push(header, bytes, new Uint8Array((512 - bytes.length % 512) % 512));
  }
  chunks.push(new Uint8Array(1024)); const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0); const result = new Uint8Array(total); let offset = 0; for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; } return result;
}

afterEach(async () => { for (const directory of temporary.splice(0)) await rm(directory, { recursive: true, force: true }); });

describe('Phase 4 CLI extraction', () => {
  it('extracts a directory, hashes bytes, validates the entry and emits gzip/brotli sidecars', async () => {
    const root = await temp(); const input = path.join(root, 'input'); const output = path.join(root, 'compressed'); await mkdir(input); await writeFile(path.join(input, 'index.html'), html); await writeFile(path.join(input, asset), js);
    const result = await buildManifest(input, { precompressDir: output });
    expect(result.manifest).toMatchObject({ entry: 'index.html', fileCount: 2, sizeBytes: html.length + js.length });
    expect(result.manifest.files.find((file) => file.path === asset)).toMatchObject({ sha256: hash(js), size: js.length });
    expect(await readFile(path.join(output, `${asset}.gz`))).toBeInstanceOf(Uint8Array);
    expect(await readFile(path.join(output, `${asset}.br`))).toBeInstanceOf(Uint8Array);
  });

  it('supports ZIP and rejects traversal, symlinks and unhashed assets', async () => {
    const root = await temp(); const zip = path.join(root, 'site.zip'); await writeFile(zip, zipSync({ 'index.html': new TextEncoder().encode(html), [asset]: new TextEncoder().encode(js) }));
    expect((await buildManifest(zip)).manifest.fileCount).toBe(2);
    const traversal = path.join(root, 'traversal.zip'); await writeFile(traversal, zipSync({ '../index.html': new TextEncoder().encode(html) })); await expect(buildManifest(traversal)).rejects.toThrow(/invalid path|Invalid published asset path/i);
    const link = path.join(root, 'link.zip'); await writeFile(link, zipSync({ 'index.html': [new TextEncoder().encode(html), { attrs: (0o120777 << 16) >>> 0 }] })); await expect(buildManifest(link)).rejects.toThrow(/symlink/i);
    const unhashed = path.join(root, 'unhashed'); await mkdir(unhashed); await writeFile(path.join(unhashed, 'index.html'), html); await writeFile(path.join(unhashed, 'app.js'), js); await expect(buildManifest(unhashed)).rejects.toThrow(/unhashed/i);
  });

  it('supports tar and tar.gz and rejects tar symlinks', async () => {
    const root = await temp(); const archive = path.join(root, 'site.tar'); await writeFile(archive, tar({ 'index.html': html, [asset]: js })); expect((await buildManifest(archive)).manifest.fileCount).toBe(2);
    const compressed = path.join(root, 'site.tar.gz'); await writeFile(compressed, gzipSync(tar({ 'index.html': html }))); expect((await buildManifest(compressed)).manifest.fileCount).toBe(1);
    const link = path.join(root, 'link.tar'); await writeFile(link, tar({ 'index.html': html }, '2')); await expect(buildManifest(link)).rejects.toThrow(/symlink/i);
  });

  it.skipIf(!canSymlink)('rejects directory symlinks and oversized files before publishing', async () => {
    const root = await temp(); const input = path.join(root, 'input'); await mkdir(input); await writeFile(path.join(input, 'index.html'), html); await symlink(path.join(input, 'index.html'), path.join(input, 'link.html'));
    await expect(buildManifest(input)).rejects.toThrow(/symlink/i);
    const oversized = path.join(root, 'oversized'); await mkdir(oversized); await writeFile(path.join(oversized, 'index.html'), html); await writeFile(path.join(oversized, asset), new Uint8Array(5 * 1024 * 1024 + 1));
    await expect(buildManifest(oversized)).rejects.toThrow(/5 MiB/);
  });

  it('dry-run emits a manifest without a token and rejects output inside the source', async () => {
    const root = await temp(); const input = path.join(root, 'input'); await mkdir(input); await writeFile(path.join(input, 'index.html'), html); const manifest = path.join(root, 'manifest.json');
    const result = await deploy({ source: input, dryRun: true, manifest }); expect('manifest' in result && result.manifest.fileCount).toBe(1); expect(JSON.parse(await readFile(manifest, 'utf8'))).toMatchObject({ entry: 'index.html', fileCount: 1 });
    await expect(deploy({ source: input, dryRun: true, manifest: path.join(input, 'manifest.json') })).rejects.toThrow(/outside/);
  });
});
