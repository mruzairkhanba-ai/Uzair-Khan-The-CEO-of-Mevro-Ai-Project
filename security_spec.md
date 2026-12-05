# Mevro AI Firestore Security Specification

## 1. Data Invariants
1. **Strict Schema Enforcement**: Every document written to `/leads/{leadId}` and `/feedback/{feedbackId}` must contain the exact required key set and pass strict type, boundary length, email pattern, allowed `selectedServices` list (`hasOnly`), server-computed quote (`selectedServices.size() * 200`), and server-timestamp (`request.time`) checks.
2. **Explicit Contact Consent**: Every newly created lead MUST include `contactPermission == true`, `leadQualification in ['hot', 'warm', 'cold', 'not_qualified']`, and `emailNotificationStatus in ['sent', 'failed', 'pending_config']`.
3. **PII Isolation**: Visitor leads contain PII (`fullName`, `businessEmail`, `contactNumber`, `country`, `websiteUrl`). Public/unauthenticated visitors and non-admin authenticated users MUST NOT be able to `get` or `list` `/leads` or `/feedback`.
4. **Initial State Lock**: Newly created leads MUST start with `reviewStatus == 'new'`. Visitors cannot pre-approve or alter pipeline status.
5. **Immutable Creation Metadata**: On admin updates to `/leads/{leadId}`, `createdAt`, `sourceMode`, `fullName`, `businessEmail`, `quotedTotalUsd`, `contactPermission`, and core discovery fields remain immutable unless explicitly updated by a verified admin, and `updatedAt` must equal `request.time`.
6. **Admin Verification**: Admin reads/lists/updates/deletes require `request.auth != null && request.auth.token.email_verified == true && request.auth.token.email == 'fireworks6198@gmail.com'`.

## 2. Adversarial Payloads Tested ("Dirty Dozen")
1. Unauthenticated `get` on `/leads/lead-1` -> DENIED
2. Unauthenticated `list` on `/leads` -> DENIED
3. Authenticated non-admin `get` or `list` on `/leads` -> DENIED
4. Admin email with `email_verified: false` attempting `list` on `/leads` -> DENIED
5. `create` on `/leads/bad..id` (invalid document ID characters) -> DENIED
6. `create` on `/leads/lead-1` with extra ghost field `isAdmin: true` -> DENIED
7. `create` on `/leads/lead-1` with `reviewStatus: 'scheduled'` instead of `'new'` -> DENIED
8. `create` on `/leads/lead-1` with spoofed past `createdAt` timestamp -> DENIED
9. `create` on `/leads/lead-1` with oversized `operationalProblem` (>1500 chars) -> DENIED
10. `create` on `/leads/lead-1` with empty or >7 `selectedServices` array -> DENIED
11. `create` on `/feedback/fb-1` with invalid `sourceMode: 'api'` -> DENIED
12. `update` on `/leads/lead-1` by non-admin -> DENIED
