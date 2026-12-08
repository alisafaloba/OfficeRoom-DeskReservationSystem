package com.example.template.booking.dto;

import com.example.template.user.dto.UserSummary;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

/**
 * The stored meeting plus its times in the building's time zone and who is invited, so the
 * confirmation shows names instead of ids.
 *
 * @param timeZone the building's IANA zone id, e.g. {@code Europe/Bucharest}
 * @param attendees the invited colleagues by last name, first name, e-mail; never the organiser
 * @param role always {@link BookingRole#ORGANISER}: the caller made the booking
 */
public record MeetingRoomBookingResponse(
        BookingResponse booking,
        String timeZone,
        LocalDate date,
        LocalTime startTime,
        LocalTime endTime,
        List<UserSummary> attendees,
        BookingRole role) {}
