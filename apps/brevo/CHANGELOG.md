# Changelog

All notable changes to this application are documented in this file.

## Unreleased

- The webhook token must be at least 24 characters; a shorter one is ignored and the webhook refuses every call. Set a longer token in the app's settings and in the webhook address in Brevo
- A consent is no longer left out when Twenty can't be read for a moment; that person is counted as failed and written the next night
- The nightly sync writes someone on several lists once, reads the email types once, and goes on when one list fails
- An unsubscribe still takes the person off the lists when withdrawing the consents fails, and Brevo is asked to send it again
- Batched webhooks, with several unsubscribes in one call, are handled
- An address with spaces around it is removed from a Brevo list under the same spelling it was added with

## 0.1.0

- Consents become CONSENT_ attributes on Brevo contacts, created when first needed
- Lists with "Sync met Brevo" get a Brevo list; joining and leaving follow right away
- Nightly full sync of synced lists and consents
- Unsubscribes in Brevo withdraw consents and list memberships in Twenty
