# Release checks for rental incidents

Keep hosted rentals disabled until the combined database permissions pass these checks. The fragment alone grants no client access. It requires hosted verification for every new rental and will block the terminal-only intake path.

## Whole-rental deletion

Firebase skips validation on deleted nodes. A write grant on an ancestor also permits writes below that path. The fragment protects a surviving rental and rejects a new closure receipt if the original rental has an open incident. **It cannot stop an authorized writer on `rentals` from deleting a form without a receipt.** A bare deletion can erase the roster and incident history. The cleanup service must leave a verified card pending when it cannot find an eligible, matching closure. A manager must reconcile that card.

Where write permission is granted only at `rentals/group/$key`, combine the existing authorization expression with the following condition using `&&`. Do not install this condition as a grant by itself.

```
(!data.child('rentalIssue').exists() || newData.exists())
```

This condition is ineffective if there are broader grants. Restrict all other write paths, including any descendant grants that bypass the condition. The current rental desk submits whole-desk transactions at `rentals`. Removing its grant without replacing that workflow breaks reservations and returns. Move these transactions to an authorized backend or provide equivalent independently tested deletion controls before enabling hosted entry. Protect closed receipts against deletion and reuse of rental IDs.

## Optional protection for numbered rental slots

The offline generator supports a single existing write grant at `rentals`. It adds checks to that grant and combines the fragment with the existing validations. It refuses overlapping grants, ambiguous wildcard bindings, duplicate JSON keys and existing output files. It does not fetch rules, change permissions on a server or enable hosted checkout.

From this directory, use an up-to-date copy of the complete Realtime Database rules in strict JSON. Keep the rules and generated file private.

```sh
python3 -B -m unittest test_guard_rental_rules
python3 guard_rental_rules.py current.json candidate.json --max-key 99
```

**The maximum limits the slot number assigned to each rental.** Use 99 with this application version. The desk takes the first free number from 0 through 99 for a hosted rental. A single form may cover a whole party. Occupied slots cannot be reused. If your field cannot operate within the limit, use backend transactions. Never close an unfinished rental to free a slot.

Install before the first hosted rental. If any hosted rows already exist, verify every key is a canonical decimal in the chosen range. The generator cannot inspect existing data. **Existing hosted rows outside the range are unprotected against deletion and may block unrelated desk transactions.** Admin SDK writes bypass these rules. Keep all trusted writers within the range. Changing the maximum requires a new reviewed release. The generator refuses to change an existing guard automatically.

The generated grant rejects deletion of the entire desk. For every configured hosted slot, a write must keep the same rental or include a fresh matching closure in the same transaction. An open incident requires keeping the row. A completed hosted row cannot revert to pending or be hidden with a returned flag. This does not protect deletion of legacy rentals or archive entries. It also does not validate the whole roster or certify that the actual equipment was returned. Keep existing inventory, closure and role checks.

Review the diff, confirm that staff and kiosk permissions are still appropriately limited, and test against the latest production rule set in a demo database. An authenticated grant alone does not establish staff authorization. The largest supported guard passed emulator tests with a sample grant. Production rule complexity and existing validations can affect whether the combined rules compile and work. Stop if any check fails or the source rules have changed.

## Incidents and manager reviews

Combine the fragment's validations with existing checks on the same paths. Preserve wildcard bindings and check for explicit children that could bypass a wildcard. Give no client access to `_rentalIssueReviews`, `_rentalCardAttempts` or `_rentalCardCleanup`, including through ancestor or descendant grants.

On an active rental, an open incident must remain open. A new incident needs a new equipment event with a matching timestamp, reason and condition. The manager callable removes the incident and records the resolution. Only the backend may write the private audit record. An equipment return or an archive entry alone does not settle an incident.

Review permissions on individual incident, equipment and resolution entries. Validation does not stop a writer deleting one element of a collection while other elements survive. The private review, current inventory and the original equipment records must agree before a loss is accepted. Keep staff role changes under trusted administration.

## Exercise the actual permissions

Use a demo database with the production rules and fictitious staff, kiosk, player and manager identities. Try direct writes, multi-path updates and whole-desk transactions. Reject deleting a disputed form, replacing its instance, clearing its incident, forging a resolution, changing a loss or requesting cleanup before resolution. Reject a closure with the wrong key, instance or proof identifier. Reject adding a receipt after deleting the original form.

Test partial returns, multiple incidents, recovered items, manager resolution, closure, cancellation and retries. Verify that only a matching closure can trigger cleanup of an assigned card if the original form is gone. Older rentals must still open and close. Keep the feature disabled if any required case fails.

[Firebase rule inheritance and validation](https://firebase.google.com/docs/database/security)
