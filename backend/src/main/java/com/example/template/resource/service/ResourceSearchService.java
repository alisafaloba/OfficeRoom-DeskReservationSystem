package com.example.template.resource.service;

import com.example.template.booking.dto.BookingStatus;
import com.example.template.resource.dto.EquipmentResponse;
import com.example.template.resource.dto.ResourceSearchResult;
import com.example.template.resource.dto.ResourceStatus;
import com.example.template.resource.dto.ResourceType;
import com.example.template.resource.repository.ResourceEquipmentRow;
import com.example.template.resource.repository.ResourceRepository;
import com.example.template.resource.repository.ResourceSearchRow;
import com.example.template.shared.error.ApiException;
import com.example.template.shared.error.ErrorCode;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PagedModel;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Searches across buildings and floors for bookable, {@code AVAILABLE} resources that are free for
 * the whole requested half-open time range {@code [from, to)}.
 *
 * <p>Pagination and sorting (building, floor, resource name) happen in the database, and equipment
 * is batch-loaded in one extra query for only the current page, keeping query count constant and
 * response times well under 1 second even with hundreds of resources and 10,000+ bookings.
 */
@Service
public class ResourceSearchService {

    /** Maximum range one search may ask for; matches {@code AvailabilityService}. */
    static final Duration MAX_RANGE = Duration.ofDays(31);

    /** Upper bound on page size so a single call cannot pull an unbounded result set. */
    static final int MAX_PAGE_SIZE = 100;

    static final Set<ResourceType> BOOKABLE_TYPES = Arrays.stream(ResourceType.values())
            .filter(ResourceType::isBookable)
            .collect(Collectors.toUnmodifiableSet());

    private final ResourceRepository resourceRepository;

    public ResourceSearchService(ResourceRepository resourceRepository) {
        this.resourceRepository = resourceRepository;
    }

    /**
     * Returns one page of free, bookable, {@code AVAILABLE} resources matching all supplied
     * filters, sorted by building name, floor order/number and resource name.
     *
     * @throws ApiException INVALID_TIME_RANGE if {@code from} is not before {@code to} or the
     *     range exceeds 31 days; VALIDATION_FAILED if {@code minCapacity} is less than 1
     */
    @Transactional(readOnly = true)
    public PagedModel<ResourceSearchResult> search(
            Instant from,
            Instant to,
            @Nullable ResourceType type,
            @Nullable Integer minCapacity,
            @Nullable Collection<UUID> equipmentIds,
            @Nullable UUID buildingId,
            @Nullable UUID floorId,
            Pageable pageable) {
        requireValidRange(from, to);
        if (minCapacity != null && minCapacity < 1) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "'minCapacity' must be at least 1");
        }

        // Strip any client-supplied sort so the fixed building -> floor -> name order in JPQL applies.
        int pageSize = Math.clamp(pageable.getPageSize(), 1, MAX_PAGE_SIZE);
        Pageable pageRequest = PageRequest.of(Math.max(pageable.getPageNumber(), 0), pageSize);

        // Non-bookable types (e.g. BREAK_ROOM) are always excluded.
        if (type != null && !type.isBookable()) {
            return new PagedModel<>(Page.empty(pageRequest));
        }

        Set<UUID> distinctEquipment = equipmentIds == null
                ? Set.of()
                : equipmentIds.stream().filter(id -> id != null).collect(Collectors.toCollection(LinkedHashSet::new));

        Page<ResourceSearchRow> page = distinctEquipment.isEmpty()
                ? resourceRepository.searchAvailable(
                        from,
                        to,
                        ResourceStatus.AVAILABLE,
                        BOOKABLE_TYPES,
                        BookingStatus.OCCUPYING,
                        type,
                        minCapacity,
                        buildingId,
                        floorId,
                        pageRequest)
                : resourceRepository.searchAvailableWithEquipment(
                        from,
                        to,
                        ResourceStatus.AVAILABLE,
                        BOOKABLE_TYPES,
                        BookingStatus.OCCUPYING,
                        type,
                        minCapacity,
                        buildingId,
                        floorId,
                        distinctEquipment,
                        distinctEquipment.size(),
                        pageRequest);

        if (page.isEmpty()) {
            return new PagedModel<>(page.map(row -> toResult(row, List.of())));
        }

        List<UUID> pageIds = page.getContent().stream().map(ResourceSearchRow::id).toList();
        Map<UUID, List<EquipmentResponse>> equipmentByResource =
                resourceRepository.findEquipmentRowsByResourceIds(pageIds).stream()
                        .collect(Collectors.groupingBy(
                                ResourceEquipmentRow::resourceId,
                                Collectors.mapping(
                                        row -> new EquipmentResponse(row.equipmentId(), row.equipmentName()),
                                        Collectors.toList())));

        return new PagedModel<>(page.map(
                row -> toResult(row, equipmentByResource.getOrDefault(row.id(), List.of()))));
    }

    static void requireValidRange(Instant from, Instant to) {
        if (!from.isBefore(to)) {
            throw new ApiException(ErrorCode.INVALID_TIME_RANGE, "'from' must be before 'to'");
        }
        if (Duration.between(from, to).compareTo(MAX_RANGE) > 0) {
            throw new ApiException(ErrorCode.INVALID_TIME_RANGE, "The range may span at most 31 days");
        }
    }

    private static ResourceSearchResult toResult(ResourceSearchRow row, List<EquipmentResponse> equipment) {
        return new ResourceSearchResult(
                row.id(),
                row.name(),
                row.type(),
                row.capacity(),
                row.notes(),
                row.buildingId(),
                row.buildingName(),
                row.buildingTimeZone(),
                row.floorId(),
                row.floorName(),
                row.floorNumber(),
                equipment);
    }
}
