import React, { useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type { WebReconFinding } from '../types/webrecon';

export interface WebReconInspectorProps {
  finding: WebReconFinding | null;
  onSendToApiTester?: (finding: WebReconFinding) => void;
  onPivotToSubdir?: (targetUrl: string) => void;
  onSaveToEvidence?: (finding: WebReconFinding) => void;
  onSaveToNotes?: (finding: WebReconFinding) => void;
  onCopyUrl?: (finding: WebReconFinding) => void;
  onCopyCurl?: (finding: WebReconFinding) => void;
}

type InspectorTab = 'preview' | 'headers' | 'meta';

export function getStatusToneClass(code?: number): string {
  if (!code || code <= 0) return 'wr-status-dns';
  if (code >= 200 && code < 300) return 'wr-status-2xx';
  if (code >= 300 && code < 400) return 'wr-status-3xx';
  if (code === 401 || code === 403) return 'wr-status-warn';
  if (code >= 400 && code < 500) return 'wr-status-4xx';
  return 'wr-status-5xx';
}

export function formatBytesCompact(bytes?: number): string {
  if (bytes === undefined || bytes === null) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const WebReconInspector: React.FC<WebReconInspectorProps> = ({
  finding,
  onSendToApiTester,
  onPivotToSubdir,
  onSaveToEvidence,
  onSaveToNotes,
  onCopyUrl,
  onCopyCurl,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('preview');

  if (!finding) {
    return (
      <aside className="webrecon-inspector-pane" aria-label="Finding Inspector">
        <div className="webrecon-empty-state">
          <CyberIcon name="eye" size={30} />
          <div className="webrecon-empty-title">NO FINDING SELECTED</div>
          <p className="webrecon-empty-hint">
            Select any discovered path, subdomain, virtual host, or fuzzed hit to inspect headers, plain-text response
            body, DNS records, and handoff actions.
          </p>
        </div>
      </aside>
    );
  }

  const isSubdomain = finding.mode === 'subdomain';
  const pivotUrl = isSubdomain
    ? `https://${finding.target}`
    : finding.mode === 'vhost' && finding.hostHeader
      ? `https://${finding.hostHeader}`
      : finding.target;

  return (
    <aside className="webrecon-inspector-pane" aria-label="Finding Inspector">
      <div className="webrecon-inspector-head">
        <div className="webrecon-inspector-title-row">
          <span className={`wr-status-badge ${getStatusToneClass(finding.statusCode)}`}>
            {isSubdomain ? 'DNS' : finding.statusCode || 'ERR'}
          </span>
          {finding.method && !isSubdomain && (
            <span className="webrecon-method-tag">{finding.method}</span>
          )}
          <span className="webrecon-inspector-target" title={finding.target}>
            {finding.mode === 'vhost' && finding.hostHeader ? finding.hostHeader : finding.target}
          </span>
        </div>

        <div className="webrecon-inspector-metrics">
          {!isSubdomain ? (
            <>
              <span className="webrecon-metric-pill">SIZE {formatBytesCompact(finding.sizeBytes)}</span>
              <span className="webrecon-metric-pill">WORDS {finding.words ?? 0}</span>
              <span className="webrecon-metric-pill">LINES {finding.lines ?? 0}</span>
              <span className="webrecon-metric-pill">{finding.durationMs} ms</span>
              {typeof finding.depth === 'number' && finding.depth > 0 && (
                <span className="webrecon-metric-pill wr-metric-accent">DEPTH {finding.depth}</span>
              )}
            </>
          ) : (
            <>
              <span className="webrecon-metric-pill">RECORDS {finding.dnsRecords?.length ?? 0}</span>
              <span className="webrecon-metric-pill">{finding.durationMs} ms</span>
            </>
          )}
        </div>

        {finding.hostHeader && finding.mode === 'vhost' && (
          <div className="webrecon-inspector-subline">
            <span className="webrecon-subline-key">ENDPOINT:</span>
            <span className="webrecon-subline-val">{finding.target}</span>
          </div>
        )}

        {finding.redirectLocation && (
          <div className="webrecon-inspector-subline">
            <span className="webrecon-subline-key">LOCATION:</span>
            <span className="webrecon-subline-val">{finding.redirectLocation}</span>
          </div>
        )}

        <div className="webrecon-inspector-actions">
          {onSendToApiTester && (
            <button
              type="button"
              className="cyber-btn cyber-btn-primary cyber-btn-sm"
              onClick={() => onSendToApiTester(finding)}
              title="Open this finding in API Tester & HTTP Repeater"
            >
              <CyberIcon name="arrow-right" size={12} />
              <span>API TESTER</span>
            </button>
          )}
          {(isSubdomain || finding.mode === 'vhost') && onPivotToSubdir && (
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
              onClick={() => onPivotToSubdir(pivotUrl)}
              title={`Switch to Subdir mode targeting ${pivotUrl}`}
            >
              <CyberIcon name="folder" size={12} />
              <span>SCAN DIRS</span>
            </button>
          )}
          {onSaveToEvidence && (
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
              onClick={() => onSaveToEvidence(finding)}
              title="Save finding to Evidence Vault"
            >
              <CyberIcon name="shield" size={12} />
              <span>EVIDENCE</span>
            </button>
          )}
          {onSaveToNotes && (
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
              onClick={() => onSaveToNotes(finding)}
              title="Save finding to Notes"
            >
              <CyberIcon name="note" size={12} />
              <span>NOTES</span>
            </button>
          )}
          {onCopyUrl && (
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
              onClick={() => onCopyUrl(finding)}
              title="Copy target URL or hostname"
            >
              <CyberIcon name="copy" size={12} />
              <span>COPY</span>
            </button>
          )}
          {!isSubdomain && onCopyCurl && (
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
              onClick={() => onCopyCurl(finding)}
              title="Copy curl command for this finding"
            >
              <CyberIcon name="terminal" size={12} />
              <span>CURL</span>
            </button>
          )}
        </div>
      </div>

      <div className="webrecon-inspector-tabs" role="tablist" aria-label="Inspector sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'preview'}
          className={`webrecon-subtab ${activeTab === 'preview' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('preview')}
        >
          {isSubdomain ? 'DNS RECORDS' : 'RESPONSE BODY'}
        </button>
        {!isSubdomain && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'headers'}
            className={`webrecon-subtab ${activeTab === 'headers' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('headers')}
          >
            HEADERS
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'meta'}
          className={`webrecon-subtab ${activeTab === 'meta' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('meta')}
        >
          METADATA
        </button>
      </div>

      <div className="webrecon-inspector-body">
        {activeTab === 'preview' && isSubdomain && (
          <div className="webrecon-dns-list">
            {(finding.dnsRecords || []).length === 0 ? (
              <div className="webrecon-muted-note">No DNS records captured.</div>
            ) : (
              (finding.dnsRecords || []).map((rec) => {
                const spaceIdx = rec.indexOf(' ');
                const rType = spaceIdx > 0 ? rec.slice(0, spaceIdx) : 'REC';
                const rVal = spaceIdx > 0 ? rec.slice(spaceIdx + 1) : rec;
                return (
                  <div key={rec} className="webrecon-dns-row">
                    <span className="webrecon-dns-type">{rType}</span>
                    <span className="webrecon-dns-value">{rVal}</span>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'preview' && !isSubdomain && (
          <>
            {finding.bodyTruncated && (
              <div className="webrecon-truncate-banner">
                <CyberIcon name="warning" size={12} />
                <span>Response preview truncated to 32 KiB (plain-text only).</span>
              </div>
            )}
            <pre className="webrecon-code-pre">
              {finding.bodyPreview ? finding.bodyPreview : '(empty response body)'}
            </pre>
          </>
        )}

        {activeTab === 'headers' && !isSubdomain && (
          <pre className="webrecon-code-pre">
            {finding.rawHeaders ? finding.rawHeaders : '(no headers returned)'}
          </pre>
        )}

        {activeTab === 'meta' && (
          <dl className="webrecon-meta-grid">
            <dt>MODE</dt>
            <dd>{finding.mode.toUpperCase()}</dd>
            <dt>INPUT PAYLOAD</dt>
            <dd>{finding.input}</dd>
            <dt>TARGET</dt>
            <dd>{finding.target}</dd>
            {finding.hostHeader && (
              <>
                <dt>HOST HEADER</dt>
                <dd>{finding.hostHeader}</dd>
              </>
            )}
            {finding.status && (
              <>
                <dt>HTTP STATUS</dt>
                <dd>{finding.status}</dd>
              </>
            )}
            {finding.contentType && (
              <>
                <dt>CONTENT-TYPE</dt>
                <dd>{finding.contentType}</dd>
              </>
            )}
            {finding.redirectLocation && (
              <>
                <dt>REDIRECT</dt>
                <dd>{finding.redirectLocation}</dd>
              </>
            )}
            <dt>DURATION</dt>
            <dd>{finding.durationMs} ms</dd>
            <dt>MATCHED AT</dt>
            <dd>{finding.matchedAt}</dd>
          </dl>
        )}
      </div>
    </aside>
  );
};
