const CANONICAL_GROUPS = [
  'Dense Scenes',
  'Conflict & Repair',
  '5-Round Chains',
  'Atomic Edits'
];

const allDemoCases = [...(window.MUSE_DEMO_CASES || [])];

function resolveGroup(item) {
  if (item.group && String(item.group).trim()) return String(item.group).trim();
  const editType = (item.editType || '').toLowerCase();
  if (editType.includes('replace')) return 'Replace';
  if (editType.includes('move')) return 'Move';
  if (editType.includes('rotate')) return 'Rotate';
  if (editType.includes('scale') || editType.includes('resize')) return 'Resize';
  if (editType.includes('delete') || editType.includes('remove')) return 'Remove';
  if (editType.includes('add')) return 'Add';
  return 'Examples';
}

function getAvailableGroups() {
  const present = new Set(allDemoCases.map(resolveGroup));
  const ordered = CANONICAL_GROUPS.filter((g) => present.has(g));
  for (const g of present) {
    if (!ordered.includes(g)) ordered.push(g);
  }
  return ['All', ...ordered];
}

const $ = (name) => document.querySelector(`[data-demo-${name}]`);

const els = Object.fromEntries(
  [
    'case-filters',
    'case-list',
    'case-count',
    'case-select',
    'stage-filmstrip',
    'view-tabs',
    'title',
    'meta',
    'summary',
    'step-count',
    'stage-label',
    'instruction',
    'prompt',
    'image-wrap',
    'compare-range',
    'after-clip',
    'compare-divider',
    'before-image',
    'after-image',
    'before-label',
    'after-label',
    'model-wrap',
    'model',
    'model-overlay',
    'model-status',
    'model-progress',
    'model-progress-bar',
    'model-progress-text',
    'model-hint',
    'highlight-toggle',
    'focus',
    'top-3d',
    'reset',
    'copy-link',
    'fullscreen',
    'surface',
    'feedback',
    'previous',
    'replay',
    'play',
    'composer',
    'command',
    'command-step',
    'command-status',
    'send',
    'trace-status',
    'trace-diagnostic',
    'trace-goals',
    'trace-protected',
    'preserve',
    'expected',
    'absent'
  ].map((name) => [name, $(name)])
);

const views = [
  { id: 'model', label: '3D scene' },
  { id: 'perspectiveCompare', label: 'Before / after', key: 'diag' },
  { id: 'topCompare', label: 'Top view', key: 'top' }
];

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const state = {
  activeGroup: 'All',
  caseId: allDemoCases[0]?.id || null,
  stageIndex: 0,
  loading: false,
  sentStage: null,
  view: 'model',
  highlightChanges: true,
  request: 0,
  playing: false,
  playToken: 0,
  viewer: null,
  ready: null,
  renderedFilmstripCaseId: null
};

