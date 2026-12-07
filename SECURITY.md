# Public demo data

This repository is a portfolio demonstration. Sample people, organizations and documents must be clearly fictional. Use generic `Demo` names and reserved example email domains; do not add personal phone numbers, client account fixtures, production audit exports, government identifiers or real documents.

The application does not need API keys, authentication credentials or a shared database. Environment overrides, private key files, database copies, uploads and local audit reports are ignored by Git. Do not force-add them.

Before publishing changes:

```sh
cd web
npm run check:privacy
npm test
```

The public-data check inspects tracked text files and reports locations without printing matched values. It complements secret scanning and manual review; it cannot establish whether every possible name or image identifies a real person.

Uploads made inside the demo remain in the visitor's browser and are not committed to this repository. Use fictional test files when trying document review.

If a credential is exposed, revoke or rotate it first. Deleting a file in a new commit does not remove earlier copies from Git history, cached pages or existing clones. Coordinate any history rewrite with collaborators.
