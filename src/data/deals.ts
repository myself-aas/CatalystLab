/**
 * Deal calendar and rotating "worth-watching" picks. The calendar is static
 * and evergreen; the picks reference catalog products whose street price
 * tends to drop during sale events. Availability and price are always
 * confirmed at Amazon — never on this page.
 */

export interface DealEvent {
  id: string;
  name: string;
  window: string;
  angle: string;
  expect: string;
}

export const DEAL_EVENTS: DealEvent[] = [
  { id: 'prime-day', name: 'Prime Day', window: 'Typically mid-July', angle: 'Home-lab hardware, cables, storage', expect: '20–35% off Amazon-branded gear and Anker; SSDs see real record lows' },
  { id: 'big-deal-days', name: 'Prime Big Deal Days', window: 'Typically early October', angle: 'Back-to-lab season', expect: 'Early Black Friday prices on mini PCs and SSDs; good stock this year' },
  { id: 'black-friday', name: 'Black Friday', window: 'The Friday after Thanksgiving', angle: 'Everything, but verify the real discount', expect: 'Genuine lows on monitors and desk gear; beware "was" prices inflated in October' },
  { id: 'cyber-monday', name: 'Cyber Monday', window: 'Monday after Black Friday', angle: 'Electronics and small appliances', expect: 'Often matches Black Friday; sometimes beats it on electronics-only' },
  { id: 'back-to-school', name: 'Back to School', window: 'Late July to mid-September', angle: 'STEM kits, microscopes, laptops for students', expect: 'Bundles on STEM kits and microscopes; laptop deals are model-specific' },
  { id: 'holiday', name: 'Holiday Gift Guide Season', window: 'November to December', angle: 'Gifts for makers, engineers, STEM students', expect: 'Gift-set bundles; check shipping cutoffs and return windows' },
];

export interface WatchPick {
  productId: string;
  eventId: string;
  note: string;
}

/** Catalog products historically discounted in these events. Verify on Amazon. */
export const WATCH_PICKS: WatchPick[] = [
  { productId: 'beelink-ser5-pro', eventId: 'prime-day', note: 'Often dips $30–50 below street during Prime Day' },
  { productId: 'samsung-990-evo', eventId: 'big-deal-days', note: 'NVMe record lows usually land here' },
  { productId: 'pinecil-v2', eventId: 'back-to-school', note: 'Rarely discounted deeply, but bundles appear' },
  { productId: 'anker-555-usbc-hub', eventId: 'black-friday', note: 'Frequently the doorbuster-adjacent hub deal' },
  { productId: 'elegoo-uno-r3-kit', eventId: 'back-to-school', note: 'Bundle pricing with sensors is common' },
  { productId: 'cyberpower-cp900epfclcd', eventId: 'black-friday', note: 'UPS units see 25–30% off; buy before hurricane season' },
  { productId: 'makeblock-mbot-neo', eventId: 'holiday', note: 'Gift-box bundles with extra sensors rotate through' },
  { productId: 'amscope-m150c', eventId: 'back-to-school', note: 'Education pricing stacks with seasonal sales' },
];

export const BUYING_PRINCIPLES = [
  'Check the 90-day price history with a tracker like CamelCamelCamel or Keepa before believing any "was" price.',
  'Amazon prices change hourly; our links go to live search results, never to stale cached prices.',
  'If a deal disappears mid-checkout, it was never a deal — it was a queue. Walk away.',
  'For bundles, price the components individually first; half of "kit deals" are MSRP+ packaging.',
  'Returns are free for Prime items within the window — buy the moment the price is right.',
];
