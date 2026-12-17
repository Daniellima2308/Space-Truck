"""Compara capturas base x PR e falha se a diferenca passar do limite.

Uso: python3 scripts/visual-compare.py <pasta-base> <pasta-pr> <pasta-diff>
Limite: 0,5% dos pixels diferentes por tela (ruido de fonte/antialiasing).
Sem dependencia externa: usa apenas a biblioteca padrao + PNG via zlib.
"""
import os
import struct
import sys
import zlib

LIMITE = 0.005


def ler_png(caminho):
    dados = open(caminho, "rb").read()
    assert dados[:8] == b"\x89PNG\r\n\x1a\n", caminho
    pos, idat, largura, altura, profundidade, tipo_cor = 8, b"", 0, 0, 8, 6
    while pos < len(dados):
        tamanho = struct.unpack(">I", dados[pos : pos + 4])[0]
        tipo = dados[pos + 4 : pos + 8]
        bloco = dados[pos + 8 : pos + 8 + tamanho]
        if tipo == b"IHDR":
            largura, altura, profundidade, tipo_cor = struct.unpack(">IIBB", bloco[:10])
        elif tipo == b"IDAT":
            idat += bloco
        pos += 12 + tamanho
    canais = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[tipo_cor]
    bruto = zlib.decompress(idat)
    passo = largura * canais
    linhas, anterior, i = [], bytearray(passo), 0
    for _ in range(altura):
        filtro = bruto[i]
        i += 1
        linha = bytearray(bruto[i : i + passo])
        i += passo
        for x in range(passo):
            esq = linha[x - canais] if x >= canais else 0
            cima = anterior[x]
            diag = anterior[x - canais] if x >= canais else 0
            if filtro == 1:
                linha[x] = (linha[x] + esq) & 0xFF
            elif filtro == 2:
                linha[x] = (linha[x] + cima) & 0xFF
            elif filtro == 3:
                linha[x] = (linha[x] + (esq + cima) // 2) & 0xFF
            elif filtro == 4:
                p = esq + cima - diag
                pa, pb, pc = abs(p - esq), abs(p - cima), abs(p - diag)
                pred = esq if (pa <= pb and pa <= pc) else (cima if pb <= pc else diag)
                linha[x] = (linha[x] + pred) & 0xFF
        linhas.append(bytes(linha))
        anterior = linha
    return largura, altura, canais, linhas


def diferenca(a, b):
    la, aa, ca, linhas_a = ler_png(a)
    lb, ab, cb, linhas_b = ler_png(b)
    if (la, aa) != (lb, ab):
        return 1.0
    diferentes = 0
    for y in range(aa):
        ra, rb = linhas_a[y], linhas_b[y]
        for x in range(la):
            pa = ra[x * ca : x * ca + 3]
            pb = rb[x * cb : x * cb + 3]
            if any(abs(pa[i] - pb[i]) > 12 for i in range(min(len(pa), len(pb)))):
                diferentes += 1
    return diferentes / (la * aa)


def main():
    base, pr, _diff = sys.argv[1], sys.argv[2], sys.argv[3]
    falhas = []
    nomes_pr = {n for n in os.listdir(pr) if n.endswith(".png")}
    nomes_base = {n for n in os.listdir(base) if n.endswith(".png")}
    if not nomes_pr:
        print("Nenhuma captura na pasta do PR: comparacao invalida.")
        return 1
    for nome in sorted(nomes_base - nomes_pr):
        print(f"{nome}: captura ausente no PR")
        falhas.append(nome)
    for nome in sorted(nomes_pr):
        if not nome.endswith(".png"):
            continue
        caminho_base = os.path.join(base, nome)
        if not os.path.exists(caminho_base):
            print(f"{nome}: tela nova, sem base para comparar")
            continue
        fracao = diferenca(caminho_base, os.path.join(pr, nome))
        print(f"{nome}: {fracao:.4%} dos pixels diferentes")
        if fracao > LIMITE:
            falhas.append(nome)
    if falhas:
        print("Mudanca visual acima do limite em:", ", ".join(falhas))
        print("Baixe o artefato visual-screenshots e confira se a mudanca e intencional.")
        return 1
    print("Nenhuma mudanca visual acima do limite.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
