"""python -m console_api: the Console API on this machine only (frontend-suite Requirements 20.1, 21.3).

    python -m console_api [--port 8780] [--root <data root>] [--console-port 3100] [--runner-every 300] [--no-terminal]

It binds 127.0.0.1. ``--host`` answers on another interface, with a warning: every device that reaches it can read
the trading data (writes still need the Console's origin and header).
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import List, Optional, Tuple

from fastapi import FastAPI

from console_api.app import create_app
from console_api.paths import Paths
from console_api.settings import LOOPBACK, Settings

REPO = Path(__file__).resolve().parents[1]


def build(argv: Optional[List[str]] = None) -> Tuple[FastAPI, str, int, List[str]]:
    """The app, the host and port to bind, and the warnings to print, from the command's arguments."""
    parser = argparse.ArgumentParser(prog="python -m console_api", description="The Console API, on this machine.")
    parser.add_argument("--root", type=Path, default=REPO, help=f"the data root (default {REPO})")
    parser.add_argument("--host", default="127.0.0.1", help="the interface (default 127.0.0.1: this machine only)")
    parser.add_argument("--port", type=int, default=8780, help="default 8780")
    parser.add_argument("--console-port", type=int, default=3100, help="the Console's port, for CORS (default 3100)")
    parser.add_argument("--profile", default="exness-standard-swapfree",
                        help="the runner's broker profile, for the instruments' digits (default exness-standard-swapfree)")
    parser.add_argument("--runner-every", type=int, default=300,
                        help="the runner's cycle in seconds, for a status that doesn't carry its own (default 300)")
    parser.add_argument("--no-terminal", action="store_true",
                        help="never read the MT5 terminal for prices (it is only read while one already runs)")
    args = parser.parse_args(argv)
    warnings, extra = [], ()
    if args.host not in LOOPBACK:
        warnings.append(f"listening on {args.host}: every device on the network that reaches it can read your "
                        "trading data. Writes still need the Console's origin and header.")
        extra = (args.host,)
    settings = Settings(api_port=args.port, console_port=args.console_port, runner_every_s=args.runner_every,
                        profile=args.profile, terminal=not args.no_terminal,
                        extra_hosts=extra)
    return create_app(Paths(args.root), settings), args.host, args.port, warnings


def main(argv: Optional[List[str]] = None) -> int:
    app, host, port, warnings = build(argv)
    for warning in warnings:
        print(f"WARNING: {warning}", file=sys.stderr)
    import uvicorn
    # An open stream never ends by itself: give its clients 3 s to go when stopping, then close them.
    uvicorn.run(app, host=host, port=port, log_level="info", timeout_graceful_shutdown=3)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
