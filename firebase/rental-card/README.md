# USAW rental card entry and automatic removal

This is an opt-in integration for new rentals. The unconfigured website keeps its existing workflow. Do not enable it before reviewing the production security rules, merchant permissions, consent and cleanup. It does not migrate older rentals.

## What is saved

Square's hosted card fields collect the full number, expiration, CVV and billing postal code where applicable. The cardholder types their name in the USAW form and checks the consent box. The server receives a single-use Square token and the typed name. It creates a separate Square customer for this rental, stores the consent text there and asks Square to save and verify the card. This does not reserve funds, collect the rental fee or authorize a later charge.

- The USAW rental contains an opaque proof ID, card brand and last four digits, consent version, and staff, receipt and booking verification metadata. The equipment archive excludes the card.
- A separate server-only Firebase record holds the Square card ID encrypted with AES-256-GCM. The encryption key stays in Secret Manager. A fresh nonce and the proof ID bind the ciphertext to one operation.
- No card number, CVV, expiration, billing ZIP, single-use token or separate cardholder name is stored in Firebase by this integration. The renter's name remains on the rental as usual.

## Handling missing or damaged items

Use Return or swap to report a missing or damaged item before confirming the last return. An unresolved incident blocks closure and automatic card removal. Damaged gear goes on inspection hold. Missing items remain outstanding until returned or written off.

An administrator can resolve the case without charging or record a payment made separately at the register. Show the cardholder the item and amount, document the cardholder's separate approval first, and match the customer name, rental note and masked card at the register. Do not proceed on an ambiguous match. Confirm that the USAW register can find the dedicated profile and its saved card before rolling out. The website does not initiate payments or verify that a manager's payment or approval record is authentic.

The manager confirms each irreversible inventory write-off. Review upcoming reservations if owned stock falls. The private _rentalIssueReviews path holds the manager's review and payment references. A submitted audit with no matching resolution digest on the form or closed receipt needs investigation. Only a committed resolution counts. Restrict access and set a retention policy for these records.

## Final return

The desk records a cleanup request with the last confirmed item return. The server checks the current rental. Partial party returns, swaps, outstanding items and remaining reservations must keep the card available. If equipment will never be issued, staff review and release remaining reservations when they close the rental. Closing or discarding a whole rental also starts cleanup.

The worker clears the card proof from the active rental and disables the specific saved card in Square. It retains the private encrypted reference for retries until Square confirms. A scheduled worker checks for missed events every 15 minutes. A random-looking operation ID and final status remain in the private attempts list to block repeat submissions. A pending status is not confirmation of removal. Existing terminal holds still need separate release at the terminal.

Disabling a Square card does not erase the Square customer profile, consent record, provider records or backups. Review the business's separate retention practices for those records and any old Firebase rentals. Never copy raw legacy details into this flow.

## Prepare and test

1. Confirm the USAW Square application and seller location. Require HTTPS and configure the [Square content security policy](https://developer.squareup.com/docs/web-payments/content-security-policy). Exclude the entry screen from session replay and request-body logging.
2. Merge the checks in [database-rules.fragment.json](database-rules.fragment.json) with the official Realtime Database rules. **Never deploy this fragment as a replacement.** Preserve existing authorization, inventory checks and permitted staff closure. Review [the deletion safeguards](RULES.md) before rollout. Keep the private review and both private card paths inaccessible to clients, including through inherited grants. Protect staff roles. Test direct writes, parent writes, deletion and re-creation, attempted fake proofs, stale receipts and outstanding gear. The fragment requires hosted entry on all new forms. Coordinate it with the launch. Installing it while manual holds remain the default would block new rentals.
3. Use a sandbox Square app and sandbox credentials on localhost with REACT_APP_USAW_RENTAL_CARDS set to sandbox and REACT_APP_PROJECT_ID set to a demo- project. Use local Functions (5001), Authentication (9099) and Database (9000) emulators, only fictitious data and the local Functions secret override. A successful sandbox setup does not release gear. Verify the consent flow, rejection cases, disabled cards, duplicate submissions, retries and final return using test fixtures. Confirm the behavior of Square and the deployed rules before admitting real rentals.
4. Review the consent text and who can access or remove rental cards in Square. Each rental creates a separate customer profile, even for repeat visitors. Confirm the owner's approval and establish a process for early removal and failed attempts.

An optional local smoke test exercises Firebase transactions and simulates Square, including an outage and retry. Start a local Realtime Database emulator on port 9000, then run this from the functions directory.

```sh
FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:9000 node test/emulator-smoke.js
```

## Production configuration

From this directory, use Node 22 and an authenticated Firebase CLI. The runtime must read staff status and roles and transact on rentals and private records. Enable database events and scheduled functions. Check applicable hosting charges. Restrict the Square token to the necessary location, customer and card permissions. Use a cryptographically random 32-byte key encoded as standard base64 for USAW_RENTAL_VAULT_KEY. Set secrets directly through the CLI. Do not log, commit or paste them in chat.

```sh
npm ci --prefix functions
npm test --prefix functions
firebase functions:secrets:set USAW_SQUARE_ACCESS_TOKEN --project usairsoftfield
firebase functions:secrets:set USAW_SQUARE_LOCATION_ID --project usairsoftfield
firebase functions:secrets:set USAW_RENTAL_VAULT_KEY --project usairsoftfield
firebase deploy --config firebase.json --project usairsoftfield --only functions:rental-card
```

This deploys only the dedicated functions codebase. It cannot install the site's security rules. Verify every function, the database instance, scheduler, secrets and alerts before enabling the website. Build with REACT_APP_USAW_RENTAL_CARDS=live, REACT_APP_USAW_SQUARE_APP_ID and REACT_APP_USAW_SQUARE_LOCATION_ID. Never put an access token or encryption key into a frontend build.

## Recovery and consent

Keep cleanup running during rollback. Drain private jobs before changing the encryption key, seller or location. Retain secure access to the previous key until any outstanding jobs are resolved. This version does not have a key rotation service.

Monitor function failures and unfinished operations. If saving times out, check the rental and Square before retrying. Before saving the card, a private job records the operation ID. If the Square response is lost, the worker checks the exact reference after a five-minute grace period. It retries an empty lookup for up to 24 hours. Unresolved conflicts need manager review. Match the card reference in Square to the private attempt ID. A manager should check the booking and disable only its dedicated card if unassigned or no longer needed. Preserve retry protection and never include decrypted values in support logs.

Square retains the cardholder's name, the consent version and text in a customer note, and its customer and card creation timestamps. Preserve the following wording for rental-v1.

> By typing my name and checking this box, I authorize US Airsoft World to verify and save my card in Square for this rental. Any charge for missing or damaged gear requires my separate approval of the amount. USAW will request card removal after all returns and issues are settled. I can request removal sooner.

[Square Cards API](https://developer.squareup.com/docs/cards-api/overview) · [DisableCard](https://developer.squareup.com/reference/square/cards-api/disable-card) · [Firebase rules](https://firebase.google.com/docs/database/security) · [PCI guidance on card verification codes](https://www.pcisecuritystandards.org/faqs/1280/)
