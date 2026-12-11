"""Unit and integration tests for the home-location shopping list app."""

from __future__ import annotations

import json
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


if __name__ == "__main__":
    unittest.main()
