#!/usr/bin/env python3
"""Local HTTP server for the home-location shopping list application."""

from __future__ import annotations

import argparse
import json
import mimetypes
import re
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from db import UNSET, NotFoundError, ShoppingDB, ValidationError

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_STATIC_DIR = BASE_DIR / "static"
DEFAULT_DB_PATH = BASE_DIR / "zakupy.db"

MAX_BODY_BYTES = 1_048_576  # 1 MiB


class ShoppingHTTPServer(ThreadingHTTPServer):
    """ThreadingHTTPServer carrying DB and static directory references."""

    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        db: ShoppingDB,
        static_dir: Path,
        quiet: bool = False,
    ) -> None:
        self.db = db
        self.static_dir = static_dir.resolve()
        self.quiet = quiet
        super().__init__(server_address, ShoppingRequestHandler)


class ShoppingRequestHandler(BaseHTTPRequestHandler):
    """Serves static frontend assets and the JSON REST API."""

    server: ShoppingHTTPServer

    def log_message(self, format: str, *args: Any) -> None:
        if not self.server.quiet:
            super().log_message(format, *args)

    def _send_json(self, status: HTTPStatus, payload: Any) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _send_empty(self, status: HTTPStatus = HTTPStatus.NO_CONTENT) -> None:
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()

    def _read_json_body(self) -> dict[str, Any]:
        length_header = self.headers.get("Content-Length")
        if not length_header:
            return {}
        try:
            length = int(length_header)
        except ValueError as exc:
            raise ValidationError("Nieprawidłowy nagłówek Content-Length.") from exc
        if length < 0 or length > MAX_BODY_BYTES:
            raise ValidationError("Treść żądania przekracza dozwolony rozmiar.")
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValidationError("Nieprawidłowy format JSON.") from exc
        if not isinstance(data, dict):
            raise ValidationError("Oczekiwano obiektu JSON.")
        return data

    def _serve_static(self, url_path: str) -> None:
        rel_path = "index.html" if url_path in ("", "/") else url_path.lstrip("/")
        candidate = (self.server.static_dir / rel_path).resolve()
        try:
            candidate.relative_to(self.server.static_dir)
        except ValueError:
            self._send_json(HTTPStatus.FORBIDDEN, {"error": "Zabroniona ścieżka."})
            return

        if not candidate.is_file():
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Nie znaleziono pliku."})
            return

        content_type, _ = mimetypes.guess_type(str(candidate))
        if not content_type:
            content_type = "application/octet-stream"
        if content_type.startswith("text/") or content_type in (
            "application/javascript",
            "application/json",
            "image/svg+xml",
        ):
            content_type = f"{content_type}; charset=utf-8"

        data = candidate.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def _dispatch(self, method: str) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if not path.startswith("/api/"):
            if method == "GET":
                self._serve_static(path)
                return
            self._send_json(HTTPStatus.METHOD_NOT_ALLOWED, {"error": "Metoda niedozwolona."})
            return

        try:
            self._handle_api(method, path)
        except ValidationError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
        except NotFoundError as exc:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
        except Exception as exc:  # pragma: no cover - defensive fallback
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Wewnętrzny błąd serwera: {exc}"},
            )

    def _handle_api(self, method: str, path: str) -> None:
        db = self.server.db

        # Full state
        if path == "/api/state" and method == "GET":
            self._send_json(HTTPStatus.OK, db.get_state())
            return

        # Shopping lists collection
        if path == "/api/lists":
            if method == "POST":
                body = self._read_json_body()
                created = db.create_list(body.get("name"))
                self._send_json(HTTPStatus.CREATED, created)
                return

        if path == "/api/lists/reorder" and method == "POST":
            body = self._read_json_body()
            db.reorder_lists(body.get("ids"))
            self._send_json(HTTPStatus.OK, {"ok": True})
            return

        m = re.fullmatch(r"/api/lists/(\d+)", path)
        if m:
            list_id = int(m.group(1))
            if method == "PATCH":
                body = self._read_json_body()
                updated = db.update_list(
                    list_id,
                    name=body.get("name") if "name" in body else None,
                    extra_notes=body.get("extra_notes") if "extra_notes" in body else None,
                    shop_id=body.get("shop_id") if "shop_id" in body else UNSET,
                )
                self._send_json(HTTPStatus.OK, updated)
                return
            if method == "DELETE":
                db.delete_list(list_id)
                self._send_empty()
                return

        m = re.fullmatch(r"/api/lists/(\d+)/selections/toggle", path)
        if m and method == "POST":
            list_id = int(m.group(1))
            body = self._read_json_body()
            db.set_selection(
                list_id,
                body.get("article_id"),
                body.get("checked"),
                variant_id=body.get("variant_id") if "variant_id" in body else UNSET,
            )
            self._send_json(HTTPStatus.OK, {"ok": True})
            return

        m = re.fullmatch(r"/api/lists/(\d+)/selections", path)
        if m and method == "DELETE":
            list_id = int(m.group(1))
            db.clear_selections(list_id)
            self._send_empty()
            return

        # Locations collection
        if path == "/api/locations" and method == "POST":
            body = self._read_json_body()
            created = db.create_location(body.get("name"))
            self._send_json(HTTPStatus.CREATED, created)
            return

        if path == "/api/locations/reorder" and method == "POST":
            body = self._read_json_body()
            db.reorder_locations(body.get("ids"))
            self._send_json(HTTPStatus.OK, {"ok": True})
            return

        m = re.fullmatch(r"/api/locations/(\d+)", path)
        if m:
            location_id = int(m.group(1))
            if method == "PATCH":
                body = self._read_json_body()
                updated = db.update_location(location_id, name=body.get("name"))
                self._send_json(HTTPStatus.OK, updated)
                return
            if method == "DELETE":
                db.delete_location(location_id)
                self._send_empty()
                return

        # Articles collection
        if path == "/api/articles" and method == "POST":
            body = self._read_json_body()
            created = db.create_article(body.get("location_id"), body.get("name"))
            self._send_json(HTTPStatus.CREATED, created)
            return

        if path == "/api/articles/reorder" and method == "POST":
            body = self._read_json_body()
            db.reorder_articles(body.get("location_id"), body.get("ids"))
            self._send_json(HTTPStatus.OK, {"ok": True})
            return

        m = re.fullmatch(r"/api/articles/(\d+)", path)
        if m:
            article_id = int(m.group(1))
            if method == "PATCH":
                body = self._read_json_body()
                updated = db.update_article(
                    article_id,
                    name=body.get("name") if "name" in body else None,
                    location_id=body.get("location_id") if "location_id" in body else None,
                )
                self._send_json(HTTPStatus.OK, updated)
                return
            if method == "DELETE":
                db.delete_article(article_id)
                self._send_empty()
                return

        m = re.fullmatch(r"/api/articles/(\d+)/shelf", path)
        if m and method == "POST":
            article_id = int(m.group(1))
            body = self._read_json_body()
            db.set_article_shelf(
                article_id,
                body.get("shop_id"),
                body.get("shelf_id") if "shelf_id" in body else None,
            )
            self._send_json(HTTPStatus.OK, {"ok": True})
            return

        m = re.fullmatch(r"/api/articles/(\d+)/variants", path)
        if m:
            article_id = int(m.group(1))
            if method == "POST":
                body = self._read_json_body()
                created = db.create_article_variant(article_id, body.get("label"))
                self._send_json(HTTPStatus.CREATED, created)
                return
            if method == "PUT":
                body = self._read_json_body()
                updated = db.sync_article_variants(article_id, body.get("variants"))
                self._send_json(HTTPStatus.OK, {"variants": updated})
                return

        # Shops collection
        if path == "/api/shops" and method == "POST":
            body = self._read_json_body()
            created = db.create_shop(body.get("name"))
            self._send_json(HTTPStatus.CREATED, created)
            return

        if path == "/api/shops/reorder" and method == "POST":
            body = self._read_json_body()
            db.reorder_shops(body.get("ids"))
            self._send_json(HTTPStatus.OK, {"ok": True})
            return

        m = re.fullmatch(r"/api/shops/(\d+)/clone", path)
        if m and method == "POST":
            shop_id = int(m.group(1))
            body = self._read_json_body()
            cloned = db.clone_shop(
                shop_id,
                body.get("name"),
                copy_assignments=body.get("copy_assignments", True),
            )
            self._send_json(HTTPStatus.CREATED, cloned)
            return

        m = re.fullmatch(r"/api/shops/(\d+)", path)
        if m:
            shop_id = int(m.group(1))
            if method == "PATCH":
                body = self._read_json_body()
                updated = db.update_shop(shop_id, name=body.get("name"))
                self._send_json(HTTPStatus.OK, updated)
                return
            if method == "DELETE":
                db.delete_shop(shop_id)
                self._send_empty()
                return

        # Shelves collection
        if path == "/api/shelves" and method == "POST":
            body = self._read_json_body()
            created = db.create_shelf(body.get("shop_id"), body.get("name"))
            self._send_json(HTTPStatus.CREATED, created)
            return

        if path == "/api/shelves/reorder" and method == "POST":
            body = self._read_json_body()
            db.reorder_shelves(body.get("shop_id"), body.get("ids"))
            self._send_json(HTTPStatus.OK, {"ok": True})
            return

        m = re.fullmatch(r"/api/shelves/(\d+)/merge", path)
        if m and method == "POST":
            shelf_id = int(m.group(1))
            body = self._read_json_body()
            result = db.merge_shelves(shelf_id, body.get("target_shelf_id"))
            self._send_json(HTTPStatus.OK, result)
            return

        m = re.fullmatch(r"/api/shelves/(\d+)", path)
        if m:
            shelf_id = int(m.group(1))
            if method == "PATCH":
                body = self._read_json_body()
                updated = db.update_shelf(shelf_id, name=body.get("name"))
                self._send_json(HTTPStatus.OK, updated)
                return
            if method == "DELETE":
                db.delete_shelf(shelf_id)
                self._send_empty()
                return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Nieznany punkt końcowy API."})

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_PUT(self) -> None:
        self._dispatch("PUT")

    def do_PATCH(self) -> None:
        self._dispatch("PATCH")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")


def create_server(
    host: str = "127.0.0.1",
    port: int = 8000,
    db_path: str | Path = DEFAULT_DB_PATH,
    static_dir: str | Path = DEFAULT_STATIC_DIR,
    quiet: bool = False,
) -> ShoppingHTTPServer:
    db = ShoppingDB(db_path)
    return ShoppingHTTPServer((host, port), db=db, static_dir=Path(static_dir), quiet=quiet)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Lokalna aplikacja do zarządzania listami zakupów wg lokalizacji w domu."
    )
    parser.add_argument("--host", default="127.0.0.1", help="Adres nasłuchiwania (domyślnie 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Port serwera HTTP (domyślnie 8000)")
    parser.add_argument(
        "--db",
        default=str(DEFAULT_DB_PATH),
        help="Ścieżka do pliku bazy danych SQLite (domyślnie zakupy.db)",
    )
    args = parser.parse_args()

    server = create_server(host=args.host, port=args.port, db_path=args.db)
    print(f"Zakupy Domowe działają pod adresem: http://{args.host}:{args.port}")
    print(f"Baza danych SQLite: {Path(args.db).resolve()}")
    print("Naciśnij Ctrl+C, aby zatrzymać serwer.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nZamykanie serwera...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
