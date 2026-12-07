// Civil dates are ISO day keys. Formatting a stored day does not re-zone it.
(() => {
  const timezoneKey = 'edi_timezone_v1';
  const calendarKey = 'edi_calendar_v1';
  const formatters = new Map();
  function formatter(zone) {
    if (!formatters.has(zone)) {
      formatters.set(zone, new Intl.DateTimeFormat('en-GB', {
        timeZone: zone, calendar: 'gregory', numberingSystem: 'latn',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }));
    }
    return formatters.get(zone);
  }
  const defaultTimezone = () => window.appStorage?.defaultTimezone?.() || 'Asia/Tehran';
  const timezone = () => {
    const saved = window.appStorage?.getItem(timezoneKey);
    return saved && saved !== 'system' ? saved : defaultTimezone();
  };
  const calendar = () => window.appStorage?.getItem(calendarKey) === 'jalali' ? 'persian' : 'gregory';
  const parts = (date, zone = timezone()) => Object.fromEntries(
    formatter(zone).formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, p.value]),
  );
  function clock(now = Date.now()) {
    const p = parts(new Date(now));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  }
  const day = now => clock(now).date;
  const localDate = (key = day()) => new Date(key + 'T12:00:00');
  const utcDate = key => new Date(key + 'T12:00:00Z');
  const iso = date => date.toISOString().slice(0, 10);
  const addDays = (date, delta) => new Date(date.getTime() + delta * 86400000);
  const persianDay = new Intl.DateTimeFormat('en-GB', {
    calendar: 'persian', numberingSystem: 'latn', timeZone: 'UTC', day: 'numeric',
  });
  const calendarDay = (date, mode = calendar()) => mode === 'persian'
    ? Number(persianDay.formatToParts(date).find(p => p.type === 'day').value)
    : date.getUTCDate();
  const monthStart = (date, mode = calendar()) => addDays(date, 1 - calendarDay(date, mode));
  // From a first day, +32 is in the next month in either calendar.
  const shiftMonth = (date, delta, mode = calendar()) => monthStart(addDays(monthStart(date, mode), delta < 0 ? -1 : 32), mode);
  // Interpret a scheduled wall time in the workspace zone rather than the device zone.
  // Choose the earlier occurrence in a DST overlap and the later instant in a gap.
  function wallTime(key, time, zone = timezone()) {
    const stamp = Date.parse(`${key}T${time}:00Z`);
    if (!Number.isFinite(stamp)) return NaN;
    const offsets = [-86400000, 86400000].map(delta => {
      const probe = stamp + delta;
      const p = parts(new Date(probe), zone);
      return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - probe;
    });
    const candidates = offsets.map(offset => stamp - offset).sort((a, b) => a - b);
    return candidates.find(candidate => {
      const p = parts(new Date(candidate), zone);
      return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` === `${key}T${time}`;
    }) ?? candidates.at(-1);
  }
  window.lifeOsDates = {timezoneKey, calendarKey, defaultTimezone, timezone, calendar, clock, day, localDate, utcDate, iso, addDays, calendarDay, monthStart, shiftMonth, wallTime};
})();
