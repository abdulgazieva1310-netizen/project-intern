# Development environment notes

## Telegram phone-triggered orchestration (#54)

The repository implementation is in `telegram_bot/`. It supports allowlisted private text and voice requests, creates a `phone-triggered` GitHub issue, runs the orchestrator, and replies with the PR, dev URL, QA summary, token count, and cost when available.

### Live run evidence

- Status: **not run in this environment**. `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_USER_IDS`, `OPENAI_API_KEY`, `ORCHESTRATOR_DEV_DEPLOY_COMMAND`, and Claude Code authentication were not configured during implementation.
- Screenshot: pending a real authorized phone-triggered run; no screenshot is fabricated.
- Run log: pending a real run. Unit tests use mocked Telegram/GitHub/OpenAI interfaces and are not production or deployment evidence.
