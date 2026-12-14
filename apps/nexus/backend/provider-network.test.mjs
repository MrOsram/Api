import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { isPublicAddress, resolveProviderEndpoint, requestProvider, providerErrorMessage } from './provider-network.mjs';

test('provider outbound networking', async (t) => {
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
  for (const address of ['127.0.0.1', '10.2.3.4', '100.64.0.5', '169.254.169.254', '192.168.1.1', '198.18.0.1', '::1', 'fd00::1', 'fe80::1', '2001:db8::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(address), false, `${address} must not be considered public`);
  }
  await assert.rejects(resolveProviderEndpoint('http://127.0.0.1:80'), /must use HTTPS/);
  await assert.rejects(resolveProviderEndpoint('https://user:password@example.com/v1'), /embedded credentials/);
  await assert.rejects(resolveProviderEndpoint('https://127.0.0.1/v1'), /public IP/);

  let redirectedRequestReached = false;
  const server = http.createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { location: '/private-target' }).end();
    } else if (request.url === '/private-target') {
      redirectedRequestReached = true;
      response.end('should never be requested');
    } else if (request.url === '/large') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('x'.repeat(4096));
    } else if (request.url === '/hang') {
      // Deliberately hold the connection until the client enforces its wall-clock deadline.
    } else {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{"ok":true}');
    }
  });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const local = await resolveProviderEndpoint(`http://127.0.0.1:${port}/redirect`, { allowLocal: true });
  const redirectResponse = await requestProvider(local, { headers: { authorization: 'Bearer never-forward-this' }, body: '{}', timeoutMs: 1000 });
  assert.equal(redirectResponse.status, 302);
  assert.equal(redirectedRequestReached, false, 'provider redirects are returned, never followed with credentials');

  const bounded = await resolveProviderEndpoint(`http://127.0.0.1:${port}/large`, { allowLocal: true });
  await assert.rejects(requestProvider(bounded, { headers: {}, body: '{}', timeoutMs: 1000, maxBytes: 1024 }), /exceeded the 1024 byte limit/);
  const hanging = await resolveProviderEndpoint(`http://127.0.0.1:${port}/hang`, { allowLocal: true });
  await assert.rejects(requestProvider(hanging, { headers: {}, body: '{}', timeoutMs: 50 }), /timed out/);
});

test('provider error bodies keep the gateways message and support request id', async (t) => {
  const longError = JSON.stringify({ error: { message: 'x'.repeat(40_000) } });
  const server = http.createServer((request, response) => {
    if (request.url === '/gateway-503') {
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'MiaRouter is temporarily unable to serve this request. Please try again shortly. (request id: 20261214161928357635347965124bdyGj1DS9p)', type: 'server_error' } }));
    } else if (request.url === '/header-502') {
      response.writeHead(502, { 'content-type': 'application/json', 'x-request-id': 'req_header_abc123' });
      response.end(JSON.stringify({ error: { message: 'Bad gateway' } }));
    } else if (request.url === '/huge-error') {
      response.writeHead(500, { 'content-type': 'application/json' });
      response.end(longError);
    } else if (request.url === '/plain-429') {
      response.writeHead(429, { 'content-type': 'text/plain', 'retry-after': '3' });
      response.end('Rate limit exceeded for this key');
    } else {
      response.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    }
  });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const request = async (path) => requestProvider(
    await resolveProviderEndpoint(`http://127.0.0.1:${port}${path}`, { allowLocal: true }),
    { headers: {}, body: '{}', timeoutMs: 1000 },
  );

  const gateway = await request('/gateway-503');
  assert.equal(gateway.status, 503);
  assert.match(gateway.text, /MiaRouter is temporarily unable to serve this request/);
  const gatewayMessage = providerErrorMessage(gateway);
  assert.equal(
    gatewayMessage,
    'Provider returned HTTP 503: MiaRouter is temporarily unable to serve this request. Please try again shortly. (request id: 20261214161928357635347965124bdyGj1DS9p)',
  );
  assert.equal(gatewayMessage.match(/request id/g).length, 1, 'the request id is never duplicated');

  const headerMessage = providerErrorMessage(await request('/header-502'));
  assert.equal(headerMessage, 'Provider returned HTTP 502: Bad gateway (request id: req_header_abc123)');

  const huge = await request('/huge-error');
  assert.ok(huge.text.length <= 16_384, 'error bodies are bounded');
  assert.ok(providerErrorMessage(huge).length <= 400, 'the surfaced message is bounded');

  const plain = await request('/plain-429');
  assert.equal(providerErrorMessage(plain), 'Provider returned HTTP 429: Rate limit exceeded for this key');
  assert.equal(plain.headers['retry-after'], '3');

  assert.equal(providerErrorMessage({ status: 503, text: '' }), 'Provider returned HTTP 503.');
});
