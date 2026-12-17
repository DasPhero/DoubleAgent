// ============================================================================
// DoubleAgent Cyberbox Enclosure (F-50) — Parametric OpenSCAD Design
// Tailored 1:1 to Carrier PCB (100x80mm) & Bambu Lab A1 Mini (180x180mm)
// ============================================================================
// Change PART to "bottom", "lid", or "assembly" before rendering (F6) & STL export.

PART = "assembly"; // "bottom" | "lid" | "assembly"
ENABLE_EMBOSSED_TEXT = true;
$fn = 48;

// --- Master Dimensions (mm) ---
L = 124.0;
W = 100.0;
H_BOT = 37.0;
H_LID = 3.0;
WALL = 2.6;
FLOOR = 2.6;

// Carrier PCB origin inside Bottom Case (100x80mm)
PCB_X0 = 12.0;
PCB_Y0 = 6.0;
PCB_H = 80.0;
STANDOFF_H = 5.0;

ESP_USB_X = 36.129999999999995;
PICO_USB_X = 84.39;
USB_Z = 20.5;

EXT2_X = 36.129999999999995;
EXT1_X = 86.93;
EXT_Y = 82.19;

PCB_HOLES = [
  [16.5, 81.5],
  [107.5, 81.5],
  [16.5, 10.5],
  [107.5, 10.5]
];

CORNER_INSERTS = [
  [7.0, 7.0],
  [117.0, 7.0],
  [7.0, 93.0],
  [117.0, 93.0]
];

module sma_d_hole_x(y_pos, z_pos, wall_t=WALL+2) {
  translate([-1, y_pos, z_pos])
    rotate([0, 90, 0])
      intersection() {
        cylinder(d=6.5, h=wall_t);
        translate([-4, -3.25, -0.5]) cube([8, 5.8, wall_t+1]);
      }
}

module bottom_case() {
  difference() {
    union() {
      // Outer shell
      difference() {
        cube([L, W, H_BOT]);
        translate([WALL, WALL, FLOOR]) cube([L - 2*WALL, W - 2*WALL, H_BOT]);
      }
      // 4x PCB M3 Standoffs
      for (p = PCB_HOLES) {
        translate([p[0], p[1], FLOOR - 0.1])
          cylinder(d=6.8, h=STANDOFF_H + 0.1);
      }
      // 4x Corner M3 Heat-Set Insert Bosses
      for (c = CORNER_INSERTS) {
        translate([c[0] - 4.4, c[1] - 4.4, FLOOR - 0.1])
          cube([8.8, 8.8, H_BOT - FLOOR + 0.1]);
      }
      // Internal IR Optical Light Baffle (between IR-RX X=24 & IR-TX X=40)
      translate([31.2, W - 13.0, FLOOR - 0.1])
        cube([1.8, 13.0 - WALL + 0.1, 28.5]);
    }

    // PCB M3 Standoff pilot bores
    for (p = PCB_HOLES) {
      translate([p[0], p[1], FLOOR + 0.5])
        cylinder(d=2.9, h=STANDOFF_H + 1);
    }
    // 4x M3 Heat-Set Insert bores (Ø 4.6mm x 6.5mm deep)
    for (c = CORNER_INSERTS) {
      translate([c[0], c[1], H_BOT - 6.5])
        cylinder(d=4.6, h=7.5);
    }

    // Left Wall: 2x SMA Bulkhead D-Holes (CC1101 + LoRa 868, 28mm spacing)
    sma_d_hole_x(32.0, 20.0);
    sma_d_hole_x(60.0, 20.0);

    // Right Wall: SMA #3 (nRF24) + MicroSD Slot
    translate([L - WALL, 0, 0]) sma_d_hole_x(36.0, 20.0);
    translate([L - WALL - 1, 62.0, 14.0]) cube([WALL + 2, 14.5, 3.8]);

    // South Wall: Direct ESP32-C6 (dual USB-C) & Pi Pico USB slots
    translate([ESP_USB_X - 12.0, -1, USB_Z - 5.5]) cube([24.0, WALL + 2, 11.0]);
    translate([PICO_USB_X - 8.0, -1, USB_Z - 5.5]) cube([16.0, WALL + 2, 11.0]);

    // North Wall: IR-RX (7.6mm), IR-TX (5.3mm), Status LED (3.2mm), 2x PBS-110 Panel Buttons (7.2mm)
    for (h = [[24.0, 7.6], [40.0, 5.3], [54.0, 3.2], [78.0, 7.2], [96.0, 7.2]]) {
      translate([h[0], W - WALL - 1, 22.0])
        rotate([-90, 0, 0]) cylinder(d=h[1], h=WALL + 2);
    }
  }
}

