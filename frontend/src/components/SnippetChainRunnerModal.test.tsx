import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  SnippetChainRunnerModal,
  commandMayNeedSudo,
  detectSudoPromptLine,
} from './SnippetChainRunnerModal';
import type { SnippetChain, SnippetContext } from '../types/snippet';

const LINUX_SUDO_CHAIN: SnippetChain = {
  id: 'chain-linux-privesc',
  name: 'Linux Privesc Enum',
  description: 'Checks id, sudo -l, and SUID binaries',
  category: 'privesc',
  targetOs: 'linux',
  autoRunWithoutPrompt: true,
  stopOnError: false,
  steps: [
    {
      id: 'st-1',
      title: 'Check Identity',
      command: 'id',
      delayMs: 10,
      confirmBeforeRun: false,
      stopOnError: false,
    },
    {
      id: 'st-2',
      title: 'Check Sudo Privileges',
      command: 'sudo -l',
      delayMs: 10,
      confirmBeforeRun: false,
      stopOnError: false,
    },
    {
      id: 'st-3',
      title: 'Find SUID',
      command: 'find / -perm -4000 2>/dev/null',
      delayMs: 10,
      confirmBeforeRun: false,
      stopOnError: false,
    },
  ],
};

const BASE_CONTEXT: SnippetContext = {
  hostId: 'host-1',
  hostLabel: 'linux-host',
  address: '10.10.14.5',
  ip: '10.10.14.5',
  hostname: 'linux-host',
  username: 'ares',
  port: 22,
  workingDir: '~',
};

