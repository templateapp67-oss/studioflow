# NEXORA staff attendance register

This module is attached to the shared owner workspace, so the same owner tool is available across all 16 salon templates.

## Manual attendance

- Staff profiles sync from the current salon's Team & Specialists list.
- Each staff member can have a weekly shift, weekly off, shift start/end, and break allowance.
- The owner can record check-in, check-out, break start/end, and manual daily status.
- The database records timestamps, source, notes, optional location coordinates, worked minutes, overtime, and an audit event.
- Late status uses the salon's grace period; exact arrival-delay minutes are stored for reports. Half-day status is calculated when the completed work duration is below half of the scheduled duration. Open shifts show live worked time and subtract active breaks.
- Approved leave automatically creates an on-leave attendance entry. Actual punches are never overwritten.
- Monthly reports can be exported as CSV. The owner can inspect recent audit events in the activity-history tab.
- If a staff member forgets to check out on an earlier date, the owner can select that date, enter the actual check-out time and a reason, and close the open shift. This correction is audited and limited to shifts no older than 48 hours; older cases are blocked for review rather than guessing payroll time.
- A new check-in is blocked while any of the previous 90 days contains an unfinished shift. Owners cannot mark a day with a recorded check-in as absent, leave or holiday.

## Database and release gates

Owner-scoped RLS protects operational rows. The authenticated owner API verifies the user JWT and salon workspace before privileged manual punches and corrections. Validate shifts, breaks, leave, overtime, owner isolation and CSV export before release. No biometric enrollment, external machine integration or biometric storage is included.
