import { performAttack } from './combat.js';
import { updateBagHud } from './inventory.js';

export const MAX_STICK_R = 46;

export const sticks = {
  move: { id: null, sx: 0, sy: 0, dx: 0, dy: 0 },
  look: { id: null, sx: 0, sy: 0, dx: 0, dy: 0 }
};

export const keys = Object.create(null);
export let sprintHeld = false;

export function initInput(canvas, player, callbacks = {}) {
  const {
    onGrab = () => {},
    onDoor = () => {},
    onRepair = () => {},
    onSpecial = () => {},
    onRotate = () => {},
    onToggleBag = () => {}
  } = callbacks;

  const sprintBtn = document.getElementById('sprint-btn');
  const grabBtn = document.getElementById('grab-btn');
  const doorBtn = document.getElementById('door-btn');
  const repairBtn = document.getElementById('repair-btn');
  const specialBtn = document.getElementById('special-btn');
  const rotateBtn = document.getElementById('rotate-btn');
  const bagBtn = document.getElementById('bag-btn');

  if (sprintBtn) {
    sprintBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      sprintHeld = true;
    });
    const releaseSprint = (e) => {
      if (e) e.preventDefault();
      sprintHeld = false;
    };
    sprintBtn.addEventListener('pointerup', releaseSprint);
    sprintBtn.addEventListener('pointercancel', releaseSprint);
    sprintBtn.addEventListener('pointerleave', releaseSprint);
  }

  if (grabBtn) {
    grabBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onGrab();
    });
  }

  if (doorBtn) {
    doorBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onDoor();
    });
  }

  if (repairBtn) {
    repairBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onRepair();
    });
  }

  if (specialBtn) {
    specialBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onSpecial();
    });
  }

  if (rotateBtn) {
    rotateBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onRotate();
    });
  }

  if (bagBtn) {
    bagBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onToggleBag();
      updateBagHud(player);
    });
  }

  const updateStick = (st, clientX, clientY) => {
    const vx = clientX - st.sx;
    const vy = clientY - st.sy;
    const dist = Math.hypot(vx, vy);
    if (dist > MAX_STICK_R) {
      st.dx = vx / dist;
      st.dy = vy / dist;
    } else if (dist > 2) {
      st.dx = vx / MAX_STICK_R;
      st.dy = vy / MAX_STICK_R;
    } else {
      st.dx = 0;
      st.dy = 0;
    }
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (!player.started || player.dead) return;
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_) {}

    const halfW = window.innerWidth * 0.5;
    if (e.clientX < halfW && sticks.move.id === null) {
      sticks.move.id = e.pointerId;
      sticks.move.sx = e.clientX;
      sticks.move.sy = e.clientY;
      sticks.move.dx = 0;
      sticks.move.dy = 0;
    } else if (sticks.look.id === null) {
      sticks.look.id = e.pointerId;
      sticks.look.sx = e.clientX;
      sticks.look.sy = e.clientY;
      sticks.look.dx = 0;
      sticks.look.dy = 0;
    }
  });

  const handlePointerMove = (e) => {
    if (e.pointerId === sticks.move.id) {
      updateStick(sticks.move, e.clientX, e.clientY);
    } else if (e.pointerId === sticks.look.id) {
      updateStick(sticks.look, e.clientX, e.clientY);
      if (Math.hypot(sticks.look.dx, sticks.look.dy) > 0.15) {
        player.angle = Math.atan2(sticks.look.dy, sticks.look.dx);
      }
    }
  };

  const handlePointerEnd = (e) => {
    if (e.pointerId === sticks.move.id) {
      sticks.move.id = null;
      sticks.move.dx = 0;
      sticks.move.dy = 0;
    } else if (e.pointerId === sticks.look.id) {
      sticks.look.id = null;
      sticks.look.dx = 0;
      sticks.look.dy = 0;
    }
  };

  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerEnd);
  canvas.addEventListener('pointercancel', handlePointerEnd);

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (k === ' ' && player.started && !player.dead) {
      e.preventDefault();
      performAttack(player, [], false);
    }
  });

  window.addEventListener('keyup', (e) => {
    keys[e.key.toLowerCase()] = false;
  });

  window.addEventListener('blur', () => {
    for (const k of Object.keys(keys)) delete keys[k];
    sprintHeld = false;
    sticks.move.id = null;
    sticks.move.dx = 0;
    sticks.move.dy = 0;
    sticks.look.id = null;
    sticks.look.dx = 0;
    sticks.look.dy = 0;
  });
}
