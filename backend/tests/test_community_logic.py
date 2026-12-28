import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from community import PERKS, normalize_url, rank_for


def test_rank_thresholds():
    assert rank_for(0)["rank"] == "Scout"
    assert rank_for(100)["rank"] == "Spotter"
    assert rank_for(999)["rank"] == "Hunter"
    assert rank_for(1000) == {"rank": "Legend", "next_rank": None, "points_to_next": 0}


def test_points_to_next():
    assert rank_for(40)["points_to_next"] == 60


def test_normalize_url_strips_tracking():
    assert normalize_url("https://Shop.de/p/1?utm_source=x&a=1#top") == "https://shop.de/p/1?a=1"


def test_normalize_url_rejects_unsafe():
    for bad in ["http://shop.de/p", "https://shop.de/", "https://u:p@shop.de/p", "javascript:alert(1)", ""]:
        assert normalize_url(bad) is None


def test_perks_have_cost():
    assert all(p["cost"] > 0 and p["hours"] > 0 for p in PERKS.values())
