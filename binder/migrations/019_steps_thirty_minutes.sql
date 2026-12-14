-- The default length of a timed step went from 60 minutes to 30, and rows stored before that kept 60. This shortens
-- the upcoming ones, due 2026-12-14 or later. updated_at moves too: the calendar feeds send it as each event's stamp,
-- so subscribed calendars pick up the new length.
UPDATE steps
SET duration_minutes = 30, updated_at = strftime('%Y-%m-%dT%H:%M:%f000+00:00', 'now')
WHERE duration_minutes = 60 AND due >= '2026-12-14';
