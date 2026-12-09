package com.example.template.integration.support;

import java.util.List;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.resttestclient.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.web.util.UriComponentsBuilder;
import tools.jackson.databind.JsonNode;

/** HTTP-level access to {@code GET /api/v1/resources/search} with bearer authentication. */
public class ResourceSearchApiClient {

    private final TestRestTemplate restTemplate;

    public ResourceSearchApiClient(TestRestTemplate restTemplate) {
        this.restTemplate = restTemplate;
    }

    public ResponseEntity<JsonNode> search(@Nullable String accessToken, Query query) {
        var uri = UriComponentsBuilder.fromPath("/api/v1/resources/search");
        if (query.from != null) {
            uri.queryParam("from", query.from);
        }
        if (query.to != null) {
            uri.queryParam("to", query.to);
        }
        if (query.type != null) {
            uri.queryParam("type", query.type);
        }
        if (query.minCapacity != null) {
            uri.queryParam("minCapacity", query.minCapacity);
        }
        if (query.equipmentIds != null) {
            for (String eqId : query.equipmentIds) {
                uri.queryParam("equipmentIds", eqId);
            }
        }
        if (query.buildingId != null) {
            uri.queryParam("buildingId", query.buildingId);
        }
        if (query.floorId != null) {
            uri.queryParam("floorId", query.floorId);
        }
        if (query.page != null) {
            uri.queryParam("page", query.page);
        }
        if (query.size != null) {
            uri.queryParam("size", query.size);
        }
        var headers = new HttpHeaders();
        if (accessToken != null) {
            headers.setBearerAuth(accessToken);
        }
        return restTemplate.exchange(
                uri.build().toUriString(), HttpMethod.GET, new HttpEntity<>(headers), JsonNode.class);
    }

    public record Query(
            @Nullable String from,
            @Nullable String to,
            @Nullable String type,
            @Nullable Integer minCapacity,
            @Nullable List<String> equipmentIds,
            @Nullable String buildingId,
            @Nullable String floorId,
            @Nullable Integer page,
            @Nullable Integer size) {

        public static Query range(@Nullable String from, @Nullable String to) {
            return new Query(from, to, null, null, null, null, null, null, null);
        }

        public Query type(@Nullable String type) {
            return new Query(from, to, type, minCapacity, equipmentIds, buildingId, floorId, page, size);
        }

        public Query minCapacity(@Nullable Integer minCapacity) {
            return new Query(from, to, type, minCapacity, equipmentIds, buildingId, floorId, page, size);
        }

        public Query equipmentIds(@Nullable List<String> equipmentIds) {
            return new Query(from, to, type, minCapacity, equipmentIds, buildingId, floorId, page, size);
        }

        public Query buildingId(@Nullable String buildingId) {
            return new Query(from, to, type, minCapacity, equipmentIds, buildingId, floorId, page, size);
        }

        public Query floorId(@Nullable String floorId) {
            return new Query(from, to, type, minCapacity, equipmentIds, buildingId, floorId, page, size);
        }

        public Query page(int page, int size) {
            return new Query(from, to, type, minCapacity, equipmentIds, buildingId, floorId, page, size);
        }
    }
}
