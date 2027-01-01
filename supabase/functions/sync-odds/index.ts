import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { bothTeamsAlive, detectCFPPlayoffRound, getLosingTeamCode, getPregameRefreshEvents, hasUnlockedUpcomingGame, isFinalEvent, isProtectedLine } from "./rules.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Map our competition keys to The Odds API sport keys
const SPORT_KEY_MAP: Record<string, string> = {
  'cfp': 'americanfootball_ncaaf',
  'nfl_playoffs': 'americanfootball_nfl',
  'nba_playoffs': 'basketball_nba',
  'nhl_playoffs': 'icehockey_nhl',
  'mlb_playoffs': 'baseball_mlb',
  'march_madness': 'basketball_ncaab',
};

// Map API team names to our team codes
const TEAM_CODE_MAP: Record<string, { code: string; abbreviation: string; color: string }> = {
  // NFL Teams
  'Kansas City Chiefs': { code: 'KC', abbreviation: 'Chiefs', color: 'team-red' },
  'Buffalo Bills': { code: 'BUF', abbreviation: 'Bills', color: 'team-blue' },
  'Baltimore Ravens': { code: 'BAL', abbreviation: 'Ravens', color: 'team-purple' },
  'Philadelphia Eagles': { code: 'PHI', abbreviation: 'Eagles', color: 'team-green' },
  'San Francisco 49ers': { code: 'SF', abbreviation: '49ers', color: 'team-red' },
  'Detroit Lions': { code: 'DET', abbreviation: 'Lions', color: 'team-blue' },
  'Dallas Cowboys': { code: 'DAL', abbreviation: 'Cowboys', color: 'team-blue' },
  'Green Bay Packers': { code: 'GB', abbreviation: 'Packers', color: 'team-green' },
  'Miami Dolphins': { code: 'MIA', abbreviation: 'Dolphins', color: 'team-teal' },
  'Cleveland Browns': { code: 'CLE', abbreviation: 'Browns', color: 'team-orange' },
  'Houston Texans': { code: 'HOU', abbreviation: 'Texans', color: 'team-red' },
  'Pittsburgh Steelers': { code: 'PIT', abbreviation: 'Steelers', color: 'team-yellow' },
  'Los Angeles Rams': { code: 'LAR', abbreviation: 'Rams', color: 'team-blue' },
  'Tampa Bay Buccaneers': { code: 'TB', abbreviation: 'Buccaneers', color: 'team-red' },
  'Washington Commanders': { code: 'WAS', abbreviation: 'Commanders', color: 'team-red' },
  'Minnesota Vikings': { code: 'MIN_NFL', abbreviation: 'Vikings', color: 'team-purple' },
  'Denver Broncos': { code: 'DEN_NFL', abbreviation: 'Broncos', color: 'team-orange' },
  'Los Angeles Chargers': { code: 'LAC_NFL', abbreviation: 'Chargers', color: 'team-blue' },
  // NBA Teams
  'Boston Celtics': { code: 'BOS', abbreviation: 'Celtics', color: 'team-green' },
  'Milwaukee Bucks': { code: 'MIL', abbreviation: 'Bucks', color: 'team-green' },
  'Denver Nuggets': { code: 'DEN', abbreviation: 'Nuggets', color: 'team-blue' },
  'Phoenix Suns': { code: 'PHX', abbreviation: 'Suns', color: 'team-orange' },
  'Los Angeles Lakers': { code: 'LAL', abbreviation: 'Lakers', color: 'team-purple' },
  'Golden State Warriors': { code: 'GSW', abbreviation: 'Warriors', color: 'team-blue' },
  'Miami Heat': { code: 'MIA_NBA', abbreviation: 'Heat', color: 'team-red' },
  'Philadelphia 76ers': { code: 'PHI_NBA', abbreviation: '76ers', color: 'team-blue' },
  'New York Knicks': { code: 'NYK', abbreviation: 'Knicks', color: 'team-blue' },
  'Cleveland Cavaliers': { code: 'CLE_NBA', abbreviation: 'Cavaliers', color: 'team-red' },
  'Oklahoma City Thunder': { code: 'OKC', abbreviation: 'Thunder', color: 'team-blue' },
  'Dallas Mavericks': { code: 'DAL_NBA', abbreviation: 'Mavericks', color: 'team-blue' },
  'Sacramento Kings': { code: 'SAC', abbreviation: 'Kings', color: 'team-purple' },
  'Memphis Grizzlies': { code: 'MEM', abbreviation: 'Grizzlies', color: 'team-blue' },
  'Minnesota Timberwolves': { code: 'MIN', abbreviation: 'Timberwolves', color: 'team-blue' },
  'Los Angeles Clippers': { code: 'LAC', abbreviation: 'Clippers', color: 'team-blue' },
  // NHL Teams
  'Vegas Golden Knights': { code: 'VGK', abbreviation: 'Golden Knights', color: 'team-yellow' },
  'Florida Panthers': { code: 'FLA', abbreviation: 'Panthers', color: 'team-red' },
  'Edmonton Oilers': { code: 'EDM', abbreviation: 'Oilers', color: 'team-orange' },
  'Dallas Stars': { code: 'DAL_NHL', abbreviation: 'Stars', color: 'team-green' },
  'Boston Bruins': { code: 'BOS_NHL', abbreviation: 'Bruins', color: 'team-yellow' },
  'Carolina Hurricanes': { code: 'CAR', abbreviation: 'Hurricanes', color: 'team-red' },
  'New York Rangers': { code: 'NYR', abbreviation: 'Rangers', color: 'team-blue' },
  'Toronto Maple Leafs': { code: 'TOR', abbreviation: 'Maple Leafs', color: 'team-blue' },
  'Colorado Avalanche': { code: 'COL', abbreviation: 'Avalanche', color: 'team-red' },
  'Winnipeg Jets': { code: 'WPG', abbreviation: 'Jets', color: 'team-blue' },
  'Tampa Bay Lightning': { code: 'TBL', abbreviation: 'Lightning', color: 'team-blue' },
  'New Jersey Devils': { code: 'NJD', abbreviation: 'Devils', color: 'team-red' },
  // MLB Teams
  'Texas Rangers': { code: 'TEX', abbreviation: 'Rangers', color: 'team-blue' },
  'Arizona Diamondbacks': { code: 'ARI', abbreviation: 'Diamondbacks', color: 'team-red' },
  'Houston Astros': { code: 'HOU_MLB', abbreviation: 'Astros', color: 'team-orange' },
  'Atlanta Braves': { code: 'ATL', abbreviation: 'Braves', color: 'team-red' },
  'Los Angeles Dodgers': { code: 'LAD', abbreviation: 'Dodgers', color: 'team-blue' },
  'Philadelphia Phillies': { code: 'PHI_MLB', abbreviation: 'Phillies', color: 'team-red' },
  'Baltimore Orioles': { code: 'BAL_MLB', abbreviation: 'Orioles', color: 'team-orange' },
  'Minnesota Twins': { code: 'MIN_MLB', abbreviation: 'Twins', color: 'team-red' },
  'Tampa Bay Rays': { code: 'TBR', abbreviation: 'Rays', color: 'team-blue' },
  'Milwaukee Brewers': { code: 'MIL_MLB', abbreviation: 'Brewers', color: 'team-blue' },
  'Miami Marlins': { code: 'MIA_MLB', abbreviation: 'Marlins', color: 'team-blue' },
  'Toronto Blue Jays': { code: 'TOR_MLB', abbreviation: 'Blue Jays', color: 'team-blue' },
  // College Football Teams (common CFP contenders) - use underscore format to match sync-teams
  'Notre Dame Fighting Irish': { code: 'NOTRE_DAME_FIGHTING_IRISH', abbreviation: 'ND', color: 'team-blue' },
  'Ohio State Buckeyes': { code: 'OHIO_STATE_BUCKEYES', abbreviation: 'OSU', color: 'team-red' },
  'Penn State Nittany Lions': { code: 'PENN_STATE_NITTANY_LIONS', abbreviation: 'PSU', color: 'team-blue' },
  'Georgia Bulldogs': { code: 'GEORGIA_BULLDOGS', abbreviation: 'UGA', color: 'team-red' },
  'Texas Longhorns': { code: 'TEXAS_LONGHORNS', abbreviation: 'TEX', color: 'team-orange' },
  'Oregon Ducks': { code: 'OREGON_DUCKS', abbreviation: 'ORE', color: 'team-green' },
  'Tennessee Volunteers': { code: 'TENNESSEE_VOLUNTEERS', abbreviation: 'TENN', color: 'team-orange' },
  'Clemson Tigers': { code: 'CLEMSON_TIGERS', abbreviation: 'CLEM', color: 'team-purple' },
  'Michigan Wolverines': { code: 'MICHIGAN_WOLVERINES', abbreviation: 'MICH', color: 'team-blue' },
  'Alabama Crimson Tide': { code: 'ALABAMA_CRIMSON_TIDE', abbreviation: 'BAMA', color: 'team-red' },
  'Arizona State Sun Devils': { code: 'ARIZONA_STATE_SUN_DEVILS', abbreviation: 'ASU', color: 'team-red' },
  'Indiana Hoosiers': { code: 'INDIANA_HOOSIERS', abbreviation: 'IND', color: 'team-red' },
  'Boise State Broncos': { code: 'BOISE_STATE_BRONCOS', abbreviation: 'BSU', color: 'team-blue' },
  'SMU Mustangs': { code: 'SMU_MUSTANGS', abbreviation: 'SMU', color: 'team-blue' },
  'Miami Hurricanes': { code: 'MIAMI_HURRICANES', abbreviation: 'MIA', color: 'team-orange' },
};

