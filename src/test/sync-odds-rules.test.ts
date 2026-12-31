import { describe, it, expect } from 'vitest';
import {
  bothTeamsAlive,
  bothTeamsInRoster,
  detectCFPPlayoffRound,
  getLosingTeamCode,
  hasUnlockedUpcomingGame,
  isFinalEvent,
  isProtectedLine,
} from '../../supabase/functions/sync-odds/rules.ts';

describe('sync-odds rules', () => {
  it('syncs an event only when both teams are in the roster', () => {
    const roster = new Set(['MIAMI_HURRICANES', 'UTAH_UTES']);
    expect(bothTeamsInRoster(roster, 'UTAH_UTES', 'MIAMI_HURRICANES')).toBe(true);
    expect(bothTeamsInRoster(roster, 'UTAH_UTES', 'TEXAS_TECH_RED_RAIDERS')).toBe(false);
    expect(bothTeamsInRoster(roster, 'TEXAS_TECH_RED_RAIDERS', 'UTAH_UTES')).toBe(false);
  });

  it('requires both teams to be alive as well as rostered', () => {
    const roster = new Set(['GEORGIA_BULLDOGS', 'MIAMI_HURRICANES', 'UTAH_UTES']);
    const eliminated = new Set(['MIAMI_HURRICANES']);
    expect(bothTeamsAlive(roster, eliminated, 'GEORGIA_BULLDOGS', 'UTAH_UTES')).toBe(true);
    expect(bothTeamsAlive(roster, eliminated, 'GEORGIA_BULLDOGS', 'MIAMI_HURRICANES')).toBe(false);
    expect(bothTeamsAlive(roster, eliminated, 'GEORGIA_BULLDOGS', 'TEXAS_LONGHORNS')).toBe(false);
  });

  it('derives the loser from the winner or final scores', () => {
    expect(getLosingTeamCode({
      home_team: 'UTAH_UTES',
      away_team: 'MIAMI_HURRICANES',
      winner_team_code: 'MIAMI_HURRICANES',
      final_home_score: null,
      final_away_score: null,
    })).toBe('UTAH_UTES');
    expect(getLosingTeamCode({
      home_team: 'UTAH_UTES',
      away_team: 'MIAMI_HURRICANES',
      winner_team_code: null,
      final_home_score: 20,
      final_away_score: 27,
    })).toBe('UTAH_UTES');
    expect(getLosingTeamCode({
      home_team: 'UTAH_UTES',
      away_team: 'MIAMI_HURRICANES',
      winner_team_code: null,
      final_home_score: 20,
      final_away_score: 20,
    })).toBeNull();
  });

  it('skips the odds fetch when no pool has an unlocked upcoming game', () => {
    const roster = new Set(['GEORGIA_BULLDOGS', 'UTAH_UTES']);
    const pools = [{ selected_teams: ['GEORGIA_BULLDOGS'] }];
    const event = { home_team: 'GEORGIA_BULLDOGS', away_team: 'UTAH_UTES', lines: null };
    expect(hasUnlockedUpcomingGame(pools, [event], roster, new Set())).toBe(true);
    expect(hasUnlockedUpcomingGame(pools, [{ ...event, lines: { locked_at: '2026-12-31T00:30:00Z' } }], roster, new Set())).toBe(false);
    expect(hasUnlockedUpcomingGame([], [event], roster, new Set())).toBe(false);
    expect(hasUnlockedUpcomingGame(pools, [event], roster, new Set(['UTAH_UTES']))).toBe(false);
  });

  it('treats only final events as untouchable', () => {
    expect(isFinalEvent({ status: 'final' })).toBe(true);
    expect(isFinalEvent({ status: 'live' })).toBe(false);
    expect(isFinalEvent(null)).toBe(false);
  });

  it('never overwrites a manual or locked line', () => {
    expect(isProtectedLine({ source: 'manual', locked_at: null })).toBe(true);
    expect(isProtectedLine({ source: 'the-odds-api', locked_at: '2026-12-31T00:30:00Z' })).toBe(true);
    expect(isProtectedLine({ source: 'the-odds-api', locked_at: null })).toBe(false);
  });

  it.each([
    '2026-12-31T00:30:00Z', // Miami vs Utah
    '2027-01-01T17:00:00Z', // Iowa vs Notre Dame
    '2027-01-01T21:00:00Z', // BYU vs Georgia
    '2027-01-02T01:00:00Z', // Texas vs Wake Forest
  ])('keeps the CFP game at %s in the quarterfinals', (kickoff) => {
    expect(detectCFPPlayoffRound(new Date(kickoff), 20, '2026-2027').round_key).toBe('quarterfinals');
  });

  it('uses the 2026-2027 CFP semifinal and championship dates in Eastern time', () => {
    expect(detectCFPPlayoffRound(new Date('2027-01-14T17:00:00Z'), 2, '2026-2027').round_key).toBe('semifinals');
    expect(detectCFPPlayoffRound(new Date('2027-01-16T01:00:00Z'), 2, '2026-2027').round_key).toBe('semifinals');
    expect(detectCFPPlayoffRound(new Date('2027-01-26T01:00:00Z'), 1, '2026-2027').round_key).toBe('championship');
  });
});
