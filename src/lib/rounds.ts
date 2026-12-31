import type { Matchup, Round } from '@/lib/types';

/** Rounds to show as tabs. CFP pools that start at the quarterfinals have no First Round games. */
export function getDisplayRounds(rounds: Round[], competitionKey: string): Round[] {
  if (competitionKey !== 'cfp') return rounds;
  return rounds.filter(r => r.key !== 'first_round' || r.matchups.length > 0);
}

/** The round to open on: soonest upcoming game, else latest round with games, else the first tab. */
export function getDefaultRoundId(rounds: Round[], now: Date = new Date()): string {
  let soonest: { roundId: string; startTime: number } | null = null;
  for (const round of rounds) {
    for (const matchup of round.matchups as Matchup[]) {
      if (!matchup.startTime || matchup.status !== 'upcoming') continue;
      const startTime = new Date(matchup.startTime).getTime();
      if (startTime > now.getTime() && (!soonest || startTime < soonest.startTime)) {
        soonest = { roundId: round.id, startTime };
      }
    }
  }
  if (soonest) return soonest.roundId;

  const withMatchups = rounds.filter(r => r.matchups.length > 0);
  return (withMatchups[withMatchups.length - 1] ?? rounds[0])?.id ?? '';
}
