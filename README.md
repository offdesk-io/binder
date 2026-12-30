# Binder

Leads and clients for Offdesk. Sibling to Bench: same sign-in, built with shadcn/ui (Base UI, Remix icons).
Design: `docs/superpowers/specs/2026-11-11-binder-design.md`.

```
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/pytest
(cd web && npm install && npm run build)
BINDER_DB=binder.db .venv/bin/python -m binder     # http://127.0.0.1:8770
```

The backend serves the built app from `web/dist` (`BINDER_WEB` points elsewhere).
For frontend work, run the backend as above and `cd web && npm run dev`, then
open `http://127.0.0.1:5173`, which sends `/api` to the backend.

Sign out posts to nginx's `/auth/logout`, so it does nothing useful in local development.

From `web/`: `npm run check` type-checks, `npm test` runs the Vitest suite, and
`npm run e2e` builds and runs the Playwright flows at 390px and 1280px against a
throwaway database (`npx playwright install chromium` once first).

`BINDER_AUTH=header` is the server behind nginx, and needs `BINDER_DB` set to an absolute path; unset is local development. Binder listens on loopback only in both modes. `BINDER_TZ` (default `Europe/Lisbon`) decides what "today" means for the needs-attention feed.

`BINDER_OWNERS` is who a record can be "Handled by": `email=Name` pairs separated by commas, set in `/etc/binder/binder.env` on the server rather than in the repo, because they are real people. A record created without one is handled by whoever creates it, when they are on the list. Unset, the list is empty and "nobody" is the only choice. Tests use made-up `@example.com` owners.

Research and "Paste and summarise" call the Anthropic API from the server.
`ANTHROPIC_API_KEY` turns them on; without it they are off, and the page hides
their buttons. `BINDER_AI=fake` gives canned answers instead, for local
development and the Playwright flows (it refuses to start in header mode), and
`BINDER_AI=off` turns them off with a key set. `pytest -m online` makes one
real research call and one real summarise call about a made-up company: it
costs money and never runs in CI.

Binder reads Bench's `work` board to show each organisation's tasks: those
tagged `[lead:: <slug>]`, or carrying the Offdesk core's generic reference
`[ref:: binder:org/<slug>]`. A task that points at several organisations shows
under the first (its lead, else its first such reference). On the server it uses its own sign-in token,
`BINDER_BENCH_TOKEN`, against `BINDER_BENCH_URL` (default
`https://bench.offdesk.io`) and `BINDER_BENCH_BOARD` (default `work`), and
parses the board with Bench's `core/todo.py` from `BINDER_BENCH_CORE`. For
local development, `BINDER_BENCH_FILE=tests/bench_todo.md
BINDER_BENCH_CORE=../bench/core` reads a file instead. Without a token or a
file, Bench is off and the Work section is hidden. Binder only ever reads the
board; it never writes `todo.md`. A refresh runs every 10 minutes, and when the
cache is more than a minute old as an organisation opens. While Bench is down,
it retries at most once a minute.

Every page and view has its own address, so a copied link opens what the person
sending it was looking at, and Back and Forward step through the views as well
as the pages. The page and its view are the path: `/` is the Overview,
`/leads/list` and `/leads/board` the leads, `/partners/partners` and
`/partners/referrers` the two kinds that introduce work, `/people/people` and
`/people/thanks` the key people and the year-end checklist, then `/calendar`,
`/clients`, `/search`, and the records at `/o/<slug>` and `/c/<id>`. The rest of
the view is the query: `?org=<slug>` for the open drawer, `?owner=`, `?q=` for
a page's filter box, and the page's own filters (`?view=` on Partners,
`?status=`, `?tag=` and `?sort=` on Clients, `?year=` on Thanks, `?month=` and
`?show=` on the Calendar). A change of page, view or drawer is a new history
entry; a filter replaces the one it is on, so Back leaves the page rather than
undoing each keystroke. A path without its view (`/leads`) takes the one last
used on that device, and the board until one has been chosen. The old
`/pipeline` and `/list` redirect, keeping their query. The first time a session opens at `/` with nothing after it, Binder goes
back to the last page seen, or stays on the Overview if that record has gone.
The shared code is `useUrlState`, `useUrlText` and `usePathChoice` in
`web/src/lib/useUrlState.ts`.

The cards of a board stay where people put them, in one order that everyone
shares. A card that is new to its stage, by any other way than a drag, goes on top, and Won is
always newest first. The list view of the same records runs by due date, then
name. The order is `board_position` on the record, which only `binder/repo/orgs.py`
reads and writes: the API gives the order (`sort=board`), never the number.

## The Offdesk core

