import { describe, it, expect } from 'vitest';
import {
  buildCompaniesSearchArgs, buildCompaniesEnrichEntry, buildCompaniesSimilarArgs, normalizeCompaniesEnrichEntries,
  buildCompaniesHierarchyBody, normalizeHierarchyEntries, resolveHierarchyEntries,
} from './companies.js';

describe('buildCompaniesSearchArgs', () => {
  it('omits all keys when no flags are passed', () => {
    expect(buildCompaniesSearchArgs({})).toEqual({});
  });

  it('maps simple flags to MCP arg names (kebab to camel)', () => {
    expect(buildCompaniesSearchArgs({
      name: 'Acme',
      domain: 'https://acme.com',
      industry: 'software,software.health',
      metro: 'CA - San Francisco',
    })).toEqual({
      companyName: 'Acme',
      companyWebsite: 'https://acme.com',
      industryList: ['software', 'software.health'],
      metroRegion: 'CA - San Francisco',
    });
  });

  it('coerces numeric flags to integers', () => {
    expect(buildCompaniesSearchArgs({
      employeesMin: '100',
      employeesMax: '500',
      revenueMin: '1000',
      revenueMax: '5000',
      page: '2',
      pageSize: '50',
    })).toEqual({
      employeeRangeMinimum: 100,
      employeeRangeMaximum: 500,
      revenueMin: 1000,
      revenueMax: 5000,
      page: 2,
      pageSize: 50,
    });
  });

  it('maps zip radius alongside zip', () => {
    expect(buildCompaniesSearchArgs({ zip: '02110', zipRadius: '50' })).toEqual({
      zipCode: '02110',
      zipCodeRadiusMiles: '50',
    });
  });

  it('maps ticker and type to their *List variants', () => {
    expect(buildCompaniesSearchArgs({ ticker: ['ZI', 'CRM'], type: 'private,public' })).toEqual({
      companyTickerList: ['ZI', 'CRM'],
      companyTypeList: ['private', 'public'],
    });
  });

  it('maps funding round flags to their typed list params', () => {
    expect(buildCompaniesSearchArgs({ recentFundingRound: 'Series A, Series B' })).toEqual({
      recentFundingRoundTypes: ['Series A', 'Series B'],
    });
    expect(buildCompaniesSearchArgs({ anyFundingRound: 'Angel/Seed' })).toEqual({
      allFundingRoundTypes: ['Angel/Seed'],
    });
  });

  it('rejects recent and any funding round filters together', () => {
    expect(() => buildCompaniesSearchArgs({ recentFundingRound: 'Seed', anyFundingRound: 'IPO' })).toThrow(/not both/);
  });

  it('drops empty strings (falsy in TS so they are skipped)', () => {
    expect(buildCompaniesSearchArgs({ name: '', domain: 'https://acme.com' })).toEqual({
      companyWebsite: 'https://acme.com',
    });
  });
});

describe('buildCompaniesEnrichEntry', () => {
  it('returns null when no identifier is provided', () => {
    expect(buildCompaniesEnrichEntry({})).toBeNull();
  });

  it('maps identifier flags to the MCP enrich entry shape', () => {
    expect(buildCompaniesEnrichEntry({
      id: '12345',
      name: 'Acme',
      domain: 'acme.com',
      website: 'https://acme.com',
      ticker: 'ACME',
      ip: '8.8.8.8',
    })).toEqual({
      companyId: '12345',
      companyName: 'Acme',
      domain: 'acme.com',
      companyWebsite: 'https://acme.com',
      companyTicker: 'ACME',
      ipAddress: '8.8.8.8',
    });
  });

  it('returns a single-key entry when only one identifier is provided', () => {
    expect(buildCompaniesEnrichEntry({ id: '12345' })).toEqual({ companyId: '12345' });
  });
});

describe('buildCompaniesSimilarArgs', () => {
  it('coerces --id to an integer zoominfoCompanyId', () => {
    expect(buildCompaniesSimilarArgs({ id: '344589814' })).toEqual({ zoominfoCompanyId: 344589814 });
  });

  it('falls back to companyName when no id is given', () => {
    expect(buildCompaniesSimilarArgs({ name: 'Stripe' })).toEqual({ companyName: 'Stripe' });
  });

  it('sets same-attribute filters only when passed, and coerces page size', () => {
    expect(buildCompaniesSimilarArgs({
      id: '1',
      sameIndustry: true,
      sameCountry: true,
      sameRevenueRange: true,
      sameEmployeeRange: true,
      pageSize: '10',
    })).toEqual({
      zoominfoCompanyId: 1,
      sameIndustry: true,
      sameCountry: true,
      sameRevenueRange: true,
      sameEmployeeRange: true,
      pageSize: 10,
    });
  });

  it('requires --id or --name', () => {
    expect(() => buildCompaniesSimilarArgs({})).toThrow(/--id or --name/);
  });

  it('rejects non-integer ids', () => {
    expect(() => buildCompaniesSimilarArgs({ id: 'stripe.com' })).toThrow(/integer/);
  });
});

