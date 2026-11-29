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
    gear: {},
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
    onRemoteAct2Complete: function onRemoteAct2Complete() {
      if (!mapMod.act2.started) mapMod.startAct2();
      for (const t of mapMod.syncTowers) t.down = true;
      finishAct2(false);
    },
    onRemoteTower: function onRemoteTower(msg) {
      const tower = mapMod.syncTowers.find(function findTower(t) {
        return t.id === msg.id;
      });
      if (tower) takeTowerOffline(tower, false);
    },
    onRemoteBench: function onRemoteBench(msg) {
      const atCamp = msg.site === 'camp';
      const bench = atCamp ? mapMod.corridorCamp.bench : mapMod.quarryWorkbench;
      if (bench.built || typeof msg.x !== 'number' || typeof msg.y !== 'number') return;
      bench.x = msg.x;
      bench.y = msg.y;
      bench.built = true;
      invMod.showToast(
        atCamp ? 'A teammate built a Workbench at the Corridor camp!' : 'A teammate built a Workbench at the Quarry!'
      );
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
        mapMod.startAct2();
        invMod.showToast('Teammate launched the Iron Convoy! ACT 2: follow the CAMP arrow to US-278.');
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
      mapMod.startAct2();
      gameOverEl.querySelector('h1').style.color = '#4ade80';
      gameOverEl.querySelector('h1').textContent = 'ACT 1 COMPLETE';
      gameOverEl.querySelector('p').textContent =
        'The Iron Convoy rolled out with ' +
        garage.specialists +
        ' Specialists... then stalled on the US-278 Corridor. Sync Relay towers are ' +
        'jamming the road with an "always-on productivity update". Meet the convoy at its new camp.';
      gameOverEl.querySelector('button').textContent = 'Begin Act 2: Signal Loss';
      gameOverEl.querySelector('button').onclick = function beginAct2() {
        gameOverEl.classList.remove('show');
        invMod.showToast('ACT 2: Follow the CAMP arrow to the convoy on US-278.');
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

  // Each safe zone (Quarry, and the Corridor camp in Act 2) can hold one
  // player-built workbench.
  function getBenchSites() {
    const sites = [
      {
        site: 'quarry',
        bench: mapMod.quarryWorkbench,
        playerInside: chunksMod.isInsideQuarryHub(player.x, player.y),
        contains: chunksMod.isInsideQuarryHub
      }
    ];
    if (mapMod.act2.started) {
      sites.push({
        site: 'camp',
        bench: mapMod.corridorCamp.bench,
        playerInside: mapMod.isInsideCorridorCamp(player.x, player.y),
        contains: mapMod.isInsideCorridorCamp
      });
    }
    return sites;
  }

  function buildWorkbench() {
    const target = getBenchSites().find(function findBuildable(s) {
      return s.playerInside && !s.bench.built;
    });
    if (!target) return;
    const cost = mapMod.BENCH_BUILD_COST;
    if ((player.scrap || 0) < cost) {
      invMod.showToast('Need ' + cost + ' Scrap to build a Workbench! Load supplies into the convoy.');
      return;
    }
    // Place it just in front of the player, or right where they stand if that
    // spot is blocked.
    let bx = player.x + Math.cos(player.angle) * 1.3;
    let by = player.y + Math.sin(player.angle) * 1.3;
    if (!target.contains(bx, by) || !mapMod.canWalkTo(bx, by, 0.4, activeChunks)) {
      bx = player.x;
      by = player.y;
    }
    player.scrap -= cost;
    target.bench.x = bx;
    target.bench.y = by;
    target.bench.built = true;
    netMod.broadcastWorldEvent({ kind: 'bench', site: target.site, x: bx, y: by });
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
    const plantTower = getPlantableTower();
    if (plantTower) {
      plantJammer(plantTower);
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
    if (mapMod.act2.started) {
      const camp = mapMod.corridorCamp;
      if (!mapMod.act2.campReached || hauling) {
        targets.push({ x: camp.x, y: camp.y, isGarage: true, color: '#4ade80', label: 'CAMP' });
      }
      const tower = getNearestStandingTower();
      if (tower) {
        targets.push({ x: tower.x, y: tower.y, isGarage: false, color: '#ef4444', label: 'RELAY' });
      } else if (!mapMod.act2.complete) {
        const clinic = chunksMod.CLINIC;
        targets.push({ x: clinic.doorX, y: clinic.doorY, isGarage: false, color: '#a855f7', label: 'CLINIC' });
      }
    } else if (hauling || garage.points >= garage.targetPoints) {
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

  function getNearestStandingTower() {
    let best = null;
    let bestDist = Infinity;
    for (const t of mapMod.syncTowers) {
      if (t.down) continue;
      const d = Math.hypot(t.x - player.x, t.y - player.y);
      if (d < bestDist) {
        bestDist = d;
        best = t;
      }
    }
    return best;
  }

  // ---- Signal Jammer: planting, holding the area, relay waves ----
  let jam = null;

  function getPlantableTower() {
    if (!mapMod.act2.started || jam || !invMod.hasJammer()) return null;
    const t = getNearestStandingTower();
    if (!t) return null;
    return Math.hypot(t.x - player.x, t.y - player.y) <= mapMod.JAM_PLANT_RANGE ? t : null;
  }

  function plantJammer(tower) {
    if (!invMod.consumeJammer(player)) return;
    jam = { tower, progress: 0, waveTimer: 2, wave: 0, paused: false };
    tower.jam = { progress: 0, paused: false };
    invMod.showToast('Jammer planted! Uploading... hold the area. The Synced are coming!');
  }

  function spawnRelayWave() {
    const tower = jam.tower;
    const wave = jam.wave;
    const count = 2 + Math.min(wave, 2);
    let spawned = 0;
    for (let i = 0; i < count * 4 && spawned < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 9 + Math.random() * 4;
      const x = tower.x + Math.cos(ang) * dist;
      const y = tower.y + Math.sin(ang) * dist;
      if (!mapMod.canWalkTo(x, y, 0.3, activeChunks)) continue;
      // Later waves bring sprinters, and the last waves a brute.
      const ring = wave >= 3 && spawned === 0 ? 3 : wave >= 1 ? 2 : 1;
      const id = 'wave-' + tower.id + '-' + Date.now() + '-' + wave + '-' + i;
      if (chunksMod.spawnHuntingSynced(id, x, y, ring, tower.x, tower.y)) spawned++;
    }
    jam.wave++;
  }

  function updateJam(dt) {
    if (!jam) return;
    const tower = jam.tower;
    if (tower.down) {
      jam = null;
      return;
    }
    jam.paused = Math.hypot(tower.x - player.x, tower.y - player.y) > mapMod.JAM_HOLD_RANGE;
    if (!jam.paused) {
      jam.progress = Math.min(1, jam.progress + dt / mapMod.JAM_DURATION);
      jam.waveTimer -= dt;
      if (jam.waveTimer <= 0) {
        spawnRelayWave();
        jam.waveTimer = mapMod.JAM_WAVE_INTERVAL;
      }
    }
    tower.jam = { progress: jam.progress, paused: jam.paused };
    if (jam.progress >= 1) {
      jam = null;
      takeTowerOffline(tower, true);
    }
  }

  function takeTowerOffline(tower, byMe) {
    if (tower.down) return;
    tower.down = true;
    tower.jam = null;
    if (jam && jam.tower === tower) jam = null;
    const down = mapMod.syncTowers.filter(function isDown(t) {
      return t.down;
    }).length;
    chunksMod.setSwarmReduction(down * 0.2);
    const allDown = down === mapMod.syncTowers.length;
    if (byMe) {
      player.scrap = (player.scrap || 0) + 6;
      // The relay's maintenance locker always holds a Neural Detox kit.
      invMod.giveOrDropItem(player, invMod.makeDetoxKit());
      netMod.broadcastWorldEvent({ kind: 'tower', id: tower.id });
    }
    invMod.showToast(
      allDown
        ? 'ALL SYNC RELAYS OFFLINE! The Synced are scattering across Rockmart.'
        : (byMe
            ? tower.name + ' is OFFLINE! +6 Scrap & a Neural Detox kit. '
            : 'A teammate took ' + tower.name + ' offline! ') + 'The swarm is thinning.'
    );
  }

  // ---- OptiMax Clinic boss: the Regional Manager ----
  const BOSS_ID = 'boss-regional-manager';
  const BOSS_STATS = {
    kind: 'manager',
    title: 'REGIONAL MANAGER',
    hp: 1100,
    speed: 1.9,
    dmg: 24,
    color: '#312e81',
    scale: 1.7,
    isBoss: true
  };
  let bossTimers = { intern: 6, meeting: 10, warned: false };
  let act2Ending = false;

  function allRelaysDown() {
    return mapMod.syncTowers.every(function isDown(t) {
      return t.down;
    });
  }

  function findBoss() {
    for (const c of activeChunks) {
      for (const z of c.zombies) if (z.id === BOSS_ID) return z;
    }
    return null;
  }

  function updateBoss(dt) {
    if (player.meetingTimer > 0) player.meetingTimer = Math.max(0, player.meetingTimer - dt);
    if (!mapMod.act2.started || mapMod.act2.complete) return;
    if (chunksMod.killedZombieIds.has(BOSS_ID)) {
      finishAct2(true);
      return;
    }
    if (!allRelaysDown()) return;
    const clinic = chunksMod.CLINIC;
    const nearClinic = Math.hypot(clinic.x - player.x, clinic.y - player.y) < 28;
    let boss = findBoss();
    if (!boss && nearClinic) {
      boss = chunksMod.spawnCustomSynced(BOSS_ID, clinic.bossX, clinic.bossY, BOSS_STATS);
      bossTimers = { intern: 6, meeting: 10, warned: false };
      if (boss) invMod.showToast('The REGIONAL MANAGER looks up from a spreadsheet. "Let\'s circle back... on YOU."');
    }
    if (!boss || !boss.aggro) return;

    // Calls in interns every 12s (max 6 alive).
    bossTimers.intern -= dt;
    if (bossTimers.intern <= 0) {
      bossTimers.intern = 12;
      let interns = 0;
      for (const c of activeChunks) {
        for (const z of c.zombies) if (z.isIntern) interns++;
      }
      for (let i = 0; i < 2 && interns < 6; i++) {
        const ang = Math.random() * Math.PI * 2;
        const x = boss.x + Math.cos(ang) * 2.5;
        const y = boss.y + Math.sin(ang) * 2.5;
        if (!mapMod.canWalkTo(x, y, 0.3, activeChunks)) continue;
        const id = 'intern-' + Date.now() + '-' + i;
        if (chunksMod.spawnHuntingSynced(id, x, y, 1, player.x, player.y)) {
          for (const c of activeChunks) {
            const z = c.zombies.find(function findIntern(zz) {
              return zz.id === id;
            });
            if (z) z.isIntern = true;
          }
          interns++;
        }
      }
      invMod.showToast('"Interns! Synergize!" Two interns rush in.');
    }

    // Mandatory meeting: a warning, then everyone within 7 tiles is slowed.
    bossTimers.meeting -= dt;
    if (bossTimers.meeting <= 1.5 && !bossTimers.warned) {
      bossTimers.warned = true;
      boss.meetingWarn = 1.5;
      invMod.showToast('⚠ The Regional Manager is scheduling a MANDATORY MEETING... get distance!');
    }
    if (boss.meetingWarn > 0) boss.meetingWarn = Math.max(0, boss.meetingWarn - dt);
    if (bossTimers.meeting <= 0) {
      bossTimers.meeting = 15;
      bossTimers.warned = false;
      if (Math.hypot(boss.x - player.x, boss.y - player.y) < 7) {
        player.meetingTimer = 3.5;
        invMod.showToast('MANDATORY MEETING! You\'re stuck in a calendar invite (slowed).');
      }
    }
  }

  function finishAct2(byMe) {
    if (mapMod.act2.complete || act2Ending) return;
    act2Ending = true;
    mapMod.act2.complete = true;
    if (byMe) {
      player.scrap = (player.scrap || 0) + 15;
      invMod.giveOrDropItem(player, invMod.makeDetoxKit());
      invMod.giveOrDropItem(player, invMod.makeDetoxKit());
      netMod.broadcastWorldEvent({ kind: 'act2_complete' });
    }
    const h1 = gameOverEl.querySelector('h1');
    h1.style.color = '#a855f7';
    h1.textContent = 'ACT 2 COMPLETE: SIGNAL LOST';
    gameOverEl.querySelector('p').textContent =
      'The Regional Manager\'s quarterly targets will never be met. With the relays dark and the ' +
      'OptiMax Clinic offline, the Synced across Rockmart stumble like a frozen video call. ' +
      'The Iron Convoy can finally roll... toward the Perimeter Quarantine Wall.' +
      (byMe ? ' (+15 Scrap, 2 Neural Detox kits)' : '');
    const btn = gameOverEl.querySelector('button');
    btn.textContent = 'Keep Roaming Rockmart';
    btn.onclick = function closeAct2Ending() {
      gameOverEl.classList.remove('show');
    };
    gameOverEl.classList.add('show');
  }

  function countImplants() {
    return Object.values(player.implants).filter(Boolean).length;
  }

  // Standing relays pull implanted players toward assimilation: stronger the
  // closer you are and the more implants you carry. No implants, no pull.
  let wasInSignal = false;
  function updateSignalPull(dt) {
    player.signalPull = 0;
    if (!mapMod.act2.started) return;
    let strength = 0;
    for (const t of mapMod.syncTowers) {
      if (t.down) continue;
      const d = Math.hypot(t.x - player.x, t.y - player.y);
      if (d < mapMod.TOWER_PULL_RADIUS) strength = Math.max(strength, 1 - d / mapMod.TOWER_PULL_RADIUS);
    }
    const inSignal = strength > 0;
    const implants = countImplants();
    const hood = !!player.gear.faradayHood;
    if (inSignal && !wasInSignal) {
      invMod.showToast(
        implants === 0
          ? 'Sync Relay signal detected. With no implants, it can\'t reach you.'
          : hood
          ? 'Relay signal! Your Faraday Hood blocks most of the pull.'
          : 'SIGNAL PULL! Your implants are syncing with the Relay. Get clear!'
      );
    }
    wasInSignal = inSignal;
    if (!inSignal || implants === 0) return;
    // Faraday Hood blocks 75% of the pull.
    player.signalPull = (0.25 + strength * 0.75) * implants * (hood ? 0.25 : 1);
    player.assimilation = Math.min(100, player.assimilation + player.signalPull * dt);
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
      const calm = player.implants.calmPatch ? 1.5 : 1;
      player.stamina = Math.min(player.maxStamina, player.stamina + (isMoving ? 11 : 19) * calm * dt);
      if (player.stamina >= 25) player.exhausted = false;
    }

    player.hunger = Math.max(
      0,
      player.hunger - (player.isSprinting ? 0.95 : isMoving ? 0.45 : 0.2) * dt
    );

    const campFire = mapMod.corridorCamp.campfire;
    const nearCampfire =
      Math.hypot(mapMod.quarryCampfire.x - player.x, mapMod.quarryCampfire.y - player.y) < 3.2 ||
      (mapMod.act2.started && Math.hypot(campFire.x - player.x, campFire.y - player.y) < 3.2);

    if (mapMod.act2.started && !mapMod.act2.campReached && mapMod.isInsideCorridorCamp(player.x, player.y)) {
      mapMod.act2.campReached = true;
      invMod.showToast('Convoy camp secured! The campfire heals, and you can build a Workbench here.');
    }
    updateSignalPull(dt);
    updateJam(dt);
    updateBoss(dt);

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
      if (player.meetingTimer > 0) speed *= 0.45;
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

    const towersDown = mapMod.syncTowers.filter(function isDown(t) {
      return t.down;
    }).length;
    const towersLeft = mapMod.syncTowers.length - towersDown;
    missionPctEl.textContent = mapMod.act2.complete
      ? 'ACT 2 COMPLETE'
      : mapMod.act2.started && towersLeft === 0
      ? 'ACT 2 • BOSS: OPTIMAX CLINIC'
      : mapMod.act2.started
      ? 'ACT 2 • ' + towersLeft + ' RELAYS LEFT'
      : garage.points + ' / ' + garage.targetPoints + ' SUPPLIES';
    specCountEl.textContent = garage.specialists + ' NPCs';
    scrapPill.textContent = (player.scrap || 0) + ' SCRAP';
    missionSubEl.textContent = jam
      ? jam.paused
        ? '⚠ UPLOAD PAUSED — get back to the ' + jam.tower.name + '!'
        : 'JAMMING ' + jam.tower.name + ' — ' + Math.floor(jam.progress * 100) + '% · hold the area!'
      : player.signalPull > 0
      ? '⚠ SIGNAL PULL +' + player.signalPull.toFixed(1) + '%/s assimilation — move away from the Relay!'
      : mapMod.act2.started && !mapMod.act2.campReached
      ? 'ACT 2: Follow the CAMP arrow to the convoy on US-278 (930, 530).'
      : player.meetingTimer > 0
      ? '⚠ STUCK IN A MANDATORY MEETING — slowed!'
      : mapMod.act2.complete
      ? 'ACT 2 COMPLETE! The road to the Perimeter Quarantine Wall is open... (Act 3 coming soon)'
      : mapMod.act2.started && towersLeft === 0
      ? 'All relays down! Raid the OptiMax Wellness Clinic (CLINIC arrow) and defeat the Regional Manager.'
      : mapMod.act2.started && invMod.hasJammer()
      ? 'Take your Signal Jammer to a RELAY and plant it (stand right next to the tower).'
      : mapMod.act2.started
      ? 'Craft a Signal Jammer at a Workbench (5 scrap + carry a Police Radio), then plant it at a RELAY.'
      : garage.launched
      ? 'Iron Convoy launched! Keep roaming Rockmart and rescuing survivors.'
      : garage.points >= garage.targetPoints
      ? 'Convoy loaded! Go to the Quarry Garage and tap LAUNCH CONVOY.' +
        (garage.specialists === 0 ? ' (Rescue NPCs first to bring them along.)' : '')
      : totalCarried > 0
        ? 'Hauling +' + totalCarried + ' supplies — return to Quarry Garage!' +
          (invMod.hasPoliceRadio() ? '' : ' · Police PD (1125, 916)')
        : 'Search Downtown (1125, 916) for Police Radios or scavenge supplies';
    missionFillEl.style.width =
      (mapMod.act2.started
        ? (towersDown / mapMod.syncTowers.length) * 100
        : (garage.points / garage.targetPoints) * 100) + '%';

    canRescueNow =
      ev.active && !ev.following && Math.hypot(ev.x - player.x, ev.y - player.y) < 1.8;
    const benchSites = getBenchSites();
    nearWorkbench = benchSites.some(function isNearBench(s) {
      return s.bench.built && Math.hypot(s.bench.x - player.x, s.bench.y - player.y) < 2.2;
    });
    canBuildBench = benchSites.some(function isBuildable(s) {
      return s.playerInside && !s.bench.built;
    });

    if (canRescueNow) {
      specialBtn.innerHTML = 'RESCUE<br/>NPC';
      specialBtn.classList.add('visible');
    } else if (getPlantableTower()) {
      specialBtn.innerHTML = 'PLANT<br/>JAMMER';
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
    if (distG <= 2.4 && (totalCarried > 0 || (garage.points >= garage.targetPoints && !garage.launched))) {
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
    const pulsing = player.signalPull > 0 && Math.floor(performance.now() / 300) % 2 === 0;
    assimFill.style.background = pulsing ? '#f43f5e' : player.assimilation >= 75 ? '#ec4899' : '#a855f7';
    assimVal.textContent = (player.signalPull > 0 ? '▲ ' : '') + Math.round(player.assimilation) + '%';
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
