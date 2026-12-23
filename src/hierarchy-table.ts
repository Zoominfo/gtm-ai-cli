import { toTable } from './output.js';

type Obj = Record<string, unknown>;

interface FamilyNode {
  name?: string;
  companyId?: number | string;
  city?: string;
  state?: string;
  subUnitTypeInfo?: { typeId?: number; typeDescription?: string };
  familyNodes?: FamilyNode[] | null;
}

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

function label(input: Obj): string {
  const id = text(input.companyId);
  const name = text(input.companyName) || text(input.companyWebsite);
  if (name) return id ? `${name} (id ${id})` : name;
  return id ? `id ${id}` : 'input';
}

const children = (node: FamilyNode): FamilyNode[] => (Array.isArray(node.familyNodes) ? node.familyNodes : []);

function findNode(nodes: FamilyNode[], companyId: string): FamilyNode | undefined {
  for (const node of nodes) {
    if (text(node.companyId) === companyId) return node;
    const found = findNode(children(node), companyId);
    if (found) return found;
  }
  return undefined;
}

// Names the company the API matched (its ID, and its name from the tree) rather than echoing
// the input, which the API may have normalized (e.g. lowercased) and which may carry no ID.
function headerLabel(input: Obj, attributes: Obj, tree: FamilyNode[]): string {
  const matchedId = text(attributes.companyId);
  if (!matchedId) return label(input);
  const name = text(findNode(tree, matchedId)?.name);
  return label({ ...input, companyId: matchedId, ...(name ? { companyName: name } : {}) });
}

// Location is the one subunit type the API labels; company nodes carry other type IDs.
const LOCATION_TYPE_ID = 1;

function withoutLocationNodes(nodes: FamilyNode[]): FamilyNode[] {
  return nodes.flatMap(node => {
    const isLocation = node.subUnitTypeInfo?.typeId === LOCATION_TYPE_ID;
    if (!Array.isArray(node.familyNodes)) return isLocation ? [] : [node];
    const kept = withoutLocationNodes(node.familyNodes);
    // A dropped location's company descendants move up to its parent rather than vanish.
    return isLocation ? kept : [{ ...node, familyNodes: kept }];
  });
}

// A Corporate Hierarchy Enrich response with office locations pruned from every family tree.
export function dropLocations(response: unknown): unknown {
  if (!isObj(response) || !Array.isArray(response.data)) return response;
  return {
    ...response,
    data: response.data.map(item => {
      if (!isObj(item) || !isObj(item.attributes) || !Array.isArray(item.attributes.familyTree)) return item;
      const familyTree = withoutLocationNodes(item.attributes.familyTree as FamilyNode[]);
      return { ...item, attributes: { ...item.attributes, familyTree } };
    }),
  };
}

// Depth-first rows for one tree. `prefix` is the continuation drawn for the ancestors.
function treeRows(node: FamilyNode, prefix: string, connector: string, rows: Obj[]): void {
  rows.push({
    Name: `${prefix}${connector}${text(node.name)}`,
    'Company ID': text(node.companyId),
    Relationship: text(node.subUnitTypeInfo?.typeDescription),
    Location: [node.city, node.state].filter(Boolean).join(', '),
  });
  const kids = children(node);
  // A root (no connector) keeps its children at the left edge.
  const childPrefix = connector === '' ? prefix : prefix + (connector === '└─ ' ? '   ' : '│  ');
  kids.forEach((child, i) => {
    treeRows(child, childPrefix, i === kids.length - 1 ? '└─ ' : '├─ ', rows);
  });
}

function renderItem(raw: unknown, termWidth: number | undefined): string {
  const item = isObj(raw) ? raw : {};
  const meta = isObj(item.meta) ? item.meta : {};
  const attributes = isObj(item.attributes) ? item.attributes : {};
  const status = text(meta.matchStatus) || 'UNKNOWN';

  const tree = Array.isArray(attributes.familyTree) ? (attributes.familyTree as FamilyNode[]) : [];

  const lines = [`${headerLabel(isObj(meta.input) ? meta.input : {}, attributes, tree)} · ${status}`];

  const parentage = Array.isArray(attributes.parentage) ? attributes.parentage.filter(isObj) : [];
  if (parentage.length > 0) lines.push(`Parentage: ${parentage.map(p => text(p.companyName)).join(' → ')}`);

  const warnings = Array.isArray(meta.warnings) ? meta.warnings.filter(isObj) : [];
  for (const w of warnings) lines.push(`warning: ${text(w.code)}: ${text(w.message)}`);

  if (status === 'FULL_MATCH' && tree.length > 0) {
    const rows: Obj[] = [];
    for (const root of tree) treeRows(root, '', '', rows);
    lines.push('', toTable(rows, termWidth));
  }
  return lines.join('\n');
}

// Render a Corporate Hierarchy Enrich response: per input, a header (match status, parentage,
// warnings) and, for a match, a grid whose Name column is indented as a tree.
export function renderHierarchyTable(response: unknown, termWidth?: number): string {
  const data = isObj(response) && Array.isArray(response.data) ? response.data : [];
  if (data.length === 0) return '(no results)';
  return data.map(item => renderItem(item, termWidth)).join('\n\n');
}
