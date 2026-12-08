package com.example.template.user.dto;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * The little every signed-in user may see of a colleague: enough to pick them as a meeting
 * attendee (E5.T4) and to show who is invited. No role, department or account state.
 */
public record UserSummary(UUID id, @Nullable String firstName, @Nullable String lastName, String email) {}
