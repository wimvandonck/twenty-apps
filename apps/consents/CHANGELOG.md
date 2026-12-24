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
- Only people with a granted consent stay on a list with a required email type, because Twenty's own campaigns do not look at consent. Who withdraws leaves those lists, who signs up through a form joins once they confirm, and every hour the app takes off whoever is left without consent. This also applies to members from before this version
- Someone with several consents for one email type, as after merging two people, counts as withdrawn as soon as one of them is; before, an unsubscribe could leave the other one granted
- A consent change that is filled in or corrected later counts, and one without an action is ignored
- A consent gets the date of the change that decides its status, not of the moment the app read it
- Someone who got another person's preferences link through an import or a merge gets their own back
- The preferences page shows an email type that is no longer active to people who gave consent for it
- After a large import nobody is taken off a list while the app is still working through the consents, and someone who waited for a consent joins the list even when Twenty was busy at that moment
- Saving the preferences page no longer fails when the app changes the same list membership at that moment
- A consent change that is corrected to withdrawn by hand is also followed when Twenty was too busy to tell the app

## 0.1.0

- Email types, consents and consent changes, with the status of a consent always following its history
- `POST /s/consents/changes` for other apps to record consents
- Double opt-in: one confirmation mail and link per submission, sent through Brevo when a key is set, retried every hour
- Public confirmation page and personal preferences page with permission and topic sections
- Lists can require an email type and be shown on the preferences page
- A preferences link on every person
- Mail and pages in Dutch, French and English; labels in Dutch and French
