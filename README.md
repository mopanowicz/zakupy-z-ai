# Zakupy Domowe

Lokalna aplikacja webowa do zarządzania listami zakupów w oparciu o lokalizacje artykułów w domu (np. *Szafka nad zlewem*, *Spiżarka*, *Lodówka*, *Zamrażarka*, *Na zamrażarce*).

## Architektura i wymagania

- **Backend**: Python 3 (wyłącznie biblioteka standardowa — `http.server`, `sqlite3`, zero dodatkowych instalacji)
- **Baza danych**: SQLite (`zakupy.db`, tworzona automatycznie przy pierwszym uruchomieniu)
- **Frontend**: czysty HTML / CSS / JavaScript (4-kolumnowa przestrzeń robocza)

### Model danych

Katalog **lokalizacji w domu** oraz przypisanych do nich **artykułów** jest wspólny, natomiast każda **lista zakupów** przechowuje niezależnie:
- własne zaznaczenia artykułów do kupienia,
- własne dopiski w wieloliniowym polu tekstowym (*Poza listą*).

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

## Testy

```bash
python3 -m unittest discover -s tests -v
```
