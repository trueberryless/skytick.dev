# Skytick

[![Nuxt UI](https://img.shields.io/badge/Made%20with-Nuxt%20UI-00DC82?logo=nuxt&labelColor=020420)](https://ui.nuxt.com)
[![Netlify Status](https://api.netlify.com/api/v1/badges/134d6369-4f7c-4598-b256-f701619c6dab/deploy-status)](https://app.netlify.com/projects/skytick/deploys)

Skytick is a calm, private-by-default todo list built on [ATproto](https://atproto.com). Your lists live in your own ATproto account instead of a traditional app database, so you own your data and can delete it in one click. Lists are private unless you share them with people or publish them. It works offline as an installable PWA and syncs when you reconnect. Try it at [skytick.dev](https://skytick.dev).

## Features

- Private lists by default, stored in a private space of your ATproto account
- Shared lists that the people you invite can see and edit, built on atproto spaces
- Public lists anyone can read with a link, even without an account
- Due dates, recurring tasks, subtasks, stars, notes and links
- Optional task reminders as push notifications, even when the app is closed
- Offline-first PWA that syncs when you reconnect
- Works without an account, sign in with ATproto to sync across devices
- Full keyboard navigation, dark and light mode, and accent colors
- Community-reviewed interface translations

## Translations

Skytick is available in several languages. The English text is written by hand; the other languages were first drafted with AI and are being checked by native speakers one by one. See which ones are done, missing or outdated on the [translation dashboard](https://i18n.skytick.dev) and on [skytick.dev/translations](https://skytick.dev/translations).

**Speak one of these languages?** You can help without writing code: [review a translation](https://skytick.dev/translations/review) string by string next to English, fix what sounds wrong and approve it. Everyone who checks a language is credited by name. See [Checking translations](CONTRIBUTING.md#checking-translations) for details.

## AI disclosure

Skytick is built by one developer with a lot of help from AI:

- Much of the code was written with the help of AI. A person reviews, tests and ships every change, and is responsible for it.
- The interface translations were first drafted with AI. Until a native or fluent speaker has checked a language, the app marks it as an AI draft and asks speakers of that language for help. Checks are recorded in [`app/data/verifications`](app/data/verifications/README.md).

Contributions made with AI tools are welcome too, as long as they are disclosed in the pull request and reviewed by the person opening it.

## License

Licensed under the MIT license, Copyright © trueberryless.

See [LICENSE](https://github.com/trueberryless/skytick/blob/main/LICENSE) for more information.

Made with ❤️
