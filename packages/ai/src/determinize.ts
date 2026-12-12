import { HIDDEN_CARD, HIDDEN_TRAP, nextU32 } from '@big-tavern/engine';
import type { CardDb, CardRef, GameState, PlayerView } from '@big-tavern/engine';

/**
 * A runnable GameState built only from what the viewer may know. Hidden cards stay placeholders:
 * HIDDEN_CARD is a 0-cost spell with no abilities and HIDDEN_TRAP has no trigger, so neither ever acts.
 * The rng comes from `seed`, never from the game. The redaction is redone here (opponent hand and
 * traps, both decks with ids sorted, as `viewFor` does), so the result depends on nothing a view hides
 * even if the caller hands over a full state.
 */
export function determinize(view: PlayerView, db: CardDb, seed: number): GameState {
  db.card(HIDDEN_CARD); // throws if the db has no placeholders for the engine to run
  db.card(HIDDEN_TRAP);
  const { viewer, ...rest } = view;
  const s = structuredClone(rest) as GameState;
  s.rng = nextU32(seed >>> 0)[0];
  const hide = (c: CardRef): CardRef => ({ id: c.id, cardId: HIDDEN_CARD });
  for (const p of [0, 1] as const) {
    const pl = s.players[p];
    pl.deck = pl.deck.map(hide).sort((a, b) => a.id - b.id);
    if (p === viewer) continue;
    pl.hand = pl.hand.map(hide);
    pl.traps = pl.traps.map((t) => ({ id: t.id, cardId: HIDDEN_TRAP, setOnTurn: t.setOnTurn }));
  }
  return s;
}
