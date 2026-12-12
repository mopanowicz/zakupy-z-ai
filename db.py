"""SQLite storage layer for the home-location shopping list application."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


UNSET: Any = object()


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

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, timeout=10.0)
        try:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            conn.execute("PRAGMA journal_mode = WAL")
            with conn:
                yield conn
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS shops (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS shelves (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    shop_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS shopping_lists (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    extra_notes TEXT NOT NULL DEFAULT '',
                    shop_id INTEGER DEFAULT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE SET NULL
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

                CREATE TABLE IF NOT EXISTS article_variants (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    article_id INTEGER NOT NULL,
                    label TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS list_selections (
                    list_id INTEGER NOT NULL,
                    article_id INTEGER NOT NULL,
                    variant_id INTEGER DEFAULT NULL,
                    selected_at TEXT NOT NULL,
                    PRIMARY KEY (list_id, article_id),
                    FOREIGN KEY (list_id) REFERENCES shopping_lists(id) ON DELETE CASCADE,
                    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE,
                    FOREIGN KEY (variant_id) REFERENCES article_variants(id) ON DELETE SET NULL
                );

                CREATE TABLE IF NOT EXISTS article_shelves (
                    article_id INTEGER NOT NULL,
                    shop_id INTEGER NOT NULL,
                    shelf_id INTEGER NOT NULL,
                    PRIMARY KEY (article_id, shop_id),
                    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE,
                    FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
                    FOREIGN KEY (shelf_id) REFERENCES shelves(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_articles_location_order
                    ON articles(location_id, sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_article_variants_order
                    ON article_variants(article_id, sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_locations_order
                    ON locations(sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_lists_order
                    ON shopping_lists(sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_selections_list
                    ON list_selections(list_id);
                CREATE INDEX IF NOT EXISTS idx_shops_order
                    ON shops(sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_shelves_shop_order
                    ON shelves(shop_id, sort_order, id);
                CREATE INDEX IF NOT EXISTS idx_article_shelves_shop
                    ON article_shelves(shop_id, shelf_id);
                """
            )
            # Migrate existing databases created before shop_id was added to shopping_lists.
            list_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(shopping_lists)").fetchall()
            }
            if "shop_id" not in list_cols:
                conn.execute(
                    """
                    ALTER TABLE shopping_lists
                    ADD COLUMN shop_id INTEGER DEFAULT NULL REFERENCES shops(id) ON DELETE SET NULL
                    """
                )

            # Migrate existing databases created before variant_id was added to list_selections.
            sel_cols = {
                row["name"]
                for row in conn.execute("PRAGMA table_info(list_selections)").fetchall()
            }
            if "variant_id" not in sel_cols:
                conn.execute(
                    """
                    ALTER TABLE list_selections
                    ADD COLUMN variant_id INTEGER DEFAULT NULL REFERENCES article_variants(id) ON DELETE SET NULL
                    """
                )

            # Ensure a clean initial shopping list exists on first run so the workspace is immediately usable.
            row = conn.execute("SELECT COUNT(*) AS cnt FROM shopping_lists").fetchone()
            if row["cnt"] == 0:
                now = _utc_now()
                conn.execute(
                    """
                    INSERT INTO shopping_lists (name, extra_notes, shop_id, sort_order, created_at, updated_at)
                    VALUES (?, '', NULL, 0, ?, ?)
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
                    SELECT id, name, extra_notes, shop_id, sort_order, created_at, updated_at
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
                "SELECT list_id, article_id, variant_id FROM list_selections"
            ).fetchall()
            article_variants = [
                dict(row)
                for row in conn.execute(
                    """
                    SELECT id, article_id, label, sort_order, created_at
                    FROM article_variants
                    ORDER BY article_id ASC, sort_order ASC, id ASC
                    """
                ).fetchall()
            ]
            shops = [
                dict(row)
                for row in conn.execute(
                    """
                    SELECT id, name, sort_order, created_at
                    FROM shops
                    ORDER BY sort_order ASC, id ASC
                    """
                ).fetchall()
            ]
            shelves = [
                dict(row)
                for row in conn.execute(
                    """
                    SELECT id, shop_id, name, sort_order, created_at
                    FROM shelves
                    ORDER BY shop_id ASC, sort_order ASC, id ASC
                    """
                ).fetchall()
            ]
            article_shelf_rows = conn.execute(
                "SELECT shop_id, article_id, shelf_id FROM article_shelves"
            ).fetchall()

        selections: dict[str, list[int]] = {str(item["id"]): [] for item in lists}
        selection_variants: dict[str, dict[str, int]] = {
            str(item["id"]): {} for item in lists
        }
        for row in selection_rows:
            key = str(row["list_id"])
            selections.setdefault(key, []).append(row["article_id"])
            if row["variant_id"] is not None:
                selection_variants.setdefault(key, {})[str(row["article_id"])] = row[
                    "variant_id"
                ]

        article_shelves: dict[str, dict[str, int]] = {
            str(shop["id"]): {} for shop in shops
        }
        for row in article_shelf_rows:
            shop_key = str(row["shop_id"])
            article_shelves.setdefault(shop_key, {})[str(row["article_id"])] = row[
                "shelf_id"
            ]

        return {
            "lists": lists,
            "locations": locations,
            "articles": articles,
            "article_variants": article_variants,
            "selections": selections,
            "selection_variants": selection_variants,
            "shops": shops,
            "shelves": shelves,
            "article_shelves": article_shelves,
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
                INSERT INTO shopping_lists (name, extra_notes, shop_id, sort_order, created_at, updated_at)
                VALUES (?, '', NULL, ?, ?, ?)
                """,
                (cleaned, next_order, now, now),
            )
            row = conn.execute(
                """
                SELECT id, name, extra_notes, shop_id, sort_order, created_at, updated_at
                FROM shopping_lists WHERE id = ?
                """,
                (cur.lastrowid,),
            ).fetchone()
        return dict(row)

    def update_list(
        self,
        list_id: int,
        *,
        name: Any = None,
        extra_notes: Any = None,
        shop_id: Any = UNSET,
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

        with self._connect() as conn:
            if shop_id is not UNSET:
                if shop_id is not None:
                    if not isinstance(shop_id, int) or isinstance(shop_id, bool):
                        raise ValidationError("Nieprawidłowy identyfikator sklepu.")
                    shop_exists = conn.execute(
                        "SELECT 1 FROM shops WHERE id = ?", (shop_id,)
                    ).fetchone()
                    if not shop_exists:
                        raise NotFoundError("Nie znaleziono wskazanego sklepu.")
                updates.append("shop_id = ?")
                params.append(shop_id)

            if not updates:
                raise ValidationError("Brak pól do aktualizacji.")

            updates.append("updated_at = ?")
            params.append(_utc_now())
            params.append(list_id)

            cur = conn.execute(
                f"UPDATE shopping_lists SET {', '.join(updates)} WHERE id = ?",
                params,
            )
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanej listy zakupów.")
            row = conn.execute(
                """
                SELECT id, name, extra_notes, shop_id, sort_order, created_at, updated_at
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

    def set_selection(
        self,
        list_id: int,
        article_id: Any,
        checked: Any,
        *,
        variant_id: Any = UNSET,
    ) -> None:
        if not isinstance(article_id, int) or isinstance(article_id, bool):
            raise ValidationError("Nieprawidłowy identyfikator artykułu.")
        if not isinstance(checked, bool):
            raise ValidationError("Pole 'checked' musi być wartością logiczną.")
        if variant_id is not UNSET and variant_id is not None:
            if not isinstance(variant_id, int) or isinstance(variant_id, bool):
                raise ValidationError("Nieprawidłowy identyfikator wariantu.")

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
                if variant_id is not UNSET:
                    if variant_id is not None:
                        var_row = conn.execute(
                            "SELECT article_id FROM article_variants WHERE id = ?",
                            (variant_id,),
                        ).fetchone()
                        if not var_row:
                            raise NotFoundError("Nie znaleziono wskazanego wariantu artykułu.")
                        if var_row["article_id"] != article_id:
                            raise ValidationError(
                                "Wybrany wariant nie należy do wskazanego artykułu."
                            )
                    conn.execute(
                        """
                        INSERT INTO list_selections (list_id, article_id, variant_id, selected_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(list_id, article_id)
                        DO UPDATE SET variant_id = excluded.variant_id, selected_at = excluded.selected_at
                        """,
                        (list_id, article_id, variant_id, _utc_now()),
                    )
                else:
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO list_selections (list_id, article_id, variant_id, selected_at)
                        VALUES (?, ?, NULL, ?)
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

    # --- Article Variants ---

    def create_article_variant(self, article_id: int, label: Any) -> dict[str, Any]:
        cleaned = self._clean_name(label, "Nazwa wariantu")
        now = _utc_now()
        with self._connect() as conn:
            art_exists = conn.execute(
                "SELECT 1 FROM articles WHERE id = ?", (article_id,)
            ).fetchone()
            if not art_exists:
                raise NotFoundError("Nie znaleziono wskazanego artykułu.")
            dup = conn.execute(
                "SELECT 1 FROM article_variants WHERE article_id = ? AND label = ?",
                (article_id, cleaned),
            ).fetchone()
            if dup:
                raise ValidationError(f"Wariant „{cleaned}” już istnieje dla tego artykułu.")
            next_order = conn.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM article_variants WHERE article_id = ?",
                (article_id,),
            ).fetchone()[0]
            cur = conn.execute(
                """
                INSERT INTO article_variants (article_id, label, sort_order, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (article_id, cleaned, next_order, now),
            )
            row = conn.execute(
                """
                SELECT id, article_id, label, sort_order, created_at
                FROM article_variants WHERE id = ?
                """,
                (cur.lastrowid,),
            ).fetchone()
        return dict(row)

    def sync_article_variants(
        self, article_id: int, variants: Any
    ) -> list[dict[str, Any]]:
        if not isinstance(variants, list):
            raise ValidationError("Pole 'variants' musi być listą wariantów.")

        normalized: list[tuple[int | None, str]] = []
        seen_labels: set[str] = set()
        seen_ids: set[int] = set()
        for entry in variants:
            if not isinstance(entry, dict):
                raise ValidationError("Każdy wariant musi być obiektem z polem 'label'.")
            label = self._clean_name(entry.get("label"), "Nazwa wariantu")
            if label in seen_labels:
                raise ValidationError(f"Zduplikowany wariant: „{label}”.")
            seen_labels.add(label)

            raw_id = entry.get("id")
            if raw_id is not None:
                if not isinstance(raw_id, int) or isinstance(raw_id, bool):
                    raise ValidationError("Nieprawidłowy identyfikator wariantu.")
                if raw_id in seen_ids:
                    raise ValidationError("Lista wariantów zawiera zduplikowane identyfikatory.")
                seen_ids.add(raw_id)
            normalized.append((raw_id, label))

        now = _utc_now()
        with self._connect() as conn:
            art_exists = conn.execute(
                "SELECT 1 FROM articles WHERE id = ?", (article_id,)
            ).fetchone()
            if not art_exists:
                raise NotFoundError("Nie znaleziono wskazanego artykułu.")

            existing_ids = {
                row["id"]
                for row in conn.execute(
                    "SELECT id FROM article_variants WHERE article_id = ?",
                    (article_id,),
                ).fetchall()
            }
            for raw_id, _ in normalized:
                if raw_id is not None and raw_id not in existing_ids:
                    raise ValidationError(
                        "Wskazany wariant nie należy do edytowanego artykułu."
                    )

            kept_ids = {raw_id for raw_id, _ in normalized if raw_id is not None}
            for removed_id in existing_ids - kept_ids:
                conn.execute("DELETE FROM article_variants WHERE id = ?", (removed_id,))

            for idx, (raw_id, label) in enumerate(normalized):
                if raw_id is not None:
                    conn.execute(
                        """
                        UPDATE article_variants
                        SET label = ?, sort_order = ?
                        WHERE id = ? AND article_id = ?
                        """,
                        (label, idx, raw_id, article_id),
                    )
                else:
                    conn.execute(
                        """
                        INSERT INTO article_variants (article_id, label, sort_order, created_at)
                        VALUES (?, ?, ?, ?)
                        """,
                        (article_id, label, idx, now),
                    )

            rows = conn.execute(
                """
                SELECT id, article_id, label, sort_order, created_at
                FROM article_variants
                WHERE article_id = ?
                ORDER BY sort_order ASC, id ASC
                """,
                (article_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    # --- Shops ---

    def create_shop(self, name: Any) -> dict[str, Any]:
        cleaned = self._clean_name(name, "Nazwa sklepu")
        now = _utc_now()
        with self._connect() as conn:
            next_order = conn.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM shops"
            ).fetchone()[0]
            cur = conn.execute(
                """
                INSERT INTO shops (name, sort_order, created_at)
                VALUES (?, ?, ?)
                """,
                (cleaned, next_order, now),
            )
            row = conn.execute(
                "SELECT id, name, sort_order, created_at FROM shops WHERE id = ?",
                (cur.lastrowid,),
            ).fetchone()
        return dict(row)

    def update_shop(self, shop_id: int, *, name: Any) -> dict[str, Any]:
        cleaned = self._clean_name(name, "Nazwa sklepu")
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE shops SET name = ? WHERE id = ?",
                (cleaned, shop_id),
            )
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanego sklepu.")
            row = conn.execute(
                "SELECT id, name, sort_order, created_at FROM shops WHERE id = ?",
                (shop_id,),
            ).fetchone()
        return dict(row)

    def delete_shop(self, shop_id: int) -> None:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM shops WHERE id = ?", (shop_id,))
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanego sklepu.")

    def reorder_shops(self, ids: Any) -> None:
        ordered_ids = self._validate_id_list(ids, "ids")
        with self._connect() as conn:
            existing = {
                row["id"] for row in conn.execute("SELECT id FROM shops").fetchall()
            }
            self._ensure_exact_ids(ordered_ids, existing, "sklepów")
            for idx, shop_id in enumerate(ordered_ids):
                conn.execute(
                    "UPDATE shops SET sort_order = ? WHERE id = ?",
                    (idx, shop_id),
                )

    def clone_shop(
        self, source_shop_id: int, name: Any, *, copy_assignments: Any = True
    ) -> dict[str, Any]:
        cleaned = self._clean_name(name, "Nazwa sklepu")
        if not isinstance(copy_assignments, bool):
            raise ValidationError("Pole 'copy_assignments' musi być wartością logiczną.")
        now = _utc_now()
        with self._connect() as conn:
            src_exists = conn.execute(
                "SELECT 1 FROM shops WHERE id = ?", (source_shop_id,)
            ).fetchone()
            if not src_exists:
                raise NotFoundError("Nie znaleziono sklepu źródłowego.")

            next_order = conn.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM shops"
            ).fetchone()[0]
            cur = conn.execute(
                """
                INSERT INTO shops (name, sort_order, created_at)
                VALUES (?, ?, ?)
                """,
                (cleaned, next_order, now),
            )
            new_shop_id = cur.lastrowid

            src_shelves = conn.execute(
                """
                SELECT id, name, sort_order
                FROM shelves
                WHERE shop_id = ?
                ORDER BY sort_order ASC, id ASC
                """,
                (source_shop_id,),
            ).fetchall()

            shelf_id_map: dict[int, int] = {}
            for idx, sh in enumerate(src_shelves):
                sh_cur = conn.execute(
                    """
                    INSERT INTO shelves (shop_id, name, sort_order, created_at)
                    VALUES (?, ?, ?, ?)
                    """,
                    (new_shop_id, sh["name"], idx, now),
                )
                shelf_id_map[sh["id"]] = sh_cur.lastrowid

            assignments_copied = 0
            if copy_assignments and shelf_id_map:
                src_assignments = conn.execute(
                    """
                    SELECT article_id, shelf_id
                    FROM article_shelves
                    WHERE shop_id = ?
                    """,
                    (source_shop_id,),
                ).fetchall()
                for asgn in src_assignments:
                    mapped_shelf = shelf_id_map.get(asgn["shelf_id"])
                    if mapped_shelf is not None:
                        conn.execute(
                            """
                            INSERT INTO article_shelves (article_id, shop_id, shelf_id)
                            VALUES (?, ?, ?)
                            """,
                            (asgn["article_id"], new_shop_id, mapped_shelf),
                        )
                        assignments_copied += 1

            row = conn.execute(
                "SELECT id, name, sort_order, created_at FROM shops WHERE id = ?",
                (new_shop_id,),
            ).fetchone()
        result = dict(row)
        result["shelves_copied"] = len(shelf_id_map)
        result["assignments_copied"] = assignments_copied
        return result

    # --- Shelves ---

    def create_shelf(self, shop_id: Any, name: Any) -> dict[str, Any]:
        if not isinstance(shop_id, int) or isinstance(shop_id, bool):
            raise ValidationError("Nieprawidłowy identyfikator sklepu.")
        cleaned = self._clean_name(name, "Nazwa półki")
        now = _utc_now()
        with self._connect() as conn:
            shop_exists = conn.execute(
                "SELECT 1 FROM shops WHERE id = ?", (shop_id,)
            ).fetchone()
            if not shop_exists:
                raise NotFoundError("Nie znaleziono wskazanego sklepu.")

            next_order = conn.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM shelves WHERE shop_id = ?",
                (shop_id,),
            ).fetchone()[0]
            cur = conn.execute(
                """
                INSERT INTO shelves (shop_id, name, sort_order, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (shop_id, cleaned, next_order, now),
            )
            row = conn.execute(
                """
                SELECT id, shop_id, name, sort_order, created_at
                FROM shelves WHERE id = ?
                """,
                (cur.lastrowid,),
            ).fetchone()
        return dict(row)

    def update_shelf(self, shelf_id: int, *, name: Any) -> dict[str, Any]:
        cleaned = self._clean_name(name, "Nazwa półki")
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE shelves SET name = ? WHERE id = ?",
                (cleaned, shelf_id),
            )
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanej półki.")
            row = conn.execute(
                """
                SELECT id, shop_id, name, sort_order, created_at
                FROM shelves WHERE id = ?
                """,
                (shelf_id,),
            ).fetchone()
        return dict(row)

    def delete_shelf(self, shelf_id: int) -> None:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM shelves WHERE id = ?", (shelf_id,))
            if cur.rowcount == 0:
                raise NotFoundError("Nie znaleziono wskazanej półki.")

    def merge_shelves(self, source_shelf_id: int, target_shelf_id: Any) -> dict[str, Any]:
        if not isinstance(target_shelf_id, int) or isinstance(target_shelf_id, bool):
            raise ValidationError("Nieprawidłowy identyfikator półki docelowej.")
        if source_shelf_id == target_shelf_id:
            raise ValidationError("Półka źródłowa i docelowa muszą być różne.")

        with self._connect() as conn:
            src = conn.execute(
                "SELECT id, shop_id FROM shelves WHERE id = ?", (source_shelf_id,)
            ).fetchone()
            if not src:
                raise NotFoundError("Nie znaleziono półki źródłowej.")

            dst = conn.execute(
                "SELECT id, shop_id FROM shelves WHERE id = ?", (target_shelf_id,)
            ).fetchone()
            if not dst:
                raise NotFoundError("Nie znaleziono półki docelowej.")

            if src["shop_id"] != dst["shop_id"]:
                raise ValidationError("Można scalać wyłącznie półki należące do tego samego sklepu.")

            cur = conn.execute(
                "UPDATE article_shelves SET shelf_id = ? WHERE shelf_id = ?",
                (target_shelf_id, source_shelf_id),
            )
            moved_articles = cur.rowcount

            conn.execute("DELETE FROM shelves WHERE id = ?", (source_shelf_id,))

            remaining = conn.execute(
                """
                SELECT id FROM shelves
                WHERE shop_id = ?
                ORDER BY sort_order ASC, id ASC
                """,
                (src["shop_id"],),
            ).fetchall()
            for idx, row in enumerate(remaining):
                conn.execute(
                    "UPDATE shelves SET sort_order = ? WHERE id = ?",
                    (idx, row["id"]),
                )

        return {
            "target_shelf_id": target_shelf_id,
            "moved_articles": moved_articles,
        }

    def reorder_shelves(self, shop_id: Any, ids: Any) -> None:
        if not isinstance(shop_id, int) or isinstance(shop_id, bool):
            raise ValidationError("Nieprawidłowy identyfikator sklepu.")
        ordered_ids = self._validate_id_list(ids, "ids")
        with self._connect() as conn:
            shop_exists = conn.execute(
                "SELECT 1 FROM shops WHERE id = ?", (shop_id,)
            ).fetchone()
            if not shop_exists:
                raise NotFoundError("Nie znaleziono wskazanego sklepu.")
            existing = {
                row["id"]
                for row in conn.execute(
                    "SELECT id FROM shelves WHERE shop_id = ?", (shop_id,)
                ).fetchall()
            }
            self._ensure_exact_ids(ordered_ids, existing, "półek w sklepie")
            for idx, shelf_id in enumerate(ordered_ids):
                conn.execute(
                    "UPDATE shelves SET sort_order = ? WHERE id = ? AND shop_id = ?",
                    (idx, shelf_id, shop_id),
                )

    def set_article_shelf(
        self, article_id: int, shop_id: Any, shelf_id: Any
    ) -> None:
        if not isinstance(shop_id, int) or isinstance(shop_id, bool):
            raise ValidationError("Nieprawidłowy identyfikator sklepu.")
        if shelf_id is not None and (
            not isinstance(shelf_id, int) or isinstance(shelf_id, bool)
        ):
            raise ValidationError("Nieprawidłowy identyfikator półki.")

        with self._connect() as conn:
            article_exists = conn.execute(
                "SELECT 1 FROM articles WHERE id = ?", (article_id,)
            ).fetchone()
            if not article_exists:
                raise NotFoundError("Nie znaleziono wskazanego artykułu.")

            shop_exists = conn.execute(
                "SELECT 1 FROM shops WHERE id = ?", (shop_id,)
            ).fetchone()
            if not shop_exists:
                raise NotFoundError("Nie znaleziono wskazanego sklepu.")

            if shelf_id is None:
                conn.execute(
                    "DELETE FROM article_shelves WHERE article_id = ? AND shop_id = ?",
                    (article_id, shop_id),
                )
            else:
                shelf_row = conn.execute(
                    "SELECT shop_id FROM shelves WHERE id = ?", (shelf_id,)
                ).fetchone()
                if not shelf_row:
                    raise NotFoundError("Nie znaleziono wskazanej półki.")
                if shelf_row["shop_id"] != shop_id:
                    raise ValidationError("Wybrana półka nie należy do wskazanego sklepu.")
                conn.execute(
                    """
                    INSERT INTO article_shelves (article_id, shop_id, shelf_id)
                    VALUES (?, ?, ?)
                    ON CONFLICT(article_id, shop_id) DO UPDATE SET shelf_id = excluded.shelf_id
                    """,
                    (article_id, shop_id, shelf_id),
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
