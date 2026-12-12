# AGENTS.md — Zakupy Domowe

Ten plik opisuje wymagania domenowe, architekturę, konwencje oraz zasady pracy dla agentów rozwijających projekt **Zakupy Domowe**.

## 1. Cel projektu i zasady domenowe

**Zakupy Domowe** to lokalna aplikacja webowa do zarządzania listami zakupów w oparciu o lokalizacje artykułów w domu (np. *Szafka nad zlewem*, *Spiżarka*, *Lodówka*, *Zamrażarka*, *Na zamrażarce*).

### Terminologia (obowiązująca)
- **Interfejs użytkownika (język polski)**:
  - Pojedynczy obiekt kupowany/przechowywany w domu nazywamy zawsze **Artykuł** (l. mn. **Artykuły**) — nie używać słów *item*, *zakup* ani *produkt*.
  - Miejsca przechowywania w domu: **Lokalizacja / Lokalizacje w domu**.
  - Lista zakupowa: **Lista zakupów**.
  - Statyczne podsumowanie zaznaczonych pozycji: **Zaznaczone artykuły**.
  - Pole na dopiski spoza katalogu: **Poza listą**.
  - Rejestr sklepów i ich alejek/półek: **Sklep / Sklepy**, **Półka / Półki**.
  - Predefiniowane ilości, gramatury i rodzaje artykułu: **Wariant / Warianty**.
- **Kod, baza danych i API (język angielski)**:
  - `shopping_lists` / `list`, `locations` / `location`, `articles` / `article`, `article_variants` / `variant`, `list_selections` / `selections`, `selection_variants`, `extra_notes`, `shops` / `shop`, `shelves` / `shelf`, `article_shelves`.

### Model danych — wspólny katalog, niezależne listy
- Katalog **lokalizacji w domu**, przypisanych do nich **artykułów** oraz ich **wariantów** (`article_variants`, np. `x1`, `x2`, `500g`, `płatki`) jest **wspólny** dla całej aplikacji. Każdy artykuł należy do dokładnie jednej lokalizacji (`articles.location_id`).
- Rejestr **sklepów** (`shops`) i ich uporządkowanych **półek** (`shelves`) jest również wspólny. Każdy artykuł może być przypisany do maksymalnie jednej półki w danym sklepie (`article_shelves (article_id, shop_id) -> shelf_id`).
- Każda **lista zakupów** przechowuje niezależnie:
  - własny zbiór zaznaczonych artykułów wraz z opcjonalnie wybranym wariantem (`list_selections.variant_id`),
  - własną treść wieloliniowego pola tekstowego (`shopping_lists.extra_notes`),
  - opcjonalnie wybrany sklep (`shopping_lists.shop_id`), według którego półek sortowana jest kolumna `Zaznaczone artykuły`.
- Świeża baza danych powinna zawierać wyłącznie jedną pustą listę startową (`Lista główna`), bez przykładowych/fikcyjnych lokalizacji ani artykułów.

## 2. Wymagania interfejsu (niezmienniki UX)

Podczas pracy z wybraną listą zakupów główna przestrzeń robocza prezentuje **4 kolumny od lewej**:

1. **Lokalizacje w domu** (`#col-locations`):
   - Lista miejsc w domu z licznikiem `zaznaczone/wszystkie` dla aktywnej listy.
   - Szybkie dodawanie nowej lokalizacji, wybór aktywnej lokalizacji, edycja nazwy, usuwanie (z potwierdzeniem i informacją o kaskadowym usunięciu artykułów) oraz zmiana kolejności (drag & drop i przyciski ↑/↓).
