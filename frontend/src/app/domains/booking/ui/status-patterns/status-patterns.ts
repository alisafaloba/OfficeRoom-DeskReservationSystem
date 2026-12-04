import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { STATUS_LOOK } from '@app/booking/ui/availability-look';
import { AvailabilityStatus } from '@app/booking/models/floor-availability';

/** Pattern tile size in screen px. */
const TILE = 6;

/** `url(#…)` of the status's pattern in the `<defs>` with that prefix, or null for a plain fill. */
export function patternFill(prefix: string, status: AvailabilityStatus): string | null {
  const pattern = STATUS_LOOK[status].pattern;
  return pattern === 'none' ? null : `url(#${prefix}-${pattern})`;
}

/**
 * The pattern fills of the statuses, for one SVG: `<defs appStatusPatterns idPrefix="map">`.
 * `scale` turns screen px into the SVG's units, so the map can keep the lines the same size on
 * screen at every zoom level.
 */
@Component({
  // Patterns must be children of an SVG element, so this attaches to <defs> instead of being one.
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'defs[appStatusPatterns]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg:pattern
      [attr.id]="idPrefix() + '-hatch'"
      [attr.width]="tile"
      [attr.height]="tile"
      patternUnits="userSpaceOnUse"
      [attr.patternTransform]="transform()"
    >
      <svg:line
        x1="0"
        y1="0"
        x2="0"
        [attr.y2]="tile"
        stroke-width="2.5"
        [attr.class]="ink.BOOKED"
      />
    </svg:pattern>
    <svg:pattern
      [attr.id]="idPrefix() + '-dots'"
      [attr.width]="tile"
      [attr.height]="tile"
      patternUnits="userSpaceOnUse"
      [attr.patternTransform]="transform()"
    >
      <svg:circle
        [attr.cx]="tile / 2"
        [attr.cy]="tile / 2"
        r="1.4"
        [attr.class]="ink.BOOKED_BY_ME"
      />
    </svg:pattern>
    <svg:pattern
      [attr.id]="idPrefix() + '-cross'"
      [attr.width]="tile"
      [attr.height]="tile"
      patternUnits="userSpaceOnUse"
      [attr.patternTransform]="transform()"
    >
      <svg:path
        [attr.d]="'M0 0V' + tile + 'M0 0H' + tile"
        fill="none"
        stroke-width="1.6"
        [attr.class]="ink.UNAVAILABLE"
      />
    </svg:pattern>
  `,
})
export class StatusPatterns {
  readonly idPrefix = input.required<string>();
  /** SVG units per screen px. */
  readonly scale = input(1);

  protected readonly tile = TILE;
  protected readonly ink = {
    BOOKED: STATUS_LOOK.BOOKED.ink,
    BOOKED_BY_ME: STATUS_LOOK.BOOKED_BY_ME.ink,
    UNAVAILABLE: STATUS_LOOK.UNAVAILABLE.ink,
  };

  protected readonly transform = computed(() => `scale(${this.scale()}) rotate(45)`);
}
