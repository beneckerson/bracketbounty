import { describe, it, expect, vi, beforeEach } from 'vitest';

const { query } = vi.hoisted(() => ({
  query: { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() },
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn(() => query) } }));

import { getActiveSeason } from '@/lib/seasons';

describe('getActiveSeason', () => {
  beforeEach(() => {
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
  });

  it('uses the active season from competition_seasons', async () => {
    query.maybeSingle.mockResolvedValue({ data: { season: '2026-2027' }, error: null });
    expect(await getActiveSeason('cfp')).toBe('2026-2027');
    expect(query.eq).toHaveBeenCalledWith('is_active', true);
  });

  it('fails instead of falling back to a static season', async () => {
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(getActiveSeason('cfp')).rejects.toThrow('No active season');
  });
});
