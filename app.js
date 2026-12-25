import {
  React, createRoot, supportsWebGL2, FlatTree, Sparkles, chimes
} from './core.js?v=mobile1';
import { Gestures, prepareGestures, releasePreparation } from './gestures.js?v=mobile5';
import { PhotoPanel, usePhotos } from './photos.js?v=mobile2';

const { createElement: h, useState, useEffect, useCallback, useRef } = React;
const gift = window.gift;
const mobile = matchMedia('(pointer: coarse), (max-width: 600px)').matches;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

class SceneBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

// Continue the exact same audio element that was started by the tap on the envelope.
function useMusic() {
  const player = gift.player;
  const [playing, setPlaying] = useState(!player.paused);
  useEffect(() => {
    function sync() { setPlaying(!player.paused || chimes.active); }
    function fallback() {
      if (player.error && !chimes.active) {
        try { chimes.start(.38); } catch { /* Audio may be blocked on this device. */ }
      }
      sync();
    }
    sync();
    if (player.error && gift.playRequest) fallback();
    player.addEventListener('play', sync);
    player.addEventListener('pause', sync);
    player.addEventListener('error', fallback);
    return () => {
      player.removeEventListener('play', sync);
      player.removeEventListener('pause', sync);
      player.removeEventListener('error', fallback);
    };
  }, [player]);
  function toggle() {
    if (playing) {
      player.pause();
      chimes.stop();
      setPlaying(false);
    } else if (player.error) {
      try { chimes.start(.38); setPlaying(chimes.active); } catch { setPlaying(false); }
    } else {
      player.play().catch(() => setPlaying(chimes.active));
    }
  }
  return { playing, toggle };
}

function HandIcon() {
  return h('svg', { viewBox: '0 0 24 24', width: 23, height: 23, fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.55, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true },
    h('path', { d: 'M8 13V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6.5a1.5 1.5 0 0 1 3 0V12 8a1.5 1.5 0 0 1 3 0v6.5a7.5 7.5 0 0 1-7.5 7.5c-3.7 0-5.1-1.8-6.8-4.7L3 12.6c-1-1.9 1.4-3.4 2.7-1.9L8 13.5' })
  );
}

const gestureTips = [
  {
    action: '张开手掌', result: '星光散开',
    path: 'M10 17V6a2 2 0 0 1 4 0v8-10a2 2 0 0 1 4 0v10-8.5a2 2 0 0 1 4 0V15 9a2 2 0 0 1 4 0v10c0 6-3.5 10.5-9.5 10.5-4.3 0-7-2.4-9-6L4 17.2a2 2 0 0 1 3.2-2.4l2.8 3.1'
  },
  {
    action: '握紧拳头', result: '聚成圣诞树',
    path: 'M7 13V9a2.5 2.5 0 0 1 5 0v3.5V7.2a2.5 2.5 0 0 1 5 0V13 8a2.5 2.5 0 0 1 5 0v3a2.5 2.5 0 0 1 5 0v7c0 4.8-2.7 6.7-4.5 8v2.5H10.2V26c-3-2.3-5.5-5-5.5-9.6A3.4 3.4 0 0 1 8 13h7.8a2.2 2.2 0 0 1 0 4.4h-4.6c2.5 0 4 1.8 4 4M17 13.4a2.5 2.5 0 0 0 5-.4v-2m0 2a2.5 2.5 0 0 0 5 0'
  },
  {
    action: '左右移动手掌', result: '旋转圣诞树',
    path: 'M7 11 2 16l5 5M2 16h28m-5-5 5 5-5 5M10 7c3.3-2.8 8.7-2.8 12 0M10 25c3.3 2.8 8.7 2.8 12 0'
  },
  {
    action: '拇指与食指捏合', result: '抓取照片',
    path: 'M13 12.5V5.8a2 2 0 0 1 4 0v7.7-10a2 2 0 0 1 4 0V14 7a2 2 0 0 1 4 0v10.5C25 24 22.2 29 16 29c-5.5 0-8-2.8-10.8-7.3L3 18c-1.3-2.2 1.6-4.3 3.5-2.4l2.8 2.9c2.7 2.7 6.7-1.7 3.8-4.6L9.7 11a2.2 2.2 0 0 0-3.5 1.6v2.8M13 12.5l-1-2c-2-4-9.5-3.5-9.2 3.4l.1 2.4'
  }
];

