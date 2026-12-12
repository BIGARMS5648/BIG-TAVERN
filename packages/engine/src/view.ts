import { HIDDEN_CARD, HIDDEN_TRAP } from './db';
import type { CardRef, GameState, PlayerId } from './types';

export type PlayerView = GameState & { viewer: PlayerId };

/**
 * What player `p` may know. The rng is zeroed, the opponent's hand and traps and both decks lose
 * their card ids (entity ids and counts stay). Decks are listed sorted by entity id: ids are
 * assigned in decklist order before the shuffle, so the array order would reveal the draw order.
 */
export function viewFor(s: GameState, p: PlayerId): PlayerView {
  const v = structuredClone(s) as PlayerView;
  v.viewer = p;
  v.rng = 0;
  const hide = (c: CardRef): CardRef => ({ id: c.id, cardId: HIDDEN_CARD });
  for (const i of [0, 1] as const) {
    const pl = v.players[i];
    pl.deck = pl.deck.map(hide).sort((a, b) => a.id - b.id);
    if (i === p) continue;
    pl.hand = pl.hand.map(hide);
    pl.traps = pl.traps.map((t) => ({ id: t.id, cardId: HIDDEN_TRAP, setOnTurn: t.setOnTurn }));
  }
  return v;
}
