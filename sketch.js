let predictions = [];
let img = null;
let fileInput;
let videoEl;

let pixelMix = 1;
let targetPixelMix = 1;
let brightnessAmt = 0.55;
let targetBrightnessAmt = 0.55;
let thresholdOn = false;
let pinchWasOn = false;
let toggleCooldown = 0;

const MIN_CELL = 2;
const MAX_CELL = 45;

let audioCtx = null;
let lastBrightness = 0.55;
const BRIGHT_THRESHOLD = 0.02;
let lastCell = 0;
const CELL_THRESHOLD = 1.0;

function setup() {
  createCanvas(windowWidth, windowHeight);

  videoEl = document.createElement("video");
  videoEl.width = 640;
  videoEl.height = 480;
  videoEl.autoplay = true;
  videoEl.style.display = "none";
  document.body.appendChild(videoEl);

  navigator.mediaDevices.getUserMedia({ video: true }).then((stream) => {
    videoEl.srcObject = stream;
  });

  fileInput = createFileInput(handleFile);
  fileInput.position(-9999, -9999);

  const hands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
  });
  hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 1,
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.7,
  });
  hands.onResults((results) => {
    predictions = results.multiHandLandmarks
      ? results.multiHandLandmarks.map((lms) => ({ landmarks: lms }))
      : [];
  });

  const camera = new Camera(videoEl, {
    onFrame: async () => { await hands.send({ image: videoEl }); },
    width: 640, height: 480,
  });
  camera.start();
}

// 첫 클릭/터치 시 Web Audio API 초기화
function keyPressed() {
  if (key === 'u' || key === 'U') {
    fileInput.elt.click();
  }
  // F키로 풀스크린 토글
  if (key === 'f' || key === 'F') {
    let el = document.documentElement;
    if (!document.fullscreenElement) {
      el.requestFullscreen && el.requestFullscreen();
    } else {
      document.exitFullscreen && document.exitFullscreen();
    }
  }
}

function mousePressed() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  // 묵음 버퍼로 브라우저 unlock 강제
  let buf = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
  let src = audioCtx.createBufferSource();
  src.buffer = buf;
  src.connect(audioCtx.destination);
  src.start(0);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  if (img) img.resize(width, height);
}

function handleFile(file) {
  if (file.type === "image") {
    loadImage(file.data, (loaded) => {
      img = loaded;
      img.resize(width, height);
    });
  }
}

function draw() {
  background(0);

  if (!img) {
    fill(255);
    textSize(14);
    textAlign(LEFT, TOP);
    text(
      "Upload an image (top-left).\nLeft hand: open=original, fist=pixelated\nRight hand: open=low brightness, fist=high\nRight hand pinch toggles THRESHOLD\n(MIRROR MODE ON)",
      12, 60
    );
      return;
  }

  updateHandsMirrored();

  pixelMix      = lerp(pixelMix,      targetPixelMix,      0.08);
  brightnessAmt = lerp(brightnessAmt, targetBrightnessAmt, 0.08);

  let cell = lerp(MIN_CELL, MAX_CELL, pixelMix);

  // 셀 크기 변화 → 틱 소리
  if (abs(cell - lastCell) >= CELL_THRESHOLD) {
    playTick(cell);
    lastCell = cell;
  }

  // 밝기 변화 → 연속 슈우욱 소리
  if (abs(brightnessAmt - lastBrightness) >= BRIGHT_THRESHOLD) {
    playBrightnessTone(brightnessAmt);
    lastBrightness = brightnessAmt;
  }

  push();
  translate(width, 0);
  scale(-1, 1);
  drawPixelLayer(cell, brightnessAmt);
  pop();

  if (thresholdOn) filter(THRESHOLD, 0.5);



}

// Web Audio API로 짧은 틱 소리
function playTick(cell) {
  if (!audioCtx) return;
  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();

  osc.connect(gain);
  gain.connect(audioCtx.destination);

  // 셀 작을수록 고음, 클수록 저음
  osc.frequency.value = map(cell, MIN_CELL, MAX_CELL, 1800, 150);
  osc.type = 'sine';

  let now = audioCtx.currentTime;
  gain.gain.setValueAtTime(0.25, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08); // 80ms 짧게

  osc.start(now);
  osc.stop(now + 0.08);
}

// 오른손 — 버블 소리 (brightness 높을수록 빠르고 높은 버블)
let bubbleInterval = null;

function playBrightnessTone(brightness) {
  if (!audioCtx) return;

  // 기존 버블 인터벌 정리
  if (bubbleInterval) clearInterval(bubbleInterval);

  // brightness 0.15~0.95 → 버블 간격 300ms~60ms, 주파수 150~900Hz
  let interval = Math.floor(map(brightness, 0.15, 0.95, 280, 55));
  let baseFreq = map(brightness, 0.15, 0.95, 60, 350);

  // 짧게 버블 여러 개 터뜨리고 멈춤
  let count = 0;
  let maxCount = Math.floor(map(brightness, 0.15, 0.95, 2, 5));

  bubbleInterval = setInterval(() => {
    if (count >= maxCount || !audioCtx) {
      clearInterval(bubbleInterval);
      bubbleInterval = null;
      return;
    }
    spawnBubble(baseFreq * (0.85 + Math.random() * 0.35));
    count++;
  }, interval);
}

