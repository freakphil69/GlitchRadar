import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from moderation import check_text  # noqa: E402


def test_clean_text_ok():
    assert check_text("Der Deal hat bei mir geklappt, danke!") is None


def test_empty_rejected():
    assert check_text("   ") is not None


def test_profanity_rejected_including_leet():
    assert check_text("du Arschloch") is not None
    assert check_text("du a r s c h l o c h") is not None
    assert check_text("what a sh1t deal") is not None


def test_links_rejected():
    assert check_text("schau https://example.com") is not None
    assert check_text("mehr auf deals.ru") is not None


def test_blocked_topics_rejected():
    assert check_text("verkaufe Zeug im Darknet") is not None
