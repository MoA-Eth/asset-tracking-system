export function gcToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

export function jdnToEc(jdn: number): { year: number; month: number; day: number } {
  const r = (jdn - 1723856) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  const year = 4 * Math.floor((jdn - 1723856) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  return { year, month, day };
}

export function ecToJdn(year: number, month: number, day: number): number {
  return 1723856 + 365 + 365 * (year - 1) + Math.floor(year / 4) + 30 * (month - 1) + day - 1;
}

export function jdnToGc(jdn: number): { year: number; month: number; day: number } {
  const l = jdn + 68569;
  const n = Math.floor((4 * l) / 146097);
  const l2 = l - Math.floor((146097 * n + 3) / 4);
  const i = Math.floor((4000 * (l2 + 1)) / 1461001);
  const l3 = l2 - Math.floor((1461 * i) / 4) + 31;
  const j = Math.floor((80 * l3) / 2447);
  const day = l3 - Math.floor((2447 * j) / 80);
  const l4 = Math.floor(j / 11);
  const month = j + 2 - 12 * l4;
  const year = 100 * (n - 49) + i + l4;
  return { year, month, day };
}

export const ETHIOPIAN_MONTH_NAMES_AM = [
  'መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት',
  'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜ'
];

export const ETHIOPIAN_MONTH_NAMES_EN = [
  'Meskerem', 'Tikimt', 'Hidar', 'Tahsas', 'Tir', 'Yekatit',
  'Megabit', 'Miyazya', 'Ginbot', 'Sene', 'Hamle', 'Nehase', 'Pagume'
];

export function formatGcToEc(gcDateStr: string): string {
  try {
    if (!gcDateStr || typeof gcDateStr !== 'string') return gcDateStr;
    const parts = gcDateStr.split('-');
    if (parts.length !== 3) return gcDateStr;
    const [y, m, d] = parts.map(Number);
    if (isNaN(y) || isNaN(m) || isNaN(d) || y <= 0 || m <= 0 || d <= 0) return gcDateStr;
    const jdn = gcToJdn(y, m, d);
    const ec = jdnToEc(jdn);
    return `${ec.year}-${String(ec.month).padStart(2, '0')}-${String(ec.day).padStart(2, '0')}`;
  } catch {
    return gcDateStr;
  }
}

export function formatEcToGc(ecDateStr: string): string {
  try {
    if (!ecDateStr || typeof ecDateStr !== 'string') return ecDateStr;
    const parts = ecDateStr.split('-');
    if (parts.length !== 3) return ecDateStr;
    const [y, m, d] = parts.map(Number);
    if (isNaN(y) || isNaN(m) || isNaN(d) || y <= 0 || m <= 0 || d <= 0) return ecDateStr;
    const jdn = ecToJdn(y, m, d);
    const gc = jdnToGc(jdn);
    return `${gc.year}-${String(gc.month).padStart(2, '0')}-${String(gc.day).padStart(2, '0')}`;
  } catch {
    return ecDateStr;
  }
}

export function getTodayGcAndEc(): { gc: string; ec: string; ecFormattedAm: string; ecFormattedEn: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const gc = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const ecStr = formatGcToEc(gc);
  const [ey, em, ed] = ecStr.split('-').map(Number);
  const mIdx = em - 1;
  return {
    gc,
    ec: ecStr,
    ecFormattedAm: `${ETHIOPIAN_MONTH_NAMES_AM[mIdx] || ''} ${ed}፣ ${ey} ዓ.ም.`,
    ecFormattedEn: `${ETHIOPIAN_MONTH_NAMES_EN[mIdx] || ''} ${ed}, ${ey} E.C.`
  };
}

export function formatETB(amount: number): string {
  const num = Number(amount) || 0;
  const decimals = (String(num).split('.')[1] || '').length;
  const maxDigits = Math.min(Math.max(decimals, 2), 6);
  return new Intl.NumberFormat('en-ET', {
    style: 'currency',
    currency: 'ETB',
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDigits,
  }).format(num);
}

/**
 * A total or a value, to the cent: sums of unit prices kept to 5 decimals (as IFMIS prints them) must not show
 * "151,760,701.102". formatETB keeps a unit price's own decimals; this rounds.
 */
export function formatETBTotal(amount: number): string {
  const num = Math.round((Number(amount) || 0) * 100) / 100;
  return new Intl.NumberFormat('en-ET', {
    style: 'currency',
    currency: 'ETB',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

/**
 * An amount short enough for a card: "ETB 16.48M", "ETB 1.25B"; under a million it is written out as formatETB does.
 * Show formatETB beside it (or on hover) where the exact figure matters.
 */
export function formatETBShort(amount: number): string {
  const num = Number(amount) || 0;
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) return `ETB ${(num / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `ETB ${(num / 1_000_000).toFixed(2)}M`;
  return formatETBTotal(num);
}

/** A Gregorian date (YYYY-MM-DD) as the Ethiopian date in words, e.g. "Tahsas 21, 2019 E.C."; as given when it isn't a date */
export function formatGcToEcText(gcDateStr: string): string {
  const ec = formatGcToEc(String(gcDateStr ?? '').slice(0, 10));
  const [y, m, d] = ec.split('-').map(Number);
  if (!y || !m || !d) return gcDateStr;
  return `${ETHIOPIAN_MONTH_NAMES_EN[m - 1] ?? ''} ${d}, ${y} E.C.`;
}
