function pad(num) {
  return String(num).padStart(2, "0");
}
export function toISODate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function div(a, b) {
  return Math.floor(a / b);
}

function g2j(gy, gm, gd) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  gy -= gy <= 1600 ? 621 : 1600;
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    365 * gy +
    div(gy2 + 3, 4) -
    div(gy2 + 99, 100) +
    div(gy2 + 399, 400) -
    80 +
    gd +
    gdm[gm - 1];
  jy += 33 * div(days, 12053);
  days %= 12053;
  jy += 4 * div(days, 1461);
  days %= 1461;
  if (days > 365) {
    jy += div(days - 1, 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + div(days, 31) : 7 + div(days - 186, 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return { jy, jm, jd };
}

function j2g(jy, jm, jd) {
  let gy = jy <= 979 ? 621 : 1600;
  jy -= jy <= 979 ? 0 : 979;
  let days =
    365 * jy +
    8 * div(jy, 33) +
    div((jy % 33) + 3, 4) +
    78 +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  gy += 400 * div(days, 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * div(--days, 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * div(days, 1461);
  days %= 1461;
  if (days > 365) {
    gy += div(days - 1, 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const sal = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (gm = 1; gm <= 12 && gd > sal[gm]; gm++) gd -= sal[gm];
  return { gy, gm, gd };
}

function dateFromJalali(jy, jm, jd) {
  const g = j2g(jy, jm, jd);
  return new Date(g.gy, g.gm - 1, g.gd);
}

export function jalaliFromDate(date) {
  return g2j(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

function jalaliMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  const start = dateFromJalali(jy, 1, 1);
  const next = dateFromJalali(jy + 1, 1, 1);
  const yearDays = Math.round((next - start) / 86400000);
  return yearDays === 366 ? 30 : 29;
}

export function normalizeMonth(jy, jm) {
  while (jm < 1) {
    jm += 12;
    jy--;
  }
  while (jm > 12) {
    jm -= 12;
    jy++;
  }
  return { jy, jm };
}

export function getMonthDays(jy, jm) {
  const len = jalaliMonthLength(jy, jm);
  return Array.from({ length: len }, (_, i) => {
    const jd = i + 1;
    const date = dateFromJalali(jy, jm, jd);
    return { jy, jm, jd, date, iso: toISODate(date), weekday: date.getDay() };
  });
}

