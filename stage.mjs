// Watch-only classroom / projector Stage View for Patch to song.
// Receives read-only live snapshots over BroadcastChannel('patch-to-song-stage').

import { createPatchTrackDiagram, createPatternJunctionDiagram } from './track-diagram.mjs';

export const STAGE_CHANNEL = 'patch-to-song-stage';
const PATS = ['A', 'B', 'C', 'D'];
const PLAYER_ROUTES = {
  key: { module: 'osc', color: 'var(--time)' },
  synth: { module: 'filter', label: 'Synth', color: 'var(--mod)' },
  fx: { module: 'fx', label: 'Pad FX', color: 'var(--ok)' },
  padFx: { module: 'fx', label: 'Pad FX', color: 'var(--ok)' },
  mix: { module: 'out', label: 'Mix', color: 'var(--mod)' },
};
const playerCode = id => id === 'mac' ? 'Mac' : id.toUpperCase();

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  }
  for (const k of kids) if (k != null) node.append(k);
  return node;
}

export function mountStageView(root, { channelName = STAGE_CHANNEL } = {}) {
  const statusDot = el('span', { className: 'st-dot', 'aria-hidden': 'true' });
  const statusTxt = el('span', { textContent: 'Waiting for Mac session…' });
  const statusPill = el('span', { className: 'st-pill wait', role: 'status', 'aria-live': 'polite' }, statusDot, statusTxt);
  const bpmPill = el('span', { className: 'st-pill', textContent: '— BPM' });
  const scalePill = el('span', { className: 'st-pill', textContent: 'Minor' });
  const modePill = el('span', { className: 'st-pill readonly', textContent: 'Watch only' });
  const fsBtn = el('button', { type: 'button', className: 'st-btn', textContent: 'Fullscreen' });
  fsBtn.onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const top = el(
    'header',
    { className: 'st-top' },
    el('div', { className: 'st-brand' }, el('b', { textContent: 'PATCH TO SONG' }), ' · STAGE'),
    statusPill,
    bpmPill,
    scalePill,
    modePill,
    fsBtn,
  );

  // Patterns + 16-step beat bar
  const patMeta = el('span', { className: 'st-meta', textContent: 'Stopped' });
  const junctionBox = el('div', { className: 'st-diagram st-junction' });
  // Razor-thin synchronized beat pulse strip. The junction diagram above already prints the
  // block letters, mileposts and status, so these cells carry no text of their own — only the
  // pulse. [data-step] and the .beat / .is-now / .is-fill classes are unchanged.
  const stepCells = Array.from({ length: 16 }, (_, i) =>
    el('div', {
      className: 'st-step' + (i % 4 === 0 ? ' beat' : ''),
      'data-step': i,
    }),
  );
  const grooveCard = el(
    'section',
    { className: 'st-card', 'aria-label': 'Pattern and beat' },
    el('div', { className: 'st-card-head' }, el('h2', { className: 'st-card-title', textContent: 'Pattern & Beat' }), patMeta),
    junctionBox,
    el('div', { className: 'st-steps', 'aria-hidden': 'true' }, ...stepCells),
  );

  // Active patch & cables
  const presetName = el('h3', { className: 'st-preset', textContent: 'Open Patch to song on the Mac' });
  const cableCount = el('span', { className: 'st-meta', textContent: '0 cables' });
  const synthTags = el('div', { className: 'st-synth-tags' });
  const diagramBox = el('div', { className: 'st-diagram st-network' });
  const cablesBox = el('div', { className: 'st-cables' });
  const patchCard = el(
    'section',
    { className: 'st-card st-patch-card', 'aria-label': 'Active patch' },
    el('div', { className: 'st-card-head' }, el('h2', { className: 'st-card-title', textContent: 'Active Patch' }), cableCount),
    el('div', { className: 'st-patch-row' }, presetName, synthTags),
    diagramBox,
    cablesBox,
  );

  // Performers
  const peerCount = el('span', { className: 'st-meta', textContent: 'Solo Mac' });
  const playersWrap = el('div', { className: 'st-players' });
  const playersCard = el(
    'section',
    { className: 'st-card st-players-card', 'aria-label': 'Performers' },
    el('div', { className: 'st-card-head' }, el('h2', { className: 'st-card-title', textContent: 'Performers' }), peerCount),
    playersWrap,
  );

  const grid = el('div', { className: 'st-grid' }, grooveCard, patchCard, playersCard);
  root.replaceChildren(top, grid);
  const patchDiagram = createPatchTrackDiagram(diagramBox);
  const junctionDiagram = createPatternJunctionDiagram(junctionBox, { interactive: false });

  let lastUpdate = 0;
  let lastSnapshot = null;
  let lastCablesKey = null;
  let lastPlayersKey = null;

  function renderPlayers(players = []) {
    const list = players.length
      ? players
      : [
          { id: 'mac', name: 'Mac Host', role: 'Desk', online: false, active: [] },
          { id: 'p1', name: 'Player 1', role: 'Remote', online: false, active: [] },
          { id: 'p2', name: 'Player 2', role: 'Remote', online: false, active: [] },
        ];
    const onlinePeers = list.filter(p => p.id !== 'mac' && p.online).length;
    peerCount.textContent = onlinePeers === 0 ? 'Solo Mac' : `Mac + ${onlinePeers} companion${onlinePeers === 1 ? '' : 's'}`;
    playersWrap.replaceChildren(
      ...list.map(p => {
        const acts = Array.isArray(p.active) ? p.active : [];
        const badges = acts.length
          ? acts.map(a => el('span', { className: `st-act ${a.kind || 'mix'}`, textContent: a.label }))
          : [el('span', { className: 'st-act idle', textContent: p.online ? 'Listening' : 'Not paired' })];
        return el(
          'div',
          {
            className: 'st-player' + (acts.length ? ' is-active' : '') + (p.online ? '' : ' is-offline'),
            'data-player': p.id,
          },
          el(
            'div',
            { className: 'st-p-head' },
            el('span', { className: 'st-p-name', textContent: p.name }),
            el('span', { className: 'st-p-role', textContent: `${playerCode(p.id)} · ${p.online ? p.role : 'Offline'}` }),
          ),
          el('div', { className: 'st-p-badges' }, ...badges),
        );
      }),
    );
  }

  function apply(snap) {
    if (!snap || typeof snap !== 'object') return;
    lastUpdate = Date.now();
    lastSnapshot = snap;
    render(snap);
  }

  function render(snap) {
    const playing = !!snap.playing;
    const mode = snap.mode === 'song' ? 'song' : 'loop';
    statusPill.className = 'st-pill ' + (playing ? 'live' : 'wait');
    statusTxt.textContent = playing ? `Live · ${mode === 'song' ? 'Song' : 'Loop'}` : 'Connected · Stopped';
    bpmPill.textContent = Number.isFinite(snap.bpm) ? `${Math.round(snap.bpm)} BPM` : '— BPM';
    scalePill.textContent = snap.scaleName || 'Minor';

    const current = Number.isInteger(snap.current) && PATS[snap.current] ? snap.current : 0;
    const queued = Number.isInteger(snap.queued) && PATS[snap.queued] && snap.queued !== current ? snap.queued : null;
    const fill = !!snap.fill;
    patMeta.textContent = !playing
      ? 'Stopped'
      : queued !== null
        ? `Playing ${PATS[current]} → ${PATS[queued]} next bar`
        : `Playing ${PATS[current]}${fill ? ' · FILL' : ''}`;

    const step = playing && Number.isInteger(snap.step) && snap.step >= 0 ? snap.step % 16 : -1;
    stepCells.forEach((cell, i) => {
      cell.classList.toggle('is-now', i === step);
      cell.classList.toggle('is-fill', fill && i >= 12);
    });

    presetName.textContent = snap.preset || 'Custom patch';
    const tags = Array.isArray(snap.tags) ? [...snap.tags] : [];
    if (snap.trace?.summary) tags.push(`Tracing ${snap.trace.summary}`);
    synthTags.replaceChildren(...tags.map(t => el('span', { className: 'st-tag', textContent: t })));

    const cables = Array.isArray(snap.cables) ? snap.cables : [];
    cableCount.textContent = `${cables.length} cable${cables.length === 1 ? '' : 's'}`;
    // Snapshots arrive about 15 times a second while music plays: only rebuild
    // the cable list when it actually changed.
    const cablesKey = JSON.stringify(cables.map(c => [c.label, c.role, !!c.temp, !!c.muted]));
    if (cablesKey !== lastCablesKey) {
      lastCablesKey = cablesKey;
      cablesBox.replaceChildren(
        ...cables.map(c =>
          el('span', {
            className: `st-cable r-${c.role || 'mod'}${c.temp ? ' is-temp' : ''}${c.muted ? ' is-muted' : ''}`,
            textContent: c.label,
          }),
        ),
      );
    }

    const players = Array.isArray(snap.players) ? snap.players : [];
    const modules = {};
    let actor = null;
    for (const player of players) {
      const code = playerCode(player.id);
      for (const activity of Array.isArray(player.active) ? player.active : []) {
        if (activity.kind === 'fill') actor ??= code;
        const route = PLAYER_ROUTES[activity.kind];
        if (route && !modules[route.module]) {
          modules[route.module] = { label: `${code} · ${route.label || activity.label}`, color: route.color };
        }
      }
    }
    // `music` is optional live motion data; without it both diagrams draw exactly as before.
    const music = snap.music && typeof snap.music === 'object' ? snap.music : null;
    junctionDiagram.update({ playing, mode, current, queued, step, fill, actor, music });
    patchDiagram.update({
      playing,
      cables: cables.filter(c => typeof c.from === 'string' && typeof c.to === 'string'),
      fxActive: !!snap.fxActive,
      preset: presetName.textContent,
      highlights: { modules, cables: snap.trace?.cables || null, traceRoot: snap.trace?.root || null },
      music,
    });
    const playersKey = JSON.stringify(players);
    if (playersKey !== lastPlayersKey) {
      lastPlayersKey = playersKey;
      renderPlayers(players);
    }
  }

  renderPlayers();

  let bc = null;
  let helloTimer = 0;
  if (typeof BroadcastChannel !== 'undefined') {
    bc = new BroadcastChannel(channelName);
    bc.onmessage = e => {
      if (e.data?.type === 'stage-state') apply(e.data.state);
    };
    bc.postMessage({ type: 'stage-hello' });
    helloTimer = setInterval(() => {
      try { bc.postMessage({ type: 'stage-hello' }); } catch (_) {}
    }, 15000);
  }

  const staleTimer = setInterval(() => {
    if (lastSnapshot && Date.now() - lastUpdate > 4000) {
      render({ ...lastSnapshot, playing: false, queued: null, fill: false, trace: null, players: [], music: null });
      lastSnapshot = null;
      statusPill.className = 'st-pill wait';
      statusTxt.textContent = 'Waiting for Mac session…';
    }
  }, 1500);

  return {
    apply,
    destroy() {
      clearInterval(staleTimer);
      clearInterval(helloTimer);
      bc?.close();
      patchDiagram.destroy();
      junctionDiagram.destroy();
    },
  };
}

if (typeof document !== 'undefined') {
  const host = document.getElementById('stageApp');
  if (host) {
    const view = mountStageView(host);
    window.__stagePush = snap => view.apply(snap);
  }
}
