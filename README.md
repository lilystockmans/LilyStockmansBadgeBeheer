# DC BadgeBeheer — Datacenter Badgemanagement

Fullstack applicatie voor fysieke toegangsbadges, klantbedrijven, datacenter-infrastructuur (datacenters, zalen, serverruimtes) en realtime toegangslogs.

- **Backend (`api/`)**: Node.js, Express 5, MySQL (`mysql2`), JWT (`jsonwebtoken`), `bcrypt`.
- **Frontend (`app/`)**: Angular 22 (standalone, Signals, Signal Forms, `fetch`-client, Bootstrap 5).
- **Database**: 3NF MySQL-schema in [`api/database.sql`](api/database.sql) met idempotent seed- en migratiescript in [`api/seed.js`](api/seed.js).

## 1. Opstartstappen

**Vereisten:** Node.js v20.6+ en een actieve MySQL 8.0+ server (`127.0.0.1:3306`).

```bash
# 1. Backend API (http://localhost:3000)
cd api
npm install
cp .env.example .env   # Vul DB_PASSWORD, JWT_SECRET en SCANNER_API_KEY in
npm run seed           # Initialiseert/migreert schema en laadt demo-data
npm start              # Check: GET http://localhost:3000/health -> {"ok":true}
```

```bash
# 2. Angular-frontend (http://localhost:4200, proxy /api -> :3000 via app/proxy.conf.json)
cd app
npm install
npm start
```

> Alle API- en scannerverzoeken zijn klaar voor gebruik in [`api/requests.http`](api/requests.http) (VS Code REST Client / Insomnia).

## 2. Demo-accounts

| Rol | E-mailadres | Wachtwoord | Scope / Details |
| --- | --- | --- | --- |
| **Superadmin** *(examen)* | `superadmin@dcbadge.be` | `Admin123!` | Volledig beheer van infrastructuur, bedrijven, gebruikers, badges en logs |
| **Client** *(examen)* | `client@cloudnova.be` | `Client123!` | Tenant-beheer van eigen badgehouders en serverruimtes (**CloudNova NV**) |
| **NOC Admin** | `noc@dcbadge.be` | `Noc1234!` | Beheer van client-accounts, alle badgehouders en toegangslogs |
| **Security** | `security@dcbadge.be` | `Sec1234!` | Alleen-lezen overzicht van badgehouders en live toegangslogs |
| **Client (2e tenant)** | `client@finsecure.be` | `Client123!` | Tenant-beheer voor **FinSecure BV** (tenant-isolatietest) |
| **Badgeowner (permanent)** | `jan.peeters@cloudnova.be` | `Badge123!` | `BADGE-CN-001` (`active`, 1 jaar geldig; `Rack-A1` & `Core-A2`) |
| **Badgeowner (tijdelijk)** | `sara.temp@cloudnova.be` | `Badge123!` | `BADGE-CN-002` (`active`, 30 dagen geldig; `Rack-A1`) |
| **Badgeowner (ingetrokken)** | `tom.revoked@finsecure.be` | `Badge123!` | `BADGE-FS-001` (`revoked`, toegang geweigerd bij scan) |

**Entry Point Scanner (`x-scanner-key`):** Fysieke kaartlezers authenticeren met header `x-scanner-key` (`SCANNER_API_KEY` in `api/.env`, bv. `dev_scanner_key_dc_entry_2026`). Deze sleutel staat bewust nooit in de Angular-frontend.

## 3. REST API-endpoints

Beveiligde routes verwachten `Authorization: Bearer <JWT>`; scanner-routes verwachten `x-scanner-key`. Standaard foutcodes: `400` (invoer), `401` (auth), `403` (rechten), `404` (niet gevonden), `409` (conflict). Volledige JSON-bodies staan in [`api/requests.http`](api/requests.http).

