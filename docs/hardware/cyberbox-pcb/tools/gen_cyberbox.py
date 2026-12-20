#!/usr/bin/env python3
"""DoubleAgent Cyberbox Carrier v1.1 (F-50) -- single-source KiCad 8 generator.

One netlist (PARTS below) drives everything:
  * cyberbox-carrier.kicad_sch   real schematic (library symbols, wires, labels)
  * cyberbox.kicad_sym / cyberbox.pretty   project libs (DevKitC-1 + Pico)
  * cyberbox-carrier.kicad_pcb   placed + routed 2-layer THT board

Run inside the official KiCad 8 image (needs pcbnew + the stock libraries):
    ./tools/build.sh            # wraps docker run kicad/kicad:8.0 ...
"""
import copy
import heapq
import json
import math
import os
import re
import sys
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)
NAME = "cyberbox-carrier"
KSYM = "/usr/share/kicad/symbols"
KFP = "/usr/share/kicad/footprints"
REV = "1.1"
_U = uuid.UUID("6f1c3a52-0b7e-4c43-9f3a-2d5e8c1b7a90")


def uid(*key):
    """Deterministic UUIDs -> stable diffs between regenerations."""
    return str(uuid.uuid5(_U, "/".join(map(str, key))))


# =============================================================================
# 1. NETLIST -- the single source of truth
# =============================================================================
# pins: {pin_number: net}; None = deliberately unconnected (no-connect flag).
ESP_PINS = {  # ESP32-C6-DevKitC-1 v1.2: 1..16 = J1-1..16, 17..32 = J3-1..16
    1: None,  # 3V3 -- NOT tied to the carrier 3V3 rail (own LDO on the DevKit)
    2: None, 3: "RFID_RX", 4: "ESP_IO5", 5: "ESP_SDA", 6: "ESP_SCL", 7: "ESP_IO0",
    8: "LORA_DIO0", 9: None, 10: "CC_GDO0", 11: "LORA_CS", 12: "IR_RX",
    13: "IR_TX", 14: "+5V", 15: "GND", 16: None,
    17: "GND", 18: None, 19: None, 20: "LORA_RST", 21: "SD_CS", 22: "ESP_IO22",
    23: "ESP_SCK", 24: "ESP_MISO", 25: "ESP_MOSI", 26: "CC_CSN", 27: "ESP_BTN",
    28: "GND", 29: None, 30: None, 31: "GND", 32: None,
}
ESP_NAMES = {1: "3V3", 2: "RST", 3: "IO4", 4: "IO5", 5: "IO6", 6: "IO7", 7: "IO0",
             8: "IO1", 9: "IO8", 10: "IO10", 11: "IO11", 12: "IO2", 13: "IO3",
             14: "5V", 15: "GND", 16: "NC", 17: "GND", 18: "IO16/TX", 19: "IO17/RX",
             20: "IO15", 21: "IO23", 22: "IO22", 23: "IO21", 24: "IO20", 25: "IO19",
             26: "IO18", 27: "IO9", 28: "GND", 29: "IO13/D+", 30: "IO12/D-",
             31: "GND", 32: "NC"}
PICO_PINS = {
    1: "PICO_TX", 2: "PICO_RX", 3: "GND", 4: "LA0_MCU", 5: "LA1_MCU", 6: "LA2_MCU",
    7: "LA3_MCU", 8: "GND", 9: "LA4_MCU", 10: "LA5_MCU", 11: "LA6_MCU",
    12: "LA7_MCU", 13: "GND", 14: None, 15: None, 16: None, 17: "NRF_CE", 18: "GND",
    19: "PICO_1W", 20: None, 21: "PICO_MISO", 22: None, 23: "GND", 24: "PICO_SCK",
    25: "PICO_MOSI", 26: "PICO_CS_EXT", 27: "NRF_CSN", 28: "GND", 29: "PICO_BTN",
    30: None, 31: "PICO_SDA", 32: "PICO_SCL", 33: "GND", 34: None, 35: None,
    36: None, 37: None, 38: "GND", 39: "PICO_VSYS", 40: "PICO_VBUS",
}
PICO_NAMES = {1: "GP0", 2: "GP1", 3: "GND", 4: "GP2", 5: "GP3", 6: "GP4", 7: "GP5",
              8: "GND", 9: "GP6", 10: "GP7", 11: "GP8", 12: "GP9", 13: "GND",
              14: "GP10", 15: "GP11", 16: "GP12", 17: "GP13", 18: "GND", 19: "GP14",
              20: "GP15", 21: "GP16", 22: "GP17", 23: "GND", 24: "GP18", 25: "GP19",
              26: "GP20", 27: "GP21", 28: "GND", 29: "GP22", 30: "RUN", 31: "GP26",
              32: "GP27", 33: "AGND", 34: "GP28", 35: "ADC_VREF", 36: "3V3_OUT",
              37: "3V3_EN", 38: "GND", 39: "VSYS", 40: "VBUS"}

FP_R = "Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P7.62mm_Horizontal"
FP_RV = "Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P2.54mm_Vertical"
FP_C = "Capacitor_THT:C_Disc_D5.0mm_W2.5mm_P5.00mm"
FP_CP = "Capacitor_THT:CP_Radial_D5.0mm_P2.00mm"
FP_D = "Diode_THT:D_DO-41_SOD81_P7.62mm_Horizontal"


def hdr(n):
    return f"Connector_PinHeader_2.54mm:PinHeader_1x{n:02d}_P2.54mm_Vertical"


def sock_ra(n):
    return f"Connector_PinSocket_2.54mm:PinSocket_1x{n:02d}_P2.54mm_Horizontal"


# ref, value, lib_id, footprint, pins, sch(x,y), pcb(x,y,rot), extra fields
PARTS = []


def P(ref, val, sym, fp, pins, sch, pcb, **kw):
    PARTS.append(dict(ref=ref, val=val, sym=sym, fp=fp, pins=pins, sch=sch, pcb=pcb, **kw))


# --- modules -----------------------------------------------------------------
P("U1", "ESP32-C6-DevKitC-1", "cyberbox:ESP32-C6-DevKitC-1",
  "cyberbox:ESP32-C6-DevKitC-1_Socket", ESP_PINS, (190.5, 78.74), (9.525, 29.845, 0),
  note="Plug-in module on 2x 1x16 female sockets (22.86 mm row pitch)")
P("U2", "Raspberry Pi Pico", "cyberbox:RPi_Pico", "cyberbox:RPi_Pico_Socket_USB-Down",
  PICO_PINS, (337.82, 86.36), (69.85, 30.48, 0),
  note="Plug-in module on 2x 1x20 female sockets (17.78 mm row pitch), USB facing board edge")

# --- power -------------------------------------------------------------------
P("J1", "PWR_IN", "Connector_Generic:Conn_01x04", hdr(4),
  {1: "VIN_EXT", 2: "GND", 3: "+3V3", 4: "GND"}, (22.86, 55.88), (3.81, 36.83, 0),
  note="1=5V in (via D3)  2=GND  3=3V3 (test / external buck if U3 not fitted)  4=GND")
P("D3", "1N5819", "Device:D_Schottky", FP_D, {1: "+5V", 2: "VIN_EXT"},
  (55.88, 35.56), (36.83, 62.23, 0))
P("D2", "1N5819", "Device:D_Schottky", FP_D, {1: "+5V", 2: "PICO_VBUS"},
  (55.88, 50.8), (36.83, 66.675, 0))
P("D1", "1N5819", "Device:D_Schottky", FP_D, {1: "PICO_VSYS", 2: "+5V"},
  (55.88, 66.04), (36.83, 71.12, 0))
P("U3", "LM1117T-3.3", "Regulator_Linear:LM1117T-3.3",
  "Package_TO_SOT_THT:TO-220-3_Vertical", {1: "GND", 2: "+3V3", 3: "+5V"},
  (101.6, 35.56), (45.72, 76.2, 0), note="800 mA LDO; alt: 3.3 V buck module on J1-3")
P("C7", "10uF/16V", "Device:C_Polarized", FP_CP, {1: "+5V", 2: "GND"},
  (83.82, 55.88), (49.53, 62.23, 0))
P("C8", "22uF/10V", "Device:C_Polarized", FP_CP, {1: "+3V3", 2: "GND"},
  (109.22, 55.88), (55.88, 69.215, 0))
P("C9", "100nF", "Device:C", FP_C, {1: "+3V3", 2: "GND"},
  (121.92, 55.88), (55.88, 76.2, 0))
P("F1", "MF-RHT050 (0.5A)", "Device:Polyfuse",
  "Fuse:Fuse_Bourns_MF-RHT050", {1: "+5V", 2: "EXT_5V"}, (71.12, 81.28), (57.15, 62.23, 0))

# --- ESP32-C6 side: SPI radios, SD, NFC, RFID, IR -------------------------------
P("J2", "CC1101", "Connector_Generic:Conn_01x07", hdr(7),
  {1: "+3V3", 2: "GND", 3: "ESP_MOSI", 4: "ESP_MISO", 5: "ESP_SCK", 6: "CC_CSN", 7: "CC_GDO0"},
  (30.48, 121.92), (41.91, 9.525, 90))
P("J3", "LoRa_SX1276", "Connector_Generic:Conn_01x08", hdr(8),
  {1: "+3V3", 2: "GND", 3: "ESP_MOSI", 4: "ESP_MISO", 5: "ESP_SCK", 6: "LORA_CS",
   7: "LORA_RST", 8: "LORA_DIO0"}, (30.48, 160.02), (41.91, 3.81, 90))
