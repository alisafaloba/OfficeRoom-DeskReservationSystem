import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AvailabilityStatus } from '@app/booking/models/floor-availability';
import { STATUS_LOOK } from '@app/booking/ui/availability-look';

/** The status icon of the map, for text next to it (legend, lists). Decorative: say the status in text. */
@Component({
  selector: 'app-status-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex shrink-0' },
  template: `
    <svg
      viewBox="0 0 24 24"
      [attr.width]="size()"
      [attr.height]="size()"
      aria-hidden="true"
      [class]="look().text"
      [attr.data-status-icon]="status()"
    >
      <path
        [attr.d]="look().icon"
        [attr.fill]="look().iconFilled ? 'currentColor' : 'none'"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  `,
})
export class StatusIcon {
  readonly status = input.required<AvailabilityStatus>();
  readonly size = input(16);

  protected readonly look = computed(() => STATUS_LOOK[this.status()]);
}
