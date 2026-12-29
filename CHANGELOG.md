# Changelog

All notable changes to the CHTM Cooks frontend are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.15] - 2026-12-29

### Added
- Request equipment: clicking a piece of equipment, in step 1 or in
  Review, opens its details.

### Fixed
- Equipment details opened outside the catalog show the real limit of 5
  pieces per request.

## [2.0.14] - 2026-12-25

### Added
- Log deed of donation: every row shows its equipment's photo. New
  equipment needs one, uploaded or taken with the camera.

### Changed
- Process walk-in: the category and sort lists sit side by side.

### Fixed
- Return inspection: the Good, Damaged, Missing and Extra boxes are the
  same size, and the totals keep their whole words on phones.

## [2.0.13] - 2026-12-25

### Added
- Superadmin: an Activity log page, with archived and recently deleted
  equipment. Admins and superadmins can restore from it.
- Sizes show beside same-name equipment when packing, lending, returning
  and in the student's request.

### Changed
- Photos up to 25 MB can be chosen. Large ones are made smaller before
  they are sent, because the hosted site refuses anything over 4.5 MB.
  A signed deed as PDF can be up to 4 MB.
- Support chats update through the shared live connection, on both sides.

### Fixed
- Walk-ins find every student, class and piece of equipment, not only
  the first 100 (50 classes).
- A walk-in due today is due at the end of the day.
- Saving a donation with a photo works.
- Support chat: ARIA's answer and staff replies show in the open chat,
  without `###` and `**` marks.
- The staff shortcut sign-in lets admins in, and ends the session when
  the wrong shortcut is used.
- A declined request names the person who declined it.
- Students see the right number of pieces to bring for a replacement, and
  the dashboard no longer says "you can borrow" while borrowing is on
  hold.
- A person's details count only equipment they really borrowed.
- The equipment import template has the Category column it needs.
- "Fix the count" starts from the number on the shelf.
- File names and dates use the Philippine day before 8 AM too.
- Dark mode: text in the report export and import windows is readable.
- The Requests page loads its classes together, not one by one.

## [2.0.12] - 2026-12-24

### Changed
- Student catalog: choosing another page goes back to the top.
- Student catalog: 5 cards a row on computers, 4 on tablets and 2 on
  phones, so rows are full.

### Fixed
- Student catalog on phones: the request bar no longer covers the page
  buttons.

## [2.0.11] - 2026-12-24

### Changed
- The clock for the pickup and return time opens as a pop-up, with the
  chosen day, both times and how long the student has the equipment.

### Fixed
- Welcome tour on phones: the tour card no longer covers the field it
  points at.

## [2.0.10] - 2026-12-24

### Added
- Pickup and return time are picked on a clock: tap a number or drag the
  hand. The return offers only the hours after the pickup.

### Changed
- Students can book only the day after tomorrow or the day after that
  (needs backend 2.0.10). The rules, terms, welcome tour and landing page
  say the same.
- Times are whole hours, from 8:00 AM to 5:00 PM.
- The day and class cards are side by side at equal width.

## [2.0.9] - 2026-12-21

### Added
- Custodian dashboard: Under review opens a list of the requests waiting
  for an instructor; a row opens the request. View only.
- Person panel: every number (approved, handed over, all requests, a
  student's requests, pieces, returned, missing, not picked up, year and
  block) opens its list, with status filters.
- Equipment panel: Category, Type, Size or specification, Last month's
  count and Donated pieces open the equipment, count changes or donors
  behind them. Instructors' Inventory boxes do the same.
- Back from a record returns to the list it was opened from.

### Fixed
- Superadmin dashboard: Under Review opened the Being prepared tab.

## [2.0.8] - 2026-12-20

### Added
- Every summary card in Reports is clickable and shows the records behind
  its number, with a note saying what is shown and a Show all button.
- On the Reports overview, clicking a status, a day (or week) or a
  busiest-hours cell opens the requests behind it.
- All borrowing can be filtered by the Resolved status.

### Changed
- Lists on phones give a person's name and details the full card width;
  long emails end in "…". Notification times sit under the message.
- Report chart bars, the activity log and the rules page's trust score
  get more room on phones.

### Fixed
- Settings > Text size: the size buttons and the sample no longer run off
  the screen on phones.
- Page-number buttons wrap on small phones instead of being cut off.
- Requests per day and Busiest days and hours show Philippine time (needs
  backend 2.0.8). Weeks start on Monday.

