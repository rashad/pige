import { Color } from "@raycast/api";
import type { ColorKey } from "../../../../src/config/schema.js";

const MAP: Record<ColorKey, Color> = {
  blue: Color.Blue,
  green: Color.Green,
  amber: Color.Orange,
  pink: Color.Magenta,
  cyan: Color.Blue,
  purple: Color.Purple,
};

export function paletteToRaycast(key: ColorKey): Color {
  return MAP[key];
}
