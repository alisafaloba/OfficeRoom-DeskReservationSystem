package com.example.template.resource.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.example.template.booking.dto.BookingStatus;
import com.example.template.resource.dto.EquipmentResponse;
import com.example.template.resource.dto.ResourceStatus;
import com.example.template.resource.dto.ResourceType;
import com.example.template.resource.repository.ResourceEquipmentRow;
import com.example.template.resource.repository.ResourceRepository;
import com.example.template.resource.repository.ResourceSearchRow;
import com.example.template.shared.error.ApiException;
import com.example.template.shared.error.ErrorCode;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;

@DisplayName("ResourceSearchService")
class ResourceSearchServiceTest {

    private static final Instant FROM = Instant.parse("2026-12-10T08:00:00Z");
    private static final Instant TO = Instant.parse("2026-12-10T17:00:00Z");

    private ResourceRepository resourceRepository;
    private ResourceSearchService service;

    @BeforeEach
    void setUp() {
        resourceRepository = mock(ResourceRepository.class);
        service = new ResourceSearchService(resourceRepository);
    }

    @Test
    @DisplayName("rejects a range where from is not before to")
    void search_fromNotBeforeTo_throwsInvalidTimeRange() {
        assertThatThrownBy(() -> service.search(FROM, FROM, null, null, null, null, null, PageRequest.of(0, 20)))
                .isInstanceOf(ApiException.class)
                .extracting("errorCode")
                .isEqualTo(ErrorCode.INVALID_TIME_RANGE);

        assertThatThrownBy(() -> service.search(TO, FROM, null, null, null, null, null, PageRequest.of(0, 20)))
                .isInstanceOf(ApiException.class)
                .extracting("errorCode")
                .isEqualTo(ErrorCode.INVALID_TIME_RANGE);

        verifyNoInteractions(resourceRepository);
    }

    @Test
    @DisplayName("rejects a range longer than 31 days")
    void search_rangeOver31Days_throwsInvalidTimeRange() {
        Instant tooFar = FROM.plusSeconds(31L * 24 * 3600 + 1);

        assertThatThrownBy(() -> service.search(FROM, tooFar, null, null, null, null, null, PageRequest.of(0, 20)))
                .isInstanceOf(ApiException.class)
                .extracting("errorCode")
                .isEqualTo(ErrorCode.INVALID_TIME_RANGE);

        verifyNoInteractions(resourceRepository);
    }

    @Test
    @DisplayName("rejects minCapacity less than 1")
    void search_minCapacityBelowOne_throwsValidationFailed() {
        assertThatThrownBy(() -> service.search(FROM, TO, null, 0, null, null, null, PageRequest.of(0, 20)))
                .isInstanceOf(ApiException.class)
                .extracting("errorCode")
                .isEqualTo(ErrorCode.VALIDATION_FAILED);

        verifyNoInteractions(resourceRepository);
    }

    @Test
    @DisplayName("returns an empty page immediately when asked for a non-bookable type")
    void search_nonBookableType_returnsEmptyWithoutQuerying() {
        var result = service.search(
                FROM, TO, ResourceType.BREAK_ROOM, null, null, null, null, PageRequest.of(0, 20));

        assertThat(result.getContent()).isEmpty();
        assertThat(result.getMetadata().totalElements()).isZero();
        verifyNoInteractions(resourceRepository);
    }

    @Test
    @DisplayName("deduplicates equipment ids, clamps page size, strips client sort and attaches equipment")
    void search_withDuplicateEquipment_deduplicatesAndMapsResults() {
        UUID eq1 = UUID.randomUUID();
        UUID eq2 = UUID.randomUUID();
        UUID resourceId = UUID.randomUUID();
        UUID buildingId = UUID.randomUUID();
        UUID floorId = UUID.randomUUID();

        var row = new ResourceSearchRow(
                resourceId,
                "Room Alpha",
                ResourceType.MEETING_ROOM,
                10,
                "Corner room",
                buildingId,
                "HQ",
                "Europe/Bucharest",
                floorId,
                "Floor 2",
                2);

        when(resourceRepository.searchAvailableWithEquipment(
                        eq(FROM),
                        eq(TO),
                        eq(ResourceStatus.AVAILABLE),
                        eq(ResourceSearchService.BOOKABLE_TYPES),
                        eq(BookingStatus.OCCUPYING),
                        eq(ResourceType.MEETING_ROOM),
                        eq(6),
                        eq(buildingId),
                        eq(floorId),
                        eq(Set.of(eq1, eq2)),
                        eq(2L),
                        any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(row), PageRequest.of(0, ResourceSearchService.MAX_PAGE_SIZE), 1));
        when(resourceRepository.findEquipmentRowsByResourceIds(List.of(resourceId)))
                .thenReturn(List.of(
                        new ResourceEquipmentRow(resourceId, eq1, "Monitor"),
                        new ResourceEquipmentRow(resourceId, eq2, "Projector")));

        var clientPageable = PageRequest.of(0, 500, Sort.by("name").descending());
        var result = service.search(
                FROM,
                TO,
                ResourceType.MEETING_ROOM,
                6,
                List.of(eq1, eq2, eq1),
                buildingId,
                floorId,
                clientPageable);

        var pageableCaptor = ArgumentCaptor.forClass(Pageable.class);
        verify(resourceRepository)
                .searchAvailableWithEquipment(
                        any(),
                        any(),
                        eq(ResourceStatus.AVAILABLE),
                        anyCollection(),
                        anyCollection(),
                        any(),
                        any(),
                        any(),
                        any(),
                        anyCollection(),
                        eq(2L),
                        pageableCaptor.capture());
        assertThat(pageableCaptor.getValue().getPageSize()).isEqualTo(ResourceSearchService.MAX_PAGE_SIZE);
        assertThat(pageableCaptor.getValue().getSort().isUnsorted()).isTrue();

        assertThat(result.getContent()).hasSize(1);
        var item = result.getContent().getFirst();
        assertThat(item.id()).isEqualTo(resourceId);
        assertThat(item.name()).isEqualTo("Room Alpha");
        assertThat(item.buildingName()).isEqualTo("HQ");
        assertThat(item.floorName()).isEqualTo("Floor 2");
        assertThat(item.equipment())
                .containsExactly(new EquipmentResponse(eq1, "Monitor"), new EquipmentResponse(eq2, "Projector"));
    }
}
