import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_unauthenticated_blocked():
    res = client.get("/api/v1/dashboard/kpis")
    assert res.status_code == 401

def test_categories_requires_auth():
    res = client.get("/api/v1/categories")
    assert res.status_code == 401
