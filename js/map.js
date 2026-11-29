import { getTileAt, droppedLoot } from './chunks.js';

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

export const quarryWorkbench = {
  x: QUARRY_X + 4,
  y: QUARRY_Y - 3
};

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
    callout: 'Trapped inside the S Marble St auto bay—zombies outside the shutter!'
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

export function isDoorBlocking(tx, ty, activeChunks) {
  if (!activeChunks) return false;
  for (const c of activeChunks) {
    if (!c.doors) continue;
    for (const d of c.doors) {
      if (d.state === 'open') continue;
      if (Math.floor(d.x) === tx && Math.floor(d.y) === ty) {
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

    if (isDoorBlocking(tx, ty, activeChunks)) {
      return false;
    }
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
