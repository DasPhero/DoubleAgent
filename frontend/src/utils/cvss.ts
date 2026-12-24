// CVSS v4.0 MacroVector lookup table, max composed vectors, and max severity distances
// ported from the official FIRST.org reference implementation:
// https://github.com/FIRSTdotorg/cvss-v4-calculator
// Copyright FIRST, Red Hat, and contributors
// SPDX-License-Identifier: BSD-2-Clause

import type { CvssScoreResult, CvssV31Input, CvssV40Input, EvidenceSeverity } from '../types/pentest';

export const COMMON_MITRE_TECHNIQUES = [
  'T1059.001 - Command and Scripting Interpreter: PowerShell',
  'T1059.004 - Command and Scripting Interpreter: Unix Shell',
  'T1003.001 - OS Credential Dumping: LSASS Memory',
  'T1003.002 - OS Credential Dumping: Security Account Manager (SAM)',
  'T1003.006 - OS Credential Dumping: DCSync',
  'T1078.001 - Valid Accounts: Default Accounts',
  'T1078.002 - Valid Accounts: Domain Accounts',
  'T1078.003 - Valid Accounts: Local Accounts',
  'T1021.002 - Remote Services: SMB/Windows Admin Shares',
  'T1021.004 - Remote Services: SSH',
  'T1021.006 - Remote Services: Windows Remote Management (WinRM)',
  'T1558.003 - Steal or Forge Kerberos Tickets: Kerberoasting',
  'T1558.004 - Steal or Forge Kerberos Tickets: AS-REP Roasting',
  'T1557.001 - Adversary-in-the-Middle: LLMNR/NBT-NS Poisoning',
  'T1550.002 - Use Alternate Authentication Material: Pass the Hash',
  'T1574.009 - Hijack Execution Flow: Path Interception by Unquoted Path',
  'T1548.003 - Abuse Elevation Control Mechanism: Sudo and Sudo Caching',
  'T1190 - Exploit Public-Facing Application',
  'T1552.001 - Unsecured Credentials: Credentials In Files',
  'T1552.005 - Unsecured Credentials: Cloud Instance Metadata API',
  'T1046 - Network Service Discovery',
  'T1110.003 - Brute Force: Password Spraying',
  'T1068 - Exploitation for Privilege Escalation',
  'T1649 - Steal or Forge Authentication Certificates',
];

export const COMMON_CWE_PRESETS = [
  'CWE-22 - Path Traversal',
  'CWE-78 - OS Command Injection',
  'CWE-79 - Cross-Site Scripting (XSS)',
  'CWE-89 - SQL Injection',
  'CWE-94 - Code Injection',
  'CWE-200 - Exposure of Sensitive Information',
  'CWE-287 - Improper Authentication',
  'CWE-306 - Missing Authentication for Critical Function',
  'CWE-319 - Cleartext Transmission of Sensitive Information',
  'CWE-345 - Insufficient Verification of Data Authenticity',
  'CWE-347 - Improper Verification of Cryptographic Signature',
  'CWE-352 - Cross-Site Request Forgery (CSRF)',
  'CWE-428 - Unquoted Search Path or Element',
  'CWE-502 - Deserialization of Untrusted Data',
  'CWE-521 - Weak Password Requirements',
  'CWE-522 - Insufficiently Protected Credentials',
  'CWE-611 - Improper Restriction of XML External Entity (XXE)',
  'CWE-639 - Authorization Bypass Through User-Controlled Key (IDOR/BOLA)',
  'CWE-732 - Incorrect Permission Assignment for Critical Resource',
  'CWE-798 - Use of Hard-coded Credentials',
  'CWE-918 - Server-Side Request Forgery (SSRF)',
  'CWE-1321 - Prototype Pollution',
];

function severityFromScore(score: number): EvidenceSeverity {
  if (score >= 9.0) return 'critical';
  if (score >= 7.0) return 'high';
  if (score >= 4.0) return 'medium';
  if (score > 0.0) return 'low';
  return 'info';
}

