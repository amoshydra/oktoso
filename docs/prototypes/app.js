const captureParam = new URLSearchParams(location.search).get("capture");
const captureMode =
  captureParam === "inbox" || captureParam === "session" ? captureParam : null;
const captureNow = captureMode ? Date.UTC(2026, 9, 27, 10, 52, 0) : undefined;
const now = captureNow ?? Date.now();
const nowMs = () => captureNow ?? Date.now();
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const icons = {
  inbox: '<path d="M4 5h16v14H4z"/><path d="M4 13h4l2 2h4l2-2h4"/>',
  activity: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  sessions: '<path d="M5 5h14v10H9l-4 4V5z"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  providers: '<path d="M4 7h16M7 4v6M4 17h16M17 14v6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  send: '<path d="m5 12 14-7-4 7 4 7-14-7z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  moon: '<path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5z"/>',
  details: '<path d="M4 5h16v14H4z"/><path d="M15 5v14"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v6H4V6h6"/>',
  terminal: '<path d="m5 7 5 5-5 5M12 17h7"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  alert: '<path d="M12 3 2 21h20L12 3z"/><path d="M12 9v5M12 18h.01"/>',
  voice: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  attach: '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L14 3a3.5 3.5 0 0 1 5 5l-9.5 9.5a2 2 0 0 1-3-3L15 6"/>',
  bulb: '<path d="M12 3a5 5 0 0 0-3 9v2h6v-2a5 5 0 0 0-3-9z"/><path d="M10 18h4M10.5 21h3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
};

function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || ''}</svg>`;
}

function brandMark(size = 36) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 512 512" aria-hidden="true" focusable="false">
    <rect width="512" height="512" rx="116" fill="var(--accent)"/>
    <path d="M 256 96 L 369 143 L 416 256 L 369 369 L 256 416 L 143 369 L 96 256 L 143 143 Z" fill="none" stroke="var(--on-accent)" stroke-width="44" stroke-linejoin="round"/>
    <circle cx="256" cy="256" r="44" fill="var(--on-accent)"/>
  </svg>`;
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

const MODEL_LABELS = {
  'claude-sonnet': 'Claude Sonnet',
  'hermes-agent': 'Hermes Agent',
};

function prettyModel(model) {
  return MODEL_LABELS[model] || model;
}

function relative(ts) {
  const delta = nowMs() - ts;
  if (delta < minute) return 'now';
  const minutes = Math.floor(delta / minute);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(delta / hour);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(delta / day);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const providers = [
  {
    id: 'desktop-opencode',
    name: 'desktop-opencode',
    type: 'opencode',
    label: 'OpenCode',
    baseUrl: '192.0.2.2:4096',
    status: 'online',
    enabled: true,
    version: '2.0.22',
    caps: ['list', 'read', 'send', 'create', 'stream', 'permissions', 'forms', 'move'],
    mark: 'OC',
  },
  {
    id: 'laptop-opencode',
    name: 'laptop-opencode',
    type: 'opencode',
    label: 'OpenCode',
    baseUrl: '192.0.2.3:4096',
    status: 'online',
    enabled: true,
    version: '2.0.22',
    caps: ['list', 'read', 'send', 'create', 'stream', 'permissions', 'forms', 'move'],
    mark: 'OC',
  },
  {
    id: 'openwebui',
    name: 'openwebui',
    type: 'openwebui',
    label: 'Open WebUI',
    baseUrl: 'openwebui.example',
    status: 'auth-error',
    enabled: true,
    version: '0.6',
    caps: ['list', 'read', 'send', 'create', 'stream'],
    mark: 'OW',
    error: 'API key rejected. Update the provider token.',
  },
  {
    id: 'rpi-hermes',
    name: 'rpi-hermes',
    type: 'hermes',
    label: 'Hermes',
    baseUrl: '192.0.2.4:8642',
    status: 'unknown',
    enabled: false,
    version: '0.9',
    caps: ['list', 'read', 'send', 'create', 'stream', 'interrupt', 'approvals'],
    mark: 'H',
    error: 'Last seen 4m ago.',
  },
];

function providerByID(id) {
  return providers.find((provider) => provider.id === id);
}

function providerClass(type) {
  return type === 'openwebui' ? 'openwebui' : type === 'hermes' ? 'hermes' : 'opencode';
}

function providerLabel(provider) {
  return provider ? provider.label : 'Unknown';
}

function sessionByRef(ref) {
  return sessions.find((session) => session.ref === ref);
}

function message(role, text, extra = {}) {
  return { role, text, time: now - 8 * minute, ...extra };
}

const sessions = [
  {
    ref: 'desktop-opencode:ses_auth',
    providerID: 'desktop-opencode',
    nativeID: 'ses_auth',
    title: 'Fix auth race in gateway',
    project: 'oktoso',
    directory: '/home/me/oktoso',
    agent: 'build',
    model: 'claude-sonnet',
    status: 'running',
    unread: false,
    pinned: true,
    updated: now - 2 * minute,
    createdAt: now - 46 * minute,
    attention: 'permission',
    cost: 0.42,
    tokens: '142k',
    messages: [
      message('user', 'Fix the auth race in the gateway. The refresh path has two writers and the token rotates while a request is reading it.', { time: now - 40 * minute }),
      message('assistant', 'The race comes from two writers sharing the refresh token. One rotates it while the other reads it. I will serialize rotation and add a test around the failing path.', {
        time: now - 38 * minute,
        reasoning: 'I checked the refresh path first. The token store has a read-modify-write pair without a lock. The test failure is deterministic when two requests land within the same tick.',
      }),
      message('tool', 'read src/auth/refresh.ts', {
        tool: 'read',
        status: 'completed',
        body: '// refresh token rotation\n// two callers can enter rotate() before the write',
        time: now - 37 * minute,
      }),
      message('user', 'Continue with the failing test.', { time: now - 6 * minute }),
      message('assistant', 'The failing test is in `auth.test.ts`. I am narrowing it to the double-refresh case first.\n\n```sh\npnpm test -- auth.test.ts\n```\n\nThen I will make rotation idempotent for the same token generation.', { time: now - 1 * minute, streaming: true }),
    ],
  },
  {
    ref: 'laptop-opencode:ses_index',
    providerID: 'laptop-opencode',
    nativeID: 'ses_index',
    title: 'Refactor session index',
    project: 'oktoso-api',
    directory: '/home/me/oktoso-api',
    agent: 'build',
    model: 'claude-sonnet',
    status: 'idle',
    unread: true,
    updated: now - 18 * minute,
    createdAt: now - 3 * hour,
    attention: 'unread',
    cost: 0.18,
    tokens: '68k',
    messages: [
      message('user', 'Make the session index tolerant of provider restarts.', { time: now - 70 * minute }),
      message('assistant', 'I moved provider discovery into its own loop and kept the session cache warm across reconnects. The index now reconciles by native session ID instead of assuming the list is complete.', { time: now - 18 * minute }),
    ],
  },
  {
    ref: 'openwebui:chat_q4',
    providerID: 'openwebui',
    nativeID: 'chat_q4',
    title: 'Q4 planning',
    project: 'Product',
    directory: '/openwebui/Product',
    agent: 'assistant',
    model: 'hermes-agent',
    status: 'idle',
    unread: true,
    updated: now - 22 * minute,
    createdAt: now - 5 * hour,
    attention: 'unread',
    cost: 0.03,
    tokens: '12k',
    messages: [
      message('user', 'Pull the launch risks into three buckets: product, platform, and go-to-market.', { time: now - 60 * minute }),
      message('assistant', 'I pulled the launch risks into three buckets. Product risks center on the onboarding flow; platform risks are mostly rate limits and the export path; go-to-market risks are pricing clarity and support load.', {
        time: now - 22 * minute,
        reasoning: 'I grouped the notes by the team that owns the mitigation, then collapsed duplicate risks from the launch review.',
      }),
    ],
  },
  {
    ref: 'rpi-hermes:hermes_pi',
    providerID: 'rpi-hermes',
    nativeID: 'hermes_pi',
    title: 'Pi deployment notes',
    project: 'rpi',
    directory: '/home/pi/hermes',
    agent: 'hermes',
    model: 'hermes-agent',
    status: 'idle',
    unread: false,
    updated: now - 58 * minute,
    createdAt: now - 2 * hour,
    attention: 'question',
    cost: 0.01,
    tokens: '4k',
    messages: [
      message('user', 'Write the deployment notes for the Pi gateway.', { time: now - 80 * minute }),
      message('assistant', 'I have the systemd unit and the environment file. Pick a default model and I will finish the notes with the exact gateway command.', { time: now - 58 * minute }),
    ],
  },
  {
    ref: 'desktop-opencode:ses_rust',
    providerID: 'desktop-opencode',
    nativeID: 'ses_rust',
    title: 'Port hub to Rust',
    project: 'oktoso',
    directory: '/home/me/oktoso',
    agent: 'build',
    model: 'claude-sonnet',
    status: 'error',
    unread: false,
    updated: now - 2 * hour,
    createdAt: now - 4 * hour,
    attention: 'error',
    cost: 0.09,
    tokens: '31k',
    messages: [
      message('user', 'Prototype the Rust provider adapter.', { time: now - 3 * hour }),
      message('assistant', 'The first pass compiles, but the SSE parser fails when the provider sends a comment frame.', { time: now - 2 * hour, error: true }),
    ],
  },
  {
    ref: 'openwebui:chat_launch',
    providerID: 'openwebui',
    nativeID: 'chat_launch',
    title: 'Launch risks review',
    project: 'Product',
    directory: '/openwebui/Product',
    agent: 'assistant',
    model: 'hermes-agent',
    status: 'idle',
    unread: false,
    updated: now - 28 * hour,
    createdAt: now - 2 * day,
    messages: [
      message('user', 'Review the launch checklist.', { time: now - 30 * hour }),
      message('assistant', 'The checklist is complete except for the rollback owner and the customer-facing status page copy.', { time: now - 28 * hour }),
    ],
  },
  {
    ref: 'laptop-opencode:ses_glasses',
    providerID: 'laptop-opencode',
    nativeID: 'ses_glasses',
    title: 'Even G2 inbox prototype',
    project: 'oktoso-glasses',
    directory: '/home/me/oktoso-glasses',
    agent: 'build',
    model: 'claude-sonnet',
    status: 'idle',
    unread: false,
    updated: now - 32 * hour,
    createdAt: now - 3 * day,
    messages: [
      message('user', 'Draft the glasses inbox flow.', { time: now - 33 * hour }),
      message('assistant', 'The inbox should show one blocking item at a time with the action in the footer. Long text belongs on the phone.', { time: now - 32 * hour }),
    ],
  },
  {
    ref: 'rpi-hermes:hermes_models',
    providerID: 'rpi-hermes',
    nativeID: 'hermes_models',
    title: 'Model inventory',
    project: 'rpi',
    directory: '/home/pi/hermes',
    agent: 'hermes',
    model: 'hermes-agent',
    status: 'offline',
    unread: false,
    updated: now - 2 * day,
    createdAt: now - 4 * day,
    messages: [
      message('user', 'List the local models the gateway can reach.', { time: now - 2 * day }),
      message('assistant', 'The Pi can reach the gateway but not the local model server. Check the WireGuard route and the model server bind address.', { time: now - 2 * day }),
    ],
  },
];

let attention = [
  {
    id: 'desktop-opencode:permission:per_123',
    sessionRef: 'desktop-opencode:ses_auth',
    type: 'permission',
    priority: 'blocking',
    title: 'Run shell command',
    summary: 'git push origin main',
    createdAt: now - 2 * minute,
    actions: [
      { id: 'approve_once', label: 'Allow once', style: 'primary' },
      { id: 'approve_always', label: 'Always allow' },
      { id: 'deny', label: 'Deny', style: 'danger' },
    ],
  },
  {
    id: 'rpi-hermes:question:frm_1',
    sessionRef: 'rpi-hermes:hermes_pi',
    type: 'question',
    priority: 'blocking',
    title: 'Which model should the gateway use?',
    summary: 'Hermes needs a default model for the Pi gateway.',
    createdAt: now - 14 * minute,
    options: ['Hermes 3 70B', 'Hermes 3 8B', 'Custom'],
    actions: [{ id: 'answer', label: 'Answer', style: 'primary' }],
  },
  {
    id: 'laptop-opencode:unread:ses_index',
    sessionRef: 'laptop-opencode:ses_index',
    type: 'unread',
    priority: 'normal',
    title: 'Refactor session index',
    summary: 'The index now reconciles by native session ID.',
    createdAt: now - 18 * minute,
    actions: [{ id: 'mark_read', label: 'Mark read' }],
  },
  {
    id: 'desktop-opencode:error:ses_rust',
    sessionRef: 'desktop-opencode:ses_rust',
    type: 'error',
    priority: 'high',
    title: 'Port hub to Rust',
    summary: 'SSE parser fails on a comment frame.',
    createdAt: now - 2 * hour,
    actions: [
      { id: 'retry', label: 'Retry', style: 'primary' },
      { id: 'dismiss', label: 'Dismiss' },
    ],
  },
];

const state = {
  view: 'overview',
  selectedRef: 'desktop-opencode:ses_auth',
  providerFilter: 'all',
  sessionQuery: '',
  inboxFilter: 'all',
  searchQuery: '',
  detailsOpen: false,
  detailsClosed: false,
  undoRef: null,
  undoPromptOpen: false,
  filesRestored: false,
  restoreConfirmOpen: false,
  retryReviewID: null,
  composerMenuOpen: false,
  newSessionOpen: false,
  moveOpen: false,
};

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
let toastTimer;

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('oktoso-theme', theme);
}

