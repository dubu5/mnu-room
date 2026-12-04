"""
README용 스크린샷을 찍는다. 시각을 고정해서 언제 실행해도 같은 화면이 나온다.

사용법:
  python -m http.server        # 다른 터미널에서 먼저 실행
  python scripts/screenshots.py

필요: pip install playwright (브라우저는 Windows에 기본으로 있는 Edge를 쓴다)
결과: docs/images/*.png
"""
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright

URL = "http://localhost:8000/"
OUT = Path("docs/images")
KST = ZoneInfo("Asia/Seoul")
TUE_1110 = datetime(2026, 12, 8, 11, 10, tzinfo=KST)   # 화요일 오전, 수업이 많은 시간
FRI_1100 = datetime(2026, 12, 11, 11, 0, tzinfo=KST)   # 금요일: 공과대학4호관 310 현장 검증 사례


def open_page(browser, when, width=1280, height=900, mobile=False):
    ctx = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2 if mobile else 1,
        is_mobile=mobile, has_touch=mobile,
        locale="ko-KR", timezone_id="Asia/Seoul",
    )
    page = ctx.new_page()
    page.clock.set_fixed_time(when)
    page.goto(URL)
    page.wait_for_selector(".tile")
    return ctx, page


def shot(page, selector, path, pad=16):
    # 요소만 찍되 가장자리가 잘리지 않게 여백을 둔다
    box = page.locator(selector).bounding_box()
    page.screenshot(path=path, full_page=True, clip={
        "x": max(0, box["x"] - pad), "y": max(0, box["y"] - pad),
        "width": box["width"] + pad * 2, "height": box["height"] + pad * 2})


def only_building(page, name):
    # "전체"가 켜진 상태에서 건물 칩을 누르면 그 건물만 보인다
    page.locator("#buildings .chip", has_text=name).click()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge")

        # 1. 지금 빈 강의실 (화 11:10)
        ctx, page = open_page(browser, TUE_1110)
        page.screenshot(path=OUT / "01-now.png")
        ctx.close()

        # 2. 시간 지정 (수 13:00부터 2시간 이상)
        ctx, page = open_page(browser, TUE_1110)
        page.click("#modePick")
        page.select_option("#day", "수")
        page.select_option("#start", str(13 * 60))
        page.select_option("#minLen", "120")
        page.screenshot(path=OUT / "02-pick.png")
        ctx.close()

        # 3~5. 현장 검증 사례: 금 11:00, 공과대학4호관
        ctx, page = open_page(browser, FRI_1100)
        only_building(page, "공과대학4호관")
        shot(page, "#results", OUT / "03-fri-4ho.png")
        page.locator("#lockHelp summary").click()
        shot(page, "#lockHelp", OUT / "05-lock-help.png", pad=8)
        page.locator(".tile", has_text="310").click()
        page.wait_for_selector("dialog[open]")
        page.locator("dialog").screenshot(path=OUT / "04-dialog-310.png")
        ctx.close()

        # 6. 모바일 (화 11:10)
        ctx, page = open_page(browser, TUE_1110, width=390, height=844, mobile=True)
        page.screenshot(path=OUT / "06-mobile.png")
        ctx.close()

        browser.close()
    for f in sorted(OUT.glob("*.png")):
        print(f, f.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
