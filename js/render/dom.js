/* Small DOM helpers shared by the screens.
 *
 * Two rules from BUILD.md section 10 are easier to hold as a function than as
 * a habit: every measured value renders in the monospace face, and the unit
 * suffix is part of the value rather than prose beside it.
 */

/** An element with an optional class and text. */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * A measured value. `reading` arrives as a number and its symbol, and the
 * symbol is split out so it can take the smaller suffix size.
 * BUILD.md section 10: measured values always render in the monospace face.
 */
export function measured(className, reading) {
  const node = el('p', className);
  const value = el('span', 'value');
  const parts = String(reading).split(' ');
  const symbol = parts.length > 1 ? parts.pop() : '';
  value.append(el('span', 'value__number', parts.join(' ')));
  if (symbol) value.append(el('span', 'unit', symbol));
  node.append(value);
  return node;
}

/**
 * A link to a route. The hash comes from `toHash` at the call site, so a route
 * is never spelled out here; this only puts it on an anchor.
 */
export function link(label, hash, { testid, className = 'link' } = {}) {
  const node = el('a', className, label);
  node.href = hash;
  if (testid) node.dataset.testid = testid;
  return node;
}

/** A button with a testid, ready to be appended to an action row. */
export function button(label, { testid, variant = 'button--primary', type = 'button' } = {}) {
  const node = el('button', `button ${variant}`, label);
  node.type = type;
  if (testid) node.dataset.testid = testid;
  return node;
}