const savedTheme = captureMode ? 'dark' : localStorage.getItem('oktoso-theme') || 'dark';
setTheme(savedTheme);

function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1900);
}

function selectedSession() {
  return sessionByRef(state.selectedRef) || sessions[0];
}

function attentionForSession(ref) {
  return attention.find((item) => item.sessionRef === ref);
}

function filteredSessions() {
  const query = state.sessionQuery.trim().toLowerCase();
  return sessions
    .filter((session) => {
      const provider = providerByID(session.providerID);
      if (state.providerFilter !== 'all' && provider?.type !== state.providerFilter) return false;
      if (!query) return true;
      return [session.title, session.project, session.directory, provider?.label, provider?.name]
        .join(' ')
        .toLowerCase()
        .includes(query);
    })
    .sort((a, b) => b.updated - a.updated);
}

function groupSessions(list) {
  const groups = new Map();
  for (const session of list) {
    const label = session.pinned
      ? 'Pinned'
      : nowMs() - session.updated < day
        ? 'Today'
        : nowMs() - session.updated < 2 * day
          ? 'Yesterday'
          : 'Earlier';
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(session);
  }
  return groups;
}

function renderRail() {
  const items = [
    ['overview', 'Overview', 'activity'],
    ['inbox', 'Inbox', 'inbox'],
    ['sessions', 'Sessions', 'sessions'],
    ['search', 'Search', 'search'],
    ['providers', 'Providers', 'providers'],
    ['settings', 'Settings', 'settings'],
  ];
  const count = attention.filter((item) => item.priority === 'blocking').length;

  document.getElementById('rail').innerHTML = `
    <div class="rail-logo" role="img" aria-label="Oktoso" title="Oktoso">${brandMark(36)}</div>
    ${items
      .map(
        ([view, label, iconName]) => `
        <button class="rail-btn ${state.view === view ? 'active' : ''}" data-view="${view}" title="${label}">
          ${icon(iconName, 18)}
          <span class="label">${label}</span>
          ${view === 'inbox' && count ? `<span class="count">${count}</span>` : ''}
        </button>`,
      )
      .join('')}
    <div class="rail-footer">
      <div class="rail-status">
        <span><i style="background:var(--success)"></i>${providers.filter((provider) => provider.status === 'online').length} live</span>
        <span><i style="background:var(--faint)"></i>${providers.filter((provider) => provider.status !== 'online').length} down</span>
      </div>
      <button class="theme-btn" data-theme-toggle title="Toggle theme" aria-label="Toggle theme">
        ${icon(document.documentElement.dataset.theme === 'light' ? 'moon' : 'sun', 15)}
      </button>
    </div>
  `;
}

function renderBottomNav() {
  const items = [
    ['overview', 'Overview', 'activity'],
    ['inbox', 'Inbox', 'inbox'],
    ['sessions', 'Sessions', 'sessions'],
    ['search', 'Search', 'search'],
    ['settings', 'Settings', 'settings'],
  ];
  const count = attention.filter((item) => item.priority === 'blocking').length;

  document.getElementById('bottom-nav').innerHTML = items
    .map(
      ([view, label, iconName]) => `
      <button class="bottom-btn ${state.view === view ? 'active' : ''}" data-view="${view}">
        ${icon(iconName, 19)}
        <span>${label}</span>
        ${view === 'inbox' && count ? `<span class="count">${count}</span>` : ''}
      </button>`,
    )
    .join('');
}

function renderSidebar() {
  const list = filteredSessions();
  const groups = groupSessions(list);
  const filters = [
    ['all', 'All'],
    ['opencode', 'OpenCode'],
    ['openwebui', 'Open WebUI'],
    ['hermes', 'Hermes'],
  ];

  document.getElementById('sidebar').innerHTML = `
    <div class="sidebar-head">
      <div class="sidebar-title">Sessions</div>
      <button class="icon-btn" data-new-session title="New session" aria-label="New session">${icon('plus', 16)}</button>
    </div>
    <div class="sidebar-search">
      <input id="session-search" placeholder="Search sessions" value="${esc(state.sessionQuery)}" aria-label="Search sessions" />
    </div>
    <div class="filters">
      ${filters
        .map(
          ([value, label]) =>
            `<button class="chip ${state.providerFilter === value ? 'active' : ''}" data-provider-filter="${value}">${label}</button>`,
        )
        .join('')}
    </div>
    <div class="session-list" id="session-list">
      ${renderSessionListInner(groups)}
    </div>
  `;
}

