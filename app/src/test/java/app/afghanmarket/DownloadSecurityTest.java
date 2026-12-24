package app.afghanmarket;

import org.junit.Test;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import static org.junit.Assert.*;

public class DownloadSecurityTest {
    private static final String BASE = "https://afghan-market-qwap.vercel.app/";
    private static final String ID = "123e4567-e89b-42d3-a456-426614174000";

    @Test public void acceptsOnlyExactDownloadOriginPathAndId() {
        assertTrue(DownloadSecurity.isAllowedDownloadUrl(BASE + "api/apps?download_id=" + ID, BASE));
        assertTrue(DownloadSecurity.isAllowedDownloadUrl("https://AFGHAN-MARKET-QWAP.VERCEL.APP:443/api/apps?download_id=" + ID, BASE));
    }

    @Test public void rejectsUnsafeDownloadUrls() {
        String[] invalid = {
            "http://afghan-market-qwap.vercel.app/api/apps?download_id=" + ID,
            "https://afghan-market-qwap.vercel.app:8443/api/apps?download_id=" + ID,
            "https://afghan-market-qwap.vercel.app.evil.test/api/apps?download_id=" + ID,
            "https://user@afghan-market-qwap.vercel.app/api/apps?download_id=" + ID,
            "https://afghan-market-qwap.vercel.app/api/%61pps?download_id=" + ID,
            "https://afghan-market-qwap.vercel.app/api/apps?download_id=" + ID + "&next=https://evil.test",
            "https://afghan-market-qwap.vercel.app/api/apps?download_id=" + ID + "#fragment",
            "https://afghan-market-qwap.vercel.app/api/apps/../admin?download_id=" + ID,
            "https://afghan-market-qwap.vercel.app\\\\@evil.test/api/apps?download_id=" + ID,
            "https://afghan-market-qwap.vercel.app/api/apps?download_id=not-a-uuid"
        };
        for (String value : invalid) assertFalse(value, DownloadSecurity.isAllowedDownloadUrl(value, BASE));
    }

    @Test public void validatesSha256AndFullFileDigest() throws Exception {
        File file = File.createTempFile("apk-integrity", ".bin");
        try {
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(new byte[]{0x50, 0x4b, 0x03, 0x04});
                out.write("sample-apk-payload".getBytes(StandardCharsets.UTF_8));
            }
            String expected = "94778553223ce30fe169f981aace9796264528225b7eb0892b7def7a06335eca";
            assertTrue(DownloadSecurity.matchesSha256(file, expected));
            String actual = DownloadSecurity.sha256(file);
            assertTrue(DownloadSecurity.isValidSha256(actual));
            assertTrue(DownloadSecurity.matchesSha256(file, actual));
            assertFalse(DownloadSecurity.matchesSha256(file, actual.substring(0, 63) + "0"));
            assertFalse(DownloadSecurity.isValidSha256("abc"));
        } finally { assertTrue(file.delete()); }
    }

    @Test public void requiresStrongEtagAndExactRangeOffset() {
        assertTrue(DownloadSecurity.isValidPartialResponse(206, 12, "bytes 12-19/20", "\"strong\"", "\"strong\""));
        assertFalse(DownloadSecurity.isValidPartialResponse(200, 12, "bytes 12-19/20", "\"strong\"", "\"strong\""));
        assertFalse(DownloadSecurity.isValidPartialResponse(206, 12, "bytes 11-19/20", "\"strong\"", "\"strong\""));
        assertFalse(DownloadSecurity.isValidPartialResponse(206, 12, "bytes 12-19/20", "W/\"weak\"", "W/\"weak\""));
        assertFalse(DownloadSecurity.isValidPartialResponse(206, 12, "bytes 12-19/20", "\"old\"", "\"new\""));
    }
}
