"""Local team password and session helpers. No provider keys reach the browser."""
from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models as m


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt$16384${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        method, n, salt_hex, expected = stored.split("$")
        if method != "scrypt" or int(n) != 16384:
            return False
        digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt_hex), n=2**14, r=8, p=1)
        return hmac.compare_digest(digest, bytes.fromhex(expected))
    except (ValueError, TypeError):
        return False


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db: Session, user_id: int) -> tuple[str, m.ApiSession]:
    token = secrets.token_urlsafe(32)
    session = m.ApiSession(token_hash=token_hash(token), user_id=user_id, expires_at=m.now() + timedelta(days=7))
    db.add(session)
    db.commit()
    return token, session


def session_user(db: Session, token: str) -> m.User | None:
    session = db.scalar(select(m.ApiSession).where(m.ApiSession.token_hash == token_hash(token)))
    if session is None:
        return None
    expires = session.expires_at
    if expires.tzinfo is None:  # SQLite stores timestamps without timezone information.
        expires = expires.replace(tzinfo=timezone.utc)
    return db.get(m.User, session.user_id) if expires > m.now() else None
