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
  quarryCampfire,
  quarryWorkbench,
  act2,
  corridorCamp,
  syncTowers,
  rescueEvent,
  rescuedSpecialists,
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
  getDistrictAt,
  GAS_STATION
} from './chunks.js';
import {
  drawIsoBox,
  drawExtrudedBlock,
  drawThinWall,
  drawEdgeDoor,
  drawInteriorProp,
  drawRoofCap,
  getPlayerSeeThroughHole,
  drawWithSeeThrough,
  PLAYER_SORT_BIAS,
  OCCLUDER_FADE_ALPHA,
  wallBox,
  doorBox,
  propBox,
  occlusionVsPlayer
} from './render_buildings.js';
import { fxList } from './combat.js';
import { sticks, MAX_STICK_R } from './input.js';
import { remotePlayers } from './net.js';
import { CLINIC } from './chunks.js';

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

// Draws with OCCLUDER_FADE_ALPHA when the thing is painted over the player
function withFade(ctx, faded, drawFn) {
  if (!faded) {
    drawFn();
    return;
  }
  ctx.save();
  ctx.globalAlpha *= OCCLUDER_FADE_ALPHA;
  drawFn();
  ctx.restore();
}

function pointInBuilding(b, x, y) {
  const rects = b.rects || [{ x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 }];
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (const r of rects) {
    if (tx >= r.x1 && tx <= r.x2 && ty >= r.y1 && ty <= r.y2) return true;
  }
  return false;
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
    ctx.fillStyle = ((wx + wy) & 1) === 0 ? '#0369a1' : '#0284c7';
  } else if (tileType === 3) {
    ctx.fillStyle = roadKind === 'freeway' || roadKind === 'highway' ? '#1e293b' : '#27303f';
  } else if (tileType === 5) {
    ctx.fillStyle = ((wx + wy) & 1) === 0 ? '#78350f' : '#854d0e';
  } else if (tileType === 1) {
    const checker = ((wx + wy) & 1) === 0;
    ctx.fillStyle = checker ? '#334155' : '#2c3849';
  } else {
    const checker = ((wx + wy) & 1) === 0;
    ctx.fillStyle = checker ? '#14261c' : '#112018';
  }
  ctx.fill();

  if (tileType === 1) {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 0.75;
    ctx.stroke();
  } else if (tileType === 3 && (roadKind === 'freeway' || roadKind === 'highway' || roadKind === 'avenue')) {
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.42)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawEnvProp(ctx, prop, camX, camY) {
  if (prop.kind === 'pine' || prop.kind === 'oak') {
    const pos = worldToScreen(prop.x, prop.y, camX, camY);
    const s = prop.scale || 1;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 3, 13 * s, 6.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#5c2d16';
    ctx.fillRect(pos.x - 2.5 * s, pos.y - 14 * s, 5 * s, 14 * s);

    if (prop.kind === 'pine') {
      ctx.fillStyle = '#14532d';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 17 * s, 12 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 25 * s, 9.5 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 32 * s, 6.5 * s, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#166534';
      ctx.beginPath();
      ctx.arc(pos.x - 5 * s, pos.y - 20 * s, 9 * s, 0, Math.PI * 2);
      ctx.arc(pos.x + 5 * s, pos.y - 20 * s, 9 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 25 * s, 11 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (prop.kind === 'bush') {
    const pos = worldToScreen(prop.x, prop.y, camX, camY);
    ctx.fillStyle = '#14532d';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y - 2, 10, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#16a34a';
    ctx.beginPath();
    ctx.ellipse(pos.x - 2, pos.y - 4, 6, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.kind === 'rock') {
    drawIsoBox(ctx, prop.x - 0.35, prop.y - 0.35, prop.x + 0.35, prop.y + 0.35, 0, 10, camX, camY, {
      left: '#64748b',
      right: '#475569',
      top: '#94a3b8'
    });
  } else if (prop.kind === 'car') {
    const bodyCol = prop.color || '#cbd5e1';
    drawIsoBox(ctx, prop.x - 1.0, prop.y - 0.55, prop.x + 1.0, prop.y + 0.55, 0, 11, camX, camY, {
      left: bodyCol,
      right: '#334155',
      top: bodyCol
    });
    drawIsoBox(ctx, prop.x - 0.45, prop.y - 0.46, prop.x + 0.35, prop.y + 0.46, 11, 7, camX, camY, {
      left: '#38bdf8',
      right: '#0f172a',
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
  } else if (prop.kind === 'pump') {
    drawIsoBox(ctx, prop.x - 0.25, prop.y - 0.2, prop.x + 0.25, prop.y + 0.2, 0, 20, camX, camY, {
      left: '#dc2626',
      right: '#7f1d1d',
      top: '#e2e8f0'
    });
    drawIsoBox(ctx, prop.x - 0.18, prop.y - 0.21, prop.x + 0.18, prop.y + 0.21, 11, 6, camX, camY, {
      left: '#0f172a',
      right: '#1e293b',
      top: '#334155'
    });
  } else if (prop.kind === 'canopy') {
    // Pillars, then a see-through roof so players stay visible underneath.
    for (const [px, py] of [[prop.x1, prop.y1], [prop.x2, prop.y1], [prop.x1, prop.y2], [prop.x2, prop.y2]]) {
      drawIsoBox(ctx, px - 0.12, py - 0.12, px + 0.12, py + 0.12, 0, 34, camX, camY, {
        left: '#cbd5e1',
        right: '#94a3b8',
        top: '#e2e8f0'
      });
    }
    drawIsoBox(ctx, prop.x1 - 0.3, prop.y1 - 0.3, prop.x2 + 0.3, prop.y2 + 0.3, 34, 5, camX, camY, {
      left: '#dc2626',
      right: '#b91c1c',
      top: '#f8fafc'
    }, 0.45);
  } else if (prop.kind === 'gas_sign') {
    const pos = worldToScreen(prop.x, prop.y, camX, camY);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(pos.x, pos.y - 44);
    ctx.stroke();
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(pos.x - 16, pos.y - 66, 32, 22);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GAS', pos.x, pos.y - 57);
    ctx.fillText('N GO', pos.x, pos.y - 48);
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

// Enemies are "Synced" humans: ordinary people in work clothes whose smart
// eye-lenses and brain chips have taken over. Bosses are "Overclocked".
const SKIN_TONES = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];

function hashId(id) {
  let h = 0;
  const str = String(id || '');
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function drawAnimal(ctx, a, camX, camY) {
  const pos = worldToScreen(a.x, a.y, camX, camY);
  const s = a.scale || 1;
  const flash = a.hitFlash > 0;
  const moving = a.pauseTimer <= 0;
  const hop = moving ? Math.abs(Math.sin(a.walkPhase || 0)) * 3 * s : 0;
  // Face left/right on screen based on travel direction
  const scr = worldToScreen(a.x + Math.cos(a.facing), a.y + Math.sin(a.facing), camX, camY);
  const dir = scr.x >= pos.x ? 1 : -1;
  const body = flash ? '#ffffff' : a.color;

  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 2, 8 * s, 3.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(pos.x, pos.y - hop);
  ctx.scale(dir, 1);
  ctx.strokeStyle = '#1c1917';
  ctx.lineWidth = 1;

  if (a.kind === 'rabbit') {
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(-1 * s, -5 * s, 7 * s, 5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(6 * s, -8 * s, 3.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Ears
    ctx.beginPath();
    ctx.ellipse(5 * s, -14 * s, 1.3 * s, 4 * s, -0.2, 0, Math.PI * 2);
    ctx.ellipse(7.5 * s, -14 * s, 1.3 * s, 4 * s, 0.2, 0, Math.PI * 2);
    ctx.fill();
    // Cotton tail
    ctx.fillStyle = '#f5f5f4';
    ctx.beginPath();
    ctx.arc(-8 * s, -6 * s, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
  } else if (a.kind === 'squirrel') {
    // Big bushy tail curled up behind
    ctx.fillStyle = flash ? '#ffffff' : '#92400e';
    ctx.beginPath();
    ctx.ellipse(-6 * s, -10 * s, 3.5 * s, 7 * s, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, -5 * s, 5 * s, 4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(5 * s, -7 * s, 3 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Turkey: fan tail, round body, long neck and red wattle
    const fan = ['#78350f', '#a16207', '#78350f', '#a16207', '#78350f'];
    for (let i = 0; i < fan.length; i++) {
      ctx.fillStyle = flash ? '#ffffff' : fan[i];
      ctx.beginPath();
      ctx.ellipse(-7 * s, -11 * s, 2.5 * s, 8 * s, -1.1 + i * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, -8 * s, 7 * s, 6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = flash ? '#ffffff' : '#94a3b8';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(4 * s, -11 * s);
    ctx.lineTo(7 * s, -18 * s);
    ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(7.5 * s, -18 * s, 2.2 * s, 0, Math.PI * 2);
    ctx.fill();
    // Legs
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-1 * s, -2 * s);
    ctx.lineTo(-1 * s, 2 * s);
    ctx.moveTo(2 * s, -2 * s);
    ctx.lineTo(2 * s, 2 * s);
    ctx.stroke();
  }

  // Eye
  ctx.fillStyle = '#0c0a09';
  ctx.beginPath();
  const eyeX = a.kind === 'turkey' ? 7 : a.kind === 'squirrel' ? 6 : 7;
  const eyeY = a.kind === 'turkey' ? -18.5 : a.kind === 'squirrel' ? -8 : -9;
  ctx.arc(eyeX * s, eyeY * s, 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (a.hp < a.maxHp) {
    const w = 16;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(pos.x - w / 2, pos.y - 26 * s, w, 3);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(pos.x - w / 2, pos.y - 26 * s, (w * Math.max(0, a.hp)) / a.maxHp, 3);
  }
}

function drawZombie(ctx, z, camX, camY) {
  const pos = worldToScreen(z.x, z.y, camX, camY);
  const s = z.scale || 1;
  // Synced move with an unnatural, metronome-steady gait
  const bob = Math.sin(z.walkPhase || 0) * 1.2 * s;
  const flash = z.hitFlash > 0;
  const now = performance.now() / 1000;
  const seed = hashId(z.id);
  const glow = z.isBoss ? '#e879f9' : '#22d3ee';

  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 3, 12 * s, 6 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Faint data aura (stronger while hunting you)
  const auraR = (z.aggro ? 22 : 15) * s;
  const aura = ctx.createRadialGradient(pos.x, pos.y - 18 * s, 2, pos.x, pos.y - 18 * s, auraR);
  aura.addColorStop(0, z.isBoss ? 'rgba(232, 121, 249, 0.28)' : 'rgba(34, 211, 238, 0.22)');
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y - 18 * s, auraR, 0, Math.PI * 2);
  ctx.fill();

  // Arms held stiffly forward, holding out a glowing device
  ctx.strokeStyle = flash ? '#ffffff' : z.color || '#475569';
  ctx.lineWidth = 3 * s;
  ctx.beginPath();
  ctx.moveTo(pos.x - 7 * s, pos.y - 15 * s + bob);
  ctx.lineTo(pos.x + 9 * s, pos.y - 13 * s + bob);
  ctx.stroke();
  ctx.fillStyle = glow;
  ctx.fillRect(pos.x + 8 * s, pos.y - 16 * s + bob, 4 * s, 5 * s);

  // Work clothes (body)
  ctx.fillStyle = flash ? '#ffffff' : z.color || '#475569';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y - 12 * s + bob, 9 * s, 10 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Lanyard / badge
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(pos.x - 2 * s, pos.y - 12 * s + bob, 4 * s, 5 * s);

  // Head
  const hy = pos.y - 24 * s + bob;
  ctx.fillStyle = flash ? '#ffffff' : SKIN_TONES[seed % SKIN_TONES.length];
  ctx.beginPath();
  ctx.arc(pos.x, hy, 6 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glowing smart-lens eyes
  ctx.shadowColor = glow;
  ctx.shadowBlur = 8;
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(pos.x - 2.3 * s, hy - 0.5 * s, 1.5 * s, 0, Math.PI * 2);
  ctx.arc(pos.x + 2.3 * s, hy - 0.5 * s, 1.5 * s, 0, Math.PI * 2);
  ctx.fill();

  // Brain-chip LED on the temple, blinking out of sync with everyone else
  const blinkOn = Math.sin(now * 5 + (seed % 628) / 100) > 0.2;
  if (blinkOn) {
    ctx.fillStyle = z.aggro ? '#f43f5e' : '#4ade80';
    ctx.beginPath();
    ctx.arc(pos.x + 5 * s, hy - 3.5 * s, 1.1 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;

  // Overclocked bosses wear a spinning ring of data above their heads
  if (z.isBoss) {
    ctx.strokeStyle = 'rgba(232, 121, 249, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.lineDashOffset = -now * 20;
    ctx.beginPath();
    ctx.ellipse(pos.x, hy - 9 * s, 9 * s, 3 * s, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (z.aggro) {
    ctx.fillStyle = glow;
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('TARGET', pos.x, pos.y - 36 * s + bob);
  }

  if (z.title) {
    ctx.fillStyle = '#e879f9';
    ctx.font = 'bold 11px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(z.title, pos.x, pos.y - 58 * s + bob);
  }
  if (z.meetingWarn > 0) {
    // Mandatory meeting wind-up: a pulsing ring the size of its 7-tile reach.
    const t = 1 - z.meetingWarn / 1.5;
    ctx.strokeStyle = 'rgba(250, 204, 21, ' + (0.4 + 0.4 * t) + ')';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y, 7 * 32 * t + 10, 7 * 16 * t + 5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.fillText('📅 MANDATORY MEETING', pos.x, pos.y - 70 * s + bob);
  }

  if (z.hp < z.maxHp) {
    const bw = 24 * s;
    const pct = Math.max(0, z.hp / z.maxHp);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(pos.x - bw / 2, pos.y - 44 * s, bw, 4);
    ctx.fillStyle = glow;
    ctx.fillRect(pos.x - bw / 2, pos.y - 44 * s, bw * pct, 4);
  }
  ctx.restore();
}

function drawPlayer(ctx, player, camX, camY) {
  const pos = worldToScreen(player.x, player.y, camX, camY);
  ctx.save();

  const coneLen = 84;
  const coneHalf = 0.42;
  const grad = ctx.createRadialGradient(pos.x, pos.y - 12, 4, pos.x, pos.y - 12, coneLen);
  grad.addColorStop(0, 'rgba(250, 204, 21, 0.36)');
  grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(pos.x, pos.y - 12);
  ctx.arc(pos.x, pos.y - 12, coneLen, player.angle - coneHalf, player.angle + coneHalf);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 3, 13, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = player.hurtFlash > 0 ? '#ef4444' : '#38bdf8';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y - 12, 9.5, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = player.hurtFlash > 0 ? '#fca5a5' : '#fde68a';
  ctx.beginPath();
  ctx.arc(pos.x, pos.y - 24, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const wx = pos.x + Math.cos(player.angle) * 14;
  const wy = pos.y - 13 + Math.sin(player.angle) * 10;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(pos.x, pos.y - 13);
  ctx.lineTo(wx, wy);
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

  camera.x = player.x;
  camera.y = player.y;
  const camX = camera.x;
  const camY = camera.y;

  const chunks = activeChunks && activeChunks.length > 0 ? activeChunks : getActiveFallback(player);
  const drawables = [];

  for (const c of chunks) {
    const baseX = c.cx * CHUNK_SIZE;
    const baseY = c.cy * CHUNK_SIZE;
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const idx = ly * CHUNK_SIZE + lx;
        const wx = baseX + lx;
        const wy = baseY + ly;
        const tType = c.tiles[idx];
        drawGroundTile(ctx, wx, wy, tType, c.roadKinds[idx], camX, camY);

        if (tType === 2) {
          const r = rotateCoords(wx + 0.5, wy + 0.5);
          drawables.push({
            depth: r.rx + r.ry - 0.05,
            draw: () =>
              drawExtrudedBlock(ctx, wx, wy, camX, camY, 26, {
                left: '#334155',
                right: '#1e293b',
                top: '#64748b'
              })
          });
        }
      }
    }
  }

  const fires = [quarryCampfire];
  if (act2.started) fires.push(corridorCamp.campfire);
  for (const fire of fires) {
    const campPos = worldToScreen(fire.x, fire.y, camX, camY);
    if (campPos.x > -60 && campPos.x < w + 60 && campPos.y > -60 && campPos.y < h + 60) {
      ctx.fillStyle = 'rgba(251, 146, 60, 0.25)';
      ctx.beginPath();
      ctx.arc(campPos.x, campPos.y - 4, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(campPos.x, campPos.y - 4, 6.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (act2.started) {
    // Faint ring marking the camp's safe boundary.
    const c = corridorCamp;
    ctx.save();
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.35)';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const p = worldToScreen(c.x + Math.cos(a) * c.radius, c.y + Math.sin(a) * c.radius, camX, camY);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  const garPos = worldToScreen(convoyGarage.x, convoyGarage.y, camX, camY);
  if (garPos.x > -80 && garPos.x < w + 80 && garPos.y > -80 && garPos.y < h + 80) {
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('IRON CONVOY', garPos.x, garPos.y - (act2.started ? 40 : 16));
  }

  // Per-building visibility: closed buildings hide their interior; a building
  // hiding the player gets a see-through window in its roof and outer walls.
  const bldgView = new Map();
  const playerRot = rotateCoords(player.x, player.y);
  const playerSortDepth = playerRot.rx + playerRot.ry + PLAYER_SORT_BIAS;
  const closedBuildings = [];

  for (const c of chunks) {
    for (const b of c.buildings || []) {
      const revealed = isBuildingRevealed(b, player, chunks);
      const hole = revealed ? null : getPlayerSeeThroughHole(b, player, camX, camY);
      bldgView.set(b.id, { revealed, hole });
      if (!revealed) closedBuildings.push(b);
    }
  }
  const isHiddenInside = (x, y) => closedBuildings.some((b) => pointInBuilding(b, x, y));
  const hiddenSynced = [];

  for (const c of chunks) {
    for (const b of c.buildings || []) {
      const view = bldgView.get(b.id);
      const walls = getBldgWalls(b);
      for (const wall of walls.values()) {
        if (!view.revealed && !wall.isExterior) continue;
        const mx = wall.orient === 'H' ? wall.x + 0.5 : wall.x;
        const my = wall.orient === 'H' ? wall.y : wall.y + 0.5;
        const r = rotateCoords(mx, my);
        // Centre-point depth can put a wall on the wrong side of the player (e.g. near
        // one end of it); occlusionVsPlayer fixes the order where they overlap.
        const occ = occlusionVsPlayer(wallBox(wall), r.rx + r.ry, player, playerSortDepth, camX, camY);
        drawables.push({
          depth: occ.depth,
          draw: () =>
            drawWithSeeThrough(ctx, view.hole, () => drawThinWall(ctx, wall, b, camX, camY, occ.faded))
        });
      }

      if (!view.revealed) continue;
      const bProps = getBldgProps(b);
      for (const prop of bProps) {
        const cx = prop.x + (prop.w || 1) / 2;
        const cy = prop.y + (prop.d || 1) / 2;
        const r = rotateCoords(cx, cy);
        const occ = occlusionVsPlayer(propBox(prop), r.rx + r.ry + 0.04, player, playerSortDepth, camX, camY);
        drawables.push({
          depth: occ.depth,
          draw: () => withFade(ctx, occ.faded, () => drawInteriorProp(ctx, prop, camX, camY))
        });
      }
    }

    for (const d of c.doors || []) {
      const dView = d.buildingId != null ? bldgView.get(d.buildingId) : null;
      if (dView && !dView.revealed && d.interior) continue;
      const mx = d.orient === 'H' ? d.x + 0.5 : d.x;
      const my = d.orient === 'H' ? d.y : d.y + 0.5;
      const r = rotateCoords(mx, my);
      const occ = occlusionVsPlayer(doorBox(d), r.rx + r.ry + 0.02, player, playerSortDepth, camX, camY);
      drawables.push({
        depth: occ.depth,
        draw: () =>
          drawWithSeeThrough(ctx, dView ? dView.hole : null, () =>
            withFade(ctx, occ.faded, () =>
              drawEdgeDoor(ctx, d, camX, camY, nearbyDoor && nearbyDoor.key === d.key)
            )
          )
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
      if (isHiddenInside(item.x, item.y)) continue;
      const r = rotateCoords(item.x, item.y);
      drawables.push({
        depth: r.rx + r.ry,
        draw: () => drawLootItem(ctx, item, camX, camY, nearbyLoot === item)
      });
    }

    for (const a of c.animals || []) {
      if (isHiddenInside(a.x, a.y)) continue;
      const r = rotateCoords(a.x, a.y);
      drawables.push({
        depth: r.rx + r.ry + 0.05,
        draw: () => drawAnimal(ctx, a, camX, camY)
      });
    }

    for (const z of c.zombies || []) {
      if (isHiddenInside(z.x, z.y)) {
        hiddenSynced.push(z);
        continue;
      }
      const r = rotateCoords(z.x, z.y);
      drawables.push({
        depth: r.rx + r.ry + 0.05,
        draw: () => drawZombie(ctx, z, camX, camY)
      });
    }
  }

  for (const item of getNearbyLootList(chunks)) {
    if (item && typeof item.x === 'number' && typeof item.y === 'number' && !isHiddenInside(item.x, item.y)) {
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

  for (const wb of [quarryWorkbench, corridorCamp.bench]) {
    if (!wb.built) continue;
    const bench = { kind: 'workbench', x: wb.x - 0.8, y: wb.y - 0.4, w: 1.6, d: 0.8 };
    const r = rotateCoords(wb.x, wb.y);
    drawables.push({
      depth: r.rx + r.ry,
      draw: () => {
        drawInteriorProp(ctx, bench, camX, camY);
        const p = worldToScreen(wb.x, wb.y, camX, camY);
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 10px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('WORKBENCH', p.x, p.y - 26);
      }
    });
  }

  if (act2.started) {
    // The parked Iron Convoy truck at the Corridor camp.
    const cv = corridorCamp.convoy;
    const r = rotateCoords(cv.x, cv.y);
    drawables.push({
      depth: r.rx + r.ry,
      draw: () => {
        drawIsoBox(ctx, cv.x - 1.6, cv.y - 0.6, cv.x + 0.6, cv.y + 0.6, 0, 22, camX, camY, {
          left: '#3f6212',
          right: '#365314',
          top: '#4d7c0f'
        });
        drawIsoBox(ctx, cv.x + 0.6, cv.y - 0.55, cv.x + 1.5, cv.y + 0.55, 0, 16, camX, camY, {
          left: '#334155',
          right: '#1e293b',
          top: '#475569'
        });
      }
    });

    const blink = Math.floor(performance.now() / 450) % 2 === 0;
    for (const t of syncTowers) {
      const tp = worldToScreen(t.x, t.y, camX, camY);
      if (tp.x < -120 || tp.x > w + 120 || tp.y < -260 || tp.y > h + 120) continue;
      const tr = rotateCoords(t.x, t.y);
      drawables.push({
        depth: tr.rx + tr.ry,
        draw: () => {
          const pal = t.down
            ? { left: '#3f3f46', right: '#27272a', top: '#52525b' }
            : { left: '#475569', right: '#334155', top: '#64748b' };
          drawIsoBox(ctx, t.x - 0.7, t.y - 0.7, t.x + 0.7, t.y + 0.7, 0, 18, camX, camY, pal);
          drawIsoBox(ctx, t.x - 0.25, t.y - 0.25, t.x + 0.25, t.y + 0.25, 18, 150, camX, camY, pal);
          const p = worldToScreen(t.x, t.y, camX, camY);
          if (!t.down) {
            ctx.fillStyle = blink ? '#ef4444' : '#7f1d1d';
            ctx.beginPath();
            ctx.arc(p.x, p.y - 172, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(239, 68, 68, ' + (blink ? 0.5 : 0.2) + ')';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(p.x, p.y - 172, 16, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.fillStyle = t.down ? '#a1a1aa' : '#fca5a5';
          ctx.font = 'bold 10px -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(t.name.toUpperCase() + (t.down ? ' (OFFLINE)' : ''), p.x, p.y - 190);
          if (t.jam && !t.down) {
            // Jammer box at the base plus an upload ring around the beacon.
            drawIsoBox(ctx, t.x + 0.8, t.y + 0.1, t.x + 1.3, t.y + 0.6, 0, 8, camX, camY, {
              left: '#7f1d1d',
              right: '#991b1b',
              top: '#facc15'
            });
            ctx.strokeStyle = t.jam.paused ? '#f59e0b' : '#facc15';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(p.x, p.y - 172, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t.jam.progress);
            ctx.stroke();
            ctx.fillStyle = t.jam.paused ? '#f59e0b' : '#facc15';
            ctx.fillText(
              t.jam.paused ? 'UPLOAD PAUSED' : 'JAMMING ' + Math.floor(t.jam.progress * 100) + '%',
              p.x,
              p.y - 204
            );
          }
        }
      });
    }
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

  drawables.push({
    depth: playerSortDepth,
    draw: () => drawPlayer(ctx, player, camX, camY)
  });

  drawables.sort((a, b) => a.depth - b.depth);
  for (const d of drawables) {
    try {
      d.draw();
    } catch (_) {}
  }

  for (const b of closedBuildings) {
    try {
      const hole = bldgView.get(b.id).hole;
      drawWithSeeThrough(ctx, hole, () => drawRoofCap(ctx, b, camX, camY, player));
    } catch (_) {}
  }

  // Night Lens implant: glowing red silhouettes of Synced hidden in buildings.
  if (player.implants && player.implants.nightLens && hiddenSynced.length) {
    const pulse = 0.45 + 0.2 * Math.sin(performance.now() / 250);
    ctx.save();
    for (const z of hiddenSynced) {
      const p = worldToScreen(z.x, z.y, camX, camY);
      if (p.x < -40 || p.x > w + 40 || p.y < -60 || p.y > h + 40) continue;
      const s = z.scale || 1;
      ctx.globalAlpha = pulse;
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 14 * s, 8 * s, 13 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawFx(ctx, camX, camY);
  drawVirtualSticks(ctx);

  const objectives = Array.isArray(objective) ? objective : objective ? [objective] : [];
  const placed = [];
  for (const obj of objectives) {
    const targetScreen = worldToScreen(obj.x, obj.y, camX, camY);
    const dx = targetScreen.x - w / 2;
    const dy = targetScreen.y - h / 2;
    if (Math.hypot(dx, dy) <= 90) continue;
    const ang = Math.atan2(dy, dx);
    // Push arrows that point the same way onto an outer ring so they don't stack.
    let radius = 72;
    for (const p of placed) {
      let diff = Math.abs(p.ang - ang) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < 0.35 && p.radius >= radius) radius = p.radius + 26;
    }
    placed.push({ ang, radius });
    const px = w / 2 + Math.cos(ang) * radius;
    const py = h / 2 + Math.sin(ang) * radius;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = obj.color || '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(-7, -6);
    ctx.lineTo(-7, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (obj.label) {
      const text = obj.dist != null ? obj.label + ' ' + Math.round(obj.dist) + 'm' : obj.label;
      ctx.save();
      ctx.font = 'bold 9px system-ui, sans-serif';
      const halfW = ctx.measureText(text).width / 2;
      const off = 14 + halfW * Math.abs(Math.cos(ang)) + 6 * Math.abs(Math.sin(ang));
      const lx = px + Math.cos(ang) * off;
      const ly = py + Math.sin(ang) * off;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(text, lx, ly);
      ctx.fillStyle = obj.color || '#38bdf8';
      ctx.fillText(text, lx, ly);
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
        } else if (dist.startsWith('suburb')) {
          mctx.fillStyle = '#1b2e26';
        } else {
          mctx.fillStyle = '#13221a';
        }
      }
      mctx.fillRect(px, py, step, step);
    }
  }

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

  mctx.fillStyle = '#38bdf8';
  mctx.beginPath();
  mctx.arc((1125 - startX) * scale, (916 - startY) * scale, 2.5, 0, Math.PI * 2);
  mctx.fill();

  mctx.fillStyle = '#facc15';
  mctx.fillRect((GAS_STATION.x - startX) * scale - 2, (GAS_STATION.y - startY) * scale - 2, 4, 4);

  for (const wb of [quarryWorkbench, corridorCamp.bench]) {
    if (!wb.built) continue;
    mctx.fillStyle = '#fbbf24';
    mctx.fillRect((wb.x - startX) * scale - 2, (wb.y - startY) * scale - 2, 4, 4);
  }

  if (act2.started) {
    mctx.fillStyle = '#4ade80';
    mctx.beginPath();
    mctx.arc((corridorCamp.x - startX) * scale, (corridorCamp.y - startY) * scale, 3, 0, Math.PI * 2);
    mctx.fill();
    if (!act2.complete) {
      mctx.fillStyle = '#a855f7';
      mctx.fillRect((CLINIC.x - startX) * scale - 3, (CLINIC.y - startY) * scale - 3, 6, 6);
    }
    for (const t of syncTowers) {
      mctx.fillStyle = t.down ? '#71717a' : '#ef4444';
      mctx.beginPath();
      mctx.arc((t.x - startX) * scale, (t.y - startY) * scale, 3, 0, Math.PI * 2);
      mctx.fill();
    }
  }

  if (rescueEvent && rescueEvent.active) {
    mctx.fillStyle = '#f472b6';
    mctx.beginPath();
    mctx.arc((rescueEvent.x - startX) * scale, (rescueEvent.y - startY) * scale, 2.5, 0, Math.PI * 2);
    mctx.fill();
  }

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
