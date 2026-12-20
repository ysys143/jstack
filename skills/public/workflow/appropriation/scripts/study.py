"""Local, opt-in WBS recall queue. Python 3.10+, standard library only."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import time

DAG = Path(__file__).resolve().parents[2] / "dag-manager" / "scripts"
if str(DAG) not in sys.path:
    sys.path.insert(0, str(DAG))
import wbs

DAY = 86400
QUESTIONS = [
    "자료 없이 문제와 당시 판단을 설명한다. 모름도 허용한다.",
    "근거 대조 후 바뀐 설명과 미확인 사항을 기록한다.",
    "어떤 반례가 판단을 뒤집는가?",
    "직접 적용 원칙과 적용할 수 없는 조건을 작성한다.",
]
SCENARIOS = [
    "다른 팀에서 같은 변경 후 작업량이 열 배 늘고 오류도 증가했다. 무엇을 예측하고 어떤 증거로 결정하겠는가?",
    "새로운 실행 환경에서는 실패 비용이 열 배이고 되돌리기 어렵다. 어떤 선택을 하며 어떤 관측이면 번복하겠는가?",
    "다른 프로젝트에서 기존 지표는 개선됐지만 사용자의 평가는 악화됐다. 원칙의 적용 범위와 검증 방법은 무엇인가?",
]


def database():
    return Path.home() / ".jstack" / "appropriation" / "study.sqlite3"


def connect():
    path = database()
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=0.5)
    db.row_factory = sqlite3.Row
    db.executescript("""
    CREATE TABLE IF NOT EXISTS projects(path TEXT PRIMARY KEY, delay INTEGER, enabled INTEGER);
    CREATE TABLE IF NOT EXISTS sources(
        path TEXT, node TEXT, generation INTEGER, done INTEGER, revision TEXT, completions INTEGER,
        PRIMARY KEY(path,node));
    CREATE TABLE IF NOT EXISTS items(
        id INTEGER PRIMARY KEY, path TEXT, node TEXT, generation INTEGER,
        state TEXT, step INTEGER DEFAULT 0, due INTEGER, attempt INTEGER DEFAULT 0,
        assisted INTEGER DEFAULT 0, UNIQUE(path,node,generation));
    CREATE TABLE IF NOT EXISTS events(
        item INTEGER, attempt INTEGER, step INTEGER, answer TEXT, recorded INTEGER,
        UNIQUE(item,attempt,step));
    """)
    return db


def sync(db, file, *, init=None, backfill=False):
    path = str(file.resolve())
    with db:
        db.execute("BEGIN IMMEDIATE")
        if init is not None:
            db.execute("INSERT INTO projects VALUES(?,?,1) ON CONFLICT(path) "
                       "DO UPDATE SET enabled=1,delay=excluded.delay", (path, init))
        if not db.execute("SELECT 1 FROM projects WHERE path=? AND enabled", (path,)).fetchone():
            return 0
        data = wbs.load_wbs(file)
        if wbs.validate_wbs(data):
            raise ValueError("Invalid WBS")
        leaves = wbs.leaf_ids(data["nodes"])
        previous = {r["node"]: r for r in db.execute("SELECT * FROM sources WHERE path=?", (path,))}
        added = 0
        for n in data["nodes"]:
            node = n["id"]
            if node not in leaves:
                continue
            old = previous.pop(node, None)
            done = wbs.normalize_status(n["status"]) == "done"
            generation = old["generation"] if old else 0
            evidence = n.get("evidence") or []
            revision = hashlib.sha256(json.dumps(evidence, sort_keys=True).encode()).hexdigest()
            states = [wbs.normalize_status(h.get("status")) for h in n.get("history", [])]
            completions = sum(s == "done" and (not i or states[i-1] != "done")
                              for i, s in enumerate(states))
            updated = old and (revision != old["revision"] or completions > old["completions"])
            if done and not (old and old["done"]):
                generation += 1
            if old and old["done"] and (not done or updated):
                db.execute("UPDATE items SET state='stale' WHERE path=? AND node=? AND generation=?",
                           (path, node, generation))
                if done:
                    generation += 1
            db.execute("INSERT OR REPLACE INTO sources VALUES(?,?,?,?,?,?)",
                       (path, node, generation, done, revision, completions))
            transition = old and (not old["done"] or updated)
            if done and evidence and (backfill or transition or (not old and init is None)):
                added += db.execute("INSERT OR IGNORE INTO items(path,node,generation,state) "
                                    "VALUES(?,?,?,'recall')", (path, node, generation)).rowcount
        for node in previous:
            db.execute("UPDATE sources SET done=0 WHERE path=? AND node=?", (path, node))
            db.execute("UPDATE items SET state='stale' WHERE path=? AND node=?", (path, node))
    return added


def after_save(file):
    if database().exists():
        db = connect()
        try:
            sync(db, file)
        finally:
            db.close()


def session(db, file, item, ask=input, show=print, clock=time.time, due_only=False):
    path = str(file.resolve())
    while True:
        sync(db, file)
        row = db.execute("SELECT i.*,p.delay FROM items i JOIN projects p USING(path) "
                         "WHERE i.path=? AND i.id=? AND p.enabled", (path, item)).fetchone()
        if not row or row["state"] not in ("recall", "transfer"):
            raise ValueError("No active item")
        step = row["step"]
        if due_only and step < 4:
            raise ValueError("Not a transfer test")
        if step >= 4 and clock() < row["due"]:
            raise ValueError("Transfer test not due")
        if step == 1:
            n = next(n for n in wbs.load_wbs(file)["nodes"] if n["id"] == row["node"])
            show(json.dumps(n.get("evidence"), ensure_ascii=False))
        if step < 4:
            prompt = QUESTIONS[step]
        elif step == 4:
            prompt = SCENARIOS[(item + row["attempt"]) % len(SCENARIOS)]
        elif step == 5:
            prompt = "이번 전이 답변 전에 자료나 힌트를 보았는가? [yes/no]"
        else:
            for e in db.execute("SELECT answer FROM events WHERE item=? AND "
                                "(step<4 OR (attempt=? AND step=4)) ORDER BY step",
                                (item, row["attempt"])):
                show(json.dumps(e[0], ensure_ascii=False))
            prompt = "직접 판정한다 [confirm/retry]"
        answer = ask(prompt + " ").strip()
        if not answer:
            return
        if step == 5 and answer not in ("yes", "no"):
            continue
        if step == 6 and answer not in ("confirm", "retry"):
            continue
        now = int(clock())
        state, due, attempt = row["state"], row["due"], row["attempt"]
        assisted = row["assisted"]
        next_step = step + 1
        if step == 3:
            state, due = "transfer", now + row["delay"] * DAY
        elif step == 5:
            assisted = int(answer == "yes")
        elif step == 6:
            if answer == "retry":
                attempt, next_step, due, assisted = attempt + 1, 4, now + row["delay"] * DAY, 0
            else:
                state = "assisted" if assisted else "independent"
        sync(db, file)
        with db:
            changed = db.execute("UPDATE items SET step=?,state=?,due=?,attempt=?,assisted=? "
                                 "WHERE id=? AND step=? AND attempt=? AND state=? AND EXISTS "
                                 "(SELECT 1 FROM projects WHERE path=? AND enabled)",
                                 (next_step, state, due, attempt, assisted, item, step,
                                  row["attempt"], row["state"], path))
            if not changed.rowcount:
                raise ValueError("Item changed; reload")
            db.execute("INSERT INTO events VALUES(?,?,?,?,?)", (item, row["attempt"], step, answer, now))
        if step in (3, 6):
            show(state)
            return


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["init", "disable", "sync", "queue", "start", "review"])
    parser.add_argument("file", type=Path)
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--backfill", action="store_true")
    parser.add_argument("--item", type=int)
    args = parser.parse_args()
    path = str(args.file.resolve())
    if args.days < 1 or (args.backfill and args.command != "init"):
        parser.error("Use a positive day count and backfill only on init")
    db = connect()
    try:
        if args.command == "disable":
            with db:
                db.execute("UPDATE projects SET enabled=0 WHERE path=?", (path,))
            return
        count = sync(db, args.file, init=args.days if args.command == "init" else None,
                     backfill=args.backfill)
        if args.command in ("sync", "init"):
            print("Added", count)
        elif args.command == "queue":
            for r in db.execute("SELECT id,node,state,due FROM items JOIN projects USING(path) "
                                "WHERE path=? AND enabled AND state IN ('recall','transfer') "
                                "ORDER BY due IS NULL,due,id", (path,)):
                print(json.dumps(dict(r), ensure_ascii=False))
        else:
            if not args.item or not sys.stdin.isatty():
                parser.error("Use a private interactive terminal and --item ID")
            session(db, args.file, args.item, due_only=args.command == "review")
    finally:
        db.close()


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, sqlite3.Error, EOFError) as exc:
        raise SystemExit(str(exc))
