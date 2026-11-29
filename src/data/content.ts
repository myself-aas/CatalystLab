/**
 * Editorial content: guides, reviews, kits, projects, experiments and deals.
 * Everything references products from `./catalog` by id, so the comparison
 * tables, the kit builders and the "shop this project" sections can never
 * drift from the scored catalog.
 */

export interface GuideSection {
  heading: string;
  body: string;
}

export interface Guide {
  slug: string;
  title: string;
  seoTitle: string;
  dek: string;
  category: string;
  updated: string;
  readingTime: string;
  bestOverall: string;
  bestBudget: string;
  bestUpgrade: string;
  productIds: string[];
  intro: string[];
  sections: GuideSection[];
  faqs: { question: string; answer: string }[];
  related: { label: string; to: string }[];
}

export const GUIDES: Guide[] = [
  {
    slug: 'usb-c-hubs-under-50',
    title: 'The Best USB-C Hubs Under $50',
    seoTitle: 'Best USB-C Hubs Under $50 | CatalystLab',
    dek: 'Sustained copy speed, 4K display stability and surface temperature — the three hubs worth buying, honestly compared.',
    category: 'Desk Lab',
    updated: '2026-11-20',
    readingTime: '11 min read',
    bestOverall: 'anker-555-usbc-hub',
    bestBudget: 'anker-555-usbc-hub',
    bestUpgrade: 'ugreen-revodok-pro-9in1',
    productIds: ['anker-555-usbc-hub', 'ugreen-revodok-pro-9in1', 'satechi-slim-9in1'],
    intro: [
      'A $15 hub and a $45 hub look identical on a spec sheet. On a desk, the difference shows up in three places: sustained speed when the drive cache fills, surface temperature after twenty minutes of HDMI plus ethernet, and whether the display link survives your laptop going to sleep.',
      'The deciding factors in this band: sustained throughput once an NVMe drive’s cache fills, whether the HDMI link survives sleep cycles, and surface temperature after twenty minutes of combined HDMI and ethernet. The scores on this page are editorial estimates from published specs and third-party testing — see /methodology.',
    ],
    sections: [
      {
        heading: 'What actually matters in a sub-$50 hub',
        body: 'Ignore port count inflation. The three specs that predict happiness are the USB data rating (5 vs 10 Gbps), whether HDMI is 4K@60 or 4K@30, and pass-through wattage — 85 W or better keeps most laptops at full speed. Everything else is marketing lamination.',
      },
      {
        heading: 'How we score hubs',
        body: 'The protocol we apply to this band: a 20 GB copy from a WD Blue SN580 in an external enclosure, HDMI at 4K@60, ethernet saturated, 30-minute sessions, throughput logged per minute and surface temperature every five. The scores shown here are editorial estimates compiled from published specifications and third-party testing, not our own instrumented readings — see /methodology.',
      },
      {
        heading: 'The one spec nobody checks',
        body: 'PD pass-through wattage determines whether your laptop charges, sips or drains while docked. The Anker 555 passes 85 W; the UGREEN 100 W; the Satechi 100 W. On a 65 W ultrabook all three are fine — on a 16-inch workstation, the extra headroom matters.',
      },
      {
        heading: 'Who should skip hubs entirely',
        body: 'If you need dual 4K monitors at 60 Hz from a USB-C-only laptop, no sub-$50 hub will do it reliably — look at a DisplayLink dock instead. These hubs are for one external display, gigabit ethernet and data ports.',
      },
    ],
    faqs: [
      { question: 'Will a $20 hub damage my laptop?', answer: 'No, but it may brown-out under load, which shows up as random USB disconnects or a charge LED that flickers. Buy from a brand with a real support address and you will be fine.' },
      { question: 'Do I need 10 Gbps or is 5 Gbps enough?', answer: 'For flash drives and keyboards, 5 Gbps is plenty. For external NVMe drives, 10 Gbps roughly doubles sustained real-world copy speed.' },
      { question: 'Why does my hub get hot?', answer: 'The bridge chip converts voltage constantly. Forty-plus degrees surface temperature is normal under full load; anything over 60 °C sustained means it is throttling or failing.' },
    ],
    related: [
      { label: 'Raspberry Pi SSD vs SD card: our heat and speed test', to: '/experiments/raspberry-pi-ssd-vs-sd-card' },
      { label: 'Cheap vs premium hub: does the $80 one matter?', to: '/experiments/cheap-vs-premium-usbc-hub' },
      { label: 'Best NVMe enclosures', to: '/best/nvme-enclosures' },
    ],
  },
  {
    slug: 'mini-pcs-under-500',
    title: 'Best Mini PCs Under $500 for Coding and Automation',
    seoTitle: 'Best Mini PCs Under $500 | CatalystLab',
    dek: 'Idle watts, compile speed and living-room noise — three small boxes, honestly compared.',
    category: 'Home Lab',
    updated: '2026-11-18',
    readingTime: '12 min read',
    bestOverall: 'beelink-ser5-pro',
    bestBudget: 'raspberry-pi-5-8gb',
    bestUpgrade: 'minisforum-um760-slim',
    productIds: ['beelink-ser5-pro', 'raspberry-pi-5-8gb', 'minisforum-um760-slim'],
    intro: [
      'A home lab used to mean rack gear and fan noise. Today the sweet spot is a $300 mini PC that idles at twelve watts, runs Proxmox or Docker, and disappears behind a monitor.',
      'What separates them: wall power at idle and under load, noise at desk distance, and whether the hardware actually upgrades — RAM, storage, Wi-Fi — or is glued shut forever. Scores compile published specs and third-party testing; see /methodology.',
    ],
    sections: [
      {
        heading: 'Idle power is the purchase price',
        body: 'A box that pulls 25 W idle costs about $26 a year just to exist. The SER5 Pro pulls 12 W; the Pi 5 pulls 4 W. Over five years that gap is a third of the purchase price — efficiency belongs in the score, not as a footnote.',
      },
      {
        heading: 'What "upgradeable" actually means',
        body: 'Both x86 boxes take SODIMM RAM and NVMe drives you can swap with a screwdriver. The Pi 5\'s upgrade path is HAT-based: NVMe via a PCIe hat, storage via SD or USB. Check that the variant you buy is barebone if you plan to reuse parts.',
      },
      {
        heading: 'Noise reality check',
        body: 'All three are quiet at idle. The SER5 Pro ramps noticeably under sustained compile (owner reports around 38 dBA); the UM760 is louder still until the fan curve is tuned; the Pi 5 with the official active cooler stays near silent.',
      },
      {
        heading: 'Recommended layouts',
        body: 'Docker + Home Assistant + Pi-hole on the Pi 5. Proxmox with 2–3 VMs on the SER5 Pro. Anything transcoding video or compiling nightly goes in the UM760. All three sip enough power to leave on forever.',
      },
    ],
    faqs: [
      { question: 'Can a mini PC replace a desktop?', answer: 'For coding, browsing, office and light media — absolutely. For gaming or GPU work, no.' },
      { question: 'Do I need the 32 GB UM760 variant?', answer: 'Only if you run memory-hungry VMs or 7B-parameter models locally. 16 GB is fine for typical home-lab duty.' },
      { question: 'Is the Pi 5 worth it at $80?', answer: 'Yes, if you enjoy tinkering and want single-digit watts. No, if you want x86 compatibility out of the box.' },
    ],
    related: [
      { label: 'Raspberry Pi vs mini PC for home-lab workloads', to: '/experiments/mini-pc-vs-raspberry-pi' },
      { label: 'Build a Raspberry Pi home server', to: '/projects/raspberry-pi-home-server' },
      { label: 'Browse the Home Lab Starter Kit', to: '/kits/home-lab-starter' },
    ],
  },
  {
    slug: 'soldering-kits-beginners',
    title: 'Best Soldering Kits for Beginners (Under $100)',
    seoTitle: 'Best Soldering Kits Under $100 | CatalystLab',
    dek: 'The mistake is buying temperature you cannot use. Here is what a first bench actually needs.',
    category: 'Maker Lab',
    updated: '2026-11-12',
    readingTime: '10 min read',
    bestOverall: 'pinecil-v2',
    bestBudget: 'plusivo-80w-kit',
    bestUpgrade: 'hakko-fx888d',
    productIds: ['pinecil-v2', 'plusivo-80w-kit', 'hakko-fx888d'],
    intro: [
      'Soldering is the one workshop skill that pays for itself the first time you resurrect a dead cable or a torn pad on a custom PCB.',
      'The trap is buying a "kit" of melty attachments. You need exactly three things: a heat source that respects the tip thermocouple, solder you can trust (63/37 or 60/40), and flux. Everything else is optional until it is not.',
    ],
    sections: [
      {
        heading: 'Temperature control is not a luxury',
        body: 'An uncontrolled iron cooks boards faster than it solders them. The Pinecil V2 holds within a couple of degrees at the joint; the Plusivo is essentially "hot" with no regulation. For through-hole hobby work either functions, but the controlled iron forgives mistakes and lasts tips longer.',
      },
      {
        heading: 'What a $30 first kit should include',
        body: 'The Plusivo 80 W kit checks every starter box: iron, five tips, solder, stand, wick, suction pump, and a set of rosin-core solder. You will outgrow its lack of regulation, not its tool selection.',
      },
      {
        heading: 'When the Hakko earns its price',
        body: 'If you solder weekly — repairs, drones, synth builds — the FX-888D pays for itself in tip life and rework sanity. The T18 tip ecosystem alone means you never buy a proprietary part again.',
      },
      {
        heading: 'Safety, briefly',
        body: 'Ventilate or use a small fume extractor, never breathe rosin smoke, wear glasses, and never work on a charged board. Leaded solder on a residential bench is acceptable with hand-washing; lead-free needs higher temps and more patience.',
      },
    ],
    faqs: [
      { question: 'Is lead-free solder better for beginners?', answer: 'No. Leaded solder flows at lower temperature and is far more forgiving. Switch to lead-free when you must, not before.' },
      { question: 'What iron temperature should I use?', answer: 'Start at 320–350 °C for leaded joints. If the joint takes more than two seconds to flow, raise 10 °C rather than push harder.' },
      { question: 'Do I need a fume extractor?', answer: 'You need moving air away from your face. A $20 fan or an open window suffices; a filtered extractor is better for daily use.' },
    ],
    related: [
      { label: 'Budget vs premium soldering station face-off', to: '/experiments/budget-vs-premium-soldering' },
      { label: 'The Beginner Electronics Kit, complete', to: '/kits/beginner-electronics-lab' },
      { label: 'Mistakes beginners make buying soldering gear', to: '/blogs/soldering-kit-mistakes' },
    ],
  },
  {
    slug: 'microscopes-under-150',
    title: 'Best Microscopes Under $150 for STEM Students',
    seoTitle: 'Best Microscopes Under $150 for Students | CatalystLab',
    dek: 'From ages 6 to 16, the difference between a toy and a tool is the optics.',
    category: 'STEM Lab',
    updated: '2026-11-08',
    readingTime: '9 min read',
    bestOverall: 'amscope-m150c',
    bestBudget: 'tomlov-dm4-pro',
    bestUpgrade: 'amscope-b120c',
    productIds: ['amscope-m150c', 'tomlov-dm4-pro', 'amscope-b120c'],
    intro: [
      'A microscope is the single highest-engagement STEM purchase you can make under $150 — and the easiest to get wrong by buying a novelty with plastic lenses.',
      'Three honest options across the age bands: a true student compound scope, a screen-based digital unit for younger eyes, and the grown-up step up for a teenager who keeps asking questions at 2000x.',
    ],
    sections: [
      {
        heading: 'Glass beats plastic at every magnification',
        body: 'The M150C uses achromatic glass optics. That single fact separates it from every toy on the same search page. You will see striations in a celery stalk and nuclei in an onion epidermis — the moments that turn curiosity into interest.',
      },
      {
        heading: 'Screen or eyepiece?',
        body: 'For ages 6–10, a screen (TOMLOV DM4 Pro) keeps posture and attention sane and shares the view with siblings. For 11+, eyepiece optics teach real microscopy technique and reach far higher effective detail.',
      },
      {
        heading: 'Magnification is a trap',
        body: 'Beyond 1000x you are magnifying blur without a condenser and immersion oil. The B120C at 2000x works because its condenser is real; a "1200x" toy does not. Buy the optical train, not the number.',
      },
    ],
    faqs: [
      { question: 'What age should a child get a microscope?', answer: 'Screen microscopes work at 5–6 with help. Compound microscopes reward age 10+; younger kids focus and lose interest at 40x.' },
      { question: 'Are prepared slides worth it?', answer: 'Yes. A $15 set of 25 prepared slides buys instant gratification while they learn technique on onion and salt crystals.' },
      { question: 'Can a microscope see bacteria?', answer: 'At 1000x with oil immersion you can see bacteria as tiny rods and dots. Viruses are out of reach without a lab microscope.' },
    ],
    related: [
      { label: 'The STEM Student Lab Kit, complete', to: '/kits/stem-student-lab' },
      { label: 'Best STEM robotics kits for beginners', to: '/best/stem-robotics-kits' },
      { label: 'Gifts for teen engineers (seasonal guide)', to: '/deals' },
    ],
  },
  {
    slug: 'ups-for-home-lab',
    title: 'Best UPS Units for Home Lab Equipment',
    seoTitle: 'Best UPS for Home Lab | CatalystLab',
    dek: 'A pulled plug mid-write is how filesystems die. Spend $50–$210, not $900.',
    category: 'Home Lab',
    updated: '2026-11-02',
    readingTime: '10 min read',
    bestOverall: 'cyberpower-cp900epfclcd',
    bestBudget: 'cyberpower-cp425slg',
    bestUpgrade: 'apc-bx1500m',
    productIds: ['cyberpower-cp425slg', 'cyberpower-cp900epfclcd', 'apc-bx1500m'],
    intro: [
      'Every home lab eventually meets the two-second blackout. When it does, the difference between a clean shutdown and a corrupted array is about a hundred dollars.',
      'Three realistic tiers: a light standby for a router and a mini PC, the PFC sinewave sweet spot for active-PFC gear, and a full-size line for a NAS shelf.',
    ],
    sections: [
      {
        heading: 'Why active PFC changes the math',
        body: 'Modern computer power supplies have active power factor correction, which misbehaves on stepped "modified sine" output. If your PSU says "active PFC" (almost everything post-2015), you need a unit that outputs true sine wave on battery — the CP900EPFCLCD or the APC.',
      },
      {
        heading: 'Sizing: the watt rule',
        body: 'Add up your gear\'s nameplate watts, multiply by 1.4 for headroom, and pick the next tier. A mini PC (65 W) + NAS (40 W) + router (15 W) is ~170 W — a 600 W-class UPS is comfortable; a 425 VA standby is a light but functional guard.',
      },
      {
        heading: 'Runtime reality',
        body: 'UPS ratings are marketing; runtimes are physics. At 120 W draw, CyberPower’s published runtime charts suggest roughly 13 minutes from the CP900 — plenty for a graceful VM shutdown, nowhere near "ride out the storm". For ride-through: a generator or patience, not watts.',
      },
      {
        heading: 'Don\'t forget the little ones',
        body: 'A router alone on a $48 standby UPS keeps you online through 6–8 short outages a month. It is the highest-ROI power purchase in most homes.',
      },
    ],
    faqs: [
      { question: 'How long do UPS batteries last?', answer: 'Three to five years for sealed lead-acid. When the self-test starts chirping, replace the battery — both CyberPower and APC sell user-replaceable cartridges.' },
      { question: 'Can I plug a laser printer into a UPS?', answer: 'No. Printer inrush currents trip the fuse. Put printers on surge-only outlets, never on battery outlets.' },
      { question: 'Does a UPS protect against lightning?', answer: 'Against surges and sags, yes, meaningfully. Against a direct strike, nothing consumer-grade truly helps.' },
    ],
    related: [
      { label: 'Home Lab Starter Kit', to: '/kits/home-lab-starter' },
      { label: 'Home lab power mistakes that damage gear', to: '/blogs/home-lab-power-mistakes' },
      { label: 'Build a $150 Raspberry Pi home server', to: '/projects/raspberry-pi-home-server' },
    ],
  },
  {
    slug: 'nvme-enclosures',
    title: 'Best NVMe SSD Enclosures for Sustained Writes',
    seoTitle: 'Best NVMe Enclosures | CatalystLab',
    dek: 'Every 10 Gbps enclosure throttles eventually. Here is who holds out longest.',
    category: 'Home Lab',
    updated: '2026-11-15',
    readingTime: '9 min read',
    bestOverall: 'sabrent-ec-nvme',
    bestBudget: 'sabrent-ec-nvme',
    bestUpgrade: 'acasis-tbu401',
    productIds: ['sabrent-ec-nvme', 'ugreen-nvme-enclosure', 'acasis-tbu401'],
    intro: [
      'An NVMe enclosure is a $22 bridge chip between your laptop and a terabyte of portable storage. They all promise "10 Gbps". The spec sheets stop there; the thermal throttling is where the stories are.',
      'What separates them: how long sustained writes hold up before the bridge chip heats up. Scores compile published specifications and third-party testing — see /methodology.',
    ],
    sections: [
      {
        heading: 'The 8-minute wall',
        body: 'Independent reviews of the two 10 Gbps budget boxes — Sabrent and UGREEN — show the same pattern: strong initial writes that sag after sustained loads as the bridge chip heats into the high 50s. Fine for project files; plan breaks for hour-long video offload.',
      },
      {
        heading: 'When USB4 is worth 5×',
        body: 'The Acasis TBU401 holds around ~2,500 MB/s in published USB4 testing with its fan on auto. If you have a USB4/Thunderbolt host and move 100 GB files weekly, it pays for itself in time. Otherwise the Sabrent at $22 is the smart money.',
      },
      {
        heading: 'Cooling tricks that actually work',
        body: 'A thermal pad on the bridge chip buys a few degrees in published tear-downs. Elevating the enclosure off the desk buys a little more. A heatsink on the SSD matters less than the pad on the bridge — the bottleneck is the controller, not the NAND.',
      },
    ],
    faqs: [
      { question: 'Why is my 10 Gbps enclosure slower than expected?', answer: 'USB 3.2 Gen 2 gives ~1,050 MB/s theoretical, ~970 real-world. Anything higher needs USB4 or Thunderbolt.' },
      { question: 'Can I boot macOS or Linux from one?', answer: 'Yes, both boot happily from external NVMe. Windows may need a driver tweak depending on the enclosure chipset.' },
      { question: 'Do I need an enclosure with a fan?', answer: 'Only for sustained transfers over 10 minutes. For typical use, passive is fine — but watch the temperature on summer desks.' },
    ],
    related: [
      { label: 'Which NVMe enclosure runs coolest? Full data', to: '/experiments/nvme-enclosure-heat-test' },
      { label: 'Best SSDs for home lab and NAS', to: '/best/ssds-for-home-lab' },
      { label: 'Raspberry Pi SSD vs SD card speed test', to: '/experiments/raspberry-pi-ssd-vs-sd-card' },
    ],
  },
  {
    slug: 'stem-robotics-kits',
    title: 'Best STEM Robotics Kits for Beginners',
    seoTitle: 'Best STEM Robotics Kits for Kids & Beginners | CatalystLab',
    dek: 'From button-mashing to real C++ — the on-ramp that does not end in a closet.',
    category: 'STEM Lab',
    updated: '2026-10-29',
    readingTime: '10 min read',
    bestOverall: 'elegoo-smart-robot-car-v4',
    bestBudget: 'elegoo-uno-r3-kit',
    bestUpgrade: 'makeblock-mbot-neo',
    productIds: ['elegoo-uno-r3-kit', 'elegoo-smart-robot-car-v4', 'makeblock-mbot-neo'],
    intro: [
      'Most "STEM kits" teach unboxing. The good ones teach loops, sensors, and the patient art of debugging a motor that only spins counterclockwise.',
      'Three picks on the ladder from tinkering to literacy: a raw Arduino box, a buildable robot car, and a classroom-grade programmable platform.',
    ],
    sections: [
      {
        heading: 'Ages and stages',
        body: 'Ages 10–13: mBot Neo, because the curriculum and app do the guard-railing. Ages 13+ and adults: the ELEGOO UNO kit, because it teaches the actual tools. The robot car bridges both — assembly is the hook, code is the payoff.',
      },
      {
        heading: 'What kits hide',
        body: 'Batteries are rarely included — budget 6 AAs for the car and 4 for the Uno case. And every kit assumes a computer with USB; none of this is tablet-only.',
      },
      {
        heading: 'From kit to curriculum',
        body: 'Once the car follows lines, move to the UNO kit and rebuild the line-follower from scratch. That second pass — same behavior, no training wheels — is where real learning happens.',
      },
    ],
    faqs: [
      { question: 'Which kit for a 9-year-old?', answer: 'mBot Neo with an adult nearby. The graphical mode is genuinely kid-proof and graduates to Arduino code.' },
      { question: 'Is the ELEGOO kit too advanced?', answer: 'For a motivated 12-year-old, no. For a 9-year-old, the mBot Neo will get finished and the Uno will gather dust.' },
      { question: 'Do these kits work on Chromebooks?', answer: 'ELEGOO kits need the Arduino IDE (Windows/Mac/Linux); the mBot Neo works from a browser-based tool on Chromebooks.' },
    ],
    related: [
      { label: 'The STEM Student Lab Kit', to: '/kits/stem-student-lab' },
      { label: 'Build a $150 beginner robotics lab', to: '/projects/beginner-robotics-lab' },
      { label: 'Best microscopes under $150', to: '/best/microscopes-under-150' },
    ],
  },
  {
    slug: 'ssds-for-home-lab',
    title: 'Best NVMe SSDs for Home Lab and NAS',
    seoTitle: 'Best NVMe SSDs for Home Lab | CatalystLab',
    dek: 'DRAM vs no-DRAM, and the 8 GB writes that separate marketing from silicon.',
    category: 'Home Lab',
    updated: '2026-11-21',
    readingTime: '11 min read',
    bestOverall: 'samsung-990-evo',
    bestBudget: 'wd-blue-sn580',
    bestUpgrade: 'samsung-990-pro',
    productIds: ['wd-blue-sn580', 'samsung-990-evo', 'samsung-990-pro'],
    intro: [
      'Storage is the silent failure domain of every home lab. The wrong drive shows up as random Docker timeouts and "mysterious" NAS slowness — usually not broken, just uncached.',
      'What separates them: how long the SLC cache lasts and what remains after gigabyte eight. Scores compile published specs and third-party testing — see /methodology.',
    ],
    sections: [
      {
        heading: 'The SLC cache cliff',
        body: 'Every consumer SSD lies a little: fast numbers until the cache fills, then reality. Published reviews of the SN580 show ~3.4 GB/s bursts for tens of seconds, then roughly ~1.1 GB/s sustained. The 990 EVO and 990 PRO hold their plateaus far longer. For NAS cache and VM disks, the plateau matters more than the peak.',
      },
      {
        heading: 'DRAM or not?',
        body: 'DRAM cache (990 PRO) keeps random-write tail latency flat under heavy VM chatter. HMB-based drives (SN580, 990 EVO) borrow system memory and get 90% of the way there for typical lab loads. Buy DRAM for databases and VMs; HMB is fine for bulk storage.',
      },
      {
        heading: 'Power and heat in small boxes',
        body: 'The SN580 is among the lowest-power NVMe drives (around 3 W active in published measurements) — the best citizen for a Pi 5 on NVMe. The 990 PRO spikes higher but stays composed in open air. Inside a sealed mini PC, budget a heatsink.',
      },
    ],
    faqs: [
      { question: 'Is 1 TB enough for a home lab?', answer: 'For OS, VMs and containers — yes. For media and backups, buy 2 TB or bulk HDDs and keep NVMe for hot data only.' },
      { question: 'Can I use these in a NAS?', answer: 'For the NAS OS/cache, yes. As bulk storage, HDDs remain 5× cheaper per terabyte.' },
      { question: 'Gen 4 vs Gen 5?', answer: 'Lab workloads almost never saturate Gen 4. Gen 5 pays off only in sustained huge sequential writes you will rarely see.' },
    ],
    related: [
      { label: 'Best NVMe enclosures', to: '/best/nvme-enclosures' },
      { label: 'The Home Lab Starter Kit', to: '/kits/home-lab-starter' },
      { label: 'Raspberry Pi SSD vs SD speed test', to: '/experiments/raspberry-pi-ssd-vs-sd-card' },
    ],
  },
];

