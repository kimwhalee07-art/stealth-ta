export interface WeekInfo {
  weekKey: string;   // e.g. '2026-12-W4'
  weekLabel: string; // e.g. '2026년 12월 4주차'
}

/**
 * 날짜(YYYY-MM-DD 또는 Date)를 기반으로 한국 학원 기준 월별 주차를 자동 분류합니다.
 * 예: 2026-12-20 -> 2026년 12월 4주차 (2026년 12월 4주차)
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
  // 최근 4주 + 현재 주 + 다음 주(신규 시험 사전 등록 대비)
  for (let offset = -4; offset <= 2; offset += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + offset * 7);
    const info = classifyWeekFromDate(d);
    map.set(info.weekKey, info);
  }
  return Array.from(map.values()).sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1));
}

/**
 * 특정 주차(예: 2026-12-W4)에 속하는 날짜 하나(YYYY-MM-DD)를 찾습니다.
 * 새 시험 등록 시 시험 날짜 기본값으로 사용합니다.
 */
export function getDateInWeek(weekKey: string, preferToday = true): string {
  const m = /^(\d{4})-(\d{2})-W(\d{1,2})$/.exec(weekKey);
  if (!m) return todayYmd();
  const year = Number(m[1]);
  const month = Number(m[2]);

  if (preferToday) {
    const today = todayYmd();
    if (classifyWeekFromDate(today).weekKey === weekKey) return today;
  }

  for (let day = 1; day <= 31; day += 1) {
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const d = new Date(`${candidate}T00:00:00`);
    if (Number.isNaN(d.getTime()) || d.getMonth() + 1 !== month) break;
    if (classifyWeekFromDate(candidate).weekKey === weekKey) return candidate;
  }
  return todayYmd();
}

export function todayYmd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
