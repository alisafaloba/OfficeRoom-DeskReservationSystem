package com.example.template.resource.repository;

import com.example.template.resource.dto.ResourceType;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * Flat projection for paginated resource search queries. Equipment is loaded in a separate batch
 * query for only the current page so pagination happens in PostgreSQL without collection-fetch
 * in-memory paging.
 */
public record ResourceSearchRow(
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
        int floorNumber) {}