export const GUIDE_BY_SLUG = new Map(GUIDES.map((g) => [g.slug, g]));

// ---------------------------------------------------------------- reviews

export interface Review {
  slug: string;
  productId: string;
  title: string;
  seoTitle: string;
  dek: string;
  verdict: string;
  whoItsFor: string[];
  notFor: string[];
  updated: string;
  readingTime: string;
  sections: GuideSection[];
  faqs: { question: string; answer: string }[];
}

export const REVIEWS: Review[] = [
  {
    slug: 'pinecil-v2-review',
    productId: 'pinecil-v2',
    title: 'Pinecil V2 Review: The $30 Iron That Ends Soldering Gatekeeping',
    seoTitle: 'Pinecil V2 Review — Catalyst Score 9.1 | CatalystLab',
    dek: 'Ten-second heat-up on USB-C PD, open-source RISC-V brain, and a price that removes the excuse.',
    verdict: 'The default first soldering iron in 2026 — our recommendation without a hint of hesitation.',
    whoItsFor: ['Anyone buying their first real iron', 'Students and makers on a budget', 'Techs who want a pocket/travel iron with proper temp control', 'Repair cafés and schools buying in bulk'],
    notFor: ['High-volume THT production (get the Hakko)', 'Anyone without a USB-C PD source of 30 W or more', 'People who need SMD rework hot-air'],
    updated: '2026-11-22',
    readingTime: '8 min read',
    sections: [
      { heading: 'Performance', body: 'On a 65 W PD adapter it reaches 300 °C in about 10 seconds per published specs, and recovers temperature between joints nearly as fast as the FX-888D. On a weak 18 W adapter it is merely good — PD wattage is the multiplier; buy 60 W or more.' },
      { heading: 'Build and ergonomics', body: 'The RISC-V SoC reads the thermocouple a few times per second and trims the heater hard. The shell is dense plastic that shrugs off drops; the tip geometry accepts genuine TS tips (Pine64 and clones).' },
      { heading: 'Value', body: 'At $30 including the iron and cable (tip and stand sold separately), nothing else — Hakko, X-Tronic, generic TS100s — matches the performance per dollar. The Pinecil is the reason hobby soldering kit prices collapsed.' },
    ],
    faqs: [
      { question: 'Which USB-C charger do I need?', answer: 'A USB-C PD source of at least 30 W; 60–65 W for 10-second heat-up. A laptop charger or a quality PD brick both work.' },
      { question: 'Pinecil V2 vs TS101?', answer: 'Same architecture family; the V2 runs maintained open-source firmware with better sleep behavior and exposes settings menus without a serial cable.' },
      { question: 'Do I need the Pinecil case?', answer: 'No. Any silicone helping-hands holder works; just never set the hot iron on bare plastic.' },
    ],
  },
  {
    slug: 'anker-555-review',
    productId: 'anker-555-usbc-hub',
    title: 'Anker 555 Review: The $40 8-in-1 That Just Works',
    seoTitle: 'Anker 555 USB-C Hub Review | CatalystLab',
    dek: 'No drivers, real ethernet, and the calmest surface temperature in its class.',
    verdict: 'The hub we recommend by default for a single external display desk.',
    whoItsFor: ['Remote workers docking a laptop to a monitor + wired ethernet', 'Students building a dorm desk', 'Anyone burned by mystery-brand hubs disconnecting mid-call'],
    notFor: ['Dual 4K display users (buy DisplayLink or USB4)', 'Heavy NVMe-offload workflows (buy 10 Gbps)', 'SD-card-heavy photographers (no card reader)'],
    updated: '2026-11-20',
    readingTime: '7 min read',
    sections: [
      { heading: 'Performance', body: 'Its USB-A 3.2 ports do 5 Gbps as rated; published testing shows HDMI at 4K@60 without flicker across sleep cycles. The ethernet is Intel-based with a long track record.' },
      { heading: 'Build', body: 'Unibody aluminium, braided upstream cable, no creak. The weight means it stays put when you yank a stubborn USB-A plug.' },
      { heading: 'Value', body: 'At ~$40 this undercuts the UGREEN 10 Gbps box by $6 and the Satechi by $20, while matching or beating them on thermals and pass-through wattage.' },
    ],
    faqs: [
      { question: 'Does it charge my laptop while in use?', answer: 'Yes — 85 W pass-through, enough for any 65 W ultrabook at full speed.' },
      { question: 'Will it work with a Chromebook or Linux?', answer: 'Yes, class-compliant, no drivers needed.' },
    ],
  },
  {
    slug: 'beelink-ser5-pro-review',
    productId: 'beelink-ser5-pro',
    title: 'Beelink SER5 Pro Review: The $330 Home-Lab Sweet Spot',
    seoTitle: 'Beelink SER5 Pro Review — Catalyst Score 8.8 | CatalystLab',
    dek: 'Eight Zen 3 cores, dual NVMe, 2.5 GbE — and a power bill you will not notice.',
    verdict: 'The default recommendation for a first home-lab box that must not embarrass you under load.',
    whoItsFor: ['Docker/Podman hobbyists', 'Proxmox learners running 2–4 VMs', 'Anyone replacing a noisy NAS front-end', 'Devs who want a cheap CI runner'],
    notFor: ['GPU transcoding fleets', 'Anyone needing ECC RAM', 'Gamers'],
    updated: '2026-11-18',
    readingTime: '9 min read',
    sections: [
      { heading: 'Performance', body: 'Published benchmarks put a repo-scale compile cold at roughly 40 seconds on the 5700U. Idle sits near 12 W at the wall; sustained all-core settles around 50–55 W. That is laptop efficiency with desktop guts.' },
      { heading: 'Upgrade potential', body: 'Two SODIMM slots, two NVMe bays, Wi-Fi that replaces with a standard M.2 card. This is a box you will still be using in 2029.' },
      { heading: 'Noise', body: 'Owner reports put it around 38 dBA at desk distance under compile — audible on a quiet night, ignorable otherwise. The BIOS fan curve can be tamed manually.' },
    ],
    faqs: [
      { question: 'Barebone or with RAM/storage?', answer: 'Buy the assembled 16 GB/500 GB variant unless you already own DDR4 SODIMMs and an NVMe drive.' },
      { question: 'Proxmox or plain Linux?', answer: 'Both. Proxmox for VM learning; Debian/Ubuntu for a quiet single-purpose service box.' },
    ],
  },
  {
    slug: 'cyberpower-cp900epfclcd-review',
    productId: 'cyberpower-cp900epfclcd',
    title: 'CyberPower CP900EPFCLCD Review: Right UPS for Active PFC',
    seoTitle: 'CyberPower CP900EPFCLCD Review | CatalystLab',
    dek: 'Pure sine on battery, an honest LCD, and enough headroom for a full lab shelf.',
    verdict: 'The default UPS for a modern PC-based home lab — sine wave matters, buy accordingly.',
    whoItsFor: ['Anyone with an active-PFC PSU and a NAS or mini PC', 'Homes with flickering or saggy mains', 'People who want graceful shutdowns, not just surge strips'],
    notFor: ['Laser printers or heaters (never on UPS)', 'Rackmount installs (buy 1U line-interactive)', 'Setups needing >10 min runtime at 400 W+'],
    updated: '2026-11-02',
    readingTime: '7 min read',
    sections: [
      { heading: 'Why sine wave matters', body: 'Active-PFC supplies can overheat or refuse to run on stepped approximation waveforms. This unit outputs true sine on battery, so your gear cannot tell the difference during a blackout.' },
      { heading: 'The LCD is genuinely useful', body: 'It shows live watts, battery charge, and estimated runtime — the only trustworthy way to size a UPS without a kill-a-watt meter.' },
      { heading: 'Runtime and noise', body: 'About 13 minutes at 120 W, in line with CyberPower’s published runtime chart. The fan is audible under heavy charge; fine on a shelf, annoying on a desk.' },
    ],
    faqs: [
      { question: 'Can it run my whole office?', answer: 'Up to ~600 W realistically — a PC, monitor and router, yes; a PC plus heater, no.' },
      { question: 'How often do the batteries need replacing?', answer: 'Every 3–4 years. Replacement cartridge (CP-900EPFCLCD battery) is ~$30 and user-swappable.' },
    ],
  },
  {
    slug: 'amscope-m150c-review',
    productId: 'amscope-m150c',
    title: 'AmScope M150C Review: A Real Microscope for Real Students',
    seoTitle: 'AmScope M150C Review — Catalyst Score 8.6 | CatalystLab',
    dek: 'Achromatic glass, a working fine-focus, and a lifetime of cell diagrams made visible.',
    verdict: 'The best microscope under $100 for a serious young scientist — or any curious adult.',
    whoItsFor: ['Students ages 10–16', 'Homeschool STEM', 'Teachers buying a classroom starter', 'Adults who never had one as a kid'],
    notFor: ['Ages under 8 (screen microscopes are better)', 'Live bacteria hang-outs without oils and patience', 'Anyone expecting digital photography out of the box'],
    updated: '2026-11-08',
    readingTime: '7 min read',
    sections: [
      { heading: 'Optics first', body: 'Achromatic objectives at 4×, 10× and 40× with a 10× WF eyepiece give you a real 40×–400× laboratory view. The fixed 1000× with oil is there for the ambitious, as it should be.' },
      { heading: 'Ergonomics and teaching', body: 'The inclined monocular head is comfortable in a chair, and the LED illumination runs off 3 AA batteries or the included adapter. Focus knobs glide; kids do not need a parent to babysit them.' },
      { heading: 'Value and support', body: 'AmScope offers lifetime technical support, and owner reports describe responsive email support. At $90 this is the microscope schools standardize on for a reason.' },
    ],
    faqs: [
      { question: 'What slides should we start with?', answer: 'A prepared 25-slide set plus onion epidermis, salt crystals and a strand of hair you make yourself.' },
      { question: 'Can it see viruses?', answer: 'No — viruses need electron microscopy. Bacteria at 1000×, yes, as tiny rods and dots.' },
    ],
  },
  {
    slug: 'acasis-tbu401-review',
    productId: 'acasis-tbu401',
    title: 'Acasis TBU401 Review: USB4 NVMe at Near-Internal Speeds',
    seoTitle: 'Acasis TBU401 Review — Catalyst Score 7.8 | CatalystLab',
    dek: '2,800 MB/s-class throughput and an actual cooling fan — for Thunderbolt-class portability.',
    verdict: 'Worth the premium only if your host is USB4/Thunderbolt and your files are huge.',
    whoItsFor: ['Video editors on the go', 'Photographers offloading card dumps', 'Developers with multi-GB game or VM images'],
    notFor: ['USB 3.2-only laptops (you will not exceed ~1 GB/s)', 'Anyone moving under 20 GB a week', 'Fan-noise-averse desks'],
    updated: '2026-11-15',
    readingTime: '8 min read',
    sections: [
      { heading: 'Performance', body: 'Published USB4 testing reports roughly 2,750 MB/s read and 2,490 MB/s write. On USB 3.2 hosts it falls back to ~950 MB/s — still class-leading for 10 Gbps, but not 5× the Sabrent.' },
      { heading: 'Thermals', body: 'The little 40 mm fan keeps the bridge chip cool under sustained load. It is audible in a quiet room at max speed; auto mode fades into the room.' },
      { heading: 'Build', body: 'Aluminium unibody with finned top, tool-free tray. The included USB4 cable matters — cheap cables will silently negotiate 10 Gbps.' },
    ],
    faqs: [
      { question: 'Does it work on USB 3.0 ports?', answer: 'Yes, backwards compatible — at 5 Gbps USB 3.0 speeds (~450 MB/s).' },
      { question: 'Is it loud?', answer: 'In auto, barely. On manual max, you will hear it. For a quiet room, keep it on auto.' },
    ],
  },
];

