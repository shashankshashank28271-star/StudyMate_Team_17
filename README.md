# StudyMate

## Run locally

```sh
npm install
npm run dev
```

## Supabase Auth

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your local `.env` file. Use only a Supabase publishable/anon key in browser code; never use a service-role key. Configure Supabase Auth's site URL and allowed redirect URLs for your local and production app origins, including `/home` and `/reset-password`.

The sign-up flow stores the full name in Supabase Auth user metadata and does not create a second profile record.