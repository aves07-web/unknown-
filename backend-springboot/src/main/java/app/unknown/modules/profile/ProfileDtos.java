package app.unknown.modules.profile;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public final class ProfileDtos {

    private ProfileDtos() {}

    public record PrivacySettingsDto(
            boolean discoveryVisible,
            String photoVisibility,
            boolean anonymousQueueEnabled,
            boolean showCityArea,
            boolean readReceiptsEnabled,
            String preferredLocale) {

        public static PrivacySettingsDto defaults() {
            return new PrivacySettingsDto(true, "PUBLIC", true, true, true, "en");
        }
    }

    public record ProfilePromptDto(
            @NotBlank String promptId,
            @NotBlank String questionKey,
            @NotBlank @Size(max = 200) String answer) {}

    public record ProfilePhotoDto(
            String photoId,
            String url,
            int orderIndex,
            String moderationStatus,
            String rejectionReason,
            String uploadedAtIso) {}

    public record UploadedPhotoDto(
            String photoId,
            String url,
            int orderIndex,
            String moderationStatus,
            String rejectionReason,
            String uploadedAtIso) {}

    /**
     * PUBLIC_PROFILE DTO: never contains userId, email, phone, or exact dateOfBirth.
     */
    public record PublicProfileDto(
            String profileId,
            String displayName,
            int age,
            String gender,
            String interestedIn,
            String city,
            String area,
            String bio,
            List<String> interests,
            List<ProfilePromptDto> prompts,
            List<ProfilePhotoDto> photos,
            List<String> photoUrls,
            List<String> languages,
            PrivacySettingsDto visibilitySettings,
            boolean isVerified18Plus,
            String lastActiveBucket) {}

    public record DiscoveryPreferencesDto(
            @Min(18) @Max(99) int minAge,
            @Min(18) @Max(99) int maxAge,
            @NotBlank String interestedIn,
            @NotNull List<String> cities,
            boolean anonymousQueueEnabled) {}

    public record UpsertProfileRequest(
            @NotBlank @Size(min = 2, max = 40) String displayName,
            @NotBlank String gender,
            @NotBlank String interestedIn,
            @NotBlank String city,
            @Size(max = 60) String area,
            @Size(max = 300) String bio,
            @NotNull @Size(max = 10) List<String> interests,
            @NotNull @Size(max = 4) List<ProfilePromptDto> prompts,
            @NotNull @Size(min = 1, max = 3) List<String> languages) {}

    public record UpdatePrivacySettingsRequest(
            Boolean discoveryVisible,
            String photoVisibility,
            Boolean anonymousQueueEnabled,
            Boolean showCityArea,
            Boolean readReceiptsEnabled,
            String preferredLocale) {}

    public record UpdateLocaleRequest(@NotBlank String locale) {}
}
