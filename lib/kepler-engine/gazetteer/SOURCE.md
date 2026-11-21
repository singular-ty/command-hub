# Offline gazetteer (GeoNames subset)

- Source: GeoNames (https://www.geonames.org), license CC BY 4.0.
- Files: `cities5000.zip` (sha256 809994c155600705a92908c9e3df8b649bcce0e02fa350ef320e8a51981a5792) and
  `admin1CodesASCII.txt` (sha256 2e4867f5397acb056ea26377601b57af37cb4c81399770225018e9e439e91ad3),
  retrieved 2026-11-15 02:58 EST (07:58 UTC) from https://download.geonames.org/export/dump/.
- `countryInfo.txt` (sha256 79f8f59ea01cbb40438bf1856dd6c2ff201f03f8fc72d0530b2646aaf603ef04) — country names only;
  countries are recognized as locations but are **not** given a point (no country centroid is invented).
- Built by `scripts/kepler/build_gazetteer.py` (12852 places).
- Coordinates are GeoNames' populated-place points. A geocode from this file is a
  gazetteer lookup, never a measured location; the engine records the method,
  geonameid and how many candidates matched.
