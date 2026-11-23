#!/usr/bin/env python3
"""
Independent numpy reference for the SHDL Photon-Qudit simulator (lib/shdl/photonic/qudit.ts).

Builds X, Z, F, CSUM, CZ for each requested d with numpy, checks the gate identities in numpy, and prints
JSON {d: {gate: [[ [re, im], ... ]]}, "identities": {...}} so tests/shdl-photon-qudit.test.ts can compare the
TypeScript matrices element-by-element. CLASSICAL SIMULATION ONLY — no quantum hardware.

Usage: python3 scripts/photon-qudit/numpy_reference.py 2 3 4 5
Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
import json
import sys

import numpy as np


def gates(d: int) -> dict:
    w = np.exp(2j * np.pi / d)
    X = np.roll(np.eye(d), 1, axis=0)                 # X|j> = |j+1>
    Z = np.diag([w ** j for j in range(d)])
    F = np.array([[w ** (j * k) for j in range(d)] for k in range(d)]) / np.sqrt(d)
    CSUM = np.zeros((d * d, d * d))
    for j in range(d):
        for k in range(d):
            CSUM[j * d + (k + j) % d, j * d + k] = 1
    CZ = np.diag([w ** (j * k) for j in range(d) for k in range(d)])
    return {"X": X, "Z": Z, "F": F, "CSUM": CSUM.astype(complex), "CZ": CZ}


def identities(d: int, g: dict) -> dict:
    I = np.eye(d)
    w = np.exp(2j * np.pi / d)
    X, Z, F = g["X"], g["Z"], g["F"]
    Fd = F.conj().T
    I2 = np.eye(d)
    return {
        "unitary": all(np.allclose(m.conj().T @ m, np.eye(m.shape[0])) for m in g.values()),
        "X^d=I": bool(np.allclose(np.linalg.matrix_power(X, d), I)),
        "Z^d=I": bool(np.allclose(np.linalg.matrix_power(Z, d), I)),
        "ZX=wXZ": bool(np.allclose(Z @ X, w * X @ Z)),
        "FXF^dag=Z": bool(np.allclose(F @ X @ Fd, Z)),
        "F^4=I": bool(np.allclose(np.linalg.matrix_power(F, 4), I)),
        "CSUM=(I(x)F^dag)CZ(I(x)F)": bool(np.allclose(np.kron(I2, Fd) @ g["CZ"] @ np.kron(I2, F), g["CSUM"])),
    }


def enc(m: np.ndarray) -> list:
    return [[[float(x.real), float(x.imag)] for x in row] for row in np.asarray(m, dtype=complex)]


def main() -> None:
    ds = [int(a) for a in sys.argv[1:]] or [2, 3, 4, 5]
    out = {"numpy": np.__version__, "gates": {}, "identities": {}}
    for d in ds:
        g = gates(d)
        out["gates"][str(d)] = {k: enc(v) for k, v in g.items()}
        out["identities"][str(d)] = identities(d, g)
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
