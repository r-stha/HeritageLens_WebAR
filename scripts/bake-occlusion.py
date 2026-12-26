"""Bake the static glTFs in scene traversal order, one visibility byte per vertex.
Run with uv run --python 3.12 --with numpy --with embreex scripts/bake-occlusion.py
"""
import json
import struct
from pathlib import Path

import numpy as np
from embreex.mesh_construction import TriangleMesh
from embreex.rtcore_scene import EmbreeScene


def geometry(path):
    raw = path.read_bytes()
    length = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + length])
    vertices, normals, faces = [], [], []

    def attribute(index):
        a = doc['accessors'][index]
        view = doc['bufferViews'][a['bufferView']]
        dt = np.dtype({5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2',
                       5125: '<u4', 5126: '<f4'}[a['componentType']])
        width = {'SCALAR': 1, 'VEC3': 3}[a['type']]
        offset = length + 28 + view.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = view.get('byteStride', dt.itemsize * width)
        return np.ndarray((a['count'], width), dt, raw, offset, (stride, dt.itemsize))

    def visit(index, parent):
        node = doc['nodes'][index]
        local = np.reshape(node.get('matrix', np.eye(4)), (4, 4)).T
        if 'matrix' not in node:
            x, y, z, w = node.get('rotation', [0, 0, 0, 1])
            cross = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
            local[:3, :3] += 2 * (w * cross + cross @ cross)
            local[:3, :3] *= node.get('scale', [1, 1, 1])
            local[:3, 3] = node.get('translation', [0, 0, 0])
        world = parent @ local
        linear = world[:3, :3]
        if 'mesh' in node:
            for prim in doc['meshes'][node['mesh']]['primitives']:
                attrs = prim['attributes']
                pos = attribute(attrs['POSITION']) @ linear.T + world[:3, 3]
                normal = attribute(attrs['NORMAL']) @ np.linalg.inv(linear)
                faces.append(attribute(prim['indices']).reshape(-1, 3).astype('i4') +
                             sum(map(len, vertices)))
                vertices.append(pos)
                normals.append(normal)
        for child in node.get('children', []):
            visit(child, world)

    for root in doc['scenes'][doc.get('scene', 0)]['nodes']:
        visit(root, np.eye(4))
    return [np.concatenate(parts) for parts in (vertices, normals, faces)]


def bake(path, samples=96):
    pos, normal, faces = geometry(path)
    span = np.ptp(pos, axis=0).max()
    print(path.name, len(pos), 'vertices', pos.min(0), pos.max(0), flush=True)
    normal /= np.maximum(1e-9, np.linalg.norm(normal, axis=1, keepdims=True))
    pos, normal = pos.astype('f4'), normal.astype('f4')
    scene = EmbreeScene()
    TriangleMesh(scene, pos, faces)
    origin = pos + normal * float(span * 0.0004)
    # Golden-angle, cosine-weighted hemisphere. Fade distant occluders
    # to preserve bounced light in the deeper galleries.
    axis = np.eye(3, dtype='f4')[np.argmin(np.abs(normal), axis=1)]
    tangent = np.cross(normal, axis)
    tangent /= np.maximum(1e-9, np.linalg.norm(tangent, axis=1, keepdims=True))
    bitangent = np.cross(normal, tangent)
    visibility = np.zeros(len(pos))
    for i in range(samples):
        t = (i + 0.5) / samples
        a = i * 2.39996323
        ray = normal * np.sqrt(1 - t) + np.sqrt(t) * (np.cos(a) * tangent + np.sin(a) * bitangent)
        hit = scene.run(origin, ray.astype('f4'), query='DISTANCE')
        visibility += np.minimum(hit / (span * 0.12), 1)
    ao = np.round(255 * visibility / samples).astype('u1')
    path.with_suffix('.ao.bin').write_bytes(ao)
    print('Visibility percentiles', np.percentile(ao, [5, 25, 50, 75, 95]))


if __name__ == '__main__':
    for name in ('krishna-mandir', 'surrounding'):
        bake(Path(__file__).resolve().parents[1] / 'backend/assets/models' / (name + '.glb'))