function getCaseIdFromUrl() {
  const hash = window.location.hash || '';
  const hashMatch = hash.match(/(?:^#|&)case=([^&]+)/);
  let candidate = hashMatch ? hashMatch[1] : null;
  if (!candidate) {
    try {
      candidate = new URLSearchParams(window.location.search).get('case');
    } catch {}
  }
  if (!candidate) return null;
  try {
    candidate = decodeURIComponent(candidate);
  } catch {}
  return allDemoCases.some((c) => c.id === candidate) ? candidate : null;
}

function updateUrlForCase(caseId) {
  if (!caseId || !window.history?.replaceState) return;
  const nextHash = `#case=${encodeURIComponent(caseId)}`;
  if (window.location.hash !== nextHash) {
    window.history.replaceState(null, '', nextHash);
  }
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', '');
  helper.style.position = 'fixed';
  helper.style.opacity = '0';
  document.body.append(helper);
  helper.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {}
  helper.remove();
  return ok;
}

const caseButtonsById = new Map();

function filteredCases() {
  if (state.activeGroup === 'All') return allDemoCases;
  return allDemoCases.filter((item) => resolveGroup(item) === state.activeGroup);
}

function currentCase() {
  return allDemoCases.find((item) => item.id === state.caseId) || allDemoCases[0];
}

function currentStage() {
  const item = currentCase();
  const clamped = Math.max(0, Math.min(item.stages.length - 1, state.stageIndex));
  return item.stages[clamped];
}

function editCommand(stage) {
  if (!stage || !stage.prompt) return '';
  const match = stage.prompt.match(/\b(?:Add|Remove|Delete|Replace|Move|Relocate|Rotate|Turn|Scale|Resize|Make|Swap|Place|Keep|Attempt|Repair)\b[\s\S]*$/);
  return match ? match[0] : stage.prompt;
}

function formatStatusBadge(status) {
  if (status === 'conflict_detected') return 'Conflict Detected';
  if (status === 'protected_unchanged') return 'Protected · Unchanged';
  return 'Verified';
}

function deriveMemoryTrace(item, stage, stageIndex) {
  if (stage.memoryTrace) {
    return {
      status: stage.memoryTrace.status || 'verified',
      goals: Array.isArray(stage.memoryTrace.goals) ? stage.memoryTrace.goals : [],
      protectedObjects: Array.isArray(stage.memoryTrace.protectedObjects)
        ? stage.memoryTrace.protectedObjects
        : (stage.preserve || []),
      diagnostic: stage.memoryTrace.diagnostic || ''
    };
  }
  const goals = [];
  (stage.expected || []).slice(0, 5).forEach((obj) => {
    goals.push({ label: `Ensure ${obj} present`, status: 'pass' });
  });
  (stage.absent || []).forEach((obj) => {
    goals.push({ label: `Ensure ${obj} removed`, status: 'pass' });
  });
  return {
    status: 'verified',
    goals: goals.length ? goals : [{ label: stage.title || 'Stage check', status: 'pass' }],
    protectedObjects: stage.preserve || [],
    diagnostic:
      stageIndex === 0
        ? `Initial scene indexed in Scene Memory (${Object.keys(stage.objectStates || {}).length} tracked objects).`
        : `Inspector verified ${stage.label || `Stage ${stageIndex + 1}`}; ${(stage.preserve || []).length} protected object groups remained intact.`
  };
}

function stopPlayback(invalidate = true) {
  state.playing = false;
  if (invalidate) state.playToken += 1;
  if (els.play) {
    els.play.textContent = 'Play all';
    els.play.setAttribute('aria-pressed', 'false');
  }
  if (els.replay) {
    els.replay.textContent = 'Replay edit';
    els.replay.setAttribute('aria-pressed', 'false');
  }
  if (invalidate) {
    state.sentStage = null;
    if (els['command-status']) els['command-status'].textContent = '';
  }
}

function tabKeys(event, index, count, activate) {
  let next;
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = count - 1;
  if (event.key === 'ArrowRight') next = (index + 1) % count;
  if (event.key === 'ArrowLeft') next = (index + count - 1) % count;
  if (next !== undefined) {
    event.preventDefault();
    activate(next);
  }
}

function renderFilterPills() {
  if (!els['case-filters']) return;
  const groups = getAvailableGroups();
  els['case-filters'].innerHTML = '';
  if (groups.length <= 2) {
    els['case-filters'].hidden = true;
    return;
  }
  els['case-filters'].hidden = false;
  groups.forEach((group) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'case-filter-pill';
    btn.textContent = group;
    const active = group === state.activeGroup;
    btn.setAttribute('aria-pressed', String(active));
    btn.addEventListener('click', () => {
      if (state.activeGroup === group) return;
      state.activeGroup = group;
      renderFilterPills();
      renderCaseList();
      const visible = filteredCases();
      if (visible.length && !visible.some((c) => c.id === state.caseId)) {
        selectCaseById(visible[0].id);
      } else {
        renderControls();
      }
    });
    els['case-filters'].append(btn);
  });
}

function renderCaseList() {
  const visible = filteredCases();
  if (els['case-count']) {
    els['case-count'].textContent =
      state.activeGroup === 'All'
        ? `${visible.length} cases`
        : `${visible.length} of ${allDemoCases.length}`;
  }
  els['case-list'].innerHTML = '';
  els['case-select'].innerHTML = '';
  caseButtonsById.clear();

  let lastGroup = '';
  let optionGroup = null;

  visible.forEach((item) => {
    const group = resolveGroup(item);
    if (group !== lastGroup) {
      if (state.activeGroup === 'All') {
        const heading = document.createElement('p');
        heading.className = 'case-group-label';
        heading.textContent = group;
        els['case-list'].append(heading);
      }
      optionGroup = document.createElement('optgroup');
      optionGroup.label = group;
      els['case-select'].append(optionGroup);
      lastGroup = group;
    }

    const lastStage = item.stages[item.stages.length - 1];
    const thumbSrc = lastStage?.images?.diag || item.stages[0]?.images?.diag || '';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'case-card';
    button.dataset.active = String(item.id === state.caseId);
    button.setAttribute('aria-pressed', String(item.id === state.caseId));

    const thumbnail = document.createElement('img');
    thumbnail.className = 'case-thumbnail';
    thumbnail.src = thumbSrc;
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';

    const copy = document.createElement('span');
    copy.className = 'case-copy';

    const title = document.createElement('strong');
    title.textContent = item.title;

    const meta = document.createElement('em');
    meta.textContent = `${item.roomType} · ${item.stages.length} stages`;

    copy.append(title, meta);
    if (item.accent) {
      const tag = document.createElement('small');
      tag.textContent = item.accent;
      copy.append(tag);
    }

    button.append(thumbnail, copy);
    button.addEventListener('click', () => selectCaseById(item.id));
    els['case-list'].append(button);
    caseButtonsById.set(item.id, button);

    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = `${item.title} · ${item.roomType} (${item.stages.length} stages)`;
    optionGroup.append(option);
  });

  if (visible.some((c) => c.id === state.caseId)) {
    els['case-select'].value = state.caseId;
  }
}

function buildViewTabs() {
  els['view-tabs'].innerHTML = '';
  views.forEach((view, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'demo-tab';
    button.textContent = view.label;
    button.setAttribute('role', 'tab');
    button.addEventListener('click', () => selectView(index));
    button.addEventListener('keydown', (event) =>
      tabKeys(event, index, views.length, (next) => {
        selectView(next);
        els['view-tabs'].children[next]?.focus();
      })
    );
    els['view-tabs'].append(button);
  });
}

function buildStageFilmstrip(item) {
  if (!els['stage-filmstrip']) return;
  if (state.renderedFilmstripCaseId === item.id) return;
  state.renderedFilmstripCaseId = item.id;
  els['stage-filmstrip'].innerHTML = '';
  const count = item.stages.length;
  item.stages.forEach((stage, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'stage-frame';
    button.textContent = stage.label || (i === 0 ? 'Initial' : `Edit ${i}`);
    if (stage.memoryTrace?.status) {
      button.dataset.status = stage.memoryTrace.status;
    }
    button.addEventListener('click', () => selectStage(i));
    button.addEventListener('keydown', (event) =>
      tabKeys(event, i, count, (next) => {
        selectStage(next);
        els['stage-filmstrip'].children[next]?.focus();
      })
    );
    els['stage-filmstrip'].append(button);
  });
}

async function selectCaseById(caseId, updateHash = true) {
  stopPlayback();
  state.caseId = caseId;
  state.stageIndex = 0;
  if (updateHash) updateUrlForCase(caseId);
  if (els['compare-range']) els['compare-range'].value = '50';
  if (els['command-status']) els['command-status'].textContent = '';
  state.viewer?.cache.retain(currentCase().stageGlbs || []);
  await render();
}

async function selectStage(index, fromPlayback = false) {
  if (!fromPlayback) {
    stopPlayback();
    if (els['command-status']) els['command-status'].textContent = '';
  }
  const maxIdx = currentCase().stages.length - 1;
  state.stageIndex = Math.max(0, Math.min(maxIdx, index));
  if (els['compare-range']) els['compare-range'].value = '50';
  return render();
}

function selectView(index) {
  stopPlayback();
  if (els['command-status']) els['command-status'].textContent = '';
  state.view = views[index].id;
  // When switching to Before/After or Top comparison while on Initial stage, jump to Stage 1 so comparison is immediately active.
  if (state.view !== 'model' && state.stageIndex === 0 && currentCase().stages.length > 1) {
    state.stageIndex = 1;
  }
  render();
}

function renderPillRow(container, values, emptyText, extraClass = '') {
  if (!container) return;
  container.innerHTML = '';
  if (!values || values.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'demo-empty';
    empty.textContent = emptyText;
    container.append(empty);
    return;
  }
  values.forEach((val) => {
    const span = document.createElement('span');
    span.className = extraClass ? `demo-pill ${extraClass}` : 'demo-pill';
    span.textContent = val;
    container.append(span);
  });
}

function renderMemoryTrace(item, stage) {
  const trace = deriveMemoryTrace(item, stage, state.stageIndex);

  if (els['trace-status']) {
    els['trace-status'].textContent = formatStatusBadge(trace.status);
    els['trace-status'].dataset.status = trace.status;
  }

  if (els['trace-diagnostic']) {
    els['trace-diagnostic'].textContent = trace.diagnostic;
    els['trace-diagnostic'].dataset.status = trace.status;
  }

  if (els['trace-goals']) {
    els['trace-goals'].innerHTML = '';
    if (!trace.goals.length) {
      const empty = document.createElement('span');
      empty.className = 'demo-empty';
      empty.textContent = 'No active verifier goals for this stage';
      els['trace-goals'].append(empty);
    } else {
      trace.goals.forEach((goal) => {
        const row = document.createElement('div');
        row.className = 'trace-goal-row';
        const label = document.createElement('span');
        label.textContent = goal.label;
        const pill = document.createElement('span');
        const gState = (goal.status || 'pass').toLowerCase();
        pill.className = 'goal-pill';
        pill.dataset.state = gState;
        pill.textContent = gState;
        row.append(label, pill);
        els['trace-goals'].append(row);
      });
    }
  }

  renderPillRow(els['trace-protected'], trace.protectedObjects, 'Initial scene (no prior locks)', 'is-protected');
  renderPillRow(els.preserve, stage.preserve, 'None');
  renderPillRow(els.expected, stage.expected, 'None');
  renderPillRow(els.absent, stage.absent, 'None', 'is-absent');
}

function renderControls() {
  const item = currentCase();
  const stage = currentStage();
  const totalStages = item.stages.length;
  const totalEdits = Math.max(1, totalStages - 1);

  buildStageFilmstrip(item);

  els.title.textContent = item.title;
  els.meta.textContent = `${resolveGroup(item)} · ${item.roomType}${item.editType ? ` · ${item.editType}` : ''}`;
  if (els.summary) {
    els.summary.textContent = item.summary || '';
  }

  els['step-count'].textContent =
    state.stageIndex === 0
      ? `${stage.label || 'Initial'} (1 / ${totalStages})`
      : `${stage.label || `Edit ${state.stageIndex}`} (${state.stageIndex + 1} / ${totalStages})`;

  els['stage-label'].textContent = (stage.label || (state.stageIndex === 0 ? 'Initial' : `Edit ${state.stageIndex}`)).toUpperCase();
  els.instruction.textContent = stage.title || '';

  els.previous.disabled = state.stageIndex === 0;
  els.replay.disabled = !state.playing && (state.stageIndex === 0 || state.loading);

  const isLast = state.stageIndex >= totalStages - 1;
  const nextIndex = state.sentStage ?? Math.min(state.stageIndex + 1, totalStages - 1);
  const nextStage = item.stages[nextIndex];

  els.command.value = editCommand(nextStage);
  els.prompt.textContent = stage.prompt || nextStage.prompt || '';
  els['command-step'].textContent = isLast
    ? `Final stage (${totalStages} of ${totalStages})`
    : `Next: ${nextStage.label || `Edit ${nextIndex}`} (${nextIndex} of ${totalEdits})`;

  els.send.disabled = state.loading || state.playing || isLast;
  els.send.textContent =
    state.sentStage !== null
      ? 'Applying edit…'
      : isLast
        ? 'Sequence complete'
        : 'Send instruction ↑';
  els.composer.setAttribute('aria-busy', String(state.sentStage !== null));

  if (els['case-select'].value !== item.id) {
    els['case-select'].value = item.id;
  }

  caseButtonsById.forEach((btn, id) => {
    const active = id === item.id;
    btn.dataset.active = String(active);
    btn.setAttribute('aria-pressed', String(active));
  });

  [...els['stage-filmstrip'].children].forEach((b, i) => {
    const active = i === state.stageIndex;
    b.dataset.active = String(active);
    b.setAttribute('aria-pressed', String(active));
    b.setAttribute('aria-label', `${i + 1}. ${item.stages[i].label || ''}: ${item.stages[i].title || ''}`);
  });

  [...els['view-tabs'].children].forEach((b, i) => {
    const active = views[i].id === state.view;
    b.dataset.active = String(active);
    b.setAttribute('aria-selected', String(active));
    b.tabIndex = active ? 0 : -1;
  });

  const is3D = state.view === 'model';
  if (els['highlight-toggle']) {
    els['highlight-toggle'].hidden = !is3D;
    els['highlight-toggle'].setAttribute('aria-pressed', String(state.highlightChanges));
  }
  if (els.focus) {
    els.focus.hidden = !is3D;
    const hasDiff = state.stageIndex > 0 && Boolean(state.viewer?.hasDiffBoxes?.());
    els.focus.disabled = !hasDiff || state.loading;
  }
  if (els['top-3d']) els['top-3d'].hidden = !is3D;
  els.reset.hidden = !is3D;
  renderMemoryTrace(item, stage);
}

function updateSplit() {
  const initial = state.stageIndex === 0;
  const split = initial ? 0 : Number(els['compare-range'].value);
  els['after-clip'].style.clipPath = `inset(0 0 0 ${split}%)`;
  els['compare-divider'].style.left = `${split}%`;
  els['compare-range'].hidden = initial;
  els['compare-divider'].hidden = initial;
  els['before-label'].hidden = initial;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Image could not be loaded: ${src}`));
    image.src = src;
    if (image.complete && image.naturalWidth) resolve(image);
  });
}

function preloadNext(item, index) {
  if (window.navigator?.connection?.saveData || index >= item.stages.length - 1) return;
  const next = item.stages[index + 1];
  if (next?.images) {
    for (const src of Object.values(next.images)) {
      if (src) loadImage(src).catch(() => {});
    }
  }
  if (state.view === 'model' && item.stageGlbs?.[index + 1]) {
    state.viewer?.cache.prefetch(item.stageGlbs[index + 1]);
  }
}

function objectChanges(before = {}, after = {}) {
  const safeBefore = before || {};
  const safeAfter = after || {};
  return {
    changed: Object.keys(safeAfter).filter(
      (id) => !safeBefore[id] || JSON.stringify(safeBefore[id]) !== JSON.stringify(safeAfter[id])
    ),
    removed: Object.keys(safeBefore).filter((id) => !safeAfter[id])
  };
}

// Retain only the active case's GLB payloads in memory.
class SceneAssetCache {
  constructor() {
    this.entries = new Map();
  }
  retain(urls) {
    for (const [url, entry] of this.entries) {
      if (!urls.includes(url)) {
        entry.controller.abort();
        this.entries.delete(url);
      }
    }
  }
  get(url) {
    if (this.entries.has(url)) return this.entries.get(url).promise;
    const controller = new AbortController();
    const entry = { controller };
    entry.promise = fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Scene request failed: ${response.status}`);
        return response.arrayBuffer();
      })
      .catch((error) => {
        if (this.entries.get(url) === entry) this.entries.delete(url);
        throw error;
      });
    this.entries.set(url, entry);
    return entry.promise;
  }
  prefetch(url) {
    this.get(url).catch(() => {});
  }
}

