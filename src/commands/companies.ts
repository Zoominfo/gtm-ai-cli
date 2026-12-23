import type { Command } from 'commander';
import { mcpCall } from '../mcp.js';
import { apiCall } from '../api.js';
import { renderHierarchyTable, dropLocations } from '../hierarchy-table.js';
import { print, FORMAT_OPTION, SELECT_OPTION } from '../output.js';
import { requireSearchFilters, splitList, normalizeEnrichEntries, parseInteger, parseId, readJsonArray } from '../utils.js';

interface CompaniesSearchOptions {
  name?: string;
  domain?: string;
  industry?: string;
  metro?: string;
  state?: string;
  country?: string;
  continent?: string;
  zip?: string;
  zipRadius?: string;
  employees?: string;
  employeesMin?: string;
  employeesMax?: string;
  revenue?: string;
  revenueMin?: string;
  revenueMax?: string;
  type?: string;
  ticker?: string[];
  tech?: string;
  naics?: string;
  sic?: string;
  recentFundingRound?: string;
  anyFundingRound?: string;
  sort?: string;
  page?: string;
  pageSize?: string;
  format?: string;
  select?: string;
}

interface CompaniesEnrichOptions {
  id?: string;
  name?: string;
  domain?: string;
  website?: string;
  ticker?: string;
  ip?: string;
  file?: string;
  fields?: string[];
  format?: string;
  select?: string;
}

interface CompaniesSimilarOptions {
  id?: string;
  name?: string;
  sameIndustry?: boolean;
  sameCountry?: boolean;
  sameRevenueRange?: boolean;
  sameEmployeeRange?: boolean;
  pageSize?: string;
  format?: string;
  select?: string;
}

// Pure mapping from CLI flags to MCP search_companies arguments.
// Exported so unit tests can hit it without a network.
export function buildCompaniesSearchArgs(opts: CompaniesSearchOptions): Record<string, unknown> {
  if (opts.recentFundingRound && opts.anyFundingRound) {
    throw new Error('pass either --recent-funding-round or --any-funding-round, not both');
  }

  const args: Record<string, unknown> = {};

  if (opts.name) args.companyName = opts.name;
  if (opts.domain) args.companyWebsite = opts.domain;
  if (opts.industry) args.industryList = splitList(opts.industry);
  if (opts.metro) args.metroRegion = opts.metro;
  if (opts.state) args.state = opts.state;
  if (opts.country) args.country = opts.country;
  if (opts.continent) args.continent = opts.continent;
  if (opts.zip) args.zipCode = opts.zip;
  if (opts.zipRadius) args.zipCodeRadiusMiles = opts.zipRadius;
  if (opts.employees) args.employeeCount = opts.employees;
  if (opts.employeesMin) args.employeeRangeMinimum = parseInteger(opts.employeesMin, '--employees-min');
  if (opts.employeesMax) args.employeeRangeMaximum = parseInteger(opts.employeesMax, '--employees-max');
  if (opts.revenue) args.revenue = opts.revenue;
  if (opts.revenueMin) args.revenueMin = parseInteger(opts.revenueMin, '--revenue-min');
  if (opts.revenueMax) args.revenueMax = parseInteger(opts.revenueMax, '--revenue-max');
  if (opts.type) args.companyTypeList = splitList(opts.type);
  if (opts.ticker) args.companyTickerList = opts.ticker;
  if (opts.tech) args.techAttributeTagIdList = splitList(opts.tech);
  if (opts.naics) args.naicsCodes = opts.naics;
  if (opts.sic) args.sicCodes = opts.sic;
  if (opts.recentFundingRound) args.recentFundingRoundTypes = splitList(opts.recentFundingRound);
  if (opts.anyFundingRound) args.allFundingRoundTypes = splitList(opts.anyFundingRound);
  if (opts.sort) args.sort = opts.sort;
  if (opts.page) args.page = parseInteger(opts.page, '--page');
  if (opts.pageSize) args.pageSize = parseInteger(opts.pageSize, '--page-size');

  return args;
}

