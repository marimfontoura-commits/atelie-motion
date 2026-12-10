'use strict';

/* =========================================================================
   Ateliê Motion v2 — camadas com etapas (entrada, principal, saída)
   ========================================================================= */

const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';
const XML = 'http://www.w3.org/XML/1998/namespace';
const SVG_ELEMENTS = new Set((
  'svg g defs symbol use path rect circle ellipse line polyline polygon image title desc ' +
  'text tspan textPath linearGradient radialGradient stop pattern clipPath mask marker filter ' +
  'feBlend feColorMatrix feComponentTransfer feFuncR feFuncG feFuncB feFuncA feComposite ' +
  'feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood ' +
  'feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting ' +
  'feSpotLight feTile feTurbulence'
).split(' '));
const LOCAL_REF = /^#[a-zA-Z0-9_.:-]+$/;
const RASTER_DATA = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const FPS = 30;
const STORE_KEY = 'project';
const STAGES = ['in', 'loop', 'out'];
const MIN_STAGE = .1;

/* ---------- utilitários ---------- */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r2 = v => Math.round(v * 100) / 100;
const fmt = (v, d = 4) => {
  const n = Number(v.toFixed(d));
  return Object.is(n, -0) ? 0 : n;
};
const uid = () => Math.random().toString(36).slice(2, 10);
const num = (v, d = 2) => Number(v).toFixed(d).replace('.', ',');
const secs = v => num(v) + ' s';
const isTyping = el => el && (el.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !['checkbox', 'range', 'button'].includes(el.type));
const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'style') Object.assign(node.style, value);
    else if (key.startsWith('on')) node[key] = value;
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter(c => c != null && c !== false));
  return node;
};
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* indisponível */ } }
};

/* ---------- curvas ---------- */
const BACK = 1.70158;
const EASE = {
  smooth: {label: 'Suave', in: u => 1 - (1 - u) ** 3, out: u => u ** 3},
  linear: {label: 'Linear', in: u => u, out: u => u},
  strong: {label: 'Forte', in: u => 1 - (1 - u) ** 5, out: u => u ** 5},
  back: {label: 'Elástico', in: u => 1 + (BACK + 1) * (u - 1) ** 3 + BACK * (u - 1) ** 2, out: u => (BACK + 1) * u ** 3 - BACK * u ** 2}
};
const elasticOut = u => u <= 0 ? 0 : u >= 1 ? 1 : 2 ** (-10 * u) * Math.sin((u * 10 - .75) * (2 * Math.PI / 3)) + 1;
function bounceOut(u) {
  const n = 7.5625, d = 2.75;
  if (u < 1 / d) return n * u * u;
  if (u < 2 / d) return n * (u -= 1.5 / d) * u + .75;
  if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + .9375;
  return n * (u -= 2.625 / d) * u + .984375;
}

const DIRS = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]};
const ROTS = {cw: 1, ccw: -1};
const KINDS = {
  in: {label: 'Entrada', of: 'da entrada', duration: .6},
  loop: {label: 'Principal', of: 'do principal', duration: 1.6},
  out: {label: 'Saída', of: 'da saída', duration: .5}
};
const sin = Math.sin, PI = Math.PI;

/* ch: propriedades que o efeito controla. Dois efeitos da mesma etapa
   que mexem na mesma propriedade não combinam. */
const EFFECTS = {
  fadeIn: {kind: 'in', label: 'Aparecer', ch: ['o'], apply: (p, a) => { p.opacity *= clamp(1 - a, 0, 1); }},
  zoomIn: {kind: 'in', label: 'Ampliar', ch: ['s'], intensity: true, apply: (p, a, k) => { p.scale *= Math.max(0, 1 - .8 * k * a); }},
  slideIn: {kind: 'in', label: 'Deslizar', ch: ['p'], intensity: true, dir: 'up', apply: (p, a, k, c) => { const [dx, dy] = DIRS[c.direction] || DIRS.up; p.x -= dx * 200 * k * a; p.y -= dy * 200 * k * a; }},
  spinIn: {kind: 'in', label: 'Girar', ch: ['r'], intensity: true, rot: 'cw', apply: (p, a, k, c) => { p.angle -= (ROTS[c.rotation] || 1) * 180 * k * a; }},
  popIn: {kind: 'in', label: 'Pop', ch: ['s'], intensity: true, raw: true, apply: (p, u, k) => { p.scale *= Math.max(0, 1 + (elasticOut(u) - 1) * k); }},
  dropIn: {kind: 'in', label: 'Cair quicando', ch: ['p'], intensity: true, raw: true, apply: (p, u, k) => { p.y -= 240 * k * (1 - bounceOut(u)); }},

  float: {kind: 'loop', label: 'Flutuar', ch: ['y'], intensity: true, apply: (p, u, k) => { p.y -= 30 * k * sin(u * PI) ** 2; }},
  jump: {kind: 'loop', label: 'Pular', ch: ['y'], intensity: true, apply: (p, u, k) => { p.y -= 60 * k * sin(u * PI); }},
  sway: {kind: 'loop', label: 'Vaivém', ch: ['x'], intensity: true, apply: (p, u, k) => { p.x += 36 * k * sin(u * PI * 2); }},
  pulse: {kind: 'loop', label: 'Pulsar', ch: ['s'], intensity: true, apply: (p, u, k) => { p.scale *= 1 + .14 * k * sin(u * PI) ** 2; }},
  heartbeat: {kind: 'loop', label: 'Batimento', ch: ['s'], intensity: true, apply: (p, u, k) => { p.scale *= 1 + .16 * k * (Math.exp(-(((u - .2) / .07) ** 2)) + .7 * Math.exp(-(((u - .42) / .07) ** 2))); }},
  rock: {kind: 'loop', label: 'Balançar', ch: ['r'], intensity: true, apply: (p, u, k) => { p.angle += 10 * k * sin(u * PI * 2); }},
  wiggle: {kind: 'loop', label: 'Tremer', ch: ['r'], intensity: true, apply: (p, u, k) => { p.angle += 7 * k * sin(u * PI * 8) * sin(u * PI); }},
  spin: {kind: 'loop', label: 'Girar', ch: ['r'], rot: 'cw', apply: (p, u, k, c) => { p.angle += (ROTS[c.rotation] || 1) * 360 * u; }},
  shimmer: {kind: 'loop', label: 'Piscar', ch: ['o'], intensity: true, apply: (p, u, k) => { p.opacity *= clamp(1 - .5 * k * sin(u * PI) ** 2, 0, 1); }},

  fadeOut: {kind: 'out', label: 'Sumir', ch: ['o'], apply: (p, a) => { p.opacity *= clamp(1 - a, 0, 1); }},
  zoomOut: {kind: 'out', label: 'Encolher', ch: ['s'], intensity: true, apply: (p, a, k) => { p.scale *= Math.max(0, 1 - .8 * k * a); }},
  slideOut: {kind: 'out', label: 'Deslizar', ch: ['p'], intensity: true, dir: 'up', apply: (p, a, k, c) => { const [dx, dy] = DIRS[c.direction] || DIRS.up; p.x += dx * 200 * k * a; p.y += dy * 200 * k * a; }},
  spinOut: {kind: 'out', label: 'Girar', ch: ['r'], intensity: true, rot: 'cw', apply: (p, a, k, c) => { p.angle += (ROTS[c.rotation] || 1) * 180 * k * a; }},
  popOut: {kind: 'out', label: 'Pop', ch: ['s'], intensity: true, raw: true, apply: (p, u, k) => { p.scale *= Math.max(0, 1 - k * EASE.back.out(u)); }},
  fallOut: {kind: 'out', label: 'Cair', ch: ['p', 'o'], intensity: true, raw: true, apply: (p, u, k) => { p.y += 260 * k * u * u; p.opacity *= 1 - u ** 3; }}
};

const CANVAS_PRESETS = [
  [1080, 1080, 'Quadrado'], [1080, 1350, 'Retrato 4:5'], [1080, 1920, 'Story'],
  [1920, 1080, 'Full HD'], [1280, 720, 'HD'], [512, 512, 'Ícone']
];

/* ---------- estado ---------- */
const freshStages = () => ({
  in: {duration: KINDS.in.duration, easing: 'smooth', effects: []},
  loop: {duration: KINDS.loop.duration, repeat: 1, effects: []},
  out: {duration: KINDS.out.duration, easing: 'smooth', effects: []}
});
const freshState = () => ({
  name: 'Sem título',
  canvas: {width: 1080, height: 1080, background: null, auto: true},
  duration: 3,
  durationLocked: false,
  loop: true,
  layers: []
});
let state = freshState();
const assets = new Map();
const sel = {layer: null, stage: null};
const ui = {pps: 160, zoom: 'fit', ratio: 1, t: 0, playing: false, last: 0, raf: 0, inspectorKey: '', syncers: [], guides: []};
const history = {undo: [], redo: []};
let pending = null;

const getLayer = id => state.layers.find(l => l.id === id);
const selectedLayer = () => getLayer(sel.layer);
const stageSpan = (layer, kind) => kind === 'loop' ? layer.stages.loop.duration * layer.stages.loop.repeat : layer.stages[kind].duration;
const stageStart = (layer, kind) => layer.start + (kind === 'in' ? 0 : kind === 'loop' ? stageSpan(layer, 'in') : stageSpan(layer, 'in') + stageSpan(layer, 'loop'));
const layerEnd = layer => layer.start + STAGES.reduce((sum, k) => sum + stageSpan(layer, k), 0);
const contentEnd = () => state.layers.reduce((m, l) => Math.max(m, layerEnd(l)), 0);
const compDuration = () => Math.max(.1, state.duration, contentEnd());

/* ---------- histórico ---------- */
const snapshot = () => JSON.stringify(state);
function commit(before) {
  if (before == null || before === snapshot()) return false;
  history.undo.push(before);
  if (history.undo.length > 150) history.undo.shift();
  history.redo.length = 0;
  changed();
  return true;
}
function mutate(fn, {rebuild = true} = {}) {
  const before = snapshot();
  fn();
  fitDuration();
  commit(before);
  if (rebuild) renderAll();
}
function live(fn) {
  if (pending === null) pending = snapshot();
  fn();
  fitDuration();
  renderLight();
}
function settle() {
  if (pending === null) return;
  const before = pending;
  pending = null;
  commit(before);
  renderLight();
}
function restore(json, selection = null) {
  state = JSON.parse(json);
  if (selection && getLayer(selection.layer)) Object.assign(sel, selection);
  if (!getLayer(sel.layer)) { sel.layer = null; sel.stage = null; }
  ui.t = Math.min(ui.t, compDuration());
  ui.inspectorKey = '';
  changed();
  renderAll();
}
function undo() {
  settle();
  const prev = history.undo.pop();
  if (!prev) return;
  history.redo.push({json: snapshot(), sel: {...sel}});
  restore(prev);
}
function redo() {
  const next = history.redo.pop();
  if (!next) return;
  history.undo.push(snapshot());
  restore(next.json, next.sel);
}
function changed() {
  $('undo').disabled = !history.undo.length;
  $('redo').disabled = !history.redo.length;
  scheduleSave();
}
function fitDuration() {
  // A duração total acompanha a camada mais longa, a menos que a pessoa tenha pedido mais tempo.
  const end = contentEnd();
  if (!state.durationLocked) state.duration = end > 0 ? r2(end) : 3;
  else if (end > state.duration) state.duration = r2(end);
}

/* ---------- avaliação da animação ---------- */
const basePose = () => ({x: 0, y: 0, scale: 1, angle: 0, opacity: 1});

function layerClips(layer) {
  const clips = [];
  for (const kind of STAGES) {
    const stage = layer.stages[kind];
    const start = stageStart(layer, kind);
    for (const fx of stage.effects) {
      clips.push({...fx, kind, start, duration: stage.duration, repeat: kind === 'loop' ? stage.repeat : 1, easing: stage.easing});
    }
  }
  return clips;
}

function applyClip(p, clip, u) {
  const fx = EFFECTS[clip.effect];
  const k = (clip.intensity ?? 100) / 100;
  if (fx.raw || fx.kind === 'loop') return fx.apply(p, u, k, clip);
  const e = (EASE[clip.easing] || EASE.smooth)[fx.kind](u);
  fx.apply(p, fx.kind === 'in' ? 1 - e : e, k, clip);
}

function effectPose(layer, t) {
  const p = basePose();
  for (const c of layerClips(layer)) {
    const fx = EFFECTS[c.effect];
    if (!fx || c.duration <= 0) continue;
    const local = t - c.start;
    const total = c.duration * c.repeat;
    let u;
    if (local >= 0 && local < total) {
      const cycle = Math.min(c.repeat - 1, Math.floor(local / c.duration));
      u = clamp((local - cycle * c.duration) / c.duration, 0, 1);
    } else if (fx.kind === 'loop') continue;
    else if (local < 0) {
      if (fx.kind === 'out') continue;
      u = 0; // antes da entrada: estado inicial
    } else {
      if (fx.kind === 'in') continue;
      u = 1; // depois da saída: estado final
    }
    applyClip(p, c, u);
  }
  return p;
}

function layerPose(layer, t) {
  const p = effectPose(layer, t);
  // Antes do bloco começar a camada ainda não entrou em cena, como o ponto de entrada de uma camada em editores de vídeo.
  const present = t >= layer.start - 1e-9;
  return {x: layer.x + p.x, y: layer.y + p.y, scale: layer.scale * p.scale, angle: layer.rotation + p.angle, opacity: present ? layer.opacity * p.opacity : 0};
}

/* ---------- etapas e conflitos ---------- */
function conflictWith(layer, kind, key) {
  const channels = EFFECTS[key].ch;
  return layer.stages[kind].effects.find(f => f.effect !== key && EFFECTS[f.effect].ch.some(c => channels.includes(c)));
}

function toggleEffect(layer, kind, key) {
  const stage = layer.stages[kind];
  const active = stage.effects.find(f => f.effect === key);
  if (!active && conflictWith(layer, kind, key)) return;
  mutate(() => {
    if (active) stage.effects = stage.effects.filter(f => f !== active);
    else stage.effects.push({effect: key, intensity: 100, direction: EFFECTS[key].dir || null, rotation: EFFECTS[key].rot || null});
  });
  previewStage(layer, kind);
}

