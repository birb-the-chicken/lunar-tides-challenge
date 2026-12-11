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
let windStrength = 0;
let windTimer = 0;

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

function updateDescriptions() {
  const phase = parseFloat(phaseSlider.value);
  const dist = parseFloat(distSlider.value);
  if (phase === 0) phaseDesc.textContent = 'New Moon';
  else if (phase === 0.5) phaseDesc.textContent = 'Quarter Moon';
  else if (phase === 1) phaseDesc.textContent = 'Full Moon';
  else phaseDesc.textContent = Math.round(phase * 100) + '%';
  distDesc.textContent = dist + 'x';
  playAmbientTone();
}

phaseSlider.addEventListener('input', updateDescriptions);
distSlider.addEventListener('input', updateDescriptions);
updateDescriptions();

function calculateMatch(currentAmp) {
  const maxDiff = 1.2;
  const diff = Math.abs(currentAmp - targetAmp);
  const pct = Math.max(0, Math.min(100, Math.round((1 - diff / maxDiff) * 100)));
  return pct;
}

if (lockBtn) {
  lockBtn.addEventListener('click', () => {
    let finalPct = currentMatch;
    const rockCount = 2 + Math.min(level, 4);
    let coveredRocks = 0;
    for (let i = 0; i < rockCount; i++) {
      const rx = 80 + i * 90;
      const ry = 115 + (i % 2) * 6;
      const waterYAtRock = 150 - (currentMatchAmplitude + windStrength) * 35 * Math.sin(rx * 0.02 + t) - Math.cos(rx * 0.01 + t * 0.4) * 8;
      const targetYAtRock = 150 - targetAmp * 35 * Math.sin(rx * 0.02 + t);
      // Only count rock as drowned if current water overshoots the target water line at this rock
      if (waterYAtRock < targetYAtRock - 6) {
        coveredRocks++;
      }
    }
    if (coveredRocks > 0) {
      finalPct = Math.max(0, finalPct - coveredRocks * 10);
    }
    
    if (finalPct >= 75) {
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
      if (matchVal) {
        matchVal.style.color = '#ff6b6b';
        setTimeout(() => { if (matchVal) matchVal.style.color = ''; }, 600);
      }
      if (messageBox) {
        if (coveredRocks > 0) {
          messageBox.textContent = `Too far off (${currentMatch}%), ${coveredRocks} rock${coveredRocks > 1 ? 's' : ''} drowned!`;
        } else {
          messageBox.textContent = `Too far off (${finalPct}% match, need 75%)`;
        }
        messageBox.style.color = '#ff6b6b';
      }
    }
  });
}

function drawMoon(phase, dist) {
  const moonX = canvas.width - 50;
  const moonY = 45;
  const radius = 18 / dist;
  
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

function loop() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  ctx.fillStyle = '#07101e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (level >= 3) {
    windTimer += 1;
    if (windTimer > 150) {
      windTimer = 0;
      windStrength = (Math.random() - 0.5) * 0.5;
    }
  } else {
    windStrength = 0;
  }
  
  const phase = parseFloat(phaseSlider.value);
  const dist = parseFloat(distSlider.value);
  let amp = (1.6 - dist * 0.5) * (0.45 + Math.abs(phase - 0.5) * 1.1);
  currentMatchAmplitude = amp;

  const effectiveAmp = amp + windStrength;
  
  currentMatch = calculateMatch(effectiveAmp);
  if (matchVal) matchVal.textContent = currentMatch + '%';

  drawMoon(phase, dist);

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 215, 0, 0.55)';
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x <= canvas.width; x += 10) {
    const targetY = 150 - targetAmp * 35 * Math.sin(x * 0.02 + t);
    if (x === 0) ctx.moveTo(x, targetY);
    else ctx.lineTo(x, targetY);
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
    const y = 150 - effectiveAmp * 35 * Math.sin(x * 0.02 + t) - Math.cos(x * 0.01 + t * 0.4) * 8;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(canvas.width, canvas.height);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.fillStyle = '#4a5568';
  const rockCount = 2 + Math.min(level, 4);
  for (let i = 0; i < rockCount; i++) {
    const rx = 80 + i * 90;
    const ry = 115 + (i % 2) * 6;
    const rw = 14 + (i % 3) * 4;
    const rh = 10 + (i % 2) * 4;
    ctx.beginPath();
    ctx.ellipse(rx, ry, rw, rh, 0, Math.PI, 0);
    ctx.fill();
  }
  ctx.restore();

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
