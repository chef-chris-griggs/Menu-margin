# Public SEO response smoke test

The app and public marketing website are separate Cloudflare Pages projects. The
app serves the repository root, and marketing serves the `marketing/` directory.
The app robots and sitemap assets deliberately do **not** change the open crawl
policy, the app route fallback or access control. Only the canonical public Help
page appears in the app sitemap. The marketing sitemap is independent.

`npm run test:seo` covers the source files in PR CI. To exercise real HTTP
status, content type, canonical, and the trial entry route, run the smoke test
against the two Pages preview origins for the same candidate (or repeat against
the canonical public origins *after* approval and deployment):

```sh
node scripts/check-app-seo.mjs \
  --app-origin https://app.miseenprice.co.uk \
  --marketing-origin https://miseenprice.co.uk
```

The smoke test is read-only. It does not sign up, deploy, submit sitemaps or
request indexing. A passing test does not prove a search engine indexed the URLs.
