#!/usr/bin/env python3
"""
Build the offline Kepler gazetteer subset from GeoNames dumps (CC BY 4.0).
  https://download.geonames.org/export/dump/cities5000.zip
  https://download.geonames.org/export/dump/admin1CodesASCII.txt
  https://download.geonames.org/export/dump/countryInfo.txt
Keeps: population >= 100000 worldwide, all capitals (PPLC) and first-order
admin seats (PPLA), US places >= 10000, and every New Mexico place in cities5000.
Usage: build_gazetteer.py <dir-with-cities5000.txt-and-admin1CodesASCII.txt> <out-dir>
Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
import csv, sys
from pathlib import Path
src, out = Path(sys.argv[1]), Path(sys.argv[2])
rows = []
for r in csv.reader(open(src / "cities5000.txt", encoding="utf8"), delimiter="\t", quoting=csv.QUOTE_NONE):
    gid, name, ascii_, alt, lat, lon, fc, fcode, cc, cc2, a1 = r[:11]
    pop = int(r[14] or 0)
    if pop >= 100000 or fcode in ("PPLC", "PPLA") or (cc == "US" and (pop >= 10000 or a1 == "NM")):
        rows.append((gid, ascii_, cc, a1, f"{float(lat):.5f}", f"{float(lon):.5f}", str(pop), fcode))
rows.sort(key=lambda x: int(x[0]))
with open(out / "geonames_places.tsv", "w", encoding="utf8") as f:
    f.write("geonameid\tname\tcountry\tadmin1\tlat\tlon\tpopulation\tfeature_code\n")
    for r in rows:
        f.write("\t".join(r) + "\n")
with open(out / "geonames_admin1_us.tsv", "w", encoding="utf8") as f:
    f.write("code\tname\n")
    for line in open(src / "admin1CodesASCII.txt", encoding="utf8"):
        code, name, ascii_, gid = line.rstrip("\n").split("\t")
        if code.startswith("US."):
            f.write(f"{code[3:]}\t{ascii_}\n")
with open(out / "geonames_countries.tsv", "w", encoding="utf8") as f:
    f.write("iso\tname\tcapital\n")
    for line in open(src / "countryInfo.txt", encoding="utf8"):
        if line.startswith("#"):
            continue
        c = line.rstrip("\n").split("\t")
        f.write(f"{c[0]}\t{c[4]}\t{c[5]}\n")
print(len(rows), "places")
