"""Candidate-scoped exact codec with shared immutable geometry.

Each layer has four deterministic rotated templates of holes, caves,
other non-block fields and permanent non-ice blocks. State keys store the
template index and only dynamic block records. Queue records additionally
preserve the actual order of all blocks and their cells. Unknown geometry
or fields use the existing lossless codec rather than an approximate key.
The codec is scoped to one root; never compare tokens across candidates.
"""
import json
import zlib
from board_codec import (Unsupported, blocks_binary, restore_blocks,
                         binary_key, pack_state, unpack_state)
from natural_rules import clone_json
from vendor.disk_bfs import encode

CODEC_ID="puzzle-root-templates-v1"


def record(n,b):
    return blocks_binary(n,[{"blocks":[b]}])[1:]


def canonical_record(r):
    return r[:2]+bytes(sorted(r[2:]))


def permanent(b):
    return b["fixed"] and not b.get("ice")


def geometry(layer):
    return {k:v for k,v in layer.items() if k!="blocks"}


def rotate_layer(n,layer):
    out=clone_json(layer)
    def rot(p): return [n-1-p[1],p[0]]
    def vec(d): return [-d[1],d[0]]
    out["holes"]=[rot(p) for p in out["holes"]]
    for b in out["blocks"]:
        b["cells"]=[rot(p) for p in b["cells"]]
    for g in out.get("caves",[]):
        for c in g["cells"]:
            c["p"]=rot(c["p"])
            c["openings"]=[vec(d) for d in c["openings"]]
    return out


class RootCodec:
    def __init__(self,root):
        self.n=root["n"]
        self.winds=clone_json(root.get("winds"))
        self.has_winds="winds" in root
        self.templates=[]
        self.indices=[]
        self.supported=True
        try:
            for layer in root["layers"]:
                variants=[]
                indices={}
                layer=clone_json(layer)
                for i in range(4):
                    geom=geometry(layer)
                    fixed=[record(self.n,b) for b in layer["blocks"] if permanent(b)]
                    signature=(encode(geom),tuple(sorted(map(canonical_record,fixed))))
                    indices.setdefault(signature,i)
                    variants.append((geom,fixed,{r:j for j,r in enumerate(fixed)}))
                    layer=rotate_layer(self.n,layer)
                self.templates.append(variants)
                self.indices.append(indices)
        except (Unsupported,KeyError,TypeError,ValueError):
            self.supported=False

    def _body(self,s,canonical):
        if (not self.supported or s["n"]!=self.n or
            encode(s.get("winds"))!=encode(self.winds) or
            len(s["layers"])!=len(self.templates)):
            raise Unsupported()
        body=bytearray()
        for z,layer in enumerate(s["layers"]):
            records=[(permanent(b),record(self.n,b)) for b in layer["blocks"]]
            signature=(encode(geometry(layer)),
                       tuple(sorted(canonical_record(r) for fixed,r in records if fixed)))
            index=self.indices[z].get(signature)
            if index is None:
                raise Unsupported()
            body.append(index)
            if canonical:
                dynamic=sorted(canonical_record(r) for fixed,r in records if not fixed)
                body.append(len(dynamic))
                body.extend(b"".join(dynamic))
            else:
                lookup=self.templates[z][index][2]
                body.append(len(records))
                for fixed,r in records:
                    if not fixed:
                        body.extend(r)
                        continue
                    i=lookup.get(r)
                    if i is None:
                        # A canonically equivalent but differently ordered
                        # permanent block must still round-trip exactly.
                        raise Unsupported()
                    if i<127:
                        body.append(128+i)
                    else:
                        body.extend((255,i))
        return bytes(body)

    def key(self,s):
        try:
            body=self._body(s,True)
        except (Unsupported,KeyError,TypeError,ValueError):
            return b"\x01"+binary_key(s)
        header=encode([s["ball"],s.get("waters",[]),s.get("stones",[]),
            s.get("heldBy"),s.get("riseSupport"),bool(s.get("clear")),
            bool(s.get("failed")),s.get("reached",0)])
        return b"\x00"+header+b"\x00"+body

    def pack(self,s):
        try:
            if ("winds" in s)!=self.has_winds:
                raise Unsupported()
            body=self._body(s,False)
        except (Unsupported,KeyError,TypeError,ValueError):
            return b"\x01"+pack_state(s)
        header=encode({k:v for k,v in s.items() if k not in ("n","winds","layers")})
        raw=header+b"\x00"+body
        compressed=zlib.compress(raw,1)
        return b"\x00"+compressed if len(compressed)<len(raw) else b"\x02"+raw

    def unpack(self,blob):
        if blob[:1]==b"\x01":
            return unpack_state(blob[1:])
        if blob[:1]==b"\x00":
            raw=zlib.decompress(blob[1:])
        elif blob[:1]==b"\x02":
            raw=blob[1:]
        else:
            raise ValueError("unknown root codec marker")
        header,body=raw.split(b"\x00",1)
        state=json.loads(header)
        state["n"]=self.n
        if self.has_winds:
            state["winds"]=clone_json(self.winds)
        layers=[]
        offset=0
        for variants in self.templates:
            index,count=body[offset:offset+2]
            offset+=2
            geom,fixed,_=variants[index]
            records=[]
            for _ in range(count):
                tag=body[offset]
                if tag>=128:
                    offset+=1
                    if tag==255:
                        i=body[offset]
                        offset+=1
                    else:
                        i=tag-128
                    records.append(fixed[i])
                else:
                    length=2+body[offset+1]
                    records.append(body[offset:offset+length])
                    offset+=length
            layer=clone_json(geom)
            restore_blocks(self.n,[layer],bytes([count])+b"".join(records))
            layers.append(layer)
        if offset!=len(body):
            raise ValueError("invalid root codec length")
        state["layers"]=layers
        return state
