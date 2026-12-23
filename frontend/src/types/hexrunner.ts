export interface HexExecChunk {
  payloadExpr: string;
  delayMs?: number;
}

export interface HexRunRequest {
  executionId: string;
  targetType: 'local' | 'ssh';
  sessionId?: string;
  executable: string;
  args?: string[];
  workingDir?: string;
  chunks: HexExecChunk[];
  timeoutSec?: number;
}

export interface HexRunResult {
  executionId: string;
  targetType: string;
  inputByteCount: number;
  inputHexPreview: string;
  exitCode: number;
  durationMs: number;
  stdoutHexDump: string;
  stdoutASCII: string;
  stdoutBase64: string;
  stdoutBytes: number;
  stderrHexDump: string;
  stderrASCII: string;
  stderrBytes: number;
  truncated: boolean;
  error?: string;
}

export interface HexParsePreview {
  byteCount: number;
  hexCompact: string;
  hexDump: string;
  base64: string;
  error?: string;
}

export interface BadCharArrayResult {
  startByte: number;
  endByte: number;
  excludedHex: string[];
  byteCount: number;
  dslExpr: string;
  hexSpaced: string;
  rawHex: string;
  excludedLabel: string;
}

export interface BadCharMismatch {
  index: number;
  expected: string;
  observed: string;
  kind: 'modified' | 'truncated' | 'dropped';
}

export interface BadCharCompareResult {
  expectedCount: number;
  observedCount: number;
  matchedCount: number;
  clean: boolean;
  startOffset: number;
  mismatches: BadCharMismatch[];
  suspectedHex: string[];
  summary: string;
}
