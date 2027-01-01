import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { authenticateCronRequest } from "../_shared/cron-auth.ts";

const COMPETITION_KEY = 'cfp';
const CFP_SEASON = '2026-2027';
const WINDOW_START_MINUTES = 10;
const WINDOW_END_MINUTES = 15;

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const authError = authenticateCronRequest(req);
  if (authError) {
    return new Response(await authError.text(), {
      status: authError.status,
      headers: corsHeaders,
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const now = new Date();

    const { data: activeSeason, error: seasonError } = await supabase
      .from('competition_seasons')
      .select('season')
      .eq('competition_key', COMPETITION_KEY)
      .eq('is_active', true)
      .maybeSingle();
    if (seasonError) throw new Error(`Failed to load active CFP season: ${seasonError.message}`);

    if (activeSeason?.season !== CFP_SEASON) {
      return new Response(
        JSON.stringify({
          success: true,
          skipped: true,
          reason: 'inactive_cfp_season',
          checked_at: now.toISOString(),
          events_checked: 0,
          api_called: false,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const windowStart = new Date(now.getTime() + WINDOW_START_MINUTES * 60_000).toISOString();
    const windowEnd = new Date(now.getTime() + WINDOW_END_MINUTES * 60_000).toISOString();

    const { data: events, error: eventsError } = await supabase
      .from('events')
      .select('id, external_event_id, home_team, away_team, start_time')
      .eq('competition_key', COMPETITION_KEY)
      .eq('status', 'scheduled')
      .gte('start_time', windowStart)
      .lt('start_time', windowEnd)
      .not('external_event_id', 'is', null)
      .order('start_time', { ascending: true });
    if (eventsError) throw new Error(`Failed to load CFP pregame events: ${eventsError.message}`);

    const externalEventIds = [...new Set(
      (events || [])
        .map((event: any) => event.external_event_id)
        .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
    )];

    if (externalEventIds.length === 0) {
      console.log('No CFP games entering the 10-15 minute pregame window; skipping Odds API call');
      return new Response(
        JSON.stringify({
          success: true,
          skipped: true,
          reason: 'no_pregame_games',
          checked_at: now.toISOString(),
          events_checked: 0,
          api_called: false,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Checking ${externalEventIds.length} CFP pregame event(s) for a targeted odds refresh`);
    const { data: syncData, error: syncError } = await supabase.functions.invoke('sync-odds', {
      body: {
        competition_key: COMPETITION_KEY,
        pregame: true,
        external_event_ids: externalEventIds,
      },
    });

    if (syncError) {
      throw new Error(`CFP pregame sync failed: ${syncError.message}`);
    }

    return new Response(
      JSON.stringify({
        success: true,
        skipped: !!syncData?.skipped,
        checked_at: now.toISOString(),
        events_checked: events?.length || 0,
        events_requested: externalEventIds.length,
        api_called: !syncData?.skipped,
        sync: syncData,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error: unknown) {
    console.error('Error in sync-pregame-odds:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ success: false, error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
