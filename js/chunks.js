import { stampThinWallBuilding, generateFloorplanBuilding } from './buildings.js';
import { applyEditorOverridesToChunk } from './editor.js';

export const CHUNK_SIZE = 32;
export const WORLD_CHUNKS = 64; // 64 x 64 chunks = 2048 x 2048 tiles
export const MAP_SIZE = CHUNK_SIZE * WORLD_CHUNKS; // 2048
export const CENTER = 1024;

// Centered at 1008 (31 * 32 + 16) so the entire Quarry Safe Hub sits cleanly inside chunk (31, 45)
export const QUARRY_X = 1008;
export const QUARRY_Y = 1460;
export const QUARRY_RX = 46;
export const QUARRY_RY = 38;

const chunkCache = new Map();

export function clearChunkCache() {
  chunkCache.clear();
}

export const openedDoors = new Set();
export const doorDamage = new Map();
export const lootedIds = new Set();
export const killedZombieIds = new Set();
export const droppedLoot = [];

function hash2d(x, y) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function getQuarryCenter() {
  return { x: QUARRY_X, y: QUARRY_Y };
}

export function isInsideQuarryHub(wx, wy) {
  const dx = (wx - QUARRY_X) / QUARRY_RX;
  const dy = (wy - QUARRY_Y) / QUARRY_RY;
  const angle = Math.atan2(dy, dx);
  const wobble =
    0.10 * Math.sin(angle * 3 + 0.6) +
    0.06 * Math.cos(angle * 5 - 1.1);
  return Math.hypot(dx, dy) <= 1.0 + wobble;
}

function isQuarryPerimeter(wx, wy) {
  if (!isInsideQuarryHub(wx, wy)) return false;
  if (wy < QUARRY_Y && Math.abs(wx - QUARRY_X) <= 2.5) return false;
  return (
    !isInsideQuarryHub(wx + 1, wy) ||
    !isInsideQuarryHub(wx - 1, wy) ||
    !isInsideQuarryHub(wx, wy + 1) ||
    !isInsideQuarryHub(wx, wy - 1)
  );
}

export function getRiverCenterX(wy) {
  return (
    1340 +
    Math.sin(wy * 0.009) * 58 +
    Math.cos(wy * 0.024) * 22
  );
}

export function isCreekTile(wx, wy) {
  const riverX = getRiverCenterX(wy);
  return Math.abs(wx - riverX) <= 3.6;
}

// One town sits along each road out of the Quarry: Downtown up Marble Ave to
// the north, Oakridge on the west road, Eastbrook on the east road and Aragon
// down Hutchins Rd to the south. Each town is a box with a grid of streets.
export const TOWNS = [
  {
    district: 'suburb_west', name: 'Oakridge', ring: 1,
    x1: 260, x2: 620, y1: 1340, y2: 1600,
    avenues: [1390, 1530], streets: [300, 380, 460, 600], sidewalkStreets: [300, 380, 460, 540, 600]
  },
  {
    district: 'suburb_east', name: 'Eastbrook', ring: 2,
    x1: 1480, x2: 1840, y1: 1360, y2: 1600,
    avenues: [1400, 1530], streets: [1520, 1600, 1740, 1800], sidewalkStreets: [1520, 1600, 1740, 1800]
  },
  {
    district: 'suburb_south', name: 'Aragon', ring: 1,
    x1: 990, x2: 1250, y1: 1660, y2: 1940,
    avenues: [1700, 1790, 1880], streets: [1040, 1210], sidewalkStreets: [1040, 1210]
  }
];

function townAt(wx, wy) {
  for (const t of TOWNS) {
    if (wx >= t.x1 && wx <= t.x2 && wy >= t.y1 && wy <= t.y2) return t;
  }
  return null;
}

// The west and east roads leave the Quarry through their own gates and run
// straight out for a stretch before they start to wander.
function sideRoadY(wx) {
  const away = Math.abs(wx - QUARRY_X);
  const fade = Math.max(0, Math.min(1, (away - 60) / 120));
  return QUARRY_Y + Math.sin((wx - QUARRY_X) * 0.011) * 20 * fade;
}

// Gas-N-Go on Marble Ave, about a third of the way from the Quarry to Downtown.
export const GAS_STATION = { x: 1017, y: 1262, cx: 31, cy: 39 };