P("J4", "MicroSD_SPI", "Connector_Generic:Conn_01x06", hdr(6),
  {1: "+3V3", 2: "GND", 3: "ESP_SCK", 4: "ESP_MOSI", 5: "ESP_MISO", 6: "SD_CS"},
  (30.48, 200.66), (36.83, 34.29, 90), note="Use a 3.3 V SD module WITHOUT level shifter (shared SPI MISO)")
P("J5", "PN532_I2C", "Connector_Generic:Conn_01x04", hdr(4),
  {1: "GND", 2: "+3V3", 3: "ESP_SDA", 4: "ESP_SCL"}, (30.48, 233.68), (36.83, 41.91, 90),
  note="Pin order = Elechouse PN532 V3 I2C header (GND VCC SDA SCL)")
P("J6", "RDM6300", "Connector_Generic:Conn_01x03", hdr(3),
  {1: "+5V", 2: "GND", 3: "RDM_TX_5V"}, (147.32, 175.26), (50.8, 41.91, 90))
P("J7", "IR_RX_TX", "Connector_Generic:Conn_01x05", hdr(5),
  {1: "+3V3", 2: "GND", 3: "IR_RX", 4: "IRLED_A", 5: "IRLED_K"}, (152.4, 231.14),
  (36.83, 52.07, 90), note="1=VS 2=GND 3=OUT of TSOP4838/VS1838B, 4/5 = IR LED anode/cathode")
P("R1", "10k", "Device:R", FP_RV, {1: "CC_CSN", 2: "+3V3"}, (63.5, 121.92), (57.15, 13.97, -90))
P("R2", "10k", "Device:R", FP_RV, {1: "LORA_CS", 2: "+3V3"}, (63.5, 160.02), (60.96, 13.97, -90))
P("R3", "10k", "Device:R", FP_RV, {1: "SD_CS", 2: "+3V3"}, (63.5, 200.66), (53.34, 33.02, -90))
P("R13", "4.7k", "Device:R", FP_RV, {1: "ESP_SDA", 2: "+3V3"}, (63.5, 233.68), (57.15, 33.02, -90),
  note="Optional if the PN532 board already has I2C pull-ups")
P("R14", "4.7k", "Device:R", FP_RV, {1: "ESP_SCL", 2: "+3V3"}, (78.74, 233.68), (60.96, 33.02, -90),
  note="Optional if the PN532 board already has I2C pull-ups")
P("C1", "100nF", "Device:C", FP_C, {1: "+3V3", 2: "GND"}, (83.82, 121.92), (49.53, 15.24, 0))
P("C4", "10uF/16V", "Device:C_Polarized", FP_CP, {1: "+3V3", 2: "GND"}, (96.52, 121.92), (49.53, 20.32, 0))
P("C2", "100nF", "Device:C", FP_C, {1: "+3V3", 2: "GND"}, (83.82, 160.02), (41.91, 15.24, 0))
P("C5", "10uF/16V", "Device:C_Polarized", FP_CP, {1: "+3V3", 2: "GND"}, (96.52, 160.02), (41.91, 20.32, 0))
P("R6", "1k", "Device:R", FP_R, {1: "RDM_TX_5V", 2: "RFID_RX"}, (172.72, 167.64), (36.83, 46.99, 0))
P("R7", "2k", "Device:R", FP_R, {1: "RFID_RX", 2: "GND"}, (185.42, 180.34), (48.26, 46.99, 0))
P("R8", "1k", "Device:R", FP_R, {1: "IR_TX", 2: "IR_BASE"}, (182.88, 248.92), (36.83, 57.15, 0))
P("R9", "100", "Device:R", FP_R, {1: "+5V", 2: "IRLED_A"}, (182.88, 215.9), (48.26, 57.15, 0))
P("Q1", "BC547", "Transistor_BJT:BC547", "Package_TO_SOT_THT:TO-92_Inline",
  {1: "IRLED_K", 2: "IR_BASE", 3: "GND"}, (203.2, 248.92), (50.8, 52.07, 0),
  note="TO-92 C-B-E. A 2N2222A (E-B-C!) must be rotated 180 deg")

# --- Pico side: nRF24, EXT1 logic probe, EXT2 bus port --------------------------
P("J8", "nRF24L01+", "Connector_Generic:Conn_02x04_Odd_Even",
  "Connector_PinSocket_2.54mm:PinSocket_2x04_P2.54mm_Vertical",
  {1: "GND", 2: "+3V3", 3: "NRF_CE", 4: "NRF_CSN", 5: "PICO_SCK", 6: "PICO_MOSI",
   7: "PICO_MISO", 8: None}, (347.98, 134.62), (97.79, 27.94, 0),
  note="Standard nRF24L01+ 2x4 pinout, module plugs in directly")
P("C3", "100nF", "Device:C", FP_C, {1: "+3V3", 2: "GND"}, (373.38, 134.62), (93.98, 44.45, 90))
P("C6", "10uF/16V", "Device:C_Polarized", FP_CP, {1: "+3V3", 2: "GND"}, (386.08, 134.62), (96.52, 49.53, 90))
P("R4", "10k", "Device:R", FP_RV, {1: "NRF_CSN", 2: "+3V3"}, (398.78, 134.62), (93.345, 54.61, -90))
P("J9", "EXT1_LOGIC", "Connector_Generic:Conn_01x10", sock_ra(10),
  {1: "GND", 2: "LA0", 3: "LA1", 4: "LA2", 5: "LA3", 6: "LA4", 7: "LA5", 8: "LA6",
   9: "LA7", 10: "GND"}, (292.1, 154.94), (90.17, 10.16, -90),
  note="Right-angle female socket at the north edge (Flipper style)")
