import { ResourceAvailability } from '@app/booking/models/floor-availability';

/** Desks, phone booths and parking spots go through the desk booking flow; meeting rooms have their own. */
export const bookableAsDesk = (place: ResourceAvailability): boolean =>
  place.bookable && place.type !== 'MEETING_ROOM';

/** A partly booked place can still be booked for the rest of the day; the form shows what is left. */
export const canBookAsDesk = (place: ResourceAvailability): boolean =>
  bookableAsDesk(place) && place.status !== 'UNAVAILABLE';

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
