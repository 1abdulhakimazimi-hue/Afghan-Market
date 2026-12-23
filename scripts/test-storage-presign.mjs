import assert from "node:assert/strict";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const client = new S3Client({
  region: "us-east-2",
  endpoint: "https://storage.example.test",
  forcePathStyle: true,
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
  credentials: { accessKeyId: "QA_ACCESS_KEY", secretAccessKey: "QA_SECRET_KEY_NOT_REAL" }
});
const signed = await getSignedUrl(client, new PutObjectCommand({
  Bucket: "afghan-market-connection-test",
  Key: "s3-staging/00000000-0000-4000-8000-000000000000.apk",
  ContentType: "application/vnd.android.package-archive",
  Metadata: { uploadedby: "qa-admin@example.test" }
}), { expiresIn: 300 });

const url = new URL(signed);
assert.equal(url.hostname, "storage.example.test");
assert.equal(url.pathname, "/afghan-market-connection-test/s3-staging/00000000-0000-4000-8000-000000000000.apk");
assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
assert.ok(url.searchParams.has("X-Amz-Signature"));
assert.ok(url.searchParams.get("X-Amz-SignedHeaders")?.includes("host"));
assert.ok(url.searchParams.get("X-Amz-Credential")?.startsWith("QA_ACCESS_KEY/"));
console.log("Neon-compatible S3 presigned PUT construction tests passed.");
