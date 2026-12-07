"""Deal comments: reject obvious violations, publish only after human review."""
import re
import unicodedata
import uuid
from bson import ObjectId
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

AUTO_HIDE_REPORTS = 3
IDEAS_ROOM = "board:ideas"
MAX_COMMENTS_PER_MIN = 5
REPORT_REASONS = {"spam", "beleidigung", "nacktheit", "gewalt", "illegal", "kindesmissbrauch", "sonstiges"}
URGENT_REASONS = {"kindesmissbrauch", "illegal"}

# Kleine Startliste; bewusst erweiterbar. Treffer werden abgelehnt, nicht still veraendert.
BAD_WORDS = {
    "arschloch", "fotze", "hurensohn", "wichser", "scheisse", "scheiße", "fick", "ficken",
    "nutte", "schlampe", "missgeburt", "fuck", "shit", "bitch", "asshole", "cunt", "nigger",
}
BLOCKED_TOPICS = re.compile(
    r"\b(?:darknet\w*|dark\s*web\w*|kinderporn\w*|kindesmissbrauch\w*|cp|(?:pedo|pädo|paedo)(?:phil\w*)?|nacktbilder\w*|nudes)\b",
    re.I,
)
LINK_RE = re.compile(r"(?:[a-z][\w+.-]*://|www\.|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,63}\b)", re.I)
SHOP_MENTION = re.compile(r"(?<!\S)mediamarkt\.de(?=[.,!?]?(?:\s|$))", re.I)
_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i"})


def _normalize(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text.casefold())
                   if not unicodedata.combining(c)).translate(_LEET)


_WORDS = {_normalize(w) for w in BAD_WORDS} | {"fickt", "gefickt"}
_WORD_RE = re.compile(r"(?<![a-z])(?:" + "|".join(
    re.escape(w) + "|" + r"[\W_]+".join(map(re.escape, w)) for w in sorted(_WORDS)
) + r")(?![a-z])")


def check_text(text: str) -> Optional[str]:
    """Gibt einen Ablehngrund zurueck oder None, wenn der Text ok ist."""
    if not text or not text.strip():
        return "Der Kommentar ist leer."
    text = unicodedata.normalize("NFKC", text)
    if LINK_RE.search(SHOP_MENTION.sub("Shop", text)):
        return "Links sind in Kommentaren nicht erlaubt."
    if BLOCKED_TOPICS.search(text):
        return "Dieser Inhalt ist hier nicht erlaubt."
    if _WORD_RE.search(_normalize(text)) or re.search(r"(?i)\bshit\d+\b", text):
        return "Bitte bleib respektvoll, keine Kraftausdruecke oder Beleidigungen."
    return None


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    rules_accepted: bool = False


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

    async def require_deal(glitch_id):
        if not ObjectId.is_valid(glitch_id) or not await db.glitches.find_one({"_id": ObjectId(glitch_id)}, {"_id": 1}):
            raise HTTPException(404, "Deal nicht gefunden.")

    async def blocked_ids(user_id: str) -> set:
        return set(await db.blocks.distinct("blocked_id", {"user_id": user_id}))

    @router.get("/glitches/{glitch_id}/comments")
    async def list_comments(glitch_id: str, user: dict = Depends(current_user)):
        await require_deal(glitch_id)
        return await listed(glitch_id, user)

    @router.get("/ideas/posts")
    async def list_ideas(user: dict = Depends(current_user)):
        return await listed(IDEAS_ROOM, user)

    async def listed(glitch_id, user):
        hidden_authors = await blocked_ids(user["user_id"])
        reported = await db.reports.distinct("target_id", {"reporter_id": user["user_id"], "target_type": "comment"})
        rows = await db.comments.find(
            {"glitch_id": glitch_id, "status": "approved", "hidden": False,
             "author_id": {"$nin": list(hidden_authors)}, "comment_id": {"$nin": reported}},
            {"_id": 0, "comment_id": 1, "author_id": 1, "text": 1, "created_at": 1}
        ).sort("created_at", -1).to_list(100)
        return rows

    @router.post("/glitches/{glitch_id}/comments", status_code=201)
    async def add_comment(glitch_id: str, body: CommentIn, user: dict = Depends(current_user)):
        await require_deal(glitch_id)
        return await submit(glitch_id, body, user)

    @router.post("/ideas/posts", status_code=201)
    async def add_idea(body: CommentIn, user: dict = Depends(current_user)):
        return await submit(IDEAS_ROOM, body, user)

    async def submit(glitch_id, body, user):
        if not body.rules_accepted:
            raise HTTPException(422, "Bitte bestätige zuerst die Beitragsregeln.")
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
            "text": body.text.strip(),
            "hidden": False,
            "status": "pending",
            "rules_version": 1,
            "created_at": _now(),
        }
        await db.comments.insert_one(dict(doc))
        return {"comment_id": doc["comment_id"], "status": "pending"}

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
        if body.target_type == "glitch":
            await require_deal(body.target_id)
        elif body.target_type == "comment" and not await db.comments.find_one({"comment_id": body.target_id}, {"_id": 1}):
            raise HTTPException(404, "Kommentar nicht gefunden.")
        elif body.target_type == "user" and not await db.users.find_one({"user_id": body.target_id}, {"_id": 1}):
            raise HTTPException(404, "Nutzer nicht gefunden.")
        ident = f"{user['user_id']}:{body.target_type}:{body.target_id}"
        await db.reports.update_one({"_id": ident}, {"$setOnInsert": {
            "report_id": f"r_{uuid.uuid4().hex[:12]}",
            "reporter_id": user["user_id"],
            "target_type": body.target_type,
            "target_id": body.target_id,
            "reason": reason,
            "details": (body.details or "").strip(),
            "urgent": reason in URGENT_REASONS,
            "status": "open",
            "created_at": _now(),
        }}, upsert=True)
        if reason in URGENT_REASONS:
            await db.reports.update_one({"_id": ident}, {"$set": {"urgent": True, "reason": reason, "status": "open"}})
        if body.target_type == "comment":
            count = len(await db.reports.distinct("reporter_id", {"target_type": "comment", "target_id": body.target_id}))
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
