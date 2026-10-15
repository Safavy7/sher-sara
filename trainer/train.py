"""Train a Dari voice from the recorded clips, starting from an existing Piper checkpoint.

    trainer/.venv/Scripts/python trainer/train.py --csv data/recordings/metadata.csv \
        --audio data/recordings/clips --base data/training/base/lessac-medium.ckpt \
        --out data/training/run --epochs 200

The clips list holds "file.wav|sound symbols"; the symbols are used as they are (no text-to-sound step),
so the voice learns exactly the sounds the app will send it.
"""

import argparse
import sys
import types
from pathlib import Path

import numpy as np
import torch

# The start checkpoint was saved on Linux and mentions Linux path objects. Allow just that type, read as
# this system's own path type, so the file loads in torch's safe (data-only) mode everywhere it is opened.
torch.serialization.add_safe_globals([(type(Path()), "pathlib.PosixPath")])


def _alignment_fallback() -> None:
    """Piper's alignment search is a compiled extension that the Windows package does not ship.
    This is the same search written with numpy: slower, same result."""
    name = "piper.train.vits.monotonic_align.monotonic_align"
    try:
        __import__(name + ".core")
        return
    except ImportError:
        pass

    def one(path, value, t_y, t_x, floor=-1e9):
        v = value[:t_y, :t_x]
        for y in range(1, t_y):
            prev = v[y - 1]
            stay = prev.copy()
            if y < t_x:
                stay[y] = floor
            step = np.empty_like(prev)
            step[0] = floor
            step[1:] = prev[:-1]
            lo, hi = max(0, t_x + y - t_y), min(t_x, y + 1)
            v[y, lo:hi] += np.maximum(step[lo:hi], stay[lo:hi])
        index = t_x - 1
        for y in range(t_y - 1, -1, -1):
            path[y, index] = 1
            if index != 0 and (index == y or v[y - 1, index] < v[y - 1, index - 1]):
                index -= 1

    def maximum_path_c(paths, values, t_ys, t_xs):
        for i in range(paths.shape[0]):
            one(paths[i], values[i], int(t_ys[i]), int(t_xs[i]))

    package = types.ModuleType(name)
    package.__path__ = []
    core = types.ModuleType(name + ".core")
    core.maximum_path_c = maximum_path_c
    package.core = core
    sys.modules[name] = package
    sys.modules[name + ".core"] = core


def _weights_only_copy(base: Path) -> Path:
    """The start checkpoint as a plain file of trained numbers and nothing else.

    The published checkpoint is from an older Piper: it carries settings this version does not accept
    and Linux-only objects. Piper copies every matching layer from the plain file and starts the rest fresh.
    The original is read in torch's safe mode, so nothing inside it is ever executed.
    """
    plain = base.with_suffix(".weights.ckpt")
    if not plain.exists():
        ckpt = torch.load(base, map_location="cpu", weights_only=True)
        torch.save({"state_dict": ckpt["state_dict"]}, plain)
    return plain


def _forget_changed_audio(csv_path: Path, audio_dir: Path, cache_dir: Path) -> None:
    """Piper keeps each clip's sound in a cache named after its row number and text, so a clip recorded
    again (or mended) under the same name would still be read from the old copy. Drop the cached sound of
    every clip whose file changed since it was cached; Piper then reads it afresh."""
    from piper.train.vits.utils import get_cache_id

    if not cache_dir.exists():
        return
    dropped = 0
    with open(csv_path, encoding="utf-8") as rows:
        for row_number, line in enumerate(rows, start=1):
            parts = line.rstrip("\n").split("|")
            if len(parts) < 2:
                continue
            wav = audio_dir / parts[0]
            if not wav.exists():
                wav = audio_dir / f"{parts[0]}.wav"
            if not wav.exists():
                continue
            cache_id = get_cache_id(row_number, parts[-1])
            for suffix in (".audio.pt", ".spec.pt"):
                cached = cache_dir / f"{cache_id}{suffix}"
                if cached.exists() and cached.stat().st_mtime < wav.stat().st_mtime:
                    cached.unlink()
                    dropped += 1
    if dropped:
        print(f"{dropped} cached sound files were out of date and will be read again", flush=True)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--csv", required=True)
    p.add_argument("--audio", required=True)
    p.add_argument("--base", required=True, help="checkpoint to start from")
    p.add_argument("--out", required=True, help="folder for this training run")
    p.add_argument("--epochs", type=int, default=200, help="how many more epochs to train")
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--name", default="shersara")
    args, extra = p.parse_known_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    resume = sorted((out / "lightning_logs").glob("version_*/checkpoints/last.ckpt"), key=lambda f: f.stat().st_mtime)
    if resume:
        # continue this run: Lightning restores the epoch count, so the limit is counted from there
        done = int(torch.load(resume[-1], map_location="cpu", weights_only=True).get("epoch", 0)) + 1
        start = ["--ckpt_path", str(resume[-1])]
    else:
        done = 0
        start = ["--model.warmstart_ckpt", str(_weights_only_copy(Path(args.base)))]
    print(f"{start[0]} {start[1]}; training epochs {done + 1} to {done + args.epochs}", flush=True)

    _forget_changed_audio(Path(args.csv), Path(args.audio), out / "cache")
    _alignment_fallback()
    sys.argv = [
        "piper.train", "fit",
        "--data.voice_name", args.name,
        "--data.csv_path", args.csv,
        "--data.audio_dir", args.audio,
        "--data.phoneme_type", "text",
        "--data.espeak_voice", "fa",
        "--model.sample_rate", "22050",
        "--data.cache_dir", str(out / "cache"),
        "--data.config_path", str(out / "voice.onnx.json"),
        "--data.batch_size", str(args.batch),
        "--trainer.default_root_dir", str(out),
        "--trainer.max_epochs", str(done + args.epochs),
        # the listening-quality score needs a separate model from the internet; training does not need it
        "--model.mos_metric", "none",
        *start,
        *extra,
    ]

    from lightning.pytorch.callbacks import Callback, ModelCheckpoint
    from piper.train.__main__ import VitsLightningCLI
    from piper.train.vits.dataset import VitsDataModule
    from piper.train.vits.lightning import VitsModel

    class Progress(Callback):
        """One plain line per epoch, for the app to show."""

        def on_train_epoch_end(self, trainer, module):
            m = trainer.callback_metrics
            mel = float(m["val_mel"]) if "val_mel" in m else float("nan")
            print(f"EPOCH {trainer.current_epoch + 1}/{trainer.max_epochs} val_mel={mel:.3f}", flush=True)

    # each saved checkpoint is about 850 MB: keep the newest and the single best
    keep = ModelCheckpoint(monitor="val_mel", mode="min", save_top_k=1, save_last=True,
                           filename="epoch={epoch}-val_mel={val_mel:.4f}", auto_insert_metric_name=False)
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True
    VitsLightningCLI(VitsModel, VitsDataModule, trainer_defaults={"max_epochs": -1, "callbacks": [keep, Progress()]})


if __name__ == "__main__":
    main()
