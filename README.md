# Dewar's School — Management Portal

Staff portal for Dewar's School (*Truth & Virtue*): admissions and student records,
classes and subjects, attendance, results and report cards, timetables, fees and
billing, staff accounts, HR letters and parent messaging.

Built with TanStack Start (React 19, Vite), Tailwind CSS 4 and Supabase. Deploys to
Cloudflare Workers.

## Run locally

```bash
npm install
cp .env.example .env      # then fill in your Supabase values
npm run dev               # http://localhost:8080
```

## Build and deploy

```bash
npm run build
npx wrangler deploy
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put ANTHROPIC_API_KEY
```

## Database

SQL migrations are in `supabase/migrations/`. Apply them with the Supabase CLI
(`supabase db push`) or paste them into the SQL editor in order.

## Design

The interface uses one brand colour taken from the school crest (royal blue), warm
paper neutrals, Source Serif 4 for headings and Public Sans for text. Tokens live in
`src/styles.css`; the app shell (sidebar, breadcrumb, page header, `Panel`) is in
`src/components/`.
