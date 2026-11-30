/**********************************************************
 * DAILY TIME RING - CONTROLLER
 * --------------------------------------------------------
 * Coordinates the daily-window state, data pipeline, and renderer.
 **********************************************************/

import {
  buildSegments,
  segmentsToAngles,
  getCurrentStatus,
  formatTime,
  formatElapsed
} from "./chartDataPipeline.js";
import { getDailyState, subscribe } from "../dailySessionStore.js";

export function createChartController(renderer) {
  let intervalId = null;
  let unsubscribe = null;

  function getCenterTime(dailyState, now) {
    const activeSession = dailyState.sessions.find(session => session.end === null);

    if (activeSession) {
      return formatElapsed(now - activeSession.start);
    }

    return formatTime(new Date(now), dailyState.timezone);
  }

  function getStopButtonVisibility(sessions) {
    return sessions.some(session => session.end === null);
  }

  function getAngles(dailyState, now) {
    const segments = buildSegments(
      dailyState.sessions,
      now,
      dailyState.dayStart,
      dailyState.dayEnd
    );

    return segmentsToAngles(segments, dailyState.dayStart, dailyState.dayEnd);
  }

  function updateCenter(dailyState, now) {
    renderer.updateCenter(
      getCenterTime(dailyState, now),
      getCurrentStatus(dailyState.sessions, now),
      getStopButtonVisibility(dailyState.sessions)
    );
  }

  function start() {
    if (intervalId) {
      return;
    }

    const initialState = getDailyState();
    const initialNow = Date.now();
    renderer.drawRing(getAngles(initialState, initialNow));
    updateCenter(initialState, initialNow);

    unsubscribe = subscribe(dailyState => {
      const now = Date.now();
      renderer.clear();
      renderer.drawRing(getAngles(dailyState, now));
      updateCenter(dailyState, now);
    });

    intervalId = setInterval(() => {
      const dailyState = getDailyState();
      const now = Date.now();
      renderer.updateRing(getAngles(dailyState, now));
      updateCenter(dailyState, now);
    }, 1000);
  }

  function stop() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }

    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  }

  return { start, stop };
}