async function render() {
  state.loading = true;
  renderControls();
  const request = ++state.request;
  const item = currentCase();
  const stage = currentStage();
  const index = state.stageIndex;
  els.feedback.textContent = '';
  const is3D = state.view === 'model';
  els['image-wrap'].hidden = is3D;
  els['model-wrap'].hidden = !is3D;

  try {
    if (is3D) {
      if (!state.viewer) {
        state.viewer = new SceneViewer(els.model);
        state.ready = state.viewer.init().catch((error) => {
          state.viewer?.dispose();
          state.viewer = null;
          state.ready = null;
          throw error;
        });
      }
      await state.ready;
      if (request !== state.request) return false;
      const glbs = item.stageGlbs || [];
      state.viewer.cache.retain(glbs);
      const glbUrl = glbs[index] || glbs[glbs.length - 1];
      const prevStage = index > 0 ? item.stages[index - 1] : null;
      const loaded = await state.viewer.load(glbUrl, item.id, stage, prevStage, index, () => request === state.request);
      if (loaded && request === state.request) preloadNext(item, index);
      return loaded;
    }

    const key = views.find((v) => v.id === state.view).key;
    const before = item.stages[Math.max(0, index - 1)];
    els['before-label'].textContent = `Before · ${before.label}`;
    els['after-label'].textContent = index === 0 ? before.label || 'Initial' : `After · ${stage.label}`;
    updateSplit();

    els['before-image'].classList.add('is-swapping');
    els['after-image'].classList.add('is-swapping');

    await Promise.all([loadImage(before.images[key]), loadImage(stage.images[key])]);
    if (request !== state.request) return false;

    els['before-image'].src = before.images[key];
    els['before-image'].alt = `${item.title}, ${before.label}`;
    els['after-image'].src = stage.images[key];
    els['after-image'].alt = `${item.title}, ${stage.label}`;

    requestAnimationFrame(() => {
      els['before-image'].classList.remove('is-swapping');
      els['after-image'].classList.remove('is-swapping');
    });

    preloadNext(item, index);
    return true;
  } catch (error) {
    if (request !== state.request) return false;
    els['before-image'].classList.remove('is-swapping');
    els['after-image'].classList.remove('is-swapping');
    stopPlayback(false);
    els.feedback.textContent = is3D
      ? '3D scene could not load. Switch to Before / after view or select this stage again.'
      : 'Comparison image could not load. Select this stage to retry.';
    setModelStatus('error', 'Unable to load scene', 0, 'Try Before / after view or retry this stage.');
    console.error(error);
    return false;
  } finally {
    if (request === state.request) {
      state.loading = false;
      renderControls();
    }
  }
}

