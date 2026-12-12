import { describe, expect, it } from 'vitest';
import { sortUploads, uploadTime } from '../src/intake/order';

describe('upload order', () => {
  it('reads ChatGPT download times in Korean and English, 12-hour clock included', () => {
    const t = (n: string) => uploadTime(n)!;
    expect(t('ChatGPT Image 2026년 12월 12일 오전 12_05_00.png')).toBeLessThan(t('ChatGPT Image 2026년 12월 12일 오전 01_00_00.png'));
    expect(t('ChatGPT Image 2026년 12월 12일 오후 12_30_00.png')).toBeLessThan(t('ChatGPT Image 2026년 12월 12일 오후 01_10_00.png'));
    expect(t('ChatGPT Image Dec 12, 2026, 03_12_45 PM.png')).toBe(t('ChatGPT Image 2026년 12월 12일 오후 03_12_45.png'));
    expect(uploadTime('board.png')).toBeNull();
  });
  it('puts 오전 before 오후 and noon after the morning hours', () => {
    const t = (n: string) => uploadTime(n)!;
    expect(t('ChatGPT Image 2026년 12월 12일 오전 11_59_59.png')).toBeLessThan(t('ChatGPT Image 2026년 12월 12일 오후 12_00_00.png'));
    expect(t('ChatGPT Image 2026년 12월 12일 오후 11_59_59.png')).toBeLessThan(t('ChatGPT Image 2026년 12월 13일 오전 12_00_00.png'));
  });
  it('sorts uploads by time and puts untimed names last', () => {
    expect(sortUploads(['x.png', 'ChatGPT Image 2026년 12월 12일 오후 01_10_00.png', 'ChatGPT Image 2026년 12월 12일 오후 12_30_00.png']))
      .toEqual(['ChatGPT Image 2026년 12월 12일 오후 12_30_00.png', 'ChatGPT Image 2026년 12월 12일 오후 01_10_00.png', 'x.png']);
  });
  it('keeps untimed names in name order', () => {
    expect(sortUploads(['b.png', 'a.png'])).toEqual(['a.png', 'b.png']);
  });
});
