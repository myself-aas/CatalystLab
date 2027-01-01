// Generates server/agents/skillIndexData.json from .agents/skills/*/SKILL.md
// (D17). Deterministic: entries sorted by skill name, sha256 over the exact
// artifact bytes. Run with: npm run skills:index
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillsDir = path.join(root, '.agents', 'skills');
const outPath = path.join(root, 'server', 'agents', 'skillIndexData.json');

const names = readdirSync(skillsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort((a, b) => a.localeCompare(b));

const skills = names.map((name) => {
  const bytes = readFileSync(path.join(skillsDir, name, 'SKILL.md'));
  return {
    name,
    path: `${name}/SKILL.md`,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
  };
});

const index = { version: '0.2.0-draft', skills };
writeFileSync(outPath, `${JSON.stringify(index, null, 2)}\n`);
console.log(`wrote ${skills.length} skill entries to ${path.relative(root, outPath)}`);
