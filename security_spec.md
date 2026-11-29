# CPM Security Specification (Phase 0 — Payload-First TDD)

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`rooms`, `invoices`, `maintenance`, `backups`) belongs strictly to `userId == request.auth.uid` with verified email (`request.auth.token.email_verified == true`).
2. Every subcollection document must carry `ownerId == request.auth.uid` and `id == {docId}`, matching `^[a-zA-Z0-9_\-]+$` (length <= 128).
3. Invoices in terminal state `da_thanh_toan` cannot be modified once settled (terminal state locking).
4. Maintenance tickets in terminal state `dong` cannot be modified once closed.
5. Backup snapshots under `/users/{userId}/backups/{backupId}` are append-only (no client updates).
6. Timestamps (`createdAt`, `updatedAt`) are strictly enforced against `request.time` and `createdAt` is immutable on update.
7. Shadow fields (any undeclared key) are rejected via `hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: `auth = null` attempting `get /users/u1/rooms/r1`.
2. **Cross-tenant read (PII isolation)**: `auth.uid = 'u2'` attempting `get /users/u1/rooms/r1`.
3. **Unverified email write**: `email_verified = false` attempting `create /users/u1/rooms/r1`.
4. **Identity spoofing**: `auth.uid = 'u1'` creating room with `ownerId: 'u2'`.
5. **Shadow field injection on create**: creating room with extra field `isAdmin: true`.
6. **Shadow update injection**: updating room with extra field `role: 'superadmin'`.
7. **ID poisoning**: creating document with 200-char or invalid-char ID `../hack`.
8. **Value poisoning (oversized string)**: updating maintenance description with 5,000-char payload.
9. **Immutable field tampering**: updating `createdAt` or `ownerId` on an existing invoice.
10. **Client-forged timestamp**: creating room with client timestamp instead of `request.time`.
11. **Terminal state bypass**: modifying an invoice whose existing status is `da_thanh_toan`.
12. **Query scraping**: `auth.uid = 'u2'` executing `list` on `/users/u1/invoices`.
