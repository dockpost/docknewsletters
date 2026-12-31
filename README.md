# Docknewsletters

The newsletter overview of [Dockpost](https://github.com/dockpost/dockpost), the open-source,
add-on based mail client: who sends mail that can be unsubscribed from, over all accounts and
the busiest first, with one place to unsubscribe and to archive or delete what is in the inbox.
It remembers what you unsubscribed from and says who still writes after ten days. Keyboard
shortcuts: J/K, U, C.

Finding newsletters asks only your own mail server; a sender hears from you when you confirm
that you want to unsubscribe
([ADR 27](https://github.com/dockpost/dockpost/blob/main/docs/decisions/0027-the-core-lists-newsletters-from-one-message-per-sender.md)).

It fills Dockpost's `newsletters.view` slot as add-on `dockpost.newsletters`, and talks to
Dockpost only through the public [SDK](https://www.npmjs.com/package/@dockpost/sdk) and
[components](https://www.npmjs.com/package/@dockpost/components).

## Install

Dockpost offers it under Add-ons → Available add-ons.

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
   summary shows the version's entry: add it under `dockpost.newsletters` in Dockpost's
   `registry/v2/index.json` in a pull request.

## Licence

[MPL-2.0](LICENSE).
