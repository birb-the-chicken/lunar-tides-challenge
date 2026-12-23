const canvas = document.getElementById('tideCanvas');
const ctx = canvas.getContext('2d');
const phaseSlider = document.getElementById('phase-slider');
const distSlider = document.getElementById('dist-slider');
const phaseDesc = document.getElementById('phase-desc');
const distDesc = document.getElementById('dist-desc');
const levelVal = document.getElementById('level-val');
const scoreVal = document.getElementById('score-val');
const matchVal = document.getElementById('match-val');
const messageBox = document.getElementById('message-box');
const lockBtn = document.getElementById('lock-btn');
const soundBtn = document.getElementById('sound-btn');

let level = 1;
let score = 0;
let t = 0;
let targetAmp = 0.85;
let currentMatch = 0;
let currentMatchAmplitude = 0;
let audioCtx = null;
let soundEnabled = false;
let windStrength = 0;
let windTarget = 0;
let windTimer = 0;
let windDrift = 0;
let gustTimer = 180;
let gustLeft = 0;
let gustDir = 1;
let gustPower = 0;
let pendingGustSplash = false;
let holdFrames = 0;

let moonX = 0;
let moonY = 0;
let dragging = false;
let hovering = false;
let hasDragged = false;
let dragStartX = 0;
let dragStartY = 0;
const SKY_LIMIT = 120;
const MOON_Y_MIN = 38;
const MOON_Y_RANGE = 40;

const MAX_DIFF = 0.5;
const PASS_PCT = 75;

const particles = [];
const MAX_PARTICLES = 220;
const rockPrevY = [];
const rockSplashCool = [];
const crabMood = [];
const crabHappy = [];
const crabWet = [];
const crabWiggle = [];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
  }
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

if (soundBtn) {
  soundBtn.addEventListener('click', () => {
    initAudio();
    soundEnabled = !soundEnabled;
    soundBtn.textContent = 'Sound: ' + (soundEnabled ? 'On' : 'Off');
  });
}

function playAmbientTone() {
  if (!soundEnabled || !audioCtx) return;
  try {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    const phase = parseFloat(phaseSlider.value);
    osc.frequency.setValueAtTime(100 + phase * 150, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.03, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.4);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.4);
  } catch (e) {}
}

function playChirp() {
  if (!soundEnabled || !audioCtx) return;
  try {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const now = audioCtx.currentTime;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, now);
    osc.frequency.exponentialRampToValueAtTime(2400, now + 0.08);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  } catch (e) {}
}

function playGustWhoosh(dir) {
  if (!soundEnabled || !audioCtx) return;
  try {
    const len = Math.floor(audioCtx.sampleRate * 0.9);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    const filt = audioCtx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.Q.value = 0.8;
    const now = audioCtx.currentTime;
    filt.frequency.setValueAtTime(dir > 0 ? 300 : 900, now);
    filt.frequency.linearRampToValueAtTime(dir > 0 ? 900 : 300, now + 0.9);
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.05, now + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    src.connect(filt);
    filt.connect(gain);
    gain.connect(audioCtx.destination);
    src.start(now);
    src.stop(now + 0.9);
  } catch (e) {}
}

function updateTarget() {
  const targets = [0.85, 1.25, 0.45, 1.1, 0.65, 1.4];
  targetAmp = targets[(level - 1) % targets.length];
}
updateTarget();

function updateDescriptions(playSound) {
  const phase = parseFloat(phaseSlider.value);
  const dist = parseFloat(distSlider.value);
  if (phase === 0) phaseDesc.textContent = 'New Moon';
  else if (phase === 0.5) phaseDesc.textContent = 'Quarter Moon';
  else if (phase === 1) phaseDesc.textContent = 'Full Moon';
  else phaseDesc.textContent = Math.round(phase * 100) + '%';
  distDesc.textContent = dist + 'x';
  if (playSound) playAmbientTone();
}

phaseSlider.addEventListener('input', () => updateDescriptions(true));
distSlider.addEventListener('input', () => updateDescriptions(true));
updateDescriptions(false);

