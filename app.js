import { DAYS, MAX_PERIOD, periodStart, periodEnd, fmt, fmtLen, findFree, lockReasons } from './free.js';

const $ = (id) => document.getElementById(id);
const state = { mode: 'now', data: null, selected: new Set() };
const SHORT = 60; // 1시간 미만이면 "곧 수업"으로 표시

// 브라우저 저장소는 막혀 있을 수 있으니 실패해도 동작하게
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 무시 */ } },
};

init().catch((err) => {
  // 데이터를 못 받으면 "불러오는 중…"에 멈춰 있지 않고 이유를 알린다
  console.error(err);
  $('meta').textContent = '';
  $('headline').textContent = '시간표 데이터를 불러오지 못했어요';
  $('nowInfo').textContent = '네트워크 상태를 확인하고 새로고침해 주세요.';
  document.querySelector('.filters').hidden = true;
});

async function init() {
  const res = await fetch('data/rooms.json');
  if (!res.ok) throw new Error(`rooms.json ${res.status}`);
  state.data = await res.json();
  const [y, s] = state.data.semester.split('-');
  $('meta').textContent = `${state.data.campus} · ${y}학년도 ${s}학기 수업시간표 기준 · 강의실 ${state.data.rooms.length}곳`;

  // 시간 지정 옵션
  $('day').innerHTML = DAYS.slice(1).map((d) => `<option value="${d}">${d}요일</option>`).join('');
  const starts = [];
  for (let p = 1; p <= MAX_PERIOD; p++) starts.push(`<option value="${periodStart(p)}">${fmt(periodStart(p))}</option>`);
  $('start').innerHTML = starts.join('');
  $('minLen').innerHTML = [30, 60, 90, 120, 180, 240].map((m) => `<option value="${m}">${fmtLen(m)} 이상</option>`).join('');
  const now = new Date();
  $('day').value = now.getDay() >= 1 ? DAYS[now.getDay()] : '월';
  $('minLen').value = '60';

  renderBuildings(true);
  renderLockHelp();

  $('modeNow').onclick = () => setMode('now');
  $('modePick').onclick = () => setMode('pick');
  ['day', 'start', 'minLen'].forEach((id) => ($(id).onchange = render));
  $('q').oninput = render;
  $('hideLock').onchange = render;
  $('dlgClose').onclick = () => $('roomDialog').close();

  render();
  setInterval(() => state.mode === 'now' && render(), 60 * 1000); // 1분마다 갱신
}

function setMode(m) {
  state.mode = m;
  for (const [id, mode] of [['modeNow', 'now'], ['modePick', 'pick']]) {
    $(id).classList.toggle('active', m === mode);
    $(id).setAttribute('aria-selected', m === mode);
  }
  $('pickRow').hidden = m !== 'pick';
  render();
}

function allBuildings() {
  return [...new Set(state.data.rooms.map((r) => r.building))].sort((a, b) => a.localeCompare(b, 'ko'));
}

function saveSel() { store.set('buildings', [...state.selected]); }

// 건물 칩: 맨 앞 "전체"는 모두 선택/모두 해제를 오간다
function renderBuildings(reload = false) {
  const list = allBuildings();
  if (reload) {
    const saved = store.get('buildings');
    state.selected = new Set(Array.isArray(saved) ? saved.filter((b) => list.includes(b)) : list);
  }
  const count = (b) => state.data.rooms.filter((r) => r.building === b).length;
  const box = $('buildings');
  box.innerHTML = '';
  const allOn = list.every((b) => state.selected.has(b));
  const chip = (label, on, onclick, extra = '') => {
    const btn = document.createElement('button');
    btn.className = `chip${on ? ' on' : ''}${extra}`;
    btn.setAttribute('aria-pressed', on);
    btn.innerHTML = label;
    btn.onclick = () => { onclick(); saveSel(); renderBuildings(); render(); };
    box.appendChild(btn);
  };
  chip('전체', allOn, () => (allOn ? state.selected.clear() : list.forEach((b) => state.selected.add(b))), ' all');
  for (const b of list) {
    const on = state.selected.has(b);
    chip(`${esc(b)}<span>${count(b)}</span>`, on && !allOn, () => {
      // 전체가 켜진 상태에서 건물을 누르면 그 건물만 보기
      if (allOn) { state.selected = new Set([b]); return; }
      on ? state.selected.delete(b) : state.selected.add(b);
    });
  }
  // 모바일에서는 칩이 가로 스크롤되므로, 저장된 선택이 화면 밖에 숨지 않게 한다
  const first = box.querySelector('.chip.on:not(.all)');
  if (reload && first) box.scrollLeft = first.offsetLeft - box.offsetLeft - 8;
}

