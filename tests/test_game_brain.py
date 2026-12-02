import unittest
from bot_engine.brain import decide
class GameBrainTests(unittest.TestCase):
    def setUp(self):
        self.snapshot={"room_id":"test-room","round_number":2,"phase":"night",
          "players":[{"user_id":"m1","team":"mafia","is_alive":True},
                     {"user_id":"t1","team":None,"is_alive":True},
                     {"user_id":"t2","team":None,"is_alive":True}],
          "public_actions":[],"private_actions":[],"public_events":[]}
    def test_mafia_targets_non_teammate(self):
        out=decide(self.snapshot,{"user_id":"m1","role":"mafia","team":"mafia","personality":"analyst","skill_level":3})
        self.assertEqual(out["action"],"mafia_kill"); self.assertIn(out["target_user_id"],{"t1","t2"})
    def test_doctor_save(self):
        out=decide(self.snapshot,{"user_id":"t1","role":"doctor","team":"town","personality":"cautious","skill_level":2})
        self.assertEqual(out["action"],"doctor_save"); self.assertNotEqual(out["target_user_id"],"t1")
    def test_detective_check(self):
        out=decide(self.snapshot,{"user_id":"t1","role":"detective","team":"town","personality":"analyst","skill_level":2})
        self.assertEqual(out["action"],"detective_check")
    def test_sniper_conserves_bullet_without_evidence(self):
        out=decide(self.snapshot,{"user_id":"t1","role":"sniper","team":"town","personality":"cautious","skill_level":2,"sniper_bullet_left":True})
        self.assertEqual(out["action"],"wait")
    def test_voting(self):
        self.snapshot["phase"]="voting"
        out=decide(self.snapshot,{"user_id":"t1","role":"citizen","team":"town","personality":"social","skill_level":2})
        self.assertEqual(out["action"],"vote")
    def test_eliminated_bot_waits(self):
        out=decide(self.snapshot,{"user_id":"t1","role":"citizen","team":"town","is_alive":False})
        self.assertEqual(out["action"],"wait")
if __name__=="__main__": unittest.main()
