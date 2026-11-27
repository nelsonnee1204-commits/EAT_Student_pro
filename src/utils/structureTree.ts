import type { ArticleAST, StructureData, StructureTreeNode } from '../types/article';

export type StructureRoleColor = 'indigo' | 'amber' | 'emerald' | 'purple';

export interface RoleVisualMeta {
  zhLabel: string;
  enTag: string;
  color: StructureRoleColor;
}

const ROLE_META_MAP: Record<string, RoleVisualMeta> = {
  thesis: { zhLabel: '立论', enTag: 'THESIS', color: 'indigo' },
  evidence_group: { zhLabel: '论据组', enTag: 'EVIDENCE', color: 'amber' },
  example: { zhLabel: '例证', enTag: 'EXAMPLE', color: 'amber' },
  extension: { zhLabel: '深入', enTag: 'EXTENSION', color: 'emerald' },
  conclusion: { zhLabel: '结语', enTag: 'CONCLUSION', color: 'purple' },
};

export function getRoleVisualMeta(role?: string): RoleVisualMeta {
  if (role && ROLE_META_MAP[role]) {
    return ROLE_META_MAP[role];
  }
  return { zhLabel: '段落', enTag: 'SECTION', color: 'indigo' };
}

export interface FlattenedTreeNode {
  node: StructureTreeNode;
  depth: number;
  parentId: string | null;
  branchId: string;
  paragraphIds: string[];
  roleMeta: RoleVisualMeta;
}

export interface ParagraphStructureMeta {
  paragraphId: string;
  paragraphIndex: number;
  paragraphCode: string; // e.g. "P1"
  nodeId: string;
  branchId: string;
  nodeLabel: string;
  parentLabel?: string;
  structureRole: string;
  roleMeta: RoleVisualMeta;
}

export interface NormalizedStructureIndex {
  paradigmLabel: string;
  root: StructureTreeNode;
  branches: StructureTreeNode[];
  nodesById: Record<string, FlattenedTreeNode>;
  paragraphMetaMap: Record<string, ParagraphStructureMeta>;
  defaultNodeId: string;
  defaultParagraphId: string;
}

/** Collect all unique paragraph IDs under a structure tree node in document order. */
export function collectNodeParagraphIds(
  node: StructureTreeNode,
  validParagraphIds?: Set<string>
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const pushRef = (pid: string) => {
    if (validParagraphIds && !validParagraphIds.has(pid)) return;
    if (!seen.has(pid)) {
      seen.add(pid);
      ordered.push(pid);
    }
  };

  const walk = (curr: StructureTreeNode) => {
    for (const ref of curr.paragraphRefs ?? []) {
      pushRef(ref);
    }
    for (const child of curr.children ?? []) {
      walk(child);
    }
  };

  walk(node);
  return ordered;
}

/** Format paragraph IDs concisely for display, e.g. "P1" or "P2–P4" or "P2, P4". */
export function formatParagraphSpan(paragraphIds: string[]): string {
  if (paragraphIds.length === 0) return '';
  const nums = paragraphIds.map((pid) => {
    const match = /\d+/.exec(pid);
    return match ? parseInt(match[0], 10) : NaN;
  });
  if (nums.some((n) => Number.isNaN(n))) {
    return paragraphIds.map((p) => p.toUpperCase()).join(', ');
  }
  if (nums.length === 1) {
    return `P${nums[0]}`;
  }
  const sorted = [...nums].sort((a, b) => a - b);
  const isContiguous = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  if (isContiguous) {
    return `P${sorted[0]}–P${sorted[sorted.length - 1]}`;
  }
  return sorted.map((n) => `P${n}`).join(', ');
}

/** Build a complete normalized lookup index from any StructureData + ArticleAST. */
export function buildStructureIndex(
  structure: StructureData | null | undefined,
  ast: ArticleAST
): NormalizedStructureIndex {
  const astParagraphs = ast.content ?? [];
  const validParagraphIds = new Set(astParagraphs.map((p) => p.id));

  // Fallback synthetic structure if structureData is missing or empty
  const fallbackRoot: StructureTreeNode = {
    id: 'struct_root_fallback',
    role: 'thesis',
    label: ast.title || '文章结构脉络',
    children: astParagraphs.map((p, idx) => ({
      id: `struct_fallback_${p.id}`,
      role: idx === 0 ? 'thesis' : idx === astParagraphs.length - 1 ? 'conclusion' : 'example',
      label: p.structureRole || `第 ${idx + 1} 段`,
      paragraphRefs: [p.id],
    })),
  };

  const hasValidTree = Boolean(structure?.root?.id && (structure.root.children?.length || structure.root.paragraphRefs?.length));
  const root = hasValidTree ? structure!.root : fallbackRoot;
  const branches = root.children?.length ? root.children : [root];
  const paradigmLabel = (structure?.label && structure.label.trim()) || '全篇结构脉络';

  const nodesById: Record<string, FlattenedTreeNode> = {};

  const indexTree = (
    node: StructureTreeNode,
    depth: number,
    parentId: string | null,
    branchId: string
  ) => {
    const paragraphIds = collectNodeParagraphIds(node, validParagraphIds);
    nodesById[node.id] = {
      node,
      depth,
      parentId,
      branchId,
      paragraphIds,
      roleMeta: getRoleVisualMeta(node.role),
    };
    for (const child of node.children ?? []) {
      indexTree(child, depth + 1, node.id, depth === 0 ? child.id : branchId);
    }
  };

  indexTree(root, 0, null, root.id);

  // Map every AST paragraph to its deepest matching node in the structure tree
  const paragraphMetaMap: Record<string, ParagraphStructureMeta> = {};
  astParagraphs.forEach((para, idx) => {
    const candidates = Object.values(nodesById).filter((entry) =>
      entry.node.paragraphRefs?.includes(para.id)
    );
    // Prefer deepest match (leaf node over root/group)
    candidates.sort((a, b) => b.depth - a.depth);
    const best = candidates[0];
    const parentEntry = best?.parentId && best.parentId !== root.id ? nodesById[best.parentId] : undefined;
    const roleMeta = best ? best.roleMeta : getRoleVisualMeta(idx === 0 ? 'thesis' : idx === astParagraphs.length - 1 ? 'conclusion' : 'example');

    paragraphMetaMap[para.id] = {
      paragraphId: para.id,
      paragraphIndex: idx + 1,
      paragraphCode: `P${idx + 1}`,
      nodeId: best?.node.id ?? root.id,
      branchId: best?.branchId ?? root.id,
      nodeLabel: best?.node.label ?? para.structureRole ?? `第 ${idx + 1} 段`,
      parentLabel: parentEntry?.node.label,
      structureRole: para.structureRole || best?.node.label || roleMeta.zhLabel,
      roleMeta,
    };
  });

  const firstBranch = branches[0];
  const defaultNodeId = firstBranch?.id ?? root.id;
  const defaultParagraphId =
    collectNodeParagraphIds(firstBranch ?? root, validParagraphIds)[0] ??
    astParagraphs[0]?.id ??
    'p001';

  return {
    paradigmLabel,
    root,
    branches,
    nodesById,
    paragraphMetaMap,
    defaultNodeId,
    defaultParagraphId,
  };
}
