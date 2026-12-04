import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AVAILABILITY_STATUSES, STATUS_LOOK, statusLabel } from '@app/booking/ui/availability-look';
import { patternFill, StatusPatterns } from '@app/booking/ui/status-patterns/status-patterns';

/** What the colours, patterns and icons of the floor map mean. Drawn with the map's own styles. */
@Component({
  selector: 'app-availability-legend',
  imports: [StatusPatterns],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg width="0" height="0" class="absolute" aria-hidden="true">
      <defs appStatusPatterns idPrefix="legend"></defs>
    </svg>
    <ul
      class="flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-700"
      i18n-aria-label="@@book.legend"
      aria-label="Legend"
    >
      @for (item of items; track item.status) {
        <li class="flex items-center gap-2" [attr.data-legend]="item.status">
          <svg width="34" height="22" viewBox="0 0 34 22" aria-hidden="true">
            <rect x="1" y="1" width="32" height="20" rx="4" [attr.class]="item.look.fill" />
            @if (item.pattern) {
              <rect x="1" y="1" width="32" height="20" rx="4" [attr.fill]="item.pattern" />
            }
            <rect
              x="1"
              y="1"
              width="32"
              height="20"
              rx="4"
              fill="none"
              stroke-width="1.5"
              [attr.class]="item.look.stroke"
            />
            <circle
              cx="17"
              cy="11"
              r="8"
              stroke-width="1"
              [attr.class]="'fill-white ' + item.look.stroke"
            />
            <path
              transform="translate(11.5 5.5) scale(0.4583)"
              [attr.d]="item.look.icon"
              [attr.fill]="item.look.iconFilled ? 'currentColor' : 'none'"
              stroke="currentColor"
              stroke-width="2.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              [attr.class]="item.look.text"
            />
          </svg>
          <span>{{ item.label }}</span>
        </li>
      }
    </ul>
  `,
})
export class AvailabilityLegend {
  protected readonly items = AVAILABILITY_STATUSES.map((status) => ({
    status,
    look: STATUS_LOOK[status],
    pattern: patternFill('legend', status),
    label: statusLabel(status),
  }));
}
