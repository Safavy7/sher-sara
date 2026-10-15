import { describe, expect, it } from 'vitest'
import { parseMetre } from '@core/aruz'
import { Lexicon, Vocalizer } from '@core/vocalize'

const lexicon = new Lexicon()
// the hand-written list: cost 0
lexicon.addTsv(
  [
    'دل\tdil\tnoun\theart',
    'جو\tjaw\tnoun\tbarley',
    'جوی\tjōy\tnoun,only\tstream',
    'آید\tāyad\tfn\tcomes',
    'همی\thamē\tfn,only\t',
    'افکن\tafkan\tvpres\tthrow',
    'پدر\tpidar\tnoun\tfather',
    'آن\tān\tfn\tthat'
  ].join('\n'),
  'lexicon',
  0
)
// the big list: a little dearer
lexicon.addTsv(['مولی\tmulī\tnoun\t(a rare word)'].join('\n'), 'lexicon', 0.4)
const v = new Vocalizer(lexicon)
const readings = (key: string): string[] => v.analyse(key).map((r) => r.pron)
const said = (text: string, rhythm: string): string =>
  v
    .line(text, parseMetre(rhythm))
    .words.map((w) => w.pron)
    .join(' ')

describe('word forms', () => {
  it('never takes apart a word marked as having one reading', () => {
    // جوی is the stream, not جو + ی
    expect(readings('جوی')).toEqual(['jōy'])
  })

  it('knows the forms where a prefix swallows the ا of the stem', () => {
    expect(readings('بیفکند')).toContain('biyafkanad')
    expect(readings('نیفکند')).toContain('nayafkanad')
    expect(readings('مفکن')).toContain('mafkan')
  })

  it('keeps "my, your, his" whole: پدرت is pidarat, never pidart', () => {
    expect(readings('پدرت')).toEqual(['pidarat'])
  })

  it('splits a word where its half-space is', () => {
    // with the half-space the ending is ای ("a"); without it, ها could be read into the word
    expect(readings('آمده‌ای'.replace('آمده', 'پدره'))).not.toContain('pidarhāy')
    const lexicon2 = new Lexicon()
    lexicon2.addTsv(['آواره\tāwāra\tadj\twandering', 'آوار\tāwār\tnoun\trubble'].join('\n'), 'lexicon', 0)
    const v2 = new Vocalizer(lexicon2)
    expect(v2.options('آواره‌ای', false, false).map((o) => o.pron)).toContain('āwārayē')
    expect(v2.options('آواره‌ای', false, false).map((o) => o.pron)).not.toContain('āwārhāy')
    expect(v2.options('آوارهای', false, false).map((o) => o.pron)).toContain('āwārhāy')
  })

  it('takes no ezafe after a past tense standing alone', () => {
    const lexicon3 = new Lexicon()
    lexicon3.addTsv('افتاد\tuftād\tvpast\tfell', 'lexicon', 0)
    expect(new Vocalizer(lexicon3).options('افتاد', false, false).some((o) => o.ezafe)).toBe(false)
  })
})

describe('a name the dictionary takes for a stem with an ending', () => {
  const rhythm = 'فاعلاتن فاعلن'

  it('is read from its letters when the line fits no other way, and is flagged', () => {
    // مولیان as مولی + ان opens with a short syllable, which this metre cannot; read by its letters it opens long
    expect(readings('مولیان')).toEqual(['muliyān'])
    const line = v.line('مولیان آید همی', parseMetre(rhythm))
    expect(line.fits).toBe(true)
    expect(line.words[0].pron).toMatch(/^mūl/)
    expect(line.words.map((w) => w.uncertain)).toEqual([true, false, false])
  })

  it('leaves a plain stem + ending alone even when the line does not fit', () => {
    const line = v.line('دلم آید همی', parseMetre(rhythm))
    expect(line.fits).toBe(false)
    expect(line.words[0].pron).toBe('dilam')
  })
})