describe('normalizeCompaniesEnrichEntries', () => {
  it('passes MCP identifier keys through unchanged', () => {
    const entries = [{ domain: 'stripe.com' }, { companyWebsite: 'https://acme.com' }, { companyId: '12345' }];
    expect(normalizeCompaniesEnrichEntries(entries)).toEqual(entries);
  });

  it('maps flag-style aliases to MCP keys', () => {
    expect(normalizeCompaniesEnrichEntries([
      { website: 'https://stripe.com' },
      { id: '12345', name: 'Acme', ticker: 'ACME', ip: '8.8.8.8' },
    ])).toEqual([
      { companyWebsite: 'https://stripe.com' },
      { companyId: '12345', companyName: 'Acme', companyTicker: 'ACME', ipAddress: '8.8.8.8' },
    ]);
  });

  it('passes numeric IDs as strings, as the enrich tool expects', () => {
    expect(normalizeCompaniesEnrichEntries([{ id: 24231957 }])).toEqual([{ companyId: '24231957' }]);
  });

  it('rejects unsupported keys instead of dropping them', () => {
    expect(() => normalizeCompaniesEnrichEntries([{ domain: 'stripe.com' }, { url: 'acme.com' }]))
      .toThrow(/entry 2 has unsupported key\(s\): url/);
  });

  it('rejects empty and non-object entries', () => {
    expect(() => normalizeCompaniesEnrichEntries([{}])).toThrow(/entry 1 has no identifier/);
    expect(() => normalizeCompaniesEnrichEntries(['stripe.com'])).toThrow(/entry 1 must be an object/);
  });
});

describe('buildCompaniesHierarchyBody', () => {
  it('wraps entries in the JSON:API body with the default output fields', () => {
    expect(buildCompaniesHierarchyBody([{ companyId: 344589814 }])).toEqual({
      data: {
        type: 'CorporateHierarchyEnrich',
        attributes: {
          matchCompanyInput: [{ companyId: 344589814 }],
          outputFields: ['companyId', 'familyTree'],
        },
      },
    });
  });

  it('replaces the default output fields when fields are given', () => {
    const body = buildCompaniesHierarchyBody([{ companyName: 'Acme' }], ['companyId']) as any;
    expect(body.data.attributes.outputFields).toEqual(['companyId']);
  });

  it('requires at least one entry', () => {
    expect(() => buildCompaniesHierarchyBody([])).toThrow(/at least one/i);
  });

  it('accepts exactly 25 entries and rejects 26', () => {
    const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ companyId: i + 1 }));
    expect(() => buildCompaniesHierarchyBody(entries(25))).not.toThrow();
    expect(() => buildCompaniesHierarchyBody(entries(26))).toThrow(/25/);
  });
});

describe('normalizeHierarchyEntries', () => {
  it('maps id to a numeric companyId, from a number or a numeric string', () => {
    expect(normalizeHierarchyEntries([{ id: 5 }])).toEqual([{ companyId: 5 }]);
    expect(normalizeHierarchyEntries([{ id: '5' }])).toEqual([{ companyId: 5 }]);
  });

  it('maps name and website aliases', () => {
    expect(normalizeHierarchyEntries([{ name: 'Acme', website: 'https://acme.com' }])).toEqual([
      { companyName: 'Acme', companyWebsite: 'https://acme.com' },
    ]);
  });

  it('rejects a non-numeric companyId, naming the entry', () => {
    expect(() => normalizeHierarchyEntries([{ id: 'abc' }])).toThrow('entry 1: companyId must be an integer ZoomInfo ID (got "abc")');
  });

  it('rejects keys the endpoint does not accept', () => {
    expect(() => normalizeHierarchyEntries([{ ticker: 'X' }])).toThrow(/unsupported/i);
  });

  it('rejects an entry with no identifier', () => {
    expect(() => normalizeHierarchyEntries([{}])).toThrow(/no identifier/i);
  });
});

describe('resolveHierarchyEntries', () => {
  it('builds one entry from identifier flags, with a numeric companyId', () => {
    expect(resolveHierarchyEntries({ id: '344589814', name: 'Acme', website: 'https://acme.com' })).toEqual([
      { companyId: 344589814, companyName: 'Acme', companyWebsite: 'https://acme.com' },
    ]);
  });

  it('normalizes entries read from --file', () => {
    expect(resolveHierarchyEntries({ file: 'x.json' }, [{ id: 1 }, { name: 'Acme' }])).toEqual([
      { companyId: 1 },
      { companyName: 'Acme' },
    ]);
  });

  it('rejects a non-numeric --id, naming the flag', () => {
    expect(() => resolveHierarchyEntries({ id: 'abc' })).toThrow('--id must be an integer ZoomInfo ID (got "abc")');
  });

  it('rejects identifier flags combined with --file', () => {
    expect(() => resolveHierarchyEntries({ id: '1', file: 'x.json' }, [{ id: 2 }])).toThrow(/either/i);
  });

  it('requires an identifier or --file', () => {
    expect(() => resolveHierarchyEntries({})).toThrow(/--id/);
  });

  it('ignores identifier flags the endpoint does not take', () => {
    expect(() => resolveHierarchyEntries({ ticker: 'X' } as any)).toThrow(/--id/);
  });
});
