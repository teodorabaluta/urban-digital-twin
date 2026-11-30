import json
import socket
import urllib.error
import urllib.request
from collections import deque
from typing import Any, Protocol

from . import config


class AssistantUnavailable(Exception):
    """The assistant cannot produce a response (no key, timeout or API error)."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


class LLMClient(Protocol):
    def call_tool(
        self,
        system: str,
        user: str,
        tool_schema: dict[str, Any],
        model: str,
        max_tokens: int,
    ) -> dict[str, Any]: ...


class GeminiLLM:
    """Forces structured output: the only allowed function call carries the report.

    `tool_schema` is {name, description, input_schema} with a JSON Schema limited to
    the subset Gemini accepts (type, properties, items, required, description, enum).
    """

    def __init__(self, timeout_s: int | None = None):
        self._timeout_s = timeout_s if timeout_s is not None else config.timeout_s()

    def call_tool(
        self,
        system: str,
        user: str,
        tool_schema: dict[str, Any],
        model: str,
        max_tokens: int,
    ) -> dict[str, Any]:
        key = config.api_key()
        if not key:
            raise AssistantUnavailable("missing_api_key")

        name = tool_schema["name"]
        payload = {
            "system_instruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "tools": [
                {
                    "function_declarations": [
                        {
                            "name": name,
                            "description": tool_schema.get("description", ""),
                            "parameters": tool_schema["input_schema"],
                        }
                    ]
                }
            ],
            "tool_config": {
                "function_calling_config": {"mode": "ANY", "allowed_function_names": [name]}
            },
            "generationConfig": {"maxOutputTokens": max_tokens, "temperature": 0.2},
        }
        request = urllib.request.Request(
            f"{config.base_url()}/models/{model}:generateContent",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json", "x-goog-api-key": key},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self._timeout_s) as response:
                data = json.load(response)
        except (socket.timeout, TimeoutError) as error:
            raise AssistantUnavailable("timeout") from error
        except urllib.error.URLError as error:
            if isinstance(error.reason, (socket.timeout, TimeoutError)):
                raise AssistantUnavailable("timeout") from error
            raise AssistantUnavailable("api_error") from error
        except (OSError, ValueError) as error:
            raise AssistantUnavailable("api_error") from error

        for candidate in data.get("candidates") or []:
            for part in (candidate.get("content") or {}).get("parts") or []:
                call = part.get("functionCall")
                if call and call.get("name") == name:
                    return dict(call.get("args") or {})
        raise AssistantUnavailable("no_tool_output")


class FakeLLM:
    """Test double: returns queued responses and records every call."""

    def __init__(self, responses: list[dict[str, Any] | Exception] | None = None):
        self._responses: deque[dict[str, Any] | Exception] = deque(responses or [])
        self.calls: list[dict[str, Any]] = []

    def queue(self, response: dict[str, Any] | Exception) -> None:
        self._responses.append(response)

    def call_tool(
        self,
        system: str,
        user: str,
        tool_schema: dict[str, Any],
        model: str,
        max_tokens: int,
    ) -> dict[str, Any]:
        self.calls.append(
            {
                "system": system,
                "user": user,
                "tool": tool_schema["name"],
                "model": model,
                "max_tokens": max_tokens,
            }
        )
        if not self._responses:
            raise AssistantUnavailable("no_queued_response")
        response = self._responses.popleft()
        if isinstance(response, Exception):
            raise response
        return response


def is_available() -> bool:
    return bool(config.api_key())
