# Anna bibliographic metadata adapter

This optional source uses a local, reviewed JSON array, not a live Anna's Archive scraper or download service.

Anna's published datasets: https://annasarchive.io/datasets

Populate anna-index.json with bibliographic records you have permission to use, using this normalized schema: title (string), authors (string array), optional isbn (valid ISBN-10/13), publisher (string), year (four-digit string). Keep the index small enough for the existing Vercel bundle and memory limits; a complete dump needs a separate indexed database and is not suitable for this deployment.

Only title, author, publisher, year, and valid ISBN are used. No download URLs or hashes are accepted. An ISBN is linked to Open Library for checking availability. Metadata matches are not claims that an ebook is available or authorized.

The shipped index is intentionally empty because no reviewed dataset has been supplied. It adds no results until populated. Existing Gutenberg and Open Library search continues unchanged. No new UI, external request, or subscription is required for this adapter. Tests use synthetic fixture records only.
