package com.example.template.resource.repository;

import java.util.UUID;

/** Lightweight row for batch-loading equipment names of a page of resources. */
public record ResourceEquipmentRow(UUID resourceId, UUID equipmentId, String equipmentName) {}
