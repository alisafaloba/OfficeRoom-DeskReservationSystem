import { MapGestures, TAP_SLOP_PX } from './map-gestures';

describe('MapGestures', () => {
  let gestures: MapGestures;

  beforeEach(() => (gestures = new MapGestures()));

  it('taps when the pointer goes up where it went down', () => {
    gestures.down(1, { x: 10, y: 10 });
    expect(gestures.move(1, { x: 12, y: 13 })).toBeNull();
    expect(gestures.up(1, { x: 12, y: 13 })).toEqual({ kind: 'tap', at: { x: 12, y: 13 } });
    expect(gestures.active).toBe(0);
  });

  it('drags instead of tapping once the pointer leaves the slop, catching up the first step', () => {
    gestures.down(1, { x: 10, y: 10 });
    expect(gestures.move(1, { x: 10 + TAP_SLOP_PX + 2, y: 10 })).toEqual({
      kind: 'view',
      dx: TAP_SLOP_PX + 2,
      dy: 0,
      at: { x: 20, y: 10 },
      factor: 1,
    });
    expect(gestures.move(1, { x: 25, y: 4 })).toMatchObject({ dx: 5, dy: -6, factor: 1 });
    expect(gestures.up(1, { x: 10, y: 10 })).toBeNull();
  });

  it('pinches: zooms by the change in finger distance around their middle and pans with it', () => {
    gestures.down(1, { x: 100, y: 100 });
    gestures.down(2, { x: 200, y: 100 });

    const gesture = gestures.move(2, { x: 300, y: 100 });

    expect(gesture).toEqual({ kind: 'view', dx: 50, dy: 0, at: { x: 200, y: 100 }, factor: 2 });
  });

  it('never taps after a pinch, even when the last finger barely moved', () => {
    gestures.down(1, { x: 100, y: 100 });
    gestures.down(2, { x: 200, y: 100 });
    expect(gestures.up(2, { x: 200, y: 100 })).toBeNull();
    expect(gestures.up(1, { x: 100, y: 100 })).toBeNull();
  });

  it('keeps panning with the finger left after a pinch', () => {
    gestures.down(1, { x: 100, y: 100 });
    gestures.down(2, { x: 200, y: 100 });
    gestures.up(2, { x: 200, y: 100 });

    expect(gestures.move(1, { x: 103, y: 100 })).toMatchObject({ kind: 'view', dx: 3, factor: 1 });
  });

  it('ignores a third finger and pointers it never saw go down', () => {
    gestures.down(1, { x: 0, y: 0 });
    gestures.down(2, { x: 100, y: 0 });
    gestures.down(3, { x: 50, y: 50 });

    expect(gestures.move(3, { x: 80, y: 80 })).toBeNull();
    expect(gestures.move(9, { x: 1, y: 1 })).toBeNull();
    expect(gestures.up(9, { x: 1, y: 1 })).toBeNull();
  });

  it('never taps when the browser cancels the pointer', () => {
    gestures.down(1, { x: 10, y: 10 });
    gestures.cancel(1);
    gestures.down(1, { x: 10, y: 10 });
    expect(gestures.up(1, { x: 10, y: 10 })).toEqual({ kind: 'tap', at: { x: 10, y: 10 } });

    gestures.down(2, { x: 10, y: 10 });
    gestures.down(3, { x: 50, y: 10 });
    gestures.cancel(3);
    expect(gestures.up(2, { x: 10, y: 10 })).toBeNull();
  });
});
