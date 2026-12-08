package com.example.template.booking.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.template.booking.dto.BookingResponse;
import com.example.template.booking.dto.BookingRole;
import com.example.template.booking.dto.BookingStatus;
import com.example.template.booking.dto.BookingType;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

@DisplayName("BookingAccess")
class BookingAccessTest {

    private static final UUID ORGANISER = UUID.randomUUID();
    private static final UUID ATTENDEE = UUID.randomUUID();
    private static final UUID STRANGER = UUID.randomUUID();
    private static final Instant T = Instant.parse("2026-12-14T08:00:00Z");

    private static final BookingResponse MEETING = new BookingResponse(
            UUID.randomUUID(),
            UUID.randomUUID(),
            ORGANISER,
            BookingType.MEETING_ROOM,
            "Retro",
            null,
            T,
            T.plusSeconds(3600),
            BookingStatus.CONFIRMED,
            null,
            List.of(ATTENDEE),
            T,
            T);

    @Test
    @DisplayName("sees the organiser as ORGANISER, an attendee as INVITED and anyone else as nothing")
    void roleOf() {
        assertThat(BookingAccess.roleOf(MEETING, ORGANISER)).isEqualTo(BookingRole.ORGANISER);
        assertThat(BookingAccess.roleOf(MEETING, ATTENDEE)).isEqualTo(BookingRole.INVITED);
        assertThat(BookingAccess.roleOf(MEETING, STRANGER)).isNull();
    }

    @Test
    @DisplayName("lets only the organiser or an admin manage the booking")
    void canManage() {
        assertThat(BookingAccess.canManage(MEETING, ORGANISER, false)).isTrue();
        assertThat(BookingAccess.canManage(MEETING, ATTENDEE, false)).isFalse();
        assertThat(BookingAccess.canManage(MEETING, STRANGER, false)).isFalse();
        assertThat(BookingAccess.canManage(MEETING, STRANGER, true)).isTrue();
    }
}
