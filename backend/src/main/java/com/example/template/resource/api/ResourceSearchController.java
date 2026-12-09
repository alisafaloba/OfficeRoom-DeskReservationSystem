package com.example.template.resource.api;

import com.example.template.resource.dto.ResourceSearchResult;
import com.example.template.resource.dto.ResourceType;
import com.example.template.resource.service.ResourceSearchService;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.data.web.PagedModel;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Search across buildings and floors for free, bookable resources matching capacity, equipment and
 * location filters.
 */
@RestController
@RequestMapping("/api/v{version}/resources/search")
public class ResourceSearchController {

    private final ResourceSearchService resourceSearchService;

    public ResourceSearchController(ResourceSearchService resourceSearchService) {
        this.resourceSearchService = resourceSearchService;
    }

    /**
     * Searches for bookable, {@code AVAILABLE} resources that are free for the entire half-open
     * range {@code [from, to)} (ISO-8601 UTC instants, at most 31 days).
     */
    @GetMapping(version = "1")
    @PreAuthorize("isAuthenticated()")
    public PagedModel<ResourceSearchResult> search(
            @RequestParam Instant from,
            @RequestParam Instant to,
            @RequestParam(required = false) @Nullable ResourceType type,
            @RequestParam(required = false) @Nullable Integer minCapacity,
            @RequestParam(required = false) @Nullable List<UUID> equipmentIds,
            @RequestParam(required = false) @Nullable UUID buildingId,
            @RequestParam(required = false) @Nullable UUID floorId,
            @PageableDefault(size = 20) Pageable pageable) {
        return resourceSearchService.search(
                from, to, type, minCapacity, equipmentIds, buildingId, floorId, pageable);
    }
}
