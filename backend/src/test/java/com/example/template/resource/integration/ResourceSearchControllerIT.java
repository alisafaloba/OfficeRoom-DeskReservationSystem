package com.example.template.resource.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.template.integration.AbstractIntegrationTest;
import com.example.template.integration.support.AuthApiClient;
import com.example.template.integration.support.BuildingApiClient;
import com.example.template.integration.support.EquipmentApiClient;
import com.example.template.integration.support.FloorApiClient;
import com.example.template.integration.support.ResourceSearchApiClient;
import com.example.template.integration.support.ResourceSearchApiClient.Query;
import com.example.template.integration.support.TestUsers;
import com.github.database.rider.core.api.dataset.DataSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;

/**
 * End-to-end tests for {@code GET /api/v1/resources/search}: time-range availability, status and
 * block exclusion, type/capacity/equipment/location filters, sorting and pagination.
 */
@DataSet("datasets/availability-users.yml")
@DisplayName("Resource Search API")
class ResourceSearchControllerIT extends AbstractIntegrationTest {

    private static final String FROM = "2026-12-10T09:00:00Z";
    private static final String TO = "2026-12-10T12:00:00Z";

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private ResourceSearchApiClient searchApi;
    private BuildingApiClient buildingApi;
    private FloorApiClient floorApi;
    private EquipmentApiClient equipmentApi;
    private String adminToken;
    private String employeeToken;

    @BeforeEach
    void setUp() {
        var authApi = new AuthApiClient(restTemplate);
        searchApi = new ResourceSearchApiClient(restTemplate);
        buildingApi = new BuildingApiClient(restTemplate);
        floorApi = new FloorApiClient(restTemplate);
        equipmentApi = new EquipmentApiClient(restTemplate);
        adminToken = authApi.accessTokenFor(TestUsers.AVAILABILITY_ADMIN_EMAIL, TestUsers.PASSWORD);
        employeeToken = authApi.accessTokenFor(TestUsers.AVAILABILITY_ME_EMAIL, TestUsers.PASSWORD);
    }

    private String building(String name, String timeZone) {
        var response = buildingApi.create(adminToken, BuildingApiClient.body(name, timeZone));
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return bodyOf(response).get("id").asString();
    }

    private String floor(String buildingId, String name, int number) {
        var response = floorApi.create(adminToken, buildingId, FloorApiClient.body(name, number));
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return bodyOf(response).get("id").asString();
    }

    private String equipment(String name) {
        var response = equipmentApi.create(adminToken, EquipmentApiClient.body(name + " " + UUID.randomUUID()));
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return bodyOf(response).get("id").asString();
    }

