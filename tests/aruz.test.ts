import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseMetre, scan, type Candidate, type Metre } from '@core/aruz'

const metre = (rhythm: string): Metre => {
  const m = parseMetre(rhythm)
  if (!m) throw new Error(`cannot parse ${rhythm}`)
  return m
}
/** one fixed pronunciation per word */
const line = (text: string): Candidate[][] => text.split(' ').map((pron) => [{ pron }])
const fills = (text: string, m: Metre): string | null => scan(line(text), m)?.syllables.map((s) => s.fills).join('') ?? null

const SHAHNAMEH = metre('فعولن فعولن فعولن فعل (متقارب مثمن محذوف یا وزن شاهنامه)')
const MASNAVI = metre('فاعلاتن فاعلاتن فاعلن (رمل مسدس محذوف یا وزن مثنوی)')
const HAZAJ = metre('مفاعیلن مفاعیلن مفاعیلن مفاعیلن (هزج مثمن سالم)')
const RAJAZ = metre('مستفعلن مستفعلن مستفعلن مستفعلن (رجز مثمن سالم)')
const RAMAL_MAKHBUN = metre('فعلاتن فعلاتن فعلاتن فعلن (رمل مثمن مخبون محذوف)')
const MUJTASS = metre('مفاعلن فعلاتن مفاعلن فعلن (مجتث مثمن مخبون محذوف)')
const RUBAI = metre('مفعول مفاعیل مفاعیل فعل (وزن رباعی)')
const MUNSARIH = metre('مفتعلن فاعلن مفتعلن فاعلن (منسرح مطوی مکشوف)')

describe('parseMetre', () => {
  it('turns feet into a short/long pattern', () => {
    expect(SHAHNAMEH.patterns[0]).toBe('SLLSLLSLLSL')
    expect(HAZAJ.patterns[0]).toBe('SLLL'.repeat(4))
    expect(metre('فعلن فع لن').patterns[0]).toBe('SSLLL')
  })

  it('marks the middle pause of two-part metres only', () => {
    expect(MUNSARIH.caesura).toBe(7)
    expect(HAZAJ.caesura).toBeUndefined()
  })

  it('offers the second reading of the rubai metre', () => {
    expect(RUBAI.patterns).toHaveLength(2)
  })

  it('understands almost every verse in the Ganjoor catalogue', () => {
    const all: { rhythm: string; verseCount: number }[] = JSON.parse(readFileSync('data/ganjoor/rhythms.json', 'utf8'))
    const total = all.reduce((n, r) => n + r.verseCount, 0)
    const parsed = all.filter((r) => parseMetre(r.rhythm)).reduce((n, r) => n + r.verseCount, 0)
    expect(parsed / total).toBeGreaterThan(0.995)
  })
})

