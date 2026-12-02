"""Offline regression fixtures for additional dynasty feeds."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import update as U


class DynastySourcesTest(unittest.TestCase):
    def test_rotoworld_table(self):
        head = "<tr><th>Rank</th><th>Player</th><th>Position</th><th>Team</th><th>Change</th></tr>"
        rows = "".join(f"<tr><td>{i}</td><td>Player {i}</td><td>G</td><td>DET</td><td>0</td></tr>" for i in range(1, 101))
        data, published = U.parse_rotoworld("Published December 1, 2026<table>" + head + rows + "</table>")
        self.assertEqual(len(data), 100)
        self.assertEqual(data[0], {"rank": 1, "name": "Player 1", "team": "DET", "pos": "G"})
        self.assertEqual(published, "2026-12-01")

    def test_crowd_table(self):
        head = "<tr><th>#</th><th>PLAYER</th><th>TEAM</th><th>POS</th><th>AGE</th><th>VALUE</th></tr>"
        rows = "".join(f"<tr><td>{i}</td><td>Player {i}</td><td>SA</td><td>PF</td><td>24</td><td>1000</td></tr>" for i in range(1, 41))
        data, date = U.parse_hb_keeper("Updated: 01 December 2026<table>" + head + rows + "</table>")
        self.assertEqual(len(data), 40)
        self.assertEqual(data[0]["team"], "SAS")
        self.assertEqual(date, "2026-12-01")
        with self.assertRaises(ValueError):
            U.parse_hb_keeper("<table>" + head + "</table>")

    def test_discovery_and_unknown_date(self):
        path = "/fantasy/basketball/news/fantasy-basketball-dynasty-rankings-december-update"
        self.assertEqual(U.rotoworld_article_urls(f'<a href="{path}?cid=foo">Ranks</a>'), ["https://www.nbcsports.com" + path])
        self.assertIsNone(U.published_date("<p>No date</p>"))

    def test_exclusion_only_for_verified_status(self):
        overrides = {"1590": {"status": "stepped_away", "reason": "Verified announcement"}}
        self.assertEqual(U.player_status({"sid": "1590"}, {"status": "Active"}, overrides)["status"], "stepped_away")
        self.assertEqual(U.player_status({"sid": "999"}, {"status": "Retired"}, {})["status"], "retired")
        self.assertIsNone(U.player_status({"sid": "999"}, {"status": "Inactive", "injury_status": "Out"}, {}))
        self.assertIsNone(U.player_status({"sid": "1590"}, {"status": "Active"}, {}))

    def test_status_clears_after_new_game(self):
        overrides = {"1590": {"status": "stepped_away", "verified_at": "2026-11-06"}}
        self.assertTrue(U.player_status({"sid": "1590", "logs": [["2026-11-01"]]}, {}, overrides)["review_required"])
        self.assertIsNone(U.player_status({"sid": "1590", "logs": [["2026-12-01"]]}, {}, overrides))
