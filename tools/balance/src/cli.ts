// Balance tool: plays bot matches and prints aggregate statistics as JSON.
// Usage: pnpm balance -- --matches <n> --seed <s> --seats <k>
import { runBotMatch } from '@big-tavern/ai';
import type { MatchSummary } from '@big-tavern/ai';
import { testContent } from '@big-tavern/content/testing';

const USAGE = 'usage: pnpm balance -- --matches <n >= 1> --seed <integer> --seats <2..8>';
const TOP_WINNER_UNITS = 10;

type Args = { matches: number; seed: number; seats: number };

export type BalanceReport = {
  matches: number;
  avgRounds: number;
  medianGameMinutes: number;
  traits: Record<string, { boards: number; top4Rate: number }>;
  topWinnerUnits: [string, number][];
};

function parseArgs(argv: string[]): Args | null {
  const values: Partial<Record<keyof Args, number>> = {};
  const rest = argv.filter((a) => a !== '--');
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i];
    const raw = rest[i + 1];
    if (flag === undefined || raw === undefined || !/^-?\d+$/.test(raw)) return null;
    const key = flag === '--matches' ? 'matches' : flag === '--seed' ? 'seed' : flag === '--seats' ? 'seats' : null;
    if (key === null || key in values) return null;
    const n = Number(raw);
    if (!Number.isSafeInteger(n)) return null;
    values[key] = n;
  }
  const { matches, seed, seats } = values;
  if (matches === undefined || seed === undefined || seats === undefined) return null;
  if (matches < 1 || seats < 2 || seats > 8) return null;
  return { matches, seed, seats };
}

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const hi = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? hi : ((sorted[mid - 1] ?? 0) + hi) / 2;
}

export function summarize(summaries: MatchSummary[]): BalanceReport {
  const traitStats = new Map<string, { boards: number; top4: number }>();
  const winners = new Map<string, number>();
  for (const m of summaries) {
    m.finalTraits.forEach((traits, seat) => {
      const placement = m.placements[seat] ?? Number.POSITIVE_INFINITY;
      for (const t of Object.keys(traits)) {
        const e = traitStats.get(t) ?? { boards: 0, top4: 0 };
        e.boards += 1;
        if (placement <= 4) e.top4 += 1;
        traitStats.set(t, e);
      }
    });
    for (const u of m.winnerUnits) winners.set(u, (winners.get(u) ?? 0) + 1);
  }
  const traits: BalanceReport['traits'] = {};
  for (const t of [...traitStats.keys()].sort()) {
    const e = traitStats.get(t);
    if (e !== undefined) traits[t] = { boards: e.boards, top4Rate: Math.round((e.top4 / e.boards) * 1000) / 1000 };
  }
  const topWinnerUnits = [...winners.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, TOP_WINNER_UNITS);
  return {
    matches: summaries.length,
    avgRounds: Math.round((summaries.reduce((a, m) => a + m.rounds, 0) / summaries.length) * 100) / 100,
    medianGameMinutes: Math.round((median(summaries.map((m) => m.gameClockSeconds)) / 60) * 10) / 10,
    traits,
    topWinnerUnits,
  };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args === null) {
    console.error(USAGE);
    process.exit(1);
  }
  const db = testContent();
  const summaries: MatchSummary[] = [];
  for (let i = 0; i < args.matches; i++) summaries.push(runBotMatch({ seed: args.seed + i, seats: args.seats, db }));
  console.log(JSON.stringify(summarize(summaries), null, 2));
}

main();
