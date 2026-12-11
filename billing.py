"""Subscription logic for BUSAGWA REPORT CARD GENERATOR (pure functions + Flutterwave helpers)."""
import datetime
import json
import os
import re
import urllib.error
import urllib.request

UTC = datetime.timezone.utc

DEFAULTS = {
    "price": 100000,
    "currency": "UGX",
    "duration_days": 365,
    "trial_days": 7,
    "pay_numbers": [
        {"network": "Mobile Money (MTN / Airtel)", "number": "0740 736 550", "name": "DRAN CHARLES"},
        {"network": "Mobile Money (MTN / Airtel)", "number": "0756 222 160", "name": "DRAN CHARLES"},
    ],
    "instructions": "Send the amount by Mobile Money to one of the numbers above. Then type the phone number you paid from "
                    "and the Transaction ID from the confirmation SMS. Your subscription is activated after we confirm the payment.",
}

REF_RE = re.compile(r"^[A-Za-z0-9._-]{6,40}$")


def now():
    return datetime.datetime.now(UTC)


def _aware(d):
    if d is None:
        return None
    return d if d.tzinfo else d.replace(tzinfo=UTC)


def merge_settings(stored):
    out = dict(DEFAULTS)
    if isinstance(stored, dict):
        out.update({k: v for k, v in stored.items() if k in DEFAULTS})
    return out


def status_of(paid_until, trial_until, at=None):
    """Return {state: active|trial|expired, until, days_left}."""
    at = at or now()
    paid, trial = _aware(paid_until), _aware(trial_until)
    if paid and paid > at:
        return {"state": "active", "until": paid, "days_left": _days(paid, at)}
    if trial and trial > at and not paid:
        return {"state": "trial", "until": trial, "days_left": _days(trial, at)}
    return {"state": "expired", "until": paid or trial, "days_left": 0}


def _days(until, at):
    secs = (until - at).total_seconds()
    return max(0, int(-(-secs // 86400)))  # round up


def extend_paid(paid_until, days, at=None):
    """Renewing early adds on top of the current expiry; otherwise starts now."""
    at = at or now()
    paid = _aware(paid_until)
    base = paid if paid and paid > at else at
    return base + datetime.timedelta(days=int(days))


def public_pricing(cfg):
    return {
        "price": cfg["price"], "currency": cfg["currency"], "duration_days": cfg["duration_days"],
        "trial_days": cfg["trial_days"], "pay_numbers": cfg["pay_numbers"], "instructions": cfg["instructions"],
        "gateway": gateway_enabled(),
    }


def clean_settings(b, current):
    """Validate admin input; raises ValueError with a friendly message."""
    out = dict(current)
    if "price" in b:
        try:
            p = int(b["price"])
        except (TypeError, ValueError):
            raise ValueError("Price must be a number.")
        if not 1000 <= p <= 10_000_000:
            raise ValueError("Price must be between 1,000 and 10,000,000.")
        out["price"] = p
    if "trial_days" in b:
        try:
            t = int(b["trial_days"])
        except (TypeError, ValueError):
            raise ValueError("Trial days must be a number.")
        if not 0 <= t <= 90:
            raise ValueError("Trial days must be between 0 and 90.")
        out["trial_days"] = t
    if "pay_numbers" in b:
        nums = b["pay_numbers"]
        if not isinstance(nums, list) or len(nums) > 6:
            raise ValueError("Add up to 6 pay-to numbers.")
        clean = []
        for n in nums:
            if not isinstance(n, dict):
                continue
            num = str(n.get("number", "")).strip()[:30]
            if not num:
                continue
            clean.append({"network": str(n.get("network", "Mobile Money"))[:40].strip() or "Mobile Money",
                          "number": num, "name": str(n.get("name", ""))[:60].strip()})
        out["pay_numbers"] = clean
    if "instructions" in b:
        out["instructions"] = str(b["instructions"])[:600].strip()
    return out


# ------------------------------------------------------------ Flutterwave
def gateway_enabled():
    return bool(os.environ.get("FLW_SECRET_KEY", "").strip())


def _flw(method, path, payload=None):
    key = os.environ.get("FLW_SECRET_KEY", "").strip()
    req = urllib.request.Request(
        "https://api.flutterwave.com/v3" + path,
        data=json.dumps(payload).encode() if payload is not None else None,
        method=method,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode())
        except Exception:
            return {"status": "error", "message": f"HTTP {e.code}"}
    except Exception as e:  # network trouble
        return {"status": "error", "message": str(e)}


def create_payment_link(tx_ref, amount, currency, email, phone, name, redirect_url):
    r = _flw("POST", "/payments", {
        "tx_ref": tx_ref, "amount": amount, "currency": currency, "redirect_url": redirect_url,
        "customer": {"email": email, "phonenumber": phone, "name": name},
        "customizations": {"title": "BUSAGWA Report Card Generator", "description": "1 year school subscription"},
    })
    link = (r.get("data") or {}).get("link")
    if r.get("status") != "success" or not link:
        raise RuntimeError(r.get("message") or "Could not start the payment.")
    return link


def verify_transaction(transaction_id):
    r = _flw("GET", f"/transactions/{int(transaction_id)}/verify")
    return r.get("data") if r.get("status") == "success" else None


def tx_is_good(data, expected_tx_ref, amount, currency):
    return bool(data) and data.get("status") == "successful" and data.get("tx_ref") == expected_tx_ref \
        and float(data.get("amount", 0)) >= float(amount) and data.get("currency") == currency
