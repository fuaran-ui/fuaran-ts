// @fuaran-ui/charts — where a treemap's tiles and a flow diagram's nodes and ribbons
// stand (Phase 3130, D95), and what the rings of a map's region hold (Phase 3131, D96): the
// twin of the reference host's `ChartGeometry`.
//
// Every host draws these to the byte, so nothing here but adds, subtracts, multiplies and
// divides, in the order it is written, and every sort is stable: what is equal keeps the
// order it came in. Nothing is rounded here; the lowering rounds once, as it draws.

// ─── Tiles ───────────────────────────────────────────────────────────────────

/** A rectangle by its edges, so that two that touch share one number. */
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export const widthOf = (box: Box): number => box.x1 - box.x0;
export const heightOf = (box: Box): number => box.y1 - box.y0;

/** Values added up in the order they come. */
export const sumOf = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0.0);

/** The worst of a strip's shapes: the greater of the long side over the short, over its
 * tiles, given the strip's areas' sum, least and greatest, and its length. */
const worst = (length: number, sum: number, least: number, greatest: number): number => {
  const side = length * length;
  return Math.max((side * greatest) / (sum * sum), (sum * sum) / (side * least));
};

/**
 * Tiles filling a box, each with its share of the area. `values` are above zero; the
 * answer is in their order. The largest is laid first, in strips along the box's shorter
 * side, and a strip takes the next tile while its worst shape is no worse for it. The
 * last strip takes what is left of the box and the last tile what is left of its strip,
 * so the tiles leave no gap and never overlap.
 */
export const tilesIn = (box: Box, values: readonly number[]): readonly Box[] => {
  const count = values.length;
  const placed: Box[] = values.map(() => box);
  const order = values.map((_, i) => i).sort((a, b) => values[b]! - values[a]!);
  const total = sumOf(values);
  const area = Math.max(0.0, widthOf(box)) * Math.max(0.0, heightOf(box));
  const areas = order.map((i) => (values[i]! / total) * area);
  let left = box;
  for (let first = 0; first < count; ) {
    const across = widthOf(left) >= heightOf(left);
    const length = across ? heightOf(left) : widthOf(left);
    let last = first;
    let sum = areas[first]!;
    while (length > 0.0 && last + 1 < count) {
      const next = areas[last + 1]!;
      const now = worst(length, sum, areas[last]!, areas[first]!);
      if (!(next > 0.0 && worst(length, sum + next, next, areas[first]!) <= now)) break;
      last++;
      sum += next;
    }
    const thickness =
      last === count - 1
        ? across
          ? widthOf(left)
          : heightOf(left)
        : length > 0.0
          ? sum / length
          : 0.0;
    let at = across ? left.y0 : left.x0;
    const ends = across ? left.y1 : left.x1;
    for (let k = first; k <= last; k++) {
      const till =
        k === last ? ends : sum > 0.0 ? Math.min(ends, at + (areas[k]! / sum) * length) : at;
      placed[order[k]!] = across
        ? { x0: left.x0, x1: left.x0 + thickness, y0: at, y1: till }
        : { x0: at, x1: till, y0: left.y0, y1: left.y0 + thickness };
      at = till;
    }
    left = across ? { ...left, x0: left.x0 + thickness } : { ...left, y0: left.y0 + thickness };
    first = last + 1;
  }
  return placed;
};

// ─── Flows ───────────────────────────────────────────────────────────────────

/** A flow between two nodes, by their places in the list of nodes. */
export interface Link {
  readonly from: number;
  readonly into: number;
  readonly value: number;
}

export interface FlowNode {
  /** Its column, from 0 at the left. */
  readonly column: number;
  /** The greater of what enters and what leaves: what it is drawn at. */
  readonly size: number;
  readonly in: number;
  readonly out: number;
  readonly y0: number;
  readonly y1: number;
}

/** Where a ribbon's upper edge leaves one node and enters the other, and how thick it is. */
export interface FlowRibbon {
  readonly fromY: number;
  readonly intoY: number;
  readonly thickness: number;
}

export interface FlowLayout {
  readonly columns: number;
  readonly nodes: readonly FlowNode[];
  readonly ribbons: readonly FlowRibbon[];
}

