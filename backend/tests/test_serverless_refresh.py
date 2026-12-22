"""Serverless refresh: one job per interval, and errors never break the list."""
import asyncio
import os

os.environ.setdefault("MONGO_URL", "mongodb://localhost:27017")
os.environ.setdefault("DB_NAME", "test_serverless")
os.environ.setdefault("JWT_SECRET", "test-only-secret-with-enough-length-123")

import server
from mongomock_motor import AsyncMongoMockClient


def test_claims_once_per_interval_and_survives_errors(monkeypatch):
    calls = []

    async def ingest():
        calls.append("ingest")
        raise RuntimeError("feed down")

    async def recheck():
        calls.append("recheck")

    async def run():
        monkeypatch.setattr(server, "db", AsyncMongoMockClient()["t"])
        monkeypatch.setattr(server, "ingest_feeds", ingest)
        monkeypatch.setattr(server, "recheck_purchase_links", recheck)
        monkeypatch.setattr(server, "ON_VERCEL", False)
        await server._refresh_on_request()
        assert calls == []
        monkeypatch.setattr(server, "ON_VERCEL", True)
        for _ in range(3):
            await server._refresh_on_request()
        assert calls == ["ingest", "recheck"]

    asyncio.run(run())


def test_stale_feed_items_do_not_crowd_out_current_deals(monkeypatch):
    from datetime import timedelta

    def item(n, age_hours):
        return {"type": "deal", "title": f"Deal {n}", "shop": "Shop", "category": "Sonstiges", "description": "",
                "original_price": None, "glitched_price": 1.0, "discount_pct": 0, "coupon_code": None,
                "product_id": None, "url": None, "image_url": None, "source": "s", "source_label": "S",
                "source_url": f"https://example.com/{n}", "temperature": None,
                "published_at": server._now() - timedelta(hours=age_hours)}

    async def feeds():
        return [item(n, 200) for n in range(60)] + [item(n, 1) for n in range(60, 70)], 1

    async def run():
        monkeypatch.setattr(server, "db", AsyncMongoMockClient()["t"])
        monkeypatch.setattr(server, "fetch_all_feeds", feeds)
        monkeypatch.setattr(server, "EMERGENT_LLM_KEY", "")
        res = await server.ingest_feeds()
        assert res["scan"]["found_count"] == 10

    asyncio.run(run())
