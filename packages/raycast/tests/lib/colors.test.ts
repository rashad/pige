import { Color } from "@raycast/api";
import { describe, expect, it } from "vitest";
import type { ColorKey } from "../../../../src/config/schema.js";
import { paletteToRaycast } from "../../src/lib/colors.js";

describe("paletteToRaycast", () => {
  const cases: Array<[ColorKey, Color]> = [
    ["blue", Color.Blue],
    ["green", Color.Green],
    ["amber", Color.Orange],
    ["pink", Color.Magenta],
    ["cyan", Color.Blue],
    ["purple", Color.Purple],
  ];
  for (const [key, expected] of cases) {
    it(`maps ${key} → ${String(expected)}`, () => {
      expect(paletteToRaycast(key)).toBe(expected);
    });
  }
});
