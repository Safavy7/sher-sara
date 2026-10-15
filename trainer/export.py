"""Turn a training run into a voice the app can use.

    trainer/.venv/Scripts/python trainer/export.py --run data/training/run --voice data/voices/my-voice

Takes the run's newest checkpoint (or --checkpoint) and writes voice.onnx and voice.onnx.json into the voice folder.
"""

import argparse
import shutil
import sys
from pathlib import Path

from train import _alignment_fallback  # also sets up safe loading of checkpoints


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--run", required=True, help="training run folder")
    p.add_argument("--voice", required=True, help="folder for the finished voice")
    p.add_argument("--checkpoint", help="a specific checkpoint; default is the run's newest last.ckpt")
    args = p.parse_args()

    run = Path(args.run)
    if args.checkpoint:
        checkpoint = Path(args.checkpoint)
    else:
        found = sorted(run.glob("lightning_logs/version_*/checkpoints/last.ckpt"), key=lambda f: f.stat().st_mtime)
        if not found:
            sys.exit(f"no checkpoint in {run}")
        checkpoint = found[-1]
    voice = Path(args.voice)
    voice.mkdir(parents=True, exist_ok=True)

    _alignment_fallback()
    import torch
    from piper.train import export_onnx

    # Piper's export was written for torch's original exporter; the newer default one cannot trace this model
    original = torch.onnx.export
    torch.onnx.export = lambda *a, **k: original(*a, **{"dynamo": False, **k})

    sys.argv = ["export_onnx", "--checkpoint", str(checkpoint), "--output-file", str(voice / "voice.onnx")]
    export_onnx.main()
    shutil.copyfile(run / "voice.onnx.json", voice / "voice.onnx.json")
    print(f"VOICE {voice} from {checkpoint}", flush=True)


if __name__ == "__main__":
    main()
