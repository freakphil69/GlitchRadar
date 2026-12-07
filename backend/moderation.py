"""Moderation fuer GlitchRadar: Melden, Blockieren, Kommentare mit Filter.

Einbinden in server.py (nach make_auth):
    from moderation import make_moderation
    api_router.include_router(make_moderation(db, current_user))
"""
import re
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

AUTO_HIDE_REPORTS = 3
MAX_COMMENTS_PER_MIN = 5
REPORT_REASONS = {"spam", "beleidigung", "nacktheit", "gewalt", "illegal", "kindesmissbrauch", "sonstiges"}
URGENT_REASONS = {"kindesmissbrauch", "illegal"}

# Kleine Startliste; bewusst erweiterbar. Treffer werden abgelehnt, nicht still veraendert.
BAD_WORDS = {
    "arschloch", "fotze", "hurensohn", "wichser", "scheisse", "scheiße", "fick", "ficken",
    "nutte", "schlampe", "missgeburt", "fuck", "shit", "bitch", "asshole", "cunt", "nigger",
}
BLOCKED_TOPICS = re.compile(
    r"darknet|dark\s*web|onion|kinderporn|kindesmissbrauch|\bcp\b|pedo|pädo|paedo|nacktbilder|nudes",
    re.I,
)
LINK_RE = re.compile(r"(https?://|www\.|\b[\w-]+\.(?:com|de|net|org|io|ru|onion)\b|t\.me/)", re.I)
_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i"})


def _normalize(text: str) -> str:
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z]", "", t.translate(_LEET))


def check_text(text: str) -> Optional[str]:
    """Gibt einen Ablehngrund zurueck oder None, wenn der Text ok ist."""
    if not text or not text.strip():
        return "Der Kommentar ist leer."
    if LINK_RE.search(text):
        return "Links sind in Kommentaren nicht erlaubt."
    if BLOCKED_TOPICS.search(text):
        return "Dieser Inhalt ist hier nicht erlaubt."
    flat = _normalize(text)
    if any(_normalize(w) in flat for w in BAD_WORDS):
        return "Bitte bleib respektvoll, keine Kraftausdruecke oder Beleidigungen."
    return None


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class ReportIn(BaseModel):
    target_type: str = Field(pattern="^(comment|user|glitch)$")
    target_id: str = Field(min_length=1, max_length=100)
    reason: str
    details: Optional[str] = Field(default=None, max_length=500)


class BlockIn(BaseModel):
    user_id: str = Field(min_length=1, max_length=100)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def make_moderation(db, current_user):
    router = APIRouter(prefix="/api")

    async def blocked_ids(user_id: str) -> set:
        rows = await db.blocks.find({"user_id": user_id}, {"_id": 0, "blocked_id": 1}).to_list(1000)
        return {r["blocked_id"] for r in rows}

    @router.get("/glitches/{glitch_id}/comments")
    async def list_comments(glitch_id: str, user: dict = Depends(current_user)):
        hidden_authors = await blocked_ids(user["user_id"])
        rows = await db.comments.find(
            {"glitch_id": glitch_id, "hidden": {"$ne": True}}, {"_id": 0}
        ).sort("created_at", -1).to_list(100)
        return [r for r in rows if r["author_id"] not in hidden_authors]

    @router.post("/glitches/{glitch_id}/comments", status_code=201)
    async def add_comment(glitch_id: str, body: CommentIn, user: dict = Depends(current_user)):
        if await db.bans.find_one({"user_id": user["user_id"]}, {"_id": 1}):
            raise HTTPException(status_code=403, detail="Dein Konto ist fuer Kommentare gesperrt.")
        reason = check_text(body.text)
        if reason:
            raise HTTPException(status_code=422, detail=reason)
        since = _now() - timedelta(minutes=1)
        recent = await db.comments.count_documents({"author_id": user["user_id"], "created_at": {"$gte": since}})
        if recent >= MAX_COMMENTS_PER_MIN:
            raise HTTPException(status_code=429, detail="Zu viele Kommentare. Bitte kurz warten.")
        doc = {
            "comment_id": f"c_{uuid.uuid4().hex[:12]}",
            "glitch_id": glitch_id,
            "author_id": user["user_id"],
            "author_name": (user.get("name") or "Nutzer")[:40],
            "text": body.text.strip(),
            "hidden": False,
            "created_at": _now(),
        }
        await db.comments.insert_one(dict(doc))
        return doc

    @router.delete("/comments/{comment_id}")
    async def delete_comment(comment_id: str, user: dict = Depends(current_user)):
        res = await db.comments.delete_one({"comment_id": comment_id, "author_id": user["user_id"]})
        if res.deleted_count == 0:
            raise HTTPException(status_code=404, detail="Kommentar nicht gefunden")
        return {"ok": True}

    @router.post("/reports", status_code=201)
    async def report(body: ReportIn, user: dict = Depends(current_user)):
        reason = body.reason.strip().lower()
        if reason not in REPORT_REASONS:
            raise HTTPException(status_code=422, detail="Ungueltiger Meldegrund")
        if await db.reports.find_one({"reporter_id": user["user_id"], "target_type": body.target_type,
                                      "target_id": body.target_id}, {"_id": 1}):
            return {"ok": True, "duplicate": True}
        await db.reports.insert_one({
            "report_id": f"r_{uuid.uuid4().hex[:12]}",
            "reporter_id": user["user_id"],
            "target_type": body.target_type,
            "target_id": body.target_id,
            "reason": reason,
            "details": (body.details or "").strip(),
            "urgent": reason in URGENT_REASONS,
            "status": "open",
            "created_at": _now(),
        })
        if body.target_type == "comment":
            count = await db.reports.count_documents({"target_type": "comment", "target_id": body.target_id})
            if count >= AUTO_HIDE_REPORTS or reason in URGENT_REASONS:
                await db.comments.update_one({"comment_id": body.target_id}, {"$set": {"hidden": True}})
        return {"ok": True}

    @router.get("/blocks")
    async def list_blocks(user: dict = Depends(current_user)):
        return sorted(await blocked_ids(user["user_id"]))

    @router.post("/blocks", status_code=201)
    async def block(body: BlockIn, user: dict = Depends(current_user)):
        if body.user_id == user["user_id"]:
            raise HTTPException(status_code=422, detail="Du kannst dich nicht selbst blockieren.")
        await db.blocks.update_one(
            {"user_id": user["user_id"], "blocked_id": body.user_id},
            {"$set": {"user_id": user["user_id"], "blocked_id": body.user_id, "created_at": _now()}},
            upsert=True,
        )
        return {"ok": True}

    @router.delete("/blocks/{blocked_id}")
    async def unblock(blocked_id: str, user: dict = Depends(current_user)):
        await db.blocks.delete_one({"user_id": user["user_id"], "blocked_id": blocked_id})
        return {"ok": True}

    return router