/* Toca a etapa na hora, como resposta a um clique. É uma ação pedida pela pessoa,
   então não depende da preferência de reduzir animações do sistema. */
function previewStage(layer, kind) {
  ui.t = stageStart(layer, kind);
  ui.last = performance.now();
  if (!ui.playing) play();
  else renderFrame();
}

/* ---------- importação ---------- */
function svgLength(value) {
  if (!value) return null;
  const m = /^\s*([\d.]+(?:e[-+]?\d+)?)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(value);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const unit = {px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96}[(m[2] || 'px').toLowerCase()];
  return n > 0 ? n * unit : null;
}

function vectorSource(root, viewBox) {
  // SVGs com conteúdo ativo, links externos ou folhas de estilo ficam no modo imagem.
  const nodes = [root, ...root.querySelectorAll('*')];
  for (const node of nodes) {
    if (node.namespaceURI !== NS || !SVG_ELEMENTS.has(node.localName)) return null;
    for (const attr of node.attributes) {
      const {namespaceURI, localName, value} = attr;
      if (namespaceURI === 'http://www.w3.org/2000/xmlns/') continue;
      if (namespaceURI === XML && (localName === 'space' || localName === 'lang')) continue;
      if (localName === 'href' && (!namespaceURI || namespaceURI === XLINK)) {
        if (!LOCAL_REF.test(value) && !(node.localName === 'image' && RASTER_DATA.test(value))) return null;
        continue;
      }
      if (namespaceURI || /^on/i.test(localName) || /[\\]|\/\*/.test(value)) return null;
      const remaining = value.replace(/url\(\s*(['"]?)(#[a-zA-Z0-9_.:-]+)\1\s*\)/gi, '');
      if (/url\s*\(/i.test(remaining)) return null;
      if (localName === 'style' && /[{}@]|(?:image-set|image|src)\s*\(/i.test(remaining)) return null;
    }
  }
  const copy = root.cloneNode(true);
  const ids = new Map([...copy.querySelectorAll('[id]')].map(node => [node.id, node]));
  for (const use of copy.querySelectorAll('use')) {
    const ref = use.getAttribute('href') ?? use.getAttributeNS(XLINK, 'href');
    const target = ref && ids.get(ref.slice(1));
    const isSimplePath = target?.localName === 'path' && target.attributes.length === 2 && target.hasAttribute('d');
    const hasOffset = ['x', 'y', 'width', 'height'].some(name => use.hasAttribute(name));
    if (!isSimplePath || hasOffset) continue;
    const path = use.ownerDocument.createElementNS(NS, 'path');
    for (const attr of use.attributes) {
      if (attr.localName !== 'href') path.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    }
    path.setAttribute('d', target.getAttribute('d'));
    use.replaceWith(path);
  }
  const group = copy.ownerDocument.createElementNS(NS, 'g');
  const viewportAttributes = new Set(['x', 'y', 'width', 'height', 'viewBox', 'preserveAspectRatio', 'version', 'overflow']);
  for (const attr of copy.attributes) {
    if (attr.namespaceURI !== 'http://www.w3.org/2000/xmlns/' && !viewportAttributes.has(attr.name)) {
      group.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    }
  }
  const walker = copy.ownerDocument.createTreeWalker(copy, NodeFilter.SHOW_PROCESSING_INSTRUCTION);
  const remove = [];
  while (walker.nextNode()) remove.push(walker.currentNode);
  remove.forEach(node => node.remove());
  group.append(...copy.childNodes);
  return {markup: new XMLSerializer().serializeToString(group), viewBox, par: root.getAttribute('preserveAspectRatio') || 'xMidYMid meet'};
}

/* SVGs do Illustrator e afins usam <style> com classes. Copia cada regra para o atributo style
   dos elementos (a ordem das regras é respeitada; o style que já existia vence), para o SVG
   continuar vetorial na exportação em vez de virar imagem. */
function inlineStyles(root) {
  const blocks = [...root.querySelectorAll('style')];
  if (!blocks.length) return root;
  const copy = root.cloneNode(true);
  const sheet = new CSSStyleSheet();
  try { sheet.replaceSync([...copy.querySelectorAll('style')].map(n => n.textContent).join('\n')); } catch { return root; }
  const extra = new Map();
  for (const rule of sheet.cssRules) {
    if (!(rule instanceof CSSStyleRule)) return root; // @font-face, @media… ficam no modo imagem
    let nodes;
    try { nodes = copy.querySelectorAll(rule.selectorText); } catch { return root; }
    for (const node of nodes) extra.set(node, (extra.get(node) || '') + rule.style.cssText);
  }
  for (const [node, css] of extra) node.setAttribute('style', css + (node.getAttribute('style') || ''));
  copy.querySelectorAll('style').forEach(n => n.remove());
  return copy;
}

/* ---------- imagens bitmap ---------- */
function sniffRaster(bytes) {
  const ascii = (a, b) => String.fromCharCode(...bytes.subarray(a, b));
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, 2) === 'BM') return 'image/bmp';
  if (ascii(4, 8) === 'ftyp' && /avi[fs]/.test(ascii(8, 12))) return 'image/avif';
  return null;
}

// Orientação EXIF de fotos de celular (1 = normal).
function jpegOrientation(bytes) {
  let i = 2;
  while (i + 10 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xda) break;
    if (marker === 0xe1 && String.fromCharCode(...bytes.subarray(i + 4, i + 8)) === 'Exif') {
      const t = i + 10;
      const le = bytes[t] === 0x49;
      const u16 = o => le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1];
      const u32 = o => (le ? bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24) : (bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
      const ifd = t + u32(t + 4);
      for (let k = 0, n = u16(ifd); k < n; k++) {
        const entry = ifd + 2 + k * 12;
        if (entry + 10 > bytes.length) break;
        if (u16(entry) === 0x0112) return u16(entry + 8) || 1;
      }
      return 1;
    }
    i += 2 + length;
  }
  return 1;
}

function dataUrlHead(src, max = 1 << 17) {
  const m = /^data:[^,]*;base64,/.exec(src);
  if (!m) return null;
  const b64 = src.slice(m[0].length, m[0].length + Math.ceil(max / 3) * 4).replace(/[^A-Za-z0-9+/]/g, '');
  const binary = atob(b64.slice(0, Math.floor(b64.length / 4) * 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function bakeRaster(src, type) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = el('canvas', {width: img.naturalWidth, height: img.naturalHeight});
  canvas.getContext('2d').drawImage(img, 0, 0); // o navegador já aplica a rotação EXIF aqui
  return canvas.toDataURL(type, .92);
}

/* Deixa o bitmap num formato que qualquer programa (Figma, Illustrator, players) lê igual ao
   navegador: tipo declarado igual ao conteúdo, só PNG ou JPEG, e rotação EXIF já aplicada. */
async function normalizeRasterSrc(src, head) {
  const type = sniffRaster(head);
  if (!type) return null;
  const labelled = src.replace(/^data:[^;,]*/, 'data:' + type);
  if (type === 'image/png') return labelled;
  if (type === 'image/jpeg') return jpegOrientation(head) > 1 ? bakeRaster(labelled, 'image/jpeg') : labelled;
  return bakeRaster(labelled, 'image/png');
}

// Projetos salvos antes dessas correções: arruma as imagens ao abrir.
async function normalizeStoredAssets(list) {
  for (const asset of list) {
    try {
      if (!asset?.src?.startsWith('data:')) continue;
      if (asset.src.startsWith('data:image/svg+xml')) {
        if (asset.vector && asset.vector.par === undefined) {
          const text = new TextDecoder().decode(dataUrlHead(asset.src, 1 << 20));
          const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
          asset.vector.par = root.getAttribute?.('preserveAspectRatio') || 'xMidYMid meet';
        }
        continue;
      }
      const head = dataUrlHead(asset.src);
      const fixed = head && await normalizeRasterSrc(asset.src, head);
      if (fixed) asset.src = fixed;
    } catch { /* mantém como estava */ }
  }
}

function readUrl(blob, type) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.replace(/^data:[^;]*;/, 'data:' + type + ';'));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function loadAsset(file) {
  const name = file.name || 'imagem';
  const bytes = new Uint8Array(await file.arrayBuffer());
  const looksSvg = /\.svg$/i.test(name) || file.type === 'image/svg+xml' || /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(new TextDecoder().decode(bytes.subarray(0, 4096)));
  const rasterType = looksSvg ? null : sniffRaster(bytes);
  if (!looksSvg && !rasterType) throw Error(`“${name}” não é uma imagem PNG, JPG ou SVG.`);
  const type = looksSvg ? 'image/svg+xml' : rasterType;
  let blob = new Blob([bytes], {type});
  let svgRoot = null;
  let viewBox = null;
  let width = null;
  let height = null;
  if (type === 'image/svg+xml') {
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'image/svg+xml');
    const root = doc.documentElement;
    if (root.localName !== 'svg' || doc.querySelector('parsererror')) throw Error(`“${name}” não é um SVG válido.`);
    const values = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (values.length === 4 && values.every(Number.isFinite) && values[2] > 0 && values[3] > 0) viewBox = values;
    // O tamanho declarado (width/height) vale mais que o viewBox: é o tamanho que o designer exportou.
    width = svgLength(root.getAttribute('width'));
    height = svgLength(root.getAttribute('height'));
    if (viewBox) {
      if (width && !height) height = width * viewBox[3] / viewBox[2];
      if (height && !width) width = height * viewBox[2] / viewBox[3];
      width ??= viewBox[2];
      height ??= viewBox[3];
    }
    if (root.namespaceURI !== NS) {
      const normalized = root.outerHTML.replace(/^<svg(?=[\s>])/, `<svg xmlns="${NS}"`);
      blob = new Blob([normalized], {type});
      svgRoot = new DOMParser().parseFromString(normalized, 'image/svg+xml').documentElement;
    } else {
      svgRoot = root;
    }
  }
  let src = await readUrl(blob, type);
  if (!looksSvg) src = await normalizeRasterSrc(src, bytes);
  const probe = new Image();
  probe.src = src;
  await probe.decode();
  width ??= probe.naturalWidth;
  height ??= probe.naturalHeight;
  if (!width || !height) throw Error(`Não foi possível ler o tamanho de “${name}”.`);
  width = r2(width);
  height = r2(height);
  const vector = svgRoot ? vectorSource(inlineStyles(svgRoot), viewBox ?? [0, 0, width, height]) : null;
  const asset = {id: uid(), name, src, width, height, vector, vectorFallback: Boolean(svgRoot && !vector)};
  assets.set(asset.id, asset);
  return asset;
}

function newLayer(asset) {
  const {width: W, height: H} = state.canvas;
  const fit = Math.min(1, W / asset.width, H / asset.height);
  return {
    id: uid(),
    name: asset.name.replace(/\.[^.]+$/, ''),
    assetId: asset.id,
    x: r2(W / 2),
    y: r2(H / 2),
    scale: fit < 1 ? Math.floor(fit * 1000) / 1000 : 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    start: 0,
    stages: freshStages()
  };
}

async function importFiles(files) {
  files = [...files].filter(Boolean);
  if (!files.length) return;
  const loaded = [];
  for (const file of files) {
    try { loaded.push(await loadAsset(file)); } catch (error) { toast(error.message || `Não foi possível abrir “${file.name}”.`, {warn: true}); }
  }
  if (!loaded.length) return;
  const before = snapshot();
  const notes = [];
  if (!state.layers.length && state.canvas.auto) {
    state.canvas.width = Math.max(1, Math.round(loaded[0].width));
    state.canvas.height = Math.max(1, Math.round(loaded[0].height));
    notes.push([`Canvas ${state.canvas.width} × ${state.canvas.height} px, igual à imagem.`, {label: 'Mudar', fn: openCanvasDialog}]);
  }
  let top = null;
  for (const asset of loaded) {
    const layer = newLayer(asset);
    state.layers.unshift(layer);
    top = layer;
    if (layer.scale < 1) notes.push([`“${layer.name}” entrou em ${Math.round(layer.scale * 100)}% para caber.`, {label: 'Usar 100%', fn: () => mutate(() => { layer.scale = 1; })}]);
  }
  sel.layer = top.id;
  sel.stage = null;
  fitDuration();
  commit(before);
  renderAll();
  notes.forEach(([message, action]) => toast(message, {action}));
}

async function replaceLayerImage(file) {
  const layer = selectedLayer();
  if (!layer || !file) return;
  try {
    const asset = await loadAsset(file);
    mutate(() => {
      layer.assetId = asset.id;
      layer.name = asset.name.replace(/\.[^.]+$/, '');
    });
  } catch (error) {
    toast(error.message, {warn: true});
  }
}

/* ---------- camadas ---------- */
function duplicateLayer() {
  const layer = selectedLayer();
  if (!layer) return;
  mutate(() => {
    const copy = JSON.parse(JSON.stringify(layer));
    copy.id = uid();
    copy.name = layer.name + ' cópia';
    copy.x = r2(copy.x + 20);
    copy.y = r2(copy.y + 20);
    state.layers.splice(state.layers.indexOf(layer), 0, copy);
    sel.layer = copy.id;
    sel.stage = null;
  });
}

function deleteSelection() {
  const layer = selectedLayer();
  if (!layer) return;
  if (sel.stage) {
    const kind = sel.stage;
    if (!layer.stages[kind].effects.length) return;
    mutate(() => { layer.stages[kind].effects = []; });
    return toast(`Efeitos ${KINDS[kind].of} removidos.`, {action: {label: 'Desfazer', fn: undo}});
  }
  mutate(() => {
    const index = state.layers.indexOf(layer);
    state.layers.splice(index, 1);
    sel.layer = state.layers[Math.min(index, state.layers.length - 1)]?.id ?? null;
  });
  toast(`Camada “${layer.name}” excluída.`, {action: {label: 'Desfazer', fn: undo}});
}

function setCanvasSize(width, height) {
  width = clamp(Math.round(width) || 1, 1, 8000);
  height = clamp(Math.round(height) || 1, 1, 8000);
  const dx = (width - state.canvas.width) / 2;
  const dy = (height - state.canvas.height) / 2;
  for (const layer of state.layers) {
    layer.x = r2(layer.x + dx);
    layer.y = r2(layer.y + dy);
  }
  Object.assign(state.canvas, {width, height, auto: false});
}

function select(layerId, stage = null) {
  sel.layer = layerId;
  sel.stage = layerId ? stage : null;
  renderAll();
}

/* =========================================================================
   Renderização
   ========================================================================= */

function renderAll() {
  syncLayerElements();
  buildTimeline();
  buildInspector();
  renderFrame();
  updateChrome();
}

function renderLight() {
  syncLayerElements();
  buildTimeline();
  syncInspector();
  renderFrame();
  updateChrome();
}

function updateChrome() {
  const {width, height} = state.canvas;
  $('exportInfo').textContent = `${width} × ${height} px · ${secs(compDuration())}`;
  $('canvasSize').textContent = `${width} × ${height}`;
  $('canvasZoom').textContent = ui.zoom === 'fit' && state.layers.length ? `${Math.round(ui.ratio * 100)}%` : '';
  $('empty').hidden = state.layers.length > 0;
  $('canvasWrap').style.visibility = state.layers.length ? 'visible' : 'hidden';
  $('loop').checked = state.loop;
  if (document.activeElement !== $('projectName')) $('projectName').value = state.name;
  const layer = selectedLayer();
  const kind = layer && sel.stage;
  $('durLabel').textContent = kind ? `Duração ${KINDS[kind].of}` : 'Duração total';
  $('durField').classList.toggle('stage-mode', !!kind);
  $('durField').classList.toggle('k-' + (kind || 'x'), !!kind);
  ['in', 'loop', 'out'].forEach(k => { if (k !== kind) $('durField').classList.remove('k-' + k); });
  const repeat = kind === 'loop' ? layer.stages.loop.repeat : 1;
  $('durUnit').textContent = repeat > 1 ? `s × ${repeat}` : 's';
  if (document.activeElement !== $('compDuration')) $('compDuration').value = r2(kind ? layer.stages[kind].duration : compDuration());
  document.title = `${state.name} · Ateliê Motion`;
}

/* ---------- prévia ---------- */
function computeRatio() {
  const stage = $('stage');
  const {width: W, height: H} = state.canvas;
  if (ui.zoom !== 'fit') return Number(ui.zoom);
  return Math.max(.02, Math.min((stage.clientWidth - 64) / W, (stage.clientHeight - 64) / H));
}

function syncLayerElements() {
  const canvas = $('canvas');
  const existing = new Map([...canvas.querySelectorAll('.layer')].map(node => [node.dataset.layer, node]));
  state.layers.forEach((layer, index) => {
    let img = existing.get(layer.id);
    existing.delete(layer.id);
    const asset = assets.get(layer.assetId);
    if (!img) {
      img = el('img', {class: 'layer', alt: '', draggable: 'false'});
      img.dataset.layer = layer.id;
      canvas.append(img);
    }
    if (asset && img.dataset.asset !== asset.id) {
      img.src = asset.src;
      img.dataset.asset = asset.id;
    }
    img.alt = layer.name;
    img.style.zIndex = state.layers.length - index;
    img.classList.toggle('hidden', !layer.visible || !asset);
  });
  existing.forEach(node => node.remove());
  canvas.classList.toggle('transparent', !state.canvas.background);
  canvas.style.backgroundColor = state.canvas.background || '';
}

function renderFrame() {
  const {width: W, height: H} = state.canvas;
  const r = ui.ratio = computeRatio();
  const wrap = $('canvasWrap');
  const size = `${W * r}x${H * r}`;
  if (wrap.dataset.size !== size || ui.snapDirty) {
    // Centralizado com margin:auto o canvas pode cair em meio pixel e a arte fica borrada na tela.
    wrap.dataset.size = size;
    ui.snapDirty = false;
    wrap.style.width = W * r + 'px';
    wrap.style.height = H * r + 'px';
    wrap.style.translate = '0px 0px';
    const box = wrap.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const off = v => (Math.round(v * dpr) / dpr) - v;
    wrap.style.translate = `${off(box.left)}px ${off(box.top)}px`;
  }
  for (const img of $('canvas').querySelectorAll('.layer')) {
    const layer = getLayer(img.dataset.layer);
    const asset = layer && assets.get(layer.assetId);
    if (!asset) continue;
    const p = layerPose(layer, ui.t);
    img.style.width = asset.width * r + 'px';
    img.style.height = asset.height * r + 'px';
    img.style.left = (p.x - asset.width / 2) * r + 'px';
    img.style.top = (p.y - asset.height / 2) * r + 'px';
    img.style.transform = `rotate(${p.angle}deg) scale(${p.scale})`;
    img.style.opacity = clamp(p.opacity, 0, 1);
  }
  renderOverlay();
  $('time').textContent = `${secs(ui.t)} / ${secs(compDuration())}`;
  const head = $('tlContent').querySelector('.playhead');
  if (head) head.style.left = headX(ui.t) + 'px';
  if (ui.playing) keepPlayheadVisible();
}

function renderOverlay() {
  const overlay = $('overlay');
  overlay.replaceChildren();
  const r = ui.ratio;
  for (const guide of ui.guides) {
    overlay.append(el('div', {class: 'guide ' + guide.axis, style: guide.axis === 'v' ? {left: guide.at * r + 'px'} : {top: guide.at * r + 'px'}}));
  }
  const layer = selectedLayer();
  const asset = layer && assets.get(layer.assetId);
  if (!asset || !layer.visible) return;
  // A caixa mostra a pose de repouso da camada (sem efeitos): é ela que se edita.
  const w = asset.width * layer.scale * r;
  const h = asset.height * layer.scale * r;
  overlay.append(el('div', {class: 'selbox', style: {
    left: layer.x * r - w / 2 + 'px', top: layer.y * r - h / 2 + 'px', width: w + 'px', height: h + 'px',
    transform: `rotate(${layer.rotation}deg)`
  }},
  el('i', {class: 'stem'}),
  el('i', {class: 'h h-rot', title: 'Girar'}),
  el('i', {class: 'h h-scale', title: 'Escalar'})));
}

/* ---------- timeline ---------- */
const headWidth = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--head')) || 196;
const headX = t => headWidth() + t * ui.pps;

function rulerStep() {
  return [.1, .25, .5, 1, 2, 5, 10].find(step => step * ui.pps >= 64) || 10;
}

function buildTimeline() {
  const content = $('tlContent');
  const dur = compDuration();
  const pps = ui.pps;
  const trackWidth = Math.max(dur * pps + 200, $('tlScroll').clientWidth - headWidth());
  content.style.width = headWidth() + trackWidth + 'px';

  const ruler = el('div', {class: 'tl-track ruler', style: {width: trackWidth + 'px'}});
  const step = rulerStep();
  const minor = step / (step >= 1 ? 4 : 5);
  for (let i = 0; i * minor <= trackWidth / pps + 1e-9; i++) {
    const t = i * minor;
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    ruler.append(el('i', {class: 'tick' + (major ? ' major' : ''), style: {left: t * pps + 'px'}}, major ? el('span', {}, num(t, step < 1 ? 2 : 0).replace(/,00$/, '') + 's') : null));
  }
  ruler.append(el('i', {class: 'end-marker', style: {left: dur * pps + 'px'}}));
  ruler.onpointerdown = startScrub;
  const rows = [el('div', {class: 'tl-row tl-ruler'}, el('div', {class: 'tl-head'}, 'Camadas'), ruler)];

  if (!state.layers.length) {
    rows.push(el('div', {class: 'tl-row tl-none'}, el('div', {class: 'tl-head muted'}, '—'), el('div', {class: 'tl-track', style: {width: trackWidth + 'px'}})));
  }

  state.layers.forEach(layer => {
    const asset = assets.get(layer.assetId);
    const row = el('div', {class: 'tl-row' + (layer.id === sel.layer ? ' selected' : '')});
    row.dataset.layer = layer.id;
    const eye = el('button', {class: 'eye', title: layer.visible ? 'Ocultar' : 'Mostrar', 'aria-label': (layer.visible ? 'Ocultar ' : 'Mostrar ') + layer.name, 'aria-pressed': String(layer.visible)}, layer.visible ? '◉' : '○');
    eye.onclick = event => { event.stopPropagation(); mutate(() => { layer.visible = !layer.visible; }); };
    const name = el('span', {class: 'lname', title: 'Duplo clique para renomear'}, layer.name);
    const head = el('div', {class: 'tl-head', draggable: 'true'},
      el('span', {class: 'grip', 'aria-hidden': 'true', title: 'Arraste para reordenar'}, '⋮⋮'),
      eye,
      asset ? el('img', {class: 'thumb', src: asset.src, alt: ''}) : null,
      name);
    head.onclick = () => { if (sel.layer !== layer.id || sel.stage) select(layer.id, null); };
    bindLayerReorder(head, row, layer);

    const track = el('div', {class: 'tl-track', style: {width: trackWidth + 'px'}});
    track.dataset.track = layer.id;
    track.append(el('i', {class: 'out-of-range', style: {left: dur * pps + 'px', right: 0}}));
    track.append(stageBlock(layer));
    track.onpointerdown = event => { if (event.target === track) select(layer.id, null); };
    row.append(head, track);
    rows.push(row);
  });

  content.replaceChildren(...rows, el('div', {class: 'playhead', style: {left: headX(ui.t) + 'px'}}));
}

function stageBlock(layer) {
  const block = el('div', {class: 'block', style: {left: layer.start * ui.pps + 'px'}});
  for (const kind of STAGES) {
    const stage = layer.stages[kind];
    const width = stageSpan(layer, kind) * ui.pps;
    const active = sel.layer === layer.id && sel.stage === kind;
    const chips = stage.effects.map(f => el('span', {class: 'chip'}, EFFECTS[f.effect].label));
    const zone = el('div', {
      class: `zone k-${kind}` + (active ? ' active' : '') + (stage.effects.length ? '' : ' empty'),
      role: 'button', tabindex: '0',
      style: {width: Math.max(4, width) + 'px'},
      title: `${KINDS[kind].label} · ${secs(stageSpan(layer, kind))}` + (stage.effects.length ? '' : ' · clique para escolher efeitos'),
      'aria-label': `${KINDS[kind].label} de ${layer.name}: ${stage.effects.length ? stage.effects.map(f => EFFECTS[f.effect].label).join(', ') : 'sem efeitos'}`
    },
    el('span', {class: 'zone-label'}, stage.effects.length ? null : '+ ', KINDS[kind].label),
    chips.length ? el('span', {class: 'chips'}, chips) : null,
    kind === 'loop' && stage.repeat > 1 ? el('span', {class: 'rep'}, '×' + stage.repeat) : null,
    el('i', {class: 'edge', title: 'Arraste para mudar a duração'}));
    if (kind === 'loop' && stage.repeat > 1) zone.classList.add('repeated');
    zone.style.setProperty('--p', stage.duration * ui.pps + 'px');
    zone.dataset.stage = kind;
    zone.onpointerdown = event => startBlockDrag(event, layer.id, kind);
    zone.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(layer.id, kind); } };
    block.append(zone);
  }
  return block;
}

function bindLayerReorder(head, row, layer) {
  head.ondragstart = event => {
    ui.dragLayer = layer.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', layer.name);
  };
  head.ondragend = () => { ui.dragLayer = null; document.querySelectorAll('.drop-before,.drop-after').forEach(n => n.classList.remove('drop-before', 'drop-after')); };
  head.ondragover = event => {
    if (!ui.dragLayer || ui.dragLayer === layer.id) return;
    event.preventDefault();
    const rect = head.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    row.classList.toggle('drop-after', after);
    row.classList.toggle('drop-before', !after);
  };
  head.ondragleave = () => row.classList.remove('drop-before', 'drop-after');
  head.ondrop = event => {
    event.preventDefault();
    const moving = getLayer(ui.dragLayer);
    const after = row.classList.contains('drop-after');
    row.classList.remove('drop-before', 'drop-after');
    if (!moving || moving === layer) return;
    mutate(() => {
      state.layers.splice(state.layers.indexOf(moving), 1);
      state.layers.splice(state.layers.indexOf(layer) + (after ? 1 : 0), 0, moving);
    });
  };
}

function snapPoints(excludeId) {
  const points = [0, ui.t];
  for (const layer of state.layers) {
    if (layer.id === excludeId) continue;
    points.push(layer.start, layerEnd(layer), ...STAGES.map(k => stageStart(layer, k)));
  }
  return points;
}
function snapTime(t, points, enabled) {
  if (!enabled) return r2(t);
  const threshold = 8 / ui.pps;
  let best = null;
  for (const p of points) if (Math.abs(p - t) <= threshold && (best === null || Math.abs(p - t) < Math.abs(best - t))) best = p;
  return r2(best ?? t);
}

/* Arrastar o meio de uma etapa move a camada no tempo; a borda direita muda a duração da etapa. */
function startBlockDrag(event, layerId, kind) {
  if (event.button !== 0) return;
  const layer = getLayer(layerId);
  if (!layer) return;
  event.preventDefault();
  event.stopPropagation();
  const node = event.currentTarget;
  const resizing = event.target.classList.contains('edge');
  const before = snapshot();
  const stage = layer.stages[kind];
  const origin = {x: event.clientX, start: layer.start, duration: stage.duration, stageStart: stageStart(layer, kind)};
  const points = snapPoints(layer.id);
  let moved = false;
  node.setPointerCapture(event.pointerId);
  node.onpointermove = move => {
    const dx = move.clientX - origin.x;
    if (!moved && Math.abs(dx) < 3) return;
    moved = true;
    node.classList.add('dragging');
    const dt = dx / ui.pps;
    const snap = !move.altKey;
    if (resizing) {
      const repeat = kind === 'loop' ? stage.repeat : 1;
      const end = snapTime(origin.stageStart + origin.duration * repeat + dt, points, snap);
      stage.duration = Math.max(MIN_STAGE, Math.round((end - origin.stageStart) / repeat * 100) / 100);
    } else {
      const raw = Math.max(0, origin.start + dt);
      const byStart = snapTime(raw, points, snap);
      const span = layerEnd(layer) - layer.start;
      const byEnd = snapTime(raw + span, points, snap) - span;
      layer.start = Math.max(0, r2(Math.abs(byStart - raw) <= Math.abs(byEnd - raw) ? byStart : byEnd));
    }
    fitDuration();
    const block = node.parentNode;
    block.style.left = layer.start * ui.pps + 'px';
    [...block.children].forEach(zone => {
      const k = zone.dataset.stage;
      zone.style.width = Math.max(4, stageSpan(layer, k) * ui.pps) + 'px';
      zone.style.setProperty('--p', layer.stages[k].duration * ui.pps + 'px');
    });
    renderFrame();
    updateChrome();
    $('time').textContent = resizing ? `${KINDS[kind].label}: ${secs(stageSpan(layer, kind))}` : `Começa em ${secs(layer.start)}`;
  };
  const finish = () => {
    node.onpointermove = node.onpointerup = node.onpointercancel = null;
    if (moved) commit(before);
    sel.layer = layer.id;
    sel.stage = kind;
    renderAll();
  };
  node.onpointerup = finish;
  node.onpointercancel = finish;
}

function startScrub(event) {
  if (event.button !== 0) return;
  const ruler = event.currentTarget;
  ruler.setPointerCapture(event.pointerId);
  if (ui.playing) pause();
  const at = e => {
    const rect = ruler.getBoundingClientRect();
    seek(clamp((e.clientX - rect.left) / ui.pps, 0, compDuration()));
  };
  at(event);
  ruler.onpointermove = at;
  ruler.onpointerup = () => { ruler.onpointermove = null; };
}

function keepPlayheadVisible() {
  const scroll = $('tlScroll');
  const x = headX(ui.t);
  if (x < scroll.scrollLeft + headWidth() || x > scroll.scrollLeft + scroll.clientWidth - 20) scroll.scrollLeft = Math.max(0, x - headWidth() - 40);
}

function renameLayer(layer, nameNode) {
  const input = el('input', {type: 'text', class: 'lname-input', value: layer.name, 'aria-label': 'Nome da camada'});
  nameNode.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = save => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (save && value && value !== layer.name) mutate(() => { layer.name = value; });
    else renderAll();
  };
  input.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'Enter') finish(true);
    if (event.key === 'Escape') finish(false);
  };
  input.onblur = () => finish(true);
  input.onclick = event => event.stopPropagation();
}

