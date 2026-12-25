import { React } from './core.js?v=mobile1';

const { createElement: h, useRef, useEffect } = React;
const assets = './hand-v1';
let preparation;
let initializing = Promise.resolve();

// Immutable copies of the public assets in hand-v1. Never send camera data or
// photos to a mirror. Verify the complete bytes before caching or running them.
const revision = 'af33a52dda23f19285eb6ec22b0dac6afadc44e6';
const mirrors = ['cdn', 'fastly'].map(host =>
  `https://${host}.jsdelivr.net/gh/wh1687911519/wh1687911519.github.io@${revision}/hand-v1/`);
const manifest = {
  'gesture_recognizer.task.gz': [6320973, 'tD0GVG6s9EjHlY9YeMtIJy9Ms6Z/LpvD3TJbnvEFP4I='],
  'vision_wasm_internal.wasm.gz': [2648452, 'VZymqWlKbfNVWBpYiglqGKFvQ6h+NxxKg6G8ff1O5Zk='],
  'vision_wasm_nosimd_internal.wasm.gz': [2644506, '8KH0QzGvNEvDMC2RVa6T6vaKQtvOUToPnp/j71wv6XM='],
  'vision_wasm_internal.js': [205745, 'anNgKhRIQpdpDmnXFuaDNBtipf3o9d69543iZRy2m74='],
  'vision_wasm_nosimd_internal.js': [205752, '7OmsH0G5M0CwhoJRTKKRQx/3CEyFjK9kVeZbDGw+txc=']
};

async function verified(bytes, hash) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return btoa(String.fromCharCode(...new Uint8Array(digest))) === hash;
}

// Bound concurrency on phones and retry just a stalled range on the next route.
async function downloadParts(name, size, signal, report) {
  const data = new Uint8Array(size);
  const step = 768 * 1024;
  let next = 0, received = 0, failed = false;
  async function worker() {
    while (!failed && next < size && !signal.aborted) {
      const start = next;
      next += step;
      const end = Math.min(next, size);
      for (const base of [...mirrors, assets + '/']) {
        const part = new AbortController();
        const abort = () => part.abort();
        signal.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(abort, 12000);
        try {
          const headers = size > step ? { Range: `bytes=${start}-${end - 1}` } : {};
          const response = await fetch(base + name, { headers, signal: part.signal,
            credentials: 'omit', referrerPolicy: 'no-referrer' });
          if (!response.ok || (size > step && response.status !== 206)) throw new Error('Range unavailable');
          const chunk = await response.arrayBuffer();
          if (chunk.byteLength !== end - start) throw new Error('Incomplete range');
          data.set(new Uint8Array(chunk), start);
          received += chunk.byteLength;
          report(received);
          break;
        } catch (error) {
          if (signal.aborted || base === assets + '/') {
            failed = true;
            throw error;
          }
        } finally {
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          part.abort();
        }
      }
    }
  }
  await Promise.all(Array.from({ length: size > 3000000 ? 3 : 2 }, worker));
  if (signal.aborted || received !== size) throw new Error('Interrupted download');
  return data;
}

async function asset(path, signal, progress) {
  const name = path.split('/').pop();
  const [size, hash] = manifest[name];
  const report = received => {
    progress.received[name] = received;
    const total = Object.values(progress.received).reduce((n, bytes) => n + bytes, 0);
    if (!progress.total) return;
    const percent = Math.floor(100 * total / progress.total);
    if (percent !== progress.percent) {
      progress.percent = percent;
      progress.update?.(percent);
    }
  };
  let cache;
  try {
    cache = await caches.open('christmas-hand-v1');
    const hit = await cache.match(path);
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer());
      if (await verified(bytes, hash)) { report(size); return bytes; }
    }
  } catch { /* Private browsing may disable persistent storage. */ }
  if (signal.aborted) throw new Error('Cancelled');
  if (location.hostname === 'wh1687911519.github.io' && window.crypto?.subtle) {
    try {
      const bytes = await downloadParts(name, size, signal, report);
      if (await verified(bytes, hash)) {
        cache?.put(path, new Response(bytes)).catch(() => {});
        return bytes;
      }
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  // Hosts without range support can serve the original files directly.
  const response = await fetch(path, { cache: 'force-cache', signal });
  if (!response.ok) throw new Error('Download failed: ' + response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (window.crypto?.subtle && !await verified(bytes, hash)) throw new Error('Invalid asset');
  report(size);
  return bytes;
}

async function decompress(path, signal, progress) {
  const bytes = await asset(path, signal, progress);
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }
  const { gunzipSync } = await import('./hand-v1/fflate.js');
  return gunzipSync(bytes).buffer;
}

// Use the same SIMD feature probe as the bundled MediaPipe FilesetResolver.
// This allows the model, selected runtime and JS library to start together.
async function resources(signal, progress) {
  const probe = new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]);
  const variant = WebAssembly.validate(probe) ? 'vision_wasm_internal' : 'vision_wasm_nosimd_internal';
  const model = 'gesture_recognizer.task.gz';
  const binary = variant + '.wasm.gz';
  const script = variant + '.js';
  progress.total = manifest[model][0] + manifest[binary][0] + manifest[script][0];
  const [vision, buffer, bytes, loader] = await Promise.all([
    window.treeBoot.loadVision(),
    decompress(assets + '/' + model, signal, progress),
    decompress(assets + '/' + binary, signal, progress),
    asset(assets + '/' + script, signal, progress)
  ]);
  return { vision, modelAssetBuffer: new Uint8Array(buffer),
    wasm: new Blob([bytes], { type: 'application/wasm' }),
    loader: new Blob([loader], { type: 'text/javascript' }) };
}