function getTeamInfo(teamName: string): { code: string; abbreviation: string; color: string } {
  // Check hardcoded map first
  if (TEAM_CODE_MAP[teamName]) {
    return TEAM_CODE_MAP[teamName];
  }
  // Dynamic fallback: generate UPPER_SNAKE_CASE code from team name (matches sync-teams logic)
  const code = teamName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const abbreviation = teamName.split(' ').pop() || teamName;
  return { code, abbreviation, color: 'team-gray' };
}

// Detect NFL playoff round based on game date and total games in sync
function detectNFLPlayoffRound(startTime: Date, totalGames: number): { round_key: string; round_order: number } {
  const month = startTime.getMonth(); // 0-indexed (0 = January)
  const day = startTime.getDate();
  const year = startTime.getFullYear();
  
  console.log(`Detecting round for date: ${year}-${month + 1}-${day}, total games: ${totalGames}`);
  
  // NFL playoffs are in January-February
  if (month === 0) { // January
    // Wild Card: typically Jan 11-13 (Saturday-Monday of first weekend)
    if (day <= 14) {
      return { round_key: 'wild_card', round_order: 1 };
    }
    // Divisional: typically Jan 18-19 (Saturday-Sunday of second weekend)
    if (day <= 21) {
      return { round_key: 'divisional', round_order: 2 };
    }
    // Conference Championships: typically Jan 26 (Sunday of third weekend)
    return { round_key: 'conference', round_order: 3 };
  }
  
  // February = Super Bowl
  if (month === 1) { // February
    return { round_key: 'super_bowl', round_order: 4 };
  }
  
  // Fallback based on game count if date detection fails
  // Super Bowl = 1 game, Conference = 2 games, Divisional = 4 games, Wild Card = 6 games
  if (totalGames === 1) return { round_key: 'super_bowl', round_order: 4 };
  if (totalGames === 2) return { round_key: 'conference', round_order: 3 };
  if (totalGames === 4) return { round_key: 'divisional', round_order: 2 };
  
  // Default to wild card for 6 games or any other count
  return { round_key: 'wild_card', round_order: 1 };
}

