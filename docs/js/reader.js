// Runs the text-reading model (PaddleOCR PP-OCRv6 small) on this device. Nothing is sent anywhere.
let ort, session, letters;

export async function loadReader(ortModule, modelBytes, letterMap) {
  ort = ortModule;
  letters = Object.entries(letterMap);
  session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'] });
}

export async function read({ data, width, height }) {
  const H = 48, w = Math.ceil(H * width / height), W = Math.max(320, w), x = new Float32Array(3 * H * W);
  const sx = width / w, sy = height / H;
  for (let j = 0; j < H; j++) {
    const v = Math.min(height - 1, Math.max(0, (j + 0.5) * sy - 0.5)), y0 = v | 0, y1 = Math.min(height - 1, y0 + 1), fy = v - y0;
    for (let i = 0; i < w; i++) {
      const u = Math.min(width - 1, Math.max(0, (i + 0.5) * sx - 0.5)), x0 = u | 0, x1 = Math.min(width - 1, x0 + 1), fx = u - x0;
      for (let c = 0; c < 3; c++) { // the model expects blue, green, red
        const k = 2 - c, p = (a, b) => data[(b * width + a) * 4 + k];
        const q = (p(x0, y0) * (1 - fx) + p(x1, y0) * fx) * (1 - fy) + (p(x0, y1) * (1 - fx) + p(x1, y1) * fx) * fy;
        x[(c * H + j) * W + i] = q / 127.5 - 1;
      }
    }
  }
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, W]) });
  const t = out[session.outputNames[0]], [, T, K] = t.dims, d = t.data;
  let text = '', prev = 0;
  for (let i = 0; i < T; i++) { // most likely letter at each step, limited to letters a card can hold
    let best = 0, v = d[i * K];
    for (const [ch, id] of letters) if (d[i * K + id] > v) { v = d[i * K + id]; best = ch; }
    if (best && best !== prev) text += best;
    prev = best;
  }
  t.dispose?.();
  return text;
}
