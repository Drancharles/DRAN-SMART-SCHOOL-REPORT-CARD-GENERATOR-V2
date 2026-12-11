"""Ugandan grading engine.

Schemes:
  NURSERY    - Baby/Middle/Top: descriptor grades A-E
  PRIMARY    - P.1-P.7: D1-F9, PLE aggregate (4 core subjects), Division I-IV/U
  OLEVEL_NEW - S.1-S.4 new competency-based lower secondary curriculum: A-E
  OLEVEL_OLD - S.1-S.4 traditional UCE: D1-F9, aggregate of best 8, Division I-IV
  ALEVEL     - S.5-S.6 UACE: A-F / O, points, subsidiary pass = 1 point
Mark bands can be edited per school (stored in school settings); defaults live here.
"""
import copy
import math


def _b(grade, mn, points, remark):
    return {"grade": grade, "min": mn, "points": points, "remark": remark}


SCHEMES = {
    "NURSERY": {
        "key": "NURSERY",
        "label": "Nursery / Pre-Primary (A-E descriptors)",
        "kind": "descriptor",
        "bands": [_b("A", 80, 5, "Excellent"), _b("B", 65, 4, "Very Good"), _b("C", 50, 3, "Good"),
                  _b("D", 35, 2, "Fair"), _b("E", 0, 1, "Needs Support")],
    },
    "PRIMARY": {
        "key": "PRIMARY",
        "label": "Primary (D1 - F9, PLE aggregates & divisions)",
        "kind": "aggregate",
        "bands": [_b("D1", 90, 1, "Distinction"), _b("D2", 80, 2, "Distinction"), _b("C3", 70, 3, "Credit"),
                  _b("C4", 60, 4, "Credit"), _b("C5", 55, 5, "Credit"), _b("C6", 50, 6, "Credit"),
                  _b("P7", 45, 7, "Pass"), _b("P8", 40, 8, "Pass"), _b("F9", 0, 9, "Failure")],
        "aggregate": {"mode": "core", "count": 4},
        "divisions": [{"name": "I", "max": 12}, {"name": "II", "max": 23}, {"name": "III", "max": 29},
                      {"name": "IV", "max": 34}, {"name": "U", "max": 36}],
    },
    "OLEVEL_NEW": {
        "key": "OLEVEL_NEW",
        "label": "O-Level New Curriculum (A - E competency levels)",
        "kind": "descriptor",
        "bands": [_b("A", 80, 5, "Exceptional"), _b("B", 65, 4, "Outstanding"), _b("C", 50, 3, "Satisfactory"),
                  _b("D", 35, 2, "Basic"), _b("E", 0, 1, "Elementary")],
    },
    "OLEVEL_OLD": {
        "key": "OLEVEL_OLD",
        "label": "O-Level Traditional UCE (D1 - F9, best 8 aggregate)",
        "kind": "aggregate",
        "bands": [_b("D1", 80, 1, "Distinction"), _b("D2", 70, 2, "Distinction"), _b("C3", 60, 3, "Credit"),
                  _b("C4", 50, 4, "Credit"), _b("C5", 45, 5, "Credit"), _b("C6", 40, 6, "Credit"),
                  _b("P7", 35, 7, "Pass"), _b("P8", 30, 8, "Pass"), _b("F9", 0, 9, "Failure")],
        "aggregate": {"mode": "best", "count": 8},
        "divisions": [{"name": "I", "max": 32}, {"name": "II", "max": 45}, {"name": "III", "max": 58},
                      {"name": "IV", "max": 72}, {"name": "U", "max": 999}],
    },
    "ALEVEL": {
        "key": "ALEVEL",
        "label": "A-Level UACE (A - F, points, subsidiary)",
        "kind": "points",
        "bands": [_b("A", 80, 6, "Excellent"), _b("B", 70, 5, "Very Good"), _b("C", 60, 4, "Good"),
                  _b("D", 50, 3, "Satisfactory"), _b("E", 40, 2, "Pass"), _b("O", 35, 1, "Subsidiary Pass"),
                  _b("F", 0, 0, "Failure")],
        "subsidiary": {"passMark": 50, "points": 1},
        "maxPrincipals": 3,
        "maxSubsidiaries": 2,
    },
}