// Warming the guide never opens a camera. Reuse one request across quick toggles.
export function prepareGestures() {
  if (!preparation) {
    const controller = new AbortController();
    const progress = { total: 0, received: {} };
    const timeout = setTimeout(() => controller.abort(), 120000);
    const request = { controller, progress };
    const cancelled = new Promise(resolve => {
      controller.signal.addEventListener('abort', () => resolve(null), { once: true });
    });
    request.ready = Promise.race([resources(controller.signal, progress), cancelled]).catch(() => {
      controller.abort();
      return null;
    }).finally(() => {
      clearTimeout(timeout);
      if (controller.signal.aborted && preparation === request) preparation = null;
    });
    preparation = request;
  }
  return preparation;
}

export function releasePreparation() {
  preparation?.controller.abort();
  preparation = null;
}

// The MediaPipe loader uses a global factory. Serialize construction if the
// control is toggled twice while WebAssembly is still starting up.
function createDetector(resources, economy, cancelled) {
  const start = async () => {
    if (cancelled()) return;
    const { vision, loader, wasm, modelAssetBuffer } = resources;
    const url = URL.createObjectURL(wasm);
    const paths = { wasmLoaderPath: URL.createObjectURL(loader), wasmBinaryPath: url };
    const create = delegate => vision.GestureRecognizer.createFromOptions(paths, {
      baseOptions: { modelAssetBuffer, delegate }, runningMode: 'VIDEO', numHands: 1
    });
    try {
      if (economy) return await create('CPU');
      try { return await create('GPU'); }
      catch (error) {
        if (cancelled()) return;
        return await create('CPU');
      }
    } finally {
      URL.revokeObjectURL(paths.wasmLoaderPath);
      URL.revokeObjectURL(url);
    }
  };
  const result = initializing.then(start);
  initializing = result.then(() => {}, () => {});
  return result;
}

// Smooth the pinch distance relative to palm size so moving closer to
// the camera doesn't grab or drop a photo. Keep the original thresholds.
function trackHands({ onMove, onGesture, hand, grabbed }) {
  let pinching = false, distance = 0, reach = 0, frames = 0, released = 0;
  return (result, now) => {
    const points = result.landmarks[0];
    if (!points) {
      pinching = false;
      frames = distance = reach = 0;
      hand.current = null;
      onMove(0);
      return;
    }
    const gesture = result.gestures[0]?.[0];
    const sign = gesture?.score > 0.4 ? gesture.categoryName : '';
    const fist = sign === 'Closed_Fist';
    if (grabbed.current != null) {
      if (sign === 'Open_Palm' && gesture.score > 0.55) {
        pinching = false;
        frames = 0;
      }
    } else if (sign === 'Open_Palm' || fist) {
      onGesture(fist ? 'FORMED' : 'CHAOS');
    }

    const speed = (0.5 - points[0].x) * 0.15;
    onMove(Math.abs(speed) > 0.01 ? speed : 0);
    const length = (a,b) => Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y);
    const palm = length(0,9) || 0.001;
    const smooth = (prev, value) => prev ? prev * 0.6 + value * 0.4 : value;
    distance = smooth(distance, length(4,8) / palm);
    reach = smooth(reach, length(8,0) / palm);
    if (pinching) {
      frames = distance > 0.74 || reach < 1.02 || fist ? frames + 1 : 0;
      if (frames >= 2) {
        pinching = false;
        frames = 0;
        released = now;
      }
    } else {
      frames = distance < 0.55 && reach > 1.15 && !fist && now - released > 250 ? frames + 1 : 0;
      if (frames >= 3) {
        pinching = true;
        frames = 0;
      }
    }
    hand.current = {
      x: 1 - (points[4].x + points[8].x) / 2,
      y: (points[4].y + points[8].y) / 2,
      pinch: pinching
    };
  };
}

