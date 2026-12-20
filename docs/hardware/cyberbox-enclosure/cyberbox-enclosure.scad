// ============================================================================
// DoubleAgent Cyberbox Enclosure v1.1 (F-50) - parametric OpenSCAD model
// Matches docs/hardware/cyberbox-pcb/cyberbox-carrier.kicad_pcb (Rev 1.1).
// Print: Bambu Lab A1 mini (180 x 180 mm), PETG / PLA+, no supports.
// ============================================================================
// PART = "bottom" | "lid" | "assembly"   ->  F6, then File > Export > STL
PART = "assembly";
LABELS = true;          // engraved labels (needs the "Liberation Mono" font)
$fn = 48;

// ---- carrier PCB (KiCad coordinates: x right, y DOWN, origin top-left) --------
PCB_W = 100.0;  PCB_D = 80.0;  PCB_T = 1.6;
PCB_HOLES = [[3.5, 3.5], [96.5, 3.5], [3.5, 76.5], [96.5, 76.5]];   // M3
EXT2 = [10.16, 38.10];     // x of pin 12 .. pin 1, right-angle socket, north edge
EXT1 = [67.31, 90.17];     // x of pin 10 .. pin 1
ESP_USB_X  = 20.955;       // DevKitC-1 centre (two USB-C ports, south edge)
PICO_USB_X = 78.74;        // Pico micro-USB centre (south edge)

// ---- shell --------------------------------------------------------------------
WALL = 2.6;  FLOOR = 2.6;
BAY  = 18.0;                         // side bays for radio modules (west / east)
STANDOFF_H = 5.0;                    // room for THT leads under the PCB
CLEAR_S = 0.3;                       // PCB south edge -> south wall
CLEAR_N = 0.1;                       // socket faces (0.4 mm proud of the PCB) -> north wall
H_BOT = 36.0;                        // floor .. lid seat
H_LID = 3.0;

PCB_X0 = WALL + BAY;                 // enclosure X of PCB x = 0
PCB_Y0 = WALL + CLEAR_S;             // enclosure Y of the PCB south edge (KiCad y = 80)
L = PCB_X0 + PCB_W + BAY + WALL;     // outer length (X)
W = PCB_Y0 + PCB_D + 0.4 + CLEAR_N + WALL;   // outer depth (Y)
PCB_Z = FLOOR + STANDOFF_H;          // PCB bottom
PCB_TOP = PCB_Z + PCB_T;
IR_Z = 30.0;                         // IR parts sit above the Dupont plugs on J2/J3

function ex(x) = PCB_X0 + x;                 // KiCad x -> enclosure X
function ey(y) = PCB_Y0 + (PCB_D - y);       // KiCad y -> enclosure Y

CORNERS = [[7, 7], [L - 7, 7], [7, W - 7], [L - 7, W - 7]];
INSERT_D = 4.0;          // hole for M3 x 5.7 heat-set inserts (insert OD is 4.6 mm!)
INSERT_DEPTH = 6.5;
SCREW_CLR = 3.4;         // M3 clearance in the lid

echo(str("Cyberbox outer size: ", L, " x ", W, " x ", H_BOT + H_LID, " mm"));

module sma_d_hole(depth) {               // SMA bulkhead (1/4"-36): D-hole 6.5 / 5.8 flat
    intersection() {
        cylinder(d = 6.5, h = depth);
        translate([-3.25, -2.9, -0.1]) cube([6.5, 5.8, depth + 0.2]);
    }
}

module wall_hole_x(x_face, y, z, d) {    // round hole through a west/east wall
    translate([x_face - 1, y, z]) rotate([0, 90, 0]) cylinder(d = d, h = WALL + 2);
}
module wall_sma_x(x_face, y, z) {
    translate([x_face - 1, y, z]) rotate([0, 90, 0]) sma_d_hole(WALL + 2);
}

