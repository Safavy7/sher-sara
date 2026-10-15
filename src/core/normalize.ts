/** Text cleaning for Persian script: one spelling for each letter, tidy spaces, tokens, lookup keys. */

export const ZWNJ = '‌'
export const FATHA = 'َ'
export const DAMMA = 'ُ'
export const KASRA = 'ِ'
export const SHADDA = 'ّ'
export const SUKUN = 'ْ'
export const HAMZA_ABOVE = 'ٔ'

/** Vowel marks, tanwin, shadda, sukun and the small alef. */
const HARAKAT = /[ً-ْٰ]/g
const PUNCT = '،؛؟!.:«»()\\[\\]{}"\'“”‘’…\\-–—/*|,;?<>'
const PUNCT_RUN = new RegExp(`[${PUNCT}]+`, 'g')
const PUNCT_ONLY = new RegExp(`^[${PUNCT}]+$`)
const TOKEN = new RegExp(`[${PUNCT}]+|[^\\s${PUNCT}]+`, 'g')

const CHAR_MAP: Record<string, string> = {
  'ي': 'ی', 'ى': 'ی', 'ك': 'ک', 'ہ': 'ه', 'ھ': 'ه', 'ە': 'ه', 'ۀ': 'ه' + HAMZA_ABOVE, 'ۂ': 'ه' + HAMZA_ABOVE,
  '¬': ZWNJ, '‍': '', '​': '', '‎': '', '‏': '', '﻿': '', '­': '', 'ـ': '',
  ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' '
}
const CHAR_MAP_RE = new RegExp(`[${Object.keys(CHAR_MAP).join('')}]`, 'g')

/** One spelling per letter; hidden characters removed. Keeps line breaks, tabs and runs of spaces. */
export function normalizeChars(text: string): string {
  return text.normalize('NFKC').replace(CHAR_MAP_RE, (c) => CHAR_MAP[c])
}

/** A single hemistich: normalized letters, single spaces, no stray half-spaces. */
export function normalizeLine(text: string): string {
  return normalizeChars(text)
    .replace(/\s+/g, ' ')
    .replace(new RegExp(`${ZWNJ}+`, 'g'), ZWNJ)
    .replace(new RegExp(`${ZWNJ}?( )${ZWNJ}?`, 'g'), '$1')
    .replace(new RegExp(`^${ZWNJ}|${ZWNJ}$`, 'g'), '')
    .trim()
}

export const stripHarakat = (text: string): string => text.replace(HARAKAT, '')

/**
 * Dictionary key for a word: no vowel marks, no half-space, hamza carriers folded to their letter.
 * آ is kept apart from ا because it always reads ā.
 */
export function lexKey(word: string): string {
  return stripHarakat(word)
    .replace(/[ٓ-ٕ‌]/g, '')
    .replace(/[أإ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ی')
}

/**
 * Like lexKey, but keeping the half-spaces: they show where the parts of a word join (آواره‌ای is
 * آواره + ای, never آوار + های), so they guide the search for a stem and its ending.
 */
export function partKey(word: string): string {
  return stripHarakat(word)
    .replace(/[ٓ-ٕ]/g, '')
    .replace(/[أإ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ی')
    .replace(new RegExp(`${ZWNJ}+`, 'g'), ZWNJ)
    .replace(new RegExp(`^${ZWNJ}|${ZWNJ}$`, 'g'), '')
}

/** Loose key for finding a pasted line in the library: letters only. */
export function matchKey(text: string): string {
  return lexKey(normalizeLine(text))
    .replace(PUNCT_RUN, '')
    .replace(/\s+/g, '')
    .replace(/آ/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ء/g, '')
}

export interface Token {
  text: string
  kind: 'word' | 'punct'
}

export function tokenize(line: string): Token[] {
  return (line.match(TOKEN) ?? []).map((text) => ({ text, kind: PUNCT_ONLY.test(text) ? 'punct' : 'word' }))
}

/**
 * Split pasted text into rows of hemistichs. A row is one pasted line; two hemistichs on the
 * same line may be separated by a tab, three or more spaces, or a mark such as / | — ***.
 */
export function splitPoem(text: string): string[][] {
  return normalizeChars(text)
    .split(/\r?\n/)
    .map((row) =>
      row
        .split(/\t+| {3,}|\s+(?:\*+|\/|\||—|–|-{2,})\s+/)
        .map(normalizeLine)
        .filter((h) => h !== '')
    )
    .filter((row) => row.length > 0)
}
