import unittest
from reasoning_model import infer,FAMILIES

class ModelTests(unittest.TestCase):
    def test_all_families_are_hypotheses(self):
        for family in FAMILIES:
            with self.subTest(family=family):
                plan=infer(family)
                self.assertIsNotNone(plan)
                self.assertEqual(plan["verification"],"unverified-geometry-and-physics")
                self.assertTrue(plan["assumptions"])
    def test_runup_required(self):
        self.assertIsNone(infer("ice-vacancy",unavailable=["impact-same-direction-runup"]))
    def test_freeze_is_not_empty_space_or_stopper(self):
        p=infer("freeze-control")
        self.assertEqual(p["steps"],["freeze-water","avoid-water-interference"])
        self.assertIn("frozen-ice-persists",p["assumptions"])
        self.assertIn("unfrozen-water-would-block-target",p["assumptions"])
        self.assertNotIn("vacancy",p["goal"])
        self.assertIsNone(infer("freeze-control",unavailable=["water-unheld"]))
        self.assertIsNone(infer("freeze-control",unavailable=["frozen-ice-persists"]))
    def test_rock_control_requires_comparison(self):
        self.assertIsNone(infer("rock-control",unavailable=["rock-would-block-target"]))
if __name__=="__main__": unittest.main(verbosity=2)
