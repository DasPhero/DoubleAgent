import type React from 'react';
import { Handle, NodeProps, NodeResizer, Position } from 'reactflow';
import { CyberIcon } from './CyberIcon';
import { ZONE_KIND_META } from './TopologyExport';
import type { TopologyZoneNodeData } from '../types/networkMap';

export const TopologyZoneNode: React.FC<NodeProps<TopologyZoneNodeData>> = ({ data, selected }) => {
  const { zone, hostCount, isOnHighlightedPath, isDimmed, onResizeEnd } = data;
  const meta = ZONE_KIND_META[zone.kind] || ZONE_KIND_META.internal;

  return (
    <div
      className={`topo-zone-node kind-${zone.kind} ${selected ? 'is-selected' : ''} ${
        isOnHighlightedPath ? 'is-path-highlight' : ''
      } ${isDimmed ? 'is-path-dimmed' : ''}`}
      style={zone.color ? { borderColor: zone.color } : undefined}
      data-testid={`zone-node-${zone.id}`}
    >
      <NodeResizer
        minWidth={260}
        minHeight={180}
        isVisible={Boolean(selected)}
        lineClassName="topo-zone-resize-line"
        handleClassName="topo-zone-resize-handle"
        onResizeEnd={(_ev, params) => {
          onResizeEnd?.(zone.id, params.x, params.y, params.width, params.height);
        }}
      />

      <Handle
        type="target"
        position={Position.Left}
        className="topo-handle topo-handle-zone"
        title="Connect Pivot / Firewall / Trust into Zone"
      />

      <div className="topo-zone-corner tl" aria-hidden="true" />
      <div className="topo-zone-corner tr" aria-hidden="true" />
      <div className="topo-zone-corner bl" aria-hidden="true" />
      <div className="topo-zone-corner br" aria-hidden="true" />

      <div className="topo-zone-header">
        <div className="topo-zone-title-cluster">
          <span className="topo-zone-hazard" aria-hidden="true">{'///'}</span>
          <span className="topo-zone-kind-badge">
            <CyberIcon name={meta.icon} size={11} />
            <span>{meta.shortLabel}</span>
          </span>
          <strong className="topo-zone-name" title={zone.name}>
            {zone.name}
          </strong>
        </div>
        <span className="topo-zone-count" title={`${hostCount} host(s) in zone`}>
          {hostCount} {hostCount === 1 ? 'HOST' : 'HOSTS'}
        </span>
      </div>

      <div className="topo-zone-meta-row">
        {zone.cidr && <code className="topo-zone-chip">{zone.cidr}</code>}
        {zone.domain && <span className="topo-zone-chip is-domain">{zone.domain}</span>}
        {zone.vlan && <span className="topo-zone-chip">VLAN {zone.vlan}</span>}
      </div>

      {zone.notes && (
        <div className="topo-zone-notes" title={zone.notes}>
          {zone.notes}
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        className="topo-handle topo-handle-zone"
        title="Connect Zone outward (Firewall / AD Trust / Route)"
      />
    </div>
  );
};