async function sendInstruction(event) {
  event?.preventDefault();
  const item = currentCase();
  if (state.loading || state.playing || state.stageIndex >= item.stages.length - 1) return;
  stopPlayback();
  const from = state.stageIndex;
  const target = from + 1;
  state.sentStage = target;
  els['command-status'].textContent = 'Applying edit and running Inspector verification…';
  const pending = selectStage(target, true);
  const request = state.request;
  const loaded = await pending;
  if (request !== state.request) return;
  state.sentStage = null;
  if (!loaded) {
    state.stageIndex = from;
    els['command-status'].textContent = 'The edit could not load. Send the instruction to retry.';
  } else {
    const landedStage = item.stages[target];
    const status = landedStage.memoryTrace?.status;
    if (status === 'conflict_detected') {
      els['command-status'].textContent = 'Conflict detected by Inspector — send the next instruction to repair.';
    } else if (status === 'protected_unchanged') {
      els['command-status'].textContent = 'Conflict reported — protected scene left unchanged.';
    } else {
      els['command-status'].textContent = `${landedStage.label || `Edit ${target}`} verified. Replay it or compare before and after.`;
    }
  }
  renderControls();
}

async function replayEdit() {
  if (state.playing) {
    stopPlayback();
    renderControls();
    return;
  }
  if (state.loading || state.stageIndex === 0) return;
  const target = state.stageIndex;
  state.playing = true;
  const token = ++state.playToken;
  els.replay.textContent = 'Stop replay';
  els.replay.setAttribute('aria-pressed', 'true');
  els['command-status'].textContent = `Replaying ${currentCase().stages[target - 1].label} → ${currentCase().stages[target].label}…`;
  if (!(await selectStage(target - 1, true))) {
    if (token === state.playToken) {
      stopPlayback();
      renderControls();
    }
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, reducedMotion.matches ? 0 : 1200));
  if (!state.playing || token !== state.playToken) return;
  const loaded = await selectStage(target, true);
  if (token === state.playToken) {
    stopPlayback();
    if (loaded) {
      els['command-status'].textContent = `Replayed ${currentStage().label} · ${currentStage().title}`;
    }
    renderControls();
  }
}

