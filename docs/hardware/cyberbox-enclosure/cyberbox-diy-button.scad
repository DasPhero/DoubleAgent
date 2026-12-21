// ============================================================================
// DoubleAgent Cyberbox - DIY panel button (replaces PBS-110)
// ----------------------------------------------------------------------------
// A self-made momentary panel button from a standard 6x6 mm THT tactile switch.
// Fits the EXISTING 7.2 mm east-wall holes of cyberbox-bottom.stl - no change
// to the enclosure needed. Two wires solder to the switch and go to J11:
//     Button A (ESP)  -> J11 pin 1 (ESP_BTN)  + pin 2 (GND)
//     Button B (Pico) -> J11 pin 3 (PICO_BTN) + pin 4 (GND)
//
// Two printed parts per button:
//   HOUSING - self-locates the switch behind the wall hole; press-fit + glue
//             into the 7.2 mm hole FROM INSIDE the box (flange stops it).
//   CAP     - captive plunger, pokes out the hole; switch spring returns it.
//
// PRINT: PLA/PETG, 0.12-0.16 mm layers, $fn high. No supports.
// IMPORTANT: the 6 mm tactile has only ~0.25 mm travel. Test-print ONE pair,
// check the click, and tune PLUNGER_STAND below until it clicks cleanly with
// the cap flush-ish and NOT permanently pressed.
// ============================================================================

PART = "both";        // "housing" | "cap" | "both" (both = side by side to print)
$fn  = 72;

// ---- fixed interfaces (match enclosure + a standard 6 mm tactile) -----------
WALL      = 2.6;      // box wall thickness (cyberbox WALL)
HOLE_D    = 7.2;      // existing east-wall hole
TACT      = 6.0;      // tactile body footprint (6 x 6 mm)
TACT_H    = 3.5;      // tactile body height (without plunger)
PLUNGER_STAND = 0.8;  // <-- TUNE ME: how far the switch's own plunger stands
                      //     proud of its body at rest (0.6-1.2 typical).

// ---- derived / design knobs -------------------------------------------------
TUBE_D    = HOLE_D - 0.2;      // front tube, glued into the wall hole (7.0)
BORE      = 4.8;              // front aperture the cap stem slides through
FLANGE_D  = 11.0;            // inner stop flange (can't pull through the hole)
FLANGE_T  = 1.6;
POCKET    = TACT + 0.4;       // switch pocket (slight clearance)
POCKET_WALL = 1.4;
CAP_DISC_D = 9.5;            // outer press face
CAP_DISC_T = 1.6;
CAP_STEM_D = BORE - 0.4;     // 4.4, slides in BORE
CAP_RFLANGE_D = 6.4;        // rear retention flange (> BORE, captive)
CAP_RFLANGE_T = 1.2;
TRAVEL_GAP = 1.0;            // free space behind cap flange for the press stroke

// Z along the push axis, 0 = outer wall face, +Z = into the box.
chamber_z0 = WALL;                              // bore ends, flange chamber starts
chamber_z1 = WALL + CAP_RFLANGE_T + TRAVEL_GAP; // cap flange sits here, can move in
switch_z0  = chamber_z1;                        // switch plunger meets cap here
switch_z1  = switch_z0 + PLUNGER_STAND + TACT_H;

module housing() {
    difference() {
        union() {
            cylinder(d = TUBE_D, h = WALL);                       // in the wall hole
            translate([0,0,WALL]) cylinder(d = FLANGE_D, h = FLANGE_T); // inner stop
            // switch pocket box behind the flange
            translate([-POCKET/2 - POCKET_WALL, -POCKET/2 - POCKET_WALL, WALL])
                cube([POCKET + 2*POCKET_WALL, POCKET + 2*POCKET_WALL, switch_z1 - WALL]);
        }
        cylinder(d = BORE, h = WALL + 0.01);                      // front aperture
        translate([0,0,chamber_z0 - 0.01])                        // cap-flange chamber
            cylinder(d = CAP_RFLANGE_D + 0.6, h = chamber_z1 - chamber_z0 + 0.01);
        translate([-POCKET/2, -POCKET/2, switch_z0])              // switch pocket
            cube([POCKET, POCKET, switch_z1 - switch_z0 + 0.1]);
        // wire exit slots at the back (two sides)
        for (s = [-1, 1])
            translate([s*(POCKET/2), 0, switch_z1 - 1.6])
                rotate([0,0,45]) cube([2.4, 2.4, 2.0], center = true);
    }
}

module cap() {
    cylinder(d = CAP_DISC_D, h = CAP_DISC_T);                     // outer press face
    translate([0,0,CAP_DISC_T])
        cylinder(d = CAP_STEM_D, h = WALL - CAP_DISC_T + 0.2);    // stem through bore
    translate([0,0,WALL + 0.1])                                  // rear retention flange
        cylinder(d = CAP_RFLANGE_D, h = CAP_RFLANGE_T);
}

// --- layout ---
if (PART == "housing") housing();
else if (PART == "cap") cap();
else {
    translate([-9, 0, 0]) housing();
    translate([ 9, 0, 0]) cap();     // printed cap stands on its disc
}

// ============================================================================
// ASSEMBLY
//  1. Solder 2 wires to the tactile switch (one per leg pair).
//  2. Drop the CAP into the HOUSING from the BACK: stem out the front bore,
//     rear flange lands in the chamber (now captive - can't fall out front).
//  3. Push the tactile switch into the back pocket, plunger facing the cap;
//     route the wires out the back slots. Dab of hot glue to hold the switch.
//  4. Press-fit + glue the HOUSING into the 7.2 mm east-wall hole from INSIDE.
//  5. Wire to J11 (A: pins 1+2, B: pins 3+4).
//  TUNE: if it never clicks -> lower PLUNGER_STAND; if always pressed -> raise.
// ============================================================================
