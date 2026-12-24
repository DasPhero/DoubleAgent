import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CleanupCategory,
  CleanupItem,
  CvssV31Input,
  CvssV40Input,
  Engagement,
  EvidenceItem,
  EvidenceSeverity,
  FindingItem,
  FindingStatus,
  ReportDraft,
  ReportExportRequest,
  ReportExportResult,
  ReportFormat,
  ReportReadinessIssue,
  ReportReadinessReport,
  ReportTemplate,
  TableEvidenceContent,
  TimelineEntry,
  TimelineKind,
} from '../types/pentest';
import {
  COMMON_CWE_PRESETS,
  COMMON_MITRE_TECHNIQUES,
  computeCvssV31,
  computeCvssV40,
  normalizeSelectedVaultImage,
  prepareImageFileForVault,
  PreparedVaultImage,
  SelectedVaultImage,
} from '../utils/cvss';
import { CyberIcon } from './CyberIcon';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ScreenshotRedactorModal } from './ScreenshotRedactorModal';
import { formatEvidenceBadge, isProseEvidence } from '../utils/evidenceFormat';

export interface ReportStudioHostOption {
  id: string;
  label: string;
  address?: string;
  engagementId?: string;
}

export interface ReportStudioViewProps {
  hosts: ReportStudioHostOption[];
  activeHostId?: string;
  initialStage?: 'overview' | 'findings' | 'evidence' | 'timeline' | 'export';
  onOpenFileManager?: () => void;
  onVaultChanged?: () => void;
}

interface ReportStudioApi {
  ListEngagements?: () => Promise<Engagement[]>;
  GetActiveEngagement?: () => Promise<Engagement | null>;
  SetActiveEngagement?: (id: string) => Promise<void>;
  ListFindings?: (engagementId: string, hostId: string) => Promise<FindingItem[]>;
  SaveFinding?: (item: FindingItem) => Promise<void>;
  DeleteFinding?: (id: string) => Promise<void>;
  GetFindingTemplates?: () => Promise<FindingItem[]>;
  SaveFindingTemplateToFile?: (item: FindingItem) => Promise<void>;
  ListEvidence?: (engagementId: string, hostId: string) => Promise<EvidenceItem[]>;
  SaveEvidence?: (item: EvidenceItem) => Promise<void>;
  DeleteEvidence?: (id: string) => Promise<void>;
  GetEvidenceCategories?: (engagementId: string) => Promise<string[]>;
  ListReportTemplates?: () => Promise<ReportTemplate[]>;
  GetReportDraft?: (engagementId: string) => Promise<ReportDraft | null>;
  SaveReportDraft?: (draft: ReportDraft) => Promise<ReportDraft>;
  AutoDraftReportNarrative?: (engagementId: string, templateId: string) => Promise<ReportDraft>;
  EvaluateReportReadiness?: (engagementId: string) => Promise<ReportReadinessReport>;
  PromoteEvidenceToFinding?: (evidenceId: string, templateId: string) => Promise<FindingItem>;
  PromoteEvidencesToFinding?: (evidenceIds: string[], templateId: string) => Promise<FindingItem>;
  AttachEvidencesToFinding?: (findingId: string, evidenceIds: string[]) => Promise<FindingItem>;
  ListTimelineEntries?: (engagementId: string) => Promise<TimelineEntry[]>;
  SaveTimelineEntry?: (entry: TimelineEntry) => Promise<TimelineEntry>;
  DeleteTimelineEntry?: (id: string) => Promise<void>;
  ListCleanupItems?: (engagementId: string) => Promise<CleanupItem[]>;
  SaveCleanupItem?: (item: CleanupItem) => Promise<CleanupItem>;
  DeleteCleanupItem?: (id: string) => Promise<void>;
  GenerateEvidenceReport?: (req: ReportExportRequest) => Promise<ReportExportResult>;
  ExportEvidenceReportToFile?: (req: ReportExportRequest, filePath: string) => Promise<ReportExportResult>;
  SaveReportFileDialog?: (defaultFilename: string, format: string) => Promise<string>;
  SelectDirectoryDialog?: (title: string) => Promise<string>;
  SelectImageFileForVault?: (title: string) => Promise<SelectedVaultImage | null>;
}

function getApi(): ReportStudioApi | undefined {
  const w = window as unknown as { go?: { main?: { App?: ReportStudioApi } } };
  return w.go?.main?.App;
}

type StudioStage = 'overview' | 'findings' | 'evidence' | 'timeline' | 'export';

interface EditingEvidenceDraft {
  id: string;
  title: string;
  command: string;
  contentFormat: 'code' | 'prose';
  codeLanguage: string;
  content: string;
  caption: string;
  hostId: string;
  engagementId: string;
  findingId: string;
  category: string;
  severity: EvidenceSeverity;
  capturedLocal: string;
  pinToTimeline: boolean;
  inReport: boolean;
  pendingImage: PreparedVaultImage | null;
  originalType: EvidenceItem['type'];
  originalSource: string;
  originalTags?: string[];
}

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const DEFAULT_CVSS31: CvssV31Input = { av: 'N', ac: 'L', pr: 'N', ui: 'N', s: 'U', c: 'H', i: 'H', a: 'H' };
const DEFAULT_CVSS40: CvssV40Input = { av: 'N', ac: 'L', at: 'N', pr: 'N', ui: 'N', vc: 'H', vi: 'H', va: 'H', sc: 'N', si: 'N', sa: 'N', e: 'X' };

const BRAND_COLOR_PRESETS = [
  { name: 'Corporate Navy', primary: '#0F172A', accent: '#0284C7' },
  { name: 'Crimson Red', primary: '#1F1218', accent: '#DC2626' },
  { name: 'Emerald Sec', primary: '#0C241E', accent: '#059669' },
  { name: 'Royal Indigo', primary: '#1E1B4B', accent: '#4F46E5' },
  { name: 'Slate Minimal', primary: '#334155', accent: '#64748B' },
] as const;

function emptyDraft(engagementId: string): ReportDraft {
  return {
    id: engagementId ? `draft-${engagementId}` : '',
    engagementId,
    title: '',
    clientName: '',
    author: '',
    classification: 'CONFIDENTIAL - AUTHORIZED RECIPIENTS ONLY',
    assessmentType: 'grey-box',
    overallRiskRating: '',
    executiveSummary: '',
    businessImpact: '',
    methodologyText: '',
    scopeNotes: '',
    outOfScopeNotes: '',
    attackNarrative: '',
    limitationsText: '',
    conclusionText: '',
    includeTimeline: true,
    includeCleanupLedger: true,
    brandPrimaryColor: '',
    brandAccentColor: '',
    updatedAt: '',
  };
}

function severityClass(sev?: string): string {
  switch ((sev || '').toLowerCase()) {
    case 'critical':
      return 'sev-critical';
    case 'high':
      return 'sev-high';
    case 'medium':
      return 'sev-medium';
    case 'low':
      return 'sev-low';
    default:
      return 'sev-info';
  }
}

function toLocalDTInput(isoOrDate?: string): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return toLocalDTInput();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDTInput(value: string): string {
  if (!value.trim()) return new Date().toISOString();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return new Date().toISOString();
  return d.toISOString();
}