function renderSessionListInner(groups) {
  if (groups.size === 0) {
    return '<div class="empty" style="margin:12px 4px"><strong>No sessions</strong>Adjust the filter or start a new session.</div>';
  }
  const order = ['Pinned', 'Today', 'Yesterday', 'Earlier'];
  const entries = [...groups.entries()].sort((left, right) => {
    const leftIndex = order.indexOf(left[0]);
    const rightIndex = order.indexOf(right[0]);
    return (leftIndex === -1 ? order.length : leftIndex) - (rightIndex === -1 ? order.length : rightIndex);
  });
  return entries
    .map(([label, rows]) => {
      return `
        <div class="list-label">${esc(label)}</div>
        ${rows
          .map((session) => {
            const provider = providerByID(session.providerID);
            const item = attentionForSession(session.ref);
            const active = state.selectedRef === session.ref;
            return `
              <button class="session-row ${active ? 'active' : ''} ${session.unread ? 'unread' : ''}" data-session="${esc(session.ref)}">
                <span class="session-dot ${esc(session.status)}" aria-hidden="true"></span>
                <span class="session-main">
                  <span class="session-title">${esc(session.title)}</span>
                  <span class="session-meta">
                    <span class="provider-badge ${providerClass(provider?.type || '')}"><i></i>${esc(providerLabel(provider))}</span>
                    <span>${esc(session.project)}</span>
                  </span>
                </span>
                <span class="session-flags">
                  <span class="session-time${session.unread ? ' unread' : ''}">${session.unread ? '<span class="unread-dot" aria-hidden="true"></span>' : ''}${relative(session.updated)}</span>
                  ${item && item.type !== 'unread' ? '<span class="attention-mini" role="img" aria-label="Needs attention" title="Needs attention"></span>' : ''}
                </span>
                <span class="sr-only">${esc(session.status)}${session.unread ? ', unread' : ''}${item ? ', needs attention' : ''}</span>
              </button>`;
          })
          .join('')}
      `;
    })
    .join('');
}

function topbar(title, sub, actions = '', back = false) {
  return `
    <div class="topbar">
      ${back ? `<button class="icon-btn mobile-back" data-view="sessions" aria-label="Back">${icon('back', 17)}</button>` : ''}
      <div style="min-width:0">
        <h1 class="topbar-title">${esc(title)}</h1>
        ${sub ? `<div class="topbar-sub">${esc(sub)}</div>` : ''}
      </div>
      <div class="topbar-spacer"></div>
      <div class="topbar-actions">${actions}</div>
    </div>
  `;
}

function parseTokens(value) {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^([0-9.]+)([km])?$/i);
  if (!match) return null;
  const base = Number(match[1]);
  const scale = match[2]?.toLowerCase() === 'm' ? 1_000_000 : match[2]?.toLowerCase() === 'k' ? 1_000 : 1;
  return Math.round(base * scale);
}

function compact(value) {
  if (value === null) return '—';
  if (value < 1000) return String(Math.round(value));
  if (value < 999_500) return `${(value / 1000).toFixed(value < 9995 ? 1 : 0)}k`;
  return `${(value / 1_000_000).toFixed(1)}M`;
}

