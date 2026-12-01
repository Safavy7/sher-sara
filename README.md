<p align="center"><img src="docs/banner.png" alt="Sher Sara: Persian poems, recited in Dari" width="100%"></p>

# Sher Sara — شعر سرا

Paste a Persian poem and hear it recited in **Dari**. Free, offline, Windows.

One app, two parts:

- **Recite / خواندن** — paste a poem and press بخوان. Click any bait to play from there; the player at the bottom has previous / next, a timeline you can click, speed, voice, and saving to a WAV file. Space plays and pauses, the arrow keys move between baits. Any word can be changed: double-click it, or switch to **اصلاح خوانش** and click it. The word editor offers the other readings in Persian script, the vowel marks letter by letter (and ī/ē, ū/ō on ی and و), and the ezafe; **فقط همین‌جا** uses the reading in this line, **برای همیشه** keeps it for the word everywhere.
- **Train / آموزش** — **کتابخانه و واژه‌ها** (the poems kept on this computer, adding poets from Ganjoor, how words are read, the Dari sound guide), recording, and **ساختن صدا** (training, and a place to hear any voice read a bait).

## Run

On a fresh copy, install the packages:

```bash
npm install
```

Then put a voice in `data/voices/ganji_adabi/`: download `fa_IR-ganji_adabi-medium.onnx` and `fa_IR-ganji_adabi-medium.onnx.json` from [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices/tree/main/fa/fa_IR/ganji_adabi/medium) and rename them `voice.onnx` and `voice.onnx.json`. It is an Iranian voice that stands in until you train your own.

Start the app, with the tools open and the screen reloading as you edit (this is what `Run.bat` does):

```bash
npm run dev
```

In **آموزش → کتابخانه و واژه‌ها**, add the poets you want (Hafez, Saadi, Mawlana, Ferdowsi…). Poems in the library are recognised with their metre and the editors' vowel marks, and the baits to record are chosen from them.

A desktop shortcut can start the built app instead; after changing the code, build again so it starts the new version:

```bash
npm run build
```

## How it reads a poem

