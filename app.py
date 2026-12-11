"""BUSAGWA REPORT CARD GENERATOR  V1.190

Main application file (Flask + PostgreSQL). Deploy on Render:
    gunicorn app:app
"""
import datetime
import decimal
import json
import os
import re
from functools import wraps

from flask import Flask, g, jsonify, request, send_from_directory
from flask.json.provider import DefaultJSONProvider
from werkzeug.exceptions import HTTPException, RequestEntityTooLarge
from werkzeug.middleware.proxy_fix import ProxyFix

import auth
import billing
import catalog as cat
import db
import grading
from reportcalc import build_class_report

VERSION = "V1.190"
SUPPORT = {"names": "DRAN CHARLES", "phones": ["+256740736550", "+256756222160"]}
SUPPORT_MSG = f"Contact {SUPPORT['names']}: {' / '.join(SUPPORT['phones'])}"
BASE_DIR = os.path.dirname(os.path.abspath(__file__))


class JSONProvider(DefaultJSONProvider):
    """Numbers from Postgres (Decimal) and timestamps become plain JSON."""

    @staticmethod
    def default(o):
        if isinstance(o, decimal.Decimal):
            f = float(o)
            return int(f) if f == int(f) else f
        if isinstance(o, (datetime.datetime, datetime.date)):
            return o.isoformat()
        return DefaultJSONProvider.default(o)


app = Flask(__name__, static_folder=None)
app.json = JSONProvider(app)
app.json.sort_keys = False
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)


@app.after_request
def _headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "same-origin"
    if request.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


# ------------------------------------------------------------------ helpers
class HttpError(Exception):
    def __init__(self, status, message, **extra):
        super().__init__(message)
        self.status = status
        self.message = message
        self.extra = extra


@app.errorhandler(HttpError)
def _http_error(e):
    return jsonify(error=e.message, **e.extra), e.status


@app.errorhandler(RequestEntityTooLarge)
def _too_large(e):
    return jsonify(error="Upload is too large. Use a smaller picture."), 413


@app.errorhandler(HTTPException)
def _werkzeug_error(e):
    if request.path.startswith("/api/"):
        return jsonify(error=e.description or e.name), e.code
    return e


@app.errorhandler(Exception)
def _unhandled(e):
    app.logger.exception("Unhandled error: %s", e)
    return jsonify(error="Something went wrong on the server. Please try again."), 500


def ip_of():
    return request.remote_addr or ""


def s(v, mx=200):
    return "" if v is None else str(v).strip()[:mx]


def int_or(v, default=0):
    try:
        return int(v)
    except (TypeError, ValueError):
        return default


def num(v, default=0.0):
    try:
        f = float(v)
        return f if f == f and f not in (float("inf"), float("-inf")) else default
    except (TypeError, ValueError):
        return default


def to_bool(v):
    return v is True or v in ("true", "True", 1, "1")


EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
IMG_RE = re.compile(r"^data:image/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def clean_image(v, max_len):
    if not v:
        return ""
    v = str(v)
    if not IMG_RE.match(v):
        raise HttpError(400, "Invalid image file.")
    if len(v) > max_len:
        raise HttpError(400, "Image is too large. Please use a smaller picture.")
    return v


def default_term():
    m = datetime.date.today().month
    return 1 if m <= 4 else 2 if m <= 8 else 3


def default_settings():
    return {
        "term": default_term(), "year": datetime.date.today().year, "style": "weighted",
        "term_end": "", "next_term": "", "fees_balance": "", "next_term_fees": "", "requirements": "",
        "show_class_avg": True, "show_photo": True, "show_watermark": True, "show_teacher": True, "show_key": True,
        "report_title": "", "head_signature": "", "stamp": "", "grading": {},
    }


def public_school(r, with_code=True):
    settings = default_settings()
    settings.update(r.get("settings") or {})
    out = {k: r.get(k) for k in ("id", "name", "motto", "email", "phone", "phone2", "address", "district",
                                 "po_box", "website", "headteacher", "badge", "created_at")}
    out["code"] = r["code"] if with_code else None
    out["levels"] = r.get("levels") or []
    out["settings"] = settings
    out["subscription"] = sub_info(r)
    return out


def sub_info(r):
    st = billing.status_of(r.get("paid_until"), r.get("trial_until"))
    return {"state": st["state"], "until": st["until"], "days_left": st["days_left"], "paid_until": r.get("paid_until")}


def billing_cfg():
    row = db.one("SELECT value FROM app_settings WHERE key='billing'")
    return billing.merge_settings(row["value"] if row else None)


def level_order(level):
    return cat.LEVEL_KEYS.index(level) if level in cat.LEVEL_KEYS else 0


# ------------------------------------------------- auth + login throttling
MAX_FAILS = {"school": 8, "admin": 5}


def guard(kind):
    ip = ip_of()
    if db.one("SELECT 1 AS x FROM blocked_ips WHERE ip=%s", (ip,)):
        raise HttpError(403, f"Access from your network has been blocked. {SUPPORT_MSG}")
    c = db.one(
        """SELECT count(*)::int AS c FROM login_attempts
           WHERE ip=%s AND kind=%s AND success=false AND created_at > now() - interval '15 minutes'""",
        (ip, kind),
    )["c"]
    if c >= MAX_FAILS[kind]:
        raise HttpError(429, f"Too many failed attempts. Please wait 15 minutes and try again. {SUPPORT_MSG}")
    return ip


def record_attempt(kind, identifier, success, school_id=None):
    ip = ip_of()
    db.execute(
        "INSERT INTO login_attempts (kind, identifier, school_id, ip, success, user_agent) VALUES (%s,%s,%s,%s,%s,%s)",
        (kind, s(identifier, 80), school_id, ip, bool(success), s(request.headers.get("User-Agent"), 200)),
    )
    if not success:
        c = db.one(
            """SELECT count(*)::int AS c FROM login_attempts
               WHERE ip=%s AND success=false AND created_at > now() - interval '24 hours'""",
            (ip,),
        )["c"]
        if c >= 60:
            db.execute(
                "INSERT INTO blocked_ips (ip, reason) VALUES (%s, 'Auto-blocked: too many failed login attempts') ON CONFLICT DO NOTHING",
                (ip,),
            )


def bearer():
    h = request.headers.get("Authorization", "")
    return h[7:] if h.startswith("Bearer ") else ""


def _school_guard(enforce):
    def deco(fn):
        @wraps(fn)
        def wrapper(*a, **kw):
            p = auth.verify(bearer())
            if not p or p.get("t") != "school":
                raise HttpError(401, "Please log in with your school code.")
            row = db.one("SELECT * FROM schools WHERE id=%s", (p["id"],))
            if not row:
                raise HttpError(401, "School not found. Please log in again.")
            if row["blocked"]:
                raise HttpError(403, f"This school account has been blocked. {SUPPORT_MSG}", blocked=True)
            if enforce and sub_info(row)["state"] == "expired":
                raise HttpError(402, "Your subscription has expired. Please renew to continue.", expired=True)
            g.school = row
            return fn(*a, **kw)

        return wrapper

    return deco


school_required = _school_guard(True)   # needs an active subscription or trial
school_open = _school_guard(False)      # works even when expired (billing pages)


def admin_required(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        p = auth.verify(bearer())
        if not p or p.get("t") != "admin":
            raise HttpError(401, "Admin login required.")
        g.admin = p
        return fn(*a, **kw)

    return wrapper


def body():
    d = request.get_json(silent=True)
    return d if isinstance(d, dict) else {}


# ----------------------------------------------------------------- seeding
def seed_school(t, school_id, levels):
    for level in levels:
        for i, c in enumerate(cat.CLASSES[level]):
            t.execute(
                """INSERT INTO classes (school_id, name, code, level, scheme, sort_order)
                   VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                (school_id, c["name"], c["code"], level, grading.DEFAULT_SCHEME_BY_LEVEL[level], level_order(level) * 100 + i),
            )
        for i, sub in enumerate(cat.SUBJECTS[level]):
            t.execute(
                """INSERT INTO subjects (school_id, name, code, level, is_core, is_subsidiary, sort_order)
                   VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                (school_id, sub["name"], sub["code"], level, sub["core"], sub["sub"], i),
            )
    for a in cat.DEFAULT_ASSESSMENTS:
        t.execute(
            """INSERT INTO assessments (school_id, name, short, out_of, weight, sort_order)
               VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
            (school_id, a["name"], a["short"], a["out_of"], a["weight"], a["sort_order"]),
        )


def unique_code(t):
    for _ in range(20):
        code = auth.new_school_code()
        if not t.one("SELECT 1 AS x FROM schools WHERE code=%s", (code,)):
            return code
    raise HttpError(500, "Could not generate a school code. Please try again.")


# --------------------------------------------------------------- public API
@app.get("/health")
def health():
    return jsonify(ok=True, version=VERSION)


@app.get("/api/meta")
def api_meta():
    return jsonify(
        version=VERSION,
        support=SUPPORT,
        levels=cat.LEVELS,
        classes=cat.CLASSES,
        subjects=cat.SUBJECTS,
        schemes=[
            {"key": x["key"], "label": x["label"], "kind": x["kind"], "bands": x["bands"], "divisions": x.get("divisions")}
            for x in grading.SCHEMES.values()
        ],
        defaultSchemes=grading.DEFAULT_SCHEME_BY_LEVEL,
        pricing=billing.public_pricing(billing_cfg()),
    )


@app.post("/api/register")
def api_register():
    b = body()
    ip = ip_of()
    if db.one("SELECT 1 AS x FROM blocked_ips WHERE ip=%s", (ip,)):
        raise HttpError(403, f"Access from your network has been blocked. {SUPPORT_MSG}")
    recent = db.one("SELECT count(*)::int AS c FROM schools WHERE reg_ip=%s AND created_at > now() - interval '1 hour'", (ip,))["c"]
    if recent >= 5:
        raise HttpError(429, "Too many registrations from this network. Please try again later.")

    name = s(b.get("name"), 150)
    email = s(b.get("email"), 150).lower()
    phone = s(b.get("phone"), 30)
    address = s(b.get("address"), 200)
    levels = [l for l in (b.get("levels") if isinstance(b.get("levels"), list) else []) if l in cat.LEVEL_KEYS]
    levels = list(dict.fromkeys(levels))
    if len(name) < 3:
        raise HttpError(400, "Please enter the school name.")
    if not EMAIL_RE.match(email):
        raise HttpError(400, "Please enter a valid email address.")
    if len(phone) < 7:
        raise HttpError(400, "Please enter a valid phone number.")
    if not address:
        raise HttpError(400, "Please enter the school address.")
    if not levels:
        raise HttpError(400, "Select at least one level your school teaches.")
    badge = clean_image(b.get("badge"), 700000)

    with db.tx() as t:
        code = unique_code(t)
        row = t.one(
            """INSERT INTO schools (code,name,motto,email,phone,phone2,address,district,po_box,website,headteacher,badge,
                                    levels,settings,reg_ip,last_ip,login_count,last_login,trial_until)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,1,now(),now() + make_interval(days => %s)) RETURNING *""",
            (code, name, s(b.get("motto"), 150), email, phone, s(b.get("phone2"), 30), address, s(b.get("district"), 80),
             s(b.get("po_box"), 40), s(b.get("website"), 120), s(b.get("headteacher"), 100), badge,
             json.dumps(levels), json.dumps(default_settings()), ip, ip, billing_cfg()["trial_days"]),
        )
        seed_school(t, row["id"], levels)
    token = auth.sign({"t": "school", "id": row["id"]}, 60 * 60 * 24 * 14)
    return jsonify(code=row["code"], token=token, school=public_school(row))


@app.post("/api/login")
def api_login():
    ip = guard("school")
    raw = s(body().get("code"), 40)
    code = auth.normalize_code(raw)
    if not code:
        record_attempt("school", raw, False)
        raise HttpError(400, "Invalid code format. A school code looks like BUS-BDB082FF.")
    row = db.one("SELECT * FROM schools WHERE code=%s", (code,))
    if not row:
        record_attempt("school", code, False)
        raise HttpError(401, f"School code not found. Forgot your code? {SUPPORT_MSG}")
    if row["blocked"]:
        record_attempt("school", code, False, row["id"])
        raise HttpError(403, f"This school account has been blocked. {SUPPORT_MSG}", blocked=True)
    record_attempt("school", code, True, row["id"])
    db.execute("UPDATE schools SET login_count=login_count+1, last_login=now(), last_ip=%s WHERE id=%s", (ip, row["id"]))
    token = auth.sign({"t": "school", "id": row["id"]}, 60 * 60 * 24 * 14)
    return jsonify(token=token, school=public_school(row))


@app.post("/api/admin/login")
def api_admin_login():
    guard("admin")
    b = body()
    username, password = s(b.get("username"), 60), s(b.get("password"), 100)
    row = db.one("SELECT * FROM admins WHERE lower(username)=lower(%s)", (username,))
    if not row or not auth.check_password(password, row["pass_hash"]):
        record_attempt("admin", username, False)
        raise HttpError(401, "Wrong username or password.")
    record_attempt("admin", username, True)
    token = auth.sign({"t": "admin", "id": row["id"], "u": row["username"]}, 60 * 60 * 12)
    return jsonify(token=token, username=row["username"])


# --------------------------------------------------------------- school API
@app.get("/api/school")
@school_open
def api_school_get():
    return jsonify(school=public_school(g.school))


@app.put("/api/school")
@school_required
def api_school_put():
    b = body()
    cur = g.school
    name = s(b["name"], 150) if b.get("name") is not None else cur["name"]
    if len(name) < 3:
        raise HttpError(400, "School name is required.")
    email = s(b["email"], 150).lower() if b.get("email") is not None else cur["email"]
    if email and not EMAIL_RE.match(email):
        raise HttpError(400, "Invalid email address.")
    badge = clean_image(b["badge"], 700000) if "badge" in b else cur["badge"]
    levels = cur["levels"] or []
    if isinstance(b.get("levels"), list):
        lv = [x for x in b["levels"] if x in cat.LEVEL_KEYS]
        if not lv:
            raise HttpError(400, "Select at least one level.")
        levels = lv

    settings = default_settings()
    settings.update(cur["settings"] or {})
    st = b.get("settings")
    if isinstance(st, dict):
        if st.get("term") is not None:
            settings["term"] = min(3, max(1, int_or(st["term"], settings["term"])))
        if st.get("year") is not None:
            settings["year"] = min(2100, max(2000, int_or(st["year"], settings["year"])))
        if st.get("style") in ("weighted", "average", "latest"):
            settings["style"] = st["style"]
        for k in ("term_end", "next_term", "fees_balance", "next_term_fees", "report_title"):
            if st.get(k) is not None:
                settings[k] = s(st[k], 120)
        if st.get("requirements") is not None:
            settings["requirements"] = s(st["requirements"], 400)
        for k in ("show_class_avg", "show_photo", "show_watermark", "show_teacher", "show_key"):
            if st.get(k) is not None:
                settings[k] = to_bool(st[k])
        if "head_signature" in st:
            settings["head_signature"] = clean_image(st["head_signature"], 400000)
        if "stamp" in st:
            settings["stamp"] = clean_image(st["stamp"], 400000)
        if isinstance(st.get("grading"), dict):
            gr = {}
            for k, arr in st["grading"].items():
                if k not in grading.SCHEMES or not isinstance(arr, list):
                    continue
                gr[k] = [
                    {"grade": s(x.get("grade"), 6), "min": min(100, max(0, num(x.get("min")))), "remark": s(x.get("remark"), 40)}
                    for x in arr[:12] if isinstance(x, dict)
                ]
            settings["grading"] = gr

    def pick(key, mx):
        return s(b[key], mx) if b.get(key) is not None else cur[key]

    row = db.one(
        """UPDATE schools SET name=%s, motto=%s, email=%s, phone=%s, phone2=%s, address=%s, district=%s, po_box=%s,
             website=%s, headteacher=%s, badge=%s, levels=%s, settings=%s WHERE id=%s RETURNING *""",
        (name, pick("motto", 150), email, pick("phone", 30), pick("phone2", 30), pick("address", 200), pick("district", 80),
         pick("po_box", 40), pick("website", 120), pick("headteacher", 100), badge, json.dumps(levels), json.dumps(settings),
         cur["id"]),
    )
    return jsonify(school=public_school(row))


@app.get("/api/dashboard")
@school_required
def api_dashboard():
    sid = g.school["id"]
    st = default_settings()
    st.update(g.school["settings"] or {})
    c = lambda sql, p: db.one(sql, p)["c"]
    per_class = db.query(
        """SELECT c.id, c.name, c.level, c.scheme,
             (SELECT count(*)::int FROM students s WHERE s.class_id=c.id) AS students,
             (SELECT count(DISTINCT m.student_id)::int FROM marks m JOIN students s ON s.id=m.student_id
                WHERE s.class_id=c.id AND m.term=%s AND m.year=%s) AS with_marks
           FROM classes c WHERE c.school_id=%s ORDER BY c.sort_order, c.name""",
        (st["term"], st["year"], sid),
    )
    recent = db.query(
        """SELECT s.id, s.name, s.admission_no, c.name AS class_name FROM students s
           LEFT JOIN classes c ON c.id=s.class_id WHERE s.school_id=%s ORDER BY s.created_at DESC LIMIT 6""",
        (sid,),
    )
    return jsonify(
        term=st["term"], year=st["year"],
        students=c("SELECT count(*)::int c FROM students WHERE school_id=%s", (sid,)),
        classes=c("SELECT count(*)::int c FROM classes WHERE school_id=%s", (sid,)),
        subjects=c("SELECT count(*)::int c FROM subjects WHERE school_id=%s", (sid,)),
        marks=c("SELECT count(*)::int c FROM marks WHERE school_id=%s AND term=%s AND year=%s", (sid, st["term"], st["year"])),
        perClass=per_class, recent=recent,
    )


# ------------------------------------------------------------------ classes
@app.get("/api/classes")
@school_required
def classes_list():
    rows = db.query(
        """SELECT c.*, (SELECT count(*)::int FROM students s WHERE s.class_id=c.id) AS students
           FROM classes c WHERE c.school_id=%s ORDER BY c.sort_order, c.name""",
        (g.school["id"],),
    )
    return jsonify(classes=rows)


@app.post("/api/classes")
@school_required
def classes_create():
    b = body()
    level = s(b.get("level"), 20)
    if level not in cat.LEVEL_KEYS:
        raise HttpError(400, "Choose a valid level.")
    base = s(b.get("name"), 40)
    if not base:
        raise HttpError(400, "Choose or type a class name.")
    stream = s(b.get("stream"), 30)
    name = f"{base} {stream}" if stream else base
    std = next((c for c in cat.CLASSES[level] if c["name"] == base), None)
    scheme = b.get("scheme") if b.get("scheme") in grading.SCHEMES else grading.DEFAULT_SCHEME_BY_LEVEL[level]
    order = level_order(level) * 100 + (cat.CLASSES[level].index(std) if std else 50)
    try:
        row = db.one(
            """INSERT INTO classes (school_id,name,code,level,stream,scheme,class_teacher,sort_order)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
            (g.school["id"], name, std["code"] if std else s(b.get("code"), 12), level, stream, scheme,
             s(b.get("class_teacher"), 100), order),
        )
    except Exception as e:
        if getattr(e, "pgcode", None) == "23505":
            raise HttpError(409, f'Class "{name}" already exists.')
        raise
    return jsonify({"class": row})


@app.put("/api/classes/<int:cid>")
@school_required
def classes_update(cid):
    b = body()
    cur = db.one("SELECT * FROM classes WHERE id=%s AND school_id=%s", (cid, g.school["id"]))
    if not cur:
        raise HttpError(404, "Class not found.")
    scheme = b.get("scheme") if b.get("scheme") in grading.SCHEMES else cur["scheme"]
    teacher = s(b["class_teacher"], 100) if b.get("class_teacher") is not None else cur["class_teacher"]
    row = db.one("UPDATE classes SET scheme=%s, class_teacher=%s WHERE id=%s AND school_id=%s RETURNING *",
                 (scheme, teacher, cid, g.school["id"]))
    return jsonify({"class": row})


@app.delete("/api/classes/<int:cid>")
@school_required
def classes_delete(cid):
    n = db.one("SELECT count(*)::int c FROM students WHERE class_id=%s AND school_id=%s", (cid, g.school["id"]))["c"]
    if n > 0:
        raise HttpError(409, "This class still has students. Move or delete them first.")
    db.execute("DELETE FROM classes WHERE id=%s AND school_id=%s", (cid, g.school["id"]))
    return jsonify(ok=True)


# ----------------------------------------------------------------- subjects
@app.get("/api/subjects")
@school_required
def subjects_list():
    return jsonify(subjects=db.query("SELECT * FROM subjects WHERE school_id=%s ORDER BY sort_order, name", (g.school["id"],)))


@app.post("/api/subjects")
@school_required
def subjects_create():
    b = body()
    level = s(b.get("level"), 20)
    if level not in cat.LEVEL_KEYS:
        raise HttpError(400, "Choose a valid level.")
    name = s(b.get("name"), 100)
    if not name:
        raise HttpError(400, "Subject name is required.")
    try:
        row = db.one(
            """INSERT INTO subjects (school_id,name,code,level,is_core,is_subsidiary,teacher,sort_order)
               VALUES (%s,%s,%s,%s,%s,%s,%s,(SELECT COALESCE(max(sort_order),0)+1 FROM subjects WHERE school_id=%s)) RETURNING *""",
            (g.school["id"], name, s(b.get("code"), 12).upper(), level, to_bool(b.get("is_core")),
             to_bool(b.get("is_subsidiary")), s(b.get("teacher"), 40), g.school["id"]),
        )
    except Exception as e:
        if getattr(e, "pgcode", None) == "23505":
            raise HttpError(409, "That subject already exists at this level.")
        raise
    return jsonify(subject=row)


@app.post("/api/subjects/load-defaults")
@school_required
def subjects_load_defaults():
    b = body()
    level = s(b.get("level"), 20)
    if level not in cat.LEVEL_KEYS:
        raise HttpError(400, "Choose a valid level.")
    only = [str(n) for n in b["names"]] if isinstance(b.get("names"), list) else None
    added = 0
    with db.tx() as t:
        order = int(t.one("SELECT COALESCE(max(sort_order),0) AS m FROM subjects WHERE school_id=%s", (g.school["id"],))["m"]) + 1
        for sub in cat.SUBJECTS[level]:
            if only is not None and sub["name"] not in only:
                continue
            added += t.execute(
                """INSERT INTO subjects (school_id,name,code,level,is_core,is_subsidiary,sort_order)
                   VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                (g.school["id"], sub["name"], sub["code"], level, sub["core"], sub["sub"], order),
            )
            order += 1
    return jsonify(added=added)


@app.put("/api/subjects/<int:sid>")
@school_required
def subjects_update(sid):
    b = body()
    cur = db.one("SELECT * FROM subjects WHERE id=%s AND school_id=%s", (sid, g.school["id"]))
    if not cur:
        raise HttpError(404, "Subject not found.")
    try:
        row = db.one(
            "UPDATE subjects SET name=%s, code=%s, is_core=%s, is_subsidiary=%s, teacher=%s WHERE id=%s AND school_id=%s RETURNING *",
            ((s(b["name"], 100) or cur["name"]) if b.get("name") is not None else cur["name"],
             s(b["code"], 12).upper() if b.get("code") is not None else cur["code"],
             to_bool(b["is_core"]) if b.get("is_core") is not None else cur["is_core"],
             to_bool(b["is_subsidiary"]) if b.get("is_subsidiary") is not None else cur["is_subsidiary"],
             s(b["teacher"], 40) if b.get("teacher") is not None else cur["teacher"], sid, g.school["id"]),
        )
    except Exception as e:
        if getattr(e, "pgcode", None) == "23505":
            raise HttpError(409, "That subject already exists at this level.")
        raise
    return jsonify(subject=row)


@app.delete("/api/subjects/<int:sid>")
@school_required
def subjects_delete(sid):
    db.execute("DELETE FROM subjects WHERE id=%s AND school_id=%s", (sid, g.school["id"]))
    return jsonify(ok=True)


# -------------------------------------------------------------- assessments
@app.get("/api/assessments")
@school_required
def assessments_list():
    return jsonify(assessments=db.query("SELECT * FROM assessments WHERE school_id=%s ORDER BY sort_order, id", (g.school["id"],)))


@app.post("/api/assessments")
@school_required
def assessments_create():
    b = body()
    name = s(b.get("name"), 60)
    if not name:
        raise HttpError(400, "Name is required.")
    out_of = num(b.get("out_of")) if num(b.get("out_of")) > 0 else 100
    try:
        row = db.one(
            """INSERT INTO assessments (school_id,name,short,out_of,weight,sort_order)
               VALUES (%s,%s,%s,%s,%s,(SELECT COALESCE(max(sort_order),0)+1 FROM assessments WHERE school_id=%s)) RETURNING *""",
            (g.school["id"], name, s(b.get("short"), 8).upper() or name[:4].upper(), out_of,
             max(0.0, num(b.get("weight"))), g.school["id"]),
        )
    except Exception as e:
        if getattr(e, "pgcode", None) == "23505":
            raise HttpError(409, "An assessment with that name already exists.")
        raise
    return jsonify(assessment=row)


@app.put("/api/assessments/<int:aid>")
@school_required
def assessments_update(aid):
    b = body()
    cur = db.one("SELECT * FROM assessments WHERE id=%s AND school_id=%s", (aid, g.school["id"]))
    if not cur:
        raise HttpError(404, "Assessment not found.")
    try:
        row = db.one(
            "UPDATE assessments SET name=%s, short=%s, out_of=%s, weight=%s, sort_order=%s WHERE id=%s AND school_id=%s RETURNING *",
            ((s(b["name"], 60) or cur["name"]) if b.get("name") is not None else cur["name"],
             s(b["short"], 8).upper() if b.get("short") is not None else cur["short"],
             num(b.get("out_of")) if num(b.get("out_of")) > 0 else cur["out_of"],
             max(0.0, num(b["weight"])) if b.get("weight") is not None else cur["weight"],
             int_or(b["sort_order"], cur["sort_order"]) if b.get("sort_order") is not None else cur["sort_order"],
             aid, g.school["id"]),
        )
    except Exception as e:
        if getattr(e, "pgcode", None) == "23505":
            raise HttpError(409, "An assessment with that name already exists.")
        raise
    return jsonify(assessment=row)


@app.delete("/api/assessments/<int:aid>")
@school_required
def assessments_delete(aid):
    db.execute("DELETE FROM assessments WHERE id=%s AND school_id=%s", (aid, g.school["id"]))
    return jsonify(ok=True)


# ----------------------------------------------------------------- students
def next_admission(t, school_id):
    yy = str(datetime.date.today().year)
    n = t.one("SELECT count(*)::int AS n FROM students WHERE school_id=%s", (school_id,))["n"] + 1
    for _ in range(5000):
        adm = f"{yy}/{n:04d}"
        if not t.one("SELECT 1 AS x FROM students WHERE school_id=%s AND admission_no=%s", (school_id, adm)):
            return adm
        n += 1
    raise HttpError(500, "Could not create an admission number.")


def check_class(school_id, class_id):
    if not class_id:
        return None
    if not db.one("SELECT id FROM classes WHERE id=%s AND school_id=%s", (class_id, school_id)):
        raise HttpError(400, "Selected class was not found.")
    return class_id


def student_fields(b):
    gender = str(b.get("gender") or "").upper()
    dob = b.get("dob")
    if hasattr(dob, "isoformat"):
        dob = dob.isoformat()
    return {
        "name": s(b.get("name"), 120),
        "gender": gender if gender in ("M", "F") else "",
        "dob": dob if dob and DATE_RE.match(str(dob)[:10]) and len(str(dob)) >= 10 else None,
        "guardian": s(b.get("guardian"), 100),
        "guardian_phone": s(b.get("guardian_phone"), 30),
        "address": s(b.get("address"), 150),
        "house": s(b.get("house"), 40),
    }


@app.get("/api/students")
@school_required
def students_list():
    params, where = [g.school["id"]], "s.school_id=%s"
    if request.args.get("class_id"):
        params.append(int_or(request.args["class_id"]))
        where += " AND s.class_id=%s"
    if request.args.get("q"):
        like = f"%{s(request.args['q'], 60)}%"
        params += [like, like]
        where += " AND (s.name ILIKE %s OR s.admission_no ILIKE %s)"
    rows = db.query(
        f"""SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id
            WHERE {where} ORDER BY c.sort_order NULLS LAST, c.name, s.name LIMIT 3000""",
        params,
    )
    return jsonify(students=rows)


@app.get("/api/students/next-admission")
@school_required
def students_next_admission():
    with db.tx() as t:
        return jsonify(admission_no=next_admission(t, g.school["id"]))


@app.post("/api/students")
@school_required
def students_create():
    b = body()
    f = student_fields(b)
    if len(f["name"]) < 2:
        raise HttpError(400, "Student name is required.")
    class_id = check_class(g.school["id"], int_or(b.get("class_id")))
    if not class_id:
        raise HttpError(400, "Please choose a class.")
    photo = clean_image(b.get("photo"), 300000)
    try:
        with db.tx() as t:
            adm = s(b.get("admission_no"), 40) or next_admission(t, g.school["id"])
            row = t.one(
                """INSERT INTO students (school_id,admission_no,name,gender,dob,class_id,photo,guardian,guardian_phone,address,house)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
                (g.school["id"], adm, f["name"], f["gender"], f["dob"], class_id, photo, f["guardian"],
                 f["guardian_phone"], f["address"], f["house"]),
            )
    except Exception as e:
        if getattr(e, "pgcode", None) == "23505":
            raise HttpError(409, "That admission number is already used by another student.")
        raise
    return jsonify(student=row)


@app.post("/api/students/bulk")
@school_required
def students_bulk():
    b = body()
    class_id = check_class(g.school["id"], int_or(b.get("class_id")))
    if not class_id:
        raise HttpError(400, "Please choose a class.")
    lst = b["students"][:500] if isinstance(b.get("students"), list) else []
    added, skipped = 0, []
    with db.tx() as t:
        for item in lst:
            if not isinstance(item, dict):
                continue
            name = s(item.get("name"), 120)
            if len(name) < 2:
                continue
            adm = s(item.get("admission_no"), 40) or next_admission(t, g.school["id"])
            gd = str(item.get("gender") or "").upper()
            gender = "F" if gd.startswith("F") else "M" if gd.startswith("M") else ""
            n = t.execute(
                "INSERT INTO students (school_id,admission_no,name,gender,class_id) VALUES (%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                (g.school["id"], adm, name, gender, class_id),
            )
            if n:
                added += 1
            else:
                skipped.append(f"{name} ({adm})")
    return jsonify(added=added, skipped=skipped)


@app.put("/api/students/<int:stid>")
@school_required
def students_update(stid):
    b = body()
    cur = db.one("SELECT * FROM students WHERE id=%s AND school_id=%s", (stid, g.school["id"]))
    if not cur:
        raise HttpError(404, "Student not found.")
    f = student_fields({**cur, **b})
    if len(f["name"]) < 2:
        raise HttpError(400, "Student name is required.")
    class_id = check_class(g.school["id"], int_or(b.get("class_id"))) if "class_id" in b else cur["class_id"]
    photo = clean_image(b.get("photo"), 300000) if "photo" in b else cur["photo"]
    adm = s(b.get("admission_no"), 40) or cur["admission_no"]
    try:
        row = db.one(
            """UPDATE students SET admission_no=%s,name=%s,gender=%s,dob=%s,class_id=%s,photo=%s,guardian=%s,
                 guardian_phone=%s,address=%s,house=%s WHERE id=%s AND school_id=%s RETURNING *""",
            (adm, f["name"], f["gender"], f["dob"], class_id, photo, f["guardian"], f["guardian_phone"], f["address"],
             f["house"], stid, g.school["id"]),
        )
    except Exception as e:
        if getattr(e, "pgcode", None) == "23505":
            raise HttpError(409, f"Admission number {adm} is already used by another student.")
        raise
    return jsonify(student=row)


@app.delete("/api/students/<int:stid>")
@school_required
def students_delete(stid):
    db.execute("DELETE FROM students WHERE id=%s AND school_id=%s", (stid, g.school["id"]))
    return jsonify(ok=True)


# -------------------------------------------------------------------- marks
def term_year(src):
    term, year = int_or(src.get("term")), int_or(src.get("year"))
    if term < 1 or term > 3 or year < 2000 or year > 2100:
        raise HttpError(400, "Choose a valid term and year.")
    return term, year


UPSERT_MARK = """INSERT INTO marks (school_id,student_id,subject_id,assessment_id,term,year,score,out_of)
                 VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
                 ON CONFLICT (student_id,subject_id,assessment_id,term,year)
                 DO UPDATE SET score=EXCLUDED.score, out_of=EXCLUDED.out_of, updated_at=now()"""
DELETE_MARK = "DELETE FROM marks WHERE student_id=%s AND subject_id=%s AND assessment_id=%s AND term=%s AND year=%s"


def blank(v):
    return v is None or v == ""


@app.get("/api/marks")
@school_required
def marks_get():
    term, year = term_year(request.args)
    class_id = int_or(request.args.get("class_id"))
    subject_id = int_or(request.args.get("subject_id"))
    assessment_id = int_or(request.args.get("assessment_id"))
    check_class(g.school["id"], class_id)
    students = db.query("SELECT id, name, admission_no, gender FROM students WHERE school_id=%s AND class_id=%s ORDER BY name",
                        (g.school["id"], class_id))
    marks = db.query(
        """SELECT student_id, score, out_of FROM marks
           WHERE school_id=%s AND subject_id=%s AND assessment_id=%s AND term=%s AND year=%s
             AND student_id IN (SELECT id FROM students WHERE class_id=%s)""",
        (g.school["id"], subject_id, assessment_id, term, year, class_id),
    )
    return jsonify(students=students, marks=marks)


@app.post("/api/marks/bulk")
@school_required
def marks_bulk():
    b = body()
    term, year = term_year(b)
    subject_id, assessment_id = int_or(b.get("subject_id")), int_or(b.get("assessment_id"))
    out_of = num(b.get("out_of")) if num(b.get("out_of")) > 0 else 100.0
    sid = g.school["id"]
    if not db.one("SELECT id FROM subjects WHERE id=%s AND school_id=%s", (subject_id, sid)) or \
       not db.one("SELECT id FROM assessments WHERE id=%s AND school_id=%s", (assessment_id, sid)):
        raise HttpError(400, "Choose a subject and an assessment.")
    entries = [e for e in (b.get("entries") if isinstance(b.get("entries"), list) else [])[:1000] if isinstance(e, dict)]
    ids = [int_or(e.get("student_id")) for e in entries]
    own = {r["id"] for r in db.query("SELECT id FROM students WHERE school_id=%s AND id = ANY(%s::int[])", (sid, ids))}
    saved = cleared = 0
    with db.tx() as t:
        for e in entries:
            stu = int_or(e.get("student_id"))
            if stu not in own:
                continue
            if blank(e.get("score")):
                cleared += t.execute(DELETE_MARK, (stu, subject_id, assessment_id, term, year))
                continue
            score = num(e.get("score"), None) if isinstance(e.get("score"), (int, float, str)) else None
            if score is None or score < 0 or score > out_of:
                raise HttpError(400, f"Marks must be between 0 and {out_of:g}.")
            t.execute(UPSERT_MARK, (sid, stu, subject_id, assessment_id, term, year, score, out_of))
            saved += 1
    return jsonify(saved=saved, cleared=cleared)


@app.get("/api/marks/student")
@school_required
def marks_student_get():
    term, year = term_year(request.args)
    stu = int_or(request.args.get("student_id"))
    if not db.one("SELECT id FROM students WHERE id=%s AND school_id=%s", (stu, g.school["id"])):
        raise HttpError(404, "Student not found.")
    rows = db.query("SELECT subject_id, assessment_id, score, out_of FROM marks WHERE student_id=%s AND term=%s AND year=%s",
                    (stu, term, year))
    return jsonify(marks=rows)


@app.post("/api/marks/student")
@school_required
def marks_student_post():
    b = body()
    term, year = term_year(b)
    stu = int_or(b.get("student_id"))
    sid = g.school["id"]
    if not db.one("SELECT id FROM students WHERE id=%s AND school_id=%s", (stu, sid)):
        raise HttpError(404, "Student not found.")
    subs = {r["id"] for r in db.query("SELECT id FROM subjects WHERE school_id=%s", (sid,))}
    asss = {r["id"] for r in db.query("SELECT id FROM assessments WHERE school_id=%s", (sid,))}
    entries = [e for e in (b.get("entries") if isinstance(b.get("entries"), list) else [])[:1000] if isinstance(e, dict)]
    saved = 0
    with db.tx() as t:
        for e in entries:
            subj, ass = int_or(e.get("subject_id")), int_or(e.get("assessment_id"))
            if subj not in subs or ass not in asss:
                continue
            out_of = num(e.get("out_of")) if num(e.get("out_of")) > 0 else 100.0
            if blank(e.get("score")):
                t.execute(DELETE_MARK, (stu, subj, ass, term, year))
                continue
            score = num(e.get("score"), None) if isinstance(e.get("score"), (int, float, str)) else None
            if score is None or score < 0 or score > out_of:
                raise HttpError(400, f"Marks must be between 0 and {out_of:g}.")
            t.execute(UPSERT_MARK, (sid, stu, subj, ass, term, year, score, out_of))
            saved += 1
    return jsonify(saved=saved)


# ------------------------------------------------------------ report cards
def _f(rows, *keys):
    out = []
    for r in rows:
        r = dict(r)
        for k in keys:
            if r.get(k) is not None:
                r[k] = float(r[k])
        out.append(r)
    return out


@app.get("/api/report")
@school_required
def api_report():
    term, year = term_year(request.args)
    class_id = int_or(request.args.get("class_id"))
    sid = g.school["id"]
    cls = db.one("SELECT * FROM classes WHERE id=%s AND school_id=%s", (class_id, sid))
    if not cls:
        raise HttpError(404, "Class not found.")
    settings = default_settings()
    settings.update(g.school["settings"] or {})
    scheme = grading.get_scheme(cls["scheme"], settings.get("grading"))

    students = db.query("SELECT id,name,admission_no,gender,dob,photo,house,guardian FROM students WHERE school_id=%s AND class_id=%s ORDER BY name",
                        (sid, class_id))
    subjects = db.query("SELECT * FROM subjects WHERE school_id=%s AND level=%s ORDER BY sort_order, name", (sid, cls["level"]))
    assessments = _f(db.query("SELECT * FROM assessments WHERE school_id=%s ORDER BY sort_order, id", (sid,)), "out_of", "weight")
    marks = _f(db.query(
        """SELECT m.student_id, m.subject_id, m.assessment_id, m.score, m.out_of FROM marks m
           JOIN students s ON s.id=m.student_id WHERE m.school_id=%s AND s.class_id=%s AND m.term=%s AND m.year=%s""",
        (sid, class_id, term, year)), "score", "out_of")
    metas = {r["student_id"]: r["data"] or {} for r in db.query(
        "SELECT student_id, data FROM report_meta WHERE school_id=%s AND term=%s AND year=%s", (sid, term, year))}

    lower_primary = cls["code"] in ("P1", "P2", "P3")
    report = build_class_report(students, subjects, assessments, marks, scheme, settings["style"], division=not lower_primary)
    res_map = {r["student_id"]: r for r in report["results"]}
    items = [{"student": st, "result": res_map[st["id"]], "meta": metas.get(st["id"], {}),
              "auto": grading.auto_comments(res_map[st["id"]]["average"], st["name"])} for st in students]
    scheme_out = dict(scheme, ranges=grading.band_ranges(scheme))
    return jsonify(
        school=public_school(g.school), **{"class": cls},
        term=term, year=year, scheme=scheme_out,
        hasDivision=bool(scheme.get("divisions")) and not lower_primary,
        assessments=assessments, assessments_used=[a["id"] for a in report["assessments_used"]],
        class_average=report["class_average"], ranked_count=report["ranked_count"],
        subject_stats=report["subject_stats"], items=items,
    )


@app.put("/api/report-meta")
@school_required
def report_meta():
    b = body()
    term, year = term_year(b)
    stu = int_or(b.get("student_id"))
    if not db.one("SELECT id FROM students WHERE id=%s AND school_id=%s", (stu, g.school["id"])):
        raise HttpError(404, "Student not found.")
    allowed = ["class_teacher_comment", "head_comment", "class_teacher_name", "term_end", "next_term", "fees_balance",
               "next_term_fees", "requirements", "conduct", "attendance"]
    src = b.get("data") if isinstance(b.get("data"), dict) else {}
    data = {k: s(src[k], 500) for k in allowed if src.get(k) is not None}
    db.execute(
        """INSERT INTO report_meta (school_id,student_id,term,year,data) VALUES (%s,%s,%s,%s,%s)
           ON CONFLICT (student_id,term,year) DO UPDATE SET data=EXCLUDED.data, updated_at=now()""",
        (g.school["id"], stu, term, year, json.dumps(data)),
    )
    return jsonify(ok=True)


# ------------------------------------------------------------ subscriptions
def payment_view(p):
    return {k: p.get(k) for k in ("id", "amount", "currency", "method", "network", "phone", "reference", "status", "note",
                                  "days", "created_at", "reviewed_at")}


def activate_payment(t, payment_id, reviewer):
    """Approve a pending payment and add its days to the school. Safe to call twice."""
    p = t.one("SELECT * FROM payments WHERE id=%s FOR UPDATE", (payment_id,))
    if not p or p["status"] != "pending":
        return False
    sch = t.one("SELECT paid_until FROM schools WHERE id=%s FOR UPDATE", (p["school_id"],))
    t.execute("UPDATE schools SET paid_until=%s WHERE id=%s", (billing.extend_paid(sch["paid_until"], p["days"]), p["school_id"]))
    t.execute("UPDATE payments SET status='approved', reviewed_at=now(), reviewed_by=%s WHERE id=%s", (reviewer, payment_id))
    return True


@app.get("/api/subscription")
@school_open
def sub_get():
    rows = db.query("SELECT * FROM payments WHERE school_id=%s ORDER BY created_at DESC LIMIT 30", (g.school["id"],))
    return jsonify(subscription=sub_info(g.school), pricing=billing.public_pricing(billing_cfg()),
                   payments=[payment_view(p) for p in rows])


@app.post("/api/subscription/manual")
@school_open
def sub_manual():
    b = body()
    cfg = billing_cfg()
    network = s(b.get("network"), 40) or "Mobile Money"
    phone = re.sub(r"[^0-9+]", "", s(b.get("phone"), 30))
    ref = s(b.get("reference"), 40)
    if len(phone) < 9:
        raise HttpError(400, "Enter the phone number you paid from.")
    if not billing.REF_RE.match(ref):
        raise HttpError(400, "Enter the Transaction ID from the payment SMS (6 to 40 letters or numbers).")
    pending = db.one("SELECT count(*)::int AS c FROM payments WHERE school_id=%s AND status='pending'", (g.school["id"],))["c"]
    if pending >= 3:
        raise HttpError(429, "You already have payments waiting for approval. Please wait for them to be confirmed.")
    try:
        row = db.one(
            """INSERT INTO payments (school_id, amount, currency, method, network, phone, reference, days)
               VALUES (%s,%s,%s,'manual',%s,%s,%s,%s) RETURNING *""",
            (g.school["id"], cfg["price"], cfg["currency"], network, phone, ref, cfg["duration_days"]))
    except Exception as e:
        if "uq_payments_ref" in str(e):
            raise HttpError(409, "That Transaction ID has already been submitted.")
        raise
    return jsonify(payment=payment_view(row))


@app.post("/api/subscription/gateway/start")
@school_open
def sub_gateway_start():
    if not billing.gateway_enabled():
        raise HttpError(400, "Online payment is not available yet. Please pay by Mobile Money.")
    import secrets
    cfg = billing_cfg()
    tx_ref = f"BUS-{g.school['id']}-{secrets.token_hex(6)}"
    row = db.one(
        """INSERT INTO payments (school_id, amount, currency, method, tx_ref, days)
           VALUES (%s,%s,%s,'gateway',%s,%s) RETURNING *""",
        (g.school["id"], cfg["price"], cfg["currency"], tx_ref, cfg["duration_days"]))
    base = os.environ.get("APP_URL", "").strip().rstrip("/") or request.host_url.rstrip("/")
    try:
        link = billing.create_payment_link(tx_ref, cfg["price"], cfg["currency"], g.school["email"] or "school@example.com",
                                           g.school["phone"], g.school["name"], base + "/pay-return")
    except RuntimeError as e:
        db.execute("UPDATE payments SET status='rejected', note=%s WHERE id=%s", (str(e)[:200], row["id"]))
        raise HttpError(502, str(e))
    return jsonify(link=link, tx_ref=tx_ref)


def _settle_gateway(tx_ref, transaction_id, school_id=None):
    p = db.one("SELECT * FROM payments WHERE tx_ref=%s AND method='gateway'", (tx_ref,))
    if not p or (school_id and p["school_id"] != school_id):
        return "unknown"
    if p["status"] == "approved":
        return "approved"
    try:
        data = billing.verify_transaction(transaction_id)
    except (TypeError, ValueError):
        return "failed"
    if not billing.tx_is_good(data, tx_ref, p["amount"], p["currency"]):
        return "failed"
    with db.tx() as t:
        t.execute("UPDATE payments SET reference=%s WHERE id=%s AND reference=''", (str(data.get("flw_ref") or data.get("id"))[:40], p["id"]))
        activate_payment(t, p["id"], "gateway")
    return "approved"


@app.post("/api/subscription/gateway/verify")
@school_open
def sub_gateway_verify():
    b = body()
    if b.get("status") not in ("successful", "completed"):
        return jsonify(result="failed")
    return jsonify(result=_settle_gateway(s(b.get("tx_ref"), 80), b.get("transaction_id"), g.school["id"]))


@app.post("/api/webhooks/flutterwave")
def webhook_flutterwave():
    want = os.environ.get("FLW_WEBHOOK_HASH", "").strip()
    if not want or request.headers.get("verif-hash", "") != want:
        return jsonify(ok=False), 401
    d = (body().get("data") or {})
    if d.get("tx_ref") and d.get("id"):
        _settle_gateway(s(d["tx_ref"], 80), d["id"])
    return jsonify(ok=True)


# ---------------------------------------------------------------- admin API
@app.get("/api/admin/stats")
@admin_required
def admin_stats():
    totals = db.one(
        """SELECT
             (SELECT count(*)::int FROM schools) AS schools,
             (SELECT count(*)::int FROM schools WHERE blocked) AS blocked,
             (SELECT count(*)::int FROM students) AS students,
             (SELECT count(*)::int FROM marks) AS marks,
             (SELECT count(*)::int FROM schools WHERE created_at > now() - interval '7 days') AS new7,
             (SELECT count(*)::int FROM login_attempts WHERE success AND kind='school' AND created_at > now() - interval '24 hours') AS logins24,
             (SELECT count(*)::int FROM login_attempts WHERE NOT success AND created_at > now() - interval '24 hours') AS fails24,
             (SELECT count(*)::int FROM blocked_ips) AS blocked_ips,
             (SELECT count(*)::int FROM payments WHERE status='pending') AS pending_payments,
             (SELECT COALESCE(sum(amount),0)::bigint FROM payments WHERE status='approved') AS revenue,
             (SELECT count(*)::int FROM schools WHERE paid_until > now()) AS subscribers,
             (SELECT count(*)::int FROM schools WHERE paid_until > now() AND paid_until < now() + interval '30 days') AS expiring""")
    recent = db.query("SELECT id, code, name, district, created_at, blocked FROM schools ORDER BY created_at DESC LIMIT 8")
    fails = db.query("SELECT id, kind, identifier, ip, created_at FROM login_attempts WHERE NOT success ORDER BY created_at DESC LIMIT 8")
    top_ips = db.query("""SELECT ip, count(*)::int AS fails FROM login_attempts
                          WHERE NOT success AND created_at > now() - interval '24 hours' GROUP BY ip ORDER BY fails DESC LIMIT 5""")
    return jsonify(totals=totals, recent=recent, fails=fails, topIps=top_ips)


@app.get("/api/admin/schools")
@admin_required
def admin_schools():
    params, where = [], ""
    if request.args.get("q"):
        like = f"%{s(request.args['q'], 60)}%"
        params = [like] * 5
        where = "WHERE s.name ILIKE %s OR s.code ILIKE %s OR s.email ILIKE %s OR s.district ILIKE %s OR s.phone ILIKE %s"
    rows = db.query(
        f"""SELECT s.id,s.code,s.name,s.motto,s.email,s.phone,s.phone2,s.address,s.district,s.po_box,s.website,s.headteacher,
                   s.paid_until,s.trial_until,s.levels,s.blocked,s.block_reason,s.login_count,s.last_login,s.last_ip,s.reg_ip,s.created_at,
              (SELECT count(*)::int FROM students WHERE school_id=s.id) AS students,
              (SELECT count(*)::int FROM classes WHERE school_id=s.id) AS classes,
              (SELECT count(*)::int FROM subjects WHERE school_id=s.id) AS subjects,
              (SELECT count(*)::int FROM marks WHERE school_id=s.id) AS marks,
              (SELECT count(*)::int FROM login_attempts a WHERE a.identifier=s.code AND NOT a.success) AS failed_attempts
            FROM schools s {where} ORDER BY s.created_at DESC LIMIT 1000""",
        params,
    )
    return jsonify(schools=rows)


@app.get("/api/admin/schools/<int:sid>")
@admin_required
def admin_school(sid):
    row = db.one("SELECT * FROM schools WHERE id=%s", (sid,))
    if not row:
        raise HttpError(404, "School not found.")
    counts = db.one(
        """SELECT (SELECT count(*)::int FROM students WHERE school_id=%s) AS students,
                  (SELECT count(*)::int FROM classes WHERE school_id=%s) AS classes,
                  (SELECT count(*)::int FROM subjects WHERE school_id=%s) AS subjects,
                  (SELECT count(*)::int FROM marks WHERE school_id=%s) AS marks""", (sid, sid, sid, sid))
    attempts = db.query("SELECT * FROM login_attempts WHERE school_id=%s OR identifier=%s ORDER BY created_at DESC LIMIT 15", (sid, row["code"]))
    per_class = db.query(
        """SELECT c.name, (SELECT count(*)::int FROM students s WHERE s.class_id=c.id) AS students
           FROM classes c WHERE c.school_id=%s ORDER BY c.sort_order""", (sid,))
    school = public_school(row)
    school.update(blocked=row["blocked"], block_reason=row["block_reason"], login_count=row["login_count"],
                  last_login=row["last_login"], last_ip=row["last_ip"], reg_ip=row["reg_ip"])
    pays = db.query("SELECT * FROM payments WHERE school_id=%s ORDER BY created_at DESC LIMIT 20", (sid,))
    return jsonify(school=school, counts=counts, attempts=attempts, perClass=per_class, payments=pays)


@app.post("/api/admin/schools/<int:sid>/block")
@admin_required
def admin_block_school(sid):
    b = body()
    blocked = to_bool(b.get("blocked"))
    reason = (s(b.get("reason"), 200) or "Blocked by administrator") if blocked else ""
    if not db.execute("UPDATE schools SET blocked=%s, block_reason=%s WHERE id=%s", (blocked, reason, sid)):
        raise HttpError(404, "School not found.")
    return jsonify(ok=True)


@app.post("/api/admin/schools/<int:sid>/reset-code")
@admin_required
def admin_reset_code(sid):
    with db.tx() as t:
        code = unique_code(t)
        if not t.execute("UPDATE schools SET code=%s WHERE id=%s", (code, sid)):
            raise HttpError(404, "School not found.")
    return jsonify(code=code)


@app.delete("/api/admin/schools/<int:sid>")
@admin_required
def admin_delete_school(sid):
    db.execute("DELETE FROM schools WHERE id=%s", (sid,))
    return jsonify(ok=True)


@app.get("/api/admin/payments")
@admin_required
def admin_payments():
    only = "WHERE p.status='pending'" if request.args.get("filter") == "pending" else ""
    rows = db.query(
        f"""SELECT p.*, s.name AS school_name, s.code AS school_code, s.phone AS school_phone
            FROM payments p JOIN schools s ON s.id=p.school_id {only}
            ORDER BY (p.status='pending') DESC, p.created_at DESC LIMIT 300""")
    return jsonify(payments=rows)


@app.post("/api/admin/payments/<int:pid>/approve")
@admin_required
def admin_pay_approve(pid):
    with db.tx() as t:
        ok = activate_payment(t, pid, g.admin.get("u", "admin"))
    if not ok:
        raise HttpError(409, "This payment was already reviewed.")
    return jsonify(ok=True)


@app.post("/api/admin/payments/<int:pid>/reject")
@admin_required
def admin_pay_reject(pid):
    n = db.execute("UPDATE payments SET status='rejected', note=%s, reviewed_at=now(), reviewed_by=%s WHERE id=%s AND status='pending'",
                   (s(body().get("note"), 200), g.admin.get("u", "admin"), pid))
    return jsonify(ok=True)


@app.post("/api/admin/schools/<int:sid>/subscription")
@admin_required
def admin_school_sub(sid):
    b = body()
    row = db.one("SELECT paid_until FROM schools WHERE id=%s", (sid,))
    if not row:
        raise HttpError(404, "School not found.")
    if b.get("action") == "revoke":
        db.execute("UPDATE schools SET paid_until=NULL, trial_until=NULL WHERE id=%s", (sid,))
    else:
        days = max(1, min(36500, int_or(b.get("days"), billing_cfg()["duration_days"])))
        cfg = billing_cfg()
        db.execute("UPDATE schools SET paid_until=%s WHERE id=%s", (billing.extend_paid(row["paid_until"], days), sid))
        db.execute("""INSERT INTO payments (school_id, amount, currency, method, status, note, days, reviewed_at, reviewed_by)
                      VALUES (%s,0,%s,'admin','approved',%s,%s,now(),%s)""",
                   (sid, cfg["currency"], s(b.get("note"), 200) or "Granted by administrator", days, g.admin.get("u", "admin")))
    return jsonify(ok=True)


@app.get("/api/admin/settings")
@admin_required
def admin_settings_get():
    return jsonify(settings=billing_cfg(), gateway=billing.gateway_enabled())


@app.put("/api/admin/settings")
@admin_required
def admin_settings_put():
    try:
        cfg = billing.clean_settings(body(), billing_cfg())
    except ValueError as e:
        raise HttpError(400, str(e))
    db.execute("""INSERT INTO app_settings (key, value) VALUES ('billing', %s)
                  ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value""", (json.dumps(cfg),))
    return jsonify(settings=cfg)


@app.get("/api/admin/attempts")
@admin_required
def admin_attempts():
    f = request.args.get("filter")
    only = "WHERE a.success=false" if f == "failed" else "WHERE a.success=true" if f == "success" else ""
    rows = db.query(
        f"""SELECT a.id,a.kind,a.identifier,a.ip,a.success,a.created_at,a.user_agent, s.name AS school_name,
              EXISTS(SELECT 1 FROM blocked_ips b WHERE b.ip=a.ip) AS ip_blocked
            FROM login_attempts a LEFT JOIN schools s ON s.id=a.school_id
            {only} ORDER BY a.created_at DESC LIMIT 300""")
    return jsonify(attempts=rows)


@app.get("/api/admin/blocked-ips")
@admin_required
def admin_blocked_ips():
    return jsonify(ips=db.query("SELECT * FROM blocked_ips ORDER BY created_at DESC"))


@app.post("/api/admin/block-ip")
@admin_required
def admin_block_ip():
    b = body()
    ip = s(b.get("ip"), 60)
    if not ip:
        raise HttpError(400, "IP address is required.")
    db.execute("INSERT INTO blocked_ips (ip, reason) VALUES (%s,%s) ON CONFLICT (ip) DO UPDATE SET reason=EXCLUDED.reason",
               (ip, s(b.get("reason"), 200) or "Blocked by administrator"))
    return jsonify(ok=True)


@app.delete("/api/admin/block-ip/<path:ip>")
@admin_required
def admin_unblock_ip(ip):
    db.execute("DELETE FROM blocked_ips WHERE ip=%s", (ip,))
    # clear recent failures so the person is not instantly locked out again
    db.execute("DELETE FROM login_attempts WHERE ip=%s AND NOT success AND created_at > now() - interval '24 hours'", (ip,))
    return jsonify(ok=True)


@app.post("/api/admin/password")
@admin_required
def admin_password():
    b = body()
    cur_pw, new_pw = s(b.get("current"), 100), s(b.get("next"), 100)
    if len(new_pw) < 6:
        raise HttpError(400, "New password must be at least 6 characters.")
    row = db.one("SELECT * FROM admins WHERE id=%s", (g.admin["id"],))
    if not row or not auth.check_password(cur_pw, row["pass_hash"]):
        raise HttpError(401, "Current password is wrong.")
    db.execute("UPDATE admins SET pass_hash=%s, updated_at=now() WHERE id=%s", (auth.hash_password(new_pw), g.admin["id"]))
    return jsonify(ok=True)


# --------------------------------------------------------- static frontend
PUBLIC_DIR = os.path.join(BASE_DIR, "public")


@app.route("/api/<path:_>", methods=["GET", "POST", "PUT", "DELETE"])
def api_not_found(_):
    return jsonify(error="Not found"), 404


@app.get("/")
def index():
    return send_from_directory(PUBLIC_DIR, "index.html", max_age=0)


@app.get("/<path:path>")
def static_files(path):
    full = os.path.normpath(os.path.join(PUBLIC_DIR, path))
    if full.startswith(PUBLIC_DIR + os.sep) and os.path.isfile(full):
        return send_from_directory(PUBLIC_DIR, path, max_age=3600)
    return send_from_directory(PUBLIC_DIR, "index.html", max_age=0)


# --------------------------------------------------------------------- boot
def _boot():
    try:
        db.init()
    except Exception as e:  # keep the web process alive so /health shows the reason
        print(f"[boot] Database initialisation failed: {e}", flush=True)
        raise


_boot()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "3000"))
    print(f"BUSAGWA REPORT CARD GENERATOR {VERSION} running on port {port}", flush=True)
    app.run(host="0.0.0.0", port=port, debug=False)
