package com.example.template.booking.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.template.booking.dto.BookingRole;
import com.example.template.booking.repository.BookingRepository;
import com.example.template.booking.service.BookingAccess;
import com.example.template.booking.service.BookingService;
import com.example.template.integration.AbstractIntegrationTest;
import com.example.template.integration.support.AuthApiClient;
import com.example.template.integration.support.BuildingApiClient;
import com.example.template.integration.support.FloorApiClient;
import com.example.template.integration.support.MeetingRoomBookingApiClient;
import com.example.template.integration.support.MutableClock;
import com.example.template.integration.support.TestUsers;
import com.github.database.rider.core.api.dataset.DataSet;
import java.sql.Timestamp;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/**
 * E5.T4 acceptance criteria end to end. The building is in Europe/Bucharest, open 08:00–18:00 on
 * weekdays, so local times and UTC instants differ. Every test books its own room on a Monday at
 * least a week ahead, so tests never collide with each other.
 */
@DataSet("datasets/meeting-room-booking-users.yml")
@DisplayName("Meeting room booking API")
class MeetingRoomBookingControllerIT extends AbstractIntegrationTest {

    private static final ZoneId ZONE = ZoneId.of("Europe/Bucharest");

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private BookingService bookingService;

    @Autowired
    private BookingRepository bookingRepository;

    @Autowired
    private MutableClock clock;

    private MeetingRoomBookingApiClient meetingApi;
    private String organiserToken;
    private String bobToken;
    private String floorId;
    private LocalDate monday;

    @AfterEach
    void resetClock() {
        clock.reset();
    }

    @BeforeEach
    void setUp() {
        var authApi = new AuthApiClient(restTemplate);
        meetingApi = new MeetingRoomBookingApiClient(restTemplate);
        String adminToken = authApi.accessTokenFor(TestUsers.MEETING_ADMIN_EMAIL, TestUsers.PASSWORD);
        organiserToken = authApi.accessTokenFor(TestUsers.MEETING_ORGANISER_EMAIL, TestUsers.PASSWORD);
        bobToken = authApi.accessTokenFor(TestUsers.MEETING_BOB_EMAIL, TestUsers.PASSWORD);

        var building = new BuildingApiClient(restTemplate)
                .create(adminToken, BuildingApiClient.body("Rooms " + UUID.randomUUID(), ZONE.getId()));
        assertThat(building.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        var floor = new FloorApiClient(restTemplate)
                .create(adminToken, bodyOf(building).get("id").asString(), FloorApiClient.body("First", 1));
        assertThat(floor.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        floorId = bodyOf(floor).get("id").asString();
        monday = LocalDate.now(ZONE).with(TemporalAdjusters.next(DayOfWeek.MONDAY)).plusWeeks(1);
    }

    private String resource(String type, int capacity) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO resources (id, created_at, updated_at, version, floor_id, name, type, capacity)"
                        + " VALUES (?, now(), now(), 0, ?, ?, ?, ?)",
                id, UUID.fromString(floorId), "Room " + id, type, capacity);
        return id.toString();
    }

    private String room(int capacity) {
        return resource("MEETING_ROOM", capacity);
    }

    private ResponseEntity<JsonNode> book(
            String token, String roomId, String start, String end, String title, @Nullable List<UUID> attendees) {
        return book(token, roomId, monday, start, end, title, null, attendees);
    }

    private ResponseEntity<JsonNode> book(
            String token,
            String roomId,
            LocalDate date,
            String start,
            String end,
            String title,
            @Nullable String description,
            @Nullable List<UUID> attendees) {
        return meetingApi.book(
                token,
                MeetingRoomBookingApiClient.body(roomId, date.toString(), start, end, title, description, attendees));
    }

    private static Instant at(LocalDate date, String localTime) {
        return date.atTime(LocalTime.parse(localTime)).atZone(ZONE).toInstant();
    }

    private static void assertError(ResponseEntity<JsonNode> response, HttpStatus status, String code) {
        assertThat(response.getStatusCode()).isEqualTo(status);
        assertThat(bodyOf(response).get("code").asString()).isEqualTo(code);
    }

