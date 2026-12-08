# Contributing

First off, thank you for considering contributing to `skytick.dev`. It's people like you that make the open source community such a great place to learn, inspire, and create.

## Development

Requires Node 22+ and pnpm.

```bash
pnpm install
pnpm dev
```

### Preview the production build locally

```bash
pnpm build && pnpm preview
```

### Checks and tests

```bash
pnpm check:all
pnpm test:e2e
```

`check:all` runs formatting, lint, typecheck, knip, `pnpm i18n:check`, `pnpm translations:check` and the unit and integration tests with coverage. `test:e2e` builds the app and runs the Playwright tests in Chromium; run `pnpm exec playwright install chromium` once first. CI runs the same checks on every pull request. See [tests/README.md](tests/README.md) for the layout, conventions and helpers.

## Translating the interface

UI strings live in [`i18n/en.json`](i18n/en.json) (the source) with one file per language beside it, such as [`i18n/de.json`](i18n/de.json). To add a language, copy `en.json`, translate the values, and register the locale in [`app/utils/i18n.ts`](app/utils/i18n.ts) with its text direction.

Messages with a count use the language's [CLDR plural categories](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html), separated by `|` in the order zero, one, two, few, many, other, keeping only the categories the language has. English has two forms (`{count} card | {count} cards`), Russian four, Arabic six and Japanese one. A message that reads the same for every count can have a single form. `pnpm i18n:check` verifies the number of forms and that every language has the same keys as `en.json`.

## Checking translations