export function computeCvssV31(m: CvssV31Input): { score: number; vector: string; severity: EvidenceSeverity; version: '3.1' } {
  const avWeights = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 };
  const acWeights = { L: 0.77, H: 0.44 };
  const prWeightsU = { N: 0.85, L: 0.62, H: 0.27 };
  const prWeightsC = { N: 0.85, L: 0.68, H: 0.5 };
  const uiWeights = { N: 0.85, R: 0.62 };
  const impactWeights = { H: 0.56, L: 0.22, N: 0.0 };

  const prWeight = m.s === 'U' ? prWeightsU[m.pr] : prWeightsC[m.pr];
  const exploitability = 8.22 * avWeights[m.av] * acWeights[m.ac] * prWeight * uiWeights[m.ui];

  const iss = 1.0 - (1.0 - impactWeights[m.c]) * (1.0 - impactWeights[m.i]) * (1.0 - impactWeights[m.a]);
  const impact =
    m.s === 'U'
      ? 6.42 * iss
      : 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15);

  let rawScore = 0;
  if (impact <= 0) {
    rawScore = 0;
  } else if (m.s === 'U') {
    rawScore = Math.min(impact + exploitability, 10);
  } else {
    rawScore = Math.min(1.08 * (impact + exploitability), 10);
  }

  const intInput = Math.round(rawScore * 100000);
  const score = intInput % 10000 === 0 ? intInput / 100000 : (Math.floor(intInput / 10000) + 1) / 10;
  const vector = `CVSS:3.1/AV:${m.av}/AC:${m.ac}/PR:${m.pr}/UI:${m.ui}/S:${m.s}/C:${m.c}/I:${m.i}/A:${m.a}`;
  return { version: '3.1', score, vector, severity: severityFromScore(score) };
}

const CVSS40_LOOKUP: Record<string, number> = {
  '000000': 10, '000001': 9.9, '000010': 9.8, '000011': 9.5, '000020': 9.5, '000021': 9.2,
  '000100': 10, '000101': 9.6, '000110': 9.3, '000111': 8.7, '000120': 9.1, '000121': 8.1,
  '000200': 9.3, '000201': 9, '000210': 8.9, '000211': 8, '000220': 8.1, '000221': 6.8,
  '001000': 9.8, '001001': 9.5, '001010': 9.5, '001011': 9.2, '001020': 9, '001021': 8.4,
  '001100': 9.3, '001101': 9.2, '001110': 8.9, '001111': 8.1, '001120': 8.1, '001121': 6.5,
  '001200': 8.8, '001201': 8, '001210': 7.8, '001211': 7, '001220': 6.9, '001221': 4.8,
  '002001': 9.2, '002011': 8.2, '002021': 7.2, '002101': 7.9, '002111': 6.9, '002121': 5,
  '002201': 6.9, '002211': 5.5, '002221': 2.7,
  '010000': 9.9, '010001': 9.7, '010010': 9.5, '010011': 9.2, '010020': 9.2, '010021': 8.5,
  '010100': 9.5, '010101': 9.1, '010110': 9, '010111': 8.3, '010120': 8.4, '010121': 7.1,
  '010200': 9.2, '010201': 8.1, '010210': 8.2, '010211': 7.1, '010220': 7.2, '010221': 5.3,
  '011000': 9.5, '011001': 9.3, '011010': 9.2, '011011': 8.5, '011020': 8.5, '011021': 7.3,
  '011100': 9.2, '011101': 8.2, '011110': 8, '011111': 7.2, '011120': 7, '011121': 5.9,
  '011200': 8.4, '011201': 7, '011210': 7.1, '011211': 5.2, '011220': 5, '011221': 3,
  '012001': 8.6, '012011': 7.5, '012021': 5.2, '012101': 7.1, '012111': 5.2, '012121': 2.9,
  '012201': 6.3, '012211': 2.9, '012221': 1.7,
  '100000': 9.8, '100001': 9.5, '100010': 9.4, '100011': 8.7, '100020': 9.1, '100021': 8.1,
  '100100': 9.4, '100101': 8.9, '100110': 8.6, '100111': 7.4, '100120': 7.7, '100121': 6.4,
  '100200': 8.7, '100201': 7.5, '100210': 7.4, '100211': 6.3, '100220': 6.3, '100221': 4.9,
  '101000': 9.4, '101001': 8.9, '101010': 8.8, '101011': 7.7, '101020': 7.6, '101021': 6.7,
  '101100': 8.6, '101101': 7.6, '101110': 7.4, '101111': 5.8, '101120': 5.9, '101121': 5,
  '101200': 7.2, '101201': 5.7, '101210': 5.7, '101211': 5.2, '101220': 5.2, '101221': 2.5,
  '102001': 8.3, '102011': 7, '102021': 5.4, '102101': 6.5, '102111': 5.8, '102121': 2.6,
  '102201': 5.3, '102211': 2.1, '102221': 1.3,
  '110000': 9.5, '110001': 9, '110010': 8.8, '110011': 7.6, '110020': 7.6, '110021': 7,
  '110100': 9, '110101': 7.7, '110110': 7.5, '110111': 6.2, '110120': 6.1, '110121': 5.3,
  '110200': 7.7, '110201': 6.6, '110210': 6.8, '110211': 5.9, '110220': 5.2, '110221': 3,
  '111000': 8.9, '111001': 7.8, '111010': 7.6, '111011': 6.7, '111020': 6.2, '111021': 5.8,
  '111100': 7.4, '111101': 5.9, '111110': 5.7, '111111': 5.7, '111120': 4.7, '111121': 2.3,
  '111200': 6.1, '111201': 5.2, '111210': 5.7, '111211': 2.9, '111220': 2.4, '111221': 1.6,
  '112001': 7.1, '112011': 5.9, '112021': 3, '112101': 5.8, '112111': 2.6, '112121': 1.5,
  '112201': 2.3, '112211': 1.3, '112221': 0.6,
  '200000': 9.3, '200001': 8.7, '200010': 8.6, '200011': 7.2, '200020': 7.5, '200021': 5.8,
  '200100': 8.6, '200101': 7.4, '200110': 7.4, '200111': 6.1, '200120': 5.6, '200121': 3.4,
  '200200': 7, '200201': 5.4, '200210': 5.2, '200211': 4, '200220': 4, '200221': 2.2,
  '201000': 8.5, '201001': 7.5, '201010': 7.4, '201011': 5.5, '201020': 6.2, '201021': 5.1,
  '201100': 7.2, '201101': 5.7, '201110': 5.5, '201111': 4.1, '201120': 4.6, '201121': 1.9,
  '201200': 5.3, '201201': 3.6, '201210': 3.4, '201211': 1.9, '201220': 1.9, '201221': 0.8,
  '202001': 6.4, '202011': 5.1, '202021': 2, '202101': 4.7, '202111': 2.1, '202121': 1.1,
  '202201': 2.4, '202211': 0.9, '202221': 0.4,
  '210000': 8.8, '210001': 7.5, '210010': 7.3, '210011': 5.3, '210020': 6, '210021': 5,
  '210100': 7.3, '210101': 5.5, '210110': 5.9, '210111': 4, '210120': 4.1, '210121': 2,
  '210200': 5.4, '210201': 4.3, '210210': 4.5, '210211': 2.2, '210220': 2, '210221': 1.1,
  '211000': 7.5, '211001': 5.5, '211010': 5.8, '211011': 4.5, '211020': 4, '211021': 2.1,
  '211100': 6.1, '211101': 5.1, '211110': 4.8, '211111': 1.8, '211120': 2, '211121': 0.9,
  '211200': 4.6, '211201': 1.8, '211210': 1.7, '211211': 0.7, '211220': 0.8, '211221': 0.2,
  '212001': 5.3, '212011': 2.4, '212021': 1.4, '212101': 2.4, '212111': 1.2, '212121': 0.5,
  '212201': 1, '212211': 0.3, '212221': 0.1,
};

