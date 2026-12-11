"""SQLite storage layer for the home-location shopping list application."""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class DatabaseError(Exception):
    """Base error for database operations."""


class NotFoundError(DatabaseError):
    """Raised when a referenced record does not exist."""


class ValidationError(DatabaseError):
    """Raised when input data fails validation."""


class ShoppingDB:
    """Manages SQLite persistence for shopping lists, locations, articles, and selections."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS shopping_lists (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    extra_notes TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS locations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS articles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    location_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS list_selections (
                    list_id INTEGER NOT NULL,
                    article_id INTEGER NOT NULL,
                    selected_at TEXT NOT NULL,
                    PRIMARY KEY (list_id, article_id),
                    FOREIGN KEY (list_id) REFERENCES shopping_lists(id) ON DELETE CASCADE,
                    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_articles_location_order
                    ON articles(location_id, sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_locations_order
                    ON locations(sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_lists_order
                    ON shopping_lists(sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_selections_list
                    ON list_selections(list_id);
                """
            )
            # Ensure a clean initial shopping list exists on first run so the workspace is immediately usable.
            row = conn.execute("SELECT COUNT(*) AS cnt FROM shopping_lists").fetchone()
            if row["cnt"] == 0:
                now = _utc_now()
                conn.execute(
                    """
                    INSERT INTO shopping_lists (name, extra_notes, sort_order, created_at, updated_at)
                    VALUES (?, '', 0, ?, ?)
                    """,
                    ("Lista główna", now, now),
                )

    @staticmethod
    def _clean_name(value: Any, field_label: str) -> str:
        if not isinstance(value, str):
            raise ValidationError(f"{field_label} musi być tekstem.")
        cleaned = value.strip()
        if not cleaned:
            raise ValidationError(f"{field_label} nie może być pusta.")
        if len(cleaned) > 200:
            raise ValidationError(f"{field_label} jest zbyt długa (maks. 200 znaków).")
        return cleaned

    def get_state(self) -> dict[str, Any]:
        with self._connect() as conn:
            lists = [
                dict(row)
                for row in conn.execute(
                    """
                    SELECT id, name, extra_notes, sort_order, created_at, updated_at
                    FROM shopping_lists
                    ORDER BY sort_order ASC, id ASC
                    """
                ).fetchall()
            ]
            locations = [
                dict(row)
                for row in conn.execute(
                    """
                    SELECT id, name, sort_order, created_at
                    FROM locations
                    ORDER BY sort_order ASC, id ASC
                    """
                ).fetchall()
            ]
            articles = [
                dict(row)
                for row in conn.execute(
                    """
                    SELECT id, location_id, name, sort_order, created_at
                    FROM articles
                    ORDER BY location_id ASC, sort_order ASC, id ASC
                    """
                ).fetchall()
            ]
            selection_rows = conn.execute(
                "SELECT list_id, article_id FROM list_selections"
            ).fetchall()

        selections: dict[str, list[int]] = {str(item["id"]): [] for item in lists}
        for row in selection_rows:
            key = str(row["list_id"])
            selections.setdefault(key, []).append(row["article_id"])

        return {
            "lists": lists,
            "locations": locations,
            "articles": articles,
            "selections": selections,
        }

    # --- Shopping Lists ---

    def create_list(self, name: Any) -> dict[str, Any]:
        cleaned = self._clean_name(name, "Nazwa listy")
        now = _utc_now()
        with self._connect() as conn:
            next_order = conn.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM shopping_lists"
            ).fetchone()[0]
            cur = conn.execute(
                """
                INSERT INTO shopping_lists (name, extra_notes, sort_order, created_at, updated_at)
                VALUES (?, '', ?, ?, ?)
                """,
                (cleaned, next_order, now, now),
            )
            row = conn.execute(
                """
                SELECT id, name, extra_notes, sort_order, created_at, updated_at
                FROM shopping_lists WHERE id = ?
                """,
                (cur.lastrowid,),
            ).fetchone()
        return dict(row)

    def update_list(
        self, list_id: int, *, name: Any = None, extra_notes: Any = None
    ) -> dict[str, Any]:
        updates: list[str] = []
        params: list[Any] = []

        if name is not None:
            cleaned = self._clean_name(name, "Nazwa listy")
            updates.append("name = ?")
            params.append(cleaned)

        if extra_notes is not None:
            if not isinstance(extra_notes, str):
                raise ValidationError("Dodatkowe artykuły muszą być tekstem.")
            updates.append("extra_notes = ?")
            params.append(extra_notes)

        if not updates:
            raise ValidationError("Brak pól do aktualizacji.")

        updates.append("updated_at = ?")
        params.append(_utc_now())
        params.append(list_id)

        with self._connect() as conn:
            cur = conn.execute(
                f"UPDATE shopping_lists SET {', '.join(updates)} WHERE id = ?",
                params,
            )
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanej listy zakupów.")
            row = conn.execute(
                """
                SELECT id, name, extra_notes, sort_order, created_at, updated_at
                FROM shopping_lists WHERE id = ?
                """,
                (list_id,),
            ).fetchone()
        return dict(row)

    def delete_list(self, list_id: int) -> None:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM shopping_lists WHERE id = ?", (list_id,))
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanej listy zakupów.")

    def reorder_lists(self, ids: Any) -> None:
        ordered_ids = self._validate_id_list(ids, "ids")
        with self._connect() as conn:
            existing = {
                row["id"]
                for row in conn.execute("SELECT id FROM shopping_lists").fetchall()
            }
            self._ensure_exact_ids(ordered_ids, existing, "list zakupów")
            for idx, list_id in enumerate(ordered_ids):
                conn.execute(
                    "UPDATE shopping_lists SET sort_order = ? WHERE id = ?",
                    (idx, list_id),
                )

    def set_selection(self, list_id: int, article_id: Any, checked: Any) -> None:
        if not isinstance(article_id, int) or isinstance(article_id, bool):
            raise ValidationError("Nieprawidłowy identyfikator artykułu.")
        if not isinstance(checked, bool):
            raise ValidationError("Pole 'checked' musi być wartością logiczną.")

        with self._connect() as conn:
            list_exists = conn.execute(
                "SELECT 1 FROM shopping_lists WHERE id = ?", (list_id,)
            ).fetchone()
            if not list_exists:
                raise NotFoundError("Nie znaleziono wskazanej listy zakupów.")

            article_exists = conn.execute(
                "SELECT 1 FROM articles WHERE id = ?", (article_id,)
            ).fetchone()
            if not article_exists:
                raise NotFoundError("Nie znaleziono wskazanego artykułu.")

            if checked:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO list_selections (list_id, article_id, selected_at)
                    VALUES (?, ?, ?)
                    """,
                    (list_id, article_id, _utc_now()),
                )
            else:
                conn.execute(
                    "DELETE FROM list_selections WHERE list_id = ? AND article_id = ?",
                    (list_id, article_id),
                )
            conn.execute(
                "UPDATE shopping_lists SET updated_at = ? WHERE id = ?",
                (_utc_now(), list_id),
            )

    def clear_selections(self, list_id: int) -> None:
        with self._connect() as conn:
            list_exists = conn.execute(
                "SELECT 1 FROM shopping_lists WHERE id = ?", (list_id,)
            ).fetchone()
            if not list_exists:
                raise NotFoundError("Nie znaleziono wskazanej listy zakupów.")
            conn.execute("DELETE FROM list_selections WHERE list_id = ?", (list_id,))
            conn.execute(
                "UPDATE shopping_lists SET updated_at = ? WHERE id = ?",
                (_utc_now(), list_id),
            )

    # --- Locations ---

    def create_location(self, name: Any) -> dict[str, Any]:
        cleaned = self._clean_name(name, "Nazwa lokalizacji")
        now = _utc_now()
        with self._connect() as conn:
            next_order = conn.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM locations"
            ).fetchone()[0]
            cur = conn.execute(
                """
                INSERT INTO locations (name, sort_order, created_at)
                VALUES (?, ?, ?)
                """,
                (cleaned, next_order, now),
            )
            row = conn.execute(
                "SELECT id, name, sort_order, created_at FROM locations WHERE id = ?",
                (cur.lastrowid,),
            ).fetchone()
        return dict(row)

    def update_location(self, location_id: int, *, name: Any) -> dict[str, Any]:
        cleaned = self._clean_name(name, "Nazwa lokalizacji")
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE locations SET name = ? WHERE id = ?",
                (cleaned, location_id),
            )
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanej lokalizacji.")
            row = conn.execute(
                "SELECT id, name, sort_order, created_at FROM locations WHERE id = ?",
                (location_id,),
            ).fetchone()
        return dict(row)

    def delete_location(self, location_id: int) -> None:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM locations WHERE id = ?", (location_id,))
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanej lokalizacji.")

    def reorder_locations(self, ids: Any) -> None:
        ordered_ids = self._validate_id_list(ids, "ids")
        with self._connect() as conn:
            existing = {
                row["id"] for row in conn.execute("SELECT id FROM locations").fetchall()
            }
            self._ensure_exact_ids(ordered_ids, existing, "lokalizacji")
            for idx, location_id in enumerate(ordered_ids):
                conn.execute(
                    "UPDATE locations SET sort_order = ? WHERE id = ?",
                    (idx, location_id),
                )

    # --- Articles ---

    def create_article(self, location_id: Any, name: Any) -> dict[str, Any]:
        if not isinstance(location_id, int) or isinstance(location_id, bool):
            raise ValidationError("Nieprawidłowy identyfikator lokalizacji.")
        cleaned = self._clean_name(name, "Nazwa artykułu")
        now = _utc_now()
        with self._connect() as conn:
            loc_exists = conn.execute(
                "SELECT 1 FROM locations WHERE id = ?", (location_id,)
            ).fetchone()
            if not loc_exists:
                raise NotFoundError("Nie znaleziono wskazanej lokalizacji.")

            next_order = conn.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM articles WHERE location_id = ?",
                (location_id,),
            ).fetchone()[0]
            cur = conn.execute(
                """
                INSERT INTO articles (location_id, name, sort_order, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (location_id, cleaned, next_order, now),
            )
            row = conn.execute(
                """
                SELECT id, location_id, name, sort_order, created_at
                FROM articles WHERE id = ?
                """,
                (cur.lastrowid,),
            ).fetchone()
        return dict(row)

    def update_article(
        self, article_id: int, *, name: Any = None, location_id: Any = None
    ) -> dict[str, Any]:
        updates: list[str] = []
        params: list[Any] = []

        if name is not None:
            cleaned = self._clean_name(name, "Nazwa artykułu")
            updates.append("name = ?")
            params.append(cleaned)

        with self._connect() as conn:
            current = conn.execute(
                "SELECT id, location_id FROM articles WHERE id = ?", (article_id,)
            ).fetchone()
            if not current:
                raise NotFoundError("Nie znaleziono wskazanego artykułu.")

            if location_id is not None:
                if not isinstance(location_id, int) or isinstance(location_id, bool):
                    raise ValidationError("Nieprawidłowy identyfikator lokalizacji.")
                loc_exists = conn.execute(
                    "SELECT 1 FROM locations WHERE id = ?", (location_id,)
                ).fetchone()
                if not loc_exists:
                    raise NotFoundError("Nie znaleziono docelowej lokalizacji.")
                if location_id != current["location_id"]:
                    next_order = conn.execute(
                        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM articles WHERE location_id = ?",
                        (location_id,),
                    ).fetchone()[0]
                    updates.append("location_id = ?")
                    params.append(location_id)
                    updates.append("sort_order = ?")
                    params.append(next_order)

            if not updates:
                raise ValidationError("Brak pól do aktualizacji.")

            params.append(article_id)
            conn.execute(
                f"UPDATE articles SET {', '.join(updates)} WHERE id = ?",
                params,
            )
            row = conn.execute(
                """
                SELECT id, location_id, name, sort_order, created_at
                FROM articles WHERE id = ?
                """,
                (article_id,),
            ).fetchone()
        return dict(row)

    def delete_article(self, article_id: int) -> None:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM articles WHERE id = ?", (article_id,))
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanego artykułu.")

    def reorder_articles(self, location_id: Any, ids: Any) -> None:
        if not isinstance(location_id, int) or isinstance(location_id, bool):
            raise ValidationError("Nieprawidłowy identyfikator lokalizacji.")
        ordered_ids = self._validate_id_list(ids, "ids")
        with self._connect() as conn:
            loc_exists = conn.execute(
                "SELECT 1 FROM locations WHERE id = ?", (location_id,)
            ).fetchone()
            if not loc_exists:
                raise NotFoundError("Nie znaleziono wskazanej lokalizacji.")
            existing = {
                row["id"]
                for row in conn.execute(
                    "SELECT id FROM articles WHERE location_id = ?", (location_id,)
                ).fetchall()
            }
            self._ensure_exact_ids(ordered_ids, existing, "artykułów w lokalizacji")
            for idx, article_id in enumerate(ordered_ids):
                conn.execute(
                    "UPDATE articles SET sort_order = ? WHERE id = ? AND location_id = ?",
                    (idx, article_id, location_id),
                )

    @staticmethod
    def _validate_id_list(ids: Any, field_name: str) -> list[int]:
        if not isinstance(ids, list):
            raise ValidationError(f"Pole '{field_name}' musi być listą identyfikatorów.")
        result: list[int] = []
        seen: set[int] = set()
        for item in ids:
            if not isinstance(item, int) or isinstance(item, bool):
                raise ValidationError("Wszystkie identyfikatory muszą być liczbami całkowitymi.")
            if item in seen:
                raise ValidationError("Lista identyfikatorów zawiera duplikaty.")
            seen.add(item)
            result.append(item)
        return result

    @staticmethod
    def _ensure_exact_ids(ordered_ids: list[int], existing: set[int], label: str) -> None:
        if set(ordered_ids) != existing:
            raise ValidationError(
                f"Lista identyfikatorów nie odpowiada pełnemu zbiorowi {label}."
            )