describe('scan', () => {
  it('fits known lines to their metres', () => {
    // به نام خداوند جان و خرد / کزین برتر اندیشه برنگذرد
    expect(fills('ba nāmi xudāwandi jān u xirad', SHAHNAMEH)).toBe(SHAHNAMEH.patterns[0])
    expect(fills('kazīn bartar andēša bar nagzarad', SHAHNAMEH)).toBe(SHAHNAMEH.patterns[0])
    // بشنو این نی چون شکایت می‌کند / از جدایی‌ها حکایت می‌کند
    expect(fills('bišnaw īn nay čūn šikāyat mēkunad', MASNAVI)).toBe(MASNAVI.patterns[0])
    expect(fills('az judāyīhā hikāyat mēkunad', MASNAVI)).toBe(MASNAVI.patterns[0])
    // که عشق آسان نمود اول ولی افتاد مشکل‌ها
    expect(fills('ki ʔišq āsān namūd awwal walē uftād muškilhā', HAZAJ)).toBe(HAZAJ.patterns[0])
    // اگر آن ترک شیرازی به دست آرد دل ما را
    expect(fills('agar ān turki šērāzī ba dast ārad dili mā rā', HAZAJ)).toBe(HAZAJ.patterns[0])
    // ای رستخیز ناگهان وی رحمت بی‌منتها
    expect(fills('ay rastaxēzi nāgahān way rahmati bēmuntahā', RAJAZ)).toBe(RAJAZ.patterns[0])
    // صلاح کار کجا و من خراب کجا
    expect(fills('salāhi kār kujā u mani xarāb kujā', MUJTASS)).toBe(MUJTASS.patterns[0])
    // این قافلهٔ عمر عجب می‌گذرد
    expect(fills('īn qāfilayi ʔumr ʔajab mēguzarad', RUBAI)).toBe(RUBAI.patterns[0])
  })

  it('lets فعلاتن open with a long syllable', () => {
    // دوش دیدم که ملایک در میخانه زدند
    const r = scan(line('dōš dīdam ki malāyik dari mayxāna zadand'), RAMAL_MAKHBUN)
    expect(r?.syllables[0]).toMatchObject({ text: 'dōš', kind: 'X', fills: 'LS', licence: 'first' })
  })

  it('reports the licences it used', () => {
    const r = scan(line('ba nāmi xudāwandi jān u xirad'), SHAHNAMEH)!
    const held = r.syllables.filter((s) => s.licence === 'lengthen').map((s) => s.text)
    expect(held).toEqual(['mi', 'nu'])
    expect(r.syllables.map((s) => s.text).join('-')).toBe('ba-nā-mi-xu-dā-wan-di-jā-nu-xi-rad')
  })

  it('treats ن after a long vowel as weightless', () => {
    expect(fills('jān', metre('فع'))).toBe('L')
    expect(fills('bāng zad', metre('فاعلن'))).toBe('LSL')
  })

  it('rejects a line with a missing ezafe or the wrong metre', () => {
    expect(scan(line('ba nām xudāwand jān u xirad'), SHAHNAMEH)).toBeNull()
    expect(scan(line('ba nāmi xudāwandi jān u xirad'), MASNAVI)).toBeNull()
  })

  it('chooses between candidate readings by metre', () => {
    const words = [['ba'], ['nām', 'nāmi'], ['xudāwandi'], ['jān'], ['u', 'wa'], ['xard', 'xurd', 'xirad']]
    const r = scan(words.map((w) => w.map((pron) => ({ pron }))), SHAHNAMEH)!
    expect(r.choice.map((c, i) => words[i][c])).toEqual(['ba', 'nāmi', 'xudāwandi', 'jān', 'u', 'xirad'])
  })

  it('cannot tell an ezafe after an overlong syllable by metre, so the likelier reading wins', () => {
    // خداوند جان and خداوندِ جان weigh the same; only the cost of each reading separates them
    const words = (plain: number, ezafe: number): Candidate[][] => [
      [{ pron: 'ba' }], [{ pron: 'nāmi' }],
      [{ pron: 'xudāwand', cost: plain }, { pron: 'xudāwandi', cost: ezafe }],
      [{ pron: 'jān' }], [{ pron: 'u' }], [{ pron: 'xirad' }]
    ]
    expect(scan(words(1, 0), SHAHNAMEH)!.choice[2]).toBe(1)
    expect(scan(words(0, 1), SHAHNAMEH)!.choice[2]).toBe(0)
  })

  it('lets the n of خواندند count, as the old poets do', () => {
    // همی خواندند آفرین را به مهر: xān-dand is read – ⏑ – here
    const r = scan(line('hamē xāndand āfarīn rā ba mihr'), SHAHNAMEH)!
    expect(r.syllables.map((s) => s.fills).join('')).toBe(SHAHNAMEH.patterns[0])
    expect(r.syllables.find((s) => s.licence === 'nun')?.text).toBe('xān')
    // but at the end of a word the n stays weightless: جان is one long syllable
    expect(scan(line('ba nāmi xudāwandi jān u xirad'), SHAHNAMEH)!.syllables.some((s) => s.licence === 'nun')).toBe(false)
  })

  it('reads a line that leaves the metre by the nearest fit, and counts the places', () => {
    // one syllable too many
    expect(scan(line('ba nāmi xudāwandi jānān u xirad'), SHAHNAMEH)).toBeNull()
    expect(scan(line('ba nāmi xudāwandi jānān u xirad'), SHAHNAMEH, true)!.misses).toBe(1)
    expect(scan(line('ba nāmi xudāwandi jān u xirad'), SHAHNAMEH, true)!.misses).toBe(0)
  })
})
