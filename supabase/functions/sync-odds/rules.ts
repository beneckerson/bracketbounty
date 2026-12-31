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

/** Detect the CFP round from the kickoff date (UTC). */
export function detectCFPPlayoffRound(startTime: Date, totalGames: number): RoundInfo {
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
