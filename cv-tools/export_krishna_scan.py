"""Extract the temple from an aligned Brush splat PLY. Keep an editable standard PLY and a compact viewer copy."""

import argparse
import re
from pathlib import Path

import numpy as np


def read(path):
    header, body = Path(path).read_bytes().split(b"end_header\n", 1)
    if b"format binary_little_endian 1.0" not in header or b"element face" in header:
        raise ValueError(
            "Expected a binary little-endian Brush PLY with only a vertex element."
        )
    names = re.findall(r"property float (\w+)", header.decode())
    layout = (
        ["x", "y", "z"]
        + [f"f_dc_{i}" for i in range(3)]
        + [f"f_rest_{i}" for i in range(9)]
        + ["opacity"]
        + [f"scale_{i}" for i in range(3)]
        + [f"rot_{i}" for i in range(4)]
    )
    values = np.frombuffer(body, "<f4").reshape((-1, len(names)))
    if (
        len(values) != int(re.search(rb"element vertex (\d+)", header)[1])
        or not set(layout).issubset(names)
        or "f_rest_9" in names
    ):
        raise ValueError(
            "Expected a complete degree-one splat PLY with float32 fields."
        )
    return np.ascontiguousarray(values[:, [names.index(n) for n in layout]]), layout


def temple(d, refined=True):
    x, y, z = d[:, :3].T
    # Profile measured in the leveled camera coordinate system, with Y vertical.
    r = np.maximum(abs(x), abs(z))
    # A tiered envelope removes pavement, adjacent buildings and most transient
    # points above the ledges. Keep the projecting lion staircase and small signs.
    limit = np.interp(
        y,
        [
            0,
            0.74,
            0.9,
            1.42,
            1.55,
            1.92,
            3.7,
            4.28,
            4.75,
            5.3,
            5.9,
            6.35,
            8.4,
            8.92,
            10.05,
            11.55,
            13.4,
            15.1,
            16.4,
        ],
        [
            5.64,
            5.57,
            4.52,
            4.46,
            3.93,
            3.79,
            3.79,
            3.94,
            3.75,
            3.84,
            4.03,
            3.6,
            3.35,
            2.72,
            2.14,
            1.57,
            1.24,
            0.74,
            0.42,
        ],
    )
    steps = (abs(x) < 1.80) & (z > 3.55) & (z < 6.58) & (y < 2.38)
    # The narrow flagstaff sits just behind the gold ornament.
    staff = (y > 14.7) & (y < 16.14) & (abs(x) < 0.36) & (z > -0.74) & (z < -0.37)
    signs = (
        (y < 1.62)
        & (r < 5.07)
        & (
            ((z > 4.69) & (abs(x + 2.53) < 0.26))
            | ((x > 4.4) & (abs(z) < 1.2))
            | ((z < -4.4) & (abs(x) < 1.2))
        )
    )
    keep = ((r < limit) | steps | signs | (staff & refined)) & (y > -0.06) & (y < 16.55) & (d[:, 15] > -4.6)
    # Preserve the blue-grey stair risers when removing blue clothing near the plinth.
    rgb = 0.5 + 0.28209479 * d[:, 3:6]
    visitor = (y < 2.15) & (z > 3.8) & (rgb[:, 2] - rgb[:, 0] > 0.085)
    if refined:
        visitor &= abs(x) > 1.6
    sky = (y > 5.91) & (rgb.min(1) > 0.72) & (rgb[:, 2] > rgb[:, 0] + 0.018)
    width = np.exp(d[:, 16:19].max(1))
    keep &= (
        (~visitor) & (~sky) & (width < np.where((y >= 0.65) & (y < 2.35), 0.28, 0.39))
    )
    # A few stretched splats cross below the ground. Clip their vertical
    # extent to the support plane while keeping each centre and colour.
    result = d[keep & (y > -0.012) & np.isfinite(d).all(axis=1)]
    at_base = result[:, 1] < 0.86
    foot = result[at_base]
    w, i, j, k = foot[:, 19:23].T
    up = np.stack(
        (2 * (i * j + w * k), 1 - 2 * (i * i + k * k), 2 * (j * k - w * i)), axis=1
    )
    vertical = np.abs(up) * np.exp(foot[:, 16:19])
    max_spread = (foot[:, 1:2] + 0.055) / 2.25
    ratios = max_spread / np.maximum(vertical, 1.0e-6)
    result[at_base, 16:19] += np.log(np.minimum(ratios, 1.0))
    return result


def export(path, target, already_cropped=False):
    data, names = read(path)
    d = data if already_cropped else temple(data)
    if not len(d) or not np.isfinite(d).all():
        raise ValueError("Check the model coordinate system and input values.")
    target = Path(target)
    target.mkdir(parents=True, exist_ok=True)
    print(path, len(data), "=>", len(d))
    # Conventional 3DGS layout, including the unused normal fields for compatibility.
    names = names[:3] + ["nx", "ny", "nz"] + names[3:]
    header = (
        "ply\nformat binary_little_endian 1.0\ncomment Krishna Mandir - Y up, relative scale\nelement vertex "
        + str(len(d))
        + "\n"
        + "".join(f"property float {n}\n" for n in names)
        + "end_header\n"
    )
    with (target / "krishna-mandir.ply").open("wb") as out:
        out.write(header.encode())
        np.hstack([d[:, :3], np.zeros((len(d), 3), "f4"), d[:, 3:]]).astype(
            "<f4"
        ).tofile(out)
    packed = np.zeros((len(d), 32), np.uint8)
    packed[:, :12] = d[:, :3].astype("<f4", order="C").view(np.uint8)
    packed[:, 12:15] = np.rint((0.5 + 0.28209479 * d[:, 3:6]).clip(0, 1) * 255)
    packed[:, 15] = np.rint(255 / (1 + np.exp(-d[:, 15])))
    packed[:, 16:20] = (
        np.rint(d[:, 19:23].clip(-1, 1) * 127).astype(np.int8).view(np.uint8)
    )
    packed[:, 20:23] = np.rint((d[:, 16:19] / np.log(2) + 12) * 16).clip(0, 255)
    sh = d[:, 6:15].reshape(-1, 3, 3).transpose(0, 2, 1).reshape(-1, 9)
    packed[:, 23:] = np.rint(sh.clip(-1, 1) * 127).astype(np.int8).view(np.uint8)
    packed.tofile(target / "krishna-scan.bin")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "source",
        type=Path,
        help="Brush degree-one binary PLY in the leveled temple frame",
    )
    parser.add_argument(
        "output", type=Path, help="New directory for the editable PLY and WebGL asset"
    )
    parser.add_argument(
        "--already-cropped",
        action="store_true",
        help="Preserve all splats in an edited PLY",
    )
    args = parser.parse_args()
    if args.source.resolve() == (args.output / "krishna-mandir.ply").resolve():
        parser.error("Use a separate output directory to keep your source PLY.")
    export(args.source, args.output, args.already_cropped)
