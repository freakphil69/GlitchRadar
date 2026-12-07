import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from moderation import check_text  # noqa: E402
from moderation import make_moderation
from review_comments import decide
import asyncio
import pytest
import httpx
from bson import ObjectId
from fastapi import FastAPI, Header, HTTPException
from mongomock_motor import AsyncMongoMockClient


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


@pytest.mark.parametrize("text", ["Torpedo", "Pedometer", "Onion Rings", "Das hit Paket", "5 hits", "Bei mediamarkt.de gesehen."])
def test_deal_language(text):
    assert check_text(text) is None


@pytest.mark.parametrize("text", ["mediamarkt.de/kaufen", "https://mediamarkt.de", "x.mediamarkt.de", "example.onion", "Shit10", "Scheiße", "geh ficken"])
def test_rejected(text):
    assert check_text(text) is not None


def test_publication_reports_and_blocks():
    async def scenario():
        db = AsyncMongoMockClient().test
        oid = ObjectId()
        await db.glitches.insert_one({"_id": oid})
        app = FastAPI()

        def actor(x_user: str = Header(default="")):
            if not x_user:
                raise HTTPException(401)
            return {"user_id": x_user, "name": "Private Name"}

        app.include_router(make_moderation(db, actor))
        path = f"/api/glitches/{oid}/comments"
        def headers(user):
            return {"x-user": user}
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as api:
            async def submit(text):
                return await api.post(path, headers=headers("writer"), json={"text": text, "rules_accepted": True})
            async def visible(user):
                res = await api.get(path, headers=headers(user))
                assert res.status_code == 200
                return [item["comment_id"] for item in res.json()]
            assert (await api.get(path)).status_code == 401
            assert (await submit("https://example.com")).status_code == 422
            assert await db.comments.count_documents({}) == 0
            created = await submit("Bei mediamarkt.de gesehen.")
            assert created.status_code == 201
            cid = created.json()["comment_id"]
            assert created.json() == {"comment_id": cid, "status": "pending"}
            assert await visible("reader") == await visible("writer") == []
            # Use the same synchronous decision logic as the trusted operator CLI.
            sync_db = db.comments.collection.database
            assert decide(sync_db, cid, "approve")
            await db.comments.insert_one({"glitch_id": str(oid), "comment_id": "legacy", "text": "old", "author_id": "writer", "hidden": False})
            assert await visible("reader") == [cid]
            assert (await api.post("/api/blocks", headers=headers("reader"), json={"user_id": "writer"})).status_code == 201
            assert await visible("reader") == [] and await visible("other") == [cid]
            assert (await api.delete("/api/blocks/writer", headers=headers("reader"))).status_code == 200
            assert await visible("reader") == [cid]
            async def report(user, reason):
                res = await api.post("/api/reports", headers=headers(user), json={"target_id": cid, "target_type": "comment", "reason": reason})
                assert res.status_code == 201
            await report("reader", "spam")
            await report("reader", "spam")
            assert await db.reports.count_documents({}) == 1
            assert await visible("reader") == [] and await visible("other") == [cid]
            await report("second", "spam")
            assert await visible("other") == [cid]
            await report("third", "spam")
            assert await visible("other") == []

            ideas = "/api/ideas/posts"
            assert (await api.post(ideas, headers=headers("writer"), json={"text": "Mehr Filter, bitte."})).status_code == 422
            idea = await api.post(ideas, headers=headers("writer"), json={"text": "Mehr Filter, bitte.", "rules_accepted": True})
            assert idea.status_code == 201
            assert (await api.get(ideas, headers=headers("reader"))).json() == []
            assert decide(sync_db, idea.json()["comment_id"], "approve")
            assert (await api.get(ideas, headers=headers("reader"))).json()[0]["text"] == "Mehr Filter, bitte."
            assert await visible("reader") == []
            assert not decide(sync_db, cid, "approve")
            second = (await submit("Anderer Dealpreis")).json()["comment_id"]
            assert decide(sync_db, second, "approve")
            cid = second
            await report("reader", "kindesmissbrauch")
            assert await visible("other") == []
            rejected = (await submit("Nicht zum Thema")).json()["comment_id"]
            assert decide(sync_db, rejected, "reject")
            assert not decide(sync_db, rejected, "approve")
            assert await visible("other") == []

    asyncio.run(scenario())
