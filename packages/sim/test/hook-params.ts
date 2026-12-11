// Trait params the sim tests build their fixtures from. packages/content/test checks them against the real
// content (packages/content/src/traits.ts) so they cannot drift; this file imports nothing.
// Every trait has breakpoints [2, 4, 6].
export const FACTION_PARAMS: Record<string, Record<string, number[]>> = {
  gearworks: { partsPerBattle: [1, 2, 3], partStepBp: [800, 1000, 1200] },
  elderwood: { spirits: [2, 3, 5], spiritPowerBp: [10000, 13000, 17000] },
  frostfang: { stacksToFreeze: [5, 4, 3], freezeTicks: [20, 30, 40], shatterBp: [1000, 1500, 2000] },
  backalley: { diceBp: [15000, 25000, 40000], lootBp: [2000, 3500, 5000] },
};

export const JOB_PARAMS: Record<string, Record<string, number[]>> = {
  shieldbearer: { shield: [180, 320, 520], shieldTicks: [160, 160, 160] },
  duelist: { counterBp: [2000, 3500, 5000] },
  berserker: { maxAsBp: [4000, 7000, 10000], maxLifestealBp: [1000, 2000, 3000] },
  blademaster: { asPerAttackBp: [400, 700, 1000], maxStacks: [15, 15, 15] },
  marksman: { dmgPerHexBp: [600, 1000, 1500] },
  artillery: { splashBp: [3000, 5000, 7500] },
  sage: { apBonus: [20, 40, 70] },
  bard: { manaPerPulse: [4, 8, 12], pulseTicks: [60, 60, 60] },
  herbalist: {
    healPerPulse: [60, 120, 200],
    pulseTicks: [80, 80, 80],
    healReduceBp: [3300, 5000, 5000],
    healReduceTicks: [100, 100, 100],
  },
  commander: { adBonusBp: [1500, 2500, 4000] },
};
