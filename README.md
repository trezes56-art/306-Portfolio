# 306 — portfolio z backendem

Ta wersja zamienia demonstracyjny panel w aplikację z serwerem Node.js, bazą SQLite, sesją administratora i przesyłaniem obrazów.

## Co działa
- logowanie administratora weryfikowane po stronie serwera (bcrypt);
- sesja w bazie SQLite, ciasteczko `HttpOnly` i `SameSite=Strict`;
- limit prób logowania;
- dodawanie, edycja i usuwanie projektów;
- upload JPG/PNG/WEBP/GIF do 8 MB;
- zapisywanie ustawień konfiguratora w bazie, widocznych publicznie;
- publiczna strona nie pokazuje przycisków administracyjnych niezalogowanym.

## Uruchomienie lokalne
Wymagany Node.js 20 lub nowszy.

1. Otwórz terminal w katalogu projektu.
2. Skopiuj `.env.example` do `.env`.
3. W `.env` ustaw własne, długie hasło administratora (minimum 12 znaków) i losowy `SESSION_SECRET` (minimum 32 znaki). Nie publikuj pliku `.env`.
4. Zainstaluj zależności: `npm install`
5. Uruchom: `npm start`
6. Otwórz `http://localhost:3000`.

Przykładowe generowanie sekretu:
- macOS/Linux: `openssl rand -hex 32`
- PowerShell: `[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))`

## Zmiana hasła administratora
Zatrzymaj serwer, zmień `ADMIN_PASSWORD` w `.env`, a następnie uruchom go jednorazowo z `RESET_ADMIN_PASSWORD=true` (np. `RESET_ADMIN_PASSWORD=true npm start`). Po zmianie usuń tę zmienną i uruchamiaj normalnie `npm start`.

## Publikacja w internecie
Potrzebujesz hostingu obsługującego Node.js z trwałym dyskiem. Katalogi `data/` i `uploads/` muszą być zachowane pomiędzy restartami i wdrożeniami. Ustaw `NODE_ENV=production`, `SESSION_SECRET`, `ADMIN_PASSWORD`, włącz HTTPS i skonfiguruj `TRUST_PROXY=true` tylko jeśli hosting działa za zaufanym reverse proxy. Nie używaj hostingu statycznych plików (np. samego GitHub Pages) — on nie uruchomi tego backendu.

Dla produkcji skonfiguruj regularne kopie zapasowe `data/` oraz `uploads/`. Ten projekt jest gotowym punktem startowym, ale przed publicznym wdrożeniem warto wykonać testy na docelowym hostingu i dopasować politykę kopii zapasowych, domenę oraz HTTPS.