/* ---------- mini prévias dos efeitos ---------- */
function buildPreviewKeyframes() {
  const css = [];
  for (const [key, fx] of Object.entries(EFFECTS)) {
    const frames = [];
    const steps = 24;
    const clip = {effect: key, intensity: 100, direction: fx.dir, rotation: fx.rot, easing: 'smooth'};
    // entrada: anima e segura; saída: segura, anima e some; principal: repete.
    const window = fx.kind === 'in' ? [0, .62] : fx.kind === 'out' ? [.2, .82] : [0, 1];
    for (let i = 0; i <= steps; i++) {
      const pct = window[0] + (window[1] - window[0]) * i / steps;
      const p = basePose();
      applyClip(p, clip, i / steps);
      frames.push([pct, p]);
    }
    if (window[0] > 0) frames.unshift([0, frames[0][1]]);
    if (window[1] < 1) frames.push([1, frames.at(-1)[1]]);
    const k = .11;
    css.push(`@keyframes fx-${key}{` + frames.map(([pct, p]) =>
      `${fmt(pct * 100, 2)}%{transform:translate(${fmt(p.x * k, 2)}px,${fmt(p.y * k, 2)}px) rotate(${fmt(p.angle, 2)}deg) scale(${fmt(Math.max(0, p.scale), 3)});opacity:${fmt(clamp(p.opacity, 0, 1), 3)}}`).join('') + '}');
  }
  document.head.append(el('style', {}, css.join('\n')));
}

