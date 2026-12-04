// 빈 시간 계산 테스트: node tests/free.test.mjs
import fs from 'fs';
import assert from 'assert';
import { periodAt, freeFrom, findFree, fmt, lockReasons } from '../free.js';

const room = { id: 'T 101', busy: { '월': [2, 3, 4, 10, 11, 12] } };
const t = (h, m = 0) => h * 60 + m;
const cases = [
  ['09:00은 1교시', periodAt(t(9)), 1],
  ['09:29도 1교시', periodAt(t(9, 29)), 1],
  ['09:30은 2교시', periodAt(t(9, 30)), 2],
  ['08:59는 수업 전', periodAt(t(8, 59)), 0],
  ['23:30은 30교시', periodAt(t(23, 30)), 30],
];
for (const [name, got, want] of cases) assert.strictEqual(got, want, name);

// 월 09:10 → 1교시 비어 있음, 2교시(09:30) 시작 → 20분
let f = freeFrom(room, '월', t(9, 10));
assert.deepStrictEqual([fmt(f.until), f.minutes], ['09:30', 20], '수업 직전 20분');
// 월 10:00 → 3교시 사용 중
assert.strictEqual(freeFrom(room, '월', t(10)), null, '수업 중이면 null');
// 월 11:00(5교시) → 10교시(13:30) 전까지 150분
f = freeFrom(room, '월', t(11));
assert.deepStrictEqual([fmt(f.until), f.minutes], ['13:30', 150], '수업 사이 공강');
// 월 15:00 → 남은 수업 없음, 24:00까지
f = freeFrom(room, '월', t(15));
assert.deepStrictEqual([f.nextClass, fmt(f.until)], [null, '24:00'], '남은 수업 없음');
// 08:00(수업 전) → 지금부터 2교시(09:30) 전까지 90분
f = freeFrom(room, '월', t(8));
assert.strictEqual(f.minutes, 90, '수업 전에는 지금부터 계산');
// 버그 재현: 1교시 수업이 있는 방이 08:30에 "0분"으로 나오던 문제
const early = { id: 'T 102', busy: { '월': [1, 2] } };
f = freeFrom(early, '월', t(8, 30));
assert.deepStrictEqual([fmt(f.until), f.minutes], ['09:00', 30], '08:30, 1교시 수업 → 30분');
// 화요일은 하루 종일 빔
assert.strictEqual(freeFrom(room, '화', t(12)).nextClass, null, '수업 없는 요일');
// 최소 이용 시간 필터
assert.strictEqual(findFree([room], '월', t(9, 10), 30).length, 0, '20분짜리는 30분 이상 조건에서 제외');
assert.strictEqual(findFree([room], '월', t(11), 120).length, 1, '150분짜리는 2시간 이상 조건 통과');

// 실제 데이터 전체: 수업이 있는 교시는 절대 "비어 있음"으로 나오면 안 된다
const data = JSON.parse(fs.readFileSync(new URL('../data/rooms.json', import.meta.url)));
let checked = 0;
for (const r of data.rooms) for (const c of r.courses) for (const p of c.periods) {
  const at = 540 + (p - 1) * 30 + 15; // 그 교시 한가운데
  assert.strictEqual(freeFrom(r, c.day, at), null, `${r.id} ${c.day}${p} ${c.name}`);
  checked++;
}
// 실제 데이터 전체: 비어 있다고 나온 방은 남은 시간이 항상 0보다 커야 한다 (00:00~23:59, 1분 단위, 일~토)
let probes = 0;
for (const day of ['일', '월', '화', '수', '목', '금', '토']) for (let m = 0; m < 1440; m++) {
  for (const r of findFree(data.rooms, day, m)) {
    assert.ok(r.minutes > 0, `${r.room.id} ${day} ${fmt(m)} 남은 시간 ${r.minutes}분`);
    probes++;
  }
}
// 현장 검증 사례: 공과대학4호관 310은 수업이 없는 금요일에 실제로 잠겨 있다
const r310 = data.rooms.find((r) => r.id === '공과대학4호관 310');
assert.ok(r310 && !r310.busy['금'], '310: 금요일 수업 없음');
assert.deepStrictEqual(r310.lockHint, [], '310: 방의 성격 기준으로는 잡히지 않는다(1차 기준의 미탐)');
assert.ok(lockReasons(r310, '금').includes('금요일 수업 없음'), '310: 금요일에는 잠김 주의로 표시');
const gap310 = freeFrom(r310, '월', t(12));   // 월 9~12교시(13:00~15:00) 수업 전 공강
assert.ok(gap310 && lockReasons(r310, '월').length === 0, '310: 수업이 있는 월요일 공강에는 표시하지 않음');
// 금요일 4호관 목록에서 310은 잠김 주의 방으로 뒤쪽에 간다
const b4 = data.rooms.filter((r) => r.building === '공과대학4호관');
const fri = findFree(b4, '금', t(11)).map((x) => ({ id: x.room.id, locked: lockReasons(x.room, '금').length > 0 }));
assert.ok(fri.find((x) => x.id === '공과대학4호관 310').locked, '310: 금 11:00 목록에서 잠김 주의');
console.log(`통과: 단위 테스트 ${cases.length + 14}개, 실제 수업 교시 ${checked}개 모두 "사용 중"으로 판정, 빈 방 판정 ${probes}건 모두 남은 시간 > 0`);
