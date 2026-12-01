import os
import unittest
from unittest.mock import Mock, patch

os.environ.setdefault("OPENAI_API_KEY", "test-key")
os.environ.setdefault("QDRANT_URL", "http://localhost:6333")
os.environ.setdefault("QDRANT_API_KEY", "test-key")

import psycopg

from app import postgres_db


class PostgresConnectionTests(unittest.TestCase):
    def test_missing_and_malformed_urls_are_rejected(self):
        for url in ("", "postgresql://user:unencoded@password@host/db", "https://host/db"):
            with self.subTest(url=url), patch.object(postgres_db, "get_settings", return_value=Mock(supabase_db_url=url)):
                with self.assertRaises((ValueError, RuntimeError)):
                    with postgres_db._connect():
                        pass

    def test_connection_errors_do_not_expose_database_url(self):
        url = "postgresql://user:secret@host/db"
        with patch.object(postgres_db, "get_settings", return_value=Mock(supabase_db_url=url)), patch.object(
            postgres_db.psycopg, "connect", side_effect=psycopg.OperationalError(url)
        ):
            with self.assertRaises(RuntimeError) as error:
                with postgres_db._connect():
                    pass
        self.assertNotIn("secret", str(error.exception))

    def test_connection_errors_indicate_safe_reason(self):
        url = "postgresql://user:secret@host/db"
        cases = [
            ("password authentication failed for user secret", "authentication failed"),
            ("failed to resolve host secret", "hostname could not be resolved"),
            ("network is unreachable secret", "session pooler for IPv4"),
            ("connection timed out secret", "connection timed out"),
        ]
        for detail, expected in cases:
            with self.subTest(expected=expected), patch.object(
                postgres_db, "get_settings", return_value=Mock(supabase_db_url=url)
            ), patch.object(postgres_db.psycopg, "connect", side_effect=psycopg.OperationalError(detail)):
                with self.assertRaises(RuntimeError) as error:
                    with postgres_db._connect():
                        pass
                self.assertIn(expected, str(error.exception))
                self.assertNotIn("secret", str(error.exception))


if __name__ == "__main__":
    unittest.main()
