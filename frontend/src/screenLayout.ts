type Box = { x: number; y: number; width: number; height: number };
type Group = { aspect: number; count: number } & (
  { index: number } | { across: boolean; first: Group; second: Group }
);

// With at most four screens we can try every horizontal/vertical partition.
// Keep the first screen in the first group to skip mirror images.
function groups(aspects: number[], ids: number[]): Group[] {
  const count = ids.length;
  if (count === 1) return [{ index: ids[0], aspect: aspects[ids[0]], count }];
  const layouts: Group[] = [];
  for (let mask = 1; mask < (1 << count) - 1; mask += 2) {
    const left = groups(
      aspects,
      ids.filter((_, i) => mask & (1 << i)),
    );
    const right = groups(
      aspects,
      ids.filter((_, i) => !(mask & (1 << i))),
    );
    for (const first of left)
      for (const second of right) {
        const a = first.aspect,
          b = second.aspect;
        layouts.push(
          { first, second, count, across: true, aspect: a + b },
          { first, second, count, across: false, aspect: 1 / (1 / a + 1 / b) },
        );
      }
  }
  return layouts;
}

function place(group: Group, box: Box, gap: number, tiles: Box[]): number {
  const { x, y, width, height } = box;
  if ("index" in group) {
    tiles[group.index] = box;
    const visibleWidth = Math.min(width, height * group.aspect);
    // Geometric mean of visible areas rewards readable sizes for every screen.
    return Math.log(visibleWidth ** 2 / group.aspect);
  }
  const { across, first, second } = group;
  const span = (across ? width : height) - gap;
  const ideal = (child: Group) =>
    across ? height * child.aspect : width / child.aspect;
  const a = ideal(first),
    b = ideal(second);
  // Divide by screen count unless one group can already fit in less space.
  const split =
    a + b <= span
      ? (span * a) / (a + b)
      : Math.max(span - b, Math.min(a, (span * first.count) / group.count));
  const other = span - split;
  return (
    place(
      first,
      across ? { ...box, width: split } : { ...box, height: split },
      gap,
      tiles,
    ) +
    place(
      second,
      across
        ? { ...box, x: x + split + gap, width: other }
        : { ...box, y: y + split + gap, height: other },
      gap,
      tiles,
    )
  );
}

function fit(layouts: Group[], width: number, height: number) {
  const gap = Math.min(8, width / 20, height / 20);
  let best = -Infinity;
  let result: Box[] = [];
  for (const group of layouts) {
    const tiles: Box[] = [];
    const score = place(group, { x: 0, y: 0, width, height }, gap, tiles);
    if (score > best + 0.0001) {
      result = tiles;
      best = score;
    }
  }
  return { tiles: result, score: best };
}

export function screenLayout(aspects: number[], width: number, height: number) {
  if (!aspects.length || width <= 0 || height <= 0)
    return { tiles: [], bottom: false, strip: 0 };
  const layouts = groups(
    aspects,
    aspects.map((_, i) => i),
  );
  const sideWidth = Math.min(
    width * 0.24,
    Math.max(150, Math.min(width * 0.18, 278)),
  );
  const bottomHeight = Math.min(
    height * 0.24,
    Math.max(90, Math.min(height * 0.18, 158)),
  );
  const gap = 8;
  const side = fit(layouts, Math.max(1, width - sideWidth - gap), height);
  const below = fit(layouts, width, Math.max(1, height - bottomHeight - gap));
  // On narrow phones a side column leaves too little room to read a slide.
  const bottom =
    height >= 330 && (width < 580 || below.score > side.score + 0.02);
  return {
    tiles: bottom ? below.tiles : side.tiles,
    bottom,
    strip: bottom ? bottomHeight : sideWidth,
  };
}
