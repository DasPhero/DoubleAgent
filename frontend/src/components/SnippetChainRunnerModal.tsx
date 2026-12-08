import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SnippetChain, SnippetVariable, SnippetContext } from '../types/snippet';
import { TargetRange } from '../types/pentest';
import { CyberIcon } from './CyberIcon';

export type SudoHandlingMode = 'ask' | 'cached' | 'skip_ctrl_c';

export interface SnippetChainRunnerModalProps {
  chain: SnippetChain;
  sessionId: string;
  hostLabel?: string;
  context: SnippetContext;
  availableTargets?: Array<{ id: string; label: string; address: string }>;
  availableRanges?: TargetRange[];
  onExecuteStep: (stepIndex: number, userValues: Record<string, string>) => Promise<void>;
  onHasCachedSudoPassword?: (sessionId: string) => Promise<boolean>;
  onAnswerSudoPrompt?: (sessionId: string, password: string, useCached: boolean) => Promise<void>;
  onSendTerminalRaw?: (sessionId: string, data: string) => Promise<void>;
  onSubscribeTerminalData?: (handler: (sessionId: string, data: string) => void) => () => void;
  sudoObserveWindowMs?: number;
  onClose: () => void;
}

type StepStatus = 'pending' | 'running' | 'awaiting_sudo' | 'completed' | 'skipped' | 'failed';

type SudoPromptResolution =
  | { action: 'submit'; password: string; remember: boolean }
  | { action: 'cancel_sudo' }
  | { action: 'abort_chain' };

interface ActiveSudoPrompt {
  stepIndex: number;
  promptLine: string;
  retryNotice?: string;
  resolve: (res: SudoPromptResolution) => void;
}

const TARGET_IP_VARS = new Set(['IP', 'HOST', 'TARGET_IP', 'RHOST']);
const TARGET_RANGE_VARS = new Set(['SUBNET', 'RANGE', 'CIDR', 'TARGET_RANGE']);
const DEFAULT_SUDO_OBSERVE_MS = 1200;

// Strips ANSI CSI/OSC escape sequences so sudo password prompts are reliably detected
// even when shells emit colorized prompts or cursor-control sequences.
// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

export function stripAnsi(input: string): string {
  return input.replace(ANSI_ESCAPE_RE, '');
}

// Returns true when a command invokes sudo in a way that may interactively prompt for a password.
export function commandMayNeedSudo(cmd: string): boolean {
  const trimmed = cmd.trim();
  if (!trimmed || !/\bsudo\b/.test(trimmed)) {
    return false;
  }
  // Ignore purely non-interactive sudo flags (-n, -V, --version, -h, --help, -k).
  if (/\bsudo\s+(?:-[a-zA-Z]*[nVhk]|--non-interactive|--version|--help|--reset-timestamp)\b/.test(trimmed)) {
    return false;
  }
  return true;
}

// Detects standard Linux sudo password prompts at the tail of terminal output.
export function detectSudoPromptLine(rawBuffer: string): string | null {
  const clean = stripAnsi(rawBuffer).slice(-320);
  const sudoMatch = clean.match(/(\[sudo\]\s+password\s+for\s+[^:\r\n]+:)\s*$/i);
  if (sudoMatch) {
    return sudoMatch[1].trim();
  }
  const genericMatch = clean.match(/(?:^|[\r\n])\s*(password(?:\s+for\s+[^:\r\n]+)?:)\s*$/i);
  if (genericMatch) {
    return genericMatch[1].trim();
  }
  return null;
}

export function detectSudoRetryNotice(rawBuffer: string): boolean {
  const clean = stripAnsi(rawBuffer);
  return /sorry,\s*try\s+again|incorrect\s+password|authentication\s+failure/i.test(clean);
}

interface WindowSudoBindings {
  go?: {
    main?: {
      App?: {
        HasSessionSudoPassword?: (sessionId: string) => Promise<boolean>;
        AnswerSessionSudoPrompt?: (sessionId: string, password: string, useCached: boolean) => Promise<void>;
        WriteTerminal?: (sessionId: string, data: string) => Promise<void>;
      };
    };
  };
  runtime?: {
    EventsOn?: (eventName: string, callback: (data: unknown) => void) => () => void;
  };
}