function needsStrip() {
  const count = (type) => attention.filter((item) => item.type === type).length;
  const approvals = count('permission') + count('approval');
  const questions = count('question');
  const unread = count('unread');
  const errors = count('error');
  const total = approvals + questions + unread + errors;
  if (total === 0) return '';
  const parts = [
    approvals ? `${approvals} approval${approvals === 1 ? '' : 's'}` : '',
    questions ? `${questions} question${questions === 1 ? '' : 's'}` : '',
    unread ? `${unread} unread` : '',
    errors ? `${errors} error${errors === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  return `<section class="overview-needs" aria-label="Work waiting on you">
    <p class="overview-needs-copy"><strong>${total} need${total === 1 ? 's' : ''} you</strong><span class="overview-needs-parts">${parts.join(' · ')}</span></p>
    <button class="link-button overview-needs-open" type="button" data-view="inbox">Open Inbox →</button>
  </section>`;
}

function hubHealth() {
  const online = providers.filter((provider) => provider.status === 'online').length;
  return `<details class="hub-health">
    <summary class="hub-health-summary">
      <h2>Hub health</h2>
      <span class="hub-health-facts ${online === providers.length ? 'ok' : 'warn'}">${online === providers.length ? '' : '<span class="hub-health-dot" aria-hidden="true"></span>'}${online} / ${providers.length} providers online · up 4h 12m · v0.3.5</span>
      <span class="hub-health-chevron">${icon('chevron', 16)}</span>
    </summary>
    <div class="hub-health-body">
      <div class="hub-health-group">
        <div class="hub-health-label">${online} of ${providers.length} providers online
          <span class="hub-health-actions">
            <button class="link-button" type="button" data-view="providers">Manage providers</button>
            <button class="btn small" type="button" data-check-provider>Recheck</button>
          </span>
        </div>
        <ul class="hub-health-providers">
          ${providers
            .map(
              (provider) => `<li class="hub-health-provider">
                <span class="provider-mark ${esc(provider.type)}">${esc(provider.mark)}</span>
                <span class="hub-health-name">${esc(provider.name)}</span>
                <span class="status-chip ${esc(provider.status)}"><i></i>${esc(provider.status)}</span>
              </li>`,
            )
            .join('')}
        </ul>
      </div>
      <div class="hub-health-group">
        <div class="hub-health-label">Runtime</div>
        <div class="hub-health-runtime">
          <div class="detail-stat"><span>Version</span><span>0.3.5</span></div>
          <div class="detail-stat"><span>Uptime</span><span>4h 12m</span></div>
          <div class="detail-stat"><span>Event sequence</span><span>359,731</span></div>
          <div class="detail-stat"><span>Subscribers</span><span>2</span></div>
          <div class="detail-stat"><span>Replay buffer</span><span>500</span></div>
          <div class="detail-stat"><span>Storage</span><span>json</span></div>
          <div class="detail-stat"><span>Node</span><span>24</span></div>
        </div>
      </div>
      <p class="usage-note">Safe operational state. No provider credentials or message bodies.</p>
    </div>
  </details>`;
}

function renderOverview() {
  const rows = new Map();
  for (const session of sessions) {
    const key = providerLabel(providerByID(session.providerID));
    const row = rows.get(key) ?? { label: key, sessions: 0, tokens: 0, cost: 0, tokensSeen: 0, costSeen: 0 };
    row.sessions += 1;
    const tokens = parseTokens(session.tokens);
    if (tokens !== null) {
      row.tokens += tokens;
      row.tokensSeen += 1;
    }
    if (typeof session.cost === 'number') {
      row.cost += session.cost;
      row.costSeen += 1;
    }
    rows.set(key, row);
  }
  const list = [...rows.values()].sort((left, right) => right.cost - left.cost || right.sessions - left.sessions);
  const total = list.reduce(
    (acc, row) => ({
      sessions: acc.sessions + row.sessions,
      tokens: acc.tokens + row.tokens,
      cost: acc.cost + row.cost,
      tokensSeen: acc.tokensSeen + row.tokensSeen,
      costSeen: acc.costSeen + row.costSeen,
    }),
    { sessions: 0, tokens: 0, cost: 0, tokensSeen: 0, costSeen: 0 },
  );
  const missingCost = total.sessions - total.costSeen;

  return `
    ${topbar('Overview', 'Live work, cost, and hub health')}
    <div class="content">
      <div class="page wide">
        ${needsStrip()}
        <div class="overview-grid">
        <section class="shells-panel">
          <div class="shells-head">
            <div>
              <h2>Shells</h2>
              <p>2 running across 2 providers.</p>
            </div>
            <button class="btn small" type="button">Refresh</button>
          </div>
          <ul class="shell-list">
            <li class="shell-item">
              <div class="shell-item-head">
                ${icon('terminal', 16)}
                <code class="shell-item-command">pnpm dev</code>
                <span class="status-chip running"><i></i>running</span>
                <span class="shell-item-time">18m 04s</span>
              </div>
              <div class="shell-item-meta">
                <span>Desktop OpenCode</span>
                <button class="link-button" type="button">Refactor session index</button>
                <span class="mono">/home/me/oktoso-api</span>
              </div>
              <div class="shell-actions">
                <button class="link-button" type="button">Show output</button>
                <button class="link-button" type="button">Copy</button>
                <button class="link-button shell-stop" type="button">Stop</button>
              </div>
            </li>
            <li class="shell-item">
              <div class="shell-item-head">
                ${icon('terminal', 16)}
                <code class="shell-item-command">watch -n 5 pnpm test</code>
                <span class="status-chip running"><i></i>running</span>
                <span class="shell-item-time">42s</span>
              </div>
              <div class="shell-item-meta">
                <span>Desktop OpenCode</span>
                <button class="link-button" type="button">Fix auth race in gateway</button>
                <span class="mono">/home/me/oktoso</span>
              </div>
              <div class="shell-actions">
                <button class="link-button" type="button">Copy</button>
                <button class="link-button shell-stop" type="button">Stop</button>
              </div>
            </li>
          </ul>
          <div class="shell-links">
            <div class="usage-note">Ports &amp; URLs</div>
            <div class="shell-link-list">
              <a class="shell-link" href="http://localhost:5173/" target="_blank" rel="noreferrer">localhost:5173</a>
              <span class="shell-link shell-link-plain">port 3000</span>
            </div>
          </div>
        </section>
        <section class="usage-panel">
          <div class="usage-head">
            <div>
              <h2>Usage</h2>
              <p>Token and cost totals for ${total.sessions} session${total.sessions === 1 ? '' : 's'}.</p>
            </div>
          </div>
          <div class="usage-filter">
            <span class="filter-label">Group by</span>
            <button class="chip active" type="button" aria-pressed="true">Provider</button>
            <button class="chip" type="button" aria-pressed="false">Project</button>
            <button class="chip" type="button" aria-pressed="false">Model</button>
            <button class="chip" type="button" aria-pressed="false">Day</button>
          </div>
          <table class="usage-table">
            <thead>
              <tr><th>Provider</th><th class="num">Sessions</th><th class="num">Tokens</th><th class="num">Cost</th></tr>
            </thead>
            <tbody>
              ${list
                .map(
                  (row) => `<tr>
                    <td>${esc(row.label)}</td>
                    <td class="num" data-label="Sessions">${row.sessions}</td>
                    <td class="num" data-label="Tokens">${row.tokensSeen ? compact(row.tokens) : '—'}</td>
                    <td class="num" data-label="Cost">${row.costSeen ? `$${row.cost.toFixed(2)}` : '—'}</td>
                  </tr>`,
                )
                .join('')}
              <tr class="usage-total">
                <td>Reported total</td>
                <td class="num" data-label="Sessions">${total.sessions}</td>
                <td class="num" data-label="Tokens">${total.tokensSeen ? compact(total.tokens) : '—'}</td>
                <td class="num" data-label="Cost">${total.costSeen ? `$${total.cost.toFixed(2)}` : '—'}</td>
              </tr>
            </tbody>
          </table>
          <p class="usage-note">${missingCost > 0 ? `${missingCost} of ${total.sessions} sessions reported no cost. ` : ''}Sessions are read from providers, not stored here.</p>
        </section>
        </div>
        ${hubHealth()}
      </div>
    </div>
  `;
}

function renderInbox() {
  const filtered = attention.filter((item) => {
    if (state.inboxFilter === 'all') return true;
    if (state.inboxFilter === 'approvals') return item.type === 'permission' || item.type === 'approval';
    if (state.inboxFilter === 'questions') return item.type === 'question';
    if (state.inboxFilter === 'unread') return item.type === 'unread';
    if (state.inboxFilter === 'errors') return item.type === 'error';
    return true;
  });

  const groups = [
    ['Blocking', filtered.filter((item) => item.priority === 'blocking')],
    ['Unread', filtered.filter((item) => item.type === 'unread')],
    ['Errors', filtered.filter((item) => item.type === 'error')],
  ];

  const filters = [
    ['all', `All ${attention.length}`],
    ['approvals', 'Approvals'],
    ['questions', 'Questions'],
    ['unread', 'Unread'],
    ['errors', 'Errors'],
  ];

  const blocking = attention.filter((item) => item.priority === 'blocking').length;
  const sub = blocking ? `${blocking} need you` : 'Nothing needs you';

  return `
    ${topbar(
      'Inbox',
      sub,
      `<button class="btn small" data-new-session>${icon('plus', 14)} New session</button>`,
    )}
    <div class="content">
      <div class="page">
        <div class="inbox-tabs">
          ${filters
            .map(
              ([value, label]) =>
                `<button class="chip ${state.inboxFilter === value ? 'active' : ''}" data-inbox-filter="${value}">${label}</button>`,
            )
            .join('')}
        </div>
        ${groups
          .filter(([, items]) => items.length)
          .map(
            ([label, items]) => `
            <section class="inbox-group">
              <div class="inbox-group-head"><span>${label}</span><span class="line"></span><span>${items.length}</span></div>
              ${items.map(renderAttentionCard).join('')}
            </section>`,
          )
          .join('')}
        ${
          filtered.length === 0
            ? '<div class="empty"><strong>Nothing here</strong>Try another filter or browse sessions.</div>'
            : ''
        }
      </div>
    </div>
  `;
}

function renderAttentionCard(item) {
  const session = sessionByRef(item.sessionRef);
  const provider = session ? providerByID(session.providerID) : undefined;
  const typeLabel =
    item.type === 'permission'
      ? 'Permission'
      : item.type === 'question'
        ? 'Question'
        : item.type === 'error'
          ? 'Error'
          : 'Unread';

  const options =
    item.type === 'question' && item.options
      ? `<div class="question-options">${item.options
          .map(
            (option, index) =>
              `<button class="option-btn" data-answer-option="${index}" data-attention="${esc(item.id)}">${esc(option)}</button>`,
          )
          .join('')}</div>`
      : '';

  return `
    <article class="attention-card ${item.priority === 'blocking' ? 'blocking' : ''}">
      <div class="attention-top">
        <span class="type-badge ${esc(item.type)}">${typeLabel}</span>
        <span class="attention-provider">${esc(providerLabel(provider))}<span class="provider-host"> · ${esc(provider?.name || '')}</span></span>
        <span class="attention-age">${relative(item.createdAt)}</span>
      </div>
      <div class="attention-title">${esc(item.title)}</div>
      <div class="attention-summary">${esc(item.summary)}</div>
      ${options}
      <div class="attention-actions">
        ${item.actions
          .filter((action) => !(item.type === 'question' && action.id === 'answer'))
          .map(
            (action) =>
              `<button class="btn small ${action.style === 'primary' ? 'primary' : action.style === 'danger' ? 'danger' : ''}" data-attention-action="${esc(action.id)}" data-attention="${esc(item.id)}">${esc(action.label)}</button>`,
          )
          .join('')}
        <button class="attention-open" data-open-session="${esc(item.sessionRef)}">Open session</button>
      </div>
    </article>
  `;
}

function renderSessionTableRow(session) {
  const provider = providerByID(session.providerID);
  const item = attentionForSession(session.ref);
  const attention =
    item && item.type !== 'unread'
      ? '<span class="attention-mini" role="img" aria-label="Needs attention" title="Needs attention"></span>'
      : '';
  return `
    <div class="session-table-row ${session.unread ? 'unread' : ''}" data-session="${esc(session.ref)}">
      <div class="session-table-title">
        <span class="session-dot ${esc(session.status)}" aria-hidden="true"></span>
        <strong>${esc(session.title)}</strong>
        ${attention}
        ${session.unread ? '<span class="sr-only">Unread</span>' : ''}
      </div>
      <span class="provider-badge ${providerClass(provider?.type || '')} hide-mobile"><i></i>${esc(providerLabel(provider))}</span>
      <span class="project-label hide-mobile">${esc(session.project)}</span>
      <span class="session-time${session.unread ? ' unread' : ''}">${session.unread ? '<span class="unread-dot" aria-hidden="true"></span>' : ''}${relative(session.updated)}</span>
    </div>`;
}

function renderSessions() {
  const list = filteredSessions();
  const unread = list.filter((session) => session.unread);
  const read = list.filter((session) => !session.unread);
  const sub = `${list.length} session${list.length === 1 ? '' : 's'}`;

  return `
    ${topbar('Sessions', sub, `<button class="btn small" data-new-session>${icon('plus', 14)} New session</button>`)}
    <div class="content">
      <div class="page wide">
        ${state.newSessionOpen ? renderNewSessionPanel() : ''}
        <div class="page-head">
          <p class="page-desc">Every session across your providers. Unread sessions stay at the top; open one to mark it read.</p>
        </div>
        <div class="session-table">
          <div class="session-table-head">
            <span>Session</span><span>Provider</span><span>Project</span><span>Updated</span>
          </div>
          ${
            unread.length > 0
              ? `<div class="session-table-group">
                  <span>Unread</span>
                  <span class="line" aria-hidden="true"></span>
                  <span>${unread.length}</span>
                </div>
                ${unread.map((session) => renderSessionTableRow(session)).join('')}`
              : ''
          }
          ${read.map((session) => renderSessionTableRow(session)).join('')}
        </div>
      </div>
    </div>
  `;
}

function messageBody(text) {
  const pattern = /```([a-z0-9-]*)\n([\s\S]*?)```/gi;
  const parts = [];
  let last = 0;
  let match;
  while ((match = pattern.exec(text))) {
    const before = text.slice(last, match.index).trim();
    if (before) parts.push(renderParagraphs(before));
    parts.push(renderCodeBlock(match[1], match[2].replace(/\n$/, '')));
    last = pattern.lastIndex;
  }
  const rest = text.slice(last).trim();
  if (rest) parts.push(renderParagraphs(rest));
  return parts.join('');
}

function renderParagraphs(text) {
  return text
    .split('\n\n')
    .map((paragraph) => `<p>${esc(paragraph).replace(/`([^`]+)`/g, '<code>$1</code>')}</p>`)
    .join('');
}

function renderCodeBlock(language, code) {
  const label = (language || 'text').toUpperCase();
  return `<div class="code-block"><div class="code-head"><span>${esc(label)}</span><button class="code-copy" type="button" data-copy-code="${encodeURIComponent(code)}">Copy</button></div><pre><code>${esc(code)}</code></pre></div>`;
}

