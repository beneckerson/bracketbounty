import { describe, it, expect } from 'vitest';
import {
  bothTeamsAlive,
  bothTeamsInRoster,
  detectCFPPlayoffRound,
  getLosingTeamCode,
  getPregameRefreshEvents,
  hasUnlockedUpcomingGame,
  isFinalEvent,
  isProtectedLine,
  needsPregameRefresh,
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


describe('CFP pregame odds refresh', () => {
  const now = new Date('2027-01-01T16:50:00.000Z');
  const roster = new Set(['NOTRE_DAME_FIGHTING_IRISH', 'IOWA_HAWKEYES']);
  const pools = [{ selected_teams: ['IOWA_HAWKEYES'] }];
  const event = {
    home_team: 'NOTRE_DAME_FIGHTING_IRISH',
    away_team: 'IOWA_HAWKEYES',
    external_event_id: 'feed-iowa-notre-dame',
    start_time: '2027-01-01T17:00:00.000Z',
    status: 'scheduled',
    lines: {
      locked_at: null,
      source: 'the-odds-api',
      locked_line_payload: { fetched_at: '2027-01-01T14:45:00.000Z' },
    },
  };

  it('refreshes a relevant stale line 10 minutes before kickoff', () => {
    expect(needsPregameRefresh(event, now)).toBe(true);
    expect(getPregameRefreshEvents(pools, [event], roster, new Set(), now)).toHaveLength(1);
  });

  it('does not refresh outside the 10-15 minute window', () => {
    expect(needsPregameRefresh({ ...event, start_time: '2027-01-01T16:59:00.000Z' }, now)).toBe(false);
    expect(needsPregameRefresh({ ...event, start_time: '2027-01-01T17:05:00.000Z' }, now)).toBe(false);
  });

  it('does not refresh locked or manual lines', () => {
    expect(needsPregameRefresh({
      ...event,
      lines: { ...event.lines, locked_at: '2027-01-01T16:45:00.000Z' },
    }, now)).toBe(false);
    expect(needsPregameRefresh({
      ...event,
      lines: { ...event.lines, source: 'manual' },
    }, now)).toBe(false);
  });

  it('does not duplicate a refresh when the line was fetched in the last five minutes', () => {
    expect(needsPregameRefresh({
      ...event,
      lines: {
        ...event.lines,
        locked_line_payload: { fetched_at: '2027-01-01T16:48:00.000Z' },
      },
    }, now)).toBe(false);
  });

  it('does not refresh live or final events', () => {
    expect(needsPregameRefresh({ ...event, status: 'live' }, now)).toBe(false);
    expect(needsPregameRefresh({ ...event, status: 'final' }, now)).toBe(false);
  });

  it('requires a relevant pool and two rostered teams that are still alive', () => {
    expect(getPregameRefreshEvents([], [event], roster, new Set(), now)).toHaveLength(0);
    expect(getPregameRefreshEvents(pools, [event], new Set(['IOWA_HAWKEYES']), new Set(), now)).toHaveLength(0);
    expect(getPregameRefreshEvents(pools, [event], roster, new Set(['IOWA_HAWKEYES']), now)).toHaveLength(0);
  });
});