2. **Artykuły** (`#col-articles`):
   - Lista artykułów przypisanych do aktualnie wybranej lokalizacji.
   - Każdy artykuł posiada checkbox oznaczający chęć zakupu na bieżącej liście zakupów; artykuły ze zdefiniowanymi wariantami wyświetlają poniżej klikalne pigułki wariantów (1 kliknięcie zaznacza artykuł z wybranym wariantem).
   - Szybkie dodawanie artykułu do aktywnej lokalizacji, edycja (zmiana nazwy, opcjonalne przeniesienie do innej lokalizacji, zarządzanie wariantami oraz przypisanie półek w sklepach), usuwanie (z potwierdzeniem) oraz zmiana kolejności (drag & drop i przyciski ↑/↓).
3. **Zaznaczone artykuły** (`#col-selected`):
   - **Statyczna** (tylko do odczytu) lista wszystkich zaznaczonych artykułów ze wszystkich lokalizacji na bieżącej liście zakupów (wraz z etykietą wybranego wariantu, jeśli dotyczy).
   - Nagłówek udostępnia licznik, przycisk `Wyczyść` (odznaczenie wszystkich artykułów na bieżącej liście po potwierdzeniu) oraz selektor sklepu (`#select-list-shop`, zapamiętywany per lista).
   - Gdy nie wybrano sklepu (`Bez sklepu (wg domu)`): artykuły są pogrupowane według lokalizacji w domu z zachowaniem aktualnej kolejności lokalizacji i artykułów.
   - Gdy wybrano sklep: najpierw wyświetlane są grupy wg **półek sklepowych** w ich kolejności (`shelves.sort_order`), a poniżej separatora nieprzypisane artykuły pogrupowane wg lokalizacji w domu (tak jak dotychczas).
4. **Poza listą** (`#col-notes`):
   - Wieloliniowe pole tekstowe (`<textarea id="extra-notes">`) pozwalające dopisać rzeczy spoza katalogu domowego.
   - Automatyczny zapis (debounce + natychmiastowy zapis przy `blur`, zmianie widoczności karty oraz przed przełączeniem na inną listę) ze wskaźnikiem statusu (`Zapisano` / `Zapisywanie…` / `Błąd zapisu`).

**Górny pasek** udostępnia przełącznik widoku (`Lista zakupów` | `Sklepy i półki`), przełączanie list zakupów (zakładki z licznikiem zaznaczonych artykułów i zmianą kolejności przez drag & drop), tworzenie nowej listy (`Nowa lista`) oraz modal `Zarządzaj` (zmiana nazwy, kolejności ↑/↓ i usuwanie list).

**Widok pełnoekranowy `Sklepy i półki`** (`#shops-workspace`, 3 kolumny):
1. **Sklepy** (`#col-shops`): dodawanie, zmiana nazwy **inline** (przycisk edycji lub dwuklik), zmiana kolejności (drag & drop i ↑/↓), **klonowanie sklepu** (kopia półek i opcjonalnie przypisań artykułów) oraz usuwanie.
2. **Półki w sklepie** (`#col-shelves`): dodawanie, numerowana kolejność przejścia przez sklep (drag & drop i ↑/↓), zmiana nazwy **inline**, **scalanie dwóch półek** (przeniesienie artykułów i usunięcie półki źródłowej), usuwanie oraz przyjmowanie upuszczanych artykułów (drag & drop z kolumny 3).
3. **Artykuły na półce** (`#col-shelf-articles`): wyszukiwarka, filtry (`Wszystkie` / `Na tej półce` / `Bez półki`), checkboxy przypisywania oraz przeciąganie artykułów bezpośrednio na wybraną półkę w kolumnie 2.

## 3. Stos technologiczny i struktura plików

Projekt nie używa zewnętrznych pakietów ani narzędzi budowania — działa w pełni lokalnie i offline na **Python 3** (wyłącznie biblioteka standardowa) i czystym **HTML/CSS/JS**.

