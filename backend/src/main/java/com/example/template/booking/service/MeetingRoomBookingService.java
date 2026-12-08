package com.example.template.booking.service;

import com.example.template.booking.dto.BookingResponse;
import com.example.template.booking.dto.BookingRole;
import com.example.template.booking.dto.BookingType;
import com.example.template.booking.dto.CreateBookingRequest;
import com.example.template.booking.dto.DeskBookingMode;
import com.example.template.booking.dto.MeetingRoomBookingRequest;
import com.example.template.booking.dto.MeetingRoomBookingResponse;
import com.example.template.booking.repository.ResourceBlockRepository;
import com.example.template.booking.service.DeskSlotResolver.LocalSlot;
import com.example.template.building.dto.BuildingSchedule;
import com.example.template.building.dto.OpeningHoursDto;
import com.example.template.building.service.BuildingScheduleService;
import com.example.template.resource.dto.ResourceType;
import com.example.template.resource.model.Resource;
import com.example.template.resource.repository.ResourceRepository;
import com.example.template.shared.error.ApiException;
import com.example.template.shared.error.ErrorCode;
import com.example.template.user.dto.UserSummary;
import com.example.template.user.model.User;
import com.example.template.user.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The meeting room booking flow (E5.T4): a meeting with a title, an optional description and
 * attendees, for a custom time range in the building's opening hours and time zone.
 *
 * <p>The checks run in this order: the resource exists and is a meeting room; the date is at most
 * {@code app.booking.desk.max-days-ahead} days ahead; the range sits on the 15-minute grid inside
 * the opening hours and has not begun; every attendee is a known, active user; the room seats the
 * attendees plus the organiser; it is not blocked or out of service; then {@link
 * BookingService#create} rejects an overlapping booking of the room (409 BOOKING_CONFLICT) under
 * the room's lock.
 *
 * <p>Attendees are deduplicated and the organiser is dropped from them: they are counted once,
 * as the organiser. Unlike desks, there is no one-per-user rule: a user may organise or attend
 * overlapping meetings.
 *
 * <p>TODO(E8.T5): the booking rules (maximum duration, per-user limits, how far ahead) go between
 * the past check and the attendee check, as in {@link DeskBookingService}.
 */
@Service
public class MeetingRoomBookingService {

    private final ResourceRepository resourceRepository;
    private final UserRepository userRepository;
    private final BuildingScheduleService buildingScheduleService;
    private final ResourceBlockRepository resourceBlockRepository;
    private final BookingService bookingService;
    private final DeskBookingProperties properties;
    private final Clock clock;

    public MeetingRoomBookingService(
            ResourceRepository resourceRepository,
            UserRepository userRepository,
            BuildingScheduleService buildingScheduleService,
            ResourceBlockRepository resourceBlockRepository,
            BookingService bookingService,
            DeskBookingProperties properties,
            Clock clock) {
        this.resourceRepository = resourceRepository;
        this.userRepository = userRepository;
        this.buildingScheduleService = buildingScheduleService;
        this.resourceBlockRepository = resourceBlockRepository;
        this.bookingService = bookingService;
        this.properties = properties;
        this.clock = clock;
    }

    /**
     * Books the room for {@code organiserId} as CONFIRMED.
     *
     * @throws ApiException RESOURCE_NOT_FOUND; RESOURCE_NOT_BOOKABLE unless it is a meeting room;
     *     BOOKING_TOO_FAR_AHEAD; OUTSIDE_OPENING_HOURS, INVALID_TIME_RANGE or VALIDATION_FAILED for
     *     the time range; BOOKING_IN_PAST if the start has passed; ATTENDEE_NOT_FOUND for an id that
     *     is not a user; ATTENDEE_INACTIVE for a deactivated one; ROOM_CAPACITY_EXCEEDED if the
     *     attendees plus the organiser do not fit; RESOURCE_UNAVAILABLE if the room is blocked, in
     *     MAINTENANCE, or RESTRICTED and the organiser is not an admin; BOOKING_CONFLICT if the room
     *     is taken
     */
    @Transactional
    public MeetingRoomBookingResponse book(UUID organiserId, MeetingRoomBookingRequest request) {
        Resource room = resourceRepository
                .findById(request.resourceId())
                .orElseThrow(() -> new ApiException(ErrorCode.RESOURCE_NOT_FOUND));
        if (room.getType() != ResourceType.MEETING_ROOM) {
            throw new ApiException(
                    ErrorCode.RESOURCE_NOT_BOOKABLE,
                    "A " + room.getType().noun() + " is booked through the desk booking flow");
        }

        BuildingSchedule schedule = buildingScheduleService.forFloor(room.getFloorId());
        ZoneId zone = schedule.zone();
        DeskBookingService.requireWithinHorizon(
                request.date(), LocalDate.now(clock.withZone(zone)), properties.maxDaysAhead());
        OpeningHoursDto hours = schedule.hoursOn(request.date().getDayOfWeek());
        LocalSlot slot = DeskSlotResolver.resolve(
                DeskBookingMode.CUSTOM,
                hours.opensAt(),
                hours.closesAt(),
                properties.halfDaySplit(),
                request.startTime(),
                request.endTime());
        Instant startsAt = DeskBookingService.toInstant(request.date(), slot.start(), zone, true);
        Instant endsAt = DeskBookingService.toInstant(request.date(), slot.end(), zone, true);
        DeskBookingService.notInPast(DeskBookingMode.CUSTOM, startsAt, endsAt, clock.instant());

        Set<UUID> attendeeIds = attendeeIds(organiserId, request.attendeeIds());
        List<User> attendees = requireActiveUsers(attendeeIds);
        requireSeats(room, attendeeIds.size());
        requireNotBlocked(room, startsAt, endsAt);

        BookingResponse booking = bookingService.create(
                organiserId,
                new CreateBookingRequest(
                        room.requireId(),
                        BookingType.MEETING_ROOM,
                        startsAt,
                        endsAt,
                        request.title(),
                        request.description(),
                        List.copyOf(attendeeIds)));
        return new MeetingRoomBookingResponse(
                booking,
                zone.getId(),
                request.date(),
                slot.start(),
                slot.end(),
                summaries(attendees),
                BookingRole.ORGANISER);
    }

    /** Each invited colleague once, in the order given, without the organiser. */
    static Set<UUID> attendeeIds(UUID organiserId, @Nullable Collection<UUID> requested) {
        var ids = new LinkedHashSet<UUID>();
        if (requested != null) {
            requested.stream().filter(Objects::nonNull).forEach(ids::add);
        }
        ids.remove(organiserId);
        return ids;
    }

    /**
     * Everyone in the meeting needs a seat: the attendees plus the organiser.
     *
     * @throws ApiException ROOM_CAPACITY_EXCEEDED
     */
    static void requireSeats(Resource room, int attendeeCount) {
        int people = attendeeCount + 1;
        if (people > room.getCapacity()) {
            throw new ApiException(
                    ErrorCode.ROOM_CAPACITY_EXCEEDED,
                    room.getName() + " seats " + room.getCapacity() + ", but this meeting has " + people
                            + " people with the organiser");
        }
    }

    /**
     * The attendees as users, each known and active.
     *
     * @throws ApiException ATTENDEE_NOT_FOUND for an id that is no user; ATTENDEE_INACTIVE for a
     *     deactivated user, who could not see the invitation
     */
    private List<User> requireActiveUsers(Set<UUID> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        Map<UUID, User> found = userRepository.findAllById(ids).stream()
                .collect(Collectors.toMap(User::requireId, Function.identity()));
        if (found.size() != ids.size()) {
            throw new ApiException(ErrorCode.ATTENDEE_NOT_FOUND);
        }
        List<String> inactive = found.values().stream()
                .filter(user -> !user.isActive())
                .map(User::getEmail)
                .sorted()
                .toList();
        if (!inactive.isEmpty()) {
            throw new ApiException(
                    ErrorCode.ATTENDEE_INACTIVE, "Deactivated users cannot be invited: " + String.join(", ", inactive));
        }
        return new ArrayList<>(found.values());
    }

    /** Admin blocks only: the status (and who may book a RESTRICTED room) is checked by BookingService. */
    private void requireNotBlocked(Resource room, Instant startsAt, Instant endsAt) {
        if (resourceBlockRepository.existsOverlapping(room.requireId(), startsAt, endsAt)) {
            throw new ApiException(ErrorCode.RESOURCE_UNAVAILABLE, "This meeting room is not available at this time");
        }
    }

    /** By last name, then first name, then e-mail; a missing name sorts last. */
    static List<UserSummary> summaries(Collection<User> users) {
        Comparator<String> names = Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER);
        return users.stream()
                .map(user -> new UserSummary(user.requireId(), user.getFirstName(), user.getLastName(), user.getEmail()))
                .sorted(Comparator.comparing(UserSummary::lastName, names)
                        .thenComparing(UserSummary::firstName, names)
                        .thenComparing(UserSummary::email))
                .toList();
    }
}
