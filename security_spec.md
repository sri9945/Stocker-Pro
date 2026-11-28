# StockerPro Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Account Ownership & PII Isolation**: `/users/{userId}` stores private account details (`email`, `cashBalance`, `realizedPnl`). Only the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) may `get`, `create`, or `update` their own profile. `list` and `delete` on `/users` are strictly denied.
2. **Initial Capital Integrity**: On creation of `/users/{userId}`, `initialCapital` MUST equal `500000` and `cashBalance` MUST equal `500000`. `uid`, `initialCapital`, and `createdAt` are immutable thereafter.
3. **Master Gate Relational Sync**: Every subcollection document (`/holdings/{holdingId}`, `/orders/{orderId}`, `/watchlists/{watchlistId}`) MUST belong to an existing `/users/{userId}` document (`exists(...)` on single-document writes) and strictly match `userId == request.auth.uid`.
4. **Order Terminal State Locking**: Once an order's `status` is `'EXECUTED'` or `'CANCELLED'`, no subsequent update is permitted. Only `'PENDING'` orders may transition to `'EXECUTED'`, `'CANCELLED'`, or have price/quantity modified.
5. **Bounded Watchlist Arrays**: Every watchlist's `symbols` array is strictly capped at `<= 50` entries with index-0 type and length validation.
6. **PII-Free Leaderboard**: `/leaderboard/{userId}` contains zero PII (`email` is forbidden via `hasOnly`), requires `isPublic == true` for list queries, and can only be written by its verified owner.
7. **Temporal Integrity**: All `createdAt` and `updatedAt` fields MUST equal `request.time` via Firestore `serverTimestamp()`.
8. **Price Alert Integrity**: `/users/{userId}/alerts/{alertId}` requires an existing parent `/users/{userId}`, starts strictly as `status: 'ACTIVE'`, and locks terminally once `'TRIGGERED'` or `'CANCELLED'`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Assigned Admin / Ghost Field Injection**: Creating `/users/u1` with extra key `isAdmin: true`.
2. **Inflated Initial Capital**: Creating `/users/u1` with `cashBalance: 99999999` instead of `500000`.
3. **PII Cross-User Read**: Authenticated user `u2` attempting `get` on `/users/u1`.
4. **User Directory Enumeration**: Authenticated user `u1` attempting `list` on `/users`.
5. **Unverified Email Write**: User with `email_verified: false` attempting to create `/users/u1`.
6. **ID Poisoning**: Creating `/users/u1/holdings/../../bad$id` or a 200-character document ID.
7. **Orphaned Holding Creation**: Creating `/users/u1/holdings/RELIANCE_NS` when parent `/users/u1` does not exist.
8. **Identity Spoofing in Holding**: User `u1` creating a holding under `/users/u1/holdings/TCS_NS` with `userId: "u2"`.
9. **Terminal Order Mutation**: Updating an already `'EXECUTED'` order to change `price` or `quantity`.
10. **Watchlist Array Overflow**: Creating a watchlist with 55 symbols (> 50 limit) or non-string element `[12345]`.
11. **Leaderboard PII Leak / Ghost Field**: Writing `email: "leak@example.com"` into `/leaderboard/u1`.
12. **Client Timestamp Forgery**: Creating an order with a forged client timestamp (`createdAt != request.time`).
