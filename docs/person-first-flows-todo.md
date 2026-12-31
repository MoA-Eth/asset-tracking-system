# person-first-flows: review items and handoff

Branch `feat/person-first-flows` (draft PR #145). Not merged to `main`.

Items 1 to 14 come from the end-to-end check of every voucher on a local copy. Items 15 to 22 come from the
PDF and photo reading check. Status is as of 31 Dec 2026.

## Status

| # | Item | Status |
|---|---|---|
| 1 | Model 22 suffix (/A, /B) dropped by the duplicate rule | Kept as is: see open questions |
| 2 | "Latest voucher recorded" used the latest voucher date | Fixed: now the last one recorded ("Last IFMIS voucher recorded: …, dated …") |
| 3 | Admin import never "Ready" (no store to receive into) | Fixed: "Receive Model 19s into" store picker on the Import page |
| 4 | "Fix it" lost the other import results | Fixed: the files are kept and read again on return |
| 5 | A row showed only its first problem | Fixed: up to 3 problems, then "And N more." |
| 6 | "Signed voucher missing" in red on every import | Fixed: neutral "No signed copy (optional)" unless the signed copy rule is Required |
| 7 | Dashboard "items" vs person page "units" | Fixed: Dashboard counts units |
| 8 | Inventory showed remaining value; disposed row still had a value | Fixed: voucher total scaled to the units still held; disposed rows show none |
| 9 | Pop-up covered "Authorize & Sign-Off" | Fixed: moves to the top while a dialog is open (the Approvals review dialogs are now marked as dialogs) |
| 10 | Voucher printout stayed "NOT YET APPROVED" | Fixed: the banner refreshes every 15 s while open |
| 11 | Two import buttons (Receive page) | Fixed: Receive's button now opens Import from IFMIS |
| 12 | Supplier missing on some Model 19s | Not a bug: the source is blank on those vouchers |
| 13 | Laptop with code 005… came in as a consumable | Kept as is: see open questions; test-fixtures README corrected |
| 14 | "More" section for optional fields on hand forms | Fixed: vehicle details and remarks folded under "More … (optional)" on Receive, Issue, Transfer/Return |
| 15 | Model 19 photo recorded as "Donation" | Fixed: Donation is only guessed from a PDF, never from a scan |
| 16 | Model 19 header (number, date) not read from photos | Fixed: a label and its value read as two lines at the same height are joined into one row, so number, date and type are read from a photo too; the form still warns about anything not read |
| 17 | Model 22 photo lost the lines without a warning | Fixed: warns "The item lines on this scan could not be read" |
| 18 | Dispose form did not read photos | Fixed: photos are read like scans |
| 19 | Model 21 form ignored the voucher's from/to | Fixed: warns when From is not the holder; return store set from the voucher |
| 20 | Confusing "PDF" / "photo" wording | Fixed: "Read IFMIS PDF or photo (Model …)" and a clearer hint |
| 21 | Import page did not take photos | Fixed: accepts images; a voucher read from a photo is always "Needs a look" |
| 22 | First commit changed line endings of two forms | Fixed: original line endings restored |

## Left to do

- Item lines of a Model 19 or Model 22 phone photo (tilted, grey paper) are still not read; the form says so and asks
  for the items. A clean, straight scan reads them. This is the table reader in `frontend/src/utils/slip-ocr.ts`
  (`readItemTable`).
- On the Disposal phone photo, a description printed on two lines can come out in the other order ("Computer LapTop").

## Checked in the browser (local copy, 31 Dec 2026)

Items 2, 3, 4, 6, 7, 8, 9, 10, 14, 15, 16, 17, 18, 19 and 21 were clicked through on the local app with the sample
PDFs and phone-style photos. The Dashboard date no longer ends in a double full stop.

## Open questions (settled from the evidence; change only if the store says otherwise)

- **/A vs /B suffix (item 1):** every Model 22 seen ends "/A Inventory", including two real vouchers from different
  years, and the form's own example is "0004653/A Inventory". No /B was found. The rule that ignores the suffix stays.
  Ask the storekeepers if a /B ever exists.
- **005 item codes (item 13):** commit `7d5c42e` (20 Oct 2026) set "only IFMIS codes starting with 3 are fixed
  assets", and a test asserts 005101101.0002 is a consumable. The code stays; the badge under a code can change it on
  a single voucher. Confirm with the storekeepers.

## On another computer

1. `git fetch origin && git checkout feat/person-first-flows`
2. Install dependencies in `backend` and `frontend` (`npm install`).
3. Apply the branch's migration `202612310001_ifmis_source_file` (adds the optional "IFMIS source file" on vouchers,
   no backfill): `npx prisma migrate deploy` in `backend`, or rebuild the backend container, which runs it.
4. Local Docker: `docker compose -p moa-ams-local -f docker-compose.yml -f docker-compose.local.yml build backend nginx`
   then `... up -d --no-deps backend nginx`.
5. Checks: `npx tsc --noEmit -p tsconfig.app.json` in `frontend`, `npx tsc --noEmit -p tsconfig.json` in `backend`.
