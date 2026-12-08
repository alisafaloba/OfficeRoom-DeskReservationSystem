package com.example.template.user.mapper;

import com.example.template.user.dto.UserPreferences;
import com.example.template.user.dto.UserResponse;
import com.example.template.user.dto.UserSummary;
import com.example.template.user.model.User;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;

@Mapper
public interface UserMapper {

    /**
     * Maps the flat {@link User} entity to the {@link UserResponse} DTO, packaging the three
     * preference columns into the nested {@link UserPreferences} record.
     */
    @Mapping(
            target = "preferences",
            expression =
                    "java(new UserPreferences(user.getFavoriteDeskId(), user.getDefaultBuildingId(), user.getDefaultFloorId()))")
    UserResponse toResponse(User user);

    /** Only what colleagues may see of each other (attendee picker, E5.T4). */
    UserSummary toSummary(User user);
}
