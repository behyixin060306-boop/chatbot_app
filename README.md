# Agent A-Levels

Production deployments are managed by the connected Vercel web and API projects.

React + Vite slide viewer and Node.js API for the 37-slide Agent A-Levels deck.

## Local development

```bash
npm install
npm run ingest
npm run validate-env -- api
npm run dev:web
npm run dev:api
```

The frontend works as a deck viewer immediately. Add `VITE_API_URL` and the API environment variables to enable authenticated production chat. The ingestion script is intentionally repeatable; it indexes the versioned slide assets into `content/metadata/slides.json`, ready for OCR, reviewed visual descriptions, embeddings, and Supabase upserts.

The API intentionally fails closed for Telegram unless `TELEGRAM_WEBHOOK_SECRET` is configured. Chat and Telegram requests are rate-limited in-process for local development; use Vercel/Supabase-backed rate limiting for a multi-instance production deployment.

## Deployment

Create two Vercel projects from this repository: one rooted at `apps/web` and one at `apps/api`. Configure the variables in each `.env.example` in Vercel. Set Telegram's webhook to `https://<api-domain>/api/telegram/webhook` with the configured secret token.

For the first live deployment:

1. Create a Supabase project, enable the `vector` extension, and run `supabase/migrations/001_init.sql`.
2. Add the Supabase, OpenAI, and Telegram values from the environment templates to the matching Vercel project.
3. Run `npm run ingest` after adding the deck content, then upsert the generated `content/metadata/slides.json` records with the server-side ingestion credentials.
4. Configure Supabase Auth redirect URLs for the web Vercel domain and enable Google OAuth in Supabase Auth providers.
5. Register Telegram's webhook against the API Vercel domain with the same `TELEGRAM_WEBHOOK_SECRET`.
