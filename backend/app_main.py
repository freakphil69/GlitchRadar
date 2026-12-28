"""Startpunkt mit Community-Funktionen: uvicorn app_main:app

Nutzt die bestehende App aus server.py und haengt Glitch Points, Community-Funde,
Local Guides und PLZ-Angebote an, ohne server.py zu veraendern.
"""
from community import ensure_community_indexes, make_community
from server import GlitchDoc, app, current_user, db


def _glitch_out(doc: dict) -> dict:
    return GlitchDoc.from_mongo(doc).out()


app.include_router(make_community(db, current_user, _glitch_out))


@app.on_event("startup")
async def _community_indexes() -> None:
    await ensure_community_indexes(db)
