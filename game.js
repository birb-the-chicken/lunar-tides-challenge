const canvas = document.getElementById('tideCanvas');
const ctx = canvas.getContext('2d');
const phaseSlider = document.getElementById('phase-slider');
const distSlider = document.getElementById('dist-slider');
const phaseDesc = document.getElementById('phase-desc');
const distDesc = document.getElementById('dist-desc');

let t = 0;

function updateDescriptions() {
  const phase = parseFloat(phaseSlider.value);
  const dist = parseFloat(distSlider.value);
  if (phase === 0) phaseDesc.textContent = 'New Moon';
  else if (phase === 0.5) phaseDesc.textContent = 'Quarter Moon';
  else if (phase === 1) phaseDesc.textContent = 'Full Moon';
  else phaseDesc.textContent = phase;
  distDesc.textContent = dist + 'x';
}

phaseSlider.addEventListener('input', updateDescriptions);
distSlider.addEventListener('input', updateDescriptions);
updateDescriptions();

function loop() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  ctx.fillStyle = '#0d1b2a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  const phase = parseFloat(phaseSlider.value);
  const dist = parseFloat(distSlider.value);
  const amp = (1.5 - dist * 0.5) * (0.5 + Math.abs(phase - 0.5));
  
  ctx.fillStyle = '#1b4965';
  ctx.beginPath();
  ctx.moveTo(0, canvas.height);
  for (let x = 0; x <= canvas.width; x += 5) {
    const y = 180 - amp * 40 * Math.sin(x * 0.02 + t) - Math.cos(x * 0.01 + t * 0.5) * 10;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(canvas.width, canvas.height);
  ctx.closePath();
  ctx.fill();
  
  t += 0.03;
  requestAnimationFrame(loop);
}

loop();
