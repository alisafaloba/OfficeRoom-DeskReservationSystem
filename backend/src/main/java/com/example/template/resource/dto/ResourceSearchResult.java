package com.example.template.resource.dto;

import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * One free resource returned by {@code GET /api/v1/resources/search} with its location,
 * capacity and equipment.
 */
public record ResourceSearchResult(
        UUID id,
        String name,
        ResourceType type,
        int capacity,
        @Nullable String notes,
        UUID buildingId,
        String buildingName,
        String buildingTimeZone,
        UUID floorId,
        String floorName,
        int floorNumber,
        List<EquipmentResponse> equipment) {}
