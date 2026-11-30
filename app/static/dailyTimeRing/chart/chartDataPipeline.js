/**********************************************************
 * DAILY TIME RING - DATA PIPELINE
 * --------------------------------------------------------
 * Converts the server-provided daily window and sessions into
 * visual ring segments. The server owns the user's local-day
 * boundaries; the browser only works with UTC milliseconds.
 **********************************************************/

function timeToAngle(timestamp, dayStart, dayEnd) {
  const dayDuration = dayEnd - dayStart;
  return ((timestamp - dayStart) / dayDuration) * 2 * Math.PI;
}

function getRingColor(type, taskColor) {
  return type === "task" ? taskColor : "#ddd";
}

export function buildSegments(sessions, now, dayStart, dayEnd) {
  const segments = [];
  const effectiveNow = Math.min(Math.max(now, dayStart), dayEnd);
  let cursor = dayStart;
  const sortedSessions = [...sessions].sort((first, second) => first.start - second.start);

  for (const session of sortedSessions) {
    const start = Math.max(session.start, dayStart, cursor);
    const end = Math.min(session.end ?? effectiveNow, effectiveNow, dayEnd);

    if (end <= start) {
      continue;
    }

    if (cursor < start) {
      segments.push({
        start: cursor,
        end: start,
        type: "idle"
      });
    }

    segments.push({
      start,
      end,
      type: "task",
      color: session.color
    });

    cursor = end;
  }

  if (cursor < effectiveNow) {
    segments.push({
      start: cursor,
      end: effectiveNow,
      type: "idle"
    });
  }

  return segments;
}

export function segmentsToAngles(segments, dayStart, dayEnd) {
  return segments.map(segment => ({
    startAngle: timeToAngle(segment.start, dayStart, dayEnd),
    endAngle: timeToAngle(segment.end, dayStart, dayEnd),
    color: getRingColor(segment.type, segment.color)
  }));
}

export function getCurrentStatus(sessions, now) {
  const running = sessions.find(
    session => session.start <= now && (!session.end || session.end >= now)
  );

  return running ? "FOCUSING" : "IDLE";
}

export function formatTime(date, timezone) {
  return new Intl.DateTimeFormat([], {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export function formatElapsed(milliseconds) {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  const pad = value => value.toString().padStart(2, "0");

  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
