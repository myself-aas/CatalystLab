/**
 * The CatalystLab catalog — every product we reference, every buying guide,
 * review, kit, weekend project and bench experiment on the site, defined as
 * data so the pages, the prerenderer and the sitemap all read one source.
 *
 * Prices are *typical street prices* observed while this catalog was written
 * (November 2026). Amazon prices move constantly, so the UI never presents
 * them as fixed; every table carries a "check Amazon for the live price" note
 * and every outbound link is a tagged Amazon search URL.
 *
 * Catalyst Score weights are published on /methodology:
 *   Performance 20% · Value 20% · Build quality 15% · Ease of use 15%
 *   Efficiency 10% · Upgrade potential 10% · Beginner friendliness 10%
 */

export interface ScoreBreakdown {
  performance: number;
  value: number;
  build: number;
  easeOfUse: number;
  efficiency: number;
  upgradeability: number;
  beginnerFriendliness: number;
}

export interface Product {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  query: string;
  score: number;
  breakdown: ScoreBreakdown;
  bestFor: string;
  pros: string[];
  cons: string[];
  benchNote: string;
}

export const SCORE_WEIGHTS: ReadonlyArray<{ key: keyof ScoreBreakdown; label: string; weight: number }> = [
  { key: 'performance', label: 'Performance', weight: 0.20 },
  { key: 'value', label: 'Value for money', weight: 0.20 },
  { key: 'build', label: 'Build quality', weight: 0.15 },
  { key: 'easeOfUse', label: 'Ease of use', weight: 0.15 },
  { key: 'efficiency', label: 'Noise / heat / power', weight: 0.10 },
  { key: 'upgradeability', label: 'Upgrade potential', weight: 0.10 },
  { key: 'beginnerFriendliness', label: 'Beginner friendliness', weight: 0.10 },
];

export const CATALYST_SCORE_VERSION = 'Catalyst Score v1.2 (Nov 2026)';

