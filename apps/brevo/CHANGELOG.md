# Changelog

All notable changes to this application are documented in this file.

## Unreleased

- A list with a required email type only has members with a granted consent for it on its Brevo list; withdrawing takes the contact off
- The nightly sync compares Brevo with Twenty and also takes off contacts who left, were deleted, changed address or are on a list that is no longer synced; it covers everyone with a consent, not only list members
- A changed email address or a deleted person leaves the Brevo lists right away
- A person's preferences link is written to the PREFERENCES_URL attribute
- Leaving a list after an unsubscribe in Brevo works; Twenty refused the removal
- A sync that fails on a rate limit, a server error or a lost connection is tried again
- A consent withdrawn while the contact is being written no longer ends up as granted in Brevo
- A webhook token shorter than 24 characters logs a warning; choose a longer one in the app's settings and in the webhook address in Brevo
- A consent is no longer left out when Twenty can't be read for a moment; that person is counted as failed and written the next night
- The nightly sync goes on when one list fails, waits when Twenty's limit on requests is reached, and starts with other people each night, so nobody stays at the end of the queue
- The FIRSTNAME and LASTNAME attributes are created in a Brevo account that names them differently
- An unsubscribe still takes the person off the lists when withdrawing the consents fails, and Brevo is asked to send it again
- Batched webhooks, with several unsubscribes in one call, are handled
- An address with spaces around it is removed from a Brevo list under the same spelling it was added with
- Deleting an email type stops the sync of lists that require it; before, everyone on such a list could end up on the Brevo list once Twenty emptied its trash
- Consents reach Brevo before the lists do, and one list Brevo refuses no longer holds back the others
- Deleting a consent takes the contact off the lists that require it right away, not the next night
- People added at the same moment to a new list no longer leave a second Brevo list behind
- Someone with two consents for one email type, after merging two people, counts as withdrawn when one of them is
- The nightly sync makes a new Brevo list for one that was deleted in Brevo, and uses an empty list an earlier run left behind
- The app's folder in Brevo is also found in an account with more than 50 folders
- The logs hold no names, addresses or consents
- An unsubscribe no longer fails when the Consents app takes the person off the list at the same moment

## 0.1.0

- Consents become CONSENT_ attributes on Brevo contacts, created when first needed
- Lists with "Sync met Brevo" get a Brevo list; joining and leaving follow right away
- Nightly full sync of synced lists and consents
- Unsubscribes in Brevo withdraw consents and list memberships in Twenty
