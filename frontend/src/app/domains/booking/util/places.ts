import { ResourceAvailability } from '@app/booking/models/floor-availability';

/** Desks, phone booths and parking spots go through the desk booking flow; meeting rooms have their own. */
export const bookableAsDesk = (place: ResourceAvailability): boolean =>
  place.bookable && place.type !== 'MEETING_ROOM';

/**
 * Book is offered only for a place free in the picked time (E4.T3). A place booked for part of
 * the day becomes bookable by picking a time around its bookings (the details panel offers the
 * next free slot).
 */
export const canBookAsDesk = (place: ResourceAvailability): boolean =>
  bookableAsDesk(place) && place.status === 'FREE';

export function placeTypeLabel(type: ResourceAvailability['type']): string {
  switch (type) {
    case 'DESK':
      return $localize`:@@book.type.desk:Desk`;
    case 'MEETING_ROOM':
      return $localize`:@@book.type.meetingRoom:Meeting room`;
    case 'PHONE_BOOTH':
      return $localize`:@@book.type.phoneBooth:Phone booth`;
    case 'PARKING_SPOT':
      return $localize`:@@book.type.parkingSpot:Parking spot`;
    case 'BREAK_ROOM':
      return $localize`:@@book.type.breakRoom:Break room`;
  }
}