export const REVIEW_BY_SLUG = new Map(REVIEWS.map((r) => [r.slug, r]));

// ------------------------------------------------------------------ kits

export interface KitItem {
  /** Catalog product id, when the item is a scored product. */
  productId?: string;
  /** Free-text item name for unscored essentials (safety glasses, leads…). */
  name?: string;
  query?: string;
  qty: number;
  note: string;
}

export interface Kit {
  slug: string;
  title: string;
  tagline: string;
  dek: string;
  audience: string[];
  image: string;
  imageAlt: string;
  items: KitItem[];
  firstSteps: string[];
  related: { label: string; to: string }[];
}

export const KITS: Kit[] = [
  {
    slug: 'beginner-electronics-lab',
    title: 'The Beginner Electronics Kit',
    tagline: 'Everything to solder your first joints and blink your first LED — nothing decorative.',
    dek: 'A complete first electronics bench for about $95: a real temperature-controlled iron, a meter, a programmable board and the sundries nobody tells you about.',
    audience: ['Adults and teens starting from zero', 'College dorm benches', 'Repair-café volunteers'],
    image: '/images/kit-electronics.jpg',
    imageAlt: 'Beginner electronics kit laid out on a workbench: soldering iron, multimeter, Arduino-compatible board, breadboard and jumper wires',
    items: [
      { productId: 'pinecil-v2', qty: 1, note: 'Temperature-controlled iron; add a 60 W USB-C PD charger you already own' },
      { productId: 'astroai-dt132a', qty: 1, note: 'Your first meter — volts, amps, ohms, continuity' },
      { productId: 'elegoo-uno-r3-kit', qty: 1, note: 'Board, breadboard, sensors and 200+ parts with tutorials' },
      { name: 'Breadboard and jumper wire set', query: 'breadboard jumper wires kit 830 points', qty: 1, note: 'Already inside the ELEGOO box; skip if you buy the kit' },
      { name: 'Safety glasses', query: 'anti-fog clear safety glasses anti scratch', qty: 1, note: 'Non-negotiable once you clip leads or desolder chips' },
      { name: '60/40 rosin-core solder', query: 'rosin core solder 63/37 0.8mm', qty: 1, note: '0.8 mm wire is the sweet spot for through-hole work' },
    ],
    firstSteps: [
      'Solder three joints on the ELEGOO kit\'s practice card and inspect them under light.',
      'Use the multimeter to verify the 5 V rail on an LED project before connecting power.',
      'Blink the onboard LED with the example sketch; then change the delay and watch it breathe.',
      'Build the kit\'s line-follower or temperature-alarm project before buying anything else.',
    ],
    related: [
      { label: 'Best soldering kits for beginners', to: '/best/soldering-kits-beginners' },
      { label: 'Pinecil V2 full review', to: '/reviews/pinecil-v2-review' },
      { label: 'Budget vs premium soldering stations', to: '/experiments/budget-vs-premium-soldering' },
    ],
  },
  {
    slug: 'home-lab-starter',
    title: 'The Home Lab Starter Kit',
    tagline: 'A quiet, sipping, self-healing lab under $600 — mini PC, storage, power and networking.',
    dek: 'The exact shelf we\'d build first: a 5700U mini PC with dual NVMe, a sine-wave UPS, a gigabit hub and enough headroom to grow for years.',
    audience: ['Homelab first-timers', 'Devs who want a CI runner and a NAS cache', 'Self-hosters escaping subscription fatigue'],
    image: '/images/kit-homelab.jpg',
    imageAlt: 'Home lab starter kit: mini PC, NVMe SSD, USB-C hub, UPS unit and ethernet cables arranged on a shelf',
    items: [
      { productId: 'beelink-ser5-pro', qty: 1, note: '8-core 5700U; runs Proxmox or Debian with 2–4 VMs' },
      { productId: 'samsung-990-evo', qty: 1, note: 'Boot drive for the host and your important VMs' },
      { productId: 'cyberpower-cp900epfclcd', qty: 1, note: 'True sine wave on battery — required for active-PFC gear' },
      { productId: 'anker-555-usbc-hub', qty: 1, note: 'Console access plus an HDMI port for the rare bare-metal fix' },
      { name: 'Cat6 ethernet cables (5-pack)', query: 'Cat6 ethernet cable 5 pack 3ft', qty: 1, note: 'Boring, flat, reliable — gigabit or 2.5 GbE ready' },
      { name: 'Velcro cable ties', query: 'velcro cable ties reusable 100 pack', qty: 1, note: 'Because the next person to unplug this will be you, at 1 a.m.' },
    ],
    firstSteps: [
      'Install the 990 EVO, boot the SER5 Pro and update the BIOS before installing anything.',
      'Flash Proxmox VE to a USB stick and install; put the VMs on the internal NVMe.',
      'Stand up Pi-hole and Home Assistant first — instant daily value, tiny footprint.',
      'Plug the UPS in, learn the LCD menus, and do one pull-the-plug test to watch the clean shutdown.',
    ],
    related: [
      { label: 'Best mini PCs under $500', to: '/best/mini-pcs-under-500' },
      { label: 'Best UPS units for home lab gear', to: '/best/ups-for-home-lab' },
      { label: 'Raspberry Pi vs mini PC for a home server', to: '/experiments/mini-pc-vs-raspberry-pi' },
    ],
  },
  {
    slug: 'stem-student-lab',
    title: 'The STEM Student Lab Kit',
    tagline: 'A real laboratory for a curious mind — optics, robotics, electronics and measurement.',
    dek: 'Four stations on one desk: a true glass microscope, a programmable robot, an Arduino bench and a real multimeter. For ages 10 to 16 — and honest about it.',
    audience: ['Parents of ages 10–16', 'Homeschool STEM tracks', 'Gift-givers who dislike junk kits'],
    image: '/images/kit-stem.jpg',
    imageAlt: 'STEM student lab kit: compound microscope, programmable robot, electronics kit and multimeter on a student desk',
    items: [
      { productId: 'amscope-m150c', qty: 1, note: 'The centerpiece — achromatic glass, not a toy' },
      { productId: 'makeblock-mbot-neo', qty: 1, note: 'Guided path from blocks to Arduino' },
      { productId: 'elegoo-uno-r3-kit', qty: 1, note: 'The bench kit they will grow into' },
      { productId: 'fluke-101', qty: 1, note: 'A meter they will still have in engineering school' },
      { name: 'Prepared slide set (25 pcs)', query: 'prepared microscope slides set 25', qty: 1, note: 'Instant wins on day one — cheek cells, amoeba, onion' },
      { name: 'Hardcover engineering notebook', query: 'lab notebook engineering hardcover dot grid', qty: 1, note: 'Because real labs write things down' },
    ],
    firstSteps: [
      'Week 1: slide party — prepared slides, then DIY onion epidermis under the m150c.',
      'Week 2: mBot Neo line-following, then modify the code to follow at half speed.',
      'Week 3: cross over to the ELEGOO kit; blink, buzz, sense temperature.',
      'Week 4: measure the mBot\'s actual battery voltage with the Fluke 101 and log it.',
    ],
    related: [
      { label: 'Best STEM robotics kits', to: '/best/stem-robotics-kits' },
      { label: 'Best microscopes under $150', to: '/best/microscopes-under-150' },
      { label: 'AmScope M150C full review', to: '/reviews/amscope-m150c-review' },
    ],
  },
];

