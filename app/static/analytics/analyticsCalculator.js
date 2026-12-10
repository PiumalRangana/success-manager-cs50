const MINUTE_IN_MS = 60 * 1000;
const CALENDAR_SCAN_INTERVAL_MS = 15 * MINUTE_IN_MS;

export function parseDateLabel(dateLabel) {
    if (typeof dateLabel !== 'string') {
        return null;
    }

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateLabel);

    if (!match) {
        return null;
    }

    const [, year, month, day] = match.map(Number);
    const date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(year, month - 1, day);

    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }

    return date;
}

export function formatDateLabel(date) {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const day = String(date.getUTCDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

export function addDateDays(date, numberOfDays) {
    const nextDate = new Date(date);
    nextDate.setUTCDate(nextDate.getUTCDate() + numberOfDays);
    return nextDate;
}

export function parseLocalDate(dateLabel) {
    if (typeof dateLabel !== 'string') {
        return null;
    }

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateLabel);

    if (!match) {
        return null;
    }

    const [, year, month, day] = match.map(Number);
    const date = new Date(year, month - 1, day);

    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    return date;
}

export function formatLocalDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

export function addLocalDays(date, numberOfDays) {
    const nextDate = new Date(date);
    nextDate.setDate(nextDate.getDate() + numberOfDays);
    return nextDate;
}

export function getDateLabels(startDate, endDate) {
    const start = parseDateLabel(startDate);
    const end = parseDateLabel(endDate);

    if (!start || !end || start > end) {
        return [];
    }

    const labels = [];
    let currentDate = new Date(start);

    while (currentDate <= end) {
        labels.push(formatDateLabel(currentDate));
        currentDate = addDateDays(currentDate, 1);
    }

    return labels;
}

function createSessionBoundary(session, rangeStart, rangeEnd) {
    const sessionStart = new Date(session.start_time);
    const sessionEnd = session.end_time
        ? new Date(session.end_time)
        : new Date();

    if (
        Number.isNaN(sessionStart.getTime()) ||
        Number.isNaN(sessionEnd.getTime())
    ) {
        return null;
    }

    // Sessions are selected by overlap, so clip both endpoints before totals are
    // calculated. This excludes time outside the date range.
    const start = new Date(Math.max(sessionStart.getTime(), rangeStart.getTime()));
    const end = new Date(Math.min(sessionEnd.getTime(), rangeEnd.getTime()));

    if (end <= start) {
        return null;
    }

    return { start, end };
}

function createZonedDateFormatter(timezone) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
        // Distinguishes the two occurrences of a repeated hour during DST fall-back.
        timeZoneName: 'longOffset'
    });
}

function getZonedCalendarParts(formatter, timestamp) {
    const parts = Object.fromEntries(
        formatter.formatToParts(timestamp)
            .filter(part => part.type !== 'literal')
            .map(part => [part.type, part.value])
    );
    const date = `${parts.year}-${parts.month}-${parts.day}`;

    return {
        date,
        hour: Number(parts.hour),
        key: `${date}T${parts.hour}@${parts.timeZoneName}`
    };
}

function findNextCalendarBoundary(formatter, start, end, startKey) {
    let probe = Math.min(start + CALENDAR_SCAN_INTERVAL_MS, end);

    // Short probes catch zone transitions; binary search finds the exact boundary.
    while (
        probe < end
        && getZonedCalendarParts(formatter, probe).key === startKey
    ) {
        probe = Math.min(probe + CALENDAR_SCAN_INTERVAL_MS, end);
    }

    if (probe === end && getZonedCalendarParts(formatter, probe).key === startKey) {
        return end;
    }

    let lower = start;
    let upper = probe;

    while (upper - lower > 1) {
        const midpoint = lower + Math.floor((upper - lower) / 2);

        if (getZonedCalendarParts(formatter, midpoint).key === startKey) {
            lower = midpoint;
        } else {
            upper = midpoint;
        }
    }

    return upper;
}

function buildSessionLengthDistribution(lengths) {
    const buckets = [
        { id: 'under-15', label: '0-14 min', min: 0, max: 15 },
        { id: '15-to-29', label: '15-29 min', min: 15, max: 30 },
        { id: '30-to-59', label: '30-59 min', min: 30, max: 60 },
        { id: '60-to-89', label: '60-89 min', min: 60, max: 90 },
        { id: '90-plus', label: '90+ min', min: 90, max: Infinity }
    ].map(bucket => ({ ...bucket, count: 0, percentage: 0 }));

    for (const length of lengths) {
        const bucket = buckets.find(item => length >= item.min && length < item.max);

        if (bucket) {
            bucket.count += 1;
        }
    }

    const totalSessions = lengths.length;

    return buckets.map(bucket => ({
        ...bucket,
        percentage: totalSessions === 0
            ? 0
            : (bucket.count / totalSessions) * 100
    }));
}