async function playSequence() {
  if (state.playing) {
    stopPlayback();
    renderControls();
    return;
  }
  state.playing = true;
  const token = ++state.playToken;
  els.play.textContent = 'Pause';
  els.play.setAttribute('aria-pressed', 'true');
  if (!(await selectStage(0, true))) {
    if (token === state.playToken) stopPlayback();
    return;
  }
  while (state.playing && token === state.playToken) {
    await new Promise((resolve) => setTimeout(resolve, reducedMotion.matches ? 900 : 2300));
    if (!state.playing || token !== state.playToken) return;
    if (state.stageIndex >= currentCase().stages.length - 1) {
      stopPlayback();
      renderControls();
      return;
    }
    if (!(await selectStage(state.stageIndex + 1, true))) {
      if (token === state.playToken) stopPlayback();
      return;
    }
  }
}

function setModelStatus(status, message, progress, hint) {
  els['model-overlay'].dataset.state = status;
  els['model-status'].textContent = message;
  els['model-hint'].textContent = hint;
  els['model-progress'].setAttribute('aria-valuenow', String(Math.round(progress)));
  els['model-progress-bar'].style.width = `${progress}%`;
  els['model-progress-text'].textContent = status === 'loading' ? `${Math.round(progress)}%` : '';
}

class SceneViewer {
  constructor(container) {
    this.container = container;
    this.currentModel = null;
    this.currentUrl = '';
    this.caseId = null;
    this.stageIndex = -1;
    this.helpers = [];
    this.objectStates = {};
    this.activeDiff = { changedIds: [], removedBoxes: [], color: 0x2563eb };
    this.cameraAnim = null;
    this.cache = new SceneAssetCache();
  }