function GestureGuide({ onStart, onCancel }) {
  const dialog = useRef(null);
  React.useLayoutEffect(() => {
    const node = dialog.current;
    if (node.showModal) node.showModal();
    else node.setAttribute('open', '');
    return () => node.close?.();
  }, []);

  // Keep the entire viewport in the dialog so a tap never reaches the scene.
  return h('dialog', {
    className: 'guide', ref: dialog, 'aria-labelledby': 'guide-title',
    'aria-describedby': 'guide-tips', 'data-no-burst': '',
    onClick: onStart,
    onCancel: event => { event.preventDefault(); onCancel(); }
  }, h('div', { className: 'guide-card' },
    h('h2', { id: 'guide-title' }, '手势指南'),
    h('ul', { id: 'guide-tips' }, gestureTips.map(({ action, result, path }) =>
      h('li', { key: action },
        h('svg', { viewBox: '0 0 32 32', width: 31, height: 31, fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round',
          strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: path })),
        h('span', null, action),
        h('svg', { viewBox: '0 0 22 10', width: 22, height: 10, fill: 'none',
          stroke: 'currentColor', 'aria-hidden': true },
          h('path', { d: 'M1 5h19m-5-4 5 4-5 4' })),
        h('strong', null, result)
      )
    )),
    h('button', { type: 'button' }, '点击屏幕任意处，开始体验')
  ));
}

// One-way fallback for a lost context or sustained overload. Ignore launch,
// background tabs and isolated long frames such as a camera permission prompt.
function FrameMonitor({ useFrame, ready, onSlow }) {
  const stats = useRef({ first: true, elapsed: 0, slow: 0, count: 0 });
  useFrame(({ gl }, dt) => {
    const sample = stats.current;
    if (sample.first) {
      sample.first = false;
      sample.start = performance.now();
      requestAnimationFrame(() => {
        if (gl.domElement.isConnected && !gl.getContext().isContextLost()) ready();
      });
    }
    if (document.hidden || dt > 1 || performance.now() - sample.start < 2500) {
      sample.elapsed = sample.slow = sample.count = 0;
      return;
    }
    sample.elapsed += dt;
    sample.count++;
    if (sample.elapsed < 3) return;
    sample.slow = sample.count / sample.elapsed < 9 ? sample.slow + 1 : 0;
    sample.elapsed = sample.count = 0;
    if (sample.slow >= 2) {
      sample.slow = 0;
      sample.start = performance.now();
      onSlow();
    }
  });
  return null;
}