/** How many times the columns are gone over, left to right and back, to bring what is
 * joined level. */
const FLOW_PASSES = 6;

/** The most of a column's height its gaps may take. */
const FLOW_GAP_SHARE = 0.4;

/** Each node's column: one after the furthest that flows into it, and the last where
 * nothing leaves it. */
const columnsOf = (
  entering: readonly (readonly number[])[],
  leaving: readonly (readonly number[])[],
  links: readonly Link[],
): readonly number[] => {
  const column = entering.map(() => 0);
  const waits = entering.map((held) => held.length);
  const ready = waits.flatMap((count, node) => (count === 0 ? [node] : []));
  // The list grows as it is gone along.
  for (const node of ready)
    for (const k of leaving[node]!) {
      const next = links[k]!.into;
      column[next] = Math.max(column[next]!, column[node]! + 1);
      waits[next]!--;
      if (waits[next] === 0) ready.push(next);
    }
  const last = Math.max(...column);
  return column.map((c, node) => (leaving[node]!.length === 0 ? last : c));
};

/**
 * Nodes in columns and ribbons between them, in a height from `top` to `bottom`. The
 * links hold no circle and no value at or below zero, and every node is an end of one.
 *
 * Thickness is one scale throughout: the largest at which every column fits with its
 * gaps. The columns start in the order the nodes came, and each pass brings every node
 * level with the middle of what it is joined to on one side, the thicker counting for
 * more, and then moves apart what overlaps.
 */
export const flowIn = (
  top: number,
  bottom: number,
  gap: number,
  nodeCount: number,
  links: readonly Link[],
): FlowLayout => {
  if (nodeCount === 0) return { columns: 0, nodes: [], ribbons: [] };
  const entering: number[][] = Array.from({ length: nodeCount }, () => []);
  const leaving: number[][] = Array.from({ length: nodeCount }, () => []);
  links.forEach((link, k) => {
    leaving[link.from]!.push(k);
    entering[link.into]!.push(k);
  });
  const totals = (held: readonly (readonly number[])[]): number[] =>
    held.map((ks) => sumOf(ks.map((k) => links[k]!.value)));
  const ins = totals(entering);
  const outs = totals(leaving);
  const sizes = ins.map((v, node) => Math.max(v, outs[node]!));

  const column = columnsOf(entering, leaving, links);
  const columns = Math.max(...column) + 1;
  const held: number[][] = Array.from({ length: columns }, () => []);
  column.forEach((c, node) => held[c]!.push(node));

  // ── One scale ──
  const height = bottom - top;
  const gapIn = (count: number): number =>
    count > 1 ? Math.min(gap, (height * FLOW_GAP_SHARE) / (count - 1)) : 0.0;
  const scale = Math.min(
    ...held.map(
      (nodes) =>
        (height - gapIn(nodes.length) * (nodes.length - 1)) /
        sumOf(nodes.map((node) => sizes[node]!)),
    ),
  );
  const y0 = sizes.map(() => top);
  const tall = sizes.map((size) => size * scale);
  const middle = (node: number): number => y0[node]! + tall[node]! / 2.0;

  /** Set a column's nodes in the order given, none over another and none outside: down
   * from the top, then up from the bottom. */
  const settle = (nodes: readonly number[]): void => {
    const apart = gapIn(nodes.length);
    let least = top;
    for (const node of nodes) {
      y0[node] = Math.max(least, y0[node]!);
      least = y0[node]! + tall[node]! + apart;
    }
    let most = bottom;
    for (const node of [...nodes].reverse()) {
      y0[node] = Math.min(most, y0[node]! + tall[node]!) - tall[node]!;
      most = y0[node]! - apart;
    }
  };
  held.forEach(settle);

  /** Bring a column level with what it is joined to on one side. */
  const level = (
    c: number,
    joined: readonly (readonly number[])[],
    other: (link: Link) => number,
  ): void => {
    for (const node of held[c]!) {
      if (joined[node]!.length === 0) continue;
      let sum = 0.0;
      let weight = 0.0;
      for (const k of joined[node]!) {
        const link = links[k]!;
        sum += link.value * middle(other(link));
        weight += link.value;
      }
      y0[node] = sum / weight - tall[node]! / 2.0;
    }
    held[c]!.sort((a, b) => middle(a) - middle(b));
    settle(held[c]!);
  };
  const from = (link: Link): number => link.from;
  const into = (link: Link): number => link.into;
  for (let pass = 0; pass < FLOW_PASSES; pass++) {
    for (let c = 1; c < columns; c++) level(c, entering, from);
    for (let c = columns - 2; c >= 0; c--) level(c, leaving, into);
  }

  // ── Ribbons: at each end in the order of what they lead to ──
  const stacked = (
    edge: readonly (readonly number[])[],
    other: (link: Link) => number,
  ): readonly number[] => {
    const at = links.map(() => 0.0);
    edge.forEach((ks, node) => {
      let y = y0[node]!;
      const inOrder = [...ks].sort((a, b) => middle(other(links[a]!)) - middle(other(links[b]!)));
      for (const k of inOrder) {
        at[k] = y;
        y += links[k]!.value * scale;
      }
    });
    return at;
  };
  const fromY = stacked(leaving, into);
  const intoY = stacked(entering, from);
  return {
    columns,
    nodes: column.map((c, node) => ({
      column: c,
      size: sizes[node]!,
      in: ins[node]!,
      out: outs[node]!,
      y0: y0[node]!,
      y1: y0[node]! + tall[node]!,
    })),
    ribbons: links.map((link, k) => ({
      fromY: fromY[k]!,
      intoY: intoY[k]!,
      thickness: link.value * scale,
    })),
  };
};

