"""Prototipe solver rangka 2D GASIN-DAH memakai OpenSeesPy.

Kontrak input (semua satuan SI eksplisit):
- panjang / koordinat : m
- gaya                : kN
- momen               : kN*m
- tegangan / modulus  : kPa (kN/m^2)
- luas penampang      : m^2
- inersia             : m^4
- beban terbagi rata  : kN/m

Model yang didukung tahap ini: rangka bidang 2D (bidang X vertikal Y,
3 DOF per node: ux, uy, rz) dengan elemen balok-kolom elastis linier.
Tidak ada analisis 3D, nonlinier, beban gempa, atau desain penulangan.
"""

from __future__ import annotations

import math
from typing import Any

UNITS = {
    "length": "m",
    "force": "kN",
    "moment": "kN*m",
    "stress": "kPa",
    "area": "m2",
    "inertia": "m4",
    "distributed_load": "kN/m",
    "displacement": "m",
    "rotation": "rad",
}

LIMITATIONS = [
    "Rangka bidang 2D elastis linier (OpenSeesPy elasticBeamColumn); bukan analisis 3D.",
    "Tidak mencakup beban gempa, kombinasi beban, atau efek orde kedua (P-delta).",
    "Hasil solver BUKAN desain tulangan/profil dan bukan bukti memenuhi SNI.",
    "Tidak ada pemeriksaan kapasitas, stabilitas, atau detailing; perlu verifikasi engineer.",
]


