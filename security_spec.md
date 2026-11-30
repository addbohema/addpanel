# ADD Administration — Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Corporate Allowlist & Shared Team Access (`authorizedMembers`):**
   - Access to the shared ADD Administration workspace is gated by `isTeamMember()`: either the bootstrapped primary admin (`inna.didenko46@gmail.com` with `email_verified == true`) OR a verified user whose deterministic email key exists in `/authorizedMembers/{memberId}` with `status == 'active'`.
   - `/authorizedMembers/{memberId}` can ONLY be listed, created, updated, or deleted by `isAdmin()` (bootstrapped admin or active allowlisted member with `role == 'admin'`).
   - A verified non-admin user may ONLY `get` their own document (`/authorizedMembers/$(emailToId(request.auth.token.email))`) to check access status — never other members' emails.
   - `memberId` must match `emailToId(incoming().email)` and `isValidId(memberId)`.
2. **PII Isolation (`/users/{userId}`):**
   - `/users/{userId}` contains private user preferences and is strictly readable/writable only by `request.auth.uid == userId` (verified team member) or `isAdmin()`. Listing `/users` is denied.
3. **Shared Operational Collections & Tiered RBAC:**
   - `/vehicles`, `/vehicles/{vehicleId}/serviceLogs`, `/reminders`, `/hikvisionOrders`, `/recurringInvoices`, `/serviceInspections`, and `/supportLogs` are shared across active `isTeamMember()` users.
   - Unverified users and users outside `/authorizedMembers` are denied all reads and writes.
   - On `create`, `ownerId` MUST equal `request.auth.uid` (no creator spoofing). On `update`, `ownerId` and `createdAt` are strictly immutable.
   - On `delete`, only the record creator (`existing().ownerId == request.auth.uid`) or `isAdmin()` may delete records.
4. **Master Gate Relational Sync:**
   - `/vehicles/{vehicleId}/serviceLogs/{logId}` requires parent `/vehicles/{vehicleId}` to exist on `get`, `create`, and `delete`.
   - `/reminders/{reminderId}` requires referenced `vehicleId` to exist in `/vehicles/{vehicleId}` on `create`.
5. **Temporal Integrity, Terminal State Locking & Volumetric Bounds:**
   - `createdAt == request.time` on create; immutable on update. `updatedAt == request.time` on create/update.
   - Terminal states (`archived`, `cancelled`, `completed_once`) block non-admin updates.
   - Every string field enforces `.size()` bounds and strict `keys().hasAll(...) && keys().hasOnly(...)` / `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Operation | Expected Result |
|---|---|---|---|---|
| 1 | **Outsider Workspace Scrape** | `/vehicles` (list) | Verified external Gmail not in `/authorizedMembers` attempts to list vehicles | `PERMISSION_DENIED` |
| 2 | **Self-Promotion to Team Allowlist** | `/authorizedMembers/attacker_evil_com` (create) | Non-admin tries to add themselves as `role: "admin"` | `PERMISSION_DENIED` |
| 3 | **Allowlist PII Scraping** | `/authorizedMembers` (list) | Regular team member (`role: "member"`) tries to list all corporate emails | `PERMISSION_DENIED` |
| 4 | **Email Verification Spoof** | `/vehicles/veh-1` (create) | Allowlisted email or admin email with `email_verified: false` | `PERMISSION_DENIED` |
| 5 | **Identity Spoofing on Create** | `/hikvisionOrders/ord-1` (create) | Active member creates order with `ownerId: "victim-uid"` | `PERMISSION_DENIED` |
| 6 | **Shadow Field Injection** | `/recurringInvoices/inv-1` (create) | Valid invoice payload + `{ isAdmin: true, bypass: true }` | `PERMISSION_DENIED` |
| 7 | **PII Blanket Read** | `/users/victim-uid` (get) | Regular member attempts to read another member's private profile | `PERMISSION_DENIED` |
| 8 | **ID Poisoning** | `/serviceInspections/evil$id!poison` (create) | Invalid characters or >128 char document ID | `PERMISSION_DENIED` |
| 9 | **Orphaned Subcollection Write** | `/vehicles/nonexistent/serviceLogs/log-1` (create) | ServiceLog referencing a non-existent vehicle | `PERMISSION_DENIED` |
| 10 | **Value Poisoning on Update** | `/supportLogs/sup-1` (update) | Update `hours: 999` or oversized 5000-char `description` | `PERMISSION_DENIED` |
| 11 | **Immutable Field Tampering** | `/recurringInvoices/inv-1` (update) | Attempt to alter `ownerId` or `createdAt` | `PERMISSION_DENIED` |
| 12 | **Terminal State Bypass & Foreign Delete** | `/hikvisionOrders/ord-cancelled` (update) / (delete) | Non-admin edits `cancelled` order or deletes another user's order | `PERMISSION_DENIED` |