function renderInlineAttention(item) {
  if (!item) return '';
  if (item.type === 'permission') {
    return `
      <div class="inline-attention">
        <div class="label">Permission requested</div>
        <div class="title">${esc(item.title)}</div>
        <div class="command">${esc(item.summary)}</div>
        <div class="attention-actions">
          ${item.actions
            .map(
              (action) =>
                `<button class="btn small ${action.style === 'primary' ? 'primary' : action.style === 'danger' ? 'danger' : ''}" data-attention-action="${esc(action.id)}" data-attention="${esc(item.id)}">${esc(action.label)}</button>`,
            )
            .join('')}
        </div>
      </div>`;
  }
  if (item.type === 'question') {
    return `
      <div class="inline-attention">
        <div class="label">Question</div>
        <div class="title">${esc(item.title)}</div>
        <div class="question-options" style="margin-top:var(--space-3)">
          ${(item.options || [])
            .map(
              (option, index) =>
                `<button class="option-btn" data-answer-option="${index}" data-attention="${esc(item.id)}">${esc(option)}</button>`,
            )
            .join('')}
        </div>
      </div>`;
  }
  if (item.type === 'error') {
    const reviewOpen = state.retryReviewID === item.id;
    return `
      <div class="inline-attention" style="border-color:color-mix(in srgb,var(--danger) 34%,var(--border))">
        <div class="label" style="color:var(--danger)">Run failed</div>
        <div class="title">${esc(item.summary)}</div>
        ${reviewOpen ? `
          <div class="retry-review rewrites" role="group" aria-label="Retry turn">
            <div class="retry-review-head">
              <span class="retry-review-title">Retry turn</span>
              <div class="retry-review-model"><span class="retry-review-model-prefix">On</span><span class="retry-review-model-value">Claude Sonnet</span></div>
            </div>
            <div class="retry-review-prompt">
              <span class="retry-review-label">Prompt</span>
              <p>Port the hub to Rust.</p>
            </div>
            <p class="retry-review-effect danger" role="status">Removes the partial output from this turn.</p>
            <p class="retry-review-hint">Continue keeps the partial work.</p>
            <div class="retry-review-actions">
              <button class="btn small" data-attention-action="cancel_retry" data-attention="${esc(item.id)}">Cancel</button>
              <button class="btn small danger" data-attention-action="retry_confirm" data-attention="${esc(item.id)}">Retry on Claude Sonnet</button>
            </div>
          </div>
        ` : `
          <div class="attention-actions" style="margin-top:var(--space-3)">
            <button class="btn small" data-attention-action="review_retry" data-attention="${esc(item.id)}">Retry turn</button>
          </div>
        `}
      </div>`;
  }
  return '';
}

function renderMessage(msg) {
  if (msg.role === 'tool') {
    return `
      <div class="tool-card">
        <div class="tool-head">${icon('terminal', 13)} <span class="tool-name">${esc(msg.tool || 'tool')}</span> <span class="tool-status">${esc(msg.status || 'completed')}</span></div>
        <div class="tool-body">${esc(msg.body || msg.text)}</div>
      </div>`;
  }
  const isUser = msg.role === 'user';
  return `
    <div class="message ${isUser ? 'user' : 'assistant'}">
      <div class="message-role">
        <span class="avatar">${isUser ? 'Y' : 'A'}</span>
        ${isUser ? 'You' : 'Agent'}
      </div>
      <div class="message-body">
        ${msg.reasoning ? `<details class="reasoning"><summary>${icon('details', 12)} Reasoning</summary><div class="reasoning-body">${esc(msg.reasoning)}</div></details>` : ''}
        ${messageBody(msg.text)}
        ${msg.streaming ? '<span class="streaming-cursor"></span>' : ''}
      </div>
    </div>`;
}

