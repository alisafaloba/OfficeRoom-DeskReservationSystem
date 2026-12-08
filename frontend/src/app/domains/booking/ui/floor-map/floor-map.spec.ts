import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ResourceAvailability } from '@app/booking/models/floor-availability';
import { PlanElement } from '@app/spaces/models/floor-plan';
import { FloorMap } from './floor-map';

const desk = (id: string, x: number, resourceId?: string): PlanElement => ({
  id,
  type: 'DESK',
  position: { x, y: 100 },
  width: 140,
  height: 70,
  rotation: 0,
  ...(resourceId ? { resourceId } : {}),
});

const elements: PlanElement[] = [
  {
    id: 'outline',
    type: 'OUTLINE',
    points: [
      { x: 0, y: 0 },
      { x: 1200, y: 0 },
      { x: 1200, y: 800 },
      { x: 0, y: 800 },
    ],
    thickness: 30,
  },
  desk('d1', 200, 'r1'),
  desk('d2', 400, 'r2'),
  desk('d3', 600, 'r3'),
  desk('d4', 800, 'r4'),
  desk('d5', 1000),
  {
    id: 'room',
    type: 'ROOM',
    label: 'Drawn label',
    resourceId: 'r5',
    points: [
      { x: 100, y: 400 },
      { x: 500, y: 400 },
      { x: 500, y: 700 },
      { x: 100, y: 700 },
    ],
  },
  {
    id: 'kitchen',
    type: 'BREAK_ROOM',
    label: 'Kitchen',
    resourceId: 'r6',
    points: [
      { x: 700, y: 400 },
      { x: 1100, y: 400 },
      { x: 1100, y: 700 },
      { x: 700, y: 700 },
    ],
  },
];

const resource = (
  resourceId: string,
  name: string,
  status: ResourceAvailability['status'],
  type: ResourceAvailability['type'] = 'DESK',
  bookable = true,
): ResourceAvailability => ({ resourceId, name, type, bookable, status, bookings: [] });

const resources: ResourceAvailability[] = [
  resource('r1', 'Desk 1', 'FREE'),
  resource('r2', 'Desk 2', 'BOOKED'),
  resource('r3', 'Desk 3', 'BOOKED_BY_ME'),
  resource('r4', 'Desk 4', 'UNAVAILABLE'),
  resource('r5', 'Boardroom', 'FREE', 'MEETING_ROOM'),
  resource('r6', 'Kitchen', 'FREE', 'BREAK_ROOM', false),
];

@Component({
  imports: [FloorMap],
  template: `
    <app-floor-map
      style="width: 600px; height: 400px"
      [elements]="elements()"
      [resources]="resources()"
      [selectedId]="selectedId()"
      label="Floor plan"
      (resourceTapped)="tapped.push($event)"
    />
  `,
})
class Host {
  readonly elements = signal<readonly PlanElement[]>(elements);
  readonly resources = signal<readonly ResourceAvailability[]>(resources);
  readonly selectedId = signal<string | null>(null);
  readonly tapped: (string | null)[] = [];
}

