package core_test

import (
	"testing"

	"doubleagent/backend/core"
)

func TestComputeCVSSv31_F18_F30(t *testing.T) {
	cases := []struct {
		name     string
		in       core.CvssV31Input
		want     float64
		severity string
		vector   string
	}{
		{
			name:     "Unauth Network RCE",
			in:       core.CvssV31Input{AV: "N", AC: "L", PR: "N", UI: "N", S: "U", C: "H", I: "H", A: "H"},
			want:     9.8,
			severity: "critical",
			vector:   "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
		},
		{
			name:     "Local PrivEsc Unchanged",
			in:       core.CvssV31Input{AV: "L", AC: "L", PR: "L", UI: "N", S: "U", C: "H", I: "H", A: "H"},
			want:     7.8,
			severity: "high",
			vector:   "CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H",
		},
		{
			name:     "Local PrivEsc Scope Changed",
			in:       core.CvssV31Input{AV: "L", AC: "L", PR: "L", UI: "N", S: "C", C: "H", I: "H", A: "H"},
			want:     8.8,
			severity: "high",
			vector:   "CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:H",
		},
		{
			name:     "Zero Impact",
			in:       core.CvssV31Input{AV: "N", AC: "L", PR: "N", UI: "N", S: "U", C: "N", I: "N", A: "N"},
			want:     0.0,
			severity: "info",
			vector:   "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N",
		},
	}
	for _, tc := range cases {
		got := core.ComputeCVSSv31(tc.in)
		if got.Score != tc.want || got.Severity != tc.severity || got.Vector != tc.vector {
			t.Errorf("%s: got %+v, want score=%.1f sev=%s vec=%s", tc.name, got, tc.want, tc.severity, tc.vector)
		}
	}
}

func TestComputeCVSSv40_OfficialVectors_F18_F30(t *testing.T) {
	cases := []struct {
		name     string
		in       core.CvssV40Input
		want     float64
		severity string
		vector   string
	}{
		{
			name:     "Unauth RCE no lateral impact",
			in:       core.CvssV40Input{AV: "N", AC: "L", AT: "N", PR: "N", UI: "N", VC: "H", VI: "H", VA: "H", SC: "N", SI: "N", SA: "N"},
			want:     9.3,
			severity: "critical",
			vector:   "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N",
		},
		{
			name:     "Unauth RCE with subsequent system impact",
			in:       core.CvssV40Input{AV: "N", AC: "L", AT: "N", PR: "N", UI: "N", VC: "H", VI: "H", VA: "H", SC: "H", SI: "H", SA: "H"},
			want:     10.0,
			severity: "critical",
			vector:   "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:H/SI:H/SA:H",
		},
		{
			name:     "Local PrivEsc",
			in:       core.CvssV40Input{AV: "L", AC: "L", AT: "N", PR: "L", UI: "N", VC: "H", VI: "H", VA: "H", SC: "N", SI: "N", SA: "N"},
			want:     8.5,
			severity: "high",
			vector:   "CVSS:4.0/AV:L/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N",
		},
		{
			name:     "Stored XSS passive user trigger",
			in:       core.CvssV40Input{AV: "N", AC: "L", AT: "N", PR: "L", UI: "P", VC: "L", VI: "L", VA: "N", SC: "L", SI: "L", SA: "N"},
			want:     5.1,
			severity: "medium",
			vector:   "CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:P/VC:L/VI:L/VA:N/SC:L/SI:L/SA:N",
		},
		{
			name:     "SQLi authenticated data read",
			in:       core.CvssV40Input{AV: "N", AC: "L", AT: "N", PR: "L", UI: "N", VC: "H", VI: "N", VA: "N", SC: "N", SI: "N", SA: "N"},
			want:     7.1,
			severity: "high",
			vector:   "CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N",
		},
		{
			name:     "All none impact",
			in:       core.CvssV40Input{AV: "N", AC: "L", AT: "N", PR: "N", UI: "N", VC: "N", VI: "N", VA: "N", SC: "N", SI: "N", SA: "N"},
			want:     0.0,
			severity: "info",
			vector:   "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:N/VA:N/SC:N/SI:N/SA:N",
		},
	}
	for _, tc := range cases {
		got := core.ComputeCVSSv40(tc.in)
		if got.Score != tc.want || got.Severity != tc.severity || got.Vector != tc.vector {
			t.Errorf("%s: got %+v, want score=%.1f sev=%s vec=%s", tc.name, got, tc.want, tc.severity, tc.vector)
		}
	}
}