function renderChat() {
  const session = selectedSession();
  const provider = providerByID(session.providerID);
  const item = attentionForSession(session.ref);
  const undoStaged = state.undoRef === session.ref;
  const lastUserIndex = session.messages.reduce(
    (found, entry, index) => (entry.role === 'user' ? index : found),
    -1,
  );
  const undoPrompt =
    undoStaged && lastUserIndex >= 0 ? session.messages[lastUserIndex].text : '';
  const visibleMessages =
    undoStaged && lastUserIndex >= 0
      ? session.messages.slice(0, lastUserIndex)
      : session.messages;
  const meta = `${providerLabel(provider)} <span class="dot-sep">·</span> ${esc(session.project)} <span class="dot-sep">·</span> ${esc(session.agent)} <span class="dot-sep">·</span> ${esc(session.model)}`;

  return `
    ${topbar(
      session.title,
      '',
      `<button class="icon-btn" data-open-details title="Session details" aria-label="Session details">${icon('details', 16)}</button>
       <a class="icon-btn" href="#" data-open-provider title="Open in provider" aria-label="Open in provider">${icon('external', 16)}</a>
       <button class="icon-btn" data-more title="More" aria-label="More">${icon('more', 16)}</button>`,
      true,
    )}
    <div class="chat-wrap">
      <div class="transcript" id="transcript">
        <div class="transcript-inner">
          <div class="chat-session-head">
            <div class="chat-session-meta">
              <span class="provider-badge ${providerClass(provider?.type || '')}"><i></i>${esc(providerLabel(provider))}</span>
              <span class="dot-sep">·</span><span>${esc(session.project)}</span>
              <span class="dot-sep">·</span><span>${esc(session.agent)}</span>
              <span class="dot-sep">·</span><span>${esc(session.model)}</span>
              <span class="dot-sep">·</span><span class="status-chip ${esc(session.status)}"><i></i>${esc(session.status)}</span>
            </div>
          </div>
          ${visibleMessages.length === 0 ? '<div class="empty">No messages yet. Send the first prompt below.</div>' : visibleMessages.map(renderMessage).join('')}
          ${renderInlineAttention(item)}
          ${session.status === 'error' && !item ? renderInlineAttention({ type: 'error', summary: 'The last run failed.', actions: [] }) : ''}
        </div>
      </div>
      <div class="composer-wrap">
        ${undoStaged ? `
          <div class="composer-history" role="group" aria-label="Undo staged">
            <div class="composer-history-head">
              <span class="composer-history-title">Undo staged</span>
              <span class="composer-history-detail">${state.filesRestored ? '1 file restored' : '1 file changed, not restored'}</span>
              <div class="composer-history-buttons">
                <button class="composer-history-action" type="button" data-redo>Redo</button>
                ${!state.filesRestored ? '<button class="composer-history-action danger" type="button" data-undo-restore>Restore files</button>' : ''}
                <button class="composer-history-action" type="button" data-undo-prompt>${state.undoPromptOpen ? 'Hide prompt' : 'Show prompt'}</button>
                <button class="composer-history-action" type="button" data-undo-files>Show files</button>
              </div>
            </div>
            ${state.restoreConfirmOpen ? `
              <div class="composer-history-confirm" role="alertdialog" aria-label="Restore files">
                <p>Restore 1 file to its state before this turn? Current edits to these paths may be overwritten. Redo restores the conversation and files to how they were when you undid the turn.</p>
                <div class="composer-history-buttons">
                  <button class="composer-history-action" type="button" data-undo-confirm-cancel>Cancel</button>
                  <button class="composer-history-action danger" type="button" data-undo-confirm-restore>Restore files</button>
                </div>
              </div>
            ` : ''}
            ${state.undoPromptOpen ? `<div class="composer-history-prompt"><p>${esc(undoPrompt)}</p></div>` : ''}
          </div>
        ` : ''}
        <form class="composer" id="composer-form">
          <textarea id="composer" placeholder="Reply…" rows="1">${esc(undoPrompt)}</textarea>
          ${state.composerMenuOpen ? `
            <div class="composer-tools-menu" id="composer-tools-menu" role="group" aria-label="Composer actions">
              <button type="button" data-composer-suggest>Suggest a reply</button>
              ${!undoStaged ? `<button type="button" data-undo ${session.status === 'running' ? 'disabled' : ''}>Undo last turn</button>` : ''}
              <button type="button" data-attach>Attach file</button>
              <button type="button" data-composer-voice>Voice</button>
            </div>
          ` : ''}
          <div class="composer-bar${session.status === 'running' ? ' running' : ''}">
            <button class="composer-context-chip" type="button" data-composer-context aria-haspopup="dialog" aria-label="Model and agent: ${esc(session.agent)} · ${esc(prettyModel(session.model))}">
              <span class="composer-context-label">
                <span class="composer-context-agent">${esc(session.agent)}</span>
                <span class="composer-context-model"> · ${esc(prettyModel(session.model))}</span>
              </span>
              ${icon('chevron', 12)}
            </button>
            <div class="composer-inline-tools">
              <button class="composer-icon composer-desktop-tool" type="button" title="Suggest a reply" aria-label="Suggest" data-composer-suggest>${icon('bulb', 20)}</button>
              <button class="composer-icon composer-desktop-tool" type="button" title="Attach a file" aria-label="Attach" data-attach>${icon('attach', 20)}</button>
              <button class="composer-icon composer-desktop-tool" type="button" title="Dictate" aria-label="Start dictation" data-composer-voice>${icon('voice', 20)}</button>
              ${!undoStaged ? `<button class="composer-icon composer-desktop-tool" type="button" title="${session.status === 'running' ? 'Undo waits for the current run to finish' : 'Undo the last turn'}" aria-label="Undo last turn" ${session.status === 'running' ? 'disabled' : ''} data-undo>${icon('undo', 20)}</button>` : ''}
            </div>
            <span class="spacer"></span>
            <div class="composer-actions">
              <button class="composer-tools-toggle" type="button" title="More composer actions" aria-label="More composer actions" aria-expanded="${state.composerMenuOpen}" aria-controls="composer-tools-menu" data-composer-more>${icon('more', 20)}</button>
              ${session.status === 'running' ? `<button class="composer-interrupt" type="button" title="Interrupt the running agent" aria-label="Interrupt the running agent" data-interrupt><span class="composer-interrupt-long">Interrupt</span><span class="composer-stop-square" aria-hidden="true"></span></button>` : ''}
              <button class="send-btn" type="submit" title="Send" aria-label="Send">${session.status === 'running' ? 'Steer' : 'Send'}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;
}

function renderDetails() {
  const session = selectedSession();
  const provider = providerByID(session.providerID);
  const item = attentionForSession(session.ref);

  return `
    <div class="details-head">
      <div class="details-title">Session details</div>
      <button class="icon-btn" data-close-details title="Close details" aria-label="Close details">${icon('close', 15)}</button>
    </div>
    <div class="details-section">
      <div class="details-label">Provider</div>
      <div class="details-value"><span class="provider-badge ${providerClass(provider?.type || '')}"><i></i>${esc(providerLabel(provider))}</span></div>
      <div class="details-value mono" style="margin-top:3px">${esc(provider?.baseUrl || '')}</div>
    </div>
    <div class="details-section">
      <div class="details-label">Session</div>
      <div class="details-value">${esc(session.title)}</div>
      <div class="details-value mono session-ref-row" style="margin-top:3px">
        <span>${esc(session.ref)}</span>
        <button class="icon-btn details-copy" type="button" data-copy-ref aria-label="Copy session reference" title="Copy session reference">${icon('copy', 15)}</button>
      </div>
    </div>
    <div class="details-section">
      <div class="details-label">Workspace</div>
      <div class="details-value">${esc(session.project)}</div>
      <div class="details-value mono" style="margin-top:3px">${esc(session.directory)}</div>
      ${
        !state.moveOpen && provider?.caps?.includes('move')
          ? `<div class="details-action-row"><button class="details-move" type="button" data-move-session ${session.status === 'running' ? 'disabled title="Move waits for the current run to finish"' : ''}>Move session</button></div>`
          : ''
      }
      ${
        state.moveOpen
          ? `<form class="session-move-form" id="session-move-form">
              <label class="details-label" for="session-move-input">Move session</label>
              <input class="session-move-input" id="session-move-input" name="directory" value="${esc(session.directory)}" aria-label="New project directory">
              <p class="session-move-note">The transcript stays. Future turns and file previews use this directory.</p>
              <div class="session-move-actions">
                <button class="btn small primary" type="submit">Move</button>
                <button class="btn ghost small" type="button" data-move-cancel>Cancel</button>
              </div>
            </form>`
          : ''
      }
    </div>
    <div class="details-section">
      <div class="details-label">Run</div>
      <div class="detail-stat"><span>Status</span><span class="status-chip ${esc(session.status)}"><i></i>${esc(session.status)}</span></div>
      <div class="detail-stat"><span>Agent</span><span>${esc(session.agent)}</span></div>
      <div class="detail-stat"><span>Model</span><span>${esc(session.model)}</span></div>
      <div class="detail-stat"><span>Updated</span><span>${relative(session.updated) === 'now' ? 'now' : relative(session.updated) + ' ago'}</span></div>
      <div class="detail-stat"><span>Cost</span><span>$${Number(session.cost || 0).toFixed(2)}</span></div>
      <div class="detail-stat"><span>Tokens</span><span>${esc(session.tokens || '-')}</span></div>
    </div>
    ${
      item
        ? `<div class="details-section"><div class="details-label">Attention</div><div class="details-value">${esc(item.summary)}</div></div>`
        : ''
    }
    <div class="details-actions">
      <button class="btn small" data-open-provider>${icon('external', 13)} Open in ${esc(providerLabel(provider))}</button>
      <button class="btn small" data-compact>Compact context</button>
      <button class="btn small" data-interrupt>Interrupt session</button>
    </div>
  `;
}

function renderProviders() {
  const enabled = providers.filter((provider) => provider.enabled);
  const online = enabled.filter((provider) => provider.status === 'online').length;
  const attention = enabled.filter(
    (provider) => provider.status === 'offline' || provider.status === 'auth-error',
  ).length;
  const disabled = providers.length - enabled.length;

  return `
    ${topbar('Providers', 'Provider health')}
    <div class="content">
      <div class="page wide">
        <div class="providers-lead">
          <p class="providers-summary">${providers.length} configured${
            online ? ` · <b class="ok">${online} online</b>` : ''
          }${attention ? ` · <b class="warn">${attention} need attention</b>` : ''}${
            disabled ? ` · <b>${disabled} disabled</b>` : ''
          }</p>
          <div class="providers-lead-actions">
            <button class="btn small" data-check-all>Check all</button>
            <button class="btn primary small" data-add-provider>${icon('plus', 14)} Add provider</button>
          </div>
        </div>
        <section class="panel providers-panel" aria-label="Configured providers">
          <ul class="provider-list">
            ${providers
              .map((provider) => {
                const status = !provider.enabled
                  ? { label: 'disabled', cls: '' }
                  : provider.status === 'auth-error'
                    ? { label: 'auth error', cls: 'error' }
                    : provider.status === 'offline'
                      ? { label: 'offline', cls: 'offline' }
                      : provider.status === 'online'
                        ? { label: 'online', cls: 'running' }
                        : { label: 'not checked', cls: '' };
                const facts = !provider.enabled
                  ? 'Not checked while disabled'
                  : provider.status === 'auth-error'
                    ? `${provider.error || 'Authentication rejected'} · checked 2m ago`
                    : `v${provider.version} · checked 12s ago`;
                return `
                  <li class="provider-row ${provider.enabled ? '' : 'is-off'}">
                    <span class="provider-mark ${providerClass(provider.type)}">${esc(provider.mark)}</span>
                    <span class="provider-main">
                      <span class="provider-name-line"><strong class="provider-name">${esc(provider.name)}</strong></span>
                      <span class="provider-address">${esc(provider.baseUrl)}</span>
                    </span>
                    <div class="provider-foot">
                      <span class="status-chip ${status.cls}"><i></i>${status.label}</span>
                      <span class="provider-facts ${provider.status === 'auth-error' ? 'err' : ''}">${esc(facts)}</span>
                      <span class="provider-actions">
                        <button class="link-button" data-check-provider="${esc(provider.id)}" ${provider.enabled ? '' : 'disabled'}>Check</button>
                        <button class="link-button" data-edit-provider="${esc(provider.id)}">${provider.status === 'auth-error' ? 'Fix' : 'Edit'}</button>
                      </span>
                    </div>
                    <button class="provider-switch" type="button" role="switch" aria-checked="${provider.enabled}" aria-label="${provider.enabled ? 'Disable' : 'Enable'} ${esc(provider.name)}" data-provider-toggle="${esc(provider.id)}">
                      <span class="provider-switch-track"></span>
                    </button>
                  </li>`;
              })
              .join('')}
          </ul>
        </section>
      </div>
    </div>
  `;
}

function renderSettings() {
  return `
    ${topbar('Settings', 'Hub and client preferences')}
    <div class="content">
      <div class="page wide">
        <div class="page-head">
          <div>
            <p class="page-desc">Client preferences and hub information. Provider connections live under Providers.</p>
          </div>
        </div>
        <div class="settings-grid">
          <section class="settings-card">
            <h3>Providers</h3>
            <p>Manage OpenCode, Open WebUI, and Hermes connections.</p>
            <button class="btn small" data-view="providers">Open providers</button>
          </section>
          <section class="settings-card">
            <h3>Appearance</h3>
            <p>Theme follows the operating system by default. You can pin it here.</p>
            <div class="settings-row"><span>Theme</span><button class="btn small" data-theme-toggle>${document.documentElement.dataset.theme === 'light' ? 'Light' : 'Dark'}</button></div>
            <div class="settings-row"><span>Message width</span><span>Comfortable</span></div>
          </section>
          <section class="settings-card">
            <h3>Notifications</h3>
            <p>Attention badge and desktop notifications are local to this client.</p>
            <div class="settings-row"><span>Attention badge</span><span>On</span></div>
            <div class="settings-row"><span>Desktop notifications</span><span>Off</span></div>
          </section>
          <section class="settings-card">
            <h3>Sound cues</h3>
            <p>Short tones for attention and background work. Generated in the browser; nothing leaves the device.</p>
            <div class="settings-row"><span>Sound cues</span><span>On</span></div>
            <div class="settings-row"><span>Volume</span><span>Medium</span></div>
            <div class="settings-row"><span>Needs attention</span><span>On</span></div>
            <div class="settings-row"><span>Reply finished</span><span>On</span></div>
            <div class="settings-row"><span>Errors</span><span>On</span></div>
            <div class="settings-row"><span>Message sent</span><span>Off</span></div>
          </section>
          <section class="settings-card">
            <h3>Networking</h3>
            <p>The hub binds a host and port. WireGuard, Tailscale, DNS, and TLS sit outside the hub. Configure provider URLs directly.</p>
            <div class="settings-row"><span>Hub bind</span><span class="mono">127.0.0.1:8787</span></div>
            <div class="settings-row"><span>Client auth</span><span>Pairing cookie or bearer token</span></div>
          </section>
          <section class="settings-card">
            <h3>About</h3>
            <p>Oktoso prototype. Design phase, mock data only.</p>
            <div class="settings-row"><span>Version</span><span>0.0.0</span></div>
            <div class="settings-row"><span>Providers</span><span>${providers.length}</span></div>
          </section>
        </div>
      </div>
    </div>
  `;
}

function renderSearch() {
  const query = state.searchQuery.trim().toLowerCase();
  const results = query
    ? sessions.filter((session) =>
        [session.title, session.project, session.directory, providerLabel(providerByID(session.providerID))]
          .join(' ')
          .toLowerCase()
          .includes(query),
      )
    : sessions.slice(0, 5);

  return `
    ${topbar('Search', 'Sessions and projects')}
    <div class="content">
      <div class="page">
        <div class="search-page">
          <p class="page-desc">Search sessions by title, project, directory, or provider. Message search is planned for a later milestone.</p>
          <input id="search-input" placeholder="Search sessions…" value="${esc(state.searchQuery)}" autofocus />
          <div class="search-results" id="search-results">
            ${renderSearchResults(results, query)}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderSearchResults(results, query) {
  if (!results.length) {
    return `<div class="empty" style="border:0"><strong>No matches</strong>Try a different title or project.</div>`;
  }
  return results
    .map((session) => {
      const provider = providerByID(session.providerID);
      return `
        <div class="search-row" data-session="${esc(session.ref)}">
          <span class="session-dot ${esc(session.status)}" aria-hidden="true"></span>
          <div class="search-row-main">
            <div class="search-row-title">${esc(session.title)}</div>
            <div class="search-row-meta">${esc(providerLabel(provider))} · ${esc(session.project)} · ${esc(session.directory)}</div>
          </div>
          <span class="session-time">${relative(session.updated)}</span>
          <span class="sr-only">${esc(session.status)}</span>
        </div>`;
    })
    .join('');
}

function renderMain() {
  if (state.view === 'overview') return renderOverview();
  if (state.view === 'inbox') return renderInbox();
  if (state.view === 'sessions') return renderSessions();
  if (state.view === 'chat') return renderChat();
  if (state.view === 'providers') return renderProviders();
  if (state.view === 'settings') return renderSettings();
  if (state.view === 'search') return renderSearch();
  return renderInbox();
}

function renderDetailsPanel() {
  document.getElementById('details').innerHTML = renderDetails();
}

function renderApp() {
  app.className = `app view-${state.view}${state.newSessionOpen ? ' new-session-open' : ''}${state.detailsOpen ? ' details-open' : ''}${state.detailsClosed ? ' details-closed' : ''}`;
  renderRail();
  renderBottomNav();
  renderSidebar();
  document.getElementById('main').innerHTML = renderMain();
  renderDetailsPanel();
  if (state.view === 'chat') {
    requestAnimationFrame(() => {
      const transcript = document.getElementById('transcript');
      if (transcript) {
        transcript.scrollTop = captureMode === 'session' ? 0 : transcript.scrollHeight;
      }
    });
  }
  if (state.view === 'search') {
    requestAnimationFrame(() => document.getElementById('search-input')?.focus());
  }
}

function openSession(ref) {
  state.selectedRef = ref;
  state.view = 'chat';
  state.detailsOpen = false;
  state.undoRef = null;
  state.undoPromptOpen = false;
  state.filesRestored = false;
  state.restoreConfirmOpen = false;
  state.moveOpen = false;
  renderApp();
}

function replaceAttention(item, message) {
  attention = attention.filter((entry) => entry.id !== item.id);
  const session = sessionByRef(item.sessionRef);
  if (session) {
    session.attention = undefined;
    if (item.type === 'unread') session.unread = false;
  }
  renderApp();
  toast(message);
}

function handleAttentionAction(action, id) {
  const item = attention.find((entry) => entry.id === id);
  if (!item) return;
  if (action === 'approve_once') replaceAttention(item, 'Permission allowed once');
  else if (action === 'approve_always') replaceAttention(item, 'Permission allowed for this session');
  else if (action === 'deny') replaceAttention(item, 'Permission denied');
  else if (action === 'mark_read') replaceAttention(item, 'Marked read');
  else if (action === 'dismiss') replaceAttention(item, 'Attention dismissed');
  else if (action === 'review_retry') {
    state.retryReviewID = item.id;
    renderApp();
  } else if (action === 'cancel_retry') {
    state.retryReviewID = null;
    renderApp();
  } else if (action === 'retry_confirm' || action === 'retry') {
    const session = sessionByRef(item.sessionRef);
    if (session) {
      session.status = 'running';
      session.messages.push({
        role: 'assistant',
        text: 'Retrying with the last prompt. The SSE parser now skips comment frames.',
        time: nowMs(),
        streaming: true,
      });
    }
    state.retryReviewID = null;
    replaceAttention(item, 'Retry started');
  } else {
    toast('Action recorded');
  }
}

function answerQuestion(id, index) {
  const item = attention.find((entry) => entry.id === id);
  if (!item) return;
  const answer = item.options?.[index] || 'Answer';
  replaceAttention(item, `Answered: ${answer}`);
}

function sendMessage(text) {
  const session = selectedSession();
  if (!text.trim()) return;
  state.undoRef = null;
  state.undoPromptOpen = false;
  state.filesRestored = false;
  state.restoreConfirmOpen = false;
  session.messages.push({ role: 'user', text: text.trim(), time: nowMs() });
  session.status = 'running';
  session.updated = nowMs();
  renderApp();
  toast('Message sent');

  setTimeout(() => {
    session.messages.push({
      role: 'assistant',
      text: 'I picked that up. The next step is to verify the change against the failing case, then report back with the diff and the test result.',
      time: nowMs(),
      streaming: false,
    });
    session.status = 'idle';
    session.updated = nowMs();
    renderApp();
    toast('Reply received');
  }, 1100);
}

function openNewSession() {
  state.newSessionOpen = true;
  state.view = 'sessions';
  state.detailsOpen = false;
  renderApp();
  requestAnimationFrame(() => document.getElementById('new-title')?.focus());
}

function closeNewSession() {
  state.newSessionOpen = false;
  renderApp();
}

function renderNewSessionPanel() {
  const online = providers.filter((provider) => provider.status === 'online');
  return `
    <section class="new-session-panel" id="new-session-panel" aria-labelledby="new-session-title">
      <div class="panel-head">
        <div>
          <h2 id="new-session-title">New session</h2>
          <p>Create a session on a connected provider.</p>
        </div>
        <button class="icon-btn" type="button" data-close-new-session aria-label="Close">${icon('close', 15)}</button>
      </div>
      <form id="new-session-form">
        <div class="new-session-grid">
          <div class="field">
            <label for="new-provider">Provider</label>
            <select id="new-provider">${online
              .map((provider) => `<option value="${esc(provider.id)}">${esc(provider.name)} · ${esc(provider.label)}</option>`)
              .join('')}</select>
          </div>
          <div class="field">
            <label for="new-title">Title</label>
            <input id="new-title" placeholder="Investigate auth race" required />
          </div>
          <div class="field">
            <label for="new-project">Project directory</label>
            <input id="new-project" value="/home/me/oktoso" />
          </div>
          <div class="field">
            <label for="new-agent">Agent</label>
            <input id="new-agent" value="build" />
          </div>
          <div class="field">
            <label for="new-model">Model</label>
            <input id="new-model" value="claude-sonnet" />
          </div>
          <div class="field span-2">
            <label for="new-prompt">First prompt</label>
            <textarea id="new-prompt" placeholder="Start by reading the auth middleware."></textarea>
          </div>
        </div>
        <div class="form-actions">
          <button class="btn small" type="button" data-close-new-session>Cancel</button>
          <button class="btn small primary" type="submit">Create session</button>
        </div>
      </form>
    </section>
  `;
}

function createSessionFromForm() {
  const providerID = document.getElementById('new-provider').value;
  const title = document.getElementById('new-title').value.trim() || 'Untitled session';
  const project = document.getElementById('new-project').value.trim() || 'oktoso';
  const agent = document.getElementById('new-agent').value.trim() || 'build';
  const model = document.getElementById('new-model').value.trim() || 'claude-sonnet';
  const prompt = document.getElementById('new-prompt').value.trim();
  const provider = providerByID(providerID);
  const ref = `${providerID}:ses_${nowMs()}`;

  sessions.unshift({
    ref,
    providerID,
    nativeID: ref.split(':')[1],
    title,
    project,
    directory: project,
    agent,
    model,
    status: 'running',
    unread: false,
    updated: nowMs(),
    createdAt: nowMs(),
    cost: 0,
    tokens: '0',
    messages: [
      ...(prompt ? [{ role: 'user', text: prompt, time: nowMs() }] : []),
      {
        role: 'assistant',
        text: `Starting ${title} in ${provider?.name || providerID}. I will read the project first, then report back.`,
        time: nowMs(),
        streaming: true,
      },
    ],
  });
  closeNewSession();
  state.selectedRef = ref;
  state.view = 'chat';
  state.moveOpen = false;
  renderApp();
  toast('Session created');
}

function copyText(text) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => {
        toast('Copied');
        return true;
      })
      .catch(() => {
        toast('Copy failed');
        return false;
      });
  }
  toast('Copy unavailable');
  return Promise.resolve(false);
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('button, [data-session], [data-view], [data-provider-filter], [data-inbox-filter], [data-attention-action], [data-answer-option], [data-open-session], [data-open-details], [data-close-details], [data-theme-toggle], [data-check-provider], [data-add-provider], [data-open-provider], [data-copy-ref], [data-compact], [data-interrupt], [data-close-new-session], [data-new-session], [data-more], [data-attach], [data-composer-more], [data-composer-context], [data-composer-voice], [data-copy-code]');
  if (!target) return;

  if (target.matches('[data-view]')) {
    state.view = target.dataset.view;
    state.detailsOpen = false;
    renderApp();
    return;
  }
  if (target.matches('[data-session]')) {
    openSession(target.dataset.session);
    return;
  }
  if (target.matches('[data-open-session]')) {
    openSession(target.dataset.openSession);
    return;
  }
  if (target.matches('[data-provider-filter]')) {
    state.providerFilter = target.dataset.providerFilter;
    renderApp();
    return;
  }
  if (target.matches('[data-inbox-filter]')) {
    state.inboxFilter = target.dataset.inboxFilter;
    renderApp();
    return;
  }
  if (target.matches('[data-attention-action]')) {
    handleAttentionAction(target.dataset.attentionAction, target.dataset.attention);
    return;
  }
  if (target.matches('[data-answer-option]')) {
    answerQuestion(target.dataset.attention, Number(target.dataset.answerOption));
    return;
  }
  if (target.matches('[data-open-details]')) {
    if (window.matchMedia('(max-width: 1320px)').matches) {
      state.detailsOpen = true;
      state.detailsClosed = false;
    } else {
      state.detailsClosed = false;
    }
    renderApp();
    return;
  }
  if (target.matches('[data-close-details]')) {
    if (window.matchMedia('(max-width: 1320px)').matches) state.detailsOpen = false;
    else state.detailsClosed = true;
    renderApp();
    return;
  }
  if (target.matches('[data-theme-toggle]')) {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    renderApp();
    toast(`${next === 'light' ? 'Light' : 'Dark'} theme`);
    return;
  }
  if (target.matches('[data-check-provider]')) {
    const provider = providerByID(target.dataset.checkProvider);
    if (!provider || !provider.enabled) return;
    target.textContent = 'Checking…';
    setTimeout(() => {
      provider.status = 'online';
      provider.error = undefined;
      renderApp();
      toast(`${provider.name} is online`);
    }, 700);
    return;
  }
  if (target.matches('[data-check-all]')) {
    const active = providers.filter((provider) => provider.enabled);
    target.textContent = 'Checking…';
    setTimeout(() => {
      for (const provider of active) {
        provider.status = 'online';
        provider.error = undefined;
      }
      renderApp();
      toast(`Checked ${active.length} provider${active.length === 1 ? '' : 's'}`);
    }, 700);
    return;
  }
  if (target.matches('[data-provider-toggle]')) {
    const provider = providerByID(target.dataset.providerToggle);
    if (!provider) return;
    provider.enabled = !provider.enabled;
    provider.status = 'unknown';
    provider.error = undefined;
    renderApp();
    toast(`${provider.name} ${provider.enabled ? 'enabled' : 'disabled'}`);
    return;
  }
  if (target.matches('[data-edit-provider]')) {
    toast('Edit provider opens the provider sheet');
    return;
  }
  if (target.matches('[data-add-provider]')) {
    toast('Provider setup lands in Milestone 5');
    return;
  }
  if (target.matches('[data-open-provider]')) {
    event.preventDefault();
    toast(`Opening ${providerLabel(providerByID(selectedSession().providerID))}…`);
    return;
  }
  if (target.matches('[data-copy-ref]')) {
    copyText(selectedSession().ref);
    return;
  }
  if (target.matches('[data-move-session]')) {
    state.moveOpen = true;
    renderApp();
    return;
  }
  if (target.matches('[data-move-cancel]')) {
    state.moveOpen = false;
    renderApp();
    return;
  }
  if (target.matches('[data-compact]')) {
    toast('Compaction queued');
    return;
  }
  if (target.matches('[data-interrupt]')) {
    selectedSession().status = 'idle';
    renderApp();
    toast('Session interrupted');
    return;
  }
  if (target.matches('[data-close-new-session]')) {
    closeNewSession();
    return;
  }
  if (target.matches('[data-new-session]')) {
    openNewSession();
    return;
  }
  if (target.matches('[data-composer-more]')) {
    state.composerMenuOpen = !state.composerMenuOpen;
    renderApp();
    return;
  }
  if (target.matches('[data-composer-context]')) {
    toast('Model & agent sheet');
    return;
  }
  if (target.matches('[data-composer-suggest]')) {
    state.composerMenuOpen = false;
    renderApp();
    toast('Suggestions are planned for a later milestone');
    return;
  }
  if (target.matches('[data-composer-voice]')) {
    state.composerMenuOpen = false;
    renderApp();
    toast('Voice input is planned for a later milestone');
    return;
  }
  if (target.matches('[data-copy-code]')) {
    const code = decodeURIComponent(target.getAttribute('data-copy-code') || '');
    void copyText(code).then((copied) => {
      if (!copied) return;
      target.textContent = 'Copied';
      setTimeout(() => {
        if (target.isConnected) target.textContent = 'Copy';
      }, 2000);
    });
    return;
  }
  if (target.matches('[data-more]')) {
    toast('More actions are in the design doc');
    return;
  }
  if (target.matches('[data-undo]')) {
    state.undoRef = state.selectedRef;
    state.undoPromptOpen = false;
    state.filesRestored = false;
    state.restoreConfirmOpen = false;
    state.composerMenuOpen = false;
    renderApp();
    requestAnimationFrame(() => {
      const textarea = document.getElementById('composer');
      if (textarea) {
        textarea.style.height = 'auto';
        textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
        textarea.focus();
      }
    });
    return;
  }
  if (target.matches('[data-redo]')) {
    state.undoRef = null;
    state.undoPromptOpen = false;
    state.filesRestored = false;
    state.restoreConfirmOpen = false;
    renderApp();
    return;
  }
  if (target.matches('[data-undo-restore]')) {
    state.restoreConfirmOpen = true;
    renderApp();
    return;
  }
  if (target.matches('[data-undo-confirm-cancel]')) {
    state.restoreConfirmOpen = false;
    renderApp();
    return;
  }
  if (target.matches('[data-undo-confirm-restore]')) {
    state.filesRestored = true;
    state.restoreConfirmOpen = false;
    renderApp();
    toast('Files restored');
    return;
  }
  if (target.matches('[data-undo-prompt]')) {
    state.undoPromptOpen = !state.undoPromptOpen;
    renderApp();
    return;
  }
  if (target.matches('[data-undo-files]')) {
    toast('Undo keeps files: changed paths are shown, not restored');
    return;
  }
  if (target.matches('[data-attach]')) {
    state.composerMenuOpen = false;
    renderApp();
    toast('Attachments are planned for a later milestone');
  }
});

