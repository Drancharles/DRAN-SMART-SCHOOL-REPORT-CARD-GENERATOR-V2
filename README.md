# BUSAGWA REPORT CARD GENERATOR — V1.190

Ugandan school report cards from Nursery to A-Level.
Backend: **Python / Flask (`app.py`)** · Database: **PostgreSQL** · Frontend: plain HTML/CSS/JS (no build step).

Help line shown in the app: **DRAN CHARLES — 0740 736 550 / 0756 222 160**

## Deploy on Render (easiest: Blueprint)

1. Put this folder in a GitHub repository.
2. In Render: **New + → Blueprint** → choose the repo. `render.yaml` creates the web service **and** the PostgreSQL database and wires `DATABASE_URL` for you.
3. Open the site. The tables and the admin account are created automatically on first start.

### Or manually
1. **New + → PostgreSQL** → copy the *Internal Database URL*.
2. **New + → Web Service** → this repo. Runtime **Python 3**.
   - Build command: `pip install -r requirements.txt`
   - Start command: `gunicorn app:app --workers 2 --threads 4 --timeout 120 --bind 0.0.0.0:$PORT`
3. Environment variables:

| Variable | Value |
|---|---|
| `DATABASE_URL` | the PostgreSQL URL from step 1 |
| `SESSION_SECRET` | any long random text (keeps logins valid across restarts) |
| `ADMIN_USER` | `Busagwa` (default) |
| `ADMIN_PASS` | `112233` (default) |

## Admin
Open `/#/admin` (there is an "Administrator" link at the bottom of the home page).
Default login: **Busagwa / 112233** — change the password under *Admin → Account* after your first login.

Admin can: see all registered schools and their details · view login activity · block / unblock a school · block / unblock an IP address · issue a **new code** to a school that forgot theirs · delete a school.

Abuse protection: 8 wrong school codes (5 wrong admin passwords) from one IP pauses logins from it for 15 minutes; 60 failures in 24 hours blocks the IP automatically.

## For schools
Register → receive a code like `BUS-BDB082FF` (that is their login) → add classes/students → enter marks → open report cards → click any text to edit → Print, PDF or Image.

## Grading (Uganda)
| Level | Scale |
|---|---|
| Nursery | A–E descriptors |
| Primary | D1–F9; aggregate = best 4 core subjects (Eng, Maths, Sci, SST); Division I ≤12, II ≤23, III ≤29, IV ≤34, U ≤36 (not shown for P.1–P.3) |
| O-Level (new curriculum) | A–E competency levels |
| O-Level (traditional UCE) | D1–F9; aggregate = best 8; divisions I–IV |
| A-Level | A=6 B=5 C=4 D=3 E=2 O=1 F=0 (best 3 principals) + 1 point per subsidiary pass |

The mark ranges are the usual defaults. Each school can change them in **Settings → Grading scales**, and choose the scheme per class.

## Run locally
```
pip install -r requirements.txt
export DATABASE_URL=postgresql://user:pass@localhost:5432/busagwa PGSSL=disable SESSION_SECRET=anything
python app.py        # http://localhost:3000
python tests/test_grading.py
```

## Files
```
app.py            main Flask app + all API routes
db.py             PostgreSQL connection + schema (auto-created)
auth.py           tokens, password hashing, school codes
grading.py        Ugandan grading engine
reportcalc.py     totals, aggregates, divisions, points, positions
catalog.py        levels, classes and subjects of Uganda
public/           website (index.html, css/, js/)
render.yaml       Render blueprint (web + database)
```
