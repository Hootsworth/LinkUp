# Publishing a stable LinkUp release

Use a numeric version, for example 1.0.1. Update the root and signaling packages and lockfiles, the Rust crate and lockfile, and the version in the desktop header. Write the release description in `releases/v1.0.1.md`. Keep the signing key private. Never put private keys in a commit, command argument or build log.

1. Run `npm test`, the Rust tests and the session tests described in the README. Test real screen sharing and input on supported platforms before distribution.
2. Push the candidate to a branch matching `codex/release-*`. The Release workflow builds four targets and validates the signatures without publishing. Inspect the combined release-assets artifact and test the installers.
3. Merge the tested code into main. Push a new tag matching the package version. The tag workflow validates signed updates, assembles all required installers, generates SHA256SUMS and latest.json, and publishes the GitHub release. Never move a published version tag. If a release fails, leave the previous stable release in place until the replacement passes.
4. Check the stable download buttons and update manifest. Keep the same platform filenames for future releases. GitHub Pages publishes the docs directory of main. Its script reads the latest public release notes from GitHub and falls back to the built-in changelog if offline. Keep a historical entry in docs/index.html for each shipped version.

GitHub Actions reads the dedicated signing key from the LinkUp repository secret LINKUP_UPDATER_KEY. The matching public key is pinned in src-tauri/tauri.conf.json. Maintain a protected offline backup. Key rotation requires a migration release signed by the currently trusted key. The updater never needs the private key on client devices.

For an offline signature check run `node scripts/release.mjs --verify PATH_TO_PACKAGE` with the corresponding .sig alongside the file. To validate a complete staging directory and regenerate its manifest and checksums, run `node scripts/release.mjs PATH_TO_DIRECTORY` from the matching source checkout.

The [Homebrew tap](https://github.com/Hootsworth/homebrew-tap/actions/workflows/linkup.yml) checks for stable versions every six hours. Run its refresh workflow manually once the release is public for immediate availability. Confirm the cask version and both architecture hashes against SHA256SUMS.
