import { describe, it, expect } from 'vitest';
import {
  bothTeamsInRoster,
  detectCFPPlayoffRound,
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
    expect(detectCFPPlayoffRound(new Date(kickoff), 20).round_key).toBe('quarterfinals');
  });
});