// ─── Ribbons under a pointer ─────────────────────────────────────────────────

/** The height of a ribbon's upper edge at `x`: the curve every ribbon is drawn along, from
 * one level to the other with its two control points half way between. `x` is met by
 * halving, which is as near as a pointer can tell. */
export const ribbonAt = (x0: number, y0: number, x1: number, y1: number, x: number): number => {
  let lo = 0.0;
  let hi = 1.0;
  for (let i = 0; i < 20; i++) {
    const t = (lo + hi) / 2.0;
    const u = 1.0 - t;
    // Both control points stand at the middle: x's own cubic in t.
    const at = 1.5 * t * u + t * t * t;
    if (x0 + (x1 - x0) * at < x) lo = t;
    else hi = t;
  }
  const t = (lo + hi) / 2.0;
  const u = 1.0 - t;
  return y0 + (y1 - y0) * (3.0 * u * t * t + t * t * t);
};

// ─── Rings (Phase 3131, D96) ─────────────────────────────────────────────────

/** A ring's points in turn, as `x, y, x, y`; it is joined back to its first. */
export type Ring = readonly number[];

/** The least box round some rings. */
export const ringBox = (rings: readonly Ring[]): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings)
    for (let i = 0; i + 1 < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]!);
      x1 = Math.max(x1, ring[i]!);
      y0 = Math.min(y0, ring[i + 1]!);
      y1 = Math.max(y1, ring[i + 1]!);
    }
  return { x0, y0, x1, y1 };
};

/** Every edge of some rings, from each point back to the one before it. */
const eachEdge = (
  rings: readonly Ring[],
  visit: (xi: number, yi: number, xj: number, yj: number) => void,
): void => {
  for (const ring of rings)
    for (let i = 0, j = ring.length - 2; i + 1 < ring.length; j = i, i += 2)
      visit(ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!);
};

/** Whether a point is inside some rings: in an odd number of them, so that a ring within a
 * ring is a hole. */
export const insideRings = (rings: readonly Ring[], x: number, y: number): boolean => {
  let inside = false;
  eachEdge(rings, (xi, yi, xj, yj) => {
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  });
  return inside;
};