module engrave_y(txt, x, z, size, face_y, rot = 0) {   // text on the north (outer) face
    translate([x, face_y + 0.01, z]) rotate([90, rot, 180])
        linear_extrude(0.5) text(txt, size = size, halign = "center", valign = "center",
                                 font = "Liberation Mono:style=Bold");
}

module bottom_case() {
    difference() {
        union() {
            difference() {
                cube([L, W, H_BOT]);
                translate([WALL, WALL, FLOOR]) cube([L - 2 * WALL, W - 2 * WALL, H_BOT]);
            }
            for (h = PCB_HOLES)                                   // PCB standoffs
                translate([ex(h[0]), ey(h[1]), FLOOR - 0.1]) cylinder(d = 7.0, h = STANDOFF_H + 0.1);
            for (c = CORNERS)                                     // lid insert bosses
                translate([c[0] - 4.4, c[1] - 4.4, FLOOR - 0.1]) cube([8.8, 8.8, H_BOT - FLOOR + 0.1]);
            // IR light baffle between receiver and LED (north wall, inside)
            translate([ex(52.0) - 0.9, W - WALL - 8, IR_Z - 5]) cube([1.8, 8 + 0.1, 10]);
        }
        for (h = PCB_HOLES)                                       // M3 heat-set inserts in the standoffs
            translate([ex(h[0]), ey(h[1]), FLOOR + STANDOFF_H - INSERT_DEPTH + 0.01])
                cylinder(d = INSERT_D, h = INSERT_DEPTH + 0.1);
        for (c = CORNERS)
            translate([c[0], c[1], H_BOT - INSERT_DEPTH]) cylinder(d = INSERT_D, h = INSERT_DEPTH + 1);

        // ---- south wall: USB (both connectors sit at the PCB edge) -------------
        usb_c_z = PCB_TOP + 8.5 + 1.6 + 1.6;      // socket + DevKit PCB + half receptacle
        translate([ex(ESP_USB_X) - 13.5, -1, usb_c_z - 5.5]) cube([27.0, WALL + 2, 11.0]);
        usb_m_z = PCB_TOP + 8.5 + 1.0 + 1.4;
        translate([ex(PICO_USB_X) - 7.0, -1, usb_m_z - 5.0]) cube([14.0, WALL + 2, 10.0]);

        // ---- north wall: Flipper-style EXT sockets (Dupont housings slide in) ---
        for (e = [EXT2, EXT1])
            translate([ex(e[0]) - 1.27 - 0.4, W - WALL - 1, PCB_TOP - 0.3])
                cube([e[1] - e[0] + 2.54 + 0.8, WALL + 2, 3.5]);
        // IR receiver (TSOP4838 / VS1838B) and 5 mm IR LED, between the sockets
        for (h = [[45.0, 7.6], [59.0, 5.3]])
            translate([ex(h[0]), W - WALL - 1, IR_Z]) rotate([-90, 0, 0]) cylinder(d = h[1], h = WALL + 2);

        // ---- west wall: CC1101 433/868 MHz + LoRa 868 MHz SMA ---------------------
        wall_sma_x(0, W * 0.30, 22);
        wall_sma_x(0, W * 0.68, 22);
        // ---- east wall: nRF24 2.4 GHz SMA, microSD slot, 2 panel buttons ----------
        wall_sma_x(L - WALL, W * 0.68, 22);
        translate([L - WALL - 1, W * 0.18, PCB_TOP + 4]) cube([WALL + 2, 14.5, 3.8]);
        wall_hole_x(L - WALL, W * 0.40, 27, 7.2);                 // PBS-110: ESP_BTN
        wall_hole_x(L - WALL, W * 0.52, 27, 7.2);                 // PBS-110: PICO_BTN

        if (LABELS) {
            // pin 1 marker (pin 1 = EAST end of each socket = leftmost seen from outside)
            engrave_y("1", ex(EXT2[1]), PCB_TOP + 5.6, 2.2, W - 0.5);
            engrave_y("1", ex(EXT1[1]), PCB_TOP + 5.6, 2.2, W - 0.5);
            engrave_y("EXT2 BUS", ex((EXT2[0] + EXT2[1]) / 2), PCB_TOP + 10.5, 3.0, W - 0.5);
            engrave_y("EXT1 LOGIC", ex((EXT1[0] + EXT1[1]) / 2), PCB_TOP + 10.5, 3.0, W - 0.5);
            engrave_y("IR", ex(52.0), IR_Z - 6.5, 2.5, W - 0.5);
        }
    }
}

