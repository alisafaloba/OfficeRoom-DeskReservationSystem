package com.example.template.booking.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * A meeting room booking as the organiser picks it (E5.T4). Like a desk booking, the date and
 * times are wall-clock values in the building's time zone, in 15-minute steps.
 *
 * @param title required, at most 120 characters after trimming
 * @param description optional, at most 2,000 characters
 * @param attendeeIds the invited colleagues; {@code null} means none, duplicates and the
 *     organiser count once (the organiser is never their own attendee)
 */
public record MeetingRoomBookingRequest(
        @NotNull UUID resourceId,
        @NotNull LocalDate date,
        @NotNull LocalTime startTime,
        @NotNull LocalTime endTime,
        @NotBlank @Size(max = MeetingRoomBookingRequest.MAX_TITLE) String title,
        @Nullable @Size(max = MeetingRoomBookingRequest.MAX_DESCRIPTION) String description,
        @Nullable @Size(max = MeetingRoomBookingRequest.MAX_ATTENDEES) List<@NotNull UUID> attendeeIds) {

    public static final int MAX_TITLE = 120;
    public static final int MAX_DESCRIPTION = 2000;
    /** Far above any room; only keeps absurd requests out. */
    public static final int MAX_ATTENDEES = 100;
}
