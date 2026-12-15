"""Run the long-polling Telegram intake service."""

from __future__ import annotations

from pathlib import Path
import subprocess
import sys

from .bot import BotConfigurationError, build_bot


def main() -> int:
    result = subprocess.run(["git", "rev-parse", "--show-toplevel"], text=True, capture_output=True)
    if result.returncode:
        print("Run the Telegram bot from an InternRadar checkout.", file=sys.stderr)
        return 2
    try:
        build_bot(Path(result.stdout.strip())).run_forever()
    except BotConfigurationError as error:
        print(str(error), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
