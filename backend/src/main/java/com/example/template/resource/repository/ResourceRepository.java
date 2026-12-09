package com.example.template.resource.repository;

import com.example.template.booking.dto.BookingStatus;
import com.example.template.resource.dto.ResourceStatus;
import com.example.template.resource.dto.ResourceType;
import com.example.template.resource.model.Resource;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ResourceRepository extends JpaRepository<Resource, UUID> {

    /**
     * All resources of a floor matching optional type and equipment filters, ordered by name.
     * Fetches equipment eagerly in a single query via an entity graph to avoid N+1 queries.
     */
    @EntityGraph(attributePaths = "equipments")
    @Query("""
        SELECT r FROM Resource r
        WHERE r.floorId = :floorId
          AND (:type IS NULL OR r.type = :type)
          AND (:equipmentId IS NULL OR EXISTS (
                SELECT 1 FROM Resource r2 JOIN r2.equipments e
                WHERE r2 = r AND e.id = :equipmentId))
        ORDER BY r.name ASC
        """)
    List<Resource> findByFloorIdWithFilters(
            @Param("floorId") UUID floorId,
            @Param("type") @Nullable ResourceType type,
            @Param("equipmentId") @Nullable UUID equipmentId);

    /** All resources of a floor, ordered by name. */
    List<Resource> findByFloorIdOrderByNameAsc(UUID floorId);

    /** Finds the subset of given resource IDs having one of the specified statuses. */
    @Query("SELECT r.id FROM Resource r WHERE r.id IN :resourceIds AND r.status IN :statuses")
    Set<UUID> findIdsByIdInAndStatusIn(
            @Param("resourceIds") Collection<UUID> resourceIds,
            @Param("statuses") Collection<ResourceStatus> statuses);

    /** A resource that belongs to the given floor, or empty if the floor does not own it. */
    Optional<Resource> findByIdAndFloorId(UUID id, UUID floorId);

    /** Checks whether a resource with the given name already exists on the floor (case-insensitive). */
    boolean existsByFloorIdAndNameIgnoreCase(UUID floorId, String name);

    /** Checks whether another resource on the floor already uses the given name (case-insensitive). */
    boolean existsByFloorIdAndNameIgnoreCaseAndIdNot(UUID floorId, String name, UUID id);

    /**
     * Paginated search for bookable, AVAILABLE resources free for the whole half-open range
     * {@code [from, to)}, sorted by building, floor and resource name.
     */
    @Query(
            value = """
                SELECT new com.example.template.resource.repository.ResourceSearchRow(
                    r.id, r.name, r.type, r.capacity, r.notes,
                    b.id, b.name, b.timeZone,
                    f.id, f.name, f.number)
                FROM Resource r
                JOIN Floor f ON f.id = r.floorId
                JOIN Building b ON b.id = f.buildingId
                WHERE r.status = :availableStatus
                  AND r.type IN :bookableTypes
                  AND (:type IS NULL OR r.type = :type)
                  AND (:minCapacity IS NULL OR r.capacity >= :minCapacity)
                  AND (:buildingId IS NULL OR b.id = :buildingId)
                  AND (:floorId IS NULL OR f.id = :floorId)
                  AND NOT EXISTS (
                      SELECT 1 FROM Booking bk
                      WHERE bk.resourceId = r.id
                        AND bk.status IN :occupyingStatuses
                        AND bk.startsAt < :to
                        AND bk.endsAt > :from)
                  AND NOT EXISTS (
                      SELECT 1 FROM ResourceBlock rb
                      WHERE rb.resourceId = r.id
                        AND rb.startsAt < :to
                        AND rb.endsAt > :from)
                ORDER BY lower(b.name) ASC, b.name ASC, f.sortOrder ASC, f.number ASC,
                         lower(r.name) ASC, r.name ASC, r.id ASC
                """,
            countQuery = """
                SELECT COUNT(r.id)
                FROM Resource r
                JOIN Floor f ON f.id = r.floorId
                JOIN Building b ON b.id = f.buildingId
                WHERE r.status = :availableStatus
                  AND r.type IN :bookableTypes
                  AND (:type IS NULL OR r.type = :type)
                  AND (:minCapacity IS NULL OR r.capacity >= :minCapacity)
                  AND (:buildingId IS NULL OR b.id = :buildingId)
                  AND (:floorId IS NULL OR f.id = :floorId)
                  AND NOT EXISTS (
                      SELECT 1 FROM Booking bk
                      WHERE bk.resourceId = r.id
                        AND bk.status IN :occupyingStatuses
                        AND bk.startsAt < :to
                        AND bk.endsAt > :from)
                  AND NOT EXISTS (
                      SELECT 1 FROM ResourceBlock rb
                      WHERE rb.resourceId = r.id
                        AND rb.startsAt < :to
                        AND rb.endsAt > :from)
                """)
    Page<ResourceSearchRow> searchAvailable(
            @Param("from") Instant from,
            @Param("to") Instant to,
            @Param("availableStatus") ResourceStatus availableStatus,
            @Param("bookableTypes") Collection<ResourceType> bookableTypes,
            @Param("occupyingStatuses") Collection<BookingStatus> occupyingStatuses,
            @Param("type") @Nullable ResourceType type,
            @Param("minCapacity") @Nullable Integer minCapacity,
            @Param("buildingId") @Nullable UUID buildingId,
            @Param("floorId") @Nullable UUID floorId,
            Pageable pageable);

    /**
     * Same as {@link #searchAvailable}, additionally requiring the resource to have every
     * equipment item in {@code equipmentIds} (matched via {@code COUNT(DISTINCT e.id) = :equipmentCount}).
     */
    @Query(
            value = """
                SELECT new com.example.template.resource.repository.ResourceSearchRow(
                    r.id, r.name, r.type, r.capacity, r.notes,
                    b.id, b.name, b.timeZone,
                    f.id, f.name, f.number)
                FROM Resource r
                JOIN Floor f ON f.id = r.floorId
                JOIN Building b ON b.id = f.buildingId
                WHERE r.status = :availableStatus
                  AND r.type IN :bookableTypes
                  AND (:type IS NULL OR r.type = :type)
                  AND (:minCapacity IS NULL OR r.capacity >= :minCapacity)
                  AND (:buildingId IS NULL OR b.id = :buildingId)
                  AND (:floorId IS NULL OR f.id = :floorId)
                  AND NOT EXISTS (
                      SELECT 1 FROM Booking bk
                      WHERE bk.resourceId = r.id
                        AND bk.status IN :occupyingStatuses
                        AND bk.startsAt < :to
                        AND bk.endsAt > :from)
                  AND NOT EXISTS (
                      SELECT 1 FROM ResourceBlock rb
                      WHERE rb.resourceId = r.id
                        AND rb.startsAt < :to
                        AND rb.endsAt > :from)
                  AND (
                      SELECT COUNT(DISTINCT e.id)
                      FROM Resource r2 JOIN r2.equipments e
                      WHERE r2.id = r.id AND e.id IN :equipmentIds) = :equipmentCount
                ORDER BY lower(b.name) ASC, b.name ASC, f.sortOrder ASC, f.number ASC,
                         lower(r.name) ASC, r.name ASC, r.id ASC
                """,
            countQuery = """
                SELECT COUNT(r.id)
                FROM Resource r
                JOIN Floor f ON f.id = r.floorId
                JOIN Building b ON b.id = f.buildingId
                WHERE r.status = :availableStatus
                  AND r.type IN :bookableTypes
                  AND (:type IS NULL OR r.type = :type)
                  AND (:minCapacity IS NULL OR r.capacity >= :minCapacity)
                  AND (:buildingId IS NULL OR b.id = :buildingId)
                  AND (:floorId IS NULL OR f.id = :floorId)
                  AND NOT EXISTS (
                      SELECT 1 FROM Booking bk
                      WHERE bk.resourceId = r.id
                        AND bk.status IN :occupyingStatuses
                        AND bk.startsAt < :to
                        AND bk.endsAt > :from)
                  AND NOT EXISTS (
                      SELECT 1 FROM ResourceBlock rb
                      WHERE rb.resourceId = r.id
                        AND rb.startsAt < :to
                        AND rb.endsAt > :from)
                  AND (
                      SELECT COUNT(DISTINCT e.id)
                      FROM Resource r2 JOIN r2.equipments e
                      WHERE r2.id = r.id AND e.id IN :equipmentIds) = :equipmentCount
                """)
    Page<ResourceSearchRow> searchAvailableWithEquipment(
            @Param("from") Instant from,
            @Param("to") Instant to,
            @Param("availableStatus") ResourceStatus availableStatus,
            @Param("bookableTypes") Collection<ResourceType> bookableTypes,
            @Param("occupyingStatuses") Collection<BookingStatus> occupyingStatuses,
            @Param("type") @Nullable ResourceType type,
            @Param("minCapacity") @Nullable Integer minCapacity,
            @Param("buildingId") @Nullable UUID buildingId,
            @Param("floorId") @Nullable UUID floorId,
            @Param("equipmentIds") Collection<UUID> equipmentIds,
            @Param("equipmentCount") long equipmentCount,
            Pageable pageable);

    /** Batch-loads equipment items for one page of search results, ordered alphabetically by name. */
    @Query("""
        SELECT new com.example.template.resource.repository.ResourceEquipmentRow(r.id, e.id, e.name)
        FROM Resource r JOIN r.equipments e
        WHERE r.id IN :resourceIds
        ORDER BY e.name ASC
        """)
    List<ResourceEquipmentRow> findEquipmentRowsByResourceIds(@Param("resourceIds") Collection<UUID> resourceIds);
}
