const ARABIC_DIACRITICS_AND_TATWEEL_RE = /[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const ARABIC_WORD_RE = /[\u0621-\u064A]+/g;

/**
 * Normalizes Arabic search text via NFKC, stripping harakat/diacritics and tatweel,
 * and unifying alef, ya/alef-maqsura, ta-marbuta, and hamza seat variants.
 */
export function normalizeArabicSearchText(input: string): string {
  return input
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_AND_TATWEEL_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

/**
 * Normalizes text for FTS5 indexing and appends unprefixed Arabic stem aliases
 * for tokens carrying the definite article prefix (`ال` / `وال` / `بال` / `كال` / `فال`)
 * so queries without `ال` (e.g. `اجاره`, `مرابحه`) match definite forms (`الإجارة`, `المرابحة`).
 */
export function normalizeArabicFtsIndexText(input: string): string {
  const normalized = normalizeArabicSearchText(input);
  const aliases: string[] = [];
  const seen = new Set<string>();

  for (const match of normalized.matchAll(ARABIC_WORD_RE)) {
    const token = match[0];
    if (token.startsWith('ال') && token.length >= 5) {
      const stem = token.slice(2);
      if (!seen.has(stem)) {
        seen.add(stem);
        aliases.push(stem);
      }
    } else if (/^[وبكف]ال/.test(token) && token.length >= 6) {
      const withoutProclitic = token.slice(1);
      const stem = token.slice(3);
      for (const candidate of [withoutProclitic, stem]) {
        if (!seen.has(candidate)) {
          seen.add(candidate);
          aliases.push(candidate);
        }
      }
    }
  }

  return aliases.length > 0 ? `${normalized} ${aliases.join(' ')}` : normalized;
}
