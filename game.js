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

const lockBtn = document.getElementById('lock-btn') || Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Lock'));
const soundBtn = document.getElementById('sound-btn') || Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Sound'));

let level = 1;
let score = 0;
let t = 0;
let targetAmp = 0.85;
let currentMatch = 0;
let currentMatchAmplitude = 0;
let audioCtx = null;
let soundEnabled = false;
// wind: windTarget is picked every few seconds, windStrength glides toward it every frame (no jumps)
let windStrength = 0;
let windTarget = 0;
let windTimer = 0;

// moon position in the sky, driven by the sliders (and by dragging the moon)
let moonX = 0;
let moonY = 0;
let dragging = false;
let hovering = false;
let hasDragged = false;
const SKY_LIMIT = 120;
// moon centre y runs 38 to 78 so it stays above the crabs and rocks
const MOON_Y_MIN = 38;
const MOON_Y_RANGE = 40;

// match tuning: an amplitude miss of MAX_DIFF scores 0%, and PASS_PCT is the bar to lock in
// MAX_DIFF was 1.2 (default sliders gave 70%); 0.5 means default scores ~29% and a real match is needed for 75%
const MAX_DIFF = 0.5;
const PASS_PCT = 75;

// splash particles
const particles = [];
const MAX_PARTICLES = 220;
const rockPrevY = [];
const rockSplashCool = [];
// crab mood per rock: -1 panic, 0 calm, 1 celebrate (eased over time)
const crabMood = [];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function initAudio() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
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

function updateTarget() {
  const targets = [0.85, 1.25, 0.45, 1.1, 0.65, 1.4];
  targetAmp = targets[(level - 1) % targets.length];
}
updateTarget();

// playSound is false while dragging so the tone does not fire on every pointer move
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

// a miss of MAX_DIFF or more counts as 0% match, so 75% means the tide is really close to the target
function calculateMatch(currentAmp) {
  const diff = Math.abs(currentAmp - targetAmp);
  const pct = Math.max(0, Math.min(100, Math.round((1 - diff / MAX_DIFF) * 100)));
  return pct;
}

// water surface height at canvas x for a given amplitude (same formula for water and target)
function waterY(x, amp) {
  return 150 - amp * 35 * Math.sin(x * 0.02 + t) - Math.cos(x * 0.01 + t * 0.4) * 8;
}

// target line uses the exact same formula as the water, so they can be compared fairly
function targetWaterY(x) {
  return waterY(x, targetAmp);
}

// a rock is drowned only when the tide is bigger than the target AND the real water sits above the target line there
// (a too-low tide can never drown a rock, it just sits above the target line in a wave trough)
function rockDrowned(rx, amp) {
  return amp > targetAmp && waterY(rx, amp) < targetWaterY(rx) - 2;
}

// moon position: left/right = lunar phase, up/down = distance (up means closer, so a bigger moon)
function moonPosFromSliders() {
  const p = parseFloat(phaseSlider.value);
  const d = parseFloat(distSlider.value);
  moonX = 130 + p * (canvas.width - 170);
  moonY = MOON_Y_MIN + (d - 0.5) * MOON_Y_RANGE;
}

// convert a pointer event to canvas pixels (the canvas is scaled by CSS)
function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * canvas.width / r.width,
    y: (e.clientY - r.top) * canvas.height / r.height
  };
}

// set both sliders from a point in the sky, the moon then follows them on the next frame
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
  hasDragged = true;
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
  setMoonFromPoint(pt);
});

