# DC BadgeBeheer — Datacenter Badgemanagement

Fullstack applicatie voor het beheer van fysieke toegangsbadges, klantbedrijven, datacenter-infrastructuur (datacenters, zalen, serverruimtes) en fysieke toegangscontrole met realtime auditlogging.

- **Backend (`api/`)**: Node.js, Express 5, MySQL (`mysql2`), JWT-authenticatie (`jsonwebtoken`) en `bcrypt`.
- **Frontend (`app/`)**: Angular 22 (standalone components, Signals, `@angular/forms/signals` Signal Forms, `fetch`-gebaseerde API-client en Bootstrap 5).
- **Database**: Genormaliseerd 3NF MySQL-schema in [`api/database.sql`](api/database.sql) met een idempotent seed-script in [`api/seed.js`](api/seed.js).

---

## 1. Opstartstappen (API & Angular-app)

### Vereisten

- **Node.js** v20.6+ of v22+/v24+ (met ondersteuning voor `node --env-file=.env`) en **npm**
- **MySQL-server** (8.0+ of compatibel) actief op bijv. `127.0.0.1:3306`

### Stap 1: Backend API opstarten (`api/`)

1. Navigeer naar de API-map en installeer de dependencies:
   ```bash
   cd api
   npm install
   ```
2. Maak een lokaal `.env`-bestand aan op basis van `.env.example`:
   ```bash
   cp .env.example .env
   ```
3. Vul in `api/.env` de juiste configuratiewaarden in (MySQL-gegevens, een sterk `JWT_SECRET` en een `SCANNER_API_KEY`):
   ```env
   PORT=3000
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=jouw_mysql_wachtwoord
   DB_NAME=badgemanagement
   JWT_SECRET=vervang_dit_door_een_sterke_geheime_sleutel
   JWT_EXPIRES_IN=8h
   SCANNER_API_KEY=dev_scanner_key_dc_entry_2026
   CORS_ORIGIN=http://localhost:4200
   ```
4. Initialiseer het databaseschema (`badgemanagement`) en laad alle rollen, infrastructuur, demo-accounts, badgehouders en voorbeeldlogs (idempotent):
   ```bash
   npm run seed
   ```
5. Start de Express 5 API-server (`http://localhost:3000`):
   ```bash
   npm start
   ```
   Controleer eventueel via `GET http://localhost:3000/health` (`{"ok":true}`).

### Stap 2: Angular-frontend opstarten (`app/`)

1. Open een tweede terminal, ga naar de frontend-map en installeer de dependencies:
   ```bash
   cd app
   npm install
   ```
2. Start de Angular ontwikkelserver (`ng serve` gebruikt automatisch `app/proxy.conf.json` om `/api/*` door te sturen naar `http://localhost:3000`):
   ```bash
   npm start
   ```
3. Open `http://localhost:4200` in je browser.

> Voor het handmatig testen van alle API-endpoints en scannerverzoeken bevat [`api/requests.http`](api/requests.http) een volledige collectie requests die rechtstreeks bruikbaar is in **VS Code REST Client** of geïmporteerd kan worden in **Insomnia**.

---

## 2. Demo-accounts

### Verplichte examenaccounts

| Rol | E-mailadres | Wachtwoord | Naam / Scope |
| --- | --- | --- | --- |
| **Superadmin** | `superadmin@dcbadge.be` | `Admin123!` | Pieter De Vries — Volledig beheer van infrastructuur, bedrijven, gebruikers, badgehouders en logs |
| **Client** | `client@cloudnova.be` | `Client123!` | Sofie Maes — Tenant-beheer van eigen badgehouders en serverruimtes (**CloudNova NV**) |

### Extra demo-accounts (overige rollen en scenario's)