/* ---------- inspetor ---------- */
function field(label, control, {hint, stack} = {}) {
  return el('div', {class: 'field' + (stack ? ' stack' : ''), title: hint}, el('span', {}, label), el('span', {class: 'ctl'}, control));
}

function bindNumber(input, get, set, {min = -Infinity, max = Infinity, factor = 1, round = 2} = {}) {
  const sync = () => { if (document.activeElement !== input) input.value = Number((get() * factor).toFixed(round)); };
  input.oninput = () => {
    const v = Number(input.value);
    if (input.value === '' || !Number.isFinite(v)) return;
    live(() => set(clamp(v, min, max) / factor));
  };
  input.onchange = () => { settle(); sync(); };
  input.onblur = sync;
  input.onkeydown = event => { if (event.key === 'Enter') input.blur(); };
  ui.syncers.push(sync);
  sync();
  return input;
}

function numberInput(get, set, opts = {}) {
  const input = el('input', {type: 'number', step: opts.step ?? 1, min: opts.min, max: opts.max, inputmode: 'decimal', class: opts.short ? 'short' : null, 'aria-label': opts.label});
  return bindNumber(input, get, set, opts);
}

function rangeWithNumber(get, set, {min, max, step = 1, unit = '', factor = 1, label}) {
  const range = el('input', {type: 'range', min, max, step, 'aria-label': label});
  const number = numberInput(get, set, {min, max, step, factor, short: true, label, round: 0});
  const sync = () => { range.value = get() * factor; };
  range.oninput = () => live(() => set(Number(range.value) / factor));
  range.onchange = settle;
  ui.syncers.push(sync);
  sync();
  return [range, number, unit ? el('span', {class: 'unit'}, unit) : null];
}

function segmented(options, get, set, label, {preview} = {}) {
  const buttons = options.map(([value, text, title]) => {
    const button = el('button', {type: 'button', title: title || null, 'aria-label': title || null}, text);
    button.dataset.v = value;
    button.onclick = () => { mutate(() => set(value)); preview?.(); };
    return button;
  });
  ui.syncers.push(() => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === get()))));
  return el('div', {class: 'seg seg-full', role: 'group', 'aria-label': label}, buttons);
}

function bindText(get, set) {
  const input = el('input', {type: 'text', 'aria-label': 'Nome da camada'});
  const sync = () => { if (document.activeElement !== input) input.value = get(); };
  input.oninput = () => live(() => set(input.value || ' '));
  input.onchange = settle;
  input.onkeydown = event => { if (event.key === 'Enter') input.blur(); };
  ui.syncers.push(sync);
  return input;
}

function repeatStepper(layer) {
  const stage = layer.stages.loop;
  const change = delta => { mutate(() => { stage.repeat = clamp(stage.repeat + delta, 1, 50); }); previewStage(layer, 'loop'); };
  const value = el('output', {class: 'stepper-value'});
  const minus = el('button', {type: 'button', 'aria-label': 'Repetir menos', onclick: () => change(-1)}, '−');
  ui.syncers.push(() => { value.textContent = stage.repeat + '×'; minus.disabled = stage.repeat <= 1; });
  return el('span', {class: 'stepper'}, minus, value, el('button', {type: 'button', 'aria-label': 'Repetir mais', onclick: () => change(1)}, '+'));
}

function effectCard(layer, kind, key) {
  const fx = EFFECTS[key];
  const card = el('button', {type: 'button', class: `fx-card k-${kind}`},
    el('span', {class: 'fx-prev', 'aria-hidden': 'true'}, el('i', {style: {animationName: 'fx-' + key}})),
    el('span', {class: 'fx-name'}, fx.label),
    el('span', {class: 'fx-x', 'aria-hidden': 'true'}, '✕'),
    el('span', {class: 'fx-check', 'aria-hidden': 'true'}, '✓'));
  card.onclick = () => toggleEffect(layer, kind, key);
  ui.syncers.push(() => {
    const active = layer.stages[kind].effects.some(f => f.effect === key);
    const blocker = !active && conflictWith(layer, kind, key);
    card.setAttribute('aria-pressed', String(active));
    card.classList.toggle('blocked', !!blocker);
    card.setAttribute('aria-disabled', String(!!blocker));
    card.title = blocker ? `Não combina com ${EFFECTS[blocker.effect].label}` : active ? 'Clique para remover' : 'Clique para adicionar';
    card.setAttribute('aria-label', fx.label + (blocker ? ` (não combina com ${EFFECTS[blocker.effect].label})` : ''));
  });
  return card;
}

function effectSettings(layer, kind) {
  const rows = [];
  for (const f of layer.stages[kind].effects) {
    const fx = EFFECTS[f.effect];
    const controls = [];
    if (fx.dir) controls.push(segmented([['up', '↑', 'Para cima'], ['down', '↓', 'Para baixo'], ['left', '←', 'Para a esquerda'], ['right', '→', 'Para a direita']], () => f.direction || fx.dir, v => { f.direction = v; }, 'Direção', {preview: () => previewStage(layer, kind)}));
    if (fx.rot) controls.push(segmented([['cw', '⟳', 'Horário'], ['ccw', '⟲', 'Anti-horário']], () => f.rotation || fx.rot, v => { f.rotation = v; }, 'Sentido', {preview: () => previewStage(layer, kind)}));
    if (fx.intensity) {
      const row = el('div', {class: 'range-row'}, rangeWithNumber(() => f.intensity ?? 100, v => { f.intensity = Math.round(v); }, {min: 10, max: 250, unit: '%', label: 'Intensidade de ' + fx.label}));
      row.addEventListener('change', () => previewStage(layer, kind));
      controls.push(row);
    }
    if (controls.length) rows.push(el('div', {class: 'fx-setting'}, el('span', {class: 'fx-setting-name'}, fx.label), el('div', {class: 'fx-setting-ctl'}, controls)));
  }
  return rows;
}

function buildInspector() {
  const layer = selectedLayer();
  const kind = layer && sel.stage;
  const key = [sel.layer, kind, layer && kind ? layer.stages[kind].effects.map(f => f.effect).join(',') : '', state.layers.length].join('|');
  if (key === ui.inspectorKey) return syncInspector();
  ui.inspectorKey = key;
  ui.syncers = [];
  let content;

  if (layer && kind) {
    const stage = layer.stages[kind];
    const tabs = el('div', {class: 'stage-tabs', role: 'tablist', 'aria-label': 'Etapa'}, STAGES.map(k => {
      const tab = el('button', {type: 'button', role: 'tab', class: 'k-' + k, 'aria-selected': String(k === kind)},
        el('i', {'aria-hidden': 'true'}), KINDS[k].label, layer.stages[k].effects.length ? el('b', {}, layer.stages[k].effects.length) : null);
      tab.onclick = () => select(layer.id, k);
      return tab;
    }));
    const grid = el('div', {class: 'fx-grid'}, Object.keys(EFFECTS).filter(k => EFFECTS[k].kind === kind).map(k => effectCard(layer, kind, k)));
    const extras = [];
    if (kind === 'loop') extras.push(field('Repetir', repeatStepper(layer)));
    else extras.push(field('Ritmo', segmented(Object.entries(EASE).map(([k, e]) => [k, e.label]), () => stage.easing || 'smooth', v => { stage.easing = v; }, 'Ritmo', {preview: () => previewStage(layer, kind)}), {stack: true}));
    const settings = effectSettings(layer, kind);
    content = el('section', {class: 'insp-section'},
      el('header', {class: 'insp-head'}, el('h2', {}, layer.name), el('button', {class: 'icon close', 'aria-label': 'Fechar efeitos', title: 'Fechar (Esc)', onclick: () => select(layer.id, null)}, '✕')),
      el('div', {class: 'insp-body'}, tabs, grid, stage.effects.length ? extras : null, settings.length ? el('div', {class: 'fx-settings'}, settings) : null));
  } else if (layer) {
    const asset = assets.get(layer.assetId);
    content = el('section', {class: 'insp-section'},
      el('header', {class: 'insp-head'}, el('h2', {}, layer.name)),
      el('div', {class: 'insp-body'},
        field('Posição', el('span', {class: 'pair'},
          el('label', {}, el('b', {}, 'X'), numberInput(() => layer.x, v => { layer.x = r2(v); }, {label: 'Posição X'})),
          el('label', {}, el('b', {}, 'Y'), numberInput(() => layer.y, v => { layer.y = r2(v); }, {label: 'Posição Y'})))),
        field('Escala', rangeWithNumber(() => layer.scale, v => { layer.scale = Math.max(.001, Math.round(v * 1000) / 1000); }, {min: 1, max: 400, factor: 100, unit: '%', label: 'Escala'})),
        field('Rotação', rangeWithNumber(() => layer.rotation, v => { layer.rotation = Math.round(v * 10) / 10; }, {min: -180, max: 180, unit: '°', label: 'Rotação'})),
        field('Opacidade', rangeWithNumber(() => layer.opacity, v => { layer.opacity = clamp(Math.round(v * 1000) / 1000, 0, 1); }, {min: 0, max: 100, factor: 100, unit: '%', label: 'Opacidade'})),
        el('div', {class: 'quick'},
          el('button', {title: 'Tamanho original (100%)', onclick: () => mutate(() => { layer.scale = 1; })}, el('span', {'aria-hidden': 'true'}, '1:1'), 'Original'),
          el('button', {title: 'Caber no canvas', onclick: () => mutate(() => { layer.scale = Math.floor(Math.min(state.canvas.width / asset.width, state.canvas.height / asset.height) * 1000) / 1000; layer.rotation = 0; layer.x = r2(state.canvas.width / 2); layer.y = r2(state.canvas.height / 2); })}, el('span', {'aria-hidden': 'true'}, '⤢'), 'Caber'),
          el('button', {title: 'Centralizar no canvas', onclick: () => mutate(() => { layer.x = r2(state.canvas.width / 2); layer.y = r2(state.canvas.height / 2); })}, el('span', {'aria-hidden': 'true'}, '⊹'), 'Centro')),
        el('p', {class: 'insp-note', id: 'layerReadout'}),
        el('div', {class: 'btn-row subtle'},
          el('button', {class: 'link', onclick: () => $('replaceFile').click()}, 'Trocar imagem'),
          el('button', {class: 'link', onclick: duplicateLayer}, 'Duplicar'),
          el('button', {class: 'link danger', onclick: deleteSelection}, 'Excluir'))));
    ui.syncers.push(() => {
      const readout = $('layerReadout');
      if (!readout || !asset) return;
      readout.textContent = `${num(asset.width * layer.scale, 0)} × ${num(asset.height * layer.scale, 0)} px` + (layer.scale === 1 ? ' · original' : ` · original ${num(asset.width, 0)} × ${num(asset.height, 0)}`);
      const title = readout.closest('.insp-section')?.querySelector('h2');
      if (title) title.textContent = layer.name;
    });
  } else {
    content = el('div', {class: 'insp-empty'}, el('span', {class: 'insp-empty-icon', 'aria-hidden': 'true'}, '◇'), state.layers.length ? 'Selecione uma camada' : 'Nada selecionado');
  }

  $('inspector').replaceChildren(content);
  syncInspector();
}

