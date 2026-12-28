/**
 * Layout geometry for the 203-region dot field.
 *
 * Pure maths, no React and no DOM: positions are computed once in a unit space
 * where **one square unit holds one region**, which is what makes the two-circle
 * arrangement honest. Circle area is proportional to region count, the centre
 * distance is solved numerically so the drawn lens area equals the real
 * intersection, and dot density is therefore identical inside every zone.
 *
 * Everything is seeded, so the server and the client lay out the same field.
 */

export interface Point {
  x: number;
  y: number;
}

export interface FieldGeometry {
  /** Unit-space bounds of the two-circle arrangement. */
  w: number;
  h: number;
  /** Unit-space bounds of the drawn viewport: wide enough to hold every
   *  layout, including stage 5's outward drift, so the scale never changes
   *  mid-sequence. Positions are already expressed in this frame. */
  viewW: number;
  viewH: number;
  /** Circle A: regions with a usable prevalence survey. */
  a: { cx: number; cy: number; r: number };
  /** Circle B: regions with genomic sampling. */
  b: { cx: number; cy: number; r: number };
  /** Where the dots start: an even, jittered scatter across the whole field. */
  scatter: Point[];
  /** Where the dots settle: packed into their Euler zone. */
  venn: Point[];
  /** Stage 5: the regions neither stream reaches, pushed further out. */
  outward: Point[];
  /** Per-dot category, in the same index order as the position arrays. */
  survey: boolean[];
  genomic: boolean[];
}

export interface FieldCounts {
  surveyOnly: number;
  both: number;
  genomicOnly: number;
  neither: number;
}

/** Deterministic uniform generator. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

/** Area of the lens where two circles overlap. */
export function lensArea(d: number, rA: number, rB: number): number {
  if (d >= rA + rB) return 0;
  if (d <= Math.abs(rA - rB)) return Math.PI * Math.min(rA, rB) ** 2;
  const a = rA * rA * Math.acos((d * d + rA * rA - rB * rB) / (2 * d * rA));
  const b = rB * rB * Math.acos((d * d + rB * rB - rA * rA) / (2 * d * rB));
  const c =
    0.5 *
    Math.sqrt((-d + rA + rB) * (d + rA - rB) * (d - rA + rB) * (d + rA + rB));
  return a + b - c;
}

