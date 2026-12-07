"""Trusted operator CLI. Uses the same MONGO_URL and DB_NAME as the backend."""
import argparse
import os

from pymongo import MongoClient


def decide(db, comment_id, action):
    query = {"comment_id": comment_id}
    if action == "approve":
        query.update(status="pending", hidden=False)
    return db.comments.update_one(query, {"$set": {
        "status": "approved" if action == "approve" else "rejected",
        "hidden": action != "approve",
    }}).matched_count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="action", required=True)
    for action in ("pending", "reports", "show", "approve", "reject", "close-report"):
        sub = subs.add_parser(action)
        if action not in ("pending", "reports"):
            sub.add_argument("id")
    args = parser.parse_args()
    with MongoClient(os.environ["MONGO_URL"], serverSelectionTimeoutMS=5000) as client:
        db = client[os.environ["DB_NAME"]]
        if args.action == "pending":
            for row in db.comments.find({"status": "pending", "hidden": False}, {"_id": 0, "comment_id": 1, "glitch_id": 1}).sort("created_at", 1).limit(100):
                print(ascii(row))
        elif args.action == "reports":
            for row in db.reports.find({"status": "open"}, {"_id": 0, "report_id": 1, "target_type": 1, "target_id": 1, "reason": 1}).sort([("urgent", -1), ("created_at", 1)]).limit(100):
                print(ascii(row))
        elif args.action == "show":
            row = db.comments.find_one({"comment_id": args.id}, {"_id": 0, "glitch_id": 1, "status": 1, "hidden": 1, "text": 1})
            if not row:
                parser.exit(1, "Kommentar nicht gefunden.\n")
            print(ascii(row))
        elif args.action == "close-report":
            if not db.reports.update_one({"report_id": args.id, "status": "open"}, {"$set": {"status": "closed"}}).matched_count:
                parser.exit(1, "Offene Meldung nicht gefunden.\n")
        elif not decide(db, args.id, args.action):
            parser.exit(1, "Keine Änderung: Kommentar fehlt oder ist nicht freigabefähig.\n")


if __name__ == "__main__":
    main()