function calculateMatch(currentAmp) {
  const diff = Math.abs(currentAmp - targetAmp);
  return Math.max(0, Math.min(100, Math.round((1 - diff / MAX_DIFF) * 100)));
}

function waterY(x, amp) {
  const ph = t + windDrift;
  return 150 - amp * 35 * Math.sin(x * 0.02 + ph) - Math.cos(x * 0.01 + ph * 0.4) * 8;
}

function targetWaterY(x) {
  return waterY(x, targetAmp);
}

function rockDrowned(rx, amp) {
  return amp > targetAmp && waterY(rx, amp) < targetWaterY(rx) - 2;
}

function moonPosFromSliders() {
  const p = parseFloat(phaseSlider.value);
  const d = parseFloat(distSlider.value);
  moonX = 130 + p * (canvas.width - 170);
  moonY = MOON_Y_MIN + (d - 0.5) * MOON_Y_RANGE;
}

function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * canvas.width / r.width,
    y: (e.clientY - r.top) * canvas.height / r.height
  };
}

function setMoonFromPoint(pt) {
  const p = clamp((pt.x - 130) / (canvas.width - 170), 0, 1);
  const d = 0.5 + clamp((pt.y - MOON_Y_MIN) / MOON_Y_RANGE, 0, 1);
  phaseSlider.value = p.toFixed(2);
  distSlider.value = d.toFixed(2);
  updateDescriptions(false);
}

canvas.style.touchAction = 'none';
canvas.style.cursor = 'grab';

canvas.addEventListener('pointerdown', (e) => {
  const pt = canvasPoint(e);
  if (pt.y > SKY_LIMIT) return;
  dragging = true;
  dragStartX = pt.x;
  dragStartY = pt.y;
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
  setMoonFromPoint(pt);
});

canvas.addEventListener('pointermove', (e) => {
  const pt = canvasPoint(e);
  if (dragging) {
    if (!hasDragged && Math.hypot(pt.x - dragStartX, pt.y - dragStartY) > 12) hasDragged = true;
    setMoonFromPoint(pt);
    return;
  }
  hovering = Math.hypot(pt.x - moonX, pt.y - moonY) < moonRadius() + 10;
  canvas.style.cursor = pt.y <= SKY_LIMIT ? 'grab' : 'default';
});

canvas.addEventListener('pointerleave', () => {
  hovering = false;
});

function endDrag() {
  if (!dragging) return;
  dragging = false;
  canvas.style.cursor = 'grab';
  updateDescriptions(true);
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

function moonRadius() {
  return 18 / parseFloat(distSlider.value);
}

function spawnSplash(x, y, count, power) {
  for (let k = 0; k < count && particles.length < MAX_PARTICLES; k++) {
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.8;
    const sp = power * (0.5 + Math.random() * 0.9);
    particles.push({
      x: x + (Math.random() - 0.5) * 6,
      y: y,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      life: 0,
      max: 22 + Math.random() * 24,
      size: 1.2 + Math.random() * 2.2
    });
  }
}

function updateParticles() {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vy += 0.18;
    p.vx *= 0.99;
    p.x += p.vx;
    p.y += p.vy;
    p.life += 1;
    if (p.life >= p.max || p.y > canvas.height) particles.splice(i, 1);
  }
}

