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
const assimFill = document.getElementById('assim-fill');
const assimVal = document.getElementById('assim-val');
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


function showLoopError(label, err) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
  canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#090d14';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  const textX = 165;
  ctx.fillStyle = '#f87171';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(label, textX, 155);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '12px monospace';
  const msg = String(err && err.stack ? err.stack : err);
  const rows = msg.split('\n').slice(0, 12);
  for (let i = 0; i < rows.length; i++) {
    ctx.fillText(rows[i].slice(0, 86), textX, 180 + i * 18);
  }
}

async function runIsoWalk() {
  // Load each module exactly once (same URL everywhere). Adding ?v= here made
  // the browser create second copies of modules imported elsewhere, so state
  // like the touch sticks never reached the renderer. Freshness is handled by
  // the service worker (sw.js), which always revalidates with the server.
  const mapMod = await import('./map.js');
  const chunksMod = await import('./chunks.js');
  const editorMod = await import('./editor.js');
  const inputMod = await import('./input.js');
  const invMod = await import('./inventory.js');
  const combatMod = await import('./combat.js');
  const renderMod = await import('./render.js');
  const netMod = await import('./net.js');

  function handleResize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', handleResize);
  handleResize();

  const player = {
    x: mapMod.QUARRY_X - 1.5,
    y: mapMod.QUARRY_Y - 1.5,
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
    // Every implant installed pulls the player closer to the Synced. At 100%
    // the AI takes over and the run ends.
    assimilation: 0,
    implants: {},
    equippedWeapon: 'fists',
    attackTimer: 0,
    hurtFlash: 0,
    isSprinting: false,
    exhausted: false,
    dead: false,
    started: false
  };

  let activeChunks = chunksMod.getActiveChunks(player.x, player.y, 1);
  let nearbyLoot = null;
  let nearbyDoor = null;
  let canRescueNow = false;
  let nearWorkbench = false;
  let canBuildBench = false;

  const invApi = invMod.initInventory(player);
  const toggleBag = invApi && invApi.toggleBag ? invApi.toggleBag : function noop() {};

  mapMod.spawnNextRescueFlare();

  editorMod.initMapEditor(player, function refreshChunks() {
    activeChunks = chunksMod.getActiveChunks(player.x, player.y, 1);
  });

  if (closeCraftBtn) {
    closeCraftBtn.addEventListener('pointerdown', function closeCraft(e) {
      e.preventDefault();
      e.stopPropagation();
      craftModal.classList.remove('open');
    });
  }

  netMod.initNetwork(player, {
    onRemoteDoor: function onRemoteDoor(msg) {
      if (msg.state === 'open') chunksMod.openedDoors.add(msg.key);
      else chunksMod.openedDoors.delete(msg.key);
      for (const c of activeChunks) {
        const d = c.doors.find(function findDoor(item) {
          return item.key === msg.key;
        });
        if (d) d.state = msg.state;
      }
    },
    onRemoteLoot: function onRemoteLoot(msg) {
      chunksMod.lootedIds.add(msg.id);
      for (const c of activeChunks) {
        const idx = c.loot.findIndex(function findLoot(item) {
          return item.id === msg.id;
        });
        if (idx !== -1) c.loot.splice(idx, 1);
      }
    },
    onRemoteZombieKill: function onRemoteZombieKill(msg) {
      chunksMod.killedZombieIds.add(msg.id);
      for (const c of activeChunks) {
        const idx = c.zombies.findIndex(function findZombie(z) {
          return z.id === msg.id;
        });
        if (idx !== -1) c.zombies.splice(idx, 1);
      }
    },
    onRemoteBench: function onRemoteBench(msg) {
      const bench = mapMod.quarryWorkbench;
      if (bench.built || typeof msg.x !== 'number' || typeof msg.y !== 'number') return;
      bench.x = msg.x;
      bench.y = msg.y;
      bench.built = true;
      invMod.showToast('A teammate built a Workbench at the Quarry!');
    },
    onRemoteConvoy: function onRemoteConvoy(msg) {
      if (typeof msg.points === 'number' && msg.points > mapMod.convoyGarage.points) {
        mapMod.convoyGarage.points = msg.points;
      }
      if (typeof msg.specialists === 'number' && msg.specialists > mapMod.convoyGarage.specialists) {
        mapMod.convoyGarage.specialists = msg.specialists;
        invMod.showToast('Teammate rescued a Quarry Specialist! (' + msg.specialists + ' NPCs)');
      }
      if (msg.launched && !mapMod.convoyGarage.launched) {
        mapMod.convoyGarage.launched = true;
        invMod.showToast('IRON CONVOY LAUNCHED! Act 1 Complete!');
      }
    }
  });

  function chooseArchetype(arch) {
    if (!arch || player.started) return;
    invMod.applyArchetypeLoadout(player, arch);
    archBadge.textContent = arch.toUpperCase();
    if (archModal) archModal.classList.add('hidden');
    player.started = true;
    activeChunks = chunksMod.getActiveChunks(player.x, player.y, 1);
    invMod.showToast('Tap the minimap anytime to inspect or edit the 2048x2048 world!');
  }

  window.__applyArchetype = chooseArchetype;
  if (window.__selectedArchetype) {
    chooseArchetype(window.__selectedArchetype);
  }

  document.querySelectorAll('.arch-btn').forEach(function attachArch(btn) {
    const arch = btn.dataset.arch;
    btn.addEventListener('pointerdown', function onDown(e) {
      e.preventDefault();
      e.stopPropagation();
      chooseArchetype(arch);
    });
    btn.addEventListener('click', function onClick(e) {
      e.preventDefault();
      chooseArchetype(arch);
    });
  });

  function bashDoor(d) {
    const weapon = combatMod.WEAPONS[player.equippedWeapon] || combatMod.WEAPONS.fists;
    if (weapon.type === 'ranged') {
      invMod.showToast('Equip a Crowbar or Fire Axe to smash doors!');
      return;
    }
    if (player.stamina < 10) {
      invMod.showToast('Too exhausted to bash door!');
      return;
    }
    player.stamina = Math.max(0, player.stamina - 10);
    const dmg = player.archetype === 'bruiser' ? Math.round(weapon.damage * 1.35) : weapon.damage;
    d.hp = Math.max(0, d.hp - dmg);
    chunksMod.doorDamage.set(d.key, d.hp);

    const mx = d.orient === 'H' ? d.x + 0.5 : d.x;
    const my = d.orient === 'H' ? d.y : d.y + 0.5;
    combatMod.fxList.push({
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
      chunksMod.openedDoors.add(d.key);
      netMod.broadcastWorldEvent({ kind: 'door', key: d.key, state: 'open' });
      invMod.showToast('Smashed door open!');
    } else {
      invMod.showToast('Bashed door (' + Math.ceil((d.hp / d.maxHp) * 100) + '% left)');
    }
  }

  function triggerDoor() {
    if (!nearbyDoor || player.dead) return;
    const d = nearbyDoor;
    if (d.state === 'unlocked') {
      d.state = 'open';
      chunksMod.openedDoors.add(d.key);
      netMod.broadcastWorldEvent({ kind: 'door', key: d.key, state: 'open' });
      invMod.showToast('Opened door');
      return;
    }
    if (d.state === 'open') {
      const mx = d.orient === 'H' ? d.x + 0.5 : d.x;
      const my = d.orient === 'H' ? d.y : d.y + 0.5;
      if (Math.hypot(player.x - mx, player.y - my) < 0.45) {
        invMod.showToast('Step out of doorway first');
        return;
      }
      d.state = 'unlocked';
      chunksMod.openedDoors.delete(d.key);
      netMod.broadcastWorldEvent({ kind: 'door', key: d.key, state: 'unlocked' });
      invMod.showToast('Closed door');
      return;
    }
    if (d.state === 'locked') {
      if (invMod.hasLockpick()) {
        invMod.consumeLockpick(player);
        d.state = 'open';
        chunksMod.openedDoors.add(d.key);
        netMod.broadcastWorldEvent({ kind: 'door', key: d.key, state: 'open' });
        invMod.showToast('Picked lock!');
        return;
      }
      bashDoor(d);
      return;
    }
    if (d.state === 'barricaded') {
      bashDoor(d);
    }
  }

  function triggerConvoyLoad() {
    const garage = mapMod.convoyGarage;
    if (Math.hypot(garage.x - player.x, garage.y - player.y) > 2.4) return;
    if (garage.points >= garage.targetPoints && !garage.launched) {
      garage.launched = true;
      netMod.broadcastWorldEvent({
        kind: 'convoy',
        points: garage.points,
        specialists: garage.specialists,
        launched: true
      });
      gameOverEl.querySelector('h1').style.color = '#4ade80';
      gameOverEl.querySelector('h1').textContent = 'IRON CONVOY LAUNCHED!';
      gameOverEl.querySelector('p').textContent =
        'Act 1 Complete! Departed with ' + garage.specialists + ' Specialists.';
      gameOverEl.querySelector('button').textContent = 'Continue Roaming Act 1';
      gameOverEl.querySelector('button').onclick = function resumeAct1() {
        gameOverEl.classList.remove('show');
      };
      gameOverEl.classList.add('show');
      return;
    }
    const added = invMod.deliverConvoySupplies(player);
    if (added === 0) {
      invMod.showToast('Scavenge Supplies or Heavy Crates in Rockmart!');
      return;
    }
    netMod.broadcastWorldEvent({
      kind: 'convoy',
      points: garage.points,
      specialists: garage.specialists
    });
    invMod.showToast('Loaded +' + added + ' Convoy Supplies & +' + added * 2 + ' Scrap!');
  }

  function buildWorkbench() {
    const cost = mapMod.BENCH_BUILD_COST;
    if ((player.scrap || 0) < cost) {
      invMod.showToast('Need ' + cost + ' Scrap to build a Workbench! Load supplies into the convoy.');
      return;
    }
    // Place it just in front of the player, or right where they stand if that
    // spot is blocked.
    let bx = player.x + Math.cos(player.angle) * 1.3;
    let by = player.y + Math.sin(player.angle) * 1.3;
    if (!chunksMod.isInsideQuarryHub(bx, by) || !mapMod.canWalkTo(bx, by, 0.4, activeChunks)) {
      bx = player.x;
      by = player.y;
    }
    player.scrap -= cost;
    const bench = mapMod.quarryWorkbench;
    bench.x = bx;
    bench.y = by;
    bench.built = true;
    netMod.broadcastWorldEvent({ kind: 'bench', x: bx, y: by });
    invMod.showToast('Workbench built! Craft gear and implants here.');
  }

  function triggerSpecial() {
    if (player.dead) return;
    const ev = mapMod.rescueEvent;
    if (canRescueNow && ev.active && !ev.following) {
      ev.following = true;
      invMod.showToast('Escorting ' + ev.name + ' back to Rockmart Quarry Hub!');
      return;
    }
    if (nearWorkbench) {
      invMod.openCraftingBench(player);
      return;
    }
    if (player.carryingCrate) {
      invMod.dropHeavyCrate(player);
      return;
    }
    if (canBuildBench) {
      buildWorkbench();
      return;
    }
    if (invMod.hasPoliceRadio()) {
      invMod.scanPoliceRadio(player);
    }
  }

  inputMod.initInput(canvas, player, {
    onGrab: function onGrab() {
      const targetItem = nearbyLoot;
      if (invMod.grabLootItem(player, targetItem, activeChunks)) {
        if (targetItem && targetItem.id) {
          netMod.broadcastWorldEvent({ kind: 'loot', id: targetItem.id });
        }
        nearbyLoot = null;
        grabBtn.classList.remove('visible');
      }
    },
    onDoor: triggerDoor,
    onRepair: triggerConvoyLoad,
    onSpecial: triggerSpecial,
    onRotate: function onRotate() {
      const rot = mapMod.rotateCamera();
      invMod.showToast('Camera: ' + rot * 90 + ' deg');
    },
    onToggleBag: toggleBag
  });

  // Every mission that is currently open gets its own arrow, so picking up
  // supplies for the convoy never hides the way to the police station or a
  // rescue in progress.
  function getObjectiveTargets() {
    const qc = mapMod.getQuarryCenter();
    const ev = mapMod.rescueEvent;
    const garage = mapMod.convoyGarage;
    const targets = [];
    if (ev.active && ev.following) {
      targets.push({ x: qc.x, y: qc.y, isGarage: true, color: '#f472b6', label: 'QUARRY' });
    } else if (ev.active && ev.radioPingTimer > 0) {
      targets.push({ x: ev.x, y: ev.y, isGarage: false, color: '#f472b6', label: 'RESCUE' });
    }
    const hauling =
      player.carryingCrate ||
      invMod.inventory.some(function checkConvoy(i) {
        return i.type === 'convoy';
      });
    if (hauling || garage.points >= garage.targetPoints) {
      targets.push({ x: garage.x, y: garage.y, isGarage: true, color: '#4ade80', label: 'GARAGE' });
    }
    if (!invMod.hasPoliceRadio()) {
      targets.push({ x: 1125.5, y: 916.5, isGarage: false, color: '#60a5fa', label: 'POLICE' });
    }
    const loot = getNearestSupplyTarget();
    if (loot && !player.carryingCrate) targets.push(loot);
    if (player.implants.navLens) {
      for (const t of targets) t.dist = Math.hypot(t.x - player.x, t.y - player.y);
    }
    return targets;
  }

  function getNearestSupplyTarget() {
    let closest = null;
    let bestDist = Infinity;
    for (const item of mapMod.getNearbyLootList(activeChunks)) {
      if (item.type === 'convoy' || item.type === 'heavy' || item.type === 'radio') {
        const d = Math.hypot(item.x - player.x, item.y - player.y);
        if (d < bestDist) {
          bestDist = d;
          closest = {
            x: item.x,
            y: item.y,
            isGarage: false,
            color: item.type === 'heavy' ? '#fb923c' : '#38bdf8',
            label: item.type === 'radio' ? 'RADIO' : 'LOOT'
          };
        }
      }
    }
    return closest;
  }

  function stepSimulation(dt) {
    if (!player.started || player.dead) return;
    activeChunks = chunksMod.getActiveChunks(player.x, player.y, 1);

    const ev = mapMod.rescueEvent;
    const garage = mapMod.convoyGarage;
    if (ev.radioPingTimer > 0) {
      ev.radioPingTimer = Math.max(0, ev.radioPingTimer - dt);
    }

    // Keyboard sticks are translated into these same values in input.js.
    let sx = inputMod.sticks.move.dx;
    let sy = inputMod.sticks.move.dy;

    const isMoving = Math.hypot(sx, sy) > 0.1;
    const wantsSprint = !player.carryingCrate && (inputMod.sprintHeld || inputMod.keys['shift']);

    if (wantsSprint && isMoving && player.stamina > 0 && !player.exhausted) {
      player.isSprinting = true;
      player.stamina = Math.max(0, player.stamina - 22 * dt);
      if (player.stamina === 0) player.exhausted = true;
    } else {
      player.isSprinting = false;
      player.stamina = Math.min(player.maxStamina, player.stamina + (isMoving ? 11 : 19) * dt);
      if (player.stamina >= 25) player.exhausted = false;
    }

    player.hunger = Math.max(
      0,
      player.hunger - (player.isSprinting ? 0.95 : isMoving ? 0.45 : 0.2) * dt
    );

    const nearCampfire =
      Math.hypot(mapMod.quarryCampfire.x - player.x, mapMod.quarryCampfire.y - player.y) < 3.2;

    if (nearCampfire && player.hp < player.maxHp) {
      const healRate = mapMod.campUpgrades.medicTent ? 9.0 : 4.5;
      player.hp = Math.min(player.maxHp, player.hp + healRate * dt);
    } else if (player.archetype === 'medic' && player.hp < player.maxHp && player.hunger > 25) {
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
      if (chunksMod.getTileAt(Math.floor(player.x), Math.floor(player.y)) === 4) {
        speed *= 0.75;
      }

      const rx = sx + sy * 2;
      const ry = sy * 2 - sx;
      const len = Math.hypot(rx, ry) || 1;
      const rvx = (rx / len) * speed * dt;
      const rvy = (ry / len) * speed * dt;

      let vx = rvx;
      let vy = rvy;
      if (mapMod.camera.rotation === 1) {
        vx = rvy;
        vy = -rvx;
      } else if (mapMod.camera.rotation === 2) {
        vx = -rvx;
        vy = -rvy;
      } else if (mapMod.camera.rotation === 3) {
        vx = -rvy;
        vy = rvx;
      }

      if (mapMod.canWalkTo(player.x + vx, player.y, player.radius, activeChunks)) player.x += vx;
      if (mapMod.canWalkTo(player.x, player.y + vy, player.radius, activeChunks)) player.y += vy;

      if (
        Math.hypot(inputMod.sticks.look.dx, inputMod.sticks.look.dy) <= 0.15 &&
        inputMod.sticks.move.id !== null
      ) {
        const s1 = mapMod.worldToScreen(player.x + vx, player.y + vy, 0, 0);
        const s0 = mapMod.worldToScreen(player.x, player.y, 0, 0);
        player.angle = Math.atan2(s1.y - s0.y, s1.x - s0.x);
      }
    }

    if (Math.hypot(inputMod.sticks.look.dx, inputMod.sticks.look.dy) > 0.15) {
      player.angle = Math.atan2(inputMod.sticks.look.dy, inputMod.sticks.look.dx);
    }

    if (ev.active && ev.following) {
      const d = Math.hypot(player.x - ev.x, player.y - ev.y);
      if (d > 1.35) {
        const ang = Math.atan2(player.y - ev.y, player.x - ev.x);
        const nx = ev.x + Math.cos(ang) * 4.6 * dt;
        const ny = ev.y + Math.sin(ang) * 4.6 * dt;
        if (mapMod.canWalkTo(nx, ev.y, 0.25, activeChunks)) ev.x = nx;
        if (mapMod.canWalkTo(ev.x, ny, 0.25, activeChunks)) ev.y = ny;
      }
      if (chunksMod.isInsideQuarryHub(ev.x, ev.y)) {
        const qc = mapMod.getQuarryCenter();
        garage.specialists += 1;
        const off = mapMod.rescuedSpecialists.length * 1.8;
        mapMod.rescuedSpecialists.push({
          name: ev.name,
          x: qc.x - 8 + (off % 8),
          y: qc.y - 5 + Math.floor(off / 8) * 1.8
        });
        netMod.broadcastWorldEvent({
          kind: 'convoy',
          points: garage.points,
          specialists: garage.specialists
        });
        invMod.showToast(ev.name + ' joined Rockmart Quarry!');
        mapMod.spawnNextRescueFlare();
      }
    }

    combatMod.updateCombat(dt, player, activeChunks);
    netMod.broadcastPlayerState(player);

    mapMod.camera.x = player.x;
    mapMod.camera.y = player.y;

    const fullySynced = player.assimilation >= 100;
    if (player.hp <= 0 || fullySynced) {
      player.dead = true;
      if (player.carryingCrate) invMod.dropHeavyCrate(player);
      gameOverEl.querySelector('h1').textContent = fullySynced
        ? 'YOU WERE ASSIMILATED'
        : player.hunger === 0
        ? 'YOU STARVED'
        : 'YOU WERE SYNCED';
      gameOverEl.querySelector('button').onclick = function reloadGame() {
        location.reload();
      };
      gameOverEl.classList.add('show');
      return;
    }

    const bagPts = invMod.inventory
      .filter(function filterConvoy(i) {
        return i.type === 'convoy';
      })
      .reduce(function reducePts(s, i) {
        return s + (i.value || 1);
      }, 0);
    const totalCarried = bagPts + (player.carryingCrate ? player.carryingCrate.value || 4 : 0);

    missionPctEl.textContent = garage.points + ' / ' + garage.targetPoints + ' SUPPLIES';
    specCountEl.textContent = garage.specialists + ' NPCs';
    scrapPill.textContent = (player.scrap || 0) + ' SCRAP';
    missionSubEl.textContent = garage.launched
      ? 'Iron Convoy launched! Keep roaming Rockmart and rescuing survivors.'
      : garage.points >= garage.targetPoints
      ? 'Convoy loaded! Go to the Quarry Garage and tap LAUNCH CONVOY.' +
        (garage.specialists === 0 ? ' (Rescue NPCs first to bring them along.)' : '')
      : totalCarried > 0
        ? 'Hauling +' + totalCarried + ' supplies — return to Quarry Garage!' +
          (invMod.hasPoliceRadio() ? '' : ' · Police PD (1125, 916)')
        : 'Search Downtown (1125, 916) for Police Radios or scavenge supplies';
    missionFillEl.style.width = (garage.points / garage.targetPoints) * 100 + '%';

    canRescueNow =
      ev.active && !ev.following && Math.hypot(ev.x - player.x, ev.y - player.y) < 1.8;
    nearWorkbench =
      mapMod.quarryWorkbench.built &&
      Math.hypot(mapMod.quarryWorkbench.x - player.x, mapMod.quarryWorkbench.y - player.y) < 2.2;
    canBuildBench =
      !mapMod.quarryWorkbench.built && chunksMod.isInsideQuarryHub(player.x, player.y);

    if (canRescueNow) {
      specialBtn.innerHTML = 'RESCUE<br/>NPC';
      specialBtn.classList.add('visible');
    } else if (nearWorkbench) {
      specialBtn.innerHTML = 'CRAFT<br/>BENCH';
      specialBtn.classList.add('visible');
    } else if (player.carryingCrate) {
      specialBtn.innerHTML = 'DROP<br/>CRATE';
      specialBtn.classList.add('visible');
    } else if (canBuildBench) {
      specialBtn.innerHTML = 'BUILD<br/>BENCH';
      specialBtn.classList.add('visible');
    } else if (invMod.hasPoliceRadio() && ev.active && !ev.following) {
      specialBtn.innerHTML = 'SCAN<br/>RADIO';
      specialBtn.classList.add('visible');
    } else {
      specialBtn.classList.remove('visible');
    }

    nearbyDoor = null;
    let bestD = 1.45;
    for (const c of activeChunks) {
      for (const d of c.doors) {
        const mx = d.orient === 'H' ? d.x + 0.5 : d.x;
        const my = d.orient === 'H' ? d.y : d.y + 0.5;
        const dist = Math.hypot(mx - player.x, my - player.y);
        if (dist < bestD) {
          bestD = dist;
          nearbyDoor = d;
        }
      }
    }
    if (nearbyDoor) {
      doorBtn.innerHTML =
        nearbyDoor.state === 'open'
          ? 'CLOSE<br/>DOOR'
          : nearbyDoor.state === 'locked' && invMod.hasLockpick()
          ? 'PICK<br/>LOCK'
          : 'OPEN<br/>DOOR';
      doorBtn.classList.add('visible');
    } else {
      doorBtn.classList.remove('visible');
    }

    const distG = Math.hypot(garage.x - player.x, garage.y - player.y);
    if (distG <= 2.4 && (totalCarried > 0 || garage.points >= garage.targetPoints)) {
      repairBtn.innerHTML =
        garage.points >= garage.targetPoints ? 'LAUNCH<br/>CONVOY' : 'LOAD<br/>CONVOY';
      repairBtn.classList.add('visible');
    } else {
      repairBtn.classList.remove('visible');
    }

    nearbyLoot = null;
    let bestL = 1.15;
    for (const item of mapMod.getNearbyLootList(activeChunks)) {
      const dist = Math.hypot(item.x - player.x, item.y - player.y);
      if (dist < bestL) {
        bestL = dist;
        nearbyLoot = item;
      }
    }
    if (nearbyLoot) {
      grabBtn.innerHTML =
        'GRAB<br/><span style="font-size:10px;font-weight:500;">' + nearbyLoot.name + '</span>';
      grabBtn.classList.add('visible');
    } else {
      grabBtn.classList.remove('visible');
    }

    const zone = chunksMod.getZoneInfo(player.x, player.y);
    hpFill.style.width = (player.hp / player.maxHp) * 100 + '%';
    stamFill.style.width = player.stamina + '%';
    stamFill.style.background = player.exhausted ? '#94a3b8' : '#38bdf8';
    foodFill.style.width = player.hunger + '%';
    foodFill.style.background = player.hunger < 25 ? '#ef4444' : '#f59e0b';
    hpVal.textContent = Math.ceil(player.hp) + '/' + player.maxHp;
    stamVal.textContent = Math.ceil(player.stamina) + '%';
    foodVal.textContent = Math.ceil(player.hunger) + '%';
    assimFill.style.width = Math.min(100, player.assimilation) + '%';
    assimFill.style.background = player.assimilation >= 75 ? '#ec4899' : '#a855f7';
    assimVal.textContent = Math.round(player.assimilation) + '%';
    coordsEl.style.color = zone.color;
    coordsEl.textContent = zone.name + ' • ' + Math.floor(player.x) + ',' + Math.floor(player.y);
  }

  let lastTime = performance.now();
  function frameLoop(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    try {
      stepSimulation(dt);
      renderMod.renderFrame(ctx, player, activeChunks, nearbyLoot, nearbyDoor, getObjectiveTargets());
      renderMod.renderMinimap(mctx, player, activeChunks);
    } catch (err) {
      showLoopError('LOOP ERROR', err);
      return;
    }

    requestAnimationFrame(frameLoop);
  }

  requestAnimationFrame(frameLoop);
}

runIsoWalk().catch(function onRunError(err) {
  showLoopError('RUN ERROR', err);
});
