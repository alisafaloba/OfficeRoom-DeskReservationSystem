package com.example.template.integration.support;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.resttestclient.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import tools.jackson.databind.JsonNode;

/** HTTP-level access to the meeting room booking endpoint with bearer authentication. */
public class MeetingRoomBookingApiClient {

    private final TestRestTemplate restTemplate;

    public MeetingRoomBookingApiClient(TestRestTemplate restTemplate) {
        this.restTemplate = restTemplate;
    }

    /** A request body; a {@code null} description or attendee list is left out. */
    public static Map<String, Object> body(
            String resourceId,
            String date,
            String startTime,
            String endTime,
            String title,
            @Nullable String description,
            @Nullable List<UUID> attendeeIds) {
        var body = new HashMap<String, Object>();
        body.put("resourceId", resourceId);
        body.put("date", date);
        body.put("startTime", startTime);
        body.put("endTime", endTime);
        body.put("title", title);
        if (description != null) {
            body.put("description", description);
        }
        if (attendeeIds != null) {
            body.put("attendeeIds", attendeeIds.stream().map(UUID::toString).toList());
        }
        return body;
    }

    public ResponseEntity<JsonNode> book(@Nullable String accessToken, Map<String, Object> body) {
        var headers = new HttpHeaders();
        if (accessToken != null) {
            headers.setBearerAuth(accessToken);
        }
        headers.setContentType(MediaType.APPLICATION_JSON);
        return restTemplate.exchange(
                "/api/v1/bookings/meeting-room", HttpMethod.POST, new HttpEntity<>(body, headers), JsonNode.class);
    }
}
