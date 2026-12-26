#!/usr/bin/env python3
"""Build a local, deterministic catalog from NLM Current Prescribable Content (not the full UMLS release)."""
import argparse
import collections
import functools
import gzip
import hashlib
import json
import pathlib
import re
import zipfile

ap = argparse.ArgumentParser()
ap.add_argument("archive", type=pathlib.Path)
ap.add_argument("--release", required=True, help="ISO date from NLM release page")
ap.add_argument("--md5", required=True, help="Published NLM archive checksum")
ap.add_argument("--output", type=pathlib.Path, default=pathlib.Path("lib/medication-data/rxnorm.json.gz"))
args = ap.parse_args()
if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.release):
    ap.error("release must be YYYY-MM-DD")
with args.archive.open("rb") as f:
    digest = hashlib.file_digest(f, "md5").hexdigest()
if digest.lower() != args.md5.lower():
    ap.error("Archive checksum mismatch")
with zipfile.ZipFile(args.archive) as archive:
    if not any(re.fullmatch(r"Readme_Full_Prescribe_\d+\.txt", x, re.I) for x in archive.namelist()):
        ap.error("Use NLM's Current Prescribable Content monthly release, not the licensed full release")
    concepts = {}
    aliases = collections.defaultdict(set)
    def rows(file):
        with archive.open("rrf/" + file) as stream:
            for b in stream:
                yield b.decode("utf-8").rstrip("\r\n").split("|")
    for r in rows("RXNCONSO.RRF"):
        if r[11] != "RXNORM" or r[1] != "ENG" or r[16] != "N":
            continue
        cui, tty, name = r[0], r[12], r[14]
        if tty in {"SY","PSN","TMSY"}:
            aliases[cui].add(name)
        else:
            concepts[cui] = (tty, name)
    edges = collections.defaultdict(list)
    for r in rows("RXNREL.RRF"):
        # RXNREL's RELA describes the relationship of RXCUI2 to RXCUI1.
        target, source, rel = r[0], r[4], r[7]
        if r[10] == "RXNORM" and r[14] in {"","N"} and target in concepts and source in concepts and rel in {
            "has_ingredient","has_precise_ingredient","form_of","has_part","consists_of","tradename_of","contains","has_dose_form"
        }:
            edges[source].append((rel,target))
    @functools.lru_cache(maxsize=None)
    def ingredients(cui, path=(), precise=False):
        if cui in path:
            return frozenset()
        tty, _ = concepts[cui]
        if tty == "IN":
            return frozenset() if precise else frozenset([cui])
        if tty == "PIN" and precise:
            return frozenset([cui])
        # Never use a broad brand name as if it identified a unique formulation.
        permitted = {"PIN":{"form_of"}, "MIN":{"has_part","has_ingredient"},
                     "BN":{"tradename_of"}, "SCD":{"consists_of","has_ingredient"},
                     "SBD":{"tradename_of","consists_of"}, "SCDC":{"has_ingredient","has_precise_ingredient"},
                     "SBDC":{"tradename_of"}, "GPCK":{"contains"}, "BPCK":{"contains","tradename_of"}}
        out = set()
        for rel,target in edges[cui]:
            if rel in permitted.get(tty,set()) and concepts[target][0] != "BN":
                out.update(ingredients(target, path+(cui,), precise))
        return frozenset(out)
    # Validate brand mapping by comparing the actual distinct product ingredient sets.
    brandsets = collections.defaultdict(set)
    brandprecise = collections.defaultdict(set)
    for cui,(tty,name) in concepts.items():
        if tty not in {"SBD","BPCK"}: continue
        ing = ingredients(cui)
        for rel,target in edges[cui]:
            if rel=="has_ingredient" and concepts[target][0]=="BN" and ing:
                brandsets[target].add(ing)
                brandprecise[target].add(ingredients(cui, precise=True))
    data=[]
    for cui,(tty,name) in sorted(concepts.items(), key=lambda x:int(x[0])):
        if tty not in {"IN","PIN","MIN","BN","SCD","SBD","GPCK","BPCK"}: continue
        ing=ingredients(cui)
        if tty=="BN" and brandsets[cui]:
            ing=next(iter(brandsets[cui])) if len(brandsets[cui])==1 else frozenset()
        pin = ingredients(cui, precise=True)
        if tty == "BN" and brandprecise[cui]:
            pin=next(iter(brandprecise[cui])) if len(brandprecise[cui])==1 else frozenset()
        form = next((concepts[t][1] for rel,t in edges[cui] if rel=="has_dose_form" and concepts[t][0]=="DF"),"")
        # Product details are part of the exact standardized name; no SIG inference.
        data.append([cui,tty,name,sorted(ing,key=int),form,sorted(aliases[cui]-{name}),sorted(pin,key=int)])
    assert len(data)>10000 and any(x[2].lower()=="metformin" and x[3] for x in data), "Unexpected catalog"
    out={"source":"NLM RxNorm Current Prescribable Content","release":args.release,"archiveMd5":digest,"records":data}
    args.output.parent.mkdir(parents=True,exist_ok=True)
    tmp=args.output.with_suffix(".tmp")
    with tmp.open("wb") as f:
        with gzip.GzipFile(fileobj=f,mode="wb",mtime=0,filename="") as g:
            g.write(json.dumps(out,separators=(",",":"),ensure_ascii=False).encode())
    tmp.replace(args.output)
    print(f"Imported {len(data):,} concepts, {sum(bool(x[3]) for x in data):,} with ingredient mapping; {args.output.stat().st_size:,} bytes")