// Detect round for other sports (NBA, NHL, MLB playoffs)
function detectSeriesPlayoffRound(competitionKey: string, totalGames: number): { round_key: string; round_order: number } {
  // For series-based playoffs, we use game count as primary indicator
  // NBA/NHL: 16 teams = 8 first round series, 4 second round, 2 conference finals, 1 finals
  // Each series has multiple games, but we're counting series not games
  
  if (competitionKey === 'nba_playoffs' || competitionKey === 'nhl_playoffs') {
    // 8 series = first round, 4 = second round, 2 = conference finals, 1 = finals
    if (totalGames <= 2) return { round_key: 'finals', round_order: 4 };
    if (totalGames <= 4) return { round_key: 'conference_finals', round_order: 3 };
    if (totalGames <= 8) return { round_key: 'second_round', round_order: 2 };
    return { round_key: 'first_round', round_order: 1 };
  }
  
  if (competitionKey === 'mlb_playoffs') {
    // MLB: Wild Card (4), Division Series (4), LCS (2), World Series (1)
    if (totalGames === 1) return { round_key: 'world_series', round_order: 4 };
    if (totalGames <= 2) return { round_key: 'lcs', round_order: 3 };
    if (totalGames <= 4) return { round_key: 'division_series', round_order: 2 };
    return { round_key: 'wild_card', round_order: 1 };
  }
  
  // Default
  return { round_key: 'regular', round_order: 1 };
}

