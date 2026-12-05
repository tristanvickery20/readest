# Independent BookStream catalog service
Vercel project: bookstream-source
Production endpoint: https://bookstream-source.vercel.app/api/catalog
Source deployment: dpl_G9Mec5SA2wdc65FBWDs5CuXkAqPN

The source service is a dependency-free Node serverless function, deployed separately from the Readest fork. The reader's same-origin catalog route fetches OPDS from it and keeps the prior local providers as a fallback. The reader's existing public-domain EPUB acquisition allowlist remains unchanged.

Google Books is supported with a server-only GOOGLE_BOOKS_API_KEY on the source project. No key is configured as of this deployment. Open Library and Apple Books supply metadata when available. Gutenberg is the authorized direct EPUB provider. This does not provide an Anna's Archive download adapter.

The source deployment retains its original source files in Vercel; future source-engine updates can be deployed independently of the reader. No changes to Vercel deployment protection are required by this commit. If the engine is unreachable due to protection, the app falls back to its existing providers; configure a scoped service-to-service access path before relying on it. Do not disable protection merely to test.