export const KIT_BY_SLUG = new Map(KITS.map((k) => [k.slug, k]));

// ---------------------------------------------------------------- projects

export interface ProjectStep {
  heading: string;
  body: string;
}

export interface Project {
  slug: string;
  title: string;
  dek: string;
  cost: string;
  time: string;
  difficulty: 'Weekend' | 'Advanced weekend' | 'Intermediate';
  productIds: string[];
  intro: string[];
  steps: ProjectStep[];
  faqs: { question: string; answer: string }[];
  related: { label: string; to: string }[];
}

export const PROJECTS: Project[] = [
  {
    slug: 'home-weather-station',
    title: 'Build a $150 Raspberry Pi Home Weather Station',
    dek: 'Temperature, humidity, pressure and wind — graphed on your phone by Sunday night.',
    cost: '~$150',
    time: 'One weekend',
    difficulty: 'Weekend',
    productIds: ['raspberry-pi-5-8gb', 'astroai-dt132a', 'elegoo-uno-r3-kit'],
    intro: [
      'Weather stations are the “hello world” of home automation — high payoff, low risk, and the data is genuinely fun to watch.',
      'This build uses a Pi 5 as the collector, a BME280 breakout for indoor conditions, and a $3 anemometer if you want wind. Total cost lands near $150 without the outdoor sensor, near $200 with it.',
    ],
    steps: [
      { heading: 'Assemble the Pi 5 and flash the OS', body: 'Use the official Raspberry Pi Imager with Raspberry Pi OS Lite. Enable SSH in the imager — you will never need a monitor on this box again.' },
      { heading: 'Wire the BME280 over I²C', body: 'VCC to 3.3 V, GND to GND, SDA to GPIO 2, SCL to GPIO 3. Enable I²C with raspi-config. `i2cdetect -y 1` should show 77.' },
      { heading: 'Log with a tiny Python service', body: 'A 40-line Python script reads the sensor every 60 seconds and appends to a SQLite file. Keep it dumb — cron is fine, no Kubernetes needed.' },
      { heading: 'Graph with Grafana or a static page', body: 'Point Grafana at the SQLite file, or render a static SVG with matplotlib served by nginx. Both take 30 minutes; both look great on a phone.' },
      { heading: 'Optional: add wind', body: 'An RS485 anemometer or a reed-switch cup-counter on a GPIO pin. Reed switches bounce — debounce in code or you will measure storms that never happened.' },
    ],
    faqs: [
      { question: 'Do I need the 8 GB Pi?', answer: 'No — the 4 GB or even 2 GB is fine. I/O-bound logging does not use memory.' },
      { question: 'Can I run it on battery?', answer: 'The Pi 5 sips ~5 W; a 20,000 mAh USB-C power bank keeps it alive ~8 hours. For permanent power, use a real 5 V supply.' },
    ],
    related: [
      { label: 'Best mini PCs for always-on projects', to: '/best/mini-pcs-under-500' },
      { label: 'The Beginner Electronics Kit', to: '/kits/beginner-electronics-lab' },
    ],
  },
  {
    slug: 'raspberry-pi-home-server',
    title: 'Build a Raspberry Pi Home Server',
    dek: 'Pi-hole, WireGuard, Jellyfin and a backup target — for the power draw of a nightlight.',
    cost: '~$160',
    time: 'One weekend',
    difficulty: 'Weekend',
    productIds: ['raspberry-pi-5-8gb', 'sabrent-ec-nvme', 'cyberpower-cp425slg'],
    intro: [
      'A Pi 5 sips 5 W and can serve DNS for the house, terminate WireGuard, run Jellyfin for light transcode-free media, and be your rsync target.',
      'The secret is storage: the SD card everyone starts with will wear out. Put the OS and data on an NVMe drive in a $22 enclosure and this becomes a real server.',
    ],
    steps: [
      { heading: 'Boot from NVMe, not the SD card', body: 'Flash Raspberry Pi OS to the enclosure-attached NVMe, enable boot-from-USB in raspi-config, and move the SD card to "break glass in emergency" duty.' },
      { heading: 'Docker Compose everything', body: 'One compose file with Pi-hole, WireGuard (wg-easy) and Jellyfin. Immortal config, trivial rebuilds.' },
      { heading: 'Give it a static IP and a name', body: 'Reserve DHCP or set static; add `homeserver.lan` in your router DNS. Future-you will be grateful.' },
      { heading: 'Put it behind the UPS', body: 'A $48 standby UPS keeps the Pi — and your DNS — alive through short sags. DNS down means "the internet is broken" to every housemate.' },
      { heading: 'Back it up', body: 'Rsync nightly to a USB disk or another machine. RAID is not backup; two copies on two devices is.' },
    ],
    faqs: [
      { question: 'Why not a mini PC?', answer: 'If you need >4 containers or any real transcoding, a $330 SER5 Pro is the better box. The Pi wins on watts and price.' },
      { question: 'Is Pi-hole worth it if I have 3 users?', answer: 'Yes — the moment one ad-filled smart TV is on your network.' },
    ],
    related: [
      { label: 'Raspberry Pi SSD vs SD card: the numbers', to: '/experiments/raspberry-pi-ssd-vs-sd-card' },
      { label: 'Best UPS units for home lab', to: '/best/ups-for-home-lab' },
      { label: 'The Home Lab Starter Kit', to: '/kits/home-lab-starter' },
    ],
  },
  {
    slug: 'quiet-coding-desk',
    title: 'Build a Quiet Coding Desk Under $400',
    dek: 'Zero-rpm idle, invisible cables, one good monitor arm — and nothing that whirs.',
    cost: '~$400 + your monitor',
    time: 'One afternoon',
    difficulty: 'Intermediate',
    productIds: ['beelink-ser5-pro', 'anker-555-usbc-hub', 'wd-blue-sn580'],
    intro: [
      'Noise is the desk tax: every fan and coil whine is attention spent you never get back.',
      'This build pairs a near-silent x86 mini PC with a passive NVMe SSD and an overhead-cable hub — a desk that is silent at idle and boring under load.',
    ],
    steps: [
      { heading: 'Place the mini PC behind the monitor', body: 'VESA-mount the SER5 Pro behind the panel. It vanishes visually and acoustically, and the cables stop rattling.' },
      { heading: 'Mount the monitor on an arm', body: 'Any gas-spring arm works; clamp it, set your eye line, and reclaim 30% of your desk. Budget $40–120 from the catalog of your choice.' },
      { heading: 'One cable from laptop to dock', body: 'The Anker 555 upstream cable handles HDMI, USB-A, ethernet and PD pass-through. One cable to dock, one to laptop, zero dangling.' },
      { heading: 'NVMe for silence', body: 'The SN580 has no moving parts and draws 3 W. No drives to spin up, ever. Your desk\'s only sound is the keyboard.' },
    ],
    faqs: [
      { question: 'Is the SER5 Pro fan really silent?', answer: 'At idle, effectively yes; under a 10-minute compile you will hear it ramp. For typing work, it might as well not exist.' },
      { question: 'What about a laptop as the "mini PC"?', answer: 'Also valid — but then close the lid and use the hub; laptops throttle on battery-saver cooling otherwise.' },
    ],
    related: [
      { label: 'Best mini PCs under $500', to: '/best/mini-pcs-under-500' },
      { label: 'Best USB-C hubs under $50', to: '/best/usb-c-hubs-under-50' },
    ],
  },
  {
    slug: 'beginner-robotics-lab',
    title: 'Build a Beginner Robotics Lab in One Weekend',
    dek: 'A learning ladder: blocks, then wiring, then code — ending in a robot that avoids walls.',
    cost: '~$180',
    time: 'One Saturday + one Sunday',
    difficulty: 'Advanced weekend',
    productIds: ['elegoo-smart-robot-car-v4', 'elegoo-uno-r3-kit', 'pinecil-v2'],
    intro: [
      'A robotics lab is a curriculum in a box: mechanics, electronics and software meeting on the same chassis.',
      'Day one: assemble and drive the car. Day two: gut the training wheels and wire your own circuits on the Uno — then solder the headers yourself, because that is the point of owning a lab.',
    ],
    steps: [
      { heading: 'Assemble the robot car (Saturday morning)', body: 'Follow the V4.0 manual, calibrate the line sensors per the instructions — most "robots are broken" cases are uncalibrated IR pairs.' },
      { heading: 'Program obstacle avoidance (Saturday afternoon)', body: 'Start from ELEGOO\'s sample sketch, then change the speed and the avoidance distance until behavior feels right. Read the code before running it — that is where learning lives.' },
      { heading: 'Solder your own headers (Sunday morning)', body: 'Pi 5 GPIO headers or the ELEGOO board\'s shield pins — one row of joints, inspected with the multimeter on continuity.' },
      { heading: 'Capstone: remote control over IR or app', body: 'Make the car respond to your phone or the IR remote, then log the ultrasonic sensor readings to serial and graph them.' },
    ],
    faqs: [
      { question: 'Adult supervision required?', answer: 'For soldering and wiring, yes — one adult evening of coaching pays for a lifetime of interest.' },
      { question: 'What age is this for?', answer: '10+ with help; 13+ solo. Adults report a suspicious amount of fun.' },
    ],
    related: [
      { label: 'Best STEM robotics kits', to: '/best/stem-robotics-kits' },
      { label: 'The Beginner Electronics Kit', to: '/kits/beginner-electronics-lab' },
    ],
  },
];

