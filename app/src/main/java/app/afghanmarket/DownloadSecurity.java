package app.afghanmarket;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.net.URI;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.regex.Pattern;

final class DownloadSecurity {
    private static final Pattern APP_ID = Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$");
    private static final Pattern SHA256 = Pattern.compile("^[0-9a-fA-F]{64}$");

    private DownloadSecurity() {}

    static boolean isAllowedDownloadUrl(String value, String baseUrl) {
        try {
            URI uri = new URI(value);
            URI base = new URI(baseUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            if (uri.getHost() == null || base.getHost() == null ||
                    !uri.getHost().equalsIgnoreCase(base.getHost())) return false;
            if (uri.getPort() != -1 && uri.getPort() != 443) return false;
            if (uri.getRawUserInfo() != null || uri.getRawFragment() != null) return false;
            if (!"/api/apps".equals(uri.getRawPath())) return false;
            if (uri.getRawQuery() == null || !uri.getRawQuery().matches("download_id=" + APP_ID.pattern().substring(1, APP_ID.pattern().length() - 1))) return false;
            return uri.getRawQuery().indexOf('&') < 0 && uri.getRawQuery().indexOf(';') < 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    static boolean isValidSha256(String value) {
        return value != null && SHA256.matcher(value).matches();
    }

    static String sha256(File file) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[64 * 1024];
        try (FileInputStream input = new FileInputStream(file)) {
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder output = new StringBuilder(64);
        for (byte value : digest.digest()) output.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        return output.toString();
    }

    static boolean matchesSha256(File file, String expected) throws IOException, NoSuchAlgorithmException {
        if (!isValidSha256(expected)) return false;
        byte[] actual = sha256(file).getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        byte[] wanted = expected.toLowerCase(Locale.ROOT).getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        return MessageDigest.isEqual(actual, wanted);
    }

    static boolean isValidPartialResponse(int status, long requestedOffset, String contentRange,
                                          String expectedEtag, String responseEtag) {
        if (requestedOffset <= 0 || status != 206 || contentRange == null ||
                expectedEtag == null || expectedEtag.isEmpty() ||
                expectedEtag.startsWith("W/") || !expectedEtag.equals(responseEtag)) return false;
        return contentRange.matches("(?i)^bytes\\s+" + requestedOffset + "-[0-9]+/[0-9]+$");
    }
}