/** The centre distance whose lens area is exactly `target`. */
export function solveDistance(
  target: number,
  rA: number,
  rB: number,
): number {
  let lo = Math.abs(rA - rB);
  let hi = rA + rB;
  for (let i = 0; i < 64; i += 1) {
    const mid = (lo + hi) / 2;
    if (lensArea(mid, rA, rB) > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Pack `count` points inside a region defined by a predicate.
 *
 * A hexagonal lattice, filtered by the predicate, then thinned to the nearest
 * `count` to the zone's centroid. A lattice rather than rejection sampling
 * because an evenly packed zone reads as a measured quantity; a random blob
 * does not.
 */
function packZone(
  count: number,
  inside: (p: Point) => boolean,
  bounds: { x0: number; x1: number; y0: number; y1: number },
  seed: number,
): Point[] {
  if (count === 0) return [];
  const jitter = rng(seed);

  let spacing = 1.1;
  let kept: Point[] = [];
  for (let attempt = 0; attempt < 24 && kept.length < count; attempt += 1) {
    kept = [];
    const rowH = spacing * 0.866;
    for (let row = 0; (bounds.y0 + row * rowH) <= bounds.y1; row += 1) {
      const y = bounds.y0 + row * rowH;
      const offset = row % 2 === 0 ? 0 : spacing / 2;
      for (let x = bounds.x0 + offset; x <= bounds.x1; x += spacing) {
        const p = { x, y };
        if (inside(p)) kept.push(p);
      }
    }
    if (kept.length < count) spacing *= 0.9;
  }

  // Thin to the requested count, keeping the points closest to the centroid so
  // the zone fills from the middle out.
  const cx = kept.reduce((s, p) => s + p.x, 0) / Math.max(1, kept.length);
  const cy = kept.reduce((s, p) => s + p.y, 0) / Math.max(1, kept.length);
  kept.sort(
    (p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy),
  );

  return kept.slice(0, count).map((p) => ({
    // A whisper of jitter so the lattice reads as a packed crowd rather than
    // graph paper, but not enough to break the density claim.
    x: p.x + (jitter() - 0.5) * 0.16,
    y: p.y + (jitter() - 0.5) * 0.16,
  }));
}

/**
 * Build the whole field.
 *
 * Index order is: survey-only, both, genomic-only, neither. The dot at a given
 * index is the same dot in every layout — that continuity is the point.
 */
export function buildField(counts: FieldCounts): FieldGeometry {
  const { surveyOnly, both, genomicOnly, neither } = counts;
  const surveyed = surveyOnly + both;
  const sequenced = genomicOnly + both;
  const total = surveyOnly + both + genomicOnly + neither;

  const rA = Math.sqrt(surveyed / Math.PI);
  const rB = Math.sqrt(sequenced / Math.PI);
  const d = solveDistance(both, rA, rB);

  const R = Math.max(rA, rB);
  const w = d + rA + rB + R * 2;
  const h = R * 2 + R * 0.9;
  const cy = h / 2;
  const a = { cx: R + rA, cy, r: rA };
  const b = { cx: R + rA + d, cy, r: rB };

  // Inclusion shrinks the radius, exclusion grows it, by the same margin. The
  // bands must not disagree, or a dot packed as "survey only" could land
  // inside the drawn genomic circle and the figure would contradict its own
  // caption.
  const M = 0.34;
  const inA = (p: Point) => Math.hypot(p.x - a.cx, p.y - a.cy) <= a.r - M;
  const inB = (p: Point) => Math.hypot(p.x - b.cx, p.y - b.cy) <= b.r - M;
  const outA = (p: Point) => Math.hypot(p.x - a.cx, p.y - a.cy) >= a.r + M;
  const outB = (p: Point) => Math.hypot(p.x - b.cx, p.y - b.cy) >= b.r + M;

  const boxA = {
    x0: a.cx - a.r,
    x1: a.cx + a.r,
    y0: a.cy - a.r,
    y1: a.cy + a.r,
  };
  const boxB = {
    x0: b.cx - b.r,
    x1: b.cx + b.r,
    y0: b.cy - b.r,
    y1: b.cy + b.r,
  };
  const boxAll = { x0: 0.4, x1: w - 0.4, y0: 0.4, y1: h - 0.4 };

  const venn: Point[] = [
    ...packZone(surveyOnly, (p) => inA(p) && outB(p), boxA, 11),
    ...packZone(both, (p) => inA(p) && inB(p), boxA, 23),
    ...packZone(genomicOnly, (p) => inB(p) && outA(p), boxB, 37),
    ...packZone(neither, (p) => outA(p) && outB(p), boxAll, 53),
  ];

  // Stage 5: the unmeasured regions drift outward, away from the field's
  // centre, and darken. They do not vanish — an unmeasured region is still a
  // region, and it is not low risk.
  const fx = w / 2;
  const fy = h / 2;
  const outward = venn.map((p, i) => {
    if (i < surveyOnly + both + genomicOnly) return p;
    const dx = p.x - fx;
    const dy = p.y - fy;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const push = 2.6;
    return { x: p.x + (dx / len) * push, y: p.y + (dy / len) * push };
  });

  // Opening layout: a jittered grid, even enough to read as "all of them" and
  // loose enough not to look like a table.
  const cols = Math.ceil(Math.sqrt(total * (w / h)));
  const rows = Math.ceil(total / cols);
  const cellW = w / cols;
  const cellH = (h - 0.6) / rows;
  const jitter = rng(91);
  const scatter: Point[] = [];
  const cells: Point[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      cells.push({
        x: (c + 0.5) * cellW + (jitter() - 0.5) * cellW * 0.6,
        y: 0.3 + (r + 0.5) * cellH + (jitter() - 0.5) * cellH * 0.6,
      });
    }
  }
  // Assign cells to dots through a seeded shuffle. Without it the categories
  // would land in reading order and stage 2 would light up a tidy block at the
  // top of the grid instead of regions scattered all through the field.
  const order = cells.map((_, i) => i);
  const shuffle = rng(1777);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(shuffle() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let i = 0; i < total; i += 1) scatter.push(cells[order[i]]);

  const survey: boolean[] = [];
  const genomic: boolean[] = [];
  for (let i = 0; i < total; i += 1) {
    survey.push(i < surveyOnly + both);
    genomic.push(i >= surveyOnly && i < surveyOnly + both + genomicOnly);
  }

  // The drawn viewport holds every layout at one fixed scale.
  const all = [...scatter, ...venn, ...outward];
  const padX = Math.max(
    0.6,
    Math.max(-Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x)) - w) + 0.6,
  );
  const padY = Math.max(
    0.6,
    Math.max(-Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y)) - h) + 0.6,
  );
  const shift = (p: Point): Point => ({ x: p.x + padX, y: p.y + padY });

  return {
    w,
    h,
    viewW: w + padX * 2,
    viewH: h + padY * 2,
    a: { ...a, cx: a.cx + padX, cy: a.cy + padY },
    b: { ...b, cx: b.cx + padX, cy: b.cy + padY },
    scatter: scatter.map(shift),
    venn: venn.map(shift),
    outward: outward.map(shift),
    survey,
    genomic,
  };
}
