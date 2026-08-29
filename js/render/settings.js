/* The settings screen.
 *
 * BUILD.md section 11: mode, daily target, reduced motion, tier opt in, reset.
 *
 * Four of those live here. Reset does not: it destroys everything on the
 * device, it already sits on the transfer screen next to the export that
 * makes it survivable, and putting a second copy of it one tap from the
 * daily target is how it gets pressed by accident.
 *
 * Every control here does something today. A tier that is paused is left out
 * of session planning, and the two display preferences are applied to the
 * document root the moment they change and again on the next load.
 */

import { toHash } from '../router.js';
import { button, el, link } from './dom.js';
import { sectionHead } from './chips.js';
import { glyph, tierGlyphName } from './glyphs.js';

const MODES = [
  { value: 'auto', label: 'Match the device' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/* BUILD.md section 9: the daily session targets 10 minutes and is capped at
 * 14. A target above the cap would be a number the session could not honour. */
const TARGETS = [5, 10, 14];

/**
 * Put the learner's display choices on the document root.
 * Called on every load from the bootstrap, not only from this screen, so a
 * chosen mode survives a reload.
 */
export function applyPreferences(state, root = document.documentElement) {
  const mode = state.settings?.mode ?? 'auto';
  if (mode === 'light' || mode === 'dark') root.dataset.theme = mode;
  else delete root.dataset.theme;

  if (state.settings?.reducedMotion === true) root.dataset.motion = 'reduced';
  else delete root.dataset.motion;
}

/* A row of chips behaving as one radio group, which is what the range chips in
 * the estimate control already do. Arrow keys are left to the browser here:
 * these are real radio inputs with their labels drawn as chips, so a group is
 * arrow navigable without a keydown handler of its own.
 *
 * The input is transparent and stretched over its chip rather than taken out
 * of the layout. A `visually-hidden` input has no size and no position, which
 * leaves the chip unclickable by anything driving the page by coordinates. */
function chipGroup({ name, options, value, onPick }) {
  const group = el('div', 'chip-group');
  group.setAttribute('role', 'radiogroup');

  for (const option of options) {
    const label = el('label', 'chip');
    label.dataset.testid = `${name}-${option.value}`;
    const input = el('input', 'chip__input');
    input.type = 'radio';
    input.name = name;
    input.value = String(option.value);
    input.checked = option.value === value;
    input.addEventListener('change', () => {
      if (input.checked) onPick(option.value);
    });
    label.append(input, el('span', 'chip__label', option.label));
    group.append(label);
  }
  return group;
}

/* A setting is a deliberate, occasional change rather than a burst, so it is
 * written straight through. The debounce exists to collapse a dial being
 * dragged, and nothing here is dragged. */
function change(store, apply) {
  store.update(apply);
  store.flush();
}

/* Each section leads with its own mark. Four panels of identical grey label
 * over serif heading is a screen you have to read before you can navigate it;
 * a mark per section is one the eye can jump around. */
function panel(sectionLabel, title, prose, mark) {
  const node = el('section', 'panel');
  node.append(sectionHead(sectionLabel, mark));
  node.append(el('h2', 'panel__title', title));
  if (prose) node.append(el('p', 'prose', prose));
  return node;
}

/** Paint the settings screen into `mount`. */
export function mountSettings({ mount, content, store, go }) {
  const state = store.read();

  const head = el('div', 'stack');
  head.dataset.viewHead = '';
  head.tabIndex = -1;
  head.append(el('h1', 'transfer-title', 'Settings'));
  head.append(el('p', 'prose', 'Four choices, all of them saved on this device with everything else.'));

  /* ---- Display ---- */

  const display = panel('Display', 'How the course looks', 'Matching the device follows whatever light or dark setting your phone or laptop is on.', 'display');
  display.append(chipGroup({
    name: 'mode',
    options: MODES,
    value: state.settings?.mode ?? 'auto',
    onPick: (mode) => {
      change(store, (current) => {
        current.settings.mode = mode;
      });
      applyPreferences(store.read());
    },
  }));

  const motion = el('label', 'toggle');
  const motionInput = el('input');
  motionInput.type = 'checkbox';
  motionInput.dataset.testid = 'reduced-motion';
  motionInput.checked = state.settings?.reducedMotion === true;
  motionInput.addEventListener('change', () => {
    change(store, (current) => {
      current.settings.reducedMotion = motionInput.checked;
    });
    applyPreferences(store.read());
  });
  motion.append(motionInput, el('span', '', 'Take out the movement'));
  display.append(motion);
  display.append(el('p', 'action-note', 'Transitions become instant state changes rather than quicker ones. If your device is already set to reduce motion, that is honoured whether this is on or not.'));

  /* ---- Daily target ---- */

  const target = panel(
    'Daily target',
    'How long a session runs',
    'The session is built to this length and stops at 14 minutes whatever you pick. It is a target rather than a requirement, and a day you miss carries no penalty.',
    'due',
  );
  target.append(chipGroup({
    name: 'target',
    options: TARGETS.map((minutes) => ({ value: minutes, label: `${minutes} minutes` })),
    value: state.settings?.dailyTargetMinutes ?? 10,
    onPick: (minutes) => {
      change(store, (current) => {
        current.settings.dailyTargetMinutes = minutes;
      });
    },
  }));

  /* ---- Tiers ---- */

  const tiers = panel(
    'Tiers',
    'What the course draws from',
    'Core is always included. Anything else can be paused, and pausing leaves its lessons and its anchors out of the sessions the course builds. Nothing already done is lost when a tier is paused, and it comes back where it was.',
    'layers',
  );

  for (const tier of content.tiers) {
    const row = el('div', 'toggle-row');
    const label = el('label', 'toggle');
    const input = el('input');
    input.type = 'checkbox';
    input.dataset.testid = `tier-${tier.id}`;
    input.checked = (state.tiers?.[tier.id] ?? 'active') === 'active';
    /* Core is required, so its control is shown as on and disabled rather than
     * hidden. A missing row reads as a bug; a fixed one reads as a rule. */
    input.disabled = tier.id === 'core';
    input.addEventListener('change', () => {
      change(store, (current) => {
        current.tiers[tier.id] = input.checked ? 'active' : 'locked';
      });
    });
    label.append(input, glyph(tierGlyphName(tier.id)), el('span', '', tier.title ?? tier.id));
    row.append(label);
    row.append(el('p', 'action-note', tier.id === 'core' ? 'Required.' : `${tier.units.length} unit${tier.units.length === 1 ? '' : 's'}.`));
    tiers.append(row);
  }

  /* ---- Data ---- */

  const data = panel(
    'Your progress',
    'Backup, transfer, and starting again',
    'Export, import, the restore code and the way to clear this device all sit together on the transfer screen, so an export is always one step from a reset.',
    'archive',
  );
  const goTransfer = button('Go to transfer', { testid: 'settings-transfer', variant: 'button--secondary' });
  goTransfer.addEventListener('click', () => go('transfer'));
  const row = el('div', 'panel__actions');
  row.append(goTransfer);
  data.append(row);

  const back = el('p', 'transfer-back');
  back.append(link('Back to today', toHash('today')));

  mount.replaceChildren(head, display, target, tiers, data, back);
}