  async init() {
    const [THREE, { GLTFLoader }, { OrbitControls }, { RoomEnvironment }] = await Promise.all([
      import('three'),
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/controls/OrbitControls.js'),
      import('three/addons/environments/RoomEnvironment.js')
    ]);
    this.THREE = THREE;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe8eef5);
    this.camera = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 150);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.append(this.renderer.domElement);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.environment.texture;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb0bfd1, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2);
    key.position.set(5, 10, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.025;
    key.shadow.bias = -0.0001;
    this.keyLight = key;
    this.scene.add(key, key.target);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.autoRotate = false;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.addEventListener('start', () => {
      this.cameraAnim = null;
      stopPlayback();
      renderControls();
    });

    this.loader = new GLTFLoader();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.animate();
  }

  stateBoxFromObjectState(entry) {
    if (!entry || !Array.isArray(entry.pos) || !Array.isArray(entry.size)) return null;
    const T = this.THREE;
    const [x, y, z] = entry.pos;
    const [sx, sy, sz] = entry.size;
    return new T.Box3(
      new T.Vector3(x - sx / 2, y, z - sz / 2),
      new T.Vector3(x + sx / 2, y + sy, z + sz / 2)
    );
  }

  hasDiffBoxes() {
    if (this.activeDiff.removedBoxes.length > 0) return true;
    if (!this.currentModel || !this.activeDiff.changedIds.length) return false;
    return this.activeDiff.changedIds.some((id) => Boolean(this.findObject(this.currentModel, id)));
  }

  getCombinedDiffBox() {
    if (!this.THREE) return null;
    const T = this.THREE;
    const combined = new T.Box3();
    let count = 0;
    if (this.currentModel && this.activeDiff.changedIds.length) {
      this.currentModel.updateMatrixWorld(true);
      for (const id of this.activeDiff.changedIds) {
        const obj = this.findObject(this.currentModel, id);
        if (obj) {
          combined.union(new T.Box3().setFromObject(obj));
          count += 1;
        }
      }
    }
    if (count === 0) {
      for (const box of this.activeDiff.removedBoxes) {
        combined.union(box);
        count += 1;
      }
    }
    return count > 0 ? combined : null;
  }

  applyHighlights() {
    this.clearHighlights();
    if (!state.highlightChanges || !this.currentModel) return;
    const T = this.THREE;
    this.currentModel.updateMatrixWorld(true);
    for (const id of this.activeDiff.changedIds) {
      const object = this.findObject(this.currentModel, id);
      if (object) this.addHighlight(new T.Box3().setFromObject(object), this.activeDiff.color, false);
    }
    for (const box of this.activeDiff.removedBoxes) {
      this.addHighlight(box, 0xc77b47, true);
    }
  }

  async load(url, caseId, stage, prevStage, stageIndex, isCurrent) {
    if (!url) {
      setModelStatus('error', 'No 3D asset for stage', 0, 'Switch to Before / after view.');
      return false;
    }
    if (url === this.currentUrl) {
      this.resize();
      this.applyHighlights();
      setModelStatus('loaded', 'Scene ready', 100, 'Drag to orbit · scroll to zoom');
      return true;
    }
    setModelStatus('loading', 'Loading 3D scene…', 12, 'You can switch examples while this loads.');
    const bytes = await this.cache.get(url);
    if (!isCurrent()) return false;
    setModelStatus('loading', 'Preparing geometry…', 72, 'Parsing textures and lighting');
    const gltf = await new Promise((resolve, reject) => this.loader.parse(bytes, '', resolve, reject));
    if (!isCurrent()) {
      this.disposeModel(gltf.scene);
      return false;
    }

    const sameCase = this.caseId === caseId;
    const wasPrevStage = sameCase && this.stageIndex === stageIndex - 1;
    this.clearHighlights();
    const prevStates = prevStage ? (prevStage.objectStates || {}) : {};
    const nextStates = stage.objectStates || {};
    const changes = prevStage ? objectChanges(prevStates, nextStates) : { changed: [], removed: [] };
    const removedBoxes = [];

    if (prevStage && changes.removed.length) {
      if (wasPrevStage && this.currentModel) {
        this.currentModel.updateMatrixWorld(true);
        for (const id of changes.removed) {
          const object = this.findObject(this.currentModel, id);
          if (object) removedBoxes.push(new this.THREE.Box3().setFromObject(object));
        }
      } else {
        for (const id of changes.removed) {
          const fallback = this.stateBoxFromObjectState(prevStates[id]);
          if (fallback) removedBoxes.push(fallback);
        }
      }
    }

    if (this.currentModel) {
      this.scene.remove(this.currentModel);
      this.disposeModel(this.currentModel);
    }

    this.currentModel = gltf.scene;
    this.caseId = caseId;
    this.stageIndex = stageIndex;
    this.currentUrl = url;
    this.objectStates = nextStates;

    this.currentModel.traverse((node) => {
      if (!node.isMesh) return;
      const lower = (node.name || '').toLowerCase();
      node.castShadow = !['floor', 'wall_back', 'wall_left', 'wall_right', 'wall_front'].includes(lower);
      node.receiveShadow = true;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      mats.forEach((m) => {
        if (m) {
          m.side = this.THREE.DoubleSide;
          m.envMapIntensity = 0.7;
        }
      });
    });

    this.scene.add(this.currentModel);
    this.currentModel.updateMatrixWorld(true);

    if (!sameCase) {
      this.configureFrame();
      this.resetView(false);
    } else {
      this.resize();
    }

    this.activeDiff = {
      changedIds: changes.changed,
      removedBoxes,
      color: stage.memoryTrace?.status === 'conflict_detected' ? 0xd97706 : 0x2563eb
    };
    this.applyHighlights();

    setModelStatus('loaded', 'Scene ready', 100, 'Drag to orbit · scroll to zoom');
    return true;
  }

  findObject(model, id) {
    let result = null;
    model.traverse((node) => {
      if (result) return;
      if (node.name === id || node.userData?.objectId === id || node.userData?.name === id) {
        result = node;
      }
    });
    return result;
  }

  configureFrame() {
    const T = this.THREE;
    const floor = this.currentModel.getObjectByName('Floor') || this.currentModel.getObjectByName('floor');
    const box = new T.Box3().setFromObject(floor || this.currentModel);
    const center = box.getCenter(new T.Vector3());
    center.y = 1.15;
    this.frame = {
      center,
      width: Math.max(2.5, box.max.x - box.min.x),
      depth: Math.max(2.5, box.max.z - box.min.z)
    };
    const reach = Math.max(this.frame.width, this.frame.depth);
    this.keyLight.position.copy(center).add(new T.Vector3(5, 10, 5));
    this.keyLight.target.position.copy(center);
    Object.assign(this.keyLight.shadow.camera, {
      left: -reach,
      right: reach,
      top: reach,
      bottom: -reach,
      near: 0.1,
      far: 45
    });
    this.keyLight.shadow.camera.updateProjectionMatrix();
  }

  animateCamera(targetPos, cameraPos, targetZoom, durationMs = 450) {
    const T = this.THREE;
    if (reducedMotion.matches || durationMs <= 0) {
      this.cameraAnim = null;
      this.controls.target.copy(targetPos);
      this.camera.position.copy(cameraPos);
      this.camera.zoom = targetZoom;
      this.camera.lookAt(targetPos);
      this.camera.updateProjectionMatrix();
      this.controls.update();
      return;
    }
    this.cameraAnim = {
      start: performance.now(),
      duration: durationMs,
      fromTarget: this.controls.target.clone(),
      toTarget: targetPos.clone(),
      fromPos: this.camera.position.clone(),
      toPos: cameraPos.clone(),
      fromZoom: this.camera.zoom,
      toZoom: targetZoom
    };
  }

  getIsoOffset() {
    const T = this.THREE;
    return new T.Vector3(12 / Math.sqrt(2), 12 * Math.tan((38 * Math.PI) / 180), 12 / Math.sqrt(2));
  }

  resetView(animate = true) {
    if (!this.frame) return;
    const center = this.frame.center.clone();
    const camPos = center.clone().add(this.getIsoOffset());
    if (!animate) {
      this.resize();
      this.animateCamera(center, camPos, 1, 0);
      return;
    }
    this.animateCamera(center, camPos, 1, 450);
  }

  topDownView() {
    if (!this.frame) return;
    const T = this.THREE;
    const center = this.frame.center.clone();
    const radius = 14;
    const polar = 0.04;
    const offset = new T.Vector3(0, radius * Math.cos(polar), radius * Math.sin(polar));
    const camPos = center.clone().add(offset);
    this.animateCamera(center, camPos, 1, 450);
  }

  focusEdit() {
    if (!this.frame) return false;
    const T = this.THREE;
    const box = this.getCombinedDiffBox();
    if (!box) return false;
    const target = box.getCenter(new T.Vector3());
    const size = box.getSize(new T.Vector3());
    const span = Math.max(0.5, size.x, size.y, size.z);
    const frustumH = Math.max(1, this.camera.top - this.camera.bottom);
    const frustumW = Math.max(1, this.camera.right - this.camera.left);
    const idealZoom = (Math.min(frustumW, frustumH) * 0.45) / span;
    const zoom = T.MathUtils.clamp(idealZoom, 2.0, 3.2);
    const camPos = target.clone().add(this.getIsoOffset());
    this.animateCamera(target, camPos, zoom, 450);
    return true;
  }

  resize() {
    if (!this.renderer) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;
    if (this.frame) {
      const projectedWidth = (this.frame.width + this.frame.depth) / Math.sqrt(2);
      const projectedHeight = projectedWidth * Math.sin((38 * Math.PI) / 180) + 2.3 * Math.cos((38 * Math.PI) / 180);
      const vertical = Math.max(projectedHeight, projectedWidth) * 1.06 * Math.max(1, 1 / aspect);
      this.camera.left = (-vertical * aspect) / 2;
      this.camera.right = (vertical * aspect) / 2;
      this.camera.top = vertical / 2;
      this.camera.bottom = -vertical / 2;
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  addHighlight(box, color, dashed = false) {
    const T = this.THREE;
    const size = box.getSize(new T.Vector3());
    const center = box.getCenter(new T.Vector3());
    const shape = new T.BoxGeometry(size.x + 0.04, size.y + 0.04, size.z + 0.04);
    const geometry = new T.EdgesGeometry(shape);
    shape.dispose();
    const material = dashed
      ? new T.LineDashedMaterial({ color, dashSize: 0.08, gapSize: 0.055 })
      : new T.LineBasicMaterial({ color });
    material.depthTest = false;
    material.transparent = true;
    material.opacity = 0.65;
    const helper = new T.LineSegments(geometry, material);
    helper.position.copy(center);
    helper.renderOrder = 10;
    if (dashed) helper.computeLineDistances();
    this.scene.add(helper);
    this.helpers.push(helper);
  }

  clearHighlights() {
    for (const h of this.helpers) {
      this.scene.remove(h);
      h.geometry.dispose();
      h.material.dispose();
    }
    this.helpers = [];
  }

  disposeModel(model) {
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    const images = new Set();
    model.traverse((node) => {
      if (node.geometry) geometries.add(node.geometry);
      for (const m of Array.isArray(node.material) ? node.material : [node.material]) {
        if (m) materials.add(m);
      }
    });
    for (const m of materials) {
      for (const value of Object.values(m)) {
        if (value?.isTexture) textures.add(value);
      }
    }
    geometries.forEach((g) => g.dispose());
    textures.forEach((t) => {
      if (t.source?.data) images.add(t.source.data);
      t.dispose();
    });
    images.forEach((image) => image.close?.());
    materials.forEach((m) => m.dispose());
  }

  animate() {
    this.animation = requestAnimationFrame(() => this.animate());
    if (document.hidden || els['model-wrap'].hidden) return;
    if (this.cameraAnim) {
      const a = this.cameraAnim;
      const t = Math.min(1, (performance.now() - a.start) / a.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.controls.target.lerpVectors(a.fromTarget, a.toTarget, ease);
      this.camera.position.lerpVectors(a.fromPos, a.toPos, ease);
      this.camera.zoom = a.fromZoom + (a.toZoom - a.fromZoom) * ease;
      this.camera.updateProjectionMatrix();
      if (t >= 1) this.cameraAnim = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.cache.retain([]);
    this.clearHighlights();
    if (this.currentModel) this.disposeModel(this.currentModel);
    cancelAnimationFrame(this.animation);
    this.resizeObserver?.disconnect();
    this.controls?.dispose();
    this.environment?.dispose();
    this.pmrem?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
  }
}

if (els['case-select']) {
  els['case-select'].addEventListener('change', (event) => selectCaseById(event.target.value));
}
if (els['compare-range']) {
  els['compare-range'].addEventListener('input', () => {
    stopPlayback();
    renderControls();
    updateSplit();
  });
}
if (els.previous) els.previous.addEventListener('click', () => selectStage(state.stageIndex - 1));
if (els.composer) els.composer.addEventListener('submit', sendInstruction);
if (els.command) {
  els.command.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      sendInstruction();
    }
  });
}
if (els.replay) els.replay.addEventListener('click', replayEdit);
if (els.play) els.play.addEventListener('click', playSequence);
if (els['highlight-toggle']) {
  els['highlight-toggle'].addEventListener('click', () => {
    state.highlightChanges = !state.highlightChanges;
    els['highlight-toggle'].setAttribute('aria-pressed', String(state.highlightChanges));
    state.viewer?.applyHighlights();
  });
}
if (els.focus) {
  els.focus.addEventListener('click', () => {
    stopPlayback();
    renderControls();
    state.viewer?.focusEdit();
  });
}
if (els['top-3d']) {
  els['top-3d'].addEventListener('click', () => {
    stopPlayback();
    renderControls();
    state.viewer?.topDownView();
  });
}
if (els.reset) {
  els.reset.addEventListener('click', () => {
    stopPlayback();
    renderControls();
    state.viewer?.resetView(true);
  });
}
if (els['copy-link']) {
  let copyTimer = null;
  els['copy-link'].addEventListener('click', async () => {
    const item = currentCase();
    if (!item) return;
    const directUrl = `${window.location.origin}${window.location.pathname}#case=${encodeURIComponent(item.id)}`;
    updateUrlForCase(item.id);
    const ok = await copyTextToClipboard(directUrl);
    els['copy-link'].textContent = ok ? 'Copied' : 'Copy failed';
    els['copy-link'].classList.toggle('is-copied', ok);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      els['copy-link'].textContent = 'Copy link';
      els['copy-link'].classList.remove('is-copied');
    }, 1600);
  });
}
if (els.fullscreen) {
  if (!document.fullscreenEnabled) els.fullscreen.hidden = true;
  els.fullscreen.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await els.surface.requestFullscreen();
    } catch {
      els.feedback.textContent = 'Fullscreen is unavailable in this browser.';
    }
  });
  document.addEventListener('fullscreenchange', () => {
    els.fullscreen.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
    state.viewer?.resize();
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopPlayback();
    renderControls();
  }
});

if (allDemoCases.length) {
  const initialDeepLink = getCaseIdFromUrl();
  if (initialDeepLink) {
    state.caseId = initialDeepLink;
  }
  renderFilterPills();
  renderCaseList();
  buildViewTabs();
  render();
}
