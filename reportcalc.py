"""Pure report computation: raw rows -> per-student results, totals, aggregates,
divisions, A-Level points and class positions."""
from grading import grade_for, division_for, combine_marks, round1, rnd


def build_class_report(students, subjects, assessments, marks, scheme, style, division=True):
    subj_by_id = {s["id"]: s for s in subjects}

    idx = {}
    for m in marks:
        if m["subject_id"] not in subj_by_id:
            continue
        idx.setdefault(m["student_id"], {}).setdefault(m["subject_id"], []).append(m)

    used_assessments = set()
    subject_totals = {}
    results = []

    for st in students:
        rows = []
        for subject_id, entries in idx.get(st["id"], {}).items():
            subj = subj_by_id[subject_id]
            final = combine_marks(entries, assessments, style)
            if final is None:
                continue
            final_r = rnd(final)
            band = grade_for(scheme, final_r)
            scores = {}
            for e in entries:
                if e.get("score") is None:
                    continue
                out = float(e.get("out_of") or 0)
                out = out if out > 0 else 100.0
                scores[e["assessment_id"]] = {
                    "score": float(e["score"]),
                    "out_of": out,
                    "pct": rnd(float(e["score"]) / out * 100),
                }
                used_assessments.add(e["assessment_id"])
            rows.append({
                "subject_id": subject_id,
                "name": subj["name"],
                "code": subj.get("code"),
                "teacher": subj.get("teacher") or "",
                "is_core": bool(subj.get("is_core")),
                "is_subsidiary": bool(subj.get("is_subsidiary")),
                "sort_order": subj.get("sort_order") or 0,
                "scores": scores,
                "final": final_r,
                "grade": band["grade"],
                "points": band["points"],
                "remark": band["remark"],
            })
            t = subject_totals.setdefault(subject_id, [0, 0])
            t[0] += final_r
            t[1] += 1
        rows.sort(key=lambda r: (r["sort_order"], r["name"]))

        total = sum(r["final"] for r in rows)
        average = round1(total / len(rows)) if rows else 0
        res = {
            "student_id": st["id"],
            "rows": rows,
            "total": total,
            "average": average,
            "subjects_count": len(rows),
            "overall_grade": grade_for(scheme, average)["grade"] if rows else "",
            "overall_remark": grade_for(scheme, average)["remark"] if rows else "",
            "aggregate": None,
            "division": None,
            "points": None,
            "position": None,
        }

        if rows:
            if scheme["key"] == "ALEVEL":
                principals = sorted((r for r in rows if not r["is_subsidiary"]), key=lambda r: -r["points"])
                subs = [r for r in rows if r["is_subsidiary"]]
                pts = sum(r["points"] for r in principals[: scheme.get("maxPrincipals", 3)])
                sub = scheme.get("subsidiary") or {"passMark": 50, "points": 1}
                for r in subs:
                    ok = r["final"] >= sub["passMark"]
                    r["grade"] = "Pass" if ok else "Fail"
                    r["points"] = sub["points"] if ok else 0
                    r["remark"] = "Subsidiary Pass" if ok else "Failure"
                subs.sort(key=lambda r: -r["points"])
                pts += sum(r["points"] for r in subs[: scheme.get("maxSubsidiaries", 2)])
                res["points"] = pts
            elif scheme.get("aggregate") and division:
                pool = rows
                if scheme["aggregate"]["mode"] == "core":
                    pool = [r for r in rows if r["is_core"]]
                need = scheme["aggregate"]["count"]
                if len(pool) >= need:
                    best = sorted(pool, key=lambda r: r["points"])[:need]
                    res["aggregate"] = sum(r["points"] for r in best)
                    res["division"] = division_for(scheme, res["aggregate"])
        results.append(res)

    # class positions (ties share a position)
    ranked = [r for r in results if r["subjects_count"] > 0]

    def key_of(r):
        return (r["points"] or 0, r["average"]) if scheme["key"] == "ALEVEL" else (r["average"], r["total"])

    ranked.sort(key=lambda r: tuple(-x for x in key_of(r)))
    pos, prev = 0, None
    for i, r in enumerate(ranked):
        k = key_of(r)
        if k != prev:
            pos = i + 1
        r["position"] = pos
        prev = k

    subject_stats = {sid: {"average": round1(t[0] / t[1]), "count": t[1]} for sid, t in subject_totals.items()}
    class_avg = round1(sum(r["average"] for r in ranked) / len(ranked)) if ranked else 0
    return {
        "results": results,
        "ranked_count": len(ranked),
        "class_average": class_avg,
        "subject_stats": subject_stats,
        "assessments_used": [a for a in assessments if a["id"] in used_assessments],
    }
