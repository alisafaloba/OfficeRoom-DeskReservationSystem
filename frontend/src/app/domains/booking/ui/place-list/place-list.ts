import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ResourceAvailability } from '@app/booking/models/floor-availability';
import { statusLabel } from '@app/booking/ui/availability-look';
import { StatusIcon } from '@app/booking/ui/status-icon/status-icon';
import { localTimeIn } from '@app/booking/util/desk-slots';
import { bookableAsDesk, canBookAsDesk, placeTypeLabel } from '@app/booking/util/places';

/**
 * A floor's places as a list: their status in the picked range, their bookings and a Book
 * button. Shown instead of the map for a floor without a plan, and next to it as the
 * screen-reader and keyboard friendly view of the same data.
 */
@Component({
  selector: 'app-place-list',
  imports: [StatusIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './place-list.html',
})
export class PlaceList {
  readonly places = input.required<readonly ResourceAvailability[]>();
  /** The building's zone: booking times are shown on its clock. */
  readonly timeZone = input.required<string>();
  /** The booking settings are loaded, so the booking dialog can open. */
  readonly bookingReady = input(false);
  readonly busy = input(false);

  readonly book = output<ResourceAvailability>();

  protected readonly statusLabel = statusLabel;
  protected readonly typeLabel = placeTypeLabel;
  protected readonly bookableAsDesk = bookableAsDesk;
  protected readonly canBook = canBookAsDesk;

  protected time(instant: string): string {
    return localTimeIn(instant, this.timeZone());
  }
}
