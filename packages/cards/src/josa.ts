export type JosaPair = '을/를' | '이/가' | '은/는' | '과/와' | '으로/로';

/** Final-consonant index (0 = none, 8 = ㄹ) of the digit's Korean reading: 영 일 이 삼 사 오 육 칠 팔 구. */
const DIGIT_JONG = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0];

const TRAILING = /[*).\s]+$/;

/** Final-consonant index of the last readable character, or null when it is neither Hangul nor a digit. */
function finalConsonant(word: string): number | null {
  const last = word.replace(TRAILING, '').slice(-1);
  if (last === '') return null;
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28;
  if (code >= 0x30 && code <= 0x39) return DIGIT_JONG[code - 0x30] ?? null;
  return null;
}

/** The particle of `pair` that fits after `word`. Non-Hangul, non-digit endings take the vowel form. */
export function josa(word: string, pair: JosaPair): string {
  const jong = finalConsonant(word);
  const consonant = jong !== null && jong !== 0;
  switch (pair) {
    case '을/를': return consonant ? '을' : '를';
    case '이/가': return consonant ? '이' : '가';
    case '은/는': return consonant ? '은' : '는';
    case '과/와': return consonant ? '과' : '와';
    case '으로/로': return consonant && jong !== 8 ? '으로' : '로';
  }
}
