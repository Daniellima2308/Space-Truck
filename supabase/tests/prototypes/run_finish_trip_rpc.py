"""Disposable PostgreSQL integration tests for public.finish_trip."""
import json, os, subprocess, tempfile, time

DB = os.environ["ST245_LOCAL_DB_CONTAINER"]
if not DB.startswith("supabase_db_"):
    raise SystemExit("Only the local Supabase PostgreSQL container is allowed")
BASE = "24700000-0000-4000-8000-0000000000"

def uid(n): return BASE + str(n).zfill(2)
def cmd(app):
    return ["docker","exec","-i","-e",f"PGAPPNAME={app}",DB,"psql","-X","-qAt",
            "-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose","-U","postgres","-d","postgres"]
def sql(q, error=None, app="st245-observer"):
    r=subprocess.run(cmd(app),input=q,text=True,capture_output=True,timeout=30)
    if error:
        if r.returncode == 0 or error not in r.stderr:
            raise AssertionError(f"expected {error}; rc={r.returncode}; out={r.stdout}; err={r.stderr}")
        return r.stderr
    if r.returncode: raise AssertionError(r.stderr or r.stdout)
    return r.stdout.strip()
def auth(account=1):
    claims=json.dumps({"sub":uid(account),"role":"authenticated"})
    return ("BEGIN; SET LOCAL ROLE authenticated; "
            f"SET LOCAL request.jwt.claim.sub='{uid(account)}'; "
            f"SET LOCAL request.jwt.claims='{claims}';")
def rpc(op,trip,active=None,planned=(),arrival=1200,trip_distance=0):
    a="NULL" if arrival is None else str(arrival)
    final_distance = max(arrival - 1000, 0) if arrival is not None else trip_distance
    finished_at = "2026-12-09T00:00:00+00:00"
    active_sql="NULL" if active is None else f"'{uid(active)}'::uuid"
    planned_sql="ARRAY["+",".join(f"'{uid(x)}'::uuid" for x in planned)+"]::uuid[]"
    return (f"SELECT public.finish_trip('{uid(op)}','{uid(trip)}',0,0,1000,"
            f"{trip_distance},{final_distance},'{finished_at}'::timestamptz,"
            f"1000,1000,{a},{active_sql},{planned_sql});")
def invoke(op,trip,account=1,error=None,**kw):
    return sql(auth(account)+rpc(op,trip,**kw)+"COMMIT;",error=error)
def snapshot(trip,vehicle,freight):
    return json.loads(sql(f"""SELECT jsonb_build_object(
      'trip',(SELECT status FROM public.trips WHERE id='{uid(trip)}'),
      'freight',(SELECT status FROM public.freights WHERE id='{uid(freight)}'),
      'km',(SELECT current_km FROM public.vehicles WHERE id='{uid(vehicle)}'),
      'tr',(SELECT st245_revision FROM public.trips WHERE id='{uid(trip)}'),
      'vr',(SELECT st245_revision FROM public.vehicles WHERE id='{uid(vehicle)}'),
      'distance',(SELECT estimated_distance FROM public.trips WHERE id='{uid(trip)}'),
      'receipts',(SELECT count(*) FROM private.finish_trip_receipts WHERE input->>'trip_id'='{uid(trip)}')
    );"""))
def wait(app,condition,p):
    end=time.monotonic()+20
    while time.monotonic()<end:
        if p.poll() is not None: raise AssertionError(f"{app} ended before lock")
        if sql(f"SELECT count(*) FROM pg_stat_activity WHERE application_name='{app}' AND {condition};")=="1": return
        time.sleep(.1)
    raise AssertionError(f"Expected database state not observed: {app}")
def race(op1,op2,trip,freight,error=None):
    with tempfile.TemporaryFile(mode="w+t") as aout, tempfile.TemporaryFile(mode="w+t") as bout:
        a=subprocess.Popen(cmd("st245-rpc-holder"),stdin=subprocess.PIPE,stdout=aout,stderr=aout,text=True)
        b=None
        try:
            a.stdin.write(auth()+rpc(op1,trip,active=freight)+"\n"); a.stdin.flush()
            wait("st245-rpc-holder","state='idle in transaction'",a)
            b=subprocess.Popen(cmd("st245-rpc-contender"),stdin=subprocess.PIPE,stdout=bout,stderr=bout,text=True)
            b.stdin.write(auth()+rpc(op2,trip,active=freight)+"COMMIT;\n"); b.stdin.close()
            wait("st245-rpc-contender","wait_event_type='Lock'",b)
            a.stdin.write("COMMIT;\n"); a.stdin.close()
            if a.wait(timeout=30): raise AssertionError("holder failed")
            code=b.wait(timeout=30); aout.seek(0); bout.seek(0)
            first=aout.read().strip(); second=bout.read().strip()
            if error:
                if code==0 or error not in second: raise AssertionError(second)
                return json.loads(first)
            if code: raise AssertionError(second)
            one,two=json.loads(first),json.loads(second)
            if one!=two: raise AssertionError("concurrent replay receipts differ")
            return one
        finally:
            for p in (a,b):
                if p is not None and p.poll() is None: p.kill(); p.wait(timeout=10)

