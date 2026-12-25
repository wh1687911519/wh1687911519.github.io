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
  const [camera, setCamera] = useState(false);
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
    setCamera(false);
    setStatus(message);
    setDebug(false);
    setGrab(null);
  }, []);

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
    if (!open) return;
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
  }, [open, flat]);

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
    open && camera && !flat && h(Gestures, { onGesture: setState, onMove: setSpeed, onStatus: setStatus,
      onStop: stopCamera, hand, grabbed, debug }),
    open && h(React.Fragment, null,
      !flat && h('button', {
        className: 'round hand', title: cameraLabel, 'aria-label': cameraLabel, 'aria-pressed': camera,
        onClick: () => camera ? stopCamera() : setCamera(true)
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