function getStreaks(dailyActivity) {
    const workingStreaks = [];
    const breakStreaks = [];
    let streakLength = 0;
    let isWorkingStreak = null;

    for (const day of dailyActivity) {
        if (isWorkingStreak === null || day.active === isWorkingStreak) {
            streakLength += 1;
            isWorkingStreak = day.active;
            continue;
        }

        if (isWorkingStreak) {
            workingStreaks.push(streakLength);
        } else {
            breakStreaks.push(streakLength);
        }

        streakLength = 1;
        isWorkingStreak = day.active;
    }

    if (streakLength > 0) {
        if (isWorkingStreak) {
            workingStreaks.push(streakLength);
        } else {
            breakStreaks.push(streakLength);
        }
    }

    return {
        workingStreaks,
        breakStreaks,
        longestWorkingStreak: Math.max(0, ...workingStreaks),
        longestBreakStreak: Math.max(0, ...breakStreaks)
    };
}

function getTaskKey(session) {
    if (session.task_id !== undefined && session.task_id !== null) {
        return `task-${session.task_id}`;
    }

    return `name-${session.name || 'Unassigned'}`;
}

export function buildPeriodStats(period, timezone) {
    const start = parseDateLabel(period?.startDate);
    const end = parseDateLabel(period?.endDate);

    if (typeof timezone !== 'string' || !timezone) {
        throw new Error('A period calculation requires the user time zone.');
    }

    if (!start || !end || start > end) {
        throw new Error('A period requires a valid inclusive startDate and endDate.');
    }

    const rangeStart = new Date(period.rangeStart);
    const rangeEnd = new Date(period.rangeEnd);

    if (
        Number.isNaN(rangeStart.getTime())
        || Number.isNaN(rangeEnd.getTime())
        || rangeStart >= rangeEnd
    ) {
        throw new Error('A period requires valid UTC range boundaries.');
    }

    const formatter = createZonedDateFormatter(timezone);
    const dateLabels = getDateLabels(period.startDate, period.endDate);
    const dailyActivity = dateLabels.map(date => ({
        date,
        minutes: 0,
        sessions: 0,
        active: false
    }));
    const activityByDate = new Map(dailyActivity.map(day => [day.date, day]));
    const hourlyDistribution = Array.from({ length: 24 }, (_, hour) => ({
        hour,
        label: `${String(hour).padStart(2, '0')}:00`,
        minutes: 0
    }));
    const taskTotals = new Map();
    const sessionLengths = [];
    let totalFocusMinutes = 0;
    let totalSessions = 0;

    for (const session of period.sessions || []) {
        const boundary = createSessionBoundary(session, rangeStart, rangeEnd);

        if (!boundary) {
            continue;
        }

        const sessionMinutes = (boundary.end - boundary.start) / MINUTE_IN_MS;

        totalFocusMinutes += sessionMinutes;
        totalSessions += 1;
        sessionLengths.push(sessionMinutes);

        const taskKey = getTaskKey(session);
        const task = taskTotals.get(taskKey) || {
            taskId: session.task_id ?? null,
            name: session.name || 'Unassigned',
            color: session.color || null,
            minutes: 0
        };

        task.minutes += sessionMinutes;
        taskTotals.set(taskKey, task);

        // UTC instants determine elapsed time; the saved zone determines buckets.
        let cursor = boundary.start.getTime();
        const sessionDates = new Set();

        while (cursor < boundary.end.getTime()) {
            const localParts = getZonedCalendarParts(formatter, cursor);
            const partEnd = findNextCalendarBoundary(
                formatter,
                cursor,
                boundary.end.getTime(),
                localParts.key
            );
            const minutes = (partEnd - cursor) / MINUTE_IN_MS;
            const day = activityByDate.get(localParts.date);

            if (day) {
                day.minutes += minutes;
                day.active = true;
                sessionDates.add(localParts.date);
            }

            hourlyDistribution[localParts.hour].minutes += minutes;
            cursor = partEnd;
        }

        for (const date of sessionDates) {
            activityByDate.get(date).sessions += 1;
        }
    }

    const activeDays = dailyActivity.filter(day => day.active).length;
    const dayCount = dateLabels.length;
    const taskBreakdown = Array.from(taskTotals.values())
        .map(task => ({
            ...task,
            percentage: totalFocusMinutes === 0
                ? 0
                : (task.minutes / totalFocusMinutes) * 100
        }))
        .sort((first, second) => second.minutes - first.minutes);
    const attendance = Object.fromEntries(
        dailyActivity.map(day => [day.date, day.active])
    );
    const streaks = getStreaks(dailyActivity);

    return {
        range: {
            startDate: period.startDate,
            endDate: period.endDate,
            dayCount
        },
        summary: {
            totalFocusMinutes,
            totalSessions,
            activeDays,
            activeDayRate: dayCount === 0 ? 0 : (activeDays / dayCount) * 100,
            averageDailyFocusMinutes: dayCount === 0 ? 0 : totalFocusMinutes / dayCount,
            averageSessionLengthMinutes: totalSessions === 0
                ? 0
                : totalFocusMinutes / totalSessions,
            sessionsPerDay: dayCount === 0 ? 0 : totalSessions / dayCount
        },
        consistency: {
            attendance,
            ...streaks
        },
        dailyActivity,
        taskBreakdown,
        hourlyDistribution,
        sessionLengths,
        sessionLengthDistribution: buildSessionLengthDistribution(sessionLengths)
    };
}
