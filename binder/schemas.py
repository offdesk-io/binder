"""Request bodies. Responses are plain dicts from binder/repo."""

import datetime
import re
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


def iso_date(v: Optional[str]) -> Optional[str]:
    """A due date is a plain YYYY-MM-DD day, or None to clear it."""
    if v is None:
        return v
    try:
        datetime.date.fromisoformat(v)
    except ValueError:
        raise ValueError("must be a date like 2026-11-20")
    return v


def iso_datetime(v: Optional[str]) -> Optional[str]:
    """An ISO 8601 date-time with a 'T' and a time zone (a trailing Z means UTC).
    Returned as UTC with microseconds, the same shape as db.now(), so stored
    times sort correctly as text."""
    if v is None:
        return v
    try:
        if "T" not in v:
            raise ValueError
        d = datetime.datetime.fromisoformat(v[:-1] + "+00:00" if v.endswith("Z") else v)
        if d.tzinfo is None:
            raise ValueError
    except ValueError:
        raise ValueError("must be an ISO 8601 date-time with a time zone, like 2026-11-01T10:00:00+00:00")
    return d.astimezone(datetime.timezone.utc).isoformat(timespec="microseconds")


def lower_email(v: Optional[str]) -> Optional[str]:
    return v.strip().lower() if v is not None else v


def web_url(v: Optional[str]) -> Optional[str]:
    """A website or profile address: http(s), or bare like example.com."""
    if v is None:
        return v
    s = v.strip()
    has_scheme = re.match(r"^[a-z][a-z0-9+.-]*:", s, re.I) and not re.match(r"^[^/:]+:\d+(/|$)", s)
    if has_scheme and not re.match(r"^https?://", s, re.I):
        raise ValueError("must be an http or https address")
    return v


def blank_to_none(v: Optional[str]) -> Optional[str]:
    """An empty or all-space value is stored as null, so a cleared field reads as unset."""
    return v if v is None or v.strip() else None


PHONE_MAX = 50


def not_null(v):
    if v is None:
        raise ValueError("cannot be null")
    return v


def clock_time(v: Optional[str]) -> Optional[str]:
    """HH:MM, 24 hours, in the team's time zone."""
    if v is None:
        return v
    if not re.fullmatch(r"([01][0-9]|2[0-3]):[0-5][0-9]", v):
        raise ValueError("must be a time like 14:30")
    return v


class PersonFields(_Body):
    """A referrer's own contact details, kept on its primary contact."""
    email: Optional[str] = None
    phone: Optional[str] = None
    linkedin_url: Optional[str] = None

    _email = field_validator("email")(lower_email)
    _linkedin = field_validator("linkedin_url")(web_url)


class OrgCreate(_Body):
    name: str = Field(min_length=1, max_length=200)
    slug: Optional[str] = None
    kind: str = "lead"
    status: Optional[str] = None
    website: Optional[str] = None
    sector: Optional[str] = None
    size: Optional[str] = None
    location: Optional[str] = None
    phone: Optional[str] = Field(default=None, max_length=PHONE_MAX)
    owner_email: Optional[str] = None
    source: Optional[str] = None
    value_estimate: Optional[float] = Field(default=None, allow_inf_nan=False, ge=0)
    tags: List[str] = []
    summary: Optional[str] = None
    next_step: Optional[str] = None
    next_step_due: Optional[str] = None
    next_step_time: Optional[str] = None   # HH:MM, the first step's start time
    next_step_type: Optional[str] = None   # the first step's type (call, email, meeting, message)
    next_step_channel: Optional[str] = None  # how it happens, one of its type's channels; null clears it
    introduced_by_id: Optional[int] = None
    works_at: Optional[str] = None
    person: Optional[PersonFields] = None

    _due = field_validator("next_step_due")(iso_date)
    _step_time = field_validator("next_step_time")(clock_time)
    _step_type = field_validator("next_step_type")(not_null)
    _owner = field_validator("owner_email")(lower_email)
    _site = field_validator("website")(web_url)
    _phone = field_validator("phone", "works_at")(blank_to_none)


class OrgMove(_Body):
    """A card put down on the board: its stage, and the cards it was put between, by id."""
    updated_at: str
    status: str
    before: Optional[int] = None  # the card just under it
    after: Optional[int] = None   # the card just above it


class OrgPatch(_Body):
    updated_at: str
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    kind: Optional[str] = None
    status: Optional[str] = None
    website: Optional[str] = None
    sector: Optional[str] = None
    size: Optional[str] = None
    location: Optional[str] = None
    phone: Optional[str] = Field(default=None, max_length=PHONE_MAX)
    owner_email: Optional[str] = None
    source: Optional[str] = None
    value_estimate: Optional[float] = Field(default=None, allow_inf_nan=False, ge=0)
    tags: Optional[List[str]] = None
    summary: Optional[str] = None
    next_step: Optional[str] = None
    next_step_due: Optional[str] = None
    next_step_time: Optional[str] = None   # HH:MM, the first step's start time; null clears it
    next_step_type: Optional[str] = None   # the first step's type (call, email, meeting, message)
    next_step_channel: Optional[str] = None  # how it happens, one of its type's channels; null clears it
    introduced_by_id: Optional[int] = None
    works_at: Optional[str] = None
    person: Optional[PersonFields] = None

    _name = field_validator("name", "kind")(not_null)
    _due = field_validator("next_step_due")(iso_date)
    _step_time = field_validator("next_step_time")(clock_time)
    _step_type = field_validator("next_step_type")(not_null)
    _owner = field_validator("owner_email")(lower_email)
    _site = field_validator("website")(web_url)
    _phone = field_validator("phone", "works_at")(blank_to_none)