const MAX_EQ1 = [['AV:N/PR:N/UI:N/'], ['AV:A/PR:N/UI:N/', 'AV:N/PR:L/UI:N/', 'AV:N/PR:N/UI:P/'], ['AV:P/PR:N/UI:N/', 'AV:A/PR:L/UI:P/']];
const MAX_EQ2 = [['AC:L/AT:N/'], ['AC:H/AT:N/', 'AC:L/AT:P/']];
const MAX_EQ36: Record<string, string[]> = {
  '00': ['VC:H/VI:H/VA:H/CR:H/IR:H/AR:H/'],
  '01': ['VC:H/VI:H/VA:L/CR:M/IR:M/AR:H/', 'VC:H/VI:H/VA:H/CR:M/IR:M/AR:M/'],
  '10': ['VC:L/VI:H/VA:H/CR:H/IR:H/AR:H/', 'VC:H/VI:L/VA:H/CR:H/IR:H/AR:H/'],
  '11': [
    'VC:L/VI:H/VA:L/CR:H/IR:M/AR:H/',
    'VC:L/VI:H/VA:H/CR:H/IR:M/AR:M/',
    'VC:H/VI:L/VA:H/CR:M/IR:H/AR:M/',
    'VC:H/VI:L/VA:L/CR:M/IR:H/AR:H/',
    'VC:L/VI:L/VA:H/CR:H/IR:H/AR:M/',
  ],
  '21': ['VC:L/VI:L/VA:L/CR:H/IR:H/AR:H/'],
};
const MAX_EQ4 = [['SC:H/SI:S/SA:S/'], ['SC:H/SI:H/SA:H/'], ['SC:L/SI:L/SA:L/']];
const MAX_EQ5 = [['E:A/'], ['E:P/'], ['E:U/']];
const MAX_SEV_EQ1 = [1, 4, 5];
const MAX_SEV_EQ2 = [1, 2];
const MAX_SEV_EQ36: Record<string, number> = { '00': 7, '01': 6, '10': 8, '11': 8, '21': 10 };
const MAX_SEV_EQ4 = [6, 5, 4];