export function classifyRoad(wx, wy) {
  const i20Y = 230 + Math.sin(wx * 0.0025) * 14;
  const dyI20 = wy - i20Y;
  if (Math.abs(dyI20) <= 3.8) {
    if (Math.abs(dyI20) <= 0.6) return { tile: 2, kind: 'median' };
    return { tile: 3, kind: 'freeway' };
  }

  if (wy >= 230 && wy <= 515) {
    const t = (wy - 230) / 285;
    const westRampX = 1045 + t * 95;
    const eastRampX = 1235 - t * 95;
    if (Math.abs(wx - westRampX) <= 1.5 || Math.abs(wx - eastRampX) <= 1.5) {
      return { tile: 3, kind: 'ramp' };
    }
  }

  const us278Y = 515 + Math.sin(wx * 0.0035) * 16;
  if (Math.abs(wy - us278Y) <= 2.5) {
    return { tile: 3, kind: 'highway' };
  }

  if (wy >= 512 && wy <= 1060) {
    const dxBlvd = wx - 1140;
    if (Math.abs(dxBlvd) <= 2.7) {
      if (Math.abs(dxBlvd) <= 0.55) return { tile: 0, kind: 'median' };
      return { tile: 3, kind: 'boulevard' };
    }
  }

  const marbleX = QUARRY_X + (wy < 1100 ? (1100 - wy) * 0.14 : 0);
  if (wy >= 515 && wy <= 1435 && Math.abs(wx - marbleX) <= 1.9) {
    return { tile: 3, kind: 'avenue' };
  }

  if (wy >= 515 && wy <= 1600 && Math.abs(wx - 540) <= 1.8) {
    return { tile: 3, kind: 'avenue' };
  }

  const inDowntown = wx >= 760 && wx <= 1260 && wy >= 580 && wy <= 1060;
  if (inDowntown) {
    for (const ay of [620, 710, 800, 890, 980, 1050]) {
      if (Math.abs(wy - ay) <= 1.8) return { tile: 3, kind: 'avenue' };
    }
    for (const sx of [780, 880, 980, 1080, 1240]) {
      if (Math.abs(wx - sx) <= 1.5) return { tile: 3, kind: 'street' };
    }
  }

  const town = townAt(wx, wy);
  if (town) {
    for (const ay of town.avenues) {
      if (Math.abs(wy - ay) <= 1.5) return { tile: 3, kind: 'street' };
    }
    for (const sx of town.streets) {
      if (Math.abs(wx - sx) <= 1.4) return { tile: 3, kind: 'street' };
    }
  }

  // West and east roads out of the Quarry.
  if ((wx >= 16 && wx <= QUARRY_X - 20) || (wx >= QUARRY_X + 20 && wx <= MAP_SIZE - 16)) {
    if (Math.abs(wy - sideRoadY(wx)) <= 1.9) return { tile: 3, kind: 'avenue' };
  }

  if (wx < 1020 && wy > 980) {
    const morganY = 1040 + (1020 - wx) * 0.45 + Math.sin(wx * 0.014) * 28;
    if (Math.abs(wy - morganY) <= 1.5) return { tile: 3, kind: 'rural' };
  }
  if (wy > 1420 && wx > 960 && wx < 1300) {
    const hutchinsX = QUARRY_X + (wy - 1420) * 0.32 + Math.sin(wy * 0.015) * 24;
    if (Math.abs(wx - hutchinsX) <= 1.5) return { tile: 3, kind: 'rural' };
  }
  if (wx >= QUARRY_X && wx <= 1880) {
    const southCountyY = 1320 + Math.sin(wx * 0.008) * 24;
    if (Math.abs(wy - southCountyY) <= 1.5) return { tile: 3, kind: 'rural' };
  }

  if (wy > 1350 && wx < 920 && wx > 640) {
    const dirtY = 1560 + Math.sin(wx * 0.018) * 42;
    if (Math.abs(wy - dirtY) <= 1.2) return { tile: 5, kind: 'dirt' };
  }
  if (wx > 1480 && wy > 1020) {
    const dirtX = 1660 + Math.cos(wy * 0.016) * 45;
    if (Math.abs(wx - dirtX) <= 1.2) return { tile: 5, kind: 'dirt' };
  }
  if (wy < 460 && wx < 980) {
    const northTrailY = 380 + Math.sin(wx * 0.015) * 30;
    if (Math.abs(wy - northTrailY) <= 1.2) return { tile: 5, kind: 'dirt' };
  }

  if (inDowntown) {
    for (const ay of [620, 710, 800, 890, 980, 1050]) {
      if (Math.abs(wy - ay) <= 2.8) return { tile: 1, kind: 'sidewalk' };
    }
    for (const sx of [780, 880, 980, 1080, 1240]) {
      if (Math.abs(wx - sx) <= 2.4) return { tile: 1, kind: 'sidewalk' };
    }
    if (Math.abs(wx - 1140) <= 3.7) return { tile: 1, kind: 'sidewalk' };
  }
  if (town) {
    for (const ay of town.avenues) {
      if (Math.abs(wy - ay) <= 2.4) return { tile: 1, kind: 'sidewalk' };
    }
    for (const sx of town.sidewalkStreets) {
      if (Math.abs(wx - sx) <= 2.3) return { tile: 1, kind: 'sidewalk' };
    }
    if (Math.abs(wy - sideRoadY(wx)) <= 2.8) return { tile: 1, kind: 'sidewalk' };
  }

  return { tile: 0, kind: 'none' };
}

export function getRoadType(wx, wy) {
  return classifyRoad(wx, wy).tile;
}

export function isRoadTile(wx, wy) {
  return classifyRoad(wx, wy).tile === 3;
}

export function getDistrictAt(wx, wy) {
  if (wx < 12 || wy < 12 || wx >= MAP_SIZE - 12 || wy >= MAP_SIZE - 12) return 'wall';
  if (isInsideQuarryHub(wx, wy)) return 'quarry';
  if (wx >= 760 && wx <= 1260 && wy >= 580 && wy <= 1060) return 'downtown';
  const town = townAt(wx, wy);
  if (town) return town.district;
  if (wy >= 470 && wy <= 575 && wx >= 420 && wx <= 1760) return 'highway_strip';
  if (Math.hypot(wx - QUARRY_X, wy - QUARRY_Y) <= 760) return 'rural';
  return 'wilderness';
}

export function getZoneInfo(wx, wy) {
  const district = getDistrictAt(wx, wy);
  if (district === 'wall') return { ring: 4, name: 'Perimeter Quarantine Wall', color: '#94a3b8' };
  if (district === 'quarry') return { ring: 0, name: 'Rockmart Quarry Safe Hub', color: '#4ade80' };
  if (district === 'downtown') return { ring: 1, name: 'Downtown Rockmart', color: '#38bdf8' };
  if (district.startsWith('suburb')) {
    const town = townAt(wx, wy);
    return { ring: town.ring, name: town.name, color: town.ring === 1 ? '#38bdf8' : '#f59e0b' };
  }
  if (Math.abs(wx - GAS_STATION.x) <= 14 && Math.abs(wy - GAS_STATION.y) <= 14) {
    return { ring: 2, name: 'Gas-N-Go (Marble Ave)', color: '#facc15' };
  }
  if (district === 'highway_strip') return { ring: 2, name: 'US-278 Commercial Corridor', color: '#f59e0b' };
  if (district === 'rural') return { ring: 2, name: 'Cedar Valley Farmlands', color: '#f59e0b' };
  return { ring: 3, name: 'Outer Pine Quarantine', color: '#ef4444' };
}

