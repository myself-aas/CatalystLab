import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AssetManifestError, validateAssetManifest, validateAssetNames, type AssetManifestEntry } from '../src/storage/manifest';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const manifestPath = argument('manifest') ?? process.argv[2];
  if (!manifestPath || manifestPath.startsWith('--')) throw new Error('Usage: npm run check:assets -- --manifest <manifest.json> [--dir <output>] [--entry index.html] [--origin https://tenant.example]');
  const raw = JSON.parse(await readFile(manifestPath, 'utf8')) as AssetManifestEntry[] | { files?: AssetManifestEntry[]; assets?: AssetManifestEntry[] };
  const entries = Array.isArray(raw) ? raw : raw.files ?? raw.assets;
  if (!Array.isArray(entries)) throw new Error('Asset manifest must be an array or contain files/assets');
  const dir = await realpath(path.resolve(argument('dir') ?? path.dirname(path.resolve(manifestPath))));
  const pathIssues = validateAssetNames(entries).filter((issue) => issue.startsWith('invalid path'));
  if (pathIssues.length) throw new AssetManifestError(pathIssues);
  const loaded = await Promise.all(entries.map(async (entry) => {
    const resolved = path.resolve(dir, entry.path);
    if (!resolved.startsWith(`${dir}${path.sep}`)) throw new AssetManifestError([`path escapes output directory: ${entry.path}`]);
    if ((await lstat(resolved)).isSymbolicLink()) throw new AssetManifestError([`symlink is not publishable: ${entry.path}`]);
    const actual = await realpath(resolved);
    if (!actual.startsWith(`${dir}${path.sep}`)) throw new AssetManifestError([`path escapes output directory: ${entry.path}`]);
    return { ...entry, bytes: new Uint8Array(await readFile(actual)) };
  }));
  const result = await validateAssetManifest(loaded, { entry: argument('entry') ?? 'index.html', origin: argument('origin') });
  console.log(`✓ Published assets: ${entries.length} files; entry references ${result.references?.count ?? 0} distinct same-origin assets.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error instanceof AssetManifestError ? error.message : error); process.exitCode = 1; });
}