class SolverInputError(ValueError):
    """Input tidak valid (ditolak sebelum solver dijalankan)."""

    def __init__(self, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.details = details or {}


def _positive_number(value: Any, field: str) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise SolverInputError(f"{field} harus berupa angka") from exc
    if not math.isfinite(number) or number <= 0:
        raise SolverInputError(f"{field} harus > 0")
    return number


def _finite_number(value: Any, field: str, default: float = 0.0) -> float:
    if value is None:
        return default
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise SolverInputError(f"{field} harus berupa angka") from exc
    if not math.isfinite(number):
        raise SolverInputError(f"{field} harus berhingga")
    return number


def validate_frame_model(payload: dict[str, Any]) -> dict[str, Any]:
    """Validasi bentuk input frame tanpa menjalankan solver."""
    if not isinstance(payload, dict):
        raise SolverInputError("Body harus objek JSON")

    model_type = payload.get("model_type", "planar_frame_2d")
    if model_type != "planar_frame_2d":
        raise SolverInputError(
            f"model_type '{model_type}' belum didukung; hanya planar_frame_2d",
            {"supported": ["planar_frame_2d"]},
        )

    nodes = payload.get("nodes")
    elements = payload.get("elements")
    materials = payload.get("materials")
    sections = payload.get("sections")
    supports = payload.get("supports")
    loads = payload.get("loads") or {"nodes": [], "elements": []}

    if not isinstance(nodes, list) or len(nodes) < 2:
        raise SolverInputError("nodes wajib berisi minimal 2 node")
    if not isinstance(elements, list) or not elements:
        raise SolverInputError("elements wajib berisi minimal 1 elemen")
    if not isinstance(materials, list) or not materials:
        raise SolverInputError("materials wajib berisi material dengan E_kPa eksplisit")
    if not isinstance(sections, list) or not sections:
        raise SolverInputError("sections wajib berisi A_m2 dan I_m4 eksplisit")
    if not isinstance(supports, list) or not supports:
        raise SolverInputError("supports wajib berisi minimal 1 tumpuan")
    if not isinstance(loads, dict):
        raise SolverInputError("loads harus objek { nodes: [], elements: [] }")

    node_ids: set[str] = set()
    for index, node in enumerate(nodes):
        if not isinstance(node, dict) or not str(node.get("id") or "").strip():
            raise SolverInputError(f"nodes[{index}].id wajib diisi")
        node_id = str(node["id"])
        if node_id in node_ids:
            raise SolverInputError(f"Node duplikat: {node_id}")
        node_ids.add(node_id)
        _finite_number(node.get("x_m"), f"nodes[{node_id}].x_m")
        _finite_number(node.get("y_m"), f"nodes[{node_id}].y_m")

    materials_by_id: dict[str, dict[str, Any]] = {}
    for index, material in enumerate(materials):
        if not isinstance(material, dict) or not str(material.get("id") or "").strip():
            raise SolverInputError(f"materials[{index}].id wajib diisi")
        material_id = str(material["id"])
        if material_id in materials_by_id:
            raise SolverInputError(f"Material duplikat: {material_id}")
        _positive_number(material.get("E_kPa"), f"materials[{material_id}].E_kPa")
        materials_by_id[material_id] = material

    sections_by_id: dict[str, dict[str, Any]] = {}
    for index, section in enumerate(sections):
        if not isinstance(section, dict) or not str(section.get("id") or "").strip():
            raise SolverInputError(f"sections[{index}].id wajib diisi")
        section_id = str(section["id"])
        if section_id in sections_by_id:
            raise SolverInputError(f"Section duplikat: {section_id}")
        _positive_number(section.get("A_m2"), f"sections[{section_id}].A_m2")
        _positive_number(section.get("I_m4"), f"sections[{section_id}].I_m4")
        material_id = section.get("material_id")
        if material_id is not None and str(material_id) not in materials_by_id:
            raise SolverInputError(
                f"Section {section_id} merujuk material tidak dikenal: {material_id}"
            )
        sections_by_id[section_id] = section

    element_ids: set[str] = set()
    for index, element in enumerate(elements):
        if not isinstance(element, dict) or not str(element.get("id") or "").strip():
            raise SolverInputError(f"elements[{index}].id wajib diisi")
        element_id = str(element["id"])
        if element_id in element_ids:
            raise SolverInputError(f"Elemen duplikat: {element_id}")
        element_ids.add(element_id)
        node_i = str(element.get("node_i") or "")
        node_j = str(element.get("node_j") or "")
        if node_i not in node_ids or node_j not in node_ids:
            raise SolverInputError(
                f"Elemen {element_id} merujuk node tidak dikenal ({node_i}, {node_j})"
            )
        if node_i == node_j:
            raise SolverInputError(f"Elemen {element_id} memiliki node awal = node akhir")
        section_id = str(element.get("section_id") or "")
        material_id = str(element.get("material_id") or "")
        if section_id not in sections_by_id:
            raise SolverInputError(f"Elemen {element_id} merujuk section tidak dikenal: {section_id}")
        if not material_id:
            material_id = str(sections_by_id[section_id].get("material_id") or "")
        if material_id not in materials_by_id:
            raise SolverInputError(f"Elemen {element_id} merujuk material tidak dikenal: {material_id}")
        element["_material_id"] = material_id

    node_map = {str(node["id"]): node for node in nodes}
    for element in elements:
        a = node_map[str(element["node_i"])]
        b = node_map[str(element["node_j"])]
        length = math.hypot(float(b["x_m"]) - float(a["x_m"]), float(b["y_m"]) - float(a["y_m"]))
        if length <= 1e-6:
            raise SolverInputError(f"Elemen {element['id']} memiliki panjang nol")

    supported_nodes: set[str] = set()
    for index, support in enumerate(supports):
        if not isinstance(support, dict):
            raise SolverInputError(f"supports[{index}] harus objek")
        node_id = str(support.get("node_id") or "")
        if node_id not in node_ids:
            raise SolverInputError(f"supports[{index}] merujuk node tidak dikenal: {node_id}")
        supported_nodes.add(node_id)
        for dof in ("ux", "uy", "rz"):
            if not isinstance(support.get(dof, False), bool):
                raise SolverInputError(f"supports[{index}].{dof} harus boolean")
        if not any(bool(support.get(dof)) for dof in ("ux", "uy", "rz")):
            raise SolverInputError(f"supports[{index}] tidak mengunci DOF apa pun")

    # Minimal satu tumpuan yang terkunci cukup; cek agar model tidak bebas total.
    restrained = {
        dof
        for support in supports
        if any(bool(support.get(dof)) for dof in ("ux", "uy", "rz"))
    }
    if not restrained:
        raise SolverInputError("Tidak ada DOF yang ditumpu")

    node_loads = loads.get("nodes") or []
    element_loads = loads.get("elements") or []
    if not isinstance(node_loads, list) or not isinstance(element_loads, list):
        raise SolverInputError("loads.nodes dan loads.elements harus array")

    for index, load in enumerate(node_loads):
        if not isinstance(load, dict):
            raise SolverInputError(f"loads.nodes[{index}] harus objek")
        node_id = str(load.get("node_id") or "")
        if node_id not in node_ids:
            raise SolverInputError(f"loads.nodes[{index}] merujuk node tidak dikenal: {node_id}")
        for field in ("Fx_kN", "Fy_kN", "Mz_kN_m"):
            _finite_number(load.get(field), f"loads.nodes[{index}].{field}")

    for index, load in enumerate(element_loads):
        if not isinstance(load, dict):
            raise SolverInputError(f"loads.elements[{index}] harus objek")
        element_id = str(load.get("element_id") or "")
        if element_id not in element_ids:
            raise SolverInputError(
                f"loads.elements[{index}] merujuk elemen tidak dikenal: {element_id}"
            )
        for field in ("wx_kN_per_m", "wy_kN_per_m"):
            _finite_number(load.get(field), f"loads.elements[{index}].{field}")

    return {
        "model_type": model_type,
        "units": dict(UNITS),
        "nodes": nodes,
        "elements": elements,
        "materials": materials,
        "sections": sections,
        "supports": supports,
        "loads": {"nodes": node_loads, "elements": element_loads},
    }


def _safe_float(value: Any) -> float:
    number = float(value)
    return 0.0 if number == 0 else number


def analyze_frame(payload: dict[str, Any]) -> dict[str, Any]:
    """Jalankan analisis statis linier rangka 2D dengan OpenSeesPy."""
    model = validate_frame_model(payload)
    import openseespy.opensees as ops  # import lokal agar /health tetap hidup tanpa model

    version = str(ops.version())
    nodes = model["nodes"]
    elements = model["elements"]
    materials = {str(item["id"]): item for item in model["materials"]}
    sections = {str(item["id"]): item for item in model["sections"]}
    supports = model["supports"]
    loads = model["loads"]

    node_tag = {str(node["id"]): index + 1 for index, node in enumerate(nodes)}
    element_tag = {str(element["id"]): index + 1 for index, element in enumerate(elements)}

    input_summary = {
        "model_type": model["model_type"],
        "units": model["units"],
        "nodes": len(nodes),
        "elements": len(elements),
        "materials": len(materials),
        "sections": len(sections),
        "supports": len(supports),
        "nodal_loads": len(loads["nodes"]),
        "element_loads": len(loads["elements"]),
    }

    warnings: list[str] = []
    if not loads["nodes"] and not loads["elements"]:
        warnings.append("Tidak ada beban yang diberikan; hasil analisis bernilai nol.")

    try:
        ops.wipe()
        ops.model("basic", "-ndm", 2, "-ndf", 3)

        for node in nodes:
            ops.node(
                node_tag[str(node["id"])],
                float(node["x_m"]),
                float(node["y_m"]),
            )

        ops.geomTransf("Linear", 1)

        for element in elements:
            section = sections[str(element["section_id"])]
            material = materials[str(element["_material_id"])]
            ops.element(
                "elasticBeamColumn",
                element_tag[str(element["id"])],
                node_tag[str(element["node_i"])],
                node_tag[str(element["node_j"])],
                float(section["A_m2"]),
                float(material["E_kPa"]),
                float(section["I_m4"]),
                1,
            )

        for support in supports:
            ops.fix(
                node_tag[str(support["node_id"])],
                1 if support.get("ux") else 0,
                1 if support.get("uy") else 0,
                1 if support.get("rz") else 0,
            )

        # Pola beban tunggal (statis linier).
        ops.timeSeries("Linear", 1)
        ops.pattern("Plain", 1, 1)

        nodal_accumulator: dict[str, list[float]] = {}
        for load in loads["nodes"]:
            node_id = str(load["node_id"])
            values = nodal_accumulator.setdefault(node_id, [0.0, 0.0, 0.0])
            values[0] += float(load.get("Fx_kN") or 0.0)
            values[1] += float(load.get("Fy_kN") or 0.0)
            values[2] += float(load.get("Mz_kN_m") or 0.0)
        for node_id, values in nodal_accumulator.items():
            ops.load(node_tag[node_id], values[0], values[1], values[2])

        for load in loads["elements"]:
            element_id = str(load["element_id"])
            wy = float(load.get("wy_kN_per_m") or 0.0)
            wx = float(load.get("wx_kN_per_m") or 0.0)
            # OpenSees: -beamUniform wy wx (lokal sumbu y lalu x)
            ops.eleLoad("-ele", element_tag[element_id], "-type", "-beamUniform", wy, wx)

        ops.system("BandGeneral")
        ops.numberer("RCM")
        ops.constraints("Plain")
        ops.algorithm("Linear")
        ops.integrator("LoadControl", 1.0)
        ops.analysis("Static")
        ok = ops.analyze(1)
        if ok != 0:
            return {
                "success": False,
                "status": "failed",
                "error": {
                    "code": "SOLVER_NONCONVERGENCE",
                    "message": f"OpenSeesPy mengembalikan kode {ok}",
                },
                "solver": {
                    "name": "openseespy",
                    "version": version,
                    "analysis_type": "linear_static",
                    "model_type": model["model_type"],
                },
                "input_summary": input_summary,
                "warnings": warnings,
                "limitations": LIMITATIONS,
                "design_status": "not_performed",
                "safety_verified": False,
                "standard_compliance": "not_evaluated",
            }

        ops.reactions()
        displacements = []
        reactions = []
        for node in nodes:
            node_id = str(node["id"])
            tag = node_tag[node_id]
            disp = ops.nodeDisp(tag)
            react = ops.nodeReaction(tag)
            displacements.append(
                {
                    "node_id": node_id,
                    "ux_m": _safe_float(disp[0]),
                    "uy_m": _safe_float(disp[1]),
                    "rz_rad": _safe_float(disp[2]),
                }
            )
            reactions.append(
                {
                    "node_id": node_id,
                    "Fx_kN": _safe_float(react[0]),
                    "Fy_kN": _safe_float(react[1]),
                    "Mz_kN_m": _safe_float(react[2]),
                }
            )

        element_forces = []
        for element in elements:
            element_id = str(element["id"])
            tag = element_tag[element_id]
            # localForces = [N_i, V_i, M_i, N_j, V_j, M_j] pada sumbu lokal elemen.
            force = ops.eleResponse(tag, "localForces")
            element_forces.append(
                {
                    "element_id": element_id,
                    "node_i": str(element["node_i"]),
                    "node_j": str(element["node_j"]),
                    "local_end_forces": [
                        {
                            "node_id": str(element["node_i"]),
                            "N_kN": _safe_float(force[0]),
                            "V_kN": _safe_float(force[1]),
                            "M_kN_m": _safe_float(force[2]),
                        },
                        {
                            "node_id": str(element["node_j"]),
                            "N_kN": _safe_float(force[3]),
                            "V_kN": _safe_float(force[4]),
                            "M_kN_m": _safe_float(force[5]),
                        },
                    ],
                }
            )

        # Keseimbangan global sederhana (gaya nodal + resultan beban terbagi).
        applied_fx = sum(float(item.get("Fx_kN") or 0.0) for item in loads["nodes"])
        applied_fy = sum(float(item.get("Fy_kN") or 0.0) for item in loads["nodes"])
        for load in loads["elements"]:
            element = next(item for item in elements if str(item["id"]) == str(load["element_id"]))
            a = next(item for item in nodes if str(item["id"]) == str(element["node_i"]))
            b = next(item for item in nodes if str(item["id"]) == str(element["node_j"]))
            length = math.hypot(float(b["x_m"]) - float(a["x_m"]), float(b["y_m"]) - float(a["y_m"]))
            applied_fx += float(load.get("wx_kN_per_m") or 0.0) * length
            applied_fy += float(load.get("wy_kN_per_m") or 0.0) * length
        reaction_fx = sum(item["Fx_kN"] for item in reactions)
        reaction_fy = sum(item["Fy_kN"] for item in reactions)
        equilibrium = {
            "applied_Fx_kN": applied_fx,
            "applied_Fy_kN": applied_fy,
            "reaction_Fx_kN": reaction_fx,
            "reaction_Fy_kN": reaction_fy,
            "residual_Fx_kN": applied_fx + reaction_fx,
            "residual_Fy_kN": applied_fy + reaction_fy,
            "note": "Resultan beban terbagi dihitung dari panjang elemen; momen tidak diperiksa di sini.",
        }

        return {
            "success": True,
            "status": "completed",
            "solver": {
                "name": "openseespy",
                "version": version,
                "analysis_type": "linear_static",
                "model_type": model["model_type"],
            },
            "input_summary": input_summary,
            "results": {
                "reactions": reactions,
                "displacements": displacements,
                "element_forces": element_forces,
                "equilibrium": equilibrium,
            },
            "warnings": warnings,
            "limitations": LIMITATIONS,
            "design_status": "not_performed",
            "safety_verified": False,
            "standard_compliance": "not_evaluated",
        }
    except SolverInputError:
        raise
    except Exception as exc:  # kegagalan OpenSeesPy -> laporkan, jangan sembunyikan
        return {
            "success": False,
            "status": "failed",
            "error": {
                "code": "SOLVER_ERROR",
                "message": str(exc),
            },
            "solver": {
                "name": "openseespy",
                "version": version,
                "analysis_type": "linear_static",
                "model_type": model["model_type"],
            },
            "input_summary": input_summary,
            "warnings": warnings,
            "limitations": LIMITATIONS,
            "design_status": "not_performed",
            "safety_verified": False,
            "standard_compliance": "not_evaluated",
        }
    finally:
        try:
            ops.wipe()
        except Exception:
            pass
