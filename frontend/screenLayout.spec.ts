import { test, expect } from "@playwright/test";
import { screenLayout } from "./src/screenLayout";

const wide = 16 / 9,
  portrait = 9 / 16;
test("uno schermo orizzontale e uno verticale sfruttano lo spazio in larghezza", () => {
  const {
    tiles: [a, b],
    bottom,
  } = screenLayout([wide, portrait], 1150, 596);
  expect(bottom).toBe(true);
  expect(a.width / a.height).toBeCloseTo(wide, 1);
  expect(b.width / b.height).toBeCloseTo(portrait, 1);
  expect(a.height).toBe(b.height);
});
test("da uno a quattro schermi restano separati e dentro l'area video", () => {
  for (const [w, h] of [
    [360, 580],
    [750, 286],
    [1024, 720],
    [1920, 920],
  ]) {
    for (let n = 1; n <= 4; n++) {
      for (let mask = 0; mask < 2 ** n; mask++) {
        const ratios = Array.from({ length: n }, (_, i) =>
          mask & (1 << i) ? wide : portrait,
        );
        const { tiles, bottom, strip } = screenLayout(ratios, w, h);
        expect(tiles).toHaveLength(n);
        tiles.forEach((a, i) => {
          expect(Math.min(a.width, a.height)).toBeGreaterThan(0);
          expect(Math.min(a.x, a.y)).toBeGreaterThanOrEqual(0);
          expect(a.x + a.width).toBeLessThanOrEqual(
            w - (bottom ? 0 : strip + 8) + 0.01,
          );
          expect(a.y + a.height).toBeLessThanOrEqual(
            h - (bottom ? strip + 8 : 0) + 0.01,
          );
          for (const b of tiles.slice(i + 1)) {
            expect(
              a.x + a.width <= b.x ||
                b.x + b.width <= a.x ||
                a.y + a.height <= b.y ||
                b.y + b.height <= a.y,
            ).toBe(true);
          }
        });
      }
    }
  }
});
