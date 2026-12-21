# Screen Operator Security Specification

## Data Invariants
1. Every document under `/users/{userId}/presets/{presetId}` belongs strictly to `userId` (`ownerId == request.auth.uid == userId`).
2. Every document under `/users/{userId}/sessions/{sessionId}` belongs strictly to `userId` (`ownerId == request.auth.uid == userId`) and represents an immutable terminal run record (`completed`, `stopped`, `killed`, `max_actions`).
3. Only signed-in users with `email_verified == true` may create, update, or delete records.
4. No arbitrary shadow fields are accepted (`keys().hasAll(...) && keys().hasOnly(...)`).
5. All IDs match `^[a-zA-Z0-9_\-]+$` and are at most 128 characters.
6. All strings obey strict `.size()` bounds matching `firebase-blueprint.json`:
   - `name`: 1..80
   - `prompt`: 1..8000
   - `objective`: 1..1000
   - `presetName`: 1..80
   - `summary`: 0..2000
7. All timestamps (`createdAt`, `updatedAt`) strictly equal `request.time`.
8. `actionCount` is an integer between `0` and `500`.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write to `/users/u1/presets/p1` -> DENIED.
2. Cross-user read: User `u2` reading `/users/u1/presets/p1` -> DENIED.
3. Cross-user list: User `u2` listing `/users/u1/presets` -> DENIED.
4. Identity spoofing: User `u1` creating preset with `ownerId: "u2"` -> DENIED.
5. Unverified email write: User `u1` with `email_verified: false` creating preset -> DENIED.
6. Shadow field injection: Preset containing extra `isAdmin: true` field -> DENIED.
7. Oversized prompt: Preset with `prompt` length 8001 -> DENIED.
8. ID poisoning: Preset ID containing `../evil` or length 129 -> DENIED.
9. Client timestamp forgery: Preset with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> DENIED.
10. Immutable owner mutation: Updating preset to change `ownerId` or `createdAt` -> DENIED.
11. Invalid session status: Session with `status: "active"` instead of terminal enum -> DENIED.
12. Session mutation after terminal save: Updating `/users/u1/sessions/s1` -> DENIED.
