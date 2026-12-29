# yt-debloat

A personal browser extension that removes nuisances from YouTube. It is built for [Zen](https://zen-browser.app/) on Windows and signed-in use has only been checked there. It needs a browser based on Firefox 142 or later.

It is plain JavaScript on Manifest V3, with no build step and no dependencies in the shipped extension.

## Features

Each one has its own switch, in the toolbar popup and on the options page. All are on by default.

| Feature | What it does |
|---|---|
| Hide Shorts | Removes Shorts from the home page and the video page, and the Shorts button from the left menu. They stay everywhere else, such as in search |
| Hide Mixes | Removes the Mixes that YouTube generates, on every page and on the end screen of a video. Playlists stay, and so do the panel of a Mix that is already playing and an artist's Mix button in search |
| Filter low-view videos from other channels | Hides videos with fewer than 1,000 views from channels you are not subscribed to, on home, in search and beside a video |

### The low-view filter

- **It starts in dry-run.** Videos get a label that says what would be hidden, and nothing is hidden by this filter until you turn **Dry-run** off. While it is on, the options page collects a report of the latest decisions about videos with few views.
- **If in doubt, the video stays.** That covers unreadable view counts, unknown channels, collaborations, livestreams and premieres.
- **It needs your subscription list.** The extension reads it from YouTube while you are signed in and refreshes it daily. Without a complete list from the last 7 days, the filter hides nothing.
- **YouTube must be in English.** The filter is only designed for English view counts. Text that it does not recognize leaves the video visible.

## Privacy

The extension only has access to `www.youtube.com` and to its own storage. Settings, the subscription list and the decision report stay in your browser. It makes requests only to YouTube, to read your subscriptions, and does not use the YouTube Data API.

To read your subscriptions, it computes an authorization header from YouTube's session cookie. The header is sent only to `www.youtube.com`, and neither it nor the cookie is stored. The names of the enabled CSS features are also kept in YouTube's local storage, so that hidden sections do not flash while a page loads.

## Installation

### Temporary, for development

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and choose `extension/manifest.json`.
3. Reload any open YouTube tab.

It disappears when the browser closes. Removing it probably also deletes its settings and subscription list, so avoid this in an everyday profile.

### Permanent

This needs a package signed by Mozilla. It is signed as unlisted, so it is not published in the add-ons catalog. Run these steps on Linux or in WSL, after `npm ci`.

The add-on ID in `extension/manifest.json` belongs to the author's Mozilla account. To sign your own copy, change `browser_specific_settings.gecko.id` there and in `test/manifest.test.js`.

1. Create API credentials on [addons.mozilla.org](https://addons.mozilla.org/developers/addon/api/key/) and save them in `~/.config/yt-debloat/amo.env`, with permissions `600`:

   ```
   WEB_EXT_API_KEY=...
   WEB_EXT_API_SECRET=...
   ```

2. Every signed upload needs a new version. Run `npm version <x.y.z> --no-git-tag-version` and set the same one in `extension/manifest.json`.
3. Run `./scripts/sign.sh`. The `.xpi` is saved in `web-ext-artifacts/`.
4. In `about:addons`, open the gear menu, choose **Install Add-on From File...** and select the `.xpi`.

If nothing happens on YouTube, check that the extension has access to `www.youtube.com` in `about:addons`, under **Permissions**.

## Development

Requires Node.js 22.22.2 or later in the 22 line, 24.15 or later in the 24 line, or 26 and above.

```sh
npm ci            # install the development tools
npm test          # run the tests
npm run lint      # check the extension with web-ext
npm run package   # build an unsigned package in dist/
```

| Path | Contents |
|---|---|
| `extension/` | The extension |
| `extension/src/features/` | The feature registry, the CSS rules and the filters |
| `extension/src/core/` | Settings, card reading, subscriptions and the rest of the shared code |
| `test/` | Automated tests, with reduced YouTube markup and invented data in `test/fixtures/` |
| `probe/` | A throwaway extension used to study YouTube's markup |
| `docs/` | Design, progress and nuisance log |

To add a feature, start with a row in [`docs/NUISANCES.md`](docs/NUISANCES.md), then follow the feature contract in section 3.3 of [`docs/PLAN.md`](docs/PLAN.md). [`docs/PROGRESS.md`](docs/PROGRESS.md) records what has been done and verified.

## License

[MIT](LICENSE)
