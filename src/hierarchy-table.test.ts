import { describe, it, expect } from 'vitest';
import { renderHierarchyTable, dropLocations } from './hierarchy-table.js';

const WIDE = 200;

const node = (name: string, companyId: number, extra: Record<string, unknown> = {}) => ({ name, companyId, ...extra });
const sub = (typeDescription: string) => ({ subUnitTypeInfo: { typeId: 4, typeDescription } });
const location = (name: string, companyId: number, extra: Record<string, unknown> = {}) =>
  node(name, companyId, { subUnitTypeInfo: { typeId: 1, typeDescription: 'Location' }, ...extra });

function item(attributes: Record<string, unknown>, meta: Record<string, unknown>, type = 'CorporateHierarchy') {
  return { id: 'x', type, attributes, meta };
}

// Cells of one grid column (0 = Name), excluding the header, with the single padding space removed.
function column(out: string, index: number): string[] {
  return out.split('\n')
    .filter(line => line.startsWith('|') && !line.startsWith('| Name'))
    .map(line => line.split('|')[index + 1].slice(1).trimEnd());
}

const acme = item(
  {
    companyId: 344589814,
    parentage: [{ companyName: 'Acme Global Holdings', companyId: '100200300' }],
    familyTree: [
      node('Acme Global Holdings', 100200300, {
        city: 'New York', state: 'NY',
        familyNodes: [
          node('Acme Corp', 344589814, {
            city: 'Austin', state: 'TX', ...sub('Subsidiary'),
            familyNodes: [
              node('Acme Labs', 555111222, { city: 'Boston', state: 'MA', ...sub('Acquisition') }),
              node('Acme Europe Ltd', 555111333, { city: 'London', ...sub('Subsidiary') }),
            ],
          }),
          node('Acme Services LLC', 777000111, { city: 'Denver', state: 'CO', ...sub('Subsidiary'), familyNodes: [] }),
        ],
      }),
    ],
  },
  { matchStatus: 'FULL_MATCH', input: { companyName: 'Acme Corp', companyId: 344589814 } },
);

describe('renderHierarchyTable', () => {
  it('renders a header, the parentage and a tree-indented grid for a full match', () => {
    const out = renderHierarchyTable({ data: [acme] }, WIDE);
    const lines = out.split('\n');
    expect(lines[0]).toBe('Acme Corp (id 344589814) · FULL_MATCH');
    expect(lines[1]).toBe('Parentage: Acme Global Holdings');
    expect(out).toContain('+--');
    expect(out).toMatch(/\| Name\s+\| Company ID\s+\| Relationship\s+\| Location\s+\|/);
    expect(column(out, 0)).toEqual([
      'Acme Global Holdings',
      '├─ Acme Corp',
      '│  ├─ Acme Labs',
      '│  └─ Acme Europe Ltd',
      '└─ Acme Services LLC',
    ]);
    expect(column(out, 1)).toEqual(['100200300', '344589814', '555111222', '555111333', '777000111']);
    expect(column(out, 2)).toEqual(['', 'Subsidiary', 'Acquisition', 'Subsidiary', 'Subsidiary']);
    expect(column(out, 3)).toEqual(['New York, NY', 'Austin, TX', 'Boston, MA', 'London', 'Denver, CO']);
  });

  it('uses │ continuation under non-last nodes and blanks under last nodes at depth 3', () => {
    const tree = item(
      {
        familyTree: [node('R', 1, {
          familyNodes: [
            node('A', 2, { ...sub('Subsidiary'), familyNodes: [node('A1', 3, sub('Subsidiary')), node('A2', 4, sub('Subsidiary'))] }),
            node('B', 5, { ...sub('Subsidiary'), familyNodes: [node('B1', 6, sub('Subsidiary'))] }),
          ],
        })],
      },
      { matchStatus: 'FULL_MATCH', input: { companyId: 1 } },
    );
    expect(column(renderHierarchyTable({ data: [tree] }, WIDE), 0)).toEqual([
      'R', '├─ A', '│  ├─ A1', '│  └─ A2', '└─ B', '   └─ B1',
    ]);
  });

  it('renders every root when familyTree has several', () => {
    const multi = item(
      { familyTree: [node('Root One', 1), node('Root Two', 2)] },
      { matchStatus: 'FULL_MATCH', input: { companyId: 1 } },
    );
    expect(column(renderHierarchyTable({ data: [multi] }, WIDE), 0)).toEqual(['Root One', 'Root Two']);
  });

  it('tolerates missing city/state and null or absent familyNodes', () => {
    const sparse = item(
      {
        familyTree: [node('Top', 1, {
          state: 'NY',
          familyNodes: [
            node('NoPlace', 2, { ...sub('Subsidiary'), familyNodes: null }),
            node('Other', 3, { city: 'Paris' }),
          ],
        })],
      },
      { matchStatus: 'FULL_MATCH', input: { companyId: 1 } },
    );
    const out = renderHierarchyTable({ data: [sparse] }, WIDE);
    expect(column(out, 3)).toEqual(['NY', '', 'Paris']);
    expect(column(out, 2)).toEqual(['', 'Subsidiary', '']);
  });

  it('prints only the header and warnings for a NoMatch', () => {
    const miss = { id: 'y', type: 'NoMatch', meta: { matchStatus: 'NO_MATCH', input: { companyName: 'Foo Inc' } } };
    const out = renderHierarchyTable({ data: [miss] }, WIDE);
    expect(out).toBe('Foo Inc · NO_MATCH');
  });

  it('prints an unknown status and its warnings without a grid', () => {
    const odd = item(
      { familyTree: [node('Top', 1)] },
      {
        matchStatus: 'SOMETHING_NEW',
        input: { companyWebsite: 'https://foo.com' },
        warnings: [{ code: 'W1', message: 'careful', fields: [] }],
      },
    );
    const out = renderHierarchyTable({ data: [odd] }, WIDE);
    expect(out).toBe('https://foo.com · SOMETHING_NEW\nwarning: W1: careful');
  });

  it('names the matched company in the header, not the input the API echoes', () => {
    const youtube = item(
      { companyId: 2, familyTree: [node('Google', 1, { familyNodes: [node('YouTube', 2, sub('Subsidiary'))] })] },
      { matchStatus: 'FULL_MATCH', input: { companyName: 'youtube' } },
    );
    expect(renderHierarchyTable({ data: [youtube] }, WIDE).split('\n')[0]).toBe('YouTube (id 2) · FULL_MATCH');
  });

  it('pairs the input name with the matched ID when familyTree was not requested', () => {
    const bare = item({ companyId: 9 }, { matchStatus: 'FULL_MATCH', input: { companyName: 'stripe' } });
    expect(renderHierarchyTable({ data: [bare] }, WIDE)).toBe('stripe (id 9) · FULL_MATCH');
  });

  it('prints only the header when familyTree was not requested', () => {
    const bare = item({ companyId: 5 }, { matchStatus: 'FULL_MATCH', input: { companyId: 5 } });
    expect(renderHierarchyTable({ data: [bare] }, WIDE)).toBe('id 5 · FULL_MATCH');
  });

  it('separates multiple items with a blank line, in input order', () => {
    const miss = { id: 'y', type: 'NoMatch', meta: { matchStatus: 'NO_MATCH', input: { companyName: 'Foo Inc' } } };
    const out = renderHierarchyTable({ data: [miss, acme] }, WIDE);
    expect(out.startsWith('Foo Inc · NO_MATCH\n\nAcme Corp (id 344589814) · FULL_MATCH')).toBe(true);
  });

  it('returns (no results) for an empty response', () => {
    expect(renderHierarchyTable({ data: [] }, WIDE)).toBe('(no results)');
  });
});

