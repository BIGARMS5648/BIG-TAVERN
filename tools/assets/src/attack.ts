// Shared by the manifest validation and the synth step: the synth attack defaults and which clip names may be attacks.

export const ATTACK_DEFAULTS = {
  dur: 0.7,
  windup: { t: 0.22, back: 0.08, pitchDeg: -6 },
  lunge: { t: 0.38, fwd: 0.3, pitchDeg: 10 },
} as const;

/** The clip names an attack can have: attack, attack2 .. attack9. */
export const ATTACK_NAME = /^attack[2-9]?$/;
