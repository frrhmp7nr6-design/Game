import { TILE_W, TILE_H, rotateCoords, worldToScreen } from './map.js';

export function drawIsoBox(ctx, x1, y1, x2, y2, baseZ, height, camX, camY, colors, alpha = 1) {
  const topN = worldToScreen(x1, y1, camX, camY);
  const topE = worldToScreen(x2, y1, camX, camY);
  const topS = worldToScreen(x2, y2, camX, camY);
  const topW = worldToScreen(x1, y2, camX, camY);

  const zTop = baseZ + height;
  const zBot = baseZ;

  ctx.save();
  ctx.globalAlpha *= alpha;

  ctx.fillStyle = colors.left;
  ctx.beginPath();
  ctx.moveTo(topW.x, topW.y - zTop);
  ctx.lineTo(topS.x, topS.y - zTop);
  ctx.lineTo(topS.x, topS.y - zBot);
  ctx.lineTo(topW.x, topW.y - zBot);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = colors.right;
  ctx.beginPath();
  ctx.moveTo(topS.x, topS.y - zTop);
  ctx.lineTo(topE.x, topE.y - zTop);
  ctx.lineTo(topE.x, topE.y - zBot);
  ctx.lineTo(topS.x, topS.y - zBot);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = colors.top;
  ctx.beginPath();
  ctx.moveTo(topN.x, topN.y - zTop);
  ctx.lineTo(topE.x, topE.y - zTop);
  ctx.lineTo(topS.x, topS.y - zTop);
  ctx.lineTo(topW.x, topW.y - zTop);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
}

