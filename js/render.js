import {
  TILE_W,
  TILE_H,
  QUARRY_X,
  QUARRY_Y,
  QUARRY_RX,
  QUARRY_RY,
  camera,
  rotateCoords,
  worldToScreen,
  convoyGarage,
  quarryWorkbench,
  quarryCampfire,
  rescueEvent,
  rescuedSpecialists,
  getBuildingAt,
  isBuildingRevealed,
  getNearbyLootList
} from './map.js';
import {
  CHUNK_SIZE,
  MAP_SIZE,
  getChunk,
  classifyRoad,
  isInsideQuarryHub,
  isCreekTile,
  getDistrictAt
} from './chunks.js';
import {
  drawIsoBox,
  drawThinWall,
  drawEdgeDoor,
  drawInteriorProp,
  drawRoofCap
} from './render_buildings.js';
import { fxList } from './combat.js';
import { sticks, MAX_STICK_R } from './input.js';
import { remotePlayers } from './net.js';

function getBldgWalls(b) {
  if (b.edgeWalls) return b.edgeWalls;
  if (b.floors && b.floors[0] && b.floors[0].edgeWalls) return b.floors[0].edgeWalls;
  return new Map();
}

function getBldgProps(b) {
  if (Array.isArray(b.props)) return b.props;
  if (b.floors && b.floors[0] && Array.isArray(b.floors[0].props)) return b.floors[0].props;
  return [];
}