DEFAULT_SCHEME_BY_LEVEL = {"nursery": "NURSERY", "primary": "PRIMARY", "olevel": "OLEVEL_NEW", "alevel": "ALEVEL"}


def rnd(x):
    """Round half up (like JavaScript Math.round), not banker's rounding."""
    return int(math.floor(float(x) + 0.5))


def round1(x):
    return math.floor(float(x) * 10 + 0.5) / 10


def _num(v):
    f = float(v)
    return int(f) if f == int(f) else f


def get_scheme(key, overrides=None):
    """Return a copy of a scheme with the school's band overrides applied."""
    s = copy.deepcopy(SCHEMES.get(key) or SCHEMES["PRIMARY"])
    ov = (overrides or {}).get(s["key"])
    if isinstance(ov, list):
        for b in s["bands"]:
            o = next((x for x in ov if isinstance(x, dict) and x.get("grade") == b["grade"]), None)
            if not o:
                continue
            try:
                m = float(o.get("min"))
                if 0 <= m <= 100:
                    b["min"] = _num(m)
            except (TypeError, ValueError):
                pass
            r = o.get("remark")
            if isinstance(r, str) and r.strip():
                b["remark"] = r.strip()[:40]
        s["bands"].sort(key=lambda b: -b["min"])
        s["bands"][-1]["min"] = 0
    return s


def grade_for(scheme, pct):
    try:
        p = rnd(pct or 0)
    except (TypeError, ValueError):
        p = 0
    for b in scheme["bands"]:
        if p >= b["min"]:
            return b
    return scheme["bands"][-1]


def division_for(scheme, aggregate):
    if not scheme.get("divisions") or aggregate is None:
        return None
    for d in scheme["divisions"]:
        if aggregate <= d["max"]:
            return d["name"]
    return "U"


def band_ranges(scheme):
    out, top = [], 100
    for b in scheme["bands"]:
        out.append({"grade": b["grade"], "from": b["min"], "to": top, "remark": b["remark"], "points": b["points"]})
        top = b["min"] - 1
    return out


def combine_marks(entries, assessments, style):
    """Combine assessment scores into one subject mark (0-100) or None."""
    items = []
    by_id = {a["id"]: a for a in assessments}
    for e in entries:
        if e.get("score") is None or e.get("score") == "":
            continue
        out = float(e.get("out_of") or 0)
        out = out if out > 0 else 100.0
        try:
            pct = float(e["score"]) / out * 100
        except (TypeError, ValueError):
            continue
        a = by_id.get(e.get("assessment_id"), {})
        items.append({"pct": pct, "weight": float(a.get("weight") or 0),
                      "order": float(a.get("sort_order") or 0), "id": e.get("assessment_id") or 0})
    if not items:
        return None
    if style == "latest":
        items.sort(key=lambda i: (i["order"], i["id"]), reverse=True)
        return items[0]["pct"]
    if style == "weighted":
        wsum = sum(i["weight"] for i in items)
        if wsum > 0:
            return sum(i["pct"] * i["weight"] for i in items) / wsum
    return sum(i["pct"] for i in items) / len(items)


def _first_name(full):
    parts = str(full or "").strip().split()
    if len(parts) > 1:
        return parts[1]
    return parts[0] if parts else "The learner"


def auto_comments(average, name):
    """Suggested comments by average. Always editable by the user."""
    n = _first_name(name)
    a = float(average or 0)
    if a >= 80:
        return {"teacher": f"{n} has performed excellently this term. Keep up the outstanding work.",
                "head": "Excellent results. Congratulations and keep it up."}
    if a >= 70:
        return {"teacher": f"{n} has done very well this term. With a little more effort, even better results are possible.",
                "head": "Very good performance. Aim higher next term."}
    if a >= 60:
        return {"teacher": f"A good performance from {n}. Consistent revision will lift the results further.",
                "head": "Good work. Keep working hard."}
    if a >= 50:
        return {"teacher": f"{n} has performed fairly. More effort and attention in class are needed.",
                "head": "Fair performance. There is room for improvement."}
    if a >= 40:
        return {"teacher": f"{n} is performing below expectation. Close follow-up at home and in school is advised.",
                "head": "Weak performance. Work harder and seek help in the difficult subjects."}
    return {"teacher": f"{n} needs urgent academic support. Parents are encouraged to meet the class teacher.",
            "head": "Poor performance. Parents are requested to see the school administration."}
