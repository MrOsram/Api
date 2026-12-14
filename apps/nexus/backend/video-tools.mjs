import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execFile = promisify(execFileCb);
const ROOT = path.resolve(process.env.MEDIA_DIR || path.join(process.env.DATA_DIR || './data', 'media'));
const ENABLE_VIDEO_DOWNLOADS = process.env.ENABLE_VIDEO_DOWNLOADS === 'true';
const BIN = { ffmpeg: process.env.FFMPEG_BIN || 'ffmpeg', ffprobe: process.env.FFPROBE_BIN || 'ffprobe', ytDlp: process.env.YTDLP_BIN || 'yt-dlp', whisper: process.env.WHISPER_BIN || 'whisper', autoEditor: process.env.AUTO_EDITOR_BIN || 'auto-editor' };
const CHECK_ARGS = { ffmpeg: ['-version'], ffprobe: ['-version'], ytDlp: ['--version'], whisper: ['--help'], autoEditor: ['--version'] };
const toolList = [
  { name: 'video_capabilities', description: 'Report exactly which local media executables are installed and available.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'video_probe', description: 'Inspect a media file in the configured server media workspace using ffprobe.', inputSchema: { type: 'object', properties: { file: { type: 'string', description: 'Relative path within the media workspace' } }, required: ['file'], additionalProperties: false } },
  { name: 'video_transcribe', description: 'Transcribe audio/video with the installed OpenAI Whisper CLI. Model may download on first use.', inputSchema: { type: 'object', properties: { file: { type: 'string' }, language: { type: 'string', description: 'Optional language code, e.g. fa or en' }, model: { type: 'string', enum: ['tiny', 'base', 'small', 'medium', 'large', 'turbo'] } }, required: ['file'], additionalProperties: false } },
  { name: 'video_silence_detect', description: 'Detect quiet intervals in a media file using FFmpeg silencedetect; reports source-relative timestamps.', inputSchema: { type: 'object', properties: { file: { type: 'string' }, noiseDb: { type: 'number', description: 'Threshold in dB, default -35' }, minDuration: { type: 'number', description: 'Minimum interval seconds, default 0.5' } }, required: ['file'], additionalProperties: false } },
  { name: 'video_scene_detect', description: 'Detect likely visual cuts with FFmpeg scene scores and return timestamps. This is heuristic, not semantic understanding.', inputSchema: { type: 'object', properties: { file: { type: 'string' }, threshold: { type: 'number', description: 'Scene score threshold from 0.05 to 0.9; default 0.35' } }, required: ['file'], additionalProperties: false } },
  { name: 'video_auto_edit', description: 'Run auto-editor on a media file with conservative silence removal and produce an edited copy.', inputSchema: { type: 'object', properties: { file: { type: 'string' }, margin: { type: 'number', description: 'Seconds of padding around speech, default 0.2' } }, required: ['file'], additionalProperties: false } },
  { name: 'video_trim', description: 'Create a new clip from one source-relative interval using FFmpeg; original media is never overwritten.', inputSchema: { type: 'object', properties: { file: { type: 'string' }, start: { type: 'number' }, end: { type: 'number' } }, required: ['file', 'start', 'end'], additionalProperties: false } },
  { name: 'video_download', description: 'Download one HTTPS video using yt-dlp into the private media workspace. Disabled unless ENABLE_VIDEO_DOWNLOADS=true and outbound egress is controlled. Only use content the user is authorized to download.', inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'], additionalProperties: false } },
];

function isPublicAddress(address) {
  const v = isIP(address);
  if (v === 4) {
    const [a, b] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)));
  }
  if (v === 6) {
    const x = address.toLowerCase();
    if (x === '::' || x === '::1' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe8') || x.startsWith('fe9') || x.startsWith('fea') || x.startsWith('feb') || x.startsWith('::ffff:')) return false;
    return true;
  }
  return false;
}
async function assertPublicHost(hostname) {
  let addresses;
  try { addresses = await lookup(hostname, { all: true, verbatim: true }); } catch { throw new Error('The download hostname could not be resolved.'); }
  if (!addresses.length || addresses.some(x => !isPublicAddress(x.address))) throw new Error('Downloads to private, local, or reserved IP ranges are blocked.');
}
function mediaPath(name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 240 || path.isAbsolute(name) || name.includes('\\') || name.split('/').some(x => !x || x === '.' || x === '..')) throw new Error('Use a relative path inside the media workspace.');
  const p = path.resolve(ROOT, name);
  if (!p.startsWith(ROOT + path.sep)) throw new Error('Path is outside the media workspace.');
  return p;
}
function binMissing(err) { return err?.code === 'ENOENT' || err?.code === 127; }
async function run(bin, args, opts = {}) {
  try { return await execFile(bin, args, { timeout: opts.timeout ?? 120_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }); }
  catch (e) { if (binMissing(e)) throw new Error(`${bin} is not installed on the backend host.`); throw new Error(String(e.stderr || e.message).slice(-3000)); }
}
const has = async (key, bin) => { try { await run(bin, CHECK_ARGS[key], { timeout: 5000 }); return true; } catch { return false; } };
export const mediaRoot = ROOT;
export const mediaTools = toolList;