```text
.
├── AGENTS.md           # Niniejszy dokument dla agentów
├── README.md           # Instrukcja uruchomienia i testów dla użytkownika
├── requirements.md     # Pierwotne wymagania użytkownika
├── db.py               # Warstwa persystencji SQLite (ShoppingDB, schemat, walidacja)
├── server.py           # Lokalny serwer HTTP (ThreadingHTTPServer) + REST API + pliki statyczne
├── static/
│   ├── favicon.ico     # Ikona karty przeglądarki (16/32/48 px) oparta na .brand-icon
│   ├── index.html      # Struktura 4-kolumnowego interfejsu i modali
│   ├── styles.css      # Style (bez zewnętrznych fontów/CDN, układ 4-kolumnowy + RWD)
│   └── app.js          # Logika frontendowa, stan, API, drag & drop, autozapis notatek
└── tests/
    └── test_app.py     # Testy jednostkowe SQLite i integracyjne HTTP API (unittest)
```

Plik bazy danych `zakupy.db` (oraz ewentualne `zakupy.db-wal`, `zakupy.db-shm`) jest tworzony w katalogu roboczym w czasie działania aplikacji — nie należy go commitować ani zaśmiecać danymi testowymi.

## 4. Schemat bazy danych (`db.py`)

SQLite działa w trybie `WAL` z wymuszonym `PRAGMA foreign_keys = ON` (starsze bazy bez kolumn `shopping_lists.shop_id` lub `list_selections.variant_id` są automatycznie i bezpiecznie migrowane w `_init_schema()`):
- `shops (id, name, sort_order, created_at)`
- `shelves (id, shop_id -> shops.id ON DELETE CASCADE, name, sort_order, created_at)`
- `shopping_lists (id, name, extra_notes, shop_id -> shops.id ON DELETE SET NULL, sort_order, created_at, updated_at)`
- `locations (id, name, sort_order, created_at)`
- `articles (id, location_id -> locations.id ON DELETE CASCADE, name, sort_order, created_at)`
- `article_variants (id, article_id -> articles.id ON DELETE CASCADE, label, sort_order, created_at)`
- `list_selections (list_id -> shopping_lists.id ON DELETE CASCADE, article_id -> articles.id ON DELETE CASCADE, variant_id -> article_variants.id ON DELETE SET NULL, selected_at, PRIMARY KEY (list_id, article_id))`
- `article_shelves (article_id -> articles.id ON DELETE CASCADE, shop_id -> shops.id ON DELETE CASCADE, shelf_id -> shelves.id ON DELETE CASCADE, PRIMARY KEY (article_id, shop_id))`

Błędy domenowe z `db.py`:
- `ValidationError` → HTTP `400 Bad Request`
- `NotFoundError` → HTTP `404 Not Found`

## 5. Kontrakt REST API (`server.py`)

- `GET /api/state` — zwraca pełny stan `{ lists, locations, articles, article_variants, selections, selection_variants, shops, shelves, article_shelves }`.
- **Listy zakupów**:
  - `POST /api/lists` `{ name }` → `201`
  - `PATCH /api/lists/<id>` `{ name?, extra_notes?, shop_id? }` → `200` (`shop_id` może być `number` lub `null`)
  - `DELETE /api/lists/<id>` → `204`
  - `POST /api/lists/reorder` `{ ids: number[] }` → `200`
  - `POST /api/lists/<id>/selections/toggle` `{ article_id, checked, variant_id? }` → `200` (`variant_id` opcjonalne: `number` lub `null`)
  - `DELETE /api/lists/<id>/selections` → `204`
- **Lokalizacje**:
  - `POST /api/locations` `{ name }` → `201`
  - `PATCH /api/locations/<id>` `{ name }` → `200`
  - `DELETE /api/locations/<id>` → `204`
  - `POST /api/locations/reorder` `{ ids: number[] }` → `200`
