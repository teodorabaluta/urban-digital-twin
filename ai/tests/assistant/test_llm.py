import io
import json
import os
import socket
import unittest
import urllib.error
from unittest import mock

from fastapi.testclient import TestClient

from assistant.llm import AssistantUnavailable, FakeLLM, GeminiLLM, is_available
from main import app

SCHEMA = {
    "name": "report",
    "description": "x",
    "input_schema": {"type": "object", "properties": {"headline": {"type": "string"}}},
}
ENV = {"GEMINI_API_KEY": "test-key"}


class FakeHttpResponse(io.BytesIO):
    def __init__(self, body: dict):
        super().__init__(json.dumps(body).encode("utf-8"))

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return None


class GeminiTest(unittest.TestCase):
    def test_missing_key_is_unavailable(self):
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            self.assertFalse(is_available())
            with self.assertRaises(AssistantUnavailable) as raised:
                GeminiLLM().call_tool("s", "u", SCHEMA, "m", 10)
            self.assertEqual(raised.exception.reason, "missing_api_key")

    def test_returns_function_call_args_and_forces_the_tool(self):
        body = {
            "candidates": [
                {"content": {"parts": [{"functionCall": {"name": "report", "args": {"headline": "ok"}}}]}}
            ]
        }
        with mock.patch.dict(os.environ, ENV), mock.patch(
            "urllib.request.urlopen", return_value=FakeHttpResponse(body)
        ) as opened:
            result = GeminiLLM().call_tool("sys", "usr", SCHEMA, "gemini-x", 50)
        self.assertEqual(result, {"headline": "ok"})
        request = opened.call_args.args[0]
        self.assertIn("/models/gemini-x:generateContent", request.full_url)
        self.assertEqual(request.get_header("X-goog-api-key"), "test-key")
        sent = json.loads(request.data)
        self.assertEqual(sent["tool_config"]["function_calling_config"]["mode"], "ANY")
        self.assertEqual(sent["generationConfig"]["maxOutputTokens"], 50)

    def test_errors_map_to_typed_reasons(self):
        cases = [
            (urllib.error.URLError(socket.timeout()), "timeout"),
            (TimeoutError(), "timeout"),
            (urllib.error.HTTPError("u", 429, "limit", {}, None), "api_error"),
            (urllib.error.URLError("down"), "api_error"),
        ]
        for error, reason in cases:
            with mock.patch.dict(os.environ, ENV), mock.patch("urllib.request.urlopen", side_effect=error):
                with self.assertRaises(AssistantUnavailable) as raised:
                    GeminiLLM().call_tool("s", "u", SCHEMA, "m", 10)
            self.assertEqual(raised.exception.reason, reason)

    def test_response_without_function_call(self):
        body = {"candidates": [{"content": {"parts": [{"text": "hello"}]}}]}
        with mock.patch.dict(os.environ, ENV), mock.patch(
            "urllib.request.urlopen", return_value=FakeHttpResponse(body)
        ):
            with self.assertRaises(AssistantUnavailable) as raised:
                GeminiLLM().call_tool("s", "u", SCHEMA, "m", 10)
        self.assertEqual(raised.exception.reason, "no_tool_output")


class AssistantScaffoldingTest(unittest.TestCase):
    def test_status_endpoint_follows_key(self):
        client = TestClient(app)
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
            self.assertEqual(client.get("/assistant/status").json(), {"available": False})
        with mock.patch.dict(os.environ, ENV):
            self.assertEqual(client.get("/assistant/status").json(), {"available": True})

    def test_fake_llm_returns_queued_then_raises(self):
        fake = FakeLLM([{"headline": "a"}, AssistantUnavailable("timeout")])
        self.assertEqual(fake.call_tool("s", "u", SCHEMA, "m", 10), {"headline": "a"})
        with self.assertRaises(AssistantUnavailable):
            fake.call_tool("s", "u", SCHEMA, "m", 10)
        with self.assertRaises(AssistantUnavailable):
            fake.call_tool("s", "u", SCHEMA, "m", 10)
        self.assertEqual(len(fake.calls), 3)


if __name__ == "__main__":
    unittest.main()
