import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ResourceAvailability } from '@app/booking/models/floor-availability';
import { STATUS_LOOK, StatusLook, statusLabel } from '@app/booking/ui/availability-look';
import { patternFill, StatusPatterns } from '@app/booking/ui/status-patterns/status-patterns';
import { MapGestures } from '@app/booking/util/map-gestures';
import { BackgroundLayer } from '@app/spaces/models/floor-background';
import { BindableElement, isBindable, PlanElement, Point } from '@app/spaces/models/floor-plan';
import { backgroundTransform } from '@app/spaces/util/background-placement';
import { boundsOf, labelAnchor } from '@app/spaces/util/plan-geometry';
import { elementBounds, unionBounds } from '@app/spaces/util/plan-transform';
import {
  counterScale,
  fitLabel,
  fitToBounds,
  INITIAL_VIEWPORT,
  panBy,
  Viewport,
  zoomAt,
} from '@app/spaces/util/viewport';

/** Label text size on screen, in px; the same at every zoom level. */
const LABEL_FONT_PX = 13;
/** Rough glyph width at that size, used to cut a label to its shape. */
const LABEL_GLYPH_PX = 7.5;
/** Least space between the names of two neighbouring places, in screen px. */
const LABEL_GAP_PX = 6;
/** Space between a placed shape and its name below it, in screen px. */
const PLACED_LABEL_GAP_PX = 9;
/** Thinnest a wall may look on screen, in px. */
const MIN_WALL_PX = 2;
/** The status badge: as big as this on screen, but never much bigger than its shape. */
const BADGE_MAX_PX = 22;
const BADGE_MIN_PX = 12;
/** One zoom button press, or one + / - key. */
const ZOOM_STEP = 1.25;
/** One arrow key press, in screen px. */
const PAN_STEP_PX = 48;
/** Zoom per wheel pixel; a trackpad pinch arrives as Ctrl+wheel with much smaller deltas. */
const WHEEL_ZOOM_SPEED = 0.0015;
const PINCH_ZOOM_SPEED = 0.01;
/** Space left around the plan when it is fitted to the map, in px. */
const FIT_PADDING_PX = 24;

/** A shape on the plan that stands for a resource the availability answer knows. */
interface Place {
  readonly resource: ResourceAvailability;
  /** Null for a place that is never booked (a break room): drawn neutral. */
  readonly look: StatusLook | null;
}

/** Wheel delta in pixels: Firefox mice report lines (deltaMode 1), some devices pages (2). */
function wheelDeltaPx(event: WheelEvent): number {
  if (event.deltaMode === 1) return event.deltaY * 16;
  if (event.deltaMode === 2) return event.deltaY * 400;
  return event.deltaY;
}

/**
 * The saved floor plan, read-only, with every bookable place coloured by its availability
 * (E4.T2). Colour, a pattern and an icon badge each show the status, so it reads without colour.
 *
 * Drag (one finger or the mouse) pans, a pinch or the wheel zooms, the buttons and + / - / 0 /
 * arrow keys do the same from the keyboard. A tap or Enter on a place emits its resource id; a
 * tap on empty floor emits null. The plan is fitted to the map whenever a new one comes in.
 */
@Component({
  selector: 'app-floor-map',
  imports: [StatusPatterns],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block overflow-hidden' },
  templateUrl: './floor-map.html',
})
export class FloorMap {
  /** In drawing order (back to front). */
  readonly elements = input.required<readonly PlanElement[]>();
  readonly resources = input<readonly ResourceAvailability[]>([]);
  readonly background = input<BackgroundLayer | null>(null);
  readonly selectedId = input<string | null>(null);
  readonly label = input.required<string>();

  readonly resourceTapped = output<string | null>();

  private readonly svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');
  private readonly size = signal<{ readonly width: number; readonly height: number } | null>(null);
  private readonly gestures = new MapGestures();
  /** The place under the pointer that started the gesture. */
  private pressedId: string | null = null;
  private fittedFor: readonly PlanElement[] | null = null;

  protected readonly viewport = signal<Viewport>(INITIAL_VIEWPORT);
  protected readonly labelFontPx = LABEL_FONT_PX;
  protected readonly backgroundTransform = backgroundTransform;

  protected readonly worldTransform = computed(() => {
    const { zoom, panX, panY } = this.viewport();
    return `translate(${panX} ${panY}) scale(${zoom})`;
  });

