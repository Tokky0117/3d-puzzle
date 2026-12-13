"""Faster exact root-template codec; emits identical key and queue bytes.

Use direct block records and structural tuples for standard geometry.
Unknown schemas use the original codec. No object identity cache: states
are mutable and must be encoded from their current values.
"""
from root_codec import RootCodec, canonical_record, permanent
from board_codec import Unsupported

CODEC_ID="puzzle-root-templates-fast-v1"


def point(p):
    if type(p) is not list or len(p)!=2 or any(type(v) is not int for v in p):
        raise Unsupported()
    return tuple(p)


def geometry_token(layer):
    if set(layer) not in ({"blocks","holes"},{"blocks","holes","caves"}):
        raise Unsupported()
    if type(layer["holes"]) is not list:
        raise Unsupported()
    holes=tuple(map(point,layer["holes"]))
    if "caves" not in layer:
        return holes,None
    caves=[]
    if type(layer["caves"]) is not list:
        raise Unsupported()
    for group in layer["caves"]:
        if type(group) is not dict or set(group)!={"cells"} or type(group["cells"]) is not list:
            raise Unsupported()
        cells=[]
        for cell in group["cells"]:
            if type(cell) is not dict or set(cell)!={"p","openings"} or type(cell["openings"]) is not list:
                raise Unsupported()
            cells.append((point(cell["p"]),tuple(map(point,cell["openings"]))))
        caves.append(tuple(cells))
    return holes,tuple(caves)


def wind_token(winds):
    if winds is None:
        return None
    if type(winds) is not list:
        raise Unsupported()
    out=[]
    for w in winds:
        if type(w) is not dict or set(w)!={"p","d"}:
            raise Unsupported()
        out.append((point(w["p"]),point(w["d"])))
    return tuple(out)


def fast_record(n,b):
    if type(b) is not dict or set(b) not in ({"fixed","cells"},{"fixed","cells","ice"}):
        raise Unsupported()
    if type(b["fixed"]) is not bool:
        raise Unsupported()
    flags=int(b["fixed"])
    if "ice" in b:
        if type(b["ice"]) is not bool:
            raise Unsupported()
        flags+=2+2*int(b["ice"])
    cells=b["cells"]
    if not 1<=len(cells)<=255:
        raise Unsupported()
    coords=[]
    for p in cells:
        if len(p)!=2:
            raise Unsupported()
        x,y=p
        if type(x) is not int or type(y) is not int or not (0<=x<n and 0<=y<n):
            raise Unsupported()
        coords.append(x*n+y)
    return bytes([flags,len(coords),*coords])


class FastRootCodec(RootCodec):
    def __init__(self,root):
        super().__init__(root)
        self.fast_indices=[]
        self.fast_supported=self.supported
        try:
            self.wind=wind_token(self.winds)
            for variants in self.templates:
                index={}
                for i,(geom,fixed,_) in enumerate(variants):
                    sig=(geometry_token({**geom,"blocks":[]}),
                         tuple(sorted(map(canonical_record,fixed))))
                    index.setdefault(sig,i)
                self.fast_indices.append(index)
        except (Unsupported,TypeError,KeyError,ValueError):
            self.fast_supported=False

    def _body(self,s,canonical):
        try:
            return self._fast_body(s,canonical)
        except (Unsupported,TypeError,KeyError,ValueError):
            return super()._body(s,canonical)

    def _fast_body(self,s,canonical):
        if (not self.fast_supported or type(s["n"]) is not int or s["n"]!=self.n
            or wind_token(s.get("winds"))!=self.wind or len(s["layers"])!=len(self.templates)):
            raise Unsupported()
        body=bytearray()
        for z,layer in enumerate(s["layers"]):
            records=[]
            fixed=[]
            dynamic=[]
            for b in layer["blocks"]:
                r=fast_record(self.n,b)
                is_fixed=permanent(b)
                records.append((is_fixed,r))
                if is_fixed:
                    fixed.append(canonical_record(r))
                elif canonical:
                    dynamic.append(canonical_record(r))
            sig=(geometry_token(layer),tuple(sorted(fixed)))
            index=self.fast_indices[z].get(sig)
            if index is None:
                raise Unsupported()
            body.append(index)
            if canonical:
                body.append(len(dynamic))
                body.extend(b"".join(sorted(dynamic)))
            else:
                lookup=self.templates[z][index][2]
                body.append(len(records))
                for is_fixed,r in records:
                    if not is_fixed:
                        body.extend(r)
                        continue
                    i=lookup.get(r)
                    if i is None:
                        raise Unsupported()
                    if i<127:
                        body.append(128+i)
                    else:
                        body.extend((255,i))
        return bytes(body)
