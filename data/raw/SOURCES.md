# Raw data provenance

Immutable. Never edit in place. Re-download with `pipeline/scripts/download_raw.sh` (Phase 1 impl).

| File | Source | Retrieved | Snapshot date |
|---|---|---|---|
| `who_mtm/MTM_PFHRP23_GENE_DELETIONS_20231127_edited.xlsx` | https://raw.githubusercontent.com/mrc-ide/DRpower/master/R_ignore/data/MTM_PFHRP23_GENE_DELETIONS_20231127_edited.xlsx (WHO Malaria Threats Map export, curated by MRC-IDE) | 2026-12-27 | 2023-11-27 |
| `who_mtm/additional_data.csv` | https://raw.githubusercontent.com/mrc-ide/DRpower/master/R_ignore/data/additional_data.csv | 2026-12-27 | 2023-11-27 |
| `Pf7_samples.txt` | https://www.malariagen.net/wp-content/uploads/2023/11/Pf7_samples.txt | 2026-12-27 | Pf7 release (2023) |
| `Pf7_inferred_resistance_status_classification.txt` | https://www.malariagen.net/wp-content/uploads/2023/11/Pf7_inferred_resistance_status_classification.txt | 2026-12-27 | Pf7 release (2023) |
| `Pf7_fws.txt` | https://www.malariagen.net/wp-content/uploads/2023/11/Pf7_fws.txt | 2026-12-27 | Pf7 release (2023) |
| `Pf7_drug_resistance_marker_genotypes.txt` | https://www.malariagen.net/wp-content/uploads/2023/11/Pf7_drug_resistance_marker_genotypes.txt | 2026-12-27 | Pf7 release (2023) |

Note: WHO's live Malaria Threats Map download endpoint (`apps.who.int/malaria/maps/threats/data/`)
302-redirects to who.int and serves no data (verified 2026-12-27). A newer export must be obtained
manually from the map's data-download control and dropped into `who_mtm/`.

## SHA-256

- `Pf7_drug_resistance_marker_genotypes.txt` — `9b70d318678a534487777f0058edebbf642a9d6a70fb217601e0f80ba7083ba7`
- `Pf7_fws.txt` — `bd5c4feab7d58fadaa1acd119132c9449a5ad7d0650c8056a2dcb2505ce97dae`
- `Pf7_inferred_resistance_status_classification.txt` — `d21b1788fffd825d45d11da473aff22c175f84fa790bf2c441ed2d7ca9a8ab37`
- `Pf7_samples.txt` — `826c188c7d8173b32f8243eb33339b00d95630488c0a1fbba9b360afcc32f767`
- `who_mtm/additional_data.csv` — `ed00536f8a3472f8e48e345bd168dca7a882231f3b3ad9cdc47c97c4c5700d92`
- `who_mtm/MTM_PFHRP23_GENE_DELETIONS_20231127_edited.xlsx` — `1212a03eeaa6a1aca386f528ac53816b1f3105da729ecc5b64ff0b4ee578f4f4`
