// @vitest-environment node
import express from 'express';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getSkillIndex, sha256Hex, skillIndexHandler, skillsIndexEnabled, verifySkillIndex,
} from '../../../server/agents/skillIndex';

/**
 * D17 / DISC-03: the committed skills index must digest-match the
 * installed skill artifacts byte for byte; any tampering (or a stale
 * index after a skill update) surfaces as a reported mismatch.
 */

const skillsDir = path.resolve(process.cwd(), '.agents', 'skills');

function readArtifactBytes(entryPath: string): Buffer {
  return readFileSync(path.join(skillsDir, entryPath));
}

describe('skill index (D17)', () => {
  it('is draft-versioned, sorted, and covers every installed skill', () => {
    const index = getSkillIndex();
    expect(index.version).toBe('0.2.0-draft');
    const names = index.skills.map((entry) => entry.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(names).toContain('find-skills');
    expect(names).toContain('agent-browser');
    for (const entry of index.skills) {
      expect(entry.path).toBe(`${entry.name}/SKILL.md`);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.bytes).toBeGreaterThan(0);
    }
  });

  it('digest-matches the installed artifacts (DISC-03 happy path)', () => {
    const index = getSkillIndex();
    const verification = verifySkillIndex(index, (entry) => readArtifactBytes(entry.path));
    expect(verification).toEqual({ ok: true, mismatches: [] });
  });

  it('reports tampered, truncated, and missing artifacts (DISC-03)', () => {
    const index = getSkillIndex();
    const first = index.skills[0];
    const tampered = verifySkillIndex(index, (entry) => {
      const bytes = readArtifactBytes(entry.path);
      // Same length, different bytes: only the digest can catch this.
      if (entry.name !== first.name) return bytes;
      const copy = Buffer.from(bytes);
      copy[0] = copy[0] === 65 ? 66 : 65;
      return copy;
    });
    expect(tampered.ok).toBe(false);
    expect(tampered.mismatches).toEqual([{ name: first.name, reason: 'sha256 mismatch' }]);

    const truncated = verifySkillIndex(index, (entry) => (
      entry.name === first.name ? Buffer.from('x') : readArtifactBytes(entry.path)
    ));
    expect(truncated.mismatches).toEqual([
      { name: first.name, reason: `size mismatch: index ${first.bytes}, artifact 1` },
    ]);

    const missing = verifySkillIndex(index, (entry) => (
      entry.name === first.name ? null : readArtifactBytes(entry.path)
    ));
    expect(missing.mismatches).toEqual([{ name: first.name, reason: 'artifact missing' }]);
  });

  it('sha256Hex matches the published empty-string vector', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('serves the index over HTTP only when the flag is on', async () => {
    const app = express();
    app.get('/.well-known/agent-skills/index.json', skillIndexHandler());
    const server: Server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => { server.once('listening', resolve); });
    const { port } = server.address() as AddressInfo;
    const url = `http://127.0.0.1:${port}/.well-known/agent-skills/index.json`;
    try {
      const previous = process.env.SKILLS_INDEX;
      delete process.env.SKILLS_INDEX;
      expect((await fetch(url)).status).toBe(404);

      process.env.SKILLS_INDEX = '1';
      const res = await fetch(url);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
      const body = await res.json();
      expect(body.version).toBe('0.2.0-draft');
      expect(body.skills).toHaveLength(getSkillIndex().skills.length);
      // Served digests verify against the installed artifacts.
      const verification = verifySkillIndex(body, (entry) => readArtifactBytes(entry.path));
      expect(verification.ok).toBe(true);

      if (previous === undefined) delete process.env.SKILLS_INDEX;
      else process.env.SKILLS_INDEX = previous;
    } finally {
      await new Promise<void>((resolve) => { server.close(() => resolve()); });
      delete process.env.SKILLS_INDEX;
    }
  });

  it('stays off unless SKILLS_INDEX=1', () => {
    const previous = process.env.SKILLS_INDEX;
    delete process.env.SKILLS_INDEX;
    expect(skillsIndexEnabled()).toBe(false);
    process.env.SKILLS_INDEX = '1';
    expect(skillsIndexEnabled()).toBe(true);
    if (previous === undefined) delete process.env.SKILLS_INDEX;
    else process.env.SKILLS_INDEX = previous;
  });
});
