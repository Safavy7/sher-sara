import { describe, expect, it } from 'vitest'
import { lexKey, matchKey, normalizeLine, splitPoem, tokenize } from '@core/normalize'
import { fromTyped, invalidSounds, toIpa, toLatin } from '@core/sounds'

describe('normalize', () => {
  it('uses one spelling per letter', () => {
    expect(normalizeLine('كتابي  عربى')).toBe('کتابی عربی')
    expect(normalizeLine('خانۀ ما')).toBe('خانهٔ ما')
    expect(normalizeLine('مـــهـر')).toBe('مهر')
  })

  it('tidies half-spaces', () => {
    expect(normalizeLine('می‌‌کند ‌او')).toBe('می‌کند او')
  })

  it('matches marked library text to plain pasted text', () => {
    const ganjoor = 'اگر آن تُرکِ شیرازی به‌‌ دست‌ آرَد دلِ ما را'
    const pasted = 'اگر آن ترک شیرازی بدست آرد دل ما را'.replace('بدست', 'به دست')
    expect(matchKey(ganjoor)).toBe(matchKey(pasted))
    expect(matchKey('اَلا یا اَیُّهَا السّاقی')).toBe(matchKey('الا يا ايها الساقى'))
  })

  it('makes dictionary keys without marks or half-spaces', () => {
    expect(lexKey('می‌کُنَد')).toBe('میکند')
    expect(lexKey('تأثیر')).toBe('تاثیر')
    expect(lexKey('آن')).toBe('آن')
  })

  it('separates words from punctuation', () => {
    expect(tokenize('صانِع، پروردگار!').map((t) => t.kind)).toEqual(['word', 'punct', 'word', 'punct'])
  })

  it('splits pasted text into rows of hemistichs', () => {
    expect(splitPoem('مصرع یک\tمصرع دو\n\nمصرع سه    مصرع چهار\nتنها')).toEqual([
      ['مصرع یک', 'مصرع دو'],
      ['مصرع سه', 'مصرع چهار'],
      ['تنها']
    ])
    expect(splitPoem('یک / دو')).toEqual([['یک', 'دو']])
  })
})

describe('sounds', () => {
  it('accepts easy typing for the special letters', () => {
    expect(fromTyped("SEr")).toBe('šēr')
    expect(fromTyped("'iSq")).toBe('ʔišq')
    expect(invalidSounds(fromTyped('xudAwand'))).toEqual([])
    expect(invalidSounds('xodā')).toEqual(['o'])
  })

  it('writes friendly Latin and voice symbols', () => {
    expect(toLatin('šēr')).toBe('shēr')
    expect(toLatin('ashāb')).toBe('as·hāb')
    expect(toIpa('jān')).toBe('dʒɑːn')
    expect(toIpa('rōz')).toBe('ɾoːz')
  })
})
