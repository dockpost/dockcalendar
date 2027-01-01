# Dockcalendar

The calendar view of [Dockpost](https://github.com/dockpost/dockpost), the open-source,
add-on based mail client: day, week and month view, with an all-day row, overlapping events
side by side and the current time; the calendars of every account shown or hidden; creating,
editing and removing events, one occurrence or the whole series; dates and times typed the way
you write them ("930", "4.3.") or picked; reminders, which Dockpost shows as notifications;
guests, suggested from your contacts, with their answers, and a question before they get mail;
dragging an event to another time or day, with undo; keyboard shortcuts (T, J/K, N, D, W, M, Z).

It fills Dockpost's `calendar.view` slot as add-on `dockpost.calendar`, and talks to
Dockpost only through the public [SDK](https://www.npmjs.com/package/@dockpost/sdk) and
[components](https://www.npmjs.com/package/@dockpost/components). It moved here from the
Dockpost repository with its history.

## Install

Dockpost offers it in its first-run setup, and under Add-ons → Available add-ons.

## Development

```sh
npm ci
npm run check && npm test && npm run build   # what CI runs; the add-on lands in dist/
```

To try a change, run a development build of Dockpost with this add-on's `dist/` (see the
Development section of Dockpost's README). A released Dockpost installs a `dockpost.*` add-on
only when it is signed with the project key, so a package built here does not install there.

## Releasing

1. Set `version` in `addon.toml` and commit it.
2. Tag the commit `v` plus that version and push the tag.
3. `.github/workflows/release.yml` builds the add-on, signs it with Dockpost's project
   key (the Actions secret `ADDON_SIGNING_KEY`) and publishes it as a release. Its
   summary shows the version's entry: add it under `dockpost.calendar` in Dockpost's
   `registry/v2/index.json` in a pull request.

## Licence

[MPL-2.0](LICENSE).
