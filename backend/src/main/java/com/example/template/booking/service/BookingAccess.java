package com.example.template.booking.service;

import com.example.template.booking.dto.BookingResponse;
import com.example.template.booking.dto.BookingRole;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Who sees and who manages a booking (E5.T4). Pure, so every flow that shows or changes a booking
 * ("My bookings", booking administration) asks the same question the same way.
 *
 * <ul>
 *   <li>The organiser sees it as {@link BookingRole#ORGANISER} and may edit or cancel it.
 *   <li>An attendee sees it as {@link BookingRole#INVITED} and may not change it.
 *   <li>An admin may manage every booking, without taking part in it.
 * </ul>
 */
public final class BookingAccess {

    private BookingAccess() {}

    /** How {@code userId} takes part in the booking; {@code null} if not at all. */
    public static @Nullable BookingRole roleOf(BookingResponse booking, UUID userId) {
        if (booking.userId().equals(userId)) {
            return BookingRole.ORGANISER;
        }
        return booking.attendeeIds().contains(userId) ? BookingRole.INVITED : null;
    }

    /** Whether {@code userId} may edit or cancel the booking: only its organiser or an admin. */
    public static boolean canManage(BookingResponse booking, UUID userId, boolean admin) {
        return admin || booking.userId().equals(userId);
    }
}
