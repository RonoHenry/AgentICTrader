"""The Console API (frontend-suite Requirement 20): the one service between the project's files and the Console.

It reads what the runner, the bridge, the calls and the research write, through the project's own code, and answers
each read in an envelope that names its source and age (Requirement 2.1). Its only writes are a call, a control and
the audit line (Requirement 20.4); it never places, modifies or closes an order.

    python -m console_api [--port 8780] [--root <data root>]
"""
__version__ = "0.1.0"