export async function callMediaTool(name, args = {}) {
  await mkdir(ROOT, { recursive: true, mode: 0o700 });
  if (name === 'video_capabilities') {
    const checks = await Promise.all(Object.entries(BIN).map(async ([id, bin]) => [id, { command: bin, installed: await has(id, bin) }]));
    return { mediaWorkspace: ROOT, tools: Object.fromEntries(checks), hint: 'Install missing executables on the backend host; no operation is simulated.' };
  }
  if (name === 'video_download') {
    if (!ENABLE_VIDEO_DOWNLOADS) throw new Error('Video downloads are disabled. Enable only after applying outbound egress controls for the yt-dlp process.');
    let u; try { u = new URL(args.url); } catch { throw new Error('url must be a valid HTTPS URL.'); }
    if (u.protocol !== 'https:' || !u.hostname) throw new Error('Only public HTTPS URLs are accepted.');
    await assertPublicHost(u.hostname.replace(/^\[|\]$/g, ''));
    const id = randomUUID(); const out = path.join(ROOT, `${id}.%(ext)s`);
    const result = await run(BIN.ytDlp, ['--no-playlist', '--no-progress', '--restrict-filenames', '-o', out, '--print', 'after_move:filepath', u.href], { timeout: 30 * 60_000 });
    const saved = String(result.stdout).trim().split('\n').at(-1);
    return { path: path.basename(saved), message: 'Download completed. Confirm content rights and provider terms.' };
  }
  const candidate = mediaPath(args.file);
  const resolvedRoot = await realpath(ROOT);
  const file = await realpath(candidate).catch(() => null);
  if (!file || !file.startsWith(resolvedRoot + path.sep)) throw new Error('Media file not found inside the configured workspace.');
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new Error('Media file not found in the configured workspace.');
  if (name === 'video_probe') {
    const { stdout } = await run(BIN.ffprobe, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file]);
    return JSON.parse(stdout);
  }
  if (name === 'video_transcribe') {
    const output = path.join(ROOT, `${path.basename(file, path.extname(file))}-${randomUUID()}`);
    const model = ['tiny', 'base', 'small', 'medium', 'large', 'turbo'].includes(args.model) ? args.model : 'base';
    const argv = [file, '--model', model, '--output_dir', output, '--output_format', 'json', '--task', 'transcribe'];
    if (typeof args.language === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]+)?$/.test(args.language)) argv.push('--language', args.language);
    await run(BIN.whisper, argv, { timeout: 60 * 60_000 });
    const transcript = JSON.parse(await readFile(path.join(output, `${path.basename(file, path.extname(file))}.json`), 'utf8'));
    return { text: transcript.text, language: transcript.language, segments: transcript.segments };
  }
  if (name === 'video_silence_detect') {
    const noise = Math.min(-10, Math.max(-80, Number(args.noiseDb ?? -35)));
    const duration = Math.min(10, Math.max(0.1, Number(args.minDuration ?? 0.5)));
    let stderr = '';
    try { const result = await run(BIN.ffmpeg, ['-hide_banner', '-i', file, '-af', `silencedetect=noise=${noise}dB:d=${duration}`, '-f', 'null', '-'], { timeout: 10 * 60_000 }); stderr = result.stderr; }
    catch (e) { stderr = String(e.stderr || e.message || ''); if (!stderr.includes('silence_')) throw e; }
    const starts = [...stderr.matchAll(/silence_start:\s*([0-9.]+)/g)].map(m => Number(m[1]));
    const ends = [...stderr.matchAll(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/g)].map(m => ({ end: Number(m[1]), duration: Number(m[2]) }));
    return { noiseDb: noise, minDuration: duration, intervals: starts.map((start, i) => ({ start, end: ends[i]?.end ?? null, duration: ends[i]?.duration ?? null })) };
  }
  if (name === 'video_scene_detect') {
    const threshold = Math.min(0.9, Math.max(0.05, Number(args.threshold ?? 0.35)));
    let stderr = '';
    try { const r = await run(BIN.ffmpeg, ['-hide_banner', '-i', file, '-vf', `select='gt(scene,${threshold})',showinfo`, '-an', '-f', 'null', '-'], { timeout: 20 * 60_000 }); stderr = r.stderr; }
    catch (e) { stderr = String(e.message || e); }
    const times = [...stderr.matchAll(/pts_time:([0-9.]+)/g)].map(m => Number(m[1]));
    return { threshold, cutsSeconds: [...new Set(times)], count: new Set(times).size };
  }
  if (name === 'video_trim') {
    const start = Number(args.start), end = Number(args.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > 6 * 3600) throw new Error('Provide valid source-relative start/end seconds; clips are limited to six hours.');
    const output = path.join(ROOT, `${path.basename(file, path.extname(file))}-trim-${randomUUID()}.mp4`);
    await run(BIN.ffmpeg, ['-hide_banner', '-y', '-ss', String(start), '-to', String(end), '-i', file, '-map', '0:v?', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-movflags', '+faststart', output], { timeout: 60 * 60_000 });
    return { path: path.basename(output), bytes: (await stat(output)).size, start, end };
  }
  if (name === 'video_auto_edit') {
    const margin = Math.min(2, Math.max(0, Number(args.margin ?? 0.2)));
    const output = path.join(ROOT, `${path.basename(file, path.extname(file))}-edited-${randomUUID()}.mp4`);
    await run(BIN.autoEditor, [file, '--margin', `${margin}s`, '--output', output], { timeout: 60 * 60_000 });
    return { path: path.basename(output), bytes: (await stat(output)).size };
  }
  throw new Error('Unknown video tool.');
}

export async function handleMcp(req, res, send, readBody) {
  let payload;
  try { payload = await readBody(req); } catch { return send(res, 400, { error: 'Invalid JSON-RPC request.' }, req.headers.origin); }
  const answer = (result) => send(res, 200, { jsonrpc: '2.0', id: payload.id ?? null, result }, req.headers.origin);
  const fail = (code, message) => send(res, 200, { jsonrpc: '2.0', id: payload.id ?? null, error: { code, message } }, req.headers.origin);
  if (!payload || payload.jsonrpc !== '2.0' || typeof payload.method !== 'string') return fail(-32600, 'Invalid JSON-RPC request.');
  if (payload.method === 'initialize') return answer({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'aroman-video-toolkit', version: '1.0.0' } });
  if (payload.method === 'notifications/initialized') return send(res, 202, {}, req.headers.origin);
  if (payload.method === 'tools/list') return answer({ tools: toolList });
  if (payload.method === 'tools/call') {
    const name = payload.params?.name;
    if (!toolList.some(t => t.name === name)) return fail(-32602, 'Unknown tool name.');
    try { const result = await callMediaTool(name, payload.params?.arguments ?? {}); return answer({ content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result, isError: false }); }
    catch (error) { return answer({ content: [{ type: 'text', text: String(error.message || error) }], isError: true }); }
  }
  return fail(-32601, `Unsupported MCP method: ${payload.method}`);
}
