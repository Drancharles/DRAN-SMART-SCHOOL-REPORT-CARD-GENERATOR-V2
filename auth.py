"""Signed tokens, password hashing and school codes (standard library only)."""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time

SECRET = os.environ.get("SESSION_SECRET")
if not SECRET:
    SECRET = secrets.token_hex(32)
    print("[auth] SESSION_SECRET not set - using a temporary secret (logins reset on every restart).", flush=True)
_SECRET = SECRET.encode()


def _b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _unb64(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def sign(payload, ttl_seconds):
    data = dict(payload, exp=int(time.time()) + ttl_seconds)
    body = _b64(json.dumps(data, separators=(",", ":")).encode())
    sig = _b64(hmac.new(_SECRET, body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def verify(token):
    if not token or not isinstance(token, str) or "." not in token:
        return None
    body, _, sig = token.partition(".")
    expected = _b64(hmac.new(_SECRET, body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        payload = json.loads(_unb64(body))
    except Exception:
        return None
    if not payload.get("exp") or payload["exp"] < time.time():
        return None
    return payload


def hash_password(pw):
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(str(pw).encode(), salt=salt, n=2**14, r=8, p=1, dklen=64)
    return f"scrypt${salt.hex()}${h.hex()}"


def check_password(pw, stored):
    try:
        algo, salt_hex, hash_hex = str(stored).split("$")
        if algo != "scrypt":
            return False
        h = hashlib.scrypt(str(pw).encode(), salt=bytes.fromhex(salt_hex), n=2**14, r=8, p=1, dklen=64)
        return hmac.compare_digest(h, bytes.fromhex(hash_hex))
    except Exception:
        return False


def new_school_code():
    """School code like BUS-BDB082FF"""
    return "BUS-" + secrets.token_hex(4).upper()


def normalize_code(value):
    """Accept 'bus-bdb082ff', 'BUSBDB082FF', ' BUS BDB082FF ' etc."""
    raw = re.sub(r"[^A-Z0-9]", "", str(value or "").upper())
    m = re.fullmatch(r"BUS([0-9A-F]{8})", raw)
    return f"BUS-{m.group(1)}" if m else None
