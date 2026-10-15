/**
 * How likely is an ezafe after a word? Often the metre cannot tell: after an overlong syllable
 * (یار، دست، چشم) a line scans the same with and without one. This table, learned from the library
 * by scripts/build-ezafe.ts, says how far each word leans towards an ezafe, how far the word that
 * follows invites one, and what was counted for pairs seen often.
 */

/** What follows a word: a verb form, a small word that never takes an ezafe, another word, or nothing. */
export type NextKind = 'verb' | 'small' | 'word' | 'end'

export class EzafeModel {
  /** leanings, on the log-odds scale: of the word, of the word after it, and of their last two letters */
  private word = new Map<string, number>()
  private next = new Map<string, number>()
  private ending = new Map<string, number>()
  private nextEnding = new Map<string, number>()
  /** by what the next word is: a verb form, a small word, any other word */
  private nextKind = new Map<string, number>()
  private pair = new Map<string, [ezafe: number, plain: number]>()
  private base = -1.8

  /** Rows: table, key, then a leaning (b base, w word, n next word, e / f endings, k kind of next word) or two counts (p pair). */
  constructor(tsv: string) {
    const leanings: Record<string, Map<string, number>> = { w: this.word, n: this.next, e: this.ending, f: this.nextEnding, k: this.nextKind }
    for (const line of tsv.split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue
      const [table, key, a, b] = line.split('\t')
      if (table === 'b') this.base = Number(a)
      else if (table === 'p') this.pair.set(key, [Number(a), Number(b)])
      else leanings[table]?.set(key, Number(a))
    }
  }

  get size(): number {
    return this.word.size
  }

  /** Chance that `word` carries an ezafe when `next` follows it. Both are dictionary keys; `kind` is what `next` is. */
  chance(word: string, next: string, kind: NextKind = 'word'): number {
    const lean =
      this.base +
      (this.word.get(word) ?? 0) +
      (this.next.get(next) ?? 0) +
      (this.ending.get(word.slice(-2)) ?? 0) +
      (this.nextEnding.get(next.slice(-2)) ?? 0) +
      (this.nextKind.get(kind) ?? 0)
    const general = 1 / (1 + Math.exp(-lean))
    // what was counted for this very pair outweighs the general leanings as the count grows
    const [ezafe, plain] = this.pair.get(`${word} ${next}`) ?? [0, 0]
    return (ezafe + 2 * general) / (ezafe + plain + 2)
  }
}
