"""Manual, local recall pilot. Run from the jstack source checkout."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] /
                       "skills/public/workflow/dag-manager/scripts"))
import wbs


def session(path, node, db, ask=input, show=print):
    data = wbs.load_wbs(path)
    if wbs.validate_wbs(data):
        raise ValueError("Validate the WBS before starting.")
    if node not in wbs.leaf_ids(data["nodes"]):
        raise ValueError("Select a leaf.")
    task = next(n for n in data["nodes"] if n["id"] == node)
    if wbs.normalize_status(task.get("status")) != "done":
        raise ValueError("Select a completed leaf.")
    evidence = task.get("evidence")
    if not evidence:
        raise ValueError("Evidence is required.")
    snapshot = json.dumps([str(path.resolve()), node, evidence, task.get("history")],
                          ensure_ascii=False, sort_keys=True)
    key = hashlib.sha256(snapshot.encode()).hexdigest()
    db.execute("CREATE TABLE IF NOT EXISTS answers "
               "(item TEXT, stage INTEGER, answer TEXT NOT NULL, PRIMARY KEY(item, stage))")
    prompts = [
        "자료를 닫고 어떤 문제를 어떻게 판단했는지 적는다. 모름도 가능하다.",
        "근거를 확인하고 첫 설명에서 바뀐 점과 미확인 사항을 적는다.",
        "어떤 관측이 그 판단을 뒤집을 수 있는가?",
        "다른 작업에도 적용할 원칙과 그 한계를 자신의 말로 적는다.",
    ]
    for stage, prompt in enumerate(prompts):
        if db.execute("SELECT 1 FROM answers WHERE item=? AND stage=?",
                      (key, stage)).fetchone():
            continue
        if stage == 1:
            show(json.dumps(evidence, ensure_ascii=False))
        answer = ask(prompt + " ").strip()
        if not answer:
            return
        with db:
            db.execute("INSERT INTO answers VALUES (?, ?, ?)", (key, stage, answer))
    show("기록을 저장했다. 지연 전이와 독립적인 이해는 아직 확인하지 않았다.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("file", type=Path)
    parser.add_argument("leaf")
    args = parser.parse_args()
    folder = Path.home() / ".jstack" / "recall-pilot"
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    with sqlite3.connect(folder / "answers.sqlite3") as conn:
        session(args.file, args.leaf, conn)
