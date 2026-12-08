package com.example.template.booking.api;

import com.example.template.booking.dto.MeetingRoomBookingRequest;
import com.example.template.booking.dto.MeetingRoomBookingResponse;
import com.example.template.booking.service.MeetingRoomBookingService;
import com.example.template.shared.security.AuthPrincipal;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Meeting room booking (E5.T4): every signed-in user organises meetings in meeting rooms. */
@RestController
@RequestMapping("/api/v{version}/bookings/meeting-room")
public class MeetingRoomBookingController {

    private final MeetingRoomBookingService meetingRoomBookingService;

    public MeetingRoomBookingController(MeetingRoomBookingService meetingRoomBookingService) {
        this.meetingRoomBookingService = meetingRoomBookingService;
    }

    /** The date and times are in the building's time zone; see {@link MeetingRoomBookingRequest}. */
    @PostMapping(version = "1")
    @PreAuthorize("isAuthenticated()")
    @ResponseStatus(HttpStatus.CREATED)
    public MeetingRoomBookingResponse book(
            @Valid @RequestBody MeetingRoomBookingRequest request, @AuthenticationPrincipal AuthPrincipal principal) {
        return meetingRoomBookingService.book(principal.userId(), request);
    }
}
