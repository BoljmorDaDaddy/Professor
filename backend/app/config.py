import os
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from pathlib import Path

from dotenv import dotenv_values

ENV_FILE = (Path.cwd() if os.getenv("PROFESSORAI_DESKTOP") else Path(__file__).resolve().parents[2]) / ".env"


def _api_key(values: Mapping[str, str | None]) -> str | None:
    return ((values.get("PROVIDER_API_KEY") or "").strip()
            or (values.get("NVIDIA_API_KEY") or "").strip() or None)


@dataclass(frozen=True)
class Settings:
    provider_name: str
    provider_base_url: str
    provider_api_key: str | None = field(repr=False)
    provider_model: str
    provider_timeout_seconds: int
    provider_max_tokens: int
    role_models: Mapping[str, str] = field(default_factory=dict)

    def for_role(self, role: str) -> "Settings":
        return replace(self, provider_model=self.role_models.get(role, self.provider_model))


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    if env is None:
        env = os.environ
        key = _api_key(env) or _api_key(dotenv_values(ENV_FILE, encoding="utf-8-sig", interpolate=False))
    else:
        key = _api_key(env)
    return Settings(
        provider_name=env.get("PROVIDER_NAME", "nvidia"),
        provider_base_url=env.get(
            "PROVIDER_BASE_URL", "https://integrate.api.nvidia.com/v1"
        ),
        provider_api_key=key,
        provider_model=env.get("PROVIDER_MODEL", "minimaxai/minimax-m3.1-flash"),
        provider_timeout_seconds=int(env.get("PROVIDER_TIMEOUT_SECONDS", "180")),
        provider_max_tokens=int(env.get("PROVIDER_MAX_TOKENS", "4096")),
    )
