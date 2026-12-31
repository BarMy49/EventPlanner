# Event Planner App

MVP aplikacji do planowania eventów.

- Backend: Python, FastAPI, JWT
- Dane: baza SQLite w jednym pliku, bez osobnego serwera bazy
- Frontend: React + Vite
- Użytkownicy tworzą konta
- Każdy dodaje terminy, kiedy nie może: całe dni albo wybrane godziny, jednorazowo albo z powtarzaniem
- Kalendarz pokazuje wspólne zajęte terminy
- Użytkownicy tworzą wydarzenia z jednym albo kilkoma terminami, a uczestnicy głosują za albo przeciw każdemu z nich
- Autor może edytować wydarzenie, dopóki trwa głosowanie, ustawić koniec głosowania i zakończyć je wcześniej.
  Wszyscy widzą, kto jeszcze nie zagłosował
- Powiadomienia o nowych głosowaniach i wynikach są w aplikacji (dzwonek) i, po włączeniu, w przeglądarce lub telefonie
- Formularz wydarzenia podpowiada terminy, w których autor i uczestnicy są wolni, i ostrzega, gdy ktoś jest zajęty.
  Utworzone wydarzenia też zajmują czas, chyba że ktoś głosował przeciw
- Administrator może dodawać, edytować i usuwać terminy wszystkich użytkowników
- Administrator może edytować i zakończyć każde głosowanie, tworząc albo odwołując wydarzenie, niezależnie od oddanych głosów
- Administrator może tworzyć, edytować i usuwać konta użytkowników
- Użytkownicy widzą tylko osoby ze swoich grup i ich zajęte terminy, a administrator widzi wszystkich
- Konto zakłada się z linku z zaproszeniem do grupy albo zakłada je administrator
- Każdy może zmienić swoje hasło, a administrator może wysłać jednorazowy link do ustawienia nowego
- Aplikacja jest po polsku i po angielsku. Każdy wybiera swój język

## Uruchomienie backendu

```bash
cd backend
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export ALLOW_PUBLIC_SECRETS=true   # Windows: $env:ALLOW_PUBLIC_SECRETS="true"
uvicorn app.main:app --reload
```

`ALLOW_PUBLIC_SECRETS` pozwala uruchomić aplikację z jawnym kluczem i kontem `admin` / `admin123`. Używaj tego
tylko na własnym komputerze.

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

## Uruchomienie w Dockerze na własnym komputerze

Nie potrzebujesz domeny, certyfikatu ani pliku `.env`:

```bash
docker compose -f docker-compose.local.yml up --build
```

- Aplikacja: http://localhost:8080
- Swagger: http://localhost:8000/docs
- Konto administratora: `admin` / `admin123`

Te hasła są publiczne, dlatego oba porty są dostępne tylko z tego komputera. Nie używaj tego pliku na serwerze.
Dane są w osobnym wolumenie. Usuniesz je poleceniem `docker compose -f docker-compose.local.yml down -v`.

## Uruchomienie na serwerze

Skopiuj `.env.example` do `.env` i ustaw wszystkie wartości w tym pliku. `.env` jest jedynym miejscem konfiguracji wdrożenia i nie jest śledzony przez Git; `docker-compose.yml` tylko przekazuje te wartości do kontenerów.

Backend nie uruchomi się, dopóki `SECRET_KEY` albo hasło administratora mają wartości z `.env.example` lub inne
wartości znane z tego repozytorium, bo każdy mógłby się z nimi zalogować. Strona pokazuje wtedy błąd, a
`docker compose logs backend` podaje, co ustawić. Dobry klucz zrobi polecenie `openssl rand -hex 32`. Po zmianie
`SECRET_KEY` każdy musi zalogować się ponownie, a dane zostają.

DNS domeny musi wskazywać ten serwer, a porty TCP `80` i `443` muszą być dostępne publicznie.

```bash
docker compose up --build -d
```

Aplikacja działa pod adresem `https://twoja-domena.example`, a API pod `https://twoja-domena.example/api/`.
Backend nie ma własnego publicznego portu. Kontenery uruchamiają się same po awarii i po restarcie serwera.

### Certyfikat HTTPS

Pierwsze uruchomienie pobiera certyfikat Let's Encrypt, a kontener `frontend` sam go odnawia. Do czasu
otrzymania certyfikatu strona pokazuje tylko komunikat o oczekiwaniu.

Jeśli Let's Encrypt odmówi, na przykład przez błąd w DNS, kontener czeka godzinę, potem 2, 4 i najwyżej 8 godzin
między próbami, żeby nie przekroczyć limitu 5 nieudanych prób na godzinę. Przyczynę pokaże
`docker compose logs frontend`. Po jej usunięciu ponów próbę od razu:

```bash
docker compose restart frontend
```

Przeglądarki zapamiętują na rok, że domena działa tylko przez HTTPS (nagłówek HSTS).

### Konto administratora

