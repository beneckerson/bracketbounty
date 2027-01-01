// Pure rules for sync-odds, kept free of Deno/network imports so they can be unit tested.

export interface RoundInfo {
  round_key: string;
  round_order: number;
}

/** An event may only be synced when both teams are in the active-season roster. */
export function bothTeamsInRoster(
  roster: ReadonlySet<string>,
  homeCode: string,
  awayCode: string,
): boolean {
  return roster.has(homeCode) && roster.has(awayCode);
}

export interface FinalEventResult {
  home_team: string;
  away_team: string;
  winner_team_code: string | null;
  final_home_score: number | null;
  final_away_score: number | null;
}

/** Identify the real-world loser of a final event, using scores as a fallback. */
export function getLosingTeamCode(event: FinalEventResult): string | null {
  if (event.winner_team_code === event.home_team) return event.away_team;
  if (event.winner_team_code === event.away_team) return event.home_team;

  if (
    event.final_home_score !== null &&
    event.final_away_score !== null &&
    event.final_home_score !== event.final_away_score
  ) {
    return event.final_home_score > event.final_away_score
      ? event.away_team
      : event.home_team;
  }

  return null;
}

/** A team is alive only while it is rostered and has not lost a final event. */
export function bothTeamsAlive(
  roster: ReadonlySet<string>,
  eliminated: ReadonlySet<string>,
  homeCode: string,
  awayCode: string,
): boolean {
  return bothTeamsInRoster(roster, homeCode, awayCode) &&
    !eliminated.has(homeCode) &&
    !eliminated.has(awayCode);
}

export interface UpcomingEventForSync {
  home_team: string;
  away_team: string;
  lines?: { locked_at: string | null } | Array<{ locked_at: string | null }> | null;
}

export interface PoolForSync {
  selected_teams: string[] | null;
}

/** Whether a relevant pool still needs an odds fetch for an upcoming game. */
export function hasUnlockedUpcomingGame(
  pools: PoolForSync[],
  events: UpcomingEventForSync[],
  roster: ReadonlySet<string>,
  eliminated: ReadonlySet<string>,
): boolean {
  return events.some((event) => {
    const line = Array.isArray(event.lines) ? event.lines[0] : event.lines;
    if (line?.locked_at) return false;
    if (!bothTeamsAlive(roster, eliminated, event.home_team, event.away_team)) return false;

    return pools.some((pool) => {
      const selectedTeams = pool.selected_teams || [];
      return selectedTeams.includes(event.home_team) || selectedTeams.includes(event.away_team);
    });
  });
}

/** Final events are immutable for the odds sync. */
export function isFinalEvent(event: { status: string } | null | undefined): boolean {
  return event?.status === 'final';
}

/** Locked lines and manually entered lines are never overwritten by the feed. */
export function isProtectedLine(
  line: { locked_at: string | null; source: string } | null | undefined,
): boolean {
  return !!line && (!!line.locked_at || line.source === 'manual');
}

export interface PregameLine {
  locked_at: string | null;
  source: string;
  locked_line_payload?: { fetched_at?: string | null } | null;
}

export interface PregameEventForSync {
  home_team: string;
  away_team: string;
  external_event_id: string | null;
  start_time: string;
  status: string;
  lines?: PregameLine | PregameLine[] | null;
}

/** The pregame checker targets games 10–15 minutes before kickoff. */
export function isInPregameWindow(startTime: string, now: Date): boolean {
  const startMs = Date.parse(startTime);
  if (!Number.isFinite(startMs)) return false;
  const minutesUntilStart = (startMs - now.getTime()) / 60_000;
  return minutesUntilStart >= 10 && minutesUntilStart < 15;
}

/** Whether an event needs its one targeted pre-kickoff odds refresh. */
export function needsPregameRefresh(event: PregameEventForSync, now = new Date()): boolean {
  if (event.status !== 'scheduled') return false;
  if (!isInPregameWindow(event.start_time, now)) return false;

  const line = Array.isArray(event.lines) ? event.lines[0] : event.lines;
  if (isProtectedLine(line)) return false;

  // A fetch within the last five minutes is already fresh enough and prevents
  // duplicate API calls if the scheduled checker is retried.
  const fetchedAt = line?.locked_line_payload?.fetched_at;
  if (fetchedAt) {
    const fetchedMs = Date.parse(fetchedAt);
    if (Number.isFinite(fetchedMs) && fetchedMs > now.getTime() - 5 * 60_000) {
      return false;
    }
  }

  return true;
}

/** Filter pregame candidates to games relevant to live pools and surviving teams. */
export function getPregameRefreshEvents(
  pools: PoolForSync[],
  events: PregameEventForSync[],
  roster: ReadonlySet<string>,
  eliminated: ReadonlySet<string>,
  now = new Date(),
): PregameEventForSync[] {
  return events.filter((event) => {
    if (!needsPregameRefresh(event, now)) return false;
    if (!bothTeamsAlive(roster, eliminated, event.home_team, event.away_team)) return false;

    return pools.some((pool) => {
      const selectedTeams = pool.selected_teams || [];
      return selectedTeams.includes(event.home_team) || selectedTeams.includes(event.away_team);
    });
  });
}

/** Get the calendar date in the CFP's Eastern-time schedule. */
function getEasternDateKey(startTime: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(startTime);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

/** Detect the CFP round from the kickoff date. */
export function detectCFPPlayoffRound(
  startTime: Date,
  totalGames: number,
  season?: string,
): RoundInfo {
  if (season === '2026-2027') {
    const dateKey = getEasternDateKey(startTime);

    // The 2026-2027 CFP schedule is defined in Eastern-time calendar dates.
    if (dateKey < '2026-12-30') return { round_key: 'first_round', round_order: 1 };
    if (dateKey <= '2027-01-01') return { round_key: 'quarterfinals', round_order: 2 };
    if (dateKey < '2027-01-14') return { round_key: 'quarterfinals', round_order: 2 };
    if (dateKey <= '2027-01-15') return { round_key: 'semifinals', round_order: 3 };
    if (dateKey < '2027-01-25') return { round_key: 'semifinals', round_order: 3 };
    return { round_key: 'championship', round_order: 4 };
  }

  const month = startTime.getUTCMonth(); // 0-indexed
  const day = startTime.getUTCDate();

  if (month === 11) { // December
    if (day <= 22) return { round_key: 'first_round', round_order: 1 };
    return { round_key: 'quarterfinals', round_order: 2 };
  }

  if (month === 0) { // January
    // Quarterfinals run through New Year's Day; a night game is already Jan 2 in UTC.
    if (day <= 5) return { round_key: 'quarterfinals', round_order: 2 };
    if (day <= 12) return { round_key: 'semifinals', round_order: 3 };
    return { round_key: 'championship', round_order: 4 };
  }

  // Fallback based on game count
  if (totalGames === 1) return { round_key: 'championship', round_order: 4 };
  if (totalGames === 2) return { round_key: 'semifinals', round_order: 3 };
  if (totalGames <= 4) return { round_key: 'quarterfinals', round_order: 2 };
  return { round_key: 'first_round', round_order: 1 };
}
