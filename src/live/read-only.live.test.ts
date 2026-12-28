import { it, expect, beforeAll } from 'vitest';
import { liveDescribe, runCli, runJson, records, pickField } from './helpers.js';

// Read-only end-to-end coverage: one live call per non-mutating command, chaining real
// ZoomInfo IDs derived from preceding searches. Assertions are deliberately tolerant of
// response shape and empty result sets — the goal is to catch auth failures, crashes, and
// MCP argument-schema rejections (which surface as a non-zero exit), not to pin field names.
//
// Tests that depend on a derived ID call ctx.skip() (registering as skipped) when the lookup
// turned up nothing, rather than passing vacuously.
//
// Skips entirely unless `gtm auth login` credentials exist. Run with:
//   GTM_CLI_CMD="node dist/js/index.js" npm run test:live

const COMPANY_ID_KEYS = ['companyId', 'id', 'zoominfoCompanyId', 'companyID'];
const PERSON_ID_KEYS = ['personId', 'id', 'contactId', 'zoominfoContactId'];
const NAME_KEYS = ['name', 'topic', 'companyName'];

liveDescribe('ZoomInfo CLI — read-only live coverage', () => {
  let companyId: string | undefined;
  let personId: string | undefined;
  let intentTopic: string | undefined;

  beforeAll(() => {
    const co = runJson(['companies', 'search', '--name', 'ZoomInfo', '--page-size', '1']);
    companyId = pickField(records(co.data)[0], COMPANY_ID_KEYS);

    const ct = runJson(['contacts', 'search', '--company-name', 'ZoomInfo', '--page-size', '1']);
    personId = pickField(records(ct.data)[0], PERSON_ID_KEYS);

    const topics = runJson(['lookup', '--field', 'intent-topics', '--fuzzy', 'cloud', '--select', 'name']);
    intentTopic = pickField(records(topics.data)[0], NAME_KEYS);
  }, 90_000);

  it('lookup industries returns reference values', () => {
    const { status, data } = runJson(['lookup', '--field', 'industries', '--fuzzy', 'software']);
    expect(status).toBe(0);
    expect(data).not.toBeNull();
  });

  it('lookup funding-round-types returns reference values', () => {
    const { status, data } = runJson(['lookup', '--field', 'funding-round-types']);
    expect(status).toBe(0);
    expect(data).not.toBeNull();
  });

  it('companies search', () => {
    const { status, data } = runJson(['companies', 'search', '--industry', 'software', '--page-size', '3']);
    expect(status).toBe(0);
    expect(data).not.toBeNull();
  });

  it('companies enrich (by derived id)', (ctx) => {
    if (!companyId) return ctx.skip();
    const { status, data } = runJson(['companies', 'enrich', '--id', companyId]);
    expect(status).toBe(0);
    expect(data).not.toBeNull();
  });

  it('companies similar (by derived id)', (ctx) => {
    if (!companyId) return ctx.skip();
    const { status } = runJson(['companies', 'similar', '--id', companyId, '--same-industry', '--page-size', '3']);
    expect(status).toBe(0);
  });

  // A NoMatch is free, so a made-up website covers login, the REST request shape, and the
  // table renderer without spending credits.
  it('companies hierarchy (fake website: a free NoMatch)', () => {
    const args = ['companies', 'hierarchy', '--website', 'https://zzqx-nonexistent-7f3a9.example'];
    const { status, data } = runJson(args);
    expect(status).toBe(0);
    expect(records(data)[0]?.type).toBe('NoMatch');
    const table = runCli([...args, '--format', 'table']);
    expect(table.status).toBe(0);
    expect(table.stdout).toContain('NO_MATCH');
  });

  it('contacts search', () => {
    const { status, data } = runJson(['contacts', 'search', '--company-name', 'ZoomInfo', '--page-size', '3']);
    expect(status).toBe(0);
    expect(data).not.toBeNull();
  });

  it('contacts enrich (by derived id)', (ctx) => {
    if (!personId) return ctx.skip();
    const { status, data } = runJson(['contacts', 'enrich', '--id', personId]);
    expect(status).toBe(0);
    expect(data).not.toBeNull();
  });

  it('contacts similar (by derived id)', (ctx) => {
    if (!personId) return ctx.skip();
    const { status } = runJson(['contacts', 'similar', '--person-id', personId]);
    expect(status).toBe(0);
  });

  it('contacts recommended (by derived company id)', (ctx) => {
    if (!companyId) return ctx.skip();
    const { status } = runJson(['contacts', 'recommended', '--company-id', companyId, '--use-case', 'PROSPECTING']);
    expect(status).toBe(0);
  });

  it('intent search (by derived topic)', (ctx) => {
    if (!intentTopic) return ctx.skip();
    const { status } = runJson(['intent', 'search', '--topics', intentTopic, '--page-size', '3']);
    expect(status).toBe(0);
  });

  it('scoops search', () => {
    const { status } = runJson(['scoops', 'search', '--scoop-types', 'Funding', '--page-size', '3']);
    expect(status).toBe(0);
  });

  it('signals (by derived company id)', (ctx) => {
    if (!companyId) return ctx.skip();
    const { status } = runJson(['signals', '--company-ids', companyId, '--types', 'NEWS']);
    expect(status).toBe(0);
  });

  it('engagements list', () => {
    const { status } = runJson(['engagements', 'list', '--limit', '3']);
    expect(status).toBe(0);
  });

  it('engagements ask (by derived company id)', (ctx) => {
    if (!companyId) return ctx.skip();
    const { status } = runJson(
      ['engagements', 'ask', '--company-id', companyId, '--query', 'Briefly, what recent engagement activity do we have with this account?'],
      120_000,
    );
    expect(status).toBe(0);
  }, 130_000);

  it('audiences list, then get and analyze (by derived id)', (ctx) => {
    const { status, data } = runJson(['audiences', 'list', '--page-size', '1']);
    expect(status).toBe(0);
    const audienceId = pickField(records(data)[0], ['id', 'audienceId']);
    if (!audienceId) return ctx.skip();
    const got = runJson(['audiences', 'get', '--id', audienceId]);
    expect(got.status).toBe(0);
    const analyzed = runJson(['audiences', 'analyze', '--id', audienceId, '--query', 'How many rows does this audience have?'], 120_000);
    expect(analyzed.status).toBe(0);
  }, 130_000);

  it('data-quality configs list (all kinds)', () => {
    for (const kind of ['normalize', 'score', 'segment']) {
      expect(runJson(['data-quality', 'configs', 'list', kind]).status).toBe(0);
    }
  });

  it('data-quality prepare email (free default steps)', () => {
    const { status, data } = runJson(['data-quality', 'prepare', 'email', ' Jane.Doe@Example.COM ', '--select', 'value.fullEmail']);
    expect(status).toBe(0);
    expect(data).toEqual([{ 'value.fullEmail': 'jane.doe@example.com' }]);
  });

  it('data-quality prepare company-name and url (free default steps)', () => {
    const company = runJson(['data-quality', 'prepare', 'company-name', 'Acme Holdings, Inc.', '--select', 'value.companyName']);
    expect(company.status).toBe(0);
    expect(company.data).toEqual([{ 'value.companyName': 'Acme Holdings' }]);
    const url = runJson(['data-quality', 'prepare', 'url', 'www.example.co.uk/path', '--select', 'value.registeredDomain']);
    expect(url.status).toBe(0);
    expect(url.data).toEqual([{ 'value.registeredDomain': 'example.co.uk' }]);
  });

  it('exports list, then get (by derived id)', (ctx) => {
    const { status, data } = runJson(['exports', 'list', '--page-size', '1']);
    expect(status).toBe(0);
    const exportId = pickField(records(data)[0], ['id']);
    if (!exportId) return ctx.skip();
    expect(runJson(['exports', 'get', '--id', exportId]).status).toBe(0);
  });

  it('gtm-context get', () => {
    const { status } = runJson(['gtm-context', 'get']);
    expect(status).toBe(0);
  });

  it('research account (by derived company id)', (ctx) => {
    if (!companyId) return ctx.skip();
    const { status } = runJson(
      ['research', 'account', '--company-id', companyId, '--query', 'Brief overview of this company and any recent developments.'],
      120_000,
    );
    expect(status).toBe(0);
  }, 130_000);

  it('research contact (by derived person id)', (ctx) => {
    if (!personId) return ctx.skip();
    const { status } = runJson(
      ['research', 'contact', '--contact-id', personId, '--query', 'Who is this person and what is their role?'],
      120_000,
    );
    expect(status).toBe(0);
  }, 130_000);

  it('raw list-tools exposes the MCP tool surface', () => {
    const { status, data } = runJson(['raw', 'list-tools']);
    expect(status).toBe(0);
    expect(records(data).length).toBeGreaterThan(0);
  });

  it('raw call search_companies', () => {
    const { status } = runJson(['raw', 'call', 'search_companies', '--args', '{"companyName":"ZoomInfo","pageSize":1}']);
    expect(status).toBe(0);
  });

  it('--select projects fields from a search result', () => {
    const { status, data } = runJson(['companies', 'search', '--industry', 'software', '--page-size', '2', '--select', 'id,name']);
    expect(status).toBe(0);
    expect(data).not.toBeNull();
  });

  it('warns on stderr when the server drops a filter it cannot match', () => {
    const { status, stderr } = runCli([
      'companies', 'search', '--country', 'United Kingdom', '--industry', 'not-a-real-industry',
      '--page-size', '1', '--format', 'table',
    ]);
    expect(status).toBe(0);
    expect(stderr).toContain('industryList');
    expect(stderr).toContain('gtm lookup --field industries');
  });
});
