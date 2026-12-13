import unittest
from reasoning_model import infer,infer_goal,FAMILIES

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
    def test_choose_route_from_available_rules(self):
        self.assertIsNone(infer_goal([],["block-move-enabled"]))
        self.assertIsNotNone(infer_goal(["ice-present"],["block-move-enabled"]))
        self.assertIsNone(infer_goal(["ice-present"],["block-move-enabled"],
                                    unavailable=["impact-same-direction-runup"]))
    def test_capture_needs_actual_vacancy(self):
        self.assertIsNone(infer("capture-vacancy",unavailable=["capture-source-cell-vacated"]))
if __name__=="__main__": unittest.main(verbosity=2)
