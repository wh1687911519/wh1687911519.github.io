import { React } from './core.js?v=mobile1';

const { createElement: h, useRef, useEffect } = React;
const assets = './hand-v1';
let preparation;
let initializing = Promise.resolve();

// The model and the selected WebAssembly file are the two large transfers.
// Report only measured download progress. Older browsers can omit stream APIs.
async function decompress(path, signal, progress) {
  const response = await fetch(path, { cache: 'force-cache', signal });
  if (!response.ok) throw new Error('Download failed: ' + response.status);
  let stream = response.body;
  if (response.headers.get('Content-Encoding') === 'gzip') return response.arrayBuffer();
  const length = Number(response.headers.get('Content-Length'));
  if (stream?.pipeThrough && length && typeof TransformStream !== 'undefined') {
    progress.total += length;
    progress.files++;
    stream = stream.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        progress.received += chunk.byteLength;
        if (progress.files === 2) {
          const percent = Math.floor(100 * progress.received / progress.total);
          if (progress.percent !== percent) {
            progress.percent = percent;
            progress.update?.(percent);
          }
        }
        controller.enqueue(chunk);
      }
    }));
  }
  if (stream?.pipeThrough && typeof DecompressionStream !== 'undefined') {
    return new Response(stream.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  // Older phones use the same local, compressed assets.
  const { gunzipSync } = await import('./hand-v1/fflate.js');
  const data = await (stream ? new Response(stream) : response).arrayBuffer();
  return gunzipSync(new Uint8Array(data)).buffer;
}

async function resources(signal, progress) {
  const library = import('./vision.js?v=mobile1');
  const model = decompress(assets + '/gesture_recognizer.task.gz', signal, progress);
  const runtime = library.then(async vision => {
    const files = await vision.FilesetResolver.forVisionTasks(assets);
    if (!document.querySelector('link[href="' + files.wasmLoaderPath + '"]')) {
      const preload = document.createElement('link');
      preload.rel = 'preload';
      preload.as = 'script';
      preload.crossOrigin = 'anonymous';
      preload.href = files.wasmLoaderPath;
      document.head.appendChild(preload);
    }
    const bytes = await decompress(files.wasmBinaryPath + '.gz', signal, progress);
    return { files, wasm: new Blob([bytes], { type: 'application/wasm' }) };
  });
  const [vision, buffer, { files, wasm }] = await Promise.all([library, model, runtime]);
  return { vision, files, wasm, modelAssetBuffer: new Uint8Array(buffer) };
}

// Warming the guide never opens a camera. Reuse one request across quick toggles.
export function prepareGestures() {
  if (!preparation) {
    const controller = new AbortController();
    const progress = { files: 0, total: 0, received: 0 };
    const timeout = setTimeout(() => controller.abort(), 120000);
    const request = { controller, progress };
    request.ready = resources(controller.signal, progress).catch(() => {
      controller.abort();
      if (preparation === request) preparation = null;
      return null;
    }).finally(() => clearTimeout(timeout));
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
    const { vision, files, wasm, modelAssetBuffer } = resources;
    const url = URL.createObjectURL(wasm);
    const paths = { ...files, wasmBinaryPath: url };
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
