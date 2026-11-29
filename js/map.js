import { getTileAt, droppedLoot, isInsideQuarryHub } from './chunks.js';

export const WORLD_SIZE = 2048;
export const CENTER = 1024;
export const QUARRY_X = 1008;
export const QUARRY_Y = 1460;
export const QUARRY_RX = 46;
export const QUARRY_RY = 38;

export const TILE_W = 64;
export const TILE_H = 32;

export const camera = {
  x: QUARRY_X - 1.5,
  y: QUARRY_Y - 1.5,
  zoom: 1.0,
  rotation: 0
};

export function rotateCamera() {
  camera.rotation = (camera.rotation + 1) % 4;
  return camera.rotation;
}

export function getQuarryCenter() {
  return { x: QUARRY_X, y: QUARRY_Y };
}

export const convoyGarage = {
  x: QUARRY_X - 6,
  y: QUARRY_Y - 4,
  points: 0,
  targetPoints: 20,
  specialists: 0,
  launched: false
};

// The workbench doesn't exist until a player builds it inside the Quarry hub;
// x/y are set to wherever it gets placed.
export const BENCH_BUILD_COST = 3;
export const quarryWorkbench = {
  x: QUARRY_X + 4,
  y: QUARRY_Y - 3,
  built: false
};

// ---- Act 2: Signal Loss ----------------------------------------------------
// Launching the convoy starts Act 2. The convoy parks at a camp on the US-278
// Commercial Corridor, and three Sync Relay towers broadcast a signal that
// pulls implanted players toward assimilation.
export const act2 = {
  started: false,
  campReached: false,
  complete: false
};

export const corridorCamp = {
  x: 930,
  y: 530,
  radius: 8,
  campfire: { x: 931, y: 532 },
  convoy: { x: 926, y: 527 },
  bench: { x: 934, y: 527, built: false }
};

export const TOWER_PULL_RADIUS = 60;
// Planting a Signal Jammer: stand within PLANT range, then hold the area
// (stay within HOLD range) for the upload while waves of Synced attack.
export const JAM_PLANT_RANGE = 3;
export const JAM_HOLD_RANGE = 14;
export const JAM_DURATION = 40;
export const JAM_WAVE_INTERVAL = 9;
export const syncTowers = [
  { id: 'eastbrook', name: 'Eastbrook Relay', x: 1566, y: 1486, down: false },
  { id: 'cedar', name: 'Cedar Valley Relay', x: 640, y: 1480, down: false },
  { id: 'corridor', name: 'US-278 Relay', x: 1500, y: 520, down: false }
];

export function isInsideCorridorCamp(x, y) {
  return act2.started && Math.hypot(x - corridorCamp.x, y - corridorCamp.y) <= corridorCamp.radius;
}

// Places the Synced won't enter and won't attack you in.
export function isInsideSafeZone(x, y) {
  return isInsideQuarryHub(x, y) || isInsideCorridorCamp(x, y);
}

export function startAct2() {
  if (act2.started) return false;
  act2.started = true;
  convoyGarage.launched = true;
  // The convoy now lives at the Corridor camp; loading supplies happens there.
  convoyGarage.x = corridorCamp.convoy.x;
  convoyGarage.y = corridorCamp.convoy.y;
  return true;
}

export const quarryCampfire = {
  x: QUARRY_X + 1,
  y: QUARRY_Y + 2
};

export const campUpgrades = {
  armory: false,
  medicTent: false
};

export const rescuedSpecialists = [];

const RESCUE_CANDIDATES = [
  {
    name: 'Dr. Elena Vance',
    role: 'Trauma Surgeon',
    x: 1128,
    y: 912,
    callout: 'Pinned down near Downtown Rockmart Clinic on Marble St! Send help!'
  },
  {
    name: 'Marcus Cole',
    role: 'Diesel Mechanic',
    x: 1095,
    y: 1180,
    callout: 'Trapped inside the S Marble St auto bay—Synced crowding the shutter, scanning for faces!'
  },
  {
    name: 'Sgt. Maya Lin',
    role: 'Comms Specialist',
    x: 1140,
    y: 895,
    callout: 'Broadcasting from Rockmart Precinct roof—need escort to the Quarry!'
  },
  {
    name: 'Owen Mercer',
    role: 'Quarry Blaster',
    x: 960,
    y: 1320,
    callout: 'Cornered by the north quarry access road—low on flares!'
  }
];

let rescueIndex = 0;

