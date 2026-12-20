import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import study
from test_wbs import make_base


class StudyTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        home = patch.object(Path, "home", return_value=self.home)
        home.start()
        self.addCleanup(home.stop)
        self.file = self.home / "wbs.json"
        self.data = make_base()
        self.leaf = next(n for n in self.data["nodes"] if n["id"] == "1.5")
        self.leaf.update(title="HIDDEN", evidence=["HIDDEN"])
        self.save()
        self.assertFalse(study.database().exists())
        self.db = study.connect()
        self.addCleanup(self.db.close)
        self.now = 100
        self.output = []

    def save(self):
        study.wbs.save_wbs_atomic(self.file, self.data)

    def run_session(self, *answers):
        it = iter(answers)
        study.session(self.db, self.file, 1, lambda p: next(it), self.output.append,
                      lambda: self.now)

    def states(self):
        return [r[0] for r in self.db.execute("SELECT state FROM items ORDER BY id")]

    def test_baseline_reopen_repeat_and_change(self):
        study.sync(self.db, self.file, init=7)
        self.save()
        self.assertEqual(self.states(), [])
        self.leaf["history"].append(dict(self.leaf["history"][0], status="open"))
        self.leaf["status"] = "open"
        self.save()
        self.leaf["history"].append(self.leaf["history"][0].copy())
        self.leaf["status"] = "done"
        self.save()
        self.save()
        self.assertEqual(self.states(), ["recall"])
        self.leaf["evidence"].append("new")
        self.save()
        self.assertEqual(self.states(), ["stale", "recall"])

    def test_missed_reopen(self):
        study.sync(self.db, self.file, init=7, backfill=True)
        first = self.leaf["history"][0]
        self.leaf["history"].extend([dict(first, status="open"), first.copy()])
        self.save()
        self.assertEqual(self.states(), ["stale", "recall"])

    def test_pause_delay_retry(self):
        original = self.file.read_bytes()
        study.sync(self.db, self.file, init=7, backfill=True)
        self.run_session("")
        self.assertFalse(self.output)
        self.run_session("first", "")
        self.assertIn("HIDDEN", self.output[0])
        self.run_session("second", "third", "rule")
        self.now += 7 * study.DAY - 1
        with self.assertRaises(ValueError):
            self.run_session()
        self.now += 1
        self.output.clear()
        self.run_session("prediction", "")
        self.assertFalse(self.output)
        self.run_session("yes", "retry")
        self.assertEqual(self.states(), ["transfer"])
        self.now += 7 * study.DAY
        self.run_session("next", "no", "confirm")
        self.assertEqual(self.states(), ["independent"])
        self.assertEqual(original, self.file.read_bytes())
        self.assertEqual(self.db.execute("SELECT count(*) FROM events").fetchone()[0], 10)

    def test_assisted(self):
        study.sync(self.db, self.file, init=1, backfill=True)
        self.run_session("a", "b", "c", "d")
        self.now += study.DAY
        self.run_session("e", "yes", "confirm")
        self.assertEqual(self.states(), ["assisted"])

    def test_failure_isolation(self):
        study.sync(self.db, self.file, init=1)
        self.leaf["evidence"] = ["changed"]
        with patch("runpy.run_path", side_effect=OSError):
            self.save()
        self.assertEqual(self.states(), [])
        self.assertEqual(study.sync(self.db, self.file), 1)

    def test_disable(self):
        study.sync(self.db, self.file, init=1)
        with patch.object(sys, "argv", ["study", "disable", str(self.file)]):
            study.main()
        self.leaf["evidence"] = ["changed"]
        self.save()
        self.assertFalse(self.states())


if __name__ == "__main__":
    unittest.main()
