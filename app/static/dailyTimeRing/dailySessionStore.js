/**********************************************************
 * DAILY TIME RING – SESSION STORE
 * --------------------------------------------------------
 * Manages today's session data with a pub/sub pattern.
 *
 * Responsibilities:
 * - Fetch today's focus sessions from the API
 * - Parse ISO datetime strings to milliseconds
 * - Store sessions in memory
 * - Notify subscribers when data changes
 * - Provide read-only access to session data
 *
 * Does NOT:
 * - Contain rendering logic
 * - Contain time calculations
 **********************************************************/

/* ======================================================
 * ISO DATETIME → MILLISECONDS
 * ====================================================== */
export function isoToMillis(dateTimeIsoFormat) {
  return new Date(dateTimeIsoFormat).getTime();
}

/* ======================================================
 * STATE
 * ====================================================== */

let listeners = [];
let dailyState = {
  timezone: null,
  dayStart: null,
  dayEnd: null,
  sessions: []
};
let refreshTimeoutId = null;

/* ======================================================
 * LOAD & FETCH
 * ====================================================== */

/**
 * Fetch today's sessions from server API.
 * Parses ISO datetimes to milliseconds and notifies subscribers.
 */
export async function loadTodaySessions() {
  const res = await fetch('/api/sessions/daily', {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' }
  });

  if (!res.ok) {
    throw new Error('Unable to load daily sessions.');
  }

  const data = await res.json();

  dailyState = {
    timezone: data.timezone,
    dayStart: isoToMillis(data.day_start),
    dayEnd: isoToMillis(data.day_end),
    sessions: data.sessions.map(item => ({
      start: isoToMillis(item.start_time),
      end: item.end_time ? isoToMillis(item.end_time) : null,
      color: item.color,
      name: item.name
    }))
  };

  scheduleNextRefresh();
  notify();
  return dailyState.sessions;
}

/* ======================================================
 * READ ACCESS
 * ====================================================== */

export function getDailyState() {
  return dailyState;
}

/* ======================================================
 * PUB/SUB PATTERN
 * ====================================================== */

/**
 * Subscribe to session changes.
 * Callback receives updated sessions array when data loads.
 * Returns unsubscribe function.
 */
export function subscribe(fn) {
  listeners.push(fn);

  return () => {
    listeners = listeners.filter(l => l !== fn);
  };
}

/**
 * Notify all subscribers of changes.
 * Called when new session data is loaded.
 */
function notify() {
  listeners.forEach(fn => fn(dailyState));
}

function scheduleNextRefresh() {
  if (refreshTimeoutId) {
    clearTimeout(refreshTimeoutId);
  }

  const delay = Math.max(0, dailyState.dayEnd - Date.now()) + 100;
  refreshTimeoutId = setTimeout(() => {
    loadTodaySessions().catch(error => {
      console.error('Error refreshing daily sessions:', error);
    });
  }, delay);
}