`docker-compose.yml` przekazuje `ADMIN_USERNAME` i `ADMIN_PASSWORD` do backendu.
Backend czyta je przy starcie i tworzy konto administratora o tej nazwie. Istniejące konto dostaje hasło
z `ADMIN_PASSWORD` tylko wtedy, gdy ta wartość zmieniła się od poprzedniego startu, więc restart nie cofa
hasła zmienionego w aplikacji.

## Grupy

Dwie osoby widzą się nawzajem i mogą zapraszać się na wydarzenia tylko wtedy, gdy mają wspólną grupę.
Można należeć do kilku grup. Wydarzenie widzą jego autor, uczestnicy i administrator.

- Każdy może utworzyć grupę w zakładce **Grupy**. Zarządza nią wtedy i ma link z zaproszeniem dla innych.
- Konto można założyć tylko z takiego linku. Samo założenie konta nie dodaje do grupy: trzeba to jeszcze potwierdzić.
  Pierwszą grupę na nowym serwerze tworzy administrator.
- Kto nie należy do żadnej grupy, nie widzi nikogo.
- Administrator widzi wszystkie grupy, zarządza nimi i może dodać do nich dowolną osobę.
- Po aktualizacji z wersji bez grup wszystkie istniejące konta trafiają do jednej grupy „Główna grupa”.

## Głosowanie

Głosowanie kończy się, gdy wszyscy zagłosują na każdy termin, gdy minie ustawiony koniec głosowania albo
gdy zakończy je autor lub administrator. Bez ustawionego końca trwa do początku pierwszego terminu.

- Wygrywa termin, który ma więcej głosów za niż przeciw. Jeśli takich jest kilka, liczy się najwięcej głosów za,
  potem najmniej przeciw, a potem wcześniejsza data. Jeśli nie ma żadnego, wydarzenie zostaje odwołane.
- Autor i administrator mogą utworzyć wydarzenie w dowolnym z terminów albo je odwołać, bez względu na głosy.
- Wyniki widać dopiero po zakończeniu głosowania.
- Po zmianie terminów głosy na te, które zostały, są zachowane. Zakończonego wydarzenia nie można edytować.
- Po aktualizacji ze starszej wersji otwarte głosowania na minione terminy kończą się same, zgodnie z głosami.

## Powiadomienia

Dzwonek w nagłówku pokazuje nowe głosowania, zmiany terminów i wyniki. Przycisk **Powiadamiaj mnie na tym
urządzeniu** włącza też powiadomienia przeglądarki, które przychodzą, gdy aplikacja jest zamknięta.

- Nie wymagają konta w żadnej usłudze ani konfiguracji. Backend sam tworzy potrzebny klucz i trzyma go w bazie.
- Działają tylko przez HTTPS (oraz na `localhost`), a serwer musi mieć dostęp do internetu.
- Na iPhonie i iPadzie trzeba najpierw dodać stronę do ekranu początkowego i otworzyć ją z nowej ikony.
- Godziny w powiadomieniach są w strefie `EVENT_TIME_ZONE`.

## Nazwy i logowanie

- Wielkość liter i spacje na końcach nie mają znaczenia: „Anna”, „anna” i „anna ” to jedna nazwa. Jeśli takie konta
  istniały już wcześniej, działają dalej pod dokładnymi nazwami, a po aktualizacji log backendu je wymienia.
- Po 10 błędnych hasłach w ciągu 15 minut dana osoba musi odczekać. Osobne limity (po 100 prób) obejmują jeden adres
  sieciowy i jedno konto. Restart backendu zeruje te liczniki.

## Terminy całodniowe

Termin całodniowy to data bez godziny, więc każdy widzi ten sam dzień, także w innej strefie czasowej. Przy porównaniu
z godzinami, na przykład w ostrzeżeniach o zajętych osobach, trwa od północy do północy w strefie `EVENT_TIME_ZONE`.
Terminy zapisane przez starsze wersje są zamieniane na daty przy pierwszym starcie po aktualizacji.

## Zapomniane hasło

Administrator tworzy link przyciskiem z kluczem w zakładce **Użytkownicy** i wysyła go tej osobie.
Link działa raz, przez 24 godziny. Zmiana hasła wylogowuje wszystkie inne urządzenia.

Jeśli to administrator nie może się zalogować, ustaw nowe `ADMIN_PASSWORD` w `.env` i uruchom
`docker compose up -d`.

## Języki

Język wybiera się na liście obok przycisku motywu, także na stronie logowania. Kto nic nie wybrał, widzi polski.
Aplikacja zapamiętuje wybór na koncie, więc działa on też na innych urządzeniach i w powiadomieniach.
Powiadomienia, które już przyszły, zostają w poprzednim języku. Wpisy w Kalendarzu Google zmieniają język same.

Każdy język to dwa pliki JSON o tej samej nazwie:

- `frontend/src/locales/pl.json` – wszystko, co widać na stronie,
- `backend/app/locales/pl.json` – komunikaty o błędach, powiadomienia i wpisy w Kalendarzu Google.