/** How far a point is from the nearest edge of some rings. */
export const ringDistance = (rings: readonly Ring[], x: number, y: number): number => {
  let nearest = Infinity;
  eachEdge(rings, (xi, yi, xj, yj) => {
    const [dx, dy] = [xj - xi, yj - yi];
    const length = dx * dx + dy * dy;
    const t =
      length > 0.0 ? Math.max(0.0, Math.min(1.0, ((x - xi) * dx + (y - yi) * dy) / length)) : 0.0;
    const [ax, ay] = [xi + t * dx - x, yi + t * dy - y];
    nearest = Math.min(nearest, ax * ax + ay * ay);
  });
  return Math.sqrt(nearest);
};

/**
 * Rings turned so that a surface that fills by the way a path winds, as every one here
 * does, fills what {@link insideRings} calls inside: a ring within an odd number of the
 * others runs against those that are not. No two rings cross, so one point of a ring says
 * which of the others hold it; three are asked and two believed, for one may stand on an
 * edge that both share.
 */
export const wound = (rings: readonly Ring[]): readonly Ring[] => {
  if (rings.length < 2) return rings;
  const boxes = rings.map((ring) => ringBox([ring]));
  const holds = (outer: number, inner: number): boolean => {
    const [a, b] = [boxes[outer]!, boxes[inner]!];
    if (a.x0 > b.x0 || a.y0 > b.y0 || a.x1 < b.x1 || a.y1 < b.y1) return false;
    const ring = rings[inner]!;
    const count = ring.length / 2;
    const asked = [0, Math.floor(count / 3), Math.floor((2 * count) / 3)];
    return (
      asked.filter((i) => insideRings([rings[outer]!], ring[2 * i]!, ring[2 * i + 1]!)).length >= 2
    );
  };
  return rings.map((ring, i) => {
    const depth = rings.filter((_, other) => other !== i && holds(other, i)).length;
    let area = 0.0;
    eachEdge([ring], (xi, yi, xj, yj) => {
      area += xj * yi - xi * yj;
    });
    if (area > 0.0 === (depth % 2 === 0)) return ring;
    const last = ring.length / 2 - 1;
    return ring.map((_, k) => ring[2 * (last - Math.floor(k / 2)) + (k % 2)]!);
  });
};

/** A line by its two ends: `x0, y0, x1, y1`. */
export type Line = readonly [number, number, number, number];

/** Lines at 45 degrees across what is inside some rings, `step` apart along either axis and
 * in the same places whatever the rings, less what falls in `gap`. A line shorter than
 * `step / 6` is left out. */
export const hatch = (step: number, gap: Box | undefined, rings: readonly Ring[]): Line[] => {
  const box = ringBox(rings);
  const first = Math.floor((box.x0 + box.y0) / step);
  const last = Math.ceil((box.x1 + box.y1) / step);
  // Where each line crosses an edge, as `x - y`: along the line itself `x + y` holds.
  const crossings: number[][] = [];
  for (let k = first; k <= last; k++) crossings.push([]);
  eachEdge(rings, (xi, yi, xj, yj) => {
    const [a, b] = [xi + yi, xj + yj];
    const [low, high] = [Math.min(a, b), Math.max(a, b)];
    for (let line = Math.ceil(low / step); line * step < high; line++) {
      const t = (line * step - a) / (b - a);
      crossings[line - first]!.push(xi - yi + t * (xj - yj - (xi - yi)));
    }
  });
  return crossings.flatMap((at, k) => {
    const sum = (first + k) * step;
    at.sort((a, b) => a - b);
    const lines: Line[] = [];
    const stretch = (from: number, till: number): void => {
      if (till - from >= step / 3.0)
        lines.push([
          (sum + from) / 2.0,
          (sum - from) / 2.0,
          (sum + till) / 2.0,
          (sum - till) / 2.0,
        ]);
    };
    for (let pair = 0; pair + 1 < at.length; pair += 2) {
      const [from, till] = [at[pair]!, at[pair + 1]!];
      if (gap === undefined) {
        stretch(from, till);
        continue;
      }
      const out = Math.max(2.0 * gap.x0 - sum, sum - 2.0 * gap.y1);
      const back = Math.min(2.0 * gap.x1 - sum, sum - 2.0 * gap.y0);
      if (out < back) {
        stretch(from, Math.min(till, out));
        stretch(Math.max(from, back), till);
      } else stretch(from, till);
    }
    return lines;
  });
};