    private UUID resource(String floorId, String name, String type, int capacity, String status) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO resources (id, created_at, updated_at, version, floor_id, name, type, capacity, status)"
                        + " VALUES (?, now(), now(), 0, ?, ?, ?, ?, ?)",
                id, UUID.fromString(floorId), name, type, capacity, status);
        return id;
    }

    private void attachEquipment(UUID resourceId, String... equipmentIds) {
        for (String eqId : equipmentIds) {
            jdbcTemplate.update(
                    "INSERT INTO resource_equipment (resource_id, equipment_id) VALUES (?, ?)",
                    resourceId, UUID.fromString(eqId));
        }
    }

    private void booking(UUID resourceId, String startsAt, String endsAt, String status) {
        jdbcTemplate.update(
                "INSERT INTO bookings (id, created_at, updated_at, version, resource_id, user_id, type,"
                        + " starts_at, ends_at, status) VALUES (?, now(), now(), 0, ?, ?, 'DESK', ?, ?, ?)",
                UUID.randomUUID(),
                resourceId,
                TestUsers.AVAILABILITY_COLLEAGUE_ID,
                Timestamp.from(Instant.parse(startsAt)),
                Timestamp.from(Instant.parse(endsAt)),
                status);
    }

    private void block(UUID resourceId, String startsAt, String endsAt) {
        jdbcTemplate.update(
                "INSERT INTO resource_blocks (id, created_at, updated_at, version, resource_id,"
                        + " starts_at, ends_at, reason) VALUES (?, now(), now(), 0, ?, ?, ?, 'Maintenance')",
                UUID.randomUUID(),
                resourceId,
                Timestamp.from(Instant.parse(startsAt)),
                Timestamp.from(Instant.parse(endsAt)));
    }

    private List<String> namesOf(JsonNode body) {
        var names = new ArrayList<String>();
        body.get("content").forEach(item -> names.add(item.get("name").asString()));
        return names;
    }

    @Test
    @DisplayName("requires authentication")
    void search_unauthenticated_returns401() {
        var response = searchApi.search(null, Query.range(FROM, TO));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    @DisplayName("validates time range and minCapacity")
    void search_invalidInputs_returns400() {
        var reversed = searchApi.search(employeeToken, Query.range(TO, FROM));
        assertThat(reversed.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(bodyOf(reversed).get("code").asString()).isEqualTo("INVALID_TIME_RANGE");

        var tooLong = searchApi.search(employeeToken, Query.range("2026-12-01T00:00:00Z", "2027-01-05T00:00:00Z"));
        assertThat(tooLong.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(bodyOf(tooLong).get("code").asString()).isEqualTo("INVALID_TIME_RANGE");

        var badCap = searchApi.search(employeeToken, Query.range(FROM, TO).minCapacity(0));
        assertThat(badCap.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(bodyOf(badCap).get("code").asString()).isEqualTo("VALIDATION_FAILED");
    }

    @Test
    @DisplayName("returns only free, AVAILABLE, unblocked, bookable resources for the entire range")
    void search_excludesBookedBlockedNonAvailableAndNonBookable() {
        String bId = building("AvailCheck " + UUID.randomUUID(), "Europe/Bucharest");
        String fId = floor(bId, "Floor 1", 1);

        UUID freeDesk = resource(fId, "Free Desk", "DESK", 1, "AVAILABLE");
        UUID touchingBefore = resource(fId, "Touching Before", "DESK", 1, "AVAILABLE");
        UUID touchingAfter = resource(fId, "Touching After", "DESK", 1, "AVAILABLE");
        UUID cancelledBookingDesk = resource(fId, "Cancelled Desk", "DESK", 1, "AVAILABLE");
        UUID completedBookingDesk = resource(fId, "Completed Desk", "DESK", 1, "AVAILABLE");
        UUID noShowBookingDesk = resource(fId, "NoShow Desk", "DESK", 1, "AVAILABLE");
        UUID blockedOutside = resource(fId, "Blocked Outside", "DESK", 1, "AVAILABLE");

        UUID partialOverlapConfirmed = resource(fId, "Partial Confirmed", "DESK", 1, "AVAILABLE");
        UUID partialOverlapCheckedIn = resource(fId, "Partial CheckedIn", "DESK", 1, "AVAILABLE");
        UUID blockedInside = resource(fId, "Blocked Inside", "DESK", 1, "AVAILABLE");
        resource(fId, "Maintenance Desk", "DESK", 1, "MAINTENANCE");
        resource(fId, "Restricted Desk", "DESK", 1, "RESTRICTED");
        resource(fId, "Kitchen", "BREAK_ROOM", 1, "AVAILABLE");

        // Touching boundaries do not overlap [09:00, 12:00).
        booking(touchingBefore, "2026-12-10T08:00:00Z", "2026-12-10T09:00:00Z", "CONFIRMED");
        booking(touchingAfter, "2026-12-10T12:00:00Z", "2026-12-10T14:00:00Z", "CONFIRMED");
        // Non-occupying statuses do not hold the resource.
        booking(cancelledBookingDesk, "2026-12-10T09:30:00Z", "2026-12-10T11:30:00Z", "CANCELLED");
        booking(completedBookingDesk, "2026-12-10T09:30:00Z", "2026-12-10T11:30:00Z", "COMPLETED");
        booking(noShowBookingDesk, "2026-12-10T09:30:00Z", "2026-12-10T11:30:00Z", "NO_SHOW");
        // Block ending exactly at FROM does not overlap.
        block(blockedOutside, "2026-12-10T07:00:00Z", "2026-12-10T09:00:00Z");

        // Any overlap disqualifies the resource for the whole range.
        booking(partialOverlapConfirmed, "2026-12-10T11:45:00Z", "2026-12-10T13:00:00Z", "CONFIRMED");
        booking(partialOverlapCheckedIn, "2026-12-10T08:00:00Z", "2026-12-10T09:15:00Z", "CHECKED_IN");
        block(blockedInside, "2026-12-10T10:00:00Z", "2026-12-10T10:30:00Z");

        // Strictly AVAILABLE for both employees and admins.
        for (String token : List.of(employeeToken, adminToken)) {
            var response = searchApi.search(token, Query.range(FROM, TO).buildingId(bId));
            assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
            assertThat(namesOf(bodyOf(response)))
                    .containsExactly(
                            "Blocked Outside",
                            "Cancelled Desk",
                            "Completed Desk",
                            "Free Desk",
                            "NoShow Desk",
                            "Touching After",
                            "Touching Before");
        }

        // Explicitly asking for BREAK_ROOM still returns empty.
        var breakRoomResponse = searchApi.search(
                employeeToken, Query.range(FROM, TO).buildingId(bId).type("BREAK_ROOM"));
        assertThat(breakRoomResponse.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(bodyOf(breakRoomResponse).get("content")).isEmpty();
        assertThat(freeDesk).isNotNull();
    }

    @Test
    @DisplayName("filters by type, minCapacity, equipment (all selected items), building and floor")
    void search_filtersByTypeCapacityEquipmentAndLocation() {
        String b1 = building("FilterA " + UUID.randomUUID(), "UTC");
        String b2 = building("FilterB " + UUID.randomUUID(), "UTC");
        String f1 = floor(b1, "First", 1);
        String f2 = floor(b1, "Second", 2);
        String f3 = floor(b2, "Ground", 0);

        String monitor = equipment("4K Monitor");
        String projector = equipment("Projector");
        String whiteboard = equipment("Whiteboard");

        UUID roomSmall = resource(f1, "Small Room", "MEETING_ROOM", 4, "AVAILABLE");
        attachEquipment(roomSmall, monitor, projector);

        UUID roomBigBoth = resource(f1, "Big Room", "MEETING_ROOM", 10, "AVAILABLE");
        attachEquipment(roomBigBoth, monitor, projector, whiteboard);

        UUID roomBigOnlyMonitor = resource(f2, "Monitor Only Room", "MEETING_ROOM", 12, "AVAILABLE");
        attachEquipment(roomBigOnlyMonitor, monitor);

        UUID deskWithBoth = resource(f1, "Power Desk", "DESK", 1, "AVAILABLE");
        attachEquipment(deskWithBoth, monitor, projector);

        UUID roomOtherBuilding = resource(f3, "Other Bldg Room", "MEETING_ROOM", 8, "AVAILABLE");
        attachEquipment(roomOtherBuilding, monitor, projector);

        // Equipment AND filter across both buildings (duplicate eq id handled safely).
        var eqResp = searchApi.search(
                employeeToken,
                Query.range(FROM, TO)
                        .type("MEETING_ROOM")
                        .minCapacity(6)
                        .equipmentIds(List.of(monitor, projector, monitor)));
        assertThat(eqResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        var items = bodyOf(eqResp).get("content");
        assertThat(namesOf(bodyOf(eqResp))).containsExactly("Big Room", "Other Bldg Room");
        assertThat(items.get(0).get("capacity").asInt()).isEqualTo(10);
        assertThat(items.get(0).get("equipment")).hasSize(3);

        // Narrow to building 1, floor 1.
        var floorResp = searchApi.search(
                employeeToken,
                Query.range(FROM, TO)
                        .buildingId(b1)
                        .floorId(f1)
                        .equipmentIds(List.of(monitor, projector)));
        assertThat(floorResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(namesOf(bodyOf(floorResp))).containsExactly("Big Room", "Power Desk", "Small Room");

        // Building 2 + floor from building 1 -> empty result.
        var mismatched = searchApi.search(
                employeeToken, Query.range(FROM, TO).buildingId(b2).floorId(f1));
        assertThat(mismatched.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(bodyOf(mismatched).get("content")).isEmpty();
    }

    @Test
    @DisplayName("sorts by building, floor and resource name and paginates accurately")
    void search_sortsAndPaginates() {
        String prefix = "Sort-" + UUID.randomUUID().toString().substring(0, 8) + "-";
        String bBeta = building(prefix + "Beta", "UTC");
        String bAlpha = building(prefix + "Alpha", "UTC");
        String fAlpha0 = floor(bAlpha, "Ground", 0);
        String fAlpha1 = floor(bAlpha, "Upper", 1);
        String fBeta0 = floor(bBeta, "Lobby", 0);

        String tag = equipment("SortTag");
        attachEquipment(resource(fBeta0, "Desk A", "DESK", 1, "AVAILABLE"), tag);
        attachEquipment(resource(fAlpha1, "Desk B", "DESK", 1, "AVAILABLE"), tag);
        attachEquipment(resource(fAlpha0, "Desk C", "DESK", 1, "AVAILABLE"), tag);
        attachEquipment(resource(fAlpha0, "Desk A", "DESK", 1, "AVAILABLE"), tag);
        attachEquipment(resource(fAlpha1, "Desk A", "DESK", 1, "AVAILABLE"), tag);

        var page0 = searchApi.search(
                employeeToken, Query.range(FROM, TO).equipmentIds(List.of(tag)).page(0, 2));
        assertThat(page0.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode body0 = bodyOf(page0);
        assertThat(body0.get("page").get("totalElements").asInt()).isEqualTo(5);
        assertThat(body0.get("page").get("totalPages").asInt()).isEqualTo(3);
        assertThat(namesOf(body0)).containsExactly("Desk A", "Desk C");
        assertThat(body0.get("content").get(0).get("buildingName").asString()).isEqualTo(prefix + "Alpha");
        assertThat(body0.get("content").get(0).get("floorName").asString()).isEqualTo("Ground");

        var page1 = searchApi.search(
                employeeToken, Query.range(FROM, TO).equipmentIds(List.of(tag)).page(1, 2));
        assertThat(namesOf(bodyOf(page1))).containsExactly("Desk A", "Desk B");
        assertThat(bodyOf(page1).get("content").get(0).get("floorName").asString()).isEqualTo("Upper");

        var page2 = searchApi.search(
                employeeToken, Query.range(FROM, TO).equipmentIds(List.of(tag)).page(2, 2));
        assertThat(namesOf(bodyOf(page2))).containsExactly("Desk A");
        assertThat(bodyOf(page2).get("content").get(0).get("buildingName").asString()).isEqualTo(prefix + "Beta");
    }
}
