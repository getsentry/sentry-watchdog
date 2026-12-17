"""Tests for the cookie-auditor entrypoint and its GCS / log-forwarding glue.

Google Cloud Storage and the SIEM webhook are faked, but with
``create_autospec`` against the *real* library classes, so a dependency bump
that renames or removes a method we call (e.g. ``Blob.download_as_string``)
or changes its signature fails here instead of in production.
"""

import json
import os
from datetime import datetime, timezone
from unittest import mock

import functions_framework
import pytest
import requests
from google.cloud import storage

import main

HERE = os.path.dirname(os.path.abspath(__file__))
SCANNER_CATEGORIES = {
    "cookies",
    "fb_pixel_events",
    "key_logging",
    "session_recorders",
    "third_party_trackers",
}


def scanner_upload(result, chunk_no=1, total_chunks=1, failed_pages=None):
    """One chunk report, shaped like cookie-scanner's GCS upload.

    Kept in step with functions/cookie-scanner/__tests__/handler.ts, which
    asserts the scanner side of this contract.
    """
    report = {
        "metadata": {
            "title": "Sentry Cookie Scanner",
            "date": "20261215/",
            "chunk_no": chunk_no,
            "total_chunks": total_chunks,
            "total_pages": 2,
        },
        # The scanner stores the aggregated report as a JSON *string*.
        "result": json.dumps(
            {category: result.get(category, {}) for category in SCANNER_CATEGORIES}
        ),
    }
    if failed_pages:
        report["failed_pages"] = failed_pages
    return report


def fake_blob(report):
    blob = mock.create_autospec(storage.Blob, instance=True)
    blob.download_as_string.return_value = json.dumps(report).encode("utf-8")
    return blob


@pytest.fixture
def gcs(monkeypatch):
    """Patch storage.Client with an autospec'd client; returns its bucket."""
    client = mock.create_autospec(storage.Client, instance=True)
    bucket = mock.create_autospec(storage.Bucket, instance=True)
    client.bucket.return_value = bucket
    bucket.list_blobs.return_value = []
    monkeypatch.setattr(storage, "Client", mock.Mock(return_value=client))
    return bucket


@pytest.fixture
def forwarded(monkeypatch):
    """Capture log_forwarding payloads instead of posting them."""
    sent = []
    monkeypatch.setattr(main, "log_forwarding", sent.append)
    return sent


# --- merge_dicts ------------------------------------------------------------


def test_merge_dicts_omits_categories_with_no_findings():
    # identify_unknown_cookies indexes known_cookies[category]; categories the
    # scanner reports as empty must not appear, or they'd need entries there.
    merged = main.merge_dicts([{"cookies": {}, "key_logging": {}}])

    assert merged == {}


# --- reading chunk reports from GCS --------------------------


def test_retrieve_reports_alerts_when_chunks_are_missing(gcs, forwarded):
    gcs.list_blobs.return_value = [fake_blob(scanner_upload({}, 1, 3))]

    main.retrieve_reports_from_bucket("bucket", "20261215")

    assert len(forwarded) == 1
    assert forwarded[0]["status"] == "alert"
    assert forwarded[0]["message"] == "2 report(s) missing"


def test_combine_reports_merges_todays_chunks(gcs, forwarded):
    gcs.list_blobs.return_value = [
        fake_blob(
            scanner_upload(
                {"cookies": {"a/x.com": ["p1", "p2"]}}, 1, 2, failed_pages=["f1"]
            )
        ),
        fake_blob(
            scanner_upload(
                {"cookies": {"a/x.com": ["p2", "p3"], "b/y.com": ["p1"]}},
                2,
                2,
                failed_pages=["f1", "f2"],
            )
        ),
    ]

    reports, failed_pages = main.combine_reports("bucket")

    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    gcs.list_blobs.assert_called_once_with(prefix=today)
    assert sorted(reports["cookies"]["a/x.com"]) == ["p1", "p2", "p3"]
    assert reports["cookies"]["b/y.com"] == ["p1"]
    assert failed_pages == ["f1", "f2"]
    assert forwarded == []  # every chunk present, so no alert


# --- log_forwarding ------------------------------------------------------------


def test_log_forwarding_is_a_no_op_without_a_destination(monkeypatch):
    monkeypatch.setattr(main, "LOG_DESTINATION", None)
    with mock.patch.object(requests, "post", autospec=True) as post:
        main.log_forwarding({"status": "success"})
    post.assert_not_called()


@pytest.mark.parametrize("status_code", [200, 500])
def test_log_forwarding_posts_with_bearer_token(monkeypatch, status_code):
    monkeypatch.setattr(main, "LOG_DESTINATION", "https://siem.invalid/hook")
    monkeypatch.setenv("LOG_FORWARDING_AUTH_TOKEN", "test-token")
    response = mock.create_autospec(requests.Response, instance=True)
    response.status_code = status_code
    response.content = b""

    with mock.patch.object(requests, "post", autospec=True, return_value=response) as post:
        # A non-2xx response is logged, never raised.
        main.log_forwarding({"status": "success"})

    post.assert_called_once_with(
        "https://siem.invalid/hook",
        json={"status": "success"},
        headers={
            "Authorization": "Bearer test-token",
            "Content-Type": "application/json",
        },
        timeout=10,
    )


# --- known_cookies.json ----------------------------------------------------------


def test_known_cookies_file_is_valid():
    with open(os.path.join(HERE, "known_cookies.json")) as f:
        known = json.load(f)

    assert known, "known_cookies.json is empty"
    assert set(known) <= SCANNER_CATEGORIES
    for category, entries in known.items():
        assert isinstance(entries, dict), category
        for key, pages in entries.items():
            assert isinstance(pages, list), f"{category}/{key}"


# --- the deployed HTTP function ------------------------------------------------------


@pytest.fixture
def client(monkeypatch, gcs):
    """Load main.py the way Cloud Run functions does and return a test client."""
    monkeypatch.chdir(HERE)  # main() opens known_cookies.json relative to cwd
    monkeypatch.setenv("AGGREGATE_REPORTS_BUCKET", "test-bucket")
    monkeypatch.delenv("LOG_DESTINATION", raising=False)
    app = functions_framework.create_app(
        target="main", source=os.path.join(HERE, "main.py")
    )
    return app.test_client()


def known_cookie():
    with open(os.path.join(HERE, "known_cookies.json")) as f:
        return next(iter(json.load(f)["cookies"]))


@pytest.mark.parametrize(
    "cookie, status, message",
    [
        (known_cookie(), "success", "scan completed, no unknown cookie found"),
        ("brand-new-cookie/sentry.io", "alert", "unknown cookie found"),
    ],
)
def test_function_audits_todays_reports(client, gcs, cookie, status, message):
    gcs.list_blobs.return_value = [
        fake_blob(scanner_upload({"cookies": {cookie: ["https://sentry.io/"]}}))
    ]

    response = client.get("/")

    assert response.status_code == 200
    body = response.get_json()
    assert body["status"] == status
    assert body["message"] == message
    # On success `data` is everything found; on alert, only the unknown part.
    assert body["data"] == {"cookies": {cookie: ["https://sentry.io/"]}}
