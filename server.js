// Team Pulse: who is available, busy or away right now. Every open page updates the moment someone
// changes their status. Start it with "npm run dev", then open http://localhost:3000

const path = require('node:path');
const express = require('express');
const { createStore } = require('./store');

const app = express();
const PORT = process.env.PORT || 3000;

const STATUSES = ['available', 'busy', 'away'];
// The seed says how many minutes ago each person last changed their status; turn that into a time.
const SEED = require('./data/members.seed.json').map(({ minutesAgo, ...m }) => (
  { ...m, updatedAt: new Date(Date.now() - minutesAgo * 60000).toISOString() }));
const TEAMS = [...new Set(SEED.map((m) => m.team))];
const members = createStore(path.join(__dirname, 'data', 'members.json'), SEED);

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

const byName = (a, b) => a.name.localeCompare(b.name);

// ------------------------------------------------------------------ live updates (Server-Sent Events)
const clients = new Set();                   // every open GET /api/events connection

// Send one message to every open page (done). The page listens for it by its event name.
function broadcast(event, data) {
  const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(message);
}

// Every 25 seconds, send a comment line to every open page (done). Some hosts close a connection that
// stays silent for a minute or so; this keeps it open. Pages ignore comment lines.
setInterval(() => {
  for (const res of clients) res.write(': still here\n\n');
}, 25000);

// GET /api/events: a connection that stays open, so the server can send updates as they happen.
app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write('retry: 3000\n\n');

  clients.add(res);
  req.on('close', () => {
    clients.delete(res);
  });
});

// ------------------------------------------------------------------ the API
// GET /api/members?status=busy&team=Design: the team, A to Z.
app.get('/api/members', (req, res) => {
  const { status, team } = req.query;
  if (status !== undefined && (typeof status !== 'string' || !STATUSES.includes(status))) {
    return res.status(400).json({
      error: `Invalid status filter. Allowed values: ${STATUSES.join(', ')}.`,
    });
  }
  if (team !== undefined && (typeof team !== 'string' || !TEAMS.includes(team))) {
    return res.status(400).json({
      error: `Invalid team filter. Allowed values: ${TEAMS.join(', ')}.`,
    });
  }

  const list = members.all().filter((m) =>
    (status === undefined || m.status === status) && (team === undefined || m.team === team));
  res.json(list.sort(byName));
});

// PATCH /api/members/:id/status: change one person's status. Send { status, note }.
app.patch('/api/members/:id/status', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { status } = body;

  if (typeof status !== 'string' || !STATUSES.includes(status)) {
    return res.status(400).json({
      error: `Status must be one of: ${STATUSES.join(', ')}.`,
    });
  }
  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
    return res.status(400).json({ error: 'Note must be text.' });
  }

  const note = cleanText(body.note);
  if (note.length > 80) {
    return res.status(400).json({ error: 'Note must be 80 characters or fewer.' });
  }

  const list = members.all();
  const member = list.find((m) => m.id === req.params.id);
  if (!member) {
    return res.status(404).json({ error: 'Team member not found.' });
  }

  member.status = status;
  member.note = note;
  member.updatedAt = new Date().toISOString();
  members.save(list);

  broadcast('status', member);
  res.json(member);
});

// GET /api/summary: how many people are in each status, overall and per team.
app.get('/api/summary', (req, res) => {
  const list = members.all();
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const teamStats = new Map(TEAMS.map((team) => [team, { team, available: 0, total: 0 }]));

  for (const m of list) {
    if (counts[m.status] !== undefined) counts[m.status] += 1;
    const entry = teamStats.get(m.team);
    if (entry) {
      entry.total += 1;
      if (m.status === 'available') entry.available += 1;
    }
  }

  res.json({
    total: list.length,
    ...counts,
    teams: [...teamStats.values()],
  });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'There is no API route at this address.' });
});

app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
});

app.listen(PORT, () => {
  console.log(`Team Pulse is running at http://localhost:${PORT}`);
});