function syncInspector() {
  ui.syncers.forEach(sync => sync());
}

/* ---------- modal do canvas ---------- */
const canvasDraft = {width: 0, height: 0, background: null, fromLayer: null};

function openCanvasDialog() {
  Object.assign(canvasDraft, {width: state.canvas.width, height: state.canvas.height, background: state.canvas.background, fromLayer: null});
  const layer = selectedLayer() || state.layers[0];
  const asset = layer && assets.get(layer.assetId);
  const options = CANVAS_PRESETS.map(([w, h, label]) => ({w, h, label}));
  if (asset) options.unshift({w: Math.round(asset.width * layer.scale), h: Math.round(asset.height * layer.scale), label: 'Imagem', layer});
  $('presetGrid').replaceChildren(...options.map(option => {
    const ratio = option.w / option.h;
    const box = ratio >= 1 ? {width: '30px', height: 30 / ratio + 'px'} : {width: 30 * ratio + 'px', height: '30px'};
    const button = el('button', {type: 'button', class: 'preset-card'},
      el('span', {class: 'preset-shape'}, el('i', {style: box})),
      el('span', {class: 'preset-name'}, option.label),
      el('small', {}, `${option.w} × ${option.h}`));
    button.dataset.size = `${option.w}x${option.h}`;
    button.onclick = () => {
      Object.assign(canvasDraft, {width: option.w, height: option.h, fromLayer: option.layer?.id ?? null});
      syncCanvasDialog();
    };
    return button;
  }));
  syncCanvasDialog();
  $('canvasDialog').showModal();
}

function syncPresetPressed() {
  const key = `${canvasDraft.width}x${canvasDraft.height}`;
  $('presetGrid').querySelectorAll('.preset-card').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.size === key)));
}

function syncCanvasDialog() {
  $('cw').value = canvasDraft.width;
  $('ch').value = canvasDraft.height;
  syncPresetPressed();
  $('bgNone').setAttribute('aria-pressed', String(!canvasDraft.background));
  $('bgColor').setAttribute('aria-pressed', String(!!canvasDraft.background));
  $('bgPicker').hidden = !canvasDraft.background;
  $('bgPicker').value = canvasDraft.background || ui.lastBg || '#ffffff';
}

function applyCanvasDialog() {
  const w = clamp(Math.round(Number($('cw').value)) || state.canvas.width, 1, 8000);
  const h = clamp(Math.round(Number($('ch').value)) || state.canvas.height, 1, 8000);
  const fromLayer = canvasDraft.fromLayer && w === canvasDraft.width && h === canvasDraft.height ? getLayer(canvasDraft.fromLayer) : null;
  mutate(() => {
    if (w !== state.canvas.width || h !== state.canvas.height) setCanvasSize(w, h);
    if (fromLayer) { fromLayer.x = r2(w / 2); fromLayer.y = r2(h / 2); }
    state.canvas.background = canvasDraft.background;
  });
  $('canvasDialog').close();
}

function bindCanvasDialog() {
  $('canvasBtn').onclick = openCanvasDialog;
  $('cw').oninput = () => { canvasDraft.width = Number($('cw').value); syncPresetPressed(); };
  $('ch').oninput = () => { canvasDraft.height = Number($('ch').value); syncPresetPressed(); };
  $('swapWH').onclick = () => {
    [canvasDraft.width, canvasDraft.height] = [Number($('ch').value) || canvasDraft.height, Number($('cw').value) || canvasDraft.width];
    syncCanvasDialog();
  };
  $('bgNone').onclick = () => { canvasDraft.background = null; syncCanvasDialog(); };
  $('bgColor').onclick = () => { canvasDraft.background = ui.lastBg || '#ffffff'; syncCanvasDialog(); };
  $('bgPicker').oninput = () => { canvasDraft.background = ui.lastBg = $('bgPicker').value; };
  $('canvasCancel').onclick = () => $('canvasDialog').close();
  $('canvasForm').onsubmit = event => { event.preventDefault(); applyCanvasDialog(); };
}

/* ---------- interação na prévia ---------- */
function stagePointerDown(event) {
  if (event.button !== 0) return;
  const handle = event.target.closest('.h');
  const img = event.target.closest('.layer');
  let layer;
  if (handle) layer = selectedLayer();
  else if (img) layer = getLayer(img.dataset.layer);
  if (!layer) {
    if (event.target.closest('#empty')) return;
    if (sel.layer) select(null);
    return;
  }
  event.preventDefault();
  if (ui.playing) pause();
  if (sel.layer !== layer.id) select(layer.id, null);
  const stage = $('stage');
  const wrap = $('canvasWrap').getBoundingClientRect();
  const r = ui.ratio;
  const center = {x: wrap.left + layer.x * r, y: wrap.top + layer.y * r};
  const before = snapshot();
  const origin = {x: event.clientX, y: event.clientY, lx: layer.x, ly: layer.y, scale: layer.scale, rotation: layer.rotation,
    dist: Math.hypot(event.clientX - center.x, event.clientY - center.y) || 1,
    angle: Math.atan2(event.clientY - center.y, event.clientX - center.x)};
  const mode = handle?.classList.contains('h-scale') ? 'scale' : handle?.classList.contains('h-rot') ? 'rotate' : 'move';
  stage.setPointerCapture(event.pointerId);
  stage.onpointermove = move => {
    ui.guides = [];
    if (mode === 'move') {
      let x = origin.lx + (move.clientX - origin.x) / r;
      let y = origin.ly + (move.clientY - origin.y) / r;
      if (!move.altKey) {
        const threshold = 6 / r;
        const cx = state.canvas.width / 2, cy = state.canvas.height / 2;
        if (Math.abs(x - cx) < threshold) { x = cx; ui.guides.push({axis: 'v', at: cx}); }
        if (Math.abs(y - cy) < threshold) { y = cy; ui.guides.push({axis: 'h', at: cy}); }
      }
      if (move.shiftKey) {
        if (Math.abs(move.clientX - origin.x) > Math.abs(move.clientY - origin.y)) y = origin.ly;
        else x = origin.lx;
      }
      layer.x = Math.round(x);
      layer.y = Math.round(y);
    } else if (mode === 'scale') {
      let s = origin.scale * Math.hypot(move.clientX - center.x, move.clientY - center.y) / origin.dist;
      if (move.shiftKey) s = Math.round(s * 20) / 20;
      layer.scale = Math.max(.01, Math.round(s * 1000) / 1000);
    } else {
      let deg = origin.rotation + (Math.atan2(move.clientY - center.y, move.clientX - center.x) - origin.angle) * 180 / PI;
      deg = ((deg + 180) % 360 + 360) % 360 - 180;
      if (move.shiftKey) deg = Math.round(deg / 15) * 15;
      layer.rotation = Math.round(deg * 10) / 10;
    }
    renderFrame();
    syncInspector();
  };
  stage.onpointerup = stage.onpointercancel = () => {
    stage.onpointermove = stage.onpointerup = stage.onpointercancel = null;
    ui.guides = [];
    if (commit(before)) renderLight();
    else renderFrame();
  };
}

/* ---------- reprodução ---------- */
function updatePlayButton() {
  $('play').textContent = ui.playing ? '❚❚' : '▶';
  $('play').setAttribute('aria-label', ui.playing ? 'Pausar' : 'Reproduzir');
}
function play() {
  if (!state.layers.length) return;
  if (ui.t >= compDuration() - 1e-6) ui.t = 0;
  ui.playing = true;
  ui.last = performance.now();
  cancelAnimationFrame(ui.raf);
  ui.raf = requestAnimationFrame(tick);
  updatePlayButton();
}
function pause() {
  ui.playing = false;
  cancelAnimationFrame(ui.raf);
  updatePlayButton();
}
function tick(now) {
  ui.t += (now - ui.last) / 1000;
  ui.last = now;
  const end = compDuration();
  if (ui.t >= end) {
    if (state.loop) ui.t %= end;
    else { ui.t = end; pause(); }
  }
  renderFrame();
  if (ui.playing) ui.raf = requestAnimationFrame(tick);
}
function seek(t) {
  ui.t = clamp(Math.round(t * 1000) / 1000, 0, compDuration());
  renderFrame();
}
function step(frames) {
  if (ui.playing) pause();
  seek(Math.round(ui.t * FPS + frames) / FPS);
}

/* =========================================================================
   Exportação SVG
   ========================================================================= */

function sampleTimes(dur) {
  const times = [];
  const count = Math.min(6000, Math.ceil(dur * 60));
  for (let i = 0; i <= count; i++) times.push(dur * i / count);
  for (const layer of state.layers) if (layer.start > 0 && layer.start <= dur) times.push(layer.start, Math.max(0, layer.start - .0005));
  for (const layer of state.layers) for (const c of layerClips(layer)) {
    for (let i = 0; i <= c.repeat; i++) {
      const b = c.start + i * c.duration;
      if (b > 0 && b <= dur) times.push(b, Math.max(0, b - .0005));
    }
  }
  times.sort((a, b) => a - b);
  return times.filter((t, i) => i === 0 || t - times[i - 1] > 1e-5);
}

function simplify(times, values, eps) {
  const keep = [0];
  let anchor = 0;
  for (let i = 1; i < times.length - 1; i++) {
    const next = i + 1;
    let ok = true;
    for (let j = anchor + 1; j < next && ok; j++) {
      const f = (times[j] - times[anchor]) / (times[next] - times[anchor] || 1);
      for (let d = 0; d < values[j].length; d++) {
        const interp = values[anchor][d] + (values[next][d] - values[anchor][d]) * f;
        if (Math.abs(interp - values[j][d]) > eps[d]) { ok = false; break; }
      }
    }
    if (!ok) { keep.push(i); anchor = i; }
  }
  if (times.length > 1) keep.push(times.length - 1);
  return keep;
}

/* Cada canal grava a VARIAÇÃO em relação à pose de repouso, e a pose de repouso fica escrita
   no próprio elemento. Assim o arquivo dá o mesmo resultado em qualquer leitor:
   - parado (Figma sem tocar, Illustrator): só a pose de repouso, igual à prévia do editor;
   - navegadores: additive="sum" compõe repouso × variação;
   - o player de SVG do Figma, que sempre compõe a animação com o transform do elemento.
   Antes a animação trazia valores absolutos: o Figma aplicava a escala duas vezes. */
function channel(type, times, dur, values, identity, eps, timing) {
  if (values.every(v => v.every((x, d) => Math.abs(x - identity[d]) <= eps[d]))) return '';
  const keep = simplify(times, values, eps);
  const keyTimes = keep.map((i, n) => n === 0 ? 0 : n === keep.length - 1 ? 1 : fmt(times[i] / dur, 6));
  const vals = keep.map(i => values[i].map(v => fmt(v, type === 'scale' ? 5 : 3)).join(' ')).join(';');
  return type === 'opacity'
    ? `<animate attributeName="opacity" ${timing} keyTimes="${keyTimes.join(';')}" values="${vals}"/>`
    : `<animateTransform attributeName="transform" type="${type}" additive="sum" ${timing} keyTimes="${keyTimes.join(';')}" values="${vals}"/>`;
}