function App({ engineRequest, initialMode }) {
  const [engine, setEngine] = useState(null);
  const [rendered, setRendered] = useState(false);
  const [upgraded, setUpgraded] = useState(false);
  const [mode, setMode] = useState(initialMode);
  const lite = mode === 'lite';
  const balanced = mode === 'balanced';
  const economy = balanced || lite || mode === 'preview';
  const flat = mode === '2d';
  const preview = mode === 'preview';
  const renderer = flat || preview ? null : engine;
  const viewport = useRef(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState(gift.formed ? 'FORMED' : 'CHAOS');
  const speed = useRef(0);
  const setSpeed = useCallback(value => { speed.current = value; }, []);
  const [grab, setGrab] = useState(null);
  const [panel, setPanel] = useState(false);
  const [gestureMode, setGestureMode] = useState('off');
  const camera = gestureMode === 'active';
  const guide = gestureMode === 'guide';
  const [status, setStatus] = useState('');
  const [debug, setDebug] = useState(false);
  const debugClicks = useRef(0);
  const hand = useRef(null);
  const grabbed = useRef(null);
  grabbed.current = grab;
  const photos = usePhotos(renderer);
  const music = useMusic();
  const formed = state === 'FORMED';
  const toggleTree = () => setState(value => value === 'FORMED' ? 'CHAOS' : 'FORMED');

  // Activate the guide, camera and local photos independently of the 3D download.
  const ready = useCallback(() => setRendered(true), []);
  useEffect(() => {
    gift.controls.then(() => setOpen(true));
  }, []);
  const fallback = useCallback(() => setMode('preview'), []);
  // Keep the camera, photos, decorations and particle positions in the same scene
  // on the first slowdown. Only persistent overload or context loss needs Canvas 2D.
  const onSlow = useCallback(() => {
    setMode(current => current === 'full' ? 'balanced' : 'preview');
  }, []);
  React.useLayoutEffect(() => {
    if (economy) document.documentElement.classList.add('economy');
  }, [economy]);
  React.useLayoutEffect(() => {
    if (!preview) return;
    gift.loading('圣诞树特效', false);
    gift.resume();
    setRendered(false);
    setUpgraded(false);
  }, [preview]);
  useEffect(() => {
    if (preview || flat) return;
    // The event doesn't bubble. Listen during capture, even during initial setup.
    const canvasArea = viewport.current;
    canvasArea.addEventListener('webglcontextlost', fallback, true);
    return () => canvasArea.removeEventListener('webglcontextlost', fallback, true);
  }, [preview, flat, fallback]);
  useEffect(() => {
    if (preview || flat || rendered) return;
    let active = true;
    const timer = setTimeout(fallback, 45000);
    engineRequest.then(module => {
      if (active) module ? setEngine(module) : fallback();
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [engineRequest, preview, flat, rendered, fallback]);
  useEffect(() => {
    if (!flat || rendered) return;
    const frame = requestAnimationFrame(ready);
    return () => cancelAnimationFrame(frame);
  }, [flat, rendered, ready]);
  React.useLayoutEffect(() => {
    if (!open) return;
    setState(gift.formed ? 'FORMED' : 'CHAOS');
    gift.showControls();
  }, [open]);
  React.useLayoutEffect(() => {
    if (open) gift.formed = formed;
    if (rendered && !preview && !upgraded && grab == null) {
      gift.ready();
      setUpgraded(true);
    }
  }, [open, rendered, upgraded, formed, grab, preview]);
  useEffect(() => {
    if (!open || upgraded || flat) return;
    const images = photos.urls.slice(0,12).map(url => {
      const image = new Image();
      image.src = url;
      return image;
    });
    gift.preview = { images, hand, speed, grabbed, onGrab: setGrab };
    return () => { gift.preview = null; };
  }, [open, upgraded, flat, photos.urls]);
  useEffect(() => {
    if (!upgraded && grab != null && !photos.items[grab]) setGrab(null);
  }, [grab, upgraded, photos.items]);

  const stopCamera = useCallback((message = '') => {
    setGestureMode('off');
    setStatus(message);
    setDebug(false);
    setGrab(null);
  }, []);

  function toggleGestures() {
    if (camera) return stopCamera();
    setPanel(false);
    setStatus('');
    setGestureMode('guide');
    prepareGestures();
  }

  useEffect(() => {
    if (!camera) return;
    const hide = () => { if (document.hidden) stopCamera(); };
    const leave = () => stopCamera();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', leave);
    };
  }, [camera, stopCamera]);

  useEffect(() => {
    if (camera || !status) return;
    const timer = setTimeout(() => setStatus(''), 4000);
    return () => clearTimeout(timer);
  }, [status, camera]);

  useEffect(() => {
    if (!formed) setGrab(null);
  }, [formed]);

  useEffect(() => {
    if (!open || guide) return;
    function keydown(event) {
      if (event.key === 'Escape') {
        setPanel(false);
        setGrab(null);
      }
      if (flat || event.code !== 'Space' || event.defaultPrevented || event.repeat ||
          event.target.closest('button,input,a,[role=button]')) return;
      event.preventDefault();
      toggleTree();
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [open, flat, guide]);

  const scene = flat ? h(FlatTree, { urls: photos.urls }) : !renderer ? null :
    h(SceneBoundary, { onFailure: fallback },
      h(renderer.Canvas, {
        dpr: [1, Math.min(devicePixelRatio || 1, economy ? 1 : mobile ? 1.25 : 1.5)],
        gl: { toneMapping: renderer.toneMapping, antialias: !lite, alpha: false,
          powerPreference: lite ? 'default' : 'high-performance', stencil: false },
        onCreated: ({ gl }) => {
          if (lite) gl.toneMappingExposure = 1.15;
        }
      }, h(renderer.Tree, { sceneState: state, rotationSpeed: speed, photoTextures: photos.textures,
        grabbed: upgraded ? grab : null, onGrab: setGrab, handRef: upgraded ? hand : null, lite, reduceEffects: balanced }),
      h(FrameMonitor, { useFrame: renderer.useFrame, ready, onSlow }))
    );

  const cameraLabel = camera ? '关闭手势和相机' : '开启相机手势控制';
  const musicLabel = music.playing ? '暂停背景音乐' : '播放背景音乐';
  return h('main', null,
    h('div', { className: 'scene', ref: viewport, 'aria-hidden': !open }, scene),
    open && !reducedMotion && mode === 'full' && h(Sparkles),
    open && guide && !flat && h(GestureGuide, {
      onStart: () => setGestureMode('active'),
      onCancel: () => { releasePreparation(); setGestureMode('off'); }
    }),
    open && camera && !flat && h(Gestures, { onGesture: setState, onMove: setSpeed, onStatus: setStatus,
      onStop: stopCamera, hand, grabbed, debug, economy }),
    open && h(React.Fragment, null,
      !flat && h('button', {
        className: 'round hand', title: cameraLabel, 'aria-label': cameraLabel, 'aria-pressed': camera,
        'aria-haspopup': camera ? undefined : 'dialog', onClick: toggleGestures
      }, h(HandIcon)),
      h('p', { className: 'status', role: 'status' }, flat ? '圣诞快乐' : status || (upgraded ? '拖动旋转 · 缩放查看' : '左右拖动 · 旋转圣诞树')),
      h('button', { className: 'round music', title: musicLabel, 'aria-label': musicLabel,
        'aria-pressed': music.playing, onClick: music.toggle },
        music.playing ? h('span', { className: 'pause' }) : '♪'),
      !flat && h('button', { className: 'transform', onClick: toggleTree },
        h('span', { 'aria-hidden': true }, '✧'), formed ? '散开星光' : '聚成圣诞树'),
      h('button', { className: 'round add', 'aria-label': panel ? '收起照片' : '添加照片',
        'aria-expanded': panel, onClick: () => setPanel(value => !value) },
        h('span', { className: 'plus' }),
        photos.items.length > 0 && h('span', { className: 'count' }, photos.items.length)),
      panel && h(PhotoPanel, { photos, flat: flat || !upgraded }),
      camera && h('div', { className: 'debug-toggle', onClick: () => {
        if (++debugClicks.current % 3 === 0) setDebug(value => !value);
      } })
    )
  );
}

async function mount() {
  const boot = window.treeBoot;
  const mode = boot.loading && !supportsWebGL2() ? 'preview' : boot.mode;
  await gift.started;
  createRoot(document.getElementById('root')).render(
    h(SceneBoundary, { onFailure: gift.failed },
      h(App, { engineRequest: boot.engine, initialMode: mode }))
  );
}

mount().catch(error => {
  console.error(error);
  gift.failed();
});
