import { describe, expect, it } from 'vitest'
import { parseMetre } from '@core/aruz'
import { EzafeModel } from '@core/ezafe'
import { Lexicon, Vocalizer } from '@core/vocalize'

const WORDS = ['دوست\tdōst\tnoun\tfriend', 'یار\tyār\tnoun\tbeloved', 'من\tman\tfn\tI', 'را\trā\tfn,only\t', 'دید\tdīd\tvpast\tsaw', 'آمد\tāmad\tvpast\tcame'].join('\n')
// one word in five takes an ezafe; دوست and یار lean strongly towards one, من invites one, را forbids it
const COUNTS = ['b\t\t-1.386', 'w\tدوست\t2.5', 'w\tیار\t2.5', 'n\tمن\t1.5', 'n\tرا\t-6', 'p\tیار من\t6\t0'].join('\n')

const lexicon = new Lexicon()
lexicon.addTsv(WORDS, 'lexicon', 0)
const plain = new Vocalizer(lexicon)
const taught = new Vocalizer(lexicon, new EzafeModel(COUNTS))
const read = (v: Vocalizer, text: string, rhythm?: string): string =>
  v
    .line(text, rhythm ? parseMetre(rhythm) : null)
    .words.map((w) => w.pron)
    .join(' ')

describe('EzafeModel', () => {
  const model = new EzafeModel(COUNTS)

  it('adds up the leaning of the word and of the word after it', () => {
    expect(model.chance('دوست', 'من')).toBeGreaterThan(0.9)
    expect(model.chance('دوست', 'را')).toBeLessThan(0.2)
  })

  it('falls back on the overall share for words it has not seen', () => {
    expect(model.chance('کتاب', 'خوب')).toBeCloseTo(0.2, 1)
  })

  it('lets a pair it has seen outweigh the single words', () => {
    expect(model.chance('یار', 'من')).toBeGreaterThan(model.chance('دوست', 'من'))
  })
})

describe('ezafe without help from the metre', () => {
  it('is left out when nothing is known about the words', () => {
    expect(read(plain, 'دوست من')).toBe('dōst man')
  })

  it('is added where the library usually has one', () => {
    expect(read(taught, 'دوست من')).toBe('dōsti man')
    expect(read(taught, 'دوست را دید')).toBe('dōst rā dīd')
  })

  it('is decided by the counts when the line scans both ways', () => {
    // yār man āmad and yāri man āmad both fill – ⏑ – – –
    const rhythm = 'فاعلاتن فع'
    expect(read(plain, 'یار من آمد', rhythm)).toBe('yār man āmad')
    expect(read(taught, 'یار من آمد', rhythm)).toBe('yāri man āmad')
  })

  it('still yields to a written mark', () => {
    expect(read(taught, 'یارِ من')).toBe('yāri man')
    expect(read(plain, 'یارِ من')).toBe('yāri man')
  })
})

describe('a line that leaves its metre', () => {
  const metre = parseMetre('فاعلاتن فع')
  const flagged = (text: string): boolean[] => taught.line(text, metre).words.map((w) => w.uncertain)

  it('is read by the metre around the fault, and only the fault is flagged', () => {
    // two syllables too many
    const line = taught.line('یار من را دید آمد', metre)
    expect(line.fits).toBe(false)
    const marks = line.words.filter((w) => w.uncertain).length
    expect(marks).toBeGreaterThan(0)
    expect(marks).toBeLessThan(3)
  })

  it('is flagged as a whole when it is nowhere near the metre', () => {
    expect(flagged('یار من را دید آمد یار من را دید')).not.toContain(false)
  })

  it('has nothing flagged when it fits', () => {
    expect(flagged('یار من آمد')).not.toContain(true)
  })
})
