export type SeedXorVector = {
  parts: string[];
  phrase: string;
  fingerprint: string;
};

// 12 and 24 words: the examples in Coldcard's docs/seed-xor.md. It has none for 18, so that
// one and every fingerprint come from a separate Python implementation.
export const SEED_XOR_VECTORS: Record<12 | 18 | 24, SeedXorVector> = {
  12: {
    parts: [
      'romance wink lottery autumn shop bring dawn tongue range crater truth ability',
      'boat unfair shell violin tree robust open ride visual forest vintage approve',
      'lion misery divide hurry latin fluid camp advance illegal lab pyramid unhappy',
    ],
    phrase:
      'cannon opinion leader nephew found yard metal galaxy crouch between real trade',
    fingerprint: '60259e7d',
  },
  18: {
    parts: [
      'control nut seat rate cotton immense follow earn time creek stuff expose novel color snack ahead spread kiwi',
      'mixture happy match rich radio brain stove mention metal radar crowd help brief medal better similar derive scorpion',
      'pumpkin fade era cushion sign bundle relax pink canal improve filter essay over across fatigue leaf police hello',
    ],
    phrase:
      'arrive purse almost dial embark inside decorate hero exercise various remember isolate baby pizza mercy recall exist sting',
    fingerprint: 'cc04114e',
  },
  24: {
    parts: [
      'romance wink lottery autumn shop bring dawn tongue range crater truth ability miss spice fitness easy legal release recall obey exchange recycle dragon room',
      'lion misery divide hurry latin fluid camp advance illegal lab pyramid unaware eager fringe sick camera series noodle toy crowd jeans select depth lounge',
      'vault nominee cradle silk own frown throw leg cactus recall talent worry gadget surface shy planet purpose coffee drip few seven term squeeze educate',
    ],
    phrase:
      'silent toe meat possible chair blossom wait occur this worth option bag nurse find fish scene bench asthma bike wage world quit primary indoor',
    fingerprint: 'e335e9c4',
  },
};