// Detect March Madness round based on game date
function detectMarchMadnessRound(startTime: Date): { round_key: string; round_order: number } {
  const month = startTime.getMonth(); // 0-indexed
  const day = startTime.getDate();
  
  console.log(`March Madness round detection for date: ${month + 1}/${day}`);
  
  // 2025 March Madness schedule:
  // Round of 64: March 20-21 (Thu-Fri)
  // Round of 32: March 22-23 (Sat-Sun)
  // Sweet Sixteen: March 27-28 (Thu-Fri)
  // Elite Eight: March 29-30 (Sat-Sun)
  // Final Four: April 5 (Sat)
  // Championship: April 7 (Mon)
  
  if (month === 2) { // March
    if (day <= 21) return { round_key: 'round_of_64', round_order: 1 };
    if (day <= 23) return { round_key: 'round_of_32', round_order: 2 };
    if (day <= 28) return { round_key: 'sweet_sixteen', round_order: 3 };
    return { round_key: 'elite_eight', round_order: 4 };
  }
  
  if (month === 3) { // April
    if (day <= 6) return { round_key: 'final_four', round_order: 5 };
    return { round_key: 'championship', round_order: 6 };
  }
  
  // Fallback
  return { round_key: 'round_of_64', round_order: 1 };
}

// Main round detection function
function detectPlayoffRound(
  competitionKey: string, 
  startTime: Date, 
  totalGames: number,
  season?: string
): { round_key: string; round_order: number } {
  if (competitionKey === 'cfp') {
    return detectCFPPlayoffRound(startTime, totalGames, season);
  }
  if (competitionKey === 'nfl_playoffs') {
    return detectNFLPlayoffRound(startTime, totalGames);
  }
  if (competitionKey === 'march_madness') {
    return detectMarchMadnessRound(startTime);
  }
  
  return detectSeriesPlayoffRound(competitionKey, totalGames);
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const oddsApiKey = Deno.env.get('ODDS_API_KEY');
    if (!oddsApiKey) {
      throw new Error('ODDS_API_KEY not configured');
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const body = await req.json();
    const { competition_key, markets = 'spreads', external_event_ids, pregame = false } = body;

    if (
      external_event_ids !== undefined &&
      (!Array.isArray(external_event_ids) || external_event_ids.some((id: unknown) => typeof id !== 'string' || id.length === 0))
    ) {
      return new Response(
        JSON.stringify({ success: false, error: 'external_event_ids must be an array of non-empty strings' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (typeof pregame !== 'boolean') {
      return new Response(
        JSON.stringify({ success: false, error: 'pregame must be a boolean' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    const externalEventIds = external_event_ids as string[] | undefined;
    
    if (!competition_key) {
      throw new Error('competition_key is required');
    }

    const sportKey = SPORT_KEY_MAP[competition_key];
    if (!sportKey) {
      throw new Error(`Unknown competition: ${competition_key}`);
    }

    console.log(`Syncing odds for ${competition_key} (${sportKey})`);

    // Load the active-season roster first: only games between two rostered teams are synced
    const { data: activeSeason, error: seasonError } = await supabase
      .from('competition_seasons')
      .select('season')
      .eq('competition_key', competition_key)
      .eq('is_active', true)
      .maybeSingle();
    if (seasonError) throw new Error(`Failed to load active season: ${seasonError.message}`);
    if (!activeSeason) throw new Error(`No active season for ${competition_key}`);

    const { data: rosterRows, error: rosterError } = await supabase
      .from('competition_rosters')
      .select('team_code')
      .eq('competition_key', competition_key)
      .eq('season', activeSeason.season);
    if (rosterError) throw new Error(`Failed to load roster: ${rosterError.message}`);

    const rosterCodes = new Set<string>((rosterRows || []).map((r: any) => r.team_code));
    if (rosterCodes.size === 0) {
      // Nothing can match, so don't spend an Odds API request
      const message = `The ${activeSeason.season} roster for ${competition_key} is empty`;
      console.log(`${message}, skipping sync`);
      return new Response(
        JSON.stringify({ success: true, message, events_synced: 0, lines_synced: 0, detected_round: null, events: [] }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const isCFP2026Season = competition_key === 'cfp' && activeSeason.season === '2026-2027';
    const eliminatedTeamCodes = new Set<string>();

    if (isCFP2026Season) {
      // Events have no season column; use the CFP season's Aug 1–Jul 31 window
      // so the January 2026 final does not eliminate Miami from this season.
      const { data: finalEvents, error: finalEventsError } = await supabase
        .from('events')
        .select('home_team, away_team, winner_team_code, final_home_score, final_away_score')
        .eq('competition_key', 'cfp')
        .eq('status', 'final')
        .gte('start_time', '2026-08-01T00:00:00.000Z')
        .lt('start_time', '2027-08-01T00:00:00.000Z');
      if (finalEventsError) throw new Error(`Failed to load final CFP events: ${finalEventsError.message}`);

      for (const finalEvent of finalEvents || []) {
        const losingTeam = getLosingTeamCode(finalEvent);
        if (losingTeam) eliminatedTeamCodes.add(losingTeam);
      }

      // Do not spend an Odds API request unless a lobby/active pool has a
      // relevant upcoming event whose line is not locked yet.
      const { data: syncPools, error: syncPoolsError } = await supabase
        .from('pools')
        .select('id, selected_teams')
        .eq('competition_key', 'cfp')
        .in('status', ['lobby', 'active']);
      if (syncPoolsError) throw new Error(`Failed to load CFP pools: ${syncPoolsError.message}`);

      const { data: upcomingEvents, error: upcomingEventsError } = await supabase
        .from('events')
        .select('id, external_event_id, home_team, away_team, start_time, status, lines(locked_at, source, locked_line_payload)')
        .eq('competition_key', 'cfp')
        .gt('start_time', new Date().toISOString())
        .in('status', ['scheduled', 'live']);
      if (upcomingEventsError) throw new Error(`Failed to load upcoming CFP events: ${upcomingEventsError.message}`);

      const eventsToConsider = externalEventIds
        ? (upcomingEvents || []).filter((event: any) => externalEventIds.includes(event.external_event_id))
        : upcomingEvents || [];

      const shouldFetchOdds = pregame
        ? getPregameRefreshEvents(syncPools || [], eventsToConsider, rosterCodes, eliminatedTeamCodes).length > 0
        : hasUnlockedUpcomingGame(
          syncPools || [],
          eventsToConsider,
          rosterCodes,
          eliminatedTeamCodes,
        );

      if (!shouldFetchOdds) {
        console.log('No CFP 2026-2027 lobby/active pool has an unlocked upcoming game; skipping Odds API call');
        return new Response(
          JSON.stringify({
            success: true,
            skipped: true,
            message: 'No CFP 2026-2027 lobby or active pool has an unlocked upcoming game',
            events_synced: 0,
            lines_synced: 0,
            detected_round: null,
            events: [],
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    // Fetch odds from The Odds API
    const oddsUrl = `https://api.the-odds-api.com/v4/sports/${sportKey}/odds/?apiKey=${oddsApiKey}&regions=us&markets=${markets}&oddsFormat=american`;
    
    const oddsResponse = await fetch(oddsUrl);
    if (!oddsResponse.ok) {
      const errorText = await oddsResponse.text();
      console.error('Odds API error:', errorText);
      throw new Error(`Odds API error: ${oddsResponse.status}`);
    }

    const oddsData = await oddsResponse.json();
    console.log(`Received ${oddsData.length} events from Odds API`);

    // Calculate total games for round detection
    const totalGames = oddsData.length;
    
    // Get the earliest start time to determine the round
    let referenceDate: Date | null = null;
    if (oddsData.length > 0) {
      referenceDate = new Date(oddsData[0].commence_time);
      for (const event of oddsData) {
        const eventDate = new Date(event.commence_time);
        if (eventDate < referenceDate) {
          referenceDate = eventDate;
        }
      }
    }

    const syncedEvents: any[] = [];
    const syncedLines: any[] = [];

    for (const event of oddsData) {
      if (externalEventIds && !externalEventIds.includes(event.id)) continue;

      const homeTeamInfo = getTeamInfo(event.home_team);
      const awayTeamInfo = getTeamInfo(event.away_team);

      if (!bothTeamsAlive(rosterCodes, eliminatedTeamCodes, homeTeamInfo.code, awayTeamInfo.code)) {
        continue;
      }

      // Detect the round for this event
      const eventStartTime = new Date(event.commence_time);
      // Detect round for all competitions including March Madness
      const roundInfo = detectPlayoffRound(competition_key, eventStartTime, totalGames, activeSeason.season);
      
      console.log(`Event ${event.home_team} vs ${event.away_team} -> Round: ${roundInfo.round_key} (order: ${roundInfo.round_order})`);

      const eventData = {
        external_event_id: event.id,
        competition_key,
        round_key: roundInfo.round_key,
        round_order: roundInfo.round_order,
        home_team: homeTeamInfo.code,
        away_team: awayTeamInfo.code,
        start_time: event.commence_time,
        status: eventStartTime > new Date() ? 'scheduled' : 'live',
        event_type: (competition_key === 'nfl_playoffs' || competition_key === 'cfp') ? 'game' : 'series',
      };

      let upsertedEvent: any = null;

      const { data: feedMatch, error: feedMatchError } = await supabase
        .from('events')
        .select('id, status')
        .eq('external_event_id', event.id)
        .maybeSingle();
      if (feedMatchError) {
        console.error('Error looking up event:', feedMatchError);
        continue;
      }

      // === Duplicate-safe matching ===
      // Check if a manually created event (external_event_id IS NULL) exists with
      // the same teams for this competition. If so, adopt it and keep its round.
      let manualMatch: any = null;
      if (!feedMatch) {
        const { data, error: manualMatchError } = await supabase
          .from('events')
          .select('id, status')
          .eq('competition_key', competition_key)
          .is('external_event_id', null)
          .or(`and(home_team.eq.${homeTeamInfo.code},away_team.eq.${awayTeamInfo.code}),and(home_team.eq.${awayTeamInfo.code},away_team.eq.${homeTeamInfo.code})`)
          .maybeSingle();
        if (manualMatchError) {
          console.error('Error looking up manual event:', manualMatchError);
          continue;
        }
        manualMatch = data;
      }

      const existingEvent = feedMatch ?? manualMatch;
      if (isFinalEvent(existingEvent)) {
        console.log(`Event ${existingEvent.id} is final, skipping`);
        continue;
      }

      if (existingEvent) {
        const { round_key: _roundKey, round_order: _roundOrder, event_type: _eventType, ...adoptData } = eventData;
        // The status filter also covers an event finalized after the lookup above
        const { data: updated, error: updateError } = await supabase
          .from('events')
          .update(feedMatch ? eventData : adoptData)
          .eq('id', existingEvent.id)
          .neq('status', 'final')
          .select()
          .maybeSingle();

        if (updateError) {
          console.error('Error updating event:', updateError);
          continue;
        }
        if (!updated) {
          console.log(`Event ${existingEvent.id} became final during sync, skipping`);
          continue;
        }
        upsertedEvent = updated;
      } else {
        const { data: inserted, error: insertError } = await supabase
          .from('events')
          .insert(eventData)
          .select()
          .single();

        if (insertError) {
          console.error('Error inserting event:', insertError);
          continue;
        }
        upsertedEvent = inserted;
      }

      syncedEvents.push({
        ...upsertedEvent,
        home_team_name: event.home_team,
        away_team_name: event.away_team,
      });

      // Process bookmaker spreads
      if (event.bookmakers && event.bookmakers.length > 0) {
        // Prefer FanDuel, then DraftKings, then first available
        const preferredBooks = ['fanduel', 'draftkings', 'betmgm'];
        let selectedBookmaker = event.bookmakers[0];
        
        for (const preferred of preferredBooks) {
          const found = event.bookmakers.find((b: any) => b.key === preferred);
          if (found) {
            selectedBookmaker = found;
            break;
          }
        }

        const spreadMarket = selectedBookmaker.markets?.find((m: any) => m.key === 'spreads');
        if (spreadMarket) {
          const homeSpread = spreadMarket.outcomes?.find((o: any) => o.name === event.home_team);
          const awaySpread = spreadMarket.outcomes?.find((o: any) => o.name === event.away_team);

          if (homeSpread && awaySpread) {
            // Check if line is already locked before updating
            const { data: existingLine, error: existingLineError } = await supabase
              .from('lines')
              .select('id, source, locked_at, locked_line_payload')
              .eq('event_id', upsertedEvent.id)
              .maybeSingle();

            // Self-healing lock: if game has started and line exists but isn't locked, lock it now
            const gameStarted = upsertedEvent.start_time && new Date(upsertedEvent.start_time) <= new Date();

            if (existingLineError) {
              console.error('Error looking up line:', existingLineError);
            } else if (isProtectedLine(existingLine)) {
              console.log(`Line for event ${upsertedEvent.id} is locked or manual, skipping update`);
              syncedLines.push({ event_id: upsertedEvent.id, skipped: true, reason: 'locked_or_manual' });
            } else if (gameStarted && existingLine && existingLine.locked_line_payload) {
              // Game started but line wasn't locked yet — lock the existing spread instead of overwriting
              console.log(`Game started for event ${upsertedEvent.id}, auto-locking existing line`);
              const { error: lockError } = await supabase
                .from('lines')
                .update({ locked_at: new Date().toISOString() })
                .eq('id', existingLine.id);
              if (lockError) {
                console.error('Error auto-locking line:', lockError);
              } else {
                syncedLines.push({ event_id: upsertedEvent.id, skipped: true, reason: 'auto_locked_at_sync' });
              }
            } else if (gameStarted && !existingLine) {
              // Game started with no prior line — nothing to lock, skip
              console.log(`Game started for event ${upsertedEvent.id} but no existing line to lock, skipping`);
              syncedLines.push({ event_id: upsertedEvent.id, skipped: true, reason: 'no_line_to_lock' });
            } else {
              const lineData = {
                event_id: upsertedEvent.id,
                source: 'the-odds-api',
                book: selectedBookmaker.key,
                locked_line_payload: {
                  home_spread: homeSpread.point,
                  away_spread: awaySpread.point,
                  home_team: event.home_team,
                  away_team: event.away_team,
                  fetched_at: new Date().toISOString(),
                },
              };

              const { data: upsertedLine, error: lineError } = await supabase
                .from('lines')
                .upsert(lineData, {
                  onConflict: 'event_id',
                  ignoreDuplicates: false
                })
                .select()
                .single();

              if (lineError) {
                console.error('Error upserting line:', lineError);
              } else {
                syncedLines.push(upsertedLine);
              }
            }
          }
        }
      }

      // === Bridge: Auto-create pool_matchups for active pools ===
      // This ensures new round events are automatically linked to pools
      const { data: activePools } = await supabase
        .from('pools')
        .select(`
          id, 
          competition_key, 
          selected_teams,
          pool_rounds (id, round_key)
        `)
        .eq('status', 'active')
        .eq('competition_key', competition_key);

      for (const pool of activePools || []) {
        const selectedTeams: string[] = pool.selected_teams || [];
        const homeInPool = selectedTeams.includes(upsertedEvent.home_team);
        const awayInPool = selectedTeams.includes(upsertedEvent.away_team);
        
        // Only create matchup if at least one team is in the pool's selected_teams
        if (!homeInPool && !awayInPool) {
          console.log(`Skipping pool ${pool.id}: neither ${upsertedEvent.home_team} nor ${upsertedEvent.away_team} in selected_teams`);
          continue;
        }
        
        // Find the matching round
        const matchingRound = (pool.pool_rounds as any[])?.find(
          (r: any) => r.round_key === upsertedEvent.round_key
        );
        if (!matchingRound) {
          console.log(`Skipping pool ${pool.id}: no matching round for ${upsertedEvent.round_key}`);
          continue;
        }
        
        // Check if matchup already exists
        const { data: existingMatchup } = await supabase
          .from('pool_matchups')
          .select('id')
          .eq('pool_id', pool.id)
          .eq('event_id', upsertedEvent.id)
          .maybeSingle();
        
        if (existingMatchup) {
          console.log(`Pool ${pool.id} already has matchup for event ${upsertedEvent.id}`);
          continue;
        }
        
        // Get current ownership for participant IDs
        const { data: ownership } = await supabase
          .from('ownership')
          .select('team_code, member_id')
          .eq('pool_id', pool.id)
          .in('team_code', [upsertedEvent.home_team, upsertedEvent.away_team]);
        
        const ownerMap: Record<string, string> = {};
        (ownership || []).forEach((o: any) => { ownerMap[o.team_code] = o.member_id; });
        
        // Only create matchup if BOTH teams have active owners (prevents speculative future matchups)
        if (!ownerMap[upsertedEvent.home_team] || !ownerMap[upsertedEvent.away_team]) {
          console.log(`Skipping pool ${pool.id}: one or both teams not actively owned (${upsertedEvent.home_team}: ${ownerMap[upsertedEvent.home_team] || 'none'}, ${upsertedEvent.away_team}: ${ownerMap[upsertedEvent.away_team] || 'none'})`);
          continue;
        }
        
        // Check if either team has an unresolved matchup in an earlier round
        // This prevents speculative future-round matchups from being created
        const { data: existingUnresolved } = await supabase
          .from('pool_matchups')
          .select('id, events!inner(home_team, away_team), pool_rounds!inner(round_order)')
          .eq('pool_id', pool.id)
          .is('winner_member_id', null)
          .lt('pool_rounds.round_order', upsertedEvent.round_order);

        const teamsToCheck = [upsertedEvent.home_team, upsertedEvent.away_team];
        const hasUnresolvedPrior = (existingUnresolved || []).some((m: any) => {
          const evt = m.events;
          return teamsToCheck.includes(evt.home_team) || teamsToCheck.includes(evt.away_team);
        });
        
        if (hasUnresolvedPrior) {
          console.log(`Skipping pool ${pool.id}: team(s) have unresolved prior-round matchups for ${upsertedEvent.home_team} vs ${upsertedEvent.away_team}`);
          continue;
        }
        
        // Create the matchup
        const { error: matchupError } = await supabase.from('pool_matchups').insert({
          pool_id: pool.id,
          round_id: matchingRound.id,
          event_id: upsertedEvent.id,
          participant_a_member_id: ownerMap[upsertedEvent.home_team] || null,
          participant_b_member_id: ownerMap[upsertedEvent.away_team] || null,
        });
        
        if (matchupError) {
          console.error(`Error creating matchup for pool ${pool.id}:`, matchupError);
        } else {
          console.log(`Created matchup for pool ${pool.id}: ${upsertedEvent.home_team} vs ${upsertedEvent.away_team} (round: ${upsertedEvent.round_key})`);
        }
      }
    }

    // Also sync to teams reference table if we want
    const teamsToUpsert = oddsData.flatMap((event: any) => [
      {
        code: getTeamInfo(event.home_team).code,
        name: event.home_team,
        abbreviation: getTeamInfo(event.home_team).abbreviation,
        color: getTeamInfo(event.home_team).color,
        league: competition_key.split('_')[0].toUpperCase(),
      },
      {
        code: getTeamInfo(event.away_team).code,
        name: event.away_team,
        abbreviation: getTeamInfo(event.away_team).abbreviation,
        color: getTeamInfo(event.away_team).color,
        league: competition_key.split('_')[0].toUpperCase(),
      },
    ]);

    // Deduplicate teams
    const uniqueTeams = teamsToUpsert.reduce((acc: any[], team: any) => {
      if (!acc.find(t => t.code === team.code)) {
        acc.push(team);
      }
      return acc;
    }, []);

    const { error: teamsError } = await supabase
      .from('teams')
      .upsert(uniqueTeams, { onConflict: 'code', ignoreDuplicates: true });

    if (teamsError) {
      console.log('Teams table may not exist yet, skipping team sync:', teamsError.message);
    }

    console.log(`Synced ${syncedEvents.length} events and ${syncedLines.length} lines`);

    return new Response(
      JSON.stringify({
        success: true,
        events_synced: syncedEvents.length,
        lines_synced: syncedLines.length,
        detected_round: referenceDate ? detectPlayoffRound(competition_key, referenceDate, totalGames, activeSeason.season) : null,
        events: syncedEvents,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Error in sync-odds:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
