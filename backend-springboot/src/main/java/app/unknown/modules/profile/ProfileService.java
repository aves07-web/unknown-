package app.unknown.modules.profile;

import app.unknown.common.DomainErrorCode;
import app.unknown.common.DomainException;
import app.unknown.modules.identity.UserEntity;
import app.unknown.modules.identity.UserRepository;
import app.unknown.modules.profile.ProfileDtos.DiscoveryPreferencesDto;
import app.unknown.modules.profile.ProfileDtos.PrivacySettingsDto;
import app.unknown.modules.profile.ProfileDtos.PublicProfileDto;
import app.unknown.modules.profile.ProfileDtos.UpdatePrivacySettingsRequest;
import app.unknown.modules.profile.ProfileDtos.UploadedPhotoDto;
import app.unknown.modules.profile.ProfileDtos.UpsertProfileRequest;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import javax.imageio.ImageIO;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
public class ProfileService {

    private static final Set<String> GENDERS = Set.of("WOMAN", "MAN", "NON_BINARY");
    private static final Set<String> PREFERENCES = Set.of("WOMEN", "MEN", "EVERYONE");
    private static final Set<String> PHOTO_MIME = Set.of("image/webp", "image/jpeg");
    private static final long MAX_BYTES = 512 * 1024;
    private static final int MAX_IMAGE_DIMENSION = 2048;
    private static final Pattern EMAIL_OR_URL_PATTERN = Pattern.compile(
            "([a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,})|(https?://\\S+)|(www\\.\\S+)",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern PHONE_PATTERN = Pattern.compile("(\\+?\\d[\\d\\s\\-()]{6,}\\d)");

    private final ProfileRepository profileRepository;
    private final UserPreferenceRepository preferenceRepository;
    private final UserPhotoRepository photoRepository;
    private final InterestRepository interestRepository;
    private final UserRepository userRepository;
    private final ProfileMapper profileMapper;

    public ProfileService(
            ProfileRepository profileRepository,
            UserPreferenceRepository preferenceRepository,
            UserPhotoRepository photoRepository,
            InterestRepository interestRepository,
            UserRepository userRepository,
            ProfileMapper profileMapper) {
        this.profileRepository = profileRepository;
        this.preferenceRepository = preferenceRepository;
        this.photoRepository = photoRepository;
        this.interestRepository = interestRepository;
        this.userRepository = userRepository;
        this.profileMapper = profileMapper;
    }

    @Transactional(readOnly = true)
    public PublicProfileDto getOwnProfile(UUID userId) {
        return profileRepository.findByUserId(userId)
                .map(p -> loadDto(p, true, true))
                .orElse(null);
    }

    @Transactional(readOnly = true)
    public PublicProfileDto getPublicProfileById(UUID viewerUserId, UUID profileId) {
        ProfileEntity entity = profileRepository.findById(profileId)
                .orElseThrow(() -> new DomainException(DomainErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Profile not found."));
        UserEntity owner = userRepository.findById(entity.getUserId()).orElse(null);
        if (owner == null || !"ACTIVE".equals(owner.getStatus())) {
            throw new DomainException(DomainErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Profile not found.");
        }
        return loadDto(entity, entity.getUserId().equals(viewerUserId), false);
    }

    @Transactional
    public PublicProfileDto upsertOwnProfile(UUID userId, UpsertProfileRequest req) {
        ProfileEntity entity = profileRepository.findByUserId(userId)
                .orElseThrow(() -> new DomainException(DomainErrorCode.AGE_VERIFICATION_REQUIRED, HttpStatus.FORBIDDEN, "18+ verification required."));

        if (!GENDERS.contains(req.gender())) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Invalid gender.", "gender", null);
        }
        if (!PREFERENCES.contains(req.interestedIn())) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Invalid preference.", "interestedIn", null);
        }

        String cleanName = req.displayName().trim();
        String cleanBio = req.bio() != null ? req.bio().trim() : "";
        if (containsContactDetails(cleanName)) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Pseudonym cannot contain contact details or links.", "displayName", null);
        }
        if (containsContactDetails(cleanBio)) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Bio cannot contain phone numbers, email addresses, or external links.", "bio", null);
        }

        entity.setDisplayName(cleanName);
        entity.setGender(req.gender());
        entity.setInterestedIn(req.interestedIn());
        entity.setCity(req.city().trim());
        entity.setArea(req.area() != null && !req.area().isBlank() ? req.area().trim() : null);
        entity.setBio(cleanBio);
        entity.setPrompts(req.prompts().stream()
                .map(p -> Map.of("promptId", p.promptId(), "questionKey", p.questionKey(), "answer", p.answer().trim()))
                .toList());
        entity.setLanguages(req.languages());
        entity.setLastActiveBucket("RECENT");
        entity.setUpdatedAt(Instant.now());
        profileRepository.save(entity);

        interestRepository.deleteAllByProfileId(entity.getId());
        List<InterestEntity> tags = req.interests().stream()
                .map(String::trim)
                .filter(s -> !s.isBlank())
                .distinct()
                .limit(10)
                .map(tag -> new InterestEntity(UUID.randomUUID(), entity.getId(), tag))
                .toList();
        interestRepository.saveAll(tags);
        return loadDto(entity, true, true);
    }

