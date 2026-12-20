import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

from recall import session
from test_wbs import make_base


class RecallTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "wbs.json"
        data = make_base()
        leaf = next(n for n in data["nodes"] if n["id"] == "1.5")
        leaf.update(title="HIDDEN", evidence=["HIDDEN"])
        self.path.write_text(json.dumps(data))
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)

    def test_no_disclosure_until_response(self):
        output = []
        session(self.path, "1.5", self.db, lambda p: output.append(p) or "", output.append)
        self.assertNotIn("HIDDEN", str(output))
        self.assertEqual(self.db.execute("SELECT count(*) FROM answers").fetchone()[0], 0)

    def test_resume_and_read_only(self):
        before = self.path.read_bytes()
        output = []
        for answers in [["first", ""], ["second", "third", "fourth"], []]:
            session(self.path, "1.5", self.db, lambda p: answers.pop(0), output.append)
        self.assertIn("HIDDEN", str(output))
        self.assertEqual(self.path.read_bytes(), before)
        rows = self.db.execute("SELECT answer FROM answers ORDER BY stage")
        self.assertEqual([r[0] for r in rows], ["first", "second", "third", "fourth"])

    def test_group_and_open_rejected(self):
        for node in ["1", "1.2"]:
            with self.assertRaises(ValueError):
                session(self.path, node, self.db)
