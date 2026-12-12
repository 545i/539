"""快速上傳文字解析(importer.parse)的邊界容錯。

重點:號碼行裡多打的底線 / 空白(手滑很常見)不該讓整行「看不懂」被丟掉。
2026-08 真實案例:`03_21_28_×50`(號碼與 x 之間多一個底線)整行判讀失敗。
"""
import pytest

from backend import edition_store, group_store
from backend.data import get_game
from backend.routers import importer


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(group_store, "_db_path", lambda: tmp_path / "group.db")
    monkeypatch.setattr(edition_store, "_db_path", lambda: tmp_path / "edition.db")
    g = get_game("lotto539")
    odds = edition_store.get_odds(1, "lotto539")
    return g, odds


def _parse(env, text):
    g, odds = env
    return importer.parse(text, g, odds)


def test_stray_underscore_before_x(env):
    """`03_21_28_×50` —— 號碼與 x 間多一個底線,仍要正確解析成 3 顆 × 50 車。"""
    items, errors = _parse(env, "03_21_28_×50")
    assert errors == []
    assert len(items) == 1
    assert items[0].balls == [3, 21, 28]
    assert items[0].units == 50


def test_double_underscore_between_numbers(env):
    """號碼間連續底線 `03__21_28×50` 也要吸收掉。"""
    items, errors = _parse(env, "03__21_28×50")
    assert errors == []
    assert items[0].balls == [3, 21, 28]


def test_full_block_second_line_no_longer_fails(env):
    """使用者回報的整段:第二組(03_21_28_×50)以前判讀失敗,現在應成功。"""
    text = ("12_16×60\n"
            "03_21_28_×50\n"
            "_____\n"
            "07_33_36\n"
            "八顆三星1500\n"
            "八顆四星1500\n"
            "10_18\n"
            "20_29\n"
            "其他400")
    items, errors = _parse(env, text)
    # 兩個下注行(single/multi)都要在,且沒有「看不懂」錯誤
    assert not any("看不懂" in e["message"] for e in errors)
    balls_sets = [it.balls for it in items]
    assert [12, 16] in balls_sets
    assert [3, 21, 28] in balls_sets


def test_pick_line_trailing_underscore(env):
    """純選號行結尾多底線 `07_33_36_` 仍算一行選號(不報錯)。"""
    items, errors = _parse(env, "07_33_36_\n八顆三星1500")
    assert not any("看不懂" in e["message"] for e in errors)


def test_genuinely_bad_line_still_flagged(env):
    """容錯不能矯枉過正:真的亂打的行還是要報「看不懂」。"""
    items, errors = _parse(env, "這是一行亂七八糟的字")
    assert any("看不懂" in e["message"] for e in errors)


def test_combo9000_x_form(env):
    """9000碰x10 → 0.1 支(數字/100=支數)、900 碰、mode=combo9000。"""
    items, errors = _parse(env, "9000碰x10")
    assert errors == []
    assert len(items) == 1
    it = items[0]
    assert it.mode == "combo9000"
    assert it.units == 0.1
    assert it.bets_count == 900
    assert it.balls == []


def test_combo9000_full_and_fullwidth(env):
    """9000碰X100 → 1 支(全包一支);全形 Ｘ 與空白也認。"""
    items, _ = _parse(env, "9000碰Ｘ100")
    assert items[0].units == 1.0 and items[0].bets_count == 9000
    items2, _ = _parse(env, "9000碰 x 250")
    assert items2[0].units == 2.5


def test_combo9000_decimal_multiplier(env):
    """小數乘數 = 直接指定支數(不 ÷100):9000碰x0.5 → 0.5 支、4500 碰。
    (整數才走 ÷100;寫小數時使用者是直接給支數 —— 舊版誤算成 0.005 支)。"""
    items, errors = _parse(env, "9000碰x0.5")
    assert errors == []
    assert items[0].units == 0.5
    assert items[0].bets_count == 4500


