// Team Pulse in the browser: draws the team, charts, live feed, and status controls.

const LABELS = { available: 'Available', busy: 'Busy', away: 'Away' };
const LIVE_LABELS = { live: 'Live', reconnecting: 'Reconnecting...', off: 'Not live yet' };
const DONUT_CIRCUMFERENCE = 2 * Math.PI * 60;
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

const $ = (selector) => document.querySelector(selector);
const dom = {
  grid: $('#grid'),
  meSelect: $('#me'),
  meSection: $('.me'),
  meForm: $('#me-form'),
  meHint: $('#me-hint'),
  note: $('#note'),
  noteCount: $('#note-count'),
  saveNote: $('#save-note'),
  message: $('#message'),
  teamSelect: $('#team'),
  search: $('#search'),
  visibleCount: $('#visible-count'),
  directoryMeta: $('#directory-meta'),
  empty: $('#empty'),
  live: $('#live'),
  liveText: $('#live-text'),
  userPillAvatar: $('#user-pill-avatar'),
  userPillName: $('#user-pill-name'),
  sidebarScope: $('#sidebar-scope'),
  sidebarTeams: $('#sidebar-teams'),
  crumbTeam: $('#crumb-team'),
  summaryTotal: $('#summary-total'),
  donutRatio: $('#donut-ratio'),
  arcAvailable: $('#arc-available'),
  arcBusy: $('#arc-busy'),
  arcAway: $('#arc-away'),
  teamBars: $('#team-bars'),
  awayList: $('#away-list'),
  awayEmpty: $('#away-empty'),
  seeUnavailable: $('#see-unavailable'),
  toggles: [...document.querySelectorAll('.toggle')],
  chips: [...document.querySelectorAll('.chip')],
  navItems: [...document.querySelectorAll('[data-nav-status]')],
};

const state = {
  members: [],
  summary: null,
  filters: { status: 'all', team: 'all', query: '' },
  myId: localStorage.getItem('memberId') || '',
  isSaving: false,
  hasLoadError: false,
  membersReqId: 0,
  summaryReqId: 0,
  messageTimer: null,
  source: null,
  reconnectTimer: null,
};

function say(text, isError = false) {
  clearTimeout(state.messageTimer);
  dom.message.textContent = text;
  dom.message.classList.toggle('error', isError);
  if (text && !isError) {
    state.messageTimer = setTimeout(() => {
      if (dom.message.textContent === text) dom.message.textContent = '';
    }, 3500);
  }
}

function timeAgo(iso) {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return 'just now';
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 1440) return relative.format(-Math.round(minutes / 60), 'hour');
  return relative.format(-Math.round(minutes / 1440), 'day');
}

function initials(name) {
  return name.split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
}

function getSelectedMember() {
  return state.members.find((m) => m.id === state.myId) || null;
}

function syncNoteMeta() {
  dom.noteCount.textContent = `${dom.note.value.length} / 80`;
  const mine = getSelectedMember();
  const isDirty = Boolean(mine) && dom.note.value.trim() !== mine.note;
  if (!mine) {
    dom.meHint.textContent = 'Select your name to update your status';
    dom.meHint.classList.remove('dirty');
  } else if (isDirty) {
    dom.meHint.textContent = 'Unsaved note — press Enter or Save';
    dom.meHint.classList.add('dirty');
  } else {
    dom.meHint.textContent = `Signed in as ${mine.name}`;
    dom.meHint.classList.remove('dirty');
  }
  dom.saveNote.disabled = !mine || state.isSaving;
}

