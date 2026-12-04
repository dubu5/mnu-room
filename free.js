// 빈 시간 계산 (브라우저/Node 공용)
// 교시: 1교시 = 09:00~09:30, 30분 단위, 30교시 = 23:30~24:00

export const DAY_START = 9 * 60;
export const SLOT = 30;
export const MAX_PERIOD = 30;
export const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

export const periodStart = (p) => DAY_START + (p - 1) * SLOT;   // 분 단위
export const periodEnd = (p) => periodStart(p) + SLOT;

// 분(0~1440) → 그 시각이 속한 교시. 09:00 이전이면 0, 24:00 이후면 MAX_PERIOD + 1
export function periodAt(minutes) {
  if (minutes < DAY_START) return 0;
  return Math.min(MAX_PERIOD + 1, Math.floor((minutes - DAY_START) / SLOT) + 1);
}

export function fmt(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function fmtLen(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (h && m) return `${h}시간 ${m}분`;
  return h ? `${h}시간` : `${m}분`;
}

// room.busy = { '월': [2,3,4,...], ... }
// day 요일, from 분(시작 시각). 그 시각에 비어 있으면 { until, minutes, nextClass } 반환, 사용 중이면 null
// 남은 시간은 from부터 센다. 09:00 전이면 09:00 전의 시간도 비어 있는 시간이다
// (예전에는 09:00부터 세서, 1교시 수업이 있는 방이 08:30에 "0분"으로 나왔다).
export function freeFrom(room, day, from) {
  const busy = room.busy[day] || [];
  const p = periodAt(from);
  if (p >= 1 && p <= MAX_PERIOD && busy.includes(p)) return null;
  const next = busy.filter((b) => b > p).sort((a, b) => a - b)[0];
  const until = next ? periodStart(next) : periodEnd(MAX_PERIOD);
  return { until, minutes: until - from, nextClass: next ?? null };
}

// 잠겨 있을 수 있는 이유: 방 자체의 성격(room.lockHint, convert.py에서 계산) + 그 요일의 사정.
// 그날 수업이 하나도 없는 방은 문을 열지 않는 경우가 있다.
// (현장 확인: 공과대학4호관 310은 월~목 수업이 있고 금요일에는 수업이 없는데, 금요일에는 잠겨 있다.
//  방의 성격만 보는 기준으로는 잡히지 않아 요일 기준을 추가했다.)
export function lockReasons(room, day) {
  const reasons = [...room.lockHint];
  if (!(room.busy[day] || []).length) reasons.push(`${day}요일 수업 없음`);
  return reasons;
}

// 조건에 맞는 빈 강의실 목록 (오래 비는 순)
export function findFree(rooms, day, from, minMinutes = 0) {
  const out = [];
  for (const room of rooms) {
    const f = freeFrom(room, day, from);
    if (f && f.minutes >= minMinutes) out.push({ room, ...f });
  }
  out.sort((a, b) => b.minutes - a.minutes || a.room.id.localeCompare(b.room.id, 'ko'));
  return out;
}
