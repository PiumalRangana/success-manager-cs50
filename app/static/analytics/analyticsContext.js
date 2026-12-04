export function getAnalyticsContext() {
    const container = document.getElementById('analytics-container');
    const timezone = container?.dataset.userTimezone;
    const today = container?.dataset.userToday;

    if (!timezone || !today) {
        throw new Error('Analytics time-zone context is unavailable.');
    }

    return { timezone, today };
}
