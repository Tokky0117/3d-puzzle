"""Lossless puzzle-specific hybrid binary encoding.

Ordinary and ice block coordinates/flags are compact byte records.
All other JSON fields, including actors, caves and holes, stay in an exact
JSON header. Unknown block fields use the full JSON fallback. The queue
preserves actual block/cell order; the duplicate key normalizes only that
order (same equivalence as canonical_key). No probabilistic hashes.
"""
import json
import zlib
from vendor.disk_bfs import encode
from search_adapter import canonical_key

class Unsupported(ValueError):
    pass

def blocks_binary(n,layers,canonical=False):
    if type(n) is not int or not 1<=n<=12: raise Unsupported()
    out=bytearray()
    for layer in layers:
        blocks=layer["blocks"]
        if len(blocks)>255: raise Unsupported()
        records=[]
        for b in blocks:
            if b.keys()-{"fixed","ice","cells"} or type(b["fixed"]) is not bool:
                raise Unsupported()
            ice=b.get("ice")
            if "ice" in b and type(ice) is not bool: raise Unsupported()
            flags=int(b["fixed"])+(0 if "ice" not in b else 2+2*int(ice))
            cells=b["cells"]
            if not 1<=len(cells)<=255: raise Unsupported()
            coords=[]
            for p in cells:
                if len(p)!=2: raise Unsupported()
                x,y=p
                if type(x) is not int or type(y) is not int or not (0<=x<n and 0<=y<n):
                    raise Unsupported()
                coords.append(x*n+y)
            if canonical: coords.sort()
            records.append(bytes([flags,len(coords),*coords]))
        if canonical: records.sort()
        out.append(len(records))
        out.extend(b"".join(records))
    return bytes(out)

def restore_blocks(n,layers,data):
    offset=0
    for l in layers:
        count=data[offset]; offset+=1
        blocks=[]
        for _ in range(count):
            flags,size=data[offset:offset+2]; offset+=2
            coords=data[offset:offset+size]; offset+=size
            b=dict(fixed=bool(flags&1),cells=[list(divmod(p,n)) for p in coords])
            if flags&6: b["ice"]=bool(flags&4)
            blocks.append(b)
        l["blocks"]=blocks
    if offset!=len(data): raise ValueError("invalid binary board length")

def without_blocks(layers):
    return [{k:v for k,v in l.items() if k!="blocks"} for l in layers]

def binary_key(s):
    try:
        blocks=blocks_binary(s["n"],s["layers"],canonical=True)
    except Unsupported:
        return b"\x01"+canonical_key(s)
    # Exactly the non-block fields used by natural_rules.key.
    header=encode([s["n"],s["ball"],s.get("waters",[]),s.get("stones",[]),
        s.get("heldBy"),s.get("riseSupport"),bool(s.get("clear")),bool(s.get("failed")),
        s.get("reached",0),s.get("winds"),without_blocks(s["layers"])])
    return b"\x00"+header+b"\x00"+blocks

def pack_state(s):
    try:
        blocks=blocks_binary(s["n"],s["layers"])
    except Unsupported:
        return b"\x01"+zlib.compress(encode(s),1)
    header=encode({**s,"layers":without_blocks(s["layers"])})
    return b"\x00"+zlib.compress(header+b"\x00"+blocks,1)

def unpack_state(blob):
    if blob[:1]==b"\x01": return json.loads(zlib.decompress(blob[1:]))
    if blob[:1]!=b"\x00": raise ValueError("invalid binary state version")
    header,blocks=zlib.decompress(blob[1:]).split(b"\x00",1)
    state=json.loads(header)
    restore_blocks(state["n"],state["layers"],blocks)
    return state

CODEC_ID="puzzle-block-bytes-v1"
