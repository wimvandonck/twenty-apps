# Brevo sync

An optional Twenty app that keeps Brevo in step with the Consents app and with Twenty's lists. Twenty stays the source: consents and memberships are recorded there and copied to Brevo, and unsubscribes in Brevo come back as withdrawn consents.

# What it syncs

- **Consents → contact attributes.** Every email type becomes a true or false contact attribute named `CONSENT_` and the type's name in capitals, without accents or punctuation: "Nieuwsbrief" becomes `CONSENT_NIEUWSBRIEF`. The app creates the attribute in Brevo when it is first needed. Build segments in Brevo on these attributes, such as "CONSENT_NIEUWSBRIEF is true". After renaming or deleting an email type, delete its old attribute in Brevo and change the segments that use it: the app no longer updates it.
- **Lists → Brevo lists.** Lists with **Sync met Brevo** ticked get a Brevo list of the same name, in the folder set in the app's settings. Its id is kept in the list's **Brevo list ID** field. Joining or leaving such a list in Twenty, also through a form or the preferences page, adds or removes the contact in Brevo.
- **Required consent.** When a list has a **Required email type** (Consents app), only members with a granted consent for it are on the Brevo list. Withdrawing the consent takes the contact off right away; granting it again adds them. When you delete an email type, the app unticks **Sync met Brevo** on every list that requires it, which empties those Brevo lists. Otherwise Twenty would clear the requirement along with the trash and everyone on the list would get mail. Choose another email type before you tick it again.
- **Names and preferences link.** Contacts get `FIRSTNAME`, `LASTNAME` and, when the person has one, `PREFERENCES_URL`. The app creates these attributes when your Brevo account doesn't have them.
- **Changed and deleted people.** When someone's email address changes or the person is deleted, the contact with the old address leaves the Brevo lists and its `CONSENT_` attributes become false. The contact itself stays in Brevo; delete it there if someone asks to be forgotten.
- **Every night**, the app compares all contacts in Brevo with Twenty and corrects the differences, to catch up on anything missed. Leaving lists and withdrawn consents come first. A list or person that fails is skipped and logged. When the time or Brevo's rate limit runs out, the rest waits for the next night, so the first nights after installing can each do a part.

Twenty decides who is on a synced list. A contact you add to such a list in Brevo itself is taken off again the next night, and unticking **Sync met Brevo** empties the Brevo list. Lists you made in Brevo and that no Twenty list points at are never touched, except an empty one in the app's own folder with the name of a new synced list: the app uses that one. When you delete a list in Twenty, delete its Brevo list too.

People without an email address are skipped.

# Unsubscribes

When someone unsubscribes from a Brevo campaign, Brevo's webhook tells the app. The app withdraws all their consents in the Consents app, with Brevo as the source, and takes them off the Twenty lists the campaign was sent to. Brevo itself blocks the contact for marketing mails. The app only acts when exactly one person in Twenty has that email address, ignoring case; otherwise it changes nothing. Brevo may send several unsubscribes in one call (a batched webhook); each is handled. When withdrawing the consents or leaving a list fails, the app still does the rest and answers with an error, so Brevo sends the unsubscribe again.

To let people leave one kind of email without leaving all of them, put a link to `{{ contact.PREFERENCES_URL }}` in your campaigns, next to Brevo's own unsubscribe link. It opens the person's preferences page of the Consents app.

Someone who unsubscribed in Brevo stays blocked there, also when they later give consent again in Twenty. Unblock the contact in Brevo by hand when that happens.

# Setting up

1. Create an API key in Brevo (SMTP & API → API keys) and choose a random webhook token of at least 24 characters. A shorter token still works, but is easier to guess; the webhook logs a warning.
2. In Twenty, open the app's settings and fill in **Brevo API key** and **Webhook token**. **Brevo folder** is where new lists go, "Twenty" by default.
3. In Brevo, add a marketing webhook (Contacts → Settings → Webhooks) for **Unsubscribed**, with this address, replacing the host with your workspace's public functions address and the token with yours:

   ```
   https://<workspace>.withtwenty.com/s/brevo/webhook?token=<your-token>
   ```

   Brevo only passes the token in the address, so it can end up in access logs. Change it now and then, in both places at once.

4. Tick **Sync met Brevo** on the lists to sync.

Without an API key the app does nothing.

# Development

```bash
yarn install
```

```bash
yarn test:unit
```

```bash
yarn typecheck
```

```bash
twenty app apply
```