Binder is a module of the Offdesk core: the core's PA and agents read and
write Binder through an MCP server that ships here, in `mcp/` (the
`binder-mcp` package, Python 3.10 or newer, with `mcp` and `httpx` pinned to
the core's versions). It never imports Binder: it calls Binder's HTTP API at
`BINDER_URL` (default `http://127.0.0.1:8770`). Its tools are `find`, `org`,
`pipeline`, `people` and `ref` (reads) and `log`, `next_step`, `edit_step`, `move`, `add_org`,
`edit_org`, `add_contact` and `edit_contact` (writes, no deletes); the core names them `binder.find` and so on. `ref` is the core's:
it resolves a reference between modules, `binder:org/<slug>`, and answers with
JSON, `{"title", "url", "summary"}` or `{"missing": true}`; its link is
`<BINDER_WEB_URL>/o/<slug>`, from `BINDER_WEB_URL` in the tool's environment
(none when unset). It includes Binder's base path when it has one: the Offdesk
install, where Binder runs under `/binder` (`BINDER_BASE`), sets
`https://os.offdesk.io/binder`, and the router's `o/:slug` sits under it. `mcp/HOWTO.md` tells
the PA how to use them, and is copied into the core's install
(`installs/offdesk/howto/binder.md`); change both together.

Each call carries the core's signed token, which the MCP server passes on as
`Authorization: Bearer`. Binder checks it with `BINDER_CORE_TOKEN_KEY` (the
same hex as the core's `CORE_TOKEN_KEY`, `binder/tokens.py`) and acts for the
person it names (`sub`), through the agent its `agent` claim names. A write
is recorded (`updated_by`, `author_email`, `by_email`) as the person when the
PA acts for them (`agent` is `pa`); as `agent:<name>` for an agent of the team
(`sub` is `agent:<name>`); and as `<email> via <agent>` for a routine or a
person's own agent, for example `ana@example.com via routine:r1` or
`ana@example.com via agent:helper`, so the web can show both later. A request
with a token never reads the sign-in headers, and writes still need
`X-Binder: 1`. Without the key every token is refused.

Events carry an `id`, their queue row's. Delivery is at least once (an event
whose answer was lost is sent again), so a receiver drops a repeated id; the
core does.

Binder tells the core when a record changes status: `org.won` for a lead won,
`org.moved` for any other move. Each event is queued in the same transaction
as the move (`hook_queue`, migration 010) and sent by a background thread to
`BINDER_CORE_HOOK_URL`, signed with `BINDER_CORE_HOOK_SECRET` as the core's
webhooks expect (`X-Offdesk-Timestamp`, and `X-Offdesk-Signature` over
`<timestamp>.<body>`). Failures are retried after 30 seconds, doubling up to
an hour, for a day (`binder/hooks.py`). Without the URL nothing is queued.

`GET /api/subject?email=` exports, and `POST /api/subject/erase` erases, what
Binder holds about one person (see the API below). Through the core's token
only someone in `BINDER_ADMINS` may; a signed-in team member may through
Binder itself.

The MCP server's tests run Binder's app in process, from their own venv:

```
python3.12 -m venv mcp/.venv && mcp/.venv/bin/pip install -e './mcp[dev]' -e '.[dev]'
(cd mcp && .venv/bin/pytest -q)
```

On the server (the owner runs these):

1. The core's set-up installs `mcp/` into the core's venv
   (`/opt/core/app/.venv`) from a copy of `/opt/binder/app/mcp`, and again
   whenever it changed: after a deploy that changes `mcp/`, run the core's
   `setup-server.sh --apply`.
2. Put the core's `CORE_TOKEN_KEY` (from `/etc/core/core.env`) in
   `/etc/binder/binder.env` as `BINDER_CORE_TOKEN_KEY`, and the admins in
   `BINDER_ADMINS`.
3. For events: an agent in the core's install with the trigger
   `{ webhook = "binder", secret_env = "HOOK_BINDER" }`; one new secret
   (`openssl rand -hex 32`) as `HOOK_BINDER` in `/etc/core/core.env` and as
   `BINDER_CORE_HOOK_SECRET` in `/etc/binder/binder.env`, with
   `BINDER_CORE_HOOK_URL=http://127.0.0.1:8780/api/hooks/binder`.
4. Restart both: `systemctl restart binder.service core.service`.

## Deploy

Offdesk's own install is `https://os.offdesk.io/binder`, on the same server as
Bench. Every merge to `main` that passes CI deploys itself:
`.github/workflows/deploy.yml` sshes to the server with a key that can only
run `deploy/deploy-forced-command.sh`, which hands the commit id to
`deploy/deploy-on-server.sh`. That script takes a lock
(`/run/binder-deploy.lock`), refuses anything `origin/main` has not reached,
snapshots the database, builds, restarts, waits for `/api/health`, and rolls
back when Binder doesn't answer. A rollback puts the old code back and, if the
new code changed the database's version, the old database too (from
`/var/lib/binder/deploys/`). A failed first deploy sets the new database
aside as `binder.db.failed-<time>`.

If CI's ssh session drops mid-deploy, the script ignores the hangup and
finishes. A build whose output pipe has gone may still count as failed and
roll back, so the old code keeps running. Check the Actions run and
`/api/health`, and deploy again if needed.

On the server:

| What | Where |
|---|---|
| Code, as the `binder` user | `/opt/binder/app` (detached at the deployed commit) |
| Database | `/var/lib/binder/binder.db` |
| Nightly copies (30 days) | `/var/lib/binder/nightly/` |
| Copies before each deploy (last 10) | `/var/lib/binder/deploys/` |
| Settings (root, 600) | `/etc/binder/binder.env`, from `deploy/binder.env.example` |
| Service | `binder.service` on 127.0.0.1:8770, `binder-backup.timer` |
| nginx | `/etc/nginx/sites-available/binder`, from `deploy/nginx-binder.conf` |
| Deploy command (root's copies) | `/usr/local/lib/binder-deploy/` |

`deploy/setup-server.sh` sets up or checks a server. It installs no
packages. If any are missing it says which and stops, so install them first
(git, node and npm, nginx and curl are already on the server):

```
apt-get install python3-venv certbot python3-certbot-nginx
```

Run it piped over ssh. Without `--apply` it only reports what it would do:

```
ssh root@<host> 'bash -s -- --domain binder.offdesk.io' < deploy/setup-server.sh
```

Options:

- `--apply` makes the changes.
- `--tls` gets the certificate. Use it once DNS points at the server.
- `--email ADDR` is for certbot on a server with no Let's Encrypt account yet.
- `--deploy-key KEY` installs the CI key. Quote it twice, so the key reaches
  the script as one argument:

```
ssh root@<host> "bash -s -- --domain binder.offdesk.io --apply --deploy-key 'ssh-ed25519 AAAA... binder-deploy'" < deploy/setup-server.sh
```

After changing `deploy-on-server.sh`, `deploy-forced-command.sh`,
`binder.service` or `binder-backup.*`, run it again with `--apply` once the
change is deployed: the key runs root's installed copies of the scripts, and
only set-up installs the units. A new setting in `binder.env.example` is added
to `/etc/binder/binder.env` by hand, since that file is never rewritten. After changing
`deploy/nginx-binder.conf`, apply the change to the installed file by hand,
since certbot has edited it.

The pipeline deploys only once GitHub is set up for it, on `offdesk-io/binder`:

- an environment `production`, limited to the `main` branch;
- in it, the secrets `DEPLOY_SSH_KEY` (the private half of the key given to
  `--deploy-key`), `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan -t ed25519 <host>`) and
  `DEPLOY_HOST`;
- the repository variable `DEPLOY_ENABLED` set to `true`. Until then, merges
  to `main` are tested but not deployed.

The exact commands are in plan 5's last task.

While a deploy builds, the running app is serving from the same checkout, so
for that minute a page can miss an asset; a reload fixes it.

To check from outside that sign-in is required and forged headers do nothing:

```
deploy/check-live.sh https://os.offdesk.io/binder
```

Set `BINDER_COOKIE` to a signed-in session cookie to check the signed-in
side too.

To look at it: `journalctl -u binder.service -n 50`, and
`systemctl list-timers binder-backup.timer`. Binder does not restart-loop on
bad settings: it exits with code 2 and stays stopped, and the journal says
which setting is wrong.

## API

Every route sits under `/api` and needs sign-in, except `GET /api/health`.
Every non-GET request needs the header `X-Binder: 1`. Times are UTC ISO strings
with microseconds; dates (`next_step_due`) are `YYYY-MM-DD`.

### Records