export function drawExtrudedBlock(ctx, wx, wy, camX, camY, h, colors, alpha = 1) {
  const p = worldToScreen(wx, wy, camX, camY);
  ctx.save();
  ctx.globalAlpha *= alpha;

  ctx.fillStyle = colors.left;
  ctx.beginPath();
  ctx.moveTo(p.x - TILE_W / 2, p.y + TILE_H / 2);
  ctx.lineTo(p.x, p.y + TILE_H);
  ctx.lineTo(p.x, p.y + TILE_H - h);
  ctx.lineTo(p.x - TILE_W / 2, p.y + TILE_H / 2 - h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = colors.right;
  ctx.beginPath();
  ctx.moveTo(p.x + TILE_W / 2, p.y + TILE_H / 2);
  ctx.lineTo(p.x, p.y + TILE_H);
  ctx.lineTo(p.x, p.y + TILE_H - h);
  ctx.lineTo(p.x + TILE_W / 2, p.y + TILE_H / 2 - h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = colors.top;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - h);
  ctx.lineTo(p.x + TILE_W / 2, p.y + TILE_H / 2 - h);
  ctx.lineTo(p.x, p.y + TILE_H - h);
  ctx.lineTo(p.x - TILE_W / 2, p.y + TILE_H / 2 - h);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Player line of sight: when the player stands behind a closed building, punch
// a soft see-through window in that building's roof and exterior walls around
// the player. Interior contents of unrevealed buildings are never drawn (see
// render.js), so the window shows the player and floor but not what's inside.
// ---------------------------------------------------------------------------
const SEE_THROUGH_ALPHA = 0.18;
const SEE_THROUGH_EDGE_ALPHA = 0.5;
const ROOF_WALL_H = 42;

function cross(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points) {
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function pointInHull(hull, x, y) {
  if (hull.length < 3) return false;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
  }
  return true;
}

function roofTopZ(building, spanX, spanY) {
  if (building.roofStyle === 'parapet') return ROOF_WALL_H + 8;
  return ROOF_WALL_H + Math.min(24, Math.max(14, Math.min(spanX, spanY) * 2.0));
}

// Returns a screen-space circle { x, y, r } when this building hides the player, else null
export function getPlayerSeeThroughHole(building, player, camX, camY) {
  if (!player || !building) return null;
  const rects = building.rects || [{ x1: building.x1, y1: building.y1, x2: building.x2, y2: building.y2 }];
  const pos = worldToScreen(player.x, player.y, camX, camY);
  const pRot = rotateCoords(player.x, player.y);
  const pDepth = pRot.rx + pRot.ry;
  // Feet, body and head of the player sprite
  const samples = [pos.y + 2, pos.y - 12, pos.y - 28];

  for (const r of rects) {
    const x1 = r.x1;
    const y1 = r.y1;
    const x2 = r.x2 + 1;
    const y2 = r.y2 + 1;

    // Player must be behind (farther from the camera than) the nearest point of the footprint
    const cx = Math.min(Math.max(player.x, x1), x2);
    const cy = Math.min(Math.max(player.y, y1), y2);
    const cRot = rotateCoords(cx, cy);
    if (pDepth >= cRot.rx + cRot.ry - 0.02) continue;

    const topZ = roofTopZ(building, x2 - x1, y2 - y1);
    const pts = [];
    for (const [wx, wy] of [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]) {
      const s = worldToScreen(wx, wy, camX, camY);
      pts.push({ x: s.x, y: s.y }, { x: s.x, y: s.y - topZ });
    }
    const hull = convexHull(pts);
    if (samples.some((sy) => pointInHull(hull, pos.x, sy))) {
      return { x: pos.x, y: pos.y - 14, r: 50 };
    }
  }
  return null;
}

// Draws `drawFn` normally outside the hole, faded inside it (with a soft ring edge)
export function drawWithSeeThrough(ctx, hole, drawFn) {
  if (!hole) {
    drawFn();
    return;
  }
  const TAU = Math.PI * 2;
  const inner = hole.r * 0.72;

  ctx.save();
  ctx.beginPath();
  ctx.rect(-1e5, -1e5, 2e5, 2e5);
  ctx.arc(hole.x, hole.y, hole.r, 0, TAU);
  ctx.clip('evenodd');
  drawFn();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(hole.x, hole.y, hole.r, 0, TAU);
  ctx.arc(hole.x, hole.y, inner, 0, TAU);
  ctx.clip('evenodd');
  ctx.globalAlpha *= SEE_THROUGH_EDGE_ALPHA;
  drawFn();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(hole.x, hole.y, inner, 0, TAU);
  ctx.clip();
  ctx.globalAlpha *= SEE_THROUGH_ALPHA;
  drawFn();
  ctx.restore();
}

// The player sorts at its position + PLAYER_SORT_BIAS in renderFrame's painter sort
// (render.js); everything else sorts by a single centre point.
export const PLAYER_SORT_BIAS = 0.06;

// Alpha for a wall, door or prop that is painted over the player
export const OCCLUDER_FADE_ALPHA = 0.28;

// Player sprite points (screen offsets from the feet) that must stay visible
const PLAYER_BODY_SAMPLES = [
  [0, -4],
  [0, -14],
  [-6, -14],
  [6, -14],
  [0, -26]
];

const WALL_THICK = 0.11;
const DOOR_THICK = 0.12;

// --- Ground-plane boxes { x1, y1, x2, y2, h } matching what each draw function paints

export function wallBox(wall) {
  const h = wall.isExterior ? 42 : 34;
  const t = WALL_THICK / 2;
  return wall.orient === 'H'
    ? { x1: wall.x, y1: wall.y - t, x2: wall.x + 1, y2: wall.y + t, h }
    : { x1: wall.x - t, y1: wall.y, x2: wall.x + t, y2: wall.y + 1, h };
}

export function doorBox(door) {
  if (door.state === 'open') {
    return door.orient === 'H'
      ? { x1: door.x + 0.05, y1: door.y, x2: door.x + 0.18, y2: door.y + 0.85, h: 34 }
      : { x1: door.x, y1: door.y + 0.05, x2: door.x + 0.85, y2: door.y + 0.18, h: 34 };
  }
  const t = DOOR_THICK / 2;
  return door.orient === 'H'
    ? { x1: door.x + 0.06, y1: door.y - t, x2: door.x + 0.94, y2: door.y + t, h: 36 }
    : { x1: door.x - t, y1: door.y + 0.06, x2: door.x + t, y2: door.y + 0.94, h: 36 };
}

const PROP_HEIGHTS = { bed: 12, sofa: 15, counter: 14, workbench: 14, fridge: 26, toilet: 15, tub: 9, shelf: 22 };

export function propBox(prop) {
  const w = prop.w || 1.5;
  const d = prop.d || 1.0;
  return { x1: prop.x, y1: prop.y, x2: prop.x + w, y2: prop.y + d, h: PROP_HEIGHTS[prop.kind] || 12 };
}

// Painter's order between the player (a point) and a box, by the separating axis in
// camera-rotated space: 1 = box goes after the player (player is behind it),
// -1 = box goes before the player (player is in front), 0 = undecided (overlapping).
export function boxOrderVsPlayer(box, player) {
  let rxMin = Infinity;
  let rxMax = -Infinity;
  let ryMin = Infinity;
  let ryMax = -Infinity;
  for (const [x, y] of [[box.x1, box.y1], [box.x2, box.y1], [box.x2, box.y2], [box.x1, box.y2]]) {
    const r = rotateCoords(x, y);
    rxMin = Math.min(rxMin, r.rx);
    rxMax = Math.max(rxMax, r.rx);
    ryMin = Math.min(ryMin, r.ry);
    ryMax = Math.max(ryMax, r.ry);
  }
  const p = rotateCoords(player.x, player.y);
  if (p.rx >= rxMax || p.ry >= ryMax) return -1;
  if (p.rx <= rxMin || p.ry <= ryMin) return 1;
  return 0;
}

// True when the box's on-screen shape overlaps the player sprite
export function boxCoversPlayer(box, player, camX, camY) {
  const pts = [];
  for (const [x, y] of [[box.x1, box.y1], [box.x2, box.y1], [box.x2, box.y2], [box.x1, box.y2]]) {
    const s = worldToScreen(x, y, camX, camY);
    pts.push({ x: s.x, y: s.y }, { x: s.x, y: s.y - box.h });
  }
  const hull = convexHull(pts);
  const p = worldToScreen(player.x, player.y, camX, camY);
  return PLAYER_BODY_SAMPLES.some(([ox, oy]) => pointInHull(hull, p.x + ox, p.y + oy));
}

// How a box relates to the player this frame:
//   depth  - sort depth, moved to the correct side of the player when they overlap
//   faded  - true when the box is painted over the player (player behind it)
export function occlusionVsPlayer(box, baseDepth, player, playerSortDepth, camX, camY) {
  if (!player || !boxCoversPlayer(box, player, camX, camY)) return { depth: baseDepth, faded: false };
  const order = boxOrderVsPlayer(box, player);
  if (order > 0) return { depth: Math.max(baseDepth, playerSortDepth + 0.01), faded: true };
  if (order < 0) return { depth: Math.min(baseDepth, playerSortDepth - 0.01), faded: false };
  return { depth: baseDepth, faded: false };
}

export function drawThinWall(ctx, wall, building, camX, camY, faded = false) {
  const pal = building?.palette;
  const colors = wall.isExterior
    ? pal
      ? { left: pal.wallL, right: pal.wallR, top: pal.trim || '#cbd5e1' }
      : { left: '#94a3b8', right: '#64748b', top: '#cbd5e1' }
    : { left: '#cbd5e1', right: '#94a3b8', top: '#f1f5f9' };

  const h = wall.isExterior ? 42 : 34;
  const alpha = faded ? OCCLUDER_FADE_ALPHA : 1;
  const thick = WALL_THICK;

  if (wall.orient === 'H') {
    drawIsoBox(ctx, wall.x, wall.y - thick / 2, wall.x + 1, wall.y + thick / 2, 0, h, camX, camY, colors, alpha);
  } else {
    drawIsoBox(ctx, wall.x - thick / 2, wall.y, wall.x + thick / 2, wall.y + 1, 0, h, camX, camY, colors, alpha);
  }

  if (wall.hasWindow) {
    const p1 =
      wall.orient === 'H'
        ? worldToScreen(wall.x + 0.22, wall.y, camX, camY)
        : worldToScreen(wall.x, wall.y + 0.22, camX, camY);
    const p2 =
      wall.orient === 'H'
        ? worldToScreen(wall.x + 0.78, wall.y, camX, camY)
        : worldToScreen(wall.x, wall.y + 0.78, camX, camY);

    ctx.save();
    ctx.globalAlpha *= alpha;

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y - 12);
    ctx.lineTo(p2.x, p2.y - 12);
    ctx.lineTo(p2.x, p2.y - 29);
    ctx.lineTo(p1.x, p1.y - 29);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = wall.isBoarded ? '#92400e' : '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(p1.x + (p2.x - p1.x) * 0.1, p1.y + (p2.y - p1.y) * 0.1 - 14);
    ctx.lineTo(p2.x - (p2.x - p1.x) * 0.1, p2.y - (p2.y - p1.y) * 0.1 - 14);
    ctx.lineTo(p2.x - (p2.x - p1.x) * 0.1, p2.y - (p2.y - p1.y) * 0.1 - 27);
    ctx.lineTo(p1.x + (p2.x - p1.x) * 0.1, p1.y + (p2.y - p1.y) * 0.1 - 27);
    ctx.closePath();
    ctx.fill();

    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mx, my - 13);
    ctx.lineTo(mx, my - 28);
    ctx.stroke();

    if (wall.hasAwning && pal?.awning && (wall.outSide === 'S' || wall.outSide === 'E')) {
      const a1 =
        wall.orient === 'H'
          ? worldToScreen(wall.x + 0.05, wall.y, camX, camY)
          : worldToScreen(wall.x, wall.y + 0.05, camX, camY);
      const a2 =
        wall.orient === 'H'
          ? worldToScreen(wall.x + 0.95, wall.y, camX, camY)
          : worldToScreen(wall.x, wall.y + 0.95, camX, camY);

      const outA1 =
        wall.outSide === 'S'
          ? worldToScreen(wall.x + 0.05, wall.y + 0.45, camX, camY)
          : worldToScreen(wall.x + 0.45, wall.y + 0.05, camX, camY);
      const outA2 =
        wall.outSide === 'S'
          ? worldToScreen(wall.x + 0.95, wall.y + 0.45, camX, camY)
          : worldToScreen(wall.x + 0.45, wall.y + 0.95, camX, camY);

      ctx.fillStyle = pal.awning;
      ctx.beginPath();
      ctx.moveTo(a1.x, a1.y - 34);
      ctx.lineTo(a2.x, a2.y - 34);
      ctx.lineTo(outA2.x, outA2.y - 26);
      ctx.lineTo(outA1.x, outA1.y - 26);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function drawEdgeDoor(ctx, door, camX, camY, isHighlighted) {
  const midX = door.orient === 'H' ? door.x + 0.5 : door.x;
  const midY = door.orient === 'H' ? door.y : door.y + 0.5;
  const pos = worldToScreen(midX, midY, camX, camY);

  if (isHighlighted) {
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 2, 20, 10, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  const thick = 0.12;
  const palette =
    door.state === 'barricaded'
      ? { left: '#7f1d1d', right: '#991b1b', top: '#b91c1c' }
      : door.state === 'locked'
      ? { left: '#92400e', right: '#b45309', top: '#d97706' }
      : { left: '#78350f', right: '#92400e', top: '#b45309' };

  if (door.state === 'open') {
    if (door.orient === 'H') {
      drawIsoBox(ctx, door.x + 0.05, door.y, door.x + 0.18, door.y + 0.85, 0, 34, camX, camY, palette, 0.85);
    } else {
      drawIsoBox(ctx, door.x, door.y + 0.05, door.x + 0.85, door.y + 0.18, 0, 34, camX, camY, palette, 0.85);
    }
    return;
  }

  if (door.orient === 'H') {
    drawIsoBox(ctx, door.x + 0.06, door.y - thick / 2, door.x + 0.94, door.y + thick / 2, 0, 36, camX, camY, palette, 1);
  } else {
    drawIsoBox(ctx, door.x - thick / 2, door.y + 0.06, door.x + thick / 2, door.y + 0.94, 0, 36, camX, camY, palette, 1);
  }

  ctx.font = 'bold 11px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  if (door.state === 'locked') {
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('🔒', pos.x, pos.y - 40);
  } else if (door.state === 'barricaded') {
    ctx.fillStyle = '#fca5a5';
    ctx.fillText('🪵', pos.x, pos.y - 40);
  }
}

export function drawInteriorProp(ctx, prop, camX, camY) {
  const w = prop.w || 1.5;
  const d = prop.d || 1.0;

  if (prop.kind === 'bed') {
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + d, 0, 9, camX, camY, {
      left: '#1e3a8a',
      right: '#172554',
      top: '#2563eb'
    });
    drawIsoBox(ctx, prop.x + 0.12, prop.y + 0.12, prop.x + w - 0.12, prop.y + 0.55, 9, 3, camX, camY, {
      left: '#cbd5e1',
      right: '#94a3b8',
      top: '#f8fafc'
    });
  } else if (prop.kind === 'sofa') {
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + d, 0, 8, camX, camY, {
      left: '#7c2d12',
      right: '#5c210e',
      top: '#9a3412'
    });
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + 0.3, 8, 7, camX, camY, {
      left: '#5c210e',
      right: '#431407',
      top: '#7c2d12'
    });
  } else if (prop.kind === 'counter' || prop.kind === 'workbench') {
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + d, 0, 14, camX, camY, {
      left: '#78350f',
      right: '#5c280b',
      top: prop.kind === 'workbench' ? '#d97706' : '#e2e8f0'
    });
  } else if (prop.kind === 'fridge') {
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + d, 0, 26, camX, camY, {
      left: '#cbd5e1',
      right: '#94a3b8',
      top: '#f8fafc'
    });
  } else if (prop.kind === 'toilet') {
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + d, 0, 8, camX, camY, {
      left: '#e2e8f0',
      right: '#cbd5e1',
      top: '#ffffff'
    });
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + 0.3, 8, 7, camX, camY, {
      left: '#cbd5e1',
      right: '#94a3b8',
      top: '#f8fafc'
    });
  } else if (prop.kind === 'tub') {
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + d, 0, 9, camX, camY, {
      left: '#cbd5e1',
      right: '#94a3b8',
      top: '#38bdf8'
    });
  } else if (prop.kind === 'shelf') {
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + d, 0, 22, camX, camY, {
      left: '#475569',
      right: '#334155',
      top: '#64748b'
    });
  } else {
    drawIsoBox(ctx, prop.x, prop.y, prop.x + w, prop.y + d, 0, 12, camX, camY, {
      left: '#92400e',
      right: '#78350f',
      top: '#b45309'
    });
  }
}