describe('SnippetChainRunnerModal sudo handling (F-16)', () => {
  it('detects interactive sudo commands and ANSI-wrapped sudo password prompts', () => {
    expect(commandMayNeedSudo('sudo -l')).toBe(true);
    expect(commandMayNeedSudo('sudo systemctl status ssh')).toBe(true);
    expect(commandMayNeedSudo('sudo -n -l')).toBe(false);
    expect(commandMayNeedSudo('sudo --version')).toBe(false);
    expect(commandMayNeedSudo('whoami')).toBe(false);

    expect(detectSudoPromptLine('\x1b[33m[sudo] password for ares: \x1b[0m')).toBe('[sudo] password for ares:');
    expect(detectSudoPromptLine('Password: ')).toBe('Password:');
    expect(detectSudoPromptLine('uid=1000(ares) gid=1000(ares)\n')).toBeNull();
  });

  it('pauses the chain on [sudo] password prompt, sends entered password, and resumes remaining steps', async () => {
    let emitTerminalData: ((sid: string, data: string) => void) | null = null;
    const executedSteps: number[] = [];

    const onExecuteStep = vi.fn(async (stepIndex: number) => {
      executedSteps.push(stepIndex);
      if (stepIndex === 1) {
        // Simulate Linux sudo asking for password shortly after `sudo -l`
        window.setTimeout(() => {
          emitTerminalData?.('sess-linux-1', '[sudo] password for ares: ');
        }, 15);
      }
    });
    const onAnswerSudoPrompt = vi.fn().mockResolvedValue(undefined);

    render(
      <SnippetChainRunnerModal
        chain={LINUX_SUDO_CHAIN}
        sessionId="sess-linux-1"
        hostLabel="linux-host"
        context={BASE_CONTEXT}
        onExecuteStep={onExecuteStep}
        onHasCachedSudoPassword={vi.fn().mockResolvedValue(false)}
        onAnswerSudoPrompt={onAnswerSudoPrompt}
        onSendTerminalRaw={vi.fn().mockResolvedValue(undefined)}
        onSubscribeTerminalData={(handler) => {
          emitTerminalData = handler;
          return () => {
            emitTerminalData = null;
          };
        }}
        sudoObserveWindowMs={80}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Execute Step 1/i }));

    // Chain must pause on step 2 (index 1) and NOT run step 3 (index 2) yet!
    await waitFor(() => {
      expect(screen.getByText(/SUDO PASSWORD REQUIRED/i)).toBeTruthy();
    });
    expect(executedSteps).toEqual([0, 1]);

    // Enter password and submit -> sends password and automatically finishes step 3!
    fireEvent.change(screen.getByLabelText('Sudo password'), { target: { value: 'operator-secret' } });
    fireEvent.click(screen.getByRole('button', { name: /SEND PASSWORD & CONTINUE/i }));

    await waitFor(() => {
      expect(screen.getByText(/CHAIN EXECUTION COMPLETE/i)).toBeTruthy();
    });
    expect(onAnswerSudoPrompt).toHaveBeenCalledWith('sess-linux-1', 'operator-secret', false);
    expect(executedSteps).toEqual([0, 1, 2]);
  });

  it('allows cancelling sudo via Ctrl+C and continuing the remaining chain steps', async () => {
    let emitTerminalData: ((sid: string, data: string) => void) | null = null;
    const executedSteps: number[] = [];

    const onExecuteStep = vi.fn(async (stepIndex: number) => {
      executedSteps.push(stepIndex);
      if (stepIndex === 1) {
        window.setTimeout(() => {
          emitTerminalData?.('sess-linux-1', '[sudo] password for www-data: ');
        }, 10);
      }
    });
    const onSendTerminalRaw = vi.fn().mockResolvedValue(undefined);

    render(
      <SnippetChainRunnerModal
        chain={LINUX_SUDO_CHAIN}
        sessionId="sess-linux-1"
        hostLabel="linux-host"
        context={BASE_CONTEXT}
        onExecuteStep={onExecuteStep}
        onHasCachedSudoPassword={vi.fn().mockResolvedValue(false)}
        onAnswerSudoPrompt={vi.fn().mockResolvedValue(undefined)}
        onSendTerminalRaw={onSendTerminalRaw}
        onSubscribeTerminalData={(handler) => {
          emitTerminalData = handler;
          return () => {
            emitTerminalData = null;
          };
        }}
        sudoObserveWindowMs={80}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Execute Step 1/i }));

    await waitFor(() => {
      expect(screen.getByText(/SUDO PASSWORD REQUIRED/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /CANCEL SUDO \(CTRL\+C\) & CONTINUE/i }));

    await waitFor(() => {
      expect(screen.getByText(/CHAIN EXECUTION COMPLETE/i)).toBeTruthy();
    });
    expect(onSendTerminalRaw).toHaveBeenCalledWith('sess-linux-1', '\x03');
    expect(executedSteps).toEqual([0, 1, 2]);
  });

  it('auto-answers using cached Go session password and falls back to prompt if rejected', async () => {
    let emitTerminalData: ((sid: string, data: string) => void) | null = null;
    const onExecuteStep = vi.fn(async (stepIndex: number) => {
      if (stepIndex === 1) {
        window.setTimeout(() => {
          emitTerminalData?.('sess-linux-1', '[sudo] password for ares: ');
        }, 10);
      }
    });
    const onAnswerSudoPrompt = vi.fn(async (_sid: string, _pw: string, useCached: boolean) => {
      if (useCached) {
        window.setTimeout(() => {
          emitTerminalData?.('sess-linux-1', 'Sorry, try again.\r\n[sudo] password for ares: ');
        }, 10);
      }
    });

    render(
      <SnippetChainRunnerModal
        chain={LINUX_SUDO_CHAIN}
        sessionId="sess-linux-1"
        hostLabel="linux-host"
        context={BASE_CONTEXT}
        onExecuteStep={onExecuteStep}
        onHasCachedSudoPassword={vi.fn().mockResolvedValue(true)}
        onAnswerSudoPrompt={onAnswerSudoPrompt}
        onSendTerminalRaw={vi.fn().mockResolvedValue(undefined)}
        onSubscribeTerminalData={(handler) => {
          emitTerminalData = handler;
          return () => {
            emitTerminalData = null;
          };
        }}
        sudoObserveWindowMs={80}
        onClose={vi.fn()}
      />
    );

    // Wait for cached password check to default mode to 'cached'
    await waitFor(() => {
      const sel = screen.getByLabelText('Sudo prompt handling mode') as HTMLSelectElement;
      expect(sel.value).toBe('cached');
      expect(sel.style.height).toBe('30px');
      expect(sel.style.paddingTop).toBe('0px');
      expect(sel.style.paddingBottom).toBe('0px');
      expect(sel.title).toBe('Auto-answer via cached session / Vault password');
      expect(sel.querySelectorAll('option svg')).toHaveLength(0);
    });

    fireEvent.click(screen.getByRole('button', { name: /Execute Step 1/i }));

    // Cached password tried automatically, rejected -> falls back to inline prompt with retry notice
    await waitFor(() => {
      expect(screen.getByText(/Sorry, try again/i)).toBeTruthy();
    });
    expect(onAnswerSudoPrompt).toHaveBeenCalledWith('sess-linux-1', '', true);

    fireEvent.change(screen.getByLabelText('Sudo password'), { target: { value: 'real-sudo-pw' } });
    fireEvent.click(screen.getByRole('button', { name: /SEND PASSWORD & CONTINUE/i }));

    await waitFor(() => {
      expect(screen.getByText(/CHAIN EXECUTION COMPLETE/i)).toBeTruthy();
    });
    expect(onAnswerSudoPrompt).toHaveBeenLastCalledWith('sess-linux-1', 'real-sudo-pw', false);
  });

  it('renders docked in the left sidebar without a modal overlay and runs single steps without spamming remaining steps', async () => {
    const executedSteps: number[] = [];
    const onExecuteStep = vi.fn(async (stepIndex: number) => {
      executedSteps.push(stepIndex);
    });

    const { container } = render(
      <SnippetChainRunnerModal
        variant="sidebar"
        chain={LINUX_SUDO_CHAIN}
        sessionId="sess-linux-1"
        hostLabel="linux-host"
        context={BASE_CONTEXT}
        onExecuteStep={onExecuteStep}
        onHasCachedSudoPassword={vi.fn().mockResolvedValue(false)}
        onClose={vi.fn()}
      />
    );

    // Must NOT render a blocking modal overlay in sidebar mode
    expect(container.querySelector('.cyber-modal-overlay')).toBeNull();
    // All 3 steps are immediately visible as interactive playbook cards
    expect(screen.getByText('Check Identity')).toBeTruthy();
    expect(screen.getByText('Check Sudo Privileges')).toBeTruthy();
    expect(screen.getByText('Find SUID')).toBeTruthy();

    // Clicking RUN STEP 1 executes ONLY step 1 (zero terminal spam) and advances pointer to step 2
    fireEvent.click(screen.getByRole('button', { name: /RUN STEP 1/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /RUN STEP 2/i })).toBeTruthy();
    });
    expect(executedSteps).toEqual([0]);

    // Clicking individual step #3 play button executes just step 3 directly
    fireEvent.click(screen.getByRole('button', { name: 'Execute step 3 directly' }));
    await waitFor(() => {
      expect(executedSteps).toEqual([0, 2]);
    });
  });
});
