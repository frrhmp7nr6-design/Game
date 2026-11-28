const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const miniCanvas = document.getElementById('minimap');
const mctx = miniCanvas.getContext('2d');

const archModal = document.getElementById('archetype-modal');
const craftModal = document.getElementById('craft-modal');
const closeCraftBtn = document.getElementById('close-craft-btn');
const archBadge = document.getElementById('arch-badge');
const scrapPill = document.getElementById('scrap-pill');
const hpFill = document.getElementById('hp-fill');
const stamFill = document.getElementById('stam-fill');
const foodFill = document.getElementById('food-fill');
const hpVal = document.getElementById('hp-val');
const stamVal = document.getElementById('stam-val');
const foodVal = document.getElementById('food-val');
const coordsEl = document.getElementById('coords');
const grabBtn = document.getElementById('grab-btn');
const doorBtn = document.getElementById('door-btn');
const repairBtn = document.getElementById('repair-btn');
const specialBtn = document.getElementById('special-btn');
const missionPctEl = document.getElementById('mission-pct');
const specCountEl = document.getElementById('spec-count');
const missionSubEl = document.getElementById('mission-sub');
const missionFillEl = document.getElementById('mission-fill');
const gameOverEl = document.getElementById('gameover');

function drawScreenMessage(title, detail, color = '#f87171') {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
  canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#090d14';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  ctx.fillStyle = color;
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(title, 24, 160);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '13px monospace';
  const lines = String(detail).split('\n').slice(0, 14);
  lines.forEach((line, i) => {
    ctx.fillText(line.slice(0, 95), 24, 188 + i * 20);
  });
}

