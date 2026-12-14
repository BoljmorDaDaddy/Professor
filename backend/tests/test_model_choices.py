from fastapi.testclient import TestClient

from backend.app import main
from backend.app.store import Store


def test_model_choices_persist_and_inherit(tmp_path, monkeypatch):
    path = tmp_path / "team.db"
    monkeypatch.setattr(main, "trace_store", lambda: Store(path))
    monkeypatch.setenv("PROVIDER_MODEL", "environment/model")
    client = TestClient(main.app)
    url = "/api/v1/team/models"
    assert client.post(url, json={"scope":"Team","model":"shared/model"}).is_success
    assert client.post(url, json={"scope":"Examiner","model":"grading/model"}).is_success
    active_run = main.effective_settings()
    for role in ("Dean","Professor","Visual Tutor","Lab Engineer"):
        assert active_run.for_role(role).provider_model == "shared/model"
    assert active_run.for_role("Examiner").provider_model == "grading/model"
    assert client.get("/api/v1/health").json()["provider"]["model"] == "shared/model"
    assert client.post(url, json={"scope":"Researcher","model":"unsupported"}).status_code == 422
    assert client.post(url, json={"scope":"Team","model":"bad model"}).status_code == 422
    for scope in ("Team","Examiner"):
        assert client.post(url, json={"scope":scope,"model":None}).is_success
    assert active_run.for_role("Examiner").provider_model == "grading/model"
    assert main.effective_settings().for_role("Examiner").provider_model == "environment/model"
