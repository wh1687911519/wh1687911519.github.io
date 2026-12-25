import { React } from './core.js?v=mobile1';

const { createElement: h, useRef, useEffect } = React;
const wasm = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm';
const model = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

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
export function Gestures({ onGesture, onMove, onStatus, onStop, hand, grabbed, debug }) {
  const video = useRef(null);
  const overlay = useRef(null);
  useEffect(() => {
    const player = video.current;
    let GestureRecognizer, DrawingUtils;
    const track = trackHands({ onGesture, onMove, hand, grabbed });
    let stopped = false, detector, stream, frame, previous = 0, drawing;

    function stop() {
      if (stopped) return;
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach(track => track.stop());
      player.srcObject = null;
      hand.current = null;
      onMove(0);
      detector?.close();
    }

    function sample(now) {
      if (stopped) return;
      if (now - previous >= 32 && player.readyState >= 2 && player.videoWidth) {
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

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        onStop('无法使用相机，可拖动旋转');
        return;
      }
      try {
        onStatus('正在加载手势识别…');
        const vision = await import('./vision.js?v=mobile1');
        if (stopped) return;
        ({ GestureRecognizer, DrawingUtils } = vision);
        const files = await vision.FilesetResolver.forVisionTasks(wasm);
        if (stopped) return;
        detector = await GestureRecognizer.createFromOptions(files, {
          baseOptions: { modelAssetPath: model, delegate: 'GPU' },
          runningMode: 'VIDEO', numHands: 1
        });
        if (stopped) return detector.close();
        onStatus('请允许使用相机');
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (stopped) return stream.getTracks().forEach(track => track.stop());
        stream.getVideoTracks()[0].onended = () => { if (!stopped) onStop('相机已关闭'); };
        player.srcObject = stream;
        await player.play();
        if (stopped) return;
        onStatus('左右移手 · 旋转圣诞树');
        frame = requestAnimationFrame(sample);
      } catch {
        if (!stopped) onStop(detector ? '相机未开启，可拖动旋转' : '手势不可用，可拖动旋转');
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