canvas.addEventListener('pointermove', (e) => {
  const pt = canvasPoint(e);
  if (dragging) {
    setMoonFromPoint(pt);
    return;
  }
  // highlight the moon when the pointer is over it (or just above the sky strip)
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

// spawn a burst of spray particles at (x, y)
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
    if (p.life >= p.max || p.y > canvas.height) {
      particles.splice(i, 1);
    }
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

// little crab sitting on a rock top: panics when the water reaches it, celebrates when the tide is on target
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
  // legs
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      ctx.moveTo(x + side * 4, y + 1 + k * 2);
      ctx.lineTo(x + side * 9, y + 3 + k * 2.5);
    }
  }
  ctx.stroke();
  // arms and claws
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
  // body
  ctx.beginPath();
  ctx.ellipse(x, y, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // eyes on stalks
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
  // mouth: smile when celebrating
  if (m > 0.3) {
    ctx.beginPath();
    ctx.strokeStyle = '#111827';
    ctx.arc(x, y + 0.5, 2, 0.15, Math.PI - 0.15);
    ctx.stroke();
  }
  // emote above the head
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
    if (coveredRocks > 0) {
      finalPct = Math.max(0, finalPct - coveredRocks * 10);
    }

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
      // tell the player which way to nudge the moon, so the miss is readable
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

  ctx.save();
  ctx.beginPath();
  ctx.arc(moonX, moonY, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#222831';
  ctx.fill();

  const glow = ctx.createRadialGradient(moonX, moonY, radius * 0.5, moonX, moonY, radius * 1.6);
  glow.addColorStop(0, 'rgba(255, 248, 220, 0.4)');
  glow.addColorStop(1, 'rgba(255, 248, 220, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(moonX, moonY, radius * 1.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(moonX, moonY, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#fff9db';
  ctx.globalAlpha = 0.2 + 0.8 * (1 - Math.abs(phase - 0.5) * 2 > 0 ? 1 - Math.abs(phase - 0.5) * 2 : 0.2);
  if (phase > 0.8 || phase < 0.2) ctx.globalAlpha = 0.95;
  ctx.fill();
  ctx.restore();
}

// dashed ring around the moon while the pointer is on it or it is being dragged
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

// small hint in the sky until the player has dragged the moon once (12px, brighter so it reads on the dark sky)
function drawDragHint() {
  if (hasDragged) return;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('drag the moon: left/right = phase, up/down = distance', canvas.width - 10, 16);
  ctx.restore();
}

// hazard triangle with a pulsing '!' above a rock that the tide is overshooting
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

function loop() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#07101e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // wind: every few seconds pick a new target, then glide the real strength toward it each frame
  // gusts start small on level 3 and grow stronger each level, so the wind eases in
  if (level >= 3) {
    windTimer += 1;
    if (windTimer > 150) {
      windTimer = 0;
      const ramp = Math.min(1, (level - 2) / 2);
      windTarget = (Math.random() - 0.5) * 0.5 * ramp;
    }
  } else {
    windTarget = 0;
  }
  windStrength += (windTarget - windStrength) * 0.02;

  const phase = parseFloat(phaseSlider.value);
  const dist = parseFloat(distSlider.value);
  let amp = (1.6 - dist * 0.5) * (0.45 + Math.abs(phase - 0.5) * 1.1);
  currentMatchAmplitude = amp;

  const effectiveAmp = amp + windStrength;

  currentMatch = calculateMatch(effectiveAmp);
  if (matchVal) {
    matchVal.textContent = currentMatch + '%';
    // green only when the match really passes the bar
    matchVal.style.color = currentMatch >= PASS_PCT ? '#70e000' : '';
  }

  moonPosFromSliders();
  drawMoon(phase, dist);
  drawGrabRing();
  drawDragHint();

  // dashed target line, same formula as the water
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 215, 0, 0.55)';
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
  for (let x = 0; x <= canvas.width; x += 5) {
    ctx.lineTo(x, waterY(x, effectiveAmp));
  }
  ctx.lineTo(canvas.width, canvas.height);
  ctx.closePath();
  ctx.fill();

  // rocks: drawn in front of the water, body runs down to the seabed
  const rockCount = 2 + Math.min(level, 4);
  for (let i = 0; i < rockCount; i++) {
    const rx = 80 + i * 90;
    const ry = 115 + (i % 2) * 6;
    const rw = 14 + (i % 3) * 4;
    const rh = 10 + (i % 2) * 4;
    // a rock being overshot shakes sideways instead of showing a red ring
    const over = rockDrowned(rx, effectiveAmp);
    const shake = over ? Math.sin(t * 40 + i) * 1.6 : 0;
    ctx.save();
    ctx.translate(shake, 0);
    ctx.fillStyle = '#4a5568';
    // rounded top (sticks out of the water)
    ctx.beginPath();
    ctx.ellipse(rx, ry, rw, rh, 0, Math.PI, 0);
    ctx.fill();
    // body from the top down to the seabed
    ctx.fillRect(rx - rw, ry, rw * 2, canvas.height - ry);
    // darker side shading for a bit of depth
    ctx.fillStyle = '#374151';
    ctx.fillRect(rx + rw * 0.4, ry, rw * 0.6, canvas.height - ry);
    // submerged part gets tinted by the water
    const wy = waterY(rx, effectiveAmp);
    if (wy < canvas.height) {
      ctx.fillStyle = 'rgba(2, 62, 138, 0.55)';
      ctx.fillRect(rx - rw - 1, wy, rw * 2 + 2, canvas.height - wy);
    }
    ctx.restore();

    // hazard icon above the crab when this rock is overshot
    if (over) {
      drawHazard(rx + shake, ry - rh - 34);
    }

    // crab on the rock top: panics only when the water actually reaches the crab's perch
    // (overshooting the target is still counted for the score via rockDrowned, not the crab)
    // stars only appear once the whole match passes PASS_PCT, so they mean "lock in now!"
    let goal = 0;
    const tY = targetWaterY(rx);
    if (wy < ry - rh + 4) goal = -1;
    else if (currentMatch >= PASS_PCT && Math.abs(wy - tY) < 8) goal = 1;
    if (crabMood[i] === undefined) crabMood[i] = 0;
    crabMood[i] += (goal - crabMood[i]) * 0.08;
    drawCrab(rx + shake, ry - rh, crabMood[i]);

    // splash when the surface rises up over the rock top
    if (rockSplashCool[i] === undefined) rockSplashCool[i] = 0;
    if (rockPrevY[i] !== undefined) {
      if (rockPrevY[i] > ry && wy <= ry && rockSplashCool[i] <= 0) {
        spawnSplash(rx, ry - 2, 16, 3.2);
        rockSplashCool[i] = 25;
      }
    }
    rockPrevY[i] = wy;
    if (rockSplashCool[i] > 0) rockSplashCool[i] -= 1;
  }

  // occasional spray off the crests of the waves
  if (Math.random() < 0.12) {
    const sx = Math.random() * canvas.width;
    const sy = waterY(sx, effectiveAmp);
    if (sy < 125) {
      spawnSplash(sx, sy, 4, 1.8);
    }
  }

  updateParticles();
  drawParticles();

  if (level >= 3) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    const dir = windStrength >= 0 ? '↑' : '↓';
    ctx.fillText('Wind: ' + dir + ' ' + Math.abs(Math.round(windStrength * 100)), 12, 24);
    ctx.restore();
  }

  t += 0.03;
  requestAnimationFrame(loop);
}

loop();
