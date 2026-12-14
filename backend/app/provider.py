from typing import Any, TypeVar

from langchain_openai import ChatOpenAI
from pydantic import BaseModel

from backend.app.config import Settings

T = TypeVar("T", bound=BaseModel)


class ObservedChatModel(ChatOpenAI):
    def _create_chat_result(self, response, generation_info=None):
        # The adapter's model_name can fall back to the requested model.
        reported = response.get("model") if isinstance(response, dict) else getattr(response, "model", None)
        return super()._create_chat_result(response, {**(generation_info or {}), "reported_model": reported})


class TokenUsage(dict):
    def __init__(self, metadata):
        super().__init__(metadata.get("token_usage") or {})
        self.reported_model = metadata.get("reported_model")


def call_identity(settings: Settings) -> dict[str, str]:
    return {"provider": settings.provider_name, "requested_model": settings.provider_model}


def chat_model(settings: Settings) -> ChatOpenAI:
    return ObservedChatModel(
        base_url=settings.provider_base_url,
        api_key=settings.provider_api_key,
        model=settings.provider_model,
        timeout=settings.provider_timeout_seconds,
        max_tokens=settings.provider_max_tokens,
        temperature=0,
        **({"reasoning_effort": "low"} if settings.provider_model == "minimaxai/minimax-m3.1-flash" else {}),
        max_retries=1,
    )


async def structured(
    model: ChatOpenAI, schema: type[T], messages: list[tuple[str, str]]
) -> tuple[T, dict[str, Any]]:
    result = await model.with_structured_output(schema, include_raw=True).ainvoke(
        messages
    )
    if result["parsed"] is None:
        raise ValueError(f"Structured output failed: {result['parsing_error']}")
    return result["parsed"], TokenUsage(result["raw"].response_metadata)