def test_combo9000_zero_rejected(env):
    items, errors = _parse(env, "9000碰x0")
    assert items == [] and errors and "大於 0" in errors[0]["message"]


def test_combo9000_marksix_rejected(monkeypatch, tmp_path):
    monkeypatch.setattr(group_store, "_db_path", lambda: tmp_path / "group.db")
    monkeypatch.setattr(edition_store, "_db_path", lambda: tmp_path / "edition.db")
    g = get_game("marksix")
    odds = edition_store.get_odds(1, "marksix")
    items, errors = importer.parse("9000碰x10", g, odds)
    assert items == [] and errors and "六合彩不支援9000碰" in errors[0]["message"]


def test_recost_base_override_per_record(env):
    """逐筆基礎成本覆蓋:base 傳入就用它重算,不動版盤口。"""
    g, odds = env
    notes = g.num_max - 1
    # 二合:base 是每注,cost = 顆×車×(base×38)
    it = importer._recost(g, odds, "single", [3, 4], 380, 0, base=80)
    assert it.base_cost == 80 and it.cost == 2 * 380 * (80 * notes)
    # 不傳 base → 吃版預設(72.5)
    it0 = importer._recost(g, odds, "single", [3, 4], 380, 0)
    assert it0.base_cost == odds["pair_bet_cost"] == 72.5
    # 1800碰:base 每注直接套
    itp = importer._recost(g, odds, "pillar1800", [], 1, 0, base=60)
    assert itp.base_cost == 60 and itp.cost == 1800 * 60
    # 9000碰:base 每碰直接套(0.2支)
    itc = importer._recost(g, odds, "combo9000", [], 0.2, 0, base=48)
    assert itc.base_cost == 48 and abs(itc.cost - 9000 * 48 * 0.2) < 1e-6


def test_recost_base_none_uses_edition(env):
    """base=None(沒覆蓋)→ to_record 帶出版盤口的基礎成本供前端顯示。"""
    g, odds = env
    it = importer._recost(g, odds, "combo9000", [], 1, 0)
    rec = importer.to_record(it, g, "2026-08-29", "", 1)
    assert rec["baseCost"] == odds["combo_cost4"]


def test_recost_ball_deltas_saved_to_record(env):
    """個別號碼加價:成本逐顆算,且加價存進紀錄 ballDeltas(週期帳明細要顯示)。"""
    g, odds = env
    notes = g.num_max - 1
    it = importer._recost(g, odds, "multi", [9, 15, 19, 20], 20, 0,
                          ball_deltas={"15": 2, "19": 0})
    assert it.cost == 20 * ((72.5 * 3 + 74.5) * notes)
    assert it.ball_deltas == {"15": 2.0}           # 0 不存
    rec = importer.to_record(it, g, "2026-10-02", "")
    assert rec["ballDeltas"] == {"15": 2.0}
    # 沒加價 → 空 dict
    rec0 = importer.to_record(importer._recost(g, odds, "single", [2], 50, 0), g, "2026-10-02", "")
    assert rec0["ballDeltas"] == {}


def _detail(item):
    return [(d["n"], d["cars"]) for d in item.ball_detail]


def test_same_line_segments_per_ball_cars(env):
    """`08_19x50車 35x100車` —— 同一行多段:整行屬於該行的組(2組),逐顆車數存 ballDetail。"""
    items, errors = _parse(env, "01_20x20車\n08_19x50車 35x100車")
    assert errors == []
    assert [it.mode for it in items] == ["single", "multi"]
    assert items[0].balls == [1, 20] and items[0].units == 20
    assert _detail(items[1]) == [(8, 50), (19, 50), (35, 100)]
    assert items[1].cost == pytest.approx(200 * 2755)


def test_same_line_segments_same_cars_collapse(env):
    """同行各段車數都一樣 → 一般 2組 紀錄(不存逐顆)。"""
    items, errors = _parse(env, "01_20x20\n08_19x50 35_36x50")
    assert errors == []
    assert items[1].balls == [8, 19, 35, 36] and items[1].units == 50
    assert items[1].ball_detail == []