function isLotClear(bx, by, bw, bh, margin = 2) {
  for (let y = by - margin; y <= by + bh + margin; y++) {
    for (let x = bx - margin; x <= bx + bw + margin; x++) {
      if (x < 16 || y < 16 || x >= MAP_SIZE - 16 || y >= MAP_SIZE - 16) return false;
      if (isInsideQuarryHub(x, y) || isCreekTile(x, y)) return false;
      if (getRoadType(x, y) === 3) return false;
    }
  }
  return true;
}

function populateEnvironmentProps(chunk, district) {
  const baseX = chunk.cx * CHUNK_SIZE;
  const baseY = chunk.cy * CHUNK_SIZE;

  const isOccupied = (wx, wy) => {
    const lx = Math.floor(wx) - baseX;
    const ly = Math.floor(wy) - baseY;
    if (lx < 0 || lx >= CHUNK_SIZE || ly < 0 || ly >= CHUNK_SIZE) return true;
    const t = chunk.tiles[ly * CHUNK_SIZE + lx];
    if (t === 2 || t === 3 || t === 4) return true;
    if (isInsideQuarryHub(wx, wy)) return true;
    for (const b of chunk.buildings) {
      if (wx >= b.x1 - 1 && wx <= b.x2 + 2 && wy >= b.y1 - 1 && wy <= b.y2 + 3) {
        return true;
      }
    }
    return false;
  };

  for (let ly = 2; ly < CHUNK_SIZE - 2; ly += 4) {
    const wy = baseY + ly;
    for (let lx = 2; lx < CHUNK_SIZE - 2; lx += 4) {
      const wx = baseX + lx;
      const idx = ly * CHUNK_SIZE + lx;
      const t = chunk.tiles[idx];
      const rk = chunk.roadKinds[idx];
      const r = hash2d(wx * 13, wy * 17);

      if (t === 1 && rk === 'sidewalk' && !isOccupied(wx + 0.5, wy + 0.5)) {
        if (r > 0.68) {
          chunk.props.push({ kind: 'streetlight', x: wx + 0.5, y: wy + 0.5, solid: false });
        } else if (r < 0.14) {
          chunk.props.push({ kind: 'hydrant', x: wx + 0.5, y: wy + 0.5, solid: false });
        }
      } else if (t === 0 && !isOccupied(wx + 0.5, wy + 0.5)) {
        const nearRoad =
          getRoadType(wx + 3, wy) === 3 ||
          getRoadType(wx - 3, wy) === 3 ||
          getRoadType(wx, wy + 3) === 3 ||
          getRoadType(wx, wy - 3) === 3;

        if (nearRoad && r > 0.84) {
          if (district === 'rural' || district === 'wilderness') {
            chunk.props.push({ kind: 'fence', x: wx + 0.5, y: wy + 0.5, solid: false });
          } else {
            chunk.props.push({
              kind: 'car',
              x: wx + 0.5,
              y: wy + 0.5,
              w: 2.2,
              d: 1.2,
              color: r > 0.92 ? '#991b1b' : r > 0.88 ? '#1d4ed8' : '#cbd5e1',
              solid: true
            });
          }
        }
      }
    }
  }

  const treeAttempts =
    district === 'wilderness'
      ? 24
      : district === 'rural'
      ? 16
      : district.startsWith('suburb')
      ? 9
      : district === 'quarry'
      ? 3
      : 4;

  for (let i = 0; i < treeAttempts; i++) {
    const lx = 1 + Math.floor(hash2d(chunk.cx * 31 + i, chunk.cy * 17 + 3) * (CHUNK_SIZE - 2));
    const ly = 1 + Math.floor(hash2d(chunk.cx * 19 + 7, chunk.cy * 29 + i) * (CHUNK_SIZE - 2));
    const wx = baseX + lx + 0.5;
    const wy = baseY + ly + 0.5;
    if (isOccupied(wx, wy)) continue;

    let nearDoor = false;
    for (const d of chunk.doors) {
      if (Math.hypot(d.x + 0.5 - wx, d.y + 0.5 - wy) < 3.0) {
        nearDoor = true;
        break;
      }
    }
    if (nearDoor) continue;

    const kindRoll = hash2d(Math.floor(wx * 3), Math.floor(wy * 5));
    const kind =
      kindRoll < 0.14
        ? 'rock'
        : kindRoll < 0.34
        ? 'bush'
        : district === 'wilderness' || kindRoll > 0.65
        ? 'pine'
        : 'oak';

    chunk.props.push({
      kind,
      x: wx,
      y: wy,
      w: 0.7,
      d: 0.7,
      scale: 0.85 + hash2d(i * 11, chunk.cx + chunk.cy) * 0.4,
      solid: kind === 'pine' || kind === 'oak' || kind === 'rock'
    });
  }
}

