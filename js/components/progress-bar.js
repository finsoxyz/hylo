/* Progress marks.
 *
 * BUILD.md section 10 is blunt about these: ordinary and unclever, a plain bar
 * or a simple count, nothing that needs a legend. If a progress element
 * requires explanation, it is wrong. So there are two here and no more.
 *
 * Neither is a measurement axis. The axis that ran from a centimetre to twelve
 * kilometres on every screen was cut in section 10 and is not to come back in
 * a smaller form: a bar of a fraction and a line of recent scores carry no
 * scale, no ticks and no anchors.
 */

import { el } from '../render/dom.js';

/**
 * A plain bar. `fraction` is 0 to 1 and `label` is what a screen reader hears
 * in place of it, written as a sentence rather than a percentage.
 */
export function progressBar(fraction, label) {
  const value = Math.max(0, Math.min(1, Number(fraction) || 0));
  const bar = el('div', 'progress');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', label);
  const fill = el('div', 'progress__fill');
  fill.style.setProperty('--fraction', `${(value * 100).toFixed(1)}%`);
  bar.append(fill);
  return bar;
}

/**
 * The last few drill scores as a line.
 *
 * The scores are log ratio errors, where smaller is better, so the line is
 * drawn inverted: a point high on the line is an accurate answer. The vertical
 * span is fixed at the `close` boundary rather than scaled to the data, which
 * means two units can be compared by eye and a good run does not redraw itself
 * to look like a bad one.
 */
export function sparkline(scores = [], { ceiling = 0.4 } = {}) {
  const points = scores.filter((score) => typeof score === 'number' && Number.isFinite(score));
  if (points.length < 2) return null;

  const width = 100;
  const height = 24;
  const step = width / (points.length - 1);
  const path = points
    .map((score, index) => {
      const clamped = Math.max(0, Math.min(ceiling, score));
      const y = (clamped / ceiling) * height;
      return `${index === 0 ? 'M' : 'L'}${(index * step).toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'sparkline');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `The last ${points.length} drills, most recent at the right. Higher on the line is a closer answer.`);

  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  line.setAttribute('d', path);
  line.setAttribute('fill', 'none');
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(line);
  return svg;
}
