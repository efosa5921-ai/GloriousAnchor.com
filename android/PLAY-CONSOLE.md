# Putting Glorious Anchor on Google Play: what is left, for a session on the owner's Mac

Everything that can be done from the repository is done. What is left happens in the Play Console, in the owner's
signed-in Chrome, so it needs a Claude session that runs **on the Mac** with Claude in Chrome (the way Evangelism
Bible's store work is done), not a cloud session.

## What exists

- **The signed package**: branch `android-release` of this repository holds `glorious-anchor-<version>-upload.aab`
  (for Google Play, about 1.4 MB, small enough for Claude in Chrome's file upload) and the matching `.apk` (to try on
  a phone). Fetch without signing in:
  `git clone --depth 1 -b android-release https://github.com/efosa5921-ai/gloriousanchor.com ga-android-release`
  A newer one is made by running the **Android app** workflow; each run has a higher version code.
  Never upload a file with `TESTKEY` in its name.
- **Listing text and the answers to Google's questions**: `android/store-listing.md`.
- **Pictures**: `android/store/` (`app-icon-512.png`, `feature-graphic-1024x500.png`, `phone-1` … `phone-6`).
- **The upload key** is on the Mac in `~/Documents/gloriousanchor/glorious-anchor-android/` and in the repository's
  secrets. It is not needed for any step below. Never copy it anywhere.

## Decisions already made by the owner

- Package name `com.gloriousanchor.app`. It can never be changed after the app is created.
- Same Play developer account as Evangelism Bible (that project's `CLAUDE.md` says which account to choose first).
- Name: the owner chose "Glorious Anchor: Christian News & Prayer"; if the store title allows only 30 characters, use
  `Glorious Anchor: News & Prayer`.
- Free, no ads, category News & Magazines, privacy policy `https://gloriousanchor.com/privacy/`.

## Steps in the Play Console

1. **Create app**: name as above, English (United States), App, Free. The two declarations on that form are the
   owner's to tick.
2. **Internal testing → Create new release**: accept Play App Signing, upload the `.aab`, save. Add the owner's
   address to the testers list.
3. **Main store listing**: short and full description from `android/store-listing.md`; icon, feature graphic and the
   six phone screenshots from `android/store/`.
4. **App content** (privacy policy, ads, app access, content rating, target audience, news apps, data safety): fill
   in from `android/store-listing.md` and save as drafts. These are declarations in the owner's name: show the owner
   each one and let the owner submit it.
5. **App signing page** (Test and release → App integrity, or Setup → App signing): copy the **SHA-256 certificate
   fingerprint of the app signing key**. It is public.
6. **Add that fingerprint to the site**: in `src/.well-known/assetlinks.json` add it to `sha256_cert_fingerprints`
   beside the one already there (the upload key's), commit on `claude/christian-news-aggregator`, fast-forward `main`
   and push both. Until this is live the Play Store copy of the app shows a browser address bar. Check with
   `curl -s https://gloriousanchor.com/.well-known/assetlinks.json`.

## What stays with the owner

- Any click that sends something to Google for review or rolls a release out, and every legal declaration.
- If Google asks for a closed test with a number of testers before production (it did for Evangelism Bible), the
  testers and their feedback.

## When done

Tick the Android items on GitHub issue #2 ("My to-do list") and add a line to `CHANGELOG.md` only when the app is
actually available to the public.
