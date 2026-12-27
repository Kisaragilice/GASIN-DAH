import math
import unittest

from frame_solver import SolverInputError, analyze_frame


def portal_payload():
    return {
        "model_type": "planar_frame_2d",
        "nodes": [
            {"id": "N-A", "x_m": 0, "y_m": 0},
            {"id": "N-B", "x_m": 5, "y_m": 0},
            {"id": "N-C", "x_m": 0, "y_m": 3},
            {"id": "N-D", "x_m": 5, "y_m": 3},
        ],
        "materials": [{"id": "C25", "type": "concrete", "E_kPa": 25_000_000}],
        "sections": [
            {"id": "K30", "A_m2": 0.09, "I_m4": 0.000675, "material_id": "C25"},
            {"id": "B25x40", "A_m2": 0.10, "I_m4": 0.001333333333, "material_id": "C25"},
        ],
        "elements": [
            {"id": "C1", "node_i": "N-A", "node_j": "N-C", "section_id": "K30", "material_id": "C25"},
            {"id": "C2", "node_i": "N-B", "node_j": "N-D", "section_id": "K30", "material_id": "C25"},
            {"id": "B1", "node_i": "N-C", "node_j": "N-D", "section_id": "B25x40", "material_id": "C25"},
        ],
        "supports": [
            {"node_id": "N-A", "ux": True, "uy": True, "rz": True},
            {"node_id": "N-B", "ux": True, "uy": True, "rz": True},
        ],
        "loads": {"nodes": [{"node_id": "N-C", "Fx_kN": 20}], "elements": []},
    }


class FrameSolverTest(unittest.TestCase):
    def test_portal_frame_reactions_displacements_and_element_forces(self):
        result = analyze_frame(portal_payload())
        self.assertTrue(result["success"])
        self.assertEqual(result["status"], "completed")
        self.assertEqual(result["solver"]["name"], "openseespy")
        self.assertEqual(result["design_status"], "not_performed")
        self.assertFalse(result["safety_verified"])
        self.assertEqual(result["standard_compliance"], "not_evaluated")

        reactions = result["results"]["reactions"]
        self.assertEqual(len(reactions), 4)
        self.assertAlmostEqual(sum(item["Fx_kN"] for item in reactions), -20.0, places=6)
        self.assertAlmostEqual(sum(item["Fy_kN"] for item in reactions), 0.0, places=6)

        equilibrium = result["results"]["equilibrium"]
        self.assertAlmostEqual(equilibrium["residual_Fx_kN"], 0.0, places=6)
        self.assertAlmostEqual(equilibrium["residual_Fy_kN"], 0.0, places=6)

        displacements = {item["node_id"]: item for item in result["results"]["displacements"]}
        self.assertEqual(displacements["N-A"]["ux_m"], 0.0)
        self.assertGreater(displacements["N-C"]["ux_m"], 0.0, "beban ke kanan harus mendorong atap ke kanan")

        forces = result["results"]["element_forces"]
        self.assertEqual(len(forces), 3)
        for item in forces:
            self.assertEqual(len(item["local_end_forces"]), 2)
            for end in item["local_end_forces"]:
                self.assertTrue(math.isfinite(end["N_kN"]))
                self.assertTrue(math.isfinite(end["V_kN"]))
                self.assertTrue(math.isfinite(end["M_kN_m"]))

    def test_simply_supported_beam_with_udl(self):
        payload = {
            "model_type": "planar_frame_2d",
            "nodes": [
                {"id": "A", "x_m": 0, "y_m": 0},
                {"id": "B", "x_m": 6, "y_m": 0},
            ],
            "materials": [{"id": "C25", "E_kPa": 25_000_000}],
            "sections": [{"id": "B30x50", "A_m2": 0.15, "I_m4": 0.003125, "material_id": "C25"}],
            "elements": [{"id": "B1", "node_i": "A", "node_j": "B", "section_id": "B30x50", "material_id": "C25"}],
            "supports": [
                {"node_id": "A", "ux": True, "uy": True, "rz": False},
                {"node_id": "B", "ux": False, "uy": True, "rz": False},
            ],
            "loads": {"nodes": [], "elements": [{"element_id": "B1", "wy_kN_per_m": -10}]},
        }
        result = analyze_frame(payload)
        self.assertEqual(result["status"], "completed")
        reactions = {item["node_id"]: item for item in result["results"]["reactions"]}
        self.assertAlmostEqual(reactions["A"]["Fy_kN"] + reactions["B"]["Fy_kN"], 60.0, places=4)
        self.assertAlmostEqual(reactions["A"]["Fy_kN"], 30.0, places=3)
        self.assertAlmostEqual(reactions["B"]["Fy_kN"], 30.0, places=3)
        self.assertAlmostEqual(result["results"]["equilibrium"]["residual_Fy_kN"], 0.0, places=4)

    def test_invalid_input_is_rejected_without_inventing_parameters(self):
        payload = portal_payload()
        payload["materials"] = [{"id": "C25"}]
        with self.assertRaises(SolverInputError):
            analyze_frame(payload)

        payload = portal_payload()
        payload["elements"][0]["node_i"] = "TIDAK-ADA"
        with self.assertRaises(SolverInputError):
            analyze_frame(payload)

    def test_zero_load_runs_with_warning(self):
        payload = portal_payload()
        payload["loads"] = {"nodes": [], "elements": []}
        result = analyze_frame(payload)
        self.assertEqual(result["status"], "completed")
        self.assertTrue(any("Tidak ada beban" in item for item in result["warnings"]))
        self.assertTrue(all(abs(item["ux_m"]) < 1e-12 for item in result["results"]["displacements"]))


if __name__ == "__main__":
    unittest.main()
