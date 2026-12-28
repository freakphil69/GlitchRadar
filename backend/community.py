"""Glitch Points, Community-Funde, Local Guides und Reiseangebote per PLZ.

Eingebunden ueber backend/app_main.py. Gedacht fuer wenig Aufwand:
- Nur eingeloggte Nutzer sammeln Punkte; Punkte stehen in einem Ledger (db.points_ledger).
- Eingereichte Funde werden erst nach Pruefung (Admin-Token) veroeffentlicht.
- Die PLZ wird nur als Suchparameter genutzt und nicht pro Nutzer gespeichert.
"""
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from moderation import check_text

POINTS_APPROVED = 50
POINTS_CONFIRM = 5
MAX_CONFIRMATIONS_REWARDED = 10
MAX_SUBMISSIONS_PER_DAY = 5
SUBMISSION_LIFETIME_HOURS = 72
ARCHIVE_DAYS = 30
SEARCH_LIMIT_FREE = 30
SEARCH_LIMIT_BOOST = 150

RANKS = [(0, "Scout"), (100, "Spotter"), (300, "Hunter"), (1000, "Legend")]

PERKS = {
    "search_boost_24h": {"cost": 100, "hours": 24,
                         "title": "Such-Boost 24 Std.",
                         "text": "Bis zu 150 statt 30 Treffer und Archiv-Suche der letzten 30 Tage."},
    "search_boost_7d": {"cost": 400, "hours": 24 * 7,
                        "title": "Such-Boost 7 Tage",
                        "text": "Wie der 24-Std.-Boost, aber eine ganze Woche."},
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(v: datetime) -> datetime:
    return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


def rank_for(points: int) -> dict:
    current = RANKS[0]
    for threshold, name in RANKS:
        if points >= threshold:
            current = (threshold, name)
    nxt = next(((t, n) for t, n in RANKS if t > current[0]), None)
    return {"rank": current[1],
            "next_rank": nxt[1] if nxt else None,
            "points_to_next": (nxt[0] - points) if nxt else 0}


def normalize_url(raw: str) -> Optional[str]:
    """Nur https, ohne Zugangsdaten, mit konkretem Pfad; Tracking-Parameter entfernt."""
    try:
        parts = urlsplit((raw or "").strip())
    except ValueError:
        return None
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
        return None
    if parts.path in ("", "/"):
        return None
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
             if not k.lower().startswith("utm_") and k.lower() not in {"fbclid", "gclid"}]
    host = parts.hostname.lower() + (f":{parts.port}" if parts.port else "")
    return urlunsplit(("https", host, parts.path, urlencode(query), ""))


class SubmissionIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    shop: str = Field(min_length=2, max_length=40)
    url: str = Field(min_length=10, max_length=500)
    price: Optional[float] = Field(default=None, ge=0, le=100000)
    original_price: Optional[float] = Field(default=None, ge=0, le=100000)
    plz: Optional[str] = Field(default=None, pattern=r"^\d{5}$")
    note: Optional[str] = Field(default=None, max_length=300)
    rules_accepted: bool = False


class GuideIn(BaseModel):
    plz: str = Field(pattern=r"^\d{5}$")
    title: str = Field(min_length=3, max_length=80)
    text: str = Field(min_length=10, max_length=400)
    rules_accepted: bool = False


class RedeemIn(BaseModel):
    perk: str


class ReviewIn(BaseModel):
    kind: str = Field(pattern="^(submission|guide)$")
    id: str
    approve: bool
    reason: Optional[str] = Field(default=None, max_length=200)


