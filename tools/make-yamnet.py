# Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
"""Turns Google's own YAMNet weights into the one file the house listens with.

  python3 tools/make-yamnet.py yamnet.h5 packages/backend/assets/ears/yamnet.onnx
  (needs h5py, numpy and onnx; the house itself needs none of them)

yamnet.h5: https://storage.googleapis.com/audioset/yamnet.h5 (Apache-2.0)
In:  "sound" [n, 15600], 0.975 s windows of 16 kHz mono, -1..1
Out: "scores" [n, 521], one 0..1 score per AudioSet label
The sound-to-picture step is inside the model, so nothing else has to match it.
Weights are stored at half precision: 8 MB instead of 15.
"""
import sys, hashlib
import h5py, numpy as np, onnx
from onnx import helper as h, numpy_helper as nh, TensorProto as T

SRC_SHA = '13c3308955bbfaef262f175ac9c40e47b134573a93984f009220dd7cc12a1744'
raw = open(sys.argv[1], 'rb').read()
assert hashlib.sha256(raw).hexdigest() == SRC_SHA, 'not the weights this was written for'
f = h5py.File(sys.argv[1], 'r')
get = lambda *p: np.array(f['/'.join(p)], dtype=np.float64)

nodes, inits = [], []
def const(name, a, half=True):
    if half:
        inits.append(nh.from_array(a.astype(np.float16), name + '_h'))
        nodes.append(h.make_node('Cast', [name + '_h'], [name], to=T.FLOAT))
    else:
        inits.append(nh.from_array(a, name))
    return name
n = 0
def op(kind, ins, **kw):
    global n; n += 1
    out = f'x{n}'; nodes.append(h.make_node(kind, ins, [out], **kw)); return out

# Sound to log-mel, as YAMNet's params.py has it: 25 ms Hann, 10 ms hop, 512-point
# FFT, 64 mel bands 125-7500 Hz (HTK), log(mel + 0.001).
WIN, HOP, FFT, SR, BANDS = 400, 160, 512, 16000, 64
hann = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(WIN) / WIN)
k = np.arange(FFT // 2 + 1)[:, None] * np.arange(WIN)[None] * 2 * np.pi / FFT
wave = np.concatenate([np.cos(k) * hann, -np.sin(k) * hann])[:, None, :]
mel = lambda hz: 1127.0 * np.log1p(hz / 700.0)
bins = mel(np.linspace(0, SR / 2, FFT // 2 + 1)[1:])
edges = np.linspace(mel(125.0), mel(7500.0), BANDS + 2)
lo, mid, hi = edges[:-2], edges[1:-1], edges[2:]
w = np.maximum(0, np.minimum((bins[:, None] - lo) / (mid - lo), (hi - bins[:, None]) / (hi - mid)))
w = np.vstack([np.zeros((1, BANDS)), w])

x = op('Unsqueeze', ['sound', const('ax1', np.array([1], np.int64), False)])
x = op('Conv', [x, const('wave', wave.astype(np.float32), False)], strides=[HOP])             # [n, 514, 96]
re, im = 'x_re', 'x_im'
nodes.append(h.make_node('Split', [x], [re, im], axis=1, num_outputs=2))
mag = op('Sqrt', [op('Add', [op('Mul', [re, re]), op('Mul', [im, im])])])                      # [n, 257, 96]
x = op('MatMul', [op('Transpose', [mag], perm=[0, 2, 1]), const('mel', w.astype(np.float32), False)])
x = op('Log', [op('Add', [x, const('eps', np.array(0.001, np.float32), False)])])              # [n, 96, 64]
x = op('Unsqueeze', [x, 'ax1'])

def conv(x, name, layer, kind, stride, group=1):
    path = [layer] + ([kind] if kind else [])
    folder = '/'.join(path)
    leaf = 'conv' if kind is None else kind
    base = [layer, leaf] if kind is None else [layer, kind]
    b = base + ['bn'] + base + ['bn']
    kern = get(*base, *base, 'depthwise_kernel:0' if kind == 'depthwise_conv' else 'kernel:0')
    kern = kern.transpose(2, 3, 0, 1) if kind == 'depthwise_conv' else kern.transpose(3, 2, 0, 1)
    beta, mean, var = (get(*b, v + ':0') for v in ('beta', 'moving_mean', 'moving_variance'))
    s = 1 / np.sqrt(var + 1e-4)                      # batch norm folded in
    x = op('Conv', [x, const(name + 'k', kern * s[:, None, None, None]), const(name + 'b', (beta - mean * s).astype(np.float32), False)],
           strides=[stride, stride], auto_pad='SAME_UPPER', group=group)
    return op('Relu', [x])

x = conv(x, 'l1', 'layer1', None, 2)
shape = [(1, 64), (2, 128), (1, 128), (2, 256), (1, 256), (2, 512)] + [(1, 512)] * 5 + [(2, 1024), (1, 1024)]
inside = 32
for i, (stride, out) in enumerate(shape, 2):
    x = conv(x, f'd{i}', f'layer{i}', 'depthwise_conv', stride, inside)
    x = conv(x, f'p{i}', f'layer{i}', 'pointwise_conv', 1)
    inside = out
x = op('Flatten', [op('GlobalAveragePool', [x])])
x = op('Gemm', [x, const('wk', get('logits', 'logits', 'kernel:0')), const('wb', get('logits', 'logits', 'bias:0').astype(np.float32), False)])
nodes.append(h.make_node('Sigmoid', [x], ['scores']))

g = h.make_graph(nodes, 'yamnet', [h.make_tensor_value_info('sound', T.FLOAT, ['n', 15600])],
                 [h.make_tensor_value_info('scores', T.FLOAT, ['n', 521])], inits)
m = h.make_model(g, opset_imports=[h.make_opsetid('', 18)], producer_name='byte-light')
m.ir_version = 9
onnx.checker.check_model(m, full_check=True)
out = m.SerializeToString(deterministic=True)
open(sys.argv[2], 'wb').write(out)
print(len(out), hashlib.sha256(out).hexdigest())
