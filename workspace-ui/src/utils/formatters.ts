/**
 * Shared formatting and text-safety utilities for stress-tested UI rendering.
 */

const NAME_SUFFIXES = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'v', 'phd', 'md']);

/**
 * Safely extract up to two uppercase initials from a display name using
 * grapheme clusters (Intl.Segmenter when available), skipping common suffixes
 * and ignoring leading/trailing whitespace or emoji-only leading tokens.
 */
export function getInitials(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '?';

  const words = trimmed
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);

  if (words.length === 0) return '?';

  const letterWords = words.filter((w) => /[\p{L}\p{N}]/u.test(w));
  const pool = letterWords.length > 0 ? letterWords : words;

  const nonSuffixWords =
    pool.length > 1
      ? pool.filter((w, idx) => idx === 0 || !NAME_SUFFIXES.has(w.toLowerCase()))
      : pool;

  const targetWords = nonSuffixWords.length > 0 ? nonSuffixWords : pool;

  const firstGrapheme = (word: string): string => {
    const cleaned = word.replace(/^[^\p{L}\p{N}]+/u, '');
    const source = cleaned || word;
    if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
      const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      for (const seg of segmenter.segment(source)) {
        return seg.segment.toUpperCase();
      }
    }
    const chars = Array.from(source);
    return (chars[0] ?? '?').toUpperCase();
  };

  const first = firstGrapheme(targetWords[0]);
  if (targetWords.length === 1 || /[^\x00-\x7F]/.test(first) && first.length > 1) {
    return first;
  }

  return `${first}${firstGrapheme(targetWords[targetWords.length - 1])}`;
}

/**
 * Locale-aware number formatting with null/NaN protection.
 */
export function formatNumber(
  value: number | null | undefined,
  options?: Intl.NumberFormatOptions
): string {
  if (value === null || value === undefined || Number.isNaN(value) || !Number.isFinite(value)) {
    return '—';
  }
  return new Intl.NumberFormat(undefined, options).format(value);
}

/**
 * Locale-aware singular/plural label helper using Intl.PluralRules.
 */
export function pluralize(
  count: number,
  singular: string,
  plural = `${singular}s`
): string {
  const safeCount = Number.isFinite(count) ? count : 0;
  const rule = new Intl.PluralRules('en-US').select(Math.abs(safeCount));
  const word = rule === 'one' ? singular : plural;
  return `${formatNumber(safeCount)} ${word}`;
}
