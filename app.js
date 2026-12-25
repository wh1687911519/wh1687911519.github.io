import {
  React, createRoot, Canvas, toneMapping, supportsWebGL2, requestedMode,
  Envelope, Tree, FlatTree, Sparkles, chimes
} from './scene.js';
import { Gestures } from './gestures.js';
import { PhotoPanel, usePhotos } from './photos.js';

const { createElement: h, useState, useEffect, useCallback, useRef } = React;
const query = new URLSearchParams(location.search);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

class SceneBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function useMusic() {
  const [playing, setPlaying] = useState(false);
  const audio = useRef(null);
  const request = useRef(0);
  function stop() {
    request.current++;
    audio.current?.pause();
    chimes.stop();
    setPlaying(false);
  }
  async function start() {
    const id = ++request.current;
    setPlaying(true);
    for (const format of ['mp3', 'm4a']) {
      const player = audio.current ??= new Audio('./bgm.' + format);
      player.loop = true;
      player.volume = 0.38;
      try {
        await player.play();
        return;
      } catch (error) {
        if (request.current !== id) return;
        if (error.name === 'NotAllowedError') return setPlaying(false);
        player.pause();
        audio.current = null;
      }
    }
    try { chimes.start(0.38); } catch { setPlaying(false); }
  }
  return { playing, start, toggle: playing ? stop : start };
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

function App() {
  const [mode, setMode] = useState(() => {
    const requested = requestedMode();
    return requested === '2d' || !supportsWebGL2() ? '2d' : requested;
  });
  const lite = mode === 'lite';
  const flat = mode === '2d';
  const [phase, setPhase] = useState(query.has('skip') || query.has('form') ? 'done' : 'gift');
  const [state, setState] = useState(query.has('form') ? 'FORMED' : 'CHAOS');
  const [speed, setSpeed] = useState(0);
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
  const photos = usePhotos();
  const music = useMusic();
  const open = phase === 'done';
  const formed = state === 'FORMED';
  const toggleTree = () => setState(value => value === 'FORMED' ? 'CHAOS' : 'FORMED');

  function unwrap() {
    if (phase !== 'gift') return;
    music.start();
    if (reducedMotion) {
      setState('FORMED');
      setPhase('done');
      return;
    }
    setPhase('opening');
    setTimeout(() => setPhase('fading'), 1300);
    setTimeout(() => setState('FORMED'), 1450);
    setTimeout(() => setPhase('done'), 2750);
  }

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

  const scene = flat ? h(FlatTree, { urls: photos.urls }) :
    h(SceneBoundary, { onFailure: () => { stopCamera(); setMode('2d'); } },
      h(Canvas, {
        dpr: [1, Math.min(devicePixelRatio || 1, lite ? 1.25 : 1.5)],
        gl: { toneMapping, antialias: !lite, powerPreference: 'high-performance',
          stencil: false, preserveDrawingBuffer: lite },
        onCreated: ({ gl }) => { if (lite) gl.toneMappingExposure = 1.15; }
      }, h(Tree, { sceneState: state, rotationSpeed: speed, photoTextures: photos.textures,
        grabbed: grab, onGrab: setGrab, handRef: hand, lite }))
    );

  const cameraLabel = camera ? '关闭手势和相机' : '开启相机手势控制';
  const musicLabel = music.playing ? '暂停背景音乐' : '播放背景音乐';
  return h('main', null,
    h('div', { className: 'scene', 'aria-hidden': !open }, scene),
    !open && h(Envelope, { phase, onOpen: unwrap }),
    open && !reducedMotion && h(Sparkles),
    open && guide && !flat && h(GestureGuide, {
      onStart: () => setGestureMode('active'),
      onCancel: () => setGestureMode('off')
    }),
    open && camera && !flat && h(Gestures, { onGesture: setState, onMove: setSpeed, onStatus: setStatus,
      onStop: stopCamera, hand, grabbed, debug }),
    open && h(React.Fragment, null,
      !flat && h('button', {
        className: 'round hand', title: cameraLabel, 'aria-label': cameraLabel, 'aria-pressed': camera,
        'aria-haspopup': camera ? undefined : 'dialog', onClick: toggleGestures
      }, h(HandIcon)),
      h('p', { className: 'status', role: 'status' }, flat ? '圣诞快乐' : status || '拖动旋转 · 缩放查看'),
      h('button', { className: 'round music', title: musicLabel, 'aria-label': musicLabel,
        'aria-pressed': music.playing, onClick: music.toggle },
        music.playing ? h('span', { className: 'pause' }) : '♪'),
      !flat && h('button', { className: 'transform', onClick: toggleTree },
        h('span', { 'aria-hidden': true }, '✧'), formed ? '散开星光' : '聚成圣诞树'),
      h('button', { className: 'round add', 'aria-label': panel ? '收起照片' : '添加照片',
        'aria-expanded': panel, onClick: () => setPanel(value => !value) },
        h('span', { className: 'plus' }),
        photos.items.length > 0 && h('span', { className: 'count' }, photos.items.length)),
      panel && h(PhotoPanel, { photos, flat }),
      camera && h('div', { className: 'debug-toggle', onClick: () => {
        if (++debugClicks.current % 3 === 0) setDebug(value => !value);
      } })
    )
  );
}

createRoot(document.getElementById('root')).render(h(React.StrictMode, null, h(App)));