- **Organisation** (`/api/orgs`, `/api/orgs/{id}`, `/api/orgs/by-slug/{slug}`):
  `id`, `slug`, `name`, `kind` (`lead`, `client`, `partner` or `referrer`),
  `status`, `website`, `sector` (one of meta's `sectors`, or null), `size`,
  `location`, `phone` (the organisation's own number, on every kind, up to 50 characters; an empty one is
  stored as null), `owner_email` (one of meta's `owners` on write, or null for nobody; left out of a POST it is the creator when they are on the list; an older
  value off the list stays until it is changed), `source`, `value_estimate`,
  `tags` (list), `summary` (the one text about the record: what they do and where
  things stand), `works_at` (a referrer only: where the person works, as free text,
  or null), `next_step`, `next_step_due`, `steps`, `introduced_by_id`,
  `introduced_by`, `introduced`, `won_at`, `person`, `last_contact`,
  `created_at`, `updated_at`, `updated_by`. `steps` lists the record's planned
  steps (below), the next one first, and `next_step` and `next_step_due` are
  that first step's text (null when it has none) and due date. `won_at` is when the record was
  last moved to `won`, or null if it never was. `introduced_by` is the partner or
  referrer who introduced a lead or client, as `{id, slug, name, kind}`, or
  null. `introduced` lists the leads and clients a partner or referrer
  introduced, each `{id, slug, name, kind, status}`, sorted by name; it is
  always empty on a lead or client.
  A POST may send `status`, one of the `kind`'s statuses, to start the record
  there; left out it starts at the kind's first. Anything else is 422 and nothing
  is written, and `won` is refused on a lead (a lead is moved there by a PATCH).
  A referrer is a person, and its primary contact holds their details:
  `person` is `{contact_id, email, phone, linkedin_url}` from that contact,
  and null on every other kind. Creating a referrer gives it a primary contact
  named after it. A `person`
  object on POST or PATCH (any of `email`, `phone`, `linkedin_url`) is written
  to that contact in the same save, renaming a referrer renames its own contact,
  and the contact cannot be deleted or stop being primary while another has
  not taken over. A referrer refuses `website`, `size`, `sector` and a
  `value_estimate` other than null (one stored before that rule stays until
  changed), and any other kind refuses `person` and a `works_at` other than null
  (422). Renaming a referrer renames only its own contact, the
  one made for it or the primary when it was refiled as a referrer, whichever contact is
  primary later. An empty `person` is the same as none. A PATCH may change
  `kind` among `lead`, `client` and `partner`, but never into or out of
  `referrer`: a referrer is a person and the others are companies, so that
  change is refused (422) and the record is left as it was.
  `GET /api/orgs` filters by `kind`, `status`, `owner`, `tag`, `q` (part of
  the name) and `won` (`true` keeps records ever moved to `won`, `false`
  those never were), and sorts by `sort`: `updated` (the default), `name`,
  `last_contact`, `value`, `won` (newest won first, the default when
  `won=true`) or `board` (the order people gave the cards of a stage by hand, top
  first; ask with one `kind`). The Pipeline's Won column asks for
  `kind=client&won=true`, which has no time limit.
- **Move on the board** (`POST /api/orgs/{id}/move`, `{updated_at, status, before, after}`):
  puts a card down in a stage, between two others, in one write, and answers with
  the organisation. `status` is always sent. `before` is the id of the card just
  under it and `after` of the one just above, each optional or null. It goes just above
  `before`; if that one is no longer in the stage, just under `after`; and with
  neither left, on top of a new stage, or where it was in its own. A new
  `status` is the same as a PATCH of it: `updated_at` is checked (409 with
  `current`), history records it and the core gets its event. A new place in
  the same stage changes no record: `updated_at` is neither checked nor moved
  on, and nothing goes in the history. A new record, and one whose stage or kind changed
  by a PATCH, goes on top of its column. Won is never ordered by hand, so a place there
  is ignored.
- **Contact** (`/api/orgs/{id}/contacts`, `/api/contacts/{id}`): `id`,
  `org_id`, `org_name`, `org_slug`, `name`, `role`, `email`, `phone`,
  `linkedin_url`, `notes`, `is_primary` (bool), `relationship` (or null),
  `preferred_channel` (how they want to be reached: one of meta's `channels`,
  or null; anything else is 422), `preferred_language` (the language to write to them in: one of meta's `languages`,
  `pt`, `en` or `fr`, or null; anything else is 422), `connector` (bool: starred as a key connector), `postal_address` (or null,
  up to 1000 characters), `is_referrer` (bool, read only: this is a referrer's
  own person), `created_at`, `updated_at`, `updated_by`. The list and the
  single contact return the same fields. POST and PATCH take `connector` and
  `postal_address`.
- **Key person** (`GET /api/people?q=`): a contact starred as a key connector,
  or a referrer's own person. `id`, `org_id`, `name`, `role`, `email`,
  `phone`, `linkedin_url`, `connector`, `postal_address`, `org_name`,
  `org_slug`, `referrer` (`{id, slug, name, status}` for a referrer's person,
  else null), `last_contact` (their newest log: one naming them, or for a
  referrer's person any log on the referrer; null if none) and
  `introduced_count` (the leads and clients their referrer introduced; 0 for
  everyone else). A to Z by name. `q` matches part of the name, role or
  organisation.
- **Thanks** (`GET /api/thanks?year=`, `PUT /api/thanks/{contact_id}/{year}`):
  a year's checklist, one item per key person, A to Z: `{person, thanks}`,
  where `person` is a key person and `thanks` is their row for that year or
  null. `year` defaults to this year in `BINDER_TZ`. A row is `id`,
  `contact_id`, `year`, `what` (up to 200 characters), `sent_on` (a date, or
  null), `note` (up to 2000), `created_at`, `updated_at`, `updated_by`; one
  per person and year. `PUT` creates or changes it, writing only the fields
  sent, and carries the row's `updated_at`, or null when there was none: a
  stale one gets 409 with `current`, the row or null. Someone who is not a key
  person is 422. A person who stops being key keeps their rows and leaves the
  list; deleting them deletes their rows.
- **Interaction** (`/api/orgs/{id}/interactions`, `/api/interactions/{id}`):
  `id`, `org_id`, `type` (one of meta's `interaction_types`: call, email, meeting, message or note),
  `happened_at`, `summary`, `next_step`,
  `next_step_due`, `contact_ids`, `author_email`, `created_at`, `updated_at`,
  `updated_by`, and `channel` (how it happened, or null; below).
- **Channel**: how a step or logged interaction happens, optional on POST and
  PATCH (null clears it) and returned wherever either is. Each type takes its
  own, from meta's `step_channels`: a call `phone` or `video`, a meeting
  `in_person`, a message `whatsapp`, `linkedin`, `sms` or `slack`; an email and
  a note take none. A video call is a `call`; a `meeting` is in person. A
  channel that does not fit the type is 422. A PATCH that changes the type and
  sends no channel keeps the stored one if it still fits, else clears it.
- **Planned step** (`POST /api/orgs/{id}/steps`, `PATCH` and `DELETE /api/steps/{id}`,
  `POST /api/steps/{id}/done`): something still to do for the record, several
  written ahead. `id`, `org_id`, `channel` (above), `type` (one of meta's `step_types`: call, email,
  meeting or message, never a note; a POST without one makes a `message`), `text` (up to 1000 characters, never empty
  on a POST or PATCH), `due` (a date, or null), `start_time` (`HH:MM` on the due
  day in BINDER_TZ, or null) and `duration_minutes` (1 to 1440, 30 when a time
  is given without one, null without a time), `contact_ids` (the people it is
  with, sorted; optional on POST and PATCH, a PATCH replaces the list, and every
  contact must belong to the organisation, 422 otherwise), `created_at`,
  `updated_at`, `updated_by`. A time goes with any type of step. A time needs a due date (422 otherwise), a length needs a time,
  and clearing the due date or the time clears what hangs on it. Ticking a step
  with a time logs the interaction at that day and time, not now, with the step's type, channel, text and `contact_ids`. The steps run dated before undated, earliest due first, then
  oldest, and the first is the record's next step: a write that changes which
  step that is, or its text or date, copies it into the organisation's
  `next_step` and `next_step_due` and moves the organisation's `updated_at`.
  POST answers 201 with the step, PATCH (with the step's `updated_at`, 409 with
  `current` when stale) answers the step, and DELETE answers 204. **Done**
  (`{updated_at}`, the step's) logs it and deletes it in one write, as for Mark
  done below, and answers the organisation. The organisation's own
  `next_step`, `next_step_due`, `next_step_time` (`HH:MM`), `next_step_type` and `next_step_channel`, on POST or PATCH, write its first step
  (time, type and channel left out stay as they are; `GET /api/steps/{id}` reads one):
  they change it, make one (a message) when there is none, and clearing both
  deletes it, so the step after it becomes the next. A step made from a due
  date alone has an empty `text`, cannot be marked done, and reads as a null
  `next_step`.
- **Suggested message** (`GET /api/suggestions?limit=`, `GET` and `POST /api/orgs/{id}/suggestions`,
  `POST /api/suggestions/{id}/dismiss` and `/sent`): text written for a record, waiting to
  be read and sent. Nothing sends it. `id`, `org_id`, `org_name`, `org_slug`, `contact_id` (a person
  of the organisation, or null; null again if they are deleted), `contact_name`, `step_id` (the planned step it was written for, or null: a message about the record, or
  its step ticked or deleted), `text`, `channel`
  (one of meta's `channels`, or null), `reason` (a line on why it is suggested now, or null), `draft`
  (true until the text is read), `state` (`open`, `sent` or `dismissed`), `created_at`, `updated_at`,
  `updated_by`. POST takes `text` (1 to 5000 characters, never empty) and optionally `contact_id`,
  `channel`, `reason` and `draft` (true unless given), answers 201 with the message, and is how an agent
  or a runner writes one (`suggestions.add()` in `binder/repo/suggestions.py` is the same write for
  code). The two lists give open messages only, newest first, the Overview's at most `limit` (default
  and most 100). The Overview leaves out the messages of a record that is closed (a lead that is lost, parked
  or dropped, a client that is past, a partner or referrer that is dropped); a paused record's show; they are kept, and
  show again when the record reopens. The per-record list gives all of its open messages. **Dismiss** and **Sent** take `{updated_at}`, the message's (409 with `current` when
  stale, or when it is no longer open), answer the message as it is now and leave its row. Sent also
  logs a `message` interaction, "Sent: <text>", with the contact, in the same write. Its `channel` is the step's when that step is still there and it fits a message, else the suggestion's when that fits (`whatsapp`, `linkedin`), else null.
- **Run suggestions** (`POST /api/suggestions/run`, `{org_id}` or `{}`): writes suggested messages in the background
  (the runner below) for that record (a lead, client, partner or referrer) in any state but closed (lost, parked, dropped, past: 422), or for every record the runner picks. For one record it writes a draft for each of its due message or email steps that has none; with none of those it writes one for the record itself. 202 with
  `{picked}`, the number it will write for; 200 `{picked: 0}` when nobody qualifies, in which case the AI is not
  touched; 503 with no AI; 409 while another run is going (the timer's too) and when the record asked for has
  an open message and no due step still without a draft, which is neither written nor sent to the AI again until it is dismissed or marked sent. The lock is taken before the 202,
  so a 202 means the run will happen. Any signed-in user or the
  core's token may call it. Messages are drafts by the person who called, and appear on the lists as they are written.
- **Status change** (`/api/orgs/{id}/status-history`): `id`, `org_id`,
  `from_status`, `to_status`, `at`, `by_email`.
- **Bench task** (`GET /api/orgs/{id}/work`, answering a **Work** record):
  a task tagged `[lead:: <slug>]` or `[ref:: binder:org/<slug>]` with that organisation's slug. `task_key`,
  `board`, `title`, `state` (`Done` for finished work, `Cancelled` for a
  cancelled one, otherwise the column it sits in), `done` (bool: finished work
  only), `cancelled` (bool: ticked and cancelled or archived in Bench), `done_on`
  (a date, or null: the day it was finished, or for a cancelled task the day it
  was cancelled), `due` (a date, or null), `assignee` (or null), `fetched_at`,
  `url` (the task on Bench). **Work**: `tasks` (a list of Bench tasks),
  `fetched_at` (null until the first read finishes, which the page shows as
  "Reading Bench..."), `error` (why the last refresh failed, or null) and
  `refreshing` (bool: a refresh is running now, and the page asks again every
  few seconds for up to 20 seconds). The route answers from the cache at once
  and, when the cache is stale, starts a refresh in the background. It is 404
  when Bench is off.
- **Research** (`/api/orgs/{id}/research` and `/api/contacts/{id}/research`
  list a record's runs, newest first; `/api/research/{id}` is one run): `id`,
  `org_id`, `contact_id` (null for an organisation's own brief), `status`
  (`running`, `done` or `failed`), `brief` (null until done), `sources` (a
  list of `{url, title}`), `model`, `input_tokens`, `output_tokens`,
  `web_searches`, `cost_usd` (US dollars, or null for a model with no listed
  price), `error` (why it failed), `run_at`, `finished_at`, `author_email`.
  A `brief` has `overview`, `what_they_do`, `size_and_funding`, `people` (each
  `{name, role, contact_id, why}`, where `contact_id` is null for someone not
  yet in Binder), `recent_news` (each `{headline, date, url}`),
  `likely_needs`, `offdesk_angle` and `open_questions`.
  `POST` to either list starts a run and answers 202 with the running row. A
  record can have one run going at a time: a second `POST` gets 409 with
  `current`, the running row. Poll until `status` is no longer `running`.

A record's `kind` is `lead`, `client`, `partner` or `referrer`, and only
organisations have one. Leads and clients are the pipeline. A partner is an
organisation OFFDESK has or seeks an agreement with; a referrer is a person who
passes work on for a fee, kept as an organisation named after them. Partners
and referrers never appear in activity, appear in needs attention only when
their next step is overdue, and the Pipeline asks for leads only.
`introduced_by_id` may be set, on create or PATCH, only on a lead or client, and
only to a partner or referrer other than itself; anything else is 422.

A PATCH with a different `kind` refiles the record, so one filed as the wrong
kind can be fixed, as long as it stays on its side of the person/company line:
lead, client and partner move among themselves, and a referrer stays a referrer
(anything else is 422, with a sentence saying why). It takes the new kind's
first status (`lead`, `active` for a client, `identified` for a partner), or
the `status` sent in the same PATCH if that is one of the new kind's, and
status history records the move. Becoming a partner clears
`introduced_by_id`. A partner that becomes a lead or client stops introducing:
the records it introduced lose their link, and their `updated_at` moves on.

**Mark done** (`POST /api/orgs/{id}/next-step/done`, `{updated_at}`, the
organisation's): in one write, logs the first planned step as an interaction
of the step's type and channel (a `message` for every step carried over by migration 014, since 018 turned the notes into messages)
with the summary `<next step>` (its text, with no prefix), dated now and authored by the caller,
and deletes it, so the step after it, if any, becomes `next_step` and
`next_step_due`. Answers the organisation. A stale `updated_at` is 409 with
`current`, and a record with no next step is 422.

### Calendar feeds

Two kinds of read-only iCalendar feed, to subscribe to in Apple Calendar or Infomaniak, which cannot sign in. Each
is at `/feeds/<token>.ics`, outside the sign-in (nginx lets exactly that path through), and the token is an HMAC of
the feed's id (`actions:<email>`, or `meetings`) under `BINDER_FEED_SECRET`, so nothing is stored. Unset, or a wrong
token, is a plain 404. `GET /api/feeds/links` (signed in) gives `{enabled, actions, meetings}`: the caller's own
Actions address, and the shared Meetings one. A person never receives anyone else's Actions address.

In both feeds a video call (a `call` with the `video` channel) counts as a meeting. A call with no channel does not.

- **Actions**, one per owner: every open step on that person's records, all kinds, except meetings and video calls on
  leads and clients (those are in Meetings), as an event on its due date. A step with a `start_time` is timed for its
  `duration_minutes` in BINDER_TZ; one without a time is all-day on its due date. Undated steps are left out. Title `<Verb> <person>`, description the step's
  text, then the record's address.
- **Meetings**, shared: open meeting and video call steps, and logged meetings and video calls, on leads and clients, from 180 days ago on. A step
  with a `start_time` is timed for its `duration_minutes` in BINDER_TZ, one without is all-day, and a logged meeting
  is 30 minutes from when it happened. Title `<Verb> <person>`, description the step's text (the logged
  meeting's summary), then the record's address.

Every title is `<Verb> <person>`, always in English, built by `title()` in `binder/repo/steps.py`: the verb is the
type's (Call, Email, Message, Meeting), or the channel's words when there is one (Phone call, Video call, In-person
meeting, WhatsApp message, LinkedIn message, Text message, Slack message), the person the step's first attached contact, else the organisation's primary
contact, else the organisation's name. The Calendar page shows the same words (the `title` of each item below).

Feed links and the record links inside the feeds are built from `BINDER_PUBLIC_URL` (for example
`https://os.offdesk.io/binder`, so a feed is at `https://os.offdesk.io/binder/feeds/<token>.ics`). Without it they
use the request's own Host header, which a caller can set, so the server sets it. Events have stable UIDs (`step-<id>@binder`, `interaction-<id>@binder`) and the calendars ask to be refreshed every
15 minutes. Changing the secret changes every address.

### Feed items

Search, timeline and activity return items, not records. On an item, `kind` is
what the item is, and the pair (`kind`, `id`) identifies it: an interaction and
a status change can share an `id`.

- **Search** (`/api/search?q=`): `kind` (`org`, `contact`, `interaction` or
  `research`), `id`, `org_id`, `org_name`, `org_slug`, `org_status` (the organisation's current status), `org_kind`, `title`, `snippet`
  (each match wrapped in the control characters `\u0002` and `\u0003`), and
  `contact_id`: the person a research brief is about, null otherwise, and
  `key_person` (bool): a contact hit for a key person.
- **Timeline** (`/api/orgs/{id}/timeline`) and **activity**
  (`/api/activity?limit=`): `kind` (`interaction` or `status`), `id`,
  `org_id`, `at`, `by_email`. Interaction items add `type`, `channel` and `summary`;
  status items add `from_status` and `to_status`. A timeline also has `bench`
  items, one per finished Bench task (a cancelled task is not finished work and
  is not listed): `kind`, `id` (the task key), `title`, `at` (the done date at
  midnight UTC), `by_email` (always null, since a Bench `to:` is not always an
  email) and `url`. Timeline interaction items
  also carry the interaction's other fields; activity items carry `org_name`
  and `org_slug`.
- **Trends** (`/api/trends?since=&by=`): the Overview's charts. `by` is `day`
  (default) or `week` (Monday first); `since` is `YYYY-MM-DD`, and without it
  the counts start at the oldest status change or interaction (ten years at
  most). Days are days in `BINDER_TZ`. The answer is `by`, `buckets` (the first
  day of each, oldest first, up to today) and series with one number per bucket,
  zeros included: `leads.won` (records that reached `won`, once per bucket each)
  and `leads.forward` (lead moves to a later stage); `introducers.partner` and
  `introducers.referrer` (their moves to a later status); `interactions.total`
  and one series per interaction type, every kind of record. A move to `paused`,
  `lost`, `parked` or `dropped` is never forward, and a change of kind is not a
  move. The first week can start before `since`, and counts nothing dated before
  it.
- **Calendar** (`/api/calendar?from=&to=`): the Calendar page. `from` and `to`
  are `YYYY-MM-DD`, both included, at most 366 days apart, in the years 1900 to
  2999; anything else is 422. Days are days in `BINDER_TZ`. The answer is
  `today` (the date now there), `items` and `undated`. `items` holds one item
  per planned step whose `due` is in the range (`kind` `next_step`, `id` the
  step's, with its `type`, `channel`, `text`, `start_time`, `duration_minutes` and
  `contact_ids`; `at` null) and every interaction that happened in it (`kind`
  `interaction`, `id` the interaction's, with its `type`, `channel` and `at`), on records
  of every kind. Each has `date` (its day), `text`, `title` (`<Verb> <person>`, as in the feeds), `org_id`, `org_name`,
  `org_slug`, `owner_email` (the organisation's) and `updated_at` (the step's
  own, or the interaction's own: what a change to it must send back) and
  `overdue` (bool: true for a step due before today, unless its record is
  a lead still in `lead`, or is `lost`, `parked` or `dropped`; the page labels
  those Overdue, and fades only interactions before today). `undated` lists
  every step with no due date, by organisation name A to Z, with the
  organisation's fields and the step's `id`, `type`, `channel`, `text`, `title`, `contact_ids` and
  `updated_at`.
  On a desktop the page drags a card to another day, past days included: a next
  step does `PATCH /api/steps/{id}` with `due`, a logged interaction
  `PATCH /api/interactions/{id}` with `happened_at` on the new day at the same
  time of day; both send the item's `updated_at`. The phone's list does not drag.
  Oldest day first, next steps before interactions, then by time and name.
  `undated` is every next step with no due date, whatever the range, A to Z:
  `org_id`, `org_name`, `org_slug`, `owner_email` and `text`.
- **Upcoming steps** (`/api/steps/upcoming?limit=10`): the Overview's Next steps.
  Open planned steps, overdue first, then soonest due, undated last, at most
  `limit` (default 10, 1 to 50). Steps on a record the calendar never calls
  overdue (a lead still in `lead`, or `lost`, `parked` or `dropped`) are left
  out. Each has `id`, `type`, `text` (can be empty), `due` (or null), `contact_ids`, `org_id`,
  `org_name`, `org_slug` and `overdue` (bool: due before today).
- **Needs attention** (`/api/attention`): `{org, reasons}`, where `org` is an
  organisation and `reasons` is a list of `overdue`, `quiet` and `stuck`. It
  holds records left hanging: leads in `contacted`, `in_conversation`
  or `proposal_sent` with no interaction in 14 days (`quiet`) or no stage change
  in 30 (`stuck`), and any lead past the first stage, client, partner or referrer
  whose next step is overdue (`overdue`, the only reason a partner or referrer
  gets). Leads still in `lead` (the backlog) never appear, and neither does a
  lead or partner that is `lost`, `parked` or `dropped`. After the
  organisations come, A to Z, `{contact, reasons: ["quiet_connector"]}` for each key
  person with no log in 90 days (counted from when they were added if they have
  none), where `contact` is a key person as `/api/people` lists them. A
  referrer's person counts only while the referrer is `active`; a starred
  contact always does.

### Summarise

`POST /api/summarise` with `{org_id, text}` turns pasted text into the fields
of a log entry: `{summary, type, happened_at, next_step, next_step_due,
contact_ids}`. It saves nothing. Values the model got wrong are dropped:
`type` falls back to `note`, dates that do not parse are null, and
`contact_ids` keeps only that organisation's people. A failed AI call is 502.

### Suggestion runner

`python -m binder.suggest` (`binder/suggest.py`) writes draft messages into the
suggested messages, and sends nothing. It picks with plain SQL first and builds
the AI only when it has picked something, so a run with nothing to write costs
nothing. Two things get a draft. Every planned step of type message or email
that is due today or overdue gets its own, on a lead (the first stage too), an
active or paused client, or a partner or referrer that is not dropped. Calls,
meetings and the closed statuses (lost, parked, dropped, past) get none. The
draft is written for that step, from its description and its contact, and the
step is linked to it (`suggested_messages.step_id`, migration 022), so a step
gets one draft ever, even after it is sent or dismissed. When the step has a channel, the draft is stored with it
in place of the AI's choice (null for `sms` and `slack`, which a suggestion cannot hold). Ticking or deleting the
step keeps the message and clears the link. Drafts that predate the link are tied
to their record's first step when it was a due message or email then, so that
step is not written for again. The second thing is the nudge: a lead in
`contacted`, `in_conversation` or `proposal_sent` that nothing has been logged
with for 14 days, unless it has a due message or email step still without a draft, which gets its own. It is left out when it has an open
suggestion, or had one (open, sent or dismissed) and neither it nor its log has
changed since. A run writes at most 10 drafts, the most overdue first, and stops
at the first AI failure. Each run is a row in `suggest_runs` (picked, written,
model, tokens, error), priced like research runs.

Only one run goes at a time, whether the timer or the API starts it: both take a lock
file beside the database (`<BINDER_DB>.suggest.lock`) as well as an in-process lock. The
API answers 409 when it cannot get it, and the timer exits 0 and logs that it skipped. A
run that fails on one record (the AI, or the write after it) stops there, is still recorded
in `suggest_runs` with the tokens spent, and shows its error.

`deploy/binder-suggest.timer` starts it every hour on the hour, Lisbon time,
and the runner skips every hour outside its window, weekdays at 08:00, 10:00,
12:00, 14:00, 16:00 and 18:00 in `BINDER_TZ`, since a unit file cannot read the
setting. `--force` skips the window, `--cap` and `--stale-days` change the two
numbers. `POST /api/suggestions/run` runs it for one record or for all. The
units go in with `setup-server.sh --apply` like the backup's. Create email draft
is not built.

### Vocabularies

`GET /api/meta` returns `kinds`, `lead_statuses`, `open_lead_statuses`,
`client_statuses`, `partner_statuses`, `referrer_statuses`,
`interaction_types` (call, email, meeting, message, note: what a logged interaction can be), `step_types` (the same without note: what a planned step can be), `step_channels` (each type's channels, an empty list for email and note), `relationships`, `channels`, `languages` (pt, en, fr: what a contact can be written to in) and `sectors`, from
`binder/statuses.py`, and `owners`, a list of `{email, name}` from
`BINDER_OWNERS`. `ai` is true when the server can run research and summarise; when it is false, those routes answer 503. `bench` is true when Bench is connected; when it is false, the work route answers 404 and the Work section is hidden. Status moves are unordered within a kind: a lead can go
to any lead status (`dropped` closes a lead we decided not to pursue), a client to any client status. Moving a lead to `won` makes
it an active client, and a client never goes back to a lead through a status.
A partner moves freely between `identified`, `contacted`, `in_talks`, `terms_sent`,
`active`, `paused` and `dropped`, and a referrer between the same steps without
`terms_sent`.

### A person's data

- **Export** (`GET /api/subject?email=`): `{email, contacts, interactions,
  research}`. `contacts` is every contact with that email (any case, on any
  organisation), each as a Contact with its `thanks` rows; `interactions` is
  every interaction naming one of them; `research` is every research brief
  about one of them.
- **Erase** (`POST /api/subject/erase`, `{email, confirm: true}`; without
  `confirm: true` it is 422 and nothing changes): each such contact is
  renamed `Erased`, loses its role, email, phone, LinkedIn, postal address,
  relationship and star, and its notes say when it was erased; its thanks
  rows lose `what` and `note`; its research briefs are deleted; each
  interaction naming one of them keeps its type and date, and its summary
  becomes a line saying when it was erased, with no next step; events for the
  core that name them are dropped. It runs with SQLite's `secure_delete` on
  and optimises the search index afterwards. Answers `{contacts,
  interactions, research}`, the numbers erased. One line in `erasures` keeps
  when, by whom and how many, never the data. An email nobody has changes
  nothing. Not erased (known gaps until the core's step 7): a referrer kept
  as an organisation named after the person, the person named in free text
  elsewhere, and copies outside the live database (nightly copies for 30
  days, the copies taken before each deploy and migration).
- Both need a signed-in team member, or the core's token for someone in
  `BINDER_ADMINS` acting through the PA (`agent` is `pa`); an agent's token,
  or an admin's routine or own agent, is 403. An email without `@` is 422.

### Saves and errors

Every PATCH carries the `updated_at` it loaded. A stale one gets 409.

Every error body has `detail`, a sentence to show people:

- 401 not signed in, or a bad or expired core token; 403 wrong team or
  missing `X-Binder`; 404 not found.
- 409: a stale save adds `current`, the record as it is now.
- 422: a broken rule. Request validation adds `errors`, a list of
  `{loc, msg, type}`, and `detail` joins them as `field: message`.

## Importing the Leads bucket

A one-off move of the `work` board's **Leads** bucket into Binder, in two steps
(the same Bench settings as above, plus `BINDER_DB`):

```
python -m scripts.import_from_bench plan [--out import-plan.csv]
python -m scripts.import_from_bench apply import-plan.csv --by you@example.com [--links import-links.json]
```

`plan` writes `import-plan.csv`, one row per Leads task. Edit it before
applying: give two rows the same slug to merge them into one organisation,
clear a slug to skip a task, and correct the name, status and owner. `apply`
creates the organisations, adds one note per task with its notes and
sub-steps, and writes `import-links.json`. Running `apply` again adds nothing
twice. Binder never writes `todo.md`, so the last step is: ask the PA to add
`[lead:: <slug>]` to each task listed in `import-links.json`, on the work
board.

`import-plan.csv` and `import-links.json` hold real names and are git-ignored.
