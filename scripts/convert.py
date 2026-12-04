"""
학교 수업시간표 엑셀(통합학사정보 > 수업시간표 조회 > 엑셀)을
강의실별 주간 사용표(data/rooms.json)로 변환한다.

사용법: python scripts/convert.py data/timetable.xlsx 2026-2
"""
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import pandas as pd

DAYS = ["월", "화", "수", "목", "금", "토"]
MAX_PERIOD = 30  # 1교시 09:00 ~ 30교시 23:30, 30분 단위

# 엑셀 열 위치 (첫 두 줄은 머리글)
COL_DEPT, COL_NAME, COL_PROF, COL_TIME, COL_ROOM = 0, 5, 12, 13, 14

# 본캠퍼스(청계)가 아닌 곳. 이 앱은 본캠만 다루므로 변환에서 뺀다
MAIN_CAMPUS = "청계(본캠)"
OTHER_CAMPUS = [
    ("(담양)", "담양캠퍼스"),
    ("대불산학캠퍼스", "대불산학캠퍼스"),
    ("신해양캠퍼스", "신해양캠퍼스"),
    ("목포캠퍼스", "목포캠퍼스"),
    ("에너지밸리", "에너지밸리(나주)"),
]
# 강의실이 아닌 곳 (빈 강의실 찾기 대상에서 제외)
NOT_A_ROOM = re.compile(r"^(병원|대운동장|골프장|테니스장|검도장|부속농장|체육관$)")

# 이름에 이런 단어가 있으면 장비가 있거나 평소 잠겨 있을 가능성이 높다
LOCK_WORDS = re.compile(
    r"실습|실험|공정실|스튜디오|합주실|합창실|연주홀|조각실|판화실|서양화|한국화|디자인|"
    r"레슨실|연구실|전산실|컴퓨터실|조경|제도실|계측실|교육실|강당|랩실"
)
LOCK_BUILDINGS = {"학군단", "부속공장", "박물관", "체육관"}
LOW_USE_PERIODS = 6  # 일주일 동안 6교시(3시간) 이하로만 쓰는 방


def parse_time(text):
    """'월10,11,12 수13,14,15' -> [('월', [10,11,12]), ('수', [13,14,15])]"""
    groups = []
    for token in str(text).split():
        m = re.fullmatch(r"([월화수목금토일])([\d,]+)", token)
        if not m:
            raise ValueError(f"강의시간 형식 오류: {text!r}")
        periods = [int(p) for p in m.group(2).split(",") if p]
        groups.append((m.group(1), periods))
    return groups


def split_room(text):
    """강의실 문자열 -> (캠퍼스, 건물, 호실). 강의실이 아니면 None."""
    text = re.sub(r"\s+", " ", text.strip())
    if not text or NOT_A_ROOM.match(text):
        return None
    campus = MAIN_CAMPUS
    for prefix, name in OTHER_CAMPUS:
        if text.startswith(prefix):
            campus = name
    if text.startswith("목포캠퍼스 "):
        parts = text.split(" ", 2)
        return campus, " ".join(parts[:2]), parts[2] if len(parts) > 2 else ""
    m = re.match(r"^(에너지밸리산학융합지구)\s*(.*)$", text)
    if m:
        return campus, m.group(1), m.group(2)
    if " " not in text:
        return campus, text, ""
    building, room = text.split(" ", 1)
    return campus, building, room


def guess_floor(room):
    """호실 번호의 첫 자리로 층을 추정한다. B로 시작하면 지하."""
    m = re.search(r"(B?)(\d{3,4})", room)
    if not m:
        return None
    return "B1" if m.group(1) else m.group(2)[0]


def main(xlsx, semester):
    df = pd.read_excel(xlsx, header=None, skiprows=2, dtype=str).fillna("")
    rooms = {}
    usage = defaultdict(lambda: defaultdict(set))  # room_id -> day -> {period}
    courses = defaultdict(list)
    skipped_no_time = 0
    skipped_not_room = set()
    skipped_other_campus = set()

    for _, row in df.iterrows():
        time_text, room_text = row[COL_TIME].strip(), row[COL_ROOM].strip()
        if not time_text or not room_text:
            skipped_no_time += 1
            continue
        groups = parse_time(time_text)
        room_list = [r.strip() for r in room_text.split(",") if r.strip()]

        # 강의실이 여러 개면 시간 묶음과 순서대로 짝짓는다 (월→첫 번째 방, 수→두 번째 방).
        # 개수가 안 맞으면 모든 시간에 모든 방을 사용 중으로 본다 (빈 방이라고 잘못 안내하지 않기 위해).
        if len(room_list) == len(groups):
            pairs = [(room_list[i], [groups[i]]) for i in range(len(groups))]
        else:
            pairs = [(r, groups) for r in room_list]

        for room_raw, gs in pairs:
            parsed = split_room(room_raw)
            if parsed is None:
                skipped_not_room.add(room_raw)
                continue
            campus, building, room = parsed
            if campus != MAIN_CAMPUS:
                skipped_other_campus.add(room_raw)
                continue
            rid = f"{building} {room}".strip()
            rooms.setdefault(rid, {"id": rid, "building": building,
                                   "room": room, "floor": guess_floor(room)})
            for day, periods in gs:
                usage[rid][day].update(periods)
                courses[rid].append({
                    "name": row[COL_NAME].strip(),
                    "dept": row[COL_DEPT].strip(),
                    "prof": row[COL_PROF].strip(),
                    "day": day,
                    "periods": periods,
                })

    out = []
    for rid, info in rooms.items():
        busy = {d: sorted(usage[rid][d]) for d in DAYS if usage[rid][d]}
        weekly = sum(len(v) for v in busy.values())
        reasons = []
        if LOCK_WORDS.search(info["room"]) or info["building"] in LOCK_BUILDINGS:
            reasons.append("실습실·특수 공간")
        names = [c["name"] for c in courses[rid]]
        if names and sum(bool(re.search(r"실습|실험|실기", n)) for n in names) / len(names) >= 0.5:
            reasons.append("실습 수업 위주")
        if weekly <= LOW_USE_PERIODS:
            reasons.append(f"주 {weekly * 0.5:g}시간만 사용")
        out.append({**info, "busy": busy, "weeklyPeriods": weekly,
                    "lockHint": reasons, "courses": courses[rid]})

    out.sort(key=lambda r: (r["building"], r["room"]))
    result = {
        "semester": semester,
        "campus": MAIN_CAMPUS,
        "source": "국립목포대학교 통합학사정보 > 수업시간표 조회",
        "periodStart": "09:00",
        "periodMinutes": 30,
        "maxPeriod": MAX_PERIOD,
        "rooms": out,
    }
    Path("data").mkdir(exist_ok=True)
    Path("data/rooms.json").write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"강좌 {len(df)}개 중 시간·강의실 없음 {skipped_no_time}개 제외")
    print(f"본캠 강의실 {len(out)}곳 (다른 캠퍼스 {len(skipped_other_campus)}곳 제외)")
    print(f"강의실이 아니라서 제외: {len(skipped_not_room)}곳 {sorted(skipped_not_room)}")
    print(f"잠김 가능성 표시: {sum(bool(r['lockHint']) for r in out)}곳")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)에서 한글 출력이 깨지지 않게
    main(sys.argv[1] if len(sys.argv) > 1 else "data/timetable.xlsx",
         sys.argv[2] if len(sys.argv) > 2 else "2026-2")
