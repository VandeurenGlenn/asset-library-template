# Asset Library · GitHub Pages

Use this template to publish your media library from a GitHub repository that you own. The workflow converts uploads to WebP with Sharp and publishes the selected photos and JSON feeds to GitHub Pages.

1. Choose **Use this template → Create a new repository**. Select your account or organization as the owner. GitHub Free supports Pages from public repositories.
2. Open **Settings → Pages** and choose **GitHub Actions** as the source. Keep the default `github.io` Pages address for this version.
3. Open [New library](https://beheer-assets.dimac.be/nieuw), paste the new repo URL and generate a library key. Save the key in your password manager.
4. Under **Settings → Secrets and variables → Actions**, create the variable `ASSET_APP_URL` with the app’s origin and the secret `ASSET_LIBRARY_KEY` with the generated key. Enter the origin without a trailing slash.
5. Under **Actions → Publish asset library**, select **Run workflow** on the default branch. The run summary contains a link to the new library. Sign in with the generated key. You can remove the initial GitHub secret after this step.
6. Create a gallery and add photos. GitHub Actions converts them on a schedule or when you run the workflow manually. When the photos are ready, choose **Publiceren** in the gallery and run the workflow again or wait for the next scheduled run. Copy the photo or feed link for your website.

The app stores original files and drafts privately in Cloudflare R2. The Pages artifact contains only the published WebP variants, static SVGs and feeds for selected galleries. The workflow proves its identity through GitHub Actions OIDC. Setup binds the GitHub repository ID, owner and default branch to the library.

GitHub may disable scheduled workflows in inactive public repositories. Open **Actions** to re-enable the schedule if needed. Do not lose the library key. This version has no self-service recovery.

## Update an existing library

Copy `image.ts`, `src/media.ts`, `scripts/publish.ts` and
`scripts/repo-workflow.ts` from the current template to the default branch of
your repository. Run **Publish asset library** once to enable **Instellingen**
and SVG uploads in your library. New image settings apply to future uploads.
