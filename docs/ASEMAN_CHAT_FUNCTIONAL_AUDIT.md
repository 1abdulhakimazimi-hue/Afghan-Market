# ASEMAN CHAT — Functional audit
Date: 2026-12-28
Branch: `feature/aseman-chat-conversion`

## Verified from source (not end-to-end)
- Email/password sign-up, email OTP verification, sign-in and sign-out are wired to Neon Auth SDK calls.
- Profile bootstrap and username-based exact lookup are wired to Neon Data API.
- Direct conversation creation, member insertion, message insert/read, and five-second polling are wired to Data API.
- Android debug APK workflow run 52230157488 completed successfully for commit 8282cbbb898f8dddc186f68a2b3d98c8d42dfb9a.

## UI honesty cleanup
- Removed hard-coded sample conversations and sample message bubbles so the UI no longer presents fictional user content as real.
- Disabled attachment and voice/video call controls because their backend/media/signaling flows are not implemented yet.

## Not implemented / not verified
- Google OAuth and account recovery UI.
- Reliable real-time transport; current refresh is five-second polling.
- Media storage, photo/video upload, camera, voice recording and playback.
- WebRTC voice/video calls, signaling, STUN/TURN.
- Push notifications, read/delivery receipts, typing and presence.
- Complete contact management, groups, channels, admin tools, report/block flows.
- Release signing, AAB, public web deployment.
- Two-account end-to-end and multi-device tests.

## Important caveat
A successful Android build proves compilation/package generation only. It does not prove that authentication, database policies, message delivery, media, calls, or notifications work end-to-end. Do not mark any untested item complete.
