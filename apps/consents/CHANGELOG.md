# Changelog

All notable changes to this application are documented in this file.

## Unreleased

- A signing secret shorter than 32 characters logs a warning. It keeps working, because changing the secret makes every link sent so far stop working
- A granted consent stays granted however many times a form is sent again; before, 200 repeats made it pending and sent a confirmation mail
- A request repeated within 15 minutes of the confirmation mail keeps the link and sends no new mail
- A confirmation link works for the request it was sent for only, and the page no longer says a subscription is confirmed when nothing was
- Saving the preferences page changes only what the person changed on the page they saw, and keeps list memberships when the browser runs no JavaScript
- A change added by hand without a date counts from the moment it was created
- A rate limit or an error from Twenty is no longer read as a record that does not exist: the pages ask to try again later and `POST /s/consents/changes` answers 503
- The hourly run sends waiting confirmation mails first and fills in at most 300 preference links per run
- Leaving a list on the preferences page works: the app asked Twenty to destroy the list membership, which its role doesn't allow
- An imported consent with a status keeps its own grant or withdrawal date instead of getting the day of the import
- The public pages allow only their own styles, script and forms to load
- A first name longer than 40 characters is cut off in the confirmation mail, and one that reads like a link is left out
- Withdrawals from a bulk edit or an import are no longer lost when Twenty can't keep up: the app asks to run again, and every hour it corrects consents and history that differ, where a withdrawal wins
- A request through a form no longer brings back an older grant when the withdrawal set by hand was not in the history yet
- A change dated in the future counts from the moment it was created, so a later withdrawal stands
- After a new signing secret, the preferences links already on people are renewed
- Waiting confirmation mails go out a few at a time and the hourly run waits when Twenty's limit on requests is reached; before, a longer queue could end without any mail sent
- The manual warns that Twenty's own campaigns do not look at consent

## 0.1.0

- Email types, consents and consent changes, with the status of a consent always following its history
- `POST /s/consents/changes` for other apps to record consents
- Double opt-in: one confirmation mail and link per submission, sent through Brevo when a key is set, retried every hour
- Public confirmation page and personal preferences page with permission and topic sections
- Lists can require an email type and be shown on the preferences page
- A preferences link on every person
- Mail and pages in Dutch, French and English; labels in Dutch and French
