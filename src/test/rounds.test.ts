import { describe, it, expect } from 'vitest';
import { getDefaultRoundId, getDisplayRounds } from '@/lib/rounds';
import type { Matchup, Round } from '@/lib/types';

const game = (startTime: string, status: Matchup['status'] = 'upcoming') =>
  ({ startTime: new Date(startTime), status }) as Matchup;

const cfpRounds = (first: Matchup[], quarters: Matchup[]): Round[] => [
  { id: 'r1', key: 'first_round', name: 'First Round', order: 1, matchups: first },
  { id: 'qf', key: 'quarterfinals', name: 'Quarterfinals', order: 2, matchups: quarters },
  { id: 'sf', key: 'semifinals', name: 'Semifinals', order: 3, matchups: [] },
];

describe('CFP round tabs', () => {
  const now = new Date('2026-12-31T01:00:00Z');

  it('hides an empty First Round and opens on Quarterfinals', () => {
    const quarters = [game('2026-12-31T00:30:00Z', 'live'), game('2027-01-01T17:00:00Z')];
    const rounds = getDisplayRounds(cfpRounds([], quarters), 'cfp');
    expect(rounds.map(r => r.key)).toEqual(['quarterfinals', 'semifinals']);
    expect(getDefaultRoundId(rounds, now)).toBe('qf');
  });

  it('opens on Quarterfinals even before any games are linked', () => {
    expect(getDefaultRoundId(getDisplayRounds(cfpRounds([], []), 'cfp'), now)).toBe('qf');
  });

  it('keeps a First Round that has games', () => {
    const rounds = getDisplayRounds(cfpRounds([game('2026-12-19T17:00:00Z', 'final')], []), 'cfp');
    expect(rounds[0].key).toBe('first_round');
  });
});