function extractMetric(metric: string, vec: string): string {
  const idx = vec.indexOf(`${metric}:`);
  if (idx < 0) return '';
  const rest = vec.slice(idx + metric.length + 1);
  const slash = rest.indexOf('/');
  return slash >= 0 ? rest.slice(0, slash) : rest;
}

export function computeCvssV40(inMetrics: CvssV40Input): CvssScoreResult {
  const { av, ac, at, pr, ui, vc, vi, va, sc, si, sa } = inMetrics;
  const eRaw = inMetrics.e || 'X';
  const vector = `CVSS:4.0/AV:${av}/AC:${ac}/AT:${at}/PR:${pr}/UI:${ui}/VC:${vc}/VI:${vi}/VA:${va}/SC:${sc}/SI:${si}/SA:${sa}${eRaw !== 'X' ? `/E:${eRaw}` : ''}`;

  if (vc === 'N' && vi === 'N' && va === 'N' && sc === 'N' && si === 'N' && sa === 'N') {
    return { version: '4.0', score: 0.0, vector, severity: 'info' };
  }

  const e = eRaw === 'X' ? 'A' : eRaw;
  const cr = 'H';
  const ir = 'H';
  const ar = 'H';

  const eq1 = av === 'N' && pr === 'N' && ui === 'N' ? 0 : (av === 'N' || pr === 'N' || ui === 'N') && av !== 'P' ? 1 : 2;
  const eq2 = ac === 'L' && at === 'N' ? 0 : 1;
  const eq3 = vc === 'H' && vi === 'H' ? 0 : vc === 'H' || vi === 'H' || va === 'H' ? 1 : 2;
  const eq4 = si === 'S' || sa === 'S' ? 0 : sc === 'H' || si === 'H' || sa === 'H' ? 1 : 2;
  const eq5 = e === 'P' ? 1 : e === 'U' ? 2 : 0;
  const eq6 = (cr === 'H' && vc === 'H') || (ir === 'H' && vi === 'H') || (ar === 'H' && va === 'H') ? 0 : 1;

  const macro = `${eq1}${eq2}${eq3}${eq4}${eq5}${eq6}`;
  const baseValue = CVSS40_LOOKUP[macro];
  if (baseValue === undefined) {
    return { version: '4.0', score: 0.0, vector, severity: 'info' };
  }

  const nextEQ1 = CVSS40_LOOKUP[`${eq1 + 1}${eq2}${eq3}${eq4}${eq5}${eq6}`];
  const nextEQ2 = CVSS40_LOOKUP[`${eq1}${eq2 + 1}${eq3}${eq4}${eq5}${eq6}`];
  const nextEQ4 = CVSS40_LOOKUP[`${eq1}${eq2}${eq3}${eq4 + 1}${eq5}${eq6}`];
  const nextEQ5 = CVSS40_LOOKUP[`${eq1}${eq2}${eq3}${eq4}${eq5 + 1}${eq6}`];

  let nextEQ36: number | undefined;
  if (eq3 === 1 && eq6 === 1) {
    nextEQ36 = CVSS40_LOOKUP[`${eq1}${eq2}${eq3 + 1}${eq4}${eq5}${eq6}`];
  } else if (eq3 === 0 && eq6 === 1) {
    nextEQ36 = CVSS40_LOOKUP[`${eq1}${eq2}${eq3 + 1}${eq4}${eq5}${eq6}`];
  } else if (eq3 === 1 && eq6 === 0) {
    nextEQ36 = CVSS40_LOOKUP[`${eq1}${eq2}${eq3}${eq4}${eq5}${eq6 + 1}`];
  } else if (eq3 === 0 && eq6 === 0) {
    const left = CVSS40_LOOKUP[`${eq1}${eq2}${eq3}${eq4}${eq5}${eq6 + 1}`];
    const right = CVSS40_LOOKUP[`${eq1}${eq2}${eq3 + 1}${eq4}${eq5}${eq6}`];
    nextEQ36 = left !== undefined && right !== undefined ? Math.max(left, right) : left ?? right;
  } else {
    nextEQ36 = CVSS40_LOOKUP[`${eq1}${eq2}${eq3 + 1}${eq4}${eq5}${eq6 + 1}`];
  }

  const avLvl = { N: 0, A: 1, L: 2, P: 3 };
  const prLvl = { N: 0, L: 1, H: 2 };
  const uiLvl = { N: 0, P: 1, A: 2 };
  const acLvl = { L: 0, H: 1 };
  const atLvl = { N: 0, P: 1 };
  const vLvl = { H: 0, L: 1, N: 2 };
  const scLvl = { H: 1, L: 2, N: 3 };
  const sLvl = { S: 0, H: 1, L: 2, N: 3 };
  const rLvl = { H: 0, M: 1, L: 2 };

  const eq36Key = `${eq3}${eq6}`;
  let distEQ1 = 0;
  let distEQ2 = 0;
  let distEQ36 = 0;
  let distEQ4 = 0;
  let found = false;

  for (const m1 of MAX_EQ1[eq1]) {
    if (found) break;
    for (const m2 of MAX_EQ2[eq2]) {
      if (found) break;
      for (const m36 of MAX_EQ36[eq36Key]) {
        if (found) break;
        for (const m4 of MAX_EQ4[eq4]) {
          if (found) break;
          for (const m5 of MAX_EQ5[eq5]) {
            const mv = m1 + m2 + m36 + m4 + m5;
            const dAV = avLvl[av] - avLvl[extractMetric('AV', mv) as keyof typeof avLvl];
            const dPR = prLvl[pr] - prLvl[extractMetric('PR', mv) as keyof typeof prLvl];
            const dUI = uiLvl[ui] - uiLvl[extractMetric('UI', mv) as keyof typeof uiLvl];
            const dAC = acLvl[ac] - acLvl[extractMetric('AC', mv) as keyof typeof acLvl];
            const dAT = atLvl[at] - atLvl[extractMetric('AT', mv) as keyof typeof atLvl];
            const dVC = vLvl[vc] - vLvl[extractMetric('VC', mv) as keyof typeof vLvl];
            const dVI = vLvl[vi] - vLvl[extractMetric('VI', mv) as keyof typeof vLvl];
            const dVA = vLvl[va] - vLvl[extractMetric('VA', mv) as keyof typeof vLvl];
            const dSC = scLvl[sc] - scLvl[extractMetric('SC', mv) as keyof typeof scLvl];
            const dSI = sLvl[si] - sLvl[extractMetric('SI', mv) as keyof typeof sLvl];
            const dSA = sLvl[sa] - sLvl[extractMetric('SA', mv) as keyof typeof sLvl];
            const dCR = rLvl[cr] - rLvl[extractMetric('CR', mv) as keyof typeof rLvl];
            const dIR = rLvl[ir] - rLvl[extractMetric('IR', mv) as keyof typeof rLvl];
            const dAR = rLvl[ar] - rLvl[extractMetric('AR', mv) as keyof typeof rLvl];
            if ([dAV, dPR, dUI, dAC, dAT, dVC, dVI, dVA, dSC, dSI, dSA, dCR, dIR, dAR].some((d) => d < 0)) {
              continue;
            }
            distEQ1 = dAV + dPR + dUI;
            distEQ2 = dAC + dAT;
            distEQ36 = dVC + dVI + dVA + dCR + dIR + dAR;
            distEQ4 = dSC + dSI + dSA;
            found = true;
            break;
          }
        }
      }
    }
  }

  let nLower = 0;
  let sumNorm = 0;
  if (nextEQ1 !== undefined) {
    nLower += 1;
    sumNorm += (baseValue - nextEQ1) * (distEQ1 / MAX_SEV_EQ1[eq1]);
  }
  if (nextEQ2 !== undefined) {
    nLower += 1;
    sumNorm += (baseValue - nextEQ2) * (distEQ2 / MAX_SEV_EQ2[eq2]);
  }
  if (nextEQ36 !== undefined) {
    nLower += 1;
    sumNorm += (baseValue - nextEQ36) * (distEQ36 / MAX_SEV_EQ36[eq36Key]);
  }
  if (nextEQ4 !== undefined) {
    nLower += 1;
    sumNorm += (baseValue - nextEQ4) * (distEQ4 / MAX_SEV_EQ4[eq4]);
  }
  if (nextEQ5 !== undefined) {
    nLower += 1;
  }

  const meanDist = nLower > 0 ? sumNorm / nLower : 0;
  const finalScore = Math.round(Math.min(10, Math.max(0, baseValue - meanDist)) * 10) / 10;
  return { version: '4.0', score: finalScore, vector, severity: severityFromScore(finalScore) };
}

