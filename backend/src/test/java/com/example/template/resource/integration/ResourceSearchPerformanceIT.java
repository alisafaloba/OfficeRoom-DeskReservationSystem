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
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * Performance acceptance criterion: {@code GET /api/v1/resources/search} responds in under 1 second
 * with 300 resources and 10,000 bookings, measured over HTTP after one warm-up call.
 */
@DataSet("datasets/availability-users.yml")
@DisplayName("Resource Search API performance")
class ResourceSearchPerformanceIT extends AbstractIntegrationTest {

    private static final Logger log = LoggerFactory.getLogger(ResourceSearchPerformanceIT.class);

    private static final int RESOURCES = 300;
    private static final int BOOKINGS = 10_000;
    private static final Duration LIMIT = Duration.ofSeconds(1);

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    @DisplayName("answers in under 1 second for 300 resources and 10,000 bookings")
    void search_300Resources10000Bookings_under1Second() {
        var authApi = new AuthApiClient(restTemplate);
        String adminToken = authApi.accessTokenFor(TestUsers.AVAILABILITY_ADMIN_EMAIL, TestUsers.PASSWORD);
        String employeeToken = authApi.accessTokenFor(TestUsers.AVAILABILITY_ME_EMAIL, TestUsers.PASSWORD);
        var seeded = seedDataset(adminToken);
        var searchApi = new ResourceSearchApiClient(restTemplate);

        // Warm-up call
        searchApi.search(
                employeeToken,
                Query.range("2026-12-10T09:00:00Z", "2026-12-10T11:00:00Z")
                        .buildingId(seeded.buildingId())
                        .page(0, 20));

        // 1. Unfiltered search during busy hours (most resources booked or blocked, some free)
        long start1 = System.nanoTime();
        var busyResp = searchApi.search(
                employeeToken,
                Query.range("2026-12-10T17:00:00Z", "2026-12-10T19:00:00Z")
                        .buildingId(seeded.buildingId())
                        .page(0, 20));
        var elapsed1 = Duration.ofNanos(System.nanoTime() - start1);
        log.info("Resource search (building, 300 res / 10k bookings) answered in {} ms", elapsed1.toMillis());
        assertThat(busyResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(bodyOf(busyResp).get("content")).hasSize(20);
        assertThat(bodyOf(busyResp).get("page").get("totalElements").asInt()).isEqualTo(RESOURCES - 30);
        assertThat(elapsed1).isLessThan(LIMIT);

        // 2. Filtered search with type + minCapacity + multi-equipment across all buildings
        long start2 = System.nanoTime();
        var filteredResp = searchApi.search(
                employeeToken,
                Query.range("2026-12-10T17:00:00Z", "2026-12-10T19:00:00Z")
                        .type("MEETING_ROOM")
                        .minCapacity(4)
                        .equipmentIds(List.of(seeded.eq1(), seeded.eq2()))
                        .page(0, 20));
        var elapsed2 = Duration.ofNanos(System.nanoTime() - start2);
        log.info("Resource search (type+capacity+2 equipment) answered in {} ms", elapsed2.toMillis());
        assertThat(filteredResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(bodyOf(filteredResp).get("content")).isNotEmpty();
        assertThat(elapsed2).isLessThan(LIMIT);
    }

    private Seeded seedDataset(String adminToken) {
        var building = new BuildingApiClient(restTemplate)
                .create(adminToken, BuildingApiClient.body("SearchPerf " + UUID.randomUUID(), "UTC"));
        String buildingId = bodyOf(building).get("id").asString();

        var floorApi = new FloorApiClient(restTemplate);
        UUID floor0 = UUID.fromString(
                bodyOf(floorApi.create(adminToken, buildingId, FloorApiClient.body("Floor 0", 0)))
                        .get("id")
                        .asString());
        UUID floor1 = UUID.fromString(
                bodyOf(floorApi.create(adminToken, buildingId, FloorApiClient.body("Floor 1", 1)))
                        .get("id")
                        .asString());
        UUID floor2 = UUID.fromString(
                bodyOf(floorApi.create(adminToken, buildingId, FloorApiClient.body("Floor 2", 2)))
                        .get("id")
                        .asString());

        var eqApi = new EquipmentApiClient(restTemplate);
        String eq1 = bodyOf(eqApi.create(adminToken, EquipmentApiClient.body("PerfScreen " + UUID.randomUUID())))
                .get("id")
                .asString();
        String eq2 = bodyOf(eqApi.create(adminToken, EquipmentApiClient.body("PerfCamera " + UUID.randomUUID())))
                .get("id")
                .asString();

        // 300 resources split across 3 floors: every 5th is a MEETING_ROOM with capacity 8.
        jdbcTemplate.update(
                """
                INSERT INTO resources (id, created_at, updated_at, version, floor_id, name, type, capacity, status)
                SELECT gen_random_uuid(), now(), now(), 0,
                       CASE i % 3 WHEN 0 THEN ? WHEN 1 THEN ? ELSE ? END,
                       'Place ' || lpad(i::text, 3, '0'),
                       CASE WHEN i % 5 = 0 THEN 'MEETING_ROOM' ELSE 'DESK' END,
                       CASE WHEN i % 5 = 0 THEN 8 ELSE 1 END,
                       'AVAILABLE'
                FROM generate_series(1, ?) AS i
                """,
                floor0, floor1, floor2, RESOURCES);

        // Attach eq1 to half and both eq1+eq2 to every 5th resource (all meeting rooms).
        jdbcTemplate.update(
                """
                INSERT INTO resource_equipment (resource_id, equipment_id)
                SELECT id, ? FROM resources WHERE floor_id IN (?, ?, ?) AND (type = 'MEETING_ROOM' OR right(name, 1) IN ('0','2','4','6','8'))
                """,
                UUID.fromString(eq1), floor0, floor1, floor2);
        jdbcTemplate.update(
                """
                INSERT INTO resource_equipment (resource_id, equipment_id)
                SELECT id, ? FROM resources WHERE floor_id IN (?, ?, ?) AND type = 'MEETING_ROOM'
                """,
                UUID.fromString(eq2), floor0, floor1, floor2);

        // 10,000 non-overlapping 09:00-17:00 bookings across the 300 resources.
        jdbcTemplate.update(
                """
                WITH res AS (
                    SELECT id, row_number() OVER (ORDER BY name) - 1 AS n
                    FROM resources WHERE floor_id IN (?, ?, ?))
                INSERT INTO bookings (id, created_at, updated_at, version, resource_id, user_id, type, title,
                                      starts_at, ends_at, status)
                SELECT gen_random_uuid(), now(), now(), 0, res.id,
                       CASE WHEN i % 7 = 0 THEN ? ELSE ? END, 'DESK', NULL,
                       timestamptz '2026-12-01 09:00:00+00' + (i / ?) * interval '1 day',
                       timestamptz '2026-12-01 17:00:00+00' + (i / ?) * interval '1 day',
                       'CONFIRMED'
                FROM generate_series(0, ? - 1) AS i
                JOIN res ON res.n = i % ?
                """,
                floor0,
                floor1,
                floor2,
                TestUsers.AVAILABILITY_ME_ID,
                TestUsers.AVAILABILITY_COLLEAGUE_ID,
                RESOURCES,
                RESOURCES,
                BOOKINGS,
                RESOURCES);

        // 30 resources blocked on 2026-12-10 all day.
        jdbcTemplate.update(
                """
                INSERT INTO resource_blocks (id, created_at, updated_at, version, resource_id, starts_at, ends_at)
                SELECT gen_random_uuid(), now(), now(), 0, id,
                       timestamptz '2026-12-10 00:00:00+00', timestamptz '2026-12-11 00:00:00+00'
                FROM resources WHERE floor_id IN (?, ?, ?) ORDER BY name LIMIT 30
                """,
                floor0, floor1, floor2);

        jdbcTemplate.execute("ANALYZE resources");
        jdbcTemplate.execute("ANALYZE resource_equipment");
        jdbcTemplate.execute("ANALYZE bookings");
        jdbcTemplate.execute("ANALYZE resource_blocks");

        Integer bookingCount = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM bookings b JOIN resources r ON r.id = b.resource_id WHERE r.floor_id IN (?, ?, ?)",
                Integer.class,
                floor0, floor1, floor2);
        assertThat(bookingCount).isEqualTo(BOOKINGS);

        return new Seeded(buildingId, eq1, eq2);
    }

    private record Seeded(String buildingId, String eq1, String eq2) {}
}
