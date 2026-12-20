export interface WeekInfo {
  weekKey: string;   // e.g. '2026-12-W4'
  weekLabel: string; // e.g. '2026년 12월 4주차'
}

/**
 * 날짜(YYYY-MM-DD 또는 Date)를 기반으로 한국 학원 기준 월별 주차를 자동 분류합니다.
 * 예: 2026-12-20 -> 2026년 12월 4주차 (2026-12-W4)
 */
export function classifyWeekFromDate(input: string | Date): WeekInfo {
  const date = typeof input === 'string' ? new Date(`${input.slice(0, 10)}T00:00:00`) : input;
  const safeDate = Number.isNaN(date.getTime()) ? new Date('2026-12-20T00:00:00') : date;

  const year = safeDate.getFullYear();
  const month = safeDate.getMonth() + 1;
  const day = safeDate.getDate();

  // 월 1일의 요일을 고려한 주차 계산 (일~토 기준)
  const firstDayOfMonth = new Date(year, month - 1, 1).getDay();
  const weekOfMonth = Math.ceil((day + firstDayOfMonth) / 7);

  const paddedMonth = String(month).padStart(2, '0');
  return {
    weekKey: `${year}-${paddedMonth}-W${weekOfMonth}`,
    weekLabel: `${year}년 ${month}월 ${weekOfMonth}주차`,
  };
}

export function getRecentWeekOptions(referenceDate = '2026-12-20'): WeekInfo[] {
  const base = new Date(`${referenceDate}T00:00:00`);
  const map = new Map<string, WeekInfo>();
  for (let offset = -4; offset <= 1; offset += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + offset * 7);
    const info = classifyWeekFromDate(d);
    map.set(info.weekKey, info);
  }
  return Array.from(map.values()).sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1));
}