export const rescueEvent = {
  active: false,
  following: false,
  name: '',
  role: '',
  x: 1128,
  y: 912,
  callout: '',
  radioPingTimer: 0
};

export function spawnNextRescueFlare() {
  const spec = RESCUE_CANDIDATES[rescueIndex % RESCUE_CANDIDATES.length];
  rescueIndex += 1;
  rescueEvent.active = true;
  rescueEvent.following = false;
  rescueEvent.name = spec.name;
  rescueEvent.role = spec.role;
  rescueEvent.x = spec.x;
  rescueEvent.y = spec.y;
  rescueEvent.callout = spec.callout;
  rescueEvent.radioPingTimer = 0;
}

function rotateOffset(dx, dy, rot) {
  if (rot === 1) return { rx: -dy, ry: dx };
  if (rot === 2) return { rx: -dx, ry: -dy };
  if (rot === 3) return { rx: dy, ry: -dx };
  return { rx: dx, ry: dy };
}

export function rotateCoords(wx, wy) {
  return rotateOffset(wx, wy, camera.rotation);
}

export function worldToScreen(wx, wy, camX = camera.x, camY = camera.y) {
  const dx = wx - camX;
  const dy = wy - camY;
  const { rx, ry } = rotateOffset(dx, dy, camera.rotation);
  const zoom = camera.zoom || 1;
  const sx = (rx - ry) * (TILE_W * 0.5) * zoom + window.innerWidth * 0.5;
  const sy = (rx + ry) * (TILE_H * 0.5) * zoom + window.innerHeight * 0.5;
  return { x: sx, y: sy };
}

export function screenToWorld(sx, sy, camX = camera.x, camY = camera.y) {
  const zoom = camera.zoom || 1;
  const nx = (sx - window.innerWidth * 0.5) / (TILE_W * 0.5 * zoom);
  const ny = (sy - window.innerHeight * 0.5) / (TILE_H * 0.5 * zoom);
  const rx = (nx + ny) * 0.5;
  const ry = (ny - nx) * 0.5;
  const invRot = (4 - (camera.rotation % 4)) % 4;
  const { rx: dx, ry: dy } = rotateOffset(rx, ry, invRot);
  return { x: camX + dx, y: camY + dy };
}

export function isSolidTile(tile, tx, ty) {
  if (tile === 2) return true;
  if (typeof tx === 'number' && typeof ty === 'number') {
    if (tx < 0 || ty < 0 || tx >= WORLD_SIZE || ty >= WORLD_SIZE) return true;
  }
  return false;
}

// Closed doors sit on a tile edge, so they collide as a thin strip along that
// edge (same thickness as walls) rather than blocking a whole tile.
function hitsClosedDoor(nx, ny, radius, activeChunks) {
  if (!Array.isArray(activeChunks)) return false;
  const pad = Math.max(0.08, radius * 0.55);
  for (const c of activeChunks) {
    if (!c || !Array.isArray(c.doors)) continue;
    for (const d of c.doors) {
      if (d.state === 'open') continue;
      if (d.orient === 'H') {
        if (nx >= d.x - pad && nx <= d.x + 1 + pad && Math.abs(ny - d.y) < pad) return true;
      } else {
        if (ny >= d.y - pad && ny <= d.y + 1 + pad && Math.abs(nx - d.x) < pad) return true;
      }
    }
  }
  return false;
}

function getBuildingWallMaps(activeChunks) {
  const maps = [];
  if (!Array.isArray(activeChunks)) return maps;
  for (const c of activeChunks) {
    if (!c || !Array.isArray(c.buildings)) continue;
    for (const b of c.buildings) {
      if (b.edgeWalls) maps.push(b.edgeWalls);
      else if (b.floors && b.floors[0] && b.floors[0].edgeWalls) maps.push(b.floors[0].edgeWalls);
    }
  }
  return maps;
}

function isOpenDoorAtWall(wall, activeChunks) {
  if (!Array.isArray(activeChunks)) return false;
  for (const c of activeChunks) {
    if (!c || !Array.isArray(c.doors)) continue;
    for (const d of c.doors) {
      if (d.state === 'open' && d.orient === wall.orient && d.x === wall.x && d.y === wall.y) {
        return true;
      }
    }
  }
  return false;
}

