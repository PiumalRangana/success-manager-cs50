export function getLegendData(dailyState, now = Date.now()) {
    const { sessions, dayStart, dayEnd } = dailyState;
    const tasks = {};
    const effectiveNow = Math.min(Math.max(now, dayStart), dayEnd);

    for (const session of sessions) {
        const start = Math.max(session.start, dayStart);
        const end = Math.min(session.end ?? effectiveNow, effectiveNow, dayEnd);

        if (end <= start) {
            continue;
        }

        if (!tasks[session.name]) {
            tasks[session.name] = {
                time: 0,
                color: session.color,
                is_active: false
            };
        }

        tasks[session.name].time += end - start;

        if (!session.end && now < dayEnd) {
            tasks[session.name].is_active = true;
        }
    }

    const totalWorkingTime = calculateTotalWorkingTime(tasks);
    const idleTime = Math.max(0, effectiveNow - dayStart - totalWorkingTime);

    return { tasks, idleTime };
}

function calculateTotalWorkingTime(tasks) {
    return Object.values(tasks).reduce((total, task) => total + task.time, 0);
}
