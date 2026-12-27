# Team Pulse

A live team board: everyone sets Available, Busy or Away with a short note, and every open screen updates at once through Server-Sent Events.

**Live app:** Add your deployed Render URL here once live (e.g. `https://team-pulse.onrender.com`)

**Built for:** Workora Full Stack Development, Task 5 (Team Availability Tracker)

![Screenshot of the app](screenshot.png)

## What it does

- Set your status and a note of up to 80 characters
- Every open screen updates within a second, with no reload (Server-Sent Events)
- Reconnects by itself and catches up after a dropped connection
- Counts by status and team, and filters by status and team
- Clear badges that say the status in words as well as colour

## Start it on your computer

1. Install Node.js 22 or newer.
2. In this folder, run `npm install`.
3. Run `npm run dev` and open http://localhost:3000.
4. To put every status back as it was, stop the server and run `npm run reset`.

## API

| Method | Address | What it does |
|---|---|---|
| GET | /api/members?status=&team= | The team, A to Z, optionally filtered. 400 for an unknown value |
| PATCH | /api/members/:id/status | Changes `{ status, note }`. Answers 200, 400 or 404 |
| GET | /api/summary | Counts by status and by team |
| GET | /api/events | A Server-Sent Events stream: `event: status` for every change |

Every error comes back as JSON: `{ "error": "what went wrong" }`.

## How I checked it

- `npm run check` runs check-api.mjs against the running server (add a URL to test the live app).
- Verified combined `status` + `team` query filters, whitespace normalization and 80-character validation on `PATCH /api/members/:id/status`, SSE streaming via `GET /api/events`, and client `EventSource` reconnect/sync behavior.
- Before submitting, open two browser windows side by side (normal + incognito) to verify live cross-window updates, server restart reconnection, 375 px mobile layout, and save a board screenshot as `screenshot.png`.

## What this project taught me

Server-Sent Events are a great fit when updates flow one way from server to clients and mutations go over standard `PATCH` requests—`EventSource` handles framing and automatic reconnection without extra WebSocket dependencies. The trickiest part was ensuring SSE headers (`X-Accel-Buffering: no`, `res.flushHeaders()`) and disconnect catch-up (`loadMembers()` + `loadSummary()` on `open`) keep every tab consistent after a network drop. Next, I would replace the JSON file store with PostgreSQL using a `CHECK`-constrained schema and add a Redis pub/sub layer so multiple server instances can broadcast updates across clients.