    private static List<String> texts(JsonNode array, String field) {
        var values = new ArrayList<String>();
        array.forEach(node -> values.add(node.get(field).asString()));
        return values;
    }

    // --- booking ---

    @Test
    @DisplayName("books a meeting with a title, a description and attendees in the building's time zone")
    void books() {
        var response = book(
                organiserToken,
                room(6),
                monday,
                "10:00",
                "11:30",
                "  Sprint planning  ",
                "Bring your estimates",
                List.of(TestUsers.MEETING_BOB_ID, TestUsers.MEETING_ANA_ID));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        var body = bodyOf(response);
        var booking = body.get("booking");
        assertThat(booking.get("type").asString()).isEqualTo("MEETING_ROOM");
        assertThat(booking.get("status").asString()).isEqualTo("CONFIRMED");
        assertThat(booking.get("userId").asString()).isEqualTo(TestUsers.MEETING_ORGANISER_ID.toString());
        assertThat(booking.get("title").asString()).isEqualTo("Sprint planning");
        assertThat(booking.get("description").asString()).isEqualTo("Bring your estimates");
        assertThat(Instant.parse(booking.get("startsAt").asString())).isEqualTo(at(monday, "10:00"));
        assertThat(Instant.parse(booking.get("endsAt").asString())).isEqualTo(at(monday, "11:30"));
        assertThat(body.get("timeZone").asString()).isEqualTo("Europe/Bucharest");
        assertThat(body.get("date").asString()).isEqualTo(monday.toString());
        assertThat(LocalTime.parse(body.get("startTime").asString())).isEqualTo(LocalTime.of(10, 0));
        assertThat(LocalTime.parse(body.get("endTime").asString())).isEqualTo(LocalTime.of(11, 30));
        assertThat(body.get("role").asString()).isEqualTo("ORGANISER");
        // Names, sorted by last name: Albu before Brown. No role or account data.
        assertThat(texts(body.get("attendees"), "lastName")).containsExactly("Albu", "Brown");
        assertThat(texts(body.get("attendees"), "email"))
                .containsExactly("meeting-ana@test.local", "meeting-bob@test.local");
        assertThat(body.get("attendees").get(0).has("role")).isFalse();
    }

    @Test
    @DisplayName("books a meeting without description or attendees")
    void booksAlone() {
        var response = book(organiserToken, room(1), "09:00", "09:15", "Focus time", null);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(bodyOf(response).get("booking").get("attendeeIds")).isEmpty();
        assertThat(bodyOf(response).get("attendees")).isEmpty();
    }

