import { AvailabilityStatus } from '@app/booking/models/floor-availability';

/** Fill drawn over a shape so its status reads without colour too. */
export type StatusPattern = 'none' | 'hatch' | 'dots' | 'cross';

/**
 * How a status looks on the map, in the legend and in lists. Colour, pattern and icon each tell
 * the four statuses apart on their own (E4.T2: readable without colour). Class names are spelled
 * out in full so Tailwind finds them.
 */
export interface StatusLook {
  /** Shape fill and outline. */
  readonly fill: string;
  readonly stroke: string;
  readonly pattern: StatusPattern;
  /** Colour of the pattern's lines or dots. */
  readonly ink: string;
  /** Icon colour (`currentColor`). */
  readonly text: string;
  /** Icon path in a 24 x 24 box, drawn as a 2-unit line. */
  readonly icon: string;
  /** The icon is a filled shape rather than a line. */
  readonly iconFilled: boolean;
}

export const AVAILABILITY_STATUSES: readonly AvailabilityStatus[] = [
  'FREE',
  'BOOKED',
  'BOOKED_BY_ME',
  'UNAVAILABLE',
];

export const STATUS_LOOK: Readonly<Record<AvailabilityStatus, StatusLook>> = {
  FREE: {
    fill: 'fill-emerald-100',
    stroke: 'stroke-emerald-600',
    pattern: 'none',
    ink: '',
    text: 'text-emerald-700',
    // A check mark.
    icon: 'M5 12.5l4.5 4.5L19 7.5',
    iconFilled: false,
  },
  BOOKED: {
    fill: 'fill-rose-100',
    stroke: 'stroke-rose-600',
    pattern: 'hatch',
    ink: 'stroke-rose-300',
    text: 'text-rose-700',
    // A clock: taken for some of the time.
    icon: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17zM12 7.5V12l3 2.5',
    iconFilled: false,
  },
  BOOKED_BY_ME: {
    fill: 'fill-indigo-200',
    stroke: 'stroke-indigo-700',
    pattern: 'dots',
    ink: 'fill-indigo-400',
    text: 'text-indigo-700',
    // A star.
    icon: 'M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z',
    iconFilled: true,
  },
  UNAVAILABLE: {
    fill: 'fill-slate-200',
    stroke: 'stroke-slate-500',
    pattern: 'cross',
    ink: 'stroke-slate-400',
    text: 'text-slate-600',
    // A no-entry sign.
    icon: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17zM6 6l12 12',
    iconFilled: false,
  },
};

export function statusLabel(status: AvailabilityStatus): string {
  switch (status) {
    case 'FREE':
      return $localize`:@@book.status.free:Free`;
    case 'BOOKED':
      return $localize`:@@book.status.booked:Booked`;
    case 'BOOKED_BY_ME':
      return $localize`:@@book.status.mine:Booked by you`;
    case 'UNAVAILABLE':
      return $localize`:@@book.status.unavailable:Unavailable`;
  }
}
