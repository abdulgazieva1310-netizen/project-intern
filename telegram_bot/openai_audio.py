"""Whisper transcription over OpenAI's standard HTTPS API."""

from __future__ import annotations

import json
import os
import re
import secrets
import urllib.error
import urllib.request


class TranscriptionError(RuntimeError):
    pass


class OpenAITranscriber:
    endpoint = "https://api.openai.com/v1/audio/transcriptions"
    max_audio_bytes = 20 * 1024 * 1024

    def __init__(self, api_key: str | None = None, timeout_seconds: int = 120) -> None:
        self.api_key = api_key if api_key is not None else os.environ.get("OPENAI_API_KEY", "")
        self.timeout_seconds = timeout_seconds

    def transcribe(self, audio: bytes, filename: str = "voice.ogg", content_type: str = "audio/ogg") -> str:
        if not self.api_key:
            raise TranscriptionError("Voice transcription is not configured")
        if not audio or len(audio) > self.max_audio_bytes:
            raise TranscriptionError("Voice message must be between 1 byte and 20 MB")
        filename = re.sub(r"[^A-Za-z0-9._-]", "_", filename)[:100] or "voice.ogg"
        if content_type not in {"audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/webm"}:
            content_type = "application/octet-stream"
        boundary = "----InternRadar" + secrets.token_hex(16)
        parts = [
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\nwhisper-1\r\n".encode(),
            (
                f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\n"
                f"Content-Type: {content_type}\r\n\r\n"
            ).encode(),
            audio,
            f"\r\n--{boundary}--\r\n".encode(),
        ]
        request = urllib.request.Request(
            self.endpoint,
            data=b"".join(parts),
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                payload = json.loads(response.read())
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            # Never include the URL, request, or Authorization header in logs.
            raise TranscriptionError(f"Whisper request failed ({type(error).__name__})") from error
        text = payload.get("text", "")
        if not isinstance(text, str) or not text.strip():
            raise TranscriptionError("Whisper returned no transcript")
        return text.strip()
