# 03 — Knowledge Vault Integration (`Trading Brain Vault.zip`)

## Archive Safety & Extraction
- Implemented in `apps/server/src/modules/ascent-ai/vault-ingestion.service.ts` (`readSafeZipEntries`, `isSafeArchivePath`).
- Rejects path traversal (`..`, leading `/`, drive letters `C:`, null bytes), enforces per-file (10 MB) and total uncompressed (50 MB) limits, and never executes embedded HTML/scripts.
- Supports `.md`, `.txt`, `.docx` (`word/document.xml` extraction), and `.pdf` text extraction.

## Provenance, Domain Separation & Privacy
- **YAML Frontmatter & Wiki-Links**: `extractFrontmatterAndBody` and `extractWikiLinks` populate `frontmatter_json` and `vault_concept_links`.
- **Duplicate & Incremental Detection**: SHA-256 `content_hash` skips unchanged files and increments `version` on updates.
- **Unreliable Transcript Exclusion**: Files matching `RAW-UNRELIABLE` are tagged `UNRELIABLE_TRANSCRIPT` with `approved_for_retrieval = FALSE`.
- **Domain Separation**: `emergency-fund`, `loans`, `debt`, `personal-finance`, `tax`, and `insurance` are classified as `personal_finance` (`approved_for_retrieval = FALSE` for trading queries).
- **Private Journal Isolation**: `Trading Journal.md` and `wiki/journal/*` are flagged `is_private = TRUE` and scoped by `(tenant_id, user_id)`.
- **Contradiction Detection**: Flags claims such as "high win rate" alongside "not academically validated" or anti-stop-loss statements.