function drawParticles() {
  ctx.save();
  ctx.fillStyle = '#bde7ff';
  for (const p of particles) {
    const a = 1 - p.life / p.max;
    ctx.globalAlpha = Math.max(0, a) * 0.9;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.6 + 0.4 * a), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCrab(cx, by, m) {
  const bob = m > 0.3 ? Math.abs(Math.sin(t * 6)) * 4 : 0;
  const jit = m < -0.3 ? Math.sin(t * 45) * 1.2 : 0;
  const x = cx + jit;
  const y = by - 5 - bob;
  const armUp = m > 0.3;
  const armOut = m < -0.3;
  ctx.save();
  ctx.strokeStyle = '#c2410c';
  ctx.fillStyle = '#e4572e';
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      ctx.moveTo(x + side * 4, y + 1 + k * 2);
      ctx.lineTo(x + side * 9, y + 3 + k * 2.5);
    }
  }
  ctx.stroke();
  for (const side of [-1, 1]) {
    const ex = x + side * (armUp ? 8 : (armOut ? 11 : 10));
    const ey = armUp ? y - 9 : (armOut ? y - 3 : y + 1);
    ctx.beginPath();
    ctx.moveTo(x + side * 5, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex, ey, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.ellipse(x, y, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const side of [-1, 1]) {
    const ex = x + side * 3.5;
    const ey = y - 7.5;
    ctx.beginPath();
    ctx.moveTo(x + side * 2.5, y - 2);
    ctx.lineTo(ex, ey + 1.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = '#ffffff';
    ctx.arc(ex, ey, armOut ? 2 : 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = '#111827';
    ctx.arc(ex + side * 0.3, ey + (armOut ? 0.4 : 0), 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  if (m > 0.3) {
    ctx.beginPath();
    ctx.strokeStyle = '#111827';
    ctx.arc(x, y + 0.5, 2, 0.15, Math.PI - 0.15);
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  if (m < -0.3) {
    ctx.fillStyle = '#ff6b6b';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('!', x, y - 15);
  } else if (m > 0.3) {
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('★', x + Math.sin(t * 4) * 3, y - 14 - bob);
  }
  ctx.restore();
}

if (lockBtn) {
  lockBtn.addEventListener('click', () => {
    let finalPct = currentMatch;
    const rockCount = 2 + Math.min(level, 4);
    let coveredRocks = 0;
    const lockAmp = currentMatchAmplitude + windStrength;
    for (let i = 0; i < rockCount; i++) {
      const rx = 80 + i * 90;
      if (rockDrowned(rx, lockAmp)) coveredRocks++;
    }
    if (coveredRocks > 0) finalPct = Math.max(0, finalPct - coveredRocks * 10);

    if (finalPct >= PASS_PCT) {
      const earned = finalPct * level * 10;
      score += earned;
      level += 1;
      if (levelVal) levelVal.textContent = level;
      if (scoreVal) scoreVal.textContent = score;
      if (messageBox) {
        messageBox.textContent = `Passed! +${earned} points (${finalPct}% match)`;
        messageBox.style.color = '#70e000';
      }
      updateTarget();
    } else {
      const diffAmp = lockAmp - targetAmp;
      const hint = Math.abs(diffAmp) < 0.05 ? 'very close, fine-tune' : (diffAmp > 0 ? 'tide too high' : 'tide too low');
      if (messageBox) {
        if (coveredRocks > 0) {
          messageBox.textContent = `Too far off (${finalPct}%, ${hint}), ${coveredRocks} rock${coveredRocks > 1 ? 's' : ''} drowned!`;
        } else {
          messageBox.textContent = `Too far off (${finalPct}% match, ${hint}, need ${PASS_PCT}%)`;
        }
        messageBox.style.color = '#ff6b6b';
      }
    }
  });
}

function drawMoon(phase, dist) {
  const radius = moonRadius();
  const cx = moonX + gustPower * 12;
  const cy = moonY;
  ctx.save();
  const glow = ctx.createRadialGradient(cx, cy, radius * 0.5, cx, cy, radius * 1.6);
  glow.addColorStop(0, 'rgba(255, 248, 220, 0.4)');
  glow.addColorStop(1, 'rgba(255, 248, 220, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#222831';
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#fff9db';
  ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);
  ctx.fillStyle = '#222831';
  ctx.beginPath();
  ctx.arc(cx + phase * 2 * radius, cy, radius * 1.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 249, 219, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawGrabRing() {
  if (!dragging && !hovering) return;
  ctx.save();
  ctx.strokeStyle = dragging ? 'rgba(255, 215, 0, 0.9)' : 'rgba(255, 215, 0, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonRadius() + 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawDragHint() {
  if (hasDragged) return;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  ctx.shadowBlur = 4;
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('drag the moon: left/right = phase, up/down = distance', canvas.width - 10, 16);
  ctx.restore();
}

function drawHazard(hx, hy) {
  const pulse = 1 + Math.sin(t * 8) * 0.08;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = '#ffd60a';
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(8, 6);
  ctx.lineTo(-8, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('!', 0, 3);
  ctx.restore();
}

function drawGustStreaks() {
  if (gustLeft <= 0) return;
  const fade = Math.max(0, Math.min(1, (240 - gustLeft) / 30, gustLeft / 30));
  const span = canvas.width + 120;
  ctx.save();
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (let k = 0; k < 9; k++) {
    const sy = 28 + k * 9;
    const len = 40 + (k % 3) * 18;
    const sx = ((((t * 260 * gustDir + k * 97) % span) + span) % span) - 60;
    ctx.strokeStyle = 'rgba(200, 230, 255, ' + (0.55 * fade).toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + len * gustDir, sy);
    ctx.stroke();
  }
  ctx.restore();
}

function loop() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#07101e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (level >= 3) {
    windTimer += 1;
    if (windTimer > 240) {
      windTimer = 0;
      const ramp = Math.min(1, (level - 2) / 2);
      windTarget = (Math.random() - 0.5) * 0.5 * ramp;
    }
  } else {
    windTarget = 0;
  }
  windStrength += (windTarget - windStrength) * 0.02;
  windDrift += windStrength * 0.15;

  // gust: visual sideways push, not scored
  if (gustLeft > 0) {
    gustLeft -= 1;
    gustPower += (gustDir * 0.12 - gustPower) * 0.05;
  } else {
    gustPower *= 0.96;
    gustTimer -= 1;
    if (gustTimer === 60) gustDir = Math.random() < 0.5 ? -1 : 1;
    if (gustTimer <= 0) {
      gustLeft = 240;
      gustTimer = 480 + Math.floor(Math.random() * 420);
      pendingGustSplash = true;
      playGustWhoosh(gustDir);
    }
  }
  windDrift += gustPower;

  const phase = parseFloat(phaseSlider.value);
  const dist = parseFloat(distSlider.value);
  const amp = (1.6 - dist * 0.5) * (0.45 + Math.abs(phase - 0.5) * 1.1);
  currentMatchAmplitude = amp;
  const effectiveAmp = amp + windStrength;
  currentMatch = calculateMatch(effectiveAmp);
  if (currentMatch >= PASS_PCT) {
    if (++holdFrames % 60 === 0) {
      score += level * 5;
      if (scoreVal) scoreVal.textContent = score;
    }
  } else {
    holdFrames = 0;
  }
  if (matchVal) {
    matchVal.textContent = currentMatch + '%';
    matchVal.style.color = currentMatch >= PASS_PCT ? '#70e000' : '';
  }

  if (pendingGustSplash) {
    pendingGustSplash = false;
    for (let k = 0; k < 8; k++) {
      const sx = 60 + k * 70;
      spawnSplash(sx, waterY(sx, effectiveAmp), 6, 3);
    }
  }
  if (gustLeft > 0 && gustLeft % 30 === 0) {
    const sx = gustDir > 0 ? canvas.width - 20 : 20;
    spawnSplash(sx, waterY(sx, effectiveAmp), 5, 2.5);
  }

  moonPosFromSliders();
  drawMoon(phase, dist);
  drawGrabRing();
  drawDragHint();

  const ga = currentMatch >= PASS_PCT ? 0.6 + 0.4 * Math.abs(Math.sin(t * 4)) : 0.3 + currentMatch / 140;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 215, 0, ' + ga.toFixed(2) + ')';
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x <= canvas.width; x += 10) {
    const ty = targetWaterY(x);
    if (x === 0) ctx.moveTo(x, ty);
    else ctx.lineTo(x, ty);
  }
  ctx.stroke();
  ctx.restore();

  const grad = ctx.createLinearGradient(0, 80, 0, canvas.height);
  grad.addColorStop(0, '#0077b6');
  grad.addColorStop(1, '#023e8a');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, canvas.height);
  for (let x = 0; x <= canvas.width; x += 5) ctx.lineTo(x, waterY(x, effectiveAmp));
  ctx.lineTo(canvas.width, canvas.height);
  ctx.closePath();
  ctx.fill();

  const rockCount = 2 + Math.min(level, 4);
  for (let i = 0; i < rockCount; i++) {
    const rx = 80 + i * 90;
    const ry = 115 + (i % 2) * 6;
    const rw = 14 + (i % 3) * 4;
    const rh = 10 + (i % 2) * 4;
    const over = rockDrowned(rx, effectiveAmp);
    const shake = over ? Math.sin(t * 40 + i) * 1.6 : 0;
    ctx.save();
    ctx.translate(shake, 0);
    ctx.fillStyle = '#4a5568';
    ctx.beginPath();
    ctx.ellipse(rx, ry, rw, rh, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(rx - rw, ry, rw * 2, canvas.height - ry);
    ctx.fillStyle = '#374151';
    ctx.fillRect(rx + rw * 0.4, ry, rw * 0.6, canvas.height - ry);
    const wy = waterY(rx, effectiveAmp);
    if (wy < canvas.height) {
      ctx.fillStyle = 'rgba(2, 62, 138, 0.55)';
      ctx.fillRect(rx - rw - 1, wy, rw * 2 + 2, canvas.height - wy);
    }
    ctx.restore();

    if (over) drawHazard(rx + shake, ry - rh - 34);

    let goal = 0;
    const tY = targetWaterY(rx);
    if (wy < ry - rh + 4) goal = -1;
    else if (currentMatch >= PASS_PCT && Math.abs(wy - tY) < 8) goal = 1;
    crabMood[i] = crabMood[i] || 0;
    crabMood[i] += (goal - crabMood[i]) * 0.08;
    if (!crabHappy[i] && crabMood[i] > 0.3) {
      crabHappy[i] = true;
      playChirp();
    } else if (crabHappy[i] && crabMood[i] < 0.1) {
      crabHappy[i] = false;
    }

    // water climbs past the crab's feet: splash and wiggle
    const wet = wy < ry - rh + 4;
    if (wet && !crabWet[i]) {
      spawnSplash(rx, ry - rh + 2, 10, 2.4);
      crabWiggle[i] = 20;
    }
    crabWet[i] = wet;
    if (crabWiggle[i] > 0) crabWiggle[i]--;
    const wig = crabWiggle[i] > 0 ? Math.sin(crabWiggle[i] * 1.2) * 2.5 : 0;
    drawCrab(rx + shake + gustPower * 14 + wig, ry - rh, crabMood[i]);

    rockSplashCool[i] = rockSplashCool[i] || 0;
    if (rockPrevY[i] > ry && wy <= ry && rockSplashCool[i] <= 0) {
      spawnSplash(rx, ry - 2, 16, 3.2);
      rockSplashCool[i] = 25;
    }
    rockPrevY[i] = wy;
    if (rockSplashCool[i] > 0) rockSplashCool[i] -= 1;
  }

  if (Math.random() < 0.12) {
    const sx = Math.random() * canvas.width;
    const sy = waterY(sx, effectiveAmp);
    if (sy < 125) spawnSplash(sx, sy, 4, 1.8);
  }

  updateParticles();
  drawParticles();
  drawGustStreaks();

  if (level >= 3) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    const dir = windStrength >= 0 ? '↑' : '↓';
    ctx.fillText('Wind: ' + dir + ' ' + Math.abs(Math.round(windStrength * 100)), 12, 24);
    ctx.restore();
  }

  if (gustLeft > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(200, 230, 255, 0.98)';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('GUST ' + (gustDir > 0 ? '→' : '←'), canvas.width - 12, 44);
    ctx.restore();
  } else if (gustTimer <= 60) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 214, 10, ' + (0.6 + 0.4 * Math.abs(Math.sin(t * 10))).toFixed(3) + ')';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('gust coming ' + (gustDir > 0 ? '→' : '←'), canvas.width - 12, 44);
    ctx.restore();
  }

  t += 0.03;
  requestAnimationFrame(loop);
}

loop();