// Lid, modelled upside-down (outer face on Z = 0) so it prints without supports.
NFC_POCKET  = [57.0, 35.0, 44.0, 41.0];  // KiCad x, y(north edge), w, d: PN532 V3 over the Pico half
RFID_POCKET = [-2.0, 38.0, 48.0, 38.0];  // 125 kHz coil over the ESP half, clear of its antenna
module lid_print() {
    // mirror(X): when flipped the lid's X runs the other way
    function lx(x) = L - x;
    difference() {
        union() {
            cube([L, W, H_LID]);
            for (r = [[14, WALL + 0.3, L - 28, 1.8], [14, W - WALL - 2.1, L - 28, 1.8]])
                translate([r[0], r[1], H_LID - 0.1]) cube([r[2], r[3], 2.3]);
            for (r = [[WALL + 0.3, 14, 1.8, W - 28], [L - WALL - 2.1, 14, 1.8, W - 28]])
                translate([r[0], r[1], H_LID - 0.1]) cube([r[2], r[3], 2.3]);
        }
        for (c = CORNERS) {
            translate([lx(c[0]), c[1], -0.5]) cylinder(d = SCREW_CLR, h = H_LID + 2);
            translate([lx(c[0]), c[1], -0.1]) cylinder(d = 6.2, h = 1.6);     // head recess
        }
        // RF-transparent pockets, 1.2 mm ceiling: PN532 (13.56 MHz) and RDM6300 coil (125 kHz)
        for (p = [NFC_POCKET, RFID_POCKET])
            translate([lx(ex(p[0]) + p[2]), ey(p[1] + p[3]), 1.2]) cube([p[2], p[3], H_LID]);
        // vents above the LM1117 (U3 at KiCad x 45.7..50.8, y 76), between both pockets
        for (i = [0 : 3])
            translate([lx(ex(56.5)), ey(78) + 1 + i * 4, -0.5]) cube([10, 2.0, H_LID + 2]);
        if (LABELS) {
            translate([lx(ex(NFC_POCKET[0] + NFC_POCKET[2] / 2)), ey(NFC_POCKET[1] + NFC_POCKET[3] / 2), -0.05])
                mirror([1, 0, 0]) linear_extrude(0.45)
                    text("NFC 13.56", size = 4, halign = "center", valign = "center", font = "Liberation Mono:style=Bold");
            translate([lx(ex(RFID_POCKET[0] + RFID_POCKET[2] / 2)), ey(RFID_POCKET[1] + RFID_POCKET[3] / 2), -0.05])
                mirror([1, 0, 0]) linear_extrude(0.45)
                    text("RFID 125K", size = 4, halign = "center", valign = "center", font = "Liberation Mono:style=Bold");
        }
    }
}

module pcb_ghost() {     // assembly preview only
    color("darkgreen") translate([PCB_X0, PCB_Y0, PCB_Z]) cube([PCB_W, PCB_D, PCB_T]);
}

if (PART == "bottom") {
    bottom_case();
} else if (PART == "lid") {
    lid_print();
} else {
    color("#1b263b") bottom_case();
    pcb_ghost();
    color("#415a77", 0.6) translate([L, 0, H_BOT + H_LID + 8]) rotate([0, 180, 0]) lid_print();
}
