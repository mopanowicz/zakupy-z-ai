"""Unit and integration tests for the home-location shopping list app."""

from __future__ import annotations

import json
import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from db import NotFoundError, ShoppingDB, ValidationError
from server import create_server


class TestShoppingDB(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "test.db"
        self.db = ShoppingDB(self.db_path)

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def test_initial_state_has_default_list_and_empty_catalog(self) -> None:
        state = self.db.get_state()
        self.assertEqual(len(state["lists"]), 1)
        self.assertEqual(state["lists"][0]["name"], "Lista główna")
        self.assertEqual(state["locations"], [])
        self.assertEqual(state["articles"], [])
        self.assertEqual(state["selections"][str(state["lists"][0]["id"])], [])

    def test_shared_catalog_with_independent_lists(self) -> None:
        list1 = self.db.get_state()["lists"][0]
        list2 = self.db.create_list("Weekend")

        loc_fridge = self.db.create_location("Lodówka")
        loc_pantry = self.db.create_location("Spiżarka")

        milk = self.db.create_article(loc_fridge["id"], "Mleko")
        butter = self.db.create_article(loc_fridge["id"], "Masło")
        rice = self.db.create_article(loc_pantry["id"], "Ryż")

        self.db.set_selection(list1["id"], milk["id"], True)
        self.db.set_selection(list1["id"], rice["id"], True)
        self.db.set_selection(list2["id"], butter["id"], True)

        self.db.update_list(list1["id"], extra_notes="Baterie AA\nŻarówka")
        self.db.update_list(list2["id"], extra_notes="Węgiel drzewny")

        state = self.db.get_state()
        self.assertEqual(
            set(state["selections"][str(list1["id"])]),
            {milk["id"], rice["id"]},
        )
        self.assertEqual(
            set(state["selections"][str(list2["id"])]),
            {butter["id"]},
        )
        lists_by_id = {item["id"]: item for item in state["lists"]}
        self.assertEqual(lists_by_id[list1["id"]]["extra_notes"], "Baterie AA\nŻarówka")
        self.assertEqual(lists_by_id[list2["id"]]["extra_notes"], "Węgiel drzewny")

    def test_reordering_lists_locations_and_articles(self) -> None:
        l1 = self.db.get_state()["lists"][0]
        l2 = self.db.create_list("Lista B")
        l3 = self.db.create_list("Lista C")
        self.db.reorder_lists([l3["id"], l1["id"], l2["id"]])

        loc1 = self.db.create_location("Szafka nad zlewem")
        loc2 = self.db.create_location("Zamrażarka")
        loc3 = self.db.create_location("Na zamrażarce")
        self.db.reorder_locations([loc2["id"], loc3["id"], loc1["id"]])

        a1 = self.db.create_article(loc2["id"], "Groszek")
        a2 = self.db.create_article(loc2["id"], "Pierogi")
        a3 = self.db.create_article(loc2["id"], "Lody")
        self.db.reorder_articles(loc2["id"], [a3["id"], a1["id"], a2["id"]])

        state = self.db.get_state()
        self.assertEqual([x["id"] for x in state["lists"]], [l3["id"], l1["id"], l2["id"]])
        self.assertEqual([x["id"] for x in state["locations"]], [loc2["id"], loc3["id"], loc1["id"]])
        loc2_articles = [x["id"] for x in state["articles"] if x["location_id"] == loc2["id"]]
        self.assertEqual(loc2_articles, [a3["id"], a1["id"], a2["id"]])

    def test_move_article_between_locations_and_cascade_deletes(self) -> None:
        list1 = self.db.get_state()["lists"][0]
        loc1 = self.db.create_location("Lodówka")
        loc2 = self.db.create_location("Spiżarka")
        art1 = self.db.create_article(loc1["id"], "Dżem")
        art2 = self.db.create_article(loc1["id"], "Jogurt")

        self.db.set_selection(list1["id"], art1["id"], True)
        self.db.set_selection(list1["id"], art2["id"], True)

        # Move art1 to loc2
        updated = self.db.update_article(art1["id"], name="Dżem truskawkowy", location_id=loc2["id"])
        self.assertEqual(updated["location_id"], loc2["id"])
        self.assertEqual(updated["name"], "Dżem truskawkowy")

        # Deleting loc1 cascades art2 and its selection, but leaves art1 intact
        self.db.delete_location(loc1["id"])
        state = self.db.get_state()
        self.assertEqual([loc["id"] for loc in state["locations"]], [loc2["id"]])
        self.assertEqual([art["id"] for art in state["articles"]], [art1["id"]])
        self.assertEqual(state["selections"][str(list1["id"])], [art1["id"]])

    def test_validation_and_not_found_errors(self) -> None:
        with self.assertRaises(ValidationError):
            self.db.create_location("   ")
        with self.assertRaises(NotFoundError):
            self.db.update_location(9999, name="Nowa")
        with self.assertRaises(NotFoundError):
            self.db.create_article(9999, "Chleb")
        with self.assertRaises(ValidationError):
            self.db.reorder_locations([1, 1])

    def test_shops_shelves_and_article_assignments(self) -> None:
        list1 = self.db.get_state()["lists"][0]
        loc = self.db.create_location("Lodówka")
        milk = self.db.create_article(loc["id"], "Mleko")
        bread = self.db.create_article(loc["id"], "Chleb")

        biedronka = self.db.create_shop("Biedronka")
        lidl = self.db.create_shop("Lidl")
        self.db.reorder_shops([lidl["id"], biedronka["id"]])

        sh_bread = self.db.create_shelf(biedronka["id"], "Pieczywo")
        sh_dairy = self.db.create_shelf(biedronka["id"], "Nabiał")
        sh_lidl_dairy = self.db.create_shelf(lidl["id"], "Chłodnia")
        self.db.reorder_shelves(biedronka["id"], [sh_dairy["id"], sh_bread["id"]])

        # Assign per shop independently
        self.db.set_article_shelf(milk["id"], biedronka["id"], sh_dairy["id"])
        self.db.set_article_shelf(milk["id"], lidl["id"], sh_lidl_dairy["id"])
        self.db.set_article_shelf(bread["id"], biedronka["id"], sh_bread["id"])

        # Reassigning within same shop replaces previous shelf
        self.db.set_article_shelf(bread["id"], biedronka["id"], sh_dairy["id"])

        # Cross-shop shelf assignment must fail
        with self.assertRaises(ValidationError):
            self.db.set_article_shelf(milk["id"], biedronka["id"], sh_lidl_dairy["id"])

        # Attach shop to list
        updated_list = self.db.update_list(list1["id"], shop_id=biedronka["id"])
        self.assertEqual(updated_list["shop_id"], biedronka["id"])

        state = self.db.get_state()
        self.assertEqual([s["id"] for s in state["shops"]], [lidl["id"], biedronka["id"]])
        biedronka_shelves = [sh["id"] for sh in state["shelves"] if sh["shop_id"] == biedronka["id"]]
        self.assertEqual(biedronka_shelves, [sh_dairy["id"], sh_bread["id"]])
        self.assertEqual(
            state["article_shelves"][str(biedronka["id"])],
            {str(milk["id"]): sh_dairy["id"], str(bread["id"]): sh_dairy["id"]},
        )
        self.assertEqual(
            state["article_shelves"][str(lidl["id"])],
            {str(milk["id"]): sh_lidl_dairy["id"]},
        )

        # Unassign one article
        self.db.set_article_shelf(bread["id"], biedronka["id"], None)
        state = self.db.get_state()
        self.assertNotIn(str(bread["id"]), state["article_shelves"][str(biedronka["id"])])

        # Deleting shelf removes assignments but preserves articles
        self.db.delete_shelf(sh_dairy["id"])
        state = self.db.get_state()
        self.assertEqual(state["article_shelves"][str(biedronka["id"])], {})
        self.assertEqual(len(state["articles"]), 2)

        # Deleting shop sets shopping_lists.shop_id to NULL and preserves list + articles
        self.db.delete_shop(biedronka["id"])
        state = self.db.get_state()
        self.assertIsNone(state["lists"][0]["shop_id"])
        self.assertEqual([s["id"] for s in state["shops"]], [lidl["id"]])
        self.assertEqual(len(state["articles"]), 2)

    def test_migrates_legacy_database_without_shop_id(self) -> None:
        legacy_path = Path(self.tmpdir.name) / "legacy.db"
        conn = sqlite3.connect(legacy_path)
        try:
            with conn:
                conn.executescript(
                    """
                CREATE TABLE shopping_lists (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    extra_notes TEXT NOT NULL DEFAULT '',
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE locations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE articles (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    location_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    sort_order INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
                );
                CREATE TABLE list_selections (
                    list_id INTEGER NOT NULL,
                    article_id INTEGER NOT NULL,
                    selected_at TEXT NOT NULL,
                    PRIMARY KEY (list_id, article_id),
                    FOREIGN KEY (list_id) REFERENCES shopping_lists(id) ON DELETE CASCADE,
                    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
                );
                INSERT INTO shopping_lists (name, extra_notes, sort_order, created_at, updated_at)
                VALUES ('Stara lista', 'Notatka', 0, '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00');
                INSERT INTO locations (name, sort_order, created_at)
                VALUES ('Spiżarka', 0, '2026-01-01T00:00:00+00:00');
                INSERT INTO articles (location_id, name, sort_order, created_at)
                VALUES (1, 'Mąka', 0, '2026-01-01T00:00:00+00:00');
                INSERT INTO list_selections (list_id, article_id, selected_at)
                VALUES (1, 1, '2026-01-01T00:00:00+00:00');
                """
                )
        finally:
            conn.close()

        migrated = ShoppingDB(legacy_path)
        state = migrated.get_state()
        self.assertEqual(state["lists"][0]["name"], "Stara lista")
        self.assertEqual(state["lists"][0]["extra_notes"], "Notatka")
        self.assertIsNone(state["lists"][0]["shop_id"])
        self.assertEqual(state["selections"]["1"], [1])

        shop = migrated.create_shop("Lidl")
        migrated.update_list(1, shop_id=shop["id"])
        self.assertEqual(migrated.get_state()["lists"][0]["shop_id"], shop["id"])
        migrated.delete_shop(shop["id"])
        self.assertIsNone(migrated.get_state()["lists"][0]["shop_id"])

    def test_clone_shop_and_merge_shelves(self) -> None:
        loc = self.db.create_location("Spiżarka")
        a1 = self.db.create_article(loc["id"], "Czekolada gorzka")
        a2 = self.db.create_article(loc["id"], "Herbatniki")
        a3 = self.db.create_article(loc["id"], "Mleko")

        src_shop = self.db.create_shop("Sklep A")
        sh1 = self.db.create_shelf(src_shop["id"], "Słodycze")
        sh2 = self.db.create_shelf(src_shop["id"], "Czekolady")
        sh3 = self.db.create_shelf(src_shop["id"], "Nabiał")
        self.db.set_article_shelf(a1["id"], src_shop["id"], sh2["id"])
        self.db.set_article_shelf(a2["id"], src_shop["id"], sh1["id"])
        self.db.set_article_shelf(a3["id"], src_shop["id"], sh3["id"])

        # Clone with assignments
        cloned = self.db.clone_shop(src_shop["id"], "Sklep B", copy_assignments=True)
        self.assertEqual(cloned["name"], "Sklep B")
        self.assertEqual(cloned["shelves_copied"], 3)
        self.assertEqual(cloned["assignments_copied"], 3)

        # Clone without assignments
        cloned_empty = self.db.clone_shop(src_shop["id"], "Sklep C", copy_assignments=False)
        self.assertEqual(cloned_empty["shelves_copied"], 3)
        self.assertEqual(cloned_empty["assignments_copied"], 0)

        state = self.db.get_state()
        cloned_shelves = [s for s in state["shelves"] if s["shop_id"] == cloned["id"]]
        self.assertEqual([s["name"] for s in cloned_shelves], ["Słodycze", "Czekolady", "Nabiał"])
        self.assertEqual(len(state["article_shelves"][str(cloned["id"])]), 3)
        self.assertEqual(state["article_shelves"][str(cloned_empty["id"])], {})

        # Cross-shop merge and self-merge must fail
        with self.assertRaises(ValidationError):
            self.db.merge_shelves(sh2["id"], sh2["id"])
        with self.assertRaises(ValidationError):
            self.db.merge_shelves(sh2["id"], cloned_shelves[0]["id"])

        # Merge sh2 ("Czekolady") into sh1 ("Słodycze")
        merge_res = self.db.merge_shelves(sh2["id"], sh1["id"])
        self.assertEqual(merge_res["moved_articles"], 1)
        self.assertEqual(merge_res["target_shelf_id"], sh1["id"])

        state = self.db.get_state()
        src_shelves = [s for s in state["shelves"] if s["shop_id"] == src_shop["id"]]
        self.assertEqual([s["name"] for s in src_shelves], ["Słodycze", "Nabiał"])
        self.assertEqual([s["sort_order"] for s in src_shelves], [0, 1])
        self.assertEqual(state["article_shelves"][str(src_shop["id"])][str(a1["id"])], sh1["id"])
        self.assertEqual(state["article_shelves"][str(src_shop["id"])][str(a2["id"])], sh1["id"])
        self.assertEqual(state["article_shelves"][str(src_shop["id"])][str(a3["id"])], sh3["id"])

    def test_article_variants_and_selection_variants(self) -> None:
        list1 = self.db.get_state()["lists"][0]
        list2 = self.db.create_list("Weekend")
        loc = self.db.create_location("Lodówka")
        butter = self.db.create_article(loc["id"], "Masło")
        milk = self.db.create_article(loc["id"], "Mleko")

        v1 = self.db.create_article_variant(butter["id"], "x1")
        v2 = self.db.create_article_variant(butter["id"], "x2")
        mv1 = self.db.create_article_variant(milk["id"], "x4")

        # Duplicate variant label fails
        with self.assertRaises(ValidationError):
            self.db.create_article_variant(butter["id"], "x1")

        # Cross-article variant fails
        with self.assertRaises(ValidationError):
            self.db.set_selection(list1["id"], butter["id"], True, variant_id=mv1["id"])

        # Independent variant selections per list
        self.db.set_selection(list1["id"], butter["id"], True, variant_id=v2["id"])
        self.db.set_selection(list2["id"], butter["id"], True, variant_id=v1["id"])

        state = self.db.get_state()
        self.assertEqual(state["selection_variants"][str(list1["id"])], {str(butter["id"]): v2["id"]})
        self.assertEqual(state["selection_variants"][str(list2["id"])], {str(butter["id"]): v1["id"]})

        # Sync variants: rename v2, reorder, add v3, delete v1 -> list2 keeps article checked with NULL variant, list1 keeps v2!
        synced = self.db.sync_article_variants(
            butter["id"],
            [
                {"id": v2["id"], "label": "2 kostki"},
                {"label": "3 kostki"},
            ],
        )
        self.assertEqual([v["label"] for v in synced], ["2 kostki", "3 kostki"])
        self.assertEqual(synced[0]["id"], v2["id"])

        state = self.db.get_state()
        self.assertEqual(state["selection_variants"][str(list1["id"])], {str(butter["id"]): v2["id"]})
        self.assertEqual(state["selections"][str(list2["id"])], [butter["id"]])
        self.assertEqual(state["selection_variants"][str(list2["id"])], {})

        # Clearing variant while keeping checked
        self.db.set_selection(list1["id"], butter["id"], True, variant_id=None)
        state = self.db.get_state()
        self.assertEqual(state["selections"][str(list1["id"])], [butter["id"]])
        self.assertEqual(state["selection_variants"][str(list1["id"])], {})


class TestShoppingHTTPAPI(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "api_test.db"
        self.server = create_server(host="127.0.0.1", port=0, db_path=self.db_path, quiet=True)
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.tmpdir.cleanup()

    def _request(self, method: str, path: str, body: dict | None = None) -> tuple[int, object]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {"Content-Type": "application/json"} if body is not None else {}
        req = Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        try:
            with urlopen(req, timeout=5) as resp:
                raw = resp.read().decode("utf-8")
                if not raw:
                    return resp.status, None
                content_type = resp.headers.get("Content-Type", "")
                if "application/json" in content_type:
                    return resp.status, json.loads(raw)
                return resp.status, raw
        except HTTPError as err:
            with err:
                raw = err.read().decode("utf-8")
                return err.code, json.loads(raw) if raw else None

    def test_static_frontend_served(self) -> None:
        status, html = self._request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("Zakupy Domowe", html)
        self.assertIn("Lokalizacje w domu", html)
        self.assertIn('href="/favicon.ico"', html)

        status_js, js = self._request("GET", "/app.js")
        self.assertEqual(status_js, 200)
        self.assertIn("/api/state", js)

        with urlopen(f"{self.base_url}/favicon.ico", timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            ico_bytes = resp.read()
            self.assertTrue(ico_bytes.startswith(b"\x00\x00\x01\x00"))

    def test_end_to_end_api_workflow(self) -> None:
        status, state = self._request("GET", "/api/state")
        self.assertEqual(status, 200)
        list1_id = state["lists"][0]["id"]

        # Create location
        status, loc = self._request("POST", "/api/locations", {"name": "Szafka nad zlewem"})
        self.assertEqual(status, 201)

        # Create articles
        status, a1 = self._request("POST", "/api/articles", {"location_id": loc["id"], "name": "Płyn do naczyń"})
        self.assertEqual(status, 201)
        status, a2 = self._request("POST", "/api/articles", {"location_id": loc["id"], "name": "Gąbki"})
        self.assertEqual(status, 201)

        # Toggle selection
        status, _ = self._request(
            "POST",
            f"/api/lists/{list1_id}/selections/toggle",
            {"article_id": a1["id"], "checked": True},
        )
        self.assertEqual(status, 200)

        # Update extra notes
        status, updated_list = self._request(
            "PATCH",
            f"/api/lists/{list1_id}",
            {"extra_notes": "Ręcznik papierowy"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated_list["extra_notes"], "Ręcznik papierowy")

        # Reorder articles
        status, _ = self._request(
            "POST",
            "/api/articles/reorder",
            {"location_id": loc["id"], "ids": [a2["id"], a1["id"]]},
        )
        self.assertEqual(status, 200)

        # Verify persisted state
        status, state = self._request("GET", "/api/state")
        self.assertEqual(status, 200)
        self.assertEqual([a["id"] for a in state["articles"]], [a2["id"], a1["id"]])
        self.assertEqual(state["selections"][str(list1_id)], [a1["id"]])

        # Clear selections
        status, _ = self._request("DELETE", f"/api/lists/{list1_id}/selections")
        self.assertEqual(status, 204)

        status, state = self._request("GET", "/api/state")
        self.assertEqual(state["selections"][str(list1_id)], [])

    def test_error_handling_and_path_traversal(self) -> None:
        status, err = self._request("POST", "/api/locations", {"name": ""})
        self.assertEqual(status, 400)
        self.assertIn("error", err)

        status, _ = self._request("DELETE", "/api/articles/99999")
        self.assertEqual(status, 404)

        status, _ = self._request("GET", "/../server.py")
        self.assertIn(status, (403, 404))

    def test_shops_and_shelves_api_workflow(self) -> None:
        status, state = self._request("GET", "/api/state")
        self.assertEqual(status, 200)
        list1_id = state["lists"][0]["id"]

        _, loc = self._request("POST", "/api/locations", {"name": "Lodówka"})
        _, art1 = self._request("POST", "/api/articles", {"location_id": loc["id"], "name": "Ser"})
        _, art2 = self._request("POST", "/api/articles", {"location_id": loc["id"], "name": "Masło"})

        status, shop = self._request("POST", "/api/shops", {"name": "Biedronka"})
        self.assertEqual(status, 201)
        status, shop2 = self._request("POST", "/api/shops", {"name": "Lidl"})
        self.assertEqual(status, 201)

        status, updated_shop = self._request("PATCH", f"/api/shops/{shop['id']}", {"name": "Biedronka Centrum"})
        self.assertEqual(status, 200)
        self.assertEqual(updated_shop["name"], "Biedronka Centrum")

        status, _ = self._request("POST", "/api/shops/reorder", {"ids": [shop2["id"], shop["id"]]})
        self.assertEqual(status, 200)

        status, sh1 = self._request("POST", "/api/shelves", {"shop_id": shop["id"], "name": "Nabiał"})
        self.assertEqual(status, 201)
        status, sh2 = self._request("POST", "/api/shelves", {"shop_id": shop["id"], "name": "Pieczywo"})
        self.assertEqual(status, 201)

        status, updated_sh = self._request("PATCH", f"/api/shelves/{sh2['id']}", {"name": "Wypieki"})
        self.assertEqual(status, 200)
        self.assertEqual(updated_sh["name"], "Wypieki")

        status, _ = self._request(
            "POST",
            "/api/shelves/reorder",
            {"shop_id": shop["id"], "ids": [sh2["id"], sh1["id"]]},
        )
        self.assertEqual(status, 200)

        status, _ = self._request(
            "POST",
            f"/api/articles/{art1['id']}/shelf",
            {"shop_id": shop["id"], "shelf_id": sh1["id"]},
        )
        self.assertEqual(status, 200)

        # Assign shop to shopping list
        status, updated_list = self._request(
            "PATCH",
            f"/api/lists/{list1_id}",
            {"shop_id": shop["id"]},
        )
        self.assertEqual(status, 200)
        self.assertEqual(updated_list["shop_id"], shop["id"])

        status, state = self._request("GET", "/api/state")
        self.assertEqual(status, 200)
        self.assertEqual([s["id"] for s in state["shops"]], [shop2["id"], shop["id"]])
        self.assertEqual([sh["id"] for sh in state["shelves"]], [sh2["id"], sh1["id"]])
        self.assertEqual(state["article_shelves"][str(shop["id"])], {str(art1["id"]): sh1["id"]})

        # Unassign article and clear list shop
        status, _ = self._request(
            "POST",
            f"/api/articles/{art1['id']}/shelf",
            {"shop_id": shop["id"], "shelf_id": None},
        )
        self.assertEqual(status, 200)
        status, updated_list = self._request(
            "PATCH",
            f"/api/lists/{list1_id}",
            {"shop_id": None},
        )
        self.assertEqual(status, 200)
        self.assertIsNone(updated_list["shop_id"])

        # Delete shelf and shop
        status, _ = self._request("DELETE", f"/api/shelves/{sh1['id']}")
        self.assertEqual(status, 204)
        status, _ = self._request("DELETE", f"/api/shops/{shop['id']}")
        self.assertEqual(status, 204)

        # Invalid shop_id returns 404
        status, _ = self._request("PATCH", f"/api/lists/{list1_id}", {"shop_id": 99999})
        self.assertEqual(status, 404)
        self.assertIsNotNone(art2["id"])

    def test_clone_shop_and_merge_shelves_api(self) -> None:
        _, loc = self._request("POST", "/api/locations", {"name": "Spiżarka"})
        _, art1 = self._request("POST", "/api/articles", {"location_id": loc["id"], "name": "Czekolada"})
        _, art2 = self._request("POST", "/api/articles", {"location_id": loc["id"], "name": "Wafle"})

        _, shop = self._request("POST", "/api/shops", {"name": "Sklep źródłowy"})
        _, sh1 = self._request("POST", "/api/shelves", {"shop_id": shop["id"], "name": "Słodycze"})
        _, sh2 = self._request("POST", "/api/shelves", {"shop_id": shop["id"], "name": "Czekolady"})
        self._request("POST", f"/api/articles/{art1['id']}/shelf", {"shop_id": shop["id"], "shelf_id": sh2["id"]})
        self._request("POST", f"/api/articles/{art2['id']}/shelf", {"shop_id": shop["id"], "shelf_id": sh1["id"]})

        status, cloned = self._request(
            "POST",
            f"/api/shops/{shop['id']}/clone",
            {"name": "Lidl", "copy_assignments": True},
        )
        self.assertEqual(status, 201)
        self.assertEqual(cloned["name"], "Lidl")
        self.assertEqual(cloned["shelves_copied"], 2)
        self.assertEqual(cloned["assignments_copied"], 2)

        status, merged = self._request(
            "POST",
            f"/api/shelves/{sh2['id']}/merge",
            {"target_shelf_id": sh1["id"]},
        )
        self.assertEqual(status, 200)
        self.assertEqual(merged["moved_articles"], 1)

        status, state = self._request("GET", "/api/state")
        self.assertEqual(status, 200)
        self.assertEqual(state["article_shelves"][str(shop["id"])][str(art1["id"])], sh1["id"])
        self.assertEqual(state["article_shelves"][str(shop["id"])][str(art2["id"])], sh1["id"])
        # Cloned shop still has its own independent 2 shelves
        lidl_shelves = [s for s in state["shelves"] if s["shop_id"] == cloned["id"]]
        self.assertEqual(len(lidl_shelves), 2)

    def test_article_variants_api_workflow(self) -> None:
        _, state = self._request("GET", "/api/state")
        list1_id = state["lists"][0]["id"]
        _, loc = self._request("POST", "/api/locations", {"name": "Spiżarka"})
        _, art = self._request("POST", "/api/articles", {"location_id": loc["id"], "name": "Migdały"})

        status, v1 = self._request("POST", f"/api/articles/{art['id']}/variants", {"label": "całe"})
        self.assertEqual(status, 201)
        self.assertEqual(v1["label"], "całe")

        status, synced = self._request(
            "PUT",
            f"/api/articles/{art['id']}/variants",
            {"variants": [{"id": v1["id"], "label": "całe"}, {"label": "płatki"}, {"label": "słupki"}]},
        )
        self.assertEqual(status, 200)
        self.assertEqual([v["label"] for v in synced["variants"]], ["całe", "płatki", "słupki"])
        platki_id = synced["variants"][1]["id"]

        status, _ = self._request(
            "POST",
            f"/api/lists/{list1_id}/selections/toggle",
            {"article_id": art["id"], "checked": True, "variant_id": platki_id},
        )
        self.assertEqual(status, 200)

        status, state = self._request("GET", "/api/state")
        self.assertEqual(status, 200)
        self.assertEqual(state["selections"][str(list1_id)], [art["id"]])
        self.assertEqual(state["selection_variants"][str(list1_id)], {str(art["id"]): platki_id})

        # Uncheck clears both selection and variant
        status, _ = self._request(
            "POST",
            f"/api/lists/{list1_id}/selections/toggle",
            {"article_id": art["id"], "checked": False},
        )
        self.assertEqual(status, 200)
        _, state = self._request("GET", "/api/state")
        self.assertEqual(state["selections"][str(list1_id)], [])
        self.assertEqual(state["selection_variants"][str(list1_id)], {})


if __name__ == "__main__":
    unittest.main()