1. Cleans the text and looks for it in the local library (poems fetched from Ganjoor with their metre and the editors' vowel marks).
2. Gives every word its possible Dari readings: from the dictionary, or as a stem plus an ending, each with and without an ezafe.
3. Picks the combination that fits the metre (`src/core/aruz.ts`).
4. Where the metre cannot tell whether a word carries an ezafe, the ezafe table decides (see below).
5. Sends sound symbols, not text, to the voice.

### Ezafe the metre cannot see

After an overlong syllable (یار، دست، چشم، روی) a line scans the same with and without an ezafe: یار من and یارِ من weigh alike. About half the ezafes in Hafez are of this kind. `data/ezafe.tsv` says how far each word leans towards an ezafe and how far the word after it invites one. It is learned from the library by `scripts/build-ezafe.ts`, using only the words where the metre does decide; a written mark still wins over it.

### Poems that are not in the library

- **The metre is found from the lines themselves**: the thirty most used metres are tried and the one that most lines fit is taken. If it is wrong, choose the metre by hand in the list beside it.
- **A line that does not fit** is tried again with doubtful words read from their letters (a name such as مولیان looks like مولی + ان to the dictionary). If it still does not fit, it is read by the nearest fit: the metre still places the vowels and ezafes of the rest of the line, and only the words at fault are underlined.
- **No metre at all** (free verse, prose): the words are read one by one and the ezafe table places the ezafes.
- **Another poet**: in **آموزش → کتابخانه و واژه‌ها** type the poet's name and pick a section (or paste a Ganjoor address such as `ganjoor.net/bidel/ghazalbi`). Its poems are then known, with their metre and marks. A section is fetched once; asking again only looks for poems that are new.

## Commands

| Command | What it does |
|---|---|
| `npm test` | tests for the metre engine, the ezafe table and text cleaning |
| `npm run typecheck` | type check |
| `npx tsx scripts/eval.ts hafez-ghazal` | share of library lines that fit their metre, and what is still unknown |
| `npx tsx scripts/eval-unknown.ts` | how well poems are read when pasted bare, with no marks and no metre given; add `50 16 none` to read without any metre, and `off` as a fourth word to leave the ezafe table out |
| `npx tsx scripts/build-ezafe.ts` | learn the ezafe table again, after the library or the dictionary changed |
| `npx tsx scripts/say.ts data/samples/hafez-3.txt data/out/x.wav` | read a text file aloud into a WAV, without the app |
| `npx tsx scripts/fetch-library.ts hafez/ghazal hafez-ghazal` | fetch a Ganjoor section into `data/library` |
| `npx tsx scripts/build-lexicon.ts` | rebuild `data/lexicon_dari.tsv` from `data/sources/wiktionary-fa.jsonl` |
| `npx tsx scripts/unknown.ts` | the most frequent words the dictionary cannot read yet |
| `npx tsx scripts/review.ts` | frequent words whose readings the metre cannot tell apart; the first reading listed is the one used |
| `npx tsx scripts/check-core.ts` | check the hand-written dictionary for typing slips (contractions such as آنک are listed too; that is expected) |
| `npx tsx scripts/prompts.ts rebuild` | choose the baits to record again, after the library or dictionary changed |
| `npx electron scripts/make-icon.cjs` | draw the app icon again into `resources/` |

To measure the ezafe table honestly, build it without the poems it is tested on, measure, then build it in full:

```bash
npx tsx scripts/build-ezafe.ts holdout
```

```bash
npx tsx scripts/eval-unknown.ts
```

```bash
npx tsx scripts/build-ezafe.ts
```

## Improving the readings

`data/lexicon_core.tsv` holds the usual Dari reading of the frequent words of classical poetry. Its entries, and
those entries plus an ending, outrank the large Wiktionary list. So when the metre cannot decide (دلم, گل, مهر),
the usual reading is taken and the rarer one needs a vowel mark in the text or a correction in the app.
Add a word there when `unknown.ts` or `review.ts` shows it matters. A word marked `only` is never taken apart into stem and ending.

## Recording and training a voice

1. In the app: **آموزش → ضبط صدا**. Turn on the microphone and read one whole bait per take; Space records, Enter keeps. Takes go to `data/recordings/clips`.
   The microphone is captured on the audio thread (`src/renderer/public/recorder-worklet.js`). Until 15 October 2026 it was captured on the page's own thread, which dropped pieces of sound whenever the screen was busy, so takes from before then have small breaks. Those takes are kept as they are; training reads copies in `data/training/audio` in which the breaks are smoothed (`mendBreaks` in `src/core/qc.ts`).
2. The baits come from all the works in the library, an equal share from each, ordered so that the first 60 (about 8 minutes) already cover most sound pairs. `npx tsx scripts/prompts.ts` shows the list.
3. A bait's training label joins its two halves with a comma, which stands for the pause between them. A voice trained on at least 20 whole baits is then asked to say each bait in one breath when reciting; a voice trained only on single lines reads line by line.
4. The bottom of **آموزش → ساختن صدا** reads a bait of your choice with any voice, to hear what more recording changed.
5. Training runs in its own Python environment in `trainer/.venv` (PyTorch with GPU support and Piper's training code):

```bash
trainer/.venv/Scripts/python trainer/train.py --csv data/recordings/metadata.csv --audio data/training/audio --base data/training/base/lessac-medium.ckpt --out data/training/run --epochs 200
```

In the app this is one button: **آموزش → ساختن صدا**. It writes the clip list, trains, exports the voice to `data/voices/<name>` and selects it in Recite. Stopping is safe; training again under the same name continues from the last saved pass.

The voice is trained on sound symbols, never on text, so it learns exactly the sounds the app sends when it recites.

To set the training tools up on another PC (about 5 GB):

```bash
uv venv trainer/.venv --python 3.14
uv pip install --python trainer/.venv/Scripts/python.exe --torch-backend auto "piper-tts[train]" onnxscript
```

and put the `en_US lessac medium` checkpoint from `rhasspy/piper-checkpoints` at `data/training/base/lessac-medium.ckpt`.

Piper caches every clip's sound under its row number and text. `train.py` drops a cached sound whenever its clip file is newer, so a take recorded again is really trained on.

To test the chain without recordings: `npx tsx scripts/smoke-dataset.ts`, then `npx tsx scripts/trial-train.ts`.

Three things `trainer/train.py` and `trainer/export.py` do so that Piper trains on Windows as installed from PyPI:

- the alignment search, which Piper ships only as a compiled Linux extension, is supplied in numpy;
- the published checkpoint (older format, saved on Linux) is read in torch's safe mode and reduced to a plain weights file, which Piper's warm-start then copies from;
- the export uses torch's original ONNX exporter.

## Data

| File | What | Source and licence |
|---|---|---|
| `data/lexicon_core.tsv` | hand-written Dari readings: small words, verb stems, frequent poetic words, names | this project |
| `data/lexicon_dari.tsv` | about 10,000 words with Dari readings | Wiktionary via kaikki.org, CC BY-SA 4.0 |
| `data/user_lexicon.tsv` (not in git) | your own corrections; they win over everything | you |
| `data/ezafe.tsv` | how likely an ezafe is after each word | learned from the library by `scripts/build-ezafe.ts` |
| `data/ganjoor/rhythms.json` | catalogue of metres | ganjoor.net |
| `data/ganjoor/poets.json`, `fetched.json` (not in git) | Ganjoor's list of poets (asked for again monthly); which section each library file holds and when it was fetched | ganjoor.net; this app |
| `data/library/*.json` (not in git) | poems with metre and vowel marks | ganjoor.net |
| `data/voices/<name>/` (not in git) | Piper voice: `voice.onnx` + `voice.onnx.json` | `ganji_adabi` from rhasspy/piper-voices, CC0 dataset |
| `resources/icon.*` | the app icon | drawn by `scripts/make-icon.cjs` |

The ready-made voice is Iranian and stands in until a Dari voice is trained from your own recordings.

## Taking a picture of a screen

Used for checking the interface without clicking through it:

```bash
SHERSARA_VIEW=demo SHERSARA_CAPTURE=C:\path\shot.png npx electron .
```

`SHERSARA_VIEW` is `demo` (a poem of the library), `shahname`, `unseen` (a poem that is not in it), `prose` (no metre), or a Train screen: `library`, `record`, `trainVoice`. `SHERSARA_CAPTURE_WAIT` sets how many milliseconds to wait before the picture (default 3500). The window is silent while taking pictures, and with `SHERSARA_MUTE=1`. Run `npm run build` first.

## Licence

Public domain: free for anyone to use, change and share, for any purpose, with no conditions (see `LICENSE`, the Unlicense).

One file keeps the licence of its source: `data/lexicon_dari.tsv` is built from Wiktionary and stays under CC BY-SA 4.0. Voices and poems are not part of this repository; each keeps its own licence (see Data above).
