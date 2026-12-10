# Time Zone Implementation Plan

## Goal

Store timer events as UTC instants while showing dates, clocks, the daily time
ring, and analytics in the user's chosen IANA time zone (for example,
`Asia/Colombo`). A time zone changes how an instant is displayed and grouped
into calendar days; it never changes the instant stored for a completed timer.

## Core Rules

- `User.timezone` stores an IANA time zone name such as `Asia/Colombo`.
- `TimeSession.start_time` and `TimeSession.end_time` are always stored as UTC.
- The server is the source of truth for timer start and stop instants.
- APIs return UTC timestamps with an explicit `Z` or `+00:00` offset.
- The saved user time zone determines what "today" and a selected date mean.
- Browser time-zone detection proposes a user setting; it must not rewrite
  existing timer timestamps.

## Fresh Database

Existing development data does not need to be migrated. Create a new
`instance/success_manager.db` after the models and UTC timestamp rules are
ready. Do not carry forward timestamps that were previously stored as local,
offset-free datetimes.

## Flow 1: Register

1. The browser reads `Intl.DateTimeFormat().resolvedOptions().timeZone`.
2. Registration submits the IANA time zone with the user's details.
3. The server validates the submitted zone and creates the user with that value
   in `User.timezone`.
4. If browser detection is unavailable, let the user choose a time zone or
   explicitly choose UTC; do not silently claim that detection worked.

## Flow 2: Login

1. The browser submits credentials and its currently detected time zone.
2. The server authenticates credentials before acting on the detected zone.
3. If the detected zone matches `User.timezone`, login continues normally.
4. If they differ, allow the user to keep the saved zone or switch to the
   browser zone.
5. Either choice leaves all existing `TimeSession` timestamps unchanged.

## Flow 3: Start Timer

1. The browser submits only the task identifier.
2. The server records the start instant in UTC.
3. The database stores the UTC start value.
4. The server returns an explicit UTC timestamp to the browser.
5. The browser uses that instant for the running-timer display.

The browser must not supply the official timer start time because its device
clock can be incorrect or manually changed.

## Flow 4: Stop Timer

1. The browser asks the server to stop the active timer.
2. The server records the stop instant in UTC.
3. The server calculates elapsed duration from the UTC start and stop values.
4. The database stores the UTC end value and the completed session remains an
   immutable record of one real interval.

This works even when a timer starts in one country and stops in another.

## Flow 5: Daily Time Ring

1. The server gets the signed-in user's saved time zone.
2. It finds local midnight and the following local midnight in that zone.
3. It converts both boundaries to UTC and fetches sessions that overlap the
   resulting interval.
4. The API returns UTC session timestamps and the display time zone.
5. The browser renders the clock and ring using that same saved time zone.

Do not calculate the ring's day using the server's local time or the browser's
implicit local time when it differs from `User.timezone`.

## Flow 6: Open Analytics

1. The server determines the user's current local date from `User.timezone`.
2. The analytics page uses that date as the default range.
3. The browser requests date labels such as `2026-11-18`, not local timestamp
   strings.
4. The server interprets the labels in the saved user time zone, converts the
   boundaries to UTC, and queries matching sessions.

## Flow 7: Change Analytics Date Range

1. The browser sends an inclusive start date and end date in `YYYY-MM-DD`
   format.
2. The server interprets both dates in `User.timezone`.
3. It converts the start-of-first-day and start-of-day-after-last boundaries to
   UTC.
4. It returns sessions that overlap the half-open UTC interval, along with the
   exact UTC boundaries used for the query.
5. The browser calculates elapsed time from UTC instants and groups that time
   into days and hours using `User.timezone`, never the browser's implicit zone.

Use a half-open interval: start is included and the next midnight is excluded.
It avoids edge cases around `23:59:59.999999`.

## Flow 8: Change Time Zone

When the browser reports a different zone, present two choices:

- **Keep saved time zone:** Leave `User.timezone` unchanged. The app continues
  to show the saved zone's clock, daily ring, and analytics calendar even if
  the user is travelling.
- **Switch to browser time zone:** Update `User.timezone` to the newly detected
  IANA name, then refresh the ring and analytics. Old sessions remain the same
  UTC instants, but may appear under different local days or hours.

For the first version, checking at login is enough. A later enhancement can
check again after the browser regains focus from a long pause or a flight.

## Flow 9: Daylight Saving Time

IANA time-zone data handles offset changes. The application must still avoid
assuming that every local day has 24 hours:

- A spring-forward day can have 23 hours.
- A fall-back day can have 25 hours and a repeated local hour.
- Daily queries must use consecutive local midnights converted to UTC, never a
  hard-coded `24 * 60 * 60` seconds.
- The time ring must eventually use the actual local-day duration and create
  hour labels from the selected zone. On fall-back days, the repeated hour must
  be represented twice or deliberately combined with a visible DST rule.

## Implementation Order

1. Add `tzdata` so Python's `zoneinfo` database is available on Windows and in
   deployment.
2. Add shared helpers for UTC now, IANA zone validation, UTC serialization, and
   local-date-boundary conversion.
3. Create the fresh SQLite database after the final model shape is ready.
4. Complete registration and login zone handling.
5. Convert timer start, timer stop, and running-timer responses to UTC.
6. Convert the daily-ring API to use saved-zone day boundaries.
7. Convert analytics defaults and date-range queries to use saved-zone
   boundaries.
8. Implement the time-zone change decision screen or modal.
9. Make the time ring DST-aware and test DST-specific behavior.

## Required Tests

- Registration and login with `Asia/Colombo`.
- A timer started and stopped normally in one time zone.
- A timer started in Colombo and stopped after switching to London.
- Sessions crossing local midnight.
- Daily and analytics date-range results around local midnight.
- Spring-forward and fall-back days in a DST zone such as `Europe/London`.
- Time-zone change choices preserve the exact UTC start and end timestamps.
