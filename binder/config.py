"""Runtime settings, read from the environment.

BINDER_AUTH unset or empty is local development: one fixed identity, no
sign-in. BINDER_AUTH=header is the server behind nginx and the Offdesk
sign-in, which passes X-Offdesk-* headers. Any other value refuses to start,
so a typo cannot leave the app open. Binder always listens on loopback only:
dev mode has no sign-in at all, and the header mode's headers are only
trustworthy when nginx is the only caller. Header mode also needs BINDER_DB
set explicitly to an absolute path.
BINDER_WEB is the built frontend folder (default: web/dist in the repo).
BINDER_AI picks what answers research and summarise: anthropic (the default
when ANTHROPIC_API_KEY is set), fake (canned answers for local development
and tests, refused in header mode) or off (the default without a key).
BINDER_BENCH_TOKEN is Binder's sign-in token for reading the Bench board
named by BINDER_BENCH_BOARD (default work) at BINDER_BENCH_URL (default
https://bench.offdesk.io). BINDER_BENCH_FILE reads a todo.md from disk
instead, for local development and tests only. Either one needs
BINDER_BENCH_CORE, the core folder of a Bench checkout, whose todo.py
parses the board. With neither, Bench is off.
BINDER_OWNERS lists who an organisation can be handled by, as
`email=Name` pairs separated by commas. It is kept out of the repo, since the
names are real people's. Unset, the list is empty and only "nobody" can be
chosen.
BINDER_CORE_TOKEN_KEY is the Offdesk core's token key (the same hex as the
core's CORE_TOKEN_KEY, at least 64 hex digits). Set, a request carrying the
core's signed token as `Authorization: Bearer` acts for the person or agent
it names (binder/auth.py); unset, tokens are refused.
BINDER_ADMINS lists, by email and separated by commas, who may export or
erase what Binder holds about one person (binder/api/subject.py) through the
core's token. Signed-in team members may do it through Binder's own app.
BINDER_CORE_HOOK_URL is where Binder tells the core that something happened
(a lead moved, a client won), signed with BINDER_CORE_HOOK_SECRET
(binder/hooks.py). Unset, no events are kept or sent.
BINDER_PUBLIC_URL is the address people reach Binder at, for example https://os.offdesk.io/binder when the core's
nginx serves it under a path. Feed links and the record links inside the feeds are built from it. Unset, they fall
back to the request's own Host header, which a caller can forge, so set it on the server.
BINDER_FEED_SECRET (32 characters or more) is what the calendar feeds' secret addresses are derived from
(binder/repo/calfeeds.py). Unset, the feeds answer 404 and the app shows no links.
"""

import os
import zoneinfo
from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping, Tuple
from urllib.parse import urlsplit

LOOPBACK = ("127.0.0.1", "::1")
AI_MODES = ("anthropic", "fake", "off")
DEFAULT_WEB = str(Path(__file__).resolve().parent.parent / "web" / "dist")


class ConfigError(Exception):
    pass


@dataclass(frozen=True)
class Settings:
    auth: str
    db_path: str
    host: str
    port: int
    team: str
    tz: str = "Europe/Lisbon"  # the zone that decides what "today" is
    web_dir: str = DEFAULT_WEB  # the built frontend, see binder/web.py
    ai: str = "off"  # anthropic, fake or off; see binder/ai.py
    bench_url: str = "https://bench.offdesk.io"
    bench_token: str = field(default="", repr=False)  # a secret: kept out of repr and logs
    bench_board: str = "work"
    bench_core: str = ""  # the core/ folder of a Bench checkout, for todo.py
    bench_file: str = ""  # a todo.md to read instead of Bench, for local development
    owners: Tuple[Tuple[str, str], ...] = ()  # (email, name) pairs a record can be handled by
    core_token_key: bytes = field(default=b"", repr=False)  # a secret: checks the core's tokens; empty is off
    admins: Tuple[str, ...] = ()  # who may export and erase through the core's token
    hook_url: str = ""  # the core's webhook for Binder's events; empty is off
    hook_secret: str = field(default="", repr=False)  # a secret: signs those events
    public_url: str = ""  # where people reach Binder, no trailing slash: the base of feed links and record links in feeds
    feed_secret: str = field(default="", repr=False)  # a secret: the calendar feeds' addresses derive from it; empty is off


def parse_owners(raw: str) -> Tuple[Tuple[str, str], ...]:
    out = []
    for part in raw.split(","):
        if not part.strip():
            continue
        email, sep, name = part.partition("=")
        email, name = email.strip().lower(), name.strip()
        if not sep or "@" not in email or not name:
            raise ConfigError("BINDER_OWNERS needs email=Name pairs separated by commas, not %r." % part.strip())
        if email in (e for e, _ in out):
            raise ConfigError("BINDER_OWNERS names %s twice." % email)
        out.append((email, name))
    return tuple(out)


def parse_token_key(raw: str) -> bytes:
    if not raw:
        return b""
    try:
        key = bytes.fromhex(raw.strip())
    except ValueError:
        raise ConfigError("BINDER_CORE_TOKEN_KEY must be hex, the same as the core's CORE_TOKEN_KEY.")
    if len(key) < 32:
        raise ConfigError("BINDER_CORE_TOKEN_KEY must be at least 32 bytes (64 hex digits).")
    return key


