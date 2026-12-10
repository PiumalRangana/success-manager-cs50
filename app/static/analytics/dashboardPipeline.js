import {
    addDateDays,
    buildPeriodStats,
    formatDateLabel,
    getDateLabels,
    parseDateLabel
} from './analyticsCalculator.js';

function compareDateLabels(firstDate, secondDate) {
    return firstDate.getTime() - secondDate.getTime();
}

function createPeriod(startDate, endDate, options = {}) {
    return {
        startDate,
        endDate,
        sessions: options.sessions || [],
        isEqualLength: options.isEqualLength ?? true
    };
}

export function createDashboardPeriodPlan(startDate, endDate, today) {
    const selectedStart = parseDateLabel(startDate);
    const selectedEnd = parseDateLabel(endDate);
    const todayDate = parseDateLabel(today);

    if (
        !selectedStart
        || !selectedEnd
        || !todayDate
        || selectedStart > selectedEnd
    ) {
        throw new Error('A dashboard range requires valid start, end, and today dates.');
    }

    const selectedDayCount = getDateLabels(startDate, endDate).length;
    const previousEnd = addDateDays(selectedStart, -1);
    const previousStart = addDateDays(previousEnd, -(selectedDayCount - 1));
    const todayStart = todayDate;
    let present = null;

    if (compareDateLabels(selectedEnd, todayStart) < 0) {
        const daysAfterSelectedPeriod = getDateLabels(
            formatDateLabel(addDateDays(selectedEnd, 1)),
            formatDateLabel(todayStart)
        ).length;

        if (daysAfterSelectedPeriod >= selectedDayCount) {
            present = createPeriod(
                formatDateLabel(addDateDays(todayStart, -(selectedDayCount - 1))),
                formatDateLabel(todayStart),
                { isEqualLength: true }
            );
        } else {
            present = createPeriod(
                formatDateLabel(addDateDays(selectedEnd, 1)),
                formatDateLabel(todayStart),
                { isEqualLength: false }
            );
        }
    }

    return {
        selected: createPeriod(startDate, endDate),
        previous: createPeriod(
            formatDateLabel(previousStart),
            formatDateLabel(previousEnd)
        ),
        present
    };
}

function compareValue(from, to) {
    if (from === 0 && to === 0) {
        return {
            from,
            to,
            change: 0,
            percentageChange: null,
            state: 'unchanged'
        };
    }

    if (from === 0) {
        return {
            from,
            to,
            change: to,
            percentageChange: null,
            state: 'new'
        };
    }

    return {
        from,
        to,
        change: to - from,
        percentageChange: ((to - from) / from) * 100,
        state: 'available'
    };
}

function buildComparison(fromStats, toStats, mode) {
    const { summary: from } = fromStats;
    const { summary: to } = toStats;
    const metrics = {
        activeDayRate: compareValue(from.activeDayRate, to.activeDayRate),
        averageDailyFocusMinutes: compareValue(
            from.averageDailyFocusMinutes,
            to.averageDailyFocusMinutes
        ),
        averageSessionLengthMinutes: compareValue(
            from.averageSessionLengthMinutes,
            to.averageSessionLengthMinutes
        ),
        sessionsPerDay: compareValue(from.sessionsPerDay, to.sessionsPerDay)
    };

    // Totals are meaningful only for equal-length periods. A shorter current
    // period compares rates and averages instead of misleading raw totals.
    if (mode === 'full') {
        Object.assign(metrics, {
            totalFocusMinutes: compareValue(
                from.totalFocusMinutes,
                to.totalFocusMinutes
            ),
            totalSessions: compareValue(from.totalSessions, to.totalSessions),
            activeDays: compareValue(from.activeDays, to.activeDays)
        });
    }

    return { mode, metrics };
}

function buildPeriodModel(period, timezone) {
    return {
        startDate: period.startDate,
        endDate: period.endDate,
        isEqualLength: period.isEqualLength,
        stats: buildPeriodStats(period, timezone)
    };
}

export function buildDashboardAnalytics(periods, timezone) {
    const selected = buildPeriodModel(periods.selected, timezone);
    const previous = buildPeriodModel(periods.previous, timezone);
    const present = periods.present
        ? buildPeriodModel(periods.present, timezone)
        : null;

    return {
        periods: {
            selected,
            previous,
            present
        },
        comparisons: {
            previousToSelected: buildComparison(
                previous.stats,
                selected.stats,
                'full'
            ),
            selectedToPresent: present
                ? buildComparison(
                    selected.stats,
                    present.stats,
                    present.isEqualLength ? 'full' : 'normalized'
                )
                : null
        }
    };
}
