"""Offline tests for authorization, request deduplication, and voice intake."""

from __future__ import annotations

from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import unittest

from orchestrator.engine import Orchestrator
from .bot import BotConfigurationError, TelegramIntakeBot, allowed_users_from_env
from .openai_audio import OpenAITranscriber, TranscriptionError
from .state import BotStateStore


class FakeTelegram:
    def __init__(self) -> None:
        self.messages: list[tuple[int, str]] = []
        self.voice = (b"voice", "voice.ogg", "audio/ogg")

    def send_message(self, chat_id: int, text: str) -> None:
        self.messages.append((chat_id, text))

    def download_voice(self, file_id: str):
        return self.voice


class FakeTranscriber:
    def __init__(self, text: str = "Add a feature that tracks applications") -> None:
        self.text = text
        self.calls = 0

    def transcribe(self, audio: bytes, filename: str, content_type: str) -> str:
        self.calls += 1
        return self.text


def fake_runner(args, **kwargs):
    if args[1:3] == ["issue", "list"]:
        return subprocess.CompletedProcess(args, 0, "[]", "")
    if args[1:3] == ["issue", "create"]:
        return subprocess.CompletedProcess(args, 0, "https://github.com/example/repo/issues/42", "")
    if args[1:3] == ["issue", "comment"]:
        return subprocess.CompletedProcess(args, 0, "", "")
    raise AssertionError(f"unexpected GitHub command: {args}")


class TelegramBotTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.telegram = FakeTelegram()
        self.started: list[tuple[int, int]] = []
        self.bot = TelegramIntakeBot(
            Path(self.temporary.name),
            client=self.telegram,
            allowed_user_ids=frozenset({12345}),
            state=BotStateStore(Path(self.temporary.name) / "state.sqlite3"),
            transcriber=FakeTranscriber(),
            command_runner=fake_runner,
            worker_starter=lambda issue, chat: self.started.append((issue, chat)),
        )
        self.addCleanup(lambda: self.bot._pipeline_lock.release() if self.bot._pipeline_lock.locked() else None)

    @staticmethod
    def text_update(message_id: int, text: str, *, user_id: int = 12345, chat_id: int = 12345):
        return {"update_id": message_id, "message": {
            "message_id": message_id,
            "from": {"id": user_id},
            "chat": {"id": chat_id, "type": "private"},
            "text": text,
        }}

    def test_missing_allowlist_fails_closed(self) -> None:
        with self.assertRaises(BotConfigurationError):
            allowed_users_from_env("")
        self.assertEqual(allowed_users_from_env("123, 456"), frozenset({123, 456}))

    def test_unauthorized_user_cannot_create_issue_or_start_run(self) -> None:
        self.bot.handle_update(self.text_update(1, "Add an application tracker", user_id=9))
        self.assertEqual(self.started, [])
        self.assertIn("allowlisted", self.telegram.messages[-1][1])

    def test_secret_like_text_is_rejected_before_issue_creation(self) -> None:
        self.bot.handle_update(self.text_update(2, "Add a feature and use sk-abcdefghijklmnopqrstuvwxyz123456"))
        self.assertEqual(self.started, [])
        self.assertIn("credential", self.telegram.messages[-1][1])

    def test_text_creates_labeled_issue_and_starts_orchestrator(self) -> None:
        update = self.text_update(10, "Add an application tracker")
        self.bot.handle_update(update)
        self.assertEqual(self.started, [(42, 12345)])
        self.assertIn("issue #42", self.telegram.messages[-1][1])
        self.bot.handle_update(update)
        self.assertEqual(len(self.started), 1)
        self.assertIn("already accepted", self.telegram.messages[-1][1])

    def test_voice_message_is_transcribed_before_issue_creation(self) -> None:
        update = self.text_update(11, "")
        update["message"].pop("text")
        update["message"]["voice"] = {"file_id": "file-id"}
        self.bot.handle_update(update)
        self.assertEqual(self.bot.transcriber.calls, 1)
        self.assertEqual(self.started, [(42, 12345)])

    def test_followup_message_is_added_as_issue_clarification(self) -> None:
        self.bot.state.set_pending(12345, 42)
        self.bot.handle_update(self.text_update(12, "Only track applications submitted this month"))
        self.assertEqual(self.started, [(42, 12345)])
        self.assertEqual(self.bot.state.pending_issue(12345), 42)


class TranscriptionAndDeploymentTests(unittest.TestCase):
    def test_transcriber_requires_key_without_network_call(self) -> None:
        with self.assertRaises(TranscriptionError):
            OpenAITranscriber(api_key="").transcribe(b"audio")

    def test_only_dev_or_preview_https_url_is_reported(self) -> None:
        self.assertEqual(
            Orchestrator._dev_url_from_output("deployment: https://api.dev.internradar.kz/health/"),
            "https://api.dev.internradar.kz",
        )
        self.assertIsNone(Orchestrator._dev_url_from_output("deployment: https://internradar.kz"))
