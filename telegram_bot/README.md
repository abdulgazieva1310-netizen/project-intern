# Telegram phone intake

The service accepts private text and voice messages from an explicit Telegram user allowlist, creates a labeled GitHub issue, and starts the issue orchestrator. It rejects common credential patterns before persisting request content. It uses only Python's standard library; no Telegram SDK or new project dependency is required.

## Configure secrets outside the repository

1. Create the bot with `@BotFather`; put its token in the server environment as `TELEGRAM_BOT_TOKEN`.
2. Set `TELEGRAM_ALLOWED_USER_IDS` to comma-separated numeric Telegram user IDs. The bot refuses to start without a non-empty allowlist and ignores group chats.
3. Set `GH_TOKEN` for GitHub CLI issue/PR access and the fixed dev deployment workflow. It needs repository access to create issues, comments, branches, and pull requests, plus Actions read/write permission to dispatch `terraform.yml` and inspect its run status.
4. Set `OPENAI_API_KEY` if voice requests should be transcribed. Voice audio is sent to OpenAI's audio transcription API; plain text requests do not require this key.
5. Dev deployment uses the repository's guarded `deploy-dev` action in `.github/workflows/terraform.yml`. After QA, the orchestrator dispatches it on `main` with the trusted base commit SHA, then waits for the run to succeed before replying with `https://dev.internradar.kz`. The workflow upgrades only Helm release `internradar-dev` in namespace `dev`; the bot does not need a cluster credential or a custom deploy command.
6. Set trusted service-side budget overrides as needed: `ORCHESTRATOR_MAX_TOKENS` defaults to `100000`, `ORCHESTRATOR_MAX_NODE_TOKENS` defaults to `150000`, and `ORCHESTRATOR_MAX_USD` defaults to `5`. Per-node token checks happen after a node finishes; they are not a hard per-invocation limit. Never accept these limits from a Telegram request.

Store secrets in the server's secret manager or a root-readable environment file outside the repository. Never put them in `.env`, GitHub issue text, run traces, screenshots, or commits. Do not send real credentials in Telegram feature requests.

## Run

```sh
uv run python -m telegram_bot
```

The bot uses Telegram long polling, so no inbound port or webhook is needed. It serializes orchestrator runs to one at a time, saves update offsets and duplicate-request keys in a local SQLite database (`TELEGRAM_STATE_DB`, default under `~/.local/state/internradar/`), and persists clarifications as GitHub issue comments before restarting intake. A private `/start` or `/help` message describes the supported request format.

The generated issue receives `phone-triggered` and `ai-agent` labels. Its request text is explicitly untrusted input. Intake may accept it, ask one follow-up question in chat, or reject it. Successful QA/deployment replies include the preview URL, PR URL, sanitized Django test count/result and QA reviewer verdict, token count, and cost; production is never triggered by the bot.

## Operational limits

- Telegram user IDs must be collected from trusted users and reviewed before adding them to the allowlist.
- Telegram text is capped at 4,000 characters; voice downloads are capped at 20 MB and transcribed with `whisper-1`.
- The bot stores request/update metadata locally for deduplication. It does not store voice bytes or bot/API tokens.
- Codex token thresholds are checked after a node completes. `codex exec` has no hard per-invocation token limit, so a single node can exceed its configured threshold before the run stops. Codex cost is reported as an estimated API-equivalent; actual subscription charges are not available from the CLI.
- A real phone-triggered run requires live Telegram, GitHub, Claude Code, OpenAI (for voice), and development-cluster credentials. Unit tests use fakes and do not claim a live deployment.