function generateChunk(cx, cy) {
  const tiles = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
  const roadKinds = new Array(CHUNK_SIZE * CHUNK_SIZE).fill('none');
  const chunk = {
    cx,
    cy,
    tiles,
    roadKinds,
    buildings: [],
    doors: [],
    edgeWalls: new Map(),
    edgeDoors: new Map(),
    loot: [],
    zombies: [],
    animals: [],
    props: []
  };

  const baseX = cx * CHUNK_SIZE;
  const baseY = cy * CHUNK_SIZE;

  for (let ly = 0; ly < CHUNK_SIZE; ly++) {
    const wy = baseY + ly;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = baseX + lx;
      const idx = ly * CHUNK_SIZE + lx;

      if (wx < 12 || wy < 12 || wx >= MAP_SIZE - 12 || wy >= MAP_SIZE - 12) {
        tiles[idx] = 2;
        continue;
      }

      const roadInfo = classifyRoad(wx, wy);
      if (roadInfo.kind !== 'none') {
        tiles[idx] = roadInfo.tile;
        roadKinds[idx] = roadInfo.kind;
        continue;
      }

      if (isQuarryPerimeter(wx, wy)) {
        tiles[idx] = 2;
        continue;
      }

      if (isInsideQuarryHub(wx, wy)) {
        tiles[idx] = 1;
        continue;
      }

      if (isCreekTile(wx, wy)) {
        tiles[idx] = 4;
        continue;
      }

      tiles[idx] = 0;
    }
  }

  // 1. Quarry Safe Hub Buildings (all coordinates 993..1023 sit inside chunk (31, 45) with zero seam overlap)
  const gCx = Math.floor(QUARRY_X / CHUNK_SIZE); // 31
  const gCy = Math.floor(QUARRY_Y / CHUNK_SIZE); // 45
  if (cx === gCx && cy === gCy) {
    stampThinWallBuilding(chunk, {
      id: 'quarry-garage',
      name: 'Convoy Garage',
      category: 'commercial',
      rooms: [
        { name: 'Bay Floor', type: 'garage', x1: QUARRY_X - 15, y1: QUARRY_Y - 15, x2: QUARRY_X - 7, y2: QUARRY_Y - 8 }
      ],
      doorSpecs: [
        { x: QUARRY_X - 11, y: QUARRY_Y - 8, side: 'S', state: 'unlocked', interior: false },
        { x: QUARRY_X - 7, y: QUARRY_Y - 12, side: 'E', state: 'unlocked', interior: false }
      ],
      seed: 0.42,
      defaultRevealed: true
    });

    stampThinWallBuilding(chunk, {
      id: 'quarry-depot',
      name: 'Quarry Depot',
      category: 'commercial',
      rooms: [
        { name: 'Supply Room', type: 'retail', x1: QUARRY_X + 7, y1: QUARRY_Y - 15, x2: QUARRY_X + 15, y2: QUARRY_Y - 8 }
      ],
      doorSpecs: [
        { x: QUARRY_X + 7, y: QUARRY_Y - 12, side: 'W', state: 'unlocked', interior: false }
      ],
      seed: 0.77,
      defaultRevealed: true
    });

    addChunkLoot(chunk, 'q-crowbar', QUARRY_X - 3.5, QUARRY_Y - 1.5, {
      name: 'Crowbar',
      type: 'weapon',
      weaponId: 'crowbar',
      color: '#38bdf8'
    });
    addChunkLoot(chunk, 'q-beans', QUARRY_X - 2.5, QUARRY_Y - 2.5, {
      name: 'Canned Beans',
      type: 'food',
      hunger: 35,
      hp: 5,
      color: '#f97316'
    });
    addChunkLoot(chunk, 'q-pick', QUARRY_X - 4.5, QUARRY_Y - 0.5, {
      name: 'Lockpick Set',
      type: 'tool',
      toolId: 'lockpick',
      color: '#fbbf24'
    });
    addChunkLoot(chunk, 'q-med', QUARRY_X + 10.5, QUARRY_Y - 11.5, {
      name: 'First Aid Kit',
      type: 'med',
      hunger: 0,
      hp: 65,
      color: '#f8fafc'
    });
  }

  // Gas-N-Go on Marble Ave: a rest stop between the Quarry and Downtown.
  if (cx === GAS_STATION.cx && cy === GAS_STATION.cy) {
    // Concrete forecourt between the road and the store.
    const lotX1 = 1010, lotX2 = 1022, lotY1 = 1249, lotY2 = 1258;
    for (let y = lotY1; y <= lotY2; y++) {
      for (let x = lotX1; x <= lotX2; x++) {
        const idx = (y - baseY) * CHUNK_SIZE + (x - baseX);
        tiles[idx] = 1;
        roadKinds[idx] = 'none';
      }
    }

    stampThinWallBuilding(chunk, {
      id: 'gas-n-go',
      name: 'Gas-N-Go',
      category: 'commercial',
      rooms: [
        { name: 'Sales Floor', type: 'retail', x1: 1012, y1: 1260, x2: 1021, y2: 1266 },
        { name: 'Stockroom', type: 'garage', x1: 1012, y1: 1267, x2: 1021, y2: 1270 }
      ],
      doorSpecs: [
        { x: 1016, y: 1260, side: 'N', state: 'unlocked', interior: false },
        { x: 1018, y: 1267, side: 'N', state: 'unlocked', interior: true }
      ],
      seed: 0.61
    });

    addChunkLoot(chunk, 'gas-snacks-1', 1013.5, 1262.5, {
      name: 'Gas Station Snacks', type: 'food', hunger: 30, hp: 4, color: '#f97316'
    });
    addChunkLoot(chunk, 'gas-snacks-2', 1019.5, 1262.5, {
      name: 'Energy Drink', type: 'food', hunger: 15, hp: 6, color: '#a3e635'
    });
    addChunkLoot(chunk, 'gas-bandage', 1015.5, 1265.5, {
      name: 'Bandage', type: 'med', hunger: 0, hp: 40, color: '#f8fafc'
    });
    addChunkLoot(chunk, 'gas-scrap', 1014.5, 1269.5, {
      name: 'Scrap Plating', type: 'convoy', value: 1, color: '#22d3ee'
    });

    addChunkZombie(chunk, 'z-gas-1', 1019.5, 1264.5, 2, false);
    addChunkZombie(chunk, 'z-gas-2', 1020.5, 1251.5, 2, false);

    populateEnvironmentProps(chunk, 'rural');
    // Keep trees and junk off the forecourt, then add the pumps and sign.
    chunk.props = chunk.props.filter(
      (p) => !(p.x >= lotX1 - 1 && p.x <= lotX2 + 1 && p.y >= lotY1 - 1 && p.y <= lotY2 + 1)
    );
    chunk.props.push(
      { kind: 'gas_sign', x: 1010.5, y: 1249.5, solid: true, w: 0.4, d: 0.4 },
      { kind: 'canopy', x1: 1011.5, y1: 1251, x2: 1021.5, y2: 1256, x: 1016.5, y: 1256, solid: false },
      { kind: 'pump', x: 1014.5, y: 1253.5, solid: true, w: 0.6, d: 0.6 },
      { kind: 'pump', x: 1018.5, y: 1253.5, solid: true, w: 0.6, d: 0.6 },
      { kind: 'car', x: 1016.5, y: 1255.2, w: 2.2, d: 1.2, color: '#991b1b', solid: true }
    );
    applyEditorOverridesToChunk(chunk);
    return chunk;
  }

  // OptiMax Wellness Clinic: a big-box store on US-278 turned implant clinic.
  // The Act 2 boss (the Regional Manager) is spawned in its Executive Suite
  // by main.js once all three Sync Relays are offline.
  if (cx === CLINIC.cx && cy === CLINIC.cy) {
    stampThinWallBuilding(chunk, {
      id: 'optimax-clinic',
      name: 'OptiMax Wellness Clinic',
      category: 'commercial',
      rooms: [
        { name: 'Wellness Lobby', type: 'retail', x1: 1188, y1: 516, x2: 1211, y2: 526 },
        { name: 'Implant Lab', type: 'retail', x1: 1188, y1: 527, x2: 1199, y2: 537 },
        { name: 'Executive Suite', type: 'garage', x1: 1200, y1: 527, x2: 1211, y2: 537 }
      ],
      doorSpecs: [
        { x: 1199, y: 516, side: 'N', state: 'unlocked', interior: false },
        { x: 1193, y: 527, side: 'N', state: 'unlocked', interior: true },
        { x: 1205, y: 527, side: 'N', state: 'unlocked', interior: true }
      ],
      seed: 0.77
    });

    addChunkLoot(chunk, 'clinic-detox-1', 1190.5, 535.5, makeLootDetox());
    addChunkLoot(chunk, 'clinic-detox-2', 1192.5, 535.5, makeLootDetox());
    addChunkLoot(chunk, 'clinic-detox-3', 1194.5, 535.5, makeLootDetox());
    addChunkLoot(chunk, 'clinic-bandage', 1209.5, 518.5, {
      name: 'Bandage', type: 'med', hunger: 0, hp: 40, color: '#f8fafc'
    });
    addChunkLoot(chunk, 'clinic-scrap', 1189.5, 518.5, {
      name: 'Scrap Plating', type: 'convoy', value: 1, color: '#22d3ee'
    });

    addChunkZombie(chunk, 'z-clinic-1', 1194.5, 521.5, 2, false);
    addChunkZombie(chunk, 'z-clinic-2', 1204.5, 521.5, 2, false);
    addChunkZombie(chunk, 'z-clinic-3', 1196.5, 531.5, 2, false);
    populateEnvironmentProps(chunk, 'highway_strip');
    applyEditorOverridesToChunk(chunk);
    return chunk;
  }

  // 2. Rockmart Police Precinct (Multi-room station with Armory, Dispatch & Cells)
  if (cx === 35 && cy === 28) {
    stampThinWallBuilding(chunk, {
      id: 'rockmart-pd',
      name: 'Rockmart Police Precinct',
      category: 'commercial',
      rooms: [
        { name: 'Lobby & Dispatch', type: 'retail', x1: 1120, y1: 910, x2: 1131, y2: 916 },
        { name: 'Radio & Armory', type: 'garage', x1: 1120, y1: 904, x2: 1126, y2: 909 },
        { name: 'Holding Cells', type: 'shed', x1: 1127, y1: 904, x2: 1131, y2: 909 }
      ],
      doorSpecs: [
        { x: 1125, y: 916, side: 'S', state: 'locked', interior: false },
        { x: 1123, y: 909, side: 'S', state: 'locked', interior: true },
        { x: 1129, y: 909, side: 'S', state: 'unlocked', interior: true }
      ],
      seed: 0.22
    });

    addChunkLoot(chunk, 'pd-radio-1', 1122.5, 906.5, {
      name: 'Police Radio',
      type: 'radio',
      charges: 3,
      color: '#38bdf8'
    });
    addChunkLoot(chunk, 'pd-radio-2', 1124.5, 906.5, {
      name: 'Police Radio',
      type: 'radio',
      charges: 3,
      color: '#38bdf8'
    });
    addChunkLoot(chunk, 'pd-pistol', 1129.5, 906.5, {
      name: '9mm Pistol',
      type: 'weapon',
      weaponId: 'pistol',
      color: '#94a3b8'
    });

    addChunkZombie(chunk, 'z-pd-1', 1123.5, 914.5, 2, false);
    addChunkZombie(chunk, 'z-pd-2', 1129.5, 914.5, 2, false);
    populateEnvironmentProps(chunk, 'downtown');
    applyEditorOverridesToChunk(chunk);
    return chunk;
  }

  // 3. District Procedural Floorplans (1BR/1BA, 3BR/2BA + Garage, 4BR/3BA Mansion, Apartments, High-Rises & Storefronts)
  const midX = baseX + 16;
  const midY = baseY + 16;
  const district = getDistrictAt(midX, midY);
  const zone = getZoneInfo(midX, midY);

  if (district !== 'quarry' && district !== 'wall') {
    const isDowntown = district === 'downtown';
    const isSuburb = district.startsWith('suburb');
    const isHighwayStrip = district === 'highway_strip';
    const isRural = district === 'rural' || district === 'wilderness';

    const seed = hash2d(cx, cy);
    const spawnThreshold = isDowntown
      ? 0.08
      : isSuburb
      ? 0.12
      : isHighwayStrip
      ? 0.18
      : district === 'rural'
      ? 0.48
      : 0.75;

    if (seed > spawnThreshold) {
      const lots = [];
      const roll = hash2d(cx * 7, cy * 13);

      if (isDowntown) {
        if (roll > 0.72) {
          lots.push({ bx: baseX + 4, by: baseY + 4, tier: 'highrise', w: 11, h: 10, s: roll });
        } else if (roll > 0.44) {
          lots.push({ bx: baseX + 4, by: baseY + 4, tier: 'apartments', w: 11, h: 9, s: roll });
        } else {
          lots.push({ bx: baseX + 4, by: baseY + 4, tier: 'commercial', w: 9, h: 8, s: roll });
          lots.push({
            bx: baseX + 17,
            by: baseY + 16,
            tier: roll > 0.25 ? 'cottage_1br' : 'commercial',
            w: 9,
            h: 8,
            s: hash2d(cx * 19, cy * 23)
          });
        }
      } else if (isHighwayStrip) {
        lots.push({ bx: baseX + 4, by: baseY + 4, tier: 'commercial', w: 9, h: 8, s: roll });
        lots.push({ bx: baseX + 17, by: baseY + 16, tier: 'commercial', w: 9, h: 8, s: hash2d(cx * 19, cy * 23) });
      } else if (isSuburb) {
        if (roll > 0.82) {
          lots.push({ bx: baseX + 5, by: baseY + 5, tier: 'mansion', w: 15, h: 12, s: roll });
        } else if (roll > 0.32) {
          lots.push({ bx: baseX + 4, by: baseY + 4, tier: 'family_3br', w: 11, h: 9, s: roll });
          lots.push({ bx: baseX + 18, by: baseY + 17, tier: 'cottage_1br', w: 7, h: 6, s: hash2d(cx * 11, cy * 7) });
        } else {
          lots.push({ bx: baseX + 4, by: baseY + 5, tier: 'cottage_1br', w: 7, h: 6, s: roll });
          lots.push({ bx: baseX + 17, by: baseY + 17, tier: 'cottage_1br', w: 7, h: 6, s: hash2d(cx * 5, cy * 3) });
        }
      } else {
        const tier = roll > 0.55 ? 'family_3br' : 'cottage_1br';
        lots.push({
          bx: baseX + 6,
          by: baseY + 6,
          tier,
          w: tier === 'family_3br' ? 11 : 7,
          h: tier === 'family_3br' ? 9 : 6,
          s: roll,
          rural: true
        });
      }

      lots.forEach((lot, idx) => {
        if (!isLotClear(lot.bx, lot.by, lot.w, lot.h, 2)) return;

        const doorRoll = hash2d(cx + idx * 17, cy + 29);
        const doorState =
          zone.ring === 1
            ? doorRoll > 0.62
              ? 'locked'
              : 'unlocked'
            : zone.ring === 2
            ? doorRoll > 0.50
              ? 'barricaded'
              : 'locked'
            : 'barricaded';

        const commNames = [
          'Corner Market',
          'Piedmont Pharmacy',
          'Elm St Cafe',
          'Auto Parts Depot',
          'Rockmart Laundromat',
          'Feed & Seed Store',
          'US-278 Truck Stop',
          'Hardware & Supply'
        ];
        const houseNames = [
          'Craftsman Home',
          'Georgia Brick Ranch',
          'Oakridge Bungalow',
          'Colonial Residence',
          'Wrap-Porch Cottage',
          'Magnolia Estate'
        ];
        const ruralNames = [
          'Valley Farmhouse',
          'Cedar Homestead',
          'Pine Woods Cabin',
          'Creekside Ranch'
        ];

        const namePool = lot.rural
          ? ruralNames
          : lot.tier === 'commercial' || lot.tier === 'highrise' || lot.tier === 'apartments'
          ? commNames
          : houseNames;
        const bName = namePool[Math.floor(hash2d(cx * 3 + idx, cy * 7) * namePool.length)];
        const bId = `b-${cx}-${cy}-${idx}`;

        const res = generateFloorplanBuilding(chunk, {
          id: bId,
          name: bName,
          bx: lot.bx,
          by: lot.by,
          tier: lot.tier,
          doorState,
          seed: lot.s
        });

        res.lootSpots.forEach((spot, sIdx) => {
          const item =
            spot.room === 'bathroom'
              ? hash2d(cx * 31 + idx * 7 + sIdx, cy * 17 + sIdx * 3) < 0.12
                ? { name: 'Neural Detox', type: 'detox', color: '#34d399', floor: spot.floor || 0 }
                : { name: 'Bandage', type: 'med', hunger: 0, hp: 40, color: '#f8fafc', floor: spot.floor || 0 }
              : spot.room === 'garage' || spot.room === 'stockroom'
              ? zone.ring === 3
                ? { name: 'Prototype Convoy Core', type: 'heavy', value: 6, color: '#e879f9', floor: spot.floor || 0 }
                : { name: 'Scrap Plating', type: 'convoy', value: 1, color: '#22d3ee', floor: spot.floor || 0 }
              : { name: 'MRE Pack', type: 'food', hunger: 55, hp: 10, color: '#eab308', floor: spot.floor || 0 };

          addChunkLoot(chunk, `loot-${cx}-${cy}-${idx}-${sIdx}`, spot.x, spot.y, item);
        });

        addChunkZombie(
          chunk,
          `z-in-${cx}-${cy}-${idx}`,
          res.zX,
          res.zY,
          zone.ring,
          zone.ring === 3 && idx === 0
        );
      });
    }

    const outdoorCount = isDowntown ? 3 : isSuburb || isHighwayStrip ? 2 : 1;
    for (let i = 0; i < outdoorCount; i++) {
      const zx = baseX + 3 + Math.floor(hash2d(cx + i * 13, cy + 5) * 26) + 0.5;
      const zy = baseY + 3 + Math.floor(hash2d(cx + 7, cy + i * 19) * 26) + 0.5;
      const tx = Math.floor(zx - baseX);
      const ty = Math.floor(zy - baseY);
      if (tiles[ty * CHUNK_SIZE + tx] !== 2 && tiles[ty * CHUNK_SIZE + tx] !== 4 && !isInsideQuarryHub(zx, zy)) {
        addChunkZombie(chunk, `z-out-${cx}-${cy}-${i}`, zx, zy, zone.ring, false);
      }
    }
  }

  populateEnvironmentProps(chunk, district);
  spawnChunkAnimals(chunk, district);
  applyEditorOverridesToChunk(chunk);
  return chunk;
}

