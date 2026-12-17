"""main.py builds a Pub/Sub PublisherClient at import time, which needs GCP
credentials. Swap in an autospec of the real class before anything imports
main, so tests run offline but still fail if the client API we use changes.
"""

import os
from unittest import mock

import pytest
from google.cloud import pubsub_v1

os.environ.setdefault("PROJECT_ID", "test-project")
os.environ.setdefault("TOPIC_ID", "test-topic")
# Production sets SENTRY_DSN, so sentry_sdk.init() runs at import. Do the same
# (closed local port, nothing is sent) so an SDK upgrade that rejects our init
# options fails here rather than at deploy.
os.environ["SENTRY_DSN"] = "http://public@127.0.0.1:9/1"
os.environ.pop("LOG_DESTINATION", None)

PUBLISHER = mock.create_autospec(pubsub_v1.PublisherClient, instance=True)
PUBLISHER.topic_path.return_value = "projects/test-project/topics/test-topic"
mock.patch.object(pubsub_v1, "PublisherClient", return_value=PUBLISHER).start()


@pytest.fixture
def publisher():
    """The fake publisher; records and resolves every publish() call."""
    PUBLISHER.reset_mock(return_value=False, side_effect=True)
    PUBLISHER.topic_path.return_value = "projects/test-project/topics/test-topic"

    def publish(topic, data, **attrs):
        future = pubsub_v1.publisher.futures.Future()
        future.set_result(f"message-{PUBLISHER.publish.call_count}")
        return future

    PUBLISHER.publish.side_effect = publish
    return PUBLISHER