module top_lid_print_orientation() {
  // Printed upside-down (outer top face on Z=0 PEI sheet, zero supports!)
  difference() {
    union() {
      cube([L, W, H_LID]);
      // Inner centering rim (clears corner bosses)
      translate([14.0, WALL + 0.3, H_LID - 0.1]) cube([L - 28.0, 1.8, 2.3]);
      translate([14.0, W - WALL - 2.1, H_LID - 0.1]) cube([L - 28.0, 1.8, 2.3]);
      translate([WALL + 0.3, 14.0, H_LID - 0.1]) cube([1.8, W - 28.0, 2.3]);
      translate([L - WALL - 2.1, 14.0, H_LID - 0.1]) cube([1.8, W - 28.0, 2.3]);
    }

    // 4x M3 Screw Through-Holes + Counterbores
    for (c = CORNER_INSERTS) {
      translate([L - c[0], c[1], -0.5]) cylinder(d=3.4, h=H_LID + 2);
      translate([L - c[0], c[1], -0.1]) cylinder(d=6.2, h=1.4);
    }

    // Flipper-Style Pin-Header Slots (mirrored X for upside-down print)
    translate([L - EXT2_X - 15.8, EXT_Y - 1.6, -0.5]) cube([31.6, 3.2, H_LID + 2]);
    translate([L - EXT1_X - 13.25, EXT_Y - 1.6, -0.5]) cube([26.5, 3.2, H_LID + 2]);

    // 4x Ventilation Slots over 3.3V Buck Regulator
    for (vy = [12.0, 16.0, 20.0, 24.0]) {
      translate([L - 68.0, vy - 1.0, -0.5]) cube([16.0, 2.0, H_LID + 2]);
    }

    // Inner RF-Transparent Pockets (1.2mm ceiling left for PN532 NFC & RDM6300 125 kHz coil)
    translate([L - 60.0, 28.0, 1.2]) cube([46.0, 43.0, H_LID]);
    translate([L - 112.0, 28.0, 1.2]) cube([44.0, 46.0, H_LID]);

    // Subtle 0.4mm embossed top labels (readable when flipped right-side up!)
    if (ENABLE_EMBOSSED_TEXT) {
      translate([L - EXT2_X, EXT_Y + 4.8, -0.05])
        mirror([1, 0, 0]) linear_extrude(0.45)
          text("EXT2 BUS", size=3.2, halign="center", valign="center", font="Liberation Mono:style=Bold");
      translate([L - EXT1_X, EXT_Y + 4.8, -0.05])
        mirror([1, 0, 0]) linear_extrude(0.45)
          text("EXT1 LOGIC", size=3.2, halign="center", valign="center", font="Liberation Mono:style=Bold");
      translate([L - 37.0, 49.5, -0.05])
        mirror([1, 0, 0]) linear_extrude(0.45)
          text("NFC 13.56", size=4.0, halign="center", valign="center", font="Liberation Mono:style=Bold");
      translate([L - 90.0, 51.0, -0.05])
        mirror([1, 0, 0]) linear_extrude(0.45)
          text("RFID 125K", size=4.0, halign="center", valign="center", font="Liberation Mono:style=Bold");
    }
  }
}

if (PART == "bottom") {
  bottom_case();
} else if (PART == "lid") {
  top_lid_print_orientation();
} else {
  color("#112233") bottom_case();
  color("#1d3557", 0.75)
    translate([L, 0, H_BOT + H_LID + 6])
      rotate([0, 180, 0])
        top_lid_print_orientation();
}
