package com.example.template.booking.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.example.template.resource.dto.ResourceType;
import com.example.template.resource.model.Resource;
import com.example.template.shared.error.ApiException;
import com.example.template.shared.error.ErrorCode;
import com.example.template.user.dto.UserSummary;
import com.example.template.user.model.User;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

@DisplayName("MeetingRoomBookingService")
class MeetingRoomBookingServiceTest {

    private static final UUID ORGANISER = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final UUID BOB = UUID.fromString("00000000-0000-0000-0000-000000000002");
    private static final UUID ANA = UUID.fromString("00000000-0000-0000-0000-000000000003");

    private static Resource room(int capacity) {
        var room = new Resource(UUID.randomUUID());
        room.setName("Sala Napoca");
        room.setType(ResourceType.MEETING_ROOM);
        room.setCapacity(capacity);
        return room;
    }

    private static User user(String email, @Nullable String firstName, @Nullable String lastName) {
        var user = new User();
        ReflectionTestUtils.setField(user, "id", UUID.randomUUID());
        user.setEmail(email);
        user.setFirstName(firstName);
        user.setLastName(lastName);
        return user;
    }

    // --- attendees ---

    @Test
    @DisplayName("keeps each attendee once, in the order given")
    void attendeeIds_deduplicates() {
        assertThat(MeetingRoomBookingService.attendeeIds(ORGANISER, List.of(BOB, ANA, BOB)))
                .containsExactly(BOB, ANA);
    }

    @Test
    @DisplayName("drops the organiser from their own attendee list")
    void attendeeIds_dropsOrganiser() {
        assertThat(MeetingRoomBookingService.attendeeIds(ORGANISER, List.of(ORGANISER, BOB)))
                .containsExactly(BOB);
    }

    @Test
    @DisplayName("treats a missing list and null entries as no attendees")
    void attendeeIds_nulls() {
        assertThat(MeetingRoomBookingService.attendeeIds(ORGANISER, null)).isEmpty();
        assertThat(MeetingRoomBookingService.attendeeIds(ORGANISER, Arrays.asList(null, BOB)))
                .containsExactly(BOB);
    }

    // --- capacity ---

    @Test
    @DisplayName("seats the organiser plus attendees up to the capacity")
    void requireSeats_fits() {
        MeetingRoomBookingService.requireSeats(room(3), 2);
        MeetingRoomBookingService.requireSeats(room(1), 0);
    }

    @Test
    @DisplayName("rejects one person too many with ROOM_CAPACITY_EXCEEDED and says how many fit")
    void requireSeats_exceeded() {
        assertThatThrownBy(() -> MeetingRoomBookingService.requireSeats(room(3), 3))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.errorCode()).isEqualTo(ErrorCode.ROOM_CAPACITY_EXCEEDED);
                    assertThat(e.errorCode().status().value()).isEqualTo(400);
                    assertThat(e.getMessage())
                            .isEqualTo("Sala Napoca seats 3, but this meeting has 4 people with the organiser");
                });
    }

    // --- attendee summaries ---

    @Test
    @DisplayName("lists attendees by last name, then first name, then e-mail, with missing names last")
    void summaries_sorted() {
        var popa = user("maria.popa@test.local", "Maria", "Popa");
        var andreiPop = user("andrei.pop@test.local", "Andrei", "Pop");
        var ionPop = user("ion.pop@test.local", "Ion", "Pop");
        var noName = user("nameless@test.local", null, null);

        List<UserSummary> summaries = MeetingRoomBookingService.summaries(List.of(noName, popa, ionPop, andreiPop));

        assertThat(summaries)
                .extracting(UserSummary::email)
                .containsExactly(
                        "andrei.pop@test.local", "ion.pop@test.local", "maria.popa@test.local", "nameless@test.local");
        assertThat(summaries.getFirst().id()).isEqualTo(andreiPop.requireId());
    }
}