**Zmiana tekstu:** popraw go w pliku. Fragmenty w klamrach, np. `{name}`, aplikacja zastępuje wartościami.

**Nowy tekst:** dodaj ten sam klucz do pliku każdego języka i użyj go w kodzie: `t('groups.join')` w JavaScript,
`t("errors.group_not_found")` w Pythonie. W Pythonie tekst dla innej osoby niż ta, która wysłała zapytanie, wymaga też
jej języka: `t("...", user_language(user))`. Teksty z liczbą mają kilka form, jak `events.dateCount`.

**Nowy język:** skopiuj oba pliki `en.json`, na przykład jako `de.json`, i przetłumacz teksty. Na początku pliku
z `frontend` wpisz nazwę języka i jego kod dla dat (`"locale": "de-DE"`). Język sam pojawi się na liście, a teksty,
których w nim brakuje, będą po polsku.

Testy sprawdzają, czy wszystkie języki mają te same teksty i czy istnieje każdy tekst użyty w kodzie.

## Google Calendar

Po ustawieniu zmiennych `GOOGLE_OAUTH_*`, `GOOGLE_TOKEN_ENCRYPTION_KEY` oraz
`APP_PUBLIC_URL` użytkownik może połączyć swoje konto Google z nagłówka aplikacji.
W Google Cloud utwórz klienta OAuth typu **Web application** i dodaj dokładnie ten
adres przekierowania:

```text
https://twoja-domena.example/api/integrations/google-calendar/callback
```

Po połączeniu aplikacja synchronizuje bieżące i przyszłe propozycje danego użytkownika:
otwarte głosowania są oznaczone jako oczekujące, każdy termin osobno. Gdy wydarzenie zostaje utworzone,
w Kalendarzu Google zostaje tylko wybrany termin, a odwołane wydarzenia są z niego usuwane.

- Otwarte głosowanie ma tytuł „Głosowanie: nazwa”, a utworzone wydarzenie samą nazwę.
- Opis podaje autora, uczestników, koniec głosowania albo jego wynik i link do wydarzenia w aplikacji.
- Każdy ma wpisy w języku, który wybrał w aplikacji. Po zmianie tekstów `calendar_entry` w plikach językowych zwiększ
  `ENTRIES_VERSION` w `backend/app/calendar_sync.py`, żeby poprawić też istniejące wpisy.
- Po aktualizacji aplikacji oraz po zmianie nazwy lub usunięciu użytkownika backend sam poprawia bieżące
  i przyszłe wpisy wszystkich połączonych osób. Minionych wydarzeń już nie zmienia.

## Gdzie są dane?

Dane są w bazie SQLite, którą backend tworzy przy pierwszym uruchomieniu:

```text
backend/event_planner.db
```

W Dockerze baza jest w wolumenie `backend-data`, jako `/data/event_planner.db`.

Żeby zresetować użytkowników i terminy, zatrzymaj backend i usuń bazę oraz plik `data.json`, jeśli istnieje.

### Kopie zapasowe

Na serwerze kontener `backup` raz dziennie zapisuje kopię bazy w folderze `backups/` obok `docker-compose.yml`
i zostawia 14 ostatnich. Folder i liczbę kopii zmienisz w `.env` przez `BACKUP_DIR` i `BACKUP_KEEP`.

Kopia od razu, na przykład przed aktualizacją:

```bash
docker compose run --rm backup python -m app.backup now
```

Przywrócenie kopii:

```bash
docker compose stop backend
docker compose run --rm --no-deps backup python -m app.backup restore event_planner-20270101-120000.db
docker compose start backend
```

Zastąpiona baza zostaje w wolumenie jako `before-restore-....db`.

- Kopie leżą na tym samym serwerze. Regularnie przenoś je w inne miejsce, inaczej przepadną razem z dyskiem.
- Zachowaj też `.env`. Bez `GOOGLE_TOKEN_ENCRYPTION_KEY` każdy musi na nowo połączyć Google Calendar.
- Kopie zawierają hasła w postaci skrótów i dane wszystkich osób. Może je czytać tylko root.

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
npx playwright install chromium
PYTHON=../backend/.venv/bin/python npm run test:e2e   # Windows: ../backend/.venv/Scripts/python.exe
```

GitHub uruchamia wszystkie testy dla każdego pull requesta i po każdej zmianie na `master`. Sprawdza też, czy
obrazy Dockera się budują i czy aplikacja w nich działa.

Test E2E uruchamia lokalnie osobne procesy Uvicorn i Vite na portach 8001 oraz 4173. Nie wymaga Dockera ani nie używa danych aplikacji.

## Uwaga produkcyjna

Uruchamiaj jeden proces backendu: synchronizacja z Google Calendar, kończenie głosowań, wysyłanie powiadomień i limity logowania zakładają, że nie działają równolegle w kilku procesach.