- **Artykuły**:
  - `POST /api/articles` `{ location_id, name }` → `201`
  - `PATCH /api/articles/<id>` `{ name?, location_id? }` → `200`
  - `DELETE /api/articles/<id>` → `204`
  - `POST /api/articles/reorder` `{ location_id, ids: number[] }` → `200`
  - `POST /api/articles/<id>/shelf` `{ shop_id, shelf_id }` → `200` (`shelf_id` może być `number` lub `null`)
  - `POST /api/articles/<id>/variants` `{ label }` → `201`
  - `PUT /api/articles/<id>/variants` `{ variants: [{ id?, label }] }` → `200` (atomowa synchronizacja listy i kolejności wariantów z zachowaniem ID istniejących wpisów)
- **Sklepy**:
  - `POST /api/shops` `{ name }` → `201`
  - `PATCH /api/shops/<id>` `{ name }` → `200`
  - `DELETE /api/shops/<id>` → `204`
  - `POST /api/shops/reorder` `{ ids: number[] }` → `200`
  - `POST /api/shops/<id>/clone` `{ name, copy_assignments?: boolean }` → `201`
- **Półki w sklepach**:
  - `POST /api/shelves` `{ shop_id, name }` → `201`
  - `PATCH /api/shelves/<id>` `{ name }` → `200`
  - `DELETE /api/shelves/<id>` → `204`
  - `POST /api/shelves/reorder` `{ shop_id, ids: number[] }` → `200`
  - `POST /api/shelves/<id>/merge` `{ target_shelf_id: number }` → `200`

Wszystkie endpointy `reorder` wymagają przekazania dokładnego, pozbawionego duplikatów zbioru wszystkich istniejących ID w danym zakresie.

## 6. Zasady rozwoju i bezpieczeństwa

1. **Zero zewnętrznych zależności**: nie wprowadzać zewnętrznych bibliotek Pythona, Node.js ani zasobów CDN (fonty, ikony) bez wyraźnej prośby użytkownika.
2. **Bezpieczeństwo frontendu**: w `static/app.js` nie renderować danych użytkownika przez `innerHTML` — używać wyłącznie `document.createElement`, `textContent` i bezpiecznych właściwości DOM.
3. **Bezpieczeństwo serwera**: zachować ochronę przed path traversal przy serwowaniu plików z `static/` oraz limit rozmiaru body (`MAX_BODY_BYTES`).
4. **Spójność stanu notatek**: przed przełączeniem aktywnej listy lub zamknięciem widoku zawsze wykonać `flushPendingNotes()`, a przed usunięciem aktywnej listy anulować zaległy timer zapisu dla usuwanej listy.
5. **Komunikaty po polsku**: wszystkie etykiety UI, placeholdery, toasty oraz komunikaty błędów walidacji w `db.py` i `server.py` pisać po polsku, używając terminu **Artykuł / Artykuły**.
6. **Czysta baza podczas testów ręcznych**: do ręcznego uruchamiania w celach testowych używać osobnej bazy w `/tmp` (np. `python3 server.py --port 8765 --db /tmp/zakupy_test.db`), aby nie zanieczyszczać `zakupy.db` w workspace.

## 7. Komendy uruchomienia i weryfikacji

- **Uruchomienie aplikacji**:
  ```bash
  python3 server.py
  ```
- **Uruchomienie z własnym portem/bazą**:
  ```bash
  python3 server.py --host 127.0.0.1 --port 8080 --db /tmp/zakupy_test.db
  ```
- **Uruchomienie testów automatycznych** (wymagane po każdej zmianie w `db.py` lub `server.py`):
  ```bash
  python3 -m unittest discover -s tests -v
  ```
- Przy zmianach w `static/index.html` lub `static/app.js` należy zweryfikować zgodność wszystkich identyfikatorów pobieranych przez `document.getElementById(...)` oraz przejść podstawowy przepływ w przeglądarce (dodanie lokalizacji i artykułów, zaznaczenie checkboxów, podgląd kolumny statycznej, zapis pola `Poza listą`, przełączenie listy i odświeżenie strony).
