"""원본 엑셀과 rooms.json 대조: 강의실 20곳을 무작위로 골라, 엑셀에서 그 강의실 이름이 들어간
모든 강좌의 시간을 따로 모은 뒤 rooms.json의 사용 시간과 비교한다."""
import json, random, re, sys
import pandas as pd
sys.stdout.reconfigure(encoding='utf-8')  # Windows 콘솔(cp949)에서 한글 출력이 깨지지 않게
df = pd.read_excel('data/timetable.xlsx', header=None, skiprows=2, dtype=str).fillna('')
data = json.load(open('data/rooms.json', encoding='utf-8'))
random.seed(42)
sample = random.sample(data['rooms'], 20)  # rooms.json에는 본캠 강의실만 있다
bad = 0
for r in sample:
    expect = {}
    for _, row in df.iterrows():
        rooms = [x.strip() for x in row[14].split(',') if x.strip()]
        groups = row[13].split()
        for i, name in enumerate(rooms):
            if re.sub(r'\s+', ' ', name) != r['id']:
                continue
            gs = [groups[i]] if len(rooms) == len(groups) else groups
            for g in gs:
                d, ps = g[0], g[1:].split(',')
                expect.setdefault(d, set()).update(int(p) for p in ps)
    got = {d: set(v) for d, v in r['busy'].items()}
    ok = expect == got
    bad += not ok
    print(('OK  ' if ok else 'DIFF'), r['id'], '' if ok else f'\n  엑셀={expect}\n  변환={got}')
print(f'\n{20 - bad}/20 일치')