def main():
    sql(f"""INSERT INTO auth.users(id,email) VALUES
      ('{uid(1)}','rpc-a@example.invalid'),('{uid(2)}','rpc-b@example.invalid');
    INSERT INTO public.vehicles(id,user_id,brand,model,year,plate,current_km) VALUES
      ('{uid(11)}','{uid(1)}','Test','Lab',2020,'RPC11',1000),
      ('{uid(12)}','{uid(1)}','Test','Lab',2020,'RPC12',1000),
      ('{uid(13)}','{uid(1)}','Test','Lab',2020,'RPC13',1000),
      ('{uid(14)}','{uid(2)}','Test','Lab',2020,'RPC14',1000),
      ('{uid(15)}','{uid(1)}','Test','Lab',2020,'RPC15',1000),
      ('{uid(16)}','{uid(1)}','Test','Lab',2020,'RPC16',1000);
    INSERT INTO public.trips(id,user_id,vehicle_id,status,estimated_distance) VALUES
      ('{uid(21)}','{uid(1)}','{uid(11)}','open',0),
      ('{uid(22)}','{uid(1)}','{uid(12)}','open',0),
      ('{uid(23)}','{uid(1)}','{uid(13)}','open',0),
      ('{uid(24)}','{uid(2)}','{uid(14)}','open',0),
      ('{uid(25)}','{uid(1)}','{uid(15)}','open',77),
      ('{uid(26)}','{uid(1)}','{uid(16)}','open',0);
    INSERT INTO public.freights(id,user_id,trip_id,origin,destination,status,km_initial) VALUES
      ('{uid(31)}','{uid(1)}','{uid(21)}','A','B','in_progress',1000),
      ('{uid(32)}','{uid(1)}','{uid(21)}','B','C','planned',1100),
      ('{uid(33)}','{uid(1)}','{uid(22)}','A','B','in_progress',1000),
      ('{uid(34)}','{uid(1)}','{uid(23)}','A','B','in_progress',1000),
      ('{uid(35)}','{uid(2)}','{uid(24)}','A','B','in_progress',1000),
      ('{uid(36)}','{uid(1)}','{uid(25)}','A','B','in_progress',1000),
      ('{uid(37)}','{uid(1)}','{uid(26)}','A','B','in_progress',1000);
    """)
    result=json.loads(invoke(41,21,active=31,planned=(32,)))
    assert result["status"]=="applied"
    assert snapshot(21,11,31)=={"trip":"finished","freight":"completed","km":1200,"tr":1,"vr":1,"distance":200,"receipts":1}
    assert json.loads(invoke(41,21,active=31,planned=(32,)))==result
    invoke(41,21,error="operation_conflict",active=31,planned=(32,),arrival=1300)
    invoke(42,21,error="revision_conflict",active=31,planned=(32,))
    print("PASS: atomic completion, planned freight preservation, idempotent replay and payload conflict",flush=True)

    invoke(50,22,error="22023",active=33,arrival=900)
    assert snapshot(22,12,33)=={"trip":"open","freight":"in_progress","km":1000,"tr":0,"vr":0,"distance":0,"receipts":0}
    print("PASS: invalid odometer SQLSTATE 22023 rejects before any trip, freight, odometer or receipt write",flush=True)

    sql(f"ALTER TABLE public.vehicles ADD CONSTRAINT st245_rpc_injected_failure CHECK (current_km <> 1777);")
    invoke(43,22,error="23514",active=33,arrival=1777)
    assert snapshot(22,12,33)=={"trip":"open","freight":"in_progress","km":1000,"tr":0,"vr":0,"distance":0,"receipts":0}
    sql("ALTER TABLE public.vehicles DROP CONSTRAINT st245_rpc_injected_failure;")
    invoke(43,22,active=33,arrival=1800)
    invoke(44,24,account=1,error="42501",active=35)
    invoke(45,22,account=2,error="42501",active=33)
    print("PASS: final-write rollback, retry, cross-account isolation in both directions and rejection of a valid non-owner identity",flush=True)

    same=race(46,46,23,34)
    assert same["status"]=="applied" and snapshot(23,13,34)["receipts"]==1
    different=race(47,48,26,37,error="revision_conflict")
    assert different["status"]=="applied" and snapshot(26,16,37)["receipts"]==1
    print("PASS: concurrent same-key replay and different-key single completion",flush=True)

    result=json.loads(invoke(49,25,active=36,arrival=None,trip_distance=77))
    state=snapshot(25,15,36)
    assert result["status"]=="applied" and state["trip"]=="finished" and state["km"]==1000 and state["distance"]==77
    print("PASS: completion without arrival KM preserves odometer and trip distance",flush=True)
    print("4 groups of production-RPC integration scenarios passed in disposable PostgreSQL",flush=True)

if __name__=="__main__": main()