  /** Plan units per screen px. */
  protected readonly unit = computed(() => counterScale(this.viewport()));

  private readonly places = computed(() => {
    const byId = new Map<string, Place>();
    for (const resource of this.resources()) {
      byId.set(resource.resourceId, {
        resource,
        look: resource.bookable ? STATUS_LOOK[resource.status] : null,
      });
    }
    return byId;
  });

  /**
   * How wide each placed name may be, in plan units, so it never runs into the name of a
   * neighbour on the same line: two centred names fit side by side when each is no wider than
   * the distance between their centres. Lines count as the same while they are closer than a
   * line of text on screen, so this changes with the zoom.
   */
  private readonly labelRoom = computed(() => {
    const unit = this.unit();
    const labels = this.elements()
      .filter((e) => 'position' in e && isBindable(e) && e.resourceId)
      .map((e) => {
        const box = elementBounds(e);
        return { id: e.id, x: (box.minX + box.maxX) / 2, y: box.maxY };
      });
    const lineHeight = LABEL_FONT_PX * 1.4 * unit;
    const gap = LABEL_GAP_PX * unit;
    const room = new Map<string, number>();
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const [a, b] = [labels[i], labels[j]];
        if (Math.abs(a.y - b.y) >= lineHeight) continue;
        const width = Math.abs(a.x - b.x) - gap;
        room.set(a.id, Math.min(room.get(a.id) ?? Infinity, width));
        room.set(b.id, Math.min(room.get(b.id) ?? Infinity, width));
      }
    }
    return room;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const svg = this.svg().nativeElement;
      const observer = new ResizeObserver(() => this.measure());
      observer.observe(svg);
      destroyRef.onDestroy(() => observer.disconnect());
      this.measure();
    });
    // A new plan (another floor) is fitted to the map; new colours keep the view as it is.
    effect(() => {
      const elements = this.elements();
      if (!this.size()) return;
      untracked(() => {
        if (elements === this.fittedFor) return;
        this.fittedFor = elements;
        this.fit();
      });
    });
  }

  fit(): void {
    const size = this.size();
    const elements = this.elements();
    if (!size || elements.length === 0) return;
    const bounds = unionBounds(elements.map(elementBounds));
    this.viewport.set(fitToBounds(bounds, size.width, size.height, FIT_PADDING_PX));
  }

  zoomIn(): void {
    this.zoomAtCentre(ZOOM_STEP);
  }

  zoomOut(): void {
    this.zoomAtCentre(1 / ZOOM_STEP);
  }

  protected place(element: PlanElement): Place | null {
    if (!isBindable(element) || !element.resourceId) return null;
    return this.places().get(element.resourceId) ?? null;
  }

  protected placeLabel(place: Place): string {
    const status = place.look ? statusLabel(place.resource.status) : null;
    return status ? `${place.resource.name}: ${status}` : place.resource.name;
  }

  protected shapeClass(place: Place | null, neutral: string): string {
    return place?.look ? `${place.look.fill} ${place.look.stroke}` : neutral;
  }

  protected cornerRadius(element: { readonly width: number; readonly height: number }): number {
    return Math.min(element.width, element.height) * 0.1;
  }

  protected pattern(place: Place | null): string | null {
    return place?.look ? patternFill('map', place.resource.status) : null;
  }

  protected points(points: readonly Point[]): string {
    return points.map((p) => `${p.x},${p.y}`).join(' ');
  }

  protected wallWidth(thickness: number): number {
    return Math.max(thickness, MIN_WALL_PX * this.unit());
  }

  protected placedTransform(element: Extract<PlanElement, { position: Point }>): string {
    return `translate(${element.position.x} ${element.position.y}) rotate(${element.rotation})`;
  }

  /** The badge sits on the centre of a placed shape and above the name of a room. */
  protected badgeTransform(element: BindableElement): string {
    const unit = this.unit();
    const size = this.badgePx(element);
    if ('position' in element) {
      const { x, y } = element.position;
      return `translate(${x} ${y}) scale(${(unit * size) / 24})`;
    }
    const anchor = labelAnchor(element.points);
    return `translate(${anchor.x} ${anchor.y - (LABEL_FONT_PX / 2 + 4 + size / 2) * unit}) scale(${(unit * size) / 24})`;
  }

  /** Name below a placed shape (its rotated bounding box), so it never hides the badge. */
  protected placedLabelTransform(element: PlanElement): string {
    const box = elementBounds(element);
    const unit = this.unit();
    return `translate(${(box.minX + box.maxX) / 2} ${box.maxY + PLACED_LABEL_GAP_PX * unit}) scale(${unit})`;
  }

  protected roomLabelTransform(points: readonly Point[]): string {
    const anchor = labelAnchor(points);
    return `translate(${anchor.x} ${anchor.y}) scale(${this.unit()})`;
  }

  protected placedName(element: PlanElement, name: string): string {
    const room = this.labelRoom().get(element.id) ?? Infinity;
    const box = elementBounds(element);
    return fitLabel(
      name,
      Math.min((box.maxX - box.minX) * 1.5, room),
      LABEL_GLYPH_PX,
      this.viewport(),
    );
  }

  protected roomName(points: readonly Point[], name: string): string {
    const box = boundsOf(points);
    return fitLabel(name, box.maxX - box.minX, LABEL_GLYPH_PX, this.viewport());
  }

  protected onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    try {
      // Keeps a drag that leaves the map flowing to us until release.
      this.svg().nativeElement.setPointerCapture(event.pointerId);
    } catch {
      // Not an active pointer (e.g. a synthetic event): nothing to capture.
    }
    if (this.gestures.active === 0) this.pressedId = placeIdAt(event.target);
    this.gestures.down(event.pointerId, this.local(event));
  }

  protected onPointerMove(event: PointerEvent): void {
    const gesture = this.gestures.move(event.pointerId, this.local(event));
    if (gesture?.kind === 'view') {
      const { dx, dy, at, factor } = gesture;
      this.viewport.update((v) => zoomAt(panBy(v, dx, dy), at, factor));
    }
  }

  protected onPointerUp(event: PointerEvent): void {
    if (this.gestures.up(event.pointerId, this.local(event))?.kind === 'tap') {
      this.resourceTapped.emit(this.pressedId);
    }
  }

  protected onPointerCancel(event: PointerEvent): void {
    this.gestures.cancel(event.pointerId);
  }

  protected onWheel(event: WheelEvent): void {
    event.preventDefault();
    const speed = event.ctrlKey ? PINCH_ZOOM_SPEED : WHEEL_ZOOM_SPEED;
    const factor = Math.exp(-wheelDeltaPx(event) * speed);
    this.viewport.update((v) => zoomAt(v, this.local(event), factor));
  }

  protected onKeyDown(event: KeyboardEvent): void {
    const pan: Record<string, [number, number]> = {
      ArrowLeft: [PAN_STEP_PX, 0],
      ArrowRight: [-PAN_STEP_PX, 0],
      ArrowUp: [0, PAN_STEP_PX],
      ArrowDown: [0, -PAN_STEP_PX],
    };
    if (event.key in pan) {
      const [dx, dy] = pan[event.key];
      this.viewport.update((v) => panBy(v, dx, dy));
    } else if (event.key === '+' || event.key === '=') {
      this.zoomIn();
    } else if (event.key === '-') {
      this.zoomOut();
    } else if (event.key === '0') {
      this.fit();
    } else if ((event.key === 'Enter' || event.key === ' ') && placeIdAt(event.target)) {
      this.resourceTapped.emit(placeIdAt(event.target));
    } else {
      return;
    }
    event.preventDefault();
  }

  /** On screen about BADGE_MAX_PX, smaller for a shape that looks smaller than that. */
  private badgePx(element: BindableElement): number {
    const box = elementBounds(element);
    const shortSide = Math.min(box.maxX - box.minX, box.maxY - box.minY) * this.viewport().zoom;
    return Math.max(BADGE_MIN_PX, Math.min(BADGE_MAX_PX, shortSide * 0.8));
  }

  private zoomAtCentre(factor: number): void {
    const size = this.size();
    if (!size) return;
    this.viewport.update((v) => zoomAt(v, { x: size.width / 2, y: size.height / 2 }, factor));
  }

  private measure(): void {
    const { width, height } = this.svg().nativeElement.getBoundingClientRect();
    if (width > 0 && height > 0) this.size.set({ width, height });
  }

  private local(event: MouseEvent): Point {
    const rect = this.svg().nativeElement.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
}

/** The resource id of the place the event started on, if it started on one. */
function placeIdAt(target: EventTarget | null): string | null {
  const place = target instanceof Element ? target.closest('[data-resource-id]') : null;
  return place?.getAttribute('data-resource-id') ?? null;
}