export const SnippetChainRunnerModal: React.FC<SnippetChainRunnerModalProps> = ({
  chain,
  sessionId,
  hostLabel,
  context,
  availableTargets = [],
  availableRanges = [],
  onExecuteStep,
  onHasCachedSudoPassword,
  onAnswerSudoPrompt,
  onSendTerminalRaw,
  onSubscribeTerminalData,
  sudoObserveWindowMs = DEFAULT_SUDO_OBSERVE_MS,
  onClose,
}) => {
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [stepStatuses, setStepStatuses] = useState<StepStatus[]>(() =>
    chain.steps.map(() => 'pending')
  );
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState('');
  const [completedAll, setCompletedAll] = useState(false);

  // Sudo elevation handling state (F-16)
  const chainHasSudoSteps = useMemo(
    () => chain.steps.some((st) => commandMayNeedSudo(st.command)),
    [chain]
  );
  const [hasCachedSudoPassword, setHasCachedSudoPassword] = useState(false);
  const [sudoMode, setSudoMode] = useState<SudoHandlingMode>('ask');
  const [preEnteredSudoPassword, setPreEnteredSudoPassword] = useState('');
  const [showPreEnteredPassword, setShowPreEnteredPassword] = useState(false);

  const [activeSudoPrompt, setActiveSudoPrompt] = useState<ActiveSudoPrompt | null>(null);
  const [inlineSudoPassword, setInlineSudoPassword] = useState('');
  const [showInlineSudoPassword, setShowInlineSudoPassword] = useState(false);
  const [rememberInlinePassword, setRememberInlinePassword] = useState(true);
  const inlinePasswordInputRef = useRef<HTMLInputElement | null>(null);

  // Rolling terminal output tail & live sudo prompt waiter refs
  const outputTailRef = useRef('');
  const sudoWaiterRef = useRef<((promptLine: string) => void) | null>(null);
  const hasTerminalSubRef = useRef(false);
  const abortedRef = useRef(false);
  const activePromptResolveRef = useRef<((res: SudoPromptResolution) => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    const checkCached = async () => {
      try {
        const win = window as unknown as WindowSudoBindings;
        const fn = onHasCachedSudoPassword ?? win.go?.main?.App?.HasSessionSudoPassword;
        if (!fn || !sessionId) return;
        const has = await fn(sessionId);
        if (!cancelled) {
          setHasCachedSudoPassword(Boolean(has));
          if (has) {
            setSudoMode('cached');
          }
        }
      } catch {
        // ignore lookup errors
      }
    };
    void checkCached();
    return () => {
      cancelled = true;
    };
  }, [sessionId, onHasCachedSudoPassword]);

  // Subscribe to live terminal:data stream for this session to catch sudo prompts cleanly.
  useEffect(() => {
    const handleChunk = (evtSid: string, chunk: string) => {
      if (evtSid !== sessionId || !chunk) return;
      outputTailRef.current = (outputTailRef.current + stripAnsi(chunk)).slice(-1500);
      if (sudoWaiterRef.current) {
        const detected = detectSudoPromptLine(outputTailRef.current);
        if (detected) {
          const resolve = sudoWaiterRef.current;
          sudoWaiterRef.current = null;
          resolve(detected);
        }
      }
    };

    if (onSubscribeTerminalData) {
      hasTerminalSubRef.current = true;
      const off = onSubscribeTerminalData(handleChunk);
      return () => {
        hasTerminalSubRef.current = false;
        off?.();
      };
    }

    const win = window as unknown as WindowSudoBindings;
    if (win.runtime?.EventsOn) {
      hasTerminalSubRef.current = true;
      const off = win.runtime.EventsOn('terminal:data', (raw: unknown) => {
        if (!raw || typeof raw !== 'object') return;
        const evt = raw as { sessionId?: string; sessionID?: string; data?: string };
        const sid = evt.sessionId || evt.sessionID || '';
        if (sid && evt.data) {
          handleChunk(sid, evt.data);
        }
      });
      return () => {
        hasTerminalSubRef.current = false;
        if (typeof off === 'function') off();
      };
    }

    hasTerminalSubRef.current = false;
    return undefined;
  }, [sessionId, onSubscribeTerminalData]);

  // Auto-focus inline sudo password field whenever sudo prompt opens.
  useEffect(() => {
    if (activeSudoPrompt) {
      window.setTimeout(() => {
        inlinePasswordInputRef.current?.focus();
      }, 20);
    }
  }, [activeSudoPrompt]);

  // Cancel any awaiting sudo prompt cleanly on unmount.
  useEffect(() => {
    return () => {
      abortedRef.current = true;
      if (activePromptResolveRef.current) {
        const resolve = activePromptResolveRef.current;
        activePromptResolveRef.current = null;
        resolve({ action: 'abort_chain' });
      }
    };
  }, []);

  const answerSudoPassword = async (password: string, useCached: boolean): Promise<void> => {
    if (onAnswerSudoPrompt) {
      await onAnswerSudoPrompt(sessionId, password, useCached);
      return;
    }
    const win = window as unknown as WindowSudoBindings;
    if (win.go?.main?.App?.AnswerSessionSudoPrompt) {
      await win.go.main.App.AnswerSessionSudoPrompt(sessionId, password, useCached);
      return;
    }
    if (password && win.go?.main?.App?.WriteTerminal) {
      await win.go.main.App.WriteTerminal(sessionId, `${password}\n`);
      return;
    }
    throw new Error('Unable to send sudo password to active session');
  };

  const sendTerminalRaw = async (data: string): Promise<void> => {
    if (onSendTerminalRaw) {
      await onSendTerminalRaw(sessionId, data);
      return;
    }
    const win = window as unknown as WindowSudoBindings;
    if (win.go?.main?.App?.WriteTerminal) {
      await win.go.main.App.WriteTerminal(sessionId, data);
    }
  };

  const waitForSudoPromptOrTimeout = (timeoutMs: number): Promise<string | null> => {
    const immediate = detectSudoPromptLine(outputTailRef.current);
    if (immediate) {
      return Promise.resolve(immediate);
    }
    if (timeoutMs <= 0) {
      return Promise.resolve(null);
    }
    return new Promise<string | null>((resolve) => {
      const timer = window.setTimeout(() => {
        sudoWaiterRef.current = null;
        resolve(detectSudoPromptLine(outputTailRef.current));
      }, timeoutMs);

      sudoWaiterRef.current = (promptLine: string) => {
        window.clearTimeout(timer);
        resolve(promptLine);
      };
    });
  };

  const requestInteractiveSudoPrompt = (
    stepIndex: number,
    promptLine: string,
    retryNotice?: string
  ): Promise<SudoPromptResolution> => {
    return new Promise<SudoPromptResolution>((resolve) => {
      activePromptResolveRef.current = resolve;
      setInlineSudoPassword('');
      setShowInlineSudoPassword(false);
      setActiveSudoPrompt({
        stepIndex,
        promptLine,
        retryNotice,
        resolve: (res) => {
          activePromptResolveRef.current = null;
          setActiveSudoPrompt(null);
          resolve(res);
        },
      });
    });
  };

  // Extract variables across all steps
  const chainVariables = useMemo(() => {
    const seen = new Set<string>();
    const vars: SnippetVariable[] = [];
    const regex = /\{\{([^{}]+)\}\}/g;

    for (const step of chain.steps) {
      const matches = step.command.matchAll(regex);
      for (const m of matches) {
        const raw = m[1].trim();
        // Skip secret references or passwords
        if (raw.toUpperCase().startsWith('SECRET:') || raw.toUpperCase() === 'PASSWORD') {
          continue;
        }
        let name = raw;
        let defVal = '';
        if (raw.includes('=')) {
          const parts = raw.split('=');
          name = parts[0].trim();
          defVal = parts[1].trim();
          if (defVal.includes(':')) {
            defVal = defVal.split(':')[0].trim();
          }
        } else if (raw.includes(':')) {
          name = raw.split(':')[0].trim();
        }
        const key = name.toUpperCase();
        if (!seen.has(key)) {
          seen.add(key);
          vars.push({ name, defaultValue: defVal });
        }
      }
    }
    return vars;
  }, [chain]);

  // Initial user values prefilled from context
  const [userValues, setUserValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const v of chainVariables) {
      const upper = v.name.toUpperCase();
      if (upper === 'TARGET_IP' || upper === 'RHOST') {
        initial[v.name] = context.targetIp || context.ip || context.address || '';
      } else if (upper === 'HOST' || upper === 'IP') {
        initial[v.name] = context.ip || context.targetIp || context.address || '';
      } else if (upper === 'TARGET_HOST' || upper === 'TARGET_HOSTNAME') {
        initial[v.name] = context.targetHost || context.hostname || context.hostLabel || context.targetIp || '';
      } else if (upper === 'TARGET_RANGE' || upper === 'RANGE' || upper === 'SUBNET' || upper === 'CIDR') {
        initial[v.name] = context.targetRange || v.defaultValue || '';
      } else if (upper === 'DOMAIN') {
        initial[v.name] = context.domain || v.defaultValue || '';
      } else if (upper === 'HOSTNAME') {
        initial[v.name] = context.hostname || context.hostLabel || context.address || '';
      } else if (upper === 'USER' || upper === 'USERNAME') {
        initial[v.name] = context.username || '';
      } else if (upper === 'PORT') {
        initial[v.name] = context.port ? String(context.port) : (v.defaultValue || '22');
      } else if (upper === 'CWD' || upper === 'DIR') {
        initial[v.name] = context.workingDir || '~';
      } else if (upper === 'LOCAL_IP' || upper === 'LHOST') {
        initial[v.name] = '127.0.0.1';
      } else if (v.defaultValue) {
        initial[v.name] = v.defaultValue;
      } else {
        initial[v.name] = '';
      }
    }
    return initial;
  });

  const currentStep = chain.steps[currentStepIndex];

  // Resolve current step command with preview interpolation
  const resolvedCommandPreview = useMemo(() => {
    if (!currentStep) return '';
    let cmd = currentStep.command;
    const regex = /\{\{([^{}]+)\}\}/g;

    cmd = cmd.replace(regex, (_, raw) => {
      const trimmed = raw.trim();
      let name = trimmed;
      let defVal = '';
      if (trimmed.includes('=')) {
        const parts = trimmed.split('=');
        name = parts[0].trim();
        defVal = parts[1].trim();
        if (defVal.includes(':')) {
          defVal = defVal.split(':')[0].trim();
        }
      } else if (trimmed.includes(':')) {
        name = trimmed.split(':')[0].trim();
      }

      // Check user values
      for (const [k, val] of Object.entries(userValues)) {
        if (k.toLowerCase() === name.toLowerCase() && val) {
          return val;
        }
      }

      // Check context
      const upper = name.toUpperCase();
      if (upper === 'TARGET_IP' || upper === 'RHOST') return context.targetIp || context.ip || context.address || `{{${name}}}`;
      if (upper === 'HOST' || upper === 'IP') return context.ip || context.targetIp || context.address || '{{HOST}}';
      if (upper === 'TARGET_HOST' || upper === 'TARGET_HOSTNAME') return context.targetHost || context.hostname || context.hostLabel || `{{${name}}}`;
      if (upper === 'TARGET_RANGE' || upper === 'RANGE' || upper === 'SUBNET' || upper === 'CIDR') return context.targetRange || defVal || `{{${name}}}`;
      if (upper === 'DOMAIN') return context.domain || defVal || '{{DOMAIN}}';
      if (upper === 'HOSTNAME') return context.hostname || context.hostLabel || '{{HOSTNAME}}';
      if (upper === 'USER' || upper === 'USERNAME') return context.username || '{{USER}}';
      if (upper === 'PORT') return context.port ? String(context.port) : defVal || '22';
      if (upper === 'CWD' || upper === 'DIR') return context.workingDir || '~';
      if (upper === 'LOCAL_IP' || upper === 'LHOST') return '127.0.0.1';

      if (defVal) return defVal;
      return `{{${name}}}`;
    });

    return cmd;
  }, [currentStep, userValues, context]);

  // Execute current step (and auto-continue subsequent steps if chain.autoRunWithoutPrompt is set or step.confirmBeforeRun is false)
  const handleExecuteCurrentStep = async () => {
    if (!currentStep) return;
    setExecuting(true);
    setError('');
    abortedRef.current = false;

    const updatedStatuses = [...stepStatuses];
    let idx = currentStepIndex;
    let rememberedSudoPassword = preEnteredSudoPassword;
    let cachedPasswordRejected = false;

    try {
      while (idx < chain.steps.length) {
        if (abortedRef.current) break;
        const step = chain.steps[idx];
        setCurrentStepIndex(idx);
        updatedStatuses[idx] = 'running';
        setStepStatuses([...updatedStatuses]);

        outputTailRef.current = '';
        await onExecuteStep(idx, userValues);

        const baseDelay = step.delayMs && step.delayMs > 0 ? step.delayMs : 0;
        const isSudoStep = commandMayNeedSudo(step.command);
        const observeMs =
          isSudoStep && hasTerminalSubRef.current
            ? Math.max(baseDelay, sudoObserveWindowMs)
            : baseDelay;

        let detectedPrompt = await waitForSudoPromptOrTimeout(observeMs);

        if (detectedPrompt) {
          updatedStatuses[idx] = 'awaiting_sudo';
          setStepStatuses([...updatedStatuses]);

          let triedAutoForThisStep = false;
          let retryNotice: string | undefined;
          let stepAborted = false;

          while (detectedPrompt && !abortedRef.current) {
            if (sudoMode === 'skip_ctrl_c') {
              await sendTerminalRaw('\x03');
              await new Promise((r) => setTimeout(r, 250));
              detectedPrompt = null;
              break;
            }

            // Try pre-entered / remembered password or Go-cached session/Vault password once automatically.
            if (!triedAutoForThisStep && (rememberedSudoPassword || (sudoMode === 'cached' && hasCachedSudoPassword && !cachedPasswordRejected))) {
              triedAutoForThisStep = true;
              const useCached = !rememberedSudoPassword && sudoMode === 'cached';
              outputTailRef.current = '';
              await answerSudoPassword(rememberedSudoPassword, useCached);

              const nextPrompt = await waitForSudoPromptOrTimeout(sudoObserveWindowMs);
              if (!nextPrompt) {
                detectedPrompt = null;
                break;
              }
              if (useCached) {
                cachedPasswordRejected = true;
              } else {
                rememberedSudoPassword = '';
              }
              retryNotice = detectSudoRetryNotice(outputTailRef.current)
                ? 'Sudo rejected the password (Sorry, try again). Enter the correct password or cancel sudo to continue.'
                : 'Sudo prompted again. Enter the password or cancel sudo to continue.';
              detectedPrompt = nextPrompt;
              continue;
            }

            // Pause and ask the operator inline inside the Chain Runner modal.
            const decision = await requestInteractiveSudoPrompt(idx, detectedPrompt, retryNotice);
            if (decision.action === 'abort_chain') {
              await sendTerminalRaw('\x03');
              updatedStatuses[idx] = 'failed';
              setStepStatuses([...updatedStatuses]);
              setError('Chain aborted while awaiting sudo password.');
              stepAborted = true;
              break;
            }
            if (decision.action === 'cancel_sudo') {
              await sendTerminalRaw('\x03');
              await new Promise((r) => setTimeout(r, 250));
              detectedPrompt = null;
              break;
            }

            if (decision.remember && decision.password) {
              rememberedSudoPassword = decision.password;
              setPreEnteredSudoPassword(decision.password);
            }
            outputTailRef.current = '';
            await answerSudoPassword(decision.password, false);

            const followUpPrompt = await waitForSudoPromptOrTimeout(sudoObserveWindowMs);
            if (!followUpPrompt) {
              detectedPrompt = null;
              break;
            }
            rememberedSudoPassword = '';
            retryNotice = detectSudoRetryNotice(outputTailRef.current)
              ? 'Sudo rejected the password (Sorry, try again). Try again or cancel sudo to continue.'
              : 'Sudo prompted again. Enter the password or cancel sudo to continue.';
            detectedPrompt = followUpPrompt;
          }

          if (stepAborted || abortedRef.current) {
            break;
          }
        }

        updatedStatuses[idx] = 'completed';
        setStepStatuses([...updatedStatuses]);

        if (idx + 1 < chain.steps.length) {
          const nextStep = chain.steps[idx + 1];
          const nextNeedsConfirm = !chain.autoRunWithoutPrompt && nextStep.confirmBeforeRun;
          idx += 1;
          setCurrentStepIndex(idx);
          if (nextNeedsConfirm) {
            break;
          }
        } else {
          setCompletedAll(true);
          break;
        }
      }
    } catch (err: unknown) {
      updatedStatuses[idx] = 'failed';
      setStepStatuses([...updatedStatuses]);
      setError(err instanceof Error ? err.message : 'Step execution failed');

      if (chain.steps[idx]?.stopOnError || chain.stopOnError) {
        setError((prev) => `${prev} (Chain halted due to StopOnError policy)`);
      }
    } finally {
      sudoWaiterRef.current = null;
      setActiveSudoPrompt(null);
      setExecuting(false);
    }
  };

  const handleSkipCurrentStep = () => {
    const updatedStatuses = [...stepStatuses];
    updatedStatuses[currentStepIndex] = 'skipped';
    setStepStatuses(updatedStatuses);

    if (currentStepIndex + 1 < chain.steps.length) {
      setCurrentStepIndex(currentStepIndex + 1);
    } else {
      setCompletedAll(true);
    }
  };

  const handleCloseModal = () => {
    abortedRef.current = true;
    if (activePromptResolveRef.current) {
      const resolve = activePromptResolveRef.current;
      activePromptResolveRef.current = null;
      resolve({ action: 'abort_chain' });
    }
    onClose();
  };

  return (
    <div className="cyber-modal-overlay" onClick={handleCloseModal} role="dialog" aria-modal="true" aria-label="Snippet Chain Execution Runner">
      <div
        className="cyber-modal-card cyber-hud-card"
        style={{ width: '740px', maxWidth: '95vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cyber-corner-reticle cyber-corner-tl" />
        <div className="cyber-corner-reticle cyber-corner-tr" />
        <div className="cyber-corner-reticle cyber-corner-bl" />
        <div className="cyber-corner-reticle cyber-corner-br" />

        {/* Modal Header */}
        <div className="cyber-modal-header" style={{ padding: '0.85rem 1.25rem', borderBottom: '1px solid color-mix(in srgb, var(--accent-bright) 25%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <span style={{ color: 'var(--accent-bright)' }}>
              <CyberIcon name="chain" size={18} />
            </span>
            <div>
              <div style={{ fontSize: '0.92rem', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--accent-bright)' }}>
                CHAIN RUNNER: {chain.name.toUpperCase()}
              </div>
              <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                Target: {hostLabel || context.address || 'Active Session'} [{sessionId}] · Stage {currentStepIndex + 1} of {chain.steps.length}
              </div>
            </div>
          </div>
          <button type="button" className="cyber-hud-btn btn-sm" onClick={handleCloseModal} aria-label="Close Runner">
            <CyberIcon name="close" size={14} />
          </button>
        </div>

        {/* Runner Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {error && (
            <div style={{ padding: '0.65rem 0.85rem', backgroundColor: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', color: '#fca5a5', borderRadius: '4px', fontSize: '0.82rem' }}>
              {error}
            </div>
          )}

          {/* Stepper Progress Bar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: '#94a3b8' }}>
              <span>EXECUTION PROGRESS</span>
              <span>
                {completedAll
                  ? 'COMPLETED ALL STEPS'
                  : `STEP ${currentStepIndex + 1} / ${chain.steps.length}`}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.35rem', height: '6px' }}>
              {chain.steps.map((st, idx) => {
                const status = stepStatuses[idx];
                let bg = 'rgba(100, 116, 139, 0.3)';
                if (status === 'completed') bg = '#10b981';
                else if (status === 'awaiting_sudo') bg = '#f59e0b';
                else if (status === 'running') bg = 'var(--accent-bright)';
                else if (status === 'skipped') bg = '#f59e0b';
                else if (status === 'failed') bg = '#ef4444';
                else if (idx === currentStepIndex && !completedAll) bg = 'color-mix(in srgb, var(--accent-bright) 60%, transparent)';

                return (
                  <div
                    key={st.id || idx}
                    style={{
                      flex: 1,
                      backgroundColor: bg,
                      borderRadius: '2px',
                      transition: 'background-color 0.2s ease',
                    }}
                    title={`${idx + 1}. ${st.title} (${status})`}
                  />
                );
              })}
            </div>
          </div>

          {/* Step Chips Navigation */}
          <div style={{ display: 'flex', gap: '0.35rem', overflowX: 'auto', paddingBottom: '0.25rem' }}>
            {chain.steps.map((st, idx) => {
              const isCurrent = idx === currentStepIndex && !completedAll;
              const status = stepStatuses[idx];
              let borderColor = 'rgba(100, 116, 139, 0.25)';
              let color = '#94a3b8';
              if (status === 'awaiting_sudo') {
                borderColor = '#f59e0b';
                color = '#fbbf24';
              } else if (isCurrent) {
                borderColor = 'var(--accent-bright)';
                color = 'var(--accent-bright)';
              } else if (status === 'completed') {
                borderColor = '#10b981';
                color = '#10b981';
              } else if (status === 'failed') {
                borderColor = '#ef4444';
                color = '#ef4444';
              }

              return (
                <div
                  key={st.id || idx}
                  style={{
                    padding: '0.25rem 0.6rem',
                    fontSize: '0.72rem',
                    border: `1px solid ${borderColor}`,
                    borderRadius: '3px',
                    backgroundColor: isCurrent ? 'color-mix(in srgb, var(--accent-bright) 10%, transparent)' : 'rgba(0, 0, 0, 0.4)',
                    color,
                    whiteSpace: 'nowrap',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                  }}
                >
                  <span style={{ fontWeight: 700 }}>#{idx + 1}</span>
                  <span>{st.title}</span>
                </div>
              );
            })}
          </div>

          {/* Live Inline Sudo Password Prompt (pauses chain when sudo asks for a password) */}
          {activeSudoPrompt && (
            <form
              className="dialog-warning-banner"
              style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', padding: '0.9rem 1rem' }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!inlineSudoPassword) return;
                activeSudoPrompt.resolve({
                  action: 'submit',
                  password: inlineSudoPassword,
                  remember: rememberInlinePassword,
                });
              }}
              aria-label="Sudo Password Prompt"
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontFamily: 'var(--font-mono)', fontWeight: 700, fontSize: '0.78rem' }}>
                  <span className="status-led led-sm led-warn led-pulse" aria-hidden="true" />
                  <CyberIcon name="lock" size={14} />
                  <span>CHAIN PAUSED // SUDO PASSWORD REQUIRED (STEP {activeSudoPrompt.stepIndex + 1})</span>
                </div>
              </div>

              <div className="card-code-terminal" style={{ fontSize: '0.76rem' }}>
                {activeSudoPrompt.promptLine}
              </div>

              {activeSudoPrompt.retryNotice && (
                <div style={{ fontSize: '0.74rem', color: '#fca5a5', fontFamily: 'var(--font-mono)' }}>
                  {activeSudoPrompt.retryNotice}
                </div>
              )}

              <div className="cyber-secret-wrapper">
                <input
                  ref={inlinePasswordInputRef}
                  type={showInlineSudoPassword ? 'text' : 'password'}
                  className="cyber-hud-input font-mono"
                  aria-label="Sudo password"
                  placeholder="Enter sudo password (masked in session logs)..."
                  value={inlineSudoPassword}
                  onChange={(e) => setInlineSudoPassword(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="cyber-btn-icon"
                  onClick={() => setShowInlineSudoPassword((v) => !v)}
                  aria-label={showInlineSudoPassword ? 'Hide sudo password' : 'Show sudo password'}
                >
                  <CyberIcon name={showInlineSudoPassword ? 'eye-off' : 'eye'} size={13} />
                </button>
              </div>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.74rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rememberInlinePassword}
                  onChange={(e) => setRememberInlinePassword(e.target.checked)}
                />
                <span>Reuse for remaining sudo steps in this chain run (memory only)</span>
              </label>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="cyber-hud-btn btn-danger btn-sm"
                  onClick={() => activeSudoPrompt.resolve({ action: 'abort_chain' })}
                >
                  <CyberIcon name="stop" size={11} />
                  <span>ABORT CHAIN</span>
                </button>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => activeSudoPrompt.resolve({ action: 'cancel_sudo' })}
                    title="Send Ctrl+C to cancel sudo and continue executing the remaining chain steps"
                  >
                    <CyberIcon name="skip" size={11} />
                    <span>CANCEL SUDO (CTRL+C) &amp; CONTINUE</span>
                  </button>
                  <button
                    type="submit"
                    className="cyber-hud-btn btn-primary btn-sm"
                    disabled={!inlineSudoPassword}
                  >
                    <CyberIcon name="check" size={11} />
                    <span>SEND PASSWORD &amp; CONTINUE</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Sudo Elevation Handling Options (shown when chain contains sudo steps) */}
          {chainHasSudoSteps && !completedAll && !activeSudoPrompt && (
            <div
              style={{
                padding: '0.75rem',
                backgroundColor: 'rgba(0, 0, 0, 0.42)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                borderRadius: '2px',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.55rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.72rem', fontWeight: 700, fontFamily: 'var(--font-mono)', color: '#fbbf24', letterSpacing: '0.05em' }}>
                  <CyberIcon name="shield" size={13} />
                  <span>SUDO PROMPT HANDLING</span>
                </div>
                <select
                  aria-label="Sudo prompt handling mode"
                  className="cyber-hud-select font-mono"
                  value={sudoMode}
                  disabled={executing}
                  onChange={(e) => setSudoMode(e.target.value as SudoHandlingMode)}
                  style={{ fontSize: '0.72rem', height: '28px', maxWidth: '340px' }}
                >
                  {hasCachedSudoPassword && (
                    <option value="cached">Auto-answer with cached session / Vault password (in Go)</option>
                  )}
                  <option value="ask">Pause &amp; prompt for sudo password when asked</option>
                  <option value="skip_ctrl_c">Skip sudo prompts automatically (Ctrl+C &amp; continue)</option>
                </select>
              </div>
              {sudoMode === 'ask' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div className="cyber-secret-wrapper" style={{ flex: 1, minWidth: '220px' }}>
                    <input
                      type={showPreEnteredPassword ? 'text' : 'password'}
                      className="cyber-hud-input font-mono"
                      aria-label="Optional sudo password for this chain"
                      placeholder="Optional: pre-enter sudo password (or leave blank to be prompted)"
                      value={preEnteredSudoPassword}
                      disabled={executing}
                      onChange={(e) => setPreEnteredSudoPassword(e.target.value)}
                      style={{ flex: 1, height: '28px', fontSize: '0.74rem' }}
                    />
                    <button
                      type="button"
                      className="cyber-btn-icon"
                      onClick={() => setShowPreEnteredPassword((v) => !v)}
                      aria-label={showPreEnteredPassword ? 'Hide pre-entered password' : 'Show pre-entered password'}
                    >
                      <CyberIcon name={showPreEnteredPassword ? 'eye-off' : 'eye'} size={12} />
                    </button>
                  </div>
                </div>
              )}
              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                This chain contains <code>sudo</code> commands. If the remote host asks for a password, execution pauses instead of feeding the next step into the prompt.
              </div>
            </div>
          )}

          {/* Variable Parameters Form (if custom variables exist) */}
          {chainVariables.length > 0 && !completedAll && currentStepIndex === 0 && (
            <div style={{ padding: '0.75rem', backgroundColor: 'rgba(0, 0, 0, 0.4)', border: '1px solid color-mix(in srgb, var(--accent-bright) 20%, transparent)', borderRadius: '4px' }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--accent-bright)', marginBottom: '0.5rem' }}>
                CHAIN PARAMETERS &amp; VARIABLE RESOLUTION:
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '0.5rem' }}>
                {chainVariables.map((v) => {
                  const upper = v.name.toUpperCase();
                  const showTargetPicker = TARGET_IP_VARS.has(upper) && availableTargets.length > 0;
                  const showRangePicker = TARGET_RANGE_VARS.has(upper) && availableRanges.length > 0;
                  return (
                    <div key={v.name}>
                      <label style={{ display: 'block', fontSize: '0.68rem', color: '#94a3b8', marginBottom: '0.2rem' }}>
                        {v.name}
                      </label>
                      <input
                        type="text"
                        className="cyber-hud-input"
                        value={userValues[v.name] || ''}
                        onChange={(e) =>
                          setUserValues({ ...userValues, [v.name]: e.target.value })
                        }
                        style={{ width: '100%', fontSize: '0.76rem', height: '30px' }}
                        placeholder={v.defaultValue || v.name}
                      />
                      {showTargetPicker && (
                        <select
                          aria-label={`Pick engagement target for ${v.name}`}
                          className="cyber-hud-select font-mono"
                          style={{ width: '100%', marginTop: '0.25rem', fontSize: '0.7rem', height: '25px' }}
                          value=""
                          onChange={(e) => {
                            if (e.target.value) {
                              setUserValues({ ...userValues, [v.name]: e.target.value });
                            }
                          }}
                        >
                          <option value="">Pick target host...</option>
                          {availableTargets.map((t) => (
                            <option key={t.id} value={t.address}>
                              {t.label ? `${t.label} (${t.address})` : t.address}
                            </option>
                          ))}
                        </select>
                      )}
                      {showRangePicker && (
                        <select
                          aria-label={`Pick engagement scope range for ${v.name}`}
                          className="cyber-hud-select font-mono"
                          style={{ width: '100%', marginTop: '0.25rem', fontSize: '0.7rem', height: '25px' }}
                          value=""
                          onChange={(e) => {
                            if (e.target.value) {
                              setUserValues({ ...userValues, [v.name]: e.target.value });
                            }
                          }}
                        >
                          <option value="">Pick IP range / CIDR...</option>
                          {availableRanges.map((r) => (
                            <option key={r.id} value={r.cidr} disabled={Boolean(r.excluded)}>
                              {r.excluded ? `[OUT OF SCOPE] ${r.cidr}` : r.label && r.label !== r.cidr ? `${r.label} (${r.cidr})` : r.cidr}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Current Step Card or Completion Card */}
          {completedAll ? (
            <div style={{ textAlign: 'center', padding: '2.5rem 1rem', border: '1px solid rgba(16, 185, 129, 0.4)', backgroundColor: 'rgba(16, 185, 129, 0.08)', borderRadius: '4px' }}>
              <div style={{ color: '#10b981', fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                CHAIN EXECUTION COMPLETE
              </div>
              <div style={{ fontSize: '0.84rem', color: '#cbd5e1' }}>
                All {chain.steps.length} stages in &ldquo;{chain.name}&rdquo; have been processed for session {sessionId}.
              </div>
              <button
                type="button"
                className="cyber-hud-btn btn-primary"
                onClick={handleCloseModal}
                style={{ marginTop: '1.25rem', minWidth: '120px' }}
              >
                Close Runner
              </button>
            </div>
          ) : (
            currentStep && (
              <div
                style={{
                  backgroundColor: 'rgba(6, 14, 26, 0.95)',
                  border: '1px solid color-mix(in srgb, var(--accent-bright) 35%, transparent)',
                  borderRadius: '4px',
                  padding: '1rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-bright)' }}>
                      STEP {currentStepIndex + 1} OF {chain.steps.length}:
                    </span>
                    <span style={{ fontSize: '0.92rem', fontWeight: 600, color: '#f8fafc' }}>
                      {currentStep.title}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.7rem' }}>
                    {!chain.autoRunWithoutPrompt && currentStep.confirmBeforeRun ? (
                      <span style={{ padding: '0.1rem 0.4rem', borderRadius: '2px', backgroundColor: 'color-mix(in srgb, var(--accent-bright) 15%, transparent)', color: 'var(--accent-bright)', border: '1px solid color-mix(in srgb, var(--accent-bright) 30%, transparent)' }}>
                        CONFIRM REQUIRED
                      </span>
                    ) : (
                      <span style={{ padding: '0.1rem 0.4rem', borderRadius: '2px', backgroundColor: 'rgba(239, 68, 68, 0.15)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.35)' }}>
                        AUTO-RUN (NO PROMPT)
                      </span>
                    )}
                    {currentStep.delayMs ? (
                      <span style={{ color: '#94a3b8' }}>Delay: {currentStep.delayMs}ms</span>
                    ) : null}
                  </div>
                </div>

                {currentStep.description && (
                  <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                    {currentStep.description}
                  </div>
                )}

                {/* Resolved Command Monospace Box */}
                <div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b', marginBottom: '0.25rem', letterSpacing: '0.05em' }}>
                    COMMAND TO INJECT INTO SESSION:
                  </div>
                  <pre
                    style={{
                      margin: 0,
                      padding: '0.65rem 0.85rem',
                      backgroundColor: 'rgba(0, 0, 0, 0.85)',
                      border: '1px solid color-mix(in srgb, var(--accent-bright) 20%, transparent)',
                      borderRadius: '3px',
                      color: '#6ee7b7',
                      fontSize: '0.82rem',
                      fontFamily: 'var(--font-mono)',
                      overflowX: 'auto',
                      whiteSpace: 'pre-wrap',
                      lineHeight: '1.45',
                    }}
                  >
                    {resolvedCommandPreview}
                  </pre>
                </div>
              </div>
            )
          )}
        </div>

        {/* Runner Actions Footer */}
        {!completedAll && (
          <div
            style={{
              padding: '0.85rem 1.25rem',
              borderTop: '1px solid color-mix(in srgb, var(--accent-bright) 25%, transparent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: 'rgba(4, 9, 18, 0.85)',
            }}
          >
            <button
              type="button"
              className="cyber-hud-btn btn-danger"
              onClick={handleCloseModal}
              disabled={executing && !activeSudoPrompt}
              style={{ fontSize: '0.78rem' }}
            >
              Abort Chain
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <button
                type="button"
                className="cyber-hud-btn"
                onClick={handleSkipCurrentStep}
                disabled={executing}
                style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem' }}
              >
                <CyberIcon name="skip" size={13} />
                <span>Skip Step</span>
              </button>

              <button
                type="button"
                className="cyber-hud-btn btn-primary"
                onClick={handleExecuteCurrentStep}
                disabled={executing}
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: '150px', justifyContent: 'center' }}
              >
                <CyberIcon name="play" size={13} />
                <span>
                  {activeSudoPrompt
                    ? 'Awaiting Sudo...'
                    : executing
                      ? 'Executing...'
                      : `Execute Step ${currentStepIndex + 1}`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
