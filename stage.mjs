// Watch-only classroom / projector Stage View for Patch to song.
// Receives read-only live snapshots over BroadcastChannel('patch-to-song-stage').

export const STAGE_CHANNEL = 'patch-to-song-stage';
const PATS = ['A', 'B', 'C', 'D'];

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
  const patTiles = PATS.map(letter => {
    const tag = el('span', { className: 'st-pat-tag' });
    const tile = el(
      'div',
      { className: 'st-pat', 'data-pat': letter },
      el('span', { className: 'st-pat-l', textContent: letter }),
      tag,
    );
    tile._tag = tag;
    return tile;
  });
  const stepCells = Array.from({ length: 16 }, (_, i) =>
    el('div', { className: 'st-step' + (i % 4 === 0 ? ' beat' : ''), 'data-step': i }),
  );
  const grooveCard = el(
    'section',
    { className: 'st-card', 'aria-label': 'Pattern and beat' },
    el('div', { className: 'st-card-head' }, el('h2', { className: 'st-card-title', textContent: 'Pattern & Beat' }), patMeta),
    el('div', { className: 'st-pats' }, ...patTiles),
    el('div', { className: 'st-steps', 'aria-hidden': 'true' }, ...stepCells),
  );

  // Active patch & cables
  const presetName = el('h3', { className: 'st-preset', textContent: 'Open Patch to song on the Mac' });
  const cableCount = el('span', { className: 'st-meta', textContent: '0 cables' });
  const synthTags = el('div', { className: 'st-synth-tags' });
  const cablesBox = el('div', { className: 'st-cables' });
  const patchCard = el(
    'section',
    { className: 'st-card st-patch-card', 'aria-label': 'Active patch' },
    el('div', { className: 'st-card-head' }, el('h2', { className: 'st-card-title', textContent: 'Active Patch' }), cableCount),
    el('div', { className: 'st-patch-row' }, presetName, synthTags),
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

  let lastUpdate = 0;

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
            el('span', { className: 'st-p-role', textContent: p.online ? p.role : 'Offline' }),
          ),
          el('div', { className: 'st-p-badges' }, ...badges),
        );
      }),
    );
  }

  function apply(snap) {
    if (!snap || typeof snap !== 'object') return;
    lastUpdate = Date.now();
    const playing = !!snap.playing;
    const mode = snap.mode === 'song' ? 'Song' : 'Loop';
    statusPill.className = 'st-pill ' + (playing ? 'live' : 'wait');
    statusTxt.textContent = playing ? `Live · ${mode}` : `Connected · Stopped`;
    bpmPill.textContent = Number.isFinite(snap.bpm) ? `${Math.round(snap.bpm)} BPM` : '— BPM';
    scalePill.textContent = snap.scaleName || 'Minor';

    const cur = Number.isInteger(snap.current) ? snap.current : 0;
    const q = Number.isInteger(snap.queued) ? snap.queued : null;
    patMeta.textContent = !playing
      ? 'Stopped'
      : q !== null && q !== cur
        ? `Playing ${PATS[cur]} → ${PATS[q]} next bar`
        : `Playing ${PATS[cur]}${snap.fill ? ' · FILL' : ''}`;

    patTiles.forEach((tile, i) => {
      const isCur = i === cur;
      const isQ = q === i && !isCur;
      tile.classList.toggle('is-current', isCur);
      tile.classList.toggle('is-queued', isQ);
      tile._tag.textContent = isCur ? (playing ? 'PLAYING' : 'SELECTED') : isQ ? 'NEXT BAR' : '';
    });

    const step16 = playing && Number.isInteger(snap.step) ? ((snap.step % 16) + 16) % 16 : -1;
    stepCells.forEach((cell, i) => {
      cell.classList.toggle('is-now', i === step16);
      cell.classList.toggle('is-fill', !!snap.fill && i >= 12);
    });

    presetName.textContent = snap.preset || 'Custom patch';
    const tags = Array.isArray(snap.tags) ? snap.tags : [];
    synthTags.replaceChildren(...tags.map(t => el('span', { className: 'st-tag', textContent: t })));

    const cables = Array.isArray(snap.cables) ? snap.cables : [];
    cableCount.textContent = `${cables.length} cable${cables.length === 1 ? '' : 's'}`;
    cablesBox.replaceChildren(
      ...cables.map(c =>
        el('span', {
          className: `st-cable r-${c.role || 'mod'}${c.temp ? ' is-temp' : ''}${c.muted ? ' is-muted' : ''}`,
          textContent: c.label,
        }),
      ),
    );

    renderPlayers(snap.players);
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
    if (lastUpdate && Date.now() - lastUpdate > 4000) {
      statusPill.className = 'st-pill wait';
      statusTxt.textContent = 'Waiting for Mac session…';
      stepCells.forEach(c => { c.classList.remove('is-now', 'is-fill'); });
      playersWrap.querySelectorAll('.st-player.is-active').forEach(p => p.classList.remove('is-active'));
    }
  }, 1500);

  return {
    apply,
    destroy() {
      clearInterval(staleTimer);
      clearInterval(helloTimer);
      bc?.close();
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