export interface PreparedVaultImage {
  base64: string;
  mimeType: string;
  width: number;
  height: number;
}

export interface SelectedVaultImage {
  base64: string;
  mimeType: string;
  width: number;
  height: number;
  fileName?: string;
}

const MAX_DIM = 2400;
const MAX_BLOB_BYTES = 16 * 1024 * 1024;

/**
 * Normalizes a raster image already validated and read by the Go backend via SelectImageFileForVault.
 * Skips FileReader/Image/canvas work for PNG, JPEG, and GIF; attempts WebP -> PNG conversion for OOXML .docx.
 */
export async function normalizeSelectedVaultImage(selected: SelectedVaultImage): Promise<PreparedVaultImage> {
  const mime = (selected.mimeType || '').toLowerCase();
  if (mime !== 'image/webp' || typeof Image === 'undefined' || typeof document === 'undefined') {
    return {
      base64: selected.base64,
      mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime || 'image/png',
      width: selected.width,
      height: selected.height,
    };
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode WebP image'));
      el.src = `data:${mime};base64,${selected.base64}`;
    });
    const scale =
      img.naturalWidth > MAX_DIM || img.naturalHeight > MAX_DIM
        ? Math.min(MAX_DIM / img.naturalWidth, MAX_DIM / img.naturalHeight)
        : 1;
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }
    ctx.drawImage(img, 0, 0, w, h);
    const outUrl = canvas.toDataURL('image/png', 0.92);
    const comma = outUrl.indexOf(',');
    return {
      base64: comma >= 0 ? outUrl.slice(comma + 1) : outUrl,
      mimeType: 'image/png',
      width: w,
      height: h,
    };
  } catch {
    return {
      base64: selected.base64,
      mimeType: mime,
      width: selected.width,
      height: selected.height,
    };
  }
}

