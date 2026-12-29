/**
 * Slot schemas (stage 5 contract). Keys are the template's own {{placeholder}} names, so the schema is the render
 * contract, not a parallel vocabulary. Each slot has a kind, and each kind has limits. A slot the schema does not name
 * is refused, and so is a value that breaks its kind. Placeholders that are not model text (URLs, assets, dates) are
 * listed separately, so a template placeholder can never fall through unexamined.
 */
export type SlotKind = 'headline' | 'label' | 'cta' | 'paragraph' | 'alt';

export interface SlotSchema {
  kind: SlotKind;
  /** Overrides the kind's word limit for this slot. */
  maxWords?: number;
}

const KIND: Record<SlotKind, { maxWords: number; needsSentence: boolean }> = {
  headline: { maxWords: 12, needsSentence: false },
  label: { maxWords: 6, needsSentence: false },
  cta: { maxWords: 5, needsSentence: false },
  paragraph: { maxWords: 80, needsSentence: true },
  alt: { maxWords: 20, needsSentence: false },
};

/** A repeated list in a template. Items are rendered with the fields named here; `url` fields are checked as URLs. */
export interface ListSchema { min: number; max: number; fields: Record<string, SlotSchema | 'url'> }

export const LIST_SCHEMAS: Record<string, Record<string, ListSchema>> = {
  'static.portfolio.v1': {
    projects: { min: 3, max: 12, fields: { src: 'url', alt: { kind: 'alt' }, caption: { kind: 'label', maxWords: 12 } } },
    links: { min: 1, max: 8, fields: { href: 'url', label: { kind: 'label' } } },
  },
  'static.landing.v1': {
    features: { min: 3, max: 6, fields: { title: { kind: 'label' }, body: { kind: 'paragraph' } } },
  },
  'static.blog.v1': {},
};

export const SLOT_SCHEMAS: Record<string, Record<string, SlotSchema>> = {
  'static.portfolio.v1': {
    headline: { kind: 'headline' },
    aboutHeadline: { kind: 'headline' },
    contactHeadline: { kind: 'headline' },
    title: { kind: 'headline' },
    eyebrow: { kind: 'label' },
    sub: { kind: 'paragraph', maxWords: 30 },
    body: { kind: 'paragraph' },
    caption: { kind: 'label', maxWords: 12 },
    cta: { kind: 'cta' },
    submit: { kind: 'cta', maxWords: 3 },
    label: { kind: 'label' },
    legal: { kind: 'paragraph', maxWords: 30 },
    alt: { kind: 'alt' },
    imageAlt: { kind: 'alt' },
    portraitAlt: { kind: 'alt' },
  },
  'static.landing.v1': {
    headline: { kind: 'headline' },
    title: { kind: 'headline' },
    sub: { kind: 'paragraph', maxWords: 30 },
    body: { kind: 'paragraph' },
    cta: { kind: 'cta' },
    legal: { kind: 'paragraph', maxWords: 30 },
    ctaHeadline: { kind: 'headline' },
    waitlistHeadline: { kind: 'headline' },
    label: { kind: 'label' },
    submit: { kind: 'cta', maxWords: 3 },
  },
  'static.blog.v1': {
    title: { kind: 'headline' },
    tagline: { kind: 'label' },
    excerpt: { kind: 'paragraph', maxWords: 40 },
    body: { kind: 'paragraph' },
    legal: { kind: 'paragraph', maxWords: 30 },
  },
};

/** Placeholders that are filled by something other than model text. They are reviewed in the template, not generated. */
export const NON_MODEL_PLACEHOLDERS: Record<string, string[]> = {
  'static.portfolio.v1': ['endpoint', 'pagePath', 'href', 'src', 'image', 'portrait'],
  'static.landing.v1': ['endpoint', 'pagePath'],
  'static.blog.v1': ['href', 'date', 'iso'],
};

export function limitsFor(schema: SlotSchema): { maxWords: number; needsSentence: boolean } {
  const base = KIND[schema.kind];
  return { maxWords: schema.maxWords ?? base.maxWords, needsSentence: base.needsSentence };
}

/** Returns the reason a value breaks its slot, or null when it is acceptable. Never echoes the value. */
export function slotProblem(schema: SlotSchema, value: unknown): string | null {
  if (typeof value !== 'string') return 'is not text';
  if (/[\r\n]/.test(value)) return 'spans more than one line';
  if (/[<>&"]/.test(value)) return 'contains markup characters';
  const { maxWords, needsSentence } = limitsFor(schema);
  const words = value.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 'is empty';
  if (words > maxWords) return `has ${words} words; the limit for a ${schema.kind} is ${maxWords}`;
  if (needsSentence && !/[.!?]$/.test(value.trim())) return `is a ${schema.kind} but does not end a sentence`;
  if (!needsSentence && /\.$/.test(value.trim())) return `is a ${schema.kind} but ends with a full stop`;
  return null;
}
