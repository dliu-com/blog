'use strict';

const auth = require('../lambda/api/auth');
const { createHandler } = require('../lambda/api/index');
const { reportSignedIn } = require('../lambda/api/traffic-signin');
const { createMemoryFiles } = require('../scripts/memory-files');
const { createMemoryStore } = require('../scripts/memory-store');

function callback(report) {
  return createHandler({
    store: createMemoryStore(),
    files: createMemoryFiles(),
    loadConfig: async () => ({}),
    reportSignedIn: report,
  });
}

function event(cookie = '') {
  return {
    rawPath: '/auth/callback',
    headers: { cookie },
    requestContext: { http: { method: 'GET' } },
  };
}

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.TRAFFIC_SIGNED_IN_FUNCTION;
});

test('successful sign-in reports only browser visitor cookies', async () => {
  const report = jest.fn().mockResolvedValue(null);
  jest.spyOn(auth, 'finishLogin').mockResolvedValue({ location: '/2026121300', cookies: ['session=value'] });
  const response = await callback(report)(event('dl_vid=signedid; dl_vprev=legacyid'));
  expect(report).toHaveBeenCalledWith({ vid: 'signedid', prev: 'legacyid' });
  expect(response).toEqual(expect.objectContaining({ statusCode: 302, cookies: ['session=value'], body: '' }));
});

test('failed sign-in and successful sign-in without visitor cookie do not report', async () => {
  const report = jest.fn();
  const finish = jest.spyOn(auth, 'finishLogin');
  finish.mockResolvedValueOnce({ status: 401, error: 'Denied' });
  expect((await callback(report)(event('dl_vid=signedid'))).statusCode).toBe(401);
  finish.mockResolvedValueOnce({ location: '/', cookies: ['session=value'] });
  expect((await callback(report)(event())).statusCode).toBe(302);
  expect(report).not.toHaveBeenCalled();
});

test.each(['rejection', 'returned error'])('reporting %s never prevents login or logs visitor details', async (failure) => {
  const report = failure === 'rejection'
    ? jest.fn().mockRejectedValue(new Error('private data'))
    : jest.fn().mockResolvedValue('vid');
  jest.spyOn(auth, 'finishLogin').mockResolvedValue({ location: '/', cookies: ['session=value'] });
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const response = await callback(report)(event('dl_vid=signedid'));
  expect(response.statusCode).toBe(302);
  expect(response.cookies).toEqual(['session=value']);
  const logged = JSON.stringify(warning.mock.calls);
  expect(logged).not.toContain('signedid');
  expect(logged).not.toContain('private data');
});

test('Lambda invocation uses the exact contract, a timeout and no previous ID when absent', async () => {
  process.env.TRAFFIC_SIGNED_IN_FUNCTION = 'dliu-traffic-signed-in';
  const send = jest.fn().mockResolvedValue({ Payload: Buffer.from('{"ok":true}') });
  expect(await reportSignedIn({ vid: 'signedid' }, { send })).toBeNull();
  const [command, options] = send.mock.calls[0];
  expect(command.input.FunctionName).toBe('dliu-traffic-signed-in');
  expect(command.input.InvocationType).toBe('RequestResponse');
  expect(JSON.parse(Buffer.from(command.input.Payload).toString())).toEqual({ v: 1, app: 'blog', vid: 'signedid' });
  expect(options.abortSignal).toBeInstanceOf(AbortSignal);

  await reportSignedIn({ vid: 'signedid', prev: 'legacyid' }, { send });
  expect(JSON.parse(Buffer.from(send.mock.calls[1][0].input.Payload).toString())).toEqual({
    v: 1, app: 'blog', vid: 'signedid', prev: 'legacyid',
  });
});

test('Lambda function and malformed response errors are explicit and sanitized', async () => {
  process.env.TRAFFIC_SIGNED_IN_FUNCTION = 'dliu-traffic-signed-in';
  const send = jest.fn()
    .mockResolvedValueOnce({ FunctionError: 'Unhandled', Payload: Buffer.from('private data') })
    .mockResolvedValueOnce({ Payload: Buffer.from('not json') })
    .mockResolvedValueOnce({ Payload: Buffer.from('{"ok":false,"error":"vid"}') })
    .mockResolvedValueOnce({ Payload: Buffer.from('{"ok":false,"error":"private data"}') });
  for (const expected of ['function', 'response', 'vid', 'response']) {
    expect(await reportSignedIn({ vid: 'signedid' }, { send })).toBe(expected);
  }
});
