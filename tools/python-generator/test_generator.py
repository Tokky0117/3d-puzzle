import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from natural_rules import initial,actions,apply,key,successors,UnstableStart
from generate import load_config,candidate,generate,exclusive_output
from vendor.disk_bfs import solve,encode

HERE=Path(__file__).resolve().parent

class EngineTests(unittest.TestCase):
    def test_disk_bfs_resume(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"bfs.sqlite"
            def next_states(s):
                if s<10: yield 1,s+1; yield 2,min(10,s+2)
            args=dict(signature="test",key=encode,goal=lambda s:s==10,successors=next_states,batch_size=1)
            def stop(_): raise KeyboardInterrupt()
            with self.assertRaises(KeyboardInterrupt): solve(p,0,progress=stop,**args)
            answer=solve(p,0,**args)
            self.assertEqual(answer["path"],[2]*5)
            self.assertEqual(solve(p,0,**args),answer)
            broken=Path(d)/'mid-batch.sqlite'
            def interrupted(s):
                if s==1: raise KeyboardInterrupt()
                yield from next_states(s)
            with self.assertRaises(KeyboardInterrupt):
                solve(broken,0,**{**args,'successors':interrupted,'batch_size':128})
            self.assertEqual(solve(broken,0,**args),answer)
            with self.assertRaises(ValueError): solve(p,1,**args)
            self.assertEqual(solve(Path(d)/"bound.sqlite",0,max_depth=4,**args)["status"],"no-solution-within-depth")
            dead=solve(Path(d)/"dead.sqlite",0,signature="dead",key=encode,goal=lambda s:False,successors=lambda s:[(1,1-s)])
            self.assertEqual(dead,{"status":"unsolvable","path":[],"expanded":2,"visited":2})
            reach=solve(Path(d)/"proof.sqlite",0,record_path=False,**args)
            self.assertEqual(reach,{**answer,"path":[]})
            self.assertEqual(solve(Path(d)/"proof.sqlite",0,record_path=False,**args),reach)
            with self.assertRaises(ValueError): solve(Path(d)/"proof.sqlite",0,**args)

    def test_generation(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"conditions.toml"
            p.write_text('[stage]\nsize=3\nlayers=1\ncount=1\nseed=24\n[blocks]\nfill_percent=0\nshapes=["single"]\n',encoding="utf-8")
            c=load_config(p)
            self.assertEqual(candidate(c,0),candidate(c,0))
            folder=Path(d)/"out"
            with exclusive_output(folder):
                with self.assertRaises(ValueError): generate(c,folder)
            result=generate(c,folder)
            self.assertEqual(len(result["accepted"]),1)
            self.assertEqual(result,generate(c,folder))
            self.assertFalse(any((folder/"work").glob("**/*.sqlite")))
            report=json.loads((folder/"stage-0001.json").read_text(encoding="utf-8"))
            self.assertEqual(report["quality"],"not-evaluated")
            state=initial(report["stage"])
            for a in report["path"]: state,_=apply(state,a)
            self.assertTrue(state["clear"])

    def test_parallel_generation(self):
        from parallel import parallel
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"conditions.toml"
            p.write_text('[stage]\nsize=3\nlayers=1\ncount=2\nseed=24\n[blocks]\nfill_percent=0\nshapes=["single"]\n',encoding="utf-8")
            folder=Path(d)/"parallel"
            from unittest.mock import patch
            # Stop after workers have launched, retaining checkpoints and
            # immutable input; then resume the same parallel run.
            with patch("vendor.worker_group._pause",side_effect=KeyboardInterrupt):
                with self.assertRaises(KeyboardInterrupt):
                    parallel(p,folder,2,min_free_gib=0,min_available_mib=0)
            report=parallel(p,folder,2,min_free_gib=0,min_available_mib=0)
            self.assertEqual(len(report["accepted"]),2)
            self.assertEqual(len({r["stage_id"] for r in report["accepted"]}),2)
            self.assertEqual(report,parallel(p,folder,2,min_free_gib=0,min_available_mib=0))
            with self.assertRaises(ValueError): parallel(p,folder,3,min_free_gib=0,min_available_mib=0)
            for r in report["accepted"]:
                record=json.loads((folder/r["file"]).read_text(encoding="utf-8"))
                self.assertEqual(record["candidate"]%2,r["worker"])
                state=initial(record["stage"])
                for a in record["path"]: state,_=apply(state,a)
                self.assertTrue(state["clear"])
            self.assertFalse(any((folder/"workers").glob("**/*.sqlite")))
            fast=Path(d)/"astar-parallel"
            result=parallel(p,fast,2,"astar",min_free_gib=0,min_available_mib=0)
            self.assertEqual(len(result["accepted"]),2)
            for r in result["accepted"]:
                record=json.loads((fast/r["file"]).read_text(encoding="utf-8"))
                self.assertEqual(record["conditions"]["search_mode"],"astar")
                state=initial(record["stage"])
                for a in record["path"]: state,_=apply(state,a)
                self.assertTrue(state["clear"])
            with self.assertRaises(ValueError): parallel(p,fast,2,"bfs",min_free_gib=0,min_available_mib=0)
            fair=Path(d)/"fair-parallel"
            result=parallel(p,fair,2,"astar","fair",2,2,min_free_gib=0,min_available_mib=0)
            self.assertEqual(len(result["accepted"]),2)
            for r in result["accepted"]:
                record=json.loads((fair/r["file"]).read_text(encoding="utf-8"))
                self.assertEqual(record["conditions"]["schedule_mode"],"fair")
                self.assertEqual(record["candidate"]%2,r["worker"])
            self.assertFalse(any((fair/"workers").glob("**/*.sqlite")))
    def test_optimized_search(self):
        from search_adapter import canonical_key,RelaxedRotations
        from board_codec import binary_key,pack_state,unpack_state,CODEC_ID
        from vendor.disk_astar import solve as astar
        data=json.loads(subprocess.check_output(["node",str(HERE/"parity.mjs")],encoding="utf-8"))
        for case in data:
            root=initial(case["stage"])
            s=root
            for i,step in enumerate(case["steps"]):
                # Permuting block and cell order must preserve the set of
                # outgoing canonical states AND proof events.
                import copy
                other=copy.deepcopy(s)
                for l in other["layers"]:
                    l["blocks"].reverse()
                    for b in l["blocks"]: b["cells"].reverse()
                self.assertEqual(canonical_key(s),canonical_key(other))
                def edges(t):
                    return {(canonical_key(u),tuple(sorted(e))) for a in actions(t) for u,e in [apply(t,a)]}
                self.assertEqual(edges(s),edges(other),case["name"])
                if i<len(case["path"]): s,_=apply(s,case["path"][i])
            if case["name"] not in ("rotation","covered goal","ice-0","freeze-wind-0","cave-stone-0","rise-0","gated-elbow-3-0","12x12 five-layer mixed"): continue
            h=RelaxedRotations(root)
            if case["search"]["status"]=="solved":
                s=root
                for i,a in enumerate(case["path"]):
                    self.assertLessEqual(h(s),len(case["path"])-i,case["name"])
                    s,_=apply(s,a)
                self.assertTrue(s["clear"],case["name"])
                self.assertEqual(h(s),0,case["name"])
            with tempfile.TemporaryDirectory() as d:
                for mode in ("canonical-bfs","astar","binary-bfs","binary-astar"):
                    def search(event=None,depth=None):
                        args=dict(signature=case["name"]+str(event)+mode,key=canonical_key,goal=lambda s:s["clear"],
                                  successors=lambda s:successors(s,event),max_depth=depth,record_path=event is None)
                        if mode.startswith("binary-"):
                            args.update(key=binary_key,state_pack=pack_state,state_unpack=unpack_state,codec_id=CODEC_ID)
                        db=Path(d)/(mode+str(event)+".sqlite")
                        return astar(db,root,heuristic=h,**args) if mode.endswith("astar") else solve(db,root,**args)
                    actual=search()
                    self.assertEqual(actual["status"],case["search"]["status"])
                    self.assertEqual(len(actual["path"]),len(case["path"]))
                    s=root
                    for a in actual["path"]: s,_=apply(s,a)
                    self.assertEqual(s["clear"],case["search"]["status"]=="solved",case["name"])
                    for proof in case["proofs"]:
                        self.assertEqual(search(proof["event"],proof["maxMoves"])["status"],proof["without"]["status"])
    def test_shared_proof(self):
        from board_codec import binary_key,pack_state,unpack_state,CODEC_ID
        from vendor.disk_proof import solve as shared
        from vendor.disk_astar_proof import solve as shared_astar
        from search_adapter import RelaxedRotations
        data=json.loads(subprocess.check_output(["node",str(HERE/"parity.mjs")],encoding="utf-8"))
        for case in data:
            if case["name"] not in ("rotation","covered goal","ice-0","freeze-wind-0","cave-stone-0","rise-0","gated-elbow-3-0"):
                continue
            root=initial(case["stage"])
            required=[p["event"] for p in case["proofs"]]
            # Also test avoidable events, not only already-certified ones.
            required=list(dict.fromkeys(required+["ice-break","wind"]))
            def labeled(s):
                for a in actions(s):
                    child,events=apply(s,a)
                    if not child["failed"]:
                        yield a,child,events
            with tempfile.TemporaryDirectory() as d:
                folder=Path(d)
                result=shared(folder/"shared.sqlite",root,signature=case["name"],
                    key=binary_key,goal=lambda s:s["clear"],successors=labeled,
                    required_events=required,state_pack=pack_state,state_unpack=unpack_state,codec_id=CODEC_ID)
                ar=shared_astar(folder/"shared-astar.sqlite",root,signature=case["name"],
                    key=binary_key,goal=lambda s:s["clear"],successors=labeled,
                    heuristic=RelaxedRotations(root),required_events=required,
                    state_pack=pack_state,state_unpack=unpack_state,codec_id=CODEC_ID)
                self.assertEqual(ar["status"],result["status"],case["name"])
                self.assertEqual(len(ar["path"]),len(result["path"]),case["name"])
                self.assertEqual(ar["avoidable_events"],result["avoidable_events"],case["name"])
                if ar["status"]=="solved":
                    state=root
                    for action in ar["path"]:
                        self.assertIn(action,list(actions(state)))
                        state,_=apply(state,action)
                    self.assertTrue(state["clear"])
                self.assertEqual(result["status"],case["search"]["status"],case["name"])
                if result["status"]!="solved": continue
                shortest=len(case["path"])
                self.assertEqual(len(result["path"]),shortest,case["name"])
                s=root
                for a in result["path"]: s,_=apply(s,a)
                self.assertTrue(s["clear"])
                for i,event in enumerate(required):
                    without=solve(folder/(str(i)+".sqlite"),root,signature=event,
                        key=key,goal=lambda s:s["clear"],successors=lambda s:successors(s,event),
                        max_depth=shortest,record_path=False)
                    self.assertEqual(event in result["avoidable_events"],
                                     without["status"]=="solved",case["name"]+":"+event)

    def test_shared_generation(self):
        with tempfile.TemporaryDirectory() as d:
            c=load_config(HERE/"example.toml")
            c["search_mode"]="binary-proof"
            folder=Path(d)/"shared"
            result=generate(c,folder)
            self.assertEqual(len(result["accepted"]),1)
            self.assertEqual(result,generate(c,folder))
            report=json.loads((folder/"stage-0001.json").read_text(encoding="utf-8"))
            self.assertEqual(report["search"]["avoidable_events"],[])
            self.assertTrue(report["proofs"])
            for proof in report["proofs"]:
                self.assertEqual(proof["without"]["method"],"shared-shortest-prefix")
            self.assertFalse(any((folder/"work").glob("**/*.sqlite")))

    def test_shared_astar_generation(self):
        with tempfile.TemporaryDirectory() as d:
            c=load_config(HERE/"example.toml")
            c["search_mode"]="binary-astar-proof"
            folder=Path(d)/"shared"
            result=generate(c,folder)
            self.assertEqual(len(result["accepted"]),1)
            self.assertEqual(result,generate(c,folder))
            report=json.loads((folder/"stage-0001.json").read_text(encoding="utf-8"))
            self.assertEqual(report["search"]["avoidable_events"],[])
            self.assertTrue(report["proofs"])
            for proof in report["proofs"]:
                self.assertEqual(proof["without"]["method"],"shared-shortest-prefix")
            self.assertFalse(any((folder/"work").glob("**/*.sqlite")))

    def test_relaxed_rotation_lower_bound(self):
        from search_adapter import RelaxedRotations,canonical_key
        from vendor.disk_astar import solve as astar
        root=initial(dict(n=3,layers=[dict(holes=[[1,0]],blocks=[],caves=[])],
                          ball=dict(z=0,p=[1,2]),waters=[],stones=[],winds=[]))
        h=RelaxedRotations(root)
        self.assertEqual(h(root),2)
        with tempfile.TemporaryDirectory() as d:
            args=dict(signature="bound",key=canonical_key,goal=lambda s:s["clear"],successors=successors)
            a=astar(Path(d)/"a.sqlite",root,heuristic=h,**args)
            b=solve(Path(d)/"b.sqlite",root,**args)
            self.assertEqual(a["status"],b["status"])
            self.assertEqual(len(a["path"]),len(b["path"]))
            self.assertLessEqual(h(root),len(b["path"]))
    def test_interior_route_and_cave_removal(self):
        from plan_interior_route import construct,make_plan,build_stage,without_cave,replay
        from natural_rules import validate
        for n in (5,8,12):
            for x,y in ((1,2),(2,3)):
                with self.subTest(n=n,x=x,y=y):
                    plan=make_plan(n,x,y)
                    stage=build_stage(plan)
                    validate(stage)
                    control=without_cave(stage)
                    validate(control)
                    self.assertEqual(control["layers"][:2],stage["layers"][:2])
                    self.assertEqual(control["layers"][2]["holes"],stage["layers"][2]["holes"])
                    self.assertEqual(control["layers"][2]["blocks"],stage["layers"][2]["blocks"])
                    self.assertEqual(control["winds"],stage["winds"])
                    self.assertEqual(control["ball"],stage["ball"])
                    self.assertEqual(control["layers"][2]["caves"],[])
                    self.assertEqual(len(stage["layers"][2]["caves"]),1)
                    self.assertEqual(stage["layers"][2]["holes"],[[n-1-y,x]])
                    s,w,p,status,steps=construct(n,x,y)
                    self.assertEqual((s,w,p,status,steps),construct(n,x,y))
                    self.assertEqual(s,stage)
                    if w is not None:
                        result,kind,_,events=replay(stage,w)
                        self.assertEqual(result,w)
                        self.assertEqual(kind,"clear")
                        if status=="witness-verified":
                            self.assertTrue(set(p["required_events"])<=events)
                        replay(control,w)
        with self.assertRaises(ValueError):
            make_plan(8,0,2)

    def test_cave_routing_plans(self):
        from plan_cave_routing import ROUTES,make_plan,build_stage,construct
        from natural_rules import validate,initial,actions,apply
        for n in (5,8,12):
            for route in ROUTES:
                with self.subTest(n=n,route=route):
                    plan=make_plan(n,route)
                    stage=build_stage(plan)
                    validate(stage)
                    self.assertEqual(len(stage["layers"]),3)
                    self.assertEqual(len(stage["layers"][2]["caves"][0]["cells"]),
                                     2 if route=="wind-turn-two" else 1)
                    self.assertEqual(stage["winds"],[dict(p=[n-1,0],d=[-1,0])])
                    s,w,p,status,steps=construct(n,route)
                    self.assertEqual((s,w,p,status,steps),construct(n,route))
                    self.assertEqual(stage,s)
                    if w is not None:
                        root=initial(stage); events=set()
                        for a in w:
                            self.assertIn(a,list(actions(root)))
                            root,new=apply(root,a); events.update(new)
                        self.assertTrue(root["clear"])
                        self.assertFalse(root["failed"])
                        if status=="witness-verified":
                            self.assertTrue(set(p["required_events"])<=events)
        with self.assertRaises(ValueError):
            make_plan(13,"wind-turn")

    def test_compound_plan_recipes(self):
        from plan_compound import FAMILIES,make_plan,build_stage,construct
        from natural_rules import validate,initial,actions,apply
        for n in (5,8,12):
            for family in FAMILIES:
                with self.subTest(n=n,family=family):
                    plan=make_plan(n,family)
                    stage=build_stage(plan)
                    validate(stage)
                    self.assertEqual(len(stage["layers"]),3)
                    self.assertEqual(plan["minimum"],15)
                    s,w,p,status,steps=construct(n,family)
                    self.assertEqual(s,stage)
                    self.assertEqual(p,plan)
                    self.assertEqual((s,w,p,status,steps),construct(n,family))
                    if w is not None:
                        root=initial(stage); events=set()
                        for a in w:
                            self.assertIn(a,list(actions(root)))
                            root,new=apply(root,a)
                            events.update(new)
                        self.assertTrue(root["clear"])
                        self.assertFalse(root["failed"])
                        if status=="witness-verified":
                            self.assertTrue(set(plan["required_events"])<=events)
        with self.assertRaises(ValueError):
            make_plan(13,"gate-rise")

    def test_additional_plan_families(self):
        from plan_families import SPECS, construct, make_plan, build_stage
        from natural_rules import validate
        for family,(native,depth,events,minimum) in SPECS.items():
            with self.subTest(family=family):
                stage,witness,plan,status,steps=construct(family,native)
                self.assertEqual(status,"witness-verified")
                self.assertEqual(len(witness),minimum)
                self.assertEqual(len(stage["layers"]),depth)
                self.assertEqual(set(plan["required_events"]),set(events))
                self.assertTrue(set(events)<=set(e for step in steps for e in step["events"]))
                self.assertEqual((stage,witness,plan,status,steps),construct(family,native))
                for n in (8,12):
                    p=make_plan(family,n)
                    self.assertEqual(p["scale_target"],15)
                    self.assertEqual(p["minimum"],minimum)
                    validate(build_stage(p))
                with self.assertRaises(ValueError):
                    make_plan(family,13)

    def test_plan_first_motif(self):
        from plan_first import make_plan,build_stage,construct
        from witness_shortening import trace
        from search_adapter import GateRotations
        from natural_rules import labeled_successors
        from fast_root_codec import FastRootCodec,CODEC_ID
        from vendor.disk_astar_proof import solve as shared_astar
        plan=make_plan(5,3,0)
        self.assertEqual(len(plan["path"]),13)
        self.assertEqual([m["step"] for m in plan["milestones"]],[6,12])
        stage,path,_,status=construct(5,3,0)
        self.assertEqual(status,"witness-verified")
        self.assertEqual((stage,path),build_stage(plan))
        self.assertEqual((stage,path,plan,status),construct(5,3,0))
        self.assertTrue(trace(stage,path)[-1]["clear"])
        mirrored,mp,_,ms=construct(5,3,1)
        self.assertEqual(ms,"witness-verified")
        self.assertTrue(trace(mirrored,mp)[-1]["clear"])
        for n in (5,8,12):
            for depth in (2,3):
                for i in range(2*(n-3)):
                    s,w,p,reason=construct(n,depth,i)
                    self.assertEqual((s,w,p,reason),construct(n,depth,i))
                    self.assertEqual(len(s["layers"]),depth)
                    self.assertEqual(sum(not b["fixed"] for l in s["layers"] for b in l["blocks"]),depth-1)
                    if w is not None:
                        self.assertTrue(trace(s,w)[-1]["clear"])
        with self.assertRaises(ValueError):
            make_plan(8,4,0)
        root=initial(stage)
        codec=FastRootCodec(root)
        with tempfile.TemporaryDirectory() as d:
            result=shared_astar(Path(d)/"proof.sqlite",root,signature="plan-first-motif",
                key=codec.key,state_pack=codec.pack,state_unpack=codec.unpack,codec_id=CODEC_ID,
                goal=lambda s:s["clear"],successors=labeled_successors,
                heuristic=GateRotations(root),required_events=["ice-break","wind"],upper_witness=path)
            self.assertEqual(result["status"],"solved")
            self.assertEqual(len(result["path"]),13)
            self.assertEqual(result["avoidable_events"],[])

    def test_gate_translation_lower_bound(self):
        from search_adapter import (GateRotations,RelaxedRotations,gate_moves_lower,
                                    hole_translation_lower)
        from fast_root_codec import FastRootCodec,CODEC_ID
        from vendor.disk_astar_proof import solve as shared_astar
        from natural_rules import labeled_successors
        self.assertEqual(hole_translation_lower([[1,1]],[1,1]),1)
        self.assertEqual(hole_translation_lower([[1,1],[0,1],[2,1],[1,0],[1,2]],[1,1]),2)
        self.assertEqual(hole_translation_lower([[0,0]],[1,1]),0)
        layer=dict(holes=[[1,2]],blocks=[dict(fixed=False,cells=[[1,2]])],caves=[])
        root=initial(dict(n=3,layers=[layer,layer],ball=dict(z=0,p=[0,2]),
                          waters=[],stones=[],winds=[]))
        self.assertEqual(gate_moves_lower(root),2)
        from natural_rules import clone_json
        extra=clone_json(root)
        extra["layers"][0]["holes"].append([2,1])
        self.assertEqual(gate_moves_lower(extra),1)
        extra=clone_json(root)
        extra["layers"][0]["blocks"][0].update(fixed=True,ice=True)
        self.assertEqual(gate_moves_lower(extra),1)
        extra=clone_json(root)
        extra["ball"]["z"]=1
        self.assertEqual(gate_moves_lower(extra),1)
        base=RelaxedRotations(root,access_aware=True)
        gate=GateRotations(root)
        self.assertEqual(gate(root),base.rotation_lower(root)+2)
        data=json.loads(subprocess.check_output(["node",str(HERE/"parity.mjs")],encoding="utf-8"))
        names=("rotation","covered goal","ice-0","freeze-wind-0","cave-stone-0","rise-0","gated-elbow-3-0")
        checked=0
        for case in data:
            if case["search"]["status"]!="solved": continue
            s=initial(case["stage"])
            old=RelaxedRotations(s,access_aware=True)
            new=GateRotations(s)
            root=s
            for i,a in enumerate(case["path"]):
                self.assertGreaterEqual(new(s),old(s),case["name"])
                self.assertLessEqual(new(s),len(case["path"])-i,case["name"])
                s,_=apply(s,a)
            self.assertEqual(new(s),0)
            checked+=1
            if case["name"] not in names: continue
            codec=FastRootCodec(root)
            args=dict(signature=case["name"],key=codec.key,state_pack=codec.pack,
                state_unpack=codec.unpack,codec_id=CODEC_ID,goal=lambda s:s["clear"],
                successors=labeled_successors,required_events=["ice-break","wind","rise","freeze"])
            with tempfile.TemporaryDirectory() as d:
                a=shared_astar(Path(d)/"old.sqlite",root,heuristic=old,**args)
                b=shared_astar(Path(d)/"new.sqlite",root,heuristic=new,**args)
                self.assertEqual(a["status"],b["status"])
                self.assertEqual(len(a["path"]),len(b["path"]))
                self.assertEqual(a["avoidable_events"],b["avoidable_events"])
        self.assertGreater(checked,10)

    def test_access_aware_lower_bound(self):
        from search_adapter import RelaxedRotations
        from root_codec import RootCodec,CODEC_ID
        from vendor.disk_astar_proof import solve as shared_astar
        from natural_rules import labeled_successors
        data=json.loads(subprocess.check_output(["node",str(HERE/"parity.mjs")],encoding="utf-8"))
        names=("rotation","covered goal","ice-0","freeze-wind-0","cave-stone-0","rise-0","gated-elbow-3-0")
        for case in data:
            if case["name"] not in names: continue
            root=initial(case["stage"])
            if case["search"]["status"]!="solved": continue
            old=RelaxedRotations(root)
            new=RelaxedRotations(root,access_aware=True)
            s=root
            for i,a in enumerate(case["path"]):
                self.assertLessEqual(new(s),len(case["path"])-i,case["name"])
                self.assertGreaterEqual(new(s),old(s),case["name"])
                s,_=apply(s,a)
            self.assertEqual(new(s),0)
            codec=RootCodec(root)
            with tempfile.TemporaryDirectory() as d:
                args=dict(signature=case["name"],key=codec.key,state_pack=codec.pack,
                    state_unpack=codec.unpack,codec_id=CODEC_ID,
                    goal=lambda s:s["clear"],successors=labeled_successors,
                    required_events=["ice-break","wind"])
                a=shared_astar(Path(d)/"old.sqlite",root,heuristic=old,**args)
                b=shared_astar(Path(d)/"new.sqlite",root,heuristic=new,**args)
                self.assertEqual(a["status"],b["status"])
                self.assertEqual(len(a["path"]),len(b["path"]))
                self.assertEqual(a["avoidable_events"],b["avoidable_events"])
        root=initial(dict(n=3,layers=[dict(holes=[[1,0]],blocks=[],caves=[])],
                          ball=dict(z=0,p=[1,2]),waters=[],stones=[],winds=[]))
        self.assertEqual(RelaxedRotations(root,access_aware=True)(root),2)

    def test_fair_generation_resume(self):
        import generate as engine
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"conditions.toml"
            p.write_text('[stage]\nsize=3\nlayers=1\ncount=2\nseed=24\n[blocks]\nfill_percent=0\nshapes=["single"]\n[storage]\ntransaction_batch=1\n',encoding="utf-8")
            c=engine.schedule_config(load_config(p),"fair",1,2)
            folder=Path(d)/"fair"
            original=engine._evaluate_candidate
            calls=[]
            def interrupt_second(*a,**kw):
                calls.append(a[3])
                if len(calls)==2: raise KeyboardInterrupt()
                return original(*a,**kw)
            with patch.object(engine,"_evaluate_candidate",side_effect=interrupt_second):
                with self.assertRaises(KeyboardInterrupt): generate(c,folder)
            saved=json.loads((folder/"run.json").read_text(encoding="utf-8"))
            self.assertGreaterEqual(saved["schedule"]["paused_slices"],1)
            self.assertTrue(any((folder/"work").glob("**/*.sqlite")))
            self.assertNotEqual(calls[0],calls[1])
            result=generate(c,folder)
            self.assertEqual(len(result["accepted"]),2)
            self.assertEqual(result,generate(c,folder))
            self.assertFalse((folder/"work").exists())
            for r in result["accepted"]:
                record=json.loads((folder/r["file"]).read_text(encoding="utf-8"))
                root=initial(record["stage"]); state=root
                for a in record["path"]: state,_=apply(state,a)
                self.assertTrue(state["clear"])
                audit=solve(Path(d)/(r["stage_id"]+".sqlite"),root,signature="audit",key=key,
                            goal=lambda s:s["clear"],successors=successors)
                self.assertEqual(len(audit["path"]),record["shortest"])
            with self.assertRaises(ValueError): generate({**c,"slice_expansions":2},folder)

    def test_adaptive_generation_resume(self):
        import generate as engine
        from unittest.mock import patch
        from vendor.fair_schedule import adaptive_quantum
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"conditions.toml"
            p.write_text('[stage]\nsize=3\nlayers=1\ncount=2\nseed=24\n[blocks]\nfill_percent=0\nshapes=["single"]\n[storage]\ntransaction_batch=1\n',encoding="utf-8")
            c=engine.schedule_config(load_config(p),"adaptive",1,2)
            folder=Path(d)/"resumed"
            original=engine._evaluate_candidate
            calls=[]
            def interrupt_second(*a,**kw):
                calls.append(a[3])
                if len(calls)==2: raise KeyboardInterrupt()
                return original(*a,**kw)
            with patch.object(engine,"_evaluate_candidate",side_effect=interrupt_second):
                with self.assertRaises(KeyboardInterrupt):
                    generate(c,folder)
            saved=json.loads((folder/"run.json").read_text(encoding="utf-8"))
            state=saved["schedule"]
            self.assertTrue(state["queue"])
            self.assertIn("boost_cutoff",state)
            self.assertIn(adaptive_quantum(state,state["queue"][0],1),(1,2))
            result=generate(c,folder)
            clean=generate(c,Path(d)/"clean")
            self.assertEqual(result["accepted"],clean["accepted"])
            self.assertEqual(result,generate(c,folder))
            self.assertFalse((folder/"work").exists())
            for item in result["accepted"]:
                record=json.loads((folder/item["file"]).read_text(encoding="utf-8"))
                root=initial(record["stage"])
                audit=solve(Path(d)/(item["stage_id"]+".sqlite"),root,signature="audit",
                            key=key,goal=lambda s:s["clear"],successors=successors)
                self.assertEqual(len(audit["path"]),record["shortest"])
            with self.assertRaises(ValueError):
                generate({**c,"schedule_mode":"fair"},folder)

    def test_exact_candidate_screen(self):
        from search_adapter import candidate_priority
        c=load_config(HERE/"example.toml")
        c.update(size=3,layers=1,ordinary_cells=[0],movable_cells=[0],
                 gimmicks=dict(ice=0,water=0,stone=0,cave=0,wind=0),
                 required_events=[],min_moves=2)
        rejected=0
        with tempfile.TemporaryDirectory() as d:
            for i in range(20):
                stage=candidate(c,i)
                try: root=initial(stage)
                except UnstableStart: continue
                rank,status=candidate_priority(root,c)
                if status=="too-short":
                    result=solve(Path(d)/(str(i)+".sqlite"),root,signature="screen",key=key,
                                 goal=lambda s:s["clear"],successors=successors)
                    self.assertEqual(len(result["path"]),1)
                    rejected+=1
                elif status=="unsolvable":
                    self.assertFalse(list(successors(root)))
                else:
                    self.assertIsNone(status)
                    self.assertTrue(rank)
        self.assertGreater(rejected,0)

    def test_binary_board_codec(self):
        from board_codec import binary_key,pack_state,unpack_state
        from search_adapter import canonical_key
        import copy
        data=json.loads(subprocess.check_output(["node",str(HERE/"parity.mjs")],encoding="utf-8"))
        forward={}; backward={}
        def check(s):
            self.assertEqual(unpack_state(pack_state(s)),s)
            a,b=canonical_key(s),binary_key(s)
            self.assertEqual(forward.setdefault(a,b),b)
            self.assertEqual(backward.setdefault(b,a),a)
            other=copy.deepcopy(s)
            for l in other["layers"]:
                l["blocks"].reverse()
                for block in l["blocks"]: block["cells"].reverse()
            self.assertEqual(binary_key(s),binary_key(other))
        for case in data:
            for step in case["steps"]:
                check(step["state"])
                for edge in step["actions"]: check(edge["state"])
        root=initial(candidate(load_config(HERE/"example.toml"),0))
        extended=copy.deepcopy(root)
        extended["layers"][0]["blocks"][0]["extra"]="custom"
        check(extended)
        self.assertNotEqual(binary_key(extended),binary_key(root))

    def test_root_codec(self):
        from root_codec import RootCodec
        from board_codec import binary_key
        import copy
        data=json.loads(subprocess.check_output(["node",str(HERE/"parity.mjs")],encoding="utf-8"))
        compact=0
        for case in data:
            codec=RootCodec(initial(case["stage"]))
            forward={}; backward={}
            def check(s):
                nonlocal compact
                blob=codec.pack(s)
                self.assertEqual(codec.unpack(blob),s,case["name"])
                compact+=blob[:1]!=b"\x01"
                a,b=binary_key(s),codec.key(s)
                self.assertEqual(forward.setdefault(a,b),b)
                self.assertEqual(backward.setdefault(b,a),a)
                other=copy.deepcopy(s)
                for l in other["layers"]:
                    l["blocks"].reverse()
                    for block in l["blocks"]: block["cells"].reverse()
                self.assertEqual(codec.key(s),codec.key(other))
                self.assertEqual(codec.unpack(codec.pack(other)),other)
            for step in case["steps"]:
                check(step["state"])
                for edge in step["actions"]: check(edge["state"])
        self.assertGreater(compact,0)
        root=initial(candidate(load_config(HERE/"example.toml"),0))
        codec=RootCodec(root)
        extended=copy.deepcopy(root)
        extended["layers"][0]["blocks"][0]["extra"]="custom"
        self.assertEqual(codec.key(extended)[:1],b"\x01")
        self.assertEqual(codec.unpack(codec.pack(extended)),extended)
        self.assertNotEqual(codec.key(root),codec.key(extended))
        extended=copy.deepcopy(root)
        extended["unknown"]={"arbitrary":[1,2]}
        self.assertEqual(codec.unpack(codec.pack(extended)),extended)
        # Unrecognized geometry is losslessly represented by the old codec.
        extended=copy.deepcopy(root)
        extended["layers"][0]["extra"]="custom"
        self.assertEqual(codec.key(extended)[:1],b"\x01")
        self.assertEqual(codec.unpack(codec.pack(extended)),extended)

    def test_compact_search_resume(self):
        from vendor.disk_astar_proof import solve as shared_astar
        from root_codec import RootCodec,CODEC_ID as root_id
        from board_codec import binary_key,pack_state,unpack_state,CODEC_ID
        from search_adapter import RelaxedRotations
        from natural_rules import labeled_successors
        root=initial(candidate(load_config(HERE/"example.toml"),0))
        codec=RootCodec(root)
        args=dict(signature="compact",goal=lambda s:s["clear"],
                  successors=labeled_successors,heuristic=RelaxedRotations(root),
                  required_events=["ice-break","wind"],batch_size=8)
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            old=shared_astar(p/"old.sqlite",root,key=binary_key,state_pack=pack_state,
                state_unpack=unpack_state,codec_id=CODEC_ID,**args)
            newargs=dict(key=codec.key,state_pack=codec.pack,state_unpack=codec.unpack,
                         codec_id=root_id,**args)
            def pause(r):
                if r["status"]=="running": raise KeyboardInterrupt()
            with self.assertRaises(KeyboardInterrupt):
                shared_astar(p/"new.sqlite",root,progress=pause,**newargs)
            # Reconstruct shared templates from the root, not process memory.
            codec=RootCodec(root)
            newargs.update(key=codec.key,state_pack=codec.pack,state_unpack=codec.unpack)
            new=shared_astar(p/"new.sqlite",root,**newargs)
            self.assertEqual(new,old)
            self.assertEqual(new,shared_astar(p/"new.sqlite",root,**newargs))

    def test_bounded_witness_proof_and_cache(self):
        import generate as engine
        from unittest.mock import patch
        from natural_rules import labeled_successors
        from root_codec import RootCodec,CODEC_ID
        from search_adapter import RelaxedRotations
        from vendor.disk_astar_proof import solve as shared_astar
        c=load_config(HERE/"example.toml")
        c["construction"]="witness-chain"
        # Use a replay-confirmed actual generated candidate, not a mock solution.
        for i in range(1,40,2):
            stage,witness=engine.prepare_candidate(c,i)
            if witness is not None: break
        else:
            self.fail("no witness in deterministic test sample")
        root=initial(stage)
        codec=RootCodec(root)
        args=dict(signature="bound",key=codec.key,state_pack=codec.pack,
                  state_unpack=codec.unpack,codec_id=CODEC_ID,
                  goal=lambda s:s["clear"],successors=labeled_successors,
                  heuristic=RelaxedRotations(root,access_aware=True),
                  required_events=["ice-break","wind"],batch_size=8)
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            a=shared_astar(p/"unbounded.sqlite",root,**args)
            b=shared_astar(p/"bounded.sqlite",root,upper_witness=witness,**args)
            self.assertEqual(a["status"],b["status"])
            self.assertEqual(len(a["path"]),len(b["path"]))
            self.assertEqual(a["avoidable_events"],b["avoidable_events"])
            self.assertLessEqual(b["visited"],a["visited"])
            state=root
            for action in b["path"]:
                self.assertIn(action,list(actions(state)))
                state,_=apply(state,action)
            self.assertTrue(state["clear"])
            cache=p/"work"
            with patch.object(engine,"prepare_candidate",wraps=engine.prepare_candidate) as prepare:
                self.assertEqual(engine.prepared_candidate(c,i,cache,"run-a"),(stage,witness))
                self.assertEqual(engine.prepared_candidate(c,i,cache,"run-a"),(stage,witness))
                self.assertEqual(prepare.call_count,1)
                with self.assertRaises(ValueError):
                    engine.prepared_candidate(c,i,cache,"run-b")
        with tempfile.TemporaryDirectory() as d:
            c["search_mode"]="bounded-access-astar-proof"
            c=engine.schedule_config(c,"fair",8,2)
            folder=Path(d)/"generated"
            result=generate(c,folder)
            self.assertEqual(len(result["accepted"]),1)
            self.assertEqual(result,generate(c,folder))
            self.assertFalse((folder/"work").exists())

    def test_fast_root_codec_byte_equivalence(self):
        from fast_root_codec import FastRootCodec
        from root_codec import RootCodec
        import copy
        data=json.loads(subprocess.check_output(["node",str(HERE/"parity.mjs")],encoding="utf-8"))
        fast_count=0
        for case in data:
            root=initial(case["stage"])
            slow=RootCodec(root)
            fast=FastRootCodec(root)
            def check(state):
                nonlocal fast_count
                self.assertEqual(fast.key(state),slow.key(state),case["name"])
                self.assertEqual(fast.pack(state),slow.pack(state),case["name"])
                self.assertEqual(fast.unpack(fast.pack(state)),state)
                fast_count+=fast.fast_supported and fast.pack(state)[:1]!=b"\x01"
            for step in case["steps"]:
                check(step["state"])
                for edge in step["actions"]:
                    check(edge["state"])
            extra=copy.deepcopy(root)
            extra["layers"][0]["extra"]={"value":True}
            check(extra)
            if root["layers"][0]["blocks"]:
                extra=copy.deepcopy(root)
                extra["layers"][0]["blocks"][0]["extra"]=[1,2]
                check(extra)
        self.assertGreater(fast_count,0)

    def test_fast_generation(self):
        with tempfile.TemporaryDirectory() as d:
            c=load_config(HERE/"example.toml")
            c["search_mode"]="fast-bounded-astar-proof"
            folder=Path(d)
            result=generate(c,folder)
            self.assertEqual(result,generate(c,folder))
            self.assertEqual(len(result["accepted"]),1)
            report=json.loads((folder/"stage-0001.json").read_text(encoding="utf-8"))
            self.assertEqual(report["shortest"],6)
            self.assertEqual(report["search"]["avoidable_events"],[])

    def test_compact_generation(self):
        with tempfile.TemporaryDirectory() as d:
            c=load_config(HERE/"example.toml")
            c["search_mode"]="compact-astar-proof"
            folder=Path(d)
            result=generate(c,folder)
            self.assertEqual(result,generate(c,folder))
            self.assertEqual(len(result["accepted"]),1)
            report=json.loads((folder/"stage-0001.json").read_text(encoding="utf-8"))
            self.assertEqual(report["shortest"],6)
            self.assertEqual(report["search"]["avoidable_events"],[])

    def test_resource_pause_resume(self):
        from vendor.resource_guard import ResourcePause
        from unittest.mock import patch
        from generate import make_guard
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"out"
            c=load_config(HERE/"example.toml")
            c["search_mode"]="binary-astar"
            c["transaction_batch"]=8
            guard=make_guard(p,0,0)
            original=guard.check
            calls=[]
            def pause(force=False):
                calls.append(force)
                if len(calls)==4: raise ResourcePause("test low disk")
                original(force)
            with patch.object(guard,"check",side_effect=pause):
                with self.assertRaises(ResourcePause): generate(c,p,guard)
            self.assertTrue(any((p/"work").glob("**/*.sqlite")))
            run=generate(c,p,make_guard(p,0,0))
            self.assertEqual(len(run["accepted"]),1)
            report=json.loads((p/"stage-0001.json").read_text(encoding="utf-8"))
            self.assertEqual(report["shortest"],6)
            self.assertEqual(run,generate(c,p,make_guard(p,0,0)))
            import sys
            target=Path(d)/"blocked"
            args=[sys.executable,str(HERE/"parallel.py"),str(HERE/"example.toml"),
                  "--output",str(target),"--workers","2","--search","binary-astar"]
            blocked=subprocess.run(args+["--min-free-gib","1000000000","--min-available-mib","0"],
                                   capture_output=True,text=True)
            self.assertEqual(blocked.returncode,75,blocked.stderr)
            self.assertIn("Paused:",blocked.stderr)
            result=subprocess.run(args+["--min-free-gib","0","--min-available-mib","0"],
                                  capture_output=True,text=True)
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertTrue((target/"stage-0001.json").exists())

    def test_parallel_transition_generation(self):
        with tempfile.TemporaryDirectory() as d:
            c=load_config(HERE/"example.toml")
            c["search_mode"]="binary-proof"
            base=Path(d)/"serial"
            generate(c,base)
            c["transition_workers"]=2
            folder=Path(d)/"processes"
            result=generate(c,folder)
            self.assertEqual(result,generate(c,folder))
            expected=json.loads((base/"stage-0001.json").read_text(encoding="utf-8"))
            actual=json.loads((folder/"stage-0001.json").read_text(encoding="utf-8"))
            for k in ("stage","path","search","shortest","proofs","events"):
                self.assertEqual(expected[k],actual[k],k)

    def test_parallel_astar_generation(self):
        with tempfile.TemporaryDirectory() as d:
            c=load_config(HERE/"example.toml")
            c["search_mode"]="fast-bounded-astar-proof"
            base=Path(d)/"serial"
            generate(c,base)
            c["transition_workers"]=2
            folder=Path(d)/"processes"
            result=generate(c,folder)
            self.assertEqual(result,generate(c,folder))
            expected=json.loads((base/"stage-0001.json").read_text(encoding="utf-8"))
            actual=json.loads((folder/"stage-0001.json").read_text(encoding="utf-8"))
            for k in ("stage","path","search","shortest","proofs","events"):
                self.assertEqual(expected[k],actual[k],k)

    def test_witness_chain(self):
        from generate import prepare_candidate
        from witness_generation import replay,guide,propose_layer_hole
        c=load_config(HERE/"example.toml")
        c.update(construction="witness-chain",size=4,layers=2,
                 ordinary_cells=[2,2],movable_cells=[2,2],
                 gimmicks=dict(ice=1,water=0,stone=0,cave=0,wind=0),
                 required_events=["ice-break"],min_moves=1)
        found=0
        for i in range(1,30,2):
            original=candidate(c,i)
            s,w=prepare_candidate(c,i)
            self.assertEqual((s,w),prepare_candidate(c,i))
            if original is None:
                self.assertIsNone(s)
                continue
            old_s,old_w=guide(original,c,i)
            if old_w is not None:
                self.assertIsNotNone(w)
            if w is None:
                self.assertEqual(s,original)
                continue
            found+=1
            self.assertEqual(replay(s,w,{"ice-break"},1),w)
            import copy
            restored=copy.deepcopy(s)
            for a,b in zip(restored["layers"],original["layers"]):
                self.assertEqual(len(a["holes"]),len(b["holes"]))
                a["holes"]=b["holes"]
            self.assertEqual(restored,original)
        self.assertGreater(found,0)
        self.assertEqual(prepare_candidate(c,0),(candidate(c,0),None))

    def test_replay_proven_short_witness_rejection(self):
        import generate as engine
        from unittest.mock import patch
        from witness_shortening import trace
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            c=load_config(HERE/"example.toml")
            generate(c,p/"baseline")
            record=json.loads((p/"baseline"/"stage-0001.json").read_text(encoding="utf-8"))
            stage,path=record["stage"],record["path"]
            self.assertTrue(trace(stage,path)[-1]["clear"])
            config={**c,"search_mode":"shortened-bounded-astar-proof",
                    "min_moves":len(path)+1}
            run={"accepted":[]}
            with patch.object(engine,"prepared_candidate",return_value=(stage,path)):
                with patch.object(engine,"prepared_upper",return_value=path):
                    with patch.object(engine,"astar_proof",side_effect=AssertionError("unnecessary exact search")):
                        status,result=engine._evaluate_candidate(config,p/"test",run,0,"test")
                    self.assertEqual((status,result),("too-short",None))
                    self.assertFalse(list((p/"test").rglob("*.sqlite")))
                # An invalid cached short path must not prove rejection.
                with patch.object(engine,"prepared_upper",return_value=[]):
                    with self.assertRaises(ValueError):
                        engine._evaluate_candidate(config,p/"test",run,0,"test")
                # Equality with the minimum is not a rejection proof.
                with patch.object(engine,"prepared_upper",return_value=path):
                    with patch.object(engine,"astar_proof",side_effect=RuntimeError("search required")):
                        with self.assertRaisesRegex(RuntimeError,"search required"):
                            engine._evaluate_candidate({**config,"min_moves":len(path)},p/"test",run,0,"test")

    def test_reusable_candidate_pool(self):
        import generate as engine
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            c=load_config(HERE/"example.toml")
            generate(c,p/"baseline")
            report=json.loads((p/"baseline"/"stage-0001.json").read_text(encoding="utf-8"))
            stage,path=report["stage"],report["path"]
            config={**c,"search_mode":"shortened-bounded-astar-proof","min_moves":len(path)+1}
            with patch.object(engine,"prepared_candidate",return_value=(stage,path)), patch.object(engine,"prepared_upper",return_value=path):
                status,record=engine._evaluate_candidate(config,p/"pool-run",{"accepted":[]},0,"test")
            self.assertEqual((status,record),("too-short",None))
            file=p/"pool-run"/"pool"/"candidate-00000000.json"
            feasible=json.loads(file.read_text(encoding="utf-8"))
            self.assertEqual(feasible["proof_status"],"feasible-only")
            self.assertIsNone(feasible["shortest"])
            self.assertIsNone(feasible["necessary_events"])
            self.assertEqual(feasible["witness_length"],len(path))
            self.assertEqual(feasible["publication_status"],"not-approved")
            evaluator=HERE.parent/"pc-solver"/"evaluate-pool.mjs"
            review=json.loads(subprocess.check_output(["node",str(evaluator),str(file)],encoding="utf-8"))
            entry=review["stages"][0]
            self.assertIsNone(entry["difficulty"])
            self.assertIsNone(entry["shortest"])
            self.assertEqual(entry["quality"]["moves"],len(path))
            self.assertEqual(entry["quality"]["humanQuality"],"not-evaluated")
            self.assertLessEqual(entry["quality"]["treasureEffectActions"],len(path))
            self.assertFalse(list((p/"pool-run").rglob("*.sqlite")))
            # Preserve a solved but ineligible result with exact shortest length.
            with patch.object(engine,"prepared_candidate",return_value=(stage,None)):
                status,record=engine._evaluate_candidate(config,p/"pool-run",{"accepted":[]},0,"test")
            self.assertEqual((status,record),("too-short",None))
            certified=json.loads(file.read_text(encoding="utf-8"))
            self.assertEqual(certified["proof_status"],"shortest-verified")
            self.assertEqual(certified["shortest"],report["shortest"])
            self.assertEqual(certified["necessary_events"],c["required_events"])
            review=json.loads(subprocess.check_output(["node",str(evaluator),str(p/"pool-run")],encoding="utf-8"))
            entry=review["stages"][0]
            self.assertEqual(review["uniqueStages"],1)
            self.assertEqual(entry["shortest"],report["shortest"])
            self.assertEqual(entry["difficulty"]["shortest"],report["shortest"])
            self.assertEqual(entry["quality"]["rankingStatus"],"uncalibrated")
            self.assertTrue(set(c["required_events"])<=set(entry["quality"]["mechanismActions"]))
            engine.retain_candidate(p/"pool-run",config,0,stage,path,"too-short")
            self.assertEqual(json.loads(file.read_text(encoding="utf-8")),certified)
            engine.retain_candidate(p/"disabled",{**config,"retain_solved_candidates":False},0,stage,path,"too-short")
            self.assertFalse((p/"disabled").exists())
            # Fair scheduler's one-move precheck must not lose solvable boards.
            small={**c,"size":3,"layers":1,"ordinary_cells":[0],"movable_cells":[0],
                   "gimmicks":dict(ice=0,water=0,stone=0,cave=0,wind=0),
                   "required_events":[],"min_moves":2}
            for i in range(30):
                _,rejected=engine._screen_candidate(small,i,p/"fair"/"work"/str(i),"test")
                if rejected=="too-short":
                    one=json.loads((p/"fair"/"pool"/f"candidate-{i:08d}.json").read_text(encoding="utf-8"))
                    self.assertEqual(one["shortest"],1)
                    self.assertEqual(one["proof_status"],"shortest-verified")
                    break
            else:
                self.fail("expected at least one one-step fixture")

    def test_completed_stage_comparison(self):
        from compare_completed import compare
        from vendor.resource_guard import ResourcePause
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            c=load_config(HERE/"example.toml")
            c["search_mode"]="bfs"
            generate(c,p/"baseline")
            source=p/"baseline"/"stage-0001.json"
            original=source.read_bytes()
            expected=json.loads(original)
            options=dict(min_free_gib=0,min_available_mib=0)
            with self.assertRaises(ValueError):
                compare(source,p/"baseline"/"new",**options)
            with self.assertRaises(ValueError):
                compare(source,p,**options)
            output=p/"comparison"
            def interrupt(r):
                if r["status"]=="running":
                    raise KeyboardInterrupt()
            with self.assertRaises(KeyboardInterrupt):
                compare(source,output,progress_hook=interrupt,**options)
            self.assertTrue((output/"proof.sqlite").exists())
            paused=json.loads((output/"comparison.json").read_text(encoding="utf-8"))
            self.assertEqual(paused["status"],"paused")
            result=compare(source,output,**options)
            self.assertEqual(result["status"],"match")
            self.assertEqual(result["optimized_shortest"],expected["shortest"])
            self.assertTrue(result["necessity_matches"])
            self.assertFalse(result["settings"]["seed_witness"])
            self.assertEqual(result,compare(source,output,**options))
            self.assertEqual(source.read_bytes(),original)
            with self.assertRaises(ValueError):
                compare(source,output,seed_witness=True,**options)
            seeded=compare(source,p/"seeded",seed_witness=True,**options)
            self.assertEqual(seeded["status"],"match")
            self.assertTrue(seeded["settings"]["seed_witness"])
            with self.assertRaises(ResourcePause):
                compare(source,p/"resource",min_free_gib=10**9,min_available_mib=0)
            self.assertEqual(compare(source,p/"resource",**options)["status"],"match")
            # A report with a replayable path but falsified proof claims
            # must not be treated as a match just because its path clears.
            invalid=dict(expected)
            invalid["proofs"]=[]
            bad=p/"baseline"/"bad.json"
            bad.write_text(json.dumps(invalid),encoding="utf-8")
            with self.assertRaises(ValueError):
                compare(bad,p/"bad-comparison",**options)
            # Changing only the report bytes still invalidates its checkpoint.
            source.write_bytes(original+b"\n")
            with self.assertRaises(ValueError):
                compare(source,output,**options)
            source.write_bytes(original)

    def test_shortened_upper_witness(self):
        import generate as engine
        from witness_shortening import trace,shorten,remove_loops
        from root_codec import RootCodec,CODEC_ID
        from natural_rules import labeled_successors
        from search_adapter import RelaxedRotations
        from vendor.disk_astar_proof import solve as shared_astar
        from unittest.mock import patch
        self.assertEqual(remove_loops(["a","b","c","d"],[0,1,0,2,3]),["c","d"])
        self.assertEqual(remove_loops(["a","b","c","d","e"],[0,1,2,1,0,3]),["e"])
        c=load_config(HERE/"example.toml")
        c["construction"]="witness-targeted"
        found=0
        for i in range(1,40,2):
            stage,w=engine.prepare_candidate(c,i)
            if w is None:
                continue
            short=shorten(stage,w)
            self.assertLessEqual(len(short),len(w))
            self.assertEqual(short,shorten(stage,w))
            self.assertTrue(trace(stage,short)[-1]["clear"])
            root=initial(stage)
            codec=RootCodec(root)
            args=dict(signature="short",key=codec.key,state_pack=codec.pack,
                      state_unpack=codec.unpack,codec_id=CODEC_ID,
                      goal=lambda s:s["clear"],successors=labeled_successors,
                      heuristic=RelaxedRotations(root,access_aware=True),
                      required_events=["ice-break","wind"])
            with tempfile.TemporaryDirectory() as d:
                p=Path(d)
                a=shared_astar(p/"a.sqlite",root,upper_witness=w,**args)
                b=shared_astar(p/"b.sqlite",root,upper_witness=short,**args)
                self.assertEqual(a["status"],b["status"])
                self.assertEqual(len(a["path"]),len(b["path"]))
                self.assertEqual(a["avoidable_events"],b["avoidable_events"])
                self.assertLessEqual(b["visited"],a["visited"])
                with patch.object(engine,"shorten",wraps=shorten) as f:
                    self.assertEqual(engine.prepared_upper(stage,w,p/"cache","one"),short)
                    self.assertEqual(engine.prepared_upper(stage,w,p/"cache","one"),short)
                    self.assertEqual(f.call_count,1)
                    with self.assertRaises(ValueError):
                        engine.prepared_upper(stage,w,p/"cache","two")
            found+=1
        self.assertGreater(found,0)
        self.assertIsNone(shorten(None,None))

    def test_targeted_witness(self):
        from generate import prepare_candidate
        from witness_generation import replay,guide_chain
        c=load_config(HERE/"example.toml")
        c.update(construction="witness-targeted",size=4,layers=2,
                 ordinary_cells=[2,2],movable_cells=[2,2],
                 gimmicks=dict(ice=1,water=0,stone=0,cave=0,wind=0),
                 required_events=["ice-break"],min_moves=1)
        found=0
        for i in range(1,30,2):
            original=candidate(c,i)
            s,w=prepare_candidate(c,i)
            self.assertEqual((s,w),prepare_candidate(c,i))
            if original is None:
                self.assertIsNone(s)
                continue
            old_s,old_w=guide_chain(original,c,i)
            if old_w is not None:
                self.assertIsNotNone(w)
            if w is None:
                self.assertEqual(s,original)
                continue
            found+=1
            self.assertEqual(replay(s,w,{"ice-break"},1),w)
            import copy
            restored=copy.deepcopy(s)
            for a,b in zip(restored["layers"],original["layers"]):
                self.assertEqual(len(a["holes"]),len(b["holes"]))
                a["holes"]=b["holes"]
            self.assertEqual(restored,original)
        self.assertGreater(found,0)
        self.assertEqual(prepare_candidate(c,0),(candidate(c,0),None))


    def test_witness_construction(self):
        from generate import prepare_candidate
        from witness_generation import guide,propose_goal,replay
        c=load_config(HERE/"example.toml")
        c.update(size=3,layers=1,ordinary_cells=[0],movable_cells=[0],
                 gimmicks=dict(ice=0,water=0,stone=0,cave=0,wind=0),
                 required_events=[],min_moves=1,construction="witness")
        found=0
        for i in range(24):
            original=candidate(c,i)
            stage,witness=prepare_candidate(c,i)
            self.assertEqual((stage,witness),prepare_candidate(c,i))
            if i%2==0:
                self.assertEqual(stage,original)
                self.assertIsNone(witness)
            if witness is None:
                self.assertEqual(stage,original)
                continue
            found+=1
            self.assertEqual(replay(stage,witness,set(),1),witness)
            # Only the last hole may change; all initial counts remain exact.
            import copy
            restored=copy.deepcopy(stage)
            restored["layers"][-1]["holes"]=original["layers"][-1]["holes"]
            self.assertEqual(restored,original)
            with tempfile.TemporaryDirectory() as d:
                root=initial(stage)
                result=solve(Path(d)/"check.sqlite",root,signature="witness",
                    key=key,goal=lambda s:s["clear"],successors=successors)
                self.assertEqual(result["status"],"solved")
                self.assertLessEqual(len(result["path"]),len(witness))
        self.assertGreater(found,0)
        base=dict(n=3,layers=[dict(holes=[[0,0]],blocks=[],caves=[])],
                  ball=dict(z=0,p=[1,2]),waters=[],stones=[],winds=[])
        self.assertEqual(propose_goal(base,[1,0],1)["layers"][-1]["holes"],[[0,1]])
        self.assertIsNone(propose_goal(base,[1,2],0))

    def test_exact_conditions(self):
        c=load_config(HERE/"example.toml")
        c.update(gimmicks=dict(ice=2,water=2,stone=1,cave=2,wind=2))
        stages=[s for i in range(30) if (s:=candidate(c,i)) is not None]
        self.assertTrue(stages)
        for s in stages:
            self.assertEqual([sum(len(b["cells"]) for b in l["blocks"] if not b.get("ice")) for l in s["layers"]],c["ordinary_cells"])
            self.assertEqual([sum(len(b["cells"]) for b in l["blocks"] if not b["fixed"]) for l in s["layers"]],c["movable_cells"])
            self.assertEqual(sum(b.get("ice",False) for l in s["layers"] for b in l["blocks"]),2)
            self.assertEqual(len(s["waters"]),2); self.assertEqual(len(s["stones"]),1)
            self.assertEqual(sum(len(l["caves"]) for l in s["layers"]),2)
            self.assertEqual(len(s["winds"]),2)
            try: initial(s)
            except UnstableStart: pass

    def test_js_rules_and_search(self):
        data=json.loads(subprocess.check_output(["node",str(HERE/"parity.mjs")],encoding="utf-8"))
        self.assertGreaterEqual(len(data),31)
        for case in data:
            with self.subTest(case=case["name"]):
                s=initial(case["stage"])
                for i,expected in enumerate(case["steps"]):
                    self.assertEqual(s,expected["state"])
                    self.assertEqual(list(actions(s)),[x["action"] for x in expected["actions"]])
                    original=encode(s)
                    for edge in expected["actions"]:
                        t,events=apply(s,edge["action"])
                        self.assertEqual(t,edge["state"])
                        self.assertEqual(sorted(events),edge["events"])
                        self.assertEqual(encode(s),original)
                    if i<len(case["path"]): s,_=apply(s,case["path"][i])
                if case["name"] in ("rotation","covered goal","ice-0","freeze-wind-0","cave-stone-0","rise-0","gated-elbow-3-0","12x12 five-layer mixed"):
                    with tempfile.TemporaryDirectory() as folder:
                        root=initial(case["stage"])
                        def search(event=None,depth=None):
                            return solve(Path(folder)/(str(event)+".sqlite"),root,
                                signature=case["name"]+str(event),key=key,goal=lambda s:s["clear"],
                                successors=lambda s:successors(s,event),max_depth=depth,record_path=event is None)
                        actual=search()
                        self.assertEqual(actual["path"],case["path"])
                        self.assertEqual({k:v for k,v in actual.items() if k!="path"},
                                         {k:v for k,v in case["search"].items() if k!="path"})
                        for proof in case["proofs"]:
                            actual=search(proof["event"],proof["maxMoves"])
                            self.assertEqual({k:v for k,v in actual.items() if k!="path"},proof["without"])

if __name__=="__main__": unittest.main(verbosity=2)
