# StudyMate

## Run locally

```sh
npm install
npm run dev
```

## Supabase Auth

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your local `.env` file. Use only a Supabase publishable/anon key in browser code; never use a service-role key. Configure Supabase Auth's site URL and allowed redirect URLs for your local and production app origins, including `/home` and `/reset-password`.

The sign-up flow stores the full name in Supabase Auth user metadata and does not create a second profile record.

## Achievements

Apply the migrations in `supabase/migrations` to the Supabase project before opening the Achievements page. The achievements migration adds private XP transactions, badge progress, daily and weekly challenges, and database-controlled rewards. XP is currently awarded for verified focus sessions of at least 15 minutes and completed Study Planner tasks; focus sessions are timed by the database and planner completion is recorded through an RPC.

Practice, flashcard, mistake-book, and exam achievements remain visibly locked until those activities have persisted records that can be verified. No public leaderboard is enabled.

The sign-in page uses Supabase's persisted browser session for session restore. Google sign-in is shown only when Google OAuth is enabled in the Supabase project and `VITE_SUPABASE_GOOGLE_ENABLED=true` is set in the app environment.

## Dashboard data

The Home Dashboard uses the authenticated Supabase user's metadata for its greeting and profile. The connected project has a `public.documents` table; learning subjects, lessons, progress, study sessions, streaks, and notifications are not yet available. Today's focus checklist is stored in browser local storage per user and date; it is not synced to Supabase. The quick actions navigate to their existing routes, which remain coming-soon shells until those features are implemented.

## My Documents

Documents use the existing private `study-documents` Storage bucket and `public.documents` table. The current bucket limit is 25 MiB per file, with owner-scoped Storage and row-level security policies. Do not make the bucket public or put a service-role key in the browser.

## Settings

Settings profile details and additional AI/study preferences use the signed-in Supabase Auth user's metadata; profile pictures are stored privately under that user's path in the existing `study-documents` bucket. Planner and Focus Room settings reuse their existing preference tables. Apply `supabase/migrations/20261201151800_settings_feedback.sql` to enable authenticated feedback submissions. Theme and accessibility preferences are saved in the current browser. No self-service account deletion or server-side push notification service is configured.

## AI Studio setup

AI Studio uses the `ai-chat` Supabase Edge Function; Gemini requests and private document downloads happen server-side. The current project does not have this function deployed or the AI conversation tables created. Before using saved conversations or AI analysis:

1. Apply `supabase/migrations/20261201124000_ai_studio.sql` to create the owner-protected conversation, message, attachment, and cached-document-context tables (for example, with `supabase db push` after linking the project).
2. Deploy the function with JWT verification enabled: `supabase functions deploy ai-chat`.
3. Configure `GEMINI_API_KEY` as an Edge Function secret using your securely supplied key. Never use a `VITE_` Gemini key in browser code.

The function caches extracted context per document and reuses it for follow-up questions. AI analysis currently supports PDF, TXT, JPG, and PNG, up to 8 MiB each; the private library may store other allowed formats up to 25 MiB, but DOC/DOCX/PPT/PPTX are not analyzed by AI Studio. Large or unreadable documents return an explicit processing error rather than being treated as readable.

## Spin & Study

Spin & Study uses browser cryptographic randomness to select a wheel segment and the existing authenticated `ai-chat` Edge Function source to generate and evaluate challenges. Deploy or update it with `supabase functions deploy ai-chat`; keep `GEMINI_API_KEY` configured as an Edge Function secret.

Apply `supabase/migrations/20261201124900_spin_study.sql` to enable owner-scoped challenge history and one daily reward claim per account and local date. The migration is proposed only and is not applied to the connected project.

The repository does not yet include a Flashcards page or deck schema. The Flashcard Round wheel segment therefore shows an honest unavailable state and does not create sample cards.