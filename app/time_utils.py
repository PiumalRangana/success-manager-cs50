"""Shared time-zone utilities for storing and presenting timer timestamps."""

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo


def utc_now_for_db() -> datetime:
    # Return the current UTC time in the naïve format SQLite stores.

    return datetime.now(tz=timezone.utc).replace(tzinfo=None)


def db_utc_to_aware(timestamp: datetime) -> datetime:
    """Interpret a database timestamp as UTC and return an aware UTC value."""
    if timestamp.tzinfo is None:
        return timestamp.replace(tzinfo=timezone.utc)

    return timestamp.astimezone(timezone.utc)


def get_timezone(timezone_name: str) -> ZoneInfo:
    # Validate an IANA time-zone name and return its ``ZoneInfo`` object.
    return ZoneInfo(timezone_name)


def serialize_utc_for_api(timestamp: datetime) -> str:
    # Serialize a database UTC timestamp as JSON-safe ISO text ending in Z.
    # For example, "2026-11-19T03:30:00Z".
    return db_utc_to_aware(timestamp).isoformat().replace("+00:00", "Z")


def utc_to_local(timestamp: datetime, timezone_name: str) -> datetime:
    # Convert a stored UTC instant to an aware local datetime.
    return db_utc_to_aware(timestamp).astimezone(get_timezone(timezone_name))


def local_day_bounds_to_utc(
    local_date: date, timezone_name: str
) -> tuple[datetime, datetime]:
    """Return consecutive local-day boundaries converted to UTC.

    These bounds support daily-ring and analytics queries. Construct the next
    local midnight in the selected zone before converting either boundary so
    daylight-saving changes are handled correctly.
    """
    user_timezone = get_timezone(timezone_name)
    local_today_start = datetime.combine(
        local_date, datetime.min.time(), tzinfo=user_timezone
    )
    local_tomorrow_start = datetime.combine(
        local_date + timedelta(days=1), datetime.min.time(), tzinfo=user_timezone
    )

    return (
        local_today_start.astimezone(timezone.utc).replace(tzinfo=None),
        local_tomorrow_start.astimezone(timezone.utc).replace(tzinfo=None),
    )
