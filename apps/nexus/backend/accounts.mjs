import { createHash, createCipheriv, createDecipheriv, randomBytes, scrypt, timingSafeEqual, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const scryptAsync = promisify(scrypt); // same default cost as scryptSync, but does not block the event loop
const MAX_SESSIONS = 20;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const ALLOW_LOCAL_PROVIDER_URLS = process.env.ALLOW_LOCAL_PROVIDER_URLS === 'true' && process.env.NODE_ENV !== 'production';
const keyHash = (token) => createHash('sha256').update(token).digest('hex');
const validId = (value) => typeof value === 'string' && /^[a-zA-Z0-9._-]{1,80}$/.test(value) && value !== '__proto__';

export class AccountStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'accounts.json');
    this.anonymousFile = path.join(dir, 'anonymous-workspaces.json');
    this.keyFile = path.join(dir, 'encryption.key');
    this.accounts = [];
    this.anonymousWorkspaces = [];
    this.key = null;
    this.writing = Promise.resolve();
  }

  async init() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    await chmod(this.dir, 0o700);
    try { this.accounts = JSON.parse(await readFile(this.file, 'utf8')); await chmod(this.file, 0o600); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    try { this.anonymousWorkspaces = JSON.parse(await readFile(this.anonymousFile, 'utf8')); await chmod(this.anonymousFile, 0o600); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }

    const externalKeyPath = process.env.AROMAN_ENCRYPTION_KEY_FILE ? path.resolve(process.env.AROMAN_ENCRYPTION_KEY_FILE) : null;
    if (externalKeyPath) {
      const relativeKeyPath = path.relative(this.dir, externalKeyPath);
      if (relativeKeyPath === '' || (relativeKeyPath !== '..' && !relativeKeyPath.startsWith(`..${path.sep}`) && !path.isAbsolute(relativeKeyPath))) {
        throw new Error('AROMAN_ENCRYPTION_KEY_FILE must be outside DATA_DIR so the encryption key is not stored beside user data.');
      }
    }
    let localKey = null;
    try { localKey = await readFile(this.keyFile); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (localKey && localKey.length !== 32) throw new Error('Invalid local encryption key.');

    if (externalKeyPath) {
      let externalHex;
      try { externalHex = (await readFile(externalKeyPath, 'utf8')).trim(); }
      catch { throw new Error('AROMAN_ENCRYPTION_KEY_FILE must point to a mounted 32-byte hexadecimal secret file.'); }
      if (!/^[a-f0-9]{64}$/i.test(externalHex)) throw new Error('AROMAN_ENCRYPTION_KEY_FILE must contain exactly 64 hexadecimal characters.');
      this.key = Buffer.from(externalHex, 'hex');
      this.previousKey = localKey;
    } else if (localKey) {
      this.key = localKey;
    } else {
      this.key = randomBytes(32);
      await writeFile(this.keyFile, this.key, { flag: 'wx', mode: 0o600 });
    }
    if (localKey) await chmod(this.keyFile, 0o600);
    if (!Array.isArray(this.accounts)) throw new Error('Invalid account store.');
    if (!Array.isArray(this.anonymousWorkspaces)) throw new Error('Invalid anonymous workspace store.');

    const now = Date.now();
    for (const account of this.accounts) {
      account.sessions = (account.sessions || []).filter((s) => s.expiresAt > now);
      for (const provider of Object.values(account.providers || {})) {
        if (!provider.secret) continue;
        if (this.previousKey) provider.secret = this.reencryptIfOld(provider.secret);
        else this.decryptWithKey(provider.secret, this.key);
      }
      if (account.workspaceEncrypted) {
        if (this.previousKey) account.workspaceEncrypted = this.reencryptIfOld(account.workspaceEncrypted);
        else this.decryptWithKey(account.workspaceEncrypted, this.key);
      }
      // Encrypt existing plaintext workspace snapshots at startup without changing their version.
      if (account.workspace && !account.workspaceEncrypted) {
        account.workspaceEncrypted = this.encrypt(JSON.stringify(account.workspace));
        delete account.workspace;
      }
    }
    for (const workspace of this.anonymousWorkspaces) {
      if (workspace.workspaceEncrypted) {
        if (this.previousKey) workspace.workspaceEncrypted = this.reencryptIfOld(workspace.workspaceEncrypted);
        else this.decryptWithKey(workspace.workspaceEncrypted, this.key);
      }
    }
    await this.persist();
    return this;
  }

  persist() {
    this.writing = this.writing.catch(() => {}).then(async () => {
      const writeSecure = async (file, value) => {
        const temp = `${file}.${process.pid}.tmp`;
        await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
        await rename(temp, file);
      };
      await writeSecure(this.file, this.accounts);
      await writeSecure(this.anonymousFile, this.anonymousWorkspaces);
    });
    return this.writing;
  }

  encrypt(value, key = this.key) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: encrypted.toString('base64') };
  }

  decryptWithKey(record, key) {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf8');
  }

  decrypt(record) {
    try { return this.decryptWithKey(record, this.key); }
    catch (error) {
      if (!this.previousKey) throw error;
      return this.decryptWithKey(record, this.previousKey);
    }
  }

  reencrypt(record) {
    return this.encrypt(this.decrypt(record));
  }

  reencryptIfOld(record) {
    try { this.decryptWithKey(record, this.key); return record; }
    catch { return this.encrypt(this.decryptWithKey(record, this.previousKey)); }
  }

  get hasPreviousKey() { return !!this.previousKey; }

  async finishKeyRotation() {
    if (!this.previousKey) return;
    await unlink(this.keyFile).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    this.previousKey = null;
  }

  async register(email, password) {
    email = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw Object.assign(new Error('Enter a valid email address.'), { status: 400 });
    if (typeof password !== 'string' || password.length < 12 || password.length > 1024) throw Object.assign(new Error('Password must contain at least 12 characters.'), { status: 400 });
    if (this.accounts.some((a) => a.email === email)) throw Object.assign(new Error('An account with this email already exists.'), { status: 409 });
    const salt = randomBytes(16).toString('hex');
    const account = { id: randomUUID(), email, salt, passwordHash: (await scryptAsync(password, salt, 64)).toString('hex'), createdAt: new Date().toISOString(), sessions: [], providers: {}, workspace: null, workspaceVersion: 0 };
    if (this.accounts.some((a) => a.email === email)) throw Object.assign(new Error('An account with this email already exists.'), { status: 409 });
    this.accounts.push(account);
    const session = this.newSession(account);
    await this.persist();
    return { account: { id: account.id, email }, ...session };
  }

  async login(email, password) {
    email = String(email || '').trim().toLowerCase();
    const account = this.accounts.find((a) => a.email === email);
    // Perform a scrypt for unknown addresses too, avoiding a cheap account-existence oracle.
    const salt = account?.salt || 'aroman-invalid-account-salt';
    const actual = await scryptAsync(typeof password === 'string' ? password.slice(0, 1024) : '', salt, 64);
    const expected = Buffer.from(account?.passwordHash || '00'.repeat(64), 'hex');
    if (!account || expected.length !== actual.length || !timingSafeEqual(actual, expected)) throw Object.assign(new Error('Email or password is incorrect.'), { status: 401 });
    const session = this.newSession(account);
    await this.persist();
    return { account: { id: account.id, email: account.email }, ...session };
  }

  newSession(account) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + SESSION_MS;
    account.sessions.push({ tokenHash: keyHash(token), expiresAt });
    if (account.sessions.length > MAX_SESSIONS) account.sessions = account.sessions.slice(-MAX_SESSIONS);
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }

  authenticate(token) {
    if (typeof token !== 'string' || token.length > 256) return null;
    const hash = keyHash(token);
    const now = Date.now();
    return this.accounts.find((a) => a.sessions.some((s) => s.expiresAt > now && s.tokenHash === hash)) || null;
  }

  async logout(account, token) {
    const hash = keyHash(token);
    account.sessions = account.sessions.filter((s) => s.tokenHash !== hash);
    await this.persist();
  }

  listProviders(account) {
    return Object.entries(account.providers).map(([id, p]) => ({ id, baseUrl: p.baseUrl, protocol: p.protocol, updatedAt: p.updatedAt, keyHint: p.keyHint }));
  }

  async putProvider(account, id, data) {
    if (!validId(id)) throw Object.assign(new Error('Provider id must use letters, numbers, dots, underscores or hyphens.'), { status: 400 });
    if (!data || typeof data.apiKey !== 'string' || data.apiKey.trim().length < 1 || data.apiKey.length > 4096) throw Object.assign(new Error('Enter an API key yourself; keys are never provisioned automatically.'), { status: 400 });
    const baseUrl = data.baseUrl || '';
    if (typeof baseUrl !== 'string' || baseUrl.length > 2048) throw Object.assign(new Error('Invalid provider endpoint.'), { status: 400 });
    if (baseUrl) {
      let url;
      try { url = new URL(baseUrl); } catch { throw Object.assign(new Error('Provider endpoint must be an absolute HTTPS URL.'), { status: 400 }); }
      const localHttpAllowed = ALLOW_LOCAL_PROVIDER_URLS && ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:';
      if ((url.protocol !== 'https:' && !localHttpAllowed) || url.username || url.password) throw Object.assign(new Error('Provider endpoint must use HTTPS, without embedded credentials. HTTP localhost is disabled unless explicitly allowed for development.'), { status: 400 });
    }
    const protocol = data.protocol || 'openai-chat';
    if (!['openai-chat', 'openai-responses', 'anthropic-messages'].includes(protocol)) throw Object.assign(new Error('Unsupported provider protocol.'), { status: 400 });
    account.providers[id] = { secret: this.encrypt(data.apiKey.trim()), baseUrl, protocol, updatedAt: new Date().toISOString(), keyHint: `••••${data.apiKey.trim().slice(-4)}` };
    await this.persist();
    return { id, baseUrl, protocol, updatedAt: account.providers[id].updatedAt, keyHint: account.providers[id].keyHint };
  }

  async getProviderKey(account, id) {
    // Own-property check: ids such as "constructor" must not resolve to Object.prototype members.
    const provider = Object.hasOwn(account.providers, id) ? account.providers[id] : null;
    if (!provider) return null;
    // An API key is only returned to its authenticated owner, on explicit request.
    return { id, apiKey: this.decrypt(provider.secret), baseUrl: provider.baseUrl, protocol: provider.protocol };
  }

  async deleteProvider(account, id) {
    const existed = Object.hasOwn(account.providers, id);
    delete account.providers[id];
    if (existed) await this.persist();
    return existed;
  }

  createAnonymousWorkspace() {
    const token = randomBytes(32).toString('base64url');
    const workspace = { id: randomUUID(), tokenHash: keyHash(token), workspaceEncrypted: null, workspaceVersion: 0, workspaceUpdatedAt: null };
    this.anonymousWorkspaces.push(workspace);
    return { token };
  }

  authenticateAnonymous(token) {
    if (typeof token !== 'string' || token.length > 256) return null;
    const hash = keyHash(token);
    return this.anonymousWorkspaces.find((workspace) => workspace.tokenHash === hash) || null;
  }

  async getAnonymousWorkspace(owner) {
    const workspace = owner.workspaceEncrypted ? JSON.parse(this.decrypt(owner.workspaceEncrypted)) : null;
    return { workspace, version: owner.workspaceVersion, updatedAt: owner.workspaceUpdatedAt };
  }

  async putAnonymousWorkspace(owner, workspace, expectedVersion) {
    if (!workspace || typeof workspace !== 'object' || Array.isArray(workspace)) throw Object.assign(new Error('Workspace must be a JSON object.'), { status: 400 });
    if (Buffer.byteLength(JSON.stringify(workspace)) > 5 * 1024 * 1024) throw Object.assign(new Error('Workspace exceeds the 5 MB limit.'), { status: 413 });
    if (expectedVersion !== undefined && expectedVersion !== owner.workspaceVersion) throw Object.assign(new Error('Workspace changed in another session; fetch the latest copy before saving.'), { status: 409 });
    owner.workspaceEncrypted = this.encrypt(JSON.stringify(workspace));
    owner.workspaceVersion++;
    owner.workspaceUpdatedAt = new Date().toISOString();
    await this.persist();
    return this.getAnonymousWorkspace(owner);
  }

  async getWorkspace(account) {
    const workspace = account.workspaceEncrypted
      ? JSON.parse(this.decrypt(account.workspaceEncrypted))
      : account.workspace ?? null;
    return { workspace, version: account.workspaceVersion, updatedAt: account.workspaceUpdatedAt || null };
  }

  async putWorkspace(account, workspace, expectedVersion) {
    if (!workspace || typeof workspace !== 'object' || Array.isArray(workspace)) throw Object.assign(new Error('Workspace must be a JSON object.'), { status: 400 });
    if (Buffer.byteLength(JSON.stringify(workspace)) > 5 * 1024 * 1024) throw Object.assign(new Error('Workspace exceeds the 5 MB limit.'), { status: 413 });
    if (expectedVersion !== undefined && expectedVersion !== account.workspaceVersion) throw Object.assign(new Error('Workspace changed on another device; fetch the latest copy before saving.'), { status: 409 });
    account.workspaceEncrypted = this.encrypt(JSON.stringify(workspace));
    delete account.workspace;
    account.workspaceVersion++;
    account.workspaceUpdatedAt = new Date().toISOString();
    await this.persist();
    return this.getWorkspace(account);
  }
}

export const accountError = (error) => ({ error: error.status ? error.message : 'Internal server error.' });
