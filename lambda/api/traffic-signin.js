'use strict';

const ERRORS = new Set(['vid', 'prev', 'app', 'fields', 'version', 'failed']);
let client;

async function reportSignedIn({ vid, prev }, { send } = {}) {
  const name = process.env.TRAFFIC_SIGNED_IN_FUNCTION;
  if (!name) throw new Error('Traffic sign-in function is not configured');
  const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
  if (!send) {
    client ||= new LambdaClient({ maxAttempts: 1 });
    send = (command, options) => client.send(command, options);
  }
  const payload = { v: 1, app: 'blog', vid, ...(prev ? { prev } : {}) };
  const response = await send(new InvokeCommand({
    FunctionName: name,
    InvocationType: 'RequestResponse',
    Payload: Buffer.from(JSON.stringify(payload)),
  }), { abortSignal: AbortSignal.timeout(2000) });
  if (response.FunctionError) return 'function';
  let result;
  try {
    result = JSON.parse(Buffer.from(response.Payload || []).toString('utf8'));
  } catch {
    return 'response';
  }
  if (result && result.ok === true) return null;
  return result && ERRORS.has(result.error) ? result.error : 'response';
}

module.exports = { reportSignedIn };