export function drawStorefrontFasciaSign(ctx, building, camX, camY, alpha = 1) {
  if (building.category !== 'commercial') return;

  const bx1 = building.x1;
  const bx2 = building.x2 + 1;
  const by2 = building.y2 + 1;
  const midX = (bx1 + bx2) / 2;

  const sLeft = worldToScreen(midX - 2.2, by2 + 0.04, camX, camY);
  const sRight = worldToScreen(midX + 2.2, by2 + 0.04, camX, camY);
  const topZ = 52;
  const botZ = 38;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(sLeft.x, sLeft.y - topZ);
  ctx.lineTo(sRight.x, sRight.y - topZ);
  ctx.lineTo(sRight.x, sRight.y - botZ);
  ctx.lineTo(sLeft.x, sLeft.y - botZ);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  ctx.stroke();

  const cx = (sLeft.x + sRight.x) / 2;
  const cy = (sLeft.y + sRight.y) / 2 - (topZ + botZ) / 2;
  const dx = sRight.x - sLeft.x;
  const dy = sRight.y - sLeft.y;
  const angle = Math.atan2(dy, dx);

  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.font = '900 9px -apple-system, sans-serif';
  ctx.fillStyle = building.id === 'rockmart-pd' ? '#0369a1' : '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = building.name.replace(/\s*\(.*?\)\s*/g, '').toUpperCase();
  ctx.fillText(label, 0, 0.5);
  ctx.restore();
}

