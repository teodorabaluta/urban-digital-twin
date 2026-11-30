import os

DEFAULT_MODEL = "gemini-3.5-flash-lite"
DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, "") or default)
    except ValueError:
        return default


def api_key() -> str:
    return os.environ.get("GEMINI_API_KEY", "").strip()


def base_url() -> str:
    return (os.environ.get("ASSISTANT_BASE_URL", "").strip() or DEFAULT_BASE_URL).rstrip("/")


def model_name() -> str:
    return os.environ.get("ASSISTANT_MODEL", "").strip() or DEFAULT_MODEL


def timeout_s() -> int:
    return _int_env("ASSISTANT_TIMEOUT_S", 20)


def max_tokens() -> int:
    return _int_env("ASSISTANT_MAX_TOKENS", 800)


def cache_size() -> int:
    return _int_env("ASSISTANT_CACHE_SIZE", 64)
