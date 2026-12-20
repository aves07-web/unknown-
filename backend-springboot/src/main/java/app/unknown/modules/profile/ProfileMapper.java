package app.unknown.modules.profile;

import app.unknown.modules.profile.ProfileDtos.PrivacySettingsDto;
import app.unknown.modules.profile.ProfileDtos.ProfilePhotoDto;
import app.unknown.modules.profile.ProfileDtos.ProfilePromptDto;
import app.unknown.modules.profile.ProfileDtos.PublicProfileDto;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

@Component
public class ProfileMapper {

    public PrivacySettingsDto toPrivacySettings(Map<String, Object> raw) {
        if (raw == null) {
            return PrivacySettingsDto.defaults();
        }
        return new PrivacySettingsDto(
                boolVal(raw.get("discoveryVisible"), true),
                strVal(raw.get("photoVisibility"), "PUBLIC"),
                boolVal(raw.get("anonymousQueueEnabled"), true),
                boolVal(raw.get("showCityArea"), true),
                boolVal(raw.get("readReceiptsEnabled"), true),
                strVal(raw.get("preferredLocale"), "en"));
    }

    public PublicProfileDto toPublicProfile(
            ProfileEntity entity,
            List<InterestEntity> interests,
            List<UserPhotoEntity> photos,
            boolean isOwner,
            boolean isMatched) {

        PrivacySettingsDto visibility = toPrivacySettings(entity.getVisibilitySettings());

        List<ProfilePromptDto> promptDtos = entity.getPrompts() == null
                ? List.of()
                : entity.getPrompts().stream()
                        .map(m -> new ProfilePromptDto(
                                m.getOrDefault("promptId", "p1"),
                                m.getOrDefault("questionKey", ""),
                                m.getOrDefault("answer", "")))
                        .toList();

        boolean hidePhotosForViewer = !isOwner && (entity.isPhotosHidden()
                || ("MATCHED_ONLY".equals(visibility.photoVisibility()) && !isMatched));

        List<ProfilePhotoDto> visiblePhotos = hidePhotosForViewer
                ? List.of()
                : photos.stream()
                        .filter(p -> isOwner || "APPROVED".equals(p.getModerationStatus()))
                        .map(p -> new ProfilePhotoDto(
                                p.getId().toString(),
                                p.getPublicUrl(),
                                p.getOrderIndex(),
                                p.getModerationStatus(),
                                p.getRejectionReason(),
                                p.getUploadedAt().toString()))
                        .toList();

        List<String> photoUrls = visiblePhotos.stream().map(ProfilePhotoDto::url).toList();
        String visibleArea = (isOwner || visibility.showCityArea()) ? entity.getArea() : null;

        return new PublicProfileDto(
                entity.getId().toString(),
                entity.getDisplayName(),
                entity.getAge(),
                entity.getGender(),
                entity.getInterestedIn(),
                entity.getCity(),
                visibleArea,
                entity.getBio(),
                interests.stream().map(InterestEntity::getTag).toList(),
                promptDtos,
                visiblePhotos,
                photoUrls,
                entity.getLanguages() != null ? entity.getLanguages() : List.of("en"),
                visibility,
                true,
                entity.getLastActiveBucket());
    }

    private boolean boolVal(Object v, boolean def) {
        return v instanceof Boolean b ? b : def;
    }

    private String strVal(Object v, String def) {
        return v instanceof String s && !s.isBlank() ? s : def;
    }
}