function hitsBuildingWall(nx, ny, radius, activeChunks) {
  const wallMaps = getBuildingWallMaps(activeChunks);
  const pad = Math.max(0.08, radius * 0.55);

  for (const walls of wallMaps) {
    for (const wall of walls.values()) {
      if (isOpenDoorAtWall(wall, activeChunks)) continue;
      if (wall.orient === 'H') {
        if (nx >= wall.x - pad && nx <= wall.x + 1 + pad && Math.abs(ny - wall.y) < pad) {
          return true;
        }
      } else {
        if (ny >= wall.y - pad && ny <= wall.y + 1 + pad && Math.abs(nx - wall.x) < pad) {
          return true;
        }
      }
    }
  }
  return false;
}

function hitsInteriorFurniture(nx, ny, radius, activeChunks) {
  if (!Array.isArray(activeChunks)) return false;
  for (const c of activeChunks) {
    if (!c || !Array.isArray(c.buildings)) continue;
    for (const b of c.buildings) {
      const props = Array.isArray(b.props)
        ? b.props
        : b.floors && b.floors[0] && Array.isArray(b.floors[0].props)
        ? b.floors[0].props
        : [];
      for (const p of props) {
        if (!p || p.walkable || p.kind === 'rug') continue;
        const x1 = p.x - radius;
        const y1 = p.y - radius;
        const x2 = p.x + (p.w || 1) + radius;
        const y2 = p.y + (p.d || 1) + radius;
        if (nx > x1 && nx < x2 && ny > y1 && ny < y2) {
          return true;
        }
      }
    }
  }
  return false;
}

function hitsSolidProp(nx, ny, radius, activeChunks) {
  if (!Array.isArray(activeChunks)) return false;
  for (const c of activeChunks) {
    if (!c || !Array.isArray(c.props)) continue;
    for (const p of c.props) {
      if (!p || !p.solid) continue;
      const pr = p.kind === 'car' ? 0.85 : (p.w || 0.6) * 0.45;
      if (Math.hypot(nx - p.x, ny - p.y) < radius + pr) {
        return true;
      }
    }
  }
  return false;
}

export function canWalkTo(nx, ny, radius = 0.28, activeChunks = []) {
  if (nx < 2 || ny < 2 || nx >= WORLD_SIZE - 2 || ny >= WORLD_SIZE - 2) {
    return false;
  }

  const offsets = [
    [-radius, -radius],
    [radius, -radius],
    [-radius, radius],
    [radius, radius],
    [0, 0]
  ];

  for (let i = 0; i < offsets.length; i++) {
    const px = nx + offsets[i][0];
    const py = ny + offsets[i][1];
    const tx = Math.floor(px);
    const ty = Math.floor(py);

    const tile = getTileAt(tx, ty);
    if (isSolidTile(tile, tx, ty)) return false;
  }

  if (hitsClosedDoor(nx, ny, radius, activeChunks)) {
    return false;
  }

  if (hitsBuildingWall(nx, ny, radius, activeChunks)) {
    return false;
  }

  if (hitsInteriorFurniture(nx, ny, radius, activeChunks)) {
    return false;
  }

  if (hitsSolidProp(nx, ny, radius, activeChunks)) {
    return false;
  }

  return true;
}

export function getBuildingAt(wx, wy, activeChunks = []) {
  for (const c of activeChunks) {
    if (!c || !Array.isArray(c.buildings)) continue;
    for (const b of c.buildings) {
      if (wx >= b.x1 && wx <= b.x2 && wy >= b.y1 && wy <= b.y2) {
        return b;
      }
    }
  }
  return null;
}

export function isBuildingRevealed(building, player, activeChunks = []) {
  if (!building) return false;
  if (building.defaultRevealed) return true;
  if (!player) return false;
  const px = Math.floor(player.x);
  const py = Math.floor(player.y);
  if (px >= building.x1 && px <= building.x2 && py >= building.y1 && py <= building.y2) {
    return true;
  }
  const hit = getBuildingAt(px, py, activeChunks);
  return hit && hit.id === building.id;
}

export function getNearbyLootList(activeChunks = []) {
  const list = [];
  if (Array.isArray(droppedLoot)) {
    for (let i = 0; i < droppedLoot.length; i++) {
      list.push(droppedLoot[i]);
    }
  }
  for (let i = 0; i < activeChunks.length; i++) {
    const chunk = activeChunks[i];
    if (chunk && Array.isArray(chunk.loot)) {
      for (let j = 0; j < chunk.loot.length; j++) {
        list.push(chunk.loot[j]);
      }
    }
  }
  return list;
}
