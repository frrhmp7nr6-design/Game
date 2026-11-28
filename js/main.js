const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const archModal = document.getElementById('archetype-modal');
const archBadge = document.getElementById('arch-badge');

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
  canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

let started = false;

window.__applyArchetype = function (arch) {
  if (!arch) return;
  started = true;
  if (archBadge) archBadge.textContent = String(arch).toUpperCase();
  if (archModal) archModal.classList.add('hidden');
};

if (window.__selectedArchetype) {
  window.__applyArchetype(window.__selectedArchetype);
}

function draw() {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.fillStyle = started ? '#4ade80' : '#38bdf8';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(started ? 'MAIN.JS PARSED & RUNNING!' : 'WAITING FOR ARCHETYPE', 24, 160);
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
