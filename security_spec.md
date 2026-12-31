# Security Specification — Relay 1-on-1 Chat

## Data Invariants
1. **PII Isolation**: Emails and date of birth live exclusively in `/userPrivate/{userId}` and are readable only by `request.auth.uid == userId`. `/publicUsers/{userId}` contains zero PII. Passwords are stored exclusively in Firebase Authentication and never written to Firestore.
2. **Unique Usernames (`usernames/{username}`)**: Every `@username` (`^[a-z0-9_.]+$`, 3–30 chars, no leading/trailing/double dots) must be atomically claimed in `/usernames/{username}` with `uid == request.auth.uid`. Listing `/usernames` is denied to prevent scraping; single-doc `get` is permitted for live availability checks. Creating or updating `/publicUsers/{userId}` requires `getAfter(/usernames/{username}).data.uid == userId`.
3. **Verified Users Only**: All user data writes, directory reads, and chat operations require `request.auth != null && request.auth.token.email_verified == true`.
4. **Strict 1-on-1 Participants**: A `/chats/{chatId}` document has exactly 2 sorted unique participant UIDs (`participantA < participantB`) and its ID equals `participantA + '_' + participantB`. Only those two users can read, list, update, or delete the chat.
5. **Master Gate on Messages**: Access to `/chats/{chatId}/messages/{messageId}` always checks the parent `/chats/{chatId}` document to confirm the requester is `participantA` or `participantB`.
6. **Block Enforcement**: Creating a chat or sending a message fails if either participant has a block entry in `/users/{otherUid}/blocks/{uid}`.
7. **Atomic Chat Sync**: Creating a message requires `getAfter(/chats/{chatId})` to update `lastMessageAt == request.time` and `lastMessageSenderId == request.auth.uid` in the same batch.
8. **Read Receipts Integrity (`isSeen` & `readAt`)**: Messages start with `isSeen: false` and `readAt: null`. Only the recipient (`request.auth.uid != senderId`) can update a message to `isSeen: true` and `readAt: request.time`.
9. **Immutable Audit Reports**: Reports in `/reports/{reportId}` must have `status == 'open'`, `reporterId == request.auth.uid`, `reportedUserId != request.auth.uid`, and cannot be updated or deleted.

## Dirty Dozen Payloads (Must All Return `PERMISSION_DENIED`)
1. **PII Snooping**: User B calls `get /userPrivate/userA` (email + dateOfBirth).
2. **Username Scraping**: Any client runs `list /usernames`.
3. **Username Hijacking**: User A creates `/publicUsers/userA` with `username: "taken_by_b"` without owning `/usernames/taken_by_b`.
4. **Shadow Field Injection**: User A creates `/publicUsers/userA` with an extra `password: "secret"` or `isAdmin: true` field.
5. **Invalid Username Format**: User A claims `/usernames/bad..name` or `/usernames/.leading`.
6. **Unverified Email Write**: User with `email_verified: false` creates `/publicUsers/userA`.
7. **Non-Participant Chat Read**: User C calls `get /chats/userA_userB`.
8. **Forged Chat List Query**: User C runs `list /chats` without filtering to their own UID.
9. **Spoofed Message Sender**: User A creates a message in `/chats/userA_userB/messages/m1` with `senderId: "userB"`.
10. **Self `isSeen` Forgery**: User A updates their own sent message's `isSeen` to `true`.
11. **Blocked User Message**: User A sends a message to User B while `/users/userB/blocks/userA` exists.
12. **Tampered Report Status / Value Poisoning**: User A creates a report with `status: "reviewed"` or `details` exceeding 500 characters.
