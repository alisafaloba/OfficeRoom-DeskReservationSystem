import { Point } from '@app/spaces/models/floor-plan';

/** How far a finger or the mouse may wander, in screen px, and still count as a tap. */
export const TAP_SLOP_PX = 8;

/**
 * What a pointer change does to the map: move the view (pan by `dx`/`dy`, then zoom by
 * `factor` around `at`), or tap at `at`. All positions are screen px relative to the map.
 */
export type MapGesture =
  | {
      readonly kind: 'view';
      readonly dx: number;
      readonly dy: number;
      readonly at: Point;
      readonly factor: number;
    }
  | { readonly kind: 'tap'; readonly at: Point };

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Turns raw pointer events into map gestures, the same way for mouse, pen and touch: one pointer
 * drags the map (or taps, if it barely moved), two pointers pinch to zoom and pan together. A
 * gesture that ever had two pointers never ends in a tap, so lifting the fingers after a pinch
 * selects nothing.
 */
export class MapGestures {
  private readonly pointers = new Map<number, Point>();
  private origin: Point | null = null;
  private dragging = false;

  get active(): number {
    return this.pointers.size;
  }

  down(id: number, at: Point): void {
    this.pointers.set(id, at);
    if (this.pointers.size === 1) {
      this.origin = at;
      this.dragging = false;
    } else {
      this.dragging = true;
    }
  }

  move(id: number, at: Point): MapGesture | null {
    const previous = this.pointers.get(id);
    if (!previous) return null;
    if (this.pointers.size === 1) {
      // Below the slop the pointer stays where it went down, so the first drag step catches up.
      if (!this.dragging && this.origin && distance(this.origin, at) <= TAP_SLOP_PX) return null;
      this.dragging = true;
      this.pointers.set(id, at);
      return { kind: 'view', dx: at.x - previous.x, dy: at.y - previous.y, at, factor: 1 };
    }
    const pinching = [...this.pointers.keys()].slice(0, 2);
    if (!pinching.includes(id)) {
      this.pointers.set(id, at);
      return null;
    }
    const [a, b] = pinching.map((key) => this.pointers.get(key)!);
    this.pointers.set(id, at);
    const [a2, b2] = pinching.map((key) => this.pointers.get(key)!);
    const before = middle(a, b);
    const after = middle(a2, b2);
    const span = distance(a, b);
    return {
      kind: 'view',
      dx: after.x - before.x,
      dy: after.y - before.y,
      at: after,
      factor: span > 0 ? distance(a2, b2) / span : 1,
    };
  }

  up(id: number, at: Point): MapGesture | null {
    if (!this.pointers.delete(id)) return null;
    if (this.pointers.size > 0) return null;
    const tapped =
      !this.dragging && this.origin !== null && distance(this.origin, at) <= TAP_SLOP_PX;
    this.origin = null;
    return tapped ? { kind: 'tap', at } : null;
  }

  /** The browser took the pointer over (e.g. a system gesture): never a tap. */
  cancel(id: number): void {
    this.pointers.delete(id);
    this.dragging = true;
    if (this.pointers.size === 0) this.origin = null;
  }
}