/**
 * Reads a raster image File/Blob (PNG/JPEG/GIF/WebP), rejects SVG/non-images,
 * converts WebP -> PNG (so OOXML .docx embeds natively), and clamps ultra-large
 * screenshots to 2400px max dimension while preserving crisp terminal text.
 */
export async function prepareImageFileForVault(file: Blob): Promise<PreparedVaultImage> {
  if (file.size > MAX_BLOB_BYTES) {
    throw new Error('Image exceeds maximum allowed size of 16 MiB.');
  }
  const mime = (file.type || '').toLowerCase();
  if (mime.includes('svg')) {
    throw new Error('SVG images are not allowed; paste or upload PNG, JPEG, GIF, or WebP.');
  }
  if (mime && !['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp'].includes(mime)) {
    throw new Error(`Unsupported image format: ${mime}`);
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  // In headless test environments where Image decoding isn't supported, pass through safely.
  if (typeof Image === 'undefined') {
    const comma = dataUrl.indexOf(',');
    return {
      base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime || 'image/png',
      width: 0,
      height: 0,
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid or corrupted image file'));
    el.src = dataUrl;
  });

  const needsConvert = mime === 'image/webp';
  const needsResize = img.naturalWidth > MAX_DIM || img.naturalHeight > MAX_DIM;
  if (!needsConvert && !needsResize) {
    const comma = dataUrl.indexOf(',');
    return {
      base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime || 'image/png',
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  }

  const scale = needsResize ? Math.min(MAX_DIM / img.naturalWidth, MAX_DIM / img.naturalHeight) : 1;
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for image normalization');
  }
  ctx.drawImage(img, 0, 0, w, h);
  const outMime = needsConvert || mime === 'image/gif' ? 'image/png' : mime === 'image/jpg' ? 'image/jpeg' : mime || 'image/png';
  const outUrl = canvas.toDataURL(outMime, 0.92);
  const comma = outUrl.indexOf(',');
  return {
    base64: comma >= 0 ? outUrl.slice(comma + 1) : outUrl,
    mimeType: outMime,
    width: w,
    height: h,
  };
}
