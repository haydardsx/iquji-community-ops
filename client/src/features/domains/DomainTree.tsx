import { IqujiButton } from "@iquji-community/web-component";
import { type ReactNode, useState } from "react";
import type { Domain } from "@/contracts/types";
import { useI18n } from "@/shared/i18n";
import { OpsIcon as IqujiIcon } from "@/shared/ui/ops-icon";
import {
  buildDomainTree,
  type DomainTreeNode,
  flattenDomainTree,
  splitDomainPrefix,
} from "./domain-model";
import "./domain-tree.css";

/** 搜索保留祖先，并临时展开匹配路径，不改变用户的折叠记录。 */
export function visibleDomainRows(domains: Domain[], collapsed: Set<string>, query = "") {
  const tree = buildDomainTree(domains);
  const keyword = query.trim().toLowerCase();
  if (!keyword) return flattenDomainTree(tree, collapsed);
  const include = (node: DomainTreeNode): DomainTreeNode | null => {
    const children = node.children
      .map(include)
      .filter((child): child is DomainTreeNode => child !== null);
    return node.domain.name.toLowerCase().includes(keyword) || children.length
      ? { ...node, children }
      : null;
  };
  return flattenDomainTree(
    tree.map(include).filter((node): node is DomainTreeNode => node !== null),
    new Set(),
  );
}

export function DomainTreeCell({
  node,
  collapsed,
  onToggle,
  searching = false,
}: {
  node: DomainTreeNode;
  collapsed: boolean;
  onToggle: () => void;
  searching?: boolean;
}) {
  const { t } = useI18n();
  const name = splitDomainPrefix(node.domain.name, node.parent?.name);
  return (
    <span className="ops-domain-tree-cell">
      {node.depth > 0 ? (
        <span
          className="ops-domain-tree-indent"
          style={{ width: node.depth * 18 }}
          aria-hidden="true"
        />
      ) : null}
      {node.hasChildren ? (
        <IqujiButton
          compact
          variant="ghost"
          className="ops-domain-tree-toggle"
          aria-label={t(
            collapsed && !searching ? "domains.expandBranch" : "domains.collapseBranch",
            { name: node.domain.name },
          )}
          aria-expanded={!collapsed || searching}
          disabled={searching}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        >
          <IqujiIcon
            decorative
            name={collapsed && !searching ? "chevron-right" : "chevron-down"}
            size={14}
          />
        </IqujiButton>
      ) : (
        <span className="ops-domain-tree-leaf-spacer" />
      )}
      <IqujiIcon decorative name={node.depth ? "link" : "globe"} size={16} />
      <span className="ops-domain-tree-name">
        <strong>{name.prefix}</strong>
        <span className="ops-muted">{name.parentSuffix}</span>
      </span>
    </span>
  );
}

export function DomainTree({
  domains,
  selectedId,
  onSelect,
  query = "",
  trailing,
}: {
  domains: Domain[];
  selectedId?: string;
  onSelect: (id: string) => void;
  query?: string;
  trailing?: (domain: Domain) => ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const rows = visibleDomainRows(domains, collapsed, query);
  return (
    <div className="ops-domain-directory">
      {rows.map((node) => (
        <div
          key={node.domain.id}
          className="ops-domain-directory-row"
          data-selected={selectedId === node.domain.id || undefined}
          data-ops-guide-domain={node.domain.id}
        >
          <DomainTreeCell
            node={node}
            collapsed={collapsed.has(node.domain.id)}
            searching={Boolean(query.trim())}
            onToggle={() =>
              setCollapsed((old) => {
                const next = new Set(old);
                if (next.has(node.domain.id)) next.delete(node.domain.id);
                else next.add(node.domain.id);
                return next;
              })
            }
          />
          <IqujiButton
            className="ops-domain-directory-select"
            variant="ghost"
            aria-label={node.domain.name}
            aria-pressed={selectedId === node.domain.id}
            onClick={() => onSelect(node.domain.id)}
          />
          {trailing ? (
            <span className="ops-domain-directory-trailing">{trailing(node.domain)}</span>
          ) : null}
        </div>
      ))}
    </div>
  );
}