def parse_admins(raw: str) -> Tuple[str, ...]:
    out = []
    for part in raw.split(","):
        email = part.strip().lower()
        if not email:
            continue
        if "@" not in email:
            raise ConfigError("BINDER_ADMINS needs emails separated by commas, not %r." % part.strip())
        if email not in out:
            out.append(email)
    return tuple(out)


def check_hook_url(url: str, secret: str) -> str:
    if not url:
        return ""
    parts = urlsplit(url)
    loopback = parts.scheme == "http" and parts.hostname in LOOPBACK
    if not (parts.scheme == "https" or loopback):
        raise ConfigError("BINDER_CORE_HOOK_URL must be https (or loopback).")
    if not secret:
        raise ConfigError("BINDER_CORE_HOOK_URL needs BINDER_CORE_HOOK_SECRET, the secret the core's webhook checks.")
    return url


def check_public_url(raw: str) -> str:
    raw = raw.strip().rstrip("/")
    if not raw:
        return ""
    parts = urlsplit(raw)
    loopback = parts.scheme == "http" and parts.hostname in LOOPBACK
    if not ((parts.scheme == "https" or loopback) and parts.hostname) or parts.query or parts.fragment:
        raise ConfigError("BINDER_PUBLIC_URL must be an https address like https://os.offdesk.io/binder.")
    return raw


def check_feed_secret(raw: str) -> str:
    raw = raw.strip()
    if raw and len(raw) < 32:
        raise ConfigError("BINDER_FEED_SECRET must be at least 32 characters, for example `openssl rand -hex 32`.")
    return raw


def load_settings(env: Mapping[str, str]) -> Settings:
    auth = env.get("BINDER_AUTH", "")
    if auth not in ("", "header"):
        raise ConfigError("BINDER_AUTH=%r is not a known mode; use 'header' or leave it unset." % auth)
    host = env.get("BINDER_HOST", "127.0.0.1")
    if host not in LOOPBACK:
        raise ConfigError("Binder listens on loopback only (127.0.0.1 or ::1), not %s." % host)
    raw_port = env.get("BINDER_PORT", "8770")
    try:
        port = int(raw_port)
    except ValueError:
        raise ConfigError("BINDER_PORT=%r is not a number" % raw_port)
    db_path = env.get("BINDER_DB", "binder.db")
    if auth == "header" and not ("BINDER_DB" in env and os.path.isabs(db_path)):
        raise ConfigError("BINDER_AUTH=header needs BINDER_DB set to an absolute path.")
    tz = env.get("BINDER_TZ", "Europe/Lisbon")
    try:
        zoneinfo.ZoneInfo(tz)
    except (zoneinfo.ZoneInfoNotFoundError, ValueError):
        raise ConfigError("BINDER_TZ=%r is not a known time zone" % tz)
    ai = env.get("BINDER_AI", "")
    if ai not in ("",) + AI_MODES:
        raise ConfigError("BINDER_AI=%r is not a known mode; use anthropic, fake or off." % ai)
    if not ai:
        ai = "anthropic" if env.get("ANTHROPIC_API_KEY") else "off"
    if ai == "anthropic" and not env.get("ANTHROPIC_API_KEY"):
        raise ConfigError("BINDER_AI=anthropic needs ANTHROPIC_API_KEY.")
    if ai == "fake" and auth == "header":
        raise ConfigError("BINDER_AI=fake is for local development and tests, not the server.")
    bench_token = env.get("BINDER_BENCH_TOKEN", "")
    bench_file = env.get("BINDER_BENCH_FILE", "")
    bench_core = env.get("BINDER_BENCH_CORE", "")
    bench_url = env.get("BINDER_BENCH_URL", "https://bench.offdesk.io").rstrip("/")
    if bench_file and auth == "header":
        raise ConfigError("BINDER_BENCH_FILE is for local development and tests, not the server.")
    if bench_token or bench_file:
        if not bench_core:
            raise ConfigError("Reading Bench needs BINDER_BENCH_CORE, the core folder of a Bench checkout.")
        if not os.path.isfile(os.path.join(bench_core, "todo.py")):
            raise ConfigError("BINDER_BENCH_CORE=%r has no todo.py." % bench_core)
    if bench_token:
        parts = urlsplit(bench_url)
        loopback = parts.scheme == "http" and parts.hostname in LOOPBACK  # literal addresses only
        if not (parts.scheme == "https" or loopback):
            raise ConfigError("BINDER_BENCH_URL must be https (or loopback), so the token is never sent in clear.")
    return Settings(
        auth=auth,
        db_path=db_path,
        host=host,
        port=port,
        team=env.get("BINDER_TEAM", "offdesk"),
        tz=tz,
        web_dir=env.get("BINDER_WEB", DEFAULT_WEB),
        ai=ai,
        bench_url=bench_url,
        bench_token=bench_token,
        bench_board=env.get("BINDER_BENCH_BOARD", "work"),
        bench_core=bench_core,
        bench_file=bench_file,
        owners=parse_owners(env.get("BINDER_OWNERS", "")),
        core_token_key=parse_token_key(env.get("BINDER_CORE_TOKEN_KEY", "")),
        admins=parse_admins(env.get("BINDER_ADMINS", "")),
        hook_url=check_hook_url(env.get("BINDER_CORE_HOOK_URL", ""), env.get("BINDER_CORE_HOOK_SECRET", "")),
        hook_secret=env.get("BINDER_CORE_HOOK_SECRET", ""),
        public_url=check_public_url(env.get("BINDER_PUBLIC_URL", "")),
        feed_secret=check_feed_secret(env.get("BINDER_FEED_SECRET", "")),
    )