// Small wild game. Kept local to each player (not synced) and respawns whenever a
// chunk is regenerated, so hunting stays a renewable food source.
export const ANIMAL_TYPES = {
  rabbit: { name: 'Rabbit', hp: 18, speed: 1.1, fleeSpeed: 4.4, scale: 1.05, color: '#a8a29e',
    meat: { name: 'Rabbit Meat', type: 'food', hunger: 22, hp: 4, color: '#fca5a5' } },
  squirrel: { name: 'Squirrel', hp: 12, speed: 1.3, fleeSpeed: 4.8, scale: 0.9, color: '#b45309',
    meat: { name: 'Squirrel Meat', type: 'food', hunger: 14, hp: 2, color: '#fdba74' } },
  turkey: { name: 'Wild Turkey', hp: 40, speed: 0.9, fleeSpeed: 3.7, scale: 1.3, color: '#57534e',
    meat: { name: 'Turkey Leg', type: 'food', hunger: 40, hp: 8, color: '#f87171' } }
};

function spawnChunkAnimals(chunk, district) {
  const count =
    district === 'wilderness' ? 3
    : district === 'rural' ? 2
    : district.startsWith('suburb') ? 1
    : 0;
  const baseX = chunk.cx * CHUNK_SIZE;
  const baseY = chunk.cy * CHUNK_SIZE;

  for (let i = 0; i < count; i++) {
    const lx = 2 + Math.floor(hash2d(chunk.cx * 41 + i * 97, chunk.cy * 23 + i * 53 + 11) * (CHUNK_SIZE - 4));
    const ly = 2 + Math.floor(hash2d(chunk.cx * 13 + i * 71 + 5, chunk.cy * 37 + i * 29) * (CHUNK_SIZE - 4));
    if (chunk.tiles[ly * CHUNK_SIZE + lx] !== 0) continue;
    const x = baseX + lx + 0.5;
    const y = baseY + ly + 0.5;
    if (isInsideQuarryHub(x, y) || isSpawnBlockedByProp(chunk, x, y)) continue;
    if (chunk.props.some((p) => p.solid && Math.hypot(p.x - x, p.y - y) < 1.2)) continue;

    const roll = hash2d(chunk.cx * 59 + i * 17, chunk.cy * 83 + i * 31);
    const kind = roll < 0.5 ? 'rabbit' : roll < 0.8 ? 'squirrel' : 'turkey';
    const t = ANIMAL_TYPES[kind];
    const ang = roll * Math.PI * 2;
    chunk.animals.push({
      id: `a-${chunk.cx}-${chunk.cy}-${i}`,
      kind,
      x,
      y,
      floor: 0,
      hp: t.hp,
      maxHp: t.hp,
      speed: t.speed,
      fleeSpeed: t.fleeSpeed,
      scale: t.scale,
      color: t.color,
      facing: ang,
      wanderAng: ang,
      turnTimer: 1 + roll * 2,
      pauseTimer: 0,
      fleeTimer: 0,
      walkPhase: 0,
      hitFlash: 0
    });
  }
}

