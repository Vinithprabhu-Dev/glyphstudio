/* Glyph Studio — turn any image into a Nothing-style glyph pattern.
   Pure client side: the image is sampled into a grid and each cell is drawn as an LED. */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

  const DEFAULTS = {
    grid: 16,
    cell: 'square',
    mask: 'circle',
    mode: 'smooth',
    invert: false,
    brightness: 0,
    contrast: 0,
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    gap: 0.16,
    glow: 0.32,
    showGrid: true,
    transparent: false,
    bg: '#000000',
    reveal: 1,
  };

  const state = { ...DEFAULTS, img: null, name: 'glyph' };

  /* ---------------- masks ---------------- */
  const MASKS = {
    circle: (x, y) => Math.hypot(x, y) <= 1,
    squircle: (x, y) => Math.pow(Math.abs(x), 4) + Math.pow(Math.abs(y), 4) <= 1,
    full: () => true,
  };

  /* ---------------- dither matrices ---------------- */
  const BAYER8 = [
    0, 32, 8, 40, 2, 34, 10, 42,
    48, 16, 56, 24, 50, 18, 58, 26,
    12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22,
    3, 35, 11, 43, 1, 33, 9, 41,
    51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37,
    63, 31, 55, 23, 61, 29, 53, 21,
  ].map((v) => v / 64 + 1 / 128);


  /* ---------------- auto settings from the image ---------------- */
  const fitCanvas = document.createElement('canvas');
  const fctx = fitCanvas.getContext('2d', { willReadFrequently: true });

  function analyzeImage(img) {
    const N = 64;
    fitCanvas.width = N;
    fitCanvas.height = N;
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.fillStyle = '#000';
    fctx.fillRect(0, 0, N, N);
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const cover = Math.max(N / iw, N / ih);
    const w = iw * cover;
    const h = ih * cover;
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';
    try { fctx.drawImage(img, (N - w) / 2, (N - h) / 2, w, h); } catch (e) { /* ignore */ }

    const d = fctx.getImageData(0, 0, N, N).data;
    const lum = new Float32Array(N * N);
    let sum = 0;
    for (let i = 0; i < N * N; i++) {
      const v = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
      lum[i] = v;
      sum += v;
    }
    const sorted = Array.prototype.slice.call(lum).sort((a, b) => a - b);
    const pct = (p) => sorted[Math.round(p * (sorted.length - 1))];
    let detail = 0;
    for (let y = 0; y < N - 1; y++) {
      for (let x = 0; x < N - 1; x++) {
        const i = y * N + x;
        detail += Math.abs(lum[i + 1] - lum[i]) + Math.abs(lum[i + N] - lum[i]);
      }
    }
    detail /= (N - 1) * (N - 1) * 2;

    // where the subject sits, measured against the border colour
    const border = [];
    for (let i = 0; i < N; i++) {
      border.push(lum[i], lum[(N - 1) * N + i], lum[i * N], lum[i * N + N - 1]);
    }
    border.sort((a, b) => a - b);
    const bg = border[Math.floor(border.length / 2)];
    let minX = N, minY = N, maxX = -1, maxY = -1;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (Math.abs(lum[y * N + x] - bg) > 0.14) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    let box = null;
    if (maxX > minX && maxY > minY) {
      box = {
        w: (maxX - minX + 1) / N,
        h: (maxY - minY + 1) / N,
        cx: (minX + maxX + 1) / (2 * N),
        cy: (minY + maxY + 1) / (2 * N),
      };
    }
    return { mean: sum / (N * N), p05: pct(0.05), p95: pct(0.95), detail, box };
  }

  function autoSettings(img) {
    const a = analyzeImage(img);
    // stretch the image's own 5th-95th percentile range across the LED range
    const range = Math.max(0.18, a.p95 - a.p05);
    const contrast = clamp((1 / range - 1) / 2, -0.5, 1);
    const cMul = 1 + contrast * 2;
    const brightness = clamp(-0.5 + cMul * (0.5 - a.p05), -0.5, 0.5);
    const grid = clamp(Math.round((14 + a.detail * 90) / 2) * 2, 12, 32);
    const gap = clamp(0.22 - grid * 0.0035, 0.1, 0.2);
    const glow = clamp(0.42 - grid * 0.006, 0.18, 0.36);
    // crop in to the subject only when it sits well inside the frame
    let zoom = 1;
    let offsetX = 0;
    let offsetY = 0;
    const box = a.box;
    if (box && Math.max(box.w, box.h) < 0.45 && box.w * box.h > 0.04) {
      zoom = clamp(0.8 / Math.max(box.w, box.h), 1, 1.8);
      offsetX = clamp(zoom * (0.5 - box.cx), -1, 1);
      offsetY = clamp(zoom * (0.5 - box.cy), -1, 1);
    }
    return { grid, brightness, contrast, zoom, offsetX, offsetY, gap, glow };
  }

  function syncSliders() {
    $('#grid').value = state.grid;
    $('#gridVal').textContent = String(state.grid);
    $('#brightness').value = Math.round(state.brightness * 100);
    $('#brightVal').textContent = String(Math.round(state.brightness * 100));
    $('#contrast').value = Math.round(state.contrast * 100);
    $('#contrastVal').textContent = String(Math.round(state.contrast * 100));
    $('#zoom').value = Math.round(state.zoom * 100);
    $('#zoomVal').textContent = state.zoom.toFixed(1) + '\u00d7';
    $('#gap').value = Math.round(state.gap * 100);
    $('#gapVal').textContent = Math.round(state.gap * 100) + '%';
    $('#glow').value = Math.round(state.glow * 100);
    $('#glowVal').textContent = Math.round(state.glow * 100) + '%';
  }

  function applyAuto(img) {
    if (!img) return;
    Object.assign(state, autoSettings(img));
    syncSliders();
  }

  /* ---------------- sampling ---------------- */
  const scratch = document.createElement('canvas');
  const sctx = scratch.getContext('2d', { willReadFrequently: true });

  function matrixFor(img, o) {
    const N = o.grid;
    const out = new Float32Array(N * N);
    if (!img) return out;

    scratch.width = N;
    scratch.height = N;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, N, N);

    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const cover = Math.max(N / iw, N / ih) * o.zoom;
    const w = iw * cover;
    const h = ih * cover;
    const dx = (N - w) / 2 + o.offsetX * N;
    const dy = (N - h) / 2 + o.offsetY * N;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    try { sctx.drawImage(img, dx, dy, w, h); } catch (e) { /* ignore */ }

    const data = sctx.getImageData(0, 0, N, N).data;
    const mask = MASKS[o.mask] || MASKS.circle;
    const cMul = 1 + o.contrast * 2;

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const nx = ((x + 0.5) / N) * 2 - 1;
        const ny = ((y + 0.5) / N) * 2 - 1;
        if (!mask(nx, ny)) { out[i] = -1; continue; }
        const p = i * 4;
        let v = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
        v = (v - 0.5) * cMul + 0.5 + o.brightness;
        if (o.invert) v = 1 - v;
        out[i] = clamp(v);
      }
    }

    if (o.mode === 'dots') {
      for (let i = 0; i < out.length; i++) if (out[i] >= 0) out[i] = out[i] > 0.5 ? 1 : 0;
    } else if (o.mode === 'bayer') {
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x;
        if (out[i] < 0) continue;
        out[i] = out[i] > BAYER8[(y % 8) * 8 + (x % 8)] ? 1 : 0;
      }
    } else if (o.mode === 'floyd') {
      const buf = Float32Array.from(out);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x;
        if (buf[i] < 0) continue;
        const old = buf[i];
        const nv = old > 0.5 ? 1 : 0;
        buf[i] = nv;
        const err = old - nv;
        const put = (xx, yy, f) => {
          if (xx < 0 || xx >= N || yy < 0 || yy >= N) return;
          const j = yy * N + xx;
          if (buf[j] < 0) return;
          buf[j] = clamp(buf[j] + err * f);
        };
        put(x + 1, y, 7 / 16);
        put(x - 1, y + 1, 3 / 16);
        put(x, y + 1, 5 / 16);
        put(x + 1, y + 1, 1 / 16);
      }
      for (let i = 0; i < out.length; i++) out[i] = buf[i];
    }
    return out;
  }

  /* ---------------- drawing ---------------- */
  function ledPath(ctx, cx, cy, half, rad) {
    ctx.beginPath();
    if (rad >= half - 0.01) {
      ctx.arc(cx, cy, Math.max(0.1, half), 0, Math.PI * 2);
    } else if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(cx - half, cy - half, half * 2, half * 2, rad);
    } else {
      ctx.rect(cx - half, cy - half, half * 2, half * 2);
    }
    ctx.closePath();
  }

  const layer = document.createElement('canvas');
  const lctx = layer.getContext('2d');

  function drawGlyph(canvas, size, mat, o) {
    const N = o.grid;
    const ctx = canvas.getContext('2d');
    if (canvas.width !== size) canvas.width = size;
    if (canvas.height !== size) canvas.height = size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    if (!o.transparent) {
      ctx.fillStyle = o.bg;
      ctx.fillRect(0, 0, size, size);
    }

    if (layer.width !== size) layer.width = size;
    if (layer.height !== size) layer.height = size;
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, size, size);

    const cell = size / N;
    const inset = (cell * o.gap) / 2;
    const half = Math.max(0.5, cell / 2 - inset);
    const rad = o.cell === 'round' ? half : Math.max(0, cell * 0.14 - inset * 0.5);
    const reveal = o.reveal == null ? 1 : o.reveal;

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const v = mat[y * N + x];
        if (v < 0) continue;
        const cx = x * cell + cell / 2;
        const cy = y * cell + cell / 2;
        if (v <= 0.012) {
          if (o.showGrid) {
            lctx.fillStyle = 'rgba(255,255,255,0.055)';
            ledPath(lctx, cx, cy, half, rad);
            lctx.fill();
          }
          continue;
        }
        lctx.fillStyle = 'rgba(255,255,255,' + clamp(v * reveal).toFixed(3) + ')';
        ledPath(lctx, cx, cy, half, rad);
        lctx.fill();
      }
    }

    if (o.glow > 0.01 && typeof ctx.filter === 'string') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.filter = 'blur(' + Math.max(1, cell * 1.2 * o.glow).toFixed(2) + 'px)';
      ctx.globalAlpha = clamp(0.95 * o.glow);
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
    }
    ctx.drawImage(layer, 0, 0);
  }

  /* ---------------- render loop ---------------- */
  const view = $('#view');
  let pending = false;

  function render() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      const mat = matrixFor(state.img, state);
      const rect = view.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const px = Math.max(200, Math.round(Math.min(rect.width || 480, 640) * dpr));
      drawGlyph(view, px, mat, state);
      $('#resOut').textContent = state.grid + ' × ' + state.grid;
      $('#ledOut').textContent = (state.grid * state.grid) + ' LEDs';
    });
  }

  let anim = null;
  function animateIn() {
    cancelAnimationFrame(anim);
    const t0 = performance.now();
    state.reveal = 0;
    const step = (t) => {
      const p = clamp((t - t0) / 420);
      state.reveal = p * p * (3 - 2 * p);
      render();
      if (p < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  /* ---------------- samples ---------------- */
  const svg = (inner) =>
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">' +
        '<rect width="120" height="120" fill="#000"/>' +
        '<g transform="translate(60 60) scale(0.78) translate(-60 -60)">' + inner + '</g>' +
      '</svg>'
    );

  const SAMPLES = [
    {
      id: 'heart',
      label: 'Heart',
      src: svg('<path d="M60 104C26 80 14 60 14 46 14 30 26 18 40 18c8 0 16 5 20 13 4-8 12-13 20-13 14 0 26 12 26 28 0 14-12 34-46 58z" fill="#fff"/>'),
    },
    {
      id: 'smiley',
      label: 'Smiley',
      src: svg('<circle cx="60" cy="60" r="48" fill="#fff"/><circle cx="44" cy="50" r="7" fill="#000"/><circle cx="76" cy="50" r="7" fill="#000"/><path d="M38 74c6 12 40 12 46 0" stroke="#000" stroke-width="8" fill="none" stroke-linecap="round"/>'),
    },
    {
      id: 'bolt',
      label: 'Bolt',
      src: svg('<path d="M68 8 34 66h22l-6 46 40-62H64z" fill="#fff"/>'),
    },
    {
      id: 'sphere',
      label: 'Sphere',
      src: svg('<defs><radialGradient id="g" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#9a9a9a"/><stop offset="1" stop-color="#050505"/></radialGradient></defs><circle cx="60" cy="60" r="52" fill="url(#g)"/>'),
    },
  ];

  const images = new Map();
  function getImage(src) {
    if (images.has(src)) return Promise.resolve(images.get(src));
    return new Promise((res, rej) => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => { images.set(src, im); res(im); };
      im.onerror = rej;
      im.src = src;
    });
  }

  function setImage(img, name) {
    const row = $('#samples');
    if (row) [...row.children].forEach((x) => x.classList.remove('is-on'));
    state.img = img;
    state.name = (name || 'glyph').replace(/\.[^.]+$/, '').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase().slice(0, 40) || 'glyph';
    state.offsetX = 0;
    state.offsetY = 0;
    applyAuto(img);
    animateIn();
  }

  /* ---------------- controls ---------------- */
  function bindRange(id, outId, key, fmt, transform) {
    const el = $('#' + id);
    const out = $('#' + outId);
    const apply = () => {
      const raw = Number(el.value);
      state[key] = transform ? transform(raw) : raw;
      out.textContent = fmt(raw);
      render();
    };
    el.addEventListener('input', apply);
    apply();
  }

  function bindSeg(id, key) {
    const root = $('#' + id);
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-value]');
      if (!b) return;
      state[key] = b.dataset.value;
      [...root.querySelectorAll('button')].forEach((x) => x.classList.toggle('is-on', x === b));
      render();
    });
  }

  bindRange('grid', 'gridVal', 'grid', (v) => String(v));
  bindRange('brightness', 'brightVal', 'brightness', (v) => String(v), (v) => v / 100);
  bindRange('contrast', 'contrastVal', 'contrast', (v) => String(v), (v) => v / 100);
  bindRange('zoom', 'zoomVal', 'zoom', (v) => (v / 100).toFixed(1) + '×', (v) => v / 100);
  bindRange('gap', 'gapVal', 'gap', (v) => v + '%', (v) => v / 100);
  bindRange('glow', 'glowVal', 'glow', (v) => v + '%', (v) => v / 100);
  bindSeg('mask', 'mask');
  bindSeg('cell', 'cell');
  bindSeg('mode', 'mode');

  $('#autoReset').addEventListener('click', () => {
    applyAuto(state.img);
    render();
  });

  $('#invert').addEventListener('change', (e) => { state.invert = e.target.checked; render(); });
  $('#showGrid').addEventListener('change', (e) => { state.showGrid = e.target.checked; render(); });
  $('#transparent').addEventListener('change', (e) => { state.transparent = e.target.checked; render(); });

  $('#reset').addEventListener('click', () => {
    Object.assign(state, DEFAULTS);
    state.offsetX = 0;
    state.offsetY = 0;
    applyAuto(state.img);
    $('#invert').checked = false;
    $('#showGrid').checked = true;
    $('#transparent').checked = false;
    [['mask', 'circle'], ['cell', 'square'], ['mode', 'smooth']].forEach(([id, val]) => {
      [...$('#' + id).querySelectorAll('button')].forEach((b) => b.classList.toggle('is-on', b.dataset.value === val));
    });
    animateIn();
  });

  /* ---------------- file loading ---------------- */
  const fileInput = $('#file');
  function loadFile(file) {
    if (!file || !/^image\//.test(file.type)) return;
    const reader = new FileReader();
    reader.onload = () => {
      const im = new Image();
      im.onload = () => setImage(im, file.name || 'image');
      im.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  $('#pick').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) loadFile(e.target.files[0]);
    fileInput.value = '';
  });

  const overlay = $('#dropOverlay');
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; overlay.hidden = false; });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) overlay.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    overlay.hidden = true;
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) loadFile(f);
  });
  window.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const it of items) {
      if (it.type && it.type.indexOf('image') === 0) {
        loadFile(it.getAsFile());
        break;
      }
    }
  });

  /* ---------------- pan ---------------- */
  let drag = null;
  view.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, ox: state.offsetX, oy: state.offsetY, w: view.clientWidth || 1 };
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', (e) => {
    if (!drag) return;
    state.offsetX = clamp(drag.ox + (e.clientX - drag.x) / drag.w, -1.5, 1.5);
    state.offsetY = clamp(drag.oy + (e.clientY - drag.y) / drag.w, -1.5, 1.5);
    render();
  });
  const endDrag = () => { drag = null; };
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);

  /* ---------------- export ---------------- */
  $('#dl').addEventListener('click', () => {
    const size = Number($('#size').value) || 2048;
    const mat = matrixFor(state.img, state);
    const c = document.createElement('canvas');
    drawGlyph(c, size, mat, { ...state, reveal: 1 });
    c.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'glyph-' + state.name + '-' + state.grid + 'x' + state.grid + '-' + size + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 8000);
    }, 'image/png');
  });

  /* ---------------- samples row ---------------- */
  const samplesEl = $('#samples');
  SAMPLES.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = s.label;
    b.dataset.src = s.src;
    if (i === 0) b.classList.add('is-on');
    b.innerHTML = '<img alt="' + s.label + '" src="' + s.src + '" />';
    b.addEventListener('click', async () => {
      setImage(await getImage(s.src), s.id);
      [...samplesEl.children].forEach((x) => x.classList.toggle('is-on', x === b));
    });
    samplesEl.appendChild(b);
  });

  /* ---------------- examples ---------------- */
  const EXAMPLE_SET = [
    { src: SAMPLES[0].src, cap: 'Heart · 16 · circle', o: { grid: 16, mask: 'circle', cell: 'square', mode: 'smooth' } },
    { src: SAMPLES[1].src, cap: 'Smiley · 24 · squircle', o: { grid: 24, mask: 'squircle', cell: 'round', mode: 'smooth' } },
    { src: SAMPLES[2].src, cap: 'Bolt · 16 · bayer', o: { grid: 16, mask: 'circle', cell: 'square', mode: 'bayer' } },
    { src: SAMPLES[3].src, cap: 'Sphere · 24 · squircle', o: { grid: 24, mask: 'squircle', cell: 'square', mode: 'smooth' } },
    { src: SAMPLES[0].src, cap: 'Heart · 20 · floyd', o: { grid: 20, mask: 'full', cell: 'square', mode: 'floyd' } },
    { src: SAMPLES[1].src, cap: 'Smiley · 8 · dots', o: { grid: 8, mask: 'circle', cell: 'round', mode: 'dots' } },
  ];

  const gridEl = $('#exampleGrid');
  EXAMPLE_SET.forEach(async (ex) => {
    const img = await getImage(ex.src);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.innerHTML =
      '<div class="pair"><img alt="" src="' + ex.src + '" /><canvas width="220" height="220"></canvas></div>' +
      '<div class="cap">' + ex.cap + '</div>';
    const o = { ...DEFAULTS, ...ex.o };
    drawGlyph(card.querySelector('canvas'), 220, matrixFor(img, o), o);
    card.addEventListener('click', () => {
      Object.assign(state, DEFAULTS, ex.o);
      syncSliders();
      [['mask', state.mask], ['cell', state.cell], ['mode', state.mode]].forEach(([id, val]) => {
        [...$('#' + id).querySelectorAll('button')].forEach((b) => b.classList.toggle('is-on', b.dataset.value === val));
      });
      setImage(img, 'glyph');
      document.querySelector('.studio').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    gridEl.appendChild(card);
  });

  /* ---------------- resize ---------------- */
  let rT = null;
  window.addEventListener('resize', () => {
    clearTimeout(rT);
    rT = setTimeout(render, 120);
  });

  /* ---------------- boot ---------------- */
  (async () => {
    const img = await getImage(SAMPLES[0].src);
    state.img = img;
    state.name = 'heart';
    applyAuto(img);
    animateIn();
  })();
})();
