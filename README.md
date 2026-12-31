# TestNest

A small, friendly test case workspace. Your team can add, edit, search, filter, and mark cases by module and release. Cases start empty and are saved together in SQLite on the app server.

## Run locally

Requires Node.js 22 or newer.

1. Install packages with `npm install`.
2. Copy `.env.example` to `.env`.
3. Set `APP_PASSWORD` to a team password of at least 12 characters and `SESSION_SECRET` to a random value of at least 32 characters.
4. Start the app with `npm run dev`.
5. Open `http://localhost:5173` and sign in with the team password.

The password is shared by the team. Change it by updating `APP_PASSWORD` and restarting the server. Case data is stored in `DATABASE_PATH` (defaults to `data/testnest.sqlite`).

## Build and run

- `npm test` runs the sign-in, validation, case-sharing, and result-update checks.
- `npm run build` type-checks the app and creates the production UI in `dist/`.
- Set `NODE_ENV=production`, configure the same secrets, and run `npm start` to serve the built UI and API together.

For global access, deploy this standalone app to a Node.js host with HTTPS and a persistent writable disk mounted for `DATABASE_PATH`. Keep one app instance for its SQLite database. Give teammates the deployment URL and team password. The app has not been published or deployed; it does not belong on the Brite API.