const RAW_PRODUCTS: Array<Omit<Product, 'score'>> = [
  // --- USB-C hubs -----------------------------------------------------------
  {
    id: 'anker-555-usbc-hub',
    name: 'Anker 555 USB-C Hub (8-in-1)',
    brand: 'Anker',
    category: 'USB-C Hubs',
    price: 40,
    query: 'Anker 555 USB-C hub 8-in-1',
    breakdown: { performance: 8, value: 9, build: 9, easeOfUse: 9, efficiency: 8, upgradeability: 7, beginnerFriendliness: 10 },
    bestFor: 'Most desks that need HDMI, ethernet and USB-A without a driver',
    pros: ['8 ports including HDMI 4K@60 and ethernet', 'Solid aluminium shell, no driver needed on Windows, macOS or Linux', '85 W pass-through keeps the laptop charging', 'Runs cooler than most hubs at full tilt'],
    cons: ['Only one USB-C data port besides the upstream', 'No SD card reader on this variant', 'DisplayLink-free so single external display'],
    benchNote: 'The sub-$50 break point: 8-in-1 port mix with 85 W PD pass-through from a brand with dependable QA. Our default pick for most desks.',
  },
  {
    id: 'ugreen-revodok-pro-9in1',
    name: 'UGREEN Revodok Pro 9-in-1 USB-C Hub (10 Gbps)',
    brand: 'UGREEN',
    category: 'USB-C Hubs',
    price: 46,
    query: 'UGREEN Revodok Pro 9-in-1 USB-C hub 10Gbps',
    breakdown: { performance: 9, value: 8, build: 8, easeOfUse: 8, efficiency: 7, upgradeability: 8, beginnerFriendliness: 9 },
    bestFor: 'People moving large files from external NVMe drives',
    pros: ['10 Gbps data path on the modern ports', '100 W PD pass-through', 'Card readers plus ethernet in one brick'],
    cons: ['Noticeably warmer under 10 Gbps load', 'Slightly bulkier than the Anker 555', 'HDMI limited to 4K@30 on some laptops'],
    benchNote: '100 W pass-through and a 10 Gbps data side — the upgrade when the $40 hub is the bottleneck.',
  },
  {
    id: 'satechi-slim-9in1',
    name: 'Satechi Slim Aluminum 9-in-1 USB-C Hub',
    brand: 'Satechi',
    category: 'USB-C Hubs',
    price: 60,
    query: 'Satechi Slim 9-in-1 USB-C hub',
    breakdown: { performance: 8, value: 6, build: 9, easeOfUse: 8, efficiency: 9, upgradeability: 7, beginnerFriendliness: 8 },
    bestFor: 'Desk setups where thin and cool matters more than max throughput',
    pros: ['Slim, pocketable aluminium body', 'Runs cooler than the Anker and UGREEN in published thermals', 'Dual 4K HDMI outputs'],
    cons: ['Price climbs above the Anker on sale days', 'Only 5 Gbps data on the legacy ports', 'No ethernet'],
    benchNote: 'The design-first pick: slim aluminium body that disappears next to a 16-inch laptop.',
  },
  // --- Mini PCs & SBCs ------------------------------------------------------
  {
    id: 'beelink-ser5-pro',
    name: 'Beelink SER5 Pro (Ryzen 7 5700U, 16 GB / 500 GB)',
    brand: 'Beelink',
    category: 'Mini PCs',
    price: 330,
    query: 'Beelink SER5 Pro Ryzen 7 5700U 16GB 500GB',
    breakdown: { performance: 9, value: 10, build: 8, easeOfUse: 9, efficiency: 8, upgradeability: 9, beginnerFriendliness: 8 },
    bestFor: 'A silent-ish Proxmox or Docker box under $350',
    pros: ['Eight Zen 3 cores idle at single-digit watts', 'Dual NVMe + 2.5 GbE out of the box', 'User-upgradeable RAM and storage', 'No fan noise at idle desk distances'],
    cons: ['PSU brick is bulky', 'Stock fan curve ramps audibly under sustained builds', 'BIOS options are basic'],
    benchNote: 'The price-to-performance outlier in the sub-$500 mini PC band — Ryzen 7 brains, twin NVMe slots, full-size Ethernet.',
  },
  {
    id: 'minisforum-um760-slim',
    name: 'MINISFORUM UM760 Slim (Ryzen 7 7735HS, 32 GB / 512 GB)',
    brand: 'MINISFORUM',
    category: 'Mini PCs',
    price: 430,
    query: 'MINISFORUM UM760 Slim Ryzen 7 7735HS',
    breakdown: { performance: 10, value: 7, build: 8, easeOfUse: 8, efficiency: 7, upgradeability: 9, beginnerFriendliness: 7 },
    bestFor: 'Heavier home-lab workloads: LLMs-lite, transcoding, game servers',
    pros: ['7735HS is a big step up in sustained multi-core', 'USB4 port, dual 2.5 GbE', 'Quiet under light load, configurable fan curve'],
    cons: ['Runs warm and louder than the SER5 Pro under compile loads', 'Costs about $100 more', 'RAM soldered? No — SODIMM, but verify variant'],
    benchNote: 'The performance ceiling under $500: Ryzen 7 brains with surprisingly composed sustained behaviour — the pick when compiles, not cats, are the workload.',
  },
  {
    id: 'raspberry-pi-5-8gb',
    name: 'Raspberry Pi 5 (8 GB)',
    brand: 'Raspberry Pi',
    category: 'Single-board computers',
    price: 80,
    query: 'Raspberry Pi 5 8GB',
    breakdown: { performance: 6, value: 9, build: 8, easeOfUse: 9, efficiency: 9, upgradeability: 8, beginnerFriendliness: 10 },
    bestFor: 'Learning Linux, GPIO projects and low-power always-on services',
    pros: ['Huge community and documentation', 'PCIe 2.0 x1 for NVMe HATs', '4–6 W idle; sips power 24/7', 'Best price of entry to self-hosting'],
    cons: ['Needs an active cooler and a good PSU', 'Not a desktop replacement', 'Supply still bounces in and out of stock'],
    benchNote: 'The default single-board computer for a reason: huge community, NVMe-ready with an inexpensive HAT, tutorials for everything.',
  },
  // --- Soldering ------------------------------------------------------------
  {
    id: 'pinecil-v2',
    name: 'Pinecil V2 USB-C PD Soldering Iron',
    brand: 'Pine64',
    category: 'Soldering',
    price: 30,
    query: 'Pinecil V2 soldering iron',
    breakdown: { performance: 9, value: 10, build: 8, easeOfUse: 9, efficiency: 9, upgradeability: 8, beginnerFriendliness: 10 },
    bestFor: 'Almost every beginner and most benches',
    pros: ['Heats in seconds on a 60 W PD adapter', 'Open-source firmware, RISC-V inside', 'Pocketable, USB-C, sips power', 'Replaceable TS tips'],
    cons: ['Needs a PD charger (not included)', 'Tip variety smaller than Hakko\'s', 'No stand included in the base pack'],
    benchNote: 'USB-C PD powered, open firmware, on in seconds — the iron from beginner to lifelong.',
  },
  {
    id: 'plusivo-80w-kit',
    name: 'Plusivo 80 W Soldering Iron Starter Kit',
    brand: 'Plusivo',
    category: 'Soldering',
    price: 27,
    query: 'Plusivo 80W soldering iron starter kit',
    breakdown: { performance: 7, value: 9, build: 7, easeOfUse: 9, efficiency: 6, upgradeability: 5, beginnerFriendliness: 10 },
    bestFor: 'First soldering iron with everything in the box',
    pros: ['Iron, tips, stand, solder, wick, sucker — all in one box', 'Five tip sizes included', 'Genuinely usable on day one'],
    cons: ['No temperature control — it is just hot', 'Gets hot enough to be careless with', 'Tips wear fast'],
    benchNote: 'Fine for the first ten joints; expect to outgrow it the moment you solder weekly.',
  },
  {
    id: 'hakko-fx888d',
    name: 'Hakko FX-888D Digital Soldering Station',
    brand: 'Hakko',
    category: 'Soldering',
    price: 110,
    query: 'Hakko FX-888D soldering station',
    breakdown: { performance: 10, value: 8, build: 10, easeOfUse: 9, efficiency: 7, upgradeability: 9, beginnerFriendliness: 8 },
    bestFor: 'A bench that will see weekly soldering for the next decade',
    pros: ['70 W with genuine temperature control', 'Recover from a big joint in about a second', 'T18 tips are cheap and everywhere', 'Built to be repaired, not replaced'],
    cons: ['Station footprint is large for a small desk', 'Costs 3–4× a beginner iron', '120 V model is US/Canada only — check variant'],
    benchNote: 'The buy-it-for-a-decade iron: analogue dial, spring-loaded stand, replaceable tips.',
  },
  // --- Microscopes ----------------------------------------------------------
  {
    id: 'amscope-m150c',
    name: 'AmScope M150C Student Compound Microscope (40x–1000x)',
    brand: 'AmScope',
    category: 'Microscopes',
    price: 90,
    query: 'AmScope M150C compound microscope',
    breakdown: { performance: 8, value: 9, build: 8, easeOfUse: 9, efficiency: 8, upgradeability: 9, beginnerFriendliness: 9 },
    bestFor: 'Students ages 10+ doing real slide work',
    pros: ['Glass optics, not toy plastic', 'Coaxial coarse/fine focus and LED illumination', 'Accepts standard prepared slides', 'Lifetime support from a real company'],
    cons: ['LED unit is built-in (not user-replaceable)', 'No camera port on this variant', 'Needs a stable table to avoid vibration blur'],
    benchNote: 'The step up from classroom microscopes: better head, real condenser, room to grow.',
  },
  {
    id: 'amscope-b120c',
    name: 'AmScope B120C (40x–2000x) with LED',
    brand: 'AmScope',
    category: 'Microscopes',
    price: 130,
    query: 'AmScope B120C microscope LED',
    breakdown: { performance: 9, value: 8, build: 9, easeOfUse: 8, efficiency: 8, upgradeability: 10, beginnerFriendliness: 8 },
    bestFor: 'The student who outgrows the M150C in a year',
    pros: ['2000x top magnification for bacteria and yeast', 'Better condenser and stage than the M150C', 'Upgrade path to a camera eyepiece'],
    cons: ['Heavier and taller than needs-be for a kid\'s desk', 'Extra magnification is mostly empty at 2000x without immersion oil'],
    benchNote: 'Real glass optics at a student price — the microscope that starts a whole STEM bench.',
  },
  {
    id: 'tomlov-dm4-pro',
    name: 'TOMLOV DM4 Pro 10" LCD Digital Microscope',
    brand: 'TOMLOV',
    category: 'Microscopes',
    price: 70,
    query: 'TOMLOV DM4 Pro digital microscope',
    breakdown: { performance: 6, value: 8, build: 8, easeOfUse: 10, efficiency: 7, upgradeability: 6, beginnerFriendliness: 10 },
    bestFor: 'Ages 6–10 and anyone who hates eyepieces',
    pros: ['Built-in screen — no squinting, no eyepieces', 'Captures photos/video to SD', 'Table stand is genuinely stable'],
    cons: ['Not a real compound microscope — no slide optics', 'Sensor is average (8 MP claimed, less in practice)', 'Fixed magnification range'],
    benchNote: 'Plastic, portable and kid-proof — the microscope that survives a nine-year-old.',
  },
  // --- UPS ------------------------------------------------------------------
  {
    id: 'cyberpower-cp425slg',
    name: 'CyberPower CP425SLG 425 VA Standby UPS',
    brand: 'CyberPower',
    category: 'UPS',
    price: 48,
    query: 'CyberPower CP425SLG UPS',
    breakdown: { performance: 6, value: 8, build: 7, easeOfUse: 9, efficiency: 7, upgradeability: 4, beginnerFriendliness: 9 },
    bestFor: 'A router + modem + one mini PC, nothing more',
    pros: ['True sine-adjacent output for light loads', '3 battery outlets + 3 surge-only', 'Cheap enough to put under every desk'],
    cons: ['Standby topology — brief transfer gap', 'No LCD status, just LED', 'Battery is not user-replaceable on this variant'],
    benchNote: 'Honest runtime for a router and a mini PC — enough for a clean shutdown, not a blackout party.',
  },
  {
    id: 'cyberpower-cp900epfclcd',
    name: 'CyberPower CP900EPFCLCD 900 VA PFC Sinewave UPS',
    brand: 'CyberPower',
    category: 'UPS',
    price: 130,
    query: 'CyberPower CP900EPFCLCD UPS',
    breakdown: { performance: 9, value: 9, build: 8, easeOfUse: 8, efficiency: 8, upgradeability: 6, beginnerFriendliness: 8 },
    bestFor: 'Active PFC PSU gear — the right default for a home lab',
    pros: ['Pure sine wave on battery (APFC-compatible)', 'LCD that shows real watts and runtime', '900 VA / 600 W rides through short sags'],
    cons: ['Buzzy fan under heavy load', 'Tower footprint is deep', 'Software agent is optional, not required'],
    benchNote: 'Pure sine wave on battery — the honest choice for active-PFC gear.',
  },
  {
    id: 'apc-bx1500m',
    name: 'APC Back-UPS Pro BX1500M 1500 VA (865 W)',
    brand: 'APC',
    category: 'UPS',
    price: 210,
    query: 'APC Back-UPS Pro BX1500M',
    breakdown: { performance: 10, value: 7, build: 9, easeOfUse: 8, efficiency: 7, upgradeability: 7, beginnerFriendliness: 7 },
    bestFor: 'A full rack corner: NAS + switch + mini PC + monitor',
    pros: ['865 W headroom covers a real rack shelf', 'User-replaceable battery (APCRBC124)', 'Automatic voltage regulation for saggy mains'],
    cons: ['Loudest of the three under charge', 'Battery replacement adds ~$45 every 3–5 years', 'Big and heavy'],
    benchNote: 'The AVR option: absorbs sags before they ever reach the battery, with the battery as backstop.',
  },
  // --- NVMe enclosures ------------------------------------------------------
  {
    id: 'sabrent-ec-nvme',
    name: 'Sabrent EC-NVME USB 3.2 NVMe Enclosure',
    brand: 'Sabrent',
    category: 'NVMe enclosures',
    price: 22,
    query: 'Sabrent EC-NVME USB 3.2 NVMe enclosure',
    breakdown: { performance: 7, value: 10, build: 7, easeOfUse: 9, efficiency: 6, upgradeability: 7, beginnerFriendliness: 9 },
    bestFor: 'USB-C to NVMe on a strict budget',
    pros: ['Under $25 street price', 'Tool-free assembly', '10 Gbps USB 3.2 Gen 2'],
    cons: ['Bridge chip runs hot under sustained writes', 'No thermal pad of substance', 'Throttles on long full-write transfers'],
    benchNote: 'The no-nonsense 10 Gbps enclosure — mind sustained-write thermals on long transfers.',
  },
  {
    id: 'ugreen-nvme-enclosure',
    name: 'UGREEN USB-C NVMe SSD Enclosure (10 Gbps)',
    brand: 'UGREEN',
    category: 'NVMe enclosures',
    price: 24,
    query: 'UGREEN USB C NVMe enclosure 10Gbps',
    breakdown: { performance: 7, value: 9, build: 8, easeOfUse: 9, efficiency: 5, upgradeability: 7, beginnerFriendliness: 9 },
    bestFor: 'A tidier alternative to the Sabrent for desks',
    pros: ['Silicone thermal pad included', 'Dedicated tool-free sled', 'Looks nicer on a desk'],
    cons: ['Same thermal ceiling as most 10 Gbps bridges', 'Runs warmer than the fan-cooled Acasis', 'No firmware update path'],
    benchNote: 'The same 10 Gbps class with a slightly better thermal pad — the value box of the three we reference.',
  },
  {
    id: 'acasis-tbu401',
    name: 'Acasis TBU401 USB4 40 Gbps NVMe Enclosure',
    brand: 'Acasis',
    category: 'NVMe enclosures',
    price: 120,
    query: 'Acasis TBU401 USB4 NVMe enclosure 40Gbps',
    breakdown: { performance: 10, value: 6, build: 8, easeOfUse: 7, efficiency: 8, upgradeability: 9, beginnerFriendliness: 6 },
    bestFor: 'Thunderbolt/USB4 laptops that need real external NVMe speed',
    pros: ['Full USB4-class speed on a USB4 host', 'Fan with manual/auto control', 'JHL8440-class bridge silicon'],
    cons: ['Costs 5× a 10 Gbps box', 'Needs USB4/TB host for full speed (falls back to 10 Gbps)', 'Windows users should check the fan driver situation'],
    benchNote: 'Built-in cooling and composed sustained behaviour — the thermal pick of the three we reference.',
  },
  // --- SSDs -----------------------------------------------------------------
  {
    id: 'wd-blue-sn580',
    name: 'WD Blue SN580 1 TB NVMe SSD',
    brand: 'Western Digital',
    category: 'NVMe SSDs',
    price: 75,
    query: 'WD Blue SN580 1TB NVMe SSD',
    breakdown: { performance: 8, value: 9, build: 8, easeOfUse: 9, efficiency: 9, upgradeability: 8, beginnerFriendliness: 9 },
    bestFor: 'Boot drives for home-lab boxes and NAS cache',
    pros: ['Gen 4 at a Gen 3 price', 'Very low power draw (great for Pi and mini PCs)', 'No DRAM but fine for mixed use'],
    cons: ['Sustained write drops after the cache fills', 'No heatsink in the retail pack'],
    benchNote: 'Consistent, cool and priced to fill every slot in the rack.',
  },
  {
    id: 'samsung-990-evo',
    name: 'Samsung 990 EVO 1 TB NVMe SSD',
    brand: 'Samsung',
    category: 'NVMe SSDs',
    price: 110,
    query: 'Samsung 990 EVO 1TB NVMe SSD',
    breakdown: { performance: 9, value: 9, build: 9, easeOfUse: 9, efficiency: 8, upgradeability: 8, beginnerFriendliness: 9 },
    bestFor: 'The balanced NVMe pick for labs and workstations',
    pros: ['Gen 4×4 / Gen 5×2 flexibility', 'Consistent sustained performance', 'Samsung Magician tooling is genuinely good'],
    cons: ['Not meaningfully faster than the SN580 in real projects', 'No heatsink version at this price'],
    benchNote: 'Gen4-class entry pick for a home server — speed you notice without a workstation invoice.',
  },
  {
    id: 'samsung-990-pro',
    name: 'Samsung 990 PRO 1 TB NVMe SSD',
    brand: 'Samsung',
    category: 'NVMe SSDs',
    price: 135,
    query: 'Samsung 990 PRO 1TB NVMe SSD',
    breakdown: { performance: 10, value: 8, build: 10, easeOfUse: 9, efficiency: 8, upgradeability: 8, beginnerFriendliness: 9 },
    bestFor: 'VM storage and anything that hammers an uncached drive',
    pros: ['DRAM cache and consistent tail latency', 'Best-in-class sustained random write', 'Heatsink version available for PS5/enclosures'],
    cons: ['Overkill for plain Docker workloads', 'Gen 5 alternatives are closing the gap'],
    benchNote: 'The performance ceiling: pick it when your NAS needs to burst, not when it needs to sip.',
  },
  // --- STEM / robotics ------------------------------------------------------
  {
    id: 'elegoo-uno-r3-kit',
    name: 'ELEGOO UNO R3 Super Starter Kit (Uno R3 + 200+ parts)',
    brand: 'ELEGOO',
    category: 'Electronics kits',
    price: 45,
    query: 'ELEGOO UNO R3 super starter kit',
    breakdown: { performance: 8, value: 10, build: 8, easeOfUse: 9, efficiency: 8, upgradeability: 9, beginnerFriendliness: 10 },
    bestFor: 'The default first Arduino kit, ages 12+ and curious adults',
    pros: ['UNO R3 + breadboard + sensors + motors in one box', 'Step-by-step PDF tutorials that actually work', 'Teaches real C++ for Arduino'],
    cons: ['UNO R3 is the old board (not R4)', 'Some sensors are the cheapest variants', 'No case for the final project'],
    benchNote: 'The highest complete-content-per-dollar starter kit we reference, tutorials included.',
  },
  {
    id: 'elegoo-smart-robot-car-v4',
    name: 'ELEGOO Smart Robot Car Kit V4.0',
    brand: 'ELEGOO',
    category: 'Robotics kits',
    price: 55,
    query: 'ELEGOO Smart Robot Car Kit V4.0',
    breakdown: { performance: 8, value: 9, build: 8, easeOfUse: 8, efficiency: 8, upgradeability: 8, beginnerFriendliness: 9 },
    bestFor: 'Kids 10+ who want a robot they can program',
    pros: ['Line-follow, obstacle avoid, app-control out of the box', 'Teaches sensors + motors + code together', 'Great value per hour of engagement'],
    cons: ['Assembly takes 2–3 patient hours', 'Obstacle sensor is flaky in bright sunlight', 'Battery pack is AA, not LiPo'],
    benchNote: 'The assemble-it-together robot that turns “someday I will learn electronics” into a finished thing.',
  },
  {
    id: 'makeblock-mbot-neo',
    name: 'Makeblock mBot Neo (Coding Robot)',
    brand: 'Makeblock',
    category: 'Robotics kits',
    price: 85,
    query: 'Makeblock mBot Neo coding robot',
    breakdown: { performance: 8, value: 7, build: 9, easeOfUse: 9, efficiency: 8, upgradeability: 9, beginnerFriendliness: 9 },
    bestFor: 'The structured STEM classroom or after-school track',
    pros: ['CyberPi brain, graphical + Arduino coding', 'Teacher-ready curriculum', 'Rock-solid chassis and wheels'],
    cons: ['Proprietary ecosystem — parts are Makeblock-only', 'Pricey versus raw Arduino routes'],
    benchNote: 'The app-first robot for the youngest makers — coding without touching a breadboard.',
  },
  // --- Multimeters & small tools --------------------------------------------
  {
    id: 'astroai-dt132a',
    name: 'AstroAI DT132A Digital Multimeter',
    brand: 'AstroAI',
    category: 'Test tools',
    price: 16,
    query: 'AstroAI DT132A multimeter',
    breakdown: { performance: 7, value: 10, build: 7, easeOfUse: 9, efficiency: 8, upgradeability: 4, beginnerFriendliness: 10 },
    bestFor: 'First multimeter for anyone under $20',
    pros: ['Measures volts, amps, resistance, diode, continuity', 'Backlit screen, auto-ranging', 'Exceeds CAT III expectations at this price'],
    cons: ['10 A range is fused (check the fuse rating)', 'Leads are serviceable, not great', 'Case feels light'],
    benchNote: 'The first meter we recommend: volts, ohms, continuity and a price that does not sting.',
  },
  {
    id: 'fluke-101',
    name: 'Fluke 101 Basic Digital Multimeter',
    brand: 'Fluke',
    category: 'Test tools',
    price: 60,
    query: 'Fluke 101 multimeter',
    breakdown: { performance: 9, value: 7, build: 9, easeOfUse: 9, efficiency: 9, upgradeability: 6, beginnerFriendliness: 8 },
    bestFor: 'A lifetime basic meter with real CAT III 600 V safety',
    pros: ['Fluke accuracy and survivability', 'CAT III 600 V — safe on house mains panels', 'Runs 3 years on one 9 V battery'],
    cons: ['No capacitance or frequency on the 101', 'Leads cost extra if you lose them'],
    benchNote: 'The lifetime meter: accuracy you can trust and a body that survives a garage.',
  },
];

/** Scores are derived from the published weights — never hand-set. */
export const PRODUCTS: Product[] = RAW_PRODUCTS.map((p) => ({
  ...p,
  score: computeCatalystScore(p.breakdown),
}));

export const PRODUCT_BY_ID = new Map(PRODUCTS.map((p) => [p.id, p]));

export function getProduct(id: string): Product {
  const product = PRODUCT_BY_ID.get(id);
  if (!product) throw new Error(`[catalog] unknown product id: ${id}`);
  return product;
}

/** Catalyst Score: weights published on /methodology. */
export function computeCatalystScore(b: ScoreBreakdown): number {
  const raw =
    b.performance * 0.20 +
    b.value * 0.20 +
    b.build * 0.15 +
    b.easeOfUse * 0.15 +
    b.efficiency * 0.10 +
    b.upgradeability * 0.10 +
    b.beginnerFriendliness * 0.10;
  return Math.round(raw * 10) / 10;
}