function prefixIds(markup, prefix) {
  const doc = new DOMParser().parseFromString(`<svg xmlns="${NS}" xmlns:xlink="${XLINK}">${markup}</svg>`, 'image/svg+xml');
  const root = doc.documentElement;
  const ids = new Set([...root.querySelectorAll('[id]')].map(n => n.id));
  if (!ids.size) return markup;
  const fix = value => value.replace(/url\(\s*(['"]?)#([a-zA-Z0-9_.:-]+)\1\s*\)/g, (m, q, id) => ids.has(id) ? `url(#${prefix}${id})` : m);
  for (const node of root.querySelectorAll('*')) {
    for (const attr of [...node.attributes]) {
      if (attr.localName === 'id') node.setAttribute('id', prefix + attr.value);
      else if (attr.localName === 'href' && attr.value.startsWith('#') && ids.has(attr.value.slice(1))) attr.value = '#' + prefix + attr.value.slice(1);
      else if (attr.value.includes('url(')) attr.value = fix(attr.value);
    }
  }
  return [...root.childNodes].map(n => new XMLSerializer().serializeToString(n)).join('');
}

/* Como o navegador encaixa o viewBox na caixa width × height (preserveAspectRatio). */
function viewBoxFit(par, w, h, width, height) {
  const [align = 'xMidYMid', mode = 'meet'] = String(par || '').replace(/^\s*defer\s+/, '').trim().split(/\s+/).filter(Boolean);
  if (align === 'none') return {sx: width / w, sy: height / h, tx: 0, ty: 0, slice: false};
  const s = mode === 'slice' ? Math.max(width / w, height / h) : Math.min(width / w, height / h);
  const f = part => part === 'Mid' ? .5 : part === 'Max' ? 1 : 0;
  return {sx: s, sy: s, tx: (width - w * s) * f(align.slice(1, 4)), ty: (height - h * s) * f(align.slice(5, 8)), slice: mode === 'slice'};
}

/* A arte ocupa de (0, 0) até (largura, altura): o canto superior esquerdo do grupo é a origem.
   Alguns players (o do Figma) giram e escalam em torno do canto do grupo, e não da origem do SVG;
   com os dois no mesmo ponto, todo leitor chega ao mesmo resultado. A âncora no centro é feita
   pela posição (ver buildSvg). O retângulo invisível fixa os limites do grupo no tamanho da arte. */
function artwork(asset, index, srcs) {
  const {width, height} = asset;
  const bounds = `<rect width="${fmt(width)}" height="${fmt(height)}" fill="none"/>`;
  if (asset.vector) {
    const {markup, viewBox: [x, y, w, h], par} = asset.vector;
    const fit = viewBoxFit(par, w, h, width, height);
    const body = `<g transform="translate(${fmt(fit.tx)} ${fmt(fit.ty)}) scale(${fmt(fit.sx, 6)} ${fmt(fit.sy, 6)}) translate(${fmt(-x)} ${fmt(-y)})">${prefixIds(markup, `l${index}-`)}</g>`;
    if (!fit.slice) return bounds + body;
    return `${bounds}<clipPath id="l${index}-box"><rect width="${fmt(width)}" height="${fmt(height)}"/></clipPath><g clip-path="url(#l${index}-box)">${body}</g>`;
  }
  const src = srcs?.get(asset.id) || asset.src;
  return `<image width="${fmt(width)}" height="${fmt(height)}" preserveAspectRatio="none" href="${src}" xlink:href="${src}"/>`;
}

/* Canto superior esquerdo da arte, na cena, para uma pose ancorada no centro:
   centro − rotação(escala × meia arte). */
function cornerOf(p, asset) {
  const a = p.angle * PI / 180;
  const hx = asset.width / 2 * p.scale, hy = asset.height / 2 * p.scale;
  return [p.x - (Math.cos(a) * hx - Math.sin(a) * hy), p.y - (Math.sin(a) * hx + Math.cos(a) * hy)];
}

/* Bitmaps vão no SVG com no máximo 2× o maior tamanho em que aparecem na animação
   (nítido em tela retina). Uma foto de 2000 px exibida a 400 px não precisa ir inteira. */
async function optimizedSources() {
  const times = sampleTimes(compDuration());
  const need = new Map();
  for (const layer of state.layers) {
    const asset = assets.get(layer.assetId);
    if (!layer.visible || !asset || asset.vector || asset.src.startsWith('data:image/svg')) continue;
    const peak = times.reduce((m, t) => Math.max(m, layerPose(layer, t).scale), layer.scale);
    need.set(asset.id, Math.max(need.get(asset.id) || 0, peak));
  }
  const out = new Map();
  for (const [id, peak] of need) {
    const asset = assets.get(id);
    const img = new Image();
    img.src = asset.src;
    await img.decode();
    const factor = Math.min(1, 2 * peak * asset.width / img.naturalWidth);
    if (factor > .75) continue; // ganho pequeno: mantém o original
    const w = Math.max(1, Math.round(img.naturalWidth * factor));
    const h = Math.max(1, Math.round(img.naturalHeight * factor));
    // reduz pela metade em passos, para não perder qualidade
    let source = img, sw = img.naturalWidth, sh = img.naturalHeight;
    while (sw / 2 >= w * 1.2) {
      const c = el('canvas', {width: Math.round(sw / 2), height: Math.round(sh / 2)});
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(source, 0, 0, c.width, c.height);
      source = c; sw = c.width; sh = c.height;
    }
    const c = el('canvas', {width: w, height: h});
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, w, h);
    out.set(id, c.toDataURL(asset.src.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png', .92));
  }
  return out;
}

const escapeXml = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'}[c]));

function buildSvg(srcs = null) {
  const {width: W, height: H, background} = state.canvas;
  const dur = compDuration();
  const times = sampleTimes(dur);
  const timing = `dur="${fmt(dur)}s" calcMode="linear" repeatCount="${state.loop ? 'indefinite' : '1'}" fill="freeze"`;
  const layers = [];
  [...state.layers].reverse().forEach((layer, index) => {
    const asset = assets.get(layer.assetId);
    if (!layer.visible || !asset) return;
    const poses = times.map(t => layerPose(layer, t));
    for (let i = 1; i < poses.length; i++) poses[i].angle += Math.round((poses[i - 1].angle - poses[i].angle) / 360) * 360;
    const restScale = Math.max(.001, layer.scale);
    const restOpacity = clamp(layer.opacity, 0, 1);
    const rest = {x: layer.x, y: layer.y, angle: layer.rotation, scale: restScale};
    const [cx, cy] = cornerOf(rest, asset);
    const tr = channel('translate', times, dur, poses.map(p => {
      const [x, y] = cornerOf({...p, scale: Math.max(0, p.scale)}, asset);
      return [x - cx, y - cy];
    }), [0, 0], [.05, .05], timing);
    const ro = channel('rotate', times, dur, poses.map(p => [p.angle - layer.rotation]), [0], [.05], timing);
    const sc = channel('scale', times, dur, poses.map(p => [Math.max(0, p.scale) / restScale]), [1], [Math.max(.00005, .0005 / restScale)], timing);
    // opacidade: a de repouso num grupo fixo; a animação, num grupo por dentro sem valor fixo
    const op = channel('opacity', times, dur, poses.map(p => [restOpacity ? clamp(p.opacity, 0, 1) / restOpacity : 0]), [1], [.002], timing);
    const opacityAttr = restOpacity < 1 ? ` opacity="${fmt(restOpacity, 3)}"` : '';
    layers.push(`<g id="${escapeXml(('camada-' + (index + 1) + '-' + layer.name).replace(/[^\p{L}\p{N}_-]+/gu, '-'))}"${opacityAttr}>` +
      `<g transform="translate(${fmt(cx, 3)} ${fmt(cy, 3)})">${tr}<g transform="rotate(${fmt(layer.rotation, 3)})">${ro}<g transform="scale(${fmt(restScale, 5)})">${sc}` +
      (op ? `<g>${op}${artwork(asset, index, srcs)}</g>` : artwork(asset, index, srcs)) + `</g></g></g></g>`);
  });
  const bg = background ? `<rect width="${W}" height="${H}" fill="${escapeXml(background)}"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${NS}" xmlns:xlink="${XLINK}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" overflow="hidden"><title>${escapeXml(state.name)}</title>${bg}${layers.join('')}</svg>`;
}

function safeFileName(name) {
  return (name || 'animacao').normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'animacao';
}

let downloadsApi = null;
async function download(content, filename, type) {
  const blob = new Blob([content], {type});
  // Dentro do claude.ai a página não baixa arquivos sozinha: usa a capacidade de downloads.
  if (downloadsApi) {
    try {
      await downloadsApi.save({filename, data: blob});
      return true;
    } catch (error) {
      if (error?.code !== 'declined') toast('Não foi possível salvar o arquivo aqui.', {warn: true});
      return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = el('a', {href: url, download: filename});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}

async function exportSvg() {
  settle();
  if (!state.layers.some(l => l.visible && assets.has(l.assetId))) return toast('Importe uma imagem para exportar.', {warn: true});
  let srcs = null;
  try { srcs = await optimizedSources(); } catch { srcs = null; }
  const svg = buildSvg(srcs);
  if (!await download(svg, safeFileName(state.name) + ' animado.svg', 'image/svg+xml;charset=utf-8')) return;
  const kb = svg.length / 1024;
  const size = kb > 1024 ? `${num(kb / 1024, 1)} MB` : `${Math.max(1, Math.round(kb))} KB`;
  toast(`SVG exportado · ${state.canvas.width} × ${state.canvas.height} px · ${size}` + (srcs?.size ? ' · imagens otimizadas para o tamanho exibido' : ''));
}

/* =========================================================================
   Exportação MP4 (WebCodecs + um muxer MP4 mínimo, sem bibliotecas)
   ========================================================================= */

const MP4_FPS = 30;
const MAX_VIDEO_SIDE = 4096; // limite prático do H.264 nos navegadores

function mp4Box(type, ...parts) {
  const size = 8 + parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  view.setUint32(0, size);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  let offset = 8;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
}
function mp4Bytes(spec) {
  // spec: lista de [bits, valor]; bits 8, 16 ou 32
  const length = spec.reduce((sum, [bits]) => sum + bits / 8, 0);
  const out = new Uint8Array(length);
  const view = new DataView(out.buffer);
  let offset = 0;
  for (const [bits, value] of spec) {
    if (bits === 8) view.setUint8(offset, value);
    else if (bits === 16) view.setUint16(offset, value);
    else view.setUint32(offset, value >>> 0);
    offset += bits / 8;
  }
  return out;
}
const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(v => [32, v]);

function muxMp4({width, height, fps, samples, avcC}) {
  const timescale = fps * 1000;
  const delta = 1000;
  const duration = samples.length * delta;
  const ftyp = mp4Box('ftyp', new TextEncoder().encode('isom'), mp4Bytes([[32, 512]]), new TextEncoder().encode('isomiso2avc1mp41'));
  const dataSize = samples.reduce((sum, s) => sum + s.data.length, 0);
  const mdatHeader = mp4Bytes([[32, dataSize + 8], [8, 0x6d], [8, 0x64], [8, 0x61], [8, 0x74]]);
  const chunkOffset = ftyp.length + 8;

  const mvhd = mp4Box('mvhd', mp4Bytes([[32, 0], [32, 0], [32, 0], [32, timescale], [32, duration], [32, 0x00010000], [16, 0x0100], [16, 0], [32, 0], [32, 0], ...MATRIX, [32, 0], [32, 0], [32, 0], [32, 0], [32, 0], [32, 0], [32, 2]]));
  const tkhd = mp4Box('tkhd', mp4Bytes([[32, 3], [32, 0], [32, 0], [32, 1], [32, 0], [32, duration], [32, 0], [32, 0], [16, 0], [16, 0], [16, 0], [16, 0], ...MATRIX, [32, width * 65536], [32, height * 65536]]));
  const mdhd = mp4Box('mdhd', mp4Bytes([[32, 0], [32, 0], [32, 0], [32, timescale], [32, duration], [16, 0x55c4], [16, 0]]));
  const hdlr = mp4Box('hdlr', mp4Bytes([[32, 0], [32, 0]]), new TextEncoder().encode('vide'), mp4Bytes([[32, 0], [32, 0], [32, 0]]), new TextEncoder().encode('VideoHandler\0'));
  const vmhd = mp4Box('vmhd', mp4Bytes([[32, 1], [16, 0], [16, 0], [16, 0], [16, 0]]));
  const dinf = mp4Box('dinf', mp4Box('dref', mp4Bytes([[32, 0], [32, 1]]), mp4Box('url ', mp4Bytes([[32, 1]]))));
  const avc1 = mp4Box('avc1',
    mp4Bytes([[32, 0], [16, 0], [16, 1], [16, 0], [16, 0], [32, 0], [32, 0], [32, 0], [16, width], [16, height], [32, 0x00480000], [32, 0x00480000], [32, 0], [16, 1]]),
    new Uint8Array(32),
    mp4Bytes([[16, 0x0018], [16, 0xffff]]),
    mp4Box('avcC', avcC));
  const stsd = mp4Box('stsd', mp4Bytes([[32, 0], [32, 1]]), avc1);
  const stts = mp4Box('stts', mp4Bytes([[32, 0], [32, 1], [32, samples.length], [32, delta]]));
  const keys = samples.map((s, i) => s.key ? i + 1 : 0).filter(Boolean);
  const stss = mp4Box('stss', mp4Bytes([[32, 0], [32, keys.length], ...keys.map(k => [32, k])]));
  const stsc = mp4Box('stsc', mp4Bytes([[32, 0], [32, 1], [32, 1], [32, samples.length], [32, 1]]));
  const stsz = mp4Box('stsz', mp4Bytes([[32, 0], [32, 0], [32, samples.length], ...samples.map(s => [32, s.data.length])]));
  const stco = mp4Box('stco', mp4Bytes([[32, 0], [32, 1], [32, chunkOffset]]));
  const stbl = mp4Box('stbl', stsd, stts, stss, stsc, stsz, stco);
  const moov = mp4Box('moov', mvhd, mp4Box('trak', tkhd, mp4Box('mdia', mdhd, hdlr, mp4Box('minf', vmhd, dinf, stbl))));
  return new Blob([ftyp, mdatHeader, ...samples.map(s => s.data), moov], {type: 'video/mp4'});
}

async function pickEncoderConfig(width, height, fps) {
  const bitrate = Math.round(clamp(width * height * fps * .12, 1e6, 40e6));
  for (const codec of ['avc1.640034', 'avc1.640033', 'avc1.4d0034', 'avc1.42e034', 'avc1.42e01f']) {
    const config = {codec, width, height, bitrate, framerate: fps, avc: {format: 'avc'}};
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) return support.config;
    } catch { /* tenta o próximo */ }
  }
  return null;
}

function progressToast(message) {
  const bar = el('span', {class: 'bar'}, el('i'));
  const label = el('span', {}, message);
  let cancelled = false;
  const node = el('div', {class: 'toast'}, label, bar, el('button', {onclick: () => { cancelled = true; node.remove(); }}, 'Cancelar'));
  $('toasts').append(node);
  return {
    set(fraction, text) { bar.firstChild.style.width = Math.round(fraction * 100) + '%'; if (text) label.textContent = text; },
    get cancelled() { return cancelled; },
    close() { node.remove(); }
  };
}

let exportingVideo = false;
async function exportMp4() {
  settle();
  if (exportingVideo) return;
  const layers = [...state.layers].reverse().filter(l => l.visible && assets.has(l.assetId));
  if (!layers.length) return toast('Importe uma imagem para exportar.', {warn: true});
  if (!('VideoEncoder' in window)) return toast('Este navegador não gera MP4. Use Chrome, Edge ou Safari atualizado.', {warn: true});

  // H.264 exige lados pares e tem limite de tamanho: ajusta mantendo a proporção.
  const {width: W, height: H} = state.canvas;
  const shrink = Math.min(1, MAX_VIDEO_SIDE / Math.max(W, H));
  const width = Math.max(2, Math.ceil(W * shrink / 2) * 2);
  const height = Math.max(2, Math.ceil(H * shrink / 2) * 2);
  const fps = MP4_FPS;
  const config = await pickEncoderConfig(width, height, fps);
  if (!config) return toast('Não foi possível gerar vídeo nesse tamanho neste navegador.', {warn: true});

  exportingVideo = true;
  const progress = progressToast('Gerando MP4…');
  try {
    const {canvas, draw} = await frameRenderer(width, height, {opaque: true, scale: shrink});

    const samples = [];
    let avcC = null;
    let failure = null;
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        if (meta?.decoderConfig?.description && !avcC) avcC = new Uint8Array(meta.decoderConfig.description);
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({data, key: chunk.type === 'key'});
      },
      error(e) { failure = e; }
    });
    encoder.configure(config);
    const total = Math.max(1, Math.round(compDuration() * fps));
    for (let i = 0; i < total; i++) {
      if (progress.cancelled || failure) break;
      draw(i / fps);
      const frame = new VideoFrame(canvas, {timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps)});
      encoder.encode(frame, {keyFrame: i % (fps * 2) === 0});
      frame.close();
      if (encoder.encodeQueueSize > 8) await new Promise(resolve => encoder.addEventListener('dequeue', resolve, {once: true}));
      if (i % 5 === 0) {
        progress.set(i / total, `Gerando MP4… ${Math.round(i / total * 100)}%`);
        await new Promise(requestAnimationFrame);
      }
    }
    if (progress.cancelled) { encoder.close(); return; }
    await encoder.flush();
    encoder.close();
    if (failure || !avcC || !samples.length) throw failure || Error('sem dados');
    progress.set(1, 'Salvando…');
    const blob = muxMp4({width, height, fps, samples, avcC});
    progress.close();
    if (!await download(blob, safeFileName(state.name) + '.mp4', 'video/mp4')) return;
    const notes = [];
    if (!state.canvas.background) notes.push('fundo branco (MP4 não tem transparência)');
    if (shrink < 1) notes.push(`reduzido para ${width} × ${height} px, o máximo do formato`);
    else if (width !== W || height !== H) notes.push(`${width} × ${height} px: o MP4 só aceita medidas pares, a arte ficou em 100% e a sobra leva a cor de fundo`);
    toast(`MP4 exportado · ${secs(compDuration())} a ${fps} fps` + (notes.length ? ' · ' + notes.join(' · ') : ''), {timeout: notes.length ? 8000 : 4000});
  } catch (error) {
    progress.close();
    toast('Não foi possível gerar o MP4 neste navegador.', {warn: true});
    console.warn('MP4', error);
  } finally {
    exportingVideo = false;
  }
}

/* ---------- quadros em bitmap (MP4 e GIF usam o mesmo desenho) ---------- */
/* scale: quanto o canvas é reduzido (1 = tamanho real). Largura e altura podem ter 1 px a mais
   que o canvas (MP4 exige medidas pares): a arte nunca é esticada, a sobra recebe o fundo. */
async function frameRenderer(width, height, {opaque, scale = 1}) {
  const layers = [...state.layers].reverse().filter(l => l.visible && assets.has(l.assetId));
  const images = new Map();
  for (const layer of layers) {
    const asset = assets.get(layer.assetId);
    if (images.has(asset.id)) continue;
    const img = new Image();
    img.src = asset.src;
    await img.decode();
    images.set(asset.id, img);
  }
  const canvas = el('canvas', {width, height});
  const ctx = canvas.getContext('2d', {alpha: !opaque, willReadFrequently: !opaque || undefined});
  ctx.imageSmoothingQuality = 'high';
  const kx = scale, ky = scale;
  const fill = state.canvas.background || (opaque ? '#ffffff' : null);
  return {
    canvas,
    ctx,
    draw(t) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, width, height); }
      else ctx.clearRect(0, 0, width, height);
      for (const layer of layers) {
        const asset = assets.get(layer.assetId);
        const p = layerPose(layer, t);
        const opacity = clamp(p.opacity, 0, 1);
        if (opacity <= 0 || p.scale <= 0) continue;
        ctx.setTransform(kx, 0, 0, ky, 0, 0);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle * PI / 180);
        ctx.scale(p.scale, p.scale);
        ctx.globalAlpha = opacity;
        ctx.drawImage(images.get(asset.id), -asset.width / 2, -asset.height / 2, asset.width, asset.height);
      }
    }
  };
}

