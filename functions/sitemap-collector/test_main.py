"""Tests for sitemap-collector.

xmltodict, feedparser, PyYAML, the Functions Framework and the Pub/Sub
Future type all run for real; only the network (sitemap HTTP fetches, the
RSS fetch, Pub/Sub publishing) is faked. See conftest.py for the publisher.
"""

import json
import math
import os
from unittest import mock

import feedparser
import functions_framework
import pytest
import requests
import yaml

import main

HERE = os.path.dirname(os.path.abspath(__file__))

SITEMAP_XML = b"""<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://sentry.io/</loc><lastmod>2026-01-01</lastmod></url>
  <url><loc>https://sentry.io/pricing/</loc></url>
  <url><loc>https://sentry.io/welcome/</loc></url>
</urlset>
"""

RSS_XML = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Changelog</title>
    <link>https://sentry.io/changelog/</link>
    <description>Sentry changelog</description>
    <item><title>One</title><link>https://sentry.io/changelog/one/</link></item>
    <item><title>Two</title><link>https://sentry.io/changelog/two/</link></item>
  </channel>
</rss>
"""

# Keys functions/cookie-scanner/src/index.ts reads from each message.
SCANNER_MESSAGE_KEYS = {
    "title",
    "scanner",
    "target",
    "maxConcurrent",
    "chunk_no",
    "total_chunks",
    "total_pages",
}


def load_yaml(name):
    with open(os.path.join(HERE, name)) as f:
        return yaml.safe_load(f)


@pytest.fixture
def rss_file(tmp_path):
    path = tmp_path / "feed.xml"
    path.write_text(RSS_XML)
    return str(path)


@pytest.fixture
def offline(monkeypatch, rss_file):
    """Serve SITEMAP_XML for every sitemap and RSS_XML for every feed."""
    response = mock.create_autospec(requests.Response, instance=True)
    response.content = SITEMAP_XML
    get = mock.create_autospec(requests.get, return_value=response)
    monkeypatch.setattr(requests, "get", get)

    real_parse = feedparser.parse
    monkeypatch.setattr(feedparser, "parse", lambda url, *a, **kw: real_parse(rss_file))
    return get


def test_exclude_pages_from_list():
    assert main.exclude_pages_from_list(["a", "b", "c"], ["b", "z"]) == ["a", "c"]


def test_scanner_config_yaml_has_what_the_scanner_needs():
    config = load_yaml("scanner_config.yaml")

    assert isinstance(config["title"], str)
    assert isinstance(config["chunkSize"], int) and config["chunkSize"] > 0
    assert isinstance(config["maxConcurrent"], int) and config["maxConcurrent"] > 0
    scanner = config["scanner"]
    assert isinstance(scanner["numPages"], int)
    assert {"viewport", "userAgent"} <= set(scanner["emulateDevice"])


def expected_pages():
    """What main() should schedule given the faked sitemap and feed above."""
    target = load_yaml("target.yaml")
    sitemap_pages = [
        "https://sentry.io/",
        "https://sentry.io/pricing/",
        "https://sentry.io/welcome/",
    ] * len(target["sitemaps"])
    feed_pages = ["https://sentry.io/changelog/one/", "https://sentry.io/changelog/two/"]
    pages = sitemap_pages + feed_pages * len(target["rss"]) + target["pages"]
    return [p for p in pages if p not in target["exclude"]]


def test_function_publishes_every_page_in_scanner_sized_chunks(monkeypatch, offline, publisher):
    """Load main.py the way Cloud Run functions does and invoke it over HTTP."""
    monkeypatch.chdir(HERE)
    app = functions_framework.create_app(target="main", source=os.path.join(HERE, "main.py"))

    response = app.test_client().get("/")

    assert response.status_code == 200
    assert response.get_data(as_text=True) == "success"

    config = load_yaml("scanner_config.yaml")
    pages = expected_pages()
    total_chunks = math.ceil(len(pages) / config["chunkSize"])
    messages = [json.loads(c.args[1].decode("utf-8")) for c in publisher.publish.call_args_list]

    for call in publisher.publish.call_args_list:
        assert call.args[0] == "projects/test-project/topics/test-topic"
    assert [m["chunk_no"] for m in messages] == list(range(1, total_chunks + 1))
    for message in messages:
        assert SCANNER_MESSAGE_KEYS <= set(message)
        assert message["total_pages"] == len(pages)
        assert message["total_chunks"] == total_chunks
        assert message["title"] == config["title"]
        assert message["scanner"] == config["scanner"]
        assert message["maxConcurrent"] == config["maxConcurrent"]
        assert 0 < len(message["target"]) <= config["chunkSize"]
    # Every page is scheduled exactly once (order is shuffled).
    assert sorted(p for m in messages for p in m["target"]) == sorted(pages)
