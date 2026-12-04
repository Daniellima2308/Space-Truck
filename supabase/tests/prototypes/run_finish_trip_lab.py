"""Testes reais com sessões PostgreSQL distintas, exclusivamente no container local."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parent
DB = os.environ["ST245_LOCAL_DB_CONTAINER"]
if not re.fullmatch(r"supabase_db_[A-Za-z0-9_.-]+", DB):
    raise SystemExit("Container local inesperado")
BASE = "24700000-0000-4000-8000-0000000000"


def uid(n):
    return BASE + str(n).zfill(2)


def command(name):
    return ["docker", "exec", "-i", "-e", f"PGAPPNAME={name}", DB,
            "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
            "-v", "VERBOSITY=verbose", "-U", "postgres", "-d", "postgres"]


def sql(query, error=None, name="st245-observer"):
    result = subprocess.run(command(name), input=query, text=True,
                            capture_output=True, timeout=30)
    if error:
        if result.returncode == 0 or error not in result.stderr:
            raise AssertionError(f"Erro esperado {error}; resultado: {result.stderr}")
        return result.stderr
    if result.returncode != 0:
        raise AssertionError(result.stderr)
    return result.stdout.strip()


def role(account=1):
    return (f"SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub = '{uid(account)}'; "
            f"SET LOCAL request.jwt.claims = '{json.dumps({'sub': uid(account), 'role': 'authenticated'})}';")


def call(op, trip, km=1400, trip_rev=0, vehicle_rev=0):
    return f"SELECT st245_lab.finish_trip('{uid(op)}','{uid(trip)}',{trip_rev},{vehicle_rev},{km});"


def invoke(op, trip, km=1400, account=1, error=None, trip_rev=0, vehicle_rev=0):
    out = sql("BEGIN;" + role(account) + call(op, trip, km, trip_rev, vehicle_rev) + "COMMIT;", error=error)
    return out if error else json.loads(out)


def snapshot(trip, vehicle, freight):
    return json.loads(sql(f"""SELECT jsonb_build_object(
      'trip',(SELECT status FROM public.trips WHERE id='{uid(trip)}'),
      'freight',(SELECT status FROM public.freights WHERE id='{uid(freight)}'),
      'km',(SELECT current_km FROM public.vehicles WHERE id='{uid(vehicle)}'),
      'revision',(SELECT st245_revision FROM public.trips WHERE id='{uid(trip)}'),
      'vehicle_revision',(SELECT st245_revision FROM public.vehicles WHERE id='{uid(vehicle)}'),
      'receipts',(SELECT count(*) FROM st245_lab.receipts WHERE input->>1='{uid(trip)}'));"""))


def wait_state(app, condition, process):
    # Observa o bloqueio de verdade; não depende de um sleep presumido.
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise AssertionError(f"Sessão terminou antes do estado esperado: {app}")
        if sql(f"SELECT count(*) FROM pg_stat_activity WHERE application_name='{app}' AND {condition};") == "1":
            return
        time.sleep(0.1)
    raise AssertionError(f"Estado não observado: {app} {condition}")


def race(first_op, second_op, trip, expected_error=None):
    # O holder aplica a operação, mas mantém a transação aberta.
    with tempfile.TemporaryFile(mode="w+t") as aout, tempfile.TemporaryFile(mode="w+t") as bout:
        a = subprocess.Popen(command("st245-holder"), stdin=subprocess.PIPE, stdout=aout, stderr=aout, text=True)
        b = None
        try:
            a.stdin.write("BEGIN;" + role() + call(first_op, trip) + "\n")
            a.stdin.flush()
            wait_state("st245-holder", "state='idle in transaction'", a)
            b = subprocess.Popen(command("st245-contender"), stdin=subprocess.PIPE, stdout=bout, stderr=bout, text=True)
            b.stdin.write("BEGIN;" + role() + call(second_op, trip) + "COMMIT;\n")
            b.stdin.close()
            wait_state("st245-contender", "wait_event_type='Lock'", b)
            a.stdin.write("COMMIT;\n")
            a.stdin.close()
            if a.wait(timeout=30) != 0:
                raise AssertionError("Holder falhou")
            code = b.wait(timeout=30)
            aout.seek(0)
            bout.seek(0)
            first, second = aout.read().strip(), bout.read().strip()
            if expected_error:
                assert code != 0 and expected_error in second, second
            else:
                assert code == 0, second
                assert json.loads(first) == json.loads(second), "Recibos diferentes"
            return json.loads(first)
        finally:
            for process in (a, b):
                if process is not None and process.poll() is None:
                    process.kill()
                    process.wait(timeout=10)


def passed(label):
    print(f"PASS: {label}", flush=True)


def main():
    guard = (ROOT / "route_cache_replay_guard.sql").read_text()
    sql(guard)
    passed("contrato route_cache preservado")
    sql("BEGIN; ALTER TABLE public.route_cache ALTER COLUMN origin_lat DROP NOT NULL;\n" + guard + "ROLLBACK;", error="contrato historico divergente")
    sql(guard)
    passed("rejeita divergência de coluna e preserva esquema após rollback")
    sql("BEGIN; CREATE POLICY lab_extra_delete ON public.route_cache FOR DELETE USING (true);\n" + guard + "ROLLBACK;", error="contrato historico divergente")
    sql(guard)
    passed("rejeita política adicional")

    sql((ROOT / "finish_trip_lab.sql").read_text())
    result = race(41, 41, 21)
    assert result["status"] == "applied"
    assert snapshot(21, 11, 31) == {"trip":"finished","freight":"completed","km":1400,"revision":1,"vehicle_revision":1,"receipts":1}
    passed("duas sessões mesma chave: bloqueio observado e uma única gravação")
    assert invoke(41, 21) == result
    passed("resposta perdida: repetir chave retorna recibo idêntico")
    invoke(41, 21, 1500, error="operation_conflict")
    assert snapshot(21, 11, 31)["km"] == 1400
    passed("mesma chave com conteúdo diferente rejeitada")
    race(42, 43, 22, expected_error="revision_conflict")
    assert snapshot(22, 12, 32) == {"trip":"finished","freight":"completed","km":1400,"revision":1,"vehicle_revision":1,"receipts":1}
    passed("duas chaves concorrentes: apenas uma encerra a viagem")
    invoke(44, 23, 1777, error="23514")
    assert snapshot(23, 13, 33) == {"trip":"open","freight":"in_progress","km":1000,"revision":0,"vehicle_revision":0,"receipts":0}
    passed("falha na última escrita: rollback de frete, viagem, KM e recibo")
    invoke(45, 23, trip_rev=1, error="revision_conflict")
    assert snapshot(23, 13, 33)["receipts"] == 0
    passed("revisão obsoleta não grava recibo")
    invoke(46, 24, error="42501")
    assert snapshot(24, 14, 34)["trip"] == "open"
    assert snapshot(24, 14, 34)["receipts"] == 0
    passed("conta A não encerra viagem B")
    sql("BEGIN; SET LOCAL ROLE anon;" + call(47, 23) + "ROLLBACK;", error="42501")
    passed("sessão anônima sem acesso ao protótipo")
    invoke(44, 23, 1500)
    assert snapshot(23, 13, 33) == {"trip":"finished","freight":"completed","km":1500,"revision":1,"vehicle_revision":1,"receipts":1}
    passed("nova tentativa após rollback integral funciona")
    print("12/12 cenários de laboratório aprovados (3 reconciliação, 9 transação)", flush=True)


if __name__ == "__main__":
    main()
