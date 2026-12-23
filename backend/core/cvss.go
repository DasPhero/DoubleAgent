package core

// CVSS v4.0 MacroVector lookup table, max composed vectors, and max severity distances
// ported from the official FIRST.org reference implementation:
// https://github.com/FIRSTdotorg/cvss-v4-calculator
// Copyright FIRST, Red Hat, and contributors
// SPDX-License-Identifier: BSD-2-Clause

import (
	"fmt"
	"math"
	"strings"
)

// CvssScoreResult holds a computed CVSS v3.1 or v4.0 base/threat score, vector string, and severity label.
type CvssScoreResult struct {
	Version  string  `json:"version"` // "3.1" | "4.0"
	Score    float64 `json:"score"`
	Vector   string  `json:"vector"`
	Severity string  `json:"severity"` // "critical" | "high" | "medium" | "low" | "info"
}

// CvssV31Input holds the 8 CVSS v3.1 Base metrics.
type CvssV31Input struct {
	AV string `json:"av"` // N, A, L, P
	AC string `json:"ac"` // L, H
	PR string `json:"pr"` // N, L, H
	UI string `json:"ui"` // N, R
	S  string `json:"s"`  // U, C
	C  string `json:"c"`  // H, L, N
	I  string `json:"i"`  // H, L, N
	A  string `json:"a"`  // H, L, N
}

// CvssV40Input holds the 11 CVSS v4.0 Base metrics plus optional Exploit Maturity (E).
type CvssV40Input struct {
	AV string `json:"av"`          // N, A, L, P
	AC string `json:"ac"`          // L, H
	AT string `json:"at"`          // N, P
	PR string `json:"pr"`          // N, L, H
	UI string `json:"ui"`          // N, P, A
	VC string `json:"vc"`          // H, L, N
	VI string `json:"vi"`          // H, L, N
	VA string `json:"va"`          // H, L, N
	SC string `json:"sc"`          // H, L, N
	SI string `json:"si"`          // H, L, N (or S for MSI/MSA)
	SA string `json:"sa"`          // H, L, N (or S for MSI/MSA)
	E  string `json:"e,omitempty"` // X (Not Defined), A, P, U
}

func severityFromCvssScore(score float64) string {
	switch {
	case score >= 9.0:
		return "critical"
	case score >= 7.0:
		return "high"
	case score >= 4.0:
		return "medium"
	case score > 0.0:
		return "low"
	default:
		return "info"
	}
}

func normMetric(val string, allowed string, fallback string) string {
	u := strings.ToUpper(strings.TrimSpace(val))
	if len(u) == 1 && strings.Contains(allowed, u) {
		return u
	}
	return fallback
}

