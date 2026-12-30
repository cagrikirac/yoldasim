# Yoldaşım

A mobile app that finds you a partner with the same goal, so you can check in every day and build a streak together. Built with React Native (Expo), TypeScript and Supabase. The app's language is Turkish.

![Home, discover and partners screens with sample data](docs/screens.png)

## Features

- **Matching:** goals with category, level and weekly availability; partner requests
- **Shared streak:** daily check-ins; one partner can carry the other for a limited number of days, and the limit grows once the streak is established
- **Chat and photos:** photos open only on tap and are no longer accessible after 48 hours
- **Safety:** blocking, reporting, a moderation panel, full account deletion
- **Notifications:** queued in the database and sent by an Edge Function, with user preferences

## Technical points

- The rules live in Postgres: row level security, constraints and SQL functions. The app cannot skip them.
- The streak logic exists both as pure TypeScript functions and in SQL, and both are tested.
- 153 automated tests. The database tests run every migration on an in-memory Postgres (PGlite), so they need no server.

| Folder | Content |
|---|---|
| `app/src/app` | Screens (Expo Router) |
| `app/src/lib` | Rules, API calls, unit tests |
| `app/tests/db` | Database tests |
| `supabase/migrations` | Schema, security rules, SQL functions |
| `supabase/functions` | Edge Functions for push messages and photo cleanup |
| `docs` | Setup guide and data inventory (Turkish) |

## Run it

Needs a recent Node.js version that runs TypeScript files directly (tested with v24.14.0).

```bash
cd app
npm install
npm run preview   # opens in the browser with sample data, no account needed
npm test
```

To use a real backend, copy `.env.example` to `.env.local` and follow [`docs/KURULUM.md`](docs/KURULUM.md).

## Status

The code is complete enough to try, but the app is not released in the stores yet. Developed with the help of an AI assistant (Claude).