    @Transactional(readOnly = true)
    public DiscoveryPreferencesDto getDiscoveryPreferences(UUID userId) {
        UserPreferenceEntity prefs = preferenceRepository.findById(userId)
                .orElseGet(() -> UserPreferenceEntity.defaultsFor(userId, Instant.now()));
        return new DiscoveryPreferencesDto(prefs.getMinAge(), prefs.getMaxAge(), prefs.getInterestedIn(), prefs.getCities(), prefs.isAnonymousQueueEnabled());
    }

    @Transactional
    public DiscoveryPreferencesDto updateDiscoveryPreferences(UUID userId, DiscoveryPreferencesDto req) {
        if (req.minAge() < 18 || req.maxAge() < req.minAge() || req.maxAge() > 99) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Age range must be 18–99.", "minAge", null);
        }
        UserPreferenceEntity prefs = preferenceRepository.findById(userId)
                .orElseGet(() -> UserPreferenceEntity.defaultsFor(userId, Instant.now()));
        prefs.setMinAge(req.minAge());
        prefs.setMaxAge(req.maxAge());
        prefs.setInterestedIn(req.interestedIn());
        prefs.setCities(req.cities());
        prefs.setAnonymousQueueEnabled(req.anonymousQueueEnabled());
        prefs.setUpdatedAt(Instant.now());
        preferenceRepository.save(prefs);
        return req;
    }

    @Transactional
    public PrivacySettingsDto updatePrivacySettings(UUID userId, UpdatePrivacySettingsRequest req) {
        ProfileEntity entity = profileRepository.findByUserId(userId)
                .orElseThrow(() -> new DomainException(DomainErrorCode.PROFILE_INCOMPLETE, HttpStatus.BAD_REQUEST, "Profile required."));
        Map<String, Object> next = new HashMap<>(entity.getVisibilitySettings());
        if (req.discoveryVisible() != null) next.put("discoveryVisible", req.discoveryVisible());
        if ("PUBLIC".equals(req.photoVisibility()) || "MATCHED_ONLY".equals(req.photoVisibility())) next.put("photoVisibility", req.photoVisibility());
        if (req.anonymousQueueEnabled() != null) next.put("anonymousQueueEnabled", req.anonymousQueueEnabled());
        if (req.showCityArea() != null) next.put("showCityArea", req.showCityArea());
        if (req.readReceiptsEnabled() != null) next.put("readReceiptsEnabled", req.readReceiptsEnabled());
        if ("en".equals(req.preferredLocale()) || "bn".equals(req.preferredLocale())) next.put("preferredLocale", req.preferredLocale());
        entity.setVisibilitySettings(next);
        entity.setUpdatedAt(Instant.now());
        profileRepository.save(entity);
        return profileMapper.toPrivacySettings(next);
    }

    @Transactional
    public UploadedPhotoDto uploadPhoto(UUID userId, MultipartFile file, int orderIndex) {
        if (orderIndex < 0 || orderIndex >= 6) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Invalid slot.", "orderIndex", null);
        }
        String mime = file.getContentType();
        if (mime == null || !PHOTO_MIME.contains(mime)) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Only WebP or JPEG supported.", "photo", null);
        }
        if (file.getSize() <= 0 || file.getSize() > MAX_BYTES) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Photo exceeds 512 KB.", "photo", null);
        }
        ProfileEntity entity = profileRepository.findByUserId(userId)
                .orElseThrow(() -> new DomainException(DomainErrorCode.PROFILE_INCOMPLETE, HttpStatus.BAD_REQUEST, "Profile required."));
        byte[] rawBytes;
        try {
            rawBytes = file.getBytes();
        } catch (IOException ex) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Unreadable photo.", "photo", null);
        }
        byte[] sanitizedBytes = sanitizeAndVerifyImageBytes(mime, rawBytes);
        photoRepository.deleteByProfileIdAndOrderIndex(entity.getId(), orderIndex);
        photoRepository.flush();
        UUID photoId = UUID.randomUUID();
        String key = "profiles/" + entity.getId() + "/" + photoId + ("image/webp".equals(mime) ? ".webp" : ".jpg");
        String url = "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(sanitizedBytes);
        UserPhotoEntity saved = photoRepository.save(new UserPhotoEntity(photoId, entity.getId(), key, url, orderIndex, "APPROVED", Instant.now()));
        return new UploadedPhotoDto(saved.getId().toString(), saved.getPublicUrl(), saved.getOrderIndex(), saved.getModerationStatus(), saved.getRejectionReason(), saved.getUploadedAt().toString());
    }

    private boolean containsContactDetails(String text) {
        return text != null && (EMAIL_OR_URL_PATTERN.matcher(text).find() || PHONE_PATTERN.matcher(text).find());
    }

    private byte[] sanitizeAndVerifyImageBytes(String mime, byte[] bytes) {
        if ("image/webp".equals(mime)) {
            boolean validWebp = bytes.length >= 12
                    && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                    && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P';
            if (!validWebp) {
                throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Invalid WebP image signature.", "photo", null);
            }
            return bytes;
        }
        boolean validJpeg = bytes.length >= 3
                && (bytes[0] & 0xFF) == 0xFF
                && (bytes[1] & 0xFF) == 0xD8
                && (bytes[2] & 0xFF) == 0xFF;
        if (!validJpeg) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Invalid JPEG image signature.", "photo", null);
        }
        try {
            BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(bytes));
            if (decoded == null
                    || decoded.getWidth() <= 0
                    || decoded.getHeight() <= 0
                    || decoded.getWidth() > MAX_IMAGE_DIMENSION
                    || decoded.getHeight() > MAX_IMAGE_DIMENSION) {
                throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Invalid or oversized JPEG image dimensions.", "photo", null);
            }
            BufferedImage cleanRgb = new BufferedImage(decoded.getWidth(), decoded.getHeight(), BufferedImage.TYPE_INT_RGB);
            var graphics = cleanRgb.createGraphics();
            try {
                graphics.drawImage(decoded, 0, 0, null);
            } finally {
                graphics.dispose();
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(cleanRgb, "jpg", out);
            return out.toByteArray();
        } catch (IOException ex) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Could not sanitize JPEG image.", "photo", null);
        }
    }

    @Transactional(readOnly = true)
    public UploadedPhotoDto refreshPhotoStatus(UUID userId, UUID photoId) {
        ProfileEntity entity = profileRepository.findByUserId(userId)
                .orElseThrow(() -> new DomainException(DomainErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Profile not found."));
        UserPhotoEntity photo = photoRepository.findByIdAndProfileId(photoId, entity.getId())
                .orElseThrow(() -> new DomainException(DomainErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Photo not found."));
        return new UploadedPhotoDto(photo.getId().toString(), photo.getPublicUrl(), photo.getOrderIndex(), photo.getModerationStatus(), photo.getRejectionReason(), photo.getUploadedAt().toString());
    }

    @Transactional
    public void deletePhoto(UUID userId, UUID photoId) {
        ProfileEntity entity = profileRepository.findByUserId(userId)
                .orElseThrow(() -> new DomainException(DomainErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Profile not found."));
        UserPhotoEntity photo = photoRepository.findByIdAndProfileId(photoId, entity.getId())
                .orElseThrow(() -> new DomainException(DomainErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Photo not found."));
        photoRepository.delete(photo);
    }

    @Transactional
    public void setPreferredLocale(UUID userId, String locale) {
        if (!"en".equals(locale) && !"bn".equals(locale)) {
            throw new DomainException(DomainErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, "Unsupported locale.", "locale", null);
        }
        profileRepository.findByUserId(userId).ifPresent(p -> {
            Map<String, Object> next = new HashMap<>(p.getVisibilitySettings());
            next.put("preferredLocale", locale);
            p.setVisibilitySettings(next);
            p.setUpdatedAt(Instant.now());
            profileRepository.save(p);
        });
    }

    public PublicProfileDto loadDto(ProfileEntity entity, boolean isOwner, boolean isMatched) {
        List<InterestEntity> interests = interestRepository.findByProfileId(entity.getId());
        List<UserPhotoEntity> photos = photoRepository.findByProfileIdOrderByOrderIndexAsc(entity.getId());
        return profileMapper.toPublicProfile(entity, interests, photos, isOwner, isMatched);
    }
}
