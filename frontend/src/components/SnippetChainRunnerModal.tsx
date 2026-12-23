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
  variant?: 'modal' | 'sidebar';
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
  variant = 'modal',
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
  const isSidebar = variant === 'sidebar';

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [stepStatuses, setStepStatuses] = useState<StepStatus[]>(() =>
    chain.steps.map(() => 'pending')
  );
  const [executing, setExecuting] = useState(false);
  const [runningAll, setRunningAll] = useState(false);
  const [error, setError] = useState('');
  const [completedAll, setCompletedAll] = useState(false);
  const [copiedStepIdx, setCopiedStepIdx] = useState<number | null>(null);
  const [varsExpanded, setVarsExpanded] = useState(true);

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
  const rememberedPasswordRef = useRef('');
  const cachedRejectedRef = useRef(false);

  // Reset runner state whenever a different chain is selected in the sidebar.
  useEffect(() => {
    setCurrentStepIndex(0);
    setStepStatuses(chain.steps.map(() => 'pending'));
    setCompletedAll(false);
    setError('');
    setActiveSudoPrompt(null);
    setExecuting(false);
    setRunningAll(false);
    rememberedPasswordRef.current = '';
    cachedRejectedRef.current = false;
  }, [chain.id, chain.steps]);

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

  const resolveStepPreview = (rawCommand: string): string => {
    const regex = /\{\{([^{}]+)\}\}/g;
    return rawCommand.replace(regex, (_, raw) => {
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

      for (const [k, val] of Object.entries(userValues)) {
        if (k.toLowerCase() === name.toLowerCase() && val) {
          return val;
        }
      }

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
  };

  const currentStep = chain.steps[currentStepIndex];
  const resolvedCommandPreview = currentStep ? resolveStepPreview(currentStep.command) : '';

  // Core runner executing starting at startIndex; when autoContinue is false, runs strictly 1 step (zero terminal spam).
  const runStepsFrom = async (startIndex: number, autoContinue: boolean): Promise<void> => {
    if (startIndex < 0 || startIndex >= chain.steps.length) return;
    setExecuting(true);
    setRunningAll(autoContinue);
    setError('');
    setCompletedAll(false);
    abortedRef.current = false;

    const updatedStatuses = [...stepStatuses];
    let idx = startIndex;
    if (preEnteredSudoPassword && !rememberedPasswordRef.current) {
      rememberedPasswordRef.current = preEnteredSudoPassword;
    }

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
            : autoContinue
              ? baseDelay
              : 0;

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

            const remembered = rememberedPasswordRef.current;
            if (!triedAutoForThisStep && (remembered || (sudoMode === 'cached' && hasCachedSudoPassword && !cachedRejectedRef.current))) {
              triedAutoForThisStep = true;
              const useCached = !remembered && sudoMode === 'cached';
              outputTailRef.current = '';
              await answerSudoPassword(remembered, useCached);

              const nextPrompt = await waitForSudoPromptOrTimeout(sudoObserveWindowMs);
              if (!nextPrompt) {
                detectedPrompt = null;
                break;
              }
              if (useCached) {
                cachedRejectedRef.current = true;
              } else {
                rememberedPasswordRef.current = '';
              }
              retryNotice = detectSudoRetryNotice(outputTailRef.current)
                ? 'Sudo rejected the password (Sorry, try again). Enter the correct password or cancel sudo.'
                : 'Sudo prompted again. Enter the password or cancel sudo.';
              detectedPrompt = nextPrompt;
              continue;
            }

            const decision = await requestInteractiveSudoPrompt(idx, detectedPrompt, retryNotice);
            if (decision.action === 'abort_chain') {
              await sendTerminalRaw('\x03');
              updatedStatuses[idx] = 'failed';
              setStepStatuses([...updatedStatuses]);
              setError('Chain paused/aborted while awaiting sudo password.');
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
              rememberedPasswordRef.current = decision.password;
              setPreEnteredSudoPassword(decision.password);
            }
            outputTailRef.current = '';
            await answerSudoPassword(decision.password, false);

            const followUpPrompt = await waitForSudoPromptOrTimeout(sudoObserveWindowMs);
            if (!followUpPrompt) {
              detectedPrompt = null;
              break;
            }
            rememberedPasswordRef.current = '';
            retryNotice = detectSudoRetryNotice(outputTailRef.current)
              ? 'Sudo rejected the password (Sorry, try again). Try again or cancel sudo.'
              : 'Sudo prompted again. Enter the password or cancel sudo.';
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
          if (!autoContinue || nextNeedsConfirm) {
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
      setRunningAll(false);
    }
  };

  const handleStopRunAll = () => {
    abortedRef.current = true;
    if (activePromptResolveRef.current) {
      const resolve = activePromptResolveRef.current;
      activePromptResolveRef.current = null;
      resolve({ action: 'abort_chain' });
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

  const handleResetChain = () => {
    setCurrentStepIndex(0);
    setStepStatuses(chain.steps.map(() => 'pending'));
    setCompletedAll(false);
    setError('');
  };

  const handleCopyStepCommand = (idx: number, cmd: string) => {
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(cmd);
    }
    setCopiedStepIdx(idx);
    window.setTimeout(() => {
      setCopiedStepIdx((prev) => (prev === idx ? null : prev));
    }, 1500);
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

  const completedCount = stepStatuses.filter((s) => s === 'completed' || s === 'skipped').length;

  const renderInlineSudoPromptCard = () => {
    if (!activeSudoPrompt) return null;
    return (
      <form
        className="chain-sudo-prompt"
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
        <div className="chain-sudo-prompt-header">
          <span className="status-led led-sm led-warn led-pulse" aria-hidden="true" />
          <CyberIcon name="lock" size={12} />
          <span>SUDO PASSWORD REQUIRED · STEP {activeSudoPrompt.stepIndex + 1}</span>
        </div>

        <div className="chain-sudo-prompt-line">{activeSudoPrompt.promptLine}</div>

        {activeSudoPrompt.retryNotice && (
          <div className="chain-sudo-retry-notice">{activeSudoPrompt.retryNotice}</div>
        )}

        <div className="cyber-secret-wrapper">
          <input
            ref={inlinePasswordInputRef}
            type={showInlineSudoPassword ? 'text' : 'password'}
            className="cyber-hud-input font-mono"
            aria-label="Sudo password"
            placeholder="Enter sudo password..."
            value={inlineSudoPassword}
            onChange={(e) => setInlineSudoPassword(e.target.value)}
            style={{ flex: 1, minWidth: 0, height: '28px', padding: '0 0.55rem', fontSize: '0.75rem' }}
          />
          <button
            type="button"
            className="cyber-btn-icon"
            onClick={() => setShowInlineSudoPassword((v) => !v)}
            aria-label={showInlineSudoPassword ? 'Hide sudo password' : 'Show sudo password'}
          >
            <CyberIcon name={showInlineSudoPassword ? 'eye-off' : 'eye'} size={12} />
          </button>
        </div>

        <label className="chain-sudo-remember">
          <input
            type="checkbox"
            checked={rememberInlinePassword}
            onChange={(e) => setRememberInlinePassword(e.target.checked)}
          />
          <span>Reuse for remaining sudo steps (memory only)</span>
        </label>

        <div className="chain-sudo-actions">
          <button
            type="submit"
            className="cyber-hud-btn btn-primary btn-sm"
            disabled={!inlineSudoPassword}
          >
            <CyberIcon name="check" size={11} />
            <span>SEND PASSWORD &amp; CONTINUE</span>
          </button>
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
            type="button"
            className="cyber-hud-btn btn-danger btn-sm"
            onClick={() => activeSudoPrompt.resolve({ action: 'abort_chain' })}
          >
            <CyberIcon name="stop" size={11} />
            <span>ABORT CHAIN</span>
          </button>
        </div>
      </form>
    );
  };

  const renderSudoHandlingBar = () => {
    if (!chainHasSudoSteps || completedAll || activeSudoPrompt) return null;
    return (
      <div className="chain-sudo-config">
        <div className="chain-sudo-config-head">
          <CyberIcon name="shield" size={12} />
          <span>SUDO HANDLING</span>
        </div>
        <select
          aria-label="Sudo prompt handling mode"
          className="cyber-hud-select font-mono"
          value={sudoMode}
          disabled={executing}
          title={
            sudoMode === 'cached'
              ? 'Auto-answer via cached session / Vault password'
              : sudoMode === 'ask'
                ? 'Pause & prompt for sudo password when asked'
                : 'Skip sudo prompts automatically (Ctrl+C)'
          }
          onChange={(e) => setSudoMode(e.target.value as SudoHandlingMode)}
          style={{ width: '100%', fontSize: '0.72rem', height: '30px', padding: '0 0.55rem' }}
        >
          {hasCachedSudoPassword && (
            <option value="cached">Auto-answer via cached session / Vault password</option>
          )}
          <option value="ask">Pause &amp; prompt for sudo password when asked</option>
          <option value="skip_ctrl_c">Skip sudo prompts automatically (Ctrl+C)</option>
        </select>
        {sudoMode === 'ask' && (
          <div className="cyber-secret-wrapper">
            <input
              type={showPreEnteredPassword ? 'text' : 'password'}
              className="cyber-hud-input font-mono"
              aria-label="Optional sudo password for this chain"
              placeholder="Optional sudo password (blank = prompt)"
              value={preEnteredSudoPassword}
              disabled={executing}
              onChange={(e) => setPreEnteredSudoPassword(e.target.value)}
              style={{ flex: 1, minWidth: 0, height: '28px', padding: '0 0.55rem', fontSize: '0.72rem' }}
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
        )}
      </div>
    );
  };

  const renderVariablesPanel = () => {
    if (chainVariables.length === 0) return null;
    return (
      <div className="chain-vars-panel">
        <button
          type="button"
          className="chain-vars-toggle"
          onClick={() => setVarsExpanded((v) => !v)}
        >
          <span>PARAMETERS ({chainVariables.length})</span>
          <CyberIcon name={varsExpanded ? 'chevron-up' : 'chevron-down'} size={12} />
        </button>
        {varsExpanded && (
          <div className="chain-vars-grid">
            {chainVariables.map((v) => {
              const upper = v.name.toUpperCase();
              const showTargetPicker = TARGET_IP_VARS.has(upper) && availableTargets.length > 0;
              const showRangePicker = TARGET_RANGE_VARS.has(upper) && availableRanges.length > 0;
              return (
                <div key={v.name} className="chain-var-item">
                  <label className="cyber-label" style={{ marginBottom: '0.15rem' }}>{v.name}</label>
                  <input
                    type="text"
                    className="cyber-hud-input"
                    value={userValues[v.name] || ''}
                    onChange={(e) =>
                      setUserValues({ ...userValues, [v.name]: e.target.value })
                    }
                    style={{ width: '100%', fontSize: '0.74rem', height: '28px', padding: '0 0.55rem' }}
                    placeholder={v.defaultValue || v.name}
                  />
                  {showTargetPicker && (
                    <select
                      aria-label={`Pick engagement target for ${v.name}`}
                      className="cyber-hud-select font-mono"
                      style={{ width: '100%', marginTop: '0.2rem', fontSize: '0.71rem', height: '28px', padding: '0 0.5rem' }}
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
                      style={{ width: '100%', marginTop: '0.2rem', fontSize: '0.71rem', height: '28px', padding: '0 0.5rem' }}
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
        )}
      </div>
    );
  };

  // --- DOCKED SIDEBAR PLAYBOOK VARIANT (keeps terminal 100% visible & interactive on the right) ---
  if (isSidebar) {
    return (
      <div className="chain-sidebar-runner" role="region" aria-label={`Chain Runner: ${chain.name}`}>
        {/* Compact Sidebar Header */}
        <div className="chain-sidebar-header">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              onClick={handleCloseModal}
              title="Back to Chains list"
            >
              <CyberIcon name="arrow-left" size={11} />
              <span>CHAINS</span>
            </button>
            <span className="chain-sidebar-progress-label">
              {completedCount}/{chain.steps.length} DONE
            </span>
          </div>
          <div className="chain-sidebar-title" title={chain.name}>
            <CyberIcon name="chain" size={13} />
            <span>{chain.name}</span>
          </div>
          <div className="chain-sidebar-target">
            Target: {hostLabel || context.address || 'Active Terminal'}
          </div>
          {/* Step Progress Bar */}
          <div className="chain-sidebar-progress-bar">
            {chain.steps.map((st, idx) => {
              const stStatus = stepStatuses[idx];
              return (
                <span
                  key={st.id || idx}
                  className={`chain-prog-seg is-${stStatus} ${idx === currentStepIndex && !completedAll ? 'is-current' : ''}`}
                  title={`${idx + 1}. ${st.title} (${stStatus})`}
                />
              );
            })}
          </div>
        </div>

        {/* Sticky Primary Controls (Step-by-step default -> zero terminal spam!) */}
        <div className="chain-sidebar-controls">
          {!completedAll ? (
            <>
              <button
                type="button"
                className="cyber-hud-btn btn-primary btn-sm"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={executing}
                onClick={() => void runStepsFrom(currentStepIndex, false)}
                title="Run only the highlighted step so you can read its output in the terminal"
              >
                <CyberIcon name="play" size={11} />
                <span>
                  {activeSudoPrompt
                    ? 'AWAITING SUDO'
                    : executing
                      ? `RUNNING #${currentStepIndex + 1}...`
                      : `RUN STEP ${currentStepIndex + 1}`}
                </span>
              </button>
              {runningAll ? (
                <button
                  type="button"
                  className="cyber-hud-btn btn-danger btn-sm"
                  onClick={handleStopRunAll}
                  title="Stop auto-running remaining steps"
                >
                  <CyberIcon name="stop" size={11} />
                  <span>STOP</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  disabled={executing}
                  onClick={() => void runStepsFrom(currentStepIndex, true)}
                  title="Run all remaining steps sequentially (pauses on sudo prompts)"
                >
                  <CyberIcon name="bolt" size={11} />
                  <span>RUN ALL</span>
                </button>
              )}
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                disabled={executing}
                onClick={handleSkipCurrentStep}
                title="Skip current step"
                aria-label="Skip Step"
              >
                <CyberIcon name="skip" size={11} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="cyber-hud-btn btn-primary btn-sm"
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={handleResetChain}
              >
                <CyberIcon name="refresh" size={11} />
                <span>RUN AGAIN</span>
              </button>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={handleCloseModal}
              >
                <span>DONE</span>
              </button>
            </>
          )}
        </div>

        {/* Scrollable Sidebar Body: Sudo Prompt, Error, Options, Variables, Step Playbook */}
        <div className="chain-sidebar-body">
          {error && (
            <div className="cyber-banner cyber-banner-error" role="alert" style={{ padding: '0.45rem 0.6rem', fontSize: '0.73rem' }}>
              <span className="banner-icon"><CyberIcon name="warning" size={13} /></span>
              <span className="banner-text">{error}</span>
            </div>
          )}

          {renderInlineSudoPromptCard()}
          {renderSudoHandlingBar()}
          {renderVariablesPanel()}

          {/* Interactive Step Playbook List */}
          <div className="chain-sidebar-steps">
            {chain.steps.map((st, idx) => {
              const status = stepStatuses[idx];
              const isCurrent = idx === currentStepIndex && !completedAll;
              const previewCmd = resolveStepPreview(st.command);
              const needsSudo = commandMayNeedSudo(st.command);
              const ledClass =
                status === 'completed'
                  ? 'led-active'
                  : status === 'awaiting_sudo'
                    ? 'led-warn led-pulse'
                    : status === 'running'
                      ? 'led-info led-pulse'
                      : status === 'failed'
                        ? 'led-critical'
                        : status === 'skipped'
                          ? 'led-warn'
                          : 'led-offline';

              return (
                <div
                  key={st.id || idx}
                  className={`chain-step-card is-${status} ${isCurrent ? 'is-current' : ''}`}
                  onClick={() => {
                    if (!executing) {
                      setCurrentStepIndex(idx);
                      setCompletedAll(false);
                    }
                  }}
                >
                  <div className="chain-step-card-top">
                    <div className="chain-step-card-title-row">
                      <span className={`status-led led-sm ${ledClass}`} aria-hidden="true" />
                      <span className="chain-step-num">#{idx + 1}</span>
                      <span className="chain-step-title">{st.title}</span>
                      {needsSudo && <span className="chain-step-sudo-tag">SUDO</span>}
                    </div>
                    <div className="chain-step-card-btns">
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        style={{ padding: '0.12rem 0.35rem' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyStepCommand(idx, previewCmd);
                        }}
                        title="Copy command"
                        aria-label={`Copy step ${idx + 1}`}
                      >
                        <CyberIcon name={copiedStepIdx === idx ? 'check' : 'copy'} size={11} />
                      </button>
                      <button
                        type="button"
                        className={`cyber-hud-btn btn-sm ${isCurrent ? 'btn-primary' : ''}`}
                        style={{ padding: '0.12rem 0.42rem' }}
                        disabled={executing}
                        onClick={(e) => {
                          e.stopPropagation();
                          void runStepsFrom(idx, false);
                        }}
                        title={`Execute step ${idx + 1} in active terminal`}
                        aria-label={`Execute step ${idx + 1} directly`}
                      >
                        <CyberIcon name="play" size={11} />
                      </button>
                    </div>
                  </div>
                  {st.description && <div className="chain-step-desc">{st.description}</div>}
                  <pre className="chain-step-cmd">{previewCmd}</pre>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // --- MODAL VARIANT (preserved for standalone modal usage / tests) ---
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
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                Target: {hostLabel || context.address || 'Active Session'} [{sessionId}] · Stage {currentStepIndex + 1} of {chain.steps.length}
              </div>
            </div>
          </div>
          <button type="button" className="cyber-btn-close" onClick={handleCloseModal} aria-label="Close Runner">
            <CyberIcon name="close" size={14} />
          </button>
        </div>

        {/* Runner Body */}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {error && (
            <div className="cyber-banner cyber-banner-error" role="alert">
              <span className="banner-icon"><CyberIcon name="warning" size={14} /></span>
              <span className="banner-text">{error}</span>
            </div>
          )}

          {/* Stepper Progress Bar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              <span>EXECUTION PROGRESS</span>
              <span>
                {completedAll
                  ? 'COMPLETED ALL STEPS'
                  : `STEP ${currentStepIndex + 1} / ${chain.steps.length}`}
              </span>
            </div>
            <div className="chain-sidebar-progress-bar">
              {chain.steps.map((st, idx) => (
                <span
                  key={st.id || idx}
                  className={`chain-prog-seg is-${stepStatuses[idx]} ${idx === currentStepIndex && !completedAll ? 'is-current' : ''}`}
                  title={`${idx + 1}. ${st.title} (${stepStatuses[idx]})`}
                />
              ))}
            </div>
          </div>

          {renderInlineSudoPromptCard()}
          {renderSudoHandlingBar()}
          {!completedAll && currentStepIndex === 0 && renderVariablesPanel()}

          {/* Current Step Card or Completion Card */}
          {completedAll ? (
            <div style={{ textAlign: 'center', padding: '2rem 1rem', border: '1px solid rgba(16, 185, 129, 0.4)', backgroundColor: 'rgba(16, 185, 129, 0.08)', borderRadius: '2px' }}>
              <div style={{ color: '#10b981', fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem', fontFamily: 'var(--font-mono)' }}>
                CHAIN EXECUTION COMPLETE
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-main)' }}>
                All {chain.steps.length} stages in &ldquo;{chain.name}&rdquo; have been processed for session {sessionId}.
              </div>
              <button
                type="button"
                className="cyber-hud-btn btn-primary"
                onClick={handleCloseModal}
                style={{ marginTop: '1rem', minWidth: '120px' }}
              >
                Close Runner
              </button>
            </div>
          ) : (
            currentStep && (
              <div className="chain-step-card is-current" style={{ padding: '0.9rem' }}>
                <div className="chain-step-card-top">
                  <div className="chain-step-card-title-row">
                    <span className="chain-step-num">STEP {currentStepIndex + 1} OF {chain.steps.length}:</span>
                    <span className="chain-step-title">{currentStep.title}</span>
                  </div>
                </div>
                {currentStep.description && <div className="chain-step-desc">{currentStep.description}</div>}
                <pre className="chain-step-cmd">{resolvedCommandPreview}</pre>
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
              backgroundColor: 'var(--bg-base)',
            }}
          >
            <button
              type="button"
              className="cyber-hud-btn btn-danger"
              onClick={handleCloseModal}
              disabled={executing && !activeSudoPrompt}
            >
              Abort Chain
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
              <button
                type="button"
                className="cyber-hud-btn"
                onClick={handleSkipCurrentStep}
                disabled={executing}
              >
                <CyberIcon name="skip" size={13} />
                <span>Skip Step</span>
              </button>

              <button
                type="button"
                className="cyber-hud-btn btn-primary"
                onClick={() => void runStepsFrom(currentStepIndex, true)}
                disabled={executing}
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
