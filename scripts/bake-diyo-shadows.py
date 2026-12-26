"""Bake point-light depth probes in the tour's metre coordinate system.

uv run --python 3.12 --with numpy --with embreex scripts/bake-diyo-shadows.py
The GLB reader is shared with the existing ambient occlusion baker.
"""
from pathlib import Path
from runpy import run_path
import struct

import numpy as np
from embreex.mesh_construction import TriangleMesh
from embreex.rtcore_scene import EmbreeScene

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / 'backend/assets/models'
# Lamp centres measured after the tour seats them on the GLB. Their order
# doesn't matter. The runtime only uses a tile for a matching xyz and scale.
LAMPS = [
    (-0.820000, 0.594251, 3.850000, 0.580000),
    (0.820000, 0.594251, 3.850000, 0.580000),
    (-1.320000, 0.847872, 2.377583, 1.000000),
    (1.320000, 0.847872, 2.377583, 1.000000),
    (-1.320000, 1.665308, 1.749222, 1.000000),
    (1.320000, 1.665308, 1.749222, 1.000000),
    (-0.530000, 0.313481, 3.736202, 0.490000),
    (0.530000, 0.313481, 3.736202, 0.490000),
    (-2.150000, 0.084781, 3.311633, 1.000000),
    (2.150000, 0.084781, 3.311633, 1.000000),
    (-3.550000, 0.084781, 3.311633, 1.000000),
    (3.550000, 0.084781, 3.311633, 1.000000),
    (3.226720, 0.847872, 2.200000, 1.000000),
    (3.226720, 0.847872, -2.200000, 1.000000),
    (-3.226720, 0.847872, 2.200000, 1.000000),
    (-3.226720, 0.847872, -2.200000, 1.000000),
    (-2.400000, 3.730409, -3.226720, 1.000000),
    (0.000000, 3.730409, -3.226720, 1.000000),
    (2.400000, 3.730409, -3.226720, 1.000000),
    (-1.700000, 0.847872, 2.122842, 1.000000),
    (1.700000, 0.847872, 2.122842, 1.000000),
    (-2.100000, 4.618551, 1.485989, 1.000000),
    (0.000000, 4.183281, 1.485989, 0.720000),
    (2.100000, 4.618543, 1.485989, 1.000000),
    (-0.810000, 2.145353, 2.472000, 0.210000),
    (0.810000, 2.145353, 2.472000, 0.210000),
]
SIZE = 128
COLUMNS = 16


def directions():
    # Inverse octahedral mapping. Each tile covers an entire sphere, with
    # the fold pointing up so the floor and steps have continuous coverage.
    u = (np.arange(SIZE, dtype='f4') + .5) * (2 / SIZE) - 1
    x, z = np.meshgrid(u, u)
    y = 1 - abs(x) - abs(z)
    fold = np.maximum(-y, 0)
    rays = np.stack((x - np.sign(x) * fold, -y, z - np.sign(z) * fold), -1)
    rays /= np.linalg.norm(rays, axis=-1, keepdims=True)
    return rays.reshape(-1, 3)


def bake():
    geometry = run_path(str(ROOT / 'scripts/bake-occlusion.py'))['geometry']
    positions, _, faces = geometry(MODELS / 'krishna-mandir.glb')
    lo, hi = positions.min(0), positions.max(0)
    centre = (lo + hi) / 2
    centre[1] = lo[1]
    positions = (positions - centre) * (12 / max(hi - lo))
    # The tour rotates the model by -90 degrees around its vertical axis.
    vertices = np.ascontiguousarray(positions[:, [2, 1, 0]], dtype='f4')
    vertices[:, 0] *= -1
    scene = EmbreeScene()
    TriangleMesh(scene, vertices, faces.astype('i4'))
    rays = directions()
    rows = (8 * len(LAMPS) + COLUMNS - 1) // COLUMNS
    atlas = np.full((rows, SIZE, COLUMNS, SIZE), 255, dtype='u1')
    for index, (x, y, z, scale) in enumerate(LAMPS):
        for corner in range(8):
            signs = np.array([1 if corner & bit else -1 for bit in (1, 2, 4)])
            offset = signs * [.019, .032, .016] + [0, .15, 0]
            emitter = [x, y, z] + scale * offset
            origin = np.broadcast_to(emitter, rays.shape).astype('f4', order='C')
            dist = scene.run(origin, rays, query='DISTANCE')
            # More precision near the wick. White is an unobstructed ray.
            depth = np.minimum(np.sqrt(dist / 1.69), 1)
            row, col = divmod(index * 8 + corner, COLUMNS)
            atlas[row, :, col, :] = np.rint(255 * depth).reshape(SIZE, SIZE)
    out = MODELS / 'krishna-diyo.bin'
    with out.open('wb') as stream:
        stream.write(struct.pack('<4sIII', b'DYO1', len(LAMPS), SIZE, COLUMNS))
        stream.write(np.asarray(LAMPS, dtype='<f4').tobytes())
        stream.write(atlas.tobytes())
    print(out, atlas.shape, out.stat().st_size, 'bytes')


if __name__ == '__main__':
    bake()