// "잠김 주의" 도움말: 기준별로 실제 몇 곳인지 데이터에서 센다 (convert.py의 lockHint 사유 문구 기준)
function renderLockHelp() {
  const rooms = state.data.rooms;
  const n = (test) => rooms.filter((r) => r.lockHint.some(test)).length;
  $('lhSpecial').textContent = `· ${n((h) => h === '실습실·특수 공간')}곳`;
  $('lhPractice').textContent = `· ${n((h) => h === '실습 수업 위주')}곳`;
  $('lhLowUse').textContent = `· ${n((h) => h.startsWith('주 '))}곳`;
  $('lhTotal').textContent = `방의 성격(위 세 기준)으로는 강의실 ${rooms.length}곳 중 ${n(() => true)}곳이 해당하고, 두 기준 이상에 걸리는 방도 있어요.`;
}

// 요일 기준은 고른 요일마다 달라지므로 화면을 그릴 때마다 센다
function renderDayHelp(day) {
  const none = state.data.rooms.filter((r) => !(r.busy[day] || []).length).length;
  $('lhNoClass').textContent = `· ${day}요일 ${none}곳`;
}

// 지금 모드: 현재 요일·시각 / 시간 지정 모드: 고른 요일·시각
function query() {
  if (state.mode === 'now') {
    const d = new Date();
    return { day: DAYS[d.getDay()], from: d.getHours() * 60 + d.getMinutes(), min: 0 };
  }
  return { day: $('day').value, from: Number($('start').value), min: Number($('minLen').value) };
}

function render() {
  const { day, from, min } = query();
  const q = $('q').value.replace(/\s/g, '');
  const rooms = state.data.rooms.filter((r) =>
    state.selected.has(r.building) &&
    (!q || r.id.replace(/\s/g, '').includes(q)) &&
    (!$('hideLock').checked || lockReasons(r, day).length === 0));
  const results = findFree(rooms, day, from, min);
  for (const r of results) r.reasons = lockReasons(r.room, day);
  renderDayHelp(day);

  // 답: 몇 곳이 비어 있는가
  $('headline').innerHTML = state.mode === 'now'
    ? `지금 빈 강의실 <b>${results.length}</b>곳`
    : `${day}요일 ${fmt(from)}부터 ${fmtLen(min)} 이상 빈 강의실 <b>${results.length}</b>곳`;
  $('nowInfo').textContent = state.mode === 'now'
    ? `${day}요일 ${fmt(from)} 기준 · 고른 건물의 강의실 ${rooms.length}곳 중`
    : `고른 건물의 강의실 ${rooms.length}곳 중`;

  // 수업은 없어도 건물이 닫혀 있을 수 있는 시간대
  let notice = '';
  if (day === '일') notice = '일요일에는 수업이 없어요. 건물 개방 여부를 먼저 확인하세요.';
  else if (from < periodStart(1)) notice = '첫 수업(09:00) 전이에요. 건물이 아직 열리지 않았을 수 있어요.';
  else if (from >= 22 * 60) notice = '늦은 시간이라 수업은 없지만 건물이 닫혀 있을 수 있어요.';
  $('notice').textContent = notice;
  $('notice').hidden = !notice;

  // 건물별로 묶기. 건물 안에서는 잠김 가능성 없는 방(그날 수업이 있어 문이 열려 있을 가능성이 높은 방) → 오래 비는 순
  const byBuilding = new Map();
  for (const r of results) {
    if (!byBuilding.has(r.room.building)) byBuilding.set(r.room.building, []);
    byBuilding.get(r.room.building).push(r);
  }
  const total = (b) => rooms.filter((r) => r.building === b).length;

  const box = $('results');
  box.innerHTML = '';
  if (state.selected.size === 0) { box.innerHTML = '<p class="empty">위에서 건물을 하나 이상 고르세요.</p>'; return; }
  if (results.length === 0) { box.innerHTML = '<p class="empty">조건에 맞는 빈 강의실이 없어요. 시간이나 최소 이용 시간을 바꿔 보세요.</p>'; return; }

  for (const b of [...byBuilding.keys()].sort((x, y) => x.localeCompare(y, 'ko'))) {
    const list = byBuilding.get(b).sort((x, y) =>
      (x.reasons.length > 0) - (y.reasons.length > 0) || y.minutes - x.minutes);
    const sec = document.createElement('section');
    sec.className = 'bld';
    sec.innerHTML = `<div class="bld-head"><h3>${esc(b)}</h3><span>${list.length} / ${total(b)}곳 빔</span></div><ul class="tiles"></ul>`;
    const ul = sec.querySelector('ul');
    for (const r of list) ul.appendChild(tile(r, day, from));
    box.appendChild(sec);
  }
}