def make_community(db, current_user: Callable, glitch_out: Callable[[dict], dict]):
    router = APIRouter(prefix="/api")

    async def balance(user_id: str) -> int:
        rows = await db.points_ledger.aggregate([
            {"$match": {"user_id": user_id}},
            {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
        ]).to_list(1)
        return int(rows[0]["total"]) if rows else 0

    async def award(user_id: str, amount: int, key: str, reason: str) -> bool:
        """Idempotent: derselbe key bucht nie zweimal."""
        res = await db.points_ledger.update_one(
            {"key": key},
            {"$setOnInsert": {"key": key, "user_id": user_id, "amount": amount,
                              "reason": reason, "created_at": _now()}},
            upsert=True)
        return res.upserted_id is not None

    async def active_boost(user_id: str) -> bool:
        return bool(await db.user_perks.find_one(
            {"user_id": user_id, "expires_at": {"$gt": _now()}}, {"_id": 1}))

    def require_admin(token: Optional[str]):
        expected = os.environ.get("ADMIN_TOKEN", "")
        if not expected or not token or not secrets.compare_digest(token, expected):
            raise HTTPException(status_code=403, detail="Nicht erlaubt.")

    @router.get("/community/me")
    async def me(user: dict = Depends(current_user)):
        uid = user["user_id"]
        points = await balance(uid)
        since = _now() - timedelta(hours=24)
        today = await db.submissions.count_documents({"author_id": uid, "created_at": {"$gte": since}})
        perks = await db.user_perks.find(
            {"user_id": uid, "expires_at": {"$gt": _now()}}, {"_id": 0}).to_list(10)
        return {"points": points, **rank_for(points),
                "submissions_left_today": max(0, MAX_SUBMISSIONS_PER_DAY - today),
                "active_perks": perks}

    @router.get("/community/perks")
    async def perks():
        return [{"id": k, **v} for k, v in PERKS.items()]

    @router.post("/community/redeem")
    async def redeem(body: RedeemIn, user: dict = Depends(current_user)):
        perk = PERKS.get(body.perk)
        if not perk:
            raise HTTPException(status_code=404, detail="Unbekannte Belohnung.")
        uid = user["user_id"]
        if await balance(uid) < perk["cost"]:
            raise HTTPException(status_code=402, detail="Nicht genug Glitch Points.")
        await award(uid, -perk["cost"], f"redeem:{uid}:{uuid.uuid4().hex}", f"Eingeloest: {body.perk}")
        start = _now()
        current = await db.user_perks.find_one({"user_id": uid, "expires_at": {"$gt": start}})
        if current:
            start = _aware(current["expires_at"])
        expires = start + timedelta(hours=perk["hours"])
        await db.user_perks.update_one(
            {"user_id": uid},
            {"$set": {"user_id": uid, "perk": body.perk, "expires_at": expires}}, upsert=True)
        return {"ok": True, "perk": body.perk, "expires_at": expires.isoformat(),
                "points": await balance(uid)}

    @router.post("/community/submissions", status_code=201)
    async def submit(body: SubmissionIn, user: dict = Depends(current_user)):
        uid = user["user_id"]
        if not body.rules_accepted:
            raise HTTPException(422, "Bitte bestaetige zuerst die Beitragsregeln.")
        if await db.bans.find_one({"user_id": uid}, {"_id": 1}):
            raise HTTPException(403, "Dein Konto ist gesperrt.")
        for text in (body.title, body.shop, body.note or "x"):
            reason = check_text(text)
            if reason:
                raise HTTPException(422, reason)
        url = normalize_url(body.url)
        if not url:
            raise HTTPException(422, "Bitte einen https-Link direkt zum Angebot angeben.")
        since = _now() - timedelta(hours=24)
        if await db.submissions.count_documents({"author_id": uid, "created_at": {"$gte": since}}) >= MAX_SUBMISSIONS_PER_DAY:
            raise HTTPException(429, "Tageslimit erreicht. Bitte morgen weiter.")
        if await db.submissions.find_one({"url": url, "status": {"$in": ["pending", "approved"]}}) \
                or await db.glitches.find_one({"$or": [{"url": url}, {"source_url": url}]}, {"_id": 1}):
            raise HTTPException(409, "Dieses Angebot ist schon gemeldet.")
        doc = {"submission_id": f"s_{uuid.uuid4().hex[:12]}", "author_id": uid,
               "title": body.title.strip(), "shop": body.shop.strip(), "url": url,
               "price": body.price, "original_price": body.original_price,
               "plz": body.plz, "note": (body.note or "").strip(),
               "status": "pending", "created_at": _now()}
        await db.submissions.insert_one(dict(doc))
        return {"submission_id": doc["submission_id"], "status": "pending"}

    @router.get("/community/submissions/mine")
    async def mine(user: dict = Depends(current_user)):
        return await db.submissions.find(
            {"author_id": user["user_id"]},
            {"_id": 0, "submission_id": 1, "title": 1, "status": 1, "reason": 1, "created_at": 1}
        ).sort("created_at", -1).to_list(50)

    @router.post("/community/submissions/{submission_id}/confirm")
    async def confirm(submission_id: str, user: dict = Depends(current_user)):
        uid = user["user_id"]
        sub = await db.submissions.find_one({"submission_id": submission_id, "status": "approved"})
        if not sub:
            raise HTTPException(404, "Fund nicht gefunden.")
        if sub["author_id"] == uid:
            raise HTTPException(422, "Eigene Funde kannst du nicht bestaetigen.")
        res = await db.confirmations.update_one(
            {"submission_id": submission_id, "user_id": uid},
            {"$setOnInsert": {"submission_id": submission_id, "user_id": uid, "created_at": _now()}},
            upsert=True)
        if res.upserted_id is None:
            return {"ok": True, "already": True}
        count = await db.confirmations.count_documents({"submission_id": submission_id})
        if count <= MAX_CONFIRMATIONS_REWARDED:
            await award(sub["author_id"], POINTS_CONFIRM, f"confirm:{submission_id}:{uid}", "Fund bestaetigt")
        return {"ok": True, "confirmations": count}

    @router.get("/community/search")
    async def search(q: str = "", user: dict = Depends(current_user)):
        boost = await active_boost(user["user_id"])
        statuses = ["active", "expired"] if boost else ["active"]
        query: dict = {"status": {"$in": statuses}}
        if boost:
            query["published_at"] = {"$gte": _now() - timedelta(days=ARCHIVE_DAYS)}
        words = [re.escape(w) for w in q.strip()[:80].split() if w][:6]
        if words:
            query["$and"] = [{"$or": [{"title": {"$regex": w, "$options": "i"}},
                                      {"shop": {"$regex": w, "$options": "i"}},
                                      {"description": {"$regex": w, "$options": "i"}},
                                      {"category": {"$regex": w, "$options": "i"}}]} for w in words]
        limit = SEARCH_LIMIT_BOOST if boost else SEARCH_LIMIT_FREE
        docs = await db.glitches.find(query).sort([("published_at", -1)]).to_list(limit)
        return {"boost": boost, "limit": limit, "items": [glitch_out(d) for d in docs]}

    @router.get("/local/offers")
    async def local_offers(plz: str):
        if not re.fullmatch(r"\d{5}", plz):
            raise HTTPException(422, "Bitte eine 5-stellige PLZ angeben.")
        docs = await db.glitches.find(
            {"status": "active", "plz": {"$regex": f"^{plz[:2]}"}}
        ).sort([("published_at", -1)]).to_list(50)
        return {"plz_region": plz[:2], "items": [glitch_out(d) for d in docs]}

    @router.get("/local/guides")
    async def guides(plz: str):
        if not re.fullmatch(r"\d{5}", plz):
            raise HTTPException(422, "Bitte eine 5-stellige PLZ angeben.")
        return await db.local_guides.find(
            {"status": "approved", "plz": {"$regex": f"^{plz[:2]}"}},
            {"_id": 0, "guide_id": 1, "plz": 1, "title": 1, "text": 1}
        ).sort("created_at", -1).to_list(50)

    @router.post("/local/guides", status_code=201)
    async def add_guide(body: GuideIn, user: dict = Depends(current_user)):
        if not body.rules_accepted:
            raise HTTPException(422, "Bitte bestaetige zuerst die Beitragsregeln.")
        if await db.bans.find_one({"user_id": user["user_id"]}, {"_id": 1}):
            raise HTTPException(403, "Dein Konto ist gesperrt.")
        for text in (body.title, body.text):
            reason = check_text(text)
            if reason:
                raise HTTPException(422, reason)
        since = _now() - timedelta(hours=24)
        if await db.local_guides.count_documents({"author_id": user["user_id"], "created_at": {"$gte": since}}) >= 3:
            raise HTTPException(429, "Tageslimit erreicht. Bitte morgen weiter.")
        gid = f"g_{uuid.uuid4().hex[:12]}"
        await db.local_guides.insert_one({
            "guide_id": gid, "author_id": user["user_id"], "plz": body.plz,
            "title": body.title.strip(), "text": body.text.strip(),
            "status": "pending", "created_at": _now()})
        return {"guide_id": gid, "status": "pending"}

    @router.post("/admin/review")
    async def review(body: ReviewIn, x_admin_token: Optional[str] = Header(default=None)):
        require_admin(x_admin_token)
        if body.kind == "guide":
            res = await db.local_guides.update_one(
                {"guide_id": body.id, "status": "pending"},
                {"$set": {"status": "approved" if body.approve else "rejected", "reason": body.reason}})
            if res.matched_count == 0:
                raise HTTPException(404, "Tipp nicht gefunden.")
            return {"ok": True}
        sub = await db.submissions.find_one({"submission_id": body.id, "status": "pending"})
        if not sub:
            raise HTTPException(404, "Fund nicht gefunden.")
        if not body.approve:
            await db.submissions.update_one({"_id": sub["_id"]},
                                            {"$set": {"status": "rejected", "reason": body.reason}})
            return {"ok": True}
        now = _now()
        price, orig = sub.get("price"), sub.get("original_price")
        discount = round((1 - price / orig) * 100) if price is not None and orig and orig > 0 and price <= orig else 0
        try:
            await db.glitches.insert_one({
                "type": "deal", "title": sub["title"], "shop": sub["shop"], "category": "Community",
                "description": sub.get("note") or "", "original_price": orig, "glitched_price": price,
                "discount_pct": discount, "url": sub["url"], "source": "community",
                "source_url": sub["url"], "source_label": "COMMUNITY", "status": "active",
                "plz": sub.get("plz"), "submission_id": sub["submission_id"],
                "published_at": now, "created_at": now,
                "expires_at": now + timedelta(hours=SUBMISSION_LIFETIME_HOURS)})
        except Exception:
            await db.submissions.update_one({"_id": sub["_id"]},
                                            {"$set": {"status": "rejected", "reason": "Duplikat"}})
            raise HTTPException(409, "Duplikat, Fund abgelehnt.")
        await db.submissions.update_one({"_id": sub["_id"]}, {"$set": {"status": "approved"}})
        await award(sub["author_id"], POINTS_APPROVED, f"approved:{sub['submission_id']}", "Fund veroeffentlicht")
        return {"ok": True}

    @router.delete("/community/me")
    async def delete_my_data(user: dict = Depends(current_user)):
        uid = user["user_id"]
        for coll in (db.points_ledger, db.user_perks, db.confirmations):
            await coll.delete_many({"user_id": uid})
        await db.submissions.delete_many({"author_id": uid, "status": {"$ne": "approved"}})
        await db.local_guides.delete_many({"author_id": uid, "status": {"$ne": "approved"}})
        await db.submissions.update_many({"author_id": uid}, {"$set": {"author_id": "deleted"}})
        await db.local_guides.update_many({"author_id": uid}, {"$set": {"author_id": "deleted"}})
        return {"ok": True}

    return router


async def ensure_community_indexes(db) -> None:
    await db.points_ledger.create_index("key", unique=True)
    await db.points_ledger.create_index("user_id")
    await db.submissions.create_index("submission_id", unique=True)
    await db.submissions.create_index([("author_id", 1), ("created_at", -1)])
    await db.confirmations.create_index([("submission_id", 1), ("user_id", 1)], unique=True)
    await db.local_guides.create_index("guide_id", unique=True)
    await db.user_perks.create_index("user_id", unique=True)
    await db.glitches.create_index("plz", sparse=True)