function addChunkLoot(chunk, id, x, y, props) {
  if (lootedIds.has(id)) return;
  chunk.loot.push({ id, x, y, floor: props.floor || 0, ...props });
}

function isSpawnBlockedByProp(chunk, wx, wy) {
  const r = 0.35;
  for (const b of chunk.buildings) {
    if (!b.props) continue;
    for (const p of b.props) {
      if (!p.solid) continue;
      if (wx + r > p.x && wx - r < p.x + (p.w || 1) && wy + r > p.y && wy - r < p.y + (p.d || 1)) {
        return true;
      }
    }
  }
  return false;
}

// Each Sync Relay taken offline thins the Synced across Rockmart. The roll is
// seeded by the zombie's id, so every player sees the same Synced removed.
let swarmReduction = 0;
function isThinnedOut(id) {
  if (swarmReduction <= 0) return false;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return hash2d(h & 0xffff, (h >>> 16) & 0xffff) < swarmReduction;
}

export function setSwarmReduction(fraction) {
  swarmReduction = Math.max(0, Math.min(0.9, fraction));
  for (const chunk of chunkCache.values()) {
    if (!chunk || !chunk.zombies) continue;
    chunk.zombies = chunk.zombies.filter((z) => z.isBoss || z.isWave || !isThinnedOut(z.id));
  }
}