/* =========================================================================
   Exportação GIF (paleta por median cut, LZW próprio, sem bibliotecas)
   ========================================================================= */

const GIF_FPS = 25;
const MAX_GIF_SIDE = 2000;
const GIF_CLEAR = 255; // índice reservado para transparência

class ByteWriter {
  constructor(size = 1 << 16) { this.buf = new Uint8Array(size); this.length = 0; }
  ensure(n) {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }
  byte(v) { this.ensure(1); this.buf[this.length++] = v; }
  u16(v) { this.byte(v & 255); this.byte((v >> 8) & 255); }
  bytes(arr) { this.ensure(arr.length); this.buf.set(arr, this.length); this.length += arr.length; }
  text(str) { for (const c of str) this.byte(c.charCodeAt(0)); }
  result() { return this.buf.slice(0, this.length); }
}

const bin5 = (r, g, b) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

function medianCut(hist, sums, maxColors) {
  const bins = [];
  for (let i = 0; i < hist.length; i++) if (hist[i]) bins.push(i);
  if (!bins.length) return [[0, 0, 0]];
  const channel = (b, c) => c === 0 ? b >> 10 : c === 1 ? (b >> 5) & 31 : b & 31;
  const boxes = [bins];
  while (boxes.length < maxColors) {
    let best = -1, bestScore = 0, bestChannel = 0;
    boxes.forEach((box, index) => {
      if (box.length < 2) return;
      const min = [31, 31, 31], max = [0, 0, 0];
      let count = 0;
      for (const b of box) {
        count += hist[b];
        for (let c = 0; c < 3; c++) {
          const v = channel(b, c);
          if (v < min[c]) min[c] = v;
          if (v > max[c]) max[c] = v;
        }
      }
      const ranges = max.map((v, c) => v - min[c]);
      const c = ranges.indexOf(Math.max(...ranges));
      const score = ranges[c] * Math.sqrt(count);
      if (score > bestScore) { best = index; bestScore = score; bestChannel = c; }
    });
    if (best < 0) break;
    const box = boxes[best].sort((a, b) => channel(a, bestChannel) - channel(b, bestChannel));
    const total = box.reduce((sum, b) => sum + hist[b], 0);
    let acc = 0, cut = 1;
    for (let k = 0; k < box.length - 1; k++) {
      acc += hist[box[k]];
      if (acc >= total / 2) { cut = k + 1; break; }
      cut = k + 1;
    }
    boxes.splice(best, 1, box.slice(0, cut), box.slice(cut));
  }
  return boxes.map(box => {
    let count = 0;
    const sum = [0, 0, 0];
    for (const b of box) {
      count += hist[b];
      for (let c = 0; c < 3; c++) sum[c] += sums[b * 3 + c];
    }
    return sum.map(v => clamp(Math.round(v / count), 0, 255));
  });
}

function paletteLookup(palette, hist, sums) {
  const lut = new Uint8Array(32768);
  for (let b = 0; b < 32768; b++) {
    const n = hist[b];
    const r = n ? sums[b * 3] / n : ((b >> 10) << 3) | 4;
    const g = n ? sums[b * 3 + 1] / n : (((b >> 5) & 31) << 3) | 4;
    const bl = n ? sums[b * 3 + 2] / n : ((b & 31) << 3) | 4;
    let best = 0, bestD = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const [pr, pg, pb] = palette[i];
      const d = (pr - r) ** 2 * 2 + (pg - g) ** 2 * 4 + (pb - bl) ** 2 * 3;
      if (d < bestD) { bestD = d; best = i; }
    }
    lut[b] = best;
  }
  return lut;
}

const lzwTable = new Int16Array(1 << 20);
const lzwStamp = new Uint16Array(1 << 20);
let lzwGeneration = 0;
function lzwEncode(indices, out) {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize, eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1, nextCode = eoiCode + 1;
  let bits = 0, shift = 0;
  const block = new Uint8Array(255);
  let blockLength = 0;
  const pushByte = v => {
    block[blockLength++] = v;
    if (blockLength === 255) { out.byte(255); out.bytes(block); blockLength = 0; }
  };
  const emit = code => {
    bits |= code << shift;
    shift += codeSize;
    while (shift >= 8) { pushByte(bits & 255); bits >>>= 8; shift -= 8; }
  };
  const resetTable = () => {
    if (++lzwGeneration === 65536) { lzwStamp.fill(0); lzwGeneration = 1; }
  };
  out.byte(minCodeSize);
  resetTable();
  emit(clearCode);
  let current = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (current << 8) | k;
    if (lzwStamp[key] === lzwGeneration) { current = lzwTable[key]; continue; }
    emit(current);
    if (nextCode === 4096) {
      emit(clearCode);
      nextCode = eoiCode + 1;
      codeSize = minCodeSize + 1;
      resetTable();
    } else {
      if (nextCode >= (1 << codeSize)) codeSize++;
      lzwTable[key] = nextCode++;
      lzwStamp[key] = lzwGeneration;
    }
    current = k;
  }
  emit(current);
  emit(eoiCode);
  if (shift > 0) pushByte(bits & 255);
  if (blockLength) { out.byte(blockLength); out.bytes(block.subarray(0, blockLength)); }
  out.byte(0);
}

async function exportGif() {
  settle();
  if (exportingVideo) return;
  if (!state.layers.some(l => l.visible && assets.has(l.assetId))) return toast('Importe uma imagem para exportar.', {warn: true});
  const {width: W, height: H} = state.canvas;
  const shrink = Math.min(1, MAX_GIF_SIDE / Math.max(W, H));
  const width = Math.max(1, Math.round(W * shrink));
  const height = Math.max(1, Math.round(H * shrink));
  const dur = compDuration();
  const total = Math.max(1, Math.round(dur * GIF_FPS));
  exportingVideo = true;
  const progress = progressToast('Gerando GIF…');
  const tick = async (fraction, label) => {
    progress.set(fraction, `${label} ${Math.round(fraction * 100)}%`);
    await new Promise(requestAnimationFrame);
  };
  try {
    const renderer = await frameRenderer(width, height, {opaque: false, scale: Math.min(width / W, height / H)});
    const pixels = width * height;
    const step = Math.max(1, Math.floor(Math.sqrt(pixels * total / 4e6)));

    // 1ª passada: cores usadas em toda a animação
    const hist = new Uint32Array(32768);
    const sums = new Float64Array(32768 * 3);
    let transparent = false;
    for (let i = 0; i < total; i++) {
      if (progress.cancelled) return;
      renderer.draw(i / GIF_FPS);
      const data = renderer.ctx.getImageData(0, 0, width, height).data;
      for (let p = (i % step) * 4; p < data.length; p += 4 * step) {
        if (data[p + 3] < 128) { transparent = true; continue; }
        const b = bin5(data[p], data[p + 1], data[p + 2]);
        hist[b]++;
        sums[b * 3] += data[p]; sums[b * 3 + 1] += data[p + 1]; sums[b * 3 + 2] += data[p + 2];
      }
      if (!transparent) for (let p = 3; p < data.length; p += 4 * 97) if (data[p] < 128) { transparent = true; break; }
      if (i % 4 === 0) await tick(i / total * .4, 'Analisando cores…');
    }
    const palette = medianCut(hist, sums, 255);
    const lut = paletteLookup(palette, hist, sums);

    // 2ª passada: quadros indexados, só a área que mudou quando o fundo é opaco
    const frames = [];
    let previous = null;
    for (let i = 0; i < total; i++) {
      if (progress.cancelled) return;
      renderer.draw(i / GIF_FPS);
      const data = renderer.ctx.getImageData(0, 0, width, height).data;
      const indices = new Uint8Array(pixels);
      for (let p = 0, q = 0; q < pixels; p += 4, q++) {
        indices[q] = data[p + 3] < 128 ? GIF_CLEAR : lut[bin5(data[p], data[p + 1], data[p + 2])];
      }
      const delay = Math.round((i + 1) * 100 / GIF_FPS) - Math.round(i * 100 / GIF_FPS);
      let x0 = 0, y0 = 0, x1 = width - 1, y1 = height - 1;
      if (previous) {
        x0 = width; y0 = height; x1 = -1; y1 = -1;
        for (let y = 0, q = 0; y < height; y++) {
          for (let x = 0; x < width; x++, q++) {
            if (indices[q] !== previous[q]) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              y1 = y;
            }
          }
        }
        if (x1 < 0) { frames.at(-1).delay += delay; continue; } // quadro igual ao anterior
        if (transparent) { x0 = 0; y0 = 0; x1 = width - 1; y1 = height - 1; }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      let crop = indices;
      if (w !== width || h !== height) {
        crop = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const q = (y + y0) * width + x + x0;
            // sem fundo transparente: o que não mudou fica "furado" e mostra o quadro anterior
            crop[y * w + x] = previous && indices[q] === previous[q] ? GIF_CLEAR : indices[q];
          }
        }
      }
      const body = new ByteWriter(Math.max(1024, w * h / 2));
      body.byte(0x2c); body.u16(x0); body.u16(y0); body.u16(w); body.u16(h); body.byte(0);
      lzwEncode(crop, body);
      frames.push({delay, body: body.result()});
      previous = indices;
      if (i % 2 === 0) await tick(.4 + i / total * .6, 'Gerando GIF…');
    }

    const out = new ByteWriter(frames.reduce((sum, f) => sum + f.body.length + 8, 1024));
    out.text('GIF89a');
    out.u16(width); out.u16(height);
    out.byte(0xf7); out.byte(GIF_CLEAR); out.byte(0);
    for (let i = 0; i < 256; i++) {
      const color = palette[i] || [0, 0, 0];
      out.byte(color[0]); out.byte(color[1]); out.byte(color[2]);
    }
    if (state.loop) {
      out.byte(0x21); out.byte(0xff); out.byte(11); out.text('NETSCAPE2.0');
      out.byte(3); out.byte(1); out.u16(0); out.byte(0);
    }
    for (const frame of frames) {
      // transparente: cada quadro limpa o anterior; opaco: o quadro anterior fica por baixo
      out.byte(0x21); out.byte(0xf9); out.byte(4);
      out.byte(((transparent ? 2 : 1) << 2) | 1);
      out.u16(frame.delay); out.byte(GIF_CLEAR); out.byte(0);
      out.bytes(frame.body);
    }
    out.byte(0x3b);
    progress.close();
    const blob = new Blob([out.result()], {type: 'image/gif'});
    if (!await download(blob, safeFileName(state.name) + '.gif', 'image/gif')) return;
    const notes = [];
    if (shrink < 1) notes.push(`reduzido para ${width} × ${height} px`);
    if (transparent) notes.push('fundo transparente com bordas sem suavização (limite do GIF)');
    toast(`GIF exportado · ${width} × ${height} px · ${Math.max(1, Math.round(blob.size / 1024))} KB` + (notes.length ? ' · ' + notes.join(' · ') : ''), {timeout: notes.length ? 8000 : 4000});
  } catch (error) {
    progress.close();
    toast('Não foi possível gerar o GIF.', {warn: true});
    console.warn('GIF', error);
  } finally {
    exportingVideo = false;
  }
}

