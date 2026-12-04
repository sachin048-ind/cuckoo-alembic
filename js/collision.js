// collision.js — circle-vs-rect and circle-vs-circle tests and resolution.
//
// Moving things (the rig, later the cuckoo weights) are circles. The arena is
// rectangles (obstacles), circles (alembic apparatus) and the floor bounds.
//
// Tests return a contact { nx, ny, depth }: the normal points AWAY from the
// thing hit, along the direction of MINIMUM penetration (closest point on a
// rect; the nearest side if the centre is inside it), and depth is how far
// to push out. Resolution then:
//   - pushes the circle out by depth along the normal
//   - kills the velocity into the surface and bounces back `bounce` of it
//     (0.3 by default: a small bounce), optionally scraping some of the
//     along-surface velocity
//   - reports the impact speed (velocity into the surface) to the caller,
//     e.g. so hard crashes can jostle the flask

export const DEFAULT_BOUNCE = 0.3;

/**
 * Applies a contact to a body { x, y, vx, vy }: push out, then reflect the
 * into-surface velocity by `bounce` and keep (1 − scrape) of the rest.
 * Returns the impact speed (≥ 0), or 0 if it was moving away already.
 */
export function applyContact(body, c, bounce = DEFAULT_BOUNCE, scrape = 0) {
  body.x += c.nx * c.depth;
  body.y += c.ny * c.depth;
  const vn = body.vx * c.nx + body.vy * c.ny;          // < 0: moving into the surface
  if (vn >= 0) return 0;
  const tx = body.vx - vn * c.nx, ty = body.vy - vn * c.ny;
  body.vx = tx * (1 - scrape) - vn * bounce * c.nx;
  body.vy = ty * (1 - scrape) - vn * bounce * c.ny;
  return -vn;
}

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
export function resolveArenaCollisions(body, r, arena, { bounce = DEFAULT_BOUNCE, scrape = 0.1 } = {}) {
  const hits = [];
  for (let pass = 0; pass < 2; pass++) {
    const contacts = [
      ...circleBoundsContacts(body.x, body.y, r, arena.bounds),
      ...arena.obstacles.map((o) => circleRectContact(body.x, body.y, r, o)),
      ...arena.nodes.map((n) => circleCircleContact(body.x, body.y, r, n.x, n.y, n.radius)),
    ].filter(Boolean);
    if (!contacts.length) break;
    for (const c of contacts) {
      const impact = applyContact(body, c, bounce, scrape);
      if (impact > 0) hits.push({ ...c, impact, x: body.x - c.nx * r, y: body.y - c.ny * r });
    }
  }
  return hits;
}

/**
 * Two moving circles (e.g. the rig and a cuckoo weight). Each body is
 * { x, y, vx, vy, mass? }; they are pushed apart in proportion to their
 * masses and their closing velocity is killed with a small bounce.
 * Returns the impact speed, or 0 if they don't touch.
 */
export function resolveCircleCircle(a, ra, b, rb, bounce = DEFAULT_BOUNCE) {
  const c = circleCircleContact(a.x, a.y, ra, b.x, b.y, rb);
  if (!c) return 0;
  const ma = a.mass ?? 1, mb = b.mass ?? 1, total = ma + mb;
  a.x += c.nx * c.depth * (mb / total);
  a.y += c.ny * c.depth * (mb / total);
  b.x -= c.nx * c.depth * (ma / total);
  b.y -= c.ny * c.depth * (ma / total);
  const rel = (a.vx - b.vx) * c.nx + (a.vy - b.vy) * c.ny;   // < 0: closing
  if (rel >= 0) return 0;
  const j = -(1 + bounce) * rel / (1 / ma + 1 / mb);
  a.vx += (j / ma) * c.nx; a.vy += (j / ma) * c.ny;
  b.vx -= (j / mb) * c.nx; b.vy -= (j / mb) * c.ny;
  return -rel;
}