| Rol | E-mailadres | Wachtwoord | Naam / Details |
| --- | --- | --- | --- |
| **NOC Admin** | `noc@dcbadge.be` | `Noc1234!` | Lotte Vermeulen — Beheer van client-accounts, alle badgehouders en toegangslogs |
| **Security** | `security@dcbadge.be` | `Sec1234!` | Bram Janssens — Alleen-lezen overzicht van badgehouders en live toegangslogs |
| **Client (2e tenant)** | `client@finsecure.be` | `Client123!` | Koen Willems — Tenant-beheer voor **FinSecure BV** (tenant-isolatietest) |
| **Badgeowner (permanent)** | `jan.peeters@cloudnova.be` | `Badge123!` | Jan Peeters — Badge `BADGE-CN-001` (`active`, geldig voor `CloudNova-Rack-A1` & `CloudNova-Core-A2`) |
| **Badgeowner (tijdelijk)** | `sara.temp@cloudnova.be` | `Badge123!` | Sara Claes — Badge `BADGE-CN-002` (`active`, 30 dagen geldig voor `CloudNova-Rack-A1`) |
| **Badgeowner (ingetrokken)** | `tom.revoked@finsecure.be` | `Badge123!` | Tom Bakker — Badge `BADGE-FS-001` (`revoked`, toegang wordt geweigerd bij scan) |

### Entry Point Scanner (`x-scanner-key`)

Fysieke kaartlezers aan een serverruimte authenticeren niet met een gebruikers-JWT, maar met de HTTP-header `x-scanner-key`. De verwachte sleutel wordt geconfigureerd via `SCANNER_API_KEY` in `api/.env` (lokaal voor testen ingesteld op bv. `dev_scanner_key_dc_entry_2026`, zoals ook gebruikt in [`api/requests.http`](api/requests.http)). Deze sleutel wordt bewust nooit opgenomen in de Angular-frontend.

---

## 3. Overzicht van REST API-endpoints

Alle beveiligde gebruikersendpoints verwachten de header `Authorization: Bearer <JWT>`. De scanner-endpoints verwachten `x-scanner-key: <SCANNER_API_KEY>`.

