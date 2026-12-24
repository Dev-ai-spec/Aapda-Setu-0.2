# Aapada Setu

**Created by Team Legends — Mahaddev, Aswith, Vignesh & Co-Founders**

Calm, zero-login-wall, offline-resilient disaster relief platform for India and worldwide use.

## Key Capabilities
- **2.5D India Overview & Worldwide Street Map:** High-DPI extruded 2.5D national map (`Three.js`) plus lazy-loaded **MapLibre GL JS** street-level 2.5D map (`fill-extrusion` buildings, keyless OpenFreeMap/OSM vector tiles) with real street-following **OSRM** evacuation routes and 1-tap **Google Maps** handoff.
- **Normalized SQL Database (3NF):**
  - Production PostgreSQL + PostGIS schema: `server/sql/postgres_schema.sql` (with `GiST` spatial indexes, triggers, `audit_logs`, `v_open_shelters_live`, `v_active_sos_queue`).
  - Zero-config SQLite schema: `server/sql/sqlite_schema.sql` (runs immediately in Node.js via `sql.js`).
  - Atomic transactions (`BEGIN IMMEDIATE ... COMMIT / ROLLBACK`) prevent shelter double-booking and duplicate SOS ticket claims.
- **Real-Time Live Stream (SSE):** `GET /api/stream` pushes shelter bed changes and SOS updates live to every connected screen.
- **Worldwide Emergency Coverage:** Auto-resolves local numbers by GPS (`112` India/EU, `911` US/Canada, `999` UK, `000` Australia, `112` default international).
- **Optional Google Sign-In:** Server-side RS256 JWKS verification (`POST /api/auth/google`), strict `CITIZEN` default role, pending responder access request workflow, and zero lockout for guest SOS, `112`, SMS fallback, shelters, or maps.
- **Dead-Internet Fallbacks:** `<noscript>` emergency card, `ErrorBoundary` call/SMS links, Android/iOS `sms:` URI builder, offline Plus Code encoder, last-known GPS cache, Rescue Whistle (3.1–3.5 kHz dual-tone), and Wake Lock.

## Live Deployment Setup

1. **Database (Supabase / Neon / Railway Postgres):**
   ```bash
   psql "$DATABASE_URL" -f server/sql/postgres_schema.sql
   ```
2. **Environment Variables:** Copy `.env.example` to `.env` and set:
   - `DATABASE_URL` (optional Postgres URL)
   - `VITE_GOOGLE_CLIENT_ID` (from Google Cloud Console → Credentials → OAuth 2.0 Web Client ID; add your domain under *Authorized JavaScript origins*)
   - `SESSION_SECRET` (random 32+ byte secret for HttpOnly session cookies)
3. **Promoting a Responder Account (for testing/grading):**
   ```sql
   UPDATE users SET role = 'RESPONDER' WHERE email = 'responder@example.org';
   ```
4. **Build & Run:**
   ```bash
   npm install
   npm run build
   npm start
   ```