function tile(r, day, from) {
  const noMore = r.nextClass === null;
  const locked = r.reasons.length > 0;
  const short = !noMore && r.minutes < SHORT;
  const until = noMore ? (state.mode === 'now' ? '오늘 남은 수업 없음' : '이후 수업 없음') : `${fmt(r.until)}까지 · <span class="len">${fmtLen(r.minutes)}</span>`;
  const tags = [];
  if (r.room.floor) tags.push(r.room.floor === 'B1' ? '지하' : `${r.room.floor}층`);
  if (locked) tags.push('<span class="lk">잠김 주의</span>');

  const li = document.createElement('li');
  li.innerHTML = `
    <button class="tile${short ? ' short' : ''}${locked ? ' locked' : ''}"
      title="${esc(locked ? '잠겨 있을 수 있음: ' + r.reasons.join(', ') : '주간 시간표 보기')}">
      <span class="no">${esc(r.room.room || r.room.building)}</span>
      <span class="until">${until}</span>
      ${tags.length ? `<span class="tags">${tags.join(' · ')}</span>` : ''}
    </button>`;
  li.querySelector('button').onclick = () => openRoom(r.room, day, from);
  return li;
}

// 강의실 주간 시간표
function openRoom(room, day, from) {
  $('dlgTitle').textContent = room.id;
  const floor = room.floor ? (room.floor === 'B1' ? '지하' : `${room.floor}층`) + '(호실 번호로 추정)' : '';
  $('dlgSub').textContent = [`주 ${room.weeklyPeriods * 0.5}시간 수업`, floor].filter(Boolean).join(' · ');
  const reasons = lockReasons(room, day);
  $('dlgHint').textContent = reasons.length ? `잠겨 있을 수 있음: ${reasons.join(', ')}` : '';
  const days = ['월', '화', '수', '목', '금'].concat(room.busy['토'] ? ['토'] : []);
  // 교시별로 어떤 수업인지
  const at = {};
  for (const c of room.courses) for (const p of c.periods) at[`${c.day}-${p}`] = c;
  const last = Math.max(18, ...Object.values(room.busy).flat()); // 기본은 18교시(18:00)까지, 늦은 수업이 있으면 그만큼
  let html = '<table class="grid"><thead><tr><th></th>' + days.map((d) => `<th class="${d === day ? 'today' : ''}">${d}</th>`).join('') + '</tr></thead><tbody>';
  const skip = {};
  for (let p = 1; p <= last; p++) {
    const isNow = from >= periodStart(p) && from < periodEnd(p);
    html += `<tr class="${p % 2 ? 'odd' : ''}"><th>${p % 2 ? fmt(periodStart(p)) : ''}</th>`;
    for (const d of days) {
      if (skip[`${d}-${p}`]) continue;
      const c = at[`${d}-${p}`];
      const here = d === day && isNow ? ' now' : '';
      if (c) {
        let span = 1;
        while (p + span <= last && at[`${d}-${p + span}`] === c) { skip[`${d}-${p + span}`] = true; span++; }
        html += `<td class="busy${here}" rowspan="${span}"><b>${esc(c.name)}</b><br>${esc(c.dept)}</td>`;
      } else {
        html += `<td class="${here.trim()}"></td>`;
      }
    }
    html += '</tr>';
  }
  html += '</tbody></table>';
  $('dlgGrid').innerHTML = html;
  $('roomDialog').showModal();
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
