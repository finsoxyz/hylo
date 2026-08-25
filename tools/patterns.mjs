// Shared vocabulary for the verification tooling.
//
// The rules linter and the Playwright smoke test both need to answer the
// question "does this text contain an imperial unit?", and they must answer it
// the same way. Keep the definitions here and import them; do not copy a regex
// into a second file.
//
// Nothing in this file ships. It is not imported by the site.

import { readFileSync } from 'node:fs';

// CLAUDE.md rule 8, BUILD.md section 10. Em dash and horizontal bar.
// The en dash is deliberately not included: it has legitimate use in numeric
// ranges such as 0.775 to 0.840, which the spec itself writes that way.
export const EM_DASH_RE = /[—―]/g;

// CLAUDE.md rule 9, BUILD.md section 10, "plain words over thematic ones".
// A unit is done, not calibrated. The magnitude selector picks a range, not an
// order. Checked in user-facing strings only, because "order" is unavoidable in
// code: sort order, order of magnitude in a comment.
export const BANNED_VOCAB = ['calibrated', 'order', 'embark'];
export const BANNED_VOCAB_RE = new RegExp(`\\b(?:${BANNED_VOCAB.join('|')})\\b`, 'gi');

// BUILD.md section 3, rules 1 to 4. Imperial tokens are banned outside the
// error-contingent feedback module and the aviation tier. Edit this list to
// change what counts as imperial; the linter and the smoke test both follow it.
export const IMPERIAL_TOKENS = [
  'ft', 'feet', 'foot',
  'inch', 'inches',
  'mile', 'miles', 'mph',
  'lb', 'lbs', 'pound', 'pounds',
  'oz', 'ounce', 'ounces',
  'gallon', 'gallons',
  'Fahrenheit',
];

// Built from source strings of real regex literals so the escapes are written
// once and cannot rot. Word boundaries keep "left", "into", "ozone", "footer"
// and "Math.min." from tripping the rule. Two forms need their own branch: the
// degree sign is not a word character, and "in." only counts with the full stop
// so that the English preposition does not fire on every sentence.
const IMPERIAL_SOURCE = [
  /°\s?F(?![\w-])/.source,
  /\bin\.(?!\w)/.source,
  /\b(?:TOKENS)(?![\w-])/.source.replace('TOKENS', IMPERIAL_TOKENS.join('|')),
].join('|');

export const IMPERIAL_TOKEN_RE = new RegExp(IMPERIAL_SOURCE, 'gi');

/** Every imperial token in a string, deduplicated, in order of appearance. */
export function findImperialTokens(text) {
  const found = [];
  for (const match of String(text).matchAll(IMPERIAL_TOKEN_RE)) {
    if (!found.includes(match[0])) found.push(match[0]);
  }
  return found;
}

/**
 * Read a file as text, tolerating a UTF-16 byte order mark.
 * The placeholder index.html in this repository is UTF-16LE, and decoding it as
 * UTF-8 would hand every scanner a string full of NUL bytes.
 */
export function readTextFile(path) {
  const buf = readFileSync(path);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.toString('utf16le').slice(1);
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf);
    swapped.swap16();
    return swapped.toString('utf16le').slice(1);
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.toString('utf8').slice(1);
  }
  return buf.toString('utf8');
}

/** Map a character offset in `text` to a 1-based line and column. */
export function offsetToLineCol(text, offset) {
  let line = 1;
  let lineStart = 0;
  const limit = Math.min(offset, text.length);
  for (let i = 0; i < limit; i += 1) {
    if (text[i] === '\n') {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, col: offset - lineStart + 1 };
}

/** The single line containing `offset`, trimmed, for use in a report. */
export function lineAt(text, offset) {
  const start = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  let end = text.indexOf('\n', offset);
  if (end === -1) end = text.length;
  return text.slice(start, end).trim();
}
