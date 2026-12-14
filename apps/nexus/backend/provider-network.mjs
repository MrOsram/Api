import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const blocked4 = new BlockList();
const blocked6 = new BlockList();
for (const [subnet, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked4.addSubnet(subnet, prefix, 'ipv4');
for (const [subnet, prefix] of [
  ['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['100::', 64],
  ['2001:db8::', 32], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) blocked6.addSubnet(subnet, prefix, 'ipv6');
const globalIpv6 = new BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !blocked4.check(address, 'ipv4');
  if (family === 6) return !blocked6.check(address, 'ipv6') && globalIpv6.check(address, 'ipv6');
  return false;
}

export async function resolveProviderEndpoint(value, { allowLocal = false } = {}) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Provider URL must be an absolute HTTPS URL.'); }
  if (url.username || url.password) throw new Error('Provider URL must not contain embedded credentials.');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const local = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  if (url.protocol !== 'https:' && !(allowLocal && local && url.protocol === 'http:')) throw new Error('Provider URL must use HTTPS; HTTP localhost is disabled unless explicitly allowed for development.');

  let addresses;
  if (isIP(hostname)) addresses = [{ address: hostname, family: isIP(hostname) }];
  else {
    try { addresses = await lookup(hostname, { all: true, verbatim: true }); }
    catch { throw new Error('Provider hostname could not be resolved.'); }
  }
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    if (allowLocal && local && url.protocol === 'http:' && addresses.length && addresses.every(({ address }) => ['127.0.0.1', '::1'].includes(address))) {
      return { url, hostname, address: addresses[0].address, family: addresses[0].family };
    }
    throw new Error('Provider endpoints must resolve only to public IP addresses.');
  }
  return { url, hostname, address: addresses[0].address, family: addresses[0].family };
}

export function requestProvider({ url, hostname, address, family }, { headers, body, timeoutMs = 120_000, maxBytes = 1_500_000 }) {
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    let settled = false, deadline;
    const finish = (fn, value) => { if (settled) return; settled = true; clearTimeout(deadline); fn(value); };
    const request = transport.request(url, {
      method: 'POST',
      headers,
      ...(url.protocol === 'https:' && !isIP(hostname) ? { servername: hostname } : {}),
      lookup: (_hostname, options, callback) => {
        if (options?.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      },
    }, (response) => {
      const status = response.statusCode || 0;
      if (status < 200 || status >= 300) {
        response.destroy();
        finish(resolve, { status, text: '' });
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          response.destroy();
          finish(reject, new Error(`Provider response exceeded the ${maxBytes} byte limit.`));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => finish(resolve, { status, text: Buffer.concat(chunks, size).toString('utf8') }));
      response.on('error', (error) => finish(reject, error));
    });
    deadline = setTimeout(() => request.destroy(new Error('Provider request timed out.')), timeoutMs);
    request.setTimeout(timeoutMs, () => request.destroy(new Error('Provider request timed out.')));
    request.on('error', (error) => finish(reject, error));
    request.end(body);
  });
}
