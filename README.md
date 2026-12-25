<div align="center">

# JackYun Web Portal

**Next.js 16 frontend & cloud workspace for JackYun.**

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-38bdf8?style=flat-square)](https://tailwindcss.com/)

[Live Site](https://jackyun.top) · [Desktop Repo](https://github.com/YunfanShi/JackYun) · [Local Dev](./LOCAL_DEVELOPMENT.md) · [Products](https://jackyun.top/products.html)

</div>

---

This repository contains the web frontend (`jackyun-portal/`) deployed to `jackyun.top` and embedded inside [JackYun Desktop](https://github.com/YunfanShi/JackYun) (macOS, self-hosted Web, and Android).

## Stack

- **Framework**: Next.js 16 (App Router, `output: 'standalone'`), React 19, TypeScript 5.9
- **Styling**: Tailwind CSS 4 + Obsidian Glass CSS variable design system
- **Data & Auth**: Supabase (Auth, RLS, Storage) + Azure PostgreSQL workspace sync (v5) + IndexedDB local repository
- **Rendering**: KaTeX (`remark-math` / `rehype-katex`), `react-markdown`, `highlight.js`, `docx` export
- **AI**: Unified `/api/llm-proxy` supporting OpenAI-compatible providers and Google Gemini

## Repository Layout

```text
.
├── jackyun-portal/          # Next.js 16 application (primary codebase)
│   ├── src/app/             # App Router pages & API routes
│   ├── src/components/      # Shared UI, modules, settings, and desktop/mobile views
│   ├── src/lib/             # Sync repository, FSRS/CUE engine, i18n, PWA routes
│   ├── public/              # Static assets, products.html, Companion downloads
│   ├── supabase/            # SQL migrations & local Supabase config
│   ├── azure/               # Azure PostgreSQL & Functions sync backend
│   └── docs/                # Technical notes, migration logs, and test reports
├── LOCAL_DEVELOPMENT.md     # Local setup guide
└── *.html                   # Legacy static entry pages (archived / bridged)
```

## Local Development

Requires **Node.js 22+** (or 24 LTS) and **Docker Desktop** (for isolated local Supabase).

```bash
cd jackyun-portal
npm ci
npm run db:start
npm run db:check
npm run dev:local
```

- App: `http://localhost:3000`
- Local Supabase Studio: `http://127.0.0.1:54323`

`dev:local` generates a git-ignored `.env.local` pointing only to the isolated local Docker instance (`jackyun-portal-test`). See [`LOCAL_DEVELOPMENT.md`](./LOCAL_DEVELOPMENT.md) for details.

## Common Scripts (`jackyun-portal/`)

```bash
npm run dev          # Start Next.js dev server
npm run build        # Production build (webpack)
npm run lint         # ESLint check
npm run test:sync    # Workspace sync & IndexedDB regression tests
npm run test:mobile-ui # Playwright mobile viewport checks
```

## Environment Variables (Production)

Required server-only variables (do not prefix with `NEXT_PUBLIC_`):

- `SUPABASE_SERVICE_ROLE_KEY` — Server-side Supabase admin access
- `AI_CONFIG_ENCRYPTION_KEY` — AES-256-GCM key for stored provider/user API keys

Public client variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

## Documentation

- [`LOCAL_DEVELOPMENT.md`](./LOCAL_DEVELOPMENT.md) — local database and dev workflow
- [`jackyun-portal/docs/azure-database-feasibility.md`](./jackyun-portal/docs/azure-database-feasibility.md) — Azure + Supabase hybrid sync architecture
- [`jackyun-portal/azure/README.md`](./jackyun-portal/azure/README.md) — Azure infrastructure & backend deployment
- [`jackyun-portal/public/products.html`](./jackyun-portal/public/products.html) — JackYun product family showcase
