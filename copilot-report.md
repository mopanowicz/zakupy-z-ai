# Raport analizy projektu „Zakupy Domowe”

Data analizy: 2026-12-13

## Werdykt ogólny

Projekt jest spójny funkcjonalnie i technicznie: architektura Python + SQLite + czysty HTML/CSS/JS ma sens, a podstawowy kontrakt REST i model danych są zgodne z opisem w [AGENTS.md](AGENTS.md). Automatyczne testy przechodzą, baza aktualnie nie ma błędów integralności, a kod frontendowy nie używa niebezpiecznego `innerHTML`.

Najważniejszy problem to stan repozytorium: [zakupy.db](zakupy.db) jest śledzony przez Git i zawiera już wypełniony katalog użytkownika, mimo że [AGENTS.md](AGENTS.md#L77) wyraźnie nakazuje nie commitować tej bazy i wymaga, aby świeża baza zawierała tylko pustą „Lista główna”. Jest to rozbieżność, która może powodować publikację danych użytkownika oraz dostarczanie przykładowych danych każdemu klonowi repozytorium.

## Zakres weryfikacji

Sprawdzono:

- [AGENTS.md](AGENTS.md), [README.md](README.md), [db.py](db.py), [server.py](server.py), [static/index.html](static/index.html), [static/styles.css](static/styles.css), [static/app.js](static/app.js), [tests/test_app.py](tests/test_app.py).
- Ukrytą konfigurację [.env.import](.env.import) oraz metadane [.github/modernize/.runtime/](.github/modernize/.runtime/).
- Wszystkie tabele i rekordy [zakupy.db](zakupy.db).
- `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, spójność referencji i kolejności.
- Zgodność identyfikatorów DOM pomiędzy HTML i JavaScript.
- Składnię JavaScript i Python.
- Pełny zestaw testów `python3 -m unittest discover -s tests -v`.

## Wyniki testów i walidacji

- 15/15 testów jednostkowych i integracyjnych zakończyło się powodzeniem.
- `python3 -m py_compile db.py server.py tests/test_app.py` — poprawne.
- `node --check static/app.js` — poprawne.
- Wszystkie 51 identyfikatorów pobieranych przez `document.getElementById(...)` istnieją w `index.html`.
- W `static/app.js` nie znaleziono `innerHTML`, `insertAdjacentHTML`, `document.write`, `eval` ani `new Function`.
- `PRAGMA integrity_check` zwrócił `ok`.
- `PRAGMA foreign_key_check` nie zwrócił błędów.
- Przepisywanie referencji `article_shelves` pomiędzy sklepami i półkami oraz wariantów pomiędzy artykułami nie wykazało niezgodności.
- Nazwy i `sort_order` nie zawierają duplikatów w ramach właściwego zakresu.

## Aktualna zawartość bazy danych

Stan bazy jest technicznie spójny:

| Tabela | Liczba rekordów |
|---|---:|
| `shopping_lists` | 1 |
| `locations` | 23 |
| `articles` | 139 |
| `article_variants` | 41 |
| `list_selections` | 7 |
| `shops` | 1 |
| `shelves` | 25 |
| `article_shelves` | 138 |

Szczegóły:

- Jedyna lista to „Lista główna”; jej `shop_id` wskazuje na sklep `1`, a `extra_notes` jest pusty.
- Katalog zawiera 23 lokalizacje i 139 artykułów.
- Sklep „Sklep domyślny” ma 25 półek.
- 138 z 139 artykułów ma przypisanie do półki. Jedynym nieprzypisanym artykułem jest `cilit` (`article_id=11`, lokalizacja „zlew”).
- 7 zaznaczonych artykułów to: `groszek zielony`, `kukurydza`, `małe mleko kokosowe`, `miód`, `ocet 10%`, `olej`, `jajka`.
- Wszystkie 7 zaznaczeń ma `variant_id = NULL`, czyli są zaznaczone bez wariantu.
- Odpowiednie przypisania półek dla zaznaczonych artykułów są sensowne: olej → „olej”, puszki → „puszki”, warzywa → „warzywa”, nabiał → „nabiał”.
- Wszystkie rekordy mają zgodne znaczniki czasu i brak rozbieżności referencji.

### Najważniejsza rozbieżność danych

[zakupy.db](zakupy.db) jest zapisany w Git (`git ls-files` potwierdził śledzenie pliku), ale [AGENTS.md](AGENTS.md#L77) nakazuje nie commitować tej bazy. Ponadto [db.py](db.py#L173) tworzy świeżą bazę z jedną pustą „Lista główna”, bez katalogu. Aktualny plik jest wypełnionym katalogiem domowym, więc:

- każdy klon repozytorium dostaje 23 lokalizacje i 139 artykułów;
- istnieje ryzyko przypadkowego opublikowania danych użytkownika;
- opis „świeża baza” i rzeczywisty stan repozytorium nie są zgodne.

Jeżeli baza ma być częścią produktu jako gotowy katalog startowy, należy to jawnie udokumentować i zmienić wymagania. Jeżeli baza ma być lokalna, należy ją usunąć ze śledzenia Git, dodać `zakupy.db` do `.gitignore` i udostępnić osobny mechanizm inicjalizacji danych.

## Znaleziska

### 1. Wysoki priorytet: śledzona i wypełniona baza danych

Stan: [zakupy.db](zakupy.db) jest śledzony przez Git i zawiera dane użytkownika.

Dlaczego ma znaczenie:

- sprzeczne z [AGENTS.md](AGENTS.md#L77);
- narusza zasadę czystej świeżej bazy;
- może ujawnić dane domowe oraz utrudniać testy.

Rekomendacja:

- ustalić, czy baza ma być lokalnym stanem użytkownika, czy przykładowym seedem;
- jeśli lokalnym: przestać śledzić bazę, zignorować ją i używać osobnej bazy testowej;
- jeśli seedem: zmienić dokumentację i wyraźnie oznaczyć dane jako przykładowe.

### 2. Średni priorytet: `beforeunload` nie wykonuje zapisu notatek

[static/app.js](static/app.js#L2798) rejestruje handler `beforeunload`, ale jego ciało jest puste. W komentarzu jest mowa o fallbacku, jednak nie następuje wywołanie `flushPendingNotes()`.

[AGENTS.md](AGENTS.md#L135) wymaga wykonania `flushPendingNotes()` przed zamknięciem widoku. `visibilitychange` zapisuje dane przy ukrywaniu strony, ale zamknięcie karty może pominąć ten scenariusz.

Rekomendacja:

- wywołać `flushPendingNotes()` w `beforeunload`;
- dla niezawodnego zapisu przed zamknięciem rozważyć `fetch(..., { keepalive: true })` albo osobny mechanizm `sendBeacon` zgodny z API.

### 3. Średni priorytet: szczegóły wyjątków mogą być zwracane klientowi

[server.py](server.py#L136) przechwytuje wszystkie `Exception` i zwraca `Wewnętrzny błąd serwera: {exc}`.

To jest wygodny fallback, ale może ujawnić szczegóły implementacji, ścieżki lub komunikaty SQLite. Przy lokalnym serwerze ryzyko jest ograniczone, ale zasada „surface errors explicitly” nie oznacza ujawniania szczegółów internals.

Rekomendacja:

- logować pełny wyjątek po stronie serwera;
- klientowi zwracać stabilny, ogólny komunikat po polsku.

### 4. Niski priorytet: plik z danymi PostgreSQL

[.env.import](.env.import) zawiera nazwę użytkownika, hasło, nazwę bazy i port PostgreSQL. Plik jest ignorowany przez Git i nie jest używany przez kod projektu. Nie są to dane wymagane przez aktualny stos SQLite.

Rekomendacja:

- jeśli wartości są realne, natychmiast je zmienić;
- jeśli są tylko lokalnym placeholderem, usunąć plik albo zastąpić przykładem bez danych uwierzytelniających;
- nie wprowadzać tego pliku do Git.

### 5. Niski priorytet: dokumentacja struktury jest niepełna

[AGENTS.md](AGENTS.md#L64) opisuje `requirements.md`, ale tego pliku nie ma w katalogu. [README.md](README.md) nie odwołuje się do niego.

Rekomendacja:

- albo przywrócić `requirements.md`, albo usunąć go z opisu struktury.

## Co działa dobrze

- Model danych dokładnie odpowiada domenie: wspólny katalog, niezależne listy, warianty, sklepy i półki.
- Klucze obce i kaskadowe usuwanie są konsekwentne.
- Migracje starszych baz dla `shop_id` i `variant_id` są obecne i przetestowane.
- Reordering wymaga pełnego, bezduplikatowego zbioru ID.
- API ma czytelne kody odpowiedzi i walidację domenową.
- Serwer chroni statyczne pliki przed traversal oraz ogranicza rozmiar body.
- Frontend używa `createElement`, `textContent` i właściwości DOM zamiast renderowania przez HTML string.
- UI realizuje wymagane 4 kolumny oraz pełnoekranowy edytor sklepów i półek.
- Testy obejmują bazę, migracje, API, sklepy, półki, warianty i path traversal.

## Wniosek

Kod i aktualna baza są wewnętrznie spójne oraz przechodzą testy. Największym problemem nie jest logika aplikacji, lecz sposób zarządzania bazą w repozytorium. Po rozdzieleniu lokalnej bazy od repozytorium i naprawieniu zapisu notatek przed zamknięciem projekt będzie zgodny z opisanymi zasadami.
