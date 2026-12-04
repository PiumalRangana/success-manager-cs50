import { applyDateRange } from '../analyticsController.js';
import { subscribeToDateChanges, getAnalyticsDateRange } from '../analyticsStore.js';
import { getAnalyticsContext } from '../analyticsContext.js';

/*
=====================================
Configuration
=====================================
*/
const RANGE_OPTIONS = ["1D", "1W", "1M", "3M", "6M", "1Y"];


/*
=====================================
Render Functions
=====================================
*/

function createDateRangeSelectorButtons(RANGE_OPTIONS, container) {

    for (let i = 0; i < RANGE_OPTIONS.length; i++) {
        const button = document.createElement("button");
        button.id = `date-range-${RANGE_OPTIONS[i]}`;
        button.value = RANGE_OPTIONS[i];
        button.innerHTML = `<small>${RANGE_OPTIONS[i]}</small>`;
        container.appendChild(button);
    }
    const { startDate, endDate } = getAnalyticsDateRange();
    let matchingPreset = getMatchingPreSet(startDate,endDate);
    if (matchingPreset) {
        const matchingButton = document.getElementById(`date-range-${matchingPreset}`);
        matchingButton.classList.add("active");
    }
}

/*
=====================================
Business Logic
=====================================
*/

function parseDateLabel(dateLabel) {
    const [year, month, day] = dateLabel.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
}

function formatDateLabel(date) {
    return date.toISOString().slice(0, 10);
}

function calculateDateRange(range) {
    const { today } = getAnalyticsContext();
    const endDate = parseDateLabel(today);
    const startDate = new Date(endDate);

    /*
    Ranges are inclusive of the current day.

    Examples:
    1D = today
    1W = last 7 calendar days including today
    1M = same day last month through today
    */

    switch (range) {
        case "1D":
            break;
        case "1W":
            startDate.setUTCDate(endDate.getUTCDate() - 6);
            break;
        case "1M":
            startDate.setUTCMonth(endDate.getUTCMonth() - 1);
            break;
        case "3M":
            startDate.setUTCMonth(endDate.getUTCMonth() - 3);
            break;
        case "6M":
            startDate.setUTCMonth(endDate.getUTCMonth() - 6);
            break;
        case "1Y":
            startDate.setUTCFullYear(endDate.getUTCFullYear() - 1);
            break;
    }
    return { startDate, endDate };
}

/*
=====================================
Event Handlers
=====================================
*/

function handleRangeButtonClick(event) {
    const selectedButton = event.currentTarget;

    const { startDate, endDate } =
        calculateDateRange(selectedButton.value);

    applyDateRange([
        formatDateLabel(startDate),
        formatDateLabel(endDate)
    ]);
}

/*
=====================================
Utility Functions
=====================================
*/

function getMatchingPreSet(startDate, endDate) {

    for (let preset of RANGE_OPTIONS) {
        const {
            startDate: calculatedStartDate,
            endDate: calculatedEndDate
        } = calculateDateRange(preset);

        if (
            formatDateLabel(calculatedStartDate) === startDate &&
            formatDateLabel(calculatedEndDate) === endDate
        ) {
            return preset;
        }
    }
    return null;
}

export function renderDateRangeSelector() {
    /*
    =====================================
    DOM References
    =====================================
    */

    const dateRangeSelectorContainer = document.getElementById("date-range-selector");

    createDateRangeSelectorButtons(RANGE_OPTIONS, dateRangeSelectorContainer);

    const buttons =
        document.querySelectorAll("#date-range-selector > button");

    buttons.forEach(button => {
        button.addEventListener(
            "click",
            handleRangeButtonClick
        );
    });

    subscribeToDateChanges((startDate, endDate) => {
        const buttons = document.querySelectorAll("#date-range-selector > button");

        buttons.forEach(button =>
            button.classList.remove("active")
        );

        const matchingPreset = getMatchingPreSet(startDate, endDate)

        if (matchingPreset) {
            const matchingButton = document.getElementById(`date-range-${matchingPreset}`);
            matchingButton.classList.add("active");
        }
    })
};