// Build the `companies` array entry for a single-target enrich call from flags.
export function buildCompaniesEnrichEntry(opts: CompaniesEnrichOptions): Record<string, unknown> | null {
  const entry: Record<string, unknown> = {};
  if (opts.id) entry.companyId = opts.id;
  if (opts.name) entry.companyName = opts.name;
  if (opts.domain) entry.domain = opts.domain;
  if (opts.website) entry.companyWebsite = opts.website;
  if (opts.ticker) entry.companyTicker = opts.ticker;
  if (opts.ip) entry.ipAddress = opts.ip;
  return Object.keys(entry).length > 0 ? entry : null;
}

// Identifier keys accepted by the MCP enrich_companies tool.
const COMPANY_ENRICH_KEYS = [
  'companyId', 'companyName', 'companyWebsite', 'domain', 'companyTicker', 'ipAddress',
  'companyPhone', 'companyFax', 'companyStreet', 'companyCity', 'companyState',
  'companyZipCode', 'companyCountry',
] as const;

// Friendly names accepted in --file entries, matching the enrich flags.
const COMPANY_ENRICH_ALIASES: Record<string, string> = {
  id: 'companyId',
  name: 'companyName',
  website: 'companyWebsite',
  ticker: 'companyTicker',
  ip: 'ipAddress',
};

export function normalizeCompaniesEnrichEntries(entries: unknown[]): Record<string, unknown>[] {
  return normalizeEnrichEntries(entries, COMPANY_ENRICH_KEYS, COMPANY_ENRICH_ALIASES);
}

// Corporate hierarchy (REST): the API accepts 1-25 inputs per request.
const HIERARCHY_MAX_ENTRIES = 25;
export const HIERARCHY_DEFAULT_FIELDS: readonly string[] = ['companyId', 'familyTree'];

const HIERARCHY_KEYS = ['companyId', 'companyName', 'companyWebsite'] as const;
const HIERARCHY_ALIASES: Record<string, string> = { id: 'companyId', name: 'companyName', website: 'companyWebsite' };

interface HierarchyEntry {
  companyId?: number;
  companyName?: string;
  companyWebsite?: string;
}

// Unlike enrich_companies, this endpoint takes companyId as a number.
export function normalizeHierarchyEntries(entries: unknown[]): HierarchyEntry[] {
  return normalizeEnrichEntries(entries, HIERARCHY_KEYS, HIERARCHY_ALIASES).map((entry, i) => {
    if (entry.companyId === undefined) return entry as HierarchyEntry;
    return { ...entry, companyId: parseId(String(entry.companyId), `entry ${i + 1}: companyId`) } as HierarchyEntry;
  });
}

// Pure mapping from entries + output fields to the corporate-hierarchy request body.
export function buildCompaniesHierarchyBody(
  entries: Record<string, unknown>[],
  fields: readonly string[] = HIERARCHY_DEFAULT_FIELDS,
): Record<string, unknown> {
  if (entries.length === 0) throw new Error('provide at least one company to look up');
  if (entries.length > HIERARCHY_MAX_ENTRIES) {
    throw new Error(`at most ${HIERARCHY_MAX_ENTRIES} companies per request (got ${entries.length})`);
  }
  return {
    data: {
      type: 'CorporateHierarchyEnrich',
      attributes: { matchCompanyInput: entries, outputFields: [...fields] },
    },
  };
}

interface CompaniesHierarchyOptions {
  id?: string;
  name?: string;
  website?: string;
  file?: string;
  fields?: string[];
  locations: boolean;
  format?: string;
  select?: string;
}

// Entries for the request, from identifier flags or --file entries (already read from disk).
// Mixing the two is an error rather than silently preferring one.
export function resolveHierarchyEntries(
  opts: Pick<CompaniesHierarchyOptions, 'id' | 'name' | 'website' | 'file'>,
  fileEntries?: unknown[],
): HierarchyEntry[] {
  const hasFlags = Boolean(opts.id || opts.name || opts.website);
  if (hasFlags && fileEntries) throw new Error('use either identifier flags or --file, not both');
  if (fileEntries) return normalizeHierarchyEntries(fileEntries);
  if (!hasFlags) throw new Error('provide at least one identifier (--id, --name, --website) or use --file');
  const entry: HierarchyEntry = {};
  if (opts.id) entry.companyId = parseId(opts.id, '--id');
  if (opts.name) entry.companyName = opts.name;
  if (opts.website) entry.companyWebsite = opts.website;
  return [entry];
}

