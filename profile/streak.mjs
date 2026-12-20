// days: [{ date: 'YYYY-MM-DD', count }], oldest first, last entry = today
export function streaks(days) {
  const none = { length: 0, start: null, end: null };
  let longest = none, run = none;
  days.forEach(({ date, count }, i) => {
    if (count > 0) run = { length: run.length + 1, start: run.start ?? date, end: date };
    else if (i < days.length - 1) run = none; // an empty today doesn't break the streak yet
    if (run.length > longest.length) longest = run;
  });
  return { longest, current: run };
}