for k in range(8):
    P(f"R{15 + k}", "1k", "Device:R", FP_RV, {1: f"LA{k}", 2: f"LA{k}_MCU"},
      (236.22 + 10.16 * (k % 4), 132.08 + 38.1 * (k // 4)),
      (90.17 - 2.54 * (k + 1), 13.97 if k % 2 == 0 else 19.685, -90),
      note="EXT1 series protection")
P("J10", "EXT2_BUS", "Connector_Generic:Conn_01x12", sock_ra(12),
  {1: "+3V3", 2: "EXT_5V", 3: "GND", 4: "PICO_SDA", 5: "PICO_SCL", 6: "PICO_TX",
   7: "PICO_RX", 8: "PICO_SCK", 9: "PICO_MOSI", 10: "PICO_MISO", 11: "PICO_CS_EXT",
   12: "PICO_1W"}, (287.02, 226.06), (38.1, 10.16, -90),
  note="Right-angle female socket at the north edge (Flipper style)")
P("R5", "10k", "Device:R", FP_RV, {1: "PICO_CS_EXT", 2: "+3V3"}, (312.42, 220.98), (97.155, 54.61, -90))
P("R10", "4.7k", "Device:R", FP_RV, {1: "PICO_1W", 2: "+3V3"}, (325.12, 220.98), (93.345, 60.96, -90))
P("R11", "4.7k", "Device:R", FP_RV, {1: "PICO_SDA", 2: "+3V3"}, (337.82, 220.98), (97.155, 60.96, -90))
P("R12", "4.7k", "Device:R", FP_RV, {1: "PICO_SCL", 2: "+3V3"}, (350.52, 220.98), (93.345, 67.31, -90))

# --- buttons, spare GPIO, mounting -----------------------------------------------
P("SW1", "ESP_BTN", "Switch:SW_Push", "Button_Switch_THT:SW_PUSH_6mm",
  {1: "ESP_BTN", 2: "GND"}, (345.44, 177.8), (36.195, 24.765, 0),
  note="Parallel to the DevKit BOOT button (GPIO9 strapping pin)")
P("SW2", "PICO_BTN", "Switch:SW_Push", "Button_Switch_THT:SW_PUSH_6mm",
  {1: "PICO_BTN", 2: "GND"}, (345.44, 190.5), (55.88, 24.765, 0))
P("J11", "PANEL_BTN", "Connector_Generic:Conn_01x04", hdr(4),
  {1: "ESP_BTN", 2: "GND", 3: "PICO_BTN", 4: "GND"}, (386.08, 182.88), (3.81, 52.07, 0),
  note="Off-board panel push buttons (parallel to SW1/SW2)")
P("J12", "ESP_SPARE", "Connector_Generic:Conn_01x05", hdr(5),
  {1: "+3V3", 2: "GND", 3: "ESP_IO0", 4: "ESP_IO5", 5: "ESP_IO22"}, (152.4, 124.46),
  (3.81, 17.145, 0), note="Free ESP32-C6 GPIOs (IO5 = strapping pin MTDI)")
for i, (x, y) in enumerate([(3.5, 3.5), (96.5, 3.5), (3.5, 76.5), (96.5, 76.5)]):
    P(f"H{i + 1}", "M3", "Mechanical:MountingHole", "MountingHole:MountingHole_3.2mm_M3",
      {}, (373.38 + 10.16 * i, 215.9), (x, y, 0))

PWR_FLAG_NETS = {"GND": (134.62, 25.4), "+5V": (134.62, 55.88)}  # +3V3 is driven by U3
POWER_NETS = {"GND", "+3V3", "+5V"}

BOARD_W, BOARD_H = 100.0, 80.0
ANT_KEEPOUT = (11.0, 15.0, 31.0, 32.5)  # x1,y1,x2,y2 under the ESP32-C6 module antenna


# =============================================================================
# 2. tiny s-expression toolkit
# =============================================================================
class Q(str):
    """quoted string atom"""


def sx_parse(text):
    tok = re.compile(r'\(|\)|"(?:\\.|[^"\\])*"|[^\s()]+')
    stack = [[]]
    for m in tok.finditer(text):
        t = m.group(0)
        if t == "(":
            stack.append([])
        elif t == ")":
            node = stack.pop()
            stack[-1].append(node)
        elif t.startswith('"'):
            stack[-1].append(Q(t[1:-1].replace('\\"', '"').replace("\\\\", "\\")))
        else:
            stack[-1].append(t)
    return stack[0]


def sx_dump(node, ind=0):
    if isinstance(node, list):
        if not any(isinstance(c, list) for c in node):
            return "(" + " ".join(sx_dump(c) for c in node) + ")"
        head = []
        rest = []
        for c in node:
            (rest if (rest or isinstance(c, list)) else head).append(c)
        out = "(" + " ".join(sx_dump(c) for c in head)
        for c in rest:
            out += "\n" + "  " * (ind + 1) + sx_dump(c, ind + 1)
        return out + ")"
    if isinstance(node, Q):
        return '"' + node.replace("\\", "\\\\").replace('"', '\\"') + '"'
    if isinstance(node, float):
        return f"{node:.4f}".rstrip("0").rstrip(".") if node != int(node) else str(int(node))
    return str(node)


def kids(node, key):
    return [c for c in node if isinstance(c, list) and c and c[0] == key]


def kid(node, key):
    r = kids(node, key)
    return r[0] if r else None


def fmt(v):
    v = round(v, 4)
    return str(int(v)) if v == int(v) else f"{v:.4f}".rstrip("0")


# =============================================================================
# 3. symbols
# =============================================================================
_LIBCACHE = {}


def lib_symbol(lib_id):
    lib, name = lib_id.split(":")
    if lib == "cyberbox":
        node = copy.deepcopy(CUSTOM_SYMBOLS[name])
    else:
        if lib not in _LIBCACHE:
            _LIBCACHE[lib] = sx_parse(open(f"{KSYM}/{lib}.kicad_sym").read())[0]
        syms = {s[1]: s for s in kids(_LIBCACHE[lib], "symbol")}
        node = copy.deepcopy(syms[name])
        ext = kid(node, "extends")
        if ext:  # flatten derived symbol onto its parent
            parent = lib_symbol(f"{lib}:{ext[1]}")
            pname = parent[1].split(":")[1]
            props = kids(node, "property")
            flat = [parent[0], Q(name)]
            for c in parent[2:]:
                if isinstance(c, list) and c[0] == "property":
                    continue
                if isinstance(c, list) and c[0] == "symbol":
                    c = copy.deepcopy(c)
                    c[1] = Q(c[1].replace(pname, name, 1))
                flat.append(c)
            idx = 2
            while idx < len(flat) and not (isinstance(flat[idx], list) and flat[idx][0] == "symbol"):
                idx += 1
            flat[idx:idx] = props
            node = flat
    node[1] = Q(lib_id)
    return node


def symbol_pins(sym):
    pins = {}
    for sub in kids(sym, "symbol"):
        for p in kids(sub, "pin"):
            at = kid(p, "at")
            num = kid(p, "number")[1]
            pins[str(num)] = (float(at[1]), float(at[2]), int(float(at[3])) if len(at) > 3 else 0)
    return pins


def module_symbol(name, ref, left, right, pin_names, half_w, descr):
    """left/right: pin numbers top->bottom; pins 2.54 mm apart."""
    n = max(len(left), len(right))
    top = (n - 1) * 1.27
    body = f"""(symbol "{name}" (pin_names (offset 1.016)) (exclude_from_sim no) (in_bom yes) (on_board yes)
  (property "Reference" "{ref}" (at 0 {fmt(top + 3.81)} 0) (effects (font (size 1.27 1.27))))
  (property "Value" "{name}" (at 0 {fmt(-top - 3.81)} 0) (effects (font (size 1.27 1.27))))
  (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
  (property "Datasheet" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
  (property "Description" "{descr}" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
  (symbol "{name}_0_1" (rectangle (start {fmt(-half_w)} {fmt(top + 1.905)}) (end {fmt(half_w)} {fmt(-top - 1.905)})
    (stroke (width 0.254) (type default)) (fill (type background))))
  (symbol "{name}_1_1"
"""
    for side, nums in (("L", left), ("R", right)):
        for i, num in enumerate(nums):
            y = top - 2.54 * i
            nm = pin_names[num]
            ptype = "power_in" if nm in ("GND", "AGND") else "passive" if nm in (
                "5V", "3V3", "VSYS", "VBUS", "3V3_OUT", "NC", "ADC_VREF") else "bidirectional"
            x, a = (-half_w - 2.54, 0) if side == "L" else (half_w + 2.54, 180)
            body += (f'    (pin {ptype} line (at {fmt(x)} {fmt(y)} {a}) (length 2.54) '
                     f'(name "{nm}" (effects (font (size 1.27 1.27)))) '
                     f'(number "{num}" (effects (font (size 1.27 1.27)))))\n')
    body += "  )\n)"
    return sx_parse(body)[0]


CUSTOM_SYMBOLS = {
    "ESP32-C6-DevKitC-1": module_symbol(
        "ESP32-C6-DevKitC-1", "U", list(range(1, 17)), list(range(17, 33)), ESP_NAMES, 10.16,
        "Espressif ESP32-C6-DevKitC-1 v1.2 (J1 = pins 1-16, J3 = pins 17-32)"),
    "RPi_Pico": module_symbol(
        "RPi_Pico", "U", list(range(1, 21)), list(range(40, 20, -1)), PICO_NAMES, 10.16,
        "Raspberry Pi Pico (RP2040), physical pin numbers 1-40"),
}


# =============================================================================
# 4. custom footprints
# =============================================================================
def fp_pad(num, x, y, shape="circle"):
    return (f'  (pad "{num}" thru_hole {shape} (at {fmt(x)} {fmt(y)}) (size 1.7 1.7) (drill 1.0) '
            f'(layers "*.Cu" "*.Mask") (remove_unused_layers no))\n')


def fp_line(x1, y1, x2, y2, layer, w=0.12):
    return (f'  (fp_line (start {fmt(x1)} {fmt(y1)}) (end {fmt(x2)} {fmt(y2)}) '
            f'(stroke (width {w}) (type solid)) (layer "{layer}"))\n')


def fp_rect(x1, y1, x2, y2, layer, w=0.12):
    return (fp_line(x1, y1, x2, y1, layer, w) + fp_line(x2, y1, x2, y2, layer, w)
            + fp_line(x2, y2, x1, y2, layer, w) + fp_line(x1, y2, x1, y1, layer, w))


def fp_text(kind, txt, x, y, layer, size=1.0, hide=False):
    h = " (hide yes)" if hide else ""
    return (f'  (property "{kind}" "{txt}" (at {fmt(x)} {fmt(y)} 0) (layer "{layer}"){h} '
            f'(effects (font (size {size} {size}) (thickness {size * 0.15:.3f}))))\n')


def fp_gtext(txt, x, y, layer, size=1.0, rot=0):
    return (f'  (fp_text user "{txt}" (at {fmt(x)} {fmt(y)} {rot}) (layer "{layer}") '
            f'(effects (font (size {size} {size}) (thickness {size * 0.15:.3f}))))\n')


def esp_footprint():
    # origin = J1 pin 1 (3V3). DevKit outline per Espressif v1.2 drawing:
    # 25.40 x 51.80 mm, rows 22.86 mm, pin 1 is 1.575 mm below the top edge,
    # last pin 12.125 mm above the USB edge, module antenna overhangs 6.35 mm.
    x0, x1, y0, y1 = -1.27, 24.13, -1.575, 50.225
    s = ('(footprint "ESP32-C6-DevKitC-1_Socket" (version 20240108) (generator "cyberbox_gen") (layer "F.Cu")\n'
         '  (descr "Espressif ESP32-C6-DevKitC-1 v1.2 on 2x1x16 2.54 mm female sockets, 22.86 mm row pitch. '
         'Antenna overhang: keep copper away.")\n'
         '  (tags "ESP32-C6 DevKitC-1 socket")\n')
    s += fp_text("Reference", "REF**", 11.43, 20, "F.SilkS")
    s += fp_text("Value", "ESP32-C6-DevKitC-1", 11.43, 24, "F.Fab")
    s += fp_text("Footprint", "", 0, 0, "F.Fab", hide=True)
    s += '  (attr through_hole)\n'
    s += fp_rect(x0, y0, x1, y1, "F.SilkS")
    s += fp_rect(2.43, y0 - 6.35, 20.43, y0, "F.SilkS")
    s += fp_gtext("ANTENNA - NO COPPER", 11.43, y0 - 3.2, "F.SilkS", 0.8)
    s += fp_gtext("USB-C  UART | USB", 11.43, y1 - 2.0, "F.SilkS", 0.9)
    s += fp_gtext("J1", -0.0, -2.6, "F.SilkS", 0.8)
    s += fp_gtext("J3", 22.86, -2.6, "F.SilkS", 0.8)
    s += fp_rect(x0, y0, x1, y1, "F.Fab", 0.1)
    s += fp_rect(x0 - 0.5, y0 - 6.85, x1 + 0.5, y1 + 0.5, "F.CrtYd", 0.05)
    for i in range(16):
        s += fp_pad(i + 1, 0, 2.54 * i, "rect" if i == 0 else "circle")
        s += fp_pad(17 + i, 22.86, 2.54 * i)
    return s + ")\n"


def pico_footprint():
    # origin = pin 21 (top-left when the USB connector points DOWN / to the board edge)
    x0, x1, y0, y1 = 8.89 - 10.5, 8.89 + 10.5, -1.37, 48.26 + 1.37
    s = ('(footprint "RPi_Pico_Socket_USB-Down" (version 20240108) (generator "cyberbox_gen") (layer "F.Cu")\n'
         '  (descr "Raspberry Pi Pico on 2x1x20 2.54 mm female sockets, 17.78 mm row pitch, '
         'micro-USB towards +Y (board edge)")\n  (tags "RP2040 Pico socket")\n')
    s += fp_text("Reference", "REF**", 8.89, 20, "F.SilkS")
    s += fp_text("Value", "Raspberry Pi Pico", 8.89, 24, "F.Fab")
    s += fp_text("Footprint", "", 0, 0, "F.Fab", hide=True)
    s += '  (attr through_hole)\n'
    s += fp_rect(x0, y0, x1, y1, "F.SilkS")
    s += fp_rect(8.89 - 4, y1 - 4.5, 8.89 + 4, y1 + 1.3, "F.SilkS")
    s += fp_gtext("USB", 8.89, y1 - 2.3, "F.SilkS", 0.9)
    s += fp_gtext("1", 17.78, 50.6, "F.SilkS", 0.8)
    s += fp_rect(x0, y0, x1, y1, "F.Fab", 0.1)
    s += fp_rect(x0 - 0.5, y0 - 0.5, x1 + 0.5, y1 + 1.8, "F.CrtYd", 0.05)
    for i in range(20):
        s += fp_pad(21 + i, 0, 2.54 * i)
        s += fp_pad(20 - i, 17.78, 2.54 * i, "rect" if 20 - i == 1 else "circle")
    return s + ")\n"


# =============================================================================
# 5. schematic writer
# =============================================================================
ROOT = uid("root")


def outward(angle):
    # pin angle points from its connection point INTO the body (lib coords, y up)
    return {0: (-1, 0), 180: (1, 0), 90: (0, 1), 270: (0, -1)}[angle]  # schematic dx,dy (y down)


def write_schematic():
    items = []
    used_syms = {}
    pwr_count = [0]

    def lib(lib_id):
        if lib_id not in used_syms:
            used_syms[lib_id] = lib_symbol(lib_id)
        return used_syms[lib_id]

    def sym_instance(lib_id, ref, val, fp, x, y, key, rot=0, fields=None, hide_ref=False):
        sym = lib(lib_id)
        props = {p[1]: p for p in kids(sym, "property")}
        su = uid("sym", key)
        out = (f'(symbol (lib_id "{lib_id}") (at {fmt(x)} {fmt(y)} {rot}) (unit 1) (exclude_from_sim no) '
               f'(in_bom {"no" if ref.startswith("#") else "yes"}) (on_board {"no" if ref.startswith("#") else "yes"}) '
               f'(dnp no) (uuid "{su}")\n')
        vals = {"Reference": ref, "Value": val, "Footprint": fp, "Datasheet": "~"}
        vals.update(fields or {})
        for k, v in vals.items():
            p = props.get(k)
            px, py = (float(kid(p, "at")[1]), float(kid(p, "at")[2])) if p is not None else (0.0, 0.0)
            if rot:  # only used for power symbols -> keep text near the anchor
                px, py = 0.0, 0.0
            hide = k not in ("Reference", "Value") or (k == "Reference" and hide_ref)
            if p is not None and kid(kid(p, "effects") or [], "hide") and k in ("Reference",):
                hide = True
            just = ""
            eff = kid(p, "effects") if p is not None else None
            if eff is not None and kid(eff, "justify"):
                just = " (justify " + " ".join(map(str, kid(eff, "justify")[1:])) + ")"
            pa = int(float(kid(p, "at")[3])) if p is not None and len(kid(p, "at")) > 3 and not rot else 0
            out += (f'  (property "{k}" "{v}" (at {fmt(x + px)} {fmt(y - py)} {pa}) '
                    f'(effects (font (size 1.27 1.27)){just}{" (hide yes)" if hide else ""}))\n')
        for num in symbol_pins(sym):
            out += f'  (pin "{num}" (uuid "{uid("pin", key, num)}"))\n'
        out += (f'  (instances (project "{NAME}" (path "/{ROOT}" (reference "{ref}") (unit 1))))\n)')
        items.append(out)
        return su

    def wire(x1, y1, x2, y2, key):
        items.append(f'(wire (pts (xy {fmt(x1)} {fmt(y1)}) (xy {fmt(x2)} {fmt(y2)})) '
                     f'(stroke (width 0) (type default)) (uuid "{uid("w", key)}"))')

    def glabel(net, x, y, d, key):
        ang = {(-1, 0): 180, (1, 0): 0, (0, 1): 270, (0, -1): 90}[d]
        just = "right" if ang in (180, 270) else "left"
        items.append(f'(global_label "{net}" (shape passive) (at {fmt(x)} {fmt(y)} {ang}) '
                     f'(fields_autoplaced yes) (effects (font (size 1.27 1.27)) (justify {just})) '
                     f'(uuid "{uid("gl", key)}") (property "Intersheetrefs" "${{INTERSHEET_REFS}}" '
                     f'(at {fmt(x)} {fmt(y)} 0) (effects (font (size 1.27 1.27)) (hide yes))))')

    def power(net, x, y, d, key):
        pwr_count[0] += 1
        # GND symbol hangs downward by default, +3V3/+5V point upward
        if net == "GND":
            rot = {(0, 1): 0, (0, -1): 180, (-1, 0): 270, (1, 0): 90}[d]
        else:
            rot = {(0, -1): 0, (0, 1): 180, (-1, 0): 90, (1, 0): 270}[d]
        sym_instance(f"power:{net}", f"#PWR{pwr_count[0]:03d}", net, "", x, y, key, rot)

    for part in PARTS:
        sym = lib(part["sym"])
        x, y = part["sch"]
        extra = {}
        if part.get("note"):
            extra["Description"] = part["note"]
        sym_instance(part["sym"], part["ref"], part["val"], part["fp"], x, y, part["ref"], 0, extra)
        pins = symbol_pins(sym)
        for num, (px, py, pa) in pins.items():
            net = part["pins"].get(int(num)) if num.isdigit() else None
            cx, cy = x + px, y - py
            key = (part["ref"], num)
            if net is None:
                items.append(f'(no_connect (at {fmt(cx)} {fmt(cy)}) (uuid "{uid("nc", *key)}"))')
                continue
            dx, dy = outward(pa)
            ex, ey = cx + dx * 2.54, cy + dy * 2.54
            wire(cx, cy, ex, ey, key)
            if net in POWER_NETS and dx == 0:
                power(net, ex, ey, (dx, dy), key)
            else:
                glabel(net, ex, ey, (dx, dy), key)

    for i, (net, (x, y)) in enumerate(PWR_FLAG_NETS.items()):
        sym_instance("power:PWR_FLAG", f"#FLG{i + 1:02d}", "PWR_FLAG", "", x, y, ("flag", net))
        wire(x, y, x, y + 5.08, ("flag", net))
        power(net, x, y + 5.08, (0, 1) if net == "GND" else (0, -1), ("flagpwr", net))

    notes = [
        ((15.24, 15.24), "POWER  -  diode-OR: ESP USB (DevKit 5V pin) | Pico USB via D2 | J1 via D3  ->  +5V rail;  "
                         "U3 LM1117T-3.3 -> +3V3 rail for all radios.  DevKit 3V3 pin is NOT connected."),
        ((15.24, 104.14), "ESP32-C6 PERIPHERALS  -  shared SPI (IO21 SCK / IO19 MOSI / IO20 MISO), CS pull-ups 10k, "
                         "10uF + 100nF at every radio header"),
        ((134.62, 157.48), "125 kHz RDM6300: 5V TX -> 1k/2k divider -> IO4 (3.33 V max)"),
        ((134.62, 205.74), "IR: TSOP4838/VS1838B on 3V3, 940 nm LED driven by BC547 (approx. 35 mA)"),
        ((215.9, 106.68), "EXT1  8-CH LOGIC / WIEGAND  -  GP2..GP9 via 1k series resistors"),
        ((215.9, 205.74), "EXT2  BUS PORT  -  I2C GP26/27 + 4.7k, UART GP0/1, SPI GP18/19/16, CS GP20, 1-Wire GP14 + 4.7k, 5V via polyfuse"),
        ((317.5, 121.92), "nRF24L01+  on Pico SPI0 (GP18/19/16), CE GP13, CSN GP21"),
        ((330.2, 167.64), "BUTTONS / PANEL"),
        ((15.24, 266.7), f"Generated by tools/gen_cyberbox.py - edit the netlist there, not here.  Rev {REV}"),
    ]
    for i, ((x, y), t) in enumerate(notes):
        items.append(f'(text "{t}" (exclude_from_sim no) (at {fmt(x)} {fmt(y)} 0) '
                     f'(effects (font (size 1.6 1.6) (thickness 0.3) bold) (justify left bottom)) '
                     f'(uuid "{uid("note", i)}"))')

    libsyms = "\n".join("  " + sx_dump(s, 1) for s in used_syms.values())
    sch = f"""(kicad_sch (version 20231120) (generator "cyberbox_gen") (generator_version "{REV}")
  (uuid "{ROOT}")
  (paper "A3")
  (title_block (title "DoubleAgent Cyberbox Carrier (ESP32-C6 + Pi Pico)") (date "2026-12-19") (rev "{REV}")
    (company "DoubleAgent F-50 Cyberdeck")
    (comment 1 "Pin map = firmware da-deck (esp32c6) + da-deck-pico; LORA_RST = IO15")
    (comment 2 "All radios 3.3 V only. 5 V signals only through dividers / series resistors.")
    (comment 3 "Generated by docs/hardware/cyberbox-pcb/tools/gen_cyberbox.py"))
  (lib_symbols
{libsyms}
  )
""" + "\n".join("  " + i for i in items) + f"""
  (sheet_instances (path "/" (page "1")))
)
"""
    open(os.path.join(PROJ, f"{NAME}.kicad_sch"), "w").write(sch)


# =============================================================================
# 6. project files + libraries
# =============================================================================
def write_project_files():
    pretty = os.path.join(PROJ, "cyberbox.pretty")
    os.makedirs(pretty, exist_ok=True)
    open(os.path.join(pretty, "ESP32-C6-DevKitC-1_Socket.kicad_mod"), "w").write(esp_footprint())
    open(os.path.join(pretty, "RPi_Pico_Socket_USB-Down.kicad_mod"), "w").write(pico_footprint())
    lib = "(kicad_symbol_lib (version 20231120) (generator \"cyberbox_gen\") (generator_version \"1.1\")\n"
    for s in CUSTOM_SYMBOLS.values():
        lib += "  " + sx_dump(s, 1) + "\n"
    open(os.path.join(PROJ, "cyberbox.kicad_sym"), "w").write(lib + ")\n")
    open(os.path.join(PROJ, "sym-lib-table"), "w").write(
        '(sym_lib_table (version 7)\n  (lib (name "cyberbox")(type "KiCad")(uri "${KIPRJMOD}/cyberbox.kicad_sym")'
        '(options "")(descr "DoubleAgent Cyberbox modules"))\n)\n')
    open(os.path.join(PROJ, "fp-lib-table"), "w").write(
        '(fp_lib_table (version 7)\n  (lib (name "cyberbox")(type "KiCad")(uri "${KIPRJMOD}/cyberbox.pretty")'
        '(options "")(descr "DoubleAgent Cyberbox module sockets"))\n)\n')
    pro = {
        "board": {"design_settings": {
            "defaults": {"board_outline_line_width": 0.1, "copper_line_width": 0.4,
                         "silk_line_width": 0.12, "silk_text_size_h": 1.0, "silk_text_size_v": 1.0,
                         "silk_text_thickness": 0.15},
            "rules": {"min_clearance": 0.2, "min_track_width": 0.2, "min_via_annular_width": 0.13,
                      "min_via_diameter": 0.6, "min_through_hole_diameter": 0.3,
                      "min_hole_to_hole": 0.25, "min_copper_edge_clearance": 0.4,
                      "min_silk_clearance": 0.0},
            "rule_severities": {"silk_overlap": "ignore", "silk_over_copper": "ignore",
                                "silk_edge_clearance": "ignore", "lib_footprint_issues": "ignore",
                                "lib_footprint_mismatch": "ignore", "text_height": "ignore",
                                "text_thickness": "ignore"}}},
        "meta": {"filename": f"{NAME}.kicad_pro", "version": 1},
        "net_settings": {"classes": [
            {"name": "Default", "clearance": 0.2, "track_width": 0.4, "via_diameter": 0.8,
             "via_drill": 0.4, "wire_width": 6, "bus_width": 12, "line_style": 0,
             "schematic_color": "rgba(0, 0, 0, 0.000)", "pcb_color": "rgba(0, 0, 0, 0.000)",
             "diff_pair_gap": 0.25, "diff_pair_via_gap": 0.25, "diff_pair_width": 0.2,
             "microvia_diameter": 0.3, "microvia_drill": 0.1, "priority": 2147483647}],
            "meta": {"version": 3}},
        "schematic": {"meta": {"version": 1}},
        "sheets": [[ROOT, "Root"]],
        "text_variables": {},
    }
    open(os.path.join(PROJ, f"{NAME}.kicad_pro"), "w").write(json.dumps(pro, indent=2) + "\n")
    open(os.path.join(PROJ, f"{NAME}.kicad_dru"), "w").write(
        '(version 1)\n# Hand-solderable thermal reliefs: one resolved spoke into a GND pour is enough.\n'
        '(rule "thermal_min_spokes"\n  (condition "A.Type == \'Pad\'")\n  (constraint min_resolved_spokes 1))\n')



def write_bom():
    """Grouped THT BOM (CSV) straight from PARTS."""
    import csv
    groups = {}
    for p in PARTS:
        if p["ref"].startswith("H"):
            continue
        key = (p["val"], p["fp"])
        groups.setdefault(key, []).append(p)
    os.makedirs(os.path.join(PROJ, "out"), exist_ok=True)
    order = lambda r: (re.sub(r"\d+", "", r), int(re.sub(r"\D+", "", r) or 0))
    with open(os.path.join(PROJ, "out", f"{NAME}-bom.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["Qty", "References", "Value", "Footprint", "Notes"])
        for (val, fp), ps in sorted(groups.items(), key=lambda kv: order(kv[1][0]["ref"])):
            refs = sorted((p["ref"] for p in ps), key=order)
            notes = []
            for note in sorted({p.get("note", "") for p in ps} - {""}):
                who = [p["ref"] for p in ps if p.get("note") == note]
                notes.append(note if len(who) == len(ps) else f"{' '.join(sorted(who, key=order))}: {note}")
            w.writerow([len(ps), " ".join(refs), val, fp, "; ".join(notes)])

# =============================================================================
# 7. PCB (pcbnew API) + grid router
# =============================================================================
GRID = 0.635
TRACK = 0.4
CLEAR = 0.2
VIA_D, VIA_DRILL = 0.8, 0.4


def build_pcb():
    import pcbnew
    mm = pcbnew.FromMM
    V = lambda x, y: pcbnew.VECTOR2I(mm(x), mm(y))
    board = pcbnew.BOARD()
    ds = board.GetDesignSettings()
    ds.SetCopperLayerCount(2)
    ds.m_TrackMinWidth = mm(0.2)
    ds.m_MinClearance = mm(0.2)
    ds.m_ViasMinSize = mm(0.6)
    ds.m_CopperEdgeClearance = mm(0.4)
    nc = ds.m_NetSettings.m_DefaultNetClass
    nc.SetClearance(mm(CLEAR))
    nc.SetTrackWidth(mm(TRACK))
    nc.SetViaDiameter(mm(VIA_D))
    nc.SetViaDrill(mm(VIA_DRILL))
    tb = board.GetTitleBlock()
    tb.SetTitle("DoubleAgent Cyberbox Carrier (ESP32-C6 + Pi Pico)")
    tb.SetRevision(REV)
    tb.SetDate("2026-12-19")
    tb.SetComment(0, "100 x 80 mm, 2 layers, 1.6 mm FR4, THT only")
    tb.SetComment(1, "Generated by tools/gen_cyberbox.py - run tools/build.sh")

    nets = {}

    def net(name):
        if name not in nets:
            ni = pcbnew.NETINFO_ITEM(board, name)
            board.Add(ni)
            nets[name] = ni
        return nets[name]

    for part in PARTS:
        for n in part["pins"].values():
            if n:
                net(n)

    # outline
    pts = [(0, 0), (BOARD_W, 0), (BOARD_W, BOARD_H), (0, BOARD_H)]
    for i in range(4):
        seg = pcbnew.PCB_SHAPE(board)
        seg.SetShape(pcbnew.SHAPE_T_SEGMENT)
        seg.SetStart(V(*pts[i]))
        seg.SetEnd(V(*pts[(i + 1) % 4]))
        seg.SetLayer(pcbnew.Edge_Cuts)
        seg.SetWidth(mm(0.1))
        board.Add(seg)

    for part in PARTS:
        lib, name = part["fp"].split(":")
        path = os.path.join(PROJ, "cyberbox.pretty") if lib == "cyberbox" else f"{KFP}/{lib}.pretty"
        fp = pcbnew.FootprintLoad(path, name)
        if fp is None:
            raise SystemExit(f"footprint not found: {part['fp']}")
        fp.SetFPID(pcbnew.LIB_ID(lib, name))
        fp.SetReference(part["ref"])
        fp.SetValue(part["val"])
        fp.SetPath(pcbnew.KIID_PATH("/" + uid("sym", part["ref"])))
        fp.SetSheetname("Root")
        fp.SetSheetfile(f"{NAME}.kicad_sch")
        x, y, rot = part["pcb"]
        fp.SetPosition(V(x, y))
        fp.SetOrientationDegrees(rot)
        for pad in fp.Pads():
            num = pad.GetNumber()
            n = part["pins"].get(int(num)) if num.isdigit() else None
            if n:
                pad.SetNet(net(n))
        ref = fp.Reference()
        ref.SetTextSize(V(0.9, 0.9))
        ref.SetTextThickness(mm(0.14))
        fp.Value().SetVisible(False)
        board.Add(fp)

    # silkscreen helpers -----------------------------------------------------------
    def silk(txt, x, y, size=0.9, rot=0, layer=pcbnew.F_SilkS, just=0):
        t = pcbnew.PCB_TEXT(board)
        t.SetText(txt)
        t.SetPosition(V(x, y))
        t.SetLayer(layer)
        t.SetTextSize(V(size, size))
        t.SetTextThickness(mm(size * 0.16))
        t.SetTextAngleDegrees(rot)
        if just:
            t.SetHorizJustify(just)
        board.Add(t)

    fps = {f.GetReference(): f for f in board.GetFootprints()}

    def padpos(ref, num):
        for p in fps[ref].Pads():
            if p.GetNumber() == str(num):
                q = p.GetPosition()
                return pcbnew.ToMM(q.x), pcbnew.ToMM(q.y)

    ext2 = ["3V3", "5V", "GND", "SDA", "SCL", "TX", "RX", "SCK", "MOSI", "MISO", "CS", "1W"]
    ext1 = ["GND", "D0", "D1", "C2", "C3", "C4", "C5", "C6", "C7", "GND"]
    for i, lab in enumerate(ext2):   # EXT1 has no room (series resistors) -> legend in its title
        x, y = padpos("J10", i + 1)
        silk(lab, x, y + 2.3, 0.75, 90, just=pcbnew.GR_TEXT_H_ALIGN_RIGHT)
    silk("EXT2 BUS  (pin 1 = 3V3, right)", padpos("J10", 6)[0] - 1.27, 1.2, 0.9)
    silk("EXT1: GND D0 D1 C2..C7 GND (pin 1 right)", padpos("J9", 5)[0] - 1.27, 1.2, 0.8)
    # board title lives under the DevKit (visible on the bare board)
    silk("DoubleAgent CYBERBOX v1.1", 20.955, 56.0, 1.1)
    silk("F-50 carrier  ESP32-C6 + Pico", 20.955, 58.0, 0.8)
    silk("all radios 3.3 V only", 20.955, 59.8, 0.8)
    for ref, txt, dx, dy in (("J2", "CC1101: 3V3 GND MOSI MISO SCK CSN GDO0", -1.0, -1.9),
                             ("J3", "LORA: 3V3 GND MOSI MISO SCK NSS RST DIO0", -1.0, -1.9),
                             ("J4", "SD: 3V3 GND SCK MOSI MISO CS", -1.0, -1.9),
                             ("J5", "PN532: GND VCC SDA SCL", -1.0, -1.9),
                             ("J6", "RDM: 5V GND TX", 6.2, 0.0),
                             ("J7", "IR: VS GND OUT LED+ LED-", -1.0, -1.9)):
        x, y = padpos(ref, 1)
        silk(txt, x + dx, y + dy, 0.65, 0, just=pcbnew.GR_TEXT_H_ALIGN_LEFT)
    for ref, title, labels in (("J1", "PWR", ["5V", "GND", "3V3", "GND"]),
                               ("J11", "BTN", ["ESP", "GND", "PICO", "GND"]),
                               ("J12", "SPARE", ["3V3", "GND", "IO0", "IO5", "IO22"])):
        x, y = padpos(ref, 1)
        fps[ref].Reference().SetPosition(V(x, y - 2.3))
        silk(title, x + 1.5, y - 2.3, 0.7, 0, just=pcbnew.GR_TEXT_H_ALIGN_LEFT)
        for i, lab in enumerate(labels):
            silk(lab, x + 1.6, y + 2.54 * i, 0.65, 0, just=pcbnew.GR_TEXT_H_ALIGN_LEFT)
    x, y = padpos("J8", 1)
    silk("nRF24L01+", x - 4.3, y + 3.8, 0.8, 90)

    # antenna keep-out ---------------------------------------------------------
    kx1, ky1, kx2, ky2 = ANT_KEEPOUT
    ko = pcbnew.ZONE(board)
    ko.SetIsRuleArea(True)
    ko.SetDoNotAllowTracks(True)
    ko.SetDoNotAllowVias(True)
    ko.SetDoNotAllowCopperPour(True)
    ko.SetDoNotAllowPads(False)
    ko.SetDoNotAllowFootprints(False)
    ls = pcbnew.LSET()
    ls.AddLayer(pcbnew.F_Cu)
    ls.AddLayer(pcbnew.B_Cu)
    ko.SetLayerSet(ls)
    ol = ko.Outline()
    ol.NewOutline()
    for px, py in ((kx1, ky1), (kx2, ky1), (kx2, ky2), (kx1, ky2)):
        ol.Append(mm(px), mm(py))
    ko.SetZoneName("ESP_ANTENNA_KEEPOUT")
    board.Add(ko)

    if "--no-route" not in sys.argv:
        route(board, pcbnew, nets)

    # GND pours both layers --------------------------------------------------------
    for layer in (pcbnew.F_Cu, pcbnew.B_Cu):
        z = pcbnew.ZONE(board)
        z.SetLayer(layer)
        z.SetNet(nets["GND"])
        z.SetLocalClearance(mm(0.3))
        z.SetMinThickness(mm(0.25))
        z.SetThermalReliefGap(mm(0.4))
        z.SetThermalReliefSpokeWidth(mm(0.5))
        z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
        o = z.Outline()
        o.NewOutline()
        for px, py in ((0.3, 0.3), (BOARD_W - 0.3, 0.3), (BOARD_W - 0.3, BOARD_H - 0.3), (0.3, BOARD_H - 0.3)):
            o.Append(mm(px), mm(py))
        board.Add(z)
    board.Save(os.path.join(PROJ, f"{NAME}.kicad_pcb"))


def gnd_clusters(board, pcbnew):
    """Own GND connectivity over fill islands, pads, vias and GND tracks.

    Returns (main_islands, isolated_pads, dead_vias): main_islands is a list of
    (layer_index, SHAPE_LINE_CHAIN) of the cluster that contains the largest island.
    """
    mm, tomm = pcbnew.FromMM, pcbnew.ToMM
    islands = []                                   # (Li, outline)
    for z in board.Zones():
        if z.GetNetname() != "GND" or z.GetIsRuleArea():
            continue
        for Li, layer in ((0, pcbnew.F_Cu), (1, pcbnew.B_Cu)):
            if z.IsOnLayer(layer):
                ps = z.GetFilledPolysList(layer)
                islands += [(Li, ps.Outline(i)) for i in range(ps.OutlineCount())]
    parent = list(range(len(islands)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i, j):
        parent[find(i)] = find(j)

    def touching(points, Li=None):
        return [k for k, (L, o) in enumerate(islands)
                if (Li is None or L == Li) and any(o.PointInside(q) for q in points)]

    items = []                                     # each: (kind, obj, island ids)
    for fp in board.GetFootprints():
        for pad in fp.Pads():
            if pad.GetNetname() != "GND":
                continue
            c = pad.GetPosition()
            r = min(pad.GetSize().x, pad.GetSize().y) * 0.45
            pts = [pcbnew.VECTOR2I(int(c.x + r * math.cos(t * math.pi / 8)), int(c.y + r * math.sin(t * math.pi / 8)))
                   for t in range(16)] + [c]
            items.append(("pad", pad, touching(pts)))
    tracks = [t for t in board.GetTracks() if t.GetNetname() == "GND"]
    for t in tracks:
        if t.GetClass() == "PCB_VIA":
            items.append(("via", t, touching([t.GetPosition()])))
        else:
            Li = 0 if t.GetLayer() == pcbnew.F_Cu else 1
            a, b = t.GetStart(), t.GetEnd()
            n = max(2, int(tomm((b - a).EuclideanNorm()) / 0.3))
            pts = [pcbnew.VECTOR2I(int(a.x + (b.x - a.x) * k / n), int(a.y + (b.y - a.y) * k / n)) for k in range(n + 1)]
            items.append(("track", t, touching(pts, Li)))
    base = len(islands)
    parent += list(range(base, base + len(items)))
    for k, (_, _, isl) in enumerate(items):
        for i in isl:
            union(base + k, i)
    # geometric item<->item contacts (track ends in pads / vias / other track ends)
    def anchors(kind, obj):
        if kind == "track":
            return [obj.GetStart(), obj.GetEnd()]
        return [obj.GetPosition()]
    for k1, (kd1, o1, _) in enumerate(items):
        for k2 in range(k1 + 1, len(items)):
            kd2, o2, _ = items[k2]
            if kd1 != "track" and kd2 != "track":
                continue
            for p1 in anchors(kd1, o1):
                for p2 in anchors(kd2, o2):
                    hit = (p1 - p2).EuclideanNorm() < mm(0.05)
                    if not hit and kd2 == "pad":
                        hit = o2.HitTest(p1)
                    if not hit and kd1 == "pad":
                        hit = o1.HitTest(p2)
                    if hit:
                        union(base + k1, base + k2)
    if not islands:
        return [], [o for kd, o, _ in items if kd == "pad"], []
    big = max(range(len(islands)), key=lambda i: abs(islands[i][1].Area()))
    root = find(big)
    main = [islands[i] for i in range(len(islands)) if find(i) == root]
    isolated = [o for k, (kd, o, _) in enumerate(items) if kd == "pad" and find(base + k) != root]
    dead = [o for k, (kd, o, _) in enumerate(items) if kd == "via" and find(base + k) != root]
    return main, isolated, dead


def fill_zones():
    import pcbnew
    path = os.path.join(PROJ, f"{NAME}.kicad_pcb")
    board = pcbnew.LoadBoard(path)
    for _ in range(4):
        pcbnew.ZONE_FILLER(board).Fill(board.Zones())
        _, isolated, dead = gnd_clusters(board, pcbnew)
        # only free-standing stitching vias may go; vias of GND ties stay
        on_track = {(t.GetStart().x, t.GetStart().y) for t in board.GetTracks() if t.GetClass() == "PCB_TRACK"} | \
                   {(t.GetEnd().x, t.GetEnd().y) for t in board.GetTracks() if t.GetClass() == "PCB_TRACK"}
        dead = [v for v in dead if (v.GetPosition().x, v.GetPosition().y) not in on_track]
        if not dead:
            break
        print(f"[fill] removing {len(dead)} stitching vias that are not on the main GND copper")
        for v in dead:
            board.Remove(v)
    board.Save(path)
    if isolated:
        print("[fill] GND pads still off the main pour: "
              + ", ".join(f"{p.GetParentFootprint().GetReference()}.{p.GetNumber()}" for p in isolated))


class Router:
    """Two-layer Manhattan A* router on a 0.635 mm grid.

    F.Cu prefers horizontal, B.Cu vertical runs; every pad is through-hole and
    therefore reachable on both layers. Signals are routed as tracks, GND is a
    pour on both layers plus stitching vias; pads the pour cannot reach are
    tied in afterwards (gnd_fix, driven by the KiCad DRC report). The result is
    always verified by KiCad DRC, never trusted blindly.
    """

    def __init__(self, board, pcbnew):
        self.board, self.pcbnew = board, pcbnew
        tomm = pcbnew.ToMM
        self.NX, self.NY = int(BOARD_W / GRID) + 1, int(BOARD_H / GRID) + 1
        NX, NY = self.NX, self.NY
        half = TRACK / 2
        edge = 0.4 + half
        self.pads = []
        for fp in board.GetFootprints():
            for p in fp.Pads():
                pos = p.GetPosition()
                bb = p.GetBoundingBox()
                self.pads.append(dict(net=p.GetNetname(), x=tomm(pos.x), y=tomm(pos.y),
                                      hw=tomm(bb.GetWidth()) / 2, hh=tomm(bb.GetHeight()) / 2,
                                      npth=p.GetAttribute() == pcbnew.PAD_ATTRIB_NPTH,
                                      ref=fp.GetReference(), num=p.GetNumber()))
        # deterministic order (pcbnew hands out footprints in random-UUID order)
        nat = lambda t: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", t)]
        self.pads.sort(key=lambda p: (nat(p["ref"]), nat(p["num"]), p["x"], p["y"]))
        # block[layer][ix][iy]: "" free, net name = only that net, "#" = nobody
        self.block = [[[""] * NY for _ in range(NX)] for _ in range(2)]
        self.occ = [[[""] * NY for _ in range(NX)] for _ in range(2)]
        self.viaocc = {}
        self.padcell = {}
        for ix in range(NX):
            for iy in range(NY):
                x, y = ix * GRID, iy * GRID
                if x < edge or y < edge or x > BOARD_W - edge or y > BOARD_H - edge:
                    self.block[0][ix][iy] = self.block[1][ix][iy] = "#"
        kx1, ky1, kx2, ky2 = ANT_KEEPOUT
        for ix, iy in self.cells_near((kx1 + kx2) / 2, (ky1 + ky2) / 2,
                                      (kx2 - kx1) / 2 + half, (ky2 - ky1) / 2 + half):
            self.block[0][ix][iy] = self.block[1][ix][iy] = "#"
        for p in self.pads:
            if p["npth"]:
                r = max(p["hw"], p["hh"]) + half + 0.4
                for c in self.cells_near(p["x"], p["y"], r, r):
                    self.block[0][c[0]][c[1]] = self.block[1][c[0]][c[1]] = "#"
                continue
            m = half + CLEAR - 0.01  # leaves one 0.4 mm channel between 2.54 mm pins (0.22 mm gap)
            for c in self.cells_near(p["x"], p["y"], p["hw"] + m, p["hh"] + m):
                for L in (0, 1):
                    cur = self.block[L][c[0]][c[1]]
                    if not p["net"]:
                        self.block[L][c[0]][c[1]] = "#"  # unconnected pad = hard obstacle
                    else:
                        self.block[L][c[0]][c[1]] = p["net"] if cur in ("", p["net"]) else "#"
            if p["net"]:
                for c in self.cells_near(p["x"], p["y"], p["hw"] - 0.05, p["hh"] - 0.05):
                    self.padcell[c] = p["net"]
        self.by_net = {}
        for p in self.pads:
            if p["net"] and not p["npth"]:
                self.by_net.setdefault(p["net"], []).append(p)

    # --- grid helpers ------------------------------------------------------------
    def cells_near(self, x, y, rx, ry):
        for ix in range(max(0, int((x - rx) / GRID) - 1), min(self.NX, int((x + rx) / GRID) + 2)):
            for iy in range(max(0, int((y - ry) / GRID) - 1), min(self.NY, int((y + ry) / GRID) + 2)):
                if abs(ix * GRID - x) <= rx + 1e-6 and abs(iy * GRID - y) <= ry + 1e-6:
                    yield ix, iy

    def pad_cells(self, p):
        cs = [c for c in self.cells_near(p["x"], p["y"], p["hw"] - 0.05, p["hh"] - 0.05)
              if self.padcell.get(c) == p["net"]]
        return cs or [(round(p["x"] / GRID), round(p["y"] / GRID))]

    def free(self, L, ix, iy, n):
        b = self.block[L][ix][iy]
        if b == "#" or (b and b != n):
            return False
        o = self.occ[L][ix][iy]
        return not (o and o != n)

    def via_ok(self, ix, iy, n):
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                jx, jy = ix + dx, iy + dy
                if not (0 <= jx < self.NX and 0 <= jy < self.NY):
                    return False
                if not (self.free(0, jx, jy, n) and self.free(1, jx, jy, n)):
                    return False
                v = self.viaocc.get((jx, jy))
                if v and v != n:
                    return False
        return True

    def near_foreign_via(self, ix, iy, n):
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            v = self.viaocc.get((ix + dx, iy + dy))
            if v and v != n:
                return True
        return False

    def astar(self, sources, targets, n, cross=False):
        """cross=True: may run over foreign *tracks* (cost 60/cell) -> used for rip-up."""
        INF = 10 ** 9
        tgt = set(targets)
        bx1, bx2 = min(t[1] for t in tgt), max(t[1] for t in tgt)
        by1, by2 = min(t[2] for t in tgt), max(t[2] for t in tgt)

        def h(ix, iy):
            dx = 0 if bx1 <= ix <= bx2 else min(abs(ix - bx1), abs(ix - bx2))
            dy = 0 if by1 <= iy <= by2 else min(abs(iy - by1), abs(iy - by2))
            return dx + dy

        dist, prev, pq = {}, {}, []
        for st in sources:
            dist[st] = 0
            heapq.heappush(pq, (h(st[1], st[2]), 0, st))
        while pq:
            _, g, st = heapq.heappop(pq)
            if g > dist.get(st, INF):
                continue
            if st in tgt:
                path = [st]
                while path[-1] in prev:
                    path.append(prev[path[-1]])
                return path[::-1]
            L, ix, iy = st
            steps = []
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                jx, jy = ix + dx, iy + dy
                if not (0 <= jx < self.NX and 0 <= jy < self.NY) or self.near_foreign_via(jx, jy, n):
                    continue
                pref = (dy == 0) if L == 0 else (dx == 0)
                cost = 1.0 if pref else 2.4
                if self.free(L, jx, jy, n):
                    steps.append(((L, jx, jy), cost))
                elif cross:
                    b = self.block[L][jx][jy]
                    if not (b == "#" or (b and b != n)) and (jx, jy) not in self.viaocc:
                        steps.append(((L, jx, jy), cost + 60.0))
            if self.via_ok(ix, iy, n):
                steps.append(((1 - L, ix, iy), 8.0))
            for t, c in steps:
                ng = g + c
                if ng < dist.get(t, INF):
                    dist[t] = ng
                    prev[t] = st
                    heapq.heappush(pq, (ng + h(t[1], t[2]), ng, t))
        return None

    def commit(self, path, n):
        for st in path:
            self.occ[st[0]][st[1]][st[2]] = n
        for a, b in zip(path, path[1:]):
            if a[0] != b[0]:
                self.viaocc[(a[1], a[2])] = n

    def clear(self):
        for L in (0, 1):
            for ix in range(self.NX):
                for iy in range(self.NY):
                    self.occ[L][ix][iy] = ""
        self.viaocc.clear()

    # --- signal routing ------------------------------------------------------------
    def route_net(self, n):
        plist = self.by_net[n]
        tree = {(L, *c) for c in self.pad_cells(plist[0]) for L in (0, 1)}
        remaining, paths, fails = plist[1:], [], []
        while remaining:
            remaining.sort(key=lambda p: min(abs(p["x"] - t[1] * GRID) + abs(p["y"] - t[2] * GRID)
                                             for t in tree))
            p = remaining.pop(0)
            targets = [(L, *c) for c in self.pad_cells(p) for L in (0, 1)]
            if any(t in tree for t in targets):
                continue
            path = self.astar(list(tree), targets, n)
            if path is None:
                fails.append((p["ref"], p["num"]))
                continue
            self.commit(path, n)
            paths.append(path)
            tree.update(path)
            tree.update(targets)
        return paths, fails

    def route_signals(self):
        def span(n):
            ps = self.by_net[n]
            return (max(p["x"] for p in ps) - min(p["x"] for p in ps)) + \
                   (max(p["y"] for p in ps) - min(p["y"] for p in ps))

        order = sorted([n for n in self.by_net if n != "GND" and len(self.by_net[n]) > 1], key=span)
        best = None
        for attempt in range(40):
            self.clear()
            result, failed = {}, []
            for n in order:
                paths, fails = self.route_net(n)
                result[n] = paths
                if fails:
                    failed.append((n, fails))
            print(f"[router] attempt {attempt + 1}: {len(order) - len(failed)}/{len(order)} nets", flush=True)
            if best is None or len(failed) < len(best[1]):
                best = (result, failed)
            if not failed:
                break
            for n, _ in failed:  # rip-up: promote failures to the front
                order.remove(n)
                order.insert(0, n)
        result, failed = best
        self.clear()
        for n, paths in result.items():
            for path in paths:
                self.commit(path, n)
        for n, err in failed:
            print(f"[router] UNROUTED {n}: pads {err}", flush=True)
        return result

    def stitch_gnd(self, step=8):
        vias = []
        for ix in range(2, self.NX - 2, step):
            for iy in range(2, self.NY - 2, step):
                for dx in range(0, step, 2):
                    hit = None
                    for dy in range(0, step, 2):
                        c = (ix + dx, iy + dy)
                        if c[0] >= self.NX - 1 or c[1] >= self.NY - 1 or c in self.padcell:
                            continue
                        if all(self.block[L][c[0] + ax][c[1] + ay] == "" and not self.occ[L][c[0] + ax][c[1] + ay]
                               and not self.viaocc.get((c[0] + ax, c[1] + ay))
                               for L in (0, 1) for ax in (-1, 0, 1) for ay in (-1, 0, 1)):
                            hit = c
                            break
                    if hit:
                        self.viaocc[hit] = "GND"
                        vias.append(hit)
                        break
        print(f"[router] {len(vias)} GND stitching vias", flush=True)

    # --- emit / import copper ------------------------------------------------------
    def emit(self, nets, result, vias_only_new=None):
        pcbnew, board = self.pcbnew, self.board
        mm = pcbnew.FromMM
        V = lambda ix, iy: pcbnew.VECTOR2I(mm(ix * GRID), mm(iy * GRID))
        layer_id = {0: pcbnew.F_Cu, 1: pcbnew.B_Cu}
        for n, paths in result.items():
            for path in paths:
                runs = []
                for st in path:
                    if runs and runs[-1][-1][0] == st[0]:
                        runs[-1].append(st)
                    else:
                        runs.append([st])
                for run in runs:
                    pts = [run[0]]
                    for a, b, c in zip(run, run[1:], run[2:]):
                        if (b[1] - a[1], b[2] - a[2]) != (c[1] - b[1], c[2] - b[2]):
                            pts.append(b)
                    if len(run) > 1:
                        pts.append(run[-1])
                    for a, b in zip(pts, pts[1:]):
                        t = pcbnew.PCB_TRACK(board)
                        t.SetStart(V(a[1], a[2]))
                        t.SetEnd(V(b[1], b[2]))
                        t.SetWidth(mm(TRACK))
                        t.SetLayer(layer_id[a[0]])
                        t.SetNet(nets[n])
                        board.Add(t)
        vias = self.viaocc if vias_only_new is None else vias_only_new
        for (ix, iy), n in vias.items():
            if (ix, iy) in self.padcell:
                continue  # a layer change inside a THT pad needs no via
            v = pcbnew.PCB_VIA(board)
            v.SetPosition(V(ix, iy))
            v.SetWidth(mm(VIA_D))
            v.SetDrill(mm(VIA_DRILL))
            v.SetNet(nets[n])
            board.Add(v)

    def load_existing_copper(self):
        """Rasterise tracks/vias already on the board (all on-grid) into occ/viaocc."""
        tomm = self.pcbnew.ToMM
        for t in self.board.GetTracks():
            n = t.GetNetname()
            if t.GetClass() == "PCB_VIA":
                p = t.GetPosition()
                self.viaocc[(round(tomm(p.x) / GRID), round(tomm(p.y) / GRID))] = n
                continue
            L = 0 if t.GetLayer() == self.pcbnew.F_Cu else 1
            a, b = t.GetStart(), t.GetEnd()
            x1, y1 = round(tomm(a.x) / GRID), round(tomm(a.y) / GRID)
            x2, y2 = round(tomm(b.x) / GRID), round(tomm(b.y) / GRID)
            steps = max(abs(x2 - x1), abs(y2 - y1))
            for k in range(steps + 1):
                ix = x1 + (x2 - x1) * k // max(steps, 1)
                iy = y1 + (y2 - y1) * k // max(steps, 1)
                self.occ[L][ix][iy] = n


def route(board, pcbnew, nets):
    r = Router(board, pcbnew)
    result = r.route_signals()
    r.stitch_gnd()
    r.emit(nets, result)


def _strip_nets_from_pcb(path, net_names):
    """Text-level rip-up: drop every top-level (segment ...)/(via ...) of the given nets."""
    txt = open(path).read()
    ids = {m.group(1) for m in re.finditer(r'\(net (\d+) "([^"]*)"\)', txt) if m.group(2) in net_names}
    out, i, n = [], 0, len(txt)
    depth, start, instr = 0, None, False
    keep_from = 0
    while i < n:
        ch = txt[i]
        if instr:
            if ch == "\\":
                i += 1
            elif ch == '"':
                instr = False
        elif ch == '"':
            instr = True
        elif ch == "(":
            depth += 1
            if depth == 2:
                start = i
        elif ch == ")":
            if depth == 2 and start is not None:
                block = txt[start:i + 1]
                head = block[1:10]
                m = re.search(r"\(net (\d+)\)", block)
                if (head.startswith("segment") or head.startswith("via")) and m and m.group(1) in ids:
                    ls = txt.rfind("\n", 0, start) + 1
                    out.append(txt[keep_from:ls])
                    keep_from = i + 1
                    while keep_from < n and txt[keep_from] in " \t":
                        keep_from += 1
                    if keep_from < n and txt[keep_from] == "\n":
                        keep_from += 1
            depth -= 1
        i += 1
    out.append(txt[keep_from:])
    open(path, "w").write("".join(out))


def gnd_fix(report):
    """Tie ONE GND pad that KiCad DRC reports as isolated into the main GND pour.

    build.sh loops fill -> DRC -> gnd_fix. If the pad is fully enclosed by signal
    tracks, those nets are ripped up (text level), the tie is laid and the nets
    are re-routed in a fresh process (pcbnew's SWIG objects go stale after Remove).
    """
    import pcbnew
    if not re.search(r"\[GND\]", open(report).read()):
        print("[gnd-fix] nothing to do")
        return
    path = os.path.join(PROJ, f"{NAME}.kicad_pcb")
    board = pcbnew.LoadBoard(path)
    main, isolated, _ = gnd_clusters(board, pcbnew)
    if not isolated:
        print("[gnd-fix] no isolated GND pad found")
        return
    r = Router(board, pcbnew)
    r.load_existing_copper()
    tomm, mm = pcbnew.ToMM, pcbnew.FromMM
    q = isolated[0].GetPosition()
    pref, pnum = isolated[0].GetParentFootprint().GetReference(), isolated[0].GetNumber()
    p = min(r.by_net["GND"], key=lambda d: abs(d["x"] - tomm(q.x)) + abs(d["y"] - tomm(q.y)))
    targets = set()
    for ix, iy in r.cells_near(p["x"], p["y"], 25.0, 25.0):
        pt = pcbnew.VECTOR2I(mm(ix * GRID), mm(iy * GRID))
        for Li, outline in main:
            if (Li, ix, iy) not in targets and r.free(Li, ix, iy, "GND") \
                    and not r.near_foreign_via(ix, iy, "GND") and outline.PointInside(pt):
                targets.add((Li, ix, iy))
    src = [(L, *c) for c in r.pad_cells(p) for L in (0, 1)]
    tg = list(targets - set(src))
    if not tg:
        print(f"[gnd-fix] no main-pour cell near {pref}.{pnum}")
        return
    tie = r.astar(src, tg, "GND") or r.astar(src, tg, "GND", cross=True)
    if tie is None:
        print(f"[gnd-fix] could not reach {pref}.{pnum}")
        return
    crossed = sorted({r.occ[L][ix][iy] for L, ix, iy in tie} - {"", "GND"})
    plan = os.path.join(PROJ, "out", "ripup.json")
    os.makedirs(os.path.dirname(plan), exist_ok=True)
    json.dump({"tie": tie, "crossed": crossed, "pad": f"{pref}.{pnum}"}, open(plan, "w"))
    if crossed:
        _strip_nets_from_pcb(path, set(crossed))
    os.execv(sys.executable, [sys.executable, os.path.abspath(__file__), "--ripup-apply", plan])


def ripup_apply(plan_path):
    import pcbnew
    plan = json.load(open(plan_path))
    path = os.path.join(PROJ, f"{NAME}.kicad_pcb")
    board = pcbnew.LoadBoard(path)
    nets = {n.GetNetname(): n for n in board.GetNetsByName().values()}
    r = Router(board, pcbnew)
    r.load_existing_copper()
    before = dict(r.viaocc)
    tie = [tuple(t) for t in plan["tie"]]
    r.commit(tie, "GND")
    result = {"GND": [tie]}
    for n in plan["crossed"]:
        paths, fails = r.route_net(n)
        result[n] = paths
        if fails:
            print(f"[gnd-fix] re-route of {n} incomplete: {fails}")
    r.emit(nets, result, {c: n for c, n in r.viaocc.items() if c not in before})
    board.Save(path)
    print(f"[gnd-fix] tied {plan['pad']}" + (f", re-routed {plan['crossed']}" if plan["crossed"] else ""))


# =============================================================================
if __name__ == "__main__":
    if not any(a in sys.argv for a in ("--fill", "--gnd-fix", "--ripup-apply")):
        write_project_files()
        write_schematic()
        write_bom()
    if "--fill" in sys.argv:
        fill_zones()
    elif "--gnd-fix" in sys.argv:
        gnd_fix(sys.argv[sys.argv.index("--gnd-fix") + 1])
    elif "--ripup-apply" in sys.argv:
        ripup_apply(sys.argv[sys.argv.index("--ripup-apply") + 1])
    elif "--sch-only" not in sys.argv:
        build_pcb()
    print("ok")