// Roof stays solid whenever outside so players cannot peek inside before entering
export function drawRoofCap(ctx, building, camX, camY) {
  const pal = building.palette || {
    wallL: '#475569',
    wallR: '#334155',
    roofL: '#334155',
    roofR: '#1e293b'
  };

  const rects = building.rects || [{ x1: building.x1, y1: building.y1, x2: building.x2, y2: building.y2 }];
  const wallH = 42;

  if (building.roofStyle === 'parapet') {
    const bx1 = building.x1;
    const by1 = building.y1;
    const bx2 = building.x2 + 1;
    const by2 = building.y2 + 1;

    const nw = worldToScreen(bx1, by1, camX, camY);
    const ne = worldToScreen(bx2, by1, camX, camY);
    const se = worldToScreen(bx2, by2, camX, camY);
    const sw = worldToScreen(bx1, by2, camX, camY);

    ctx.fillStyle = pal.roofR;
    ctx.beginPath();
    ctx.moveTo(nw.x, nw.y - wallH);
    ctx.lineTo(ne.x, ne.y - wallH);
    ctx.lineTo(se.x, se.y - wallH);
    ctx.lineTo(sw.x, sw.y - wallH);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const pSides = building.parapetSides || ['N', 'W', 'S'];
    const pColors = { left: pal.wallL, right: pal.wallR, top: pal.trim || '#cbd5e1' };
    const pH = 8;
    const pThick = 0.16;

    if (pSides.includes('N')) {
      drawIsoBox(ctx, bx1, by1, bx2, by1 + pThick, wallH, pH, camX, camY, pColors, 1);
    }
    if (pSides.includes('W')) {
      drawIsoBox(ctx, bx1, by1, bx1 + pThick, by2, wallH, pH, camX, camY, pColors, 1);
    }
    if (pSides.includes('E')) {
      drawIsoBox(ctx, bx2 - pThick, by1, bx2, by2, wallH, pH, camX, camY, pColors, 1);
    }
    if (pSides.includes('S')) {
      drawIsoBox(ctx, bx1, by2 - pThick, bx2, by2, wallH, pH, camX, camY, pColors, 1);
    }

    const cx = (bx1 + bx2) / 2;
    const cy = (by1 + by2) / 2;
    drawIsoBox(ctx, cx - 1.1, cy - 1.1, cx + 1.1, cy + 1.1, wallH, 7, camX, camY, {
      left: '#94a3b8',
      right: '#64748b',
      top: '#cbd5e1'
    });

    drawStorefrontFasciaSign(ctx, building, camX, camY, 1);
  } else {
    for (const r of rects) {
      const x1 = r.x1;
      const y1 = r.y1;
      const x2 = r.x2 + 1;
      const y2 = r.y2 + 1;

      const nw = worldToScreen(x1, y1, camX, camY);
      const ne = worldToScreen(x2, y1, camX, camY);
      const se = worldToScreen(x2, y2, camX, camY);
      const sw = worldToScreen(x1, y2, camX, camY);

      const spanX = x2 - x1;
      const spanY = y2 - y1;
      const ridgeH = wallH + Math.min(24, Math.max(14, Math.min(spanX, spanY) * 2.0));

      if (spanX >= spanY) {
        const midY = (y1 + y2) / 2;
        const rWest = worldToScreen(x1, midY, camX, camY);
        const rEast = worldToScreen(x2, midY, camX, camY);

        const eastFacesCamera = (ne.y + se.y) / 2 >= (nw.y + sw.y) / 2;
        if (!eastFacesCamera) {
          ctx.fillStyle = pal.wallL;
          ctx.beginPath();
          ctx.moveTo(nw.x, nw.y - wallH);
          ctx.lineTo(sw.x, sw.y - wallH);
          ctx.lineTo(rWest.x, rWest.y - ridgeH);
          ctx.closePath();
          ctx.fill();
        }

        ctx.fillStyle = pal.roofR;
        ctx.beginPath();
        ctx.moveTo(nw.x, nw.y - wallH);
        ctx.lineTo(ne.x, ne.y - wallH);
        ctx.lineTo(rEast.x, rEast.y - ridgeH);
        ctx.lineTo(rWest.x, rWest.y - ridgeH);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = pal.roofL;
        ctx.beginPath();
        ctx.moveTo(rWest.x, rWest.y - ridgeH);
        ctx.lineTo(rEast.x, rEast.y - ridgeH);
        ctx.lineTo(se.x, se.y - wallH);
        ctx.lineTo(sw.x, sw.y - wallH);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        if (eastFacesCamera) {
          ctx.fillStyle = pal.wallR;
          ctx.beginPath();
          ctx.moveTo(ne.x, ne.y - wallH);
          ctx.lineTo(se.x, se.y - wallH);
          ctx.lineTo(rEast.x, rEast.y - ridgeH);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        const midX = (x1 + x2) / 2;
        const rNorth = worldToScreen(midX, y1, camX, camY);
        const rSouth = worldToScreen(midX, y2, camX, camY);

        const southFacesCamera = (sw.y + se.y) / 2 >= (nw.y + ne.y) / 2;
        if (!southFacesCamera) {
          ctx.fillStyle = pal.wallR;
          ctx.beginPath();
          ctx.moveTo(nw.x, nw.y - wallH);
          ctx.lineTo(ne.x, ne.y - wallH);
          ctx.lineTo(rNorth.x, rNorth.y - ridgeH);
          ctx.closePath();
          ctx.fill();
        }

        ctx.fillStyle = pal.roofL;
        ctx.beginPath();
        ctx.moveTo(nw.x, nw.y - wallH);
        ctx.lineTo(rNorth.x, rNorth.y - ridgeH);
        ctx.lineTo(rSouth.x, rSouth.y - ridgeH);
        ctx.lineTo(sw.x, sw.y - wallH);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = pal.roofR;
        ctx.beginPath();
        ctx.moveTo(rNorth.x, rNorth.y - ridgeH);
        ctx.lineTo(ne.x, ne.y - wallH);
        ctx.lineTo(se.x, se.y - wallH);
        ctx.lineTo(rSouth.x, rSouth.y - ridgeH);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        if (southFacesCamera) {
          ctx.fillStyle = pal.wallL;
          ctx.beginPath();
          ctx.moveTo(sw.x, sw.y - wallH);
          ctx.lineTo(se.x, se.y - wallH);
          ctx.lineTo(rSouth.x, rSouth.y - ridgeH);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }
}