export const CLINIC = {
  cx: 37,
  cy: 16,
  x: 1199.5,
  y: 526.5,
  doorX: 1199.5,
  doorY: 514.5,
  bossX: 1206.5,
  bossY: 532.5
};

function makeLootDetox() {
  return { name: 'Neural Detox', type: 'detox', color: '#34d399' };
}

// Spawns a one-off Synced with custom stats (the Act 2 boss).
export function spawnCustomSynced(id, x, y, stats) {
  const chunk = getChunk(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE));
  if (!chunk || killedZombieIds.has(id)) return null;
  addChunkZombie(chunk, id, x, y, 3, true, true);
  const z = chunk.zombies.find((zz) => zz.id === id);
  if (!z) return null;
  Object.assign(z, stats, { maxHp: stats.hp });
  return z;
}

// Spawns a Synced that is already hunting the player (used for relay waves).
export function spawnHuntingSynced(id, x, y, ring, targetX, targetY) {
  const chunk = getChunk(Math.floor(x / CHUNK_SIZE), Math.floor(y / CHUNK_SIZE));
  if (!chunk) return false;
  const before = chunk.zombies.length;
  addChunkZombie(chunk, id, x, y, ring, false, true);
  if (chunk.zombies.length === before) return false;
  const z = chunk.zombies[chunk.zombies.length - 1];
  z.isWave = true;
  z.aggro = true;
  z.lastKnownX = targetX;
  z.lastKnownY = targetY;
  return true;
}