// Pure mapping from CLI flags to MCP find_similar_companies arguments.
export function buildCompaniesSimilarArgs(opts: CompaniesSimilarOptions): Record<string, unknown> {
  if (!opts.id && !opts.name) {
    throw new Error('provide --id or --name');
  }

  const args: Record<string, unknown> = {};

  if (opts.id) args.zoominfoCompanyId = parseId(opts.id, '--id');
  if (opts.name) args.companyName = opts.name;
  if (opts.sameIndustry) args.sameIndustry = true;
  if (opts.sameCountry) args.sameCountry = true;
  if (opts.sameRevenueRange) args.sameRevenueRange = true;
  if (opts.sameEmployeeRange) args.sameEmployeeRange = true;
  if (opts.pageSize) args.pageSize = parseInteger(opts.pageSize, '--page-size');

  return args;
}

export function registerCompanies(program: Command): void {
  const companies = program.command('companies').description('Search, enrich, and find similar companies');

  companies
    .command('search')
    .description("Search ZoomInfo's company database")
    .option('--name <name>', 'Company name')
    .option('--domain <url>', 'Company website (https://example.com)')
    .option('--industry <ids>', 'Industry IDs (comma-separated) — pass the `id` values from `gtm lookup --field industries` (e.g. software.health)')
    .option('--metro <regions>', 'Metro regions (comma-separated) — use `gtm lookup --field metro-regions`')
    .option('--state <states>', 'State or province (comma-separated)')
    .option('--country <countries>', 'Country (comma-separated)')
    .option('--continent <continents>', 'Continent (comma-separated)')
    .option('--zip <code>', 'Zip / postal code (intersected with the other location filters)')
    .option('--zip-radius <miles>', 'Radius in miles around --zip: 10 | 25 | 50 | 100 | 250')
    .option('--employees <ranges>', 'Employee count ranges, e.g. "100to249,250to499"')
    .option('--employees-min <n>', 'Minimum employee count (granular)')
    .option('--employees-max <n>', 'Maximum employee count (granular)')
    .option('--revenue <ranges>', 'Revenue ranges, e.g. "1Mto5M,10Mto25M"')
    .option('--revenue-min <thousands>', 'Min annual revenue in thousands')
    .option('--revenue-max <thousands>', 'Max annual revenue in thousands')
    .option('--type <types>', 'Company type(s), comma-separated: private, public, npo, education, government, other')
    .option('--ticker <symbols...>', 'Stock ticker symbols')
    .option('--tech <productIds>', 'Tech product IDs (comma-separated) — use lookup tech-products')
    .option('--naics <codes>', 'NAICS codes (comma-separated) (legacy)')
    .option('--sic <codes>', 'SIC codes (comma-separated) (legacy)')
    .option('--recent-funding-round <types>', 'Most recent funding round type(s), comma-separated — use `gtm lookup --field funding-round-types`')
    .option('--any-funding-round <types>', 'Funding round type(s) at any point in history, comma-separated (instead of --recent-funding-round)')
    .option('--sort <field>', 'Sort: name | employeeCount | revenue (prefix - for descending)')
    .option('--page <n>', 'Page number', '1')
    .option('--page-size <n>', 'Results per page (max 100)', '25')
    .option(...FORMAT_OPTION)
    .option(...SELECT_OPTION)
    .action(async (opts: CompaniesSearchOptions) => {
      const args = buildCompaniesSearchArgs(opts);
      requireSearchFilters(args, 'gtm companies search', [
        '--name <name>            Company name',
        '--domain <url>           Company website (https://example.com)',
        '--industry <ids>         Industry IDs (use `gtm lookup --field industries`)',
        '--metro <regions>        Metro regions (use `gtm lookup --field metro-regions`)',
        '--employees <ranges>     Employee count ranges (e.g. "100to249,250to499")',
        '--revenue <ranges>       Revenue ranges (e.g. "1Mto5M,10Mto25M")',
        '--tech <productIds>      Tech product IDs (use `gtm lookup --field tech-products`)',
      ]);
      const data = await mcpCall('search_companies', args);
      print(data, opts.format, opts.select);
    });

  companies
    .command('enrich')
    .description('Enrich a company (or up to 10 via --file)')
    .option('--id <companyId>', 'ZoomInfo company ID (most accurate)')
    .option('--name <name>', 'Company name')
    .option('--domain <url>', 'Company domain or website')
    .option('--website <url>', 'Company website URL (https://example.com)')
    .option('--ticker <symbol>', 'Stock ticker symbol')
    .option('--ip <address>', 'IP address')
    .option('--file <path>', 'JSON file with an array of identifier objects (up to 10)')
    .option('--fields <fields...>', 'Fields to return, space- or comma-separated (e.g. name website revenue); an invalid name is rejected with the list of valid ones')
    .option(...FORMAT_OPTION)
    .option(...SELECT_OPTION)
    .action(async (opts: CompaniesEnrichOptions) => {
      let companiesArr: unknown[];

      if (opts.file) {
        const arr = await readJsonArray(opts.file, 'companies');
        try {
          companiesArr = normalizeCompaniesEnrichEntries(arr);
        } catch (err) {
          console.error(`Error: --file ${(err as Error).message}`);
          process.exit(1);
        }
      } else {
        const entry = buildCompaniesEnrichEntry(opts);
        if (!entry) {
          console.error('Error: provide at least one identifier (--id, --name, --domain, --website, --ticker, --ip) or use --file');
          process.exit(1);
        }
        companiesArr = [entry];
      }

      const args: Record<string, unknown> = { companies: companiesArr };
      if (opts.fields && opts.fields.length > 0) args.requiredFields = opts.fields.flatMap(splitList);

      const data = await mcpCall('enrich_companies', args);
      print(data, opts.format, opts.select);
    });

  companies
    .command('similar')
    .description('Find companies similar to a reference company')
    .option('--id <companyId>', 'Reference company ZoomInfo ID (preferred)')
    .option('--name <name>', 'Reference company name (if no ID)')
    .option('--same-industry', 'Only companies in the same industry as the reference company')
    .option('--same-country', 'Only companies in the same country')
    .option('--same-revenue-range', 'Only companies in the same revenue range')
    .option('--same-employee-range', 'Only companies in the same employee count range')
    .option('--page-size <n>', 'Results to return (max 100)', '25')
    .option(...FORMAT_OPTION)
    .option(...SELECT_OPTION)
    .action(async (opts: CompaniesSimilarOptions) => {
      const data = await mcpCall('find_similar_companies', buildCompaniesSimilarArgs(opts));
      print(data, opts.format, opts.select);
    });

  companies
    .command('hierarchy')
    .description('Get the corporate hierarchy (parents, subsidiaries, acquisitions) of a company (or up to 25 via --file); uses credits')
    .option('--id <companyId>', 'ZoomInfo company ID (most accurate)')
    .option('--name <name>', 'Company name')
    .option('--website <url>', 'Company website URL (https://example.com)')
    .option('--file <path>', 'JSON file with an array of identifier objects (up to 25)')
    .option('--fields <fields...>', `Fields to return, space- or comma-separated (default: ${HIERARCHY_DEFAULT_FIELDS.join(' ')})`)
    .option('--no-locations', 'Leave office locations out of the family tree (most of a large tree)')
    .option(...FORMAT_OPTION)
    .option(...SELECT_OPTION)
    .action(async (opts: CompaniesHierarchyOptions) => {
      const fileEntries = opts.file ? await readJsonArray(opts.file, 'companies') : undefined;
      const fields = opts.fields?.flatMap(splitList);
      const body = buildCompaniesHierarchyBody(
        resolveHierarchyEntries(opts, fileEntries) as Record<string, unknown>[],
        fields && fields.length > 0 ? fields : undefined,
      );
      const response = await apiCall('/data/v1/companies/corporate-hierarchy/enrich', { method: 'POST', body });
      const data = opts.locations ? response : dropLocations(response);
      // A --select projection is no longer a tree, so it falls back to the generic table.
      if (opts.format === 'table' && !opts.select) console.log(renderHierarchyTable(data));
      else print(data, opts.format, opts.select);
    });
}
