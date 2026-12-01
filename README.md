# StudyMate

## Run locally

```sh
npm install
npm run dev
```

## Supabase Auth

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your local `.env` file. Use only a Supabase publishable/anon key in browser code; never use a service-role key. Configure Supabase Auth's site URL and allowed redirect URLs for your local and production app origins, including `/home` and `/reset-password`.

The sign-up flow stores the full name in Supabase Auth user metadata and does not create a second profile record.

The sign-in page uses Supabase's persisted browser session for session restore. Google sign-in is shown only when Google OAuth is enabled in the Supabase project and `VITE_SUPABASE_GOOGLE_ENABLED=true` is set in the app environment.

## Dashboard data

The Home Dashboard uses the authenticated Supabase user's metadata for its greeting and profile. The connected project currently has no tables in the `public` schema, so learning materials, study sessions, progress, streaks, and notifications are shown as unavailable rather than sample data. Today's focus checklist is stored in browser local storage per user and date; it is not synced to Supabase. The quick actions navigate to their existing routes, which remain coming-soon shells until those features are implemented.