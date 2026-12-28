/**
 * Stage 3 — intent. The model returns raw JSON. This module is the only thing that turns it into a TokenPatch, and it
 * rejects anything outside the enums. A bad preset is clamped to the nearest preset from the brief's own words, and the
 * clamp is reported. Font names go into CSS, so they are restricted to a safe character set.
 */
import { PRESETS, type Density, type Motion, type Preset, type Radius, type Scale, type Surface, type TokenPatch, presetForSentiment } from '../design/patch';

export const RADIUS: Radius[] = ['none', 'sm', 'md', 'lg', 'full'];
export const MOTION: Motion[] = ['none', 'subtle', 'expressive'];
export const DENSITY: Density[] = ['tight', 'default', 'airy'];
export const SCALE: Scale[] = ['compact', 'default', 'generous'];
export const SURFACE: Surface[] = ['light', 'dark', 'tinted'];
const TOP_KEYS = ['preset', 'color', 'type', 'radius', 'motion', 'density'];
const HEX = /^#[0-9a-fA-F]{6}$/;
const FONT = /^[A-Za-z0-9 ,'"-]{1,80}$/;

export type IntentResult =
  | { ok: true; patch: TokenPatch; clamped: string[] }
  | { ok: false; reason: string };

type Obj = Record<string, unknown>;
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

export function parseTokenPatch(raw: unknown, briefWords: string[]): IntentResult {
  if (!isObj(raw)) return { ok: false, reason: 'intent is not an object' };
  const unknownKey = Object.keys(raw).find((key) => !TOP_KEYS.includes(key));
  if (unknownKey) return { ok: false, reason: `unknown field "${unknownKey}"` };

  const clamped: string[] = [];
  let preset: Preset;
  if (raw.preset === undefined) preset = presetForSentiment(briefWords);
  else if (oneOf(raw.preset, PRESETS)) preset = oneOf(raw.preset, PRESETS)!;
  else { preset = presetForSentiment(briefWords); clamped.push('preset'); }

  const patch: TokenPatch = { preset, color: {}, type: {} };

  if (raw.color !== undefined) {
    if (!isObj(raw.color)) return { ok: false, reason: 'color is not an object' };
    for (const key of Object.keys(raw.color)) if (!['brand', 'accent', 'surface'].includes(key)) return { ok: false, reason: `unknown color field "${key}"` };
    for (const key of ['brand', 'accent'] as const) {
      if (raw.color[key] === undefined) continue;
      if (typeof raw.color[key] !== 'string' || !HEX.test(raw.color[key])) return { ok: false, reason: `color.${key} is not a 6-digit hex value` };
      patch.color[key] = raw.color[key];
    }
    if (raw.color.surface !== undefined) {
      const surface = oneOf(raw.color.surface, SURFACE);
      if (!surface) return { ok: false, reason: 'color.surface is outside its enum' };
      patch.color.surface = surface;
    }
  }

  if (raw.type !== undefined) {
    if (!isObj(raw.type)) return { ok: false, reason: 'type is not an object' };
    for (const key of Object.keys(raw.type)) if (!['display', 'body', 'scale'].includes(key)) return { ok: false, reason: `unknown type field "${key}"` };
    for (const key of ['display', 'body'] as const) {
      if (raw.type[key] === undefined) continue;
      if (typeof raw.type[key] !== 'string' || !FONT.test(raw.type[key])) return { ok: false, reason: `type.${key} is not a plain font stack` };
      patch.type[key] = raw.type[key];
    }
    if (raw.type.scale !== undefined) {
      const scale = oneOf(raw.type.scale, SCALE);
      if (!scale) return { ok: false, reason: 'type.scale is outside its enum' };
      patch.type.scale = scale;
    }
  }

  if (raw.radius !== undefined) {
    const value = oneOf(raw.radius, RADIUS);
    if (!value) return { ok: false, reason: 'radius is outside its enum' };
    patch.radius = value;
  }
  if (raw.motion !== undefined) {
    const value = oneOf(raw.motion, MOTION);
    if (!value) return { ok: false, reason: 'motion is outside its enum' };
    patch.motion = value;
  }
  if (raw.density !== undefined) {
    const value = oneOf(raw.density, DENSITY);
    if (!value) return { ok: false, reason: 'density is outside its enum' };
    patch.density = value;
  }
  return { ok: true, patch, clamped };
}
