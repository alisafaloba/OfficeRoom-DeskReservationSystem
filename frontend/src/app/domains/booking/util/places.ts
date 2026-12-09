import { ResourceAvailability } from '@app/booking/models/floor-availability';

/**
 * Book is offered only for a place free in the picked time (E4.T3). A place booked for part of
 * the day becomes bookable by picking a time around its bookings (the details panel offers the
 * next free slot). Meeting rooms open the meeting booking dialog (E5.T4); desks, phone booths and
 * parking spots the desk booking dialog (E5.T3).
 */
export const canBook = (place: ResourceAvailability): boolean =>
  place.bookable && place.status === 'FREE';

export const isMeetingRoom = (place: ResourceAvailability): boolean =>
  place.type === 'MEETING_ROOM';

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
