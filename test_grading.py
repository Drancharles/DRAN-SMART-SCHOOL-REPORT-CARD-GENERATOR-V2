"""Run with:  python tests/test_grading.py   (no database or Flask needed)"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SESSION_SECRET", "test")

import auth  # noqa: E402
import grading as g  # noqa: E402
from reportcalc import build_class_report  # noqa: E402

# ---- grade bands
prim = g.get_scheme("PRIMARY")
assert g.grade_for(prim, 95)["grade"] == "D1"
assert g.grade_for(prim, 90)["grade"] == "D1"
assert g.grade_for(prim, 89)["grade"] == "D2"
assert g.grade_for(prim, 89.5)["grade"] == "D1"  # rounds half up like Ugandan schools do
assert g.grade_for(prim, 55)["grade"] == "C5"
assert g.grade_for(prim, 39)["grade"] == "F9"
assert g.grade_for(g.get_scheme("OLEVEL_NEW"), 66)["grade"] == "B"
assert g.grade_for(g.get_scheme("OLEVEL_OLD"), 70)["grade"] == "D2"
assert g.grade_for(g.get_scheme("ALEVEL"), 85)["grade"] == "A"
assert g.grade_for(g.get_scheme("ALEVEL"), 36)["grade"] == "O"
assert g.grade_for(g.get_scheme("ALEVEL"), 10)["grade"] == "F"
assert g.grade_for(g.get_scheme("NURSERY"), 82)["grade"] == "A"

# ---- divisions (PLE)
assert g.division_for(prim, 4) == "I"
assert g.division_for(prim, 12) == "I"
assert g.division_for(prim, 13) == "II"
assert g.division_for(prim, 29) == "III"
assert g.division_for(prim, 34) == "IV"
assert g.division_for(prim, 36) == "U"

# ---- school overrides
custom = g.get_scheme("PRIMARY", {"PRIMARY": [{"grade": "D1", "min": 85}]})
assert g.grade_for(custom, 86)["grade"] == "D1"

# ---- combine marks
asses = [{"id": 1, "weight": 20, "sort_order": 1}, {"id": 2, "weight": 30, "sort_order": 2}, {"id": 3, "weight": 50, "sort_order": 3}]
e = [{"assessment_id": 1, "score": 50, "out_of": 100}, {"assessment_id": 2, "score": 60, "out_of": 100},
     {"assessment_id": 3, "score": 80, "out_of": 100}]
assert g.rnd(g.combine_marks(e, asses, "weighted")) == 68  # .2*50 + .3*60 + .5*80
assert g.rnd(g.combine_marks(e, asses, "average")) == 63
assert g.combine_marks(e, asses, "latest") == 80
assert g.combine_marks([{"assessment_id": 3, "score": 40, "out_of": 50}], asses, "weighted") == 80  # weights renormalised
assert g.combine_marks([], asses, "weighted") is None

# ---- class report: primary
subjects = [
    {"id": 1, "name": "English Language", "code": "ENG", "is_core": True, "sort_order": 1},
    {"id": 2, "name": "Mathematics", "code": "MTC", "is_core": True, "sort_order": 2},
    {"id": 3, "name": "Science", "code": "SCI", "is_core": True, "sort_order": 3},
    {"id": 4, "name": "Social Studies", "code": "SST", "is_core": True, "sort_order": 4},
    {"id": 5, "name": "Religious Education", "code": "RE", "is_core": False, "sort_order": 5},
]


def mk(st, sub, score):
    return {"student_id": st, "subject_id": sub, "assessment_id": 3, "score": score, "out_of": 100}


marks = [mk(1, i + 1, v) for i, v in enumerate([90, 85, 75, 92, 60])]
marks += [mk(2, i + 1, v) for i, v in enumerate([50, 45, 62, 58, 70])]
marks += [mk(3, 1, 88)]  # student 3 has one subject only
rep = build_class_report([{"id": 1}, {"id": 2}, {"id": 3}, {"id": 4}], subjects, asses, marks, prim, "weighted")
by = {r["student_id"]: r for r in rep["results"]}
# s1: 90 D1(1), 85 D2(2), 75 C3(3), 92 D1(1) -> aggregate 7 -> Division I
assert by[1]["aggregate"] == 7 and by[1]["division"] == "I"
assert by[1]["total"] == 90 + 85 + 75 + 92 + 60
# s2: 50 C6(6), 45 P7(7), 62 C4(4), 58 C5(5) -> 22 -> Division II
assert by[2]["aggregate"] == 22 and by[2]["division"] == "II"
# averages: s1 80.4, s2 57, s3 88 -> s3 1st, s1 2nd, s2 3rd, s4 has no marks
assert (by[3]["position"], by[1]["position"], by[2]["position"]) == (1, 2, 3)
assert by[4]["position"] is None
assert by[3]["aggregate"] is None  # fewer than 4 core subjects
assert rep["ranked_count"] == 3

# ties share a position
tie = build_class_report([{"id": 1}, {"id": 2}], subjects[:1], asses, [mk(1, 1, 70), mk(2, 1, 70)], prim, "weighted")
assert [r["position"] for r in tie["results"]] == [1, 1]

# lower primary: no aggregate/division when division=False
nodiv = build_class_report([{"id": 1}], subjects, asses, marks[:5], prim, "weighted", division=False)
assert nodiv["results"][0]["aggregate"] is None

# ---- A-level points
alevel = g.get_scheme("ALEVEL")
asubs = [
    {"id": 1, "name": "Physics", "is_subsidiary": False, "sort_order": 1},
    {"id": 2, "name": "Chemistry", "is_subsidiary": False, "sort_order": 2},
    {"id": 3, "name": "Mathematics", "is_subsidiary": False, "sort_order": 3},
    {"id": 4, "name": "General Paper", "is_subsidiary": True, "sort_order": 4},
    {"id": 5, "name": "Subsidiary ICT", "is_subsidiary": True, "sort_order": 5},
]
am = [mk(1, i + 1, v) for i, v in enumerate([85, 72, 61, 55, 40])]
arep = build_class_report([{"id": 1}], asubs, asses, am, alevel, "weighted")
assert arep["results"][0]["points"] == 16  # A6 + B5 + C4 = 15, GP pass 1, ICT fail 0

# ---- old O-level aggregate = best 8
old = g.get_scheme("OLEVEL_OLD")
osubs = [{"id": i + 1, "name": f"S{i}", "sort_order": i} for i in range(9)]
om = [mk(1, i + 1, v) for i, v in enumerate([85] * 8 + [30])]
orep = build_class_report([{"id": 1}], osubs, asses, om, old, "weighted")
assert orep["results"][0]["aggregate"] == 8 and orep["results"][0]["division"] == "I"

# ---- comments
assert "excellently" in g.auto_comments(85, "MUGISHA Peter")["teacher"]

# ---- auth helpers
assert auth.normalize_code(" bus-bdb082ff ") == "BUS-BDB082FF"
assert auth.normalize_code("BUSBDB082FF") == "BUS-BDB082FF"
assert auth.normalize_code("XYZ-123") is None
assert auth.normalize_code("BUS-ZZZZZZZZ") is None
import re  # noqa: E402
assert re.fullmatch(r"BUS-[0-9A-F]{8}", auth.new_school_code())
tok = auth.sign({"t": "school", "id": 5}, 60)
assert auth.verify(tok)["id"] == 5
assert auth.verify(tok + "x") is None
assert auth.verify(auth.sign({"id": 1}, -5)) is None  # expired
h = auth.hash_password("112233")
assert auth.check_password("112233", h) and not auth.check_password("000000", h)

print("All grading, report and auth tests passed.")
