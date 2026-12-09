package com.example.template.booking.dto;

/**
 * How a user takes part in a booking (E5.T4). "My bookings" lists both kinds and marks the
 * meetings the user was only invited to.
 */
public enum BookingRole {
    /** Made the booking: may edit and cancel it. */
    ORGANISER,
    /** On the attendee list of someone else's meeting: sees it, cannot change it. */
    INVITED
}
