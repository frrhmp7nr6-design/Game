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