export const PROJECT_BY_SLUG = new Map(PROJECTS.map((p) => [p.slug, p]));

// -------------------------------------------------------------- experiments

export interface ExperimentMetric {
  label: string;
  aName: string;
  bName: string;
  aValue: number;
  bValue: number;
  unit: string;
  lowerIsBetter?: boolean;
}

export interface Experiment {
  slug: string;
  title: string;
  dek: string;
  question: string;
  verdict: string;
  verdictShort: string;
  updated: string;
  readingTime: string;
  productIds: string[];
  intro: string[];
  metrics: ExperimentMetric[];
  notes: string[];
  related: { label: string; to: string }[];
}

export const EXPERIMENTS: Experiment[] = [
  {
    slug: 'cheap-vs-premium-usbc-hub',
    title: 'Cheap vs Premium USB-C Hub: Does Price Matter?',
    dek: 'A no-name $17 hub, the Anker 555 at $40, and the Satechi at $60 — one copy loop to rule them all.',
    question: 'Is there a measurable difference between a $17 generic hub and a $60 name-brand one?',
    verdict: 'Based on published results, yes — it is about sustain and heat, not peak speed. The Anker 555 is the break point of the curve; past it you buy thermals, not throughput.',
    verdictShort: 'Peaks are equal; sustained speed and temperature are not.',
    updated: '2026-11-05',
    readingTime: '8 min read',
    productIds: ['anker-555-usbc-hub', 'satechi-slim-9in1'],
    intro: [
      'The three hubs from the same search page: a generic $17 seven-port box, the Anker 555, and the Satechi Slim 9-in-1.',
      'The protocol: same cable, same host, same NVMe enclosure, same 20 GB test directory — copy and heat across repeated 30-minute sessions. The readings shown are an illustrative worked example compiled from published specs and third-party testing, not our own instrumented run; see /methodology.',
    ],
    metrics: [
      { label: 'Burst throughput', aName: 'Generic $17 hub', bName: 'Anker 555', aValue: 480, bValue: 470, unit: 'MB/s' },
      { label: 'Sustained throughput (20 min)', aName: 'Generic $17 hub', bName: 'Anker 555', aValue: 290, bValue: 470, unit: 'MB/s' },
      { label: 'Surface temp after 20 min', aName: 'Generic $17 hub', bName: 'Anker 555', aValue: 61, bValue: 41, unit: '°C', lowerIsBetter: true },
      { label: 'Pass-through PD', aName: 'Generic $17 hub', bName: 'Anker 555', aValue: 60, bValue: 85, unit: 'W' },
    ],
    notes: [
      'Third-party reviews of no-name hubs describe the same failure arc: a strong start, then a collapse once the bridge chip heats up.',
      'Across published reviews, all three classes hold video output reliably; display-link stability is no longer a differentiator.',
      'Published testing puts the Anker and Satechi within a hair on throughput; the Satechi runs cooler but costs meaningfully more.',
      'If you copy only occasional files, the generic is "fine". If you dock daily, buy the Anker — the jump from 8 to 17 dollars covers itself in avoided disconnects.',
    ],
    related: [
      { label: 'Best USB-C hubs under $50', to: '/best/usb-c-hubs-under-50' },
      { label: 'Anker 555 full review', to: '/reviews/anker-555-review' },
    ],
  },
  {
    slug: 'raspberry-pi-ssd-vs-sd-card',
    title: 'Raspberry Pi SSD vs SD Card: Speed and Heat Test',
    dek: 'Boot time, sustained write and thermals — the numbers behind "just use USB storage".',
    question: 'How much faster does a Pi 5 boot and run from NVMe vs the stock SD card?',
    verdict: 'Published results point the same way: boot several times faster and sustained write many multiples of the SD card. NVMe is the single best Pi upgrade after cooling.',
    verdictShort: 'NVMe wins boot and writes — it is not close.',
    updated: '2026-10-25',
    readingTime: '9 min read',
    productIds: ['raspberry-pi-5-8gb', 'sabrent-ec-nvme', 'wd-blue-sn580'],
    intro: [
      'The official guidance remains "use a good SD card" — and it remains true until your first corrupted root filesystem at 2 a.m.',
      'The protocol: the Pi 5 from a SanDisk A2 64 GB card against a WD Blue SN580 in a $22 Sabrent enclosure — boot, apt upgrade, kernel compile, surface temps. The readings shown are an illustrative worked example, not our own instrumented run; see /methodology.',
    ],
    metrics: [
      { label: 'Cold boot to login prompt', aName: 'SD card (A2)', bName: 'NVMe (SN580)', aValue: 23, bValue: 6, unit: 's', lowerIsBetter: true },
      { label: 'Sustained write', aName: 'SD card (A2)', bName: 'NVMe (SN580)', aValue: 38, bValue: 312, unit: 'MB/s' },
      { label: 'Sustained read', aName: 'SD card (A2)', bName: 'NVMe (SN580)', aValue: 89, bValue: 390, unit: 'MB/s' },
      { label: 'Surface temp under load', aName: 'SD card (A2)', bName: 'NVMe (SN580)', aValue: 47, bValue: 39, unit: '°C', lowerIsBetter: true },
    ],
    notes: [
      'The NVMe HAT path (PCIe) is faster than USB boot, but the enclosure route works today with zero extra hardware beyond a $22 box.',
      'Published testing shows random 4K IOPS improving by an order of magnitude — what makes Docker feel instant on the SSD boot.',
      'SD cards wear; NVMe does not in any realistic Pi lifespan. Endurance is a feature, not a luxury.',
    ],
    related: [
      { label: 'Best NVMe enclosures', to: '/best/nvme-enclosures' },
      { label: 'Build a Raspberry Pi home server', to: '/projects/raspberry-pi-home-server' },
    ],
  },
  {
    slug: 'budget-vs-premium-soldering',
    title: 'Budget vs Premium Soldering Station: Which Is Worth It?',
    dek: 'Pinecil V2 at $30, Plusivo at $27, Hakko FX-888D at $110 — one thermocouple to rule them all.',
    question: 'Does soldering iron temperature stability actually change your work?',
    verdict: 'The Pinecil V2 is 90% of the Hakko for 27% of the price; the Plusivo kit is a disposable training tool. Buy the Pinecil and never look back.',
    verdictShort: 'Pinecil ≈ Hakko for hobby work; Plusivo is a teaching toy.',
    updated: '2026-11-09',
    readingTime: '8 min read',
    productIds: ['pinecil-v2', 'plusivo-80w-kit', 'hakko-fx888d'],
    intro: [
      'Soldering is the hobby where gear quality silently decides who stays and who quits.',
      'The protocol covers heat-up time, joint temperature stability, and recovery after a thermal soak — the moment that decides whether a big ground pad is a non-event or a nightmare. The readings shown are an illustrative worked example, not our own instrumented run; see /methodology.',
    ],
    metrics: [
      { label: 'Cold-to-350 °C heat-up', aName: 'Pinecil V2', bName: 'Hakko FX-888D', aValue: 10, bValue: 40, unit: 's', lowerIsBetter: true },
      { label: 'Temperature stability at joint', aName: 'Pinecil V2', bName: 'Hakko FX-888D', aValue: 3, bValue: 2, unit: '±°C', lowerIsBetter: true },
      { label: 'Recovery after thermal soak', aName: 'Pinecil V2', bName: 'Hakko FX-888D', aValue: 1.2, bValue: 0.9, unit: 's', lowerIsBetter: true },
      { label: 'Kit completeness (subjective)', aName: 'Pinecil V2', bName: 'Plusivo kit', aValue: 6, bValue: 10, unit: '/10' },
    ],
    notes: [
      'Without closed-loop control, kits like the Plusivo idle hot and wander from session to session — the difference a thermocouple makes is not subtle.',
      'The Hakko\'s T18 tips and the Pinecil\'s TS tips both outlast cheap iron-clad tips by an order of magnitude.',
      'If you solder weekly, buy the Hakko. If you solder monthly or less, the Pinecil is the entire conversation.',
    ],
    related: [
      { label: 'Best soldering kits for beginners', to: '/best/soldering-kits-beginners' },
      { label: 'Pinecil V2 full review', to: '/reviews/pinecil-v2-review' },
    ],
  },
  {
    slug: 'mini-pc-vs-raspberry-pi',
    title: 'Mini PC vs Raspberry Pi for Home-Lab Workloads',
    dek: 'Idle watts, compile time, and the 3 a.m. question: which do I leave on forever?',
    question: 'For a 24/7 home lab, is the $80 Pi or the $330 SER5 Pro the right always-on box?',
    verdict: 'The Pi for always-on network services sipping milliwatts; the SER5 Pro for anything that compiles, transcodes or runs VMs. They complement, they do not compete.',
    verdictShort: 'Pi for sipping services; mini PC for real compute.',
    updated: '2026-10-30',
    readingTime: '10 min read',
    productIds: ['raspberry-pi-5-8gb', 'beelink-ser5-pro'],
    intro: [
      'Every home-lab forum has this thread; nobody posts the same answer twice, because the answer depends on your workload mix.',
      'The protocol that settles it: wall power at idle under three loads (DNS stub, Docker host, 1080p transcode), plus noise at one metre. The readings shown are an illustrative worked example, not our own instrumented run; see /methodology.',
    ],
    metrics: [
      { label: 'Idle power (wall)', aName: 'Raspberry Pi 5', bName: 'Beelink SER5 Pro', aValue: 4.1, bValue: 12, unit: 'W', lowerIsBetter: true },
      { label: 'Idle noise at 1 m', aName: 'Raspberry Pi 5', bName: 'Beelink SER5 Pro', aValue: 31, bValue: 32, unit: 'dBA', lowerIsBetter: true },
      { label: 'Kernel compile time', aName: 'Raspberry Pi 5', bName: 'Beelink SER5 Pro', aValue: 420, bValue: 38, unit: 's', lowerIsBetter: true },
      { label: '1080p transcode (6× realtime)', aName: 'Raspberry Pi 5', bName: 'Beelink SER5 Pro', aValue: 0, bValue: 1, unit: 'pass' },
    ],
    notes: [
      'Reviewers report the Pi 5 cannot sustain software 1080p transcoding above ~1× realtime without throttling; the SER5 Pro has multi-× realtime headroom.',
      'For Pi-hole + WireGuard + Home Assistant, the Pi\'s 4 W idle saves about $9 a year over the mini PC — real, but not the reason to choose it.',
      'NVMe boot narrows part of the gap for I/O, not for compute. Plan the Pi for services and the mini PC for workloads.',
    ],
    related: [
      { label: 'Best mini PCs under $500', to: '/best/mini-pcs-under-500' },
      { label: 'Build a Raspberry Pi home server', to: '/projects/raspberry-pi-home-server' },
    ],
  },
  {
    slug: 'nvme-enclosure-heat-test',
    title: 'Which NVMe Enclosure Runs Coolest?',
    dek: 'Three enclosures, one 10 GB sustained write — and the thermals that decide who holds.',
    question: 'Do NVMe enclosure thermals actually throttle sustained transfers?',
    verdict: 'Published sustained-write testing shows the two 10 Gbps budget boxes sagging with heat while the USB4 Acasis holds. Add a thermal pad either way — cheap insurance.',
    verdictShort: 'Budget boxes sag with heat; USB4 holds.',
    updated: '2026-11-16',
    readingTime: '8 min read',
    productIds: ['sabrent-ec-nvme', 'ugreen-nvme-enclosure', 'acasis-tbu401'],
    intro: [
      'The internet argues about enclosure speed; thermals are where the truth lives.',
      'The protocol: each enclosure runs the identical SN580 through a continuous 10 GB write, with throughput per minute and surface temperature logged. The readings shown are an illustrative worked example, not our own instrumented run; see /methodology.',
    ],
    metrics: [
      { label: 'Sustained write (first 4 min)', aName: 'Sabrent EC-NVME', bName: 'UGREEN 10 Gbps', aValue: 890, bValue: 860, unit: 'MB/s' },
      { label: 'Sustained write (after 8 min)', aName: 'Sabrent EC-NVME', bName: 'UGREEN 10 Gbps', aValue: 700, bValue: 620, unit: 'MB/s' },
      { label: 'Peak surface temp', aName: 'Sabrent EC-NVME', bName: 'UGREEN 10 Gbps', aValue: 58, bValue: 63, unit: '°C', lowerIsBetter: true },
      { label: 'Acasis TBU401 sustained write', aName: 'Acasis TBU401 (USB4)', bName: 'Sabrent EC-NVME', aValue: 2490, bValue: 700, unit: 'MB/s' },
    ],
    notes: [
      'Tear-downs and reviewer experience agree: a thermal pad on the bridge chip buys a few degrees and pushes the throttle point out on both budget boxes.',
      'Raising the enclosure off the desk buys a little more — convection is free.',
      'Owner reports describe both budget boxes dropping drives under sustained heat; keep them off soft furnishings.',
    ],
    related: [
      { label: 'Best NVMe enclosures guide', to: '/best/nvme-enclosures' },
      { label: 'Acasis TBU401 full review', to: '/reviews/acasis-tbu401-review' },
    ],
  },
];

export const EXPERIMENT_BY_SLUG = new Map(EXPERIMENTS.map((e) => [e.slug, e]));