function addChunkZombie(chunk, id, x, y, ring, isBoss = false, ignoreThinning = false) {
  if (killedZombieIds.has(id)) return;
  if (!isBoss && !ignoreThinning && isThinnedOut(id)) return;

  // Nudge spawn point if it overlaps solid interior furniture
  let spawnX = x;
  let spawnY = y;
  if (isSpawnBlockedByProp(chunk, spawnX, spawnY)) {
    const offsets = [
      [1, 0], [-1, 0], [0, 1], [0, -1],
      [1, 1], [-1, 1], [1, -1], [-1, -1]
    ];
    for (const [ox, oy] of offsets) {
      if (!isSpawnBlockedByProp(chunk, x + ox, y + oy)) {
        spawnX = x + ox;
        spawnY = y + oy;
        break;
      }
    }
  }

  const tier = isBoss
    ? { kind: 'juggernaut', hp: 450, speed: 2.0, dmg: 28, color: '#1e1b4b', scale: 1.55, isBoss: true }
    : ring === 1
    ? { kind: 'walker', hp: 95, speed: 1.85, dmg: 11, color: '#475569', scale: 1, isBoss: false }
    : ring === 2
    ? { kind: 'sprinter', hp: 120, speed: 2.55, dmg: 15, color: '#9a3412', scale: 1.05, isBoss: false }
    : { kind: 'brute', hp: 210, speed: 1.75, dmg: 22, color: '#991b1b', scale: 1.25, isBoss: false };

  const ang = hash2d(Math.floor(spawnX * 7), Math.floor(spawnY * 11)) * Math.PI * 2;
  chunk.zombies.push({
    id,
    x: spawnX,
    y: spawnY,
    floor: 0,
    hp: tier.hp,
    maxHp: tier.hp,
    speed: tier.speed,
    dmg: tier.dmg,
    color: tier.color,
    scale: tier.scale,
    kind: tier.kind,
    isBoss: tier.isBoss,
    attackCd: 0,
    hitFlash: 0,
    lungeTimer: 0,
    facing: ang,
    walkPhase: ang,
    wanderAng: ang,
    turnTimer: 1.2,
    aggro: false
  });
}

export function getChunk(cx, cy) {
  if (cx < 0 || cy < 0 || cx >= WORLD_CHUNKS || cy >= WORLD_CHUNKS) return null;
  const key = `${cx},${cy}`;
  if (!chunkCache.has(key)) {
    if (chunkCache.size > 64) {
      const oldest = chunkCache.keys().next().value;
      chunkCache.delete(oldest);
    }
    chunkCache.set(key, generateChunk(cx, cy));
  }
  return chunkCache.get(key);
}

export function getTileAt(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return 2;
  const cx = Math.floor(tx / CHUNK_SIZE);
  const cy = Math.floor(ty / CHUNK_SIZE);
  const chunk = getChunk(cx, cy);
  if (!chunk) return 2;
  const lx = tx - cx * CHUNK_SIZE;
  const ly = ty - cy * CHUNK_SIZE;
  return chunk.tiles[ly * CHUNK_SIZE + lx];
}

export function getRoadKindAt(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return 'none';
  const cx = Math.floor(tx / CHUNK_SIZE);
  const cy = Math.floor(ty / CHUNK_SIZE);
  const chunk = getChunk(cx, cy);
  if (!chunk) return 'none';
  const lx = tx - cx * CHUNK_SIZE;
  const ly = ty - cy * CHUNK_SIZE;
  return chunk.roadKinds[ly * CHUNK_SIZE + lx];
}

export function getActiveChunks(wx, wy, radiusChunks = 1) {
  const pcx = Math.floor(wx / CHUNK_SIZE);
  const pcy = Math.floor(wy / CHUNK_SIZE);
  const list = [];
  for (let dy = -radiusChunks; dy <= radiusChunks; dy++) {
    for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
      const c = getChunk(pcx + dx, pcy + dy);
      if (c) list.push(c);
    }
  }
  return list;
}