## [2.0.7] - 2026-12-19

### Added
- Admins log confidential requests from Walk-ins and move them along
  (mark prepared, release, mark returned). They can pick themselves as
  the requester.

## [2.0.6] - 2026-12-19

### Added
- Admins get the Support inbox (System menu), the same page as the
  superadmin's, now one shared component.
- Admins do the custodian's request steps (ready for pickup, hand over,
  check returns, mark missing, record replacements, reminders), cancel
  requests and scan request slips.
- Admins log one donation, log a deed of donation, import donations and
  upload signed deeds. The Confidential tab stays view-only for them.

## [2.0.5] - 2026-12-19

### Added
- Admins record and return walk-ins from Walk-ins (Process walk-in,
  Return, Process return) and from the dashboard's Process walk-in
  shortcut. The confidential and donation tabs stay view-only for them.
- Walk-in details show who lent the equipment and who checked the
  return, each with their role.

### Changed
- Request timelines name an admin or superadmin who did a step with
  their role, e.g. "Ana Reyes (Admin)".

## [2.0.4] - 2026-12-19

### Changed
- Admins approve and decline requests from every class on Requests (one
  at a time or several at once); the header, tip and tour say so.

## [2.0.3] - 2026-12-19

### Added
- Walk-in replacement cases: cases opened by a damaged or missing walk-in
  show the walk-in reference and borrower and link to Walk-ins; Ping shows
  only when the borrower has an account. Walk-ins whose equipment is all
  replaced show as Resolved, with a Resolved filter.

### Changed
- Remove warnings say what really happens: equipment goes to the recycle
  bin, and equipment out on loan, booked or owed is kept (bulk remove names
  what was kept). User and class remove warnings say records block removal.

## [2.0.2] - 2026-12-18

### Added
- Clicking a small equipment photo anywhere opens it full size; the name or
  row still opens the equipment's details.
- Request equipment shows long equipment lists 10 per page: Your equipment,
  the review list, the Add equipment list and a sent request.

### Fixed
- Reports > Equipment tables (Equipment running out, Changes and monthly
  count, Donations) show each equipment's photo, and the name opens its
  details.

### Security
- Uploads check the session and the file's real bytes; strict nonce-based
  CSP; every call to the API sends the shared BFF secret and client IP.
- Remember me keeps only the email; offline pages are saved only for
  keep-me-signed-in sessions and never for pages listing other people.
- CSV exports neutralize formula cells; old Mongo/JWT code and unused
  packages removed. Needs `BFF_SHARED_SECRET` and the `CLOUDINARY_*` vars.

## [2.0.1] - 2026-12-17

### Fixed
- A failed class check no longer tells a student they are not enrolled: the
  catalog and Request equipment show a "We couldn't check your classes"
  notice with a Retry button, and adding equipment or sending the request
  waits until the check succeeds.
- Brought in the 1.x fixes from main (request cart filling itself, and the
  Enrollment Required banner showing while loading); 2.0 already covered
  most of them.

## [2.0.0] - 2026-12-17

A full redesign of every page for every role.

### Added
- A shared design system (`redesign.css`) and one app shell (sidebar, top bar,
  bottom bar, QR scan) for all roles.
- One details panel for the whole app: clicking any equipment, request number,
  person or replacement case opens its details on top of the current page.
- Photos of people and equipment throughout, and the photos open their details.
- Replacement cases with a ratio (1:3 by default), a unit price kept from when
  the case opened, a full history of who changed what, pings and receipts.
- A student card for equipment still owed, and a request tracker with a
  full-screen QR code.
- An equipment panel with counts, trends, the records behind each number and a
  replacement ledger.
- Rebuilt role dashboards, requests workspace, history, reports, walk-ins and
  account pages.

### Changed
- Students book from the day after tomorrow up to a week ahead and have one
  open request at a time.
- Admins can manage equipment; instructors can edit an item's details.

### Removed
- The old replacement obligation modal, the separate QR card on the request
  page, and the per-role navigation components.

## [1.0.0] - 2026-10-15

The first production release.

[2.0.1]: https://github.com/lizy3yo/CHTM_Cooks-frontend/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/lizy3yo/CHTM_Cooks-frontend/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/lizy3yo/CHTM_Cooks-frontend/releases/tag/v1.0.0
