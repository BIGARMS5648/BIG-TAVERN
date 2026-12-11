import { describe, expect, it } from 'vitest';
import { josa } from '../src/josa';

describe('josa', () => {
  it.each([
    ['피해 4', '을/를', '를'], ['피해 3', '을/를', '을'], ['손님', '이/가', '이'], ['기계', '이/가', '가'],
    ['태엽', '으로/로', '으로'], ['톱니 조각', '을/를', '을'], ['칼', '으로/로', '로'], ['코인 1', '으로/로', '로'],
  ])('%s %s → %s', (w, p, out) => expect(josa(w, p as never)).toBe(out));

  it('takes 로 after a ㄹ final and 으로 after other finals or none-ending forms correctly', () => {
    expect(josa('열쇠', '으로/로')).toBe('로');
    expect(josa('술', '으로/로')).toBe('로');
    expect(josa('손', '으로/로')).toBe('으로');
  });

  it.each([
    ['0', '이/가', '이'], ['1', '이/가', '이'], ['2', '이/가', '가'], ['3', '이/가', '이'], ['4', '이/가', '가'],
    ['5', '이/가', '가'], ['6', '이/가', '이'], ['7', '이/가', '이'], ['8', '이/가', '이'], ['9', '이/가', '가'],
  ])('digit %s reads by its Korean name', (w, p, out) => expect(josa(w, p as never)).toBe(out));

  it('covers every pair', () => {
    expect(josa('손', '은/는')).toBe('은');
    expect(josa('나', '은/는')).toBe('는');
    expect(josa('손', '과/와')).toBe('과');
    expect(josa('나', '과/와')).toBe('와');
  });

  it('strips trailing markup and punctuation', () => {
    expect(josa('**막아서기**', '을/를')).toBe('를');
    expect(josa('**방패**', '을/를')).toBe('를');
    expect(josa('**팁 3**', '을/를')).toBe('을');
    expect(josa('(손님).  ', '이/가')).toBe('이');
  });

  it('uses the vowel form for a Latin last letter, other symbols and empty input', () => {
    expect(josa('WiFi', '을/를')).toBe('를');
    expect(josa('Book', '이/가')).toBe('가');
    expect(josa('Book', '으로/로')).toBe('로');
    expect(josa('+', '은/는')).toBe('는');
    expect(josa('', '과/와')).toBe('와');
  });
});
