"""Generate the release C benchmark with standard-library normal CDF derivatives.
Run from repo root with python scripts/check-black76.py.
"""
import json
from statistics import NormalDist
from math import log, sqrt
from pathlib import Path

cases = []
for minutes in [15, 60, 480, 1440, 43200, 129600]:
    t = minutes / 525600
    for f, v in [(49975, .35), (50000, .5), (50125, .95)]:
        def delta(forward, vol, years):
            width = vol * sqrt(years)
            return NormalDist().cdf(log(forward / 50000) / width + width / 2)
        h = t / 100000
        gamma = (delta(f + .001, v, t) - delta(f - .001, v, t)) / .002
        vanna = (delta(f, v + .00001, t) - delta(f, v - .00001, t)) / .00002
        charm = (delta(f, v, t - h) - delta(f, v, t + h)) / (2 * h)
        def call(vol):
            width = vol * sqrt(t)
            return f * delta(f, vol, t) - 50000 * NormalDist().cdf(log(f/50000) / width - width/2)
        vega = (call(v+.00001)-call(v-.00001)) / .002
        cases.append([t, f, v, delta(f, v, t), gamma, vanna, charm, call(v), vega])
Path("src/lib/options/black76-fixtures.json").write_text("[\n"+",\n".join(map(json.dumps,cases))+"\n]\n")
