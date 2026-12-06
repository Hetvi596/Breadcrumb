"""Local team authentication and project membership checks."""
from dataclasses import replace

from fastapi.testclient import TestClient

from app import api, models as m
from app.auth import hash_password, verify_password
from app.config import settings
from app.db import SessionLocal
from app.main import app


def test_password_hash_and_team_auth(monkeypatch):
    assert verify_password("a-good-password", hash_password("a-good-password"))
    assert not verify_password("wrong", hash_password("a-good-password"))
    with TestClient(app) as client, SessionLocal() as db:
        admin = m.User(name="team-test-admin", api_token="team-test-admin-token")
        db.add(admin)
        db.flush()
        db.add(m.UserCredential(user_id=admin.id, password_hash=hash_password("team-test-password"), is_admin=True))
        db.commit()
        monkeypatch.setattr(api, "settings", replace(settings, team_mode=True))
        assert client.get("/api/v1/auth/me", headers={"Authorization": "Bearer dev-local-token"}).status_code == 401
        assert client.post("/api/v1/auth/login", json={"name": admin.name, "password": "wrong"}).status_code == 401
        login = client.post("/api/v1/auth/login", json={"name": admin.name, "password": "team-test-password"})
        assert login.status_code == 200
        header = {"Authorization": f"Bearer {login.json()['token']}"}
        assert client.get("/api/v1/auth/me", headers=header).json()["name"] == admin.name
        created = client.post("/api/v1/auth/users", headers=header, json={"name": "team-test-member", "password": "member-password-123"})
        assert created.status_code == 201
        repo = m.Repository(owner_id=admin.id, name="shared-test", source="zip", local_path=".", trusted=False)
        db.add(repo)
        db.commit()
        member = client.post(f"/api/v1/repos/{repo.id}/members", headers=header, json={"name": "team-test-member"})
        assert member.status_code == 201
        other = client.post("/api/v1/auth/login", json={"name": "team-test-member", "password": "member-password-123"})
        other_header = {"Authorization": f"Bearer {other.json()['token']}"}
        assert any(r["id"] == repo.id for r in client.get("/api/v1/repos", headers=other_header).json())
        assert client.delete(f"/api/v1/repos/{repo.id}", headers=other_header).status_code == 403
        assert client.post("/api/v1/auth/logout", headers=other_header).status_code == 200
        assert client.get("/api/v1/auth/me", headers=other_header).status_code == 401
        fresh = client.post("/api/v1/auth/login", json={"name": "team-test-member", "password": "member-password-123"})
        fresh_header = {"Authorization": f"Bearer {fresh.json()['token']}"}
        assert client.post("/api/v1/auth/password", headers=fresh_header,
                           json={"current_password": "member-password-123", "new_password": "a-new-member-password"}).status_code == 200
        assert client.get("/api/v1/auth/me", headers=fresh_header).status_code == 401
        assert client.post("/api/v1/auth/login", json={"name": "team-test-member", "password": "a-new-member-password"}).status_code == 200
