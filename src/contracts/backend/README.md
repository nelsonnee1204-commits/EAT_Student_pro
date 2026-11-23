# Backend contract snapshot

Source of truth is the independent EAT_Backend repository. This snapshot comes from commit `7650f3d` and packages `@eat/content-schema@0.2.0` and `@eat/api-contracts@0.2.0`.

Update these files from the two upstream `src/index.ts` files together. The API contract imports the local content schema to keep the AI Studio project standalone. Preserve the two package versions and source commit in this file when syncing. Both modules are browser-safe.

`sentenceTranslations` is optional in the downloaded package. Its `articleVersionId` refers to the AST source version. Cache selection uses the package `publishVersion`. Import, Draft and controlled correction accept the optional resource; an omitted field preserves existing translations on an update and `null` clears them.
