// Daily 09:00 cutoff in America/Chicago, ported from the handoff reference (schedule.js).
const zone = "America/Chicago";
const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
const offsetFormat = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" });
const hourMs = 3600000;

function offsetHours(ms) {
  const label = offsetFormat.formatToParts(ms).find(part => part.type === "timeZoneName").value;
  if (label === "GMT") return 0;
  const [hours, minutes = 0] = label.slice(4).split(":").map(Number);
  return (label[3] === "-" ? -1 : 1) * (hours + minutes / 60);
}

// Resolve the offset at the local time itself, including DST changeovers.
function localTime(utcWallTime) {
  const first = utcWallTime - offsetHours(utcWallTime) * hourMs;
  return utcWallTime - offsetHours(first) * hourMs;
}

export function forDay(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const utcDay = Date.parse(day + "T00:00:00Z");
  if (!Number.isFinite(utcDay) || new Date(utcDay).toISOString().slice(0, 10) !== day) return null;
  return Object.freeze({
    day,
    startsAt: localTime(utcDay),
    cutoffAt: localTime(utcDay + 9 * hourMs),
    nextDayAt: localTime(utcDay + 24 * hourMs)
  });
}

export function forTime(ms = Date.now()) {
  const parts = Object.fromEntries(dateFormat.formatToParts(ms).map(part => [part.type, part.value]));
  return forDay(parts.year + "-" + parts.month + "-" + parts.day);
}

// The run a student joins: today's run until 09:00, then tomorrow's.
export function openRun(ms = Date.now()) {
  const today = forTime(ms);
  return ms < today.cutoffAt ? today : forDay(new Date(Date.parse(today.day + "T12:00:00Z") + 24 * hourMs).toISOString().slice(0, 10));
}