    @Test
    @DisplayName("answers 401 without a token")
    void unauthenticated() {
        assertThat(book(null, room(4), monday, "10:00", "11:00", "Sync", null, null).getStatusCode())
                .isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    // --- title and description ---

    @Test
    @DisplayName("requires a title of at most 120 characters")
    void title() {
        String room = room(4);

        assertError(book(organiserToken, room, "09:00", "10:00", "   ", null), HttpStatus.BAD_REQUEST, "VALIDATION_FAILED");
        assertError(
                book(organiserToken, room, "09:00", "10:00", "x".repeat(121), null),
                HttpStatus.BAD_REQUEST,
                "VALIDATION_FAILED");
        assertThat(book(organiserToken, room, "09:00", "10:00", "x".repeat(120), null).getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("takes a description of at most 2,000 characters")
    void description() {
        String room = room(4);

        assertError(
                book(organiserToken, room, monday, "09:00", "10:00", "Review", "d".repeat(2001), null),
                HttpStatus.BAD_REQUEST,
                "VALIDATION_FAILED");
        assertThat(book(organiserToken, room, monday, "09:00", "10:00", "Review", "d".repeat(2000), null)
                        .getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
    }

    // --- attendees and capacity ---

    @Test
    @DisplayName("answers 400 ROOM_CAPACITY_EXCEEDED when the attendees plus the organiser do not fit")
    void capacity() {
        String room = room(2);

        var tooMany = book(
                organiserToken, room, "09:00", "10:00", "Planning", List.of(TestUsers.MEETING_BOB_ID, TestUsers.MEETING_ANA_ID));

        assertError(tooMany, HttpStatus.BAD_REQUEST, "ROOM_CAPACITY_EXCEEDED");
        assertThat(bodyOf(tooMany).get("detail").asString()).contains("seats 2").contains("3 people");
        assertThat(book(organiserToken, room, "09:00", "10:00", "Planning", List.of(TestUsers.MEETING_BOB_ID))
                        .getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("counts a duplicate attendee and the organiser in their own list once")
    void duplicates() {
        var response = book(
                organiserToken,
                room(2),
                "09:00",
                "10:00",
                "One on one",
                List.of(TestUsers.MEETING_BOB_ID, TestUsers.MEETING_BOB_ID, TestUsers.MEETING_ORGANISER_ID));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(bodyOf(response).get("booking").get("attendeeIds")).hasSize(1);
        assertThat(bodyOf(response).get("booking").get("attendeeIds").get(0).asString())
                .isEqualTo(TestUsers.MEETING_BOB_ID.toString());
    }

    @Test
    @DisplayName("answers 400 ATTENDEE_INACTIVE for a deactivated attendee and ATTENDEE_NOT_FOUND for an unknown one")
    void attendeesMustBeActiveUsers() {
        String room = room(8);

        var inactive = book(organiserToken, room, "09:00", "10:00", "Planning", List.of(TestUsers.MEETING_INACTIVE_ID));
        assertError(inactive, HttpStatus.BAD_REQUEST, "ATTENDEE_INACTIVE");
        assertThat(bodyOf(inactive).get("detail").asString()).contains("meeting-gone@test.local");
        assertError(
                book(organiserToken, room, "09:00", "10:00", "Planning", List.of(UUID.randomUUID())),
                HttpStatus.BAD_REQUEST,
                "ATTENDEE_NOT_FOUND");
    }

    // --- conflicts and time ---

    @Test
    @DisplayName("answers 409 BOOKING_CONFLICT for an overlapping meeting, but books one that only touches it")
    void overlap() {
        String room = room(4);
        assertThat(book(organiserToken, room, "10:00", "11:00", "First", null).getStatusCode())
                .isEqualTo(HttpStatus.CREATED);

        assertError(book(bobToken, room, "10:45", "11:30", "Second", null), HttpStatus.CONFLICT, "BOOKING_CONFLICT");
        assertThat(book(bobToken, room, "11:00", "12:00", "Second", null).getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("lets a user organise and attend overlapping meetings in different rooms")
    void noOnePerUserRule() {
        assertThat(book(organiserToken, room(4), "10:00", "11:00", "Mine", null).getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
        assertThat(book(organiserToken, room(4), "10:00", "11:00", "Also mine", null).getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
        assertThat(book(bobToken, room(4), "10:30", "11:30", "Bob's", List.of(TestUsers.MEETING_ORGANISER_ID))
                        .getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("keeps meetings inside the opening hours, on the 15-minute grid and in the future")
    void timeRules() {
        String room = room(4);

        assertError(book(organiserToken, room, "07:45", "09:00", "Early", null), HttpStatus.BAD_REQUEST, "OUTSIDE_OPENING_HOURS");
        assertError(book(organiserToken, room, "17:30", "18:15", "Late", null), HttpStatus.BAD_REQUEST, "OUTSIDE_OPENING_HOURS");
        assertError(book(organiserToken, room, "09:10", "10:00", "Odd", null), HttpStatus.BAD_REQUEST, "VALIDATION_FAILED");
        assertError(book(organiserToken, room, "10:00", "10:00", "Empty", null), HttpStatus.BAD_REQUEST, "INVALID_TIME_RANGE");
        assertError(
                book(organiserToken, room, monday.plusDays(5), "10:00", "11:00", "Weekend", null, null),
                HttpStatus.BAD_REQUEST,
                "OUTSIDE_OPENING_HOURS");

        clock.setInstant(at(monday, "10:07"));
        assertError(book(organiserToken, room, "10:00", "11:00", "Begun", null), HttpStatus.BAD_REQUEST, "BOOKING_IN_PAST");
        assertThat(book(organiserToken, room, "10:15", "11:00", "Later today", null).getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("answers 400 BOOKING_TOO_FAR_AHEAD after the 90-day horizon")
    void horizon() {
        LocalDate far = LocalDate.now(ZONE).plusDays(91).with(TemporalAdjusters.nextOrSame(DayOfWeek.MONDAY));

        assertError(
                book(organiserToken, room(4), far, "10:00", "11:00", "Far", null, null),
                HttpStatus.BAD_REQUEST,
                "BOOKING_TOO_FAR_AHEAD");
    }

    // --- resources ---

    @Test
    @DisplayName("books meeting rooms only; desks keep their own flow")
    void meetingRoomsOnly() {
        assertError(
                book(organiserToken, resource("DESK", 1), "10:00", "11:00", "Desk", null),
                HttpStatus.BAD_REQUEST,
                "RESOURCE_NOT_BOOKABLE");
        assertError(
                book(organiserToken, resource("BREAK_ROOM", 10), "10:00", "11:00", "Kitchen", null),
                HttpStatus.BAD_REQUEST,
                "RESOURCE_NOT_BOOKABLE");
        assertError(
                book(organiserToken, UUID.randomUUID().toString(), "10:00", "11:00", "Nowhere", null),
                HttpStatus.NOT_FOUND,
                "RESOURCE_NOT_FOUND");
    }

    @Test
    @DisplayName("answers 409 RESOURCE_UNAVAILABLE for a blocked room or one in maintenance")
    void unavailable() {
        String blocked = room(4);
        jdbcTemplate.update(
                "INSERT INTO resource_blocks (id, created_at, updated_at, version, resource_id, starts_at, ends_at,"
                        + " reason) VALUES (?, now(), now(), 0, ?, ?, ?, 'All hands')",
                UUID.randomUUID(),
                UUID.fromString(blocked),
                Timestamp.from(at(monday, "09:00")),
                Timestamp.from(at(monday, "12:00")));
        String maintenance = room(4);
        jdbcTemplate.update("UPDATE resources SET status = 'MAINTENANCE' WHERE id = ?", UUID.fromString(maintenance));

        assertError(book(organiserToken, blocked, "11:00", "13:00", "Sync", null), HttpStatus.CONFLICT, "RESOURCE_UNAVAILABLE");
        assertError(book(organiserToken, maintenance, "11:00", "13:00", "Sync", null), HttpStatus.CONFLICT, "RESOURCE_UNAVAILABLE");
    }

    // --- who sees and manages it ---

    @Test
    @DisplayName("shows the meeting to attendees as Invited; only the organiser or an admin may manage it")
    void invited() {
        var response = book(organiserToken, room(4), "14:00", "15:00", "Retro", List.of(TestUsers.MEETING_BOB_ID));
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        UUID id = UUID.fromString(bodyOf(response).get("booking").get("id").asString());
        var booking = bookingService.getById(id);

        var bobsInvites = bookingRepository.findOverlappingForAttendee(
                TestUsers.MEETING_BOB_ID, at(monday, "00:00"), at(monday.plusDays(1), "00:00"));
        assertThat(bobsInvites).extracting(b -> b.requireId()).containsExactly(id);
        assertThat(bookingRepository.findOverlappingForAttendee(
                        TestUsers.MEETING_ORGANISER_ID, at(monday, "00:00"), at(monday.plusDays(1), "00:00")))
                .isEmpty();

        assertThat(BookingAccess.roleOf(booking, TestUsers.MEETING_ORGANISER_ID)).isEqualTo(BookingRole.ORGANISER);
        assertThat(BookingAccess.roleOf(booking, TestUsers.MEETING_BOB_ID)).isEqualTo(BookingRole.INVITED);
        assertThat(BookingAccess.roleOf(booking, TestUsers.MEETING_ANA_ID)).isNull();
        assertThat(BookingAccess.canManage(booking, TestUsers.MEETING_ORGANISER_ID, false)).isTrue();
        assertThat(BookingAccess.canManage(booking, TestUsers.MEETING_BOB_ID, false)).isFalse();
        assertThat(BookingAccess.canManage(booking, TestUsers.MEETING_ADMIN_ID, true)).isTrue();
    }
}
