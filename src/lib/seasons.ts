import { supabase } from '@/integrations/supabase/client';

/** The active season for a competition, as set in competition_seasons. */
export async function getActiveSeason(competitionKey: string): Promise<string> {
  const { data, error } = await supabase
    .from('competition_seasons')
    .select('season')
    .eq('competition_key', competitionKey)
    .eq('is_active', true)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error(`No active season for ${competitionKey}`);
  return data.season;
}