// ComputeCVSSv31 computes the official FIRST.org CVSS v3.1 Base score and vector.
func ComputeCVSSv31(in CvssV31Input) CvssScoreResult {
	av := normMetric(in.AV, "NALP", "N")
	ac := normMetric(in.AC, "LH", "L")
	pr := normMetric(in.PR, "NLH", "N")
	ui := normMetric(in.UI, "NR", "N")
	s := normMetric(in.S, "UC", "U")
	c := normMetric(in.C, "HLN", "H")
	i := normMetric(in.I, "HLN", "H")
	a := normMetric(in.A, "HLN", "H")

	avW := map[string]float64{"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.20}[av]
	acW := map[string]float64{"L": 0.77, "H": 0.44}[ac]
	prU := map[string]float64{"N": 0.85, "L": 0.62, "H": 0.27}[pr]
	prC := map[string]float64{"N": 0.85, "L": 0.68, "H": 0.50}[pr]
	uiW := map[string]float64{"N": 0.85, "R": 0.62}[ui]
	impW := map[string]float64{"H": 0.56, "L": 0.22, "N": 0.0}

	prW := prU
	if s == "C" {
		prW = prC
	}
	exploitability := 8.22 * avW * acW * prW * uiW
	iss := 1.0 - (1.0-impW[c])*(1.0-impW[i])*(1.0-impW[a])

	var impact float64
	if s == "U" {
		impact = 6.42 * iss
	} else {
		impact = 7.52*(iss-0.029) - 3.25*math.Pow(iss-0.02, 15)
	}

	var raw float64
	if impact <= 0 {
		raw = 0
	} else if s == "U" {
		raw = math.Min(impact+exploitability, 10.0)
	} else {
		raw = math.Min(1.08*(impact+exploitability), 10.0)
	}

	score := cvss31RoundUp(raw)
	vector := fmt.Sprintf("CVSS:3.1/AV:%s/AC:%s/PR:%s/UI:%s/S:%s/C:%s/I:%s/A:%s", av, ac, pr, ui, s, c, i, a)
	return CvssScoreResult{
		Version:  "3.1",
		Score:    score,
		Vector:   vector,
		Severity: severityFromCvssScore(score),
	}
}

func cvss31RoundUp(input float64) float64 {
	intInput := math.Round(input * 100000)
	if math.Mod(intInput, 10000) == 0 {
		return intInput / 100000.0
	}
	return (math.Floor(intInput/10000.0) + 1) / 10.0
}

var cvss40Lookup = map[string]float64{
	"000000": 10, "000001": 9.9, "000010": 9.8, "000011": 9.5, "000020": 9.5, "000021": 9.2,
	"000100": 10, "000101": 9.6, "000110": 9.3, "000111": 8.7, "000120": 9.1, "000121": 8.1,
	"000200": 9.3, "000201": 9, "000210": 8.9, "000211": 8, "000220": 8.1, "000221": 6.8,
	"001000": 9.8, "001001": 9.5, "001010": 9.5, "001011": 9.2, "001020": 9, "001021": 8.4,
	"001100": 9.3, "001101": 9.2, "001110": 8.9, "001111": 8.1, "001120": 8.1, "001121": 6.5,
	"001200": 8.8, "001201": 8, "001210": 7.8, "001211": 7, "001220": 6.9, "001221": 4.8,
	"002001": 9.2, "002011": 8.2, "002021": 7.2, "002101": 7.9, "002111": 6.9, "002121": 5,
	"002201": 6.9, "002211": 5.5, "002221": 2.7,
	"010000": 9.9, "010001": 9.7, "010010": 9.5, "010011": 9.2, "010020": 9.2, "010021": 8.5,
	"010100": 9.5, "010101": 9.1, "010110": 9, "010111": 8.3, "010120": 8.4, "010121": 7.1,
	"010200": 9.2, "010201": 8.1, "010210": 8.2, "010211": 7.1, "010220": 7.2, "010221": 5.3,
	"011000": 9.5, "011001": 9.3, "011010": 9.2, "011011": 8.5, "011020": 8.5, "011021": 7.3,
	"011100": 9.2, "011101": 8.2, "011110": 8, "011111": 7.2, "011120": 7, "011121": 5.9,
	"011200": 8.4, "011201": 7, "011210": 7.1, "011211": 5.2, "011220": 5, "011221": 3,
	"012001": 8.6, "012011": 7.5, "012021": 5.2, "012101": 7.1, "012111": 5.2, "012121": 2.9,
	"012201": 6.3, "012211": 2.9, "012221": 1.7,
	"100000": 9.8, "100001": 9.5, "100010": 9.4, "100011": 8.7, "100020": 9.1, "100021": 8.1,
	"100100": 9.4, "100101": 8.9, "100110": 8.6, "100111": 7.4, "100120": 7.7, "100121": 6.4,
	"100200": 8.7, "100201": 7.5, "100210": 7.4, "100211": 6.3, "100220": 6.3, "100221": 4.9,
	"101000": 9.4, "101001": 8.9, "101010": 8.8, "101011": 7.7, "101020": 7.6, "101021": 6.7,
	"101100": 8.6, "101101": 7.6, "101110": 7.4, "101111": 5.8, "101120": 5.9, "101121": 5,
	"101200": 7.2, "101201": 5.7, "101210": 5.7, "101211": 5.2, "101220": 5.2, "101221": 2.5,
	"102001": 8.3, "102011": 7, "102021": 5.4, "102101": 6.5, "102111": 5.8, "102121": 2.6,
	"102201": 5.3, "102211": 2.1, "102221": 1.3,
	"110000": 9.5, "110001": 9, "110010": 8.8, "110011": 7.6, "110020": 7.6, "110021": 7,
	"110100": 9, "110101": 7.7, "110110": 7.5, "110111": 6.2, "110120": 6.1, "110121": 5.3,
	"110200": 7.7, "110201": 6.6, "110210": 6.8, "110211": 5.9, "110220": 5.2, "110221": 3,
	"111000": 8.9, "111001": 7.8, "111010": 7.6, "111011": 6.7, "111020": 6.2, "111021": 5.8,
	"111100": 7.4, "111101": 5.9, "111110": 5.7, "111111": 5.7, "111120": 4.7, "111121": 2.3,
	"111200": 6.1, "111201": 5.2, "111210": 5.7, "111211": 2.9, "111220": 2.4, "111221": 1.6,
	"112001": 7.1, "112011": 5.9, "112021": 3, "112101": 5.8, "112111": 2.6, "112121": 1.5,
	"112201": 2.3, "112211": 1.3, "112221": 0.6,
	"200000": 9.3, "200001": 8.7, "200010": 8.6, "200011": 7.2, "200020": 7.5, "200021": 5.8,
	"200100": 8.6, "200101": 7.4, "200110": 7.4, "200111": 6.1, "200120": 5.6, "200121": 3.4,
	"200200": 7, "200201": 5.4, "200210": 5.2, "200211": 4, "200220": 4, "200221": 2.2,
	"201000": 8.5, "201001": 7.5, "201010": 7.4, "201011": 5.5, "201020": 6.2, "201021": 5.1,
	"201100": 7.2, "201101": 5.7, "201110": 5.5, "201111": 4.1, "201120": 4.6, "201121": 1.9,
	"201200": 5.3, "201201": 3.6, "201210": 3.4, "201211": 1.9, "201220": 1.9, "201221": 0.8,
	"202001": 6.4, "202011": 5.1, "202021": 2, "202101": 4.7, "202111": 2.1, "202121": 1.1,
	"202201": 2.4, "202211": 0.9, "202221": 0.4,
	"210000": 8.8, "210001": 7.5, "210010": 7.3, "210011": 5.3, "210020": 6, "210021": 5,
	"210100": 7.3, "210101": 5.5, "210110": 5.9, "210111": 4, "210120": 4.1, "210121": 2,
	"210200": 5.4, "210201": 4.3, "210210": 4.5, "210211": 2.2, "210220": 2, "210221": 1.1,
	"211000": 7.5, "211001": 5.5, "211010": 5.8, "211011": 4.5, "211020": 4, "211021": 2.1,
	"211100": 6.1, "211101": 5.1, "211110": 4.8, "211111": 1.8, "211120": 2, "211121": 0.9,
	"211200": 4.6, "211201": 1.8, "211210": 1.7, "211211": 0.7, "211220": 0.8, "211221": 0.2,
	"212001": 5.3, "212011": 2.4, "212021": 1.4, "212101": 2.4, "212111": 1.2, "212121": 0.5,
	"212201": 1, "212211": 0.3, "212221": 0.1,
}

var (
	cvss40MaxEQ1 = [][]string{
		{"AV:N/PR:N/UI:N/"},
		{"AV:A/PR:N/UI:N/", "AV:N/PR:L/UI:N/", "AV:N/PR:N/UI:P/"},
		{"AV:P/PR:N/UI:N/", "AV:A/PR:L/UI:P/"},
	}
	cvss40MaxEQ2 = [][]string{
		{"AC:L/AT:N/"},
		{"AC:H/AT:N/", "AC:L/AT:P/"},
	}
	cvss40MaxEQ3EQ6 = map[string][]string{
		"00": {"VC:H/VI:H/VA:H/CR:H/IR:H/AR:H/"},
		"01": {"VC:H/VI:H/VA:L/CR:M/IR:M/AR:H/", "VC:H/VI:H/VA:H/CR:M/IR:M/AR:M/"},
		"10": {"VC:L/VI:H/VA:H/CR:H/IR:H/AR:H/", "VC:H/VI:L/VA:H/CR:H/IR:H/AR:H/"},
		"11": {
			"VC:L/VI:H/VA:L/CR:H/IR:M/AR:H/",
			"VC:L/VI:H/VA:H/CR:H/IR:M/AR:M/",
			"VC:H/VI:L/VA:H/CR:M/IR:H/AR:M/",
			"VC:H/VI:L/VA:L/CR:M/IR:H/AR:H/",
			"VC:L/VI:L/VA:H/CR:H/IR:H/AR:M/",
		},
		"21": {"VC:L/VI:L/VA:L/CR:H/IR:H/AR:H/"},
	}
	cvss40MaxEQ4 = [][]string{
		{"SC:H/SI:S/SA:S/"},
		{"SC:H/SI:H/SA:H/"},
		{"SC:L/SI:L/SA:L/"},
	}
	cvss40MaxEQ5 = [][]string{
		{"E:A/"},
		{"E:P/"},
		{"E:U/"},
	}
	cvss40MaxSeverityEQ1    = [3]int{1, 4, 5}
	cvss40MaxSeverityEQ2    = [2]int{1, 2}
	cvss40MaxSeverityEQ3EQ6 = map[string]int{"00": 7, "01": 6, "10": 8, "11": 8, "21": 10}
	cvss40MaxSeverityEQ4    = [3]int{6, 5, 4}
)

func cvss40ExtractMetric(metric, vec string) string {
	idx := strings.Index(vec, metric+":")
	if idx < 0 {
		return ""
	}
	rest := vec[idx+len(metric)+1:]
	if slash := strings.IndexByte(rest, '/'); slash >= 0 {
		return rest[:slash]
	}
	return rest
}

// ComputeCVSSv40 computes the official FIRST.org CVSS v4.0 Base/Threat score and vector.
func ComputeCVSSv40(in CvssV40Input) CvssScoreResult {
	av := normMetric(in.AV, "NALP", "N")
	ac := normMetric(in.AC, "LH", "L")
	at := normMetric(in.AT, "NP", "N")
	pr := normMetric(in.PR, "NLH", "N")
	ui := normMetric(in.UI, "NPA", "N")
	vc := normMetric(in.VC, "HLN", "H")
	vi := normMetric(in.VI, "HLN", "H")
	va := normMetric(in.VA, "HLN", "H")
	sc := normMetric(in.SC, "HLN", "N")
	si := normMetric(in.SI, "HLNS", "N")
	sa := normMetric(in.SA, "HLNS", "N")
	eRaw := normMetric(in.E, "XAPU", "X")

	vector := fmt.Sprintf(
		"CVSS:4.0/AV:%s/AC:%s/AT:%s/PR:%s/UI:%s/VC:%s/VI:%s/VA:%s/SC:%s/SI:%s/SA:%s",
		av, ac, at, pr, ui, vc, vi, va, sc, si, sa,
	)
	if eRaw != "X" {
		vector += "/E:" + eRaw
	}

	// Effective metrics (E:X defaults to E:A; CR/IR/AR default to H for Base-only vectors).
	e := eRaw
	if e == "X" {
		e = "A"
	}
	cr, ir, ar := "H", "H", "H"

	// No impact on either vulnerable or subsequent system always scores 0.0.
	if vc == "N" && vi == "N" && va == "N" && sc == "N" && si == "N" && sa == "N" {
		return CvssScoreResult{Version: "4.0", Score: 0.0, Vector: vector, Severity: "info"}
	}

	eq1 := 2
	if av == "N" && pr == "N" && ui == "N" {
		eq1 = 0
	} else if (av == "N" || pr == "N" || ui == "N") && av != "P" {
		eq1 = 1
	}

	eq2 := 1
	if ac == "L" && at == "N" {
		eq2 = 0
	}

	eq3 := 2
	if vc == "H" && vi == "H" {
		eq3 = 0
	} else if vc == "H" || vi == "H" || va == "H" {
		eq3 = 1
	}

	eq4 := 2
	if si == "S" || sa == "S" {
		eq4 = 0
	} else if sc == "H" || si == "H" || sa == "H" {
		eq4 = 1
	}

	eq5 := 0
	if e == "P" {
		eq5 = 1
	} else if e == "U" {
		eq5 = 2
	}

	eq6 := 1
	if (cr == "H" && vc == "H") || (ir == "H" && vi == "H") || (ar == "H" && va == "H") {
		eq6 = 0
	}

	macro := fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3, eq4, eq5, eq6)
	baseValue, ok := cvss40Lookup[macro]
	if !ok {
		return CvssScoreResult{Version: "4.0", Score: 0.0, Vector: vector, Severity: "info"}
	}

	// Next-lower macro scores.
	nextEQ1, hasEQ1 := cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1+1, eq2, eq3, eq4, eq5, eq6)]
	nextEQ2, hasEQ2 := cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2+1, eq3, eq4, eq5, eq6)]
	nextEQ4, hasEQ4 := cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3, eq4+1, eq5, eq6)]
	_, hasEQ5 := cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3, eq4, eq5+1, eq6)]

	var nextEQ36 float64
	var hasEQ36 bool
	switch {
	case eq3 == 1 && eq6 == 1:
		nextEQ36, hasEQ36 = cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3+1, eq4, eq5, eq6)]
	case eq3 == 0 && eq6 == 1:
		nextEQ36, hasEQ36 = cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3+1, eq4, eq5, eq6)]
	case eq3 == 1 && eq6 == 0:
		nextEQ36, hasEQ36 = cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3, eq4, eq5, eq6+1)]
	case eq3 == 0 && eq6 == 0:
		left, okL := cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3, eq4, eq5, eq6+1)]
		right, okR := cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3+1, eq4, eq5, eq6)]
		if okL && okR {
			hasEQ36 = true
			if left > right {
				nextEQ36 = left
			} else {
				nextEQ36 = right
			}
		} else if okL {
			nextEQ36, hasEQ36 = left, true
		} else if okR {
			nextEQ36, hasEQ36 = right, true
		}
	default:
		nextEQ36, hasEQ36 = cvss40Lookup[fmt.Sprintf("%d%d%d%d%d%d", eq1, eq2, eq3+1, eq4, eq5, eq6+1)]
	}

	// Integer severity levels (units of 0.1) eliminate IEEE-754 negative-epsilon comparisons.
	avLvl := map[string]int{"N": 0, "A": 1, "L": 2, "P": 3}
	prLvl := map[string]int{"N": 0, "L": 1, "H": 2}
	uiLvl := map[string]int{"N": 0, "P": 1, "A": 2}
	acLvl := map[string]int{"L": 0, "H": 1}
	atLvl := map[string]int{"N": 0, "P": 1}
	vLvl := map[string]int{"H": 0, "L": 1, "N": 2}
	scLvl := map[string]int{"H": 1, "L": 2, "N": 3}
	sLvl := map[string]int{"S": 0, "H": 1, "L": 2, "N": 3}
	rLvl := map[string]int{"H": 0, "M": 1, "L": 2}

	eq36Key := fmt.Sprintf("%d%d", eq3, eq6)
	var distEQ1, distEQ2, distEQ36, distEQ4 int
	foundMax := false

	for _, m1 := range cvss40MaxEQ1[eq1] {
		if foundMax {
			break
		}
		for _, m2 := range cvss40MaxEQ2[eq2] {
			if foundMax {
				break
			}
			for _, m36 := range cvss40MaxEQ3EQ6[eq36Key] {
				if foundMax {
					break
				}
				for _, m4 := range cvss40MaxEQ4[eq4] {
					if foundMax {
						break
					}
					for _, m5 := range cvss40MaxEQ5[eq5] {
						maxVec := m1 + m2 + m36 + m4 + m5
						dAV := avLvl[av] - avLvl[cvss40ExtractMetric("AV", maxVec)]
						dPR := prLvl[pr] - prLvl[cvss40ExtractMetric("PR", maxVec)]
						dUI := uiLvl[ui] - uiLvl[cvss40ExtractMetric("UI", maxVec)]
						dAC := acLvl[ac] - acLvl[cvss40ExtractMetric("AC", maxVec)]
						dAT := atLvl[at] - atLvl[cvss40ExtractMetric("AT", maxVec)]
						dVC := vLvl[vc] - vLvl[cvss40ExtractMetric("VC", maxVec)]
						dVI := vLvl[vi] - vLvl[cvss40ExtractMetric("VI", maxVec)]
						dVA := vLvl[va] - vLvl[cvss40ExtractMetric("VA", maxVec)]
						dSC := scLvl[sc] - scLvl[cvss40ExtractMetric("SC", maxVec)]
						dSI := sLvl[si] - sLvl[cvss40ExtractMetric("SI", maxVec)]
						dSA := sLvl[sa] - sLvl[cvss40ExtractMetric("SA", maxVec)]
						dCR := rLvl[cr] - rLvl[cvss40ExtractMetric("CR", maxVec)]
						dIR := rLvl[ir] - rLvl[cvss40ExtractMetric("IR", maxVec)]
						dAR := rLvl[ar] - rLvl[cvss40ExtractMetric("AR", maxVec)]
						if dAV < 0 || dPR < 0 || dUI < 0 || dAC < 0 || dAT < 0 ||
							dVC < 0 || dVI < 0 || dVA < 0 || dSC < 0 || dSI < 0 || dSA < 0 ||
							dCR < 0 || dIR < 0 || dAR < 0 {
							continue
						}
						distEQ1 = dAV + dPR + dUI
						distEQ2 = dAC + dAT
						distEQ36 = dVC + dVI + dVA + dCR + dIR + dAR
						distEQ4 = dSC + dSI + dSA
						foundMax = true
						break
					}
				}
			}
		}
	}

	nLower := 0
	sumNorm := 0.0

	if hasEQ1 {
		nLower++
		sumNorm += (baseValue - nextEQ1) * (float64(distEQ1) / float64(cvss40MaxSeverityEQ1[eq1]))
	}
	if hasEQ2 {
		nLower++
		sumNorm += (baseValue - nextEQ2) * (float64(distEQ2) / float64(cvss40MaxSeverityEQ2[eq2]))
	}
	if hasEQ36 {
		nLower++
		sumNorm += (baseValue - nextEQ36) * (float64(distEQ36) / float64(cvss40MaxSeverityEQ3EQ6[eq36Key]))
	}
	if hasEQ4 {
		nLower++
		sumNorm += (baseValue - nextEQ4) * (float64(distEQ4) / float64(cvss40MaxSeverityEQ4[eq4]))
	}
	if hasEQ5 {
		nLower++
		// eq5 distance is always 0.
	}

	meanDist := 0.0
	if nLower > 0 {
		meanDist = sumNorm / float64(nLower)
	}
	finalScore := baseValue - meanDist
	if finalScore < 0 {
		finalScore = 0.0
	}
	if finalScore > 10 {
		finalScore = 10.0
	}
	finalScore = math.Round(finalScore*10) / 10
	return CvssScoreResult{
		Version:  "4.0",
		Score:    finalScore,
		Vector:   vector,
		Severity: severityFromCvssScore(finalScore),
	}
}