export const ReportStudioView: React.FC<ReportStudioViewProps> = ({
  hosts,
  activeHostId,
  initialStage = 'evidence',
  onOpenFileManager,
  onVaultChanged,
}) => {
  const [stage, setStage] = useState<StudioStage>(initialStage);
  const [engagements, setEngagements] = useState<Engagement[]>([]);
  const [activeEngagement, setActiveEngagement] = useState<Engagement | null>(null);
  const [allFindings, setAllFindings] = useState<FindingItem[]>([]);
  const [allEvidence, setAllEvidence] = useState<EvidenceItem[]>([]);
  const [findings, setFindings] = useState<FindingItem[]>([]);
  const [findingTemplates, setFindingTemplates] = useState<FindingItem[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [categories, setCategories] = useState<string[]>(['Web', 'Active Directory', 'Privilege Escalation', 'Credentials', 'Network', 'Cloud Infrastructure']);
  const [reportTemplates, setReportTemplates] = useState<ReportTemplate[]>([]);
  const [draft, setDraft] = useState<ReportDraft>(() => emptyDraft(''));
  const [draftDirty, setDraftDirty] = useState(false);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [cleanupItems, setCleanupItems] = useState<CleanupItem[]>([]);
  const [readiness, setReadiness] = useState<ReportReadinessReport | null>(null);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Finding editor state
  const [selectedFindingId, setSelectedFindingId] = useState<string>('');
  const [editingFinding, setEditingFinding] = useState<FindingItem | null>(null);
  const [refsText, setRefsText] = useState('');
  const [findingSearch, setFindingSearch] = useState('');
  const [findingSevFilter, setFindingSevFilter] = useState('all');
  const [cvssMode, setCvssMode] = useState<'3.1' | '4.0'>('4.0');
  const [showCvssCalc, setShowCvssCalc] = useState(false);
  const [cvss31, setCvss31] = useState<CvssV31Input>(DEFAULT_CVSS31);
  const [cvss40, setCvss40] = useState<CvssV40Input>(DEFAULT_CVSS40);
  const [attachEvId, setAttachEvId] = useState('');
  const findingFileInputRef = useRef<HTMLInputElement | null>(null);

  // Evidence Inbox & structured capture state
  const [evFilter, setEvFilter] = useState<'all' | 'unlinked' | 'linked' | 'code' | 'prose' | 'images' | 'internal'>('all');
  const [evHostFilter, setEvHostFilter] = useState<string>('all');
  const [selectedEvIds, setSelectedEvIds] = useState<string[]>([]);
  const [bulkTemplateId, setBulkTemplateId] = useState('');
  const [bulkTargetFindingId, setBulkTargetFindingId] = useState('');
  const [editingEvDraft, setEditingEvDraft] = useState<EditingEvidenceDraft | null>(null);
  const [shotTitle, setShotTitle] = useState('');
  const [shotCommand, setShotCommand] = useState('');
  const [shotContentFormat, setShotContentFormat] = useState<'code' | 'prose'>('prose');
  const [shotCodeLang, setShotCodeLang] = useState('bash');
  const [shotContent, setShotContent] = useState('');
  const [shotCaption, setShotCaption] = useState('');
  const [shotHostId, setShotHostId] = useState(activeHostId || '');
  const [shotEngagementId, setShotEngagementId] = useState('');
  const [shotFindingId, setShotFindingId] = useState('');
  const [shotCategory, setShotCategory] = useState('Web');
  const [shotSeverity, setShotSeverity] = useState<EvidenceSeverity>('medium');
  const [shotCapturedLocal, setShotCapturedLocal] = useState(() => toLocalDTInput());
  const [shotPinTimeline, setShotPinTimeline] = useState(false);
  const [shotInReport, setShotInReport] = useState(true);
  const [shotPending, setShotPending] = useState<PreparedVaultImage | null>(null);
  const [copiedEvId, setCopiedEvId] = useState<string | null>(null);
  const evFileInputRef = useRef<HTMLInputElement | null>(null);
  const evContentRef = useRef<HTMLTextAreaElement | null>(null);
  const editEvTitleRef = useRef<HTMLInputElement | null>(null);
  const editEvContentRef = useRef<HTMLTextAreaElement | null>(null);
  const editEvFileInputRef = useRef<HTMLInputElement | null>(null);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);

  // Redactor modal state
  const [redactorState, setRedactorState] = useState<{
    open: boolean;
    title: string;
    caption: string;
    base64: string;
    mimeType: string;
    onApply: (res: { base64: string; mimeType: string; width: number; height: number; caption: string }) => void;
  } | null>(null);

  // Timeline & Cleanup quick-add state
  const [showEvidenceInTimeline, setShowEvidenceInTimeline] = useState(true);
  const [tlKind, setTlKind] = useState<TimelineKind>('recon');
  const [tlHostId, setTlHostId] = useState(activeHostId || '');
  const [tlTitle, setTlTitle] = useState('');
  const [tlDetails, setTlDetails] = useState('');
  const [clCategory, setClCategory] = useState<CleanupCategory>('file');
  const [clHostId, setClHostId] = useState(activeHostId || '');
  const [clLocation, setClLocation] = useState('');
  const [clDesc, setClDesc] = useState('');
  const [clRevert, setClRevert] = useState('');

  // Preview & Export state
  const [reportFormat, setReportFormat] = useState<ReportFormat>('docx');
  const [reportHostScope, setReportHostScope] = useState('all');
  const [includePorts, setIncludePorts] = useState(true);
  const [includeUnlinked, setIncludeUnlinked] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [includeInternal, setIncludeInternal] = useState(false);
  const [includeTimeline, setIncludeTimeline] = useState(true);
  const [includeCleanup, setIncludeCleanup] = useState(true);
  const [previewMode, setPreviewMode] = useState<'rendered' | 'source'>('rendered');
  const [compiled, setCompiled] = useState<ReportExportResult | null>(null);
  const [compiling, setCompiling] = useState(false);

  const notify = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const hostMap = useMemo(() => {
    const m = new Map<string, ReportStudioHostOption>();
    hosts.forEach((h) => m.set(h.id, h));
    return m;
  }, [hosts]);

  const engagementHosts = useMemo(() => {
    if (!activeEngagement || !hosts.some((h) => Boolean(h.engagementId))) {
      return hosts;
    }
    const referencedIds = new Set<string>();
    for (const f of findings) {
      if (f.engagementId === activeEngagement.id) {
        if (f.hostId) referencedIds.add(f.hostId);
        if (f.affectedHosts) {
          for (const ah of f.affectedHosts) {
            if (ah) referencedIds.add(ah);
          }
        }
      }
    }
    for (const ev of evidence) {
      if (ev.engagementId === activeEngagement.id && ev.hostId) {
        referencedIds.add(ev.hostId);
      }
    }
    return hosts.filter(
      (h) =>
        h.engagementId === activeEngagement.id ||
        h.id === activeEngagement.primaryHostId ||
        referencedIds.has(h.id)
    );
  }, [activeEngagement, hosts, findings, evidence]);

  const refreshAll = useCallback(async (overrideEngId?: string) => {
    const api = getApi();
    if (!api) return;
    try {
      const [engs, active] = await Promise.all([
        api.ListEngagements ? api.ListEngagements() : Promise.resolve([]),
        api.GetActiveEngagement ? api.GetActiveEngagement() : Promise.resolve(null),
      ]);
      setEngagements(engs || []);
      const resolvedEng =
        (overrideEngId ? (engs || []).find((e) => e.id === overrideEngId) : active) || null;
      setActiveEngagement(resolvedEng);
      const engId = resolvedEng?.id || '';

      const [fList, fTpls, evList, cats, rTpls, loadedDraft, tlList, clList, rd] = await Promise.all([
        api.ListFindings ? api.ListFindings('', '') : Promise.resolve([]),
        api.GetFindingTemplates ? api.GetFindingTemplates() : Promise.resolve([]),
        api.ListEvidence ? api.ListEvidence('', '') : Promise.resolve([]),
        api.GetEvidenceCategories ? api.GetEvidenceCategories(engId) : Promise.resolve([]),
        api.ListReportTemplates ? api.ListReportTemplates() : Promise.resolve([]),
        api.GetReportDraft ? api.GetReportDraft(engId) : Promise.resolve(null),
        api.ListTimelineEntries ? api.ListTimelineEntries(engId) : Promise.resolve([]),
        api.ListCleanupItems ? api.ListCleanupItems(engId) : Promise.resolve([]),
        api.EvaluateReportReadiness ? api.EvaluateReportReadiness(engId) : Promise.resolve(null),
      ]);

      const validEngIds = new Set((engs || []).map((e) => e.id));
      const inCurrentScope = (itemEngId?: string) =>
        engId ? itemEngId === engId : (!itemEngId || !validEngIds.has(itemEngId));

      setAllFindings(fList || []);
      setAllEvidence(evList || []);

      const sortedFindings = (fList || [])
        .filter((f) => inCurrentScope(f.engagementId))
        .slice()
        .sort((a, b) => {
          const ra = SEVERITY_ORDER[(a.severity || 'info').toLowerCase()] ?? 4;
          const rb = SEVERITY_ORDER[(b.severity || 'info').toLowerCase()] ?? 4;
          if (ra !== rb) return ra - rb;
          return a.title.localeCompare(b.title);
        });
      setFindings(sortedFindings);
      setFindingTemplates(fTpls || []);
      setEvidence((evList || []).filter((ev) => inCurrentScope(ev.engagementId)));
      setShotEngagementId(engId);
      if (cats && cats.length > 0) {
        setCategories(cats);
        setShotCategory((prev) => (cats.includes(prev) ? prev : cats[0]));
      }
      setReportTemplates(rTpls || []);
      setDraft(loadedDraft || emptyDraft(engId));
      setDraftDirty(false);
      if (loadedDraft) {
        if (typeof loadedDraft.includeTimeline === 'boolean') setIncludeTimeline(loadedDraft.includeTimeline);
        if (typeof loadedDraft.includeCleanupLedger === 'boolean') setIncludeCleanup(loadedDraft.includeCleanupLedger);
      }
      setTimeline(tlList || []);
      setCleanupItems(clList || []);
      setReadiness(rd || null);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to load reporting data');
    }
  }, [notify]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const buildReportReq = useCallback(
    (splitByHost = false, outputDir = ''): ReportExportRequest => ({
      engagementId: activeEngagement?.id || '',
      hostId: reportHostScope === 'all' ? '' : reportHostScope,
      format: reportFormat,
      templateId: draft.templateId || '',
      reportDraft: draft,
      splitByHost,
      includeInternalEvidence: includeInternal,
      includePortFindings: includePorts,
      includeUnlinkedEvidence: includeUnlinked,
      includeLinkedNotes: includeNotes,
      includeTimeline,
      includeCleanupLedger: includeCleanup,
      outputDir,
    }),
    [activeEngagement, reportHostScope, reportFormat, draft, includeInternal, includePorts, includeUnlinked, includeNotes, includeTimeline, includeCleanup]
  );

  const recompilePreview = useCallback(async () => {
    const api = getApi();
    if (!api?.GenerateEvidenceReport) return;
    setCompiling(true);
    try {
      const res = await api.GenerateEvidenceReport(buildReportReq(false, ''));
      setCompiled(res);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to compile report preview');
    } finally {
      setCompiling(false);
    }
  }, [buildReportReq, notify]);

  useEffect(() => {
    if (stage === 'export') {
      void recompilePreview();
    }
  }, [stage, recompilePreview]);

  const handleQuickExport = async (fmt: ReportFormat) => {
    const api = getApi();
    if (!api?.GenerateEvidenceReport) return;
    const req: ReportExportRequest = { ...buildReportReq(false, ''), format: fmt };
    const ext = fmt === 'html' ? 'html' : fmt === 'docx' ? 'docx' : 'md';
    const slug = (activeEngagement?.name || 'assessment').replace(/[^a-zA-Z0-9_-]/g, '_');
    const suggested = `${slug}-report.${ext}`;

    if (api.SaveReportFileDialog && api.ExportEvidenceReportToFile) {
      try {
        const dest = await api.SaveReportFileDialog(suggested, fmt);
        if (!dest) return;
        setCompiling(true);
        const saved = await api.ExportEvidenceReportToFile(req, dest);
        setCompiled(saved);
        notify('success', `Exported ${fmt.toUpperCase()} report (SHA-256 ${saved.contentSha256.slice(0, 12)}...)`);
      } catch (err: unknown) {
        notify('error', err instanceof Error ? err.message : 'Report export failed');
      } finally {
        setCompiling(false);
      }
      return;
    }
    try {
      const res = await api.GenerateEvidenceReport(req);
      setCompiled(res);
      notify('success', `Compiled ${fmt.toUpperCase()} report (${res.findingsCount} findings)`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Report compile failed');
    }
  };

  const handleBatchExport = async () => {
    const api = getApi();
    if (!api?.SelectDirectoryDialog || !api?.GenerateEvidenceReport) {
      notify('error', 'Per-host directory export requires the desktop runtime.');
      return;
    }
    try {
      const dir = await api.SelectDirectoryDialog('Select Folder for Per-Host Report Export');
      if (!dir) return;
      setCompiling(true);
      const res = await api.GenerateEvidenceReport(buildReportReq(true, dir));
      setCompiled(res);
      notify('success', `Exported ${res.writtenFiles?.length || 0} file(s) + manifest.sha256`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Batch export failed');
    } finally {
      setCompiling(false);
    }
  };

  const handleSaveDraft = async () => {
    const api = getApi();
    if (!api?.SaveReportDraft) return;
    try {
      const saved = await api.SaveReportDraft({
        ...draft,
        engagementId: activeEngagement?.id || draft.engagementId || '',
        includeTimeline,
        includeCleanupLedger: includeCleanup,
      });
      setDraft(saved);
      setDraftDirty(false);
      const rd = api.EvaluateReportReadiness ? await api.EvaluateReportReadiness(activeEngagement?.id || '') : null;
      if (rd) setReadiness(rd);
      onVaultChanged?.();
      notify('success', 'Report narrative draft saved to encrypted Vault.');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to save draft');
    }
  };

  const handleAutoDraft = async () => {
    const api = getApi();
    if (!api?.AutoDraftReportNarrative) return;
    try {
      const generated = await api.AutoDraftReportNarrative(activeEngagement?.id || '', draft.templateId || '');
      setDraft(generated);
      setDraftDirty(false);
      const rd = api.EvaluateReportReadiness ? await api.EvaluateReportReadiness(activeEngagement?.id || '') : null;
      if (rd) setReadiness(rd);
      onVaultChanged?.();
      notify('success', 'Generated draft narrative from scope and findings.');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Auto-draft failed');
    }
  };

  const selectFinding = (f: FindingItem) => {
    setSelectedFindingId(f.id);
    setEditingFinding({
      ...f,
      evidenceIds: [...(f.evidenceIds || [])],
      affectedHosts: [...(f.affectedHosts || [])],
      references: [...(f.references || [])],
      tags: [...(f.tags || [])],
    });
    setRefsText((f.references || []).join('\n'));
    setCvssMode(f.cvssVersion === '4.0' || (f.cvssVector || '').startsWith('CVSS:4.0') ? '4.0' : '3.1');
    setShowCvssCalc(false);
  };

  const startNewFinding = (tpl?: FindingItem) => {
    const now = new Date().toISOString();
    const fresh: FindingItem = tpl
      ? {
          ...tpl,
          id: `find-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          engagementId: activeEngagement?.id || '',
          hostId: activeHostId || '',
          status: 'draft',
          evidenceIds: [],
          affectedHosts: [],
          references: [...(tpl.references || [])],
          createdAt: now,
          updatedAt: now,
        }
      : {
          id: `find-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          engagementId: activeEngagement?.id || '',
          title: '',
          category: categories[0] || 'Web',
          severity: 'medium',
          status: 'draft',
          hostId: activeHostId || '',
          affectedHosts: [],
          description: '',
          impact: '',
          remediation: '',
          remediationVerify: '',
          remediationEffort: 'medium',
          cwe: '',
          cvss: '',
          cvssVersion: '4.0',
          cvssVector: '',
          mitreAttack: '',
          references: [],
          evidenceIds: [],
          createdAt: now,
          updatedAt: now,
        };
    selectFinding(fresh);
    setStage('findings');
  };

  const handleSaveFinding = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingFinding) return;
    const api = getApi();
    if (!api?.SaveFinding) return;
    if (!editingFinding.title.trim()) {
      notify('error', 'Finding title is required.');
      return;
    }
    const payload: FindingItem = {
      ...editingFinding,
      engagementId: activeEngagement?.id || editingFinding.engagementId || '',
      title: editingFinding.title.trim(),
      references: refsText.split('\n').map((s) => s.trim()).filter(Boolean),
      updatedAt: new Date().toISOString(),
    };
    try {
      await api.SaveFinding(payload);
      await refreshAll(activeEngagement?.id);
      setSelectedFindingId(payload.id);
      setEditingFinding(payload);
      onVaultChanged?.();
      notify('success', `Saved finding "${payload.title}"`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to save finding');
    }
  };

  const handleDeleteFinding = async (id: string) => {
    const api = getApi();
    if (!api?.DeleteFinding) return;
    try {
      await api.DeleteFinding(id);
      if (selectedFindingId === id) {
        setSelectedFindingId('');
        setEditingFinding(null);
      }
      await refreshAll(activeEngagement?.id);
      onVaultChanged?.();
      notify('success', 'Finding deleted.');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to delete finding');
    }
  };

  const attachPreparedImageToFinding = async (img: PreparedVaultImage, defaultTitle: string) => {
    const api = getApi();
    if (!api?.SaveEvidence || !editingFinding) return;
    try {
      const evId = `ev-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const item: EvidenceItem = {
        id: evId,
        engagementId: activeEngagement?.id || editingFinding.engagementId || '',
        findingId: editingFinding.id,
        hostId: editingFinding.hostId || activeHostId || '',
        category: editingFinding.category || categories[0] || 'Web',
        title: defaultTitle,
        type: 'image',
        content: '',
        imageDataBase64: img.base64,
        imageMimeType: img.mimeType,
        imageWidth: img.width,
        imageHeight: img.height,
        caption: defaultTitle,
        source: 'screenshot_paste',
        inReport: true,
        capturedAt: new Date().toISOString(),
      };
      await api.SaveEvidence(item);
      const nextIds = Array.from(new Set([...(editingFinding.evidenceIds || []), evId]));
      setEditingFinding({ ...editingFinding, evidenceIds: nextIds });
      if (findings.some((f) => f.id === editingFinding.id) && api.SaveFinding) {
        await api.SaveFinding({ ...editingFinding, evidenceIds: nextIds });
      }
      await refreshAll(activeEngagement?.id);
      onVaultChanged?.();
      notify('success', `Attached screenshot "${defaultTitle}"`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to attach screenshot');
    }
  };

  const attachBlobToFinding = async (blob: Blob, defaultTitle: string) => {
    try {
      const img = await prepareImageFileForVault(blob);
      await attachPreparedImageToFinding(img, defaultTitle);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to attach screenshot');
    }
  };

  const pickVaultImageViaNativeOrInput = async (
    dialogTitle: string,
    fallbackRef: React.RefObject<HTMLInputElement | null>,
    onPrepared: (img: PreparedVaultImage, fileName?: string) => void | Promise<void>
  ) => {
    const api = getApi();
    if (typeof api?.SelectImageFileForVault === 'function') {
      try {
        const picked = await api.SelectImageFileForVault(dialogTitle);
        if (!picked) return;
        const prepared = await normalizeSelectedVaultImage(picked);
        await onPrepared(prepared, picked.fileName);
      } catch (err: unknown) {
        notify('error', err instanceof Error ? err.message : 'Invalid image file');
      }
      return;
    }
    fallbackRef.current?.click();
  };

  const handleFindingPaste = async (e: React.ClipboardEvent) => {
    if (!editingFinding) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((it) => it.type.startsWith('image/'));
    if (!imgItem) return;
    const blob = imgItem.getAsFile();
    if (!blob) return;
    e.preventDefault();
    await attachBlobToFinding(blob, `${editingFinding.title || 'Finding'} Proof`);
  };

  const validEngagementIds = useMemo(
    () => new Set(engagements.map((e) => e.id)),
    [engagements]
  );

  const isOrphanedItem = useCallback(
    (itemEngId?: string) =>
      !activeEngagement && Boolean(itemEngId) && !validEngagementIds.has(itemEngId || ''),
    [activeEngagement, validEngagementIds]
  );

  const formatScopeCounts = useCallback(
    (targetEngId: string | null): string => {
      const inScope = (itemEngId?: string) =>
        targetEngId ? itemEngId === targetEngId : (!itemEngId || !validEngagementIds.has(itemEngId));
      const fCount = allFindings.filter((f) => inScope(f.engagementId)).length;
      const eCount = allEvidence.filter((ev) => inScope(ev.engagementId)).length;
      const parts: string[] = [];
      if (fCount > 0) parts.push(`${fCount} ${fCount === 1 ? 'finding' : 'findings'}`);
      if (eCount > 0) parts.push(`${eCount} ev`);
      return parts.length > 0 ? ` (${parts.join(' · ')})` : '';
    },
    [allFindings, allEvidence, validEngagementIds]
  );

  const handleCopyEvidenceContent = async (item: EvidenceItem) => {
    try {
      await navigator.clipboard.writeText(item.content || item.command || '');
      setCopiedEvId(item.id);
      setTimeout(() => setCopiedEvId(null), 1600);
    } catch {
      notify('error', 'Clipboard copy failed.');
    }
  };

  const handleSaveFindingAsTemplate = async () => {
    const api = getApi();
    if (!api?.SaveFindingTemplateToFile || !editingFinding) return;
    if (!editingFinding.title.trim()) {
      notify('error', 'Enter a finding title before saving as template.');
      return;
    }
    try {
      const now = new Date().toISOString();
      await api.SaveFindingTemplateToFile({
        ...editingFinding,
        id: `tpl-find-${Date.now()}`,
        engagementId: '',
        status: 'draft',
        evidenceIds: [],
        createdAt: now,
        updatedAt: now,
      });
      await refreshAll(activeEngagement?.id);
      notify('success', `Saved "${editingFinding.title.trim()}" to finding_templates.json`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to save template');
    }
  };

  const applyPreparedLogo = (prepared: PreparedVaultImage) => {
    setDraft((prev) => ({
      ...prev,
      logoBase64: prepared.base64,
      logoMimeType: prepared.mimeType,
      logoWidth: prepared.width,
      logoHeight: prepared.height,
    }));
    setDraftDirty(true);
    notify('success', 'Report logo loaded - click Save Draft to persist.');
  };

  const handleAttachLogoBlob = async (blob: Blob) => {
    try {
      const prepared = await prepareImageFileForVault(blob);
      applyPreparedLogo(prepared);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Invalid logo image');
    }
  };

  const resetEvidenceComposer = () => {
    setShotPending(null);
    setShotTitle('');
    setShotCommand('');
    setShotContentFormat('prose');
    setShotCodeLang('bash');
    setShotContent('');
    setShotCaption('');
    setShotHostId(activeHostId || '');
    setShotEngagementId(activeEngagement?.id || '');
    setShotFindingId('');
    setShotSeverity('medium');
    setShotCapturedLocal(toLocalDTInput());
    setShotPinTimeline(false);
    setShotInReport(true);
  };

  const editingEvDraftId = editingEvDraft?.id || '';
  useEffect(() => {
    if (!editingEvDraftId) return;
    editEvTitleRef.current?.focus();
  }, [editingEvDraftId]);

  useEffect(() => {
    if (!editingEvDraft) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !redactorState?.open) {
        e.preventDefault();
        setEditingEvDraft(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingEvDraft, redactorState?.open]);

  const openEditEvidenceModal = (item: EvidenceItem) => {
    setEditingEvDraft({
      id: item.id,
      title: item.title,
      command: item.command || '',
      contentFormat: isProseEvidence(item) ? 'prose' : 'code',
      codeLanguage: item.codeLanguage ?? '',
      content: item.content || '',
      caption: item.caption || '',
      hostId: item.hostId || '',
      engagementId:
        item.engagementId && validEngagementIds.has(item.engagementId) ? item.engagementId : (activeEngagement?.id || ''),
      findingId: item.findingId || '',
      category: item.category || categories[0] || 'Web',
      severity: item.severity || 'medium',
      capturedLocal: toLocalDTInput(item.capturedAt),
      pinToTimeline: Boolean(item.pinToTimeline),
      inReport: item.inReport !== false,
      pendingImage: item.imageDataBase64
        ? {
            base64: item.imageDataBase64,
            mimeType: item.imageMimeType || 'image/png',
            width: item.imageWidth || 0,
            height: item.imageHeight || 0,
          }
        : null,
      originalType: item.type,
      originalSource: item.source || 'report_studio',
      originalTags: item.tags,
    });
  };

  const handleStageScreenshotPrepared = (prepared: PreparedVaultImage) => {
    setShotPending(prepared);
    if (!shotTitle.trim()) {
      setShotTitle(`Screenshot ${new Date().toISOString().slice(11, 19)}`);
    }
    notify('success', 'Screenshot staged - add details, optionally redact, and save.');
  };

  const handleStageScreenshotBlob = async (blob: Blob) => {
    try {
      const prepared = await prepareImageFileForVault(blob);
      handleStageScreenshotPrepared(prepared);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Invalid screenshot');
    }
  };

  const handleStageEditScreenshotBlob = async (blob: Blob) => {
    try {
      const prepared = await prepareImageFileForVault(blob);
      setEditingEvDraft((prev) => (prev ? { ...prev, pendingImage: prepared } : prev));
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Invalid screenshot');
    }
  };

  const handleSaveEditingEvidence = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (redactorState?.open || !editingEvDraft) return;
    const api = getApi();
    if (!api?.SaveEvidence) return;
    const trimmedTitle = editingEvDraft.title.trim();
    const trimmedCmd = editingEvDraft.command.trim();
    const trimmedContent = editingEvDraft.content.trim();
    if (!trimmedTitle && !editingEvDraft.pendingImage && !trimmedContent && !trimmedCmd) {
      notify('error', 'Add a title, command, note/output, or attach a screenshot.');
      return;
    }
    const isImageOnly = Boolean(editingEvDraft.pendingImage) && !trimmedContent && !trimmedCmd;
    try {
      const updated: EvidenceItem = {
        id: editingEvDraft.id,
        engagementId: editingEvDraft.engagementId,
        findingId: editingEvDraft.findingId || undefined,
        hostId: editingEvDraft.hostId || undefined,
        category: editingEvDraft.category || categories[0] || 'Web',
        title: trimmedTitle || (isImageOnly ? 'Captured Screenshot' : 'Evidence Note'),
        type: editingEvDraft.originalType === 'table' ? 'table' : (isImageOnly ? 'image' : 'text'),
        command: trimmedCmd || undefined,
        contentFormat: editingEvDraft.contentFormat,
        codeLanguage: editingEvDraft.contentFormat === 'code' ? (editingEvDraft.codeLanguage || undefined) : undefined,
        content: trimmedContent,
        imageDataBase64: editingEvDraft.pendingImage?.base64 || undefined,
        imageMimeType: editingEvDraft.pendingImage?.mimeType || undefined,
        imageWidth: editingEvDraft.pendingImage?.width || undefined,
        imageHeight: editingEvDraft.pendingImage?.height || undefined,
        caption: editingEvDraft.caption.trim() || (editingEvDraft.pendingImage ? trimmedTitle : undefined),
        severity: editingEvDraft.severity,
        source: editingEvDraft.originalSource,
        inReport: editingEvDraft.inReport,
        pinToTimeline: editingEvDraft.pinToTimeline,
        capturedAt: fromLocalDTInput(editingEvDraft.capturedLocal),
        tags: editingEvDraft.originalTags,
      };
      await api.SaveEvidence(updated);
      setEditingEvDraft(null);
      await refreshAll(activeEngagement?.id);
      onVaultChanged?.();
      notify('success', `Updated evidence "${updated.title}".`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to update evidence');
    }
  };

  const handleSaveComposerEvidence = async () => {
    const api = getApi();
    if (!api?.SaveEvidence) return;
    const trimmedTitle = shotTitle.trim();
    const trimmedCmd = shotCommand.trim();
    const trimmedContent = shotContent.trim();
    if (!trimmedTitle && !shotPending && !trimmedContent && !trimmedCmd) {
      notify('error', 'Add a title, command, note/output, or paste a screenshot.');
      return;
    }
    const isImageOnly = Boolean(shotPending) && !trimmedContent && !trimmedCmd;
    try {
      const item: EvidenceItem = {
        id: `ev-${isImageOnly ? 'img-' : ''}${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        engagementId: shotEngagementId,
        findingId: shotFindingId || undefined,
        hostId: shotHostId || undefined,
        category: shotCategory || categories[0] || 'Web',
        title: trimmedTitle || (isImageOnly ? 'Captured Screenshot' : 'Evidence Note'),
        type: isImageOnly ? 'image' : 'text',
        command: trimmedCmd || undefined,
        contentFormat: shotContentFormat,
        codeLanguage: shotContentFormat === 'code' ? (shotCodeLang || undefined) : undefined,
        content: trimmedContent,
        imageDataBase64: shotPending?.base64 || undefined,
        imageMimeType: shotPending?.mimeType || undefined,
        imageWidth: shotPending?.width || undefined,
        imageHeight: shotPending?.height || undefined,
        caption: shotCaption.trim() || (shotPending ? trimmedTitle : undefined),
        severity: shotSeverity,
        source: isImageOnly ? 'screenshot_paste' : 'report_studio',
        inReport: shotInReport,
        pinToTimeline: shotPinTimeline,
        capturedAt: fromLocalDTInput(shotCapturedLocal),
      };
      await api.SaveEvidence(item);
      resetEvidenceComposer();
      await refreshAll(activeEngagement?.id);
      onVaultChanged?.();
      notify('success', `Saved evidence "${item.title}".`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to save evidence');
    }
  };

  const handleRedactComposerSelection = () => {
    const el = evContentRef.current;
    if (!el || el.selectionStart === el.selectionEnd) {
      notify('error', 'Select sensitive text in Content before clicking Redact.');
      return;
    }
    setShotContent(`${shotContent.slice(0, el.selectionStart)}[REDACTED]${shotContent.slice(el.selectionEnd)}`);
  };

  const handlePromoteEvidence = async (evId: string) => {
    const api = getApi();
    if (!api?.PromoteEvidenceToFinding && !api?.PromoteEvidencesToFinding) return;
    try {
      const promoted = api.PromoteEvidencesToFinding
        ? await api.PromoteEvidencesToFinding([evId], '')
        : await api.PromoteEvidenceToFinding?.(evId, '');
      if (!promoted) return;
      setSelectedEvIds((prev) => prev.filter((id) => id !== evId));
      await refreshAll(activeEngagement?.id);
      selectFinding(promoted);
      setStage('findings');
      onVaultChanged?.();
      notify('success', `Promoted evidence to Finding "${promoted.title}"`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Promote failed');
    }
  };

  const handleBuildFindingFromSelected = async () => {
    const api = getApi();
    if (selectedEvIds.length === 0) return;
    if (!api?.PromoteEvidencesToFinding && !api?.PromoteEvidenceToFinding) return;
    try {
      const promoted = api.PromoteEvidencesToFinding
        ? await api.PromoteEvidencesToFinding(selectedEvIds, bulkTemplateId)
        : await api.PromoteEvidenceToFinding?.(selectedEvIds[0], bulkTemplateId);
      if (!promoted) return;
      setSelectedEvIds([]);
      setBulkTemplateId('');
      await refreshAll(activeEngagement?.id);
      selectFinding(promoted);
      setStage('findings');
      onVaultChanged?.();
      notify('success', `Built Finding "${promoted.title}" from ${promoted.evidenceIds?.length || 1} evidence item(s).`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to build finding from evidence');
    }
  };

  const handleAttachSelectedToFinding = async () => {
    const api = getApi();
    if (!bulkTargetFindingId || selectedEvIds.length === 0 || !api?.AttachEvidencesToFinding) return;
    try {
      const updated = await api.AttachEvidencesToFinding(bulkTargetFindingId, selectedEvIds);
      const count = selectedEvIds.length;
      setSelectedEvIds([]);
      setBulkTargetFindingId('');
      await refreshAll(activeEngagement?.id);
      selectFinding(updated);
      onVaultChanged?.();
      notify('success', `Attached ${count} evidence item(s) to "${updated.title}".`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to attach evidence to finding');
    }
  };

  const moveAttachedEvidence = (idx: number, delta: -1 | 1) => {
    if (!editingFinding) return;
    const ids = [...(editingFinding.evidenceIds || [])];
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= ids.length) return;
    const tmp = ids[idx];
    ids[idx] = ids[targetIdx];
    ids[targetIdx] = tmp;
    setEditingFinding({ ...editingFinding, evidenceIds: ids });
  };

  const handleToggleEvInReport = async (item: EvidenceItem) => {
    const api = getApi();
    if (!api?.SaveEvidence) return;
    try {
      await api.SaveEvidence({ ...item, inReport: !item.inReport });
      await refreshAll(activeEngagement?.id);
      onVaultChanged?.();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Toggle failed');
    }
  };

  const handleOpenRedactorForEvidence = (item: EvidenceItem) => {
    if (!item.imageDataBase64) return;
    setRedactorState({
      open: true,
      title: `Redact: ${item.title}`,
      caption: item.caption || '',
      base64: item.imageDataBase64,
      mimeType: item.imageMimeType || 'image/png',
      onApply: async (res) => {
        const api = getApi();
        setRedactorState(null);
        if (!api?.SaveEvidence) return;
        try {
          await api.SaveEvidence({
            ...item,
            imageDataBase64: res.base64,
            imageMimeType: res.mimeType,
            imageWidth: res.width,
            imageHeight: res.height,
            caption: res.caption || item.caption,
          });
          await refreshAll(activeEngagement?.id);
          onVaultChanged?.();
          notify('success', `Redacted screenshot "${item.title}" saved.`);
        } catch (err: unknown) {
          notify('error', err instanceof Error ? err.message : 'Failed to save redacted screenshot');
        }
      },
    });
  };

  const handleAddTimeline = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getApi();
    if (!api?.SaveTimelineEntry || !tlTitle.trim()) return;
    try {
      await api.SaveTimelineEntry({
        id: '',
        engagementId: activeEngagement?.id || '',
        timestamp: new Date().toISOString(),
        kind: tlKind,
        title: tlTitle.trim(),
        details: tlDetails.trim(),
        hostId: tlHostId || undefined,
      });
      setTlTitle('');
      setTlDetails('');
      await refreshAll(activeEngagement?.id);
      onVaultChanged?.();
      notify('success', 'Timeline entry logged.');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to log timeline entry');
    }
  };

  const handleAddCleanup = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getApi();
    if (!api?.SaveCleanupItem || (!clLocation.trim() && !clDesc.trim())) return;
    try {
      await api.SaveCleanupItem({
        id: '',
        engagementId: activeEngagement?.id || '',
        hostId: clHostId || undefined,
        category: clCategory,
        location: clLocation.trim(),
        description: clDesc.trim(),
        revertCommand: clRevert.trim(),
        status: 'open',
        createdAt: new Date().toISOString(),
      });
      setClLocation('');
      setClDesc('');
      setClRevert('');
      await refreshAll(activeEngagement?.id);
      onVaultChanged?.();
      notify('success', 'Cleanup item added to ledger.');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to add cleanup item');
    }
  };

  const handleUpdateCleanupStatus = async (item: CleanupItem, status: 'open' | 'reverted' | 'accepted') => {
    const api = getApi();
    if (!api?.SaveCleanupItem) return;
    try {
      await api.SaveCleanupItem({ ...item, status });
      await refreshAll(activeEngagement?.id);
      onVaultChanged?.();
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to update cleanup item');
    }
  };

  const handleJumpToIssue = (issue: ReportReadinessIssue) => {
    if (issue.targetType === 'cleanup') {
      setStage('timeline');
    } else if (issue.targetType === 'finding' && issue.targetId) {
      const target = findings.find((f) => f.id === issue.targetId);
      if (target) selectFinding(target);
      setStage('findings');
    } else if (issue.targetType === 'evidence') {
      setStage('evidence');
    } else {
      setStage('overview');
    }
  };

  const filteredFindings = useMemo(() => {
    const q = findingSearch.trim().toLowerCase();
    return findings.filter((f) => {
      if (findingSevFilter !== 'all' && f.severity !== findingSevFilter) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        (f.description || '').toLowerCase().includes(q) ||
        (f.cwe || '').toLowerCase().includes(q) ||
        (f.cve || '').toLowerCase().includes(q)
      );
    });
  }, [findings, findingSearch, findingSevFilter]);

  const isEvidenceLinked = useCallback(
    (ev: EvidenceItem) => Boolean(ev.findingId) || findings.some((f) => f.evidenceIds?.includes(ev.id)),
    [findings]
  );

  const unlinkedCount = useMemo(
    () => evidence.filter((ev) => !isEvidenceLinked(ev)).length,
    [evidence, isEvidenceLinked]
  );

  const filteredEvidence = useMemo(() => {
    return evidence.filter((ev) => {
      const linked = isEvidenceLinked(ev);
      const effectiveFormat = isProseEvidence(ev) ? 'prose' : 'code';
      if (evHostFilter === 'no-host' && ev.hostId) return false;
      if (evHostFilter !== 'all' && evHostFilter !== 'no-host' && ev.hostId !== evHostFilter) return false;
      if (evFilter === 'unlinked' && linked) return false;
      if (evFilter === 'linked' && !linked) return false;
      if (evFilter === 'code' && (ev.type === 'table' || effectiveFormat !== 'code')) return false;
      if (evFilter === 'prose' && effectiveFormat !== 'prose') return false;
      if (evFilter === 'images' && ev.type !== 'image' && !ev.imageDataBase64) return false;
      if (evFilter === 'internal' && ev.inReport) return false;
      return true;
    });
  }, [evidence, evFilter, evHostFilter, isEvidenceLinked]);

  const combinedTimelineRows = useMemo(() => {
    const pinnedIds = new Set(timeline.map((t) => t.id));
    const rows: Array<{
      id: string;
      timestamp: string;
      kind: string;
      title: string;
      details?: string;
      hostId?: string;
      auto?: boolean;
      isEvidenceMirror?: boolean;
      sourceEvidence?: EvidenceItem;
    }> = timeline.map((te) => ({
      id: te.id,
      timestamp: te.timestamp,
      kind: te.kind,
      title: te.title,
      details: te.details,
      hostId: te.hostId,
      auto: te.auto,
    }));
    if (showEvidenceInTimeline) {
      for (const ev of evidence) {
        if (pinnedIds.has(`tl-ev-${ev.id}`)) continue;
        rows.push({
          id: `ev-mirror-${ev.id}`,
          timestamp: ev.capturedAt,
          kind: 'evidence',
          title: ev.title,
          details: ev.command || (ev.contentFormat === 'prose' ? ev.content.slice(0, 120) : ''),
          hostId: ev.hostId,
          isEvidenceMirror: true,
          sourceEvidence: ev,
        });
      }
    }
    rows.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return rows;
  }, [timeline, evidence, showEvidenceInTimeline]);

  const score = readiness?.score ?? 100;
  const openCleanupCount = cleanupItems.filter((c) => c.status === 'open').length;

  return (
    <div className="report-studio-shell">
      {/* Top Command Deck */}
      <header className="report-studio-header">
        <div className="report-studio-brand">
          <span className="cyber-hazard-stripes">///</span>
          <div>
            <div className="report-studio-title">
              <CyberIcon name="file" size={14} /> REPORT STUDIO
            </div>
            <div className="report-studio-kicker">
              FINDINGS · SCREENSHOTS · TIMELINE · CLEANUP · DELIVERABLES
            </div>
          </div>
        </div>

        <div className="report-studio-controls">
          <select
            aria-label="Report Studio Engagement"
            className="cyber-hud-select report-studio-eng-select"
            value={activeEngagement?.id || ''}
            onChange={async (e) => {
              const api = getApi();
              const nextId = e.target.value;
              if (api?.SetActiveEngagement) {
                await api.SetActiveEngagement(nextId || 'none');
              }
              setEvHostFilter('all');
              await refreshAll(nextId);
            }}
          >
            <option value="">Global / No Engagement{formatScopeCounts(null)}</option>
            {engagements.map((eng) => (
              <option key={eng.id} value={eng.id}>
                {eng.name}{formatScopeCounts(eng.id)}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`report-studio-readiness-chip ${readiness && !readiness.ready ? 'blocked' : score >= 85 ? 'ok' : 'warn'}`}
            onClick={() => setStage('overview')}
            title="View preflight readiness checklist"
          >
            <span className={`status-led led-sm ${readiness && !readiness.ready ? 'led-red' : score >= 85 ? 'led-green' : 'led-amber'}`} />
            <span>{score}% READY</span>
            {readiness && readiness.errorCount > 0 && <span>· {readiness.errorCount} ERR</span>}
          </button>

          <button type="button" className="cyber-hud-btn btn-sm btn-primary" onClick={() => void handleQuickExport('docx')}>
            <CyberIcon name="download" size={12} /> DOCX
          </button>
          <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleQuickExport('html')}>
            <CyberIcon name="globe" size={12} /> HTML / PDF
          </button>
          <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleQuickExport('markdown')}>
            <CyberIcon name="file" size={12} /> MD
          </button>
        </div>
      </header>

      {/* Stage Navigation Bar (Evidence-First Pentest Workflow) */}
      <nav className="report-studio-tabs" role="tablist" aria-label="Report Studio Stages">
        {(
          [
            { id: 'evidence', label: `1 · EVIDENCE INBOX (${unlinkedCount} NEW)`, icon: 'shield' },
            { id: 'findings', label: `2 · FINDINGS (${findings.length})`, icon: 'target' },
            { id: 'timeline', label: `3 · TIMELINE & CLEANUP (${openCleanupCount} OPEN)`, icon: 'clock' },
            { id: 'overview', label: '4 · OVERVIEW & NARRATIVE', icon: 'chart' },
            { id: 'export', label: '5 · PREVIEW & EXPORT', icon: 'download' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={stage === tab.id}
            className={`report-studio-tab ${stage === tab.id ? 'active' : ''}`}
            onClick={() => setStage(tab.id)}
          >
            <CyberIcon name={tab.icon} size={12} />
            <span>{tab.label}</span>
          </button>
        ))}
        {onOpenFileManager && (
          <button type="button" className="cyber-hud-btn btn-sm report-studio-tab-right" onClick={onOpenFileManager}>
            <CyberIcon name="folder" size={12} /> Templates
          </button>
        )}
      </nav>

      {toast && (
        <div className={`report-studio-toast ${toast.kind}`} role="status">
          <CyberIcon name={toast.kind === 'error' ? 'warning' : 'check'} size={13} />
          <span>{toast.text}</span>
        </div>
      )}

      {/* Workspace Body */}
      <main className="report-studio-body">
        {/* STAGE 1: OVERVIEW & READINESS */}
        {stage === 'overview' && (
          <div className="report-studio-overview-grid">
            <section className="report-studio-card">
              <div className="report-studio-card-head">
                <h4><CyberIcon name="check" size={13} /> PREFLIGHT READINESS AUDIT</h4>
                <span className="report-studio-meta">{readiness?.ready ? 'DELIVERY READY' : 'ACTION REQUIRED'}</span>
              </div>
              <div className="report-studio-meter">
                <div className="report-studio-meter-fill" style={{ width: `${Math.max(4, score)}%` }} />
              </div>
              <div className="report-studio-kpi-row">
                <div><strong>{readiness?.totalFindings ?? findings.length}</strong><span>Findings</span></div>
                <div><strong>{readiness?.draftFindings ?? 0}</strong><span>Draft</span></div>
                <div><strong>{readiness?.totalEvidence ?? evidence.length}</strong><span>Proofs</span></div>
                <div><strong className={openCleanupCount > 0 ? 'txt-danger' : ''}>{openCleanupCount}</strong><span>Open Cleanup</span></div>
              </div>
              <div className="report-studio-issue-list">
                {!readiness || readiness.issues.length === 0 ? (
                  <div className="report-studio-empty">
                    <CyberIcon name="check" size={14} /> Zero gaps detected - ready to export.
                  </div>
                ) : (
                  readiness.issues.map((issue) => (
                    <button
                      key={issue.id}
                      type="button"
                      className={`report-studio-issue ${issue.severity}`}
                      onClick={() => handleJumpToIssue(issue)}
                    >
                      <CyberIcon name={issue.severity === 'error' ? 'warning' : issue.severity === 'warning' ? 'flag' : 'bolt'} size={12} />
                      <div className="report-studio-issue-text">
                        <strong>{issue.title}</strong>
                        <span>{issue.detail}</span>
                      </div>
                      <CyberIcon name="arrow-right" size={12} />
                    </button>
                  ))
                )}
              </div>
            </section>

            <section className="report-studio-card">
              <div className="report-studio-card-head">
                <h4><CyberIcon name="edit" size={13} /> ENGAGEMENT NARRATIVE DRAFT</h4>
                <div className="report-studio-inline-actions">
                  <select
                    aria-label="Narrative Template"
                    className="cyber-hud-select report-studio-compact-select"
                    value={draft.templateId || ''}
                    onChange={(e) => {
                      setDraft({ ...draft, templateId: e.target.value });
                      setDraftDirty(true);
                    }}
                  >
                    <option value="">Template Default...</option>
                    {reportTemplates.map((rt) => (
                      <option key={rt.id} value={rt.id}>{rt.name}</option>
                    ))}
                  </select>
                  <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleAutoDraft()}>
                    <CyberIcon name="bolt" size={12} /> Auto-Draft
                  </button>
                  <button type="button" className="cyber-hud-btn btn-sm btn-primary" onClick={() => void handleSaveDraft()}>
                    <CyberIcon name="save" size={12} /> {draftDirty ? 'Save Draft *' : 'Save Draft'}
                  </button>
                </div>
              </div>

              <div className="report-studio-form-grid">
                <label>
                  <span>Report Title</span>
                  <input className="cyber-hud-input" value={draft.title || ''} onChange={(e) => { setDraft({ ...draft, title: e.target.value }); setDraftDirty(true); }} placeholder="Penetration Test Report" />
                </label>
                <label>
                  <span>Client Name</span>
                  <input className="cyber-hud-input" value={draft.clientName || ''} onChange={(e) => { setDraft({ ...draft, clientName: e.target.value }); setDraftDirty(true); }} placeholder={activeEngagement?.name || 'Client Org'} />
                </label>
                <label>
                  <span>Lead Author</span>
                  <input className="cyber-hud-input" value={draft.author || ''} onChange={(e) => { setDraft({ ...draft, author: e.target.value }); setDraftDirty(true); }} placeholder="Security Assessment Team" />
                </label>
                <label>
                  <span>Classification</span>
                  <input className="cyber-hud-input" value={draft.classification || ''} onChange={(e) => { setDraft({ ...draft, classification: e.target.value }); setDraftDirty(true); }} />
                </label>
                <label>
                  <span>Assessment Type</span>
                  <select className="cyber-hud-select" value={draft.assessmentType || 'grey-box'} onChange={(e) => { setDraft({ ...draft, assessmentType: e.target.value }); setDraftDirty(true); }}>
                    <option value="black-box">Black-Box</option>
                    <option value="grey-box">Grey-Box</option>
                    <option value="white-box">White-Box</option>
                    <option value="assumed-breach">Assumed Breach</option>
                  </select>
                </label>
                <label>
                  <span>Overall Risk Rating</span>
                  <select className="cyber-hud-select" value={draft.overallRiskRating || ''} onChange={(e) => { setDraft({ ...draft, overallRiskRating: e.target.value }); setDraftDirty(true); }}>
                    <option value="">Auto-Derive from Findings</option>
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                    <option value="INFORMATIONAL">INFORMATIONAL</option>
                  </select>
                </label>
              </div>

              <label className="report-studio-field">
                <span>Executive Summary (plain language for leadership)</span>
                <textarea className="cyber-hud-input" rows={4} value={draft.executiveSummary || ''} onChange={(e) => { setDraft({ ...draft, executiveSummary: e.target.value }); setDraftDirty(true); }} />
              </label>
              <label className="report-studio-field">
                <span>Business Impact</span>
                <textarea className="cyber-hud-input" rows={2} value={draft.businessImpact || ''} onChange={(e) => { setDraft({ ...draft, businessImpact: e.target.value }); setDraftDirty(true); }} />
              </label>
              <div className="report-studio-two-col">
                <label className="report-studio-field">
                  <span>In-Scope Notes</span>
                  <textarea className="cyber-hud-input font-mono" rows={2} value={draft.scopeNotes || ''} onChange={(e) => { setDraft({ ...draft, scopeNotes: e.target.value }); setDraftDirty(true); }} />
                </label>
                <label className="report-studio-field">
                  <span>Out-of-Scope Notes</span>
                  <textarea className="cyber-hud-input font-mono" rows={2} value={draft.outOfScopeNotes || ''} onChange={(e) => { setDraft({ ...draft, outOfScopeNotes: e.target.value }); setDraftDirty(true); }} />
                </label>
              </div>
              <label className="report-studio-field">
                <span>Methodology</span>
                <textarea className="cyber-hud-input" rows={2} value={draft.methodologyText || ''} onChange={(e) => { setDraft({ ...draft, methodologyText: e.target.value }); setDraftDirty(true); }} />
              </label>
              <label className="report-studio-field">
                <span>Attack Narrative</span>
                <textarea className="cyber-hud-input" rows={2} value={draft.attackNarrative || ''} onChange={(e) => { setDraft({ ...draft, attackNarrative: e.target.value }); setDraftDirty(true); }} />
              </label>
              <label className="report-studio-field">
                <span>Conclusion &amp; Remediation Roadmap</span>
                <textarea className="cyber-hud-input" rows={3} value={draft.conclusionText || ''} onChange={(e) => { setDraft({ ...draft, conclusionText: e.target.value }); setDraftDirty(true); }} />
              </label>

              {/* Report Branding (Logo + Colors) */}
              <div
                className="report-studio-branding-box"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = Array.from(e.dataTransfer.files).find((x) => x.type.startsWith('image/'));
                  if (f) void handleAttachLogoBlob(f);
                }}
              >
                <div className="report-studio-card-head">
                  <h4><CyberIcon name="upload" size={12} /> REPORT BRANDING (LOGO &amp; COLORS)</h4>
                  <div className="report-studio-inline-actions">
                    <input
                      ref={logoFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/gif,image/webp"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleAttachLogoBlob(f);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => void pickVaultImageViaNativeOrInput('Select Report Logo', logoFileInputRef, (img) => applyPreparedLogo(img))}
                    >
                      <CyberIcon name="upload" size={11} /> Upload Logo
                    </button>
                    {draft.logoBase64 && (
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        onClick={() => {
                          setDraft((prev) => ({
                            ...prev,
                            logoBase64: '',
                            logoMimeType: '',
                            logoWidth: 0,
                            logoHeight: 0,
                          }));
                          setDraftDirty(true);
                        }}
                      >
                        <CyberIcon name="trash" size={11} /> Remove Logo
                      </button>
                    )}
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => {
                        setDraft((prev) => ({
                          ...prev,
                          brandPrimaryColor: '',
                          brandAccentColor: '',
                        }));
                        setDraftDirty(true);
                      }}
                    >
                      Reset Branding
                    </button>
                  </div>
                </div>

                {draft.logoBase64 ? (
                  <div className="report-studio-logo-preview">
                    <img
                      src={`data:${draft.logoMimeType || 'image/png'};base64,${draft.logoBase64}`}
                      alt="Report logo preview"
                    />
                    <span className="report-studio-meta font-mono">
                      {draft.logoWidth && draft.logoHeight ? `${draft.logoWidth}x${draft.logoHeight} px` : 'Custom Logo Ready'}
                    </span>
                  </div>
                ) : (
                  <div className="report-studio-meta">
                    Drop a PNG/JPEG/WebP logo here or click Upload Logo (embedded on Word cover page, HTML header, and Markdown assets).
                  </div>
                )}

                <div className="report-studio-two-col">
                  <label className="report-studio-field">
                    <span>Primary Color (Headings &amp; Table Headers)</span>
                    <div className="report-studio-color-row">
                      <input
                        type="color"
                        aria-label="Brand Primary Color"
                        className="report-studio-color-swatch"
                        value={/^#[0-9a-fA-F]{6}$/.test(draft.brandPrimaryColor || '') ? draft.brandPrimaryColor : '#0F172A'}
                        onChange={(e) => {
                          setDraft((prev) => ({ ...prev, brandPrimaryColor: e.target.value.toUpperCase() }));
                          setDraftDirty(true);
                        }}
                      />
                      <input
                        type="text"
                        aria-label="Brand Primary Hex"
                        className="cyber-hud-input font-mono"
                        placeholder="#0F172A"
                        value={draft.brandPrimaryColor || ''}
                        onChange={(e) => {
                          setDraft((prev) => ({ ...prev, brandPrimaryColor: e.target.value }));
                          setDraftDirty(true);
                        }}
                      />
                    </div>
                  </label>
                  <label className="report-studio-field">
                    <span>Accent Color (Rails, Highlights &amp; Links)</span>
                    <div className="report-studio-color-row">
                      <input
                        type="color"
                        aria-label="Brand Accent Color"
                        className="report-studio-color-swatch"
                        value={/^#[0-9a-fA-F]{6}$/.test(draft.brandAccentColor || '') ? draft.brandAccentColor : '#0284C7'}
                        onChange={(e) => {
                          setDraft((prev) => ({ ...prev, brandAccentColor: e.target.value.toUpperCase() }));
                          setDraftDirty(true);
                        }}
                      />
                      <input
                        type="text"
                        aria-label="Brand Accent Hex"
                        className="cyber-hud-input font-mono"
                        placeholder="#0284C7"
                        value={draft.brandAccentColor || ''}
                        onChange={(e) => {
                          setDraft((prev) => ({ ...prev, brandAccentColor: e.target.value }));
                          setDraftDirty(true);
                        }}
                      />
                    </div>
                  </label>
                </div>

                <div className="report-studio-inline-actions">
                  <span className="report-studio-meta">Presets:</span>
                  {BRAND_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => {
                        setDraft((prev) => ({
                          ...prev,
                          brandPrimaryColor: preset.primary,
                          brandAccentColor: preset.accent,
                        }));
                        setDraftDirty(true);
                      }}
                    >
                      <span
                        className="report-studio-preset-dot"
                        style={{ background: preset.accent, borderColor: preset.primary }}
                      />
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* STAGE 2: FINDINGS MASTER-DETAIL */}
        {stage === 'findings' && (
          <div className="report-studio-split">
            <aside className="report-studio-list-pane">
              <div className="report-studio-inline-actions">
                <button type="button" className="cyber-hud-btn btn-sm btn-primary" onClick={() => startNewFinding()}>
                  <CyberIcon name="plus" size={12} /> New Finding
                </button>
                <select
                  aria-label="Create Finding from Template"
                  className="cyber-hud-select report-studio-compact-select"
                  defaultValue=""
                  onChange={(e) => {
                    const tpl = findingTemplates.find((t) => t.id === e.target.value);
                    if (tpl) startNewFinding(tpl);
                    e.target.value = '';
                  }}
                >
                  <option value="" disabled>Template...</option>
                  {findingTemplates.map((t) => (
                    <option key={t.id} value={t.id}>[{t.severity.toUpperCase()}] {t.title}</option>
                  ))}
                </select>
              </div>

              <div className="report-studio-inline-actions">
                <input
                  type="text"
                  className="cyber-hud-input"
                  placeholder="Search findings..."
                  value={findingSearch}
                  onChange={(e) => setFindingSearch(e.target.value)}
                />
                <select className="cyber-hud-select report-studio-compact-select" value={findingSevFilter} onChange={(e) => setFindingSevFilter(e.target.value)}>
                  <option value="all">All</option>
                  <option value="critical">Crit</option>
                  <option value="high">High</option>
                  <option value="medium">Med</option>
                  <option value="low">Low</option>
                  <option value="info">Info</option>
                </select>
              </div>

              <div className="report-studio-finding-list">
                {filteredFindings.length === 0 ? (
                  <div className="report-studio-empty">No findings yet. Create one or promote an evidence artifact.</div>
                ) : (
                  filteredFindings.map((f) => {
                    const evCount = evidence.filter((e) => e.findingId === f.id || f.evidenceIds?.includes(e.id)).length;
                    const shotCount = evidence.filter((e) => e.type === 'image' && (e.findingId === f.id || f.evidenceIds?.includes(e.id))).length;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        className={`report-studio-finding-row ${severityClass(f.severity)} ${selectedFindingId === f.id ? 'active' : ''}`}
                        onClick={() => selectFinding(f)}
                      >
                        <div className="report-studio-finding-row-top">
                          <span className={`report-sev-badge ${severityClass(f.severity)}`}>
                            <span className="status-led led-sm" style={{ color: 'currentColor' }} />
                            {f.severity.toUpperCase()}
                          </span>
                          <div className="report-studio-inline-actions">
                            {isOrphanedItem(f.engagementId) && <span className="report-studio-orphan-pill">ORPHANED</span>}
                            <span className="report-studio-meta">{f.status.toUpperCase()}</span>
                          </div>
                        </div>
                        <strong>{f.title}</strong>
                        <div className="report-studio-meta">
                          {f.cvss ? `CVSS ${f.cvss}` : 'No CVSS'} · {evCount} proof{evCount === 1 ? '' : 's'}{shotCount > 0 ? ` (${shotCount} img)` : ''}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>

            <section className="report-studio-editor-pane" onPaste={(e) => void handleFindingPaste(e)}>
              {!editingFinding ? (
                <div className="report-studio-empty-lg">
                  <CyberIcon name="target" size={24} />
                  <span>Select a finding on the left or click &quot;New Finding&quot;.</span>
                </div>
              ) : (
                <form className="report-studio-form" onSubmit={(e) => void handleSaveFinding(e)}>
                  <div className="report-studio-card-head">
                    <h4>{findings.some((f) => f.id === editingFinding.id) ? 'EDIT FINDING' : 'NEW FINDING'}</h4>
                    <div className="report-studio-inline-actions">
                      {findings.some((f) => f.id === editingFinding.id) && (
                        <button type="button" className="cyber-hud-btn btn-sm btn-danger" onClick={() => void handleDeleteFinding(editingFinding.id)}>
                          <CyberIcon name="trash" size={12} /> Delete
                        </button>
                      )}
                      <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleSaveFindingAsTemplate()}>
                        <CyberIcon name="file" size={12} /> Save as Template
                      </button>
                      <button type="submit" className="cyber-hud-btn btn-sm btn-primary">
                        <CyberIcon name="save" size={12} /> Save Finding
                      </button>
                    </div>
                  </div>

                  <div className="report-studio-form-grid">
                    <label style={{ gridColumn: 'span 2' }}>
                      <span>Finding Title</span>
                      <input className="cyber-hud-input" required value={editingFinding.title} onChange={(e) => setEditingFinding({ ...editingFinding, title: e.target.value })} placeholder="e.g. SQL Injection in Login Enables Auth Bypass" />
                    </label>
                    <label>
                      <span>Category</span>
                      <select className="cyber-hud-select" value={editingFinding.category} onChange={(e) => setEditingFinding({ ...editingFinding, category: e.target.value })}>
                        {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>Severity</span>
                      <select className="cyber-hud-select" value={editingFinding.severity} onChange={(e) => setEditingFinding({ ...editingFinding, severity: e.target.value as EvidenceSeverity })}>
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                        <option value="info">Info</option>
                      </select>
                    </label>
                    <label>
                      <span>Status</span>
                      <select className="cyber-hud-select" value={editingFinding.status} onChange={(e) => setEditingFinding({ ...editingFinding, status: e.target.value as FindingStatus })}>
                        <option value="draft">Draft</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="reported">Reported</option>
                        <option value="remediated">Remediated</option>
                      </select>
                    </label>
                    <label>
                      <span>Remediation Effort</span>
                      <select className="cyber-hud-select" value={editingFinding.remediationEffort || 'medium'} onChange={(e) => setEditingFinding({ ...editingFinding, remediationEffort: e.target.value })}>
                        <option value="low">Low (hours-2d)</option>
                        <option value="medium">Medium (1-2w)</option>
                        <option value="high">High (sprint+)</option>
                      </select>
                    </label>
                    <label>
                      <span>Engagement</span>
                      <select
                        aria-label="Finding Engagement"
                        className="cyber-hud-select"
                        value={editingFinding.engagementId && validEngagementIds.has(editingFinding.engagementId) ? editingFinding.engagementId : ''}
                        onChange={(e) => setEditingFinding({ ...editingFinding, engagementId: e.target.value })}
                      >
                        <option value="">Global / No Engagement</option>
                        {engagements.map((eng) => <option key={eng.id} value={eng.id}>{eng.name}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>Primary Host</span>
                      <select className="cyber-hud-select" value={editingFinding.hostId || ''} onChange={(e) => setEditingFinding({ ...editingFinding, hostId: e.target.value })}>
                        <option value="">Engagement-Wide</option>
                        {hosts.map((h) => <option key={h.id} value={h.id}>{h.label} {h.address ? `(${h.address})` : ''}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>CVE</span>
                      <input className="cyber-hud-input font-mono" value={editingFinding.cve || ''} onChange={(e) => setEditingFinding({ ...editingFinding, cve: e.target.value })} placeholder="CVE-2026-XXXXX" />
                    </label>
                    <label>
                      <span>CWE</span>
                      <div className="report-studio-inline-input">
                        <input className="cyber-hud-input font-mono" value={editingFinding.cwe || ''} onChange={(e) => setEditingFinding({ ...editingFinding, cwe: e.target.value })} placeholder="CWE-89" />
                        <select className="cyber-hud-select report-studio-preset-pick" value="" onChange={(e) => { if (e.target.value) setEditingFinding({ ...editingFinding, cwe: e.target.value.split(' ')[0] }); }}>
                          <option value="">+</option>
                          {COMMON_CWE_PRESETS.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                    </label>
                    <label style={{ gridColumn: 'span 2' }}>
                      <span>MITRE ATT&amp;CK</span>
                      <div className="report-studio-inline-input">
                        <input className="cyber-hud-input font-mono" value={editingFinding.mitreAttack || ''} onChange={(e) => setEditingFinding({ ...editingFinding, mitreAttack: e.target.value })} placeholder="T1190 - Exploit Public-Facing Application" />
                        <select className="cyber-hud-select report-studio-preset-pick" value="" onChange={(e) => { if (e.target.value) setEditingFinding({ ...editingFinding, mitreAttack: e.target.value }); }}>
                          <option value="">+</option>
                          {COMMON_MITRE_TECHNIQUES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </div>
                    </label>
                    <label>
                      <span>CVSS ({cvssMode})</span>
                      <div className="report-studio-inline-input">
                        <input className="cyber-hud-input font-mono" value={editingFinding.cvss || ''} onChange={(e) => setEditingFinding({ ...editingFinding, cvss: e.target.value })} placeholder={cvssMode === '4.0' ? '9.3' : '9.8'} />
                        <button type="button" className="cyber-hud-btn btn-sm" onClick={() => setShowCvssCalc((p) => !p)}>
                          <CyberIcon name="calculator" size={12} />
                        </button>
                      </div>
                    </label>
                  </div>

                  {showCvssCalc && (
                    <div className="report-studio-cvss-box">
                      <div className="report-studio-card-head">
                        <div className="report-studio-seg">
                          <button type="button" className={`cyber-hud-btn btn-sm ${cvssMode === '4.0' ? 'btn-primary' : ''}`} onClick={() => setCvssMode('4.0')}>CVSS v4.0</button>
                          <button type="button" className={`cyber-hud-btn btn-sm ${cvssMode === '3.1' ? 'btn-primary' : ''}`} onClick={() => setCvssMode('3.1')}>CVSS v3.1</button>
                        </div>
                        <span className="report-studio-meta font-mono">{editingFinding.cvssVector || 'Select metrics to compute'}</span>
                      </div>
                      {cvssMode === '4.0' ? (
                        <div className="report-studio-cvss-grid">
                          {([
                            ['av', 'AV', [['N', 'Network'], ['A', 'Adjacent'], ['L', 'Local'], ['P', 'Physical']]],
                            ['ac', 'AC', [['L', 'Low'], ['H', 'High']]],
                            ['at', 'AT', [['N', 'None'], ['P', 'Present']]],
                            ['pr', 'PR', [['N', 'None'], ['L', 'Low'], ['H', 'High']]],
                            ['ui', 'UI', [['N', 'None'], ['P', 'Passive'], ['A', 'Active']]],
                            ['vc', 'VC', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                            ['vi', 'VI', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                            ['va', 'VA', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                            ['sc', 'SC', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                            ['si', 'SI', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                            ['sa', 'SA', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                          ] as [keyof CvssV40Input, string, [string, string][]][]).map(([key, label, opts]) => (
                            <label key={key}>
                              <span>{label}</span>
                              <select
                                aria-label={`CVSS4 ${label}`}
                                className="cyber-hud-select"
                                value={cvss40[key] as string}
                                onChange={(e) => {
                                  const next = { ...cvss40, [key]: e.target.value } as CvssV40Input;
                                  setCvss40(next);
                                  const res = computeCvssV40(next);
                                  setEditingFinding({
                                    ...editingFinding,
                                    cvss: res.score.toFixed(1),
                                    cvssVersion: '4.0',
                                    cvssVector: res.vector,
                                    severity: res.severity,
                                  });
                                }}
                              >
                                {opts.map(([v, txt]) => <option key={v} value={v}>{v} ({txt})</option>)}
                              </select>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <div className="report-studio-cvss-grid">
                          {([
                            ['av', 'AV', [['N', 'Network'], ['A', 'Adjacent'], ['L', 'Local'], ['P', 'Physical']]],
                            ['ac', 'AC', [['L', 'Low'], ['H', 'High']]],
                            ['pr', 'PR', [['N', 'None'], ['L', 'Low'], ['H', 'High']]],
                            ['ui', 'UI', [['N', 'None'], ['R', 'Required']]],
                            ['s', 'S', [['U', 'Unchanged'], ['C', 'Changed']]],
                            ['c', 'C', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                            ['i', 'I', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                            ['a', 'A', [['H', 'High'], ['L', 'Low'], ['N', 'None']]],
                          ] as [keyof CvssV31Input, string, [string, string][]][]).map(([key, label, opts]) => (
                            <label key={key}>
                              <span>{label}</span>
                              <select
                                aria-label={`CVSS31 ${label}`}
                                className="cyber-hud-select"
                                value={cvss31[key]}
                                onChange={(e) => {
                                  const next = { ...cvss31, [key]: e.target.value } as CvssV31Input;
                                  setCvss31(next);
                                  const res = computeCvssV31(next);
                                  setEditingFinding({
                                    ...editingFinding,
                                    cvss: res.score.toFixed(1),
                                    cvssVersion: '3.1',
                                    cvssVector: res.vector,
                                    severity: res.severity,
                                  });
                                }}
                              >
                                {opts.map(([v, txt]) => <option key={v} value={v}>{v} ({txt})</option>)}
                              </select>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <label className="report-studio-field">
                    <span>Description (Markdown)</span>
                    <textarea className="cyber-hud-input font-mono" rows={4} required value={editingFinding.description} onChange={(e) => setEditingFinding({ ...editingFinding, description: e.target.value })} />
                  </label>
                  <div className="report-studio-two-col">
                    <label className="report-studio-field">
                      <span>Impact</span>
                      <textarea className="cyber-hud-input" rows={3} value={editingFinding.impact || ''} onChange={(e) => setEditingFinding({ ...editingFinding, impact: e.target.value })} />
                    </label>
                    <label className="report-studio-field">
                      <span>Remediation</span>
                      <textarea className="cyber-hud-input" rows={3} value={editingFinding.remediation || ''} onChange={(e) => setEditingFinding({ ...editingFinding, remediation: e.target.value })} />
                    </label>
                  </div>
                  <div className="report-studio-two-col">
                    <label className="report-studio-field">
                      <span>Verification Step (How to confirm fix)</span>
                      <textarea className="cyber-hud-input font-mono" rows={2} value={editingFinding.remediationVerify || ''} onChange={(e) => setEditingFinding({ ...editingFinding, remediationVerify: e.target.value })} placeholder="curl -I https://target/ | grep -i strict-transport" />
                    </label>
                    <label className="report-studio-field">
                      <span>References (one URL per line)</span>
                      <textarea className="cyber-hud-input font-mono" rows={2} value={refsText} onChange={(e) => setRefsText(e.target.value)} placeholder="https://nvd.nist.gov/vuln/detail/CVE-..." />
                    </label>
                  </div>

                  {/* Inline Proof & Screenshot Drop Strip */}
                  <div
                    className="report-studio-proof-strip"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
                      if (file) void attachBlobToFinding(file, file.name.replace(/\.[^.]+$/, ''));
                    }}
                  >
                    <div className="report-studio-card-head">
                      <span className="report-studio-meta">
                        <CyberIcon name="shield" size={12} /> ATTACHED PROOF &amp; STEPS TO REPRODUCE ({editingFinding.evidenceIds?.length || 0}) · PASTE CTRL+V OR DROP IMAGE
                      </span>
                      <div className="report-studio-inline-actions">
                        <input
                          ref={findingFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/gif,image/webp"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void attachBlobToFinding(f, f.name.replace(/\.[^.]+$/, ''));
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={() => void pickVaultImageViaNativeOrInput(
                            'Select Finding Screenshot',
                            findingFileInputRef,
                            async (img, fileName) => {
                              const fallbackTitle = fileName ? fileName.replace(/\.[^.]+$/, '') : `${editingFinding.title || 'Finding'} Proof`;
                              await attachPreparedImageToFinding(img, fallbackTitle);
                            }
                          )}
                        >
                          <CyberIcon name="upload" size={11} /> Add Screenshot
                        </button>
                        <select className="cyber-hud-select report-studio-compact-select" value={attachEvId} onChange={(e) => setAttachEvId(e.target.value)}>
                          <option value="">Attach Vault Proof...</option>
                          {evidence
                            .filter((ev) => !(editingFinding.evidenceIds || []).includes(ev.id))
                            .slice()
                            .sort((a, b) => Number(isEvidenceLinked(a)) - Number(isEvidenceLinked(b)))
                            .map((ev) => (
                              <option key={ev.id} value={ev.id}>
                                {isEvidenceLinked(ev) ? '' : '[INBOX] '}[{formatEvidenceBadge(ev)}] {ev.title}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          disabled={!attachEvId}
                          onClick={() => {
                            if (!attachEvId) return;
                            setEditingFinding({ ...editingFinding, evidenceIds: [...(editingFinding.evidenceIds || []), attachEvId] });
                            setAttachEvId('');
                          }}
                        >
                          + Link
                        </button>
                      </div>
                    </div>
                    <div className="report-studio-proof-thumbs">
                      {(editingFinding.evidenceIds || []).map((eid, idx, arr) => {
                        const ev = evidence.find((x) => x.id === eid);
                        if (!ev) return null;
                        const fmtLabel = formatEvidenceBadge(ev);
                        return (
                          <div key={eid} className="report-studio-proof-chip">
                            {ev.imageDataBase64 && (
                              <img src={`data:${ev.imageMimeType || 'image/png'};base64,${ev.imageDataBase64}`} alt={ev.title} />
                            )}
                            <div className="report-studio-proof-chip-meta">
                              <div className="report-studio-inline-actions">
                                <span className="report-studio-step-num">#{idx + 1}</span>
                                <span className="report-studio-meta">{fmtLabel}</span>
                              </div>
                              <strong>{ev.title}</strong>
                              {ev.command && <code className="report-studio-ev-cmd-mini">$ {ev.command}</code>}
                              <div className="report-studio-inline-actions">
                                <button
                                  type="button"
                                  className="cyber-hud-btn btn-sm"
                                  aria-label={`Move ${ev.title} up`}
                                  disabled={idx === 0}
                                  onClick={() => moveAttachedEvidence(idx, -1)}
                                  title="Move step earlier"
                                >
                                  <CyberIcon name="chevron-up" size={10} />
                                </button>
                                <button
                                  type="button"
                                  className="cyber-hud-btn btn-sm"
                                  aria-label={`Move ${ev.title} down`}
                                  disabled={idx === arr.length - 1}
                                  onClick={() => moveAttachedEvidence(idx, 1)}
                                  title="Move step later"
                                >
                                  <CyberIcon name="chevron-down" size={10} />
                                </button>
                                {ev.imageDataBase64 && (
                                  <button type="button" className="cyber-hud-btn btn-sm" onClick={() => handleOpenRedactorForEvidence(ev)}>
                                    <CyberIcon name="eye-off" size={10} /> Redact
                                  </button>
                                )}
                                <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleToggleEvInReport(ev)}>
                                  {ev.inReport ? 'In Report' : 'Internal'}
                                </button>
                                <button type="button" className="cyber-hud-btn btn-sm" onClick={() => setEditingFinding({ ...editingFinding, evidenceIds: (editingFinding.evidenceIds || []).filter((id) => id !== eid) })}>
                                  <CyberIcon name="close" size={10} />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </form>
              )}
            </section>
          </div>
        )}

        {/* STAGE 1: EVIDENCE INBOX & QUICK CAPTURE */}
        {stage === 'evidence' && (
          <div className="report-studio-evidence-stage">
            <div
              className="report-studio-capture-bar"
              onPaste={(e) => {
                const img = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
                const blob = img?.getAsFile();
                if (blob) {
                  e.preventDefault();
                  void handleStageScreenshotBlob(blob);
                }
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
                if (file) void handleStageScreenshotBlob(file);
              }}
            >
              <div className="report-studio-capture-head">
                <div className="report-studio-capture-title-wrap">
                  <CyberIcon name="shield" size={16} />
                  <div className="report-studio-capture-title">
                    <strong>Evidence Inbox Quick Capture</strong>
                    <span className="report-studio-meta">Log command, code/output or free-text note, timestamp, and optional Ctrl+V screenshot</span>
                  </div>
                </div>
                <input
                  ref={evFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleStageScreenshotBlob(f);
                    e.target.value = '';
                  }}
                />
                <div className="report-studio-capture-actions">
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => void pickVaultImageViaNativeOrInput('Select Evidence Screenshot', evFileInputRef, (img) => handleStageScreenshotPrepared(img))}
                  >
                    <CyberIcon name="upload" size={11} /> Attach Screenshot
                  </button>
                  {(shotTitle || shotCommand || shotContent || shotPending) && (
                    <button type="button" className="cyber-hud-btn btn-sm" onClick={resetEvidenceComposer}>
                      <CyberIcon name="close" size={11} /> Clear
                    </button>
                  )}
                  <button type="button" className="cyber-hud-btn btn-sm btn-primary" onClick={() => void handleSaveComposerEvidence()}>
                    <CyberIcon name="save" size={11} /> Log to Inbox
                  </button>
                </div>
              </div>

              <div className="report-studio-capture-fields">
                <input className="cyber-hud-input" placeholder="Evidence title..." value={shotTitle} onChange={(e) => setShotTitle(e.target.value)} />
                <input className="cyber-hud-input font-mono" placeholder="Command (optional, e.g. curl -i ...)" value={shotCommand} onChange={(e) => setShotCommand(e.target.value)} />
                <select aria-label="Evidence Host" className="cyber-hud-select" value={shotHostId} onChange={(e) => setShotHostId(e.target.value)}>
                  <option value="">Engagement-Wide</option>
                  {hosts.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
                </select>
                <input type="datetime-local" aria-label="Evidence Timestamp" className="cyber-hud-input font-mono" value={shotCapturedLocal} onChange={(e) => setShotCapturedLocal(e.target.value)} />
              </div>

              <div className="report-studio-inline-actions">
                <div className="report-studio-seg" role="group" aria-label="Evidence Content Format">
                  <button type="button" className={`cyber-hud-btn btn-sm ${shotContentFormat === 'code' ? 'btn-primary' : ''}`} onClick={() => setShotContentFormat('code')}>
                    <CyberIcon name="terminal" size={11} /> Code / Output
                  </button>
                  <button type="button" className={`cyber-hud-btn btn-sm ${shotContentFormat === 'prose' ? 'btn-primary' : ''}`} onClick={() => setShotContentFormat('prose')}>
                    <CyberIcon name="file" size={11} /> Free Text
                  </button>
                </div>
                {shotContentFormat === 'code' && (
                  <select aria-label="Evidence Code Language" className="cyber-hud-select report-studio-compact-select" value={shotCodeLang} onChange={(e) => setShotCodeLang(e.target.value)}>
                    <option value="">RAW</option>
                    <option value="bash">BASH</option>
                    <option value="powershell">POWERSHELL</option>
                    <option value="http">HTTP</option>
                    <option value="sql">SQL</option>
                    <option value="json">JSON</option>
                    <option value="python">PYTHON</option>
                  </select>
                )}
                <select aria-label="Evidence Severity" className="cyber-hud-select report-studio-compact-select" value={shotSeverity} onChange={(e) => setShotSeverity(e.target.value as EvidenceSeverity)}>
                  <option value="critical">CRITICAL</option>
                  <option value="high">HIGH</option>
                  <option value="medium">MEDIUM</option>
                  <option value="low">LOW</option>
                  <option value="info">INFO</option>
                </select>
                <select aria-label="Evidence Engagement" className="cyber-hud-select report-studio-compact-select" value={shotEngagementId} onChange={(e) => setShotEngagementId(e.target.value)}>
                  <option value="">Global / No Engagement</option>
                  {engagements.map((eng) => <option key={eng.id} value={eng.id}>{eng.name}</option>)}
                </select>
                <button type="button" className="cyber-hud-btn btn-sm" onClick={handleRedactComposerSelection}>
                  <CyberIcon name="eye-off" size={11} /> Redact Text
                </button>
                <label className="report-studio-check">
                  <input type="checkbox" checked={shotInReport} onChange={(e) => setShotInReport(e.target.checked)} /> In Report
                </label>
                <label className="report-studio-check">
                  <input type="checkbox" checked={shotPinTimeline} onChange={(e) => setShotPinTimeline(e.target.checked)} /> Pin Timeline
                </label>
              </div>

              <textarea
                ref={evContentRef}
                className={`cyber-hud-input ${shotContentFormat === 'code' ? 'font-mono' : ''}`}
                rows={2}
                placeholder={shotContentFormat === 'code' ? 'Paste raw command output, HTTP headers, config snippet...' : 'Describe what you observed in free text (rendered as normal paragraphs in reports)...'}
                value={shotContent}
                onChange={(e) => setShotContent(e.target.value)}
              />

              {shotPending && (
                <div className="report-studio-staged-shot">
                  <img src={`data:${shotPending.mimeType};base64,${shotPending.base64}`} alt="Staged screenshot" />
                  <div className="report-studio-form-grid" style={{ flex: 1 }}>
                    <input className="cyber-hud-input" placeholder="Figure caption..." value={shotCaption} onChange={(e) => setShotCaption(e.target.value)} />
                    <select className="cyber-hud-select" value={shotFindingId} onChange={(e) => setShotFindingId(e.target.value)}>
                      <option value="">Leave in Evidence Inbox</option>
                      {findings.map((f) => <option key={f.id} value={f.id}>[{f.severity.toUpperCase()}] {f.title}</option>)}
                    </select>
                  </div>
                  <div className="report-studio-inline-actions">
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => setRedactorState({
                        open: true,
                        title: `Redact: ${shotTitle || 'Screenshot'}`,
                        caption: shotCaption,
                        base64: shotPending.base64,
                        mimeType: shotPending.mimeType,
                        onApply: (res) => {
                          setShotPending({ base64: res.base64, mimeType: res.mimeType, width: res.width, height: res.height });
                          if (res.caption) setShotCaption(res.caption);
                          setRedactorState(null);
                        },
                      })}
                    >
                      <CyberIcon name="eye-off" size={12} /> Redact Image
                    </button>
                    <button type="button" className="cyber-hud-btn btn-sm" onClick={() => setShotPending(null)}>
                      <CyberIcon name="close" size={12} />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="report-studio-inline-actions" style={{ flexWrap: 'wrap' }}>
              {(
                [
                  ['all', `ALL (${evidence.length})`],
                  ['unlinked', `INBOX (${unlinkedCount})`],
                  ['linked', `LINKED (${evidence.length - unlinkedCount})`],
                  ['code', 'CODE'],
                  ['prose', 'FREE TEXT'],
                  ['images', 'SCREENSHOTS'],
                  ['internal', 'INTERNAL'],
                ] as const
              ).map(([flt, lbl]) => (
                <button
                  key={flt}
                  type="button"
                  className={`cyber-hud-btn btn-sm ${evFilter === flt ? 'btn-primary' : ''}`}
                  onClick={() => setEvFilter(flt)}
                >
                  {lbl}
                </button>
              ))}
              <select
                aria-label="Filter Inbox by Host"
                className="cyber-hud-select report-studio-compact-select"
                value={evHostFilter}
                onChange={(e) => setEvHostFilter(e.target.value)}
              >
                <option value="all">Engagement-wide (All Hosts)</option>
                <option value="no-host">No Host Assigned</option>
                {engagementHosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label} {h.address ? `(${h.address})` : ''}
                  </option>
                ))}
              </select>
              {unlinkedCount > 0 && (
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => setSelectedEvIds(evidence.filter((ev) => !isEvidenceLinked(ev)).map((ev) => ev.id))}
                >
                  Select All Inbox ({unlinkedCount})
                </button>
              )}
            </div>

            {selectedEvIds.length > 0 && (
              <div className="report-studio-bulk-bar" role="region" aria-label="Bulk Evidence Actions">
                <strong>{selectedEvIds.length} SELECTED</strong>
                <select aria-label="Finding Template for Bundle" className="cyber-hud-select report-studio-compact-select" value={bulkTemplateId} onChange={(e) => setBulkTemplateId(e.target.value)}>
                  <option value="">No Template (Custom)</option>
                  {findingTemplates.map((tpl) => <option key={tpl.id} value={tpl.id}>[{tpl.severity.toUpperCase()}] {tpl.title}</option>)}
                </select>
                <button type="button" className="cyber-hud-btn btn-sm btn-primary" onClick={() => void handleBuildFindingFromSelected()}>
                  <CyberIcon name="target" size={12} /> Build Finding from Selected ({selectedEvIds.length})
                </button>
                {findings.length > 0 && (
                  <>
                    <select aria-label="Existing Finding Target" className="cyber-hud-select report-studio-compact-select" value={bulkTargetFindingId} onChange={(e) => setBulkTargetFindingId(e.target.value)}>
                      <option value="">Attach to existing...</option>
                      {findings.map((f) => <option key={f.id} value={f.id}>[{f.severity.toUpperCase()}] {f.title}</option>)}
                    </select>
                    <button type="button" className="cyber-hud-btn btn-sm" disabled={!bulkTargetFindingId} onClick={() => void handleAttachSelectedToFinding()}>
                      + Attach
                    </button>
                  </>
                )}
                <button type="button" className="cyber-hud-btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setSelectedEvIds([])}>
                  Clear
                </button>
              </div>
            )}

            <div className="report-studio-ev-grid">
              {filteredEvidence.map((item) => {
                let tbl: TableEvidenceContent | null = null;
                if (item.type === 'table') {
                  try { tbl = JSON.parse(item.content) as TableEvidenceContent; } catch { tbl = null; }
                }
                const linked = isEvidenceLinked(item);
                const isSelected = selectedEvIds.includes(item.id);
                const isProse = isProseEvidence(item);
                const fmtBadge = formatEvidenceBadge(item);
                return (
                  <article key={item.id} className={`report-studio-ev-card ${severityClass(item.severity)} ${isSelected ? 'selected' : ''}`}>
                    <div className="report-studio-card-head">
                      <label className="report-studio-ev-select">
                        <input
                          type="checkbox"
                          aria-label={`Select evidence ${item.title}`}
                          checked={isSelected}
                          onChange={(e) => {
                            setSelectedEvIds((prev) =>
                              e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)
                            );
                          }}
                        />
                        <strong>{item.title}</strong>
                      </label>
                      <div className="report-studio-inline-actions">
                        {isOrphanedItem(item.engagementId) && <span className="report-studio-orphan-pill">ORPHANED</span>}
                        {item.severity && (
                          <span className={`report-sev-badge ${severityClass(item.severity)}`}>
                            <span className="status-led led-sm" style={{ color: 'currentColor' }} />
                            {item.severity.toUpperCase()}
                          </span>
                        )}
                        <span className={`report-sev-badge ${linked ? 'sev-low' : 'sev-medium'}`}>{linked ? 'LINKED' : 'INBOX'}</span>
                        <span className="report-studio-meta">{fmtBadge}</span>
                      </div>
                    </div>
                    <div className="report-studio-meta" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      {item.hostId ? (
                        <span
                          style={{
                            fontSize: '0.68rem',
                            color: 'var(--accent-bright)',
                            background: 'color-mix(in srgb, var(--accent-bright) 10%, transparent)',
                            border: '1px solid color-mix(in srgb, var(--accent-bright) 35%, transparent)',
                            padding: '1px 6px',
                            borderRadius: '2px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <CyberIcon name="desktop" size={10} />{' '}
                          {(() => {
                            const h = hostMap.get(item.hostId);
                            if (!h) return item.hostId;
                            return h.address && h.address !== h.label ? `${h.label} (${h.address})` : h.label;
                          })()}
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: '0.68rem',
                            color: '#94a3b8',
                            background: 'rgba(148, 163, 184, 0.1)',
                            border: '1px solid rgba(148, 163, 184, 0.25)',
                            padding: '1px 6px',
                            borderRadius: '2px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <CyberIcon name="globe" size={10} /> No Host
                        </span>
                      )}
                      {item.capturedAt ? item.capturedAt.replace('T', ' ').slice(0, 19) : ''}
                    </div>
                    {item.command && <code className="report-studio-ev-cmd">$ {item.command}</code>}
                    {item.imageDataBase64 && (
                      <div className="report-studio-ev-img-wrap">
                        <img src={`data:${item.imageMimeType || 'image/png'};base64,${item.imageDataBase64}`} alt={item.title} />
                      </div>
                    )}
                    {item.type === 'table' && tbl ? (
                      <pre className="report-studio-ev-pre">{tbl.headers.join(' | ')} ({tbl.rows.length} rows)</pre>
                    ) : item.content ? (
                      isProse ? (
                        <p className="report-studio-ev-prose">{item.content.slice(0, 260)}</p>
                      ) : (
                        <pre className="report-studio-ev-pre">{item.content.slice(0, 260)}</pre>
                      )
                    ) : null}
                    <div className="report-studio-inline-actions" style={{ flexWrap: 'wrap' }}>
                      <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handlePromoteEvidence(item.id)}>
                        <CyberIcon name="target" size={11} /> Promote to Finding
                      </button>
                      <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleCopyEvidenceContent(item)}>
                        <CyberIcon name={copiedEvId === item.id ? 'check' : 'clipboard'} size={11} /> {copiedEvId === item.id ? 'Copied' : 'Copy'}
                      </button>
                      <button type="button" className="cyber-hud-btn btn-sm" onClick={() => openEditEvidenceModal(item)}>
                        <CyberIcon name="edit" size={11} /> Edit
                      </button>
                      {item.imageDataBase64 && (
                        <button type="button" className="cyber-hud-btn btn-sm" onClick={() => handleOpenRedactorForEvidence(item)}>
                          <CyberIcon name="eye-off" size={11} /> Redact
                        </button>
                      )}
                      <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleToggleEvInReport(item)}>
                        <CyberIcon name={item.inReport ? 'file' : 'lock'} size={11} /> {item.inReport ? 'In Report' : 'Internal'}
                      </button>
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        onClick={async () => {
                          const api = getApi();
                          if (api?.DeleteEvidence) {
                            await api.DeleteEvidence(item.id);
                            setSelectedEvIds((prev) => prev.filter((id) => id !== item.id));
                            await refreshAll(activeEngagement?.id);
                            onVaultChanged?.();
                          }
                        }}
                      >
                        <CyberIcon name="trash" size={11} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* STAGE 4: TIMELINE & CLEANUP */}
        {stage === 'timeline' && (
          <div className="report-studio-overview-grid">
            <section className="report-studio-card">
              <div className="report-studio-card-head">
                <h4><CyberIcon name="clock" size={13} /> ENGAGEMENT TIMELINE ({combinedTimelineRows.length})</h4>
                <label className="report-studio-check">
                  <input
                    type="checkbox"
                    checked={showEvidenceInTimeline}
                    onChange={(e) => setShowEvidenceInTimeline(e.target.checked)}
                  />
                  Include Evidence Captures
                </label>
              </div>
              <form className="report-studio-inline-form" onSubmit={(e) => void handleAddTimeline(e)}>
                <select className="cyber-hud-select report-studio-compact-select" value={tlKind} onChange={(e) => setTlKind(e.target.value as TimelineKind)}>
                  <option value="recon">RECON</option>
                  <option value="access">ACCESS</option>
                  <option value="privesc">PRIVESC</option>
                  <option value="lateral">LATERAL</option>
                  <option value="finding">FINDING</option>
                  <option value="cleanup">CLEANUP</option>
                  <option value="note">NOTE</option>
                </select>
                <select className="cyber-hud-select report-studio-compact-select" value={tlHostId} onChange={(e) => setTlHostId(e.target.value)}>
                  <option value="">Any Host</option>
                  {hosts.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
                </select>
                <input className="cyber-hud-input" placeholder="Milestone title (e.g. Shell on WEB01 as www-data)" value={tlTitle} onChange={(e) => setTlTitle(e.target.value)} required />
                <button type="submit" className="cyber-hud-btn btn-sm btn-primary"><CyberIcon name="plus" size={12} /> Log</button>
              </form>
              <input className="cyber-hud-input" placeholder="Optional details / flags..." value={tlDetails} onChange={(e) => setTlDetails(e.target.value)} />
              <div className="report-studio-ledger-list">
                {combinedTimelineRows.length === 0 ? (
                  <div className="report-studio-empty">No timeline entries yet. New findings and pinned evidence are logged automatically.</div>
                ) : (
                  combinedTimelineRows.map((te) => (
                    <div key={te.id} className="report-studio-ledger-row">
                      <div className="report-studio-ledger-meta">
                        <span className="font-mono">{(te.timestamp || '').replace('T', ' ').slice(0, 19)}</span>
                        <span className="report-sev-badge sev-info">{te.kind.toUpperCase()}</span>
                        {te.auto && <span className="report-studio-meta">AUTO</span>}
                        {te.isEvidenceMirror && <span className="report-studio-meta">UNPINNED</span>}
                        {te.hostId && <span className="report-studio-meta">{hostMap.get(te.hostId)?.label || te.hostId}</span>}
                      </div>
                      <div className="report-studio-ledger-main">
                        <strong>{te.title}</strong>
                        {te.details && <span>{te.details}</span>}
                      </div>
                      {te.isEvidenceMirror && te.sourceEvidence ? (
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          title="Persist this evidence capture in exported report timelines"
                          onClick={async () => {
                            const api = getApi();
                            const src = te.sourceEvidence;
                            if (api?.SaveEvidence && src) {
                              await api.SaveEvidence({ ...src, pinToTimeline: true });
                              await refreshAll(activeEngagement?.id);
                              onVaultChanged?.();
                              notify('success', `Pinned "${src.title}" to timeline.`);
                            }
                          }}
                        >
                          <CyberIcon name="pin" size={11} /> Pin
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={async () => {
                            const api = getApi();
                            if (api?.DeleteTimelineEntry) {
                              await api.DeleteTimelineEntry(te.id);
                              await refreshAll(activeEngagement?.id);
                            }
                          }}
                        >
                          <CyberIcon name="trash" size={11} />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="report-studio-card">
              <div className="report-studio-card-head">
                <h4><CyberIcon name="shield" size={13} /> CLEANUP &amp; STATE-CHANGE LEDGER ({openCleanupCount} OPEN)</h4>
              </div>
              <form className="report-studio-form" onSubmit={(e) => void handleAddCleanup(e)}>
                <div className="report-studio-inline-form">
                  <select className="cyber-hud-select report-studio-compact-select" value={clCategory} onChange={(e) => setClCategory(e.target.value as CleanupCategory)}>
                    <option value="file">FILE</option>
                    <option value="user">USER</option>
                    <option value="acl">ACL</option>
                    <option value="spn">SPN</option>
                    <option value="firewall">FIREWALL</option>
                    <option value="service">SERVICE</option>
                    <option value="gpo">GPO</option>
                    <option value="dns">DNS</option>
                    <option value="listener">LISTENER</option>
                    <option value="other">OTHER</option>
                  </select>
                  <select className="cyber-hud-select report-studio-compact-select" value={clHostId} onChange={(e) => setClHostId(e.target.value)}>
                    <option value="">Host...</option>
                    {hosts.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
                  </select>
                  <input className="cyber-hud-input" placeholder="Location (/tmp/linpeas.sh, CN=svc_test...)" value={clLocation} onChange={(e) => setClLocation(e.target.value)} />
                </div>
                <div className="report-studio-inline-form">
                  <input className="cyber-hud-input" placeholder="Description..." value={clDesc} onChange={(e) => setClDesc(e.target.value)} />
                  <input className="cyber-hud-input font-mono" placeholder="Revert command (rm -f /tmp/linpeas.sh)" value={clRevert} onChange={(e) => setClRevert(e.target.value)} />
                  <button type="submit" className="cyber-hud-btn btn-sm btn-primary"><CyberIcon name="plus" size={12} /> Add</button>
                </div>
              </form>
              <div className="report-studio-ledger-list">
                {cleanupItems.length === 0 ? (
                  <div className="report-studio-empty">Track every uploaded file, user, ACL edit, or firewall rule here before delivery.</div>
                ) : (
                  cleanupItems.map((ci) => (
                    <div key={ci.id} className="report-studio-ledger-row">
                      <div className="report-studio-ledger-meta">
                        <span className={`report-sev-badge ${ci.status === 'open' ? 'sev-critical' : ci.status === 'accepted' ? 'sev-medium' : 'sev-low'}`}>{ci.status.toUpperCase()}</span>
                        <span className="report-studio-meta">{ci.category.toUpperCase()}</span>
                        {ci.hostId && <span className="report-studio-meta">{hostMap.get(ci.hostId)?.label || ci.hostId}</span>}
                      </div>
                      <div className="report-studio-ledger-main">
                        <strong className="font-mono">{ci.location || ci.description}</strong>
                        {ci.location && ci.description && <span>{ci.description}</span>}
                        {ci.revertCommand && <code className="report-studio-code">{ci.revertCommand}</code>}
                      </div>
                      <div className="report-studio-inline-actions">
                        {ci.revertCommand && (
                          <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void navigator.clipboard?.writeText(ci.revertCommand || '')} title="Copy revert command">
                            <CyberIcon name="copy" size={11} />
                          </button>
                        )}
                        {ci.status !== 'reverted' && (
                          <button type="button" className="cyber-hud-btn btn-sm btn-primary" onClick={() => void handleUpdateCleanupStatus(ci, 'reverted')}>
                            Mark Reverted
                          </button>
                        )}
                        {ci.status === 'open' && (
                          <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleUpdateCleanupStatus(ci, 'accepted')}>Accept</button>
                        )}
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={async () => {
                            const api = getApi();
                            if (api?.DeleteCleanupItem) {
                              await api.DeleteCleanupItem(ci.id);
                              await refreshAll(activeEngagement?.id);
                            }
                          }}
                        >
                          <CyberIcon name="trash" size={11} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {/* STAGE 5: PREVIEW & EXPORT */}
        {stage === 'export' && (
          <div className="report-studio-export-stage">
            <div className="report-studio-export-bar">
              <div className="report-studio-seg">
                <button type="button" className={`cyber-hud-btn btn-sm ${reportFormat === 'docx' ? 'btn-primary' : ''}`} onClick={() => setReportFormat('docx')}>Word (.docx)</button>
                <button type="button" className={`cyber-hud-btn btn-sm ${reportFormat === 'html' ? 'btn-primary' : ''}`} onClick={() => setReportFormat('html')}>HTML5 / Print-to-PDF</button>
                <button type="button" className={`cyber-hud-btn btn-sm ${reportFormat === 'markdown' ? 'btn-primary' : ''}`} onClick={() => setReportFormat('markdown')}>Markdown (.md)</button>
              </div>
              <select className="cyber-hud-select report-studio-compact-select" value={reportHostScope} onChange={(e) => setReportHostScope(e.target.value)}>
                <option value="all">All Hosts (Grouped)</option>
                {hosts.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
              </select>
              <label className="report-studio-check"><input type="checkbox" checked={includePorts} onChange={(e) => setIncludePorts(e.target.checked)} /> Ports</label>
              <label className="report-studio-check"><input type="checkbox" checked={includeUnlinked} onChange={(e) => setIncludeUnlinked(e.target.checked)} /> Standalone</label>
              <label className="report-studio-check"><input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} /> Notes</label>
              <label className="report-studio-check"><input type="checkbox" checked={includeTimeline} onChange={(e) => setIncludeTimeline(e.target.checked)} /> Timeline</label>
              <label className="report-studio-check"><input type="checkbox" checked={includeCleanup} onChange={(e) => setIncludeCleanup(e.target.checked)} /> Cleanup</label>
              <label className="report-studio-check"><input type="checkbox" checked={includeInternal} onChange={(e) => setIncludeInternal(e.target.checked)} /> Internal-Only</label>
              <div className="report-studio-inline-actions" style={{ marginLeft: 'auto' }}>
                <button type="button" className="cyber-hud-btn btn-sm" onClick={() => setPreviewMode(previewMode === 'rendered' ? 'source' : 'rendered')}>
                  {previewMode === 'rendered' ? 'Source' : 'Rendered'}
                </button>
                <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void recompilePreview()} disabled={compiling}>
                  <CyberIcon name="refresh" size={12} /> Recompile
                </button>
                <button type="button" className="cyber-hud-btn btn-sm btn-primary" onClick={() => void handleQuickExport(reportFormat)} disabled={compiling}>
                  <CyberIcon name="download" size={12} /> Export
                </button>
                <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleBatchExport()} disabled={compiling}>
                  <CyberIcon name="folder" size={12} /> Per-Host Batch
                </button>
              </div>
            </div>

            {compiled?.contentSha256 && (
              <div className="report-studio-digest-strip">
                <span>{compiled.hostCount} host(s) · {compiled.findingsCount} finding(s) · {compiled.evidenceCount} proof(s) · {compiled.internalExcluded} internal excluded</span>
                <span className="font-mono">SHA-256: {compiled.contentSha256}</span>
              </div>
            )}

            <div className="report-studio-preview-box">
              {compiled && reportFormat === 'html' && previewMode === 'rendered' ? (
                <iframe title="Report Studio HTML Preview" sandbox="" srcDoc={compiled.content} className="report-studio-iframe" />
              ) : compiled && previewMode === 'source' ? (
                <pre className="report-studio-source-pre">{compiled.content}</pre>
              ) : compiled ? (
                <div className="report-studio-md-wrap"><MarkdownRenderer content={compiled.content} /></div>
              ) : (
                <div className="report-studio-empty-lg">{compiling ? 'Compiling report...' : 'Click Recompile to generate preview.'}</div>
              )}
            </div>
          </div>
        )}
      </main>

      {editingEvDraft && (
        <div
          className="cyber-dialog-backdrop modal-backdrop report-ev-edit-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Evidence Item"
          onClick={(e) => {
            if (e.target === e.currentTarget && !redactorState?.open) {
              setEditingEvDraft(null);
            }
          }}
        >
          <div
            className="cyber-dialog-card report-ev-edit-modal"
            onClick={(e) => e.stopPropagation()}
            onPaste={(e) => {
              const imgItem = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
              const blob = imgItem?.getAsFile();
              if (blob) {
                e.preventDefault();
                void handleStageEditScreenshotBlob(blob);
              }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
              if (file) void handleStageEditScreenshotBlob(file);
            }}
          >
            <div className="cyber-corner-reticle cyber-corner-tl" />
            <div className="cyber-corner-reticle cyber-corner-tr" />
            <div className="cyber-corner-reticle cyber-corner-bl" />
            <div className="cyber-corner-reticle cyber-corner-br" />

            <div className="dialog-header">
              <div className="dialog-title">
                <span className="cyber-hazard-stripes">///</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '0.96rem', color: 'var(--accent-bright)' }}>
                    <CyberIcon name="edit" size={14} /> Edit Evidence Item
                  </h3>
                  <div className="report-studio-kicker">
                    UPDATE DETAILS, FORMAT, HOST, TIMESTAMP &amp; SCREENSHOT // CTRL+V OR DROP IMAGE
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="cyber-btn-close"
                onClick={() => setEditingEvDraft(null)}
                aria-label="Close edit evidence dialog"
              >
                <CyberIcon name="close" size={14} />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveEditingEvidence(e)}
              style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
            >
              <div className="report-ev-edit-body">
                <div className="report-studio-two-col">
                  <label className="report-studio-field">
                    <span>Title</span>
                    <input
                      ref={editEvTitleRef}
                      className="cyber-hud-input"
                      placeholder="Evidence title..."
                      value={editingEvDraft.title}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, title: e.target.value } : prev))}
                    />
                  </label>
                  <label className="report-studio-field">
                    <span>Command (optional)</span>
                    <input
                      className="cyber-hud-input font-mono"
                      placeholder="e.g. sudo -l"
                      value={editingEvDraft.command}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, command: e.target.value } : prev))}
                    />
                  </label>
                </div>

                <div className="report-studio-form-grid">
                  <label className="report-studio-field">
                    <span>Host</span>
                    <select
                      aria-label="Edit Evidence Host"
                      className="cyber-hud-select"
                      value={editingEvDraft.hostId}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, hostId: e.target.value } : prev))}
                    >
                      <option value="">Engagement-Wide</option>
                      {hosts.map((h) => (
                        <option key={h.id} value={h.id}>{h.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="report-studio-field">
                    <span>Engagement</span>
                    <select
                      aria-label="Edit Evidence Engagement"
                      className="cyber-hud-select"
                      value={editingEvDraft.engagementId}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, engagementId: e.target.value } : prev))}
                    >
                      <option value="">Global / No Engagement</option>
                      {engagements.map((eng) => (
                        <option key={eng.id} value={eng.id}>{eng.name}</option>
                      ))}
                    </select>
                  </label>
                  <label className="report-studio-field">
                    <span>Captured Timestamp</span>
                    <input
                      type="datetime-local"
                      aria-label="Edit Evidence Timestamp"
                      className="cyber-hud-input font-mono"
                      value={editingEvDraft.capturedLocal}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, capturedLocal: e.target.value } : prev))}
                    />
                  </label>
                  <label className="report-studio-field">
                    <span>Category</span>
                    <select
                      aria-label="Edit Evidence Category"
                      className="cyber-hud-select"
                      value={editingEvDraft.category}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, category: e.target.value } : prev))}
                    >
                      {Array.from(new Set([editingEvDraft.category, ...categories].filter(Boolean))).map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </label>
                  <label className="report-studio-field">
                    <span>Severity</span>
                    <select
                      aria-label="Edit Evidence Severity"
                      className="cyber-hud-select"
                      value={editingEvDraft.severity}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, severity: e.target.value as EvidenceSeverity } : prev))}
                    >
                      <option value="critical">CRITICAL</option>
                      <option value="high">HIGH</option>
                      <option value="medium">MEDIUM</option>
                      <option value="low">LOW</option>
                      <option value="info">INFO</option>
                    </select>
                  </label>
                  <label className="report-studio-field">
                    <span>Link to Finding</span>
                    <select
                      aria-label="Edit Evidence Linked Finding"
                      className="cyber-hud-select"
                      value={editingEvDraft.findingId}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, findingId: e.target.value } : prev))}
                    >
                      <option value="">Leave in Evidence Inbox</option>
                      {findings.map((f) => (
                        <option key={f.id} value={f.id}>[{f.severity.toUpperCase()}] {f.title}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="report-studio-inline-actions" style={{ flexWrap: 'wrap' }}>
                  <div className="report-studio-seg" role="group" aria-label="Edit Evidence Content Format">
                    <button
                      type="button"
                      className={`cyber-hud-btn btn-sm ${editingEvDraft.contentFormat === 'code' ? 'btn-primary' : ''}`}
                      onClick={() => setEditingEvDraft((prev) => (prev ? { ...prev, contentFormat: 'code' } : prev))}
                    >
                      <CyberIcon name="terminal" size={11} /> Code / Output
                    </button>
                    <button
                      type="button"
                      className={`cyber-hud-btn btn-sm ${editingEvDraft.contentFormat === 'prose' ? 'btn-primary' : ''}`}
                      onClick={() => setEditingEvDraft((prev) => (prev ? { ...prev, contentFormat: 'prose' } : prev))}
                    >
                      <CyberIcon name="file" size={11} /> Free Text
                    </button>
                  </div>
                  {editingEvDraft.contentFormat === 'code' && (
                    <select
                      aria-label="Edit Evidence Code Language"
                      className="cyber-hud-select report-studio-compact-select"
                      value={editingEvDraft.codeLanguage}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, codeLanguage: e.target.value } : prev))}
                    >
                      <option value="">RAW</option>
                      <option value="bash">BASH</option>
                      <option value="powershell">POWERSHELL</option>
                      <option value="http">HTTP</option>
                      <option value="sql">SQL</option>
                      <option value="json">JSON</option>
                      <option value="python">PYTHON</option>
                    </select>
                  )}
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => {
                      const el = editEvContentRef.current;
                      if (!el || el.selectionStart === el.selectionEnd) {
                        notify('error', 'Select sensitive text in Content before clicking Redact.');
                        return;
                      }
                      setEditingEvDraft((prev) => (
                        prev
                          ? {
                              ...prev,
                              content: `${prev.content.slice(0, el.selectionStart)}[REDACTED]${prev.content.slice(el.selectionEnd)}`,
                            }
                          : prev
                      ));
                    }}
                  >
                    <CyberIcon name="eye-off" size={11} /> Redact Text
                  </button>
                  <label className="report-studio-check">
                    <input
                      type="checkbox"
                      checked={editingEvDraft.inReport}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, inReport: e.target.checked } : prev))}
                    /> In Report
                  </label>
                  <label className="report-studio-check">
                    <input
                      type="checkbox"
                      checked={editingEvDraft.pinToTimeline}
                      onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, pinToTimeline: e.target.checked } : prev))}
                    /> Pin Timeline
                  </label>
                </div>

                <label className="report-studio-field">
                  <span>{editingEvDraft.contentFormat === 'code' ? 'Output / Code Content' : 'Observation / Free Text'}</span>
                  <textarea
                    ref={editEvContentRef}
                    className={`cyber-hud-input ${editingEvDraft.contentFormat === 'code' ? 'font-mono' : ''}`}
                    rows={6}
                    value={editingEvDraft.content}
                    onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, content: e.target.value } : prev))}
                  />
                </label>

                <div className="report-studio-branding-box">
                  <div className="report-studio-card-head">
                    <span className="report-studio-meta">
                      <CyberIcon name="upload" size={11} /> SCREENSHOT ATTACHMENT
                    </span>
                    <div className="report-studio-inline-actions">
                      <input
                        ref={editEvFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleStageEditScreenshotBlob(f);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        onClick={() => void pickVaultImageViaNativeOrInput(
                          'Select Evidence Screenshot',
                          editEvFileInputRef,
                          (img) => setEditingEvDraft((prev) => (prev ? { ...prev, pendingImage: img } : prev))
                        )}
                      >
                        <CyberIcon name="upload" size={11} /> {editingEvDraft.pendingImage ? 'Replace Screenshot' : 'Attach Screenshot'}
                      </button>
                      {editingEvDraft.pendingImage && (
                        <>
                          <button
                            type="button"
                            className="cyber-hud-btn btn-sm"
                            onClick={() => {
                              const pending = editingEvDraft.pendingImage;
                              if (!pending) return;
                              setRedactorState({
                                open: true,
                                title: `Redact: ${editingEvDraft.title || 'Screenshot'}`,
                                caption: editingEvDraft.caption,
                                base64: pending.base64,
                                mimeType: pending.mimeType,
                                onApply: (res) => {
                                  setEditingEvDraft((prev) => (
                                    prev
                                      ? {
                                          ...prev,
                                          pendingImage: { base64: res.base64, mimeType: res.mimeType, width: res.width, height: res.height },
                                          caption: res.caption || prev.caption,
                                        }
                                      : prev
                                  ));
                                  setRedactorState(null);
                                },
                              });
                            }}
                          >
                            <CyberIcon name="eye-off" size={11} /> Redact Image
                          </button>
                          <button
                            type="button"
                            className="cyber-hud-btn btn-sm"
                            onClick={() => setEditingEvDraft((prev) => (prev ? { ...prev, pendingImage: null } : prev))}
                          >
                            <CyberIcon name="trash" size={11} /> Remove
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {editingEvDraft.pendingImage ? (
                    <div className="report-studio-staged-shot" style={{ borderTop: 'none', paddingTop: 0 }}>
                      <img
                        src={`data:${editingEvDraft.pendingImage.mimeType};base64,${editingEvDraft.pendingImage.base64}`}
                        alt="Evidence screenshot preview"
                      />
                      <label className="report-studio-field" style={{ flex: 1 }}>
                        <span>Figure Caption</span>
                        <input
                          className="cyber-hud-input"
                          placeholder="Optional figure caption..."
                          value={editingEvDraft.caption}
                          onChange={(e) => setEditingEvDraft((prev) => (prev ? { ...prev, caption: e.target.value } : prev))}
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="report-studio-meta">
                      Paste with Ctrl+V, drop a PNG/JPEG/GIF/WebP file here, or click Attach Screenshot.
                    </div>
                  )}
                </div>
              </div>

              <div className="report-ev-edit-footer">
                <button type="button" className="cyber-hud-btn" onClick={() => setEditingEvDraft(null)}>
                  Cancel
                </button>
                <button type="submit" className="cyber-hud-btn btn-primary">
                  <CyberIcon name="save" size={13} /> Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {redactorState && (
        <ScreenshotRedactorModal
          isOpen={redactorState.open}
          title={redactorState.title}
          initialCaption={redactorState.caption}
          imageBase64={redactorState.base64}
          imageMimeType={redactorState.mimeType}
          onApply={redactorState.onApply}
          onClose={() => setRedactorState(null)}
        />
      )}
    </div>
  );
};
