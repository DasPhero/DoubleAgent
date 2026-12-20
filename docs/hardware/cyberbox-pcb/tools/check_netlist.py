#!/usr/bin/env python3
"""Cross-checks the netlist KiCad derived from the schematic against PARTS in
gen_cyberbox.py (catches label typos, wrong pin numbers, accidental shorts)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gen_cyberbox as g  # noqa: E402

root = g.sx_parse(open(sys.argv[1]).read())[0]
actual = {}
for net in g.kids(g.kid(root, "nets"), "net"):
    name = str(g.kid(net, "name")[1])
    for node in g.kids(net, "node"):
        actual[(str(g.kid(node, "ref")[1]), str(g.kid(node, "pin")[1]))] = name

errors = []
for part in g.PARTS:
    for pin, net in part["pins"].items():
        got = actual.get((part["ref"], str(pin)))
        if net is None:
            if got and not got.startswith("unconnected-"):
                errors.append(f"{part['ref']}.{pin}: expected NC, got {got}")
        elif got != net:
            errors.append(f"{part['ref']}.{pin}: expected {net}, got {got}")
nets = {}
for (ref, pin), name in actual.items():
    nets.setdefault(name, []).append(f"{ref}.{pin}")
for name, nodes in nets.items():
    if not name.startswith("unconnected-") and len(nodes) < 2:
        errors.append(f"net {name} has a single node {nodes}")
if errors:
    print("NETLIST MISMATCH:\n  " + "\n  ".join(errors))
    sys.exit(1)
print(f"netlist ok: {len([n for n in nets if not n.startswith('unconnected-')])} nets, "
      f"{sum(len(v) for k, v in nets.items() if not k.startswith('unconnected-'))} connected pins")
