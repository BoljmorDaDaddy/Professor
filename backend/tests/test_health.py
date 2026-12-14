from fastapi.testclient import TestClient

from backend.app import config
from backend.app.main import app

client = TestClient(app)


def test_health_reports_nvidia_configuration_without_exposing_key(monkeypatch, tmp_path):
    from backend.app import main
    monkeypatch.setattr(main, "trace_store", lambda: main.TraceStore(tmp_path / "health.db"))
    monkeypatch.delenv("PROVIDER_MODEL", raising=False)
    monkeypatch.delenv("PROVIDER_API_KEY", raising=False)
    monkeypatch.setenv("NVIDIA_API_KEY", "test-secret")

    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json()["provider"] == {
        "name": "nvidia",
        "model": "minimaxai/minimax-m3.1-flash",
        "configured": True,
    }
    assert "test-secret" not in response.text


def test_health_reports_missing_provider_key(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "ENV_FILE", tmp_path / "missing.env")
    monkeypatch.delenv("PROVIDER_API_KEY", raising=False)
    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)

    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json()["provider"]["configured"] is False


def test_local_key_fallback_and_precedence(monkeypatch, tmp_path):
    local = tmp_path / ".env"
    monkeypatch.setattr(config, "ENV_FILE", local)
    monkeypatch.setenv("PROVIDER_API_KEY", "  ")
    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)
    local.write_text('NVIDIA_API_KEY="local-test" # desktop\n', encoding="utf-8-sig")
    assert config.load_settings().provider_api_key == "local-test"
    assert config.load_settings({}).provider_api_key is None
    response = client.get("/api/v1/health")
    assert response.json()["provider"]["configured"] is True
    assert "local-test" not in response.text
    local.write_text("PROVIDER_API_KEY=file-test\n", encoding="utf-8")
    assert config.load_settings().provider_api_key == "file-test"
    monkeypatch.setenv("NVIDIA_API_KEY", "global-test")
    assert config.load_settings().provider_api_key == "global-test"
    monkeypatch.setenv("PROVIDER_API_KEY", "primary-test")
    assert config.load_settings().provider_api_key == "primary-test"