class NextStepDone(_Body):
    updated_at: str


def has_words(v: Optional[str]) -> Optional[str]:
    if v is not None and not v.strip():
        raise ValueError("cannot be empty")
    return v


def minutes(v: Optional[int]) -> Optional[int]:
    if v is not None and not 1 <= v <= 1440:
        raise ValueError("must be between 1 and 1440 minutes")
    return v


class StepCreate(_Body):
    """A planned step. Its type is one of the step types (call, email, meeting, message), a message unless given. `start_time` and
    `duration_minutes` (30 when a time is given without one) only go with a `due` date."""
    type: str = "message"
    channel: Optional[str] = None
    text: str = Field(min_length=1, max_length=1000)
    due: Optional[str] = None
    start_time: Optional[str] = None
    duration_minutes: Optional[int] = None
    contact_ids: List[int] = []

    _text = field_validator("text")(has_words)
    _due = field_validator("due")(iso_date)
    _time = field_validator("start_time")(clock_time)
    _mins = field_validator("duration_minutes")(minutes)


class StepPatch(_Body):
    updated_at: str
    type: Optional[str] = None
    channel: Optional[str] = None
    text: Optional[str] = Field(default=None, min_length=1, max_length=1000)
    due: Optional[str] = None
    start_time: Optional[str] = None
    duration_minutes: Optional[int] = None
    contact_ids: Optional[List[int]] = None

    _required = field_validator("type", "text", "contact_ids")(not_null)
    _text = field_validator("text")(has_words)
    _due = field_validator("due")(iso_date)
    _time = field_validator("start_time")(clock_time)
    _mins = field_validator("duration_minutes")(minutes)


class StepDone(_Body):
    updated_at: str


class SuggestionAdd(_Body):
    """A suggested message for the organisation. `contact_id` is one of its people, `channel` one of meta's channels,
    `reason` a line on why it is suggested now, and `draft` says the text has not been read yet (the default)."""
    text: str = Field(min_length=1, max_length=5000)
    contact_id: Optional[int] = None
    channel: Optional[str] = None
    reason: Optional[str] = Field(default=None, max_length=500)
    draft: bool = True

    _text = field_validator("text")(has_words)


class SuggestionClose(_Body):
    updated_at: str


class SuggestionRun(_Body):
    """`org_id` writes for that record (a lead, client, partner or referrer); left out, for every one the runner would pick."""
    org_id: Optional[int] = None


class ContactCreate(_Body):
    name: str = Field(min_length=1, max_length=200)
    role: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    linkedin_url: Optional[str] = None
    notes: Optional[str] = None
    is_primary: bool = False
    relationship: Optional[str] = None
    preferred_channel: Optional[str] = None
    preferred_language: Optional[str] = None
    connector: bool = False
    postal_address: Optional[str] = Field(default=None, max_length=1000)

    _email = field_validator("email")(lower_email)
    _linkedin = field_validator("linkedin_url")(web_url)


class ContactPatch(_Body):
    updated_at: str
    name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    role: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    linkedin_url: Optional[str] = None
    notes: Optional[str] = None
    is_primary: Optional[bool] = None
    relationship: Optional[str] = None
    preferred_channel: Optional[str] = None
    preferred_language: Optional[str] = None
    connector: Optional[bool] = None
    postal_address: Optional[str] = Field(default=None, max_length=1000)

    _name = field_validator("name", "connector")(not_null)
    _email = field_validator("email")(lower_email)
    _linkedin = field_validator("linkedin_url")(web_url)


class InteractionCreate(_Body):
    type: str
    channel: Optional[str] = None
    summary: str = Field(min_length=1)
    happened_at: Optional[str] = None
    next_step: Optional[str] = None
    next_step_due: Optional[str] = None
    contact_ids: List[int] = []

    _when = field_validator("happened_at")(iso_datetime)
    _due = field_validator("next_step_due")(iso_date)


class InteractionPatch(_Body):
    updated_at: str
    type: Optional[str] = None
    channel: Optional[str] = None
    summary: Optional[str] = Field(default=None, min_length=1)
    happened_at: Optional[str] = None
    next_step: Optional[str] = None
    next_step_due: Optional[str] = None
    contact_ids: Optional[List[int]] = None

    _required = field_validator("type", "summary", "happened_at")(not_null)
    _when = field_validator("happened_at")(iso_datetime)
    _due = field_validator("next_step_due")(iso_date)


class ThanksPut(_Body):
    """Creates or changes one person's thanks for one year. `updated_at` is the
    row's as it was loaded, left out (or null) when there was no row yet."""
    updated_at: Optional[str] = None
    what: Optional[str] = Field(default=None, max_length=200)
    sent_on: Optional[str] = None
    note: Optional[str] = Field(default=None, max_length=2000)

    _sent = field_validator("sent_on")(iso_date)


def not_blank(v: str) -> str:
    if not v.strip():
        raise ValueError("cannot be empty")
    return v


class SummariseBody(_Body):
    org_id: int
    text: str = Field(min_length=1, max_length=30000)

    _text = field_validator("text")(not_blank)


def subject_email(v: str) -> str:
    """The email a person is found by: trimmed and lower case."""
    v = v.strip().lower()
    if "@" not in v or len(v) > 320:
        raise ValueError("must be an email address")
    return v


def confirmed(v: Optional[bool]) -> bool:
    if v is not True:
        raise ValueError("must be true: erasing cannot be undone")
    return v


class SubjectErase(_Body):
    email: str
    confirm: Optional[bool] = Field(default=None, validate_default=True)

    _email = field_validator("email")(subject_email)
    _confirm = field_validator("confirm")(confirmed)