async function boot() {
  const loadMod = async (path) => {
    try {
      return await import(path);
    } catch (err) {
      if (archModal) archModal.classList.add('hidden');
      drawScreenMessage(`FAILED TO LOAD ${path}`, err && err.stack ? err.stack : err);
      throw err;
    }
  };

  const mapMod = await loadMod('./map.js');
  const chunksMod = await loadMod('./chunks.js');
  const editorMod = await loadMod('./editor.js');
  const inputMod = await loadMod('./input.js');
  const invMod = await loadMod('./inventory.js');
  const combatMod = await loadMod('./combat.js');
  const renderMod = await loadMod('./render.js');
  const netMod = await loadMod('./net.js');

  const {
    QUARRY_X,
    QUARRY_Y,
    getQuarryCenter,
    camera,
    rotateCamera,
    convoyGarage,
    quarryWorkbench,
    quarryCampfire,
    campUpgrades,
    rescueEvent,
    rescuedSpecialists,
    spawnNextRescueFlare,
    worldToScreen,
    canWalkTo,
    getNearbyLootList
  } = mapMod;

  const {
    isInsideQuarryHub,
    getTileAt,
    getActiveChunks,
    getZoneInfo,
    openedDoors,
    doorDamage,
    lootedIds,
    killedZombieIds
  } = chunksMod;

  const { initMapEditor } = editorMod;
  const { sticks, keys, sprintHeld, initInput } = inputMod;
  const {
    inventory,
    applyArchetypeLoadout,
    initInventory,
    openCraftingBench,
    hasPoliceRadio,
    scanPoliceRadio,
    grabLootItem,
    dropHeavyCrate,
    deliverConvoySupplies,
    hasLockpick,
    consumeLockpick,
    showToast
  } = invMod;

  const { updateCombat, WEAPONS, fxList } = combatMod;
  const { renderFrame, renderMinimap } = renderMod;
  const { initNetwork, broadcastPlayerState, broadcastWorldEvent, remotePlayers } = netMod;

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  const player = {
    x: QUARRY_X - 1.5,
    y: QUARRY_Y - 1.5,
    radius: 0.28,
    angle: -Math.PI / 4,
    walkSpeed: 4.5,
    sprintSpeed: 7.6,
    archetype: 'bruiser',
    bagCapacity: 8,
    carryingCrate: null,
    scrap: 2,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    hunger: 85,
    maxHunger: 100,
    equippedWeapon: 'fists',
    attackTimer: 0,
    hurtFlash: 0,
    isSprinting: false,
    exhausted: false,
    dead: false,
    started: false
  };

  let activeChunks = getActiveChunks(player.x, player.y, 1);
  let nearbyLoot = null;
  let nearbyDoor = null;
  let canRescueNow = false;
  let nearWorkbench = false;

  const { toggleBag } = initInventory(player);
  spawnNextRescueFlare();

  initMapEditor(player, () => {
    activeChunks = getActiveChunks(player.x, player.y, 1);
  });

  if (closeCraftBtn) {
    closeCraftBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      craftModal.classList.remove('open');
    });
  }

  initNetwork(player, {
    onRemoteDoor: ({ key, state }) => {
      if (state === 'open') openedDoors.add(key);
      else openedDoors.delete(key);
      for (const c of activeChunks) {
        const d = c.doors.find((item) => item.key === key);
        if (d) d.state = state;
      }
    },
    onRemoteLoot: ({ id }) => {
      lootedIds.add(id);
      for (const c of activeChunks) {
        const idx = c.loot.findIndex((item) => item.id === id);
        if (idx !== -1) c.loot.splice(idx, 1);
      }
    },
    onRemoteZombieKill: ({ id }) => {
      killedZombieIds.add(id);
      for (const c of activeChunks) {
        const idx = c.zombies.findIndex((z) => z.id === id);
        if (idx !== -1) c.zombies.splice(idx, 1);
      }
    },
    onRemoteConvoy: ({ points, specialists, launched }) => {
      if (typeof points === 'number' && points > convoyGarage.points) {
        convoyGarage.points = points;
      }
      if (typeof specialists === 'number' && specialists > convoyGarage.specialists) {
        convoyGarage.specialists = specialists;
        showToast(`🎉 Teammate rescued a Quarry Specialist! (${specialists} NPCs)`);
      }
      if (launched && !convoyGarage.launched) {
        convoyGarage.launched = true;
        showToast('🚛 IRON CONVOY LAUNCHED! Act 1 Complete!');
      }
    }
  });

  function selectArchetype(arch) {
    if (!arch || player.started) return;
    applyArchetypeLoadout(player, arch);
    archBadge.textContent = arch.toUpperCase();
    if (archModal) archModal.classList.add('hidden');
    player.started = true;
    activeChunks = getActiveChunks(player.x, player.y, 1);
    showToast('Tap the minimap anytime to inspect or edit the 2048×2048 world!');
  }

  window.__applyArchetype = selectArchetype;
  if (window.__selectedArchetype) {
    selectArchetype(window.__selectedArchetype);
  }

  document.querySelectorAll('.arch-btn').forEach((btn) => {
    const arch = btn.dataset.arch;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      selectArchetype(arch);
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      selectArchetype(arch);
    });
  });

  function handleDoorAction() {
    if (!nearbyDoor || player.dead) return;
    const d = nearbyDoor;

    if (d.state === 'unlocked') {
      d.state = 'open';
      openedDoors.add(d.key);
      broadcastWorldEvent({ kind: 'door', key: d.key, state: 'open' });
      showToast('Opened door');
      return;
    }

    if (d.state === 'open') {
      const mx = d.orient === 'H' ? d.x + 0.5 : d.x;
      const my = d.orient === 'H' ? d.y : d.y + 0.5;
      if (Math.hypot(player.x - mx, player.y - my) < 0.45) {
        showToast('Step out of doorway first');
        return;
      }
      d.state = 'unlocked';
      openedDoors.delete(d.key);
      broadcastWorldEvent({ kind: 'door', key: d.key, state: 'unlocked' });
      showToast('Closed door');
      return;
    }

    if (d.state === 'locked') {
      if (hasLockpick()) {
        consumeLockpick(player);
        d.state = 'open';
        openedDoors.add(d.key);
        broadcastWorldEvent({ kind: 'door', key: d.key, state: 'open' });
        showToast('🔓 Picked lock!');
        return;
      }
      smashDoor(d);
      return;
    }

    if (d.state === 'barricaded') {
      smashDoor(d);
    }
  }

  function smashDoor(d) {
    const weapon = WEAPONS[player.equippedWeapon] || WEAPONS.fists;
    if (weapon.type === 'ranged') {
      showToast('Equip a Crowbar or Fire Axe to smash doors!');
      return;
    }
    if (player.stamina < 10) {
      showToast('Too exhausted to bash door!');
      return;
    }

    player.stamina = Math.max(0, player.stamina - 10);
    const dmg = player.archetype === 'bruiser' ? Math.round(weapon.damage * 1.35) : weapon.damage;
    d.hp = Math.max(0, d.hp - dmg);
    doorDamage.set(d.key, d.hp);

    const mx = d.orient === 'H' ? d.x + 0.5 : d.x;
    const my = d.orient === 'H' ? d.y : d.y + 0.5;
    fxList.push({
      type: 'melee',
      fromX: player.x,
      fromY: player.y,
      toX: mx,
      toY: my,
      angle: player.angle,
      life: 0.16,
      maxLife: 0.16
    });

    if (d.hp === 0) {
      d.state = 'open';
      openedDoors.add(d.key);
      broadcastWorldEvent({ kind: 'door', key: d.key, state: 'open' });
      showToast('💥 Smashed door open!');
    } else {
      showToast(`Bashed door (${Math.ceil((d.hp / d.maxHp) * 100)}% left)`);
    }
  }

  function handleConvoyLoad() {
    const distToGarage = Math.hypot(convoyGarage.x - player.x, convoyGarage.y - player.y);
    if (distToGarage > 2.4) return;

    if (convoyGarage.points >= convoyGarage.targetPoints && !convoyGarage.launched) {
      convoyGarage.launched = true;
      broadcastWorldEvent({
        kind: 'convoy',
        points: convoyGarage.points,
        specialists: convoyGarage.specialists,
        launched: true
      });
      gameOverEl.querySelector('h1').style.color = '#4ade80';
      gameOverEl.querySelector('h1').textContent = 'IRON CONVOY LAUNCHED!';
      gameOverEl.querySelector('p').textContent =
        `Act 1 Complete! Your armored convoy departed Rockmart Quarry with ${convoyGarage.specialists} Specialists.`;
      gameOverEl.querySelector('button').textContent = 'Continue Roaming Act 1';
      gameOverEl.querySelector('button').onclick = () => gameOverEl.classList.remove('show');
      gameOverEl.classList.add('show');
      return;
    }

    const added = deliverConvoySupplies(player);
    if (added === 0) {
      showToast('Scavenge Supplies or Heavy Crates in Rockmart!');
      return;
    }

    broadcastWorldEvent({
      kind: 'convoy',
      points: convoyGarage.points,
      specialists: convoyGarage.specialists
    });
    showToast(`🚛 Loaded +${added} Convoy Supplies & earned +${added * 2} Scrap!`);
  }

  function handleSpecialAction() {
    if (player.dead) return;
    if (canRescueNow && rescueEvent.active && !rescueEvent.following) {
      rescueEvent.following = true;
      showToast(`🏃 Escorting ${rescueEvent.name} back to Rockmart Quarry Hub!`);
      return;
    }
    if (nearWorkbench) {
      openCraftingBench(player);
      return;
    }
    if (player.carryingCrate) {
      dropHeavyCrate(player);
      return;
    }
    if (hasPoliceRadio()) {
      scanPoliceRadio(player);
    }
  }

  initInput(canvas, player, {
    onGrab: () => {
      const targetItem = nearbyLoot;
      if (grabLootItem(player, targetItem, activeChunks)) {
        if (targetItem && targetItem.id) {
          broadcastWorldEvent({ kind: 'loot', id: targetItem.id });
        }
        nearbyLoot = null;
        grabBtn.classList.remove('visible');
      }
    },
    onDoor: handleDoorAction,
    onRepair: handleConvoyLoad,
    onSpecial: handleSpecialAction,
    onRotate: () => {
      const rot = rotateCamera();
      showToast(`Camera: ${rot * 90}°`);
    },
    onToggleBag: toggleBag
  });

  function getObjectiveTarget() {
    const qc = getQuarryCenter();
    if (rescueEvent.active && rescueEvent.following) {
      return { x: qc.x, y: qc.y, isGarage: true, color: '#f472b6' };
    }
    if (
      convoyGarage.points >= convoyGarage.targetPoints ||
      player.carryingCrate ||
      inventory.some((i) => i.type === 'convoy')
    ) {
      return { x: convoyGarage.x, y: convoyGarage.y, isGarage: true, color: '#4ade80' };
    }

    if (rescueEvent.active && !rescueEvent.following && rescueEvent.radioPingTimer > 0) {
      return { x: rescueEvent.x, y: rescueEvent.y, isGarage: false, color: '#f472b6' };
    }

    const lootList = getNearbyLootList(activeChunks);
    let closest = null;
    let bestDist = Infinity;
    for (const item of lootList) {
      if (item.type === 'convoy' || item.type === 'heavy' || item.type === 'radio') {
        const d = Math.hypot(item.x - player.x, item.y - player.y);
        if (d < bestDist) {
          bestDist = d;
          closest = {
            x: item.x,
            y: item.y,
            isGarage: false,
            color:
              item.type === 'heavy'
                ? '#fb923c'
                : item.type === 'radio'
                ? '#38bdf8'
                : '#22d3ee'
          };
        }
      }
    }
    return closest;
  }

  function update(dt) {
    if (!player.started || player.dead) return;

    activeChunks = getActiveChunks(player.x, player.y, 1);

    if (rescueEvent.radioPingTimer > 0) {
      rescueEvent.radioPingTimer = Math.max(0, rescueEvent.radioPingTimer - dt);
    }

    let sx = sticks.move.dx;
    let sy = sticks.move.dy;
    if (keys['w'] || keys['arrowup']) sy -= 1;
    if (keys['s'] || keys['arrowdown']) sy += 1;
    if (keys['a'] || keys['arrowleft']) sx -= 1;
    if (keys['d'] || keys['arrowright']) sx += 1;

    const isMoving = Math.hypot(sx, sy) > 0.1;
    const wantsSprint = !player.carryingCrate && (sprintHeld || keys['shift']);

    if (wantsSprint && isMoving && player.stamina > 0 && !player.exhausted) {
      player.isSprinting = true;
      player.stamina = Math.max(0, player.stamina - 22 * dt);
      if (player.stamina === 0) player.exhausted = true;
    } else {
      player.isSprinting = false;
      const regenRate = isMoving ? 11 : 19;
      player.stamina = Math.min(player.maxStamina, player.stamina + regenRate * dt);
      if (player.stamina >= 25) player.exhausted = false;
    }

    const hungerDrain = player.isSprinting ? 0.95 : isMoving ? 0.45 : 0.2;
    player.hunger = Math.max(0, player.hunger - hungerDrain * dt);

    const nearCampfire = Math.hypot(quarryCampfire.x - player.x, quarryCampfire.y - player.y) < 3.2;
    let nearAllyMedic = false;
    for (const rp of remotePlayers.values()) {
      if (rp.archetype === 'medic' && Math.hypot(rp.x - player.x, rp.y - player.y) < 4.5) {
        nearAllyMedic = true;
        break;
      }
    }

    if (nearCampfire && player.hp < player.maxHp) {
      const healRate = campUpgrades.medicTent ? 9.0 : 4.5;
      player.hp = Math.min(player.maxHp, player.hp + healRate * dt);
    } else if (
      (player.archetype === 'medic' || nearAllyMedic) &&
      player.hp < player.maxHp &&
      player.hunger > 25
    ) {
      player.hp = Math.min(player.maxHp, player.hp + 1.8 * dt);
    }

    if (player.hunger === 0) {
      player.hp = Math.max(0, player.hp - 0.65 * dt);
    } else if (player.hunger > 65 && player.hp < player.maxHp) {
      player.hp = Math.min(player.maxHp, player.hp + 1.1 * dt);
    }

    if (isMoving) {
      let speed = player.isSprinting ? player.sprintSpeed : player.walkSpeed;
      if (player.carryingCrate) {
        speed *= player.archetype === 'scavenger' ? 0.85 : 0.65;
      }
      if (getTileAt(Math.floor(player.x), Math.floor(player.y)) === 4) {
        speed *= 0.75;
      }

      const rx = sx + sy * 2;
      const ry = sy * 2 - sx;
      const len = Math.hypot(rx, ry) || 1;
      const rvx = (rx / len) * speed * dt;
      const rvy = (ry / len) * speed * dt;

      let vx = rvx;
      let vy = rvy;
      if (camera.rotation === 1) {
        vx = rvy;
        vy = -rvx;
      } else if (camera.rotation === 2) {
        vx = -rvx;
        vy = -rvy;
      } else if (camera.rotation === 3) {
        vx = -rvy;
        vy = rvx;
      }

      if (canWalkTo(player.x + vx, player.y, player.radius, activeChunks)) player.x += vx;
      if (canWalkTo(player.x, player.y + vy, player.radius, activeChunks)) player.y += vy;

      if (Math.hypot(sticks.look.dx, sticks.look.dy) <= 0.15 && sticks.move.id !== null) {
        const screenMove = worldToScreen(player.x + vx, player.y + vy, 0, 0);
        const screenCurr = worldToScreen(player.x, player.y, 0, 0);
        player.angle = Math.atan2(screenMove.y - screenCurr.y, screenMove.x - screenCurr.x);
      }
    }

    if (Math.hypot(sticks.look.dx, sticks.look.dy) > 0.15) {
      player.angle = Math.atan2(sticks.look.dy, sticks.look.dx);
    }

    if (rescueEvent.active && rescueEvent.following) {
      const distToPlayer = Math.hypot(player.x - rescueEvent.x, player.y - rescueEvent.y);
      if (distToPlayer > 1.35) {
        const ang = Math.atan2(player.y - rescueEvent.y, player.x - rescueEvent.x);
        const npcSpeed = 4.6;
        const nx = rescueEvent.x + Math.cos(ang) * npcSpeed * dt;
        const ny = rescueEvent.y + Math.sin(ang) * npcSpeed * dt;
        if (canWalkTo(nx, rescueEvent.y, 0.25, activeChunks)) rescueEvent.x = nx;
        if (canWalkTo(rescueEvent.x, ny, 0.25, activeChunks)) rescueEvent.y = ny;
      }

      if (isInsideQuarryHub(rescueEvent.x, rescueEvent.y)) {
        const qc = getQuarryCenter();
        convoyGarage.specialists += 1;
        const slotOffset = rescued