describe('FloorMap', () => {
  let fixture: ComponentFixture<Host>;

  const svg = () =>
    fixture.nativeElement.querySelector('[data-testid="floor-map"]') as SVGSVGElement;
  const place = (resourceId: string) =>
    svg().querySelector<SVGGElement>(`[data-resource-id="${resourceId}"]`)!;
  const zoom = () => {
    const world = svg().querySelector(':scope > g[transform]')!;
    return Number(/scale\(([\d.]+)\)/.exec(world.getAttribute('transform')!)![1]);
  };

  function pointer(type: string, target: Element, id: number, x: number, y: number): void {
    const rect = svg().getBoundingClientRect();
    target.dispatchEvent(
      new PointerEvent(type, {
        pointerId: id,
        pointerType: 'touch',
        clientX: rect.left + x,
        clientY: rect.top + y,
        bubbles: true,
        button: 0,
      }),
    );
  }

  /** The centre of a place on screen, relative to the map. */
  function centreOf(element: Element): { x: number; y: number } {
    const box = element.getBoundingClientRect();
    const map = svg().getBoundingClientRect();
    return { x: box.left + box.width / 2 - map.left, y: box.top + box.height / 2 - map.top };
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('colours every bookable place by its status, with a pattern and an icon badge', () => {
    expect(place('r1').getAttribute('data-status')).toBe('FREE');
    expect(place('r2').getAttribute('data-status')).toBe('BOOKED');
    expect(place('r3').getAttribute('data-status')).toBe('BOOKED_BY_ME');
    expect(place('r4').getAttribute('data-status')).toBe('UNAVAILABLE');
    expect(place('r5').getAttribute('data-status')).toBe('FREE');

    expect(place('r1').querySelector('rect')!.getAttribute('class')).toContain('fill-emerald-100');
    expect(place('r1').querySelectorAll('rect')).toHaveLength(1);
    expect(place('r2').querySelector('rect[fill="url(#map-hatch)"]')).not.toBeNull();
    expect(place('r3').querySelector('rect[fill="url(#map-dots)"]')).not.toBeNull();
    expect(place('r4').querySelector('rect[fill="url(#map-cross)"]')).not.toBeNull();

    const badges = [...svg().querySelectorAll('[data-badge]')].map((b) =>
      b.getAttribute('data-badge'),
    );
    expect(badges).toEqual(['FREE', 'BOOKED', 'BOOKED_BY_ME', 'UNAVAILABLE', 'FREE']);
  });

  it('names each place with its status for screen readers and keeps unbound shapes inert', () => {
    expect(place('r1').getAttribute('role')).toBe('button');
    expect(place('r1').getAttribute('aria-label')).toBe('Desk 1: Free');
    expect(place('r3').getAttribute('aria-label')).toBe('Desk 3: Booked by you');
    expect(place('r6').getAttribute('aria-label')).toBe('Kitchen');
    expect(place('r6').hasAttribute('data-status')).toBe(false);

    const unbound = svg().querySelector('[data-element="DESK"]:not([data-resource-id])')!;
    expect(unbound.getAttribute('role')).toBeNull();
    expect(unbound.getAttribute('tabindex')).toBeNull();
  });

  it('shows the resource names, not the label typed when drawing', () => {
    expect(svg().querySelector('[data-label-for="r1"]')!.textContent).toContain('Desk 1');
    expect(svg().querySelector('[data-label-for="r5"]')!.textContent).toContain('Boardroom');
    expect(svg().textContent).not.toContain('Drawn label');
  });

  it('emits the place tapped, and null for a tap on the empty floor', () => {
    const at = centreOf(place('r2'));
    pointer('pointerdown', place('r2').querySelector('rect')!, 1, at.x, at.y);
    pointer('pointerup', svg(), 1, at.x + 2, at.y + 1);
    pointer('pointerdown', svg(), 2, 5, 5);
    pointer('pointerup', svg(), 2, 5, 5);

    expect(fixture.componentInstance.tapped).toEqual(['r2', null]);
  });

  it('pans on a drag without picking the place it started on', () => {
    const before = svg().querySelector(':scope > g[transform]')!.getAttribute('transform');
    const at = centreOf(place('r1'));
    pointer('pointerdown', place('r1').querySelector('rect')!, 1, at.x, at.y);
    pointer('pointermove', svg(), 1, at.x + 40, at.y + 20);
    pointer('pointerup', svg(), 1, at.x + 40, at.y + 20);
    fixture.detectChanges();

    expect(fixture.componentInstance.tapped).toEqual([]);
    expect(svg().querySelector(':scope > g[transform]')!.getAttribute('transform')).not.toBe(
      before,
    );
  });

  it('zooms in on a pinch and back to the whole plan with Fit', () => {
    const fitted = zoom();
    pointer('pointerdown', svg(), 1, 250, 200);
    pointer('pointerdown', svg(), 2, 350, 200);
    pointer('pointermove', svg(), 2, 450, 200);
    pointer('pointerup', svg(), 1, 250, 200);
    pointer('pointerup', svg(), 2, 450, 200);
    fixture.detectChanges();

    expect(zoom()).toBeCloseTo(fitted * 2, 5);
    expect(fixture.componentInstance.tapped).toEqual([]);

    fixture.nativeElement.querySelector('button[aria-label="Fit the plan to the map"]').click();
    fixture.detectChanges();
    expect(zoom()).toBeCloseTo(fitted, 5);
  });

  it('zooms with the wheel, the buttons and the keyboard', () => {
    const fitted = zoom();
    svg().dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(zoom()).toBeGreaterThan(fitted);

    fixture.nativeElement.querySelector('button[aria-label="Fit the plan to the map"]').click();
    fixture.nativeElement.querySelector('button[aria-label="Zoom in"]').click();
    fixture.detectChanges();
    expect(zoom()).toBeCloseTo(fitted * 1.25, 5);

    svg().dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true }));
    fixture.detectChanges();
    expect(zoom()).toBeCloseTo(fitted, 5);
  });

  it('picks a place with Enter or Space from the keyboard', () => {
    place('r1').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    place('r5').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));

    expect(fixture.componentInstance.tapped).toEqual(['r1', 'r5']);
  });

  it('rings the selected place', () => {
    expect(svg().querySelector('[data-selected]')).toBeNull();
    fixture.componentInstance.selectedId.set('r3');
    fixture.detectChanges();

    expect(svg().querySelectorAll('[data-selected]')).toHaveLength(1);
  });

  it('cuts the names of neighbouring places so they never run into each other', () => {
    const spot = (n: number): PlanElement => ({
      id: `p${n}`,
      type: 'PARKING_SPOT',
      position: { x: n * 270, y: 300 },
      width: 250,
      height: 500,
      rotation: 0,
      resourceId: `s${n}`,
    });
    fixture.componentInstance.elements.set([1, 2, 3].map(spot));
    fixture.componentInstance.resources.set(
      [1, 2, 3].map((n) =>
        resource(`s${n}`, `Underground parking spot B-0${n}`, 'FREE', 'PARKING_SPOT'),
      ),
    );
    fixture.detectChanges();

    const boxes = [1, 2, 3].map((n) =>
      svg().querySelector(`[data-label-for="s${n}"] text`)!.getBoundingClientRect(),
    );
    expect(boxes[0].right).toBeLessThanOrEqual(boxes[1].left);
    expect(boxes[1].right).toBeLessThanOrEqual(boxes[2].left);
    expect(svg().querySelector('[data-label-for="s1"]')!.textContent).toContain('…');
  });

  it('keeps the view when only the colours change, and fits a new plan', () => {
    fixture.nativeElement.querySelector('button[aria-label="Zoom in"]').click();
    fixture.detectChanges();
    const zoomed = zoom();

    fixture.componentInstance.resources.set(resources.map((r) => ({ ...r, status: 'BOOKED' })));
    fixture.detectChanges();
    expect(zoom()).toBe(zoomed);
    expect(place('r1').getAttribute('data-status')).toBe('BOOKED');

    fixture.componentInstance.elements.set([...elements]);
    fixture.detectChanges();
    expect(zoom()).toBeLessThan(zoomed);
  });
});
