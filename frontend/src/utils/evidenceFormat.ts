import type { EvidenceItem } from '../types/pentest';

export function isProseEvidence(
  item: Pick<EvidenceItem, 'type' | 'contentFormat'>
): boolean {
  return item.contentFormat === 'prose' || (!item.contentFormat && item.type === 'image');
}

export function formatEvidenceBadge(
  item: Pick<
    EvidenceItem,
    'type' | 'contentFormat' | 'codeLanguage' | 'command' | 'content' | 'imageDataBase64'
  >
): string {
  if (item.type === 'table') return 'TABLE';
  if (item.type === 'file') return 'FILE';
  if (item.type === 'credential') return 'CREDENTIAL';
  if (item.type === 'image' && !item.content?.trim() && !item.command?.trim()) {
    return 'IMAGE';
  }
  const base = isProseEvidence(item)
    ? 'FREE TEXT'
    : item.codeLanguage
      ? `CODE · ${item.codeLanguage.toUpperCase()}`
      : 'CODE';
  return item.imageDataBase64 ? `${base} + IMG` : base;
}
