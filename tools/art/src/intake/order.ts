const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const KOREAN = /(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(오전|오후)\s*(\d{1,2})_(\d{2})_(\d{2})/;
const ENGLISH = /([A-Za-z]{3})[a-z]*\s+(\d{1,2}),\s*(\d{4}),\s*(\d{1,2})_(\d{2})_(\d{2})\s*([AP]M)/i;

function hour24(hour12: number, pm: boolean): number {
  return (hour12 % 12) + (pm ? 12 : 0);
}

/** ms since epoch (local wall-clock read as UTC) parsed from a ChatGPT download name (the base name when given a path relative to uploads/), else null. */
export function uploadTime(name: string): number | null {
  const n = (name.split('/').pop() ?? name).normalize('NFC');
  const k = KOREAN.exec(n);
  if (k) return Date.UTC(+k[1]!, +k[2]! - 1, +k[3]!, hour24(+k[5]!, k[4] === '오후'), +k[6]!, +k[7]!);
  const e = ENGLISH.exec(n);
  if (e) {
    const month = MONTHS.indexOf(e[1]!.toLowerCase());
    if (month < 0) return null;
    return Date.UTC(+e[3]!, month, +e[2]!, hour24(+e[4]!, e[7]!.toUpperCase() === 'PM'), +e[5]!, +e[6]!);
  }
  return null;
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** By time ascending; names without a time come after them, in name order. */
export function sortUploads(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const ta = uploadTime(a);
    const tb = uploadTime(b);
    if (ta !== null && tb !== null) return ta - tb || byName(a, b);
    if (ta !== null) return -1;
    if (tb !== null) return 1;
    return byName(a, b);
  });
}
