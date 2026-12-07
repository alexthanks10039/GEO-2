/**
 * A coarse picture of the ground in plain numbers: one value (0–255) per square cell, painted with polygons and thick
 * lines (planting the trees).
 */

type Flat = readonly [number, number];

export class GroundMask {
  readonly values: Uint8Array;
  private readonly perMetre: number;
  /** Where the outline of the current polygon crosses every row. */
  private readonly crossings: number[][];

  /** `size` cells a side over the square from −extent to extent, m. */
  constructor(private readonly size: number, private readonly extent: number) {
    this.values = new Uint8Array(size * size);
    this.perMetre = size / (2 * extent);
    this.crossings = Array.from({ length: size }, () => []);
  }

  /** The value at a point; 0 outside the square. */
  at(x: number, z: number): number {
    const column = Math.floor((x + this.extent) * this.perMetre);
    const row = Math.floor((z + this.extent) * this.perMetre);
    return column < 0 || row < 0 || column >= this.size || row >= this.size ? 0 : this.values[row * this.size + column];
  }

  /** Every cell whose middle is inside the outline. */
  polygon(outline: readonly Flat[], value: number) {
    const { size, extent, perMetre, crossings } = this;
    let top = size;
    let bottom = 0;
    for (let i = 0; i < outline.length; i += 1) {
      const a = outline[i];
      const b = outline[(i + 1) % outline.length];
      const [upper, lower] = a[1] < b[1] ? [a, b] : [b, a];
      const from = Math.max(0, Math.ceil((upper[1] + extent) * perMetre - 0.5));
      const to = Math.min(size, Math.ceil((lower[1] + extent) * perMetre - 0.5));
      for (let row = from; row < to; row += 1) {
        const share = ((row + 0.5) / perMetre - extent - upper[1]) / (lower[1] - upper[1]);
        crossings[row].push((upper[0] + (lower[0] - upper[0]) * share + extent) * perMetre);
      }
      if (from < to) {
        top = Math.min(top, from);
        bottom = Math.max(bottom, to);
      }
    }
    for (let row = top; row < bottom; row += 1) {
      const line = crossings[row].sort((a, b) => a - b);
      for (let k = 0; k + 1 < line.length; k += 2) {
        const from = Math.max(0, Math.ceil(line[k] - 0.5));
        const to = Math.min(size, Math.ceil(line[k + 1] - 0.5));
        if (from < to) this.values.fill(value, row * size + from, row * size + to);
      }
      line.length = 0;
    }
  }

  /** Every cell whose middle is within `reach` metres of the segment from `a` to `b` (a disc when they are equal). */
  line(a: Flat, b: Flat, reach: number, value: number) {
    const { size, extent, perMetre } = this;
    // In cells, from the middle of the first one.
    const ax = (a[0] + extent) * perMetre - 0.5;
    const az = (a[1] + extent) * perMetre - 0.5;
    const dx = (b[0] - a[0]) * perMetre;
    const dz = (b[1] - a[1]) * perMetre;
    const r = reach * perMetre;
    const square = dx * dx + dz * dz;
    const lastRow = Math.min(size - 1, Math.floor(Math.max(az, az + dz) + r));
    const lastColumn = Math.min(size - 1, Math.floor(Math.max(ax, ax + dx) + r));
    for (let row = Math.max(0, Math.ceil(Math.min(az, az + dz) - r)); row <= lastRow; row += 1) {
      for (let column = Math.max(0, Math.ceil(Math.min(ax, ax + dx) - r)); column <= lastColumn; column += 1) {
        const px = column - ax;
        const pz = row - az;
        const t = square ? Math.min(1, Math.max(0, (px * dx + pz * dz) / square)) : 0;
        if ((px - dx * t) ** 2 + (pz - dz * t) ** 2 <= r * r) this.values[row * size + column] = value;
      }
    }
  }
}