// Mount only after the visitor chooses hand control. A late permission
// response must release its stream even if the control is already off.
export function Gestures({ onGesture, onMove, onStatus, onStop, hand, grabbed, debug, economy }) {
  const video = useRef(null);
  const overlay = useRef(null);
  // Keep the same camera stream if the scene switches to its fallback.
  const budget = useRef(economy);
  budget.current = economy;
  useEffect(() => {
    const player = video.current;
    let GestureRecognizer, DrawingUtils;
    const track = trackHands({ onGesture, onMove, hand, grabbed });
    let stopped = false, detector, stream, frame, previous = 0, lastTime = -1, drawing;
    const loading = (active, percent) => window.gift.loading('手势识别', active, percent);

    function stop() {
      if (stopped) return;
      stopped = true;
      loading(false);
      releasePreparation();
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach(track => track.stop());
      player.srcObject = null;
      hand.current = null;
      onMove(0);
      detector?.close();
    }

    function sample(now) {
      if (stopped) return;
      if (now - previous >= (budget.current ? 80 : 48) && player.readyState >= 2 &&
          player.videoWidth && player.currentTime !== lastTime) {
        lastTime = player.currentTime;
        previous = now;
        try {
          const result = detector.recognizeForVideo(player, now);
          track(result, now);
          const canvas = overlay.current;
          if (canvas) {
            if (canvas.width !== player.videoWidth || canvas.height !== player.videoHeight) {
              canvas.width = player.videoWidth;
              canvas.height = player.videoHeight;
            }
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            drawing ??= new DrawingUtils(ctx);
            for (const points of result.landmarks) {
              drawing.drawConnectors(points, GestureRecognizer.HAND_CONNECTIONS, { color: '#FFD700', lineWidth: 2 });
              drawing.drawLandmarks(points, { color: '#FF0000', lineWidth: 1 });
            }
          } else {
            drawing = null;
          }
        } catch {
          onStop('手势不可用，可拖动旋转');
          return;
        }
      }
      frame = requestAnimationFrame(sample);
    }

    async function setupDetector() {
      const request = prepareGestures();
      request.progress.update = percent => { if (!stopped) loading(true, percent); };
      request.progress.update(request.progress.percent);
      const prepared = await request.ready;
      if (stopped) return;
      if (!prepared) throw new Error('Gesture files unavailable');
      ({ GestureRecognizer, DrawingUtils } = prepared.vision);
      detector = await createDetector(prepared, budget.current, () => stopped);
      if (stopped) return detector?.close();
      loading(false);
      releasePreparation();
    }

    async function setupCamera() {
      const video = { facingMode: 'user', width: { ideal: budget.current ? 480 : 640 },
        height: { ideal: budget.current ? 360 : 480 }, frameRate: { ideal: budget.current ? 15 : 24 } };
      stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      if (stopped) return stream.getTracks().forEach(track => track.stop());
      stream.getVideoTracks()[0].onended = () => { if (!stopped) onStop('相机已关闭'); };
      player.srcObject = stream;
      onStatus('左右拖动 · 旋转圣诞树');
      await player.play();
    }

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        onStop('无法使用相机，可拖动旋转');
        return;
      }
      loading(true);
      onStatus('请允许使用相机');
      try {
        await Promise.all([setupDetector(), setupCamera()]);
        if (stopped) return;
        onStatus('左右移手 · 旋转圣诞树');
        frame = requestAnimationFrame(sample);
      } catch (error) {
        if (stopped) return;
        stop();
        const denied = ['NotAllowedError','NotFoundError','NotReadableError'].includes(error.name);
        onStop(denied ? '相机未开启，可拖动旋转' : '手势不可用，可拖动旋转');
      }
    }
    start();
    return stop;
  }, [onGesture, onMove, onStatus, onStop, hand, grabbed]);

  return h(React.Fragment, null,
    h('video', { ref: video, muted: true, playsInline: true, 'aria-hidden': true, className: debug ? 'debug' : 'camera' }),
    debug && h('canvas', { ref: overlay, className: 'debug' })
  );
}
