/* Small text rules the interface applies to content it did not write.
 *
 * Anchors, targets and unit titles are written to head a row, so they start
 * with a capital. Several screens drop them into the middle of a sentence,
 * where "Start from the Ceiling in an American house" reads as a proper noun.
 * The rule for that is here rather than in each of them, because two copies of
 * it would eventually disagree.
 */

/**
 * A label written into the middle of a sentence.
 *
 * An initialism such as RVSM keeps its capitals, since only the first letter
 * is touched and only when the second one is already lower case.
 */
export function midSentence(label) {
  const text = String(label ?? '');
  if (text.length < 2) return text;
  const second = text[1];
  if (second !== second.toLowerCase()) return text;
  return text[0].toLowerCase() + text.slice(1);
}
