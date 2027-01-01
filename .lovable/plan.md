# Set the Iowa–Notre Dame Closing Line and Record the Quarterfinal Scores

## Goal

- The Iowa–Notre Dame spread becomes **Notre Dame -10.5 / Iowa +10.5** (the closing line), and the odds sync can never overwrite it.
- **Utah 35, Miami 18** is recorded as a final result.
- **Notre Dame 34, Iowa 21** is recorded as the live score for the game in progress.

Nothing else in the app changes.

## What changes

### 1. Iowa–Notre Dame closing line

Event: Notre Dame (home) vs Iowa (away), kicked off 12:00 PM ET Jan 1.

- Spread payload becomes Notre Dame **-10.5**, Iowa **+10.5** (was -9.5 / +9.5 from the 9:45 AM ET pull).
- Line source becomes `manual`, so the odds sync treats it as commissioner-set and leaves it alone.
- Locked timestamp stays at kickoff (12:00:03 PM ET Jan 1) — the line is still "locked at kickoff", just at the closing number.

### 2. Utah vs Miami — final

- Status: `scheduled` → `final`
- Score: Utah 35, Miami 18
- Source: the CFP quarterfinal recap (Utah won 35–18).

### 3. Iowa vs Notre Dame — live

- Status: `scheduled` → `live`
- Score: Notre Dame 34, Iowa 21 (your current score, entered as live)

## What does NOT change

- No resolver functions are modified or invoked.
- No pool, member, ownership, matchup, or audit rows are touched.
- No events are deleted or re-rounded.
- The other two Quarterfinals games (BYU–Georgia, Wake Forest–Texas) and their lines are left as-is.
- Odds sync schedules are untouched.

## Open question

Recording a final score does not by itself advance the bracket — the Utah–Miami matchup in the active pool stays undecided until it is resolved. I have asked whether you want that game resolved too, or scores only for now.

## Technical details

Three SQL statements against the existing rows (no schema change, no new code):

```sql
-- 1. Closing line
UPDATE lines
SET locked_line_payload = jsonb_set(
      jsonb_set(locked_line_payload, '{home_spread}', '-10.5'),
      '{away_spread}', '10.5'),
    source = 'manual',
    book = NULL
WHERE event_id = '0d89c4aa-1d0d-4012-ad69-806bbd470544';

-- 2. Utah 35, Miami 18 — final
UPDATE events
SET status = 'final', final_home_score = 35, final_away_score = 18
WHERE id = '8a3ebf83-b1b0-4aea-8df5-97c055a1fa12';

-- 3. Notre Dame 34, Iowa 21 — live
UPDATE events
SET status = 'live', final_home_score = 34, final_away_score = 21
WHERE id = '0d89c4aa-1d0d-4012-ad69-806bbd470544';
```

Why the line survives future syncs: `sync-odds/rules.ts::isProtectedLine` returns true when `locked_at` is set **or** `source = 'manual'`. Both will now be true, and the sync also skips any event whose status is `final`.

Verification after running:
- Re-query the four Quarterfinals events with their lines and confirm the three values above.
- Confirm the pool page shows Utah–Miami as a final score and Notre Dame–Iowa as `● Live` with 34–21.
- Confirm a subsequent `sync-odds` run reports the Iowa line as `locked_or_manual` rather than rewriting it.
