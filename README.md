# Event Planner App

MVP aplikacji do planowania eventów.

- Backend: Python, FastAPI, JWT
- Dane: baza SQLite w jednym pliku, bez osobnego serwera bazy
- Frontend: React + Vite
- Użytkownicy tworzą konta
- Każdy dodaje terminy, kiedy nie może: całe dni albo wybrane godziny, jednorazowo albo z powtarzaniem
- Kalendarz pokazuje wspólne zajęte terminy
- Użytkownicy tworzą propozycje dat spotkań/wyjazdów i głosują za albo przeciw
- Formularz wydarzenia podpowiada terminy, w których autor i uczestnicy są wolni, i ostrzega, gdy ktoś jest zajęty.
  Utworzone wydarzenia też zajmują czas, chyba że ktoś głosował przeciw
- Administrator może dodawać, edytować i usuwać terminy wszystkich użytkowników
- Administrator może zakończyć głosowanie w dowolnym momencie, tworząc albo odwołując wydarzenie, niezależnie od oddanych głosów
- Administrator może tworzyć, edytować i usuwać konta użytkowników
- Użytkownicy widzą tylko osoby ze swoich grup i ich zajęte terminy, a administrator widzi wszystkich
- Do grupy dołącza się przez link z zaproszeniem
- Każdy może zmienić swoje hasło, a administrator może wysłać jednorazowy link do ustawienia nowego

## Uruchomienie backendu

```bash
cd backend
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

API działa na:

```text
http://localhost:8000
```

Swagger:

```text
http://localhost:8000/docs
```

## Uruchomienie frontendu

```bash
cd frontend
npm install
npm run dev
```

Frontend działa na:

```text
http://localhost
```

## Uruchomienie w Dockerze

Skopiuj `.env.example` do `.env` i ustaw wszystkie wartości w tym pliku. `.env` jest jedynym miejscem konfiguracji wdrożenia i nie jest śledzony przez Git; `docker-compose.yml` tylko przekazuje te wartości do kontenerów.

DNS domeny musi wskazywać ten serwer, a porty TCP `80` i `443` muszą być dostępne publicznie. Pierwsze uruchomienie pobierze certyfikat Let's Encrypt, a kontener będzie go odnawiał automatycznie.

```bash
docker compose up --build
```

Frontend działa na:

```text
http://localhost
```

API działa na:

```text
http://localhost:8000
```

Przy pustym wolumenie Docker utworzy konto administratora:

```text
login: admin
hasło: admin123
```

Możesz zmienić dane admina i sekret JWT przez zmienne środowiskowe:

```bash
ADMIN_USERNAME=admin ADMIN_PASSWORD=strong-password SECRET_KEY=change-me docker compose up --build
```

`docker-compose.yml` przekazuje `ADMIN_USERNAME` i `ADMIN_PASSWORD` do backendu.
Backend czyta je przy starcie i tworzy konto administratora o tej nazwie. Istniejące konto dostaje hasło
z `ADMIN_PASSWORD` tylko wtedy, gdy ta wartość zmieniła się od poprzedniego startu, więc restart nie cofa
hasła zmienionego w aplikacji.

## Grupy

Dwie osoby widzą się nawzajem i mogą zapraszać się na wydarzenia tylko wtedy, gdy mają wspólną grupę.
Można należeć do kilku grup. Wydarzenie widzą jego autor, uczestnicy i administrator.

- Każdy może utworzyć grupę w zakładce **Grupy**. Zarządza nią wtedy i ma link z zaproszeniem dla innych.
- Kto założy konto bez zaproszenia, nie widzi nikogo, dopóki nie dołączy do grupy.
- Administrator widzi wszystkie grupy, zarządza nimi i może dodać do nich dowolną osobę.
- Po aktualizacji z wersji bez grup wszystkie istniejące konta trafiają do jednej grupy „Główna grupa”.

## Zapomniane hasło

Administrator tworzy link przyciskiem z kluczem w zakładce **Użytkownicy** i wysyła go tej osobie.
Link działa raz, przez 24 godziny. Zmiana hasła wylogowuje wszystkie inne urządzenia.

Jeśli to administrator nie może się zalogować, ustaw nowe `ADMIN_PASSWORD` w `.env` i uruchom
`docker compose up -d`.

## Google Calendar

Po ustawieniu zmiennych `GOOGLE_OAUTH_*`, `GOOGLE_TOKEN_ENCRYPTION_KEY` oraz
`APP_PUBLIC_URL` użytkownik może połączyć swoje konto Google z nagłówka aplikacji.
W Google Cloud utwórz klienta OAuth typu **Web application** i dodaj dokładnie ten
adres przekierowania:

```text
https://twoja-domena.example/api/integrations/google-calendar/callback
```

Po połączeniu aplikacja synchronizuje bieżące i przyszłe propozycje danego użytkownika:
otwarte głosowania są oznaczone jako oczekujące, wydarzenia utworzone (większością głosów albo
przez administratora) są aktualizowane, a odwołane są usuwane z Kalendarza Google.

## Gdzie są dane?

Dane są w bazie SQLite, którą backend tworzy przy pierwszym uruchomieniu:

```text
backend/event_planner.db
```

W Dockerze baza jest w wolumenie `backend-data`, jako `/data/event_planner.db`.

Żeby zresetować użytkowników i terminy, zatrzymaj backend i usuń bazę oraz plik `data.json`, jeśli istnieje.

### Aktualizacja ze starszej wersji (`data.json`)

Starsze wersje trzymały dane w pliku `data.json`. Wystarczy zwykła aktualizacja:

```bash
git pull
docker compose up --build -d
```

Przy pierwszym starcie backend sam przenosi wszystkie dane z `data.json` do bazy: konta, hasła, zajęte
terminy, wydarzenia, głosy i połączenia z Google Calendar. Potwierdza to wpis `Imported ... into ...`
w `docker compose logs backend`.

- Stary plik zostaje bez zmian obok bazy. Nie używaj poleceń usuwających wolumen, np. `docker compose down -v`.
- Import odbywa się raz. Późniejsze zmiany w `data.json` nie trafiają do aplikacji.
- Jeśli pliku nie da się odczytać, backend nie wystartuje i poda przyczynę w logach, zamiast zacząć z pustą bazą.
- Po powrocie do starszej wersji aplikacja znów użyje `data.json`, bez zmian zapisanych po aktualizacji.

## Testy

Testy backendu korzystają z tymczasowej bazy i nie zmieniają danych aplikacji:

```bash
cd backend
python -m pip install -r requirements-dev.txt
python -m pytest tests -q
```

Testy frontendu:

```bash
cd frontend
npm install
npm test
npx playwright install
PYTHON=../.venv/Scripts/python.exe npm run test:e2e
```

Test E2E uruchamia lokalnie osobne procesy Uvicorn i Vite na portach 8001 oraz 4173. Nie wymaga Dockera ani nie używa danych aplikacji.

## Uwaga produkcyjna

Ustaw `SECRET_KEY` jako zmienną środowiskową. Uruchamiaj jeden proces backendu: synchronizacja z Google Calendar zakłada, że nie działa równolegle w kilku procesach.
