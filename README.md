# Zakupy Domowe

Lokalna aplikacja webowa do zarządzania listami zakupów w oparciu o lokalizacje artykułów w domu (np. *Szafka nad zlewem*, *Spiżarka*, *Lodówka*, *Zamrażarka*, *Na zamrażarce*).

## Architektura i wymagania

- **Backend**: Python 3 (wyłącznie biblioteka standardowa — `http.server`, `sqlite3`, zero dodatkowych instalacji)
- **Baza danych**: SQLite (`zakupy.db`, tworzona automatycznie przy pierwszym uruchomieniu)
- **Frontend**: czysty HTML / CSS / JavaScript (4-kolumnowa przestrzeń robocza `Lista zakupów` + pełnoekranowy 3-kolumnowy edytor `Sklepy i półki` z edycją inline, klonowaniem sklepów, scalaniem półek i przeciąganiem artykułów na półki)

### Model danych

Katalog **lokalizacji w domu**, przypisanych do nich **artykułów** (wraz z opcjonalnymi **wariantami**, np. `x1`, `x2`, `500g`, `płatki`) oraz rejestr **sklepów i ich półek** są wspólne dla całej aplikacji, natomiast każda **lista zakupów** przechowuje niezależnie:
- własne zaznaczenia artykułów do kupienia wraz z wybranym wariantem,
- własne dopiski w wieloliniowym polu tekstowym (*Poza listą*),
- wybrany sklep do sortowania ostatecznej listy wg kolejności półek (artykuły bez przypisanej półki wyświetlają się poniżej wg lokalizacji w domu).

## Uruchomienie

```bash
python3 server.py
```

Następnie otwórz w przeglądarce:

```text
http://127.0.0.1:8000
```

Opcjonalne parametry:

```bash
python3 server.py --host 127.0.0.1 --port 8080 --db moja_baza.db
```

### Tworzenie pustej bazy

Pusta baza danych jest tworzona automatycznie na żądanie przy pierwszym uruchomieniu aplikacji z wybraną ścieżką `--db`. Zawiera ona tylko jedną pustą listę `Lista główna`; nie przechowuje przykładowych lokalizacji, artykułów ani sklepów.

```bash
python3 server.py --db zakupy-zero.db
```

Pliki baz SQLite są stanem lokalnym i nie powinny być commitowane do Git. Zamiast trzymać pustą bazę w repozytorium, należy tworzyć ją automatycznie na żądanie.

## Testy

```bash
python3 -m unittest discover -s tests -v
```
