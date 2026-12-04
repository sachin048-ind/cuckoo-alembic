// collision.js — circle-based collision against the arena.
//
// Moving things (the rig, later the cuckoo weights) are circles. The arena is
// rectangles (obstacles), circles (alembic apparatus) and the floor bounds.
// Each resolver pushes the circle out along the contact normal and returns
// that normal, so the caller can bounce / scrape its velocity.

/** Closest-point test: circle (cx, cy, r) vs axis-aligned rect. */
export function circleRectContact(cx, cy, r, rect) {
  const px = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const py = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  let dx = cx - px, dy = cy - py;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return null;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    return { nx: dx / d, ny: dy / d, depth: r - d };
  }
  // Centre inside the rect: push out through the nearest side.
  const left = cx - rect.x, right = rect.x + rect.w - cx, top = cy - rect.y, bottom = rect.y + rect.h - cy;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { nx: -1, ny: 0, depth: left + r };
  if (m === right) return { nx: 1, ny: 0, depth: right + r };
  if (m === top) return { nx: 0, ny: -1, depth: top + r };
  return { nx: 0, ny: 1, depth: bottom + r };
}

/** Circle vs circle. Normal points from the other circle towards (cx, cy). */
export function circleCircleContact(cx, cy, r, ox, oy, or) {
  const dx = cx - ox, dy = cy - oy;
  const d = Math.hypot(dx, dy), min = r + or;
  if (d >= min) return null;
  if (d < 1e-6) return { nx: 0, ny: -1, depth: min };
  return { nx: dx / d, ny: dy / d, depth: min - d };
}

/** Circle inside a bounding rect (the floor): contacts with each edge it crosses. */
export function circleBoundsContacts(cx, cy, r, b) {
  const out = [];
  if (cx - r < b.x) out.push({ nx: 1, ny: 0, depth: b.x - (cx - r) });
  if (cx + r > b.x + b.w) out.push({ nx: -1, ny: 0, depth: cx + r - (b.x + b.w) });
  if (cy - r < b.y) out.push({ nx: 0, ny: 1, depth: b.y - (cy - r) });
  if (cy + r > b.y + b.h) out.push({ nx: 0, ny: -1, depth: cy + r - (b.y + b.h) });
  return out;
}

/** True if the circle overlaps anything solid in the arena. */
export function circleHitsArena(cx, cy, r, arena) {
  if (circleBoundsContacts(cx, cy, r, arena.bounds).length) return true;
  if (arena.obstacles.some((o) => circleRectContact(cx, cy, r, o))) return true;
  return arena.nodes.some((n) => circleCircleContact(cx, cy, r, n.x, n.y, n.radius));
}

/**
 * Pushes a circle body { x, y, vx, vy } out of every solid in the arena.
 * Velocity: the into-surface part is reflected by `bounce` (0 = stop dead,
 * 1 = perfect bounce); the along-surface part loses `scrape`.
 * Two passes settle corners where two solids meet. Returns the contacts.
 */
export function resolveArenaCollisions(body, r, arena, { bounce = 0.3, scrape = 0.1 } = {}) {
  const hits = [];
  for (let pass = 0; pass < 2; pass++) {
    const contacts = [
      ...circleBoundsContacts(body.x, body.y, r, arena.bounds),
      ...arena.obstacles.map((o) => circleRectContact(body.x, body.y, r, o)),
      ...arena.nodes.map((n) => circleCircleContact(body.x, body.y, r, n.x, n.y, n.radius)),
    ].filter(Boolean);
    if (!contacts.length) break;
    for (const c of contacts) {
      body.x += c.nx * c.depth;
      body.y += c.ny * c.depth;
      const vn = body.vx * c.nx + body.vy * c.ny;          // speed into the surface (< 0)
      if (vn < 0) {
        const tx = body.vx - vn * c.nx, ty = body.vy - vn * c.ny;   // along-surface part
        body.vx = tx * (1 - scrape) - vn * bounce * c.nx;
        body.vy = ty * (1 - scrape) - vn * bounce * c.ny;
        hits.push({ ...c, impact: -vn });
      }
    }
  }
  return hits;
}