Most translations were first drafted with AI. They are usually close, but only a native or fluent speaker can tell whether they sound natural. The app is honest about this: languages that nobody has checked yet show a small notice that links to [skytick.dev/translations](https://skytick.dev/translations).

### For translators

Open the [review page](https://skytick.dev/translations/review), pick your language and which part of the interface to review (such as Settings), and read it string by string next to English. Fix anything that sounds wrong right there. Each section has to stay on screen for a moment before you can confirm it, and once every section is confirmed you can approve the file. The Approve button opens a prefilled [🌐 Translation review](https://github.com/trueberryless/skytick/issues/new?template=2_translation_check.yaml) issue, and Only send my changes opens a [✏️ Translation fix](https://github.com/trueberryless/skytick/issues/new?template=3_translation_fix.yaml) issue that suggests your fixes without approving the file. Your progress is saved in the browser, so you can take breaks. If someone has checked the file before, the review page opens on only the strings that are new or changed since then, and you can still switch to the whole file.

The [translation dashboard](https://i18n.skytick.dev) (built with [Lunaria](https://lunaria.dev)) lists every language with its missing and outdated keys. A file can be complete and still be an unchecked AI draft, which is why checks are tracked separately and credited on [skytick.dev/translations](https://skytick.dev/translations).

### For maintainers

- The review page writes a JSON block into the issue with the language, the file, the commit it was reviewed at, the changed strings and, for an approval, the reviewer's fluency. GitHub issue forms can only prefill text fields, which is why this is a JSON text field and not dropdowns.
- To approve a review, add the `translation-approved` label to the issue. The [Translation review](.github/workflows/translation-review.yaml) workflow validates it (keys exist in English, placeholders and plural forms match, nothing changed on `main` since the review) and applies the changes in place, without reformatting the file. For an approval it also adds an entry (GitHub username, optional name, fluency, date, the reviewed commit, the issue number and a fingerprint for every approved string) to [`app/data/verifications`](app/data/verifications/README.md). If something is wrong, the workflow comments on the issue instead. Fix issues without a JSON block have to be applied by hand.
- All approved reviews of a language collect in the same `translations/<code>` pull request, which lists every check, credits each translator as co-author and closes all their issues. Each review gets a comment with a before/after table of its changes. Reviews of different languages never touch the same files, so these pull requests don't conflict.
- When a checked file changes later, only the strings whose English text or translation changed, and new strings, need another review. The app shows the file as "New or changed" instead of "Checked" until someone approves them, and earlier reviewers keep their credit. See [`app/data/verifications`](app/data/verifications/README.md) for how the fingerprints work.
- `pnpm translations:check` makes sure every file in `app/data/verifications` belongs to an existing translation and is well formed.
- In Lunaria, a translation counts as outdated when English changed in a later commit than the translation. Commits that change English without needing new translations (typo fixes, formatting) can include `lunaria-ignore` or `fix typo` in the message, or a `@lunaria-ignore:<path>` line in the body. Preview the dashboard locally with `pnpm lunaria:build && pnpm lunaria:preview`, which serves it on port 4321 so it doesn't clash with the app on port 3000.
- Netlify builds the dashboard with `pnpm lunaria:build` and serves `dist/lunaria` at `i18n.skytick.dev`.

## Private, shared and public lists

Every list has a home, and its tasks and repeating tasks live in the same place:

- Private lists live in the `dev.skytick.vault` space of the account. If the PDS doesn't support spaces, they stay on the device.
- Shared lists each get their own `dev.skytick.shared` space, with the list's record key as the space key and a member list policy. Every member writes their copy of a record to their own repo in the space. Reading a shared list merges every member's repo and keeps the newest copy of each record, and deletions are written as copies with `deletedAt`. Shared lists use [`@atproto/lex-space`](https://www.npmjs.com/package/@atproto/lex-space), which handles the space credentials needed to read other members' repos; everything else goes through airspace.
- Public lists are normal records in the public repo, and `/p/<handle>/<list>` shows them read-only.

Sharing needs the `space:dev.skytick.shared` OAuth scopes. Accounts that signed in before they existed see an "Allow sharing" button, which signs them in again with the extra permission. A PDS only grants a `space:` scope for a space type whose lexicon is published, so publish the lexicons below before deploying a change to them. Until then, sign-in drops the sharing scopes and falls back to private and public lists.

## Settings and views

Settings follow the account. Accent color, language, hiding completed tasks and the lists sorted by date live in one `dev.skytick.preferences` record (record key `self`) in the `dev.skytick.vault` space. A change is saved on the device right away and written to the account a second later. On every sync the copy with the newer `updatedAt` wins. Guests and accounts whose PDS has no spaces keep their settings on the device.

Theme, view and single-key shortcuts depend on the device, so they are never synced and stay in `localStorage`. A phone and a laptop usually want a different view, light or dark mode follows the room and the screen, and single-key shortcuts only make sense with a keyboard. The settings page marks them with "This device".

There are three views, listed in `VIEWS` in [`app/utils/views.ts`](app/utils/views.ts): Focus, Lists and Board. Each option in the settings shows a small preview drawn by [`ViewPreview.vue`](app/components/ViewPreview.vue), shaped like a phone or a window depending on the screen. Lists is the default, and `v` switches to the next view.

## Publishing lexicons

The `dev.skytick.*` record schemas are defined in [`shared/atproto/lexicons.ts`](shared/atproto/lexicons.ts) and published to the account that `_lexicon.skytick.dev` points to. After changing them:

```bash
export AUTHORITY_IDENTITY=skytick.dev
export AIRSPACE_APP_PASSWORD=<app password of that account>
pnpm lexicons:plan
pnpm lexicons:publish
```

`lexicons:plan` builds the JSON into `lexicons/` and shows what would be created or updated without writing anything; it does not need the app password. `lexicons:publish` writes the changes.

## Reminders

Task reminders are Web Push notifications sent by two Netlify Functions in [`netlify/functions`](netlify/functions). The app sends the reminders of the open tasks (task title, time and endpoint of the device's push subscription) to `reminders`, which keeps them in the Netlify Blobs store `reminders` and replaces them whenever the list changes. `reminders-send` runs every 15 minutes (`*/15 * * * *`), sends every reminder that is due and deletes it, so a task title only stays in Netlify Blobs until the reminder has been sent (or until it is more than a day overdue). The server never reads any ATproto data, so private tasks and guest accounts work too. Reminders are always set to a full hour of the user's local time. They need three environment variables on Netlify:

```bash
npx web-push generate-vapid-keys
```

- `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`: the key pair printed by the command above.
- `VAPID_SUBJECT`: a contact URL for push services, e.g. `mailto:you@example.com`.

The functions only run on Netlify (or `netlify dev`). Under `pnpm dev` push is unavailable, and the app falls back to notifications that only appear while it is open.

Thank you for contributing! ❤️