| Methode | URL | Rollen / Auth | Succes & kernvelden |
| --- | --- | --- | --- |
| `GET` | `/health` | Publiek | `200` `{ ok: true }` |
| `POST` | `/auth/login` | Publiek | `200` `{ email, password }` → `{ token, user }` |
| `GET` | `/auth/me`, `/roles` | Alle rollen | `200` profiel (+ badge) / rollen & access levels |
| `GET` / `PATCH` | `/profile` | Alle rollen | `200` eigen gegevens (`emergency_contact_name`/`_phone` enkel `badgeowner`) |
| `PATCH` | `/profile/password` | Alle rollen | `200` `{ current_password, new_password, confirm_password? }` |
| `GET` / `POST` / `PATCH` / `DELETE` | `/companies`, `/companies/:id` | `GET`: alle (client eigen); write: `superadmin` | `200`/`201`/`204` `{ name, contact_email? }` |
| `GET` / `POST` / `PATCH` / `DELETE` | `/datacenters`, `/datacenters/:id` | `GET`: alle; write: `superadmin` | `200`/`201`/`204` `{ name, street, house_number, postal_code, city, country }` |
| `GET` / `POST` / `PATCH` / `DELETE` | `/halls`, `/halls/:id` | `GET`: alle (`?datacenter_id=`); write: `superadmin` | `200`/`201`/`204` `{ name, datacenter_id }` |
| `GET` / `POST` / `PATCH` / `DELETE` | `/serverrooms`, `/serverrooms/:id` | `GET`: alle (client/badgeowner eigen); write: `superadmin` | `200`/`201`/`204` `{ name, company_id, hall_id }` |
| `GET` / `POST` / `PATCH` / `DELETE` | `/users`, `/users/:id` | `superadmin`, `noc_admin` (enkel `client`; niet zelf wissen) | `200`/`201`/`204` `{ email, password, first_name, last_name, phone?, role, company_id?, is_active? }` |
| `GET` / `POST` / `PATCH` / `DELETE` | `/badgeowners`, `/badgeowners/:id` | `GET`: +`security`; write: `superadmin`, `noc_admin`, `client` (eigen bedrijf) | `200`/`201`/`204` o.a. `badge_code` (`BADGE-XX-001`), verplichte `valid_until`, `emergency_contact_name`/`_phone`, `serverroom_ids` |
| `GET` | `/access-logs` | `superadmin`, `noc_admin`, `security` | `200` queries `?granted=0\|1&serverroom_id=&limit=` |
| `POST` | `/scanner/verify` | `x-scanner-key` | `200` `{ badge_code, serverroom_id }` + verplichte auditlog |
| `GET` | `/scanner/serverrooms/:id/badges` | `x-scanner-key` | `200` actieve, geldige badges voor deze serverruimte |

## 4. AI-logboek

- **Gebruikte AI-tools:** **Antigravity (Gemini)** voor 3NF-schema, Express 5 API, Angular 22 UI en Vitest-tests; **Angular CLI MCP Server** voor actuele Angular v22-richtlijnen (Signal Forms, zoneless/signals).
- **3 belangrijkste prompts:**
  1. *Architectuur & 3NF-schema*: multi-tenant datacenter badgemanagement met 5 rollen, `access_levels`, `datacenters -> halls -> serverrooms`, badges en fysieke scanner-auditlogs.
  2. *Express 5 REST API & RBAC*: `bcrypt`, JWT-auth, strikte tenant-isolatie voor `client`, rolrestricties voor `noc_admin`/`badgeowner` en `x-scanner-key` verificatie.
  3. *Angular 22 Signal Forms & Smart Polling*: Signals, `@angular/forms/signals`, `fetch`-client met `sessionStorage`, route guards en zichtbaarheidsbewuste polling.
- **Itterations na review van AI-output:**
  - **AccessLog DTO-uitlijning**: SQL-aliassen (`badge_code_scanned`, `badgeowner_first_name`) exact afgestemd op [`app/src/app/core/models.ts`](app/src/app/core/models.ts).
  - **Smart Polling i.p.v. WebSockets**: [`app/src/app/core/polling.ts`](app/src/app/core/polling.ts) gebruikt zichtbaarheidsbewuste polling met `Authorization: Bearer`-headers i.p.v. JWT's in WebSocket query-parameters.
  - **Schema-, validatie- & UX-aanscherpingen**: datacenteradres opgesplitst in losse velden, `valid_until` altijd verplicht gemaakt, noodcontact gesplitst in naam/telefoon met strikte invoer- en `badge_code`-validatie, zelfservice `PATCH /profile/password` voor alle rollen toegevoegd en het mobiele navigatiemenu sticky gemaakt.
- **Edits I made to the code:**
  - Async logout() with promise and await in shell.component.ts and auth.service.spec.ts
  - In profile.component.ts profile state now comes directly from BadgeownerService and saveProfile() has a guaranteed finally block
  - In profile.component.spec.ts, the test now finds the profile form with data-testid="profile-form" instead of relying on the first <form>.
  - Disable the login button until both fields are valid with || loginForm.invalid()
  - In infrastructure.component.html correct submit buttons to be disabled while saving or while form is invalid.
  - Edited validators.specs.ts and validators.ts to be stricter for input fields of postal code.