describe('dropLocations', () => {
  const company = (name: string, companyId: number, extra: Record<string, unknown> = {}) =>
    node(name, companyId, { subUnitTypeInfo: { typeId: 4 }, ...extra });
  const match = (familyTree: unknown[]) =>
    item({ companyId: 2, familyTree }, { matchStatus: 'FULL_MATCH', input: { companyId: 2 } });

  it('prunes locations at every depth, keeping companies in order, without mutating the input', () => {
    const response = {
      data: [match([node('Google', 1, {
        familyNodes: [
          location('Google NYC', 10),
          company('YouTube', 2, { familyNodes: [location('YouTube LA', 11), company('Next', 3)] }),
          location('Google Zurich', 12, { familyNodes: [] }),
          company('Waymo', 4, { familyNodes: null }),
        ],
      })])],
    };
    const before = JSON.stringify(response);
    const pruned = dropLocations(response) as any;
    expect(pruned.data[0].attributes.familyTree).toEqual([node('Google', 1, {
      familyNodes: [company('YouTube', 2, { familyNodes: [company('Next', 3)] }), company('Waymo', 4, { familyNodes: null })],
    })]);
    expect(pruned.data[0].attributes.companyId).toBe(2);
    expect(JSON.stringify(response)).toBe(before);
  });

  it("moves a dropped location's company descendants up to its parent", () => {
    const response = { data: [match([node('Root', 1, { familyNodes: [location('Office', 10, { familyNodes: [company('Child Co', 5)] })] })])] };
    expect((dropLocations(response) as any).data[0].attributes.familyTree).toEqual([
      node('Root', 1, { familyNodes: [company('Child Co', 5)] }),
    ]);
  });

  it('leaves NoMatch items and items without a familyTree as they are', () => {
    const miss = { id: 'y', type: 'NoMatch', meta: { matchStatus: 'NO_MATCH', input: { companyName: 'Foo Inc' } } };
    const bare = item({ companyId: 5 }, { matchStatus: 'FULL_MATCH', input: { companyId: 5 } });
    expect(dropLocations({ data: [miss, bare] })).toEqual({ data: [miss, bare] });
  });
});
