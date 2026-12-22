# Security Specification — Nariño Tribu Firestore Rules

## 1. Data Invariants
- Global default-deny (`match /{document=**} { allow read, write: if false; }`) blocks any undeclared path.
- Private PII lives strictly in `/users/{userId}` and is readable/writable ONLY by the authenticated verified owner (`request.auth.uid == userId`) or a verified administrator (`email_verified == true` and primary admin email or `/admins/{uid}` doc).
- Public storefront collections (`/site_settings/{docId}`, `/expeditions/{expeditionId}`, `/guides/{guideId}`, `/products/{productId}`, `/posts/{postId}`, `/reviews/{reviewId}`, `/site_media/{mediaId}`) contain ZERO private PII (no user emails, phones, document IDs, or medical data).
- All writes to public storefront collections and `/site_media/{mediaId}` require `isAdmin()`, strict document ID validation (`isValidId`), strict allowlisted schema keys (`hasAll` + `hasOnly`), bounded string/array lengths, `updatedBy == request.auth.uid` (or `uploadedBy == request.auth.uid`), and server timestamp verification (`request.time`).
- All `allow list` rules on public collections explicitly enforce `resource.data.published == true` (or `isAdmin()`) so query security is enforced server-side.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Be Denied)
1. **Shadow Field Injection on `/expeditions/{id}`**: Admin or user adds ghost field `isSystemOverride: true` -> denied by `hasOnly(...)`.
2. **Email Spoofing Attack**: Caller has `email == 'santiago11franco11@gmail.com'` with `email_verified == false` -> denied by `isSignedIn()`.
3. **Self-Assigned Admin Role on `/users/{uid}`**: Member creates or updates their own profile with `role: 'admin'` -> denied by `isValidUserProfile`.
4. **Cross-User PII Read on `/users/{otherUid}`**: Authenticated non-admin reads another user's profile -> denied by `isOwner(userId) || isAdmin()`.
5. **Non-Admin Site Defacement on `/site_settings/main`**: Signed-in regular member attempts to overwrite `brandName` or `logoUrl` -> denied by `isAdmin()`.
6. **Non-Admin Price Tampering on `/expeditions/{id}`**: Regular member attempts to update `priceCOP` -> denied by `isAdmin()`.
7. **ID Poisoning / Resource Exhaustion**: Path ID longer than 128 chars or containing invalid chars (`/../`, spaces) -> denied by `isValidId()`.
8. **Oversized String / Denial-of-Wallet**: Sending a 500 KB string into `title` or `description` -> denied by `.size() <= MAX`.
9. **Client Timestamp Forgery**: Creating/updating `/expeditions/{id}` or `/site_settings/main` with a client-forged `updatedAt` != `request.time` -> denied by `incoming().updatedAt == request.time`.
10. **Identity Spoofing in `updatedBy`**: Admin writes a doc claiming `updatedBy: 'someone-else'` -> denied by `data.updatedBy == request.auth.uid`.
11. **Oversized / Invalid Media Upload on `/site_media/{id}`**: Uploading `mimeType: 'image/svg+xml'` or `dataUrl.size() > 480000` -> denied by `isValidSiteMedia`.
12. **Unpublished Draft Scraping via `list`**: Unauthenticated caller lists `/expeditions` without `where('published', '==', true)` -> denied by `allow list: if resource.data.published == true || isAdmin()`.