function spawnBubble(freq) {
  if (!audioCtx) return;
  let now = audioCtx.currentTime;
  let dur = 0.08 + Math.random() * 0.06;

  let osc = audioCtx.createOscillator();
  let gain = audioCtx.createGain();

  osc.type = 'sine';
  // 버블 특유의 피치 업 슬라이드
  osc.frequency.setValueAtTime(freq * 0.6, now);
  osc.frequency.exponentialRampToValueAtTime(freq, now + dur * 0.4);
  osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + dur);

  gain.gain.setValueAtTime(0.0, now);
  gain.gain.linearRampToValueAtTime(0.07, now + dur * 0.1);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.01);
}

function getLM(hand, idx) {
  const lm = hand.landmarks[idx];
  return { x: lm.x * 640, y: lm.y * 480 };
}

function updateHandsMirrored() {
  if (toggleCooldown > 0) toggleCooldown--;

  let leftHand = null, rightHand = null;
  for (let p of predictions) {
    let wrist = getLM(p, 0);
    if (wrist.x > 320) leftHand = p;
    else rightHand = p;
  }

  if (leftHand) {
    let open = handOpenness01(leftHand);
    targetPixelMix = constrain(1 - open, 0, 1);
  }
  if (rightHand) {
    let open = handOpenness01(rightHand);
    targetBrightnessAmt = constrain(map(open, 1, 0, 0.15, 0.95), 0, 1);
    let pinchOn = isPinching(rightHand);
    if (pinchOn && !pinchWasOn && toggleCooldown === 0) {
      thresholdOn = !thresholdOn;
      toggleCooldown = 18;
    }
    pinchWasOn = pinchOn;
  } else {
    pinchWasOn = false;
  }
}

function handOpenness01(hand) {
  const wrist    = getLM(hand, 0);
  const midTip   = getLM(hand, 12);
  const indexMcp = getLM(hand, 5);
  const pinkyMcp = getLM(hand, 17);
  const palmWidth = dist(indexMcp.x, indexMcp.y, pinkyMcp.x, pinkyMcp.y);
  const reach     = dist(wrist.x, wrist.y, midTip.x, midTip.y);
  return constrain(map(reach / max(1, palmWidth), 1.2, 2.6, 0, 1), 0, 1);
}

function isPinching(hand) {
  const thumb    = getLM(hand, 4);
  const index    = getLM(hand, 8);
  const indexMcp = getLM(hand, 5);
  const pinkyMcp = getLM(hand, 17);
  const palmWidth = max(1, dist(indexMcp.x, indexMcp.y, pinkyMcp.x, pinkyMcp.y));
  return dist(thumb.x, thumb.y, index.x, index.y) / palmWidth < 0.32;
}

function drawPixelLayer(cell, brightnessAmt) {
  push();
  noStroke();
  ellipseMode(CORNER);
  img.loadPixels();
  for (let x = 0; x < width; x += cell) {
    for (let y = 0; y < height; y += cell) {
      let sx  = constrain(floor(x + cell / 2), 0, width - 1);
      let sy  = constrain(floor(y + cell / 2), 0, height - 1);
      let idx = (sx + sy * width) * 4;
      let r = img.pixels[idx];
      let g = img.pixels[idx + 1];
      let b = img.pixels[idx + 2];
      let bright   = (r + g + b) / 3;
      let drawSize = map(bright, 0, 255,
        cell * (1 - brightnessAmt) * 0.85,
        cell * (1 + brightnessAmt) * 0.85);
      fill(r, g, b, 255);
      ellipse(x, y, drawSize, drawSize);
    }
  }
  pop();
}

function drawHUD(cell) {
  push();
  fill(0, 170);
  rect(0, height - 62, width, 62);
  fill(255);
  textSize(13);
  textAlign(LEFT, CENTER);
  text(
    `MIRROR ON | Left -> PixelMix: ${pixelMix.toFixed(2)} (cell ${cell.toFixed(1)})   |   Right -> BrightnessAmt: ${brightnessAmt.toFixed(2)}   |   Threshold: ${thresholdOn ? "ON" : "OFF"} (Right pinch)`,
    12, height - 28
  );
  pop();
}

function drawHandDotsMirrored() {
  push();
  noStroke();
  fill(255, 100, 100);
  for (let p of predictions) {
    for (let i = 0; i < p.landmarks.length; i++) {
      let lm = p.landmarks[i];
      circle((1 - lm.x) * width, lm.y * height, 8);
    }
  }
  pop();
}