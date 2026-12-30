# ORBIT Implementation Progress Checklist

- [x] Phase 1: Repository inspection, HEAD verified (`6f1ebd7`), `scan-web/` excluded
- [x] Phase 2: Created `maintenance/orbit-production-cleanup`, reconciled `ORBIT_Cleanup_6f1ebd7.patch` (37/37 clean, preserved newer `P05`/`P02`/`P11`), renamed allocation migration to `0090_order_line_allocations.sql`
- [x] Phase 3: Split Admin (8 pages) & Store (4 pages) modules, extracted mobile helpers, removed confirmed unused files
- [x] Phase 4: Installed `@testing-library/dom`, fixed `PackTaskDetailPage` (`PackingPage` 4/4 PASS) & `ProductsListPage` null-safety crashes, classified remaining obsolete pre-`0065`/pre-rebrand web assertions
- [x] Phase 5: Verified `P05` split-bin `1+9` (`Bin A 1->0`, `Bin B 9->8`, `reserved 0`) + `BC05` handover guard + idempotent replay (`5/5 PASS`)
- [x] Phase 6: Added `0089_store_order_partial_cod.sql` + `0090_order_line_allocations.sql` in clean numeric order
- [x] Phase 7: Verified honest `refund_pending` obligation (`P11`) & pre-tx prepaid gate (`B1`)
- [x] Phase 8: Built `@ops/contracts`, `@ops/ui`, `@ops/api`, `@ops/web` and typechecked all 4 mobile apps (`exit 0`)
- [x] Phase 9: Commit & push `maintenance/orbit-production-cleanup` to `orbit` remote (no force push, no auto-merge)
- [x] Phase 10: Created `ORBIT_FINAL_IMPLEMENTATION_REPORT.md`