| Methode | URL | Auth / Rollen | Request Body | Statuscodes |
| --- | --- | --- | --- | --- |
| `GET` | `/health` | Publiek | `-` | `200` |
| `POST` | `/auth/login` | Publiek | `{ "email", "password" }` | `200`, `400`, `401` |
| `GET` | `/auth/me` | `Bearer JWT` (alle rollen) | `-` | `200`, `401`, `404` |
| `GET` | `/roles` | `Bearer JWT` (alle rollen) | `-` | `200`, `401` |
| `GET` | `/profile` | `Bearer JWT` (alle rollen) | `-` | `200`, `401`, `404` |
| `PATCH` | `/profile` | `Bearer JWT` (alle rollen; `emergency_contact_*` enkel `badgeowner`) | `{ "first_name"?, "last_name"?, "email"?, "phone"?, "emergency_contact_name"?, "emergency_contact_phone"? }` | `200`, `400`, `401`, `403`, `409` |
| `PATCH` | `/profile/password` | `Bearer JWT` (alle rollen) | `{ "current_password", "new_password", "confirm_password"? }` | `200`, `400`, `401`, `404` |
| `GET` | `/companies` | `Bearer JWT` (alle rollen; `client`/`badgeowner` enkel eigen bedrijf) | `-` | `200`, `401` |
| `POST` | `/companies` | `Bearer JWT` (`superadmin`) | `{ "name", "contact_email"? }` | `201`, `400`, `401`, `403`, `409` |
| `PATCH` | `/companies/:id` | `Bearer JWT` (`superadmin`) | `{ "name"?, "contact_email"? }` | `200`, `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/companies/:id` | `Bearer JWT` (`superadmin`) | `-` | `204`, `400`, `401`, `403`, `404`, `409` |
| `GET` | `/datacenters` | `Bearer JWT` (alle rollen) | `-` | `200`, `401` |
| `POST` | `/datacenters` | `Bearer JWT` (`superadmin`) | `{ "name", "street", "house_number", "postal_code", "city", "country" }` | `201`, `400`, `401`, `403`, `409` |
| `PATCH` | `/datacenters/:id` | `Bearer JWT` (`superadmin`) | `{ "name"?, "street"?, "house_number"?, "postal_code"?, "city"?, "country"? }` | `200`, `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/datacenters/:id` | `Bearer JWT` (`superadmin`) | `-` | `204`, `400`, `401`, `403`, `404`, `409` |
| `GET` | `/halls` | `Bearer JWT` (alle rollen; query `?datacenter_id=`) | `-` | `200`, `400`, `401` |
| `POST` | `/halls` | `Bearer JWT` (`superadmin`) | `{ "name", "datacenter_id" }` | `201`, `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/halls/:id` | `Bearer JWT` (`superadmin`) | `{ "name"?, "datacenter_id"? }` | `200`, `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/halls/:id` | `Bearer JWT` (`superadmin`) | `-` | `204`, `400`, `401`, `403`, `404`, `409` |
| `GET` | `/serverrooms` | `Bearer JWT` (alle rollen; `client` eigen bedrijf, `badgeowner` eigen ruimtes; queries `?company_id=&hall_id=&datacenter_id=`) | `-` | `200`, `400`, `401` |
| `POST` | `/serverrooms` | `Bearer JWT` (`superadmin`) | `{ "name", "company_id", "hall_id" }` | `201`, `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/serverrooms/:id` | `Bearer JWT` (`superadmin`) | `{ "name"?, "company_id"?, "hall_id"? }` | `200`, `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/serverrooms/:id` | `Bearer JWT` (`superadmin`) | `-` | `204`, `400`, `401`, `403`, `404`, `409` |
| `GET` | `/users` | `Bearer JWT` (`superadmin`, `noc_admin` enkel `client`; queries `?role=&company_id=&search=`) | `-` | `200`, `400`, `401`, `403` |
| `POST` | `/users` | `Bearer JWT` (`superadmin`, `noc_admin` enkel `role: "client"`) | `{ "email", "password", "first_name", "last_name", "phone"?, "role" \| "role_id", "company_id"?, "is_active"? }` | `201`, `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/users/:id` | `Bearer JWT` (`superadmin`, `noc_admin` enkel `client`) | `{ "email"?, "password"?, "first_name"?, "last_name"?, "phone"?, "role"? \| "role_id"?, "company_id"?, "is_active"? }` | `200`, `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/users/:id` | `Bearer JWT` (`superadmin`, `noc_admin` enkel `client`; niet zelf) | `-` | `204`, `400`, `401`, `403`, `404`, `409` |
| `GET` | `/badgeowners` | `Bearer JWT` (`superadmin`, `noc_admin`, `security`, `client` eigen bedrijf; queries `?company_id=&status=&badge_type=&search=`) | `-` | `200`, `400`, `401`, `403` |
| `GET` | `/badgeowners/:id` | `Bearer JWT` (`superadmin`, `noc_admin`, `security`, `client` eigen bedrijf) | `-` | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/badgeowners` | `Bearer JWT` (`superadmin`, `noc_admin`, `client` eigen bedrijf & ruimtes) | `{ "email", "password", "first_name", "last_name", "phone"?, "company_id"?, "badge_code", "badge_type"?, "status"?, "valid_from"?, "valid_until", "emergency_contact_name"?, "emergency_contact_phone"?, "serverroom_ids"? }` | `201`, `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/badgeowners/:id` | `Bearer JWT` (`superadmin`, `noc_admin`, `client` eigen bedrijf) | `{ "email"?, "password"?, "first_name"?, "last_name"?, "phone"?, "company_id"?, "is_active"?, "badge_code"?, "badge_type"?, "status"?, "valid_from"?, "valid_until"?, "emergency_contact_name"?, "emergency_contact_phone"?, "serverroom_ids"? }` | `200`, `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/badgeowners/:id` | `Bearer JWT` (`superadmin`, `noc_admin`, `client` eigen bedrijf) | `-` | `204`, `400`, `401`, `403`, `404` |
| `GET` | `/access-logs` | `Bearer JWT` (`superadmin`, `noc_admin`, `security`; queries `?granted=0\|1&serverroom_id=&limit=`) | `-` | `200`, `400`, `401`, `403` |
| `POST` | `/scanner/verify` | Header `x-scanner-key` (`SCANNER_API_KEY`) | `{ "badge_code", "serverroom_id" }` | `200`, `400`, `401`, `404` |
| `GET` | `/scanner/serverrooms/:id/badges` | Header `x-scanner-key` (`SCANNER_API_KEY`) | `-` | `200`, `400`, `401`, `404` |

---

## 4. AI-logboek

### Gebruikte AI-tools

- **Antigravity (Gemini)**: ontwerp van het 3NF-databasemodel, Express 5 REST API-architectuur, Angular 22 componenten, unit tests en documentatie.
- **Angular CLI MCP Server**: raadplegen van actuele Angular v22-richtlijnen en projectconfiguratie (Signal Forms, zoneless/signals, `@angular/build` configuratie).

### 3 belangrijkste prompts

1. **Architectuur & 3NF-schema**:  
   *"Ontwerp het MySQL-schema in 3NF en de volledige domeinarchitectuur voor een multi-tenant datacenter badgemanagementsysteem met 5 rollen (`superadmin`, `noc_admin`, `security`, `client`, `badgeowner`), genormaliseerde `access_levels`, hiërarchische locaties (`datacenters -> halls -> serverrooms`), permanente en tijdelijke badges, en fysieke scanner-auditlogs."*
2. **Express 5 REST API & RBAC-beveiliging**:  
   *"Bouw de modulaire Express 5 + `mysql2` REST API met bcrypt-wachtwoordhashing, JWT-authenticatie, strikte tenant-isolatie voor `client`-accounts op zowel badgehouders als serverruimtes, rolrestricties voor `noc_admin` en `badgeowner` (`/profile`), en scanner-verificatie via `x-scanner-key` met verplichte auditlogging."*
3. **Angular 22 Signal Forms & Smart Polling**:  
   *"Implementeer de Angular 22 frontend met Signals, `@angular/forms/signals` Signal Forms, een `fetch`-gebaseerde API-client met `sessionStorage`-tokenbeheer, Bootstrap 5 UI, route guards per rol en zichtbaarheidsbewuste smart polling voor live badge-statussen en toegangslogs."*

### Concrete verbeteringen na review van AI-output

1. **AccessLog DTO-uitlijning tussen SQL en TypeScript**:  
   De backend query in `api/routes/accessLogs.js` retourneerde SQL-aliassen (`badge_code_scanned`, `badgeowner_first_name`, `badgeowner_last_name`, `badgeowner_email`), terwijl het eerste frontend TypeScript-ontwerp in [`app/src/app/core/models.ts`](app/src/app/core/models.ts) kortere veldnamen (`badge_code`, `first_name`) verwachtte. Tijdens de integratiereview hebben we het `AccessLog`-interface en de Angular-templates exact uitgelijnd op de backend-aliassen, zodat live scannerlogs zonder lege kolommen renderen.
2. **Smart Polling i.p.v. WebSockets voor live updates**:  
   In plaats van WebSockets te gebruiken voor live updates van toegangslogs en badge-statussen, is na beveiligingsreview gekozen voor zichtbaarheidsbewuste polling (`setInterval` gecombineerd met `document.visibilityState === 'visible'` en opschoning via `DestroyRef` in [`app/src/app/core/polling.ts`](app/src/app/core/polling.ts)). WebSockets in de browser kunnen geen custom `Authorization`-header meesturen bij de handshake, waardoor een JWT vaak als query-parameter (`?token=...`) in URL's en serverlogs zou lekken. Smart polling houdt de `Authorization: Bearer`-header uniform (conform OWASP-richtlijnen) en voorkomt onnodige requests wanneer het browsertabblad verborgen is.
3. **3NF-uitbreiding t.o.v. de eerste schema-schets**:  
   Het oorspronkelijke 3NF-ontwerp (`BadgeManagementNF`) bevatte losse entiteiten zonder gebruikersauthenticatie of badge-verloopdata. Na review hebben we dit uitgebreid met een centrale `users`-tabel (inclusief `role_id` en `company_id` voor multi-tenancy), een 1:1 `badgeowners`-tabel met `badge_type` (`permanent`/`temporary`), `valid_from`, `valid_until` en `status`, een koppeltabel `badgeowner_access`, en `access_logs` voor fysieke scan-audits met strikte tenant-isolatie voor `client`-accounts.