document.addEventListener('submit', (event) => {
  if (event.target.id === 'composer-form') {
    event.preventDefault();
    const textarea = document.getElementById('composer');
    sendMessage(textarea.value);
    textarea.value = '';
    textarea.style.height = 'auto';
    return;
  }
  if (event.target.id === 'new-session-form') {
    event.preventDefault();
    createSessionFromForm();
  }
  if (event.target.id === 'session-move-form') {
    event.preventDefault();
    const input = document.getElementById('session-move-input');
    const directory = input?.value.trim() ?? '';
    if (!directory.startsWith('/')) {
      toast('Use an absolute directory path');
      return;
    }
    const session = selectedSession();
    session.directory = directory;
    session.project =
      directory.split('/').filter(Boolean).at(-1) || session.project;
    state.moveOpen = false;
    renderApp();
    toast('Session moved');
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'session-search') {
    state.sessionQuery = event.target.value;
    const list = filteredSessions();
    const container = document.getElementById('session-list');
    if (container) container.innerHTML = renderSessionListInner(groupSessions(list));
    return;
  }
  if (event.target.id === 'search-input') {
    state.searchQuery = event.target.value;
    const query = state.searchQuery.trim().toLowerCase();
    const results = query
      ? sessions.filter((session) =>
          [session.title, session.project, session.directory, providerLabel(providerByID(session.providerID))]
            .join(' ')
            .toLowerCase()
            .includes(query),
        )
      : sessions.slice(0, 5);
    const container = document.getElementById('search-results');
    if (container) container.innerHTML = renderSearchResults(results, query);
  }
});

document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    state.view = 'search';
    renderApp();
    requestAnimationFrame(() => document.getElementById('search-input')?.focus());
    return;
  }
  if (event.key === 'Escape') {
    if (state.newSessionOpen) {
      closeNewSession();
      return;
    }
    if (state.detailsOpen) {
      state.detailsOpen = false;
      renderApp();
    }
    return;
  }
  if (event.target.id === 'composer' && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    document.getElementById('composer-form').requestSubmit();
  }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'composer') {
    event.target.style.height = 'auto';
    event.target.style.height = `${Math.min(event.target.scrollHeight, 180)}px`;
  }
});

if (captureMode === 'inbox') {
  state.view = 'inbox';
}
if (captureMode === 'session') {
  state.view = 'chat';
  state.selectedRef = 'desktop-opencode:ses_auth';
  state.detailsOpen = false;
  state.detailsClosed = false;
}
if (captureMode) {
  document.documentElement.dataset.capture = captureMode;
}
renderApp();
