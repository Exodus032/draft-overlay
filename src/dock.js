'use strict';

const GAP = 8;

const overlaps = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const inside = (r, area) =>
  r.x >= area.x && r.y >= area.y && r.x + r.width <= area.x + area.width && r.y + r.height <= area.y + area.height;

/**
 * Where the overlay goes for a client window: right of it, else left of it, else
 * over its right edge. `offset` is where the user dragged it, relative to the client.
 */
function place(client, size, areas, offset = null) {
  const fitY = (x, y) => {
    const area = areas.find((a) => x + size.width / 2 >= a.x && x + size.width / 2 < a.x + a.width) ?? areas[0];
    return Math.max(area.y, Math.min(y, area.y + area.height - size.height));
  };
  const at = (x, y) => ({ x: Math.round(x), y: Math.round(fitY(x, y)), ...size });

  if (offset) {
    const dragged = at(client.x + offset.x, client.y + offset.y);
    if (areas.some((a) => inside(dragged, a))) return dragged;
  }
  const beside = [at(client.x + client.width + GAP, client.y), at(client.x - size.width - GAP, client.y)];
  return beside.find((r) => areas.some((a) => inside(r, a)))
    ?? at(client.x + client.width - size.width - GAP, client.y + GAP);
}

module.exports = { place, overlaps };