function syncFilterUI() {
  for (const c of dom.chips) {
    c.setAttribute('aria-pressed', String(c.dataset.show === state.filters.status));
  }
  for (const item of dom.navItems) {
    const active = item.dataset.navStatus === state.filters.status;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  const scopeLabel = state.filters.team === 'all' ? 'All Teams' : state.filters.team;
  dom.sidebarScope.textContent = scopeLabel;
  dom.crumbTeam.textContent = scopeLabel;
  dom.teamSelect.value = state.filters.team;
  for (const btn of dom.sidebarTeams.querySelectorAll('.nav-team-btn')) {
    btn.classList.toggle('active', btn.dataset.team === state.filters.team);
  }
  dom.seeUnavailable.textContent = state.filters.status === 'away' ? 'Show All' : 'Filter Away';
}

function setStatusFilter(status) {
  state.filters.status = status;
  syncFilterUI();
  renderGrid();
}

function setTeamFilter(team) {
  state.filters.team = team;
  syncFilterUI();
  renderGrid();
}

function createMemberCard(m, highlight = false) {
  const li = document.createElement('li');
  li.className = `card ${m.status}${m.id === state.myId ? ' mine' : ''}${highlight ? ' is-updated' : ''}`;
  li.dataset.id = m.id;
  li.dataset.updatedAt = m.updatedAt;

  const top = document.createElement('div');
  top.className = 'card-top';

  const avatarWrap = document.createElement('div');
  avatarWrap.className = 'avatar-wrap';
  const avatar = document.createElement('span');
  avatar.className = `avatar team-${m.team.toLowerCase()}`;
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = initials(m.name);
  const avatarDot = document.createElement('span');
  avatarDot.className = 'avatar-dot';
  avatarDot.setAttribute('aria-hidden', 'true');
  avatarWrap.append(avatar, avatarDot);

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = LABELS[m.status] || m.status;
  top.append(avatarWrap, badge);

  const who = document.createElement('div');
  who.className = 'who';
  const name = document.createElement('h3');
  name.textContent = m.name;
  const role = document.createElement('p');
  role.className = 'role';
  role.textContent = m.role;
  who.append(name, role);

  const text = document.createElement('p');
  text.className = 'note';
  text.textContent = m.note;

  const foot = document.createElement('div');
  foot.className = 'card-foot';
  const bar = document.createElement('div');
  bar.className = 'card-bar';
  bar.setAttribute('aria-hidden', 'true');
  const metaRow = document.createElement('div');
  metaRow.className = 'card-meta-row';
  const teamName = document.createElement('span');
  teamName.className = 'team-name';
  teamName.textContent = m.team;
  const when = document.createElement('span');
  when.className = 'when';
  when.textContent = `Updated ${timeAgo(m.updatedAt)}`;
  metaRow.append(teamName, when);
  foot.append(bar, metaRow);

  li.append(top, who, text, foot);
  return li;
}

function renderControls() {
  if (dom.meSelect.options.length === 1 && state.members.length > 0) {
    dom.meSelect.append(...state.members.map((m) => new Option(m.name, m.id)));
    dom.meSelect.value = state.myId;
  }

  const mine = getSelectedMember();
  dom.userPillAvatar.textContent = mine ? initials(mine.name) : '?';
  dom.userPillName.textContent = mine ? mine.name : 'Select member';
  dom.meSection.setAttribute('aria-busy', String(state.isSaving));

  for (const button of dom.toggles) {
    button.setAttribute('aria-pressed', String(Boolean(mine) && mine.status === button.dataset.status));
    button.disabled = !mine || state.isSaving;
  }
  dom.note.disabled = !mine || state.isSaving;
  syncNoteMeta();
}

function getVisibleMembers() {
  const query = state.filters.query.trim().toLowerCase();
  return state.members.filter((m) => {
    if (state.filters.status !== 'all' && m.status !== state.filters.status) return false;
    if (state.filters.team !== 'all' && m.team !== state.filters.team) return false;
    if (!query) return true;
    return (
      m.name.toLowerCase().includes(query) ||
      m.role.toLowerCase().includes(query) ||
      m.team.toLowerCase().includes(query) ||
      m.note.toLowerCase().includes(query)
    );
  });
}

function renderDonut(summary) {
  if (!summary || !summary.total) {
    dom.summaryTotal.textContent = '0 Members';
    dom.donutRatio.textContent = '-';
    for (const arc of [dom.arcAvailable, dom.arcBusy, dom.arcAway]) {
      arc.style.strokeDasharray = `0 ${DONUT_CIRCUMFERENCE}`;
      arc.style.strokeDashoffset = '0';
    }
    return;
  }

  dom.summaryTotal.textContent = `${summary.total} Members`;
  dom.donutRatio.textContent = `${summary.available}/${summary.total}`;

  const segments = [
    { el: dom.arcAvailable, count: summary.available },
    { el: dom.arcBusy, count: summary.busy },
    { el: dom.arcAway, count: summary.away },
  ];
  const nonZeroCount = segments.filter((s) => s.count > 0).length;
  const gap = nonZeroCount > 1 ? 8 : 0;

  let offset = 0;
  for (const seg of segments) {
    if (seg.count <= 0) {
      seg.el.style.strokeDasharray = `0 ${DONUT_CIRCUMFERENCE}`;
      seg.el.style.strokeDashoffset = '0';
      continue;
    }
    const rawLen = (seg.count / summary.total) * DONUT_CIRCUMFERENCE;
    const drawLen = Math.max(0, rawLen - gap);
    seg.el.style.strokeDasharray = `${drawLen} ${DONUT_CIRCUMFERENCE}`;
    seg.el.style.strokeDashoffset = String(-offset);
    offset += rawLen;
  }
}

function renderTeamBreakdown() {
  const teams = state.summary?.teams || [];
  dom.teamBars.replaceChildren(
    ...teams.map((t) => {
      const teamMembers = state.members.filter((m) => m.team === t.team);
      const avail = teamMembers.length ? teamMembers.filter((m) => m.status === 'available').length : t.available;
      const busy = teamMembers.filter((m) => m.status === 'busy').length;
      const away = teamMembers.filter((m) => m.status === 'away').length;
      const total = Math.max(1, t.total);

      const row = document.createElement('div');
      row.className = 'team-bar-row';

      const head = document.createElement('div');
      head.className = 'team-bar-head';
      const title = document.createElement('span');
      title.textContent = t.team;
      const stat = document.createElement('span');
      stat.textContent = `${avail} of ${t.total} available`;
      head.append(title, stat);

      const track = document.createElement('div');
      track.className = 'team-bar-track';
      for (const [kind, count] of [['available', avail], ['busy', busy], ['away', away]]) {
        if (count <= 0) continue;
        const seg = document.createElement('span');
        seg.className = `team-seg ${kind}`;
        seg.style.width = `${(count / total) * 100}%`;
        seg.title = `${t.team}: ${count} ${LABELS[kind].toLowerCase()}`;
        track.append(seg);
      }

      row.append(head, track);
      return row;
    }),
  );

  dom.sidebarTeams.replaceChildren(
    ...teams.map((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nav-team-btn${state.filters.team === t.team ? ' active' : ''}`;
      btn.dataset.team = t.team;
      const label = document.createElement('span');
      label.textContent = t.team;
      const count = document.createElement('span');
      count.className = 'nav-team-count';
      count.textContent = `${t.available}/${t.total}`;
      btn.append(label, count);
      btn.addEventListener('click', () => {
        setTeamFilter(state.filters.team === t.team ? 'all' : t.team);
      });
      return btn;
    }),
  );
}

function renderAwayList() {
  const unavailable = state.members
    .filter((m) => m.status === 'away' || m.status === 'busy')
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'away' ? -1 : 1;
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });

  dom.awayEmpty.hidden = unavailable.length > 0;
  dom.awayList.replaceChildren(
    ...unavailable.map((m) => {
      const li = document.createElement('li');
      li.className = `away-item ${m.status}`;
      li.dataset.updatedAt = m.updatedAt;

      const person = document.createElement('div');
      person.className = 'away-person';
      const av = document.createElement('span');
      av.className = `away-avatar team-${m.team.toLowerCase()}`;
      av.setAttribute('aria-hidden', 'true');
      av.textContent = initials(m.name);

      const info = document.createElement('div');
      info.className = 'away-info';
      const name = document.createElement('p');
      name.className = 'away-name';
      name.textContent = m.name;
      const note = document.createElement('p');
      note.className = 'away-note';
      note.textContent = m.note || m.role;
      info.append(name, note);
      person.append(av, info);

      const right = document.createElement('div');
      right.className = 'away-right';
      const badge = document.createElement('span');
      badge.className = `badge`;
      badge.style.color = `var(--${m.status})`;
      badge.style.background = `var(--${m.status}-soft)`;
      badge.textContent = LABELS[m.status];
      const when = document.createElement('span');
      when.className = 'away-when';
      when.textContent = timeAgo(m.updatedAt);
      right.append(badge, when);

      li.append(person, right);
      return li;
    }),
  );
}

function renderGrid(highlightedId = '') {
  const visible = getVisibleMembers();
  dom.empty.hidden = visible.length > 0;
  dom.visibleCount.textContent = state.members.length > 0 ? `${visible.length} of ${state.members.length}` : '';
  dom.directoryMeta.textContent = visible.length === state.members.length
    ? `${state.members.length} team members`
    : `Showing ${visible.length} matching`;
  dom.grid.replaceChildren(
    ...visible.map((m) => createMemberCard(m, m.id === highlightedId)),
  );
}

function render(highlightedId = '') {
  renderControls();
  renderGrid(highlightedId);
  renderTeamBreakdown();
  renderAwayList();
  syncFilterUI();
}

function refreshTimestamps() {
  for (const card of dom.grid.children) {
    const updatedAt = card.dataset.updatedAt;
    const when = card.querySelector('.when');
    if (updatedAt && when) {
      when.textContent = `Updated ${timeAgo(updatedAt)}`;
    }
  }
  for (const item of dom.awayList.children) {
    const updatedAt = item.dataset.updatedAt;
    const when = item.querySelector('.away-when');
    if (updatedAt && when) {
      when.textContent = timeAgo(updatedAt);
    }
  }
}

async function loadMembers() {
  const reqId = ++state.membersReqId;
  try {
    const res = await fetch('/api/members');
    if (!res.ok) throw new Error(String(res.status));
    const list = await res.json();
    if (reqId !== state.membersReqId) return;
    state.members = list;
    if (state.hasLoadError) {
      state.hasLoadError = false;
      say('');
    }
    render();
  } catch {
    if (reqId !== state.membersReqId) return;
    state.hasLoadError = true;
    say('Could not load the team. Is the server running?', true);
  }
}

async function loadSummary() {
  const reqId = ++state.summaryReqId;
  try {
    const res = await fetch('/api/summary');
    if (!res.ok) throw new Error(String(res.status));
    const summary = await res.json();
    if (reqId !== state.summaryReqId) return;
    state.summary = summary;
    for (const status of Object.keys(LABELS)) {
      $(`#count-${status}`).textContent = summary[status];
    }
    const chosen = state.filters.team;
    dom.teamSelect.replaceChildren(
      new Option('All teams', 'all'),
      ...summary.teams.map((t) => new Option(`${t.team} (${t.available} of ${t.total} available)`, t.team)),
    );
    const hasChosen = [...dom.teamSelect.options].some((opt) => opt.value === chosen);
    state.filters.team = hasChosen ? chosen : 'all';
    dom.teamSelect.value = state.filters.team;
    renderDonut(summary);
    renderTeamBreakdown();
    syncFilterUI();
  } catch {
    if (reqId !== state.summaryReqId) return;
    for (const status of Object.keys(LABELS)) {
      $(`#count-${status}`).textContent = '-';
    }
    renderDonut(null);
  }
}

function upsert(member, { highlight = false } = {}) {
  const index = state.members.findIndex((m) => m.id === member.id);
  if (index === -1) {
    state.members.push(member);
    state.members.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    state.members[index] = member;
  }
  render(highlight ? member.id : '');
  loadSummary();
}

function setLive(liveState) {
  dom.live.dataset.state = liveState;
  dom.liveText.textContent = LIVE_LABELS[liveState];
}

async function updateMyStatus(status) {
  if (!state.myId || state.isSaving) return;
  state.isSaving = true;
  renderControls();
  try {
    const res = await fetch(`/api/members/${encodeURIComponent(state.myId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note: dom.note.value }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      say(data.error || 'Could not update status.', true);
      return;
    }
    dom.note.value = data.note;
    upsert(data, { highlight: true });
    say('Status updated.');
  } catch {
    say('Could not reach the server. Please try again.', true);
  } finally {
    state.isSaving = false;
    renderControls();
  }
}

function connectLive() {
  clearTimeout(state.reconnectTimer);
  if (state.source && state.source.readyState !== EventSource.CLOSED) {
    return;
  }

  const source = new EventSource('/api/events');
  state.source = source;

  source.addEventListener('open', () => {
    setLive('live');
    loadMembers();
    loadSummary();
  });

  source.addEventListener('status', (event) => {
    try {
      const member = JSON.parse(event.data);
      const isExternalChange = member.id !== state.myId || document.activeElement !== dom.note;
      if (member.id === state.myId && document.activeElement !== dom.note) {
        dom.note.value = member.note;
      }
      upsert(member, { highlight: isExternalChange });
    } catch {
      // ignore malformed SSE payloads
    }
  });

  source.addEventListener('error', () => {
    setLive('reconnecting');
    if (source.readyState === EventSource.CLOSED) {
      state.source = null;
      state.reconnectTimer = setTimeout(connectLive, 3000);
    }
  });
}

// Wire up controls
dom.meSelect.addEventListener('change', () => {
  state.myId = dom.meSelect.value;
  localStorage.setItem('memberId', state.myId);
  const mine = getSelectedMember();
  dom.note.value = mine ? mine.note : '';
  say('');
  render();
});

for (const button of dom.toggles) {
  button.addEventListener('click', () => updateMyStatus(button.dataset.status));
}

dom.note.addEventListener('input', syncNoteMeta);

dom.meForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const mine = getSelectedMember();
  if (mine) updateMyStatus(mine.status);
});

for (const chip of dom.chips) {
  chip.addEventListener('click', () => setStatusFilter(chip.dataset.show));
}

for (const item of dom.navItems) {
  item.addEventListener('click', () => setStatusFilter(item.dataset.navStatus));
}

dom.seeUnavailable.addEventListener('click', () => {
  setStatusFilter(state.filters.status === 'away' ? 'all' : 'away');
});

dom.teamSelect.addEventListener('change', (event) => {
  setTeamFilter(event.target.value);
});

dom.search.addEventListener('input', (event) => {
  state.filters.query = event.target.value;
  renderGrid();
});

dom.search.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && dom.search.value) {
    dom.search.value = '';
    state.filters.query = '';
    renderGrid();
  }
});

document.addEventListener('keydown', (event) => {
  if (
    event.key === '/' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)
  ) {
    event.preventDefault();
    dom.search.focus();
  }
});

window.addEventListener('online', () => {
  loadMembers();
  loadSummary();
  connectLive();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    loadMembers();
    loadSummary();
    connectLive();
  }
});

setInterval(refreshTimestamps, 30000);
loadMembers().then(() => {
  const mine = getSelectedMember();
  if (mine) dom.note.value = mine.note;
  syncNoteMeta();
});
loadSummary();
connectLive();