function drawGroundTile(ctx, wx, wy, tileType, roadKind, camX, camY) {
  const p = worldToScreen(wx, wy, camX, camY);
  const hw = TILE_W / 2;
  const hh = TILE_H / 2;

  ctx.beginPath();
  ctx.moveTo(p.x, p.y - hh);
  ctx.lineTo(p.x + hw, p.y);
  ctx.lineTo(p.x, p.y + hh);
  ctx.lineTo(p.x - hw, p.y);
  ctx.closePath();

  if (tileType === 4) {
    ctx.fillStyle = '#0369a1';
  } else if (tileType === 3) {
    ctx.fillStyle = roadKind === 'freeway' || roadKind === 'highway' ? '#1e293b' : '#27303f';
  } else if (tileType === 5) {
    ctx.fillStyle = '#78350f';
  } else if (tileType === 1) {
    const checker = ((wx + wy) & 1) === 0;
    ctx.fillStyle = checker ? '#334155' : '#2c3849';
  } else {
    const checker = ((wx + wy) & 1) === 0;
    ctx.fillStyle = checker ? '#14261c' : '#112018';
  }
  ctx.fill();

  if (tileType === 3 && (roadKind === 'freeway' || roadKind === 'highway' || roadKind === 'avenue')) {
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawEnvProp(ctx, prop, camX, camY) {
  if (prop.kind === 'pine' || prop.kind === 'oak') {
    const pos = worldToScreen(prop.x, prop.y, camX, camY);
    const s = prop.scale || 1;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 3, 12 * s, 6 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#5c2d16';
    ctx.fillRect(pos.x - 2.5 * s, pos.y - 14 * s, 5 * s, 14 * s);

    ctx.fillStyle = prop.kind === 'pine' ? '#15803d' : '#22c55e';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y - 22 * s, 13 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (prop.kind === 'bush') {
    const pos = worldToScreen(prop.x, prop.y, camX, camY);
    ctx.fillStyle = '#166534';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y - 3, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.kind === 'rock') {
    drawIsoBox(ctx, prop.x - 0.35, prop.y - 0.35, prop.x + 0.35, prop.y + 0.35, 0, 10, camX, camY, {
      left: '#64748b',
      right: '#475569',
      top: '#94a3b8'
    });
  } else if (prop.kind === 'car') {
    drawIsoBox(ctx, prop.x - 1.0, prop.y - 0.55, prop.x + 1.0, prop.y + 0.55, 0, 14, camX, camY, {
      left: prop.color || '#cbd5e1',
      right: '#334155',
      top: '#e2e8f0'
    });
  } else if (prop.kind === 'streetlight') {
    const pos = worldToScreen(prop.x, prop.y, camX, camY);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(pos.x, pos.y - 34);
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y - 35, 3.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.kind === 'hydrant') {
    drawIsoBox(ctx, prop.x - 0.16, prop.y - 0.16, prop.x + 0.16, prop.y + 0.16, 0, 10, camX, camY, {
      left: '#dc2626',
      right: '#991b1b',
      top: '#ef4444'
    });
  }
}

function drawLootItem(ctx, item, camX, camY, isNear) {
  const pos = worldToScreen(item.x, item.y, camX, camY);
  ctx.save();
  if (isNear) {
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 2, 16, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = item.color || '#38bdf8';
  const boxSize = item.type === 'heavy' ? 14 : 9;
  ctx.fillRect(pos.x - boxSize / 2, pos.y - boxSize - 2, boxSize, boxSize);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pos.x - boxSize / 2, pos.y - boxSize - 2, boxSize, boxSize);
  ctx.restore();
}

function drawZombie(ctx, z, camX, camY) {
  const pos = worldToScreen(z.x, z.y, camX, camY);
  const s = z.scale || 1;
  const bob = Math.sin(z.walkPhase || 0) * 2.5 * s;

  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 3, 12 * s, 6 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = z.hitFlash > 0 ? '#ffffff' : z.color || '#4d7c0f';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y - 12 * s + bob, 10 * s, 12 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (z.aggro) {
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', pos.x, pos.y - 29 * s + bob);
  }

  if (z.hp < z.maxHp) {
    const bw = 24 * s;
    const pct = Math.max(0, z.hp / z.maxHp);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(pos.x - bw / 2, pos.y - 35 * s, bw, 4);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(pos.x - bw / 2, pos.y - 35 * s, bw * pct, 4);
  }
  ctx.restore();
}

function drawPlayer(ctx, player, camX, camY) {
  const pos = worldToScreen(player.x, player.y, camX, camY);
  ctx.save();

  const coneLen = 78;
  const coneHalf = 0.42;
  const grad = ctx.createRadialGradient(pos.x, pos.y - 10, 4, pos.x, pos.y - 10, coneLen);
  grad.addColorStop(0, 'rgba(250, 204, 21, 0.34)');
  grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(pos.x, pos.y - 10);
  ctx.arc(pos.x, pos.y - 10, coneLen, player.angle - coneHalf, player.angle + coneHalf);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 3, 13, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = player.hurtFlash > 0 ? '#ef4444' : '#38bdf8';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y - 13, 10.5, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

function drawFx(ctx, camX, camY) {
  for (const fx of fxList) {
    const t = Math.max(0, fx.life / (fx.maxLife || 0.2));
    ctx.save();
    ctx.globalAlpha = t;
    if (fx.type === 'melee') {
      const p = worldToScreen(fx.fromX, fx.fromY, camX, camY);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 12, 28, (fx.angle || 0) - 0.75, (fx.angle || 0) + 0.75);
      ctx.stroke();
    } else if (fx.type === 'ranged') {
      const a = worldToScreen(fx.fromX, fx.fromY, camX, camY);
      const b = worldToScreen(fx.toX, fx.toY, camX, camY);
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 14);
      ctx.lineTo(b.x, b.y - 14);
      ctx.stroke();
    } else if (fx.type === 'bite') {
      const p = worldToScreen(fx.toX, fx.toY, camX, camY);
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`-${fx.dmg || 12} HP`, p.x, p.y - 34 - (1 - t) * 16);
    }
    ctx.restore();
  }
}

function drawVirtualSticks(ctx) {
  const drawStick = (st, color) => {
    if (st.id === null) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(st.sx, st.sy, MAX_STICK_R, 0, Math.PI * 2);
    ctx.stroke();

    const kx = st.sx + st.dx * MAX_STICK_R;
    const ky = st.sy + st.dy * MAX_STICK_R;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(kx, ky, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawStick(sticks.move, 'rgba(56, 189, 248, 0.45)');
  drawStick(sticks.look, 'rgba(250, 204, 21, 0.45)');
}

export function renderFrame(ctx, player, activeChunks, nearbyLoot, nearbyDoor, objective) {
  const w = window.innerWidth;
  const h = window.innerHeight;

  ctx.fillStyle = '#090d14';
  ctx.fillRect(0, 0, w, h);

  // Sync camera directly to player coordinates so worldToScreen centers on the player
  camera.x = player.x;
  camera.y = player.y;
  const camX = camera.x;
  const camY = camera.y;

  const chunks = activeChunks && activeChunks.length > 0 ? activeChunks : getActiveFallback(player);

  // 1. Ground tiles
  for (const c of chunks) {
    const baseX = c.cx * CHUNK_SIZE;
    const baseY = c.cy * CHUNK_SIZE;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const idx = ly * CHUNK_SIZE + lx;
        drawGroundTile(ctx, baseX + lx, baseY + ly, c.tiles[idx], c.roadKinds[idx], camX, camY);
      }
    }
  }

  // Quarry Campfire & Convoy Garage markers when in range
  const campPos = worldToScreen(quarryCampfire.x, quarryCampfire.y, camX, camY);
  if (campPos.x > -60 && campPos.x < w + 60 && campPos.y > -60 && campPos.y < h + 60) {
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(campPos.x, campPos.y - 4, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  const garPos = worldToScreen(convoyGarage.x, convoyGarage.y, camX, camY);
  if (garPos.x > -80 && garPos.x < w + 80 && garPos.y > -80 && garPos.y < h + 80) {
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('IRON CONVOY', garPos.x, garPos.y - 16);
  }

  // 2. Depth-sorted world entities (walls, doors, props, loot, zombies, player)
  const drawables = [];
  const allBuildings = [];

  for (const c of chunks) {
    for (const b of c.buildings || []) {
      allBuildings.push(b);
      const walls = getBldgWalls(b);
      for (const wall of walls.values()) {
        const mx = wall.orient === 'H' ? wall.x + 0.5 : wall.x;
        const my = wall.orient === 'H' ? wall.y : wall.y + 0.5;
        const r = rotateCoords(mx, my);
        drawables.push({
          depth: r.rx + r.ry,
          draw: () => drawThinWall(ctx, wall, b, camX, camY, player)
        });
      }

      const bProps = getBldgProps(b);
      for (const prop of bProps) {
        const cx = prop.x + (prop.w || 1) / 2;
        const cy = prop.y + (prop.d || 1) / 2;
        const r = rotateCoords(cx, cy);
        drawables.push({
          depth: r.rx + r.ry + 0.04,
          draw: () => drawInteriorProp(ctx, prop, camX, camY)
        });
      }
    }

    for (const d of c.doors || []) {
      const mx = d.orient === 'H' ? d.x + 0.5 : d.x;
      const my = d.orient === 'H' ? d.y : d.y + 0.5;
      const r = rotateCoords(mx, my);
      drawables.push({
        depth: r.rx + r.ry + 0.02,
        draw: () => drawEdgeDoor(ctx, d, camX, camY, nearbyDoor && nearbyDoor.key === d.key)
      });
    }

    if (c.props) {
      for (const p of c.props) {
        const r = rotateCoords(p.x, p.y);
        drawables.push({
          depth: r.rx + r.ry,
          draw: () => drawEnvProp(ctx, p, camX, camY)
        });
      }
    }

    for (const item of c.loot || []) {
      const r = rotateCoords(item.x, item.y);
      drawables.push({
        depth: r.rx + r.ry,
        draw: () => drawLootItem(ctx, item, camX, camY, nearbyLoot === item)
      });
    }

    for (const z of c.zombies || []) {
      const r = rotateCoords(z.x, z.y);
      drawables.push({
        depth: r.rx + r.ry + 0.05,
        draw: () => drawZombie(ctx, z, camX, camY)
      });
    }
  }

  for (const item of getNearbyLootList(chunks)) {
    if (item && typeof item.x === 'number' && typeof item.y === 'number') {
      const r = rotateCoords(item.x, item.y);
      drawables.push({
        depth: r.rx + r.ry,
        draw: () => drawLootItem(ctx, item, camX, camY, nearbyLoot === item)
      });
    }
  }

  for (const rp of remotePlayers.values()) {
    const r = rotateCoords(rp.x, rp.y);
    drawables.push({
      depth: r.rx + r.ry + 0.05,
      draw: () => {
        const p = worldToScreen(rp.x, rp.y, camX, camY);
        ctx.fillStyle = '#a855f7';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 12, 10, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  if (rescueEvent && rescueEvent.active) {
    const r = rotateCoords(rescueEvent.x, rescueEvent.y);
    drawables.push({
      depth: r.rx + r.ry + 0.05,
      draw: () => {
        const p = worldToScreen(rescueEvent.x, rescueEvent.y, camX, camY);
        ctx.fillStyle = '#f472b6';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 12, 10, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  for (const npc of rescuedSpecialists) {
    const r = rotateCoords(npc.x, npc.y);
    drawables.push({
      depth: r.rx + r.ry + 0.05,
      draw: () => {
        const p = worldToScreen(npc.x, npc.y, camX, camY);
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - 12, 10, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  const pRot = rotateCoords(player.x, player.y);
  drawables.push({
    depth: pRot.rx + pRot.ry + 0.06,
    draw: () => drawPlayer(ctx, player, camX, camY)
  });

  drawables.sort((a, b) => a.depth - b.depth);
  for (const d of drawables) {
    try {
      d.draw();
    } catch (_) {}
  }

  // 3. Roof caps for buildings the player is not inside
  for (const b of allBuildings) {
    if (!isBuildingRevealed(b, player, chunks)) {
      try {
        drawRoofCap(ctx, b, camX, camY);
      } catch (_) {}
    }
  }

  drawFx(ctx, camX, camY);
  drawVirtualSticks(ctx);

  // Objective compass pointer
  if (objective) {
    const targetScreen = worldToScreen(objective.x, objective.y, camX, camY);
    const dx = targetScreen.x - w / 2;
    const dy = targetScreen.y - h / 2;
    const dist = Math.hypot(dx, dy);
    if (dist > 90) {
      const ang = Math.atan2(dy, dx);
      const px = w / 2 + Math.cos(ang) * 72;
      const py = h / 2 + Math.sin(ang) * 72;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.fillStyle = objective.color || '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-7, -6);
      ctx.lineTo(-7, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}

function getActiveFallback(player) {
  const pcx = Math.floor(player.x / CHUNK_SIZE);
  const pcy = Math.floor(player.y / CHUNK_SIZE);
  const list = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const c = getChunk(pcx + dx, pcy + dy);
      if (c) list.push(c);
    }
  }
  return list;
}

export function renderMinimap(mctx, player) {
  const size = mctx.canvas ? mctx.canvas.width : 136;
  const viewTiles = 680;
  const scale = size / viewTiles;

  mctx.fillStyle = '#0f172a';
  mctx.fillRect(0, 0, size, size);

  const half = viewTiles / 2;
  const startX = Math.max(0, Math.min(MAP_SIZE - viewTiles, Math.floor(player.x - half)));
  const startY = Math.max(0, Math.min(MAP_SIZE - viewTiles, Math.floor(player.y - half)));
  const step = 4;

  for (let py = 0; py < size; py += step) {
    const wy = startY + Math.floor(py / scale);
    for (let px = 0; px < size; px += step) {
      const wx = startX + Math.floor(px / scale);
      const road = classifyRoad(wx, wy);

      if (isInsideQuarryHub(wx, wy)) {
        mctx.fillStyle = '#16a34a';
      } else if (road.kind !== 'none') {
        mctx.fillStyle = road.tile === 2 ? '#f97316' : road.kind === 'freeway' ? '#64748b' : '#334155';
      } else if (isCreekTile(wx, wy)) {
        mctx.fillStyle = '#0284c7';
      } else {
        const dist = getDistrictAt(wx, wy);
        if (dist === 'downtown') {
          mctx.fillStyle = '#263244';
        } else if (dist === 'suburb_west' || dist === 'suburb_east') {
          mctx.fillStyle = '#1b2e26';
        } else {
          mctx.fillStyle = '#13221a';
        }
      }
      mctx.fillRect(px, py, step, step);
    }
  }

  // Quarry ellipse outline
  mctx.strokeStyle = '#4ade80';
  mctx.lineWidth = 1;
  mctx.beginPath();
  mctx.ellipse(
    (QUARRY_X - startX) * scale,
    (QUARRY_Y - startY) * scale,
    QUARRY_RX * scale,
    QUARRY_RY * scale,
    0,
    0,
    Math.PI * 2
  );
  mctx.stroke();

  // Police Precinct marker (1125, 916)
  mctx.fillStyle = '#38bdf8';
  mctx.beginPath();
  mctx.arc((1125 - startX) * scale, (916 - startY) * scale, 2.5, 0, Math.PI * 2);
  mctx.fill();

  // Active rescue flare
  if (rescueEvent && rescueEvent.active) {
    mctx.fillStyle = '#f472b6';
    mctx.beginPath();
    mctx.arc((rescueEvent.x - startX) * scale, (rescueEvent.y - startY) * scale, 2.5, 0, Math.PI * 2);
    mctx.fill();
  }

  // Player dot
  const ppx = (player.x - startX) * scale;
  const ppy = (player.y - startY) * scale;
  mctx.fillStyle = '#ffffff';
  mctx.beginPath();
  mctx.arc(ppx, ppy, 3.2, 0, Math.PI * 2);
  mctx.fill();
  mctx.strokeStyle = '#38bdf8';
  mctx.lineWidth = 1.5;
  mctx.stroke();
}
