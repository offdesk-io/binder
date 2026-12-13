-- What each run of the suggestion runner (binder/suggest.py) did and what it cost, one row per run, so a month's
-- spend can be added up the way research runs' can. A run that picked nobody and never called the AI is still a row,
-- with no tokens. `org_id` is the one record a run was asked for, or null for a sweep. The record is not a foreign
-- key: a run's cost outlives the organisation it was for.
CREATE TABLE suggest_runs (
  id             INTEGER PRIMARY KEY,
  run_at         TEXT NOT NULL,
  by_email       TEXT NOT NULL,
  org_id         INTEGER,
  picked         INTEGER NOT NULL,
  written        INTEGER NOT NULL,
  model          TEXT,
  input_tokens   INTEGER NOT NULL DEFAULT 0,
  output_tokens  INTEGER NOT NULL DEFAULT 0,
  error          TEXT
);
CREATE INDEX suggest_runs_at ON suggest_runs(run_at);
