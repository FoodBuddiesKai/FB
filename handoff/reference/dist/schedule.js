const PoolSchedule = (() => {
  "use strict";
  const zone = "America/Chicago";
  const dateFormat = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit"
  });
  const offsetFormat = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, timeZoneName: "shortOffset"
  });
  const hourMs = 3600000;
  let last;

  function offsetHours(ms) {
    const label = offsetFormat.formatToParts(ms).find(part => part.type === "timeZoneName").value;
    const [hours, minutes = 0, seconds = 0] = label.slice(4).split(":").map(Number);
    return (label[3] === "-" ? -1 : 1) * (hours + minutes / 60 + seconds / 3600);
  }

  // Midnight and 9 am both exist exactly once on each Chicago calendar day.
  // Resolve the offset at the local time itself, including DST changeovers.
  function localTime(utcWallTime) {
    const first = utcWallTime - offsetHours(utcWallTime) * hourMs;
    return utcWallTime - offsetHours(first) * hourMs;
  }

  function forDay(day) {
    if (last && last.day === day) return last;
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const utcDay = Date.parse(day + "T00:00:00Z");
    if (!Number.isFinite(utcDay) || new Date(utcDay).toISOString().slice(0, 10) !== day) return null;
    last = Object.freeze({
      day,
      startsAt: localTime(utcDay),
      cutoffAt: localTime(utcDay + 9 * hourMs),
      nextDayAt: localTime(utcDay + 24 * hourMs)
    });
    return last;
  }

  function forTime(ms = Date.now()) {
    if (last && ms >= last.startsAt && ms < last.nextDayAt) return last;
    const parts = Object.fromEntries(dateFormat.formatToParts(ms).map(part => [part.type, part.value]));
    return forDay(parts.year + "-" + parts.month + "-" + parts.day);
  }

  return { forDay, forTime };
})();

if (typeof window !== "undefined") window.PoolSchedule = PoolSchedule;
if (typeof module !== "undefined" && module.exports) module.exports = PoolSchedule;