/* =========================================================================
   Persistência
   ========================================================================= */

function projectPayload() {
  const used = new Set(state.layers.map(l => l.assetId));
  return {app: 'atelie-motion', version: 3, state, assets: [...assets.values()].filter(a => used.has(a.id))};
}

function migrateLayer(layer) {
  if (layer.stages) return layer;
  // Projetos da versão com clipes livres: agrupa os clipes por etapa.
  const stages = freshStages();
  const clips = layer.clips || [];
  for (const kind of STAGES) {
    const of = clips.filter(c => EFFECTS[c.effect]?.kind === kind);
    if (!of.length) continue;
    stages[kind].duration = Math.max(...of.map(c => c.duration));
    if (kind === 'loop') stages.loop.repeat = Math.max(...of.map(c => c.repeat || 1));
    else stages[kind].easing = of[0].easing || 'smooth';
    const seen = new Set();
    for (const c of of) {
      if (seen.has(c.effect)) continue;
      seen.add(c.effect);
      stages[kind].effects.push({effect: c.effect, intensity: c.intensity ?? 100, direction: c.direction ?? EFFECTS[c.effect].dir ?? null, rotation: c.rotation ?? EFFECTS[c.effect].rot ?? null});
    }
  }
  const starts = clips.map(c => c.start);
  const {clips: _drop, ...rest} = layer;
  return {...rest, start: starts.length ? Math.min(...starts) : 0, stages};
}

function applyPayload(payload) {
  if (!payload || payload.app !== 'atelie-motion' || ![2, 3].includes(payload.version) || !payload.state?.layers) throw Error('Arquivo de projeto inválido.');
  for (const asset of payload.assets || []) assets.set(asset.id, asset);
  const next = {...freshState(), ...payload.state};
  next.canvas = {...freshState().canvas, ...payload.state.canvas};
  next.layers = next.layers.map(migrateLayer).map(layer => {
    for (const kind of STAGES) layer.stages[kind].effects = layer.stages[kind].effects.filter(f => EFFECTS[f.effect]?.kind === kind);
    return layer;
  });
  return next;
}

const idb = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('atelie-motion', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(this.db = req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async get(key) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction('kv').objectStore('kv').get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async set(key, value) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }
};

let saveTimer = 0;
let saveWarned = false;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      idb.set(STORE_KEY, projectPayload()).catch(() => {
        if (!saveWarned) { saveWarned = true; toast('Não deu para salvar automaticamente aqui. Use Projeto › Salvar cópia.', {warn: true}); }
      });
    } catch { /* armazenamento indisponível */ }
  }, 500);
}

async function restoreSaved() {
  try {
    const saved = await idb.get(STORE_KEY);
    if (!saved?.state?.layers?.length) return false;
    await normalizeStoredAssets(saved.assets || []);
    state = applyPayload(saved);
    return true;
  } catch {
    return false;
  }
}

function newProject() {
  pause();
  const before = snapshot();
  state = freshState();
  sel.layer = sel.stage = null;
  ui.t = 0;
  ui.inspectorKey = '';
  commit(before);
  renderAll();
  toast('Novo projeto.', {action: {label: 'Desfazer', fn: undo}});
}

async function saveProjectFile() {
  settle();
  if (!await download(JSON.stringify(projectPayload()), safeFileName(state.name) + '.atelie.json', 'application/json')) return;
  toast('Cópia do projeto salva.');
}

async function openProjectFile(file) {
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    await normalizeStoredAssets(payload.assets || []);
    const before = snapshot();
    state = applyPayload(payload);
    sel.layer = sel.stage = null;
    ui.t = 0;
    ui.inspectorKey = '';
    commit(before);
    renderAll();
  } catch {
    toast('Esse arquivo não é um projeto do Ateliê Motion.', {warn: true});
  }
}

/* =========================================================================
   Avisos e boas-vindas
   ========================================================================= */

function toast(message, {warn = false, action = null, timeout} = {}) {
  const node = el('div', {class: 'toast' + (warn ? ' warn' : '')}, el('span', {}, message));
  if (action) node.append(el('button', {onclick: () => { action.fn(); node.remove(); }}, action.label));
  node.append(el('button', {class: 'icon', 'aria-label': 'Fechar aviso', style: {width: '24px', height: '24px', fontSize: '12px'}, onclick: () => node.remove()}, '✕'));
  const box = $('toasts');
  box.append(node);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => node.remove(), timeout ?? (action || warn ? 7000 : 3500));
}

function showWelcome() {
  $('welcomeHide').checked = store.get('atelie-welcome-hidden') === '1';
  $('welcome').showModal();
}

/* =========================================================================
   Eventos globais
   ========================================================================= */

function closeMenus() {
  document.querySelectorAll('details.menu[open]').forEach(menu => { menu.open = false; });
}

function bindEvents() {
  $('undo').onclick = undo;
  $('redo').onclick = redo;
  $('exportSvg').onclick = () => { closeMenus(); exportSvg(); };
  $('exportMp4').onclick = () => { closeMenus(); exportMp4(); };
  $('exportGif').onclick = () => { closeMenus(); exportGif(); };
  $('newProject').onclick = () => { closeMenus(); newProject(); };
  $('saveProject').onclick = () => { closeMenus(); saveProjectFile(); };
  $('openProject').onclick = () => { closeMenus(); $('projectFile').click(); };
  document.addEventListener('pointerdown', event => { if (!event.target.closest('.menu')) closeMenus(); });
  $('projectFile').onchange = event => { openProjectFile(event.target.files[0]); event.target.value = ''; };
  $('helpBtn').onclick = showWelcome;
  $('welcome').onclose = () => store.set('atelie-welcome-hidden', $('welcomeHide').checked ? '1' : '0');
  $('openShortcuts').onclick = () => { $('welcome').close(); $('help').showModal(); };
  bindCanvasDialog();
  $('addLayer').onclick = () => $('file').click();
  $('empty').onclick = () => $('file').click();
  $('file').onchange = event => { importFiles(event.target.files); event.target.value = ''; };
  $('replaceFile').onchange = event => { replaceLayerImage(event.target.files[0]); event.target.value = ''; };
  $('play').onclick = () => ui.playing ? pause() : play();
  $('toStart').onclick = () => { pause(); seek(0); };
  $('loop').onchange = event => mutate(() => { state.loop = event.target.checked; }, {rebuild: false});
  $('projectName').oninput = event => live(() => { state.name = event.target.value || 'Sem título'; });
  $('projectName').onchange = settle;
  $('projectName').onkeydown = event => { if (event.key === 'Enter' || event.key === 'Escape') event.target.blur(); };
  $('compDuration').onchange = event => {
    const v = Number(event.target.value);
    if (!Number.isFinite(v) || v <= 0) return updateChrome();
    const layer = selectedLayer();
    if (layer && sel.stage) {
      mutate(() => { layer.stages[sel.stage].duration = clamp(r2(v), MIN_STAGE, 60); });
      return;
    }
    const minimum = contentEnd();
    mutate(() => {
      state.duration = clamp(r2(v), Math.max(.1, minimum), 120);
      state.durationLocked = state.duration > minimum + 1e-6;
    });
    if (v < minimum - 1e-6) toast(`A animação mais longa termina em ${secs(minimum)}.`);
  };
  $('compDuration').onkeydown = event => { if (event.key === 'Enter') event.target.blur(); };
  $('tlZoom').oninput = event => {
    const scroll = $('tlScroll');
    const tAtCenter = (scroll.scrollLeft + scroll.clientWidth / 2 - headWidth()) / ui.pps;
    ui.pps = Number(event.target.value);
    buildTimeline();
    scroll.scrollLeft = Math.max(0, tAtCenter * ui.pps + headWidth() - scroll.clientWidth / 2);
  };
  $('tlScroll').addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const zoom = $('tlZoom');
    zoom.value = clamp(ui.pps * (event.deltaY < 0 ? 1.15 : 1 / 1.15), Number(zoom.min), Number(zoom.max));
    zoom.oninput({target: zoom});
  }, {passive: false});
  document.querySelectorAll('[data-zoom]').forEach(button => button.onclick = () => {
    ui.zoom = button.dataset.zoom;
    document.querySelectorAll('[data-zoom]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    renderFrame();
    updateChrome();
  });
  $('stage').onpointerdown = stagePointerDown;
  // Delegado no container: o primeiro clique pode redesenhar a linha antes do segundo.
  $('tlContent').addEventListener('dblclick', event => {
    const name = event.target.closest('.lname');
    const layer = name && getLayer(name.closest('.tl-row')?.dataset.layer);
    if (layer) renameLayer(layer, name);
  });

  let dragDepth = 0;
  const hasFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', event => { if (!hasFiles(event)) return; dragDepth++; $('dropOverlay').hidden = false; });
  window.addEventListener('dragleave', event => { if (!hasFiles(event)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('dropOverlay').hidden = true; });
  window.addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
  window.addEventListener('drop', event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    $('dropOverlay').hidden = true;
    const files = [...event.dataTransfer.files];
    if (files.length === 1 && /\.json$/i.test(files[0].name)) openProjectFile(files[0]);
    else importFiles(files);
  });

  const splitter = $('splitter');
  const setHeight = h => document.documentElement.style.setProperty('--tl-h', clamp(h, 140, window.innerHeight - 260) + 'px');
  splitter.onpointerdown = event => {
    splitter.setPointerCapture(event.pointerId);
    splitter.classList.add('active');
    const startY = event.clientY;
    const startH = $('tlScroll').closest('.timeline').getBoundingClientRect().height;
    splitter.onpointermove = move => { setHeight(startH - (move.clientY - startY)); renderFrame(); };
    splitter.onpointerup = () => { splitter.onpointermove = null; splitter.classList.remove('active'); buildTimeline(); };
  };
  splitter.onkeydown = event => {
    const h = $('tlScroll').closest('.timeline').getBoundingClientRect().height;
    if (event.key === 'ArrowUp') { setHeight(h + 20); renderFrame(); }
    if (event.key === 'ArrowDown') { setHeight(h - 20); renderFrame(); }
  };

  document.addEventListener('keydown', onKey);
  new ResizeObserver(() => { ui.snapDirty = true; renderFrame(); updateChrome(); }).observe($('stage'));
}

function onKey(event) {
  if (document.querySelector('dialog[open]')) return;
  const mod = event.ctrlKey || event.metaKey;
  const typing = isTyping(event.target);
  const key = event.key.toLowerCase();
  if (mod && key === 'z' && !typing) { event.preventDefault(); return event.shiftKey ? redo() : undo(); }
  if (mod && key === 'y' && !typing) { event.preventDefault(); return redo(); }
  if (mod && key === 's') { event.preventDefault(); return saveProjectFile(); }
  if (mod && key === 'e') { event.preventDefault(); $('exportMenu').open = true; return $('exportSvg').focus(); }
  if (mod && key === 'i') { event.preventDefault(); return $('file').click(); }
  if (typing) return;
  if (mod && key === 'd') { event.preventDefault(); return duplicateLayer(); }
  if (mod) return;
  if (event.key === ' ') { event.preventDefault(); return ui.playing ? pause() : play(); }
  if (event.key === 'Delete' || event.key === 'Backspace') { if (sel.layer) { event.preventDefault(); deleteSelection(); } return; }
  if (event.key === 'Escape') return select(sel.stage ? sel.layer : null);
  if (event.key === ',') return step(-1);
  if (event.key === '.') return step(1);
  if (event.key === 'Home') { event.preventDefault(); pause(); return seek(0); }
  if (event.key === 'End') { event.preventDefault(); pause(); return seek(compDuration()); }
  if (event.key === '?') return showWelcome();
  const arrows = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
  if (arrows[event.key] && !/^(INPUT|SELECT)$/.test(event.target.tagName) && event.target.getAttribute('role') !== 'separator') {
    const layer = selectedLayer();
    if (!layer) return;
    event.preventDefault();
    const [dx, dy] = arrows[event.key];
    const amount = event.shiftKey ? 10 : 1;
    live(() => { layer.x = r2(layer.x + dx * amount); layer.y = r2(layer.y + dy * amount); });
    clearTimeout(ui.nudgeTimer);
    ui.nudgeTimer = setTimeout(settle, 400);
  }
}

/* =========================================================================
   Início
   ========================================================================= */

(async function init() {
  buildPreviewKeyframes();
  bindEvents();
  window.claude?.use?.('downloads').then(api => { downloadsApi = api; }).catch(() => {});
  const restored = await restoreSaved();
  renderAll();
  if (restored) toast(`“${state.name}” restaurado.`, {action: {label: 'Começar do zero', fn: newProject}});
  else if (store.get('atelie-welcome-hidden') !== '1') showWelcome();
})();
