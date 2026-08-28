/* The desktop shell.
 *
 * docs/DESIGN.md section 7. Above 1024px the course is three columns: a module
 * index on the left, the reading column in the middle, and a deck of
 * references on the right. This module owns the state of that grid and
 * nothing else. It paints no rail content; `js/render/rails.js` does that.
 *
 * Three ways to work the rails, all of them the same state underneath:
 *
 *   1. Two icon buttons in the top bar, one per rail.
 *   2. The `[` and `]` keys, ignored while a text field has the caret so that
 *      a bracket typed into a field task note stays in the note.
 *   3. Whatever was saved last time, which is read back before the first paint.
 *
 * The state lives in `settings.railLeft` and `settings.railRight`, so it rides
 * the one versioned key in `js/store.js` with every other preference and needs
 * no storage of its own.
 *
 * The grid itself is CSS. All this writes is a class on the shell, which is
 * what the track list in css/components.css is keyed on, and the transition
 * between the two track lists is the browser's.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/* Everything that differs between the two rails, in one place, so that adding
 * a third would be an entry here rather than a second copy of every function. */
const RAILS = {
  left: {
    setting: 'railLeft',
    className: 'sidebar-left-collapsed',
    key: '[',
    label: 'course modules',
    testid: 'toggle-rail-left',
  },
  right: {
    setting: 'railRight',
    className: 'sidebar-right-collapsed',
    key: ']',
    label: 'references',
    testid: 'toggle-rail-right',
  },
};

const SIDES = Object.keys(RAILS);

/* A panel with a rule down one side. The filled half is the rail, which the
 * stylesheet paints in when the rail is open, so the pair reads at a glance
 * and not only from the label. */
function panelIcon(doc, side) {
  const node = doc.createElementNS(SVG_NS, 'svg');
  node.setAttribute('class', 'rail-toggle__icon');
  node.setAttribute('viewBox', '0 0 18 18');
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('focusable', 'false');

  const frame = doc.createElementNS(SVG_NS, 'rect');
  frame.setAttribute('x', '1.5');
  frame.setAttribute('y', '2.5');
  frame.setAttribute('width', '15');
  frame.setAttribute('height', '13');
  node.append(frame);

  const panel = doc.createElementNS(SVG_NS, 'rect');
  panel.setAttribute('class', 'rail-toggle__panel');
  panel.setAttribute('x', side === 'left' ? '1.5' : '11');
  panel.setAttribute('y', '2.5');
  panel.setAttribute('width', '5.5');
  panel.setAttribute('height', '13');
  node.append(panel);

  return node;
}

/* Whether a key press belongs to whatever the learner is typing into. The
 * field task note on a unit page is a textarea, and a bracket typed there has
 * to land in the note rather than fold a rail away. */
function isTyping(target) {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName ?? '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

/**
 * Take charge of the three column shell.
 *
 * `shell` is the grid element from `index.html`. `store` is the one in
 * `js/store.js`; the rail state is read from it before the first paint and
 * written straight through on every toggle, because a layout choice is a
 * deliberate act rather than a burst worth debouncing.
 *
 * Returns the two hooks the chrome needs: `controls` builds the buttons for
 * the top bar, and `setActive` takes the whole grid out of the layout for the
 * one screen that carries no navigation.
 */
export function createLayout({ shell, store, doc = document } = {}) {
  /* Held here as well as in the store so a toggle can paint before the write
   * is read back, and so a store that failed to load still gives two working
   * buttons rather than a dead top bar. */
  const open = {};
  const buttons = new Map();

  function read() {
    const settings = store?.read?.()?.settings ?? {};
    for (const side of SIDES) {
      open[side] = settings[RAILS[side].setting] !== false;
    }
  }

  function apply() {
    if (!shell) return;
    for (const side of SIDES) {
      shell.classList.toggle(RAILS[side].className, !open[side]);
      const button = buttons.get(side);
      if (!button) continue;
      button.setAttribute('aria-pressed', open[side] ? 'true' : 'false');
      button.setAttribute('aria-expanded', open[side] ? 'true' : 'false');
      button.title = `${open[side] ? 'Hide' : 'Show'} the ${RAILS[side].label}`;
      button.setAttribute('aria-label', button.title);
    }
  }

  function set(side, next) {
    if (!RAILS[side] || open[side] === next) return;
    open[side] = next;
    apply();
    /* Written through the debounce rather than flushed here. A flush is a
     * synchronous localStorage write on the same main thread that is running
     * the collapse, and a rail worked quickly puts one of those in the middle
     * of every animation. The 400ms window in js/store.js collapses a burst
     * into one write, and the pagehide and visibilitychange handlers there
     * mean a tab closed straight after a toggle still keeps the choice. */
    store?.update?.((current) => {
      current.settings[RAILS[side].setting] = next;
    });
  }

  function toggle(side) {
    set(side, !open[side]);
  }

  read();
  apply();

  /* One listener on the document rather than one per rail. It is passive as
   * far as the page is concerned: a press that is not a bare bracket, or that
   * lands while the caret is in a field, falls through untouched. */
  doc.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTyping(event.target)) return;
    /* Nothing to work while the rails are out of the layout, which is the
     * session screen and every width below 1024px. */
    if (shell?.dataset.rails !== 'on') return;

    const side = SIDES.find((name) => RAILS[name].key === event.key);
    if (!side) return;
    event.preventDefault();
    toggle(side);
  });

  return {
    /** The two icon buttons, for the caller to put in the top bar. */
    controls() {
      const row = doc.createElement('div');
      row.className = 'rail-toggles';
      row.dataset.railToggles = '';

      for (const side of SIDES) {
        const spec = RAILS[side];
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = `rail-toggle rail-toggle--${side}`;
        button.dataset.testid = spec.testid;
        button.dataset.railToggle = side;
        button.append(panelIcon(doc, side));
        button.addEventListener('click', () => toggle(side));
        buttons.set(side, button);
        row.append(button);
      }

      apply();
      return row;
    },

    /**
     * Put the grid in or out of the layout.
     * The session carries no navigation, so it carries no rails either, and a
     * shell with no stamp is the single reading column it was before any of
     * this: see the fallback the stamp exists for in css/components.css.
     */
    setActive(active) {
      if (!shell) return;
      shell.dataset.rails = active ? 'on' : 'off';
    },

    /** Whether a rail is open. Used by the tests and by the rail painter. */
    isOpen(side) {
      return open[side] === true;
    },

    toggle,
  };
}