def test_independent_single_ball_lines_go_to_group2(env):
    """一行一顆的獨立號碼不佔組序,全部併進 2組(含同單的 2組 下注行)。"""
    items, errors = _parse(env, "01_20x20車\n08_19_35x50車\n12x30車\n27x5車")
    assert errors == []
    assert [it.mode for it in items] == ["single", "multi"]
    assert _detail(items[1]) == [(8, 50), (19, 50), (35, 50), (12, 30), (27, 5)]


# ── 補價:車數後面直接寫每注價(02x150車72.2 / 02x150@72.2)────────────
# 2026-12-12 真實案例:原單 02/12/22 各 600/550/700 車,之後各補到 750 車、
# 補的那批每注價不同。同號兩種價存不進同一筆 → 有寫價的另併一筆「補價」紀錄。
# 測試盤口每注 72.5(2755/38),漲幅與真實單相同(+0.4 / +1.2)。
_TOPUP = "02x600車\n12x550車\n22x700車\n02x150車72.9\n12x200車73.7\n22x50車72.9"


def _detail_base(item):
    return [(d["n"], d["cars"], d["base"]) for d in item.ball_detail]


def test_priced_lines_become_separate_record(env):
    items, errors = _parse(env, _TOPUP)
    assert errors == []
    assert [it.mode for it in items] == ["multi", "multi"]
    assert _detail(items[0]) == [(2, 600), (12, 550), (22, 700)]
    assert _detail_base(items[1]) == [(2, 150, 72.9), (12, 200, 73.7), (22, 50, 72.9)]


def test_priced_record_markup_matches_hand_ledger(env):
    """漲價收入 = 02、22 共 200 車 × 38 支 × 0.4 + 12 共 200 車 × 38 支 × 1.2 = 12160。"""
    items, _ = _parse(env, _TOPUP)
    at_base = (150 + 200 + 50) * 2755
    assert items[1].cost - at_base == pytest.approx(3040 + 9120)
    assert "漲" in items[1].cost_expr


def test_price_with_at_sign(env):
    items, errors = _parse(env, "02x150@72.9\n12x200 @ 73.7")
    assert errors == []
    assert _detail_base(items[0]) == [(2, 150, 72.9), (12, 200, 73.7)]


def test_priced_same_ball_same_price_sums(env):
    items, errors = _parse(env, "02x100車72.9\n12x100車72.9\n02x50車72.9")
    assert errors == []
    assert len(items) == 1
    assert sorted(_detail(items[0])) == [(2, 150), (12, 100)]


def test_priced_same_ball_two_prices_split(env):
    """同號兩種補價 → 分成兩筆,不合併成錯的價。"""
    items, errors = _parse(env, "02x100車72.9\n02x50車73.5")
    assert errors == []
    assert len(items) == 2
    assert [(it.units, it.base_cost) for it in items] == [(100, 72.9), (50, 73.5)]


def test_priced_group_line_uses_price_for_all_balls(env):
    items, errors = _parse(env, "09_15x20車73")
    assert errors == []
    assert items[0].balls == [9, 15] and items[0].units == 20
    assert items[0].cost == pytest.approx(2 * 20 * 73 * 38)


def test_priced_record_exposes_per_ball_breakdown(env):
    """預覽要逐顆列出小計與漲價(後端算,前端只顯示)。"""
    g, _ = env
    items, _ = _parse(env, _TOPUP)
    rows = {d["n"]: d for d in items[1].ball_detail}
    assert rows[2]["markup"] == pytest.approx(150 * 38 * 0.4)
    assert rows[12]["markup"] == pytest.approx(200 * 38 * 1.2)
    assert rows[12]["cost"] == pytest.approx(200 * 38 * 73.7)
    rec = importer.to_record(items[1], g, "2026-12-12", "")
    assert rec["markup"] == pytest.approx(12160)
    assert importer.to_record(items[0], g, "2026-12-12", "")["markup"] == 0
