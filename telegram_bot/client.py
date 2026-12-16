"""Small Telegram Bot API client with bounded downloads and secret-safe errors."""

from __future__ import annotations

from pathlib import PurePosixPath
from typing import Any
import json
import urllib.error
import urllib.parse
import urllib.request


class TelegramError(RuntimeError):
    pass


class TelegramClient:
    max_download_bytes = 20 * 1024 * 1024

    def __init__(self, token: str, timeout_seconds: int = 40) -> None:
        if not token or any(char.isspace() for char in token):
            raise ValueError("A valid Telegram bot token is required")
        self._token = token
        self.timeout_seconds = timeout_seconds

    def _api_url(self, method: str) -> str:
        return f"https://api.telegram.org/bot{self._token}/{method}"

    def call(self, method: str, payload: dict[str, Any] | None = None) -> Any:
        body = json.dumps(payload or {}).encode()
        request = urllib.request.Request(
            self._api_url(method), data=body, headers={"Content-Type": "application/json"}, method="POST"
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                result = json.loads(response.read())
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            raise TelegramError(f"Telegram API request failed ({type(error).__name__})") from error
        if not result.get("ok"):
            raise TelegramError(f"Telegram API rejected {method}")
        return result.get("result")

    def get_updates(self, offset: int, timeout: int = 30) -> list[dict[str, Any]]:
        return self.call("getUpdates", {"offset": offset, "timeout": timeout, "allowed_updates": ["message"]})

    def send_message(self, chat_id: int, text: str) -> None:
        self.call("sendMessage", {"chat_id": chat_id, "text": text, "disable_web_page_preview": True})

    def download_voice(self, file_id: str) -> tuple[bytes, str, str]:
        metadata = self.call("getFile", {"file_id": file_id})
        file_path = metadata.get("file_path", "")
        safe_path = PurePosixPath(file_path)
        if not file_path or safe_path.is_absolute() or ".." in safe_path.parts:
            raise TelegramError("Telegram returned an invalid voice file path")
        file_url = f"https://api.telegram.org/file/bot{self._token}/{urllib.parse.quote(file_path, safe='/')}"
        request = urllib.request.Request(file_url, method="GET")
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                content_type = response.headers.get_content_type()
                audio = response.read(self.max_download_bytes + 1)
        except (urllib.error.URLError, TimeoutError) as error:
            raise TelegramError(f"Telegram voice download failed ({type(error).__name__})") from error
        if len(audio) > self.max_download_bytes:
            raise TelegramError("Voice message exceeds the 20 MB limit")
        return audio, safe_path.name or "voice.ogg", content_type
