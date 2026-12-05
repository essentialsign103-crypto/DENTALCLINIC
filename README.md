# Dr. Sadam Speciality Dental Clinic — Digital Clinic Management System

Multi-branch digital clinic operating platform for **Dr. Sadam Speciality Dental Clinic**.

> **Current Implementation Status:** **Phase 3 — Step 8 (`Department configuration, staff schedules & resource availability`)** & Local-First Operational Hardening completed. Awaiting explicit approval before advancing to Phase 3 Step 9 (`Digital patient journey`).

> **Permanent Operational System Directive:** **Dr. Sadam Speciality Dental Clinic is being developed as a real, local-first, database-backed operational system. Demonstration behavior, simulated operational data, and prototype-only implementations are prohibited. Synthetic data is permitted only in isolated automated tests. The future hosted Supabase environment must use the same production-oriented architecture and version-controlled migrations.**

---

## Technology Stack

- **Frontend:** React 19, Vite, TypeScript (strict mode)
- **Styling & UI:** Tailwind CSS v4, shadcn/ui (Radix primitives), Lucide icons
- **Routing & State:** React Router v7, TanStack Query v5
- **Forms & Validation:** React Hook Form, `@hookform/resolvers`, Zod
- **Backend / Database:** Supabase + PostgreSQL (`supabase/migrations/`), Row Level Security (RLS), Supabase Auth (PKCE, public signup disabled)
- **Testing:** Vitest, Testing Library, PostgreSQL/RLS integration suites (`tests/database/`)

---

## Folder Structure

```text
.
├── docs/
│   ├── system-overview.md        # Master functional specification
│   ├── technology-overview.md    # Technical architecture specification
│   ├── development-roadmap.md    # Confirmed 7-phase / 20-step roadmap
│   ├── development-progress.md   # Implementation progress & verification log
│   ├── database-design.md        # Incremental PostgreSQL schema & RLS documentation
│   └── permissions-matrix.md     # Initial roles, granular permissions & least-privilege matrix
├── scripts/
│   ├── lib/localSupabase.mjs     # Localhost-only Supabase CLI config resolver
│   └── seed-dev-admin.mjs        # Dev-only bootstrap script for initial admin
├── supabase/
│   ├── config.jsonc              # Local Supabase CLI config (ports 54421–54427)
│   ├── functions/                # Edge Functions (admin-create-employee, public-registration, queue-display)
│   ├── migrations/               # Portable PostgreSQL SQL migrations
│   └── seed.sql                  # Non-sensitive baseline system_settings & DSD topology
├── tests/
│   └── database/                 # Real PostgreSQL + RLS tests (auth, org/branches, RBAC, patients, reception, queues, scheduling)
├── src/
│   ├── app/                      # App entry, providers (Auth/Query/Network/Config), router
│   ├── components/               # ui/, shared/, forms/, tables/
│   ├── features/                 # foundation/, authentication/, organization/, staff/, patients/, reception/, queues/, scheduling/
│   ├── hooks/                    # Shared React hooks (e.g., useOnlineStatus)
│   ├── layouts/                  # AppShellLayout and AuthLayout
│   ├── lib/                      # shadcn/ui helper re-export
│   ├── schemas/                  # Zod schemas (env + common primitives)
│   ├── services/                 # Supabase client, auth/organization/staff/patient/reception/queue/scheduling services
│   ├── styles/                   # Tailwind v4 theme variables & global styles
│   ├── test/                     # Vitest setup
│   ├── types/                    # Shared TypeScript contracts
│   └── utils/                    # Class merging, formatting, idempotency keys
├── .env.example                  # Safe public frontend environment template
├── AGENTS.md                     # Persistent workspace charter & engineering rules
├── components.json               # shadcn/ui configuration
└── package.json
```

---

## Prerequisites

- **Node.js** LTS (v20+ / v26 verified)
- **npm**
- **Git**
- **Docker** + **Supabase CLI** (for local PostgreSQL & Auth)

---

## Installation & Local Startup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the local Supabase stack (applies migrations and `supabase/seed.sql`):
   ```bash
   supabase start
   ```

3. Create `.env.local` (ignored by Git) using values from `supabase status` (or `.env.example` as a template). Only place `VITE_SUPABASE_URL` and the public `VITE_SUPABASE_ANON_KEY` in `.env.local` — never `SERVICE_ROLE_KEY`.

4. Optionally bootstrap a local fictional dev admin user (localhost-only):
   ```bash
   npm run seed:dev-admin
   ```

5. Start the Vite development server:
   ```bash
   npm run dev
   ```

6. Edge Functions (`admin-create-employee`, `public-registration`) are automatically served by `supabase start` under `http://127.0.0.1:54421/functions/v1/` (use `supabase stop && supabase start` or `supabase functions serve` if adding new functions while running).
7. Public patient self-registration opens at `http://localhost:5173/register` without requiring staff login.

---

## Available Scripts

- `npm run dev` — Start the local Vite development server.
- `npm run build` — Run TypeScript project reference build (`tsc -b`) and production Vite bundle (`vite build`).
- `npm run preview` — Preview the production bundle locally.
- `npm run typecheck` — Run strict TypeScript type-checking (`tsc -b --noEmit`).
- `npm run lint` — Run ESLint across `src/`, `scripts/`, and `tests/`.
- `npm test` — Execute Vitest unit and component tests.
- `npm run test:watch` — Run Vitest in watch mode.
- `npm run test:db` — Run live PostgreSQL & RLS security tests against the isolated `dental_clinic_test` Supabase stack (never touches operational `postgres`).
- `npm run test:e2e` — Run real-browser Playwright E2E tests against Vite + isolated `dental_clinic_test` Supabase.
- `npm run seed:dev-admin` — Provision/reset the fictional local dev bootstrap admin.

---

## Security & Data Handling Rules

- **Never commit `.env` or `.env.local`.**
- **Never expose `SUPABASE_SERVICE_ROLE_KEY` or database passwords in `VITE_*` variables or frontend code.**
- **Never use real patient data in development or staging.**
- Follow the sequential order in [docs/development-roadmap.md](docs/development-roadmap.md).
