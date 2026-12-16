"""Run main.py's module-level setup the way production does.

Production sets SENTRY_DSN, so sentry_sdk.init() runs at import. Give tests a
DSN too (pointing at a closed local port, so nothing is sent) so an SDK
upgrade that rejects our init options fails here rather than at deploy.
"""

import os

os.environ["SENTRY_DSN"] = "http://public@127.0.0.1:9/1"
os.environ.pop("LOG_DESTINATION", None)
